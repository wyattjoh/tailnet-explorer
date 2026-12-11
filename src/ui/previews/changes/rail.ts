import type { GraphData, GraphDiff } from "../../graph-schema.ts";
import { ruleId } from "../../issues.ts";
import { isPrView, type PrView } from "../../directory/overview.ts";

type Rule = GraphData["rules"][number];
type RuleRef = GraphDiff["rules"]["added"][number];
export type RuleChange = "added" | "removed" | "changed";

/** One rule the preview adds, removes or changes, as a rail item. */
export type PrRule = {
  /** The route's `rule` key: the change and the rule's short id (the preview's for a changed rule). */
  readonly key: string;
  readonly change: RuleChange;
  /** "G22" or "S3". */
  readonly id: string;
  /** Its selectors: "src, src → dst". */
  readonly label: string;
  /** The devices at either end of the changed pairs it is behind. */
  readonly ids: ReadonlySet<string>;
};

/** What an open preview changes, by device and by rule. */
export type PrChanges = {
  readonly gained: ReadonlySet<string>;
  readonly lost: ReadonlySet<string>;
  readonly ports: ReadonlySet<string>;
  readonly rules: readonly PrRule[];
};

const pairKey = (from: string, to: string) => `${from}\t${to}`;

export const prRuleKey = (change: RuleChange, ref: RuleRef) =>
  `${change}:${ruleId(ref)}`;

const selectorsOf = (rule: Rule | undefined) =>
  rule === undefined ? "" : `${rule.src.join(", ")} → ${rule.dst.join(", ")}`;

const ruleIn = (graph: GraphData | undefined, ref: RuleRef) =>
  graph?.rules.find((rule) => rule.via === ref.via && rule.index === ref.index);

/** The ends of the pairs in `pairs` that `graph` draws because of `ref`. */
const endsBehind = (
  graph: GraphData | undefined,
  ref: RuleRef,
  pairs: ReadonlySet<string>,
): readonly string[] =>
  (graph?.edges ?? []).flatMap((edge) =>
    pairs.has(pairKey(edge.from, edge.to)) &&
    edge.reasons.some(
      (reason) => reason.via === ref.via && reason.rule === ref.index,
    )
      ? [edge.from, edge.to]
      : [],
  );

const cache = new WeakMap<
  GraphData,
  { live: GraphData | undefined; changes: PrChanges }
>();

/**
 * What the preview graph's diff changes: the devices with a
 * gained, lost or port-changed pair (hosting lines aside, as the diff counts
 * them), and each added, removed or changed rule with the devices at the ends
 * of the changed pairs it is behind (an added rule's in the preview, a
 * removed rule's in `live`, a changed rule's in both). Undefined without a
 * diff. Cached per preview graph and live graph.
 */
export const prChanges = (
  preview: GraphData,
  live: GraphData | undefined,
): PrChanges | undefined => {
  const diff = preview.diff;
  if (diff === undefined) return undefined;
  const known = cache.get(preview);
  if (known !== undefined && known.live === live) return known.changes;
  const which = (count: (delta: GraphDiff["nodes"][number]) => number) =>
    new Set(diff.nodes.filter((delta) => count(delta) > 0).map((d) => d.id));
  const keys = (sides: readonly { from: string; to: string }[]) =>
    sides.map((side) => pairKey(side.from, side.to));
  const changed = keys(diff.edges.changed);
  const gainedPairs = new Set([...keys(diff.edges.added), ...changed]);
  const lostPairs = new Set([...keys(diff.edges.removed), ...changed]);
  const rule = (
    change: RuleChange,
    ref: RuleRef,
    shown: Rule | undefined,
    ends: readonly string[],
  ): PrRule => ({
    key: prRuleKey(change, ref),
    change,
    id: ruleId(ref),
    label: selectorsOf(shown),
    ids: new Set(ends),
  });
  const changes: PrChanges = {
    gained: which((d) => d.outGained + d.inGained),
    lost: which((d) => d.outLost + d.inLost),
    ports: which((d) => d.outChanged + d.inChanged),
    rules: [
      ...diff.rules.added.map((ref) =>
        rule(
          "added",
          ref,
          ruleIn(preview, ref),
          endsBehind(preview, ref, gainedPairs),
        ),
      ),
      ...diff.rules.removed.map((ref) =>
        rule(
          "removed",
          ref,
          ruleIn(live, ref),
          endsBehind(live, ref, lostPairs),
        ),
      ),
      ...diff.rules.changed.map(({ before, after }) =>
        rule("changed", after, ruleIn(preview, after), [
          ...endsBehind(preview, after, gainedPairs),
          ...endsBehind(live, before, lostPairs),
        ]),
      ),
    ],
  };
  cache.set(preview, { live, changes });
  return changes;
};

/**
 * The ids a PR view shows (`rule`: the `pr-rule` key), or
 * undefined when `view` is not one or the preview's changes are not known,
 * so the view narrows nothing. An unknown rule shows none.
 */
export const prMembers = (
  changes: PrChanges | undefined,
  view: PrView,
  rule: string,
): ReadonlySet<string> | undefined => {
  if (changes === undefined) return undefined;
  switch (view) {
    case "pr-gained":
      return changes.gained;
    case "pr-lost":
      return changes.lost;
    case "pr-ports":
      return changes.ports;
    case "pr-rule":
      return changes.rules.find((item) => item.key === rule)?.ids ?? new Set();
  }
};

/**
 * The ids the filters' rail view keeps when it is a PR view (`prMembers`),
 * for `matches`; undefined for any other view.
 */
export const viewMembers = (
  changes: PrChanges | undefined,
  filters: { readonly view: string; readonly rule: string },
): ReadonlySet<string> | undefined =>
  isPrView(filters.view)
    ? prMembers(changes, filters.view, filters.rule)
    : undefined;

/** How many of `ids` (the directory's rows) are in `members`. */
export const countIn = (
  members: ReadonlySet<string>,
  ids: readonly string[],
): number => ids.filter((id) => members.has(id)).length;
