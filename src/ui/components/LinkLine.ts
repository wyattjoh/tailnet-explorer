import type { Html } from "effect/ui/html";

export type LinkKind =
  | "all"
  | "ports"
  | "service"
  | "ssh"
  | "internet"
  | "funnel"
  | "hosts"
  | "more";
export type LinkDir = "out" | "in" | "both" | "host";
/** How a line is lit: as a source or destination of what is traced, or just lit. */
export type LinkLit = "src" | "dst" | "lit";

const ARROW = "link-arrow";

/** The arrowhead every `LinkLine` in the same SVG points to; it takes the line's colour. */
export const LinkMarkers = <M>(h: Html.H<M>) =>
  h.defs.children(
    h.marker
      .id(ARROW)
      .attrs({
        viewBox: "0 0 10 10",
        refX: "10",
        refY: "5",
        markerWidth: "9",
        markerHeight: "9",
        markerUnits: "userSpaceOnUse",
        orient: "auto-start-reverse",
      })
      .children(h.path.class("link-arrow").attr("d", "M0 0L10 5L0 10z")),
  );

/**
 * The focus's own access to itself: a looped arrow above its disc of radius
 * `r`, turned `turn` degrees (into the widest gap between its neighbours)
 * and labelled with its ports. `flip` keeps the label upright.
 */
export const SelfLoop = <M>(
  h: Html.H<M>,
  options: {
    readonly key: string;
    readonly r: number;
    readonly turn: number;
    readonly flip: boolean;
    readonly label: string;
  },
) => {
  const { r } = options;
  const y = -r * 2.2;
  return h.g
    .key(options.key)
    .attr("transform", `rotate(${options.turn.toFixed(1)})`)
    .children(
      h.path
        .class("link-loop")
        .attr(
          "d",
          `M${-r * 0.5} ${-r * 0.87}C${-r * 1.1} ${-r * 2.6} ${r * 1.1} ${-r * 2.6} ${r * 0.5} ${-r * 0.87}`,
        )
        .attr("marker-end", `url(#${ARROW})`),
      h.svgText
        .class("link-loop-label")
        .attrs({ x: "0", y: String(y), "text-anchor": "middle" })
        .attr("transform", options.flip ? `rotate(180 0 ${y - 4})` : undefined)
        .children(options.label),
    );
};

/**
 * A line between two points: colour by direction, width and dash pattern by
 * kind, an arrowhead at each end that points that way, and an optional
 * caption laid along it. Needs `LinkMarkers` in the same SVG for arrowheads.
 * With `onClick` the line is interactive: a wide invisible hit area, hover
 * (`onEnter` gets the pointer's position) and click.
 */
export const LinkLine = <M>(
  h: Html.H<M>,
  options: {
    readonly key: string;
    readonly kind: LinkKind;
    readonly dir: LinkDir;
    readonly tier: "primary" | "outer" | "far" | "more";
    readonly x1: number;
    readonly y1: number;
    readonly x2: number;
    readonly y2: number;
    readonly forward: boolean;
    readonly backward: boolean;
    readonly label: {
      readonly text: string;
      readonly full: string;
      readonly x: number;
      readonly y: number;
      readonly deg: number;
    } | null;
    readonly lit?: LinkLit | undefined;
    readonly selected?: boolean | undefined;
    readonly onClick?: (() => M) | undefined;
    readonly onEnter?: ((point: { x: number; y: number }) => M) | undefined;
    readonly onLeave?: (() => M) | undefined;
  },
) => {
  const d = `M${options.x1.toFixed(1)} ${options.y1.toFixed(1)}L${options.x2.toFixed(1)} ${options.y2.toFixed(1)}`;
  const { onClick, onEnter, onLeave } = options;
  const line = h.g
    .key(options.key)
    .class("link")
    .attr("data-key", options.key)
    .attr("data-kind", options.kind)
    .attr("data-dir", options.dir)
    .attr("data-tier", options.tier)
    .attr("data-lit", options.lit)
    .attr("data-selected", options.selected === true ? "true" : undefined)
    .children(
      onClick === undefined ? null : h.path.class("link-hit").attr("d", d),
      h.path
        .attr("d", d)
        .attr("marker-end", options.forward ? `url(#${ARROW})` : undefined)
        .attr("marker-start", options.backward ? `url(#${ARROW})` : undefined),
      options.label === null
        ? null
        : h.svgText
            .attrs({
              x: "0",
              y: "-5",
              "text-anchor": "middle",
              transform: `translate(${options.label.x.toFixed(1)} ${options.label.y.toFixed(1)}) rotate(${options.label.deg.toFixed(1)})`,
            })
            .attr("data-full", options.label.full)
            .children(options.label.text),
    );
  const clickable = onClick === undefined ? line : line.on("click", onClick());
  const entered =
    onEnter === undefined
      ? clickable
      : clickable.on("pointerenter", ({ x, y, pointerType }) =>
          pointerType === "touch" ? undefined : onEnter({ x, y }),
        );
  return onLeave === undefined
    ? entered
    : entered.on("pointerleave", onLeave());
};
