import type { GraphData } from "../graph-schema.ts";
import type { Node } from "./layout.ts";

/**
 * The application capabilities between the focus and one peer, one way:
 * `out` when the focus holds them on the peer, else the peer holds them on
 * the focus. `names` are the capability names, `values` one line per
 * name and value (its JSON), `grants` the grants behind them.
 */
export type CapabilityRow = {
  readonly key: string;
  readonly node: Node;
  readonly out: boolean;
  readonly names: readonly string[];
  readonly values: readonly string[];
  readonly grants: readonly number[];
};

const unique = <T>(items: readonly T[]) => [...new Set(items)];

/**
 * The focus's capabilities by peer and direction: those it holds on others
 * first, then those others hold on it, each by peer name. Peers missing
 * from `nodes` are left out.
 */
export const capabilityRows = (
  graph: GraphData,
  nodes: ReadonlyMap<string, Node>,
  focus: string,
): readonly CapabilityRow[] => {
  const rows = new Map<string, CapabilityRow>();
  for (const cap of graph.capabilities) {
    const out = cap.from === focus;
    if (!out && cap.to !== focus) continue;
    const node = nodes.get(out ? cap.to : cap.from);
    if (node === undefined) continue;
    const key = `${out ? "out" : "in"}:${node.id}`;
    const known = rows.get(key);
    rows.set(key, {
      key,
      node,
      out,
      names: unique([...(known?.names ?? []), cap.name]),
      values: unique([
        ...(known?.values ?? []),
        ...cap.values.map((value) => `${cap.name}: ${JSON.stringify(value)}`),
      ]),
      grants: unique([...(known?.grants ?? []), cap.rule]).toSorted(
        (a, b) => a - b,
      ),
    });
  }
  return [...rows.values()].toSorted(
    (a, b) =>
      Number(b.out) - Number(a.out) || a.node.name.localeCompare(b.node.name),
  );
};
