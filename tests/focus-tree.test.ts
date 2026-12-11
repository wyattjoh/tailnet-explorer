import { describe, expect, test } from "bun:test";
import { focusTreeModule, type TreeEdge } from "../src/focus-tree.ts";

const { reachIndex, treeAround, drawnEdges, bridgeOf } = focusTreeModule();

const e = (from: string, to: string, kind = "ports"): TreeEdge => ({
  from,
  to,
  kind,
});
// laptop reaches api and server; api reaches build; server
// reaches monitor and laptop back; monitor reaches laptop; svc:vault is
// hosted on server and reached by laptop and desktop.
const ids = [
  "laptop",
  "api",
  "server",
  "build",
  "monitor",
  "desktop",
  "svc:vault",
  "autogroup:internet",
];
const edges = [
  e("laptop", "api"),
  e("laptop", "server"),
  e("laptop", "svc:vault", "service"),
  e("api", "build"),
  e("api", "server"),
  e("server", "monitor"),
  e("server", "laptop"),
  e("monitor", "laptop"),
  e("desktop", "svc:vault", "service"),
  e("desktop", "autogroup:internet", "internet"),
  e("svc:vault", "server", "hosts"),
  e("server", "server"),
];
const reach = reachIndex(ids, edges);
const order = {
  first: (a: string, b: string) => a.localeCompare(b),
  kids: (a: string, b: string) => a.localeCompare(b),
};
const CAP = 3;
const pairs = (list: TreeEdge[]) => list.map(({ from, to }) => `${from}>${to}`);

describe("reachIndex", () => {
  test("hosting is not reach", () => {
    expect([...reach.outbound.get("svc:vault")!]).toEqual([]);
    expect([...reach.inbound.get("server")!].sort()).toEqual(["api", "laptop"]);
    expect([...reach.hostOf.get("svc:vault")!]).toEqual(["server"]);
  });
});

describe("treeAround", () => {
  test("ring 1 holds every direct neighbour, grouped two-way, outbound, inbound", () => {
    const tree = treeAround("laptop", reach, order, CAP);
    expect(
      tree.branches.map(({ id, kids }) => [id, tree.sides.get(id), kids]),
    ).toEqual([
      ["server", "both", []],
      ["api", "out", ["build"]],
      ["svc:vault", "out", []],
      ["monitor", "in", []],
    ]);
    expect(tree.parents.get("build")).toBe("api");
  });

  test("only outbound ring-1 nodes grow kids, never a node that reaches the focus", () => {
    const tree = treeAround("laptop", reach, order, CAP);
    expect(
      [...tree.parents].filter(([, parent]) => parent !== "laptop"),
    ).toEqual([["build", "api"]]);
  });

  test("a Service shows what reaches it plus its host", () => {
    const tree = treeAround("svc:vault", reach, order, CAP);
    expect(tree.branches.map((b) => [b.id, tree.sides.get(b.id)])).toEqual([
      ["desktop", "in"],
      ["laptop", "in"],
      ["server", "in"],
    ]);
  });

  test("crowded branches keep a few kids and count the rest", () => {
    const many = [
      "hub",
      ...Array.from({ length: 30 }, (_, i) => `n${i}`),
      "root",
    ];
    const crowd = reachIndex(many, [
      e("root", "hub"),
      ...many.slice(1, 31).map((id) => e("hub", id)),
    ]);
    const [branch] = treeAround("root", crowd, order, CAP).branches;
    expect(branch?.kids).toHaveLength(1);
    expect(branch?.hidden).toBe(29);
  });
});

describe("drawnEdges", () => {
  test("lines to and from the focus and parent to kid, nothing lateral", () => {
    const tree = treeAround("laptop", reach, order, CAP);
    expect(pairs(drawnEdges("laptop", tree, edges)).sort()).toEqual([
      "api>build",
      "laptop>api",
      "laptop>server",
      "laptop>svc:vault",
      "monitor>laptop",
      "server>laptop",
    ]);
  });

  test("a Service focus: what reaches it and its hosting line", () => {
    const tree = treeAround("svc:vault", reach, order, CAP);
    expect(pairs(drawnEdges("svc:vault", tree, edges)).sort()).toEqual([
      "desktop>svc:vault",
      "laptop>svc:vault",
      "monitor>laptop",
      "svc:vault>server",
    ]);
  });

  test("another device's exit-node line skips the focus and is not drawn", () => {
    const local = [
      e("admin", "desktop"),
      e("admin", "autogroup:internet", "internet"),
      e("desktop", "autogroup:internet", "internet"),
    ];
    const index = reachIndex(["admin", "desktop", "autogroup:internet"], local);
    const tree = treeAround("admin", index, order, CAP);
    expect(pairs(drawnEdges("admin", tree, local)).sort()).toEqual([
      "admin>autogroup:internet",
      "admin>desktop",
    ]);
  });
});

describe("hosting", () => {
  test("a host's Focus shows the Services it hosts, drawn into the host", () => {
    const tree = treeAround("server", reach, order, CAP);
    expect(
      tree.branches.map((b) => [b.id, tree.sides.get(b.id), b.kids]),
    ).toEqual([
      ["laptop", "both", []],
      ["monitor", "out", []],
      ["api", "in", []],
      ["svc:vault", "in", []],
    ]);
    expect(pairs(drawnEdges("server", tree, edges))).toContain(
      "svc:vault>server",
    );
  });

  test("hosting is not reach either way", () => {
    expect(reach.inbound.get("server")?.has("svc:vault")).toBe(false);
    expect([...reach.hostedBy.get("server")!]).toEqual(["svc:vault"]);
  });
});

describe("Funnel", () => {
  const local = [
    e("autogroup:internet", "seerr", "funnel"),
    e("seerr", "db"),
    e("mac", "seerr"),
  ];
  const index = reachIndex(["autogroup:internet", "seerr", "db", "mac"], local);

  test("is not tailnet reach", () => {
    expect([...index.inbound.get("seerr")!]).toEqual(["mac"]);
    expect([...index.outbound.get("autogroup:internet")!]).toEqual([]);
    expect([...index.funnelIn.get("seerr")!]).toEqual(["autogroup:internet"]);
  });

  test("puts the Internet on ring 1 as an inbound node", () => {
    const tree = treeAround("seerr", index, order, CAP);
    expect(tree.branches.map((b) => [b.id, tree.sides.get(b.id)])).toEqual([
      ["db", "out"],
      ["autogroup:internet", "in"],
      ["mac", "in"],
    ]);
    expect(pairs(drawnEdges("seerr", tree, local)).sort()).toEqual([
      "autogroup:internet>seerr",
      "mac>seerr",
      "seerr>db",
    ]);
  });

  test("an Internet focus shows who may publish, without their reach", () => {
    const tree = treeAround("autogroup:internet", index, order, CAP);
    expect(tree.branches.map(({ id, kids }) => [id, kids])).toEqual([
      ["seerr", []],
    ]);
  });
});

describe("ring 3", () => {
  // root reaches a and a2; a reaches b and back to root; a2 reaches b2;
  // b reaches c, a (ring 1) and x (inbound); b2 reaches c too; c
  // reaches d (ring 4); x reaches root; svc:s is hosted on b.
  const ids3 = ["root", "a", "a2", "b", "b2", "c", "d", "x", "svc:s"];
  const edges3 = [
    e("root", "a"),
    e("root", "a2"),
    e("a", "b"),
    e("a", "root"),
    e("a2", "b2"),
    e("b", "c"),
    e("b", "a"),
    e("b", "x"),
    e("b2", "c"),
    e("c", "d"),
    e("x", "root"),
    e("svc:s", "b", "hosts"),
  ];
  const reach3 = reachIndex(ids3, edges3);
  const tree = treeAround("root", reach3, order, CAP);

  test("each ring-2 node grows its own reach, past every nearer node", () => {
    expect(tree.twigs).toEqual([
      { id: "b", kids: ["c"], hidden: 0 },
      { id: "b2", kids: [], hidden: 0 },
    ]);
    expect(tree.parents.get("c")).toBe("b");
    expect(tree.parents.has("d")).toBe(false);
    expect(tree.parents.has("svc:s")).toBe(false);
  });

  test("draws parent to kid only: no second parent, no ring 4, no hosting", () => {
    expect(pairs(drawnEdges("root", tree, edges3)).sort()).toEqual([
      "a2>b2",
      "a>b",
      "a>root",
      "b>c",
      "root>a",
      "root>a2",
      "x>root",
    ]);
  });

  test("a ring-1 node's bridge runs through ring 2 to ring 3", () => {
    expect(bridgeOf("a", tree.parents)).toEqual({
      path: ["root", "a"],
      subtree: ["b", "c"],
    });
    expect(bridgeOf("c", tree.parents).path).toEqual(["root", "a", "b", "c"]);
  });

  test("a crowded ring-2 node keeps a few kids and counts the rest", () => {
    const many = [
      "root",
      "a",
      "b",
      ...Array.from({ length: 6 }, (_, i) => `n${i}`),
    ];
    const crowd = reachIndex(many, [
      e("root", "a"),
      e("a", "b"),
      ...many.slice(3).map((id) => e("b", id)),
    ]);
    const [twig] = treeAround("root", crowd, order, CAP).twigs;
    expect(twig?.kids).toEqual(["n0", "n1"]);
    expect(twig?.hidden).toBe(4);
  });

  test("a ring-2 node behind a +N marker is not drawn again on ring 3", () => {
    const many = [
      "root",
      "hub",
      "side",
      ...Array.from({ length: 30 }, (_, i) => `n${String(i).padStart(2, "0")}`),
    ];
    const crowd = reachIndex(many, [
      e("root", "hub"),
      e("root", "side"),
      ...many.slice(3).map((id) => e("hub", id)),
      e("side", "n00"),
      e("n00", "n29"),
    ]);
    const t = treeAround("root", crowd, order, CAP);
    expect(t.parents.has("n29")).toBe(false);
  });
});

describe("bridgeOf", () => {
  const tree = treeAround("laptop", reach, order, CAP);

  test("an outbound ring-1 node: root path and its subtree", () => {
    expect(bridgeOf("api", tree.parents)).toEqual({
      path: ["laptop", "api"],
      subtree: ["build"],
    });
  });

  test("a ring-2 node: root, parent, itself", () => {
    expect(bridgeOf("build", tree.parents)).toEqual({
      path: ["laptop", "api", "build"],
      subtree: [],
    });
  });

  test("an inbound node: itself and the focus, nothing beyond", () => {
    expect(bridgeOf("monitor", tree.parents)).toEqual({
      path: ["laptop", "monitor"],
      subtree: [],
    });
  });

  test("the root or an unplaced node has no bridge", () => {
    expect(bridgeOf("laptop", tree.parents)).toEqual({
      path: [],
      subtree: [],
    });
    expect(bridgeOf("desktop", tree.parents)).toEqual({
      path: [],
      subtree: [],
    });
  });
});

describe("upstream ring 2", () => {
  // root reaches o (outbound) and w (two-way); i1 and i2 reach root only.
  // s1 and s2 reach i1; s1 also reaches i2 and o (nearest ring wins); s2 is
  // reached by u (ring 3 upstream); o reaches p (outbound ring 2); svc:h is
  // hosted on i2, which hosts nothing else.
  const idsU = ["root", "o", "w", "i1", "i2", "s1", "s2", "u", "p", "svc:h"];
  const edgesU = [
    e("root", "o"),
    e("root", "w"),
    e("w", "root"),
    e("i1", "root"),
    e("i2", "root"),
    e("s1", "i1"),
    e("s2", "i1"),
    e("s1", "i2"),
    e("s1", "o"),
    e("u", "s2"),
    e("o", "p"),
    e("i1", "s1"),
    e("svc:h", "i2", "hosts"),
  ];
  const reachU = reachIndex(idsU, edgesU);
  const treeU = treeAround("root", reachU, order, CAP);
  const kidsOf = (id: string) => treeU.branches.find((b) => b.id === id);

  test("an inbound-only node grows the nodes that reach it", () => {
    expect(kidsOf("i1")?.kids).toEqual(["s1", "s2"]);
    expect(treeU.parents.get("s1")).toBe("i1");
    expect(treeU.upstream.has("i1")).toBe(true);
    expect(treeU.upstream.has("s1")).toBe(true);
  });

  test("a node sits once, on its nearest ring", () => {
    expect(kidsOf("i2")?.kids).toEqual([]);
    expect(kidsOf("o")?.kids).toEqual(["p"]);
    expect(treeU.parents.get("s1")).toBe("i1");
  });

  test("outbound and two-way nodes keep their outbound ring 2", () => {
    expect(kidsOf("o")?.kids).toEqual(["p"]);
    expect(treeU.upstream.has("o")).toBe(false);
    expect(treeU.upstream.has("p")).toBe(false);
    expect(kidsOf("w")?.kids).toEqual([]);
  });

  test("ring 3 continues upstream", () => {
    expect(treeU.twigs.find((t) => t.id === "s2")?.kids).toEqual(["u"]);
    expect(treeU.parents.get("u")).toBe("s2");
    expect(treeU.upstream.has("u")).toBe(true);
  });

  test("hosting does not grow an upstream branch", () => {
    const hosted = treeAround(
      "svc:h",
      reachIndex(
        ["svc:h", "i2", "s1"],
        [e("svc:h", "i2", "hosts"), e("s1", "i2")],
      ),
      order,
      CAP,
    );
    expect(hosted.branches.map((b) => [b.id, b.kids])).toEqual([["i2", []]]);
    expect(hosted.upstream.size).toBe(0);
  });

  test("a crowded upstream parent keeps a few kids and counts the rest", () => {
    const many = [
      "root",
      "hub",
      ...Array.from({ length: 8 }, (_, i) => `n${i}`),
    ];
    const crowd = treeAround(
      "root",
      reachIndex(many, [
        e("hub", "root"),
        ...many.slice(2).map((id) => e(id, "hub")),
      ]),
      order,
      CAP,
    );
    const [branch] = crowd.branches;
    expect(branch?.kids).toEqual(["n0", "n1", "n2"]);
    expect(branch?.hidden).toBe(5);
  });

  test("draws each upstream line from kid to parent, and nothing else", () => {
    expect(pairs(drawnEdges("root", treeU, edgesU)).sort()).toEqual([
      "i1>root",
      "i2>root",
      "o>p",
      "root>o",
      "root>w",
      "s1>i1",
      "s2>i1",
      "u>s2",
      "w>root",
    ]);
  });

  test("an upstream node's bridge runs through its upstream kids", () => {
    expect(bridgeOf("i1", treeU.parents)).toEqual({
      path: ["root", "i1"],
      subtree: ["s1", "s2", "u"],
    });
  });
});
