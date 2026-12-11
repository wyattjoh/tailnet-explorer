import type { GraphData, GraphDiff } from "../../graph-schema.ts";

// What a PR preview changes
// against the live policy, built on the server from two graphs of the same
// snapshot; Changes mode reads its lines through `indexDiff`.

type Edge = GraphData["edges"][number];
type Rule = GraphData["rules"][number];
type EdgeKind = Edge["kind"];
export type EdgeSide = GraphDiff["edges"]["added"][number];
export type RuleRef = GraphDiff["rules"]["added"][number];
export type NodeDelta = GraphDiff["nodes"][number];
export type Change = "added" | "removed" | "changed";

/** The strongest kind first, as the canvas merges a line (`KIND_RANK`). */
const RANK: Readonly<Record<EdgeKind, number>> = {
  all: 0,
  ports: 1,
  service: 2,
  ssh: 3,
  internet: 4,
  funnel: 5,
  hosts: 6,
};

const pairKey = (from: string, to: string) => `${from}\t${to}`;
const sorted = (items: Iterable<string>) => [...new Set(items)].toSorted();

/** Every edge of one directed pair, merged: its kinds, ports and strongest kind. */
const sideOf = (from: string, to: string, edges: readonly Edge[]): EdgeSide => {
  const kinds = [...new Set(edges.map((edge) => edge.kind))].toSorted(
    (a, b) => RANK[a] - RANK[b],
  );
  const strongest = edges.toSorted((a, b) => RANK[a.kind] - RANK[b.kind])[0];
  return {
    from,
    to,
    kind: kinds[0] ?? "all",
    kinds,
    ports: sorted(edges.flatMap((edge) => edge.ports)),
    label: strongest?.label ?? "",
  };
};

const pairsOf = (graph: GraphData) => {
  const groups = new Map<string, Edge[]>();
  for (const edge of graph.edges) {
    const key = pairKey(edge.from, edge.to);
    groups.set(key, [...(groups.get(key) ?? []), edge]);
  }
  return new Map(
    [...groups].map(([key, edges]) => {
      const first = edges[0] as Edge;
      return [key, sideOf(first.from, first.to, edges)] as const;
    }),
  );
};

const sameSide = (a: EdgeSide, b: EdgeSide) =>
  a.kinds.join() === b.kinds.join() && a.ports.join() === b.ports.join();

/** A hosting line is not reach, so it never counts toward a node's gains or losses. */
const isReach = (side: EdgeSide) => side.kinds.some((kind) => kind !== "hosts");

const normal = (text: string) =>
  text
    .split("\n")
    .map((line) => line.replace(/\/\/.*$/, "").trim())
    .join(" ")
    .replace(/\s+/g, " ")
    .replace(/,\s*([}\]])/g, "$1")
    .replace(/,\s*$/, "")
    .trim();

const refOf = (rule: Rule): RuleRef => ({
  via: rule.via,
  index: rule.index,
  ...(rule.line === undefined ? {} : { line: rule.line }),
  text: rule.text,
});

const selectorsOf = (rule: Rule) =>
  `${rule.via}|${sorted(rule.src).join()}|${sorted(rule.dst).join()}`;

/**
 * Rules matched across both policies: the same text (whitespace, comments
 * and trailing commas aside) is unchanged wherever it moved; of the rest, a
 * pair with the same selectors, then a pair at the same index sharing its
 * sources or its destinations, is changed; what is left is added or removed.
 */
const diffRules = (live: readonly Rule[], next: readonly Rule[]) => {
  const unmatched = (rules: readonly Rule[], other: readonly Rule[]) => {
    const pool = other.map((rule) => `${rule.via}|${normal(rule.text)}`);
    return rules.filter((rule) => {
      const at = pool.indexOf(`${rule.via}|${normal(rule.text)}`);
      if (at < 0) return true;
      pool.splice(at, 1);
      return false;
    });
  };
  let removed = unmatched(live, next);
  let added = unmatched(next, live);
  const changed: { before: RuleRef; after: RuleRef }[] = [];
  const pairBy = (key: (rule: Rule) => string) => {
    for (const before of removed) {
      const after = added.find((rule) => key(rule) === key(before));
      if (after === undefined) continue;
      changed.push({ before: refOf(before), after: refOf(after) });
      added = added.filter((rule) => rule !== after);
      removed = removed.filter((rule) => rule !== before);
    }
  };
  pairBy(selectorsOf);
  // Same index and one side's selectors kept: an edited rule.
  pairBy((rule) => `${rule.via}#${rule.index}|src:${sorted(rule.src).join()}`);
  pairBy((rule) => `${rule.via}#${rule.index}|dst:${sorted(rule.dst).join()}`);
  return {
    added: added.map(refOf),
    removed: removed.map(refOf),
    changed,
  };
};

/**
 * What `preview` changes against `live`, two graphs of the same snapshot:
 * directed pairs gained, lost or changed (kinds or ports), rules added,
 * removed or changed, and each node's gains and losses each way.
 */
export const diffGraphs = (live: GraphData, preview: GraphData): GraphDiff => {
  const before = pairsOf(live);
  const after = pairsOf(preview);
  const added = [...after].flatMap(([key, side]) =>
    before.has(key) ? [] : [side],
  );
  const removed = [...before].flatMap(([key, side]) =>
    after.has(key) ? [] : [side],
  );
  const changed = [...after].flatMap(([key, next]) => {
    const old = before.get(key);
    if (old === undefined || sameSide(old, next)) return [];
    return [
      {
        from: next.from,
        to: next.to,
        before: old,
        after: next,
        portsAdded: next.ports.filter((port) => !old.ports.includes(port)),
        portsRemoved: old.ports.filter((port) => !next.ports.includes(port)),
      },
    ];
  });
  const nodes = new Map<string, NodeDelta>();
  const bump = (id: string, field: Exclude<keyof NodeDelta, "id">) => {
    const delta = nodes.get(id) ?? {
      id,
      outGained: 0,
      outLost: 0,
      outChanged: 0,
      inGained: 0,
      inLost: 0,
      inChanged: 0,
    };
    nodes.set(id, { ...delta, [field]: delta[field] + 1 });
  };
  for (const side of added.filter(isReach)) {
    bump(side.from, "outGained");
    bump(side.to, "inGained");
  }
  for (const side of removed.filter(isReach)) {
    bump(side.from, "outLost");
    bump(side.to, "inLost");
  }
  for (const change of changed) {
    bump(change.from, "outChanged");
    bump(change.to, "inChanged");
  }
  return {
    edges: { added, removed, changed },
    rules: diffRules(live.rules, preview.rules),
    nodes: [...nodes.values()],
  };
};

/** The lookups Changes mode reads, built once per diff. */
export type DiffIndex = {
  readonly diff: GraphDiff;
  /** One directed pair's change. */
  readonly pair: (from: string, to: string) => Change | undefined;
  /** A drawn line's change over both directions: one kind of change names it, a mix is `changed`. */
  readonly line: (a: string, b: string) => Change | undefined;
};

const indexes = new WeakMap<GraphDiff, DiffIndex>();

/** `diff`'s lookups, cached per diff. */
export const indexDiff = (diff: GraphDiff): DiffIndex => {
  const known = indexes.get(diff);
  if (known !== undefined) return known;
  const pairs = new Map<string, Change>([
    ...diff.edges.added.map(
      (side) => [pairKey(side.from, side.to), "added"] as const,
    ),
    ...diff.edges.removed.map(
      (side) => [pairKey(side.from, side.to), "removed"] as const,
    ),
    ...diff.edges.changed.map(
      (change) => [pairKey(change.from, change.to), "changed"] as const,
    ),
  ]);
  const pair = (from: string, to: string) => pairs.get(pairKey(from, to));
  const index: DiffIndex = {
    diff,
    pair,
    line: (a, b) => {
      const both = [pair(a, b), pair(b, a)].filter(
        (change) => change !== undefined,
      );
      const [first] = both;
      return both.every((change) => change === first) ? first : "changed";
    },
  };
  indexes.set(diff, index);
  return index;
};
