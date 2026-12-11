import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";

/** A row above the canvas: `start` and `end` at the edges, the `children` between. */
export const Toolbar = <M, C extends View.Children<M>, R = never>(
  h: Html.H<M>,
  options: {
    readonly start: View.Content<M, R>;
    readonly end: View.Content<M, R>;
    readonly children: C;
  },
) =>
  h.div
    .class("toolbar")
    .children(
      options.start,
      h.div.class("toolbar-body").children(options.children),
      options.end,
    );
