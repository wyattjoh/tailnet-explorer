import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";

/**
 * A tooltip that follows no element: a small card at a point of the window,
 * kept inside it by CSS. `x` and `y` are client coordinates, as pointer
 * events report them.
 */
export const Tip = <M, C extends View.Children<M>>(
  h: Html.H<M>,
  options: {
    readonly x: number;
    readonly y: number;
    readonly label: string;
    readonly children: C;
  },
) =>
  h.div
    .class("tip")
    .attr("role", "tooltip")
    .attr("aria-label", options.label)
    .style({
      "--tip-x": `${Math.round(options.x)}px`,
      "--tip-y": `${Math.round(options.y)}px`,
    })
    .children(options.children);
