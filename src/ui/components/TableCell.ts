import type { Html } from "effect/ui/html";

/** A body cell; give it a key from its column. */
export const TableCell = <M>(
  h: Html.H<M>,
  options: { readonly key: string; readonly wide?: boolean },
) =>
  h.span
    .key(options.key)
    .class("table-cell")
    .attr("data-wide", options.wide === true ? "true" : "false");
