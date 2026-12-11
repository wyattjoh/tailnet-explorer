import type { Html } from "effect/ui/html";
import {
  BadgePlaceholder,
  Button,
  Cluster,
  GroupHeaderPlaceholder,
  HeaderCell,
  NodeIdentityPlaceholder,
  PageHeader,
  SearchField,
  Sidebar,
  SidebarGroup,
  SidebarItemPlaceholder,
  Skeleton,
  SortHeader,
  Stack,
  StatusDot,
  Table,
  TableCell,
  TableHead,
  TablePlaceholderRow,
  Text,
} from "../components/index.ts";
import { FilterBarPlaceholder } from "../directory/FilterBar.ts";
import {
  COLUMNS,
  type Column,
  sortDirection,
  titleIcon,
} from "../directory/chrome.ts";
import { type Filters, pageTitle } from "../directory/model.ts";
import { savedNavWidth } from "../directory/NavWidth.ts";

type Width = "xs" | "sm" | "md" | "lg";

/** The rail's groups: each heading's real title and its placeholder items. */
const GROUPS: readonly {
  readonly title: string;
  readonly items: readonly Width[];
}[] = [
  { title: "Needs attention", items: ["sm", "md", "sm"] },
  { title: "Roles", items: ["md", "sm"] },
  { title: "People", items: ["md", "sm", "md", "sm"] },
];

/** Each placeholder row's widths: name, the line under it, the address, its badges. */
const ROWS: readonly (readonly [Width, Width, Width, number])[] = [
  ["md", "sm", "lg", 1],
  ["lg", "xs", "md", 0],
  ["sm", "sm", "lg", 2],
  ["md", "md", "md", 1],
  ["lg", "sm", "lg", 0],
  ["sm", "xs", "md", 1],
  ["md", "sm", "lg", 0],
  ["lg", "md", "md", 2],
  ["sm", "sm", "lg", 0],
  ["md", "xs", "md", 1],
];

/** A placeholder row's cell for `column`, shaped like the loaded one. */
const cell = <M>(h: Html.H<M>, column: Column, row: (typeof ROWS)[number]) => {
  const [name, sub, address, badges] = row;
  switch (column.key) {
    case "name":
      return NodeIdentityPlaceholder(h, { name, sub });
    case "address":
      return Stack(h).children(
        Text(h, { variant: "mono" }).children(Skeleton(h, { width: address })),
        Text(h, { variant: "muted" }).children(Skeleton(h, { width: "md" })),
      );
    case "os":
      return Text(h, { variant: "muted" }).children(
        Skeleton(h, { width: "xs" }),
      );
    case "hosts":
      return Text(h, { variant: "count" }).children(
        Skeleton(h, { width: "2xs" }),
      );
    case "badges":
      return Cluster(h).children(
        Array.from({ length: badges }, (_, index) =>
          BadgePlaceholder(h).key(String(index)),
        ),
      );
    case "status":
      return Cluster(h).children(
        StatusDot(h, { status: "" }),
        Skeleton(h, { width: "xs" }),
      );
    case "host":
      return Stack(h).children(
        Cluster(h).children(
          StatusDot(h, { status: "" }),
          Skeleton(h, { width: name }),
        ),
      );
    default:
      return null;
  }
};

/**
 * The tab's table with its rows to come: the real header (sortable columns
 * inert, the route's sort marked), a family heading when the rows group by
 * family, and rows whose cells take the loaded cells' shapes. The table's
 * `--cols` are the loaded table's, so the columns line up.
 */
const table = <M>(h: Html.H<M>, filters: Filters) => {
  const columns = COLUMNS[filters.tab];
  const grouped = filters.tab !== "services" && filters.sort === "name";
  return Table(h, { layout: filters.tab }).children(
    TableHead(h).children(
      columns.map((column) =>
        column.sort === undefined
          ? HeaderCell(h, column)
          : SortHeader(h, {
              key: column.key,
              label: column.label,
              wide: column.wide ?? false,
              sorted: filters.sort === column.sort,
              direction: sortDirection(filters, column.sort),
            }),
      ),
    ),
    grouped ? GroupHeaderPlaceholder(h, { key: "loading" }) : null,
    ROWS.map((row, index) =>
      TablePlaceholderRow(h, {
        key: String(index),
        index,
        children: columns.map((column) =>
          TableCell(h, {
            key: column.key,
            wide: column.wide ?? false,
          }).children(cell(h, column, row)),
        ),
      }),
    ),
  );
};

/**
 * The directory as the route sets it, with its data to come: the rail with
 * its real headings, the title bar, the filter bar and the table, all inert,
 * shimmering wherever the tailnet's data goes. Its layout is the loaded
 * page's, so the swap does not move anything that is already there.
 */
export const DirectorySkeleton = <M>(h: Html.H<M>, filters: Filters) => {
  const title = pageTitle(filters);
  const navWidth = savedNavWidth();
  return (
    h.div
      .class("home loading-skeleton")
      // The saved rail width, as the loaded page has it from its first frame.
      .style({
        "--nav-size": navWidth === null ? undefined : `${navWidth}px`,
      })
      .attrs({
        role: "status",
        "aria-busy": "true",
        "aria-label": "Reading the tailnet",
      })
      .children(
        Sidebar(h, {
          title: "Tailnet explorer",
          subtitle: Skeleton(h, { width: "md" }),
          collapsed: false,
          search: SearchField(h, {
            label: "Quick search",
            placeholder: "Quick search...",
            name: "q",
            hint: "⌘K",
            value: filters.q,
          }),
          children: [
            h.nav.class("sidebar-nav").children(
              GROUPS.map((group) =>
                SidebarGroup(h, {
                  title: group.title,
                  children: group.items.map((width, index) =>
                    SidebarItemPlaceholder(h, { key: String(index), width }),
                  ),
                }).key(group.title),
              ),
            ),
          ],
          footer: Button(h, {
            label: "Collapse sidebar",
            variant: "icon",
            icon: "sidebar",
            expanded: true,
            disabled: true,
          }),
        }).attr("aria-hidden", "true"),
        h.main.class("home-main").children(
          PageHeader(h, {
            icon: titleIcon(filters, title.id),
            title: title.label,
            children: [
              Text(h, { variant: "muted" }).children(
                Skeleton(h, { width: "sm" }),
              ),
            ],
          }),
          h.section
            .class("directory")
            .children(
              FilterBarPlaceholder(h, filters),
              h.div
                .class("directory-content")
                .children(
                  h.div
                    .class("directory-list")
                    .attr("aria-hidden", "true")
                    .children(table(h, filters)),
                ),
            ),
        ),
      )
  );
};
