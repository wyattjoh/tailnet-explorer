import type { IssuePillItem } from "./components/index.ts";
import { plural } from "./directory/model.ts";
import type { GraphData, GraphIssue } from "./graph-schema.ts";

export type IssueRef = GraphIssue["rules"][number];

/** "G17" or "S2": a rule's short id, numbered from 1 like `ruleName`. */
export const ruleId = (ref: Pick<IssueRef, "via" | "index">) =>
  `${ref.via === "ssh" ? "S" : "G"}${ref.index + 1}`;

/** The worst severity among the issues. */
export const worstOf = (issues: readonly GraphIssue[]) =>
  issues.some((issue) => issue.severity === "warn") ? "warn" : "info";

/** "3 policy warnings, 1 note", "2 policy warnings" or "1 policy note". */
export const headlineOf = (issues: readonly GraphIssue[]) => {
  const warn = issues.filter((issue) => issue.severity === "warn").length;
  const info = issues.length - warn;
  if (warn === 0) return plural(info, "policy note");
  return info === 0
    ? plural(warn, "policy warning")
    : `${plural(warn, "policy warning")}, ${plural(info, "note")}`;
};

/** The issues as `IssuePill` rows; `action` says what clicking each does. */
export const pillItems = <M>(
  issues: readonly GraphIssue[],
  action: (issue: GraphIssue) => Pick<IssuePillItem<M>, "onClick" | "href">,
): IssuePillItem<M>[] =>
  issues.map((issue) => ({
    key: `${issue.kind}:${issue.title}`,
    severity: issue.severity,
    title: issue.title,
    detail: issue.detail,
    rules: issue.rules.map(ruleId).join(", "),
    ...action(issue),
  }));

/**
 * The nodes an issue touches, in order: the ends of every edge its rules
 * draw, then the nodes its rules' destinations name by tag, id or name. The
 * Internet is left out; it has no Focus of its own worth opening.
 */
export const affectedNodes = (
  graph: GraphData,
  issue: GraphIssue,
): readonly string[] => {
  const found = new Set<string>();
  const has = (via: string, index: number) =>
    issue.rules.some((ref) => ref.via === via && ref.index === index);
  for (const edge of graph.edges)
    if (edge.reasons.some((reason) => has(reason.via, reason.rule))) {
      found.add(edge.from);
      found.add(edge.to);
    }
  for (const rule of graph.rules)
    if (has(rule.via, rule.index))
      for (const selector of rule.dst)
        for (const node of graph.nodes)
          if (
            node.tags.includes(selector) ||
            node.id === selector ||
            node.name === selector
          )
            found.add(node.id);
  found.delete("autogroup:internet");
  return [...found];
};
