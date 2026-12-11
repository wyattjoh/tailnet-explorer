import {
  endedPan,
  panBy,
  wheelFactor,
  zoomAt,
  type Camera,
  type Size,
  type ViewBox,
} from "./model.ts";
import {
  centreOn,
  clampPoint,
  followSegment,
  grabOffset,
  lineEnds,
  minus,
  mix,
  mixAffine,
  moments,
  nearAffine,
  nearPoint,
  nearSegment,
  ORIGIN,
  parseDuration,
  parseLine,
  parseTranslate,
  lineText,
  sceneChange,
  pathText,
  sameDrawing,
  sceneOf,
  sceneText,
  fadesAt,
  shiftSegment,
  startScene,
  translateText,
  tweenPoint,
  tweenSegment,
  visibleBox,
  type Affine,
  type Point,
  type Segment,
} from "./motion.ts";

/** What the view last drew: the focus, the filters (`filterKey`), the fitted viewBox and the camera in it. */
export type SceneArgs = {
  readonly focus: string;
  readonly filter: string;
  readonly fit: ViewBox;
  readonly size: Size;
  readonly right: number;
  readonly camera: Camera;
};

/** What the scene reports: a pan getting under way, and the camera a gesture left. */
export type SceneEvent =
  | { readonly _tag: "Panned" }
  | { readonly _tag: "Settled"; readonly camera: Camera };

const SVG = "http://www.w3.org/2000/svg";
/** How long after the last wheel turn the camera counts as settled. */
const WHEEL_SETTLE = 160;
/** While the wheel turns, the Model hears the camera at most this often. */
const WHEEL_REPORT = 120;
const MOVE_FALLBACK = 380;
/** Arrivals start at this scale. */
const ARRIVE_SCALE = 0.6;
/** Keyframes per move: enough that a path bent by the zoom reads as straight. */
const STEPS = 8;
/** Departures fade in this share of a move. */
const LEAVE_SHARE = 0.6;

type Drawn<T> = { readonly at: T; readonly el: SVGElement };
type Flight = {
  readonly clock: Animation;
  readonly animations: readonly Animation[];
  readonly ghosts: SVGElement | null;
  readonly scene: { readonly from: Affine; readonly to: Affine };
  readonly spots: ReadonlyMap<string, { from: Point; to: Point }>;
  readonly lines: ReadonlyMap<string, { from: Segment; to: Segment }>;
  /** Nodes and lines still fading in, with the share of `--fade` each started from. */
  readonly arriving: ReadonlyMap<string, number>;
  /** The guides, the loops and line captions (`fadeKey`) fading in, the same way. */
  readonly fading: ReadonlyMap<string, number>;
};

/** What was on screen when the view rendered again. */
type Was = {
  readonly args: SceneArgs;
  readonly scene: Affine;
  readonly spots: ReadonlyMap<string, Drawn<Point>>;
  readonly lines: ReadonlyMap<string, Drawn<Segment>>;
  readonly at: ReadonlyMap<string, Point>;
  readonly lineAt: ReadonlyMap<string, Segment>;
  /**
   * How far in the arrivals of an interrupted move had faded (`fade`, their
   * `--fade`) and grown (`t`, the move's progress), by id or key.
   */
  readonly arrived: ReadonlyMap<
    string,
    { readonly fade: number; readonly t: number }
  >;
  /** The interrupted move's departures, and their `--fade` as they stood. */
  readonly ghosts: { readonly el: SVGElement; readonly fade: string } | null;
  /** How far in the interrupted move's guides, loops and captions had faded, by `fadeKey`. */
  readonly faded: ReadonlyMap<string, number>;
};

/** What `Flight.fading` names the guides, the loops and a line's caption by. */
const fadeKey = {
  guides: "guides",
  loops: "loops",
  caption: (key: string) => `caption:${key}`,
} as const;

const svgIn = (root: Element, selector: string) =>
  [...root.querySelectorAll(selector)].filter(
    (el): el is SVGElement => el instanceof SVGElement,
  );

const svgAt = (root: Element, selector: string) => svgIn(root, selector)[0];

/** The path a link draws, not the wide one it is hovered by. */
const strokeOf = (link: Element) => svgAt(link, "path:not(.link-hit)");

const readSpots = (root: Element) =>
  new Map(
    svgIn(root, ".nodes > [data-id]").flatMap(
      (el): [string, Drawn<Point>][] => {
        const at = parseTranslate(el.getAttribute("transform"));
        const id = el.dataset.id;
        return at === null || id === undefined ? [] : [[id, { at, el }]];
      },
    ),
  );

const readLines = (root: Element) =>
  new Map(
    svgIn(root, ".links > [data-key]").flatMap(
      (el): [string, Drawn<Segment>][] => {
        const at = parseLine(strokeOf(el)?.getAttribute("d") ?? null);
        const key = el.dataset.key;
        return at === null || key === undefined ? [] : [[key, { at, el }]];
      },
    ),
  );

/** The sum of the `translate`s of `el`'s groups below `layer`. */
const shiftOfGroups = (el: Element, layer: Element): Point => {
  const parent = el.parentElement;
  if (parent === null || parent === layer) return ORIGIN;
  const own = parseTranslate(parent.getAttribute("transform")) ?? ORIGIN;
  const above = shiftOfGroups(parent, layer);
  return { x: own.x + above.x, y: own.y + above.y };
};

const sameCamera = (a: Camera, b: Camera) =>
  a.focus === b.focus && a.k === b.k && a.tx === b.tx && a.ty === b.ty;

const insetsOf = (args: SceneArgs) => ({
  top: 0,
  bottom: 0,
  left: 0,
  right: args.right,
});

/** Where the minimap's pointer puts the rectangle's centre, in graph units. */
const minimapTarget = (
  press: { readonly at: (x: number, y: number) => Point; readonly grab: Point },
  x: number,
  y: number,
): Point => {
  const point = press.at(x, y);
  return { x: point.x - press.grab.x, y: point.y - press.grab.y };
};

/**
 * Drives the canvas outside the view: the camera is a transform on the
 * `.scene` group (the SVG's viewBox stays the fitted view), wheel and drag
 * move it once per frame without a render, and a focus or filter change plays
 * from what was drawn to what the view just rendered. The view's attributes are never
 * rewritten except the minimap's outline during a gesture, which the next
 * render brings back in step.
 */
export const makeSceneMotion = (
  canvas: HTMLElement,
  initial: SceneArgs,
  emit: (event: SceneEvent) => void,
) => {
  let args = initial;
  let camera = initial.camera;
  let spots = readSpots(canvas);
  let lines = readLines(canvas);
  let flight: Flight | null = null;
  let frame: number | null = null;
  let settle: ReturnType<typeof setTimeout> | null = null;
  let wheel: { x: number; y: number; delta: number } | null = null;
  let pan: Point | null = null;
  let drag: { x: number; y: number; moved: number; panning: boolean } | null =
    null;
  /** A press on the minimap: where the pointer sits in its graph units, and where it holds the rectangle. */
  let mini: {
    readonly el: HTMLElement;
    readonly at: (x: number, y: number) => Point;
    readonly grab: Point;
  } | null = null;
  /** Where the minimap's pointer wants the rectangle's centre, until the next frame. */
  let miniAt: Point | null = null;
  let swallowClick = false;
  /** The cameras last reported, whose echoes in the args are not commands. */
  let emitted: readonly Camera[] = [];
  let reported = 0;

  const reduced = () =>
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const timing = (): KeyframeAnimationOptions => {
    const style = getComputedStyle(canvas);
    return {
      duration: parseDuration(
        style.getPropertyValue("--move-duration"),
        MOVE_FALLBACK,
      ),
      easing: style.getPropertyValue("--move-ease").trim() || "ease",
    };
  };

  const targetScene = () =>
    sceneOf(args.fit, args.size, insetsOf(args), camera);

  /** How far the running move has come, eased. */
  const progress = (flying: Flight) =>
    flying.clock.playState === "running"
      ? (flying.clock.effect?.getComputedTiming().progress ?? 1)
      : 1;

  const sceneNow = () =>
    flight === null
      ? targetScene()
      : mixAffine(flight.scene.from, flight.scene.to, progress(flight));

  const spotsNow = () => {
    const flying = flight;
    const t = flying === null ? 1 : progress(flying);
    return new Map(
      [...spots].map(([id, drawn]): [string, Point] => {
        const move = flying?.spots.get(id);
        return [
          id,
          move === undefined || flying === null
            ? drawn.at
            : tweenPoint(flying.scene, move.from, move.to, t),
        ];
      }),
    );
  };

  const linesNow = () => {
    const flying = flight;
    const t = flying === null ? 1 : progress(flying);
    return new Map(
      [...lines].map(([key, drawn]): [string, Segment] => {
        const move = flying?.lines.get(key);
        return [
          key,
          move === undefined || flying === null
            ? drawn.at
            : tweenSegment(flying.scene, move.from, move.to, t),
        ];
      }),
    );
  };

  /** Ends the running move where it was heading; `keep` leaves its departures for the next move. */
  const land = (keep = false) => {
    if (flight === null) return;
    for (const animation of flight.animations) animation.cancel();
    if (!keep) flight.ghosts?.remove();
    flight = null;
  };

  const paint = (outline: boolean) => {
    const scene = targetScene();
    const el = svgAt(canvas, ".scene");
    if (el !== undefined) el.style.transform = sceneText(scene);
    if (!outline) return;
    const box = visibleBox(args.fit, scene);
    const rect = svgAt(canvas, ".minimap-view");
    if (rect === undefined) return;
    rect.setAttribute("x", box.x.toFixed(1));
    rect.setAttribute("y", box.y.toFixed(1));
    rect.setAttribute("width", box.width.toFixed(1));
    rect.setAttribute("height", box.height.toFixed(1));
  };

  /**
   * Clones of what the new focus no longer draws, fading where they stood,
   * with the departures of a move this one interrupted. `follow` gets each
   * departing line's stroke, where it stands in the scene and the shift its
   * groups give it, so it can ride on its nodes.
   */
  const leave = (
    was: Was,
    anchor: Point,
    follow: (key: string, stroke: SVGElement, line: Segment, by: Point) => void,
  ) => {
    const layer = svgAt(canvas, ".ghosts");
    const gone = [
      ...[...was.lines].filter(([key]) => !lines.has(key)),
      ...[...was.spots].filter(([id]) => !spots.has(id)),
    ];
    if (layer === undefined || (gone.length === 0 && was.ghosts === null)) {
      was.ghosts?.el.remove();
      return null;
    }
    const group = document.createElementNS(SVG, "g");
    group.setAttribute("class", "departures");
    group.setAttribute(
      "transform",
      `translate(${(-anchor.x).toFixed(1)} ${(-anchor.y).toFixed(1)})`,
    );
    for (const [key, drawn] of gone) {
      const copy = drawn.el.cloneNode(true);
      if (!(copy instanceof SVGElement)) continue;
      copy.removeAttribute("tabindex");
      // A move this one interrupted left them part-way: clone them there.
      const at = was.at.get(key);
      if (was.spots.has(key) && at !== undefined)
        copy.setAttribute(
          "transform",
          `translate(${at.x.toFixed(1)} ${at.y.toFixed(1)})`,
        );
      const line = was.lineAt.get(key);
      if (was.lines.has(key) && line !== undefined)
        for (const path of svgIn(copy, "path"))
          path.setAttribute("d", lineText(line));
      const arrived = was.arrived.get(key);
      if (arrived !== undefined)
        copy.style.setProperty("--fade", arrived.fade.toFixed(2));
      group.appendChild(copy);
    }
    if (was.ghosts !== null) {
      was.ghosts.el.style.setProperty("--fade", was.ghosts.fade);
      group.appendChild(was.ghosts.el);
    }
    layer.appendChild(group);
    // Every departing line, this move's and those an interrupted move left.
    for (const copy of svgIn(group, "[data-key]")) {
      const stroke = strokeOf(copy);
      const key = copy.dataset.key;
      const drawn = parseLine(stroke?.getAttribute("d") ?? null);
      if (stroke === undefined || key === undefined || drawn === null) continue;
      const by = shiftOfGroups(copy, layer);
      follow(key, stroke, shiftSegment(drawn, minus(ORIGIN, by)), by);
    }
    return group;
  };

  /**
   * Plays from what was on screen to what the view just drew. A new focus
   * (`moved`) anchors the old places on its old place; otherwise (new filters
   * around the same focus, or a move the view redrew under, such as a resize
   * part-way) the places stay where they are.
   */
  const refocus = (was: Was, moved: boolean) => {
    const scene = svgAt(canvas, ".scene");
    if (scene === undefined) return;
    const options = timing();
    const anchor = moved ? (was.at.get(args.focus) ?? ORIGIN) : ORIGIN;
    const to = targetScene();
    const from = startScene({
      from: was.args.fit,
      fromSize: was.args.size,
      to: args.fit,
      toSize: args.size,
      current: was.scene,
      anchor,
    });
    const path = { from, to };
    const clock = scene.animate(
      { transform: [sceneText(from), sceneText(to)] },
      options,
    );
    const animations = [clock];
    // Fades run on the registered `--fade` number that `opacity` reads, not
    // on `opacity`: an opacity animation gives every element its own
    // compositor layer, drawn a fraction of a pixel off while it runs.
    const fadeIn = (el: Element | undefined, from = 0) => {
      if (el !== undefined)
        animations.push(el.animate({ "--fade": [from, 1] }, options));
    };
    const arriving = new Map<string, number>();
    const fading = new Map<string, number>();
    /** Fades `el` in as a whole, on from where the interrupted move left it. */
    const fadeWhole = (key: string, el: Element | undefined) => {
      if (el === undefined) return;
      const from = was.faded.get(key) ?? 0;
      fading.set(key, from);
      fadeIn(el, from);
    };
    /** An arrival of the move this one interrupted fades on from where it was. */
    const fadeOn = (key: string, el: Element) => {
      const from = was.arrived.get(key);
      if (from === undefined) return;
      arriving.set(key, from.fade);
      fadeIn(el, from.fade);
    };
    const spotMoves = new Map<string, { from: Point; to: Point }>();
    /** How far each kept node starts from where it lands. */
    const shifts = new Map<string, Point>();
    /** Arrivals grow in where they land, so only kept nodes shift a line's end. */
    const shiftOf = (id: string) => shifts.get(id) ?? ORIGIN;
    /** A line's `d` running from `start` to `end` as its nodes do. */
    const run = (stroke: SVGElement, start: Segment, end: Segment, by: Point) =>
      stroke.animate(
        {
          d: moments(STEPS).map((t) =>
            pathText(shiftSegment(tweenSegment(path, start, end, t), by)),
          ),
        },
        options,
      );
    for (const [id, drawn] of spots) {
      const old = was.at.get(id);
      if (old === undefined) {
        arriving.set(id, 0);
        animations.push(
          drawn.el.animate(
            [
              {
                "--fade": 0,
                transform: `${translateText(drawn.at)} scale(${ARRIVE_SCALE})`,
                offset: 0,
              },
              { "--fade": 1, transform: translateText(drawn.at), offset: 1 },
            ],
            options,
          ),
        );
        continue;
      }
      fadeOn(id, drawn.el);
      // An arrival the interrupted move was growing grows on from there.
      const grown = was.arrived.get(id);
      const scaleAt = (t: number) =>
        grown === undefined
          ? ""
          : ` scale(${mix(mix(ARRIVE_SCALE, 1, grown.t), 1, t).toFixed(3)})`;
      const start = minus(old, anchor);
      shifts.set(id, minus(start, drawn.at));
      const still = nearPoint(start, drawn.at);
      if (still && grown === undefined) continue;
      if (!still) spotMoves.set(id, { from: start, to: drawn.at });
      animations.push(
        drawn.el.animate(
          {
            transform: moments(STEPS).map(
              (t) =>
                translateText(
                  still ? drawn.at : tweenPoint(path, start, drawn.at, t),
                ) + scaleAt(t),
            ),
          },
          options,
        ),
      );
    }
    const lineMoves = new Map<string, { from: Segment; to: Segment }>();
    for (const [key, drawn] of lines) {
      const old = was.lineAt.get(key);
      if (old === undefined) {
        arriving.set(key, 0);
        fadeIn(drawn.el);
      } else fadeOn(key, drawn.el);
      // A new line between kept nodes (the old focus's lines become the new
      // focus's) starts on their old places and rides on them as it fades in.
      const ends = lineEnds(key, drawn.at, (id) => spots.get(id)?.at);
      const start =
        old !== undefined
          ? shiftSegment(old, anchor)
          : ends === null
            ? drawn.at
            : followSegment(drawn.at, shiftOf(ends[0]), shiftOf(ends[1]));
      const still = nearSegment(start, drawn.at);
      // A caption turns with its line; it fades in where the line lands, and
      // one the interrupted move was fading in fades on, moving or not.
      const caption = fadeKey.caption(key);
      if (old !== undefined && (!still || was.faded.has(caption)))
        fadeWhole(caption, svgAt(drawn.el, "text"));
      if (still) continue;
      lineMoves.set(key, { from: start, to: drawn.at });
      const stroke = strokeOf(drawn.el);
      if (stroke !== undefined)
        animations.push(run(stroke, start, drawn.at, ORIGIN));
    }
    fadeWhole(fadeKey.guides, svgAt(canvas, ".guides"));
    fadeWhole(fadeKey.loops, svgAt(canvas, ".loops"));
    // A departing line rides on the nodes it joined that stay, while it fades.
    const ghosts = leave(was, anchor, (key, stroke, start, by) => {
      const ends = lineEnds(key, start, (id) => {
        const old = was.at.get(id);
        return old === undefined ? undefined : minus(old, anchor);
      });
      if (ends === null) return;
      const end = followSegment(
        start,
        minus(ORIGIN, shiftOf(ends[0])),
        minus(ORIGIN, shiftOf(ends[1])),
      );
      if (!nearSegment(start, end))
        animations.push(run(stroke, start, end, by));
    });
    if (ghosts !== null)
      animations.push(
        ghosts.animate(
          { "--fade": [1, 0] },
          {
            ...options,
            duration: Number(options.duration) * LEAVE_SHARE,
            fill: "forwards",
          },
        ),
      );
    const flying: Flight = {
      clock,
      animations,
      ghosts,
      scene: path,
      spots: spotMoves,
      lines: lineMoves,
      arriving,
      fading,
    };
    flight = flying;
    clock.addEventListener("finish", () => {
      if (flight === flying) land();
    });
  };

  /** Eases the camera to where the view put it (zoom buttons, Fit, Back). */
  const glide = (from: Affine) => {
    const scene = svgAt(canvas, ".scene");
    if (scene === undefined) return;
    const to = targetScene();
    const clock = scene.animate(
      { transform: [sceneText(from), sceneText(to)] },
      timing(),
    );
    const flying: Flight = {
      clock,
      animations: [clock],
      ghosts: null,
      scene: { from, to },
      spots: new Map(),
      lines: new Map(),
      arriving: new Map(),
      fading: new Map(),
    };
    flight = flying;
    clock.addEventListener("finish", () => {
      if (flight === flying) land();
    });
  };

  const gesturing = () =>
    settle !== null || drag?.panning === true || mini !== null;

  const flush = () => {
    frame = null;
    if (wheel === null && pan === null && miniAt === null) return;
    land();
    // A press still short of a pan moves nothing yet.
    if (pan !== null && drag?.panning === true) {
      camera = panBy(camera, pan.x, pan.y);
      pan = null;
    }
    if (miniAt !== null) {
      camera = centreOn(camera, args.fit, args.size, insetsOf(args), miniAt);
      miniAt = null;
    }
    if (wheel !== null) {
      camera = zoomAt(camera, wheel.x, wheel.y, wheelFactor(wheel.delta));
      wheel = null;
      // Often enough that the zoom buttons, Fit and the percentage act on
      // a current camera, seldom enough to stay off the frame's path.
      if (performance.now() - reported >= WHEEL_REPORT) report();
    }
    paint(true);
  };

  /** Tells the Model the camera, unless a pan is about to. */
  const report = () => {
    if (drag?.panning === true || mini !== null) return;
    reported = performance.now();
    emitted = [...emitted.slice(-3), camera];
    emit({ _tag: "Settled", camera });
  };

  const schedule = () => {
    frame ??= requestAnimationFrame(flush);
  };

  const flushNow = () => {
    if (frame !== null) cancelAnimationFrame(frame);
    flush();
  };

  const stopSettle = () => {
    if (settle !== null) clearTimeout(settle);
    settle = null;
  };

  const endDrag = (clicked: boolean, quiet = false) => {
    if (drag === null) return;
    const panned = drag.panning;
    if (panned) flushNow();
    drag = null;
    pan = null;
    if (!panned) return;
    delete canvas.dataset.panning;
    // The click that ends a pan is not a choice.
    swallowClick = clicked;
    if (!quiet) report();
  };

  const endMini = (quiet = false) => {
    if (mini === null) return;
    flushNow();
    delete mini.el.dataset.dragging;
    mini = null;
    miniAt = null;
    if (!quiet) report();
  };

  return {
    /** The view rendered: take its camera, and animate what changed. */
    update: (next: SceneArgs) => {
      // A hover mid-move redraws the same scene: restarting the move would
      // cut its arrivals' fades and its departures' rides short.
      if (flight !== null && sameDrawing(args, next)) {
        args = next;
        return;
      }
      const change = sceneChange(args, next);
      const moved = change === "moved";
      const resized =
        next.size.width !== args.size.width ||
        next.size.height !== args.size.height ||
        next.right !== args.right;
      // A camera that is neither the one last heard nor an echo of the one
      // last reported is a command (zoom buttons, Fit, Back): it ends a
      // gesture rather than losing to it.
      const commanded =
        !sameCamera(next.camera, args.camera) &&
        !emitted.some((sent) => sameCamera(next.camera, sent));
      const flying = flight;
      const departing = flying?.ghosts ?? null;
      const t = flying === null ? 1 : progress(flying);
      const was: Was = {
        args,
        scene: sceneNow(),
        spots,
        lines,
        at: spotsNow(),
        lineAt: linesNow(),
        // As drawn: each fade's way from where it started to 1.
        arrived: new Map(
          [...fadesAt(flying?.arriving ?? new Map(), t)].map(
            ([key, fade]): [string, { fade: number; t: number }] => [
              key,
              { fade, t },
            ],
          ),
        ),
        faded: fadesAt(flying?.fading ?? new Map(), t),
        ghosts:
          departing === null
            ? null
            : {
                el: departing,
                fade: getComputedStyle(departing).getPropertyValue("--fade"),
              },
      };
      // Departures carried into the next move stay where their ride left them.
      for (const stroke of departing === null
        ? []
        : svgIn(departing, "[data-key]").map(strokeOf)) {
        if (stroke === undefined) continue;
        const drawn = parseLine(
          /^path\("(.*)"\)$/.exec(
            getComputedStyle(stroke).getPropertyValue("d"),
          )?.[1] ?? null,
        );
        if (drawn !== null) stroke.setAttribute("d", lineText(drawn));
      }
      land(true);
      // The Model still thinks a pan it was told of is under way.
      const panning = drag?.panning === true || mini !== null;
      if (moved || commanded) {
        stopSettle();
        // A release still to come must not click what is under it.
        endDrag(drag?.panning === true, true);
        endMini(true);
        wheel = null;
      }
      args = next;
      if (!gesturing()) camera = next.camera;
      if (panning && (moved || commanded)) report();
      spots = readSpots(canvas);
      lines = readLines(canvas);
      paint(gesturing());
      // New filters replay like a new focus, but leave a gesture be: its
      // camera is not the Model's yet.
      if (
        !reduced() &&
        (moved ||
          ((change === "refiltered" || flying !== null) && !gesturing()))
      )
        return refocus(was, moved);
      was.ghosts?.el.remove();
      if (reduced()) return;
      if (!resized && !gesturing() && !nearAffine(was.scene, targetScene()))
        glide(was.scene);
    },
    /** A wheel turn of `delta` pixels at a point from the canvas's centre. */
    wheel: (x: number, y: number, delta: number) => {
      wheel = { x, y, delta: (wheel?.delta ?? 0) + delta };
      schedule();
      stopSettle();
      settle = setTimeout(() => {
        settle = null;
        flushNow();
        report();
      }, WHEEL_SETTLE);
    },
    press: (x: number, y: number) => {
      swallowClick = false;
      drag = { x, y, moved: 0, panning: false };
    },
    /**
     * A press on the minimap (`el`): inside the viewport's rectangle it holds
     * the rectangle where the pointer took it, outside it the centre jumps
     * to the pointer. The camera follows the pointer, once per frame.
     */
    minimapPress: (x: number, y: number, el: HTMLElement) => {
      const svg = svgAt(el, "svg");
      const map = svg instanceof SVGSVGElement ? svg.getScreenCTM() : null;
      if (!(svg instanceof SVGSVGElement) || map === null) return;
      const area = svg.viewBox.baseVal;
      const at = (px: number, py: number) =>
        clampPoint(
          { x: area.x, y: area.y, width: area.width, height: area.height },
          { x: (px - map.e) / map.a, y: (py - map.f) / map.d },
        );
      land();
      swallowClick = false;
      endMini(true);
      mini = {
        el,
        at,
        grab: grabOffset(visibleBox(args.fit, targetScene()), at(x, y)),
      };
      el.dataset.dragging = "true";
      emit({ _tag: "Panned" });
      miniAt = minimapTarget(mini, x, y);
      schedule();
    },
    move: (x: number, y: number) => {
      if (mini !== null) {
        miniAt = minimapTarget(mini, x, y);
        schedule();
      }
      if (drag === null) return;
      const dx = x - drag.x;
      const dy = y - drag.y;
      const moved = drag.moved + Math.abs(dx) + Math.abs(dy);
      const starting = !drag.panning && endedPan(moved);
      drag = { x, y, moved, panning: drag.panning || starting };
      pan = { x: (pan?.x ?? 0) + dx, y: (pan?.y ?? 0) + dy };
      if (starting) {
        canvas.dataset.panning = "true";
        emit({ _tag: "Panned" });
      }
      if (drag.panning) schedule();
    },
    release: (clicked: boolean) => {
      endDrag(clicked);
      endMini();
    },
    /**
     * Whether this click ended a pan; asking spends it. Any later press
     * asks too, since a touch or pen drag ends without a click.
     */
    swallows: () => {
      const swallow = swallowClick;
      swallowClick = false;
      return swallow;
    },
    // A wheel turn not yet reported is dropped with the canvas: nothing is
    // left to show it.
    dispose: () => {
      endMini(true);
      land();
      stopSettle();
      if (frame !== null) cancelAnimationFrame(frame);
    },
  };
};
