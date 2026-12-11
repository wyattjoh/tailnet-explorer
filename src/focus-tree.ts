/**
 * One graph edge as the Focus tree reads it.
 */
export type TreeEdge = { from: string; to: string; kind: string };

/**
 * Reach in each direction, without hosting or Funnel: a Service's line to
 * the device that serves it is where it runs, not access (`hostOf` and
 * `hostedBy` keep those, both ways), and Funnel is the public Internet, not a tailnet device
 * (`funnelIn`/`funnelOut` keep those, by target and by the Internet).
 */
export type Reach = {
  outbound: Map<string, Set<string>>;
  inbound: Map<string, Set<string>>;
  hostOf: Map<string, Set<string>>;
  hostedBy: Map<string, Set<string>>;
  funnelIn: Map<string, Set<string>>;
  funnelOut: Map<string, Set<string>>;
};

/**
 * A node and the next ring's nodes drawn from it (its own reach, or for an
 * upstream node what reaches it), with how many more there are than fit: a
 * ring-1 node and its ring-2 kids, or a ring-2 node and its ring-3 kids.
 */
export type Branch = { id: string; kids: string[]; hidden: number };

/**
 * Which way a ring-1 node's line runs: the focus reaches it (`out`), it
 * reaches the focus (`in`, also a Service's host), or both.
 */
export type Side = "both" | "out" | "in";

/**
 * The tree around a focus. Ring 1 holds every node with a direct line to or
 * from it, grouped two-way, outbound, inbound (`branches` order); `sides`
 * says which; Funnel's public Internet and hosting (a Service's host, a
 * host's Services) count as lines. Only nodes the
 * focus reaches over the tailnet grow ring-2 kids (their own reach), and each
 * ring-2 node grows ring-3 kids the same way (`twigs`, in ring-2 order). A
 * node that only reaches the focus over the tailnet grows an upstream branch
 * instead: its kids are the nodes that reach it, and theirs likewise.
 * `upstream` holds those nodes and their kids. A node sits once, on its
 * nearest ring. `parents` maps every drawn node but the focus to its parent.
 */
export type FocusTree = {
  branches: Branch[];
  twigs: Branch[];
  sides: Map<string, Side>;
  upstream: Set<string>;
  parents: Map<string, string>;
};

/**
 * The root-to-node path (root first, the node last) and every node beyond it
 * in the tree.
 */
export type Bridge = { path: string[]; subtree: string[] };

/**
 * How ring 1 and each branch's kids are ordered.
 */
export type TreeOrder = {
  first: (a: string, b: string) => number;
  kids: (a: string, b: string) => number;
};

/**
 * The Focus tree's selection logic, self-contained so the browser script can
 * embed it as source (`focusTreeModule.toString()`): build `Reach`, the tree
 * around a focus, the edges it draws, and a node's bridge.
 */
export const focusTreeModule = () => {
  const reachIndex = (ids: string[], edges: TreeEdge[]): Reach => {
    const outbound = new Map(ids.map((id) => [id, new Set<string>()]));
    const inbound = new Map(ids.map((id) => [id, new Set<string>()]));
    const hostOf = new Map<string, Set<string>>();
    const hostedBy = new Map<string, Set<string>>();
    const funnelIn = new Map<string, Set<string>>();
    const funnelOut = new Map<string, Set<string>>();
    const add = (map: Map<string, Set<string>>, key: string, id: string) =>
      map.set(key, (map.get(key) ?? new Set()).add(id));
    for (const edge of edges) {
      if (edge.from === edge.to) continue;
      if (edge.kind === "hosts") {
        add(hostOf, edge.from, edge.to);
        add(hostedBy, edge.to, edge.from);
        continue;
      }
      if (edge.kind === "funnel") {
        add(funnelIn, edge.to, edge.from);
        add(funnelOut, edge.from, edge.to);
        continue;
      }
      outbound.get(edge.from)?.add(edge.to);
      inbound.get(edge.to)?.add(edge.from);
    }
    return { outbound, inbound, hostOf, hostedBy, funnelIn, funnelOut };
  };

  const treeAround = (
    focus: string,
    reach: Reach,
    order: TreeOrder,
    twigCap: number,
  ): FocusTree => {
    const tailnet = reach.outbound.get(focus) ?? new Set<string>();
    const out = new Set([...tailnet, ...(reach.funnelOut.get(focus) ?? [])]);
    const into = new Set([
      ...(reach.inbound.get(focus) ?? []),
      ...(reach.funnelIn.get(focus) ?? []),
    ]);
    // Hosting places both ends: a Service's hosts, and a host's Services.
    for (const host of reach.hostOf.get(focus) ?? [])
      if (!out.has(host)) into.add(host);
    for (const service of reach.hostedBy.get(focus) ?? [])
      if (!out.has(service)) into.add(service);
    const sides = new Map<string, Side>();
    for (const id of out) sides.set(id, into.has(id) ? "both" : "out");
    for (const id of into) if (!out.has(id)) sides.set(id, "in");
    const group = (side: Side) =>
      [...sides]
        .filter(([, s]) => s === side)
        .map(([id]) => id)
        .sort(order.first);
    const first = [...group("both"), ...group("out"), ...group("in")];
    const seen = new Set([focus, ...first, ...into]);
    // Over the tailnet only, not hosting or Funnel: an inbound-only node
    // grows what reaches it, any other what it reaches.
    const tailnetIn = reach.inbound.get(focus) ?? new Set<string>();
    const upstream = new Set(
      first.filter((id) => sides.get(id) === "in" && tailnetIn.has(id)),
    );
    const nextOf = (id: string) =>
      (upstream.has(id) ? reach.inbound : reach.outbound).get(id) ?? [];
    const branches = first.map((id) => {
      const kids =
        upstream.has(id) || tailnet.has(id)
          ? [...nextOf(id)].filter((kid) => !seen.has(kid)).sort(order.kids)
          : [];
      for (const kid of kids) seen.add(kid);
      return { id, kids, hidden: 0 };
    });
    const total = branches.reduce((n, branch) => n + branch.kids.length, 0);
    const cap = total > 24 ? 2 : 4;
    const parents = new Map<string, string>();
    for (const branch of branches) {
      parents.set(branch.id, focus);
      if (branch.kids.length > cap) {
        branch.hidden = branch.kids.length - (cap - 1);
        branch.kids = branch.kids.slice(0, cap - 1);
      }
      for (const kid of branch.kids) {
        parents.set(kid, branch.id);
        if (upstream.has(branch.id)) upstream.add(kid);
      }
    }
    // Ring 3: each shown ring-2 node's own reach, past every nearer node
    // (a ring-2 node behind a "+N" marker still sits on ring 2).
    const twigs = branches
      .flatMap((branch) => branch.kids)
      .map((id) => {
        const all = [...nextOf(id)]
          .filter((kid) => !seen.has(kid))
          .sort(order.kids);
        for (const kid of all) seen.add(kid);
        const crowded = all.length > twigCap;
        const kids = crowded ? all.slice(0, twigCap - 1) : all;
        for (const kid of kids) {
          parents.set(kid, id);
          if (upstream.has(id)) upstream.add(kid);
        }
        return { id, kids, hidden: all.length - kids.length };
      });
    return { branches, twigs, sides, upstream, parents };
  };

  const drawnEdges = <E extends TreeEdge>(
    focus: string,
    tree: FocusTree,
    edges: E[],
  ): E[] =>
    edges.filter((edge) => {
      // Every line touches the focus or runs between a parent and its kid
      // (from the parent downstream, from the kid upstream).
      const { from, to, kind } = edge;
      if (from === to) return false;
      if (from === focus) return tree.parents.get(to) === focus;
      if (to === focus) return tree.parents.get(from) === focus;
      if (kind === "hosts") return false;
      return tree.upstream.has(from)
        ? tree.parents.get(from) === to
        : tree.parents.get(to) === from;
    });

  const bridgeOf = (node: string, parents: Map<string, string>): Bridge => {
    if (!parents.has(node)) return { path: [], subtree: [] };
    const path = [node];
    let at = node;
    while (parents.has(at)) {
      at = parents.get(at)!;
      path.unshift(at);
    }
    const subtree: string[] = [];
    const queue = [node];
    while (queue.length) {
      const id = queue.shift()!;
      for (const [kid, parent] of parents)
        if (parent === id) {
          subtree.push(kid);
          queue.push(kid);
        }
    }
    return { path, subtree };
  };

  return { reachIndex, treeAround, drawnEdges, bridgeOf };
};
