import { Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import {
  Command,
  Component,
  Head,
  Router,
  UiSchema,
  type View,
} from "effect/ui";
import { Html, HtmlSubscription } from "effect/ui/html";
import {
  Badge,
  Button,
  Cluster,
  EmptyState,
  GroupHeader,
  HeaderCell,
  Hint,
  IssuePill,
  NodeIdentity,
  Notice,
  PageHeader,
  SearchField,
  Sidebar,
  SidebarEmpty,
  SidebarGroup,
  SidebarItem,
  SortHeader,
  Stack,
  StatusLabel,
  Table,
  TableCell,
  TableHead,
  TableRow,
  Text,
} from "../components/index.ts";
import {
  attentionItems,
  ownersOf,
  PR_VIEW_LABELS,
  type PrView,
  viewCounts,
} from "./overview.ts";
import type { GraphData } from "../graph-schema.ts";
import { affectedNodes, headlineOf, pillItems, worstOf } from "../issues.ts";
import { Loading } from "../loading/index.ts";
import { changesGraph } from "../previews/changes/changed.ts";
import {
  countIn,
  prChanges,
  type PrChanges,
  viewMembers,
} from "../previews/changes/rail.ts";
import {
  changesMode,
  failureMessage,
  graphArgs,
  keepLastGraph,
} from "../previews/model.ts";
import { PreviewSession } from "../previews/PreviewStorage.ts";
import { GetGraph } from "../queries/GetGraph.ts";
import { AppRoute } from "../routes.ts";
import { SaveWidth } from "../saved-width.ts";
import {
  COLUMNS,
  type Column,
  sortDirection,
  RULE_ICONS,
  titleIcon,
  VIEW_ICONS,
} from "./chrome.ts";
import { FilterBar } from "./FilterBar.ts";
import { FocusSearch, SEARCH_ID } from "./FocusSearch.ts";
import { NavResizeHandle, saveNavWidth, savedNavWidth } from "./NavWidth.ts";
import {
  ACCESS,
  FAMILY_NAMES,
  ago,
  buildRows,
  clearPatch,
  field,
  FilterSearch,
  filtersFromSearch,
  focusSearch,
  groupRows,
  ownerPatch,
  rulePatch,
  viewPatch,
  pageTitle,
  plural,
  sortPatch,
  tabRows,
  visibleRows,
  type Row,
  type Tab,
} from "./model.ts";

const IndexRoute = AppRoute.subset(["Index"]);

/** A change to the directory's route search; `undefined` removes a key. */
const SearchChange = FilterSearch;

const Message = UiSchema.TaggedEnum({
  ChangedFilters: { change: SearchChange },
  OpenedMenu: { menu: Schema.String },
  ClosedMenu: { menu: Schema.String },
  ToggledSidebar: {},
  FocusedSearch: {},
  ResizedNav: { width: Schema.NullOr(Schema.Number) },
});
type Msg = typeof Message.Type;

const NOUNS: Readonly<Record<Tab, string>> = {
  all: "node",
  devices: "machine",
  services: "Service",
};

/**
 * The home view: a left rail (quick search, family and access options), a
 * title bar, an All | Machines | Services control with the remaining filters,
 * and the nodes as rows. The route's search is the only copy of that state,
 * so a link and a reload show the same rows; the Model
 * holds only which dropdown is open and whether the rail is folded. A row is
 * a link into the node's Focus.
 */
export const DirectoryNoDeps = Html.component({
  name: "Directory",
  props: Schema.Struct({
    route: IndexRoute,
    /** The session's PR preview (App's), or null on the live policy. */
    preview: Schema.NullOr(PreviewSession),
  }),
  model: Schema.Struct({
    openMenu: Schema.NullOr(Schema.String),
    collapsed: Schema.Boolean,
    /** The rail's width in pixels, or null for `--nav-width`. */
    navWidth: Schema.NullOr(Schema.Number),
  }),
  message: Message,
  queries: {
    graph: {
      query: GetGraph,
      args: ($) => graphArgs($.props.preview),
    },
    // The rail's PR items read the preview's diff on both sides
    // (the same entries as the pages' and App's), and the live graph for
    // what a removed rule drew.
    previewGraph: {
      query: GetGraph,
      args: ($) =>
        $.props.preview === null ? {} : { preview: $.props.preview.number },
    },
    liveGraph: { query: GetGraph, args: () => ({}) },
  },
})
  .make({
    // Browser only: the saved rail width, there from the first frame.
    init: ($) =>
      $.set({
        openMenu: null,
        collapsed: false,
        navWidth: savedNavWidth(),
      }),
    update: {
      ChangedFilters: ($, { change }) =>
        $.run(
          Router.patchSearch(AppRoute, $.props.route, change).pipe(
            Command.asNoop,
          ),
        ),
      OpenedMenu: ($, { menu }) => $.evolve({ openMenu: menu }),
      ClosedMenu: ($, { menu }) =>
        $.model.openMenu === menu ? $.evolve({ openMenu: null }) : $.evolve({}),
      ToggledSidebar: ($) => $.evolve({ collapsed: !$.model.collapsed }),
      ResizedNav: ($, { width }) =>
        $.evolve({ navWidth: width }).run(
          saveNavWidth(width).pipe(Command.asNoop),
        ),
      // A folded rail has no field to focus: open it first.
      FocusedSearch: ($) =>
        $.evolve({ collapsed: false }).run(
          FocusSearch.make().pipe(Command.asNoop),
        ),
    },
    subscriptions: () => [
      HtmlSubscription.shortcuts([
        {
          key: "k",
          mod: true,
          message: Message.FocusedSearch(),
          whileTyping: true,
        },
      ]),
    ],
    head: () => [Head.title("Tailnet grants")],
    view: (h, model) => {
      const route = h.props.route;
      const filters = filtersFromSearch(route.search);
      const change = (patch: typeof SearchChange.Type) =>
        Message.ChangedFilters({ change: patch });
      // What the open preview changes, for the rail's PR items.
      const loaded = (result: typeof h.queries.liveGraph) =>
        AsyncResult.match(keepLastGraph(result), {
          onInitial: () => undefined,
          onFailure: () => undefined,
          onSuccess: ({ value }) => value,
        });
      const previewValue =
        h.props.preview === null ? undefined : loaded(h.queries.previewGraph);
      const changes =
        previewValue === undefined
          ? undefined
          : prChanges(previewValue, loaded(h.queries.liveGraph));
      const members = viewMembers(changes, filters);

      const cell = (row: Row, column: Column, takenAt: string) => {
        const node = row.node;
        const service = node.kind === "service";
        switch (column.key) {
          case "name":
            return NodeIdentity(h, {
              family: node.family,
              type: node.type,
              name: node.name,
              tags: service ? [] : node.tags,
              fallback: service ? "Tailscale Service" : (node.owner ?? ""),
            });
          case "address": {
            const dns = field(node, "MagicDNS");
            return Stack(h).children(
              Text(h, { variant: "mono" }).children(node.address ?? ""),
              dns === "" ? null : Text(h, { variant: "muted" }).children(dns),
            );
          }
          case "os":
            return Text(h, { variant: "muted" }).children(node.os ?? "");
          case "hosts":
            return service
              ? null
              : Text(h, { variant: row.hosts === 0 ? "dim" : "count" })
                  .attr("title", `Hosts ${plural(row.hosts, "Service")}`)
                  .children(String(row.hosts));
          case "badges":
            return Cluster(h).children(
              ACCESS.filter(([key]) => row.access.includes(key)).map(
                ([key, label, tone]) => Badge(h, { label, tone }).key(key),
              ),
            );
          case "status":
            // A Service is as up as its hosts.
            return service && row.status === ""
              ? Text(h, { variant: "muted" }).children("No visible host")
              : Cluster(h).children(
                  StatusLabel(h, {
                    status: row.status,
                    label:
                      row.status === "online" || node.status === "online"
                        ? "Online"
                        : ago(node.lastSeen, takenAt),
                  }),
                  attentionItems(row.views).map((item) =>
                    Hint(h, {
                      icon: VIEW_ICONS[item.view],
                      label: item.label,
                    }).key(item.view),
                  ),
                );
          default:
            return Stack(h).children(
              row.hostNodes.length === 0
                ? Text(h, { variant: "muted" }).children("No visible host")
                : row.hostNodes.map((host) =>
                    StatusLabel(h, {
                      status: host.status,
                      label: host.name,
                    }).key(host.id),
                  ),
            );
        }
      };

      const header = (column: Column) => {
        const sort = column.sort;
        return sort === undefined
          ? HeaderCell(h, column)
          : SortHeader(h, {
              key: column.key,
              label: column.label,
              wide: column.wide ?? false,
              sorted: filters.sort === sort,
              direction: sortDirection(filters, sort),
              onSort: () => change(sortPatch(filters, sort)),
            });
      };

      const table = (rows: readonly Row[], value: GraphData) => {
        const takenAt = value.takenAt;
        const columns = COLUMNS[filters.tab];
        return Table(h, { layout: filters.tab }).children(
          TableHead(h).children(columns.map(header)),
          groupRows(rows, filters).flatMap((group) => [
            group.family === ""
              ? null
              : GroupHeader(h, {
                  family: group.family,
                  title: FAMILY_NAMES[group.family] ?? group.family,
                  count: group.rows.length,
                }),
            ...group.rows.map((row) =>
              TableRow(h, {
                key: row.node.id,
                // Focus starts unfiltered: the directory's filters stay here.
                href: AppRoute.Index.href({ search: focusSearch(row.node.id) }),
                label: `Open ${row.node.name}, ${row.status || "no host"}`,
                children: columns.map((column) =>
                  TableCell(h, {
                    key: column.key,
                    wide: column.wide ?? false,
                  }).children(cell(row, column, takenAt)),
                ),
              }),
            ),
          ]),
        );
      };

      const menu = (key: string) => ({
        key,
        open: model.openMenu === key,
        onOpen: () => Message.OpenedMenu({ menu: key }),
        onClose: () => Message.ClosedMenu({ menu: key }),
      });

      // "This PR" (devices gained, lost, ports changed) and
      // "Rules" (each changed rule), over the directory's rows; empty items
      // are left out, like the other rail views.
      const prRail = (known: PrChanges | undefined, ids: readonly string[]) => {
        if (known === undefined) return [];
        const devices = (
          [
            ["pr-gained", known.gained],
            ["pr-lost", known.lost],
            ["pr-ports", known.ports],
          ] as const satisfies readonly (readonly [
            PrView,
            ReadonlySet<string>,
          ])[]
        )
          .map(([view, set]) => ({ view, count: countIn(set, ids) }))
          .filter((item) => item.count > 0)
          .map((item) =>
            SidebarItem(h, {
              key: item.view,
              label: PR_VIEW_LABELS[item.view],
              icon: VIEW_ICONS[item.view],
              kind: item.view,
              count: item.count,
              active: filters.view === item.view,
              onClick: () => change(viewPatch(filters, item.view)),
            }),
          );
        const rules = known.rules
          .map((rule) => ({ rule, count: countIn(rule.ids, ids) }))
          .filter((item) => item.count > 0)
          .map(({ rule, count }) =>
            SidebarItem(h, {
              key: `rule:${rule.key}`,
              label: `${rule.id} ${rule.label}`.trim(),
              title: `${rule.id} ${rule.change}: ${rule.label}`,
              icon: RULE_ICONS[rule.change],
              kind: `pr-rule-${rule.change}`,
              count,
              active: filters.view === "pr-rule" && filters.rule === rule.key,
              onClick: () => change(rulePatch(filters, rule.key)),
            }),
          );
        return [
          devices.length === 0
            ? null
            : SidebarGroup(h, { title: "This PR", children: devices }).key(
                "pr",
              ),
          rules.length === 0
            ? null
            : SidebarGroup(h, { title: "Rules", children: rules }).key(
                "pr-rules",
              ),
        ];
      };

      const sidebar = (
        value: GraphData | undefined,
        everyRow: readonly Row[],
      ) => {
        const counts = viewCounts(everyRow);
        const views = (items: typeof counts.attention) =>
          items.map((item) =>
            SidebarItem(h, {
              key: item.view,
              label: item.label,
              icon: VIEW_ICONS[item.view],
              count: item.count,
              active: filters.view === item.view,
              onClick: () => change(viewPatch(filters, item.view)),
            }),
          );
        const owners =
          value === undefined ? [] : ownersOf(everyRow, value.people);
        const prGroups = prRail(
          changes,
          everyRow.map((row) => row.node.id),
        );
        return Sidebar(h, {
          title: "Tailnet explorer",
          subtitle: value?.tailnet ?? "",
          collapsed: model.collapsed,
          ...(model.collapsed
            ? {}
            : {
                edge: NavResizeHandle(h, {
                  value: model.navWidth,
                  target: ".home",
                  onResize: (width) => Message.ResizedNav({ width }),
                }),
              }),
          search: model.collapsed
            ? SidebarItem(h, {
                key: "search",
                label: "Quick search",
                icon: "search",
                active: false,
                onClick: () => Message.FocusedSearch(),
              })
            : SearchField(h, {
                label: "Quick search",
                placeholder: "Quick search...",
                name: "q",
                id: SEARCH_ID,
                hint: "⌘K",
                value: filters.q,
                onInput: (text) =>
                  change({ q: text === "" ? undefined : text }),
              }),
          children: [
            h.nav
              .class("sidebar-nav")
              .attr("aria-label", "Overview")
              .children(
                ...(value === undefined
                  ? []
                  : [
                      SidebarGroup(h, {
                        title: "Needs attention",
                        children:
                          counts.attention.length === 0
                            ? [
                                SidebarEmpty(h, {
                                  message: "Nothing needs attention",
                                }),
                              ]
                            : views(counts.attention),
                      }).key("attention"),
                      counts.roles.length === 0
                        ? null
                        : SidebarGroup(h, {
                            title: "Roles",
                            children: views(counts.roles),
                          }).key("roles"),
                      ...prGroups,
                      owners.length === 0
                        ? null
                        : SidebarGroup(h, {
                            title: "People",
                            children: owners.map((owner) =>
                              SidebarItem(h, {
                                key: `owner:${owner.login}`,
                                label: owner.name,
                                icon: "user",
                                count: owner.count,
                                online: owner.online,
                                active: filters.owner === owner.login,
                                onClick: () =>
                                  change(ownerPatch(filters, owner.login)),
                              }),
                            ),
                          }).key("people"),
                    ]),
              ),
          ],
          footer: Button(h, {
            label: model.collapsed ? "Expand sidebar" : "Collapse sidebar",
            variant: "icon",
            icon: "sidebar",
            expanded: !model.collapsed,
            onClick: () => Message.ToggledSidebar(),
          }),
        });
      };

      const page = (
        value: GraphData | undefined,
        everyRow: readonly Row[],
        summary: string,
        content: View.Content<Msg>,
      ) => {
        const title = pageTitle(filters, value?.people ?? []);
        const issues = value?.issues ?? [];
        // A row opens the Focus of the first node its issue touches, if any.
        const opens = (issue: (typeof issues)[number]) => {
          const id =
            value === undefined ? undefined : affectedNodes(value, issue)[0];
          return id === undefined
            ? {}
            : {
                href: AppRoute.Index.href({ search: focusSearch(id) }),
              };
        };
        return (
          h.div
            .class("home")
            // The saved rail width, there from the first frame; its handle drags it.
            .style({
              "--nav-size":
                model.navWidth === null ? undefined : `${model.navWidth}px`,
            })
            .children(
              sidebar(value, everyRow),
              h.main.class("home-main").children(
                PageHeader(h, {
                  icon: titleIcon(filters, title.id),
                  title: title.label,
                  children: [
                    summary === ""
                      ? null
                      : Text(h, { variant: "muted" }).children(summary),
                    issues.length === 0
                      ? null
                      : IssuePill(h, {
                          key: "issues",
                          label: headlineOf(issues),
                          severity: worstOf(issues),
                          items: pillItems<Msg>(issues, opens),
                          open: model.openMenu === "issues",
                          onOpen: () => Message.OpenedMenu({ menu: "issues" }),
                          onClose: () => Message.ClosedMenu({ menu: "issues" }),
                        }),
                  ],
                }),
                content,
              ),
            )
        );
      };

      return AsyncResult.match(keepLastGraph(h.queries.graph), {
        onInitial: () => Loading(h, { search: route.search }),
        onFailure: ({ cause }) =>
          page(
            undefined,
            [],
            "",
            Notice(h, { tone: "error" }).children(failureMessage(cause)),
          ),
        onSuccess: ({ value }) => {
          // Changes mode lists only the nodes the preview changes.
          const rows = buildRows(
            changesMode(h.props.preview) ? changesGraph(value, []) : value,
          );
          const everyRow = tabRows(rows, "all");
          const all = tabRows(rows, filters.tab);
          const visible = visibleRows(all, filters, members);
          const noun = NOUNS[filters.tab];
          return page(
            value,
            everyRow,
            plural(visible.length, noun),
            h.section.class("directory").children(
              FilterBar(h, {
                filters,
                rows: all,
                counts: {
                  all: everyRow.length,
                  devices: rows.devices.length,
                  services: rows.services.length,
                },
                menu,
                onChange: change,
              }),
              h.div.class("directory-content").children(
                visible.length > 0
                  ? h.div
                      .class("directory-list")
                      .children(table(visible, value))
                  : EmptyState(h, {
                      message:
                        all.length > 0
                          ? `No ${noun}s match this search and these filters.`
                          : changesMode(h.props.preview)
                            ? "This preview changes no access."
                            : `No ${noun}s in this snapshot.`,
                      ...(all.length > 0
                        ? {
                            action: {
                              label: "Clear search and filters",
                              onClick: () => change(clearPatch),
                            },
                          }
                        : {}),
                    }),
              ),
            ),
          );
        },
      });
    },
  })
  .pipe(
    Component.provide(GetGraph.layer),
    Component.provide(FocusSearch.layer),
    Component.provide(SaveWidth.layer),
  );

export const Directory = DirectoryNoDeps;
