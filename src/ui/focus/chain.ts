import {
  KIND_RANK,
  type Edge,
  type Index,
  type Kind,
  type Line,
} from "./layout.ts";
import { ruleName } from "./model.ts";

const byKind = (a: Edge, b: Edge) => KIND_RANK[a.kind] - KIND_RANK[b.kind];

export type TipRow = {
  readonly key: string;
  readonly kind: Kind;
  /** The broadest rule as source, rule, destination and ports; or a sentence when no rule is behind it. */
  readonly steps: readonly { readonly key: string; readonly text: string }[];
  readonly text: string | null;
  readonly more: number;
};

export type TipView = {
  readonly directions: readonly {
    readonly key: string;
    readonly heading: string;
    readonly rows: readonly TipRow[];
  }[];
};

/** The hover tip on a line: each direction's broadest chain, and how many more rules apply. */
export const tipOf = (index: Index, line: Line): TipView => {
  const name = (id: string) => index.nodes.get(id)?.name ?? id;
  const ends: readonly (readonly [string, string])[] = [
    [line.a, line.b],
    [line.b, line.a],
  ];
  return {
    directions: ends.flatMap(([from, to]) => {
      const edges = line.edges
        .filter((edge) => edge.from === from)
        .toSorted(byKind);
      return edges.length === 0
        ? []
        : [
            {
              key: `${from}→${to}`,
              heading: `${name(from)} → ${name(to)}`,
              rows: edges.map((edge): TipRow => {
                const top = edge.reasons[0];
                const key = `${edge.kind}:${edge.label}`;
                if (top === undefined)
                  return {
                    key,
                    kind: edge.kind,
                    steps: [],
                    text:
                      edge.kind === "funnel"
                        ? "Funnel allowed by nodeAttrs; live only if published"
                        : "hosts the Service (primary route)",
                    more: 0,
                  };
                return {
                  key,
                  kind: edge.kind,
                  steps: [
                    { key: "src", text: top.src },
                    { key: "rule", text: ruleName(top.via, top.rule) },
                    { key: "dst", text: top.dst },
                    {
                      key: "ports",
                      text:
                        top.via === "ssh" ? edge.label : top.ports.join(", "),
                    },
                  ],
                  text: null,
                  more: edge.reasons.length - 1,
                };
              }),
            },
          ];
    }),
  };
};
