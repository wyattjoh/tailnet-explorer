import type { Html } from "effect/ui/html";

/**
 * A list laid out as a table: rows share the `--cols` track list of the
 * `layout` the page's stylesheet defines under `.table[data-layout=...]`.
 */
export const Table = <M>(
  h: Html.H<M>,
  options: { readonly layout: "all" | "devices" | "services" },
) => h.ul.class("table").attr("data-layout", options.layout);
