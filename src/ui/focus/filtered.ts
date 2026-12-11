import {
  buildRows,
  matches,
  tabRows,
  type Filters,
} from "../directory/model.ts";
import type { GraphData } from "../graph-schema.ts";

/**
 * Whether the filters narrow the nodes on show: any filter field, rail view
 * or person, or a tab other than All. Sort and order only order the list.
 */
export const narrows = (filters: Filters): boolean =>
  filters.tab !== "all" ||
  filters.q.trim() !== "" ||
  filters.family !== "" ||
  filters.status !== "" ||
  filters.os !== "" ||
  filters.tags.length > 0 ||
  filters.access.length > 0 ||
  filters.view !== "" ||
  filters.owner !== "";

/**
 * The ids of the nodes the filters keep: the directory's own row filtering
 * (tab, search, Status, Type, Access, OS, Tags, rail view and person; a PR
 * view keeps `members`, as `matches` does), plus every id in `always` (the focus and the opened device). The Internet node
 * is neither a device nor a Service, so the directory never lists it: it
 * stays only while nothing narrows.
 */
export const keptIds = (
  graph: GraphData,
  filters: Filters,
  always: readonly string[],
  members?: ReadonlySet<string>,
): ReadonlySet<string> => {
  if (!narrows(filters)) return new Set(graph.nodes.map((node) => node.id));
  const rows = tabRows(buildRows(graph), filters.tab);
  const kept = new Set(
    rows
      .filter((row) => matches(row, filters, members))
      .map((row) => row.node.id),
  );
  for (const id of always) kept.add(id);
  return kept;
};

/** The graph with only the kept nodes, and the edges and capabilities whose two ends both stay. */
export const filterGraph = (
  graph: GraphData,
  filters: Filters,
  always: readonly string[],
  members?: ReadonlySet<string>,
): GraphData => {
  if (!narrows(filters)) return graph;
  const kept = keptIds(graph, filters, always, members);
  return {
    ...graph,
    nodes: graph.nodes.filter((node) => kept.has(node.id)),
    edges: graph.edges.filter(
      (edge) => kept.has(edge.from) && kept.has(edge.to),
    ),
    capabilities: graph.capabilities.filter(
      (cap) => kept.has(cap.from) && kept.has(cap.to),
    ),
  };
};

/** The filter fields that decide which nodes stay, as a cache key. */
export const filterKey = (
  filters: Filters,
  always: readonly string[],
  members?: ReadonlySet<string>,
): string =>
  JSON.stringify([
    filters.tab,
    filters.q.trim().toLowerCase(),
    filters.family,
    filters.status,
    filters.os,
    filters.tags,
    filters.access,
    filters.view,
    filters.rule,
    filters.owner,
    always,
    members === undefined ? null : [...members].sort(),
  ]);
