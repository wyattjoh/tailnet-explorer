import { describe, expect, test } from "bun:test";
import type { GraphData } from "../src/ui/graph-schema.ts";
import {
  boundsOf,
  indexGraph,
  layoutAround,
  linesOf,
  linkDir,
  FIT_RING,
  framedSpots,
  moreId,
  pairKey as pairKeyOf,
  RINGS,
  TWIG_CAP,
} from "../src/ui/focus/layout.ts";

const node = (id: string, kind: "device" | "service" = "device") => ({
  id,
  name: id,
  kind,
  family: kind === "service" ? ("service" as const) : ("tagged" as const),
  type: "linux",
  status: "online" as const,
  tags: [],
  fields: [],
});
const edge = (from: string, to: string, kind: "all" | "hosts" = "all") => ({
  from,
  to,
  kind,
  label: kind === "all" ? "*" : "hosts",
  ports: [],
  reasons: [],
});
const graph = (ids: string[], edges: ReturnType<typeof edge>[]): GraphData => ({
  tailnet: "t",
  takenAt: "2026-01-01T00:00:00Z",
  people: [],
  issues: [],
  nodes: ids.map((id) => node(id)),
  edges,
  rules: [],
  nodeAttrs: [],
  capabilities: [],
  entries: [],
});

describe("layoutAround", () => {
  const g = graph(
    ["a", "b", "c", "d", "e"],
    [
      edge("a", "b"),
      edge("c", "a"),
      edge("b", "d"),
      edge("a", "e"),
      edge("e", "a"),
    ],
  );
  const index = indexGraph(g);
  const layout = layoutAround(index, "a");
  const spot = (id: string) => layout.spots.find((s) => s.id === id);
  const radius = (id: string) => Math.hypot(spot(id)?.x ?? 0, spot(id)?.y ?? 0);

  test("centres the focus and groups ring 1 two-way, outbound, inbound", () => {
    expect(spot("a")).toMatchObject({ x: 0, y: 0, ring: 0 });
    expect(layout.tree.branches.map((b) => b.id)).toEqual(["e", "b", "c"]);
  });

  test("puts ring 1 on one circle and a ring-1 node's reach on an outer one", () => {
    for (const id of ["b", "c", "e"]) expect(radius(id)).toBeCloseTo(layout.r1);
    expect(radius("d")).toBeCloseTo(layout.r2);
    expect(spot("d")?.ring).toBe(2);
  });

  test("captions a ring-1 node that has an outer ring", () => {
    expect(spot("b")?.caption).toBe("b's access ↗");
    expect(spot("c")?.caption).toBe("");
  });

  test("draws a line per pair, coloured by direction", () => {
    const lines = linesOf(index, "a", layout);
    expect(lines).toHaveLength(4);
    expect(lines.map((l) => l.dir).sort()).toEqual([
      "both",
      "in",
      "out",
      "out",
    ]);
    const both = lines.find((l) => l.dir === "both");
    expect(both?.forward && both.backward).toBe(true);
  });

  test("captions lines that leave room", () => {
    const lines = linesOf(index, "a", layout);
    expect(lines.some((l) => l.label?.text === "*")).toBe(true);
  });

  test("bounds hold every spot", () => {
    const box = boundsOf(layout.spots);
    for (const s of layout.spots) {
      expect(s.x).toBeGreaterThanOrEqual(box.minX);
      expect(s.x).toBeLessThanOrEqual(box.maxX);
    }
  });
});

describe("crowded branches", () => {
  const ids = ["a", "b", ...Array.from({ length: 12 }, (_, i) => `k${i}`)];
  const g = graph(ids, [
    edge("a", "b"),
    ...ids.slice(2).map((id) => edge("b", id)),
  ]);
  const index = indexGraph(g);
  const layout = layoutAround(index, "a");

  test("keeps a few kids and ends in a more marker", () => {
    const more = layout.spots.find((s) => s.id === moreId("b"));
    expect(more?.ring).toBe(2);
    expect(more?.count).toBe(12 - (layout.tree.branches[0]?.kids.length ?? 0));
    expect(linesOf(index, "a", layout).some((l) => l.tier === "more")).toBe(
      true,
    );
  });
});

describe("ring 3", () => {
  // a reaches b and b2; each reaches three ring-2 nodes, and each of those
  // reaches its own ring-3 nodes; one reaches five (more than the cap).
  const r2ids = ["c0", "c1", "c2", "d0", "d1", "d2"];
  const kidsOf = (id: string, n: number) =>
    Array.from({ length: n }, (_, i) => `${id}-${i}`);
  const far = r2ids.flatMap((id) => kidsOf(id, id === "c0" ? 5 : 2));
  const g = graph(
    ["a", "b", "b2", ...r2ids, ...far],
    [
      edge("a", "b"),
      edge("a", "b2"),
      ...["c0", "c1", "c2"].map((id) => edge("b", id)),
      ...["d0", "d1", "d2"].map((id) => edge("b2", id)),
      ...far.map((id) => edge(id.split("-")[0] ?? "", id)),
    ],
  );
  const index = indexGraph(g);
  const layout = layoutAround(index, "a");
  const spot = (id: string) => layout.spots.find((s) => s.id === id);
  const angle = (id: string) => Math.atan2(spot(id)?.y ?? 0, spot(id)?.x ?? 0);

  test("puts each ring-2 node's reach on a third circle, beyond ring 2", () => {
    expect(layout.r3).toBeGreaterThan(layout.r2);
    for (const id of ["c1-0", "c1-1", "d2-0"]) {
      expect(spot(id)?.ring).toBe(3);
      expect(Math.hypot(spot(id)?.x ?? 0, spot(id)?.y ?? 0)).toBeCloseTo(
        layout.r3,
      );
    }
    expect(spot("c1-0")?.parent).toBe("c1");
  });

  test("caps a crowded ring-2 node with a ring-3 marker", () => {
    const more = spot(moreId("c0"));
    expect(more).toMatchObject({
      ring: 3,
      parent: "c0",
      count: 5 - (TWIG_CAP - 1),
    });
    expect(spot("c0-0")).toBeDefined();
    expect(spot(`c0-${TWIG_CAP - 1}`)).toBeUndefined();
  });

  test("ring-3 nodes do not crowd each other", () => {
    const outer = layout.spots
      .filter((s) => s.ring === 3)
      .map((s) => Math.atan2(s.y, s.x))
      .toSorted((x, y) => x - y);
    const gaps = outer.map(
      (a, i) => (outer[i + 1] ?? (outer[0] ?? 0) + Math.PI * 2) - a,
    );
    for (const gap of gaps)
      expect(gap * layout.r3).toBeGreaterThanOrEqual(RINGS.arc3 - 0.01);
  });

  test("ring-3 nodes sit near their parent", () => {
    for (const id of ["c1-0", "d2-1"]) {
      const parent = spot(id)?.parent ?? "";
      expect(Math.abs(angle(id) - angle(parent))).toBeLessThan(0.5);
    }
  });

  test("ring-3 lines are far, parent to kid", () => {
    const lines = linesOf(index, "a", layout);
    const line = lines.find((l) => l.b === "c1-0");
    expect(line).toMatchObject({ a: "c1", tier: "far", dir: "out" });
    expect(lines.find((l) => l.b === "c1")?.tier).toBe("outer");
  });

  test("the fit frames the rings out to FIT_RING and leaves the rest", () => {
    const framed = framedSpots(layout);
    expect(framed.every((s) => s.ring <= FIT_RING)).toBe(true);
    const beyond = layout.spots.filter((s) => s.ring > FIT_RING);
    expect(beyond.length).toBeGreaterThan(0);
    for (const s of beyond) expect(framed).not.toContain(s);
  });
});

describe("linkDir", () => {
  test("hosting alone is neutral", () => {
    expect(
      linkDir({ a: "s", b: "h", edges: [edge("s", "h", "hosts")] }, "h"),
    ).toBe("host");
  });
});

describe("upstream ring 2", () => {
  const g = graph(
    ["f", "i", "s", "u", "o", "p"],
    [
      edge("i", "f"),
      edge("s", "i"),
      edge("u", "s"),
      edge("f", "o"),
      edge("o", "p"),
    ],
  );
  const index = indexGraph(g);
  const layout = layoutAround(index, "f");
  const spot = (id: string) => layout.spots.find((s) => s.id === id);

  test("places upstream kids on rings 2 and 3 and captions the parent", () => {
    expect(spot("s")).toMatchObject({ ring: 2, parent: "i" });
    expect(spot("u")).toMatchObject({ ring: 3, parent: "s" });
    expect(spot("i")?.caption).toBe("reaches i ↗");
    expect(spot("o")?.caption).toBe("o's access ↗");
  });

  test("upstream lines run kid to parent, inbound, with the arrow at the parent", () => {
    const lines = linesOf(index, "f", layout);
    expect(lines.find((l) => l.key === pairKeyOf("s", "i"))).toMatchObject({
      a: "s",
      b: "i",
      dir: "in",
      tier: "outer",
      forward: true,
      backward: false,
    });
    expect(lines.find((l) => l.key === pairKeyOf("u", "s"))).toMatchObject({
      dir: "in",
      tier: "far",
    });
    expect(lines.find((l) => l.key === pairKeyOf("o", "p"))?.dir).toBe("out");
  });
});

describe("lost pairs", () => {
  const lost = (from: string, to: string) => ({
    from,
    to,
    kind: "all" as const,
    kinds: ["all" as const],
    ports: [],
    label: "*",
  });
  const g: GraphData = {
    ...graph(["f", "a", "x", "y", "z"], [edge("f", "a"), edge("z", "f")]),
    diff: {
      edges: {
        added: [],
        removed: [lost("x", "f"), lost("a", "y")],
        changed: [],
      },
      rules: { added: [], removed: [], changed: [] },
      nodes: [],
    },
  };
  const index = indexGraph(g);
  const layout = layoutAround(index, "f");
  const ringOf = (id: string) =>
    layout.spots.find((spot) => spot.id === id)?.ring;

  test("place a lost peer of the focus on ring 1, by its direction", () => {
    expect(ringOf("x")).toBe(1);
    expect(layout.tree.sides.get("x")).toBe("in");
    expect(layout.tree.parents.get("x")).toBe("f");
  });

  test("place a ring-1 node's lost peer as its kid on ring 2", () => {
    expect(ringOf("y")).toBe(2);
    expect(layout.tree.parents.get("y")).toBe("a");
  });

  test("never count as reach or draw a line", () => {
    expect([...(index.reach.inbound.get("f") ?? [])]).toEqual(["z"]);
    expect([...(index.reach.outbound.get("a") ?? [])]).toEqual([]);
    const keys = linesOf(index, "f", layout).map((line) => line.key);
    expect(keys).not.toContain(pairKeyOf("x", "f"));
    expect(keys).not.toContain(pairKeyOf("a", "y"));
  });

  test("leave a graph with no diff on its own reach", () => {
    const plain = indexGraph(graph(["f", "a"], [edge("f", "a")]));
    expect(plain.placement).toBe(plain.reach);
  });
});
