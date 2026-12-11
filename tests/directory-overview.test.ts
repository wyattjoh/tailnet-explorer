import { Option } from "effect";
import { describe, expect, test } from "bun:test";
import { toSnapshot } from "../src/tailscale-api-source.ts";
import type { GraphData } from "../src/ui/graph-schema.ts";
import {
  buildRows,
  clearPatch,
  filtersFromSearch,
  nextSearch,
  ownerPatch,
  pageTitle,
  viewPatch,
  visibleRows,
} from "../src/ui/directory/model.ts";
import {
  attentionItems,
  attentionOf,
  ownerName,
  ownersOf,
  rolesOf,
  viewCounts,
} from "../src/ui/directory/overview.ts";
import { AppRoute } from "../src/ui/routes.ts";

type N = GraphData["nodes"][number];

const READ_AT = "2026-12-08T00:00:00.000Z";
const DAY = 86_400_000;
const at = (days: number) =>
  new Date(Date.parse(READ_AT) + days * DAY).toISOString();

const node = (id: string, over: Partial<N> = {}): N => ({
  id,
  name: id,
  kind: "device",
  family: "other",
  type: "linux",
  status: "online",
  tags: [],
  fields: [],
  ...over,
});

describe("attentionItems", () => {
  test("keeps only the attention views, in rail order", () => {
    expect(
      attentionItems(["host", "offline", "key"]).map((item) => item.label),
    ).toEqual(["Expiring", "Stale"]);
    expect(attentionItems(["subnet"])).toEqual([]);
  });
});

describe("attentionOf", () => {
  test("key: exactly 14 days is expiring, a day more is not, expired counts", () => {
    expect(attentionOf(node("a", { expires: at(14) }), READ_AT)).toEqual([
      "key",
    ]);
    expect(attentionOf(node("a", { expires: at(14.001) }), READ_AT)).toEqual(
      [],
    );
    expect(attentionOf(node("a", { expires: at(-3) }), READ_AT)).toEqual([
      "key",
    ]);
  });

  test("key expiry disabled or unknown never counts", () => {
    expect(
      attentionOf(
        node("a", { expires: at(-3), keyExpiryDisabled: true }),
        READ_AT,
      ),
    ).toEqual([]);
    expect(attentionOf(node("a"), READ_AT)).toEqual([]);
  });

  test("offline: more than 7 days, not exactly 7, and only while offline", () => {
    const off = (lastSeen: string, status: N["status"] = "offline") =>
      attentionOf(node("a", { status, lastSeen }), READ_AT);
    expect(off(at(-7.001))).toEqual(["offline"]);
    expect(off(at(-7))).toEqual([]);
    expect(off(at(-30), "online")).toEqual([]);
    expect(attentionOf(node("a", { status: "offline" }), READ_AT)).toEqual([]);
  });

  test("update and not authorized", () => {
    expect(
      attentionOf(
        node("a", { updateAvailable: true, authorized: false }),
        READ_AT,
      ),
    ).toEqual(["update", "unauthorized"]);
    expect(
      attentionOf(
        node("a", { updateAvailable: false, authorized: true }),
        READ_AT,
      ),
    ).toEqual([]);
  });

  test("devices only", () => {
    expect(
      attentionOf(
        node("svc:x", { kind: "service", updateAvailable: true }),
        READ_AT,
      ),
    ).toEqual([]);
  });
});

describe("rolesOf", () => {
  test("subnet routers, exit nodes and Service hosts", () => {
    const exit = [{ name: "Exit node", value: "offered" }];
    expect(rolesOf(node("a", { subnetRoutes: ["10.0.0.0/24"] }), 0)).toEqual([
      "subnet",
    ]);
    expect(rolesOf(node("a", { fields: exit }), 2)).toEqual(["exit", "host"]);
    expect(rolesOf(node("a", { subnetRoutes: [] }), 0)).toEqual([]);
  });
});

const people = [
  { login: "zoe@example.com", name: "Zoe Zed" },
  { login: "al@example.com", name: "Al Alpha" },
];

const graph: GraphData = {
  tailnet: "example.example.test",
  takenAt: READ_AT,
  people,
  issues: [],
  nodes: [
    node("z1", {
      owner: "zoe@example.com",
      status: "offline",
      lastSeen: at(-9),
    }),
    node("a1", {
      owner: "al@example.com",
      expires: at(2),
      updateAvailable: true,
    }),
    node("a2", {
      owner: "al@example.com",
      status: "offline",
      lastSeen: at(-1),
    }),
    node("n1", { owner: "nobody@example.com" }),
    node("t1", {
      family: "tagged",
      tags: ["tag:x"],
      subnetRoutes: ["10.0.0.0/24"],
      authorized: false,
    }),
    node("svc:s", { kind: "service", family: "service", type: "Service" }),
  ],
  edges: [
    {
      from: "svc:s",
      to: "t1",
      kind: "hosts",
      label: "",
      ports: [],
      reasons: [],
    },
  ],
  rules: [],
  nodeAttrs: [],
  capabilities: [],
  entries: [],
};

describe("rail data", () => {
  const rows = buildRows(graph);

  test("view counts over every device, empty items dropped", () => {
    const counts = viewCounts(rows.devices);
    expect(counts.attention.map((i) => [i.view, i.count])).toEqual([
      ["key", 1],
      ["update", 1],
      ["unauthorized", 1],
      ["offline", 1],
    ]);
    expect(counts.roles.map((i) => [i.view, i.count])).toEqual([
      ["subnet", 1],
      ["host", 1],
    ]);
    expect(viewCounts([])).toEqual({ attention: [], roles: [] });
  });

  test("owners: one per login of untagged devices, named, sorted by name, with online", () => {
    expect(ownersOf(rows.devices, people)).toEqual([
      { login: "al@example.com", name: "Al Alpha", count: 2, online: true },
      {
        login: "nobody@example.com",
        name: "nobody@example.com",
        count: 1,
        online: true,
      },
      { login: "zoe@example.com", name: "Zoe Zed", count: 1, online: false },
    ]);
    expect(ownerName("zoe@example.com", people)).toBe("Zoe Zed");
    expect(ownerName("x@y", people)).toBe("x@y");
  });

  test("view and owner filter the rows", () => {
    const ids = (search: Parameters<typeof filtersFromSearch>[0]) =>
      visibleRows(rows.devices, filtersFromSearch(search)).map(
        (r) => r.node.id,
      );
    expect(ids({ view: "offline" })).toEqual(["z1"]);
    expect(ids({ view: "host" })).toEqual(["t1"]);
    expect(ids({ owner: "al@example.com" })).toEqual(["a1", "a2"]);
    expect(ids({ owner: "al@example.com", status: "offline" })).toEqual(["a2"]);
  });

  test("the page is titled by the view or the person", () => {
    expect(pageTitle(filtersFromSearch({ view: "key" }), people).label).toBe(
      "Expiring",
    );
    expect(
      pageTitle(filtersFromSearch({ owner: "zoe@example.com" }), people).label,
    ).toBe("Zoe Zed");
  });
});

describe("view and owner patches", () => {
  const busy = {
    q: "x",
    tab: "devices" as const,
    family: "admin" as const,
    status: "online" as const,
    os: "linux",
    tags: ["tag:a"],
    access: ["ssh" as const],
    owner: "al@example.com",
    sort: "status" as const,
  };

  test("a view replaces filters and the other of view and owner, keeps sort", () => {
    const next = nextSearch(busy, viewPatch(filtersFromSearch(busy), "subnet"));
    expect(next).toEqual({ view: "subnet", sort: "status" });
  });

  test("an owner replaces filters and a view", () => {
    const search = { ...busy, owner: undefined, view: "key" as const };
    const next = nextSearch(
      search,
      ownerPatch(filtersFromSearch(search), "zoe@example.com"),
    );
    expect(next).toEqual({ owner: "zoe@example.com", sort: "status" });
  });

  test("clicking the lit item clears only itself", () => {
    const search = { view: "key" as const, status: "online" as const };
    expect(
      nextSearch(search, viewPatch(filtersFromSearch(search), "key")),
    ).toEqual({ status: "online" });
    const owned = { owner: "al@example.com" };
    expect(
      nextSearch(owned, ownerPatch(filtersFromSearch(owned), "al@example.com")),
    ).toEqual({});
  });

  test("Clear filters clears view and owner too", () => {
    expect(
      nextSearch({ view: "key", owner: "a@b", q: "x" }, clearPatch),
    ).toEqual({});
  });
});

describe("route search", () => {
  const search = (url: string) => Option.getOrThrow(AppRoute.parse(url)).search;

  test("decodes view and owner; an invalid view is dropped", () => {
    expect(search("/?view=subnet&owner=al%40example.com")).toMatchObject({
      view: "subnet",
      owner: "al@example.com",
    });
    expect(search("/?view=bogus&q=x")).toEqual({ q: "x" });
    expect(search("/?access=exit&q=x")).toEqual({ q: "x" });
  });
});

describe("toSnapshot keeps device and user fields", () => {
  const snap = toSnapshot({
    takenAt: READ_AT,
    devices: [
      {
        nodeId: "n1",
        name: "box.example-tail.example.test.",
        hostname: "box",
        user: "al@example.com",
        connectedToControl: true,
        expires: "2027-01-01T00:00:00Z",
        keyExpiryDisabled: false,
        updateAvailable: true,
        clientVersion: "1.2.3",
        authorized: true,
        enabledRoutes: ["10.0.0.0/24", "0.0.0.0/0", "::/0"],
      },
      {
        nodeId: "n2",
        name: "plain.example-tail.example.test.",
        hostname: "plain",
        user: "al@example.com",
      },
    ],
    users: [
      { loginName: "al@example.com", displayName: "Al Alpha", role: "admin" },
      { loginName: "nameless@example.com", role: "member" },
      { loginName: "bob@other.example", displayName: "Bob", type: "shared" },
    ],
    services: [],
    policyText: "{}",
  });

  test("device fields and non-exit routes", () => {
    const box = snap.devices.find((d) => d.id === "box");
    expect(box).toMatchObject({
      expires: "2027-01-01T00:00:00Z",
      keyExpiryDisabled: false,
      updateAvailable: true,
      clientVersion: "1.2.3",
      authorized: true,
      subnetRoutes: ["10.0.0.0/24"],
      exitNode: true,
    });
    const plain = snap.devices.find((d) => d.id === "plain");
    expect(plain?.subnetRoutes).toBeUndefined();
    expect(plain?.expires).toBeUndefined();
  });

  test("people are members with display names, falling back to login", () => {
    expect(snap.people).toEqual([
      { login: "al@example.com", name: "Al Alpha" },
      { login: "nameless@example.com", name: "nameless@example.com" },
    ]);
    expect(snap.takenAt).toBe(READ_AT);
  });
});
