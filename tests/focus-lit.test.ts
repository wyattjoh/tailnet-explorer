import { describe, expect, test } from "bun:test";
import { tipOf } from "../src/ui/focus/chain.ts";
import type { GraphData } from "../src/ui/graph-schema.ts";
import {
  indexGraph,
  layoutAround,
  linesOf,
  pairKey,
} from "../src/ui/focus/layout.ts";
import { legendOf } from "../src/ui/focus/model.ts";
import {
  litState,
  ruleEdges,
  sameTrace,
  type LitInput,
  type Trace,
} from "../src/ui/focus/lit.ts";

const node = (id: string) => ({
  id,
  name: id,
  kind: "device" as const,
  family: "tagged" as const,
  type: "linux",
  status: "online" as const,
  tags: [],
  fields: [],
});
const reason = (rule: number, broadest = true, coveredBy?: number) => ({
  via: "grant" as const,
  rule,
  src: "tag:x",
  srcKind: "tag" as const,
  srcWhy: "tagged",
  dst: "tag:y",
  dstKind: "tag" as const,
  dstWhy: "tagged",
  ports: ["*"],
  broadest,
  ...(coveredBy === undefined ? {} : { coveredBy }),
});
const edge = (
  from: string,
  to: string,
  reasons: ReturnType<typeof reason>[],
) => ({
  from,
  to,
  kind: "all" as const,
  label: "*",
  ports: [],
  reasons,
});

const graph: GraphData = {
  tailnet: "t",
  takenAt: "2026-01-01T00:00:00Z",
  people: [],
  issues: [],
  nodes: ["a", "b", "c", "d"].map(node),
  edges: [
    edge("a", "b", [reason(0), reason(2, false, 0)]),
    edge("b", "d", [reason(0)]),
    edge("c", "a", [reason(1)]),
  ],
  rules: [],
  nodeAttrs: [],
  capabilities: [],
  entries: [],
};
const index = indexGraph(graph);
const layout = layoutAround(index, "a");
const lines = linesOf(index, "a", layout);

const input = (over: Partial<LitInput> = {}): LitInput => ({
  graph,
  lines,
  parents: layout.tree.parents,
  focus: "a",
  hoverNode: null,
  hoverLine: null,
  selectedLine: null,
  hoverTrace: null,
  pinned: null,
  ...over,
});
const trace = (over: Partial<Trace> = {}): Trace => ({
  via: "grant",
  rule: 0,
  from: null,
  to: null,
  part: "rule",
  ...over,
});

describe("upstream bridge", () => {
  const up: GraphData = {
    ...graph,
    nodes: ["a", "b", "c", "d", "e"].map(node),
    edges: [...graph.edges, edge("e", "c", [reason(1)])],
  };
  const upIndex = indexGraph(up);
  const upLayout = layoutAround(upIndex, "a");

  test("an inbound node lights its upstream kids as its subtree", () => {
    const lit = litState({
      ...input({ hoverNode: "c" }),
      graph: up,
      lines: linesOf(upIndex, "a", upLayout),
      parents: upLayout.tree.parents,
    });
    expect(Object.fromEntries(lit?.nodes ?? [])).toEqual({
      a: "src",
      c: "both",
      e: "dst",
    });
    expect(lit?.lines.get(pairKey("c", "e"))).toBe("dst");
    expect(lit?.lines.get(pairKey("a", "c"))).toBe("src");
  });
});

describe("ring 3 bridge", () => {
  const deep: GraphData = {
    ...graph,
    nodes: ["a", "b", "c", "d", "e"].map(node),
    edges: [...graph.edges, edge("d", "e", [reason(0)])],
  };
  const deepIndex = indexGraph(deep);
  const deepLayout = layoutAround(deepIndex, "a");
  const deepInput = (over: Partial<LitInput>): LitInput => ({
    ...input(over),
    graph: deep,
    lines: linesOf(deepIndex, "a", deepLayout),
    parents: deepLayout.tree.parents,
  });

  test("a ring-1 node lights through ring 2 to ring 3", () => {
    const lit = litState(deepInput({ hoverNode: "b" }));
    expect(lit?.nodes.get("e")).toBe("dst");
    expect(lit?.lines.get(pairKey("d", "e"))).toBe("dst");
  });

  test("a ring-3 node lights its whole path from the focus", () => {
    const lit = litState(deepInput({ hoverNode: "e" }));
    expect(Object.fromEntries(lit?.nodes ?? [])).toEqual({
      a: "src",
      b: "src",
      d: "src",
      e: "both",
    });
    expect(lit?.lines.get(pairKey("d", "e"))).toBe("src");
  });
});

describe("litState", () => {
  test("lights nothing at rest", () => {
    expect(litState(input())).toBeNull();
  });

  test("a hovered node lights the path in the source colour and what lies beyond in the destination colour", () => {
    const lit = litState(input({ hoverNode: "b" }));
    expect(Object.fromEntries(lit?.nodes ?? [])).toEqual({
      a: "src",
      b: "both",
      d: "dst",
    });
    expect(lit?.lines.get(pairKey("a", "b"))).toBe("src");
    expect(lit?.lines.get(pairKey("b", "d"))).toBe("dst");
    expect(lit?.lines.has(pairKey("a", "c"))).toBe(false);
  });

  test("an inbound node with no sources lights only itself and the focus", () => {
    const lit = litState(input({ hoverNode: "c" }));
    expect([...(lit?.nodes.keys() ?? [])].sort()).toEqual(["a", "c"]);
  });

  test("the focus lights nothing of its own", () => {
    expect(litState(input({ hoverNode: "a" }))).toBeNull();
  });

  test("a hovered or selected line lights it and its ends; hover wins", () => {
    const ab = pairKey("a", "b");
    const lit = litState(
      input({ hoverLine: ab, selectedLine: pairKey("a", "c") }),
    );
    expect([...(lit?.nodes ?? [])]).toEqual([
      ["a", "end"],
      ["b", "end"],
    ]);
    expect([...(lit?.lines.keys() ?? [])]).toEqual([ab]);
    expect(litState(input({ selectedLine: ab }))?.lines.has(ab)).toBe(true);
  });

  test("a trace wins over a hovered node; a pin applies when none is hovered", () => {
    const hovered = litState(
      input({ hoverNode: "c", hoverTrace: trace({ rule: 0 }) }),
    );
    expect([...(hovered?.nodes.keys() ?? [])].sort()).toEqual(["a", "b", "d"]);
    const pinned = litState(input({ pinned: trace({ rule: 1 }) }));
    expect([...(pinned?.lines.keys() ?? [])]).toEqual([pairKey("a", "c")]);
  });

  test("a source or destination part lights nodes by role and no lines", () => {
    const src = litState(input({ hoverTrace: trace({ part: "src" }) }));
    expect(Object.fromEntries(src?.nodes ?? [])).toEqual({
      a: "src",
      b: "src",
    });
    expect(src?.lines.size).toBe(0);
    const dst = litState(input({ hoverTrace: trace({ part: "dst" }) }));
    expect(Object.fromEntries(dst?.nodes ?? [])).toEqual({
      b: "dst",
      d: "dst",
    });
  });

  test("a node that is both source and destination of a rule is lit as both", () => {
    const lit = litState(input({ hoverTrace: trace({ part: "rule" }) }));
    expect(lit?.nodes.get("b")).toBe("both");
  });
});

describe("ruleEdges and sameTrace", () => {
  test("a trace narrows to edges leaving or reaching a node", () => {
    expect(ruleEdges(graph, trace({ from: "a" })).map((e) => e.to)).toEqual([
      "b",
    ]);
    expect(ruleEdges(graph, trace({ to: "d" })).map((e) => e.from)).toEqual([
      "b",
    ]);
    expect(ruleEdges(graph, trace())).toHaveLength(2);
  });

  test("two traces are the same when they name one rule and scope, whatever part they light", () => {
    expect(sameTrace(trace({ part: "src" }), trace({ part: "dst" }))).toBe(
      true,
    );
    expect(sameTrace(trace(), trace({ from: "a" }))).toBe(false);
    expect(sameTrace(null, trace())).toBe(false);
  });
});

describe("line tips", () => {
  const ab = lines.find((line) => line.key === pairKey("a", "b"));

  test("the tip shows the broadest chain and how many more rules apply", () => {
    const tip = ab === undefined ? null : tipOf(index, ab);
    const row = tip?.directions[0]?.rows[0];
    expect(row?.steps.map((s) => s.text)).toEqual([
      "tag:x",
      "grant 1",
      "tag:y",
      "*",
    ]);
    expect(row?.more).toBe(1);
  });
});

describe("legendOf", () => {
  test("lists directions and kind patterns once each, for what is drawn", () => {
    const legend = legendOf(lines, layout.spots, index);
    expect(legend.dirs).toEqual(["out", "in"]);
    expect(legend.kinds).toEqual([{ kind: "ports", label: "grant, Service" }]);
  });

  test("hosting is a kind, not a direction", () => {
    const hosting = lines.slice(0, 1).map((line) => ({
      ...line,
      kind: "hosts" as const,
      edges: line.edges.map((edge) => ({ ...edge, kind: "hosts" as const })),
      dir: "host" as const,
    }));
    const legend = legendOf(hosting, layout.spots, index);
    expect(legend.dirs).toEqual([]);
    expect(legend.kinds.map((k) => k.kind)).toEqual(["hosts"]);
  });
});
