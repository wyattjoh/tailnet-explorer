import { describe, expect, test } from "bun:test";
import { filtersFromSearch } from "../src/ui/directory/model.ts";
import {
  filterGraph,
  filterKey,
  keptIds,
  narrows,
} from "../src/ui/focus/filtered.ts";
import type { GraphData } from "../src/ui/graph-schema.ts";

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

const edge = (
  from: string,
  to: string,
  kind: GraphData["edges"][number]["kind"] = "all",
): GraphData["edges"][number] => ({
  from,
  to,
  kind,
  label: "",
  ports: [],
  reasons: [],
});

const graph: GraphData = {
  tailnet: "example.example.test",
  takenAt: "2026-01-01T00:00:00Z",
  people: [],
  issues: [],
  nodes: [
    node("zed", { family: "admin", os: "macOS" }),
    node("alpha", { family: "admin", os: "linux", status: "offline" }),
    node("box", { family: "tagged", os: "linux", tags: ["tag:server"] }),
    node("svc", { kind: "service", family: "service", status: "service" }),
    node("internet", { kind: "internet", family: "other", status: "internet" }),
  ],
  edges: [
    edge("svc", "box", "hosts"),
    edge("zed", "box"),
    edge("alpha", "box"),
    edge("internet", "box", "funnel"),
  ],
  rules: [],
  nodeAttrs: [],
  capabilities: [],
  entries: [],
};

const ids = (set: ReadonlySet<string>) => [...set].toSorted();

describe("narrows", () => {
  test("only filters, a rail view or person and a tab narrow; sort does not", () => {
    expect(narrows(filtersFromSearch({}))).toBe(false);
    expect(narrows(filtersFromSearch({ sort: "status", order: "desc" }))).toBe(
      false,
    );
    expect(narrows(filtersFromSearch({ tab: "devices" }))).toBe(true);
    expect(narrows(filtersFromSearch({ owner: "a@b" }))).toBe(true);
    expect(narrows(filtersFromSearch({ q: "  " }))).toBe(false);
  });
});

describe("keptIds", () => {
  test("keeps every node when nothing narrows", () => {
    expect(ids(keptIds(graph, filtersFromSearch({}), []))).toEqual([
      "alpha",
      "box",
      "internet",
      "svc",
      "zed",
    ]);
  });

  test("keeps the nodes the directory's filters match, without the Internet", () => {
    expect(
      ids(keptIds(graph, filtersFromSearch({ family: "admin" }), [])),
    ).toEqual(["alpha", "zed"]);
    expect(
      ids(keptIds(graph, filtersFromSearch({ status: "online" }), [])),
    ).toEqual(["box", "svc", "zed"]);
  });

  test("the tab limits the kinds of node", () => {
    expect(
      ids(keptIds(graph, filtersFromSearch({ tab: "services" }), [])),
    ).toEqual(["svc"]);
    expect(
      ids(keptIds(graph, filtersFromSearch({ tab: "devices" }), [])),
    ).toEqual(["alpha", "box", "zed"]);
  });

  test("the focus and the opened device stay even when they do not match", () => {
    expect(
      ids(
        keptIds(graph, filtersFromSearch({ family: "admin" }), ["box", "svc"]),
      ),
    ).toEqual(["alpha", "box", "svc", "zed"]);
  });

  test("a rail view and a person filter like the directory's", () => {
    expect(
      ids(keptIds(graph, filtersFromSearch({ view: "exit" }), [])),
    ).toEqual([]);
    expect(ids(keptIds(graph, filtersFromSearch({ q: "server" }), []))).toEqual(
      ["box", "svc"],
    );
  });

  test("a PR view keeps its members, with the focus and the other filters", () => {
    const members = new Set(["alpha", "box"]);
    expect(
      ids(
        keptIds(graph, filtersFromSearch({ view: "pr-gained" }), [], members),
      ),
    ).toEqual(["alpha", "box"]);
    expect(
      ids(
        keptIds(
          graph,
          filtersFromSearch({
            view: "pr-rule",
            rule: "added:G1",
            tab: "devices",
          }),
          ["zed"],
          members,
        ),
      ),
    ).toEqual(["alpha", "box", "zed"]);
    expect(
      ids(
        keptIds(
          graph,
          filtersFromSearch({ view: "pr-lost", family: "admin" }),
          [],
          members,
        ),
      ),
    ).toEqual(["alpha"]);
  });

  test("a PR view with its members unknown narrows only the Internet away", () => {
    expect(
      ids(keptIds(graph, filtersFromSearch({ view: "pr-gained" }), [])),
    ).toEqual(["alpha", "box", "svc", "zed"]);
  });
});

describe("filterGraph", () => {
  test("returns the same graph when nothing narrows", () => {
    expect(filterGraph(graph, filtersFromSearch({}), ["zed"])).toBe(graph);
  });

  test("drops the edges to removed nodes", () => {
    const shown = filterGraph(graph, filtersFromSearch({ family: "admin" }), [
      "box",
    ]);
    expect(shown.nodes.map((n) => n.id).toSorted()).toEqual([
      "alpha",
      "box",
      "zed",
    ]);
    expect(shown.edges.map((e) => `${e.from}>${e.to}`)).toEqual([
      "zed>box",
      "alpha>box",
    ]);
  });
});

describe("filterKey", () => {
  test("changes with the fields that decide the nodes, not with the sort", () => {
    const base = filtersFromSearch({ family: "admin" });
    expect(filterKey(base, ["a"])).toBe(
      filterKey(filtersFromSearch({ family: "admin", sort: "status" }), ["a"]),
    );
    expect(filterKey(base, ["a"])).not.toBe(filterKey(base, ["b"]));
    expect(filterKey(base, ["a"])).not.toBe(
      filterKey(filtersFromSearch({ family: "tagged" }), ["a"]),
    );
  });

  test("changes with a PR view's rule and members", () => {
    const rule = (key: string) =>
      filtersFromSearch({ view: "pr-rule", rule: key });
    expect(filterKey(rule("added:G1"), [])).not.toBe(
      filterKey(rule("added:G2"), []),
    );
    expect(filterKey(rule("added:G1"), [], new Set(["a", "b"]))).toBe(
      filterKey(rule("added:G1"), [], new Set(["b", "a"])),
    );
    expect(filterKey(rule("added:G1"), [], new Set(["a"]))).not.toBe(
      filterKey(rule("added:G1"), [], undefined),
    );
  });
});
