import { describe, expect, test } from "bun:test";
import { buildGraph } from "../src/graph.ts";
import type { GraphData } from "../src/ui/graph-schema.ts";
import {
  changedIds,
  changedOnlyGraph,
  changesGraph,
  changesOnScreen,
} from "../src/ui/previews/changes/changed.ts";
import {
  indexGraph,
  layoutAround,
  linesOf,
  pairKey,
} from "../src/ui/focus/layout.ts";
import { diffGraphs, indexDiff } from "../src/ui/previews/changes/diff.ts";
import { device, snapshot } from "./fixtures/tailnet.ts";

const DEVICES = ["a", "b", "c", "d", "e", "f"].map((name) =>
  device(name, { tags: [`tag:${name}`] }),
);

const graphOf = (grants: object[]) =>
  buildGraph(snapshot({ tagOwners: {}, grants } as never, DEVICES));

const live = graphOf([
  { src: ["tag:a"], dst: ["tag:f"], ip: ["*"] },
  { src: ["tag:a"], dst: ["tag:b"], ip: ["tcp:22"] },
  { src: ["tag:b"], dst: ["tag:c"], ip: ["*"] },
  { src: ["tag:d"], dst: ["tag:e"], ip: ["tcp:22"] },
]);
const next = graphOf([
  { src: ["tag:a"], dst: ["tag:f"], ip: ["*"] },
  { src: ["tag:a"], dst: ["tag:b"], ip: ["tcp:22"] },
  { src: ["tag:c"], dst: ["tag:a"], ip: ["*"] },
  { src: ["tag:d"], dst: ["tag:e"], ip: ["tcp:443"] },
]);
const preview = { ...next, diff: diffGraphs(live, next) };
const idOf = (name: string) =>
  live.nodes.find((node) => node.name === name)?.id ?? name;
const ids = (names: string[]) => names.map(idOf).toSorted();

describe("changedIds", () => {
  test("keeps the ends of gained, lost and port-changed pairs", () => {
    expect([...changedIds(preview.diff)].toSorted()).toEqual(
      ids(["a", "b", "c", "d", "e"]),
    );
  });
});

describe("changesGraph", () => {
  test("keeps the changed nodes, the always-kept ones, and the edges among them", () => {
    const shown = changesGraph(preview, [idOf("f")]);
    expect(shown.nodes.map((node) => node.id).toSorted()).toEqual(
      ids(["a", "b", "c", "d", "e", "f"]),
    );
    const kept = new Set(shown.nodes.map((node) => node.id));
    expect(
      shown.edges.every((edge) => kept.has(edge.from) && kept.has(edge.to)),
    ).toBe(true);
    // The unchanged a -> b pair still draws between kept nodes.
    expect(
      shown.edges.some(
        (edge) => edge.from === idOf("a") && edge.to === idOf("b"),
      ),
    ).toBe(true);
    expect(shown.diff).toBe(preview.diff);
  });

  test("is stable per graph and always-kept ids, and leaves a graph with no diff alone", () => {
    const first = changesGraph(preview, []);
    expect(changesGraph(preview, [])).toBe(first);
    expect(changesGraph(live, [])).toBe(live);
  });
});

describe("changedOnlyGraph", () => {
  // live: a->b, b->c, d->e(22); preview: a->b, c->a gained, b->c lost, d->e(443).
  const edgeKeys = (graph: GraphData) =>
    graph.edges.map((edge) => `${edge.from}>${edge.to}`).toSorted();

  test("keeps gained and port-changed pairs, dropping unchanged ones", () => {
    const shown = changedOnlyGraph(preview);
    expect(shown.nodes).toBe(preview.nodes);
    expect(edgeKeys(shown)).toEqual(
      [`${idOf("c")}>${idOf("a")}`, `${idOf("d")}>${idOf("e")}`].toSorted(),
    );
  });
});

describe("the Focus tree over changed pairs only", () => {
  // a->b is unchanged between two changed nodes; b is still placed through
  // its lost pair b->c (c sits on ring 1 of a, gained c->a).
  const index = indexGraph(changedOnlyGraph(preview));
  const layout = layoutAround(index, idOf("a"));
  const placed = new Set(layout.spots.map((spot) => spot.id));

  test("draws no unchanged line, even between two changed nodes", () => {
    const keys = linesOf(index, idOf("a"), layout).map((line) => line.key);
    expect(keys).toEqual([pairKey(idOf("a"), idOf("c"))]);
  });

  test("places a node only through a changed pair", () => {
    expect(placed.has(idOf("c"))).toBe(true);
    // b reaches the tree through c's lost pair b -> c (upstream of c).
    expect(layout.tree.parents.get(idOf("b"))).toBe(idOf("c"));
    // f is linked only by the unchanged a -> f: not shown.
    expect(placed.has(idOf("f"))).toBe(false);
    // d and e change ports with each other only, not linked to a: not shown.
    expect(placed.has(idOf("d"))).toBe(false);
  });
});

describe("changesOnScreen", () => {
  const diff = indexDiff(preview.diff);
  const line = (a: string, b: string, kind = "all") => ({
    a: idOf(a),
    b: idOf(b),
    kind,
  });

  test("names the changes drawn, in order, each once; lost lines count when drawn", () => {
    expect(
      changesOnScreen(
        diff,
        [line("d", "e"), line("c", "a"), line("a", "c")],
        1,
      ),
    ).toEqual(["added", "removed", "changed"]);
  });

  test("leaves out what is not on screen, and the +N markers", () => {
    expect(changesOnScreen(diff, [line("d", "e")], 0)).toEqual(["changed"]);
    expect(changesOnScreen(diff, [line("c", "a", "more")], 0)).toEqual([]);
  });
});
