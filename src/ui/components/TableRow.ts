import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";

/** A row that links to `href`; fill it with `TableCell`s. */
export const TableRow = <M, C extends View.Children<M>>(
  h: Html.H<M>,
  options: {
    readonly key: string;
    readonly href: string;
    readonly label: string;
    readonly children: C;
  },
) =>
  h.li
    .key(options.key)
    .children(
      h.a
        .class("table-row")
        .attr("href", options.href)
        .attr("aria-label", options.label)
        .children(options.children),
    );

/**
 * A row with nothing to open, for a placeholder table: the same grid as
 * `TableRow`, fill it with `TableCell`s holding placeholders. `index` fades
 * the rows down the list.
 */
export const TablePlaceholderRow = <M, C extends View.Children<M>>(
  h: Html.H<M>,
  options: {
    readonly key: string;
    readonly index: number;
    readonly children: C;
  },
) =>
  h.li.key(options.key).children(
    h.div
      .class("table-row")
      .attr("data-placeholder", "true")
      .style({ "--row": String(options.index) })
      .children(options.children),
  );
