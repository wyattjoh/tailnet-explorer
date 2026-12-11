import type { Camera, Insets, Size, ViewBox } from "./model.ts";

export type Point = { readonly x: number; readonly y: number };

/** A line's two ends. */
export type Segment = {
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
};

/** A uniform scale then a shift: a point p lands on k * p + (x, y). */
export type Affine = {
  readonly k: number;
  readonly x: number;
  readonly y: number;
};

export const ORIGIN: Point = { x: 0, y: 0 };

/**
 * What a render changed that the scene plays from what was on screen: a new
 * focus (`moved`, old places anchored on the new focus's old place), new
 * filters around the same focus (`refiltered`, places kept), or neither.
 */
export const sceneChange = (
  was: { readonly focus: string; readonly filter: string },
  next: { readonly focus: string; readonly filter: string },
): "moved" | "refiltered" | null =>
  next.focus !== was.focus
    ? "moved"
    : next.filter !== was.filter
      ? "refiltered"
      : null;

/** What a scene is drawn from: the focus, the filters, the fitted view, the canvas and the camera. */
type Drawing = {
  readonly focus: string;
  readonly filter: string;
  readonly fit: ViewBox;
  readonly size: Size;
  readonly right: number;
  readonly camera: Pick<Camera, "focus" | "k" | "tx" | "ty">;
};

/**
 * Whether a render drew the very scene before it, as a hover, a selection or
 * a trace does: a move under way plays on untouched.
 */
export const sameDrawing = (was: Drawing, next: Drawing) =>
  sceneChange(was, next) === null &&
  next.right === was.right &&
  next.size.width === was.size.width &&
  next.size.height === was.size.height &&
  (["x", "y", "width", "height"] as const).every(
    (side) => next.fit[side] === was.fit[side],
  ) &&
  (["focus", "k", "tx", "ty"] as const).every(
    (part) => next.camera[part] === was.camera[part],
  );

export const mix = (a: number, b: number, t: number) => a + (b - a) * t;

export const mixPoint = (a: Point, b: Point, t: number): Point => ({
  x: mix(a.x, b.x, t),
  y: mix(a.y, b.y, t),
});

export const mixAffine = (a: Affine, b: Affine, t: number): Affine => ({
  k: mix(a.k, b.k, t),
  x: mix(a.x, b.x, t),
  y: mix(a.y, b.y, t),
});

export const applyAffine = (m: Affine, p: Point): Point => ({
  x: m.k * p.x + m.x,
  y: m.k * p.y + m.y,
});

/** `inner` first, then `outer`. */
export const compose = (outer: Affine, inner: Affine): Affine => ({
  k: outer.k * inner.k,
  x: outer.k * inner.x + outer.x,
  y: outer.k * inner.y + outer.y,
});

export const invert = (m: Affine): Affine => ({
  k: 1 / m.k,
  x: -m.x / m.k,
  y: -m.y / m.k,
});

export const shiftBy = (p: Point): Affine => ({ k: 1, x: p.x, y: p.y });

export const minus = (a: Point, b: Point): Point => ({
  x: a.x - b.x,
  y: a.y - b.y,
});

export const shiftSegment = (s: Segment, by: Point): Segment => ({
  x1: s.x1 - by.x,
  y1: s.y1 - by.y,
  x2: s.x2 - by.x,
  y2: s.y2 - by.y,
});

const NEAR = 0.05;

/** Whether two places are close enough that moving between them shows nothing. */
export const nearPoint = (a: Point, b: Point) =>
  Math.abs(a.x - b.x) < NEAR && Math.abs(a.y - b.y) < NEAR;

export const nearSegment = (a: Segment, b: Segment) =>
  nearPoint({ x: a.x1, y: a.y1 }, { x: b.x1, y: b.y1 }) &&
  nearPoint({ x: a.x2, y: a.y2 }, { x: b.x2, y: b.y2 });

export const nearAffine = (a: Affine, b: Affine) =>
  Math.abs(a.k - b.k) < 1e-4 && nearPoint(a, b);

/** Graph units to element pixels, for an element of `size` showing `box`. */
export const viewAffine = (box: ViewBox, size: Size): Affine => {
  const k = size.width / box.width;
  return { k, x: -box.x * k, y: -box.y * k };
};

/**
 * The transform that shows `camera` inside an SVG whose viewBox stays the
 * fitted view `fit`: drawing through it matches `viewBoxOf` for that camera.
 */
export const sceneOf = (
  fit: ViewBox,
  size: Size,
  insets: Pick<Insets, "left" | "right" | "top" | "bottom">,
  camera: Pick<Camera, "k" | "tx" | "ty">,
): Affine => {
  const scale = size.width / fit.width;
  // The point the fit centres, which zooming holds still.
  const cx =
    fit.x + (size.width / 2 + (insets.left - insets.right) / 2) / scale;
  const cy =
    fit.y + (size.height / 2 + (insets.top - insets.bottom) / 2) / scale;
  return {
    k: camera.k,
    x: cx * (1 - camera.k) + camera.tx / scale,
    y: cy * (1 - camera.k) + camera.ty / scale,
  };
};

/** The part of the graph a `scene` transform shows through the `fit` viewBox. */
export const visibleBox = (fit: ViewBox, scene: Affine): ViewBox => ({
  x: (fit.x - scene.x) / scene.k,
  y: (fit.y - scene.y) / scene.k,
  width: fit.width / scene.k,
  height: fit.height / scene.k,
});

/** The middle of a box. */
const centreOf = (box: ViewBox): Point => ({
  x: box.x + box.width / 2,
  y: box.y + box.height / 2,
});

/**
 * Where a press on the minimap holds the viewport's rectangle: the offset of
 * the pointer from the rectangle's centre when it lands inside the
 * rectangle (a drag then moves the rectangle by the pointer's delta), and
 * none when it lands outside (the centre jumps to the pointer).
 */
export const grabOffset = (view: ViewBox, point: Point): Point => {
  const centre = centreOf(view);
  const inside =
    point.x >= view.x &&
    point.x <= view.x + view.width &&
    point.y >= view.y &&
    point.y <= view.y + view.height;
  return inside ? { x: point.x - centre.x, y: point.y - centre.y } : ORIGIN;
};

/** A point held inside a box. */
export const clampPoint = (box: ViewBox, point: Point): Point => ({
  x: Math.min(box.x + box.width, Math.max(box.x, point.x)),
  y: Math.min(box.y + box.height, Math.max(box.y, point.y)),
});

/**
 * The camera that centres the part of the graph on screen on `target` (graph
 * units, as the minimap draws them), keeping the zoom: the minimap's point to
 * the main camera. Moving the visible box by d moves the scene by -d * k in
 * graph units, which `sceneOf` takes as `tx / scale` pixels.
 */
export const centreOn = (
  camera: Camera,
  fit: ViewBox,
  size: Size,
  insets: Pick<Insets, "left" | "right" | "top" | "bottom">,
  target: Point,
): Camera => {
  const scene = sceneOf(fit, size, insets, camera);
  const centre = centreOf(visibleBox(fit, scene));
  const scale = size.width / fit.width;
  return {
    ...camera,
    tx: camera.tx - (target.x - centre.x) * scene.k * scale,
    ty: camera.ty - (target.y - centre.y) * scene.k * scale,
  };
};

/**
 * Where a scene starts when the focus moves, so the first frame matches the
 * last one drawn. The old drawing showed `current` through `from`; the new
 * one shows through `to`, with every old place moved by `anchor` (the new
 * focus's old place) so the new focus already sits at its origin.
 */
export const startScene = (options: {
  readonly from: ViewBox;
  readonly fromSize: Size;
  readonly to: ViewBox;
  readonly toSize: Size;
  readonly current: Affine;
  readonly anchor: Point;
}): Affine =>
  compose(
    invert(viewAffine(options.to, options.toSize)),
    compose(
      viewAffine(options.from, options.fromSize),
      compose(options.current, shiftBy(options.anchor)),
    ),
  );

/**
 * Where a point is drawn inside a moving scene at `t`, so that on screen it
 * runs straight from its start to its end while the scene pans and zooms
 * under it. Mixing the point and the scene separately would bend its path.
 */
export const tweenPoint = (
  scene: { readonly from: Affine; readonly to: Affine },
  from: Point,
  to: Point,
  t: number,
): Point =>
  applyAffine(
    invert(mixAffine(scene.from, scene.to, t)),
    mixPoint(applyAffine(scene.from, from), applyAffine(scene.to, to), t),
  );

/** `tweenPoint` for both ends of a line. */
export const tweenSegment = (
  scene: { readonly from: Affine; readonly to: Affine },
  from: Segment,
  to: Segment,
  t: number,
): Segment => {
  const a = tweenPoint(
    scene,
    { x: from.x1, y: from.y1 },
    { x: to.x1, y: to.y1 },
    t,
  );
  const b = tweenPoint(
    scene,
    { x: from.x2, y: from.y2 },
    { x: to.x2, y: to.y2 },
    t,
  );
  return { x1: a.x, y1: a.y, x2: b.x, y2: b.y };
};

/**
 * Which node each end of a line (`pairKey`, `a\nb`) sits on: the pairing
 * that puts the ends nearest the nodes' places `at`. A key that is not a
 * pair (a "+N" marker's line) names no ends.
 */
export const lineEnds = (
  key: string,
  line: Segment,
  at: (id: string) => Point | undefined,
): readonly [string, string] | null => {
  const ids = key.split("\n");
  const [a, b] = ids;
  if (ids.length !== 2 || a === undefined || b === undefined) return null;
  const pa = at(a);
  const pb = at(b);
  const gap = (p: Point | undefined, x: number, y: number) =>
    p === undefined ? 0 : Math.hypot(p.x - x, p.y - y);
  const straight = gap(pa, line.x1, line.y1) + gap(pb, line.x2, line.y2);
  const crossed = gap(pa, line.x2, line.y2) + gap(pb, line.x1, line.y1);
  return straight <= crossed ? [a, b] : [b, a];
};

/** A line with each end moved by its own shift, as its nodes move. */
export const followSegment = (
  line: Segment,
  first: Point,
  second: Point,
): Segment => ({
  x1: line.x1 + first.x,
  y1: line.y1 + first.y,
  x2: line.x2 + second.x,
  y2: line.y2 + second.y,
});

/**
 * Where fades that started at `starts` (each a `--fade` from 0 to 1) stand
 * `t` of the way through a move: an interrupted move's fades carry on from
 * these rather than from 0.
 */
export const fadesAt = (
  starts: ReadonlyMap<string, number>,
  t: number,
): Map<string, number> =>
  new Map([...starts].map(([key, from]) => [key, mix(from, 1, t)]));

/** `steps + 1` evenly spaced moments from 0 to 1, for keyframes. */
export const moments = (steps: number): readonly number[] =>
  Array.from({ length: steps + 1 }, (_, i) => i / steps);

const NUMBER = String.raw`(-?\d*\.?\d+(?:e[-+]?\d+)?)`;
const TRANSLATE = new RegExp(`^translate\\(${NUMBER}[ ,]+${NUMBER}\\)`);
const LINE = new RegExp(
  String.raw`^M\s*${NUMBER}[ ,]+${NUMBER}\s*L\s*${NUMBER}[ ,]+${NUMBER}$`,
);

/** The place in a `translate(x y)` transform attribute. */
export const parseTranslate = (text: string | null): Point | null => {
  const found = TRANSLATE.exec(text ?? "");
  return found === null ? null : { x: Number(found[1]), y: Number(found[2]) };
};

/** The ends of a straight `Mx yLx y` path, as written or as computed (`M x y L x y`). */
export const parseLine = (text: string | null): Segment | null => {
  const found = LINE.exec(text ?? "");
  return found === null
    ? null
    : {
        x1: Number(found[1]),
        y1: Number(found[2]),
        x2: Number(found[3]),
        y2: Number(found[4]),
      };
};

/** A CSS time (`320ms`, `0.3s`) in milliseconds, or `fallback`. */
export const parseDuration = (text: string, fallback: number): number => {
  const found = /^\s*(\d*\.?\d+)(ms|s)\s*$/.exec(text);
  if (found === null) return fallback;
  return Number(found[1]) * (found[2] === "s" ? 1000 : 1);
};

/** A place as a CSS transform. */
export const translateText = (p: Point) =>
  `translate(${p.x.toFixed(2)}px, ${p.y.toFixed(2)}px)`;

/** A scene as a CSS transform. */
export const sceneText = (m: Affine) =>
  `translate(${m.x.toFixed(3)}px, ${m.y.toFixed(3)}px) scale(${m.k.toFixed(5)})`;

/** A line as a path's `d` attribute. */
export const lineText = (s: Segment) =>
  `M${s.x1.toFixed(2)} ${s.y1.toFixed(2)}L${s.x2.toFixed(2)} ${s.y2.toFixed(2)}`;

/** A line as a CSS `d` value. */
export const pathText = (s: Segment) => `path("${lineText(s)}")`;
