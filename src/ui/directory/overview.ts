import type { GraphData } from "../graph-schema.ts";

type Node = GraphData["nodes"][number];

/** The saved views the rail offers: attention items, then roles. */
export const VIEWS = [
  "key",
  "update",
  "unauthorized",
  "offline",
  "subnet",
  "exit",
  "host",
] as const;
export type ViewKey = (typeof VIEWS)[number];

/**
 * The rail's views of an open PR preview: the devices it gains or
 * loses access for, or changes ports on, and the devices one changed rule
 * touches (with the route's `rule` key). Their members come from the
 * preview's diff (`previews/changes/rail.ts`), not from a row.
 */
export const PR_VIEWS = [
  "pr-gained",
  "pr-lost",
  "pr-ports",
  "pr-rule",
] as const;
export type PrView = (typeof PR_VIEWS)[number];
export type RailView = ViewKey | PrView;

export const isPrView = (view: string): view is PrView =>
  PR_VIEWS.some((item) => item === view);

export const PR_VIEW_LABELS: Readonly<Record<PrView, string>> = {
  "pr-gained": "Gained access",
  "pr-lost": "Lost access",
  "pr-ports": "Ports changed",
  "pr-rule": "Rule",
};

export type ViewItem = {
  readonly view: ViewKey;
  readonly group: "attention" | "roles";
  readonly label: string;
};

export const VIEW_ITEMS: readonly ViewItem[] = [
  { view: "key", group: "attention", label: "Expiring" },
  { view: "update", group: "attention", label: "Outdated" },
  { view: "unauthorized", group: "attention", label: "Not authorized" },
  { view: "offline", group: "attention", label: "Stale" },
  { view: "subnet", group: "roles", label: "Subnet routers" },
  { view: "exit", group: "roles", label: "Exit nodes" },
  { view: "host", group: "roles", label: "Service hosts" },
];

const DAY_MS = 86_400_000;
/** A key counts as expiring this many days before it expires. */
export const KEY_WARN_DAYS = 14;
/** A device counts as gone after this many days offline. */
export const OFFLINE_DAYS = 7;

const time = (iso: string | undefined) =>
  iso === undefined ? Number.NaN : Date.parse(iso);

/**
 * The attention views a device belongs to, measured from `readAt` (the
 * snapshot's `takenAt`) so a render is repeatable. Key: expires within
 * 14 days (inclusive) or already has, unless expiry is disabled. Offline:
 * last seen more than 7 days before.
 */
export const attentionOf = (node: Node, readAt: string): readonly ViewKey[] => {
  if (node.kind !== "device") return [];
  const now = time(readAt);
  const views: ViewKey[] = [];
  const expires = time(node.expires);
  if (
    node.keyExpiryDisabled !== true &&
    !Number.isNaN(expires) &&
    !Number.isNaN(now) &&
    expires - now <= KEY_WARN_DAYS * DAY_MS
  )
    views.push("key");
  if (node.updateAvailable === true) views.push("update");
  if (node.authorized === false) views.push("unauthorized");
  const seen = time(node.lastSeen);
  if (
    node.status === "offline" &&
    !Number.isNaN(seen) &&
    !Number.isNaN(now) &&
    now - seen > OFFLINE_DAYS * DAY_MS
  )
    views.push("offline");
  return views;
};

/** The role views a device belongs to; `hosts` is how many Services it hosts. */
export const rolesOf = (node: Node, hosts: number): readonly ViewKey[] => {
  if (node.kind !== "device") return [];
  const views: ViewKey[] = [];
  if ((node.subnetRoutes?.length ?? 0) > 0) views.push("subnet");
  if (node.fields.some((f) => f.name === "Exit node" && f.value === "offered"))
    views.push("exit");
  if (hosts > 0) views.push("host");
  return views;
};

/** The attention items among a device's views, in rail order. */
export const attentionItems = (
  views: readonly ViewKey[],
): readonly ViewItem[] =>
  VIEW_ITEMS.filter(
    (item) => item.group === "attention" && views.includes(item.view),
  );

/** Every view a device is in. */
export const viewsOf = (
  node: Node,
  readAt: string,
  hosts: number,
): readonly ViewKey[] => [
  ...attentionOf(node, readAt),
  ...rolesOf(node, hosts),
];

export type ViewCount = ViewItem & { readonly count: number };

/** The rail's attention and roles items with counts over `rows`; empty ones are left out. */
export const viewCounts = (
  rows: readonly { readonly views: readonly ViewKey[] }[],
): {
  readonly attention: readonly ViewCount[];
  readonly roles: readonly ViewCount[];
} => {
  const counted = VIEW_ITEMS.map((item) => ({
    ...item,
    count: rows.filter((row) => row.views.includes(item.view)).length,
  })).filter((item) => item.count > 0);
  return {
    attention: counted.filter((item) => item.group === "attention"),
    roles: counted.filter((item) => item.group === "roles"),
  };
};

export type Owner = {
  readonly login: string;
  readonly name: string;
  readonly count: number;
  readonly online: boolean;
};

/** One owner per login of untagged devices, named by display name, sorted by name. */
export const ownersOf = (
  rows: readonly { readonly node: Node }[],
  people: GraphData["people"],
): readonly Owner[] => {
  const names = new Map(people.map((person) => [person.login, person.name]));
  const byLogin = new Map<string, { count: number; online: boolean }>();
  for (const { node } of rows) {
    if (node.kind !== "device" || node.owner === undefined) continue;
    const seen = byLogin.get(node.owner) ?? { count: 0, online: false };
    byLogin.set(node.owner, {
      count: seen.count + 1,
      online: seen.online || node.status === "online",
    });
  }
  return [...byLogin]
    .map(([login, seen]) => ({
      login,
      name: names.get(login) || login,
      ...seen,
    }))
    .sort(
      (a, b) => a.name.localeCompare(b.name) || a.login.localeCompare(b.login),
    );
};

/** The name shown for an owner login. */
export const ownerName = (login: string, people: GraphData["people"]): string =>
  people.find((person) => person.login === login)?.name || login;
