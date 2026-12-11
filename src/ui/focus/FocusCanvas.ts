import { Mount } from "effect/ui";
import type { Html } from "effect/ui/html";
import {
  Badge,
  Button,
  Cluster,
  FAMILY_LABELS,
  GraphNode,
  LinkLine,
  LinkMarkers,
  MoreNode,
  SelfLoop,
  Text,
  ZoomControls,
} from "../components/index.ts";
import type { GraphData } from "../graph-schema.ts";
import type { DiffIndex, EdgeSide } from "../previews/changes/diff.ts";
import {
  boundsOf,
  familyOf,
  isMore,
  loopOf,
  type Index,
  type Layout,
  type Line,
} from "./layout.ts";
import type { TipView } from "./chain.ts";
import { LineTip } from "./LineTip.ts";
import type { Lit } from "./lit.ts";
import type { Camera, Size, ViewBox } from "./model.ts";
import { WatchCanvas, type CanvasEvent } from "./WatchCanvas.ts";

type Node = GraphData["nodes"][number];

const statusOf = (node: Node) =>
  node.kind === "internet" || node.status === "service"
    ? "none"
    : node.status === "online"
      ? "ok"
      : "offline";

const familyOfSpot = (index: Index, id: string) => {
  const node = index.nodes.get(id);
  return node === undefined ? "other" : familyOf(node);
};

const viewBoxText = (box: ViewBox) =>
  [box.x, box.y, box.width, box.height].map((n) => n.toFixed(1)).join(" ");

/**
 * The removed pairs worth drawing, one per pair of ends: both ends
 * on screen, and touching the focus or a parent and its kid.
 */
export const removedPairs = (
  diff: DiffIndex,
  layout: Layout,
  focus: string,
): { a: string; b: string; sides: EdgeSide[] }[] => {
  const shown = new Set(
    layout.spots.filter((spot) => !isMore(spot.id)).map((spot) => spot.id),
  );
  const parents = layout.tree.parents;
  const pairs = new Map<string, { a: string; b: string; sides: EdgeSide[] }>();
  for (const side of diff.diff.edges.removed) {
    const [a, b] = [side.from, side.to].toSorted();
    if (a === undefined || b === undefined || a === b) continue;
    if (!shown.has(a) || !shown.has(b)) continue;
    const near =
      a === focus ||
      b === focus ||
      parents.get(a) === b ||
      parents.get(b) === a;
    if (!near) continue;
    const key = `${a}|${b}`;
    const pair = pairs.get(key) ?? { a, b, sides: [] };
    pair.sides.push(side);
    pairs.set(key, pair);
  }
  return [...pairs.values()];
};

const RemovedLine = <M>(
  h: Html.H<M>,
  layout: Layout,
  focus: string,
  pair: { a: string; b: string; sides: readonly EdgeSide[] },
) => {
  const at = new Map(layout.spots.map((spot) => [spot.id, spot]));
  const a = at.get(pair.a);
  const b = at.get(pair.b);
  if (a === undefined || b === undefined) return null;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy) || 1;
  const ux = dx / length;
  const uy = dy / length;
  const forward = pair.sides.some((side) => side.from === pair.a);
  const backward = pair.sides.some((side) => side.from === pair.b);
  const touches = pair.a === focus || pair.b === focus;
  const outward = pair.a === focus ? forward : backward;
  const inward = pair.a === focus ? backward : forward;
  return LinkLine(h, {
    key: `removed:${pair.a}|${pair.b}`,
    kind: pair.sides[0]?.kind ?? "all",
    dir: !touches ? "out" : outward && inward ? "both" : outward ? "out" : "in",
    tier: touches ? "primary" : a.ring === 3 || b.ring === 3 ? "far" : "outer",
    x1: a.x + ux * (a.r + 4),
    y1: a.y + uy * (a.r + 4),
    x2: b.x - ux * (b.r + 4),
    y2: b.y - uy * (b.r + 4),
    forward,
    backward,
    label: null,
  }).attr("data-change", "removed");
};

const TICKS = Array.from({ length: 72 }, (_, i) => i * 5);

/** Background texture: a grid of small dots in scene space, so it pans and zooms with the graph. */
const DotGrid = <M>(h: Html.H<M>) =>
  h.g
    .key("texture")
    .class("texture")
    .attr("aria-hidden", "true")
    .children(
      h.defs.children(
        h.pattern
          .id(DOT_PATTERN)
          .attrs({
            width: String(DOT_SPACING),
            height: String(DOT_SPACING),
            patternUnits: "userSpaceOnUse",
          })
          .children(
            h.circle.class("texture-dot").attrs({
              cx: String(DOT_SPACING / 2),
              cy: String(DOT_SPACING / 2),
              r: "1.6",
            }),
          ),
      ),
      h.rect.attrs({
        x: String(-DOT_EXTENT),
        y: String(-DOT_EXTENT),
        width: String(DOT_EXTENT * 2),
        height: String(DOT_EXTENT * 2),
        fill: `url(#${DOT_PATTERN})`,
      }),
    );

const DOT_PATTERN = "canvas-dots";
/** Distance between dots, in scene units. */
const DOT_SPACING = 40;
/** Half the side of the textured square, far past any reachable pan. */
const DOT_EXTENT = 20_000;

/** The ring guides: a circle per ring and the instrument ticks just inside ring 1. */
const Guides = <M>(h: Html.H<M>, rings: readonly number[], r1: number) =>
  h.g
    .key("guides")
    .class("guides")
    .children(
      rings
        .filter((r) => r >= 1)
        .map((r) =>
          h.circle.key(`ring:${r}`).class("guide").attr("r", r.toFixed(1)),
        ),
      r1 < 1
        ? null
        : h.path.class("ticks").attr(
            "d",
            TICKS.map((deg) => {
              const a = (deg * Math.PI) / 180;
              const inner = r1 - (deg % 30 === 0 ? 12 : 5);
              return `M${(inner * Math.cos(a)).toFixed(1)} ${(inner * Math.sin(a)).toFixed(1)}L${(r1 * Math.cos(a)).toFixed(1)} ${(r1 * Math.sin(a)).toFixed(1)}`;
            }).join(""),
          ),
    );

/** The minimap's width in pixels, which scales its dots. */
const MINIMAP_WIDTH = 220;
const MINIMAP_PAD = 20;

/**
 * The whole layout in a small box, with the visible part outlined. Pressing
 * or dragging on it pans the camera (`WatchCanvas`).
 */
const Minimap = <M>(
  h: Html.H<M>,
  options: {
    index: Index;
    focus: string;
    layout: Layout;
    lines: readonly Line[];
    view: ViewBox;
  },
) => {
  const spots = options.layout.spots.filter((spot) => !isMore(spot.id));
  const box = boundsOf(spots);
  const width = box.maxX - box.minX + MINIMAP_PAD * 2;
  const unit = width / MINIMAP_WIDTH;
  const at = new Map(spots.map((spot) => [spot.id, spot]));
  return h.div.class("minimap").children(
    h.svg
      .attrs({
        viewBox: [
          box.minX - MINIMAP_PAD,
          box.minY - MINIMAP_PAD,
          width,
          box.maxY - box.minY + MINIMAP_PAD * 2,
        ]
          .map((n) => n.toFixed(1))
          .join(" "),
        role: "img",
        "aria-label": "Map",
      })
      .children(
        [options.layout.r1, options.layout.r2, options.layout.r3]
          .filter((r) => r >= 1)
          .map((r) =>
            h.circle
              .key(`mini-ring:${r}`)
              .class("minimap-ring")
              .attr("r", r.toFixed(1)),
          ),
        options.lines.flatMap((line) => {
          const a = at.get(line.a);
          const b = at.get(line.b);
          return a === undefined || b === undefined
            ? []
            : [
                h.path
                  .key(`mini:${line.key}`)
                  .class("minimap-edge")
                  .attr(
                    "data-near",
                    line.a === options.focus || line.b === options.focus
                      ? "true"
                      : undefined,
                  )
                  .attr(
                    "d",
                    `M${a.x.toFixed(1)} ${a.y.toFixed(1)}L${b.x.toFixed(1)} ${b.y.toFixed(1)}`,
                  ),
              ];
        }),
        spots.map((spot) =>
          h.circle
            .key(spot.id)
            .class("minimap-dot")
            .attr("data-family", familyOfSpot(options.index, spot.id))
            .attr("data-focus", spot.id === options.focus ? "true" : undefined)
            .attrs({
              cx: spot.x.toFixed(1),
              cy: spot.y.toFixed(1),
              r: Math.max(spot.r, 2.4 * unit).toFixed(1),
            }),
        ),
        h.rect.class("minimap-view").attrs({
          x: options.view.x.toFixed(1),
          y: options.view.y.toFixed(1),
          width: options.view.width.toFixed(1),
          height: options.view.height.toFixed(1),
        }),
      ),
  );
};

/**
 * The radial Focus: the focus at the centre, ring 1 around it and, on rings
 * 2 and 3, each outbound node's own reach beyond, with lines coloured by direction and a
 * minimap. The SVG's viewBox is always the fitted view `fit`; the camera is
 * a transform `WatchCanvas` keeps on the `scene` group, which also plays
 * focus moves, so pan and zoom need no render. `view` is what the camera
 * shows, for the minimap. The layers are keyed so a layer that comes or goes
 * (the self-loop) never shifts another's elements.
 * `lit` is what hover or a trace lights (everything else dims); the hover and
 * click handlers report which node or line the pointer is on.
 */
export const FocusCanvas = <M>(
  h: Html.H<M>,
  options: {
    readonly index: Index;
    /** The reach a node's description counts, when the drawn index holds less (Changes mode). */
    readonly reach?: Index["reach"] | undefined;
    readonly focus: string;
    /** The filters that decide which nodes show (`filterKey`): a change replays the scene. */
    readonly filter: string;
    readonly layout: Layout;
    readonly lines: readonly Line[];
    readonly fit: ViewBox;
    readonly view: ViewBox;
    readonly size: Size;
    /** The width kept clear for the minimap at the canvas's right. */
    readonly right: number;
    readonly camera: Camera;
    /** The zoom controls under the minimap. */
    readonly zoom: {
      readonly percent: number;
      readonly onZoomOut: () => M;
      readonly onZoomIn: () => M;
      readonly onFit: () => M;
    };
    readonly lit: Lit | null;
    readonly selectedLine: string | null;
    readonly tip: {
      readonly x: number;
      readonly y: number;
      readonly view: TipView;
    } | null;
    readonly trace: {
      readonly title: string;
      readonly sources: number;
      readonly destinations: number;
      readonly onClear: () => M;
    } | null;
    readonly onCanvas: (event: CanvasEvent) => M;
    readonly onNode: (id: string) => M;
    readonly onNodeEnter: (id: string) => M;
    readonly onNodeLeave: () => M;
    readonly onLine: (key: string) => M;
    readonly onLineEnter: (key: string, point: { x: number; y: number }) => M;
    readonly onLineLeave: () => M;
    /** The preview's diff in Changes mode: line changes and lost pairs. */
    readonly diff?: DiffIndex | undefined;
  },
) => {
  const { index, layout, diff } = options;
  const removed =
    diff === undefined ? [] : removedPairs(diff, layout, options.focus);
  const loop = loopOf(index, options.focus, layout);
  const name = (id: string) => index.nodes.get(id)?.name ?? id;
  return h.div
    .class("canvas")
    .onMount(
      WatchCanvas({
        focus: options.focus,
        filter: options.filter,
        fit: options.fit,
        size: options.size,
        right: options.right,
        camera: options.camera,
      }).pipe(Mount.map(options.onCanvas)),
    )
    .children(
      h.svg
        .class("canvas-svg")
        .attrs({
          viewBox: viewBoxText(options.fit),
          role: "group",
          "aria-label": `Access around ${name(options.focus)}`,
        })
        .attr("data-tracing", options.lit === null ? undefined : "true")
        .children(
          LinkMarkers(h),
          h.g.class("scene").children(
            DotGrid(h),
            Guides(h, [layout.r1, layout.r2, layout.r3], layout.r1),
            h.g.key("ghosts").class("ghosts").attr("aria-hidden", "true"),
            // Lost pairs, under the live lines and out of the motion.
            h.g
              .key("removed")
              .class("links-removed")
              .attr("aria-hidden", "true")
              .children(
                removed.map((pair) =>
                  RemovedLine(h, layout, options.focus, pair),
                ),
              ),
            h.g
              .key("links")
              .class("links")
              .children(
                options.lines.map((line) =>
                  LinkLine(h, {
                    ...line,
                    lit: options.lit?.lines.get(line.key),
                    selected: line.key === options.selectedLine,
                    ...(line.kind === "more"
                      ? {}
                      : {
                          onClick: () => options.onLine(line.key),
                          onEnter: (point: { x: number; y: number }) =>
                            options.onLineEnter(line.key, point),
                          onLeave: () => options.onLineLeave(),
                        }),
                  }).attr(
                    "data-change",
                    line.kind === "more"
                      ? undefined
                      : diff?.line(line.a, line.b),
                  ),
                ),
              ),
            loop === null
              ? null
              : h.g
                  .key("loops")
                  .class("loops")
                  .children(SelfLoop(h, { key: "loop", ...loop })),
            h.g
              .key("nodes")
              .class("nodes")
              .children(
                layout.spots.flatMap((spot) => {
                  const node = index.nodes.get(spot.id);
                  if (isMore(spot.id))
                    return [
                      MoreNode(h, {
                        id: spot.id,
                        count: spot.count,
                        description: `${spot.count} more destinations of ${name(spot.parent)}; focus it`,
                        x: spot.x,
                        y: spot.y,
                        far: spot.ring === 3,
                        onClick: () => options.onNode(spot.parent),
                      }),
                    ];
                  if (node === undefined) return [];
                  const family = familyOf(node);
                  return [
                    GraphNode(h, {
                      id: spot.id,
                      family,
                      type: node.type,
                      label: spot.label,
                      caption: spot.caption,
                      description: `${node.name}, ${FAMILY_LABELS[family].toLowerCase()}, reaches ${(options.reach ?? index.reach).outbound.get(spot.id)?.size ?? 0} destinations`,
                      x: spot.x,
                      y: spot.y,
                      r: spot.r,
                      ring: spot.ring,
                      status: statusOf(node),
                      lit: options.lit?.nodes.get(spot.id),
                      onClick: () => options.onNode(spot.id),
                      onEnter: () => options.onNodeEnter(spot.id),
                      onLeave: () => options.onNodeLeave(),
                    }),
                  ];
                }),
              ),
          ),
        ),
      // The minimap, and the zoom controls right under it.
      h.div.class("canvas-hud").children(
        Minimap(h, {
          index,
          focus: options.focus,
          layout,
          lines: options.lines,
          view: options.view,
        }),
        ZoomControls(h, options.zoom),
      ),
      options.trace === null
        ? null
        : Cluster(h)
            .class("canvas-trace")
            .children(
              Text(h, { variant: "mono" }).children(options.trace.title),
              Badge(h, { label: `${options.trace.sources} sources` }).attr(
                "data-role",
                "src",
              ),
              Badge(h, {
                label: `${options.trace.destinations} destinations`,
              }).attr("data-role", "dst"),
              Button(h, {
                label: "Clear",
                variant: "compact",
                onClick: options.trace.onClear,
              }),
            ),
      options.tip === null ? null : LineTip(h, options.tip),
    );
};
