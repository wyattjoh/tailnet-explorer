import { bridgeOf, pairKey, type Edge, type Line } from "./layout.ts";
import type { GraphData } from "../graph-schema.ts";

/** Which part of a rule a hovered or pinned trace lights. */
export type Part = "src" | "dst" | "rule";

/** A rule on the canvas, optionally narrowed to the edges leaving `from` or reaching `to`. */
export type Trace = {
  readonly via: "grant" | "ssh";
  readonly rule: number;
  readonly from: string | null;
  readonly to: string | null;
  readonly part: Part;
};

/** Whether two traces name the same rule and scope, whatever part they light. */
export const sameTrace = (a: Trace | null, b: Trace | null) =>
  a !== null &&
  b !== null &&
  a.via === b.via &&
  a.rule === b.rule &&
  a.from === b.from &&
  a.to === b.to;

/** A node's role in what is lit: a source, a destination, both, or just an end of a line. */
export type LitRole = "src" | "dst" | "both" | "end";

/** What is lit: nodes by role and lines (by key) by role; everything else dims. */
export type Lit = {
  readonly nodes: ReadonlyMap<string, LitRole>;
  readonly lines: ReadonlyMap<string, "src" | "dst" | "lit">;
};

export type LitInput = {
  readonly graph: GraphData;
  readonly lines: readonly Line[];
  readonly parents: ReadonlyMap<string, string>;
  readonly focus: string;
  readonly hoverNode: string | null;
  readonly hoverLine: string | null;
  readonly selectedLine: string | null;
  readonly hoverTrace: Trace | null;
  readonly pinned: Trace | null;
};

/** Every edge a rule grants, within the trace's scope. */
export const ruleEdges = (graph: GraphData, trace: Trace): readonly Edge[] =>
  graph.edges.filter(
    (edge) =>
      (trace.from === null || edge.from === trace.from) &&
      (trace.to === null || edge.to === trace.to) &&
      edge.reasons.some((r) => r.via === trace.via && r.rule === trace.rule),
  );

const merge = (known: LitRole | undefined, role: "src" | "dst"): LitRole =>
  known === undefined || known === role || known === "end" ? role : "both";

const traceLit = (input: LitInput, trace: Trace): Lit => {
  const edges = ruleEdges(input.graph, trace);
  const nodes = new Map<string, LitRole>();
  for (const edge of edges) {
    if (trace.part !== "dst")
      nodes.set(edge.from, merge(nodes.get(edge.from), "src"));
    if (trace.part !== "src")
      nodes.set(edge.to, merge(nodes.get(edge.to), "dst"));
  }
  const lines = new Map<string, "src" | "dst" | "lit">(
    trace.part !== "rule"
      ? []
      : input.lines
          .filter((line) => line.edges.some((edge) => edges.includes(edge)))
          .map((line) => [line.key, "lit"] as const),
  );
  return { nodes, lines };
};

/**
 * A hovered node's bridge: the path from the focus to it in the source
 * colour, everything beyond it in the destination colour. The colours mark the
 * tree's structure, not who reaches whom: an inbound node's upstream branch
 * lights as its subtree, the same as an outbound node's. The focus lights
 * nothing.
 */
const bridgeLit = (input: LitInput, node: string): Lit | null => {
  const { path, subtree } = bridgeOf(node, new Map(input.parents));
  if (path.length === 0) return null;
  const nodes = new Map<string, LitRole>();
  const lines = new Map<string, "src" | "dst" | "lit">();
  path.forEach((id, i) => {
    nodes.set(id, id === node ? "both" : "src");
    const before = path[i - 1];
    if (before !== undefined) lines.set(pairKey(before, id), "src");
  });
  for (const id of subtree) {
    nodes.set(id, "dst");
    const parent = input.parents.get(id);
    if (parent !== undefined) lines.set(pairKey(parent, id), "dst");
  }
  return { nodes, lines };
};

const lineLit = (input: LitInput, key: string): Lit | null => {
  const line = input.lines.find((item) => item.key === key);
  if (line === undefined) return null;
  return {
    nodes: new Map<string, LitRole>([
      [line.a, "end"],
      [line.b, "end"],
    ]),
    lines: new Map([[line.key, "lit"]]),
  };
};

/**
 * What the canvas lights, by priority: a card-hovered or pinned trace, then a
 * hovered node's bridge, then the hovered or selected line. `null` lights nothing.
 */
export const litState = (input: LitInput): Lit | null => {
  const trace = input.hoverTrace ?? input.pinned;
  if (trace !== null) return traceLit(input, trace);
  if (input.hoverNode !== null && input.hoverNode !== input.focus) {
    const bridge = bridgeLit(input, input.hoverNode);
    if (bridge !== null) return bridge;
  }
  const key = input.hoverLine ?? input.selectedLine;
  return key === null ? null : lineLit(input, key);
};
