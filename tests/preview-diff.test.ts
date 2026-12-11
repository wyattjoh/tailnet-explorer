import { describe, expect, test } from "bun:test";
import { buildGraph } from "../src/graph.ts";
import { diffGraphs, indexDiff } from "../src/ui/previews/changes/diff.ts";
import { device, snapshot } from "./fixtures/tailnet.ts";

const DEVICES = [
  device("a", { tags: ["tag:a"] }),
  device("b", { tags: ["tag:b"] }),
  device("c", { tags: ["tag:c"] }),
];

const graphOf = (grants: object[]) =>
  buildGraph(snapshot({ tagOwners: {}, grants } as never, DEVICES));

describe("diffGraphs", () => {
  const live = graphOf([
    { src: ["tag:a"], dst: ["tag:b"], ip: ["tcp:22"] },
    { src: ["tag:b"], dst: ["tag:c"], ip: ["*"] },
  ]);
  const preview = graphOf([
    { src: ["tag:a"], dst: ["tag:b"], ip: ["tcp:443"] },
    { src: ["tag:c"], dst: ["tag:a"], ip: ["*"] },
  ]);
  const diff = diffGraphs(live, preview);

  test("pairs added, removed and changed", () => {
    expect(diff.edges.added.map((side) => [side.from, side.to])).toEqual([
      ["c", "a"],
    ]);
    expect(diff.edges.removed.map((side) => [side.from, side.to])).toEqual([
      ["b", "c"],
    ]);
    expect(diff.edges.changed).toHaveLength(1);
    expect(diff.edges.changed[0]).toMatchObject({
      from: "a",
      to: "b",
      portsAdded: ["tcp:443"],
      portsRemoved: ["tcp:22"],
    });
  });

  test("rules: same selectors are a change, the rest added or removed", () => {
    expect(diff.rules.changed.map((pair) => pair.after.index)).toEqual([0]);
    expect(diff.rules.added.map((rule) => rule.index)).toEqual([1]);
    expect(diff.rules.removed.map((rule) => rule.index)).toEqual([1]);
  });

  test("counts each node's gains and losses each way", () => {
    expect(diff.nodes.find((delta) => delta.id === "c")).toMatchObject({
      outGained: 1,
      inLost: 1,
    });
  });

  test("indexDiff names each pair's and line's change", () => {
    const index = indexDiff(diff);
    expect(index.pair("b", "c")).toBe("removed");
    expect(index.line("a", "c")).toBe("added");
    expect(index.line("a", "b")).toBe("changed");
    expect(indexDiff(diff)).toBe(index);
  });

  test("an unchanged policy has no diff", () => {
    const same = diffGraphs(live, live);
    expect(same.edges).toEqual({ added: [], removed: [], changed: [] });
    expect(same.nodes).toEqual([]);
  });
});
