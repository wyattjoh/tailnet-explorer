import type { Html } from "effect/ui/html";
import { Icon } from "./Icon.ts";

/**
 * A sortable header: pressed when it is the sort, with an arrow for the
 * direction. Without `onSort` it is disabled, for a placeholder table.
 */
export const SortHeader = <M>(
  h: Html.H<M>,
  options: {
    readonly key: string;
    readonly label: string;
    readonly wide?: boolean;
    readonly sorted: boolean;
    readonly direction: "up" | "down";
    readonly onSort?: () => M;
  },
) => {
  const onSort = options.onSort;
  const button = h.button
    .key(options.key)
    .class("table-cell", "sort-header")
    .attr("type", "button")
    .attr("data-wide", options.wide === true ? "true" : "false")
    .attr("aria-pressed", options.sorted ? "true" : "false")
    .disabled(onSort === undefined);
  return (
    onSort === undefined ? button : button.on("click", onSort())
  ).children(
    options.label,
    options.sorted ? Icon(h, { name: options.direction, size: "sm" }) : null,
  );
};
