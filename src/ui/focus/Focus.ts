import { Layer, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Head, Router, UiSchema } from "effect/ui";
import { Html, HtmlSubscription } from "effect/ui/html";
import { Toaster } from "effect/ui/kit";
import {
  Button,
  Cluster,
  EmptyState,
  FAMILY_SHORT_LABELS,
  FamilyChip,
  IssuePill,
  Legend,
  LinkButton,
  Notice,
  Page,
  Panel,
  ResizeHandle,
  SearchField,
  Sidebar,
  SidebarGroup,
  SidebarItem,
  StatusDot,
  Toasts,
  Toolbar,
  Trail,
  FAMILY_LABELS,
  iconForType,
} from "../components/index.ts";
import { FilterBar } from "../directory/FilterBar.ts";
import {
  NavResizeHandle,
  saveNavWidth,
  savedNavWidth,
} from "../directory/NavWidth.ts";
import {
  buildRows,
  CLEARED_FILTERS,
  FilterSearch,
  filtersFromSearch,
  tabRows,
} from "../directory/model.ts";
import type { GraphData } from "../graph-schema.ts";
import { headlineOf, pillItems, worstOf } from "../issues.ts";
import { Loading } from "../loading/index.ts";
import {
  CHANGE_NAMES,
  changedOnlyGraph,
  changesGraph,
  changesOnScreen,
} from "../previews/changes/changed.ts";
import {
  changesMode,
  failureMessage,
  graphArgs,
  keepLastGraph,
} from "../previews/model.ts";
import { PreviewSession } from "../previews/PreviewStorage.ts";
import { indexDiff } from "../previews/changes/diff.ts";
import { prChanges, viewMembers } from "../previews/changes/rail.ts";
import { GetGraph } from "../queries/GetGraph.ts";
import { AppRoute } from "../routes.ts";
import { SaveWidth } from "../saved-width.ts";
import { tipOf } from "./chain.ts";
import { DetailsPanel } from "./DetailsPanel.ts";
import { DETAILS_TABS } from "./DetailsPanelProps.ts";
import { DETAILS_SECTIONS, toggleSection } from "./sections.ts";
import { CopyText } from "./CopyText.ts";
import { saveDetailsWidth, savedDetailsWidth } from "./DetailsWidth.ts";
import { FocusCanvas, removedPairs } from "./FocusCanvas.ts";
import { filterGraph, filterKey, narrows } from "./filtered.ts";
import {
  boundsOf,
  framedSpots,
  familyOf,
  indexGraph,
  layoutAround,
  linesOf,
  whereOf,
  type Index,
} from "./layout.ts";
import { litState, sameTrace, type Trace } from "./lit.ts";
import {
  DEFAULT_INSETS,
  DIR_NAMES,
  legendOf,
  backTarget,
  cameraFor,
  detailsOf,
  homeCamera,
  ruleName,
  sidebarGroups,
  trailFor,
  viewBoxOf,
  walkTo,
  windowTrail,
  zoomAt,
} from "./model.ts";

const IndexRoute = AppRoute.subset(["Index"]);

/** Room kept around the graph's bounds when fitting, in graph units. */
const FIT_MARGIN = 20;

const Point = { x: Schema.Number, y: Schema.Number };

const TraceSchema = Schema.Struct({
  via: Schema.Literals(["grant", "ssh"]),
  rule: Schema.Number,
  from: Schema.NullOr(Schema.String),
  to: Schema.NullOr(Schema.String),
  part: Schema.Literals(["src", "dst", "rule"]),
});

const Camera = Schema.Struct({
  focus: Schema.String,
  k: Schema.Number,
  tx: Schema.Number,
  ty: Schema.Number,
});

const Message = UiSchema.TaggedEnum({
  PressedEscape: {},
  ClickedNode: { id: Schema.String },
  ToggledPanel: { panel: Schema.Literals(["devices", "details"]) },
  ResizedDetails: { width: Schema.NullOr(Schema.Number) },
  ResizedNav: { width: Schema.NullOr(Schema.Number) },
  ResizedCanvas: {
    width: Schema.Number,
    height: Schema.Number,
    right: Schema.Number,
  },
  SearchedDevices: { value: Schema.String },
  ZoomedBy: { factor: Schema.Number },
  FittedView: {},
  StartedPan: {},
  SettledCamera: { camera: Camera },
  HoveredNode: { id: Schema.String },
  LeftNode: {},
  HoveredLine: { key: Schema.String, x: Schema.Number, y: Schema.Number },
  LeftLine: {},
  ClickedLine: { key: Schema.String },
  TracedRule: { trace: Schema.NullOr(TraceSchema) },
  PinnedRule: { trace: TraceSchema },
  ClearedPin: {},
  // The details panel.
  HoveredPanelLine: { key: Schema.NullOr(Schema.String) },
  HoveredCapability: {
    peer: Schema.NullOr(Schema.String),
    grants: Schema.Array(Schema.Number),
  },
  CopiedText: { text: Schema.String },
  SelectedDetailsTab: { tab: Schema.Literals(DETAILS_TABS) },
  ToggledSection: { section: Schema.Literals(DETAILS_SECTIONS) },
  // The ribbon's filter bar, as the directory's.
  ChangedFilters: { change: FilterSearch },
  OpenedMenu: { menu: Schema.String },
  ClosedMenu: { menu: Schema.String },
  // The title row's policy issues.
  OpenedIssueRule: {
    via: Schema.Literals(["grant", "ssh"]),
    index: Schema.Number,
  },
});

/** What only the pointer or an open card knew: hover, tip, pins and the selected line. */
const SETTLED = {
  openMenu: null,
  panning: false,
  hoverLine: null,
  tip: null,
  selectedLine: null,
  hoverTrace: null,
  pinned: null,
  hoverGrants: null,
} as const;

/**
 * SETTLED and no hovered node. Choosing a node keeps the hover instead: a
 * focused node keeps DOM focus after a keyboard choice, and nothing would
 * send its hover again.
 */
const IDLE = { ...SETTLED, hoverNode: null } as const;

/** The opened device and the focus, from the route; each stands in for the other. */
const idsOf = (route: typeof IndexRoute.Type) => {
  const focus = route.search.focus ?? route.search.device ?? "";
  return { focus, device: route.search.device ?? focus };
};

const patchFocus = (
  route: typeof IndexRoute.Type,
  focus: string | undefined,
  history: "push" | "replace",
) =>
  Router.patchSearch(
    AppRoute,
    route,
    // Leaving for the directory drops Focus's filters: each page keeps its own.
    focus === undefined
      ? { ...CLEARED_FILTERS, device: undefined, focus: undefined }
      : { focus },
    { history },
  ).pipe(Command.asNoop);

const drawAround = (index: Index, focus: string) => {
  const layout = layoutAround(index, focus);
  const lines = linesOf(index, focus, layout);
  return {
    index,
    layout,
    lines,
    legend: legendOf(lines, layout.spots, index),
  };
};

type Around = ReturnType<typeof drawAround>;

const drawn = new WeakMap<
  GraphData,
  {
    index: Index;
    around: Map<string, Around>;
    details: Map<string, ReturnType<typeof detailsOf>>;
    rows?: ReturnType<typeof buildRows>;
  }
>();

/** What a snapshot keeps while it lives: its index, and what is drawn or detailed per focus. */
const keptFor = (graph: GraphData) => {
  const kept = drawn.get(graph) ?? {
    index: indexGraph(graph),
    around: new Map<string, Around>(),
    details: new Map<string, ReturnType<typeof detailsOf>>(),
  };
  drawn.set(graph, kept);
  return kept;
};

/**
 * What a snapshot draws around a focus, kept while the snapshot lives: hover,
 * pins and the camera render again without indexing or laying out again.
 */
const drawnAround = (graph: GraphData, focus: string) => {
  const kept = keptFor(graph);
  const around = kept.around.get(focus) ?? drawAround(kept.index, focus);
  kept.around.set(focus, around);
  return around;
};

/** The focus's details from the whole snapshot: peers describe the node, whatever the filters. */
const detailsAround = (graph: GraphData, focus: string) => {
  const kept = keptFor(graph);
  const details = kept.details.has(focus)
    ? kept.details.get(focus)
    : detailsOf(kept.index, focus);
  kept.details.set(focus, details ?? null);
  return details ?? null;
};

/** The directory's rows of a snapshot, for the filter bar's options. */
const rowsOf = (graph: GraphData) => {
  const kept = keptFor(graph);
  kept.rows ??= buildRows(graph);
  return kept.rows;
};

const filtered = new WeakMap<GraphData, { key: string; shown: GraphData }>();

/** The snapshot the filters leave, kept while the filters and the always-kept nodes stay the same. */
const shownGraph = (
  graph: GraphData,
  filters: ReturnType<typeof filtersFromSearch>,
  always: readonly string[],
  members: ReadonlySet<string> | undefined,
) => {
  if (!narrows(filters)) return graph;
  const key = filterKey(filters, always, members);
  const kept = filtered.get(graph);
  if (kept?.key === key) return kept.shown;
  const shown = filterGraph(graph, filters, always, members);
  filtered.set(graph, { key, shown });
  return shown;
};

/**
 * A device's Focus: the radial canvas around it with the device list on the
 * left and the focused node's card on the right. The route's `device` and
 * `focus` say what is open; the Model holds the walk behind the trail, the
 * camera (pan and zoom, relative to the fitted view) as of the last settled
 * gesture, the canvas's size and which panels are open. `WatchCanvas` moves
 * the camera between renders and animates focus moves.
 */
export const FocusNoDeps = Html.component({
  name: "Focus",
  props: Schema.Struct({
    route: IndexRoute,
    /** The session's PR preview (App's), or null on the live policy. */
    preview: Schema.NullOr(PreviewSession),
  }),
  model: Schema.Struct({
    trail: Schema.Array(Schema.String),
    camera: Schema.NullOr(Camera),
    size: Schema.Struct({ width: Schema.Number, height: Schema.Number }),
    insets: Schema.Struct({ right: Schema.Number }),
    query: Schema.String,
    /** The ribbon's open filter dropdown. */
    openMenu: Schema.NullOr(Schema.String),
    /** A drag is panning the canvas; `WatchCanvas` holds the camera until it settles. */
    panning: Schema.Boolean,
    hoverNode: Schema.NullOr(Schema.String),
    hoverLine: Schema.NullOr(Schema.String),
    tip: Schema.NullOr(Schema.Struct(Point)),
    selectedLine: Schema.NullOr(Schema.String),
    hoverTrace: Schema.NullOr(TraceSchema),
    pinned: Schema.NullOr(TraceSchema),
    /** The grants behind a hovered capability row, lit in the Policy tab. */
    hoverGrants: Schema.NullOr(Schema.Array(Schema.Number)),
    devicesOpen: Schema.Boolean,
    detailsOpen: Schema.Boolean,
    /** The rail's width in pixels, or null for `--nav-width`; the directory's too. */
    navWidth: Schema.NullOr(Schema.Number),
    /** The details column's width in pixels, or null for `--details-width`. */
    detailsWidth: Schema.NullOr(Schema.Number),
    /** The details panel's open tab. */
    detailsTab: Schema.Literals(DETAILS_TABS),
    /** The details sections folded away, kept across nodes. */
    collapsedSections: Schema.Array(Schema.Literals(DETAILS_SECTIONS)),
  }),
  message: Message,
  // Back and forward restore the walk and camera, not what the pointer was on.
  restore: (model) => ({ ...model, ...IDLE }),
  queries: {
    graph: {
      query: GetGraph,
      args: ($) => graphArgs($.props.preview),
    },
    // A PR rail view's devices come from the preview's diff, on either side
    // (the directory's entries).
    previewGraph: {
      query: GetGraph,
      args: ($) =>
        $.props.preview === null ? {} : { preview: $.props.preview.number },
    },
    liveGraph: { query: GetGraph, args: () => ({}) },
  },
})
  .make({
    // Browser only: the saved rail and details widths, there from the first frame.
    init: ($) =>
      $.set({
        trail: [idsOf($.props.route).device],
        camera: null,
        size: { width: 1000, height: 640 },
        insets: { right: DEFAULT_INSETS.right },
        query: "",
        ...IDLE,
        devicesOpen: true,
        detailsOpen: true,
        navWidth: savedNavWidth(),
        detailsWidth: savedDetailsWidth(),
        detailsTab: "overview",
        collapsedSections: [],
      }),
    update: {
      // Past an open popup, a pinned trace or selected line clears first, then the focus steps back
      // to the opened device, then to the directory.
      PressedEscape: ($) => {
        // An open popup (a filter menu, the policy issues) closes itself.
        if ($.model.openMenu !== null) return $.evolve({});
        const { focus, device } = idsOf($.props.route);
        if ($.model.pinned !== null || $.model.selectedLine !== null)
          return $.evolve({
            pinned: null,
            selectedLine: null,
            hoverTrace: null,
          });
        return $.run(
          focus !== device
            ? patchFocus($.props.route, device, "replace")
            : patchFocus($.props.route, undefined, "replace"),
        );
      },
      // Choosing the focused node steps back along the trail, or to the directory.
      ClickedNode: ($, { id }) => {
        const { focus, device } = idsOf($.props.route);
        if (id === focus) {
          const previous = backTarget($.model.trail, device, focus);
          if (previous === null)
            return $.run(patchFocus($.props.route, undefined, "push"));
          const walk = trailFor($.model.trail, device, focus);
          return $.evolve({
            trail: walk.slice(0, walk.indexOf(focus)),
            camera: null,
            ...SETTLED,
          }).run(patchFocus($.props.route, previous, "replace"));
        }
        return $.evolve({
          trail: walkTo($.model.trail, device, focus, id),
          camera: null,
          ...SETTLED,
        }).run(patchFocus($.props.route, id, "push"));
      },
      ToggledPanel: ($, { panel }) =>
        panel === "devices"
          ? $.evolve({ devicesOpen: !$.model.devicesOpen })
          : $.evolve({ detailsOpen: !$.model.detailsOpen }),
      ResizedDetails: ($, { width }) =>
        $.evolve({ detailsWidth: width }).run(
          saveDetailsWidth(width).pipe(Command.asNoop),
        ),
      ResizedNav: ($, { width }) =>
        $.evolve({ navWidth: width }).run(
          saveNavWidth(width).pipe(Command.asNoop),
        ),
      ResizedCanvas: ($, { width, height, right }) =>
        width > 0 && height > 0
          ? $.evolve({ size: { width, height }, insets: { right } })
          : $.evolve({}),
      SearchedDevices: ($, { value }) => $.evolve({ query: value }),
      ZoomedBy: ($, { factor }) =>
        $.evolve({
          camera: zoomAt(
            cameraFor($.model.camera, idsOf($.props.route).focus),
            0,
            0,
            factor,
          ),
        }),
      FittedView: ($) => $.evolve({ camera: null }),
      // Wheel and drag move the camera in `WatchCanvas`; the Model hears of a
      // pan once it starts (so hover waits) and of the camera a few times a
      // second while the wheel turns and when either rests.
      StartedPan: ($) =>
        $.evolve({
          panning: true,
          hoverNode: null,
          hoverLine: null,
          hoverGrants: null,
          tip: null,
        }),
      SettledCamera: ($, { camera }) => $.evolve({ camera, panning: false }),
      HoveredNode: ($, { id }) =>
        $.model.panning ? $.evolve({}) : $.evolve({ hoverNode: id }),
      LeftNode: ($) => $.evolve({ hoverNode: null }),
      HoveredLine: ($, { key, x, y }) =>
        $.model.panning
          ? $.evolve({})
          : $.evolve({ hoverLine: key, tip: { x, y } }),
      LeftLine: ($) => $.evolve({ hoverLine: null, tip: null }),
      // A clicked line opens the Policy tab, where its rules stay lit.
      ClickedLine: ($, { key }) =>
        $.evolve({
          selectedLine: key,
          hoverLine: null,
          tip: null,
          detailsOpen: true,
          detailsTab: "policy",
        }),
      TracedRule: ($, { trace }) => $.evolve({ hoverTrace: trace }),
      PinnedRule: ($, { trace }) =>
        $.evolve({
          pinned: sameTrace($.model.pinned, trace)
            ? null
            : { ...trace, part: "rule" },
          hoverTrace: null,
        }),
      ClearedPin: ($) => $.evolve({ pinned: null }),
      HoveredPanelLine: ($, { key }) =>
        $.model.panning
          ? $.evolve({})
          : $.evolve({ hoverLine: key, tip: null }),
      // A capability row lights its peer's bridge and, in the Policy tab, its grants.
      HoveredCapability: ($, { peer, grants }) =>
        $.model.panning
          ? $.evolve({})
          : $.evolve({
              hoverNode: peer,
              hoverGrants: peer === null ? null : grants,
            }),
      CopiedText: ($, { text }) =>
        $.evolve({}).run(CopyText.make({ text }).pipe(Command.asNoop)),
      SelectedDetailsTab: ($, { tab }) => $.evolve({ detailsTab: tab }),
      ToggledSection: ($, { section }) =>
        $.evolve({
          collapsedSections: toggleSection($.model.collapsedSections, section),
        }),
      // Filters live in the route, kept from node to node within Focus.
      ChangedFilters: ($, { change }) =>
        $.run(
          Router.patchSearch(AppRoute, $.props.route, change, {
            history: "replace",
          }).pipe(Command.asNoop),
        ),
      OpenedMenu: ($, { menu }) => $.evolve({ openMenu: menu }),
      ClosedMenu: ($, { menu }) =>
        $.model.openMenu === menu ? $.evolve({ openMenu: null }) : $.evolve({}),
      // An issue's rule opens in the Policy tab, pinned so it stays lit.
      OpenedIssueRule: ($, { via, index }) =>
        $.evolve({
          openMenu: null,
          pinned: { via, rule: index, from: null, to: null, part: "rule" },
          hoverTrace: null,
          selectedLine: null,
          detailsOpen: true,
          detailsTab: "policy",
        }),
    },
    // Escape is left unprevented so an open popup's own Escape closes it.
    subscriptions: () => [
      HtmlSubscription.keySequences(
        [
          {
            key: "Escape",
            message: Message.PressedEscape(),
            whileTyping: true,
          },
        ],
        { preventDefault: false },
      ),
    ],
    head: () => [Head.title("Focus - Tailnet grants")],
    view: (h, model) => {
      const route = h.props.route;
      const { focus, device } = idsOf(route);
      const href = (id: string) =>
        AppRoute.Index.href({ search: { ...route.search, focus: id } });
      // The directory opens unfiltered: Focus's filters stay here.
      const home = AppRoute.Index.href({ search: {} });
      const back = LinkButton(h, {
        label: "All devices",
        icon: "back",
        href: home,
      });
      return AsyncResult.match(keepLastGraph(h.queries.graph), {
        onInitial: () => Loading(h, { search: route.search, home }),
        onFailure: ({ cause }) =>
          Page(h, {
            title: focus,
            children: [
              back,
              Notice(h, { tone: "error" }).children(failureMessage(cause)),
            ],
          }),
        onSuccess: ({ value }) => {
          const filters = filtersFromSearch(route.search);
          const loaded = (result: typeof h.queries.liveGraph) =>
            AsyncResult.match(keepLastGraph(result), {
              onInitial: () => undefined,
              onFailure: () => undefined,
              onSuccess: ({ value: graph }) => graph,
            });
          const previewValue =
            h.props.preview === null
              ? undefined
              : loaded(h.queries.previewGraph);
          const members = viewMembers(
            previewValue === undefined
              ? undefined
              : prChanges(previewValue, loaded(h.queries.liveGraph)),
            filters,
          );
          // Changes mode keeps only the nodes the preview changes,
          // then the filters narrow those as usual.
          const changed = changesMode(h.props.preview)
            ? changesGraph(value, [focus, device])
            : value;
          const shown = shownGraph(changed, filters, [focus, device], members);
          // The preview's diff, in Changes mode.
          const diff =
            value.diff === undefined ? undefined : indexDiff(value.diff);
          // The whole snapshot's index: the trail, details and peers read it.
          const index = keptFor(value).index;
          const details = detailsAround(value, focus);
          if (details === null)
            return Page(h, {
              title: focus,
              children: [
                back,
                EmptyState(h, {
                  message: "This device is not in the snapshot.",
                }),
              ],
            });
          const {
            index: shownIndex,
            layout,
            lines,
            legend,
          } = drawnAround(
            // Changes mode draws changed pairs alone.
            changesMode(h.props.preview) ? changedOnlyGraph(shown) : shown,
            focus,
          );
          const camera = cameraFor(model.camera, focus);
          const box = boundsOf(framedSpots(layout));
          // The graph keeps a margin of 20 around its bounds.
          const margined = {
            minX: box.minX - FIT_MARGIN,
            minY: box.minY - FIT_MARGIN,
            maxX: box.maxX + FIT_MARGIN,
            maxY: box.maxY + FIT_MARGIN,
          };
          const insets = { top: 0, bottom: 0, left: 0, ...model.insets };
          // The SVG always shows the fit; the camera moves the scene inside it.
          const fit = viewBoxOf(
            margined,
            model.size,
            homeCamera(focus),
            insets,
          );
          const view = viewBoxOf(margined, model.size, camera, insets);
          const query = model.query.trim().toLowerCase();
          const matches = (node: (typeof value.nodes)[number]) =>
            query === "" ||
            [
              node.name,
              node.type,
              node.owner ?? "",
              node.address ?? "",
              ...node.tags,
            ]
              .join(" ")
              .toLowerCase()
              .includes(query);
          const walk = windowTrail(trailFor(model.trail, device, focus));
          const nameOf = (id: string) => index.nodes.get(id)?.name ?? id;
          // A line key from before the focus moved no longer names a line.
          const selected = lines.find(
            (line) => line.key === model.selectedLine,
          );
          const hovered = lines.find((line) => line.key === model.hoverLine);
          const lit = litState({
            graph: value,
            lines,
            parents: layout.tree.parents,
            focus,
            hoverNode: model.hoverNode,
            hoverLine: hovered?.key ?? null,
            selectedLine: selected?.key ?? null,
            hoverTrace: model.hoverTrace,
            pinned: model.pinned,
          });
          const countRole = (role: "src" | "dst") =>
            [...(lit?.nodes.values() ?? [])].filter(
              (r) => r === role || r === "both",
            ).length;
          const traceMessage = (trace: Trace | null) =>
            Message.TracedRule({ trace });
          const toggle = (panel: "devices" | "details", open: boolean) =>
            Button(h, {
              label: panel === "devices" ? "Device list" : "Details",
              icon: "sidebar",
              variant: "icon",
              expanded: open,
              onClick: () => Message.ToggledPanel({ panel }),
            });
          const rows = rowsOf(changed);
          const menu = (key: string) => ({
            key,
            open: model.openMenu === key,
            onOpen: () => Message.OpenedMenu({ menu: key }),
            onClose: () => Message.ClosedMenu({ menu: key }),
          });
          const issues =
            value.issues.length === 0
              ? null
              : IssuePill(h, {
                  label: headlineOf(value.issues),
                  severity: worstOf(value.issues),
                  // A row opens its first rule in the Policy tab.
                  items: pillItems(value.issues, (issue) => {
                    const first = issue.rules[0];
                    return first === undefined
                      ? {}
                      : {
                          onClick: () =>
                            Message.OpenedIssueRule({
                              via: first.via,
                              index: first.index,
                            }),
                        };
                  }),
                  ...menu("issues"),
                });
          return (
            h.main
              .class("shell")
              // The saved rail width, there from the first frame; its handle drags it.
              .style({
                "--nav-size":
                  model.navWidth === null ? undefined : `${model.navWidth}px`,
              })
              .children(
                h.h1.class("sr-only").children(details.node.name),
                h.div
                  .class("focus-layout")
                  .attr("data-devices", model.devicesOpen ? "open" : "folded")
                  .attr("data-details", model.detailsOpen ? "open" : "folded")
                  .children(
                    Sidebar(h, {
                      title: "Tailnet explorer",
                      subtitle: value.tailnet,
                      collapsed: !model.devicesOpen,
                      ...(model.devicesOpen
                        ? {
                            edge: NavResizeHandle(h, {
                              value: model.navWidth,
                              target: ".shell",
                              onResize: (width) =>
                                Message.ResizedNav({ width }),
                            }),
                          }
                        : {}),
                      href: home,
                      linkTitle: "Back to all devices",
                      search: model.devicesOpen
                        ? SearchField(h, {
                            label: "Find a device, tag or Service",
                            placeholder: "Find a device...",
                            name: "find",
                            value: model.query,
                            onInput: (text) =>
                              Message.SearchedDevices({ value: text }),
                          })
                        : SidebarItem(h, {
                            key: "search",
                            label: "Find a device",
                            icon: "search",
                            onClick: () =>
                              Message.ToggledPanel({ panel: "devices" }),
                          }),
                      children: [
                        h.nav
                          .class("sidebar-nav")
                          .attr("aria-label", "Devices")
                          .children(
                            sidebarGroups(shown.nodes).flatMap((group) => {
                              const nodes = group.nodes.filter(matches);
                              return nodes.length === 0
                                ? []
                                : [
                                    SidebarGroup(h, {
                                      title: group.title,
                                      count: nodes.length,
                                      children: nodes.map((node) =>
                                        SidebarItem(h, {
                                          key: node.id,
                                          label: node.name,
                                          mark: FamilyChip(h, {
                                            family: familyOf(node),
                                            icon: iconForType(node.type),
                                          }),
                                          detail: whereOf(node),
                                          href: href(node.id),
                                          active: node.id === focus,
                                          ...(node.kind === "device"
                                            ? {
                                                trailing: StatusDot(h, {
                                                  status: node.status,
                                                }),
                                              }
                                            : {}),
                                        }),
                                      ),
                                    }).key(group.family),
                                  ];
                            }),
                          ),
                      ],
                    }),
                    h.section
                      .class("centre")
                      .attr("aria-label", "What the focused device can reach")
                      .children(
                        Toolbar(h, {
                          start: toggle("devices", model.devicesOpen),
                          end: Cluster(h).children(
                            issues,
                            toggle("details", model.detailsOpen).attr(
                              "data-flip",
                              "true",
                            ),
                          ),
                          children: [
                            Trail(h, {
                              label: "Focus trail",
                              steps: [
                                {
                                  key: "all",
                                  label: "All devices",
                                  href: home,
                                },
                                ...(walk.cut
                                  ? [{ key: "cut", label: "…" }]
                                  : []),
                                ...walk.steps.map((id) => {
                                  const node = index.nodes.get(id);
                                  return {
                                    key: id,
                                    label: nameOf(id),
                                    href: href(id),
                                    ...(node === undefined || id !== device
                                      ? {}
                                      : {
                                          badge:
                                            FAMILY_LABELS[
                                              familyOf(node)
                                            ].toLowerCase(),
                                        }),
                                  };
                                }),
                              ],
                            }),
                          ],
                        }),
                        FilterBar(h, {
                          filters,
                          rows: tabRows(rows, filters.tab),
                          counts: {
                            all: rows.devices.length + rows.services.length,
                            devices: rows.devices.length,
                            services: rows.services.length,
                          },
                          menu,
                          onChange: (change) =>
                            Message.ChangedFilters({ change }),
                        }),
                        FocusCanvas(h, {
                          index: shownIndex,
                          // Descriptions count the real reach, not the changed pairs.
                          reach: keptFor(shown).index.reach,
                          focus,
                          // A Live | Changes flip replays like a filter change.
                          filter: `${filterKey(filters, [], members)}|${h.props.preview?.mode ?? "live"}`,
                          layout,
                          lines,
                          fit,
                          view,
                          size: model.size,
                          right: model.insets.right,
                          camera,
                          zoom: {
                            percent: Math.round(
                              (model.size.width / view.width) * 100,
                            ),
                            onZoomOut: () =>
                              Message.ZoomedBy({ factor: 1 / 1.25 }),
                            onZoomIn: () => Message.ZoomedBy({ factor: 1.25 }),
                            onFit: () => Message.FittedView(),
                          },
                          lit,
                          selectedLine: selected?.key ?? null,
                          tip:
                            hovered === undefined || model.tip === null
                              ? null
                              : { ...model.tip, view: tipOf(index, hovered) },
                          trace:
                            model.pinned === null
                              ? null
                              : {
                                  title: `Tracing ${ruleName(model.pinned.via, model.pinned.rule)}`,
                                  sources: countRole("src"),
                                  destinations: countRole("dst"),
                                  onClear: () => Message.ClearedPin(),
                                },
                          onCanvas: (event) =>
                            event._tag === "Resized"
                              ? Message.ResizedCanvas(event)
                              : event._tag === "Panned"
                                ? Message.StartedPan()
                                : Message.SettledCamera({
                                    camera: event.camera,
                                  }),
                          onNode: (id) => Message.ClickedNode({ id }),
                          onNodeEnter: (id) => Message.HoveredNode({ id }),
                          onNodeLeave: () => Message.LeftNode(),
                          onLine: (key) => Message.ClickedLine({ key }),
                          onLineEnter: (key, point) =>
                            Message.HoveredLine({ key, ...point }),
                          onLineLeave: () => Message.LeftLine(),
                          diff,
                        }),
                        Legend(h, {
                          label: "Line legend",
                          items: [
                            // In Changes mode every line is coloured
                            // by its change, so the changes on screen stand in
                            // for the directions.
                            ...(diff !== undefined &&
                            changesMode(h.props.preview)
                              ? changesOnScreen(
                                  diff,
                                  lines,
                                  removedPairs(diff, layout, focus).length,
                                ).map((change) => ({
                                  key: `change:${change}`,
                                  label: CHANGE_NAMES[change],
                                  sample: { type: "change" as const, change },
                                }))
                              : legend.dirs.map((dir) => ({
                                  key: `dir:${dir}`,
                                  label: DIR_NAMES[dir],
                                  sample: { type: "dir" as const, dir },
                                }))),
                            ...legend.kinds
                              .filter(({ kind }) => kind !== "ports")
                              .map(({ kind, label }) => ({
                                key: `kind:${kind}`,
                                label,
                                sample: { type: "kind" as const, kind },
                              })),
                            ...legend.families.map((family) => ({
                              key: `family:${family}`,
                              label: FAMILY_SHORT_LABELS[family],
                              sample: { type: "family" as const, family },
                            })),
                          ],
                        }),
                      ),
                    Panel(h, {
                      side: "right",
                      title: "Details",
                      open: model.detailsOpen,
                      edge: ResizeHandle(h, {
                        label: "Resize details",
                        value: model.detailsWidth,
                        target: ".focus-layout",
                        grows: "left",
                        tokens: {
                          size: "--details-size",
                          width: "--details-width",
                          min: "--details-min-width",
                          max: "--details-max-width",
                        },
                        onResize: (width) => Message.ResizedDetails({ width }),
                      }),
                      children: [
                        DetailsPanel(h, {
                          graph: value,
                          index,
                          focus,
                          device,
                          node: details.node,
                          details,
                          lines,
                          trail: trailFor(model.trail, device, focus),
                          lit,
                          hoverNode: model.hoverNode,
                          hoverLine: hovered?.key ?? null,
                          hoverGrants: model.hoverGrants,
                          selectedLine: selected?.key ?? null,
                          hoverTrace: model.hoverTrace,
                          pinned: model.pinned,
                          takenAt: value.takenAt,
                          tab: model.detailsTab,
                          onTab: (tab) => Message.SelectedDetailsTab({ tab }),
                          collapsed: model.collapsedSections,
                          onToggleSection: (section) =>
                            Message.ToggledSection({ section }),
                          href,
                          onFocus: (id) => Message.ClickedNode({ id }),
                          onHoverNode: (id) =>
                            id === null
                              ? Message.LeftNode()
                              : Message.HoveredNode({ id }),
                          onHoverLine: (key) =>
                            Message.HoveredPanelLine({ key }),
                          onHoverCapability: (peer, grants) =>
                            Message.HoveredCapability({ peer, grants }),
                          onTrace: traceMessage,
                          onPin: (trace) => Message.PinnedRule({ trace }),
                          onCopy: (text) => Message.CopiedText({ text }),
                        }),
                      ],
                    }),
                  ),
                Toasts(h),
              )
          );
        },
      });
    },
  })
  .pipe(
    Component.provide(GetGraph.layer),
    Component.provide(Layer.provideMerge(CopyText.layer, Toaster.layer)),
    Component.provide(SaveWidth.layer),
  );

export const Focus = FocusNoDeps;
