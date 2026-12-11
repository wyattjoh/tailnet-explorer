import type { Html } from "effect/ui/html";
import type { Family } from "./FamilyChip.ts";
import { iconForType, iconShapes } from "./Icon.ts";

/** How a node is lit: a source, a destination, both, or only an end of a hovered line. */
export type NodeLit = "src" | "dst" | "both" | "end";

/**
 * A node on the canvas, keyed by `id` (also its `data-id`): a disc in its family's colour with its device-kind icon, a
 * status dot, its name, and a caption under it. `onClick` returns the
 * caller's message. It takes Tab focus and Enter or Space like a button;
 * hovering or focusing it sends `onEnter`, leaving it `onLeave`.
 */
export const GraphNode = <M>(
  h: Html.H<M>,
  options: {
    readonly id: string;
    readonly family: Family;
    /** The node's type (its OS, Service or Internet), which picks the icon. */
    readonly type: string;
    readonly label: string;
    readonly caption: string;
    readonly description: string;
    readonly x: number;
    readonly y: number;
    readonly r: number;
    readonly ring: 0 | 1 | 2 | 3;
    /** The status dot: online, offline, or none for the Internet. */
    readonly status: "ok" | "offline" | "none";
    readonly onClick: () => M;
    readonly onEnter: () => M;
    readonly onLeave: () => M;
    readonly lit?: NodeLit | undefined;
  },
) => {
  const glyph = options.r * 1.05;
  return h.g
    .key(options.id)
    .class("graph-node", options.ring === 0 && "is-focus")
    .attr("data-id", options.id)
    .attr("data-family", options.family)
    .attr("data-ring", String(options.ring))
    .attr(
      "transform",
      `translate(${options.x.toFixed(1)} ${options.y.toFixed(1)})`,
    )
    .attr("data-lit", options.lit)
    .attr("role", "button")
    .attr("tabindex", "0")
    .attr("aria-label", options.description)
    .on("click", options.onClick())
    .on(
      "keydown",
      ({ key }) =>
        key === "Enter" || key === " " ? options.onClick() : undefined,
      { preventDefault: true },
    )
    .on("pointerenter", ({ pointerType }) =>
      pointerType === "touch" ? undefined : options.onEnter(),
    )
    .on("pointerleave", options.onLeave())
    .on("focus", options.onEnter())
    .on("blur", options.onLeave())
    .children(
      h.circle.class("node-halo").attr("r", (options.r + 9).toFixed(1)),
      h.circle.class("node-disc").attr("r", options.r.toFixed(1)),
      h.svg
        .class("node-icon")
        .attrs({
          viewBox: "0 0 24 24",
          x: (-glyph / 2).toFixed(1),
          y: (-glyph / 2).toFixed(1),
          width: glyph.toFixed(1),
          height: glyph.toFixed(1),
        })
        .children(iconShapes(h, iconForType(options.type))),
      h.svgText
        .class("node-label")
        .attrs({ y: (options.r + 15).toFixed(1), "text-anchor": "middle" })
        .children(options.label),
      options.caption === ""
        ? null
        : h.svgText
            .class("node-caption")
            .attrs({
              y: (options.r + 29).toFixed(1),
              "text-anchor": "middle",
            })
            .children(options.caption),
      options.status === "none"
        ? null
        : h.circle
            .class("node-status")
            .attrs({
              cx: (options.r * 0.72).toFixed(1),
              cy: (-options.r * 0.72).toFixed(1),
              r: "4.5",
            })
            .attr("data-state", options.status),
    );
};

/**
 * The "+N more" marker at the end of a crowded branch; it focuses the branch.
 * On ring 3 (`far`) it fades with that ring's nodes.
 */
export const MoreNode = <M>(
  h: Html.H<M>,
  options: {
    readonly id: string;
    readonly count: number;
    readonly description: string;
    readonly x: number;
    readonly y: number;
    readonly far: boolean;
    readonly onClick: () => M;
  },
) =>
  h.g
    .key(options.id)
    .class("graph-node", "is-more")
    .attr("data-id", options.id)
    .attr("data-tier", options.far ? "far" : undefined)
    .attr(
      "transform",
      `translate(${options.x.toFixed(1)} ${options.y.toFixed(1)})`,
    )
    .attr("role", "button")
    .attr("aria-label", options.description)
    .on("click", options.onClick())
    .children(
      h.rect.attrs({ x: "-26", y: "-12", width: "52", height: "24", rx: "12" }),
      h.svgText.attr("text-anchor", "middle").children(`+${options.count}`),
    );
