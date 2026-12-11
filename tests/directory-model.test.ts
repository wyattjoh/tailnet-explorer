import { Option } from "effect";
import { AppRoute } from "../src/ui/routes.ts";
import { describe, expect, test } from "bun:test";
import type { GraphData } from "../src/ui/graph-schema.ts";
import {
  accessOptions,
  buildRows,
  carriesFilters,
  clearPatch,
  CLEARED_FILTERS,
  filtersFromSearch,
  focusSearch,
  groupRows,
  isFiltered,
  pageTitle,
  nextSearch,
  opensFocus,
  pickPatch,
  type SearchPatch,
  sortPatch,
  tabPatch,
  tabRows,
  tagCounts,
  visibleRows,
} from "../src/ui/directory/model.ts";

const node = (
  id: string,
  over: Partial<GraphData["nodes"][number]> = {},
): GraphData["nodes"][number] => ({
  id,
  name: id,
  kind: "device",
  family: "other",
  type: "laptop",
  status: "online",
  tags: [],
  fields: [],
  ...over,
});

const graph: GraphData = {
  tailnet: "example.example.test",
  takenAt: "2026-01-01T00:00:00Z",
  people: [],
  issues: [],
  nodes: [
    node("zed", { family: "admin", os: "macOS", self: true }),
    node("alpha", { family: "admin", os: "linux", status: "offline" }),
    node("box", {
      family: "tagged",
      os: "linux",
      tags: ["tag:server"],
      fields: [{ name: "Exit node", value: "offered" }],
    }),
    node("svc", { kind: "service", family: "service", status: "service" }),
  ],
  edges: [
    {
      from: "svc",
      to: "box",
      kind: "hosts",
      label: "",
      ports: [],
      reasons: [],
    },
    { from: "zed", to: "box", kind: "ssh", label: "", ports: [], reasons: [] },
  ],
  rules: [],
  nodeAttrs: [],
  capabilities: [],
  entries: [],
};

const rows = buildRows(graph);
const names = (list: readonly { node: { name: string } }[]) =>
  list.map((row) => row.node.name);

describe("buildRows", () => {
  test("derives access, hosts and host status", () => {
    const box = rows.devices.find((row) => row.node.id === "box");
    expect(box?.access).toEqual(["ssh"]);
    expect(box?.hosts).toBe(1);
    expect(rows.devices.find((row) => row.node.id === "zed")?.access).toEqual([
      "self",
    ]);
    expect(rows.services[0]?.status).toBe("online");
    expect(rows.services[0]?.hostNodes.map((host) => host.name)).toEqual([
      "box",
    ]);
  });
});

describe("filters", () => {
  test("reads defaults from an empty search", () => {
    expect(filtersFromSearch({})).toEqual({
      tab: "all",
      q: "",
      family: "",
      status: "",
      os: "",
      rule: "",
      tags: [],
      access: [],
      view: "",
      owner: "",
      sort: "name",
      order: "asc",
    });
  });

  test("filters by family, os, status and search words", () => {
    const by = (search: SearchPatch) =>
      names(visibleRows(rows.devices, filtersFromSearch(search)));
    expect(by({ family: "admin" })).toEqual(["alpha", "zed"]);
    expect(by({ os: "linux", status: "online" })).toEqual(["box"]);
    expect(by({ q: "tag:server  LINUX" })).toEqual(["box"]);
    expect(by({ tags: ["tag:server", "tag:x"] })).toEqual(["box"]);
    expect(by({ access: ["ssh", "self"] })).toEqual(["box", "zed"]);
  });

  test("sorts by name, status and hosts, either way", () => {
    const by = (search: SearchPatch) =>
      names(visibleRows(rows.devices, filtersFromSearch(search)));
    expect(by({ order: "desc" })).toEqual(["zed", "box", "alpha"]);
    expect(by({ sort: "status" })).toEqual(["box", "zed", "alpha"]);
    expect(by({ sort: "hosts" })[0]).toBe("box");
    expect(by({ sort: "status", order: "desc" })[2]).toBe("zed");
  });

  test("groups devices by family only when sorted by name", () => {
    const grouped = (search: SearchPatch) => {
      const filters = filtersFromSearch(search);
      return groupRows(visibleRows(rows.devices, filters), filters).map(
        (group) => group.family,
      );
    };
    expect(grouped({})).toEqual(["admin", "tagged"]);
    expect(grouped({ sort: "status" })).toEqual([""]);
    expect(
      groupRows(rows.services, filtersFromSearch({ tab: "services" })),
    ).toEqual([{ family: "", rows: rows.services }]);
  });

  test("counts tags", () => {
    expect(tagCounts(rows.devices)).toEqual([["tag:server", 1]]);
  });
});

describe("patches", () => {
  test("pickPatch joins multi-selects and resets single ones on any", () => {
    expect(pickPatch("tags", ["a", "b"])).toEqual({ tags: ["a", "b"] });
    expect(pickPatch("access", ["ssh", "bogus"])).toEqual({ access: ["ssh"] });
    expect(pickPatch("family", ["bogus"])).toEqual({ family: undefined });
    expect(pickPatch("access", [])).toEqual({ access: undefined });
    expect(pickPatch("os", ["linux"])).toEqual({ os: "linux" });
    expect(pickPatch("family", ["any"])).toEqual({ family: undefined });
  });

  test("sortPatch flips the same column and resets a new one", () => {
    const base = filtersFromSearch({});
    expect(sortPatch(base, "name")).toEqual({
      sort: undefined,
      order: "desc",
    });
    expect(sortPatch(base, "hosts")).toEqual({
      sort: "hosts",
      order: undefined,
    });
    expect(sortPatch(filtersFromSearch({ sort: "hosts" }), "hosts")).toEqual({
      sort: "hosts",
      order: "desc",
    });
  });

  test("tabPatch and clearPatch remove keys", () => {
    expect(tabPatch("services").tab).toBe("services");
    expect(
      nextSearch(
        { family: "admin", os: "linux", access: ["ssh"], q: "x" },
        tabPatch("services"),
      ),
    ).toEqual({ q: "x", tab: "services" });
    expect(
      nextSearch(
        { view: "host", owner: "a@b.c", q: "x" },
        tabPatch("services"),
      ),
    ).toEqual({ q: "x", tab: "services" });
    expect(nextSearch({ view: "host" }, tabPatch("devices"))).toEqual({
      view: "host",
      tab: "devices",
    });
    expect(tabPatch("all").tab).toBeUndefined();
    expect(tabPatch("devices")).toMatchObject({ tab: "devices" });
    expect(
      nextSearch({ family: "admin", tab: "services" }, tabPatch("devices")),
    ).toEqual({ family: "admin", tab: "devices" });
    expect(
      nextSearch({ q: "x", os: "linux", tab: "services" }, clearPatch),
    ).toEqual({ tab: "services" });
  });
});

describe("tabs and sidebar", () => {
  test("the All tab lists machines and Services together", () => {
    expect(tabRows(rows, "all")).toHaveLength(
      rows.devices.length + rows.services.length,
    );
    expect(tabRows(rows, "devices")).toBe(rows.devices);
    expect(tabRows(rows, "services")).toBe(rows.services);
    const filters = filtersFromSearch({});
    expect(
      groupRows(tabRows(rows, "all"), filters).map((group) => group.family),
    ).toEqual(["admin", "tagged", "service"]);
  });

  test("a search or any filter counts as filtered, a tab or sort does not", () => {
    const filtered = (search: SearchPatch) =>
      isFiltered(filtersFromSearch(search));
    expect(filtered({ tab: "services", sort: "hosts", order: "desc" })).toBe(
      false,
    );
    expect(filtered({ q: "x" })).toBe(true);
    expect(filtered({ access: ["ssh"] })).toBe(true);
  });

  test("the title is the tab", () => {
    const title = (search: SearchPatch) =>
      pageTitle(filtersFromSearch(search)).label;
    expect(title({})).toBe("All nodes");
    expect(title({ tab: "services" })).toBe("Services");
    expect(title({ tab: "devices" })).toBe("Machines");
  });
});

describe("each page's own filters", () => {
  const home = { q: "box", tab: "devices" } as const;
  const focus = { device: "a", focus: "a" };

  test("a Focus link from the directory carries the node alone", () => {
    expect(focusSearch("a")).toEqual(focus);
    expect(opensFocus(focusSearch("a"))).toBe(true);
    expect(opensFocus(home)).toBe(false);
    expect(opensFocus({ focus: "b" })).toBe(true);
  });

  test("filters crossing between the pages are caught, either way", () => {
    expect(carriesFilters(home, { ...focus, ...home })).toBe(true);
    expect(carriesFilters({ ...focus, family: "admin" }, home)).toBe(true);
    expect(carriesFilters(home, focus)).toBe(false);
    expect(carriesFilters({ ...focus, q: "x" }, {})).toBe(false);
  });

  test("filters moving within a page stay", () => {
    expect(
      carriesFilters({ ...focus, q: "x" }, { device: "a", focus: "b", q: "x" }),
    ).toBe(false);
    expect(carriesFilters(home, { ...home, q: "other" })).toBe(false);
  });

  test("CLEARED_FILTERS clears every filter key, sort included", () => {
    expect(
      nextSearch({ ...home, sort: "status", order: "desc" }, CLEARED_FILTERS),
    ).toEqual({});
  });
});

describe("rows", () => {
  test("This device is offered only when a row is the viewer's", () => {
    const labels = (self: boolean) =>
      accessOptions(
        buildRows({ ...graph, nodes: [node("a", self ? { self: true } : {})] })
          .devices,
      ).map((option) => option.value);
    expect(labels(false)).toEqual(["ssh", "funnel"]);
    expect(labels(true)).toEqual(["ssh", "funnel", "self"]);
  });

  test("keeps no keys outside the directory's", () => {
    expect(nextSearch(Object.assign({ q: "a" }, { device: "x" }), {})).toEqual({
      q: "a",
    });
  });
});

describe("route search", () => {
  const search = (url: string) => Option.getOrThrow(AppRoute.parse(url)).search;

  test("decodes typed fields, repeated keys into lists", () => {
    expect(
      search(
        "/?tab=services&sort=hosts&order=desc&tags=a&tags=b&access=ssh&os=linux",
      ),
    ).toMatchObject({
      tab: "services",
      sort: "hosts",
      order: "desc",
      tags: ["a", "b"],
      access: ["ssh"],
      os: "linux",
    });
  });

  test("an invalid value is dropped, so the filter falls back to its default", () => {
    const parsed = search(
      "/?tab=nope&sort=size&order=up&access=ssh&access=root&q=x",
    );
    expect(parsed).toEqual({ q: "x" });
    expect(filtersFromSearch(parsed)).toMatchObject({
      tab: "all",
      sort: "name",
      order: "asc",
      access: [],
      q: "x",
    });
  });

  test("prints the filters back as repeated keys", () => {
    const href = AppRoute.Index.href({
      search: { tags: ["tag:a", "tag:b"], tab: "services" },
    });
    expect(search(href)).toMatchObject({
      tags: ["tag:a", "tag:b"],
      tab: "services",
    });
  });
});
