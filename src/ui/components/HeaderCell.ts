import type { Html } from "effect/ui/html";

/** A header cell that does not sort. `wide` cells drop out in a narrow table. */
export const HeaderCell = <M>(
  h: Html.H<M>,
  options: {
    readonly key: string;
    readonly label: string;
    readonly wide?: boolean;
  },
) =>
  h.span
    .key(options.key)
    .class("table-cell")
    .attr("data-wide", options.wide === true ? "true" : "false")
    .children(options.label);
