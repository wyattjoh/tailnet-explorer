import { Option, Schema } from "effect";
import type { GraphData } from "../graph-schema.ts";
import {
  PR_VIEWS,
  PR_VIEW_LABELS,
  VIEWS,
  VIEW_ITEMS,
  isPrView,
  ownerName,
  viewsOf,
  type RailView,
  type ViewKey,
} from "./overview.ts";

export type Node = GraphData["nodes"][number];

export const SORT_KEYS = ["name", "status", "hosts"] as const;
export type SortKey = (typeof SORT_KEYS)[number];
export const TABS = ["all", "devices", "services"] as const;
export type Tab = (typeof TABS)[number];

export const ACCESS = [
  ["ssh", "SSH", "ssh"],
  ["funnel", "Funnel", "funnel"],
  ["self", "This device", "neutral"],
] as const;
export type AccessKey = (typeof ACCESS)[number][0];
const ACCESS_KEYS = [
  "ssh",
  "funnel",
  "self",
] as const satisfies readonly AccessKey[];

export const FAMILY_ORDER = ["admin", "tagged", "other", "service"] as const;
export const FAMILY_NAMES: Readonly<Record<string, string>> = {
  admin: "Admin devices",
  tagged: "Tagged devices",
  other: "Other devices",
  service: "Services",
};

const Family = Schema.Literals(FAMILY_ORDER);
const Status = Schema.Literals(["online", "offline"]);
const AccessKeySchema = Schema.Literals(ACCESS_KEYS);

/**
 * The directory's state as route search fields. Each is optional: a value
 * that fails to decode (an unknown tab, a sort that is not a column) counts
 * as absent and the Router drops it from the URL. A multi-select is a
 * repeated key (`?tags=a&tags=b`).
 */
export const FilterFields = {
  tab: Schema.optional(Schema.Literals(TABS)),
  q: Schema.optional(Schema.String),
  family: Schema.optional(Family),
  status: Schema.optional(Status),
  os: Schema.optional(Schema.String),
  tags: Schema.optional(Schema.Array(Schema.String)),
  access: Schema.optional(Schema.Array(AccessKeySchema)),
  view: Schema.optional(Schema.Literals([...VIEWS, ...PR_VIEWS])),
  /** With `view=pr-rule`, the changed rule on show (`prRuleKey`). */
  rule: Schema.optional(Schema.String),
  owner: Schema.optional(Schema.String),
  sort: Schema.optional(Schema.Literals(SORT_KEYS)),
  order: Schema.optional(Schema.Literals(["asc", "desc"])),
};
export const FilterSearch = Schema.Struct(FilterFields);

export const FILTER_KEYS = [
  "tab",
  "q",
  "family",
  "status",
  "os",
  "tags",
  "access",
  "view",
  "rule",
  "owner",
  "sort",
  "order",
] as const satisfies readonly (keyof typeof FilterFields)[];
export type FilterKey = (typeof FILTER_KEYS)[number];
export type SearchPatch = typeof FilterSearch.Type;

export type Filters = {
  readonly tab: Tab;
  readonly q: string;
  readonly family: string;
  readonly status: string;
  readonly os: string;
  readonly tags: readonly string[];
  readonly access: readonly AccessKey[];
  readonly view: RailView | "";
  readonly rule: string;
  readonly owner: string;
  readonly sort: SortKey;
  readonly order: "asc" | "desc";
};

export const filtersFromSearch = (search: SearchPatch): Filters => ({
  tab: search.tab ?? "all",
  q: search.q ?? "",
  family: search.family ?? "",
  status: search.status ?? "",
  os: search.os ?? "",
  tags: search.tags ?? [],
  access: search.access ?? [],
  view: search.view ?? "",
  rule: search.rule ?? "",
  owner: search.owner ?? "",
  sort: search.sort ?? "name",
  order: search.order ?? "asc",
});

const decodeOne = <S extends Schema.Decoder<unknown>>(schema: S) => {
  const decode = Schema.decodeUnknownOption(schema);
  return (value: string) => Option.getOrUndefined(decode(value));
};
const family = decodeOne(Family);
const status = decodeOne(Status);
const access = decodeOne(AccessKeySchema);
export const tabFrom = decodeOne(Schema.Literals(TABS));

/** What a pick in a filter select changes; "any" is the single selects' reset. */
export const pickPatch = (
  key: "family" | "status" | "os" | "tags" | "access",
  values: readonly string[],
): SearchPatch => {
  const first = values.find((item) => item !== "any");
  switch (key) {
    case "tags":
      return { tags: values.length === 0 ? undefined : values };
    case "access": {
      const keys = values.flatMap((value) => access(value) ?? []);
      return { access: keys.length === 0 ? undefined : keys };
    }
    case "family":
      return { family: first === undefined ? undefined : family(first) };
    case "status":
      return { status: first === undefined ? undefined : status(first) };
    case "os":
      return { os: first };
  }
};

/**
 * Switching tab resets the sort and tags, which mean different things per
 * tab; Services have no family, OS, access, rail view or owner (all of them
 * describe devices, so they would list nothing), so they drop those too.
 */
export const tabPatch = (tab: Tab): SearchPatch => ({
  tab: tab === "all" ? undefined : tab,
  tags: undefined,
  sort: undefined,
  order: undefined,
  ...(tab === "services"
    ? {
        family: undefined,
        os: undefined,
        access: undefined,
        view: undefined,
        rule: undefined,
        owner: undefined,
      }
    : {}),
});

/** A column click: a new column starts at its default order, the same one flips. */
export const sortPatch = (filters: Filters, sort: SortKey): SearchPatch => {
  const order =
    filters.sort === sort && filters.order === "asc" ? "desc" : "asc";
  return {
    sort: sort === "name" ? undefined : sort,
    order: order === "asc" ? undefined : order,
  };
};

export const clearPatch: SearchPatch = {
  q: undefined,
  family: undefined,
  status: undefined,
  os: undefined,
  tags: undefined,
  access: undefined,
  view: undefined,
  rule: undefined,
  owner: undefined,
};

const present = (value: unknown) =>
  value !== undefined &&
  value !== "" &&
  !(Array.isArray(value) && value.length === 0);

/**
 * The search after a patch: only the directory's keys, the ones that hold a
 * value. Anything else in `search` (such as `device`) is dropped.
 */
export const nextSearch = (
  search: SearchPatch,
  patch: SearchPatch,
): SearchPatch => {
  const merged = { ...search, ...patch };
  return {
    ...(present(merged.tab) ? { tab: merged.tab } : {}),
    ...(present(merged.q) ? { q: merged.q } : {}),
    ...(present(merged.family) ? { family: merged.family } : {}),
    ...(present(merged.status) ? { status: merged.status } : {}),
    ...(present(merged.os) ? { os: merged.os } : {}),
    ...(present(merged.tags) ? { tags: merged.tags } : {}),
    ...(present(merged.access) ? { access: merged.access } : {}),
    ...(present(merged.view) ? { view: merged.view } : {}),
    ...(present(merged.rule) ? { rule: merged.rule } : {}),
    ...(present(merged.owner) ? { owner: merged.owner } : {}),
    ...(present(merged.sort) ? { sort: merged.sort } : {}),
    ...(present(merged.order) ? { order: merged.order } : {}),
  };
};

const hasFilters = (search: SearchPatch) =>
  FILTER_KEYS.some((key) => present(search[key]));

/** Every filter key cleared, as a route patch. */
export const CLEARED_FILTERS: SearchPatch = Object.fromEntries(
  FILTER_KEYS.map((key) => [key, undefined]),
);

/** The route's search: a page's filters, and the node a Focus opens. */
export type PageSearch = SearchPatch & {
  readonly device?: string | undefined;
  readonly focus?: string | undefined;
};

/** Whether a search opens a Focus (`device` or `focus`) rather than the directory. */
export const opensFocus = (search: PageSearch): boolean =>
  search.device !== undefined || search.focus !== undefined;

/** The search of a link from the directory into a node's Focus: the node alone, with no filters. */
export const focusSearch = (id: string) => ({ device: id, focus: id });

/**
 * Whether a move from `previous` to `next` crosses between the directory
 * and Focus with filters still in `next`: each page's filters are its own,
 * so they are cleared on the way in (`CLEARED_FILTERS`). A move within a
 * page, or a reload, keeps them.
 */
export const carriesFilters = (
  previous: PageSearch,
  next: PageSearch,
): boolean => opensFocus(previous) !== opensFocus(next) && hasFilters(next);

export type Row = {
  readonly node: Node;
  readonly family: Node["family"];
  readonly status: string;
  readonly online: number;
  readonly tags: readonly string[];
  readonly search: string;
  readonly access: readonly AccessKey[];
  /** The rail views (attention and roles) a device is in. */
  readonly views: readonly ViewKey[];
  readonly hosts: number;
  readonly hostNodes: readonly Node[];
};

export const field = (node: Node, label: string): string =>
  node.fields.find((item) => item.name === label)?.value ?? "";

export const buildRows = (
  graph: GraphData,
): { readonly devices: readonly Row[]; readonly services: readonly Row[] } => {
  const byId = new Map(graph.nodes.map((node) => [node.id, node]));
  // A "hosts" edge runs from a Service to the device that hosts it.
  const hostedOn = new Map<string, string[]>();
  const hostsOf = new Map<string, number>();
  const ssh = new Set<string>();
  const funnel = new Set<string>();
  for (const edge of graph.edges) {
    if (edge.kind === "hosts") {
      hostedOn.set(edge.from, [...(hostedOn.get(edge.from) ?? []), edge.to]);
      hostsOf.set(edge.to, (hostsOf.get(edge.to) ?? 0) + 1);
    }
    if (edge.kind === "funnel") funnel.add(edge.to);
    if (edge.kind === "ssh") ssh.add(edge.to);
  }
  const devices = graph.nodes
    .filter((node) => node.kind === "device")
    .map((node): Row => {
      const access: AccessKey[] = [];
      if (ssh.has(node.id)) access.push("ssh");
      if (funnel.has(node.id)) access.push("funnel");
      if (node.self === true) access.push("self");
      return {
        node,
        family: node.family,
        status: node.status,
        online: node.status === "online" ? 1 : 0,
        tags: node.tags,
        search: [
          node.name,
          node.owner ?? "",
          node.os ?? "",
          field(node, "Tailnet IPs"),
          field(node, "MagicDNS"),
          ...node.tags,
        ]
          .join(" ")
          .toLowerCase(),
        access,
        views: viewsOf(node, graph.takenAt, hostsOf.get(node.id) ?? 0),
        hosts: hostsOf.get(node.id) ?? 0,
        hostNodes: [],
      };
    });
  const services = graph.nodes
    .filter((node) => node.kind === "service")
    .map((node): Row => {
      const hostNodes = (hostedOn.get(node.id) ?? []).flatMap((id) => {
        const host = byId.get(id);
        return host === undefined ? [] : [host];
      });
      const online = hostNodes.some((host) => host.status === "online");
      return {
        node,
        family: node.family,
        status: hostNodes.length === 0 ? "" : online ? "online" : "offline",
        online: online ? 1 : 0,
        tags: [...new Set(hostNodes.flatMap((host) => host.tags))],
        search: [
          node.name,
          field(node, "Virtual IPs"),
          ...hostNodes.flatMap((host) => [host.name, ...host.tags]),
        ]
          .join(" ")
          .toLowerCase(),
        access: [],
        views: [],
        hosts: hostNodes.length,
        hostNodes,
      };
    });
  return { devices, services };
};

export const matches = (
  row: Row,
  filters: Filters,
  members?: ReadonlySet<string>,
): boolean => {
  const query = filters.q.trim().toLowerCase();
  if (
    query !== "" &&
    !query.split(/\s+/).every((word) => row.search.includes(word))
  )
    return false;
  if (filters.family !== "" && row.family !== filters.family) return false;
  if (filters.status !== "" && row.status !== filters.status) return false;
  if (filters.os !== "" && row.node.os !== filters.os) return false;
  if (
    filters.tags.length > 0 &&
    !filters.tags.some((tag) => row.tags.includes(tag))
  )
    return false;
  if (
    filters.access.length > 0 &&
    !filters.access.some((key) => row.access.some((item) => item === key))
  )
    return false;
  // A PR view's members come from the preview's diff (`viewMembers`), not
  // the row; unknown (no preview, or not read yet), it narrows nothing.
  if (isPrView(filters.view)) {
    if (members !== undefined && !members.has(row.node.id)) return false;
  } else if (filters.view !== "" && !row.views.includes(filters.view))
    return false;
  if (filters.owner !== "" && row.node.owner !== filters.owner) return false;
  return true;
};

/** Name runs A to Z; status and hosts run online or largest first. */
export const compareRows = (filters: Filters) => (a: Row, b: Row) => {
  const name = a.node.name.localeCompare(b.node.name);
  const primary =
    filters.sort === "name"
      ? name
      : filters.sort === "status"
        ? b.online - a.online
        : b.hosts - a.hosts;
  return (filters.order === "desc" ? -primary : primary) || name;
};

export const visibleRows = (
  rows: readonly Row[],
  filters: Filters,
  members?: ReadonlySet<string>,
): readonly Row[] =>
  rows
    .filter((row) => matches(row, filters, members))
    .sort(compareRows(filters));

export type Group = { readonly family: string; readonly rows: readonly Row[] };

/** Sorted by name, devices sit in the sidebar's family groups. */
export const groupRows = (
  rows: readonly Row[],
  filters: Filters,
): readonly Group[] => {
  if (filters.tab === "services" || filters.sort !== "name")
    return [{ family: "", rows }];
  return FAMILY_ORDER.map((family) => ({
    family,
    rows: rows.filter((row) => row.family === family),
  })).filter((group) => group.rows.length > 0);
};

/** The rows a tab lists: every node, only machines, or only Services. */
export const tabRows = (
  rows: { readonly devices: readonly Row[]; readonly services: readonly Row[] },
  tab: Tab,
): readonly Row[] =>
  tab === "devices"
    ? rows.devices
    : tab === "services"
      ? rows.services
      : [...rows.devices, ...rows.services];

/** Every key a rail item replaces before it sets its own. */
const REPLACED: SearchPatch = {
  q: undefined,
  tab: undefined,
  family: undefined,
  status: undefined,
  os: undefined,
  tags: undefined,
  access: undefined,
  view: undefined,
  rule: undefined,
  owner: undefined,
};

/** A rail view replaces every filter with itself; the lit one clears itself. */
export const viewPatch = (filters: Filters, view: RailView): SearchPatch =>
  filters.view === view
    ? { view: undefined, rule: undefined }
    : { ...REPLACED, view };

/** A PR rule item shows the devices its rule changes; the lit one clears itself. */
export const rulePatch = (filters: Filters, rule: string): SearchPatch =>
  filters.view === "pr-rule" && filters.rule === rule
    ? { view: undefined, rule: undefined }
    : { ...REPLACED, view: "pr-rule", rule };

/** A rail person replaces every filter with their devices; the lit one clears itself. */
export const ownerPatch = (filters: Filters, login: string): SearchPatch =>
  filters.owner === login
    ? { owner: undefined }
    : { ...REPLACED, owner: login };

const TAB_TITLES: Readonly<Record<Tab, string>> = {
  all: "All nodes",
  devices: "Machines",
  services: "Services",
};

/** What the page is titled: the view or person on show, else the tab. */
export const pageTitle = (
  filters: Filters,
  people: GraphData["people"] = [],
): { readonly id: string; readonly label: string } => {
  if (filters.view !== "") {
    const view = filters.view;
    if (isPrView(view))
      return {
        id: view,
        label:
          view === "pr-rule" && filters.rule !== ""
            ? `${PR_VIEW_LABELS[view]} ${filters.rule.split(":")[1] ?? ""}`.trim()
            : PR_VIEW_LABELS[view],
      };
    return {
      id: view,
      label: VIEW_ITEMS.find((item) => item.view === view)?.label ?? view,
    };
  }
  if (filters.owner !== "")
    return { id: filters.owner, label: ownerName(filters.owner, people) };
  return { id: filters.tab, label: TAB_TITLES[filters.tab] };
};

export const isFiltered = (filters: Filters): boolean =>
  filters.q !== "" ||
  filters.family !== "" ||
  filters.status !== "" ||
  filters.os !== "" ||
  filters.tags.length > 0 ||
  filters.access.length > 0 ||
  filters.view !== "" ||
  filters.owner !== "";

/** The Access options: "This device" only when some row is the viewer's own device. */
export const accessOptions = (
  rows: readonly Row[],
): readonly { readonly value: AccessKey; readonly label: string }[] =>
  ACCESS.filter(
    ([key]) => key !== "self" || rows.some((row) => row.access.includes(key)),
  ).map(([value, label]) => ({ value, label }));

export const osOptions = (rows: readonly Row[]): readonly string[] =>
  [
    ...new Set(rows.flatMap((row) => (row.node.os ? [row.node.os] : []))),
  ].sort();

export const tagCounts = (
  rows: readonly Row[],
): readonly (readonly [string, number])[] => {
  const counts = new Map<string, number>();
  for (const row of rows)
    for (const tag of row.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  return [...counts].sort(([a], [b]) => a.localeCompare(b));
};

export const plural = (n: number, word: string) =>
  `${n} ${word}${n === 1 ? "" : "s"}`;

/** "3 hrs ago" style; measured from the snapshot, so a render is repeatable. */
export const ago = (when: string | undefined, takenAt: string): string => {
  if (!when) return "Offline";
  const minutes =
    Math.max(0, (Date.parse(takenAt) || Date.now()) - Date.parse(when)) / 60000;
  const [n, unit] =
    minutes < 60
      ? [minutes, "min"]
      : minutes < 1440
        ? [minutes / 60, "hr"]
        : minutes < 43200
          ? [minutes / 1440, "day"]
          : minutes < 525600
            ? [minutes / 43200, "mo"]
            : [minutes / 525600, "yr"];
  const whole = Math.max(1, Math.floor(Number(n)));
  return `${whole} ${unit}${whole === 1 || unit === "min" || unit === "hr" || unit === "mo" ? "" : "s"} ago`;
};
