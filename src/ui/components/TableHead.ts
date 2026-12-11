import type { Html } from "effect/ui/html";

/** The header row; fill it with `HeaderCell` and `SortHeader`. */
export const TableHead = <M>(h: Html.H<M>) =>
  h.li.key("head").class("table-head");
