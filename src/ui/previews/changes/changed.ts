import type { GraphData, GraphDiff } from "../../graph-schema.ts";
import type { Change, DiffIndex } from "./diff.ts";

/**
 * The nodes a preview changes: every end of a pair it gains,
 * loses, or keeps with other kinds or ports.
 */
export const changedIds = (diff: GraphDiff): ReadonlySet<string> =>
  new Set(
    [...diff.edges.added, ...diff.edges.removed, ...diff.edges.changed].flatMap(
      (side) => [side.from, side.to],
    ),
  );

const narrowed = new WeakMap<GraphData, { key: string; shown: GraphData }>();

/**
 * The preview's graph with only the nodes it changes
 * (`changedIds`) and every id in `always` (the focus and the opened
 * device), and the edges and capabilities whose two ends both stay; the
 * diff is kept whole. A graph with no diff is returned as it is. Cached per
 * graph while `always` stays the same, so the pages' own
 * per-graph caches keep working.
 */
export const changesGraph = (
  graph: GraphData,
  always: readonly string[],
): GraphData => {
  const diff = graph.diff;
  if (diff === undefined) return graph;
  const key = JSON.stringify(always);
  const known = narrowed.get(graph);
  if (known?.key === key) return known.shown;
  const kept = new Set(changedIds(diff));
  for (const id of always) kept.add(id);
  const shown: GraphData = {
    ...graph,
    nodes: graph.nodes.filter((node) => kept.has(node.id)),
    edges: graph.edges.filter(
      (edge) => kept.has(edge.from) && kept.has(edge.to),
    ),
    capabilities: graph.capabilities.filter(
      (cap) => kept.has(cap.from) && kept.has(cap.to),
    ),
  };
  narrowed.set(graph, { key, shown });
  return shown;
};

const onlyChanged = new WeakMap<GraphData, GraphData>();

/**
 * What Focus draws in Changes mode: `graph` with only the edges
 * of the pairs the preview gains or whose kinds or ports change, so the tree places and draws changed pairs alone.
 * Lost pairs come from the diff (the tree's placement and the removed
 * layer). Nodes and the diff stay; a graph with no diff is returned as it
 * is. Cached per graph.
 */
export const changedOnlyGraph = (graph: GraphData): GraphData => {
  const diff = graph.diff;
  if (diff === undefined) return graph;
  const known = onlyChanged.get(graph);
  if (known !== undefined) return known;
  const pair = (from: string, to: string) => `${from}\t${to}`;
  const pairs = new Set(
    [...diff.edges.added, ...diff.edges.changed].map((side) =>
      pair(side.from, side.to),
    ),
  );
  const shown: GraphData = {
    ...graph,
    edges: graph.edges.filter((edge) => pairs.has(pair(edge.from, edge.to))),
  };
  onlyChanged.set(graph, shown);
  return shown;
};

/** A change's legend entry. */
export const CHANGE_NAMES: Readonly<Record<Change, string>> = {
  added: "Gained",
  removed: "Removed",
  changed: "Ports changed",
};

/**
 * The changes a Changes-mode Focus shows, for its legend: gained
 * when a drawn line gained a pair, removed when a lost pair is drawn
 * (`removed`: the lost lines on screen), changed when a drawn line's ports
 * or kinds changed. In that order, each once.
 */
export const changesOnScreen = (
  diff: DiffIndex,
  lines: readonly {
    readonly a: string;
    readonly b: string;
    readonly kind: string;
  }[],
  removed: number,
): readonly Change[] => {
  const drawn = new Set(
    lines
      .filter((line) => line.kind !== "more")
      .map((line) => diff.line(line.a, line.b)),
  );
  return [
    ...(drawn.has("added") ? (["added"] as const) : []),
    ...(removed > 0 ? (["removed"] as const) : []),
    ...(drawn.has("changed") ? (["changed"] as const) : []),
  ];
};
