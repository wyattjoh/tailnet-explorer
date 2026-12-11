import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";

/**
 * A flush side column beside the canvas. The owner keeps `open` in its own
 * state and puts the fold button elsewhere; a closed panel is not shown. A
 * `header` stays put while the children scroll; an `edge` (a resize handle)
 * sits on its inner edge.
 */
export const Panel = <M, C extends View.Children<M>>(
  h: Html.H<M>,
  options: {
    readonly side: "left" | "right";
    readonly title: string;
    readonly open: boolean;
    readonly header?: View.Content<M>;
    readonly edge?: View.Content<M>;
    readonly children: C;
  },
) =>
  h.aside
    .class("panel")
    .attr("data-side", options.side)
    .attr("data-open", options.open ? "true" : "false")
    .attr("aria-label", options.title)
    .children(
      options.edge ?? null,
      options.open ? (options.header ?? null) : null,
      options.open
        ? h.div.class("panel-body").children(options.children)
        : null,
    );
