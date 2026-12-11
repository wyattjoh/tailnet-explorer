import { type IconName } from "../components/index.ts";
import type { Filters, SortKey, Tab } from "./model.ts";
import type { RailView } from "./overview.ts";

// The directory's static chrome: what its bar, title and table show whatever
// the data, shared by `Directory` and its loading placeholder.

export const STATUSES = [
  { value: "online", label: "Online" },
  { value: "offline", label: "Offline" },
];
export const SEGMENTS = [
  { value: "all", label: "All" },
  { value: "devices", label: "Machines" },
  { value: "services", label: "Services" },
] as const;
export const ICONS: Readonly<Record<string, IconName>> = {
  all: "grid",
  devices: "laptop",
  services: "service",
};
export const VIEW_ICONS: Readonly<Record<RailView, IconName>> = {
  key: "key",
  update: "up",
  unauthorized: "shield",
  offline: "clock",
  subnet: "route",
  exit: "exit",
  host: "service",
  // An open PR preview's views.
  "pr-gained": "plus",
  "pr-lost": "minus",
  "pr-ports": "target",
  "pr-rule": "shield",
};
export const TYPES = [
  { value: "admin", label: "Admin" },
  { value: "tagged", label: "Tagged" },
  { value: "other", label: "Other" },
];

export type Column = {
  readonly key: string;
  readonly label: string;
  readonly sort?: SortKey;
  readonly wide?: boolean;
};
const MACHINE_COLUMNS: readonly Column[] = [
  { key: "name", label: "Machine", sort: "name" },
  { key: "address", label: "Address", wide: true },
  { key: "os", label: "OS", wide: true },
  { key: "hosts", label: "Services", sort: "hosts", wide: true },
  { key: "badges", label: "Access", wide: true },
  { key: "status", label: "Status", sort: "status" },
];
export const COLUMNS: Readonly<Record<Tab, readonly Column[]>> = {
  all: [{ ...MACHINE_COLUMNS[0]!, label: "Name" }, ...MACHINE_COLUMNS.slice(1)],
  devices: MACHINE_COLUMNS,
  services: [
    { key: "name", label: "Service", sort: "name" },
    { key: "host", label: "Hosted on", sort: "hosts" },
    { key: "address", label: "Address", wide: true },
  ],
};

/** A changed rule's rail icon, by its change. */
export const RULE_ICONS: Readonly<
  Record<"added" | "removed" | "changed", IconName>
> = { added: "plus", removed: "minus", changed: "shield" };

/** A sort header's arrow: Name runs A to Z; the rest run largest (or online) first. */
export const sortDirection = (filters: Filters, sort: SortKey): "up" | "down" =>
  (sort === "name" ? filters.order === "desc" : filters.order === "asc")
    ? "down"
    : "up";

/** The title bar's icon: the rail view's, a person's, else the tab's. */
export const titleIcon = (filters: Filters, id: string): IconName =>
  filters.view !== ""
    ? VIEW_ICONS[filters.view]
    : filters.owner !== ""
      ? "user"
      : (ICONS[id] ?? "grid");
