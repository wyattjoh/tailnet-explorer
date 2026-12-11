import { Effect, Schema, Stream } from "effect";
import { Component, Mount } from "effect/ui";
import type { Html } from "effect/ui/html";
import { SidebarEmpty } from "../components/index.ts";
import type { Edge } from "./layout.ts";
import type { Trace } from "./lit.ts";
import { tokenLines } from "./hujson-tokens.ts";
import type { DetailsPanelProps } from "./DetailsPanelProps.ts";

/** A rule's lines in the policy file, first to last, comments above included. */
type Range = { readonly start: number; readonly end: number };

/** A rule as the graph locates it: the line its brace is on, and its text. */
type Source = { readonly line?: number | undefined; readonly text: string };

/** Where a rule is written, from its brace's line back over the comments above it. */
const rangeOf = ({ line, text }: Source): Range | undefined => {
  if (line === undefined) return undefined;
  const lines = text.split("\n");
  const comments = lines.findIndex((row) => !row.trimStart().startsWith("//"));
  const start = line - Math.max(comments, 0);
  return { start, end: start + lines.length - 1 };
};

/** A rule behind what is lit, and how it ranks for the scroll target. */
type Ranked = {
  readonly key: string;
  readonly source: Source;
  readonly broadest: boolean;
  readonly reach: number;
};

const traceRules = <M>(props: DetailsPanelProps<M>, trace: Trace): Ranked[] =>
  props.graph.rules
    .filter((rule) => rule.via === trace.via && rule.index === trace.rule)
    .map((rule) => ({
      key: `${rule.via}:${rule.index}`,
      source: rule,
      broadest: true,
      reach: rule.reach,
    }));

/** Grants by index, as a hovered capability row names them. */
const grantRules = <M>(
  props: DetailsPanelProps<M>,
  grants: readonly number[],
): Ranked[] =>
  props.graph.rules
    .filter((rule) => rule.via === "grant" && grants.includes(rule.index))
    .map((rule) => ({
      key: `${rule.via}:${rule.index}`,
      source: rule,
      broadest: true,
      reach: rule.reach,
    }));

/**
 * The grants, SSH rules, Funnel `nodeAttrs` entries and keyed entries
 * (`autoApprovers`, `tagOwners`) behind some edges, broadest first.
 */
const edgeRules = <M>(props: DetailsPanelProps<M>, edges: readonly Edge[]) => {
  const found = new Map<string, Ranked>();
  for (const edge of edges) {
    for (const reason of edge.reasons) {
      const rule = props.graph.rules.find(
        (r) => r.via === reason.via && r.index === reason.rule,
      );
      if (rule === undefined) continue;
      const key = `${rule.via}:${rule.index}`;
      const known = found.get(key);
      found.set(key, {
        key,
        source: rule,
        broadest: reason.broadest || known?.broadest === true,
        reach: rule.reach,
      });
    }
    const funnel = edge.funnel;
    const attr =
      funnel === undefined
        ? undefined
        : props.graph.nodeAttrs.find((entry) => entry.index === funnel.rule);
    if (attr !== undefined)
      found.set(`attr:${attr.index}`, {
        key: `attr:${attr.index}`,
        source: attr,
        broadest: true,
        reach: 0,
      });
    for (const ref of edge.entries ?? []) {
      const entry = props.graph.entries.find(
        (item) => item.section === ref.section && item.key === ref.key,
      );
      if (entry === undefined) continue;
      const key = `${entry.section}:${entry.key}`;
      found.set(key, { key, source: entry, broadest: true, reach: 0 });
    }
  }
  return [...found.values()].toSorted(
    (a, b) => Number(b.broadest) - Number(a.broadest) || b.reach - a.reach,
  );
};

/**
 * The rules behind what the pointer or a pin lights, broadest first: a
 * hovered rule, else a hovered line (canvas or peer row), else a hovered
 * capability row's grants, else the line into a hovered node, else the pinned
 * rule, else the clicked line.
 */
const litRules = <M>(props: DetailsPanelProps<M>): readonly Ranked[] => {
  if (props.hoverTrace !== null) return traceRules(props, props.hoverTrace);
  const line = props.lines.find(
    (candidate) => candidate.key === props.hoverLine,
  );
  if (line !== undefined) return edgeRules(props, line.edges);
  if (props.hoverGrants !== null) return grantRules(props, props.hoverGrants);
  const node = props.hoverNode;
  if (node !== null && node !== props.focus) {
    const path = props.lines.filter(
      (candidate) =>
        (candidate.a === node || candidate.b === node) &&
        props.lit?.lines.get(candidate.key) === "src",
    );
    return edgeRules(
      props,
      path.flatMap((candidate) => candidate.edges),
    );
  }
  if (props.pinned !== null) return traceRules(props, props.pinned);
  const selected = props.lines.find(
    (candidate) => candidate.key === props.selectedLine,
  );
  return selected === undefined ? [] : edgeRules(props, selected.edges);
};

/** The line to bring into view, or null to stay put. */
const ScrollArgs = { line: Schema.NullOr(Schema.Number) };

/** Scrolls the policy block so `line` sits near its top, eased unless reduced motion. */
const scrollToLine = (node: HTMLElement, line: number | null) => {
  if (line === null) return;
  const row = node.querySelector(`[data-n="${line}"]`);
  if (!(row instanceof HTMLElement)) return;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  // A quarter down, so the comments above the rule stay in view too.
  node.scrollTo({
    top: row.offsetTop - node.clientHeight / 4,
    behavior: reduce ? "auto" : "smooth",
  });
};

/** Follows the lit rule: each new target line scrolls into view once committed. */
const ScrollToLine = Mount.make(
  "ScrollToLine",
  { args: ScrollArgs },
  (node: HTMLElement, _args, changes) =>
    Stream.runForEach(changes, ({ line }) =>
      Effect.sync(() => scrollToLine(node, line)),
    ).pipe(Effect.as(Component.noop)),
);

/**
 * The policy file as written, numbered and coloured by token, in its own
 * scrolling block that fills the column below the tabs. The
 * rules behind what is hovered, traced or pinned are highlighted, and the
 * broadest scrolls into view.
 */
export const PolicySource = <M>(h: Html.H<M>, props: DetailsPanelProps<M>) => {
  const text = props.graph.policyText;
  if (text === undefined)
    return SidebarEmpty(h, { message: "The snapshot has no policy text." });
  const rules = litRules(props);
  const shown = props.lines.find(
    (line) => line.key === (props.hoverLine ?? props.selectedLine),
  );
  const byHand =
    rules.length === 0 &&
    shown !== undefined &&
    shown.edges.some((edge) => edge.kind === "hosts");
  const ranges = rules.flatMap((rule) => rangeOf(rule.source) ?? []);
  const target = rules[0] === undefined ? undefined : rangeOf(rules[0].source);
  const lit = (n: number) =>
    ranges.some((range) => n >= range.start && n <= range.end);
  return h.div
    .class("policy-source")
    .attr("role", "region")
    .attr("aria-label", "Policy file")
    .attr("tabindex", "0")
    .onMount(ScrollToLine({ line: target?.start ?? null }))
    .children(
      byHand
        ? h.p
            .key("note")
            .class("policy-source-note")
            .attr("role", "status")
            .children("Approved in the admin console; not in the policy.")
        : null,
      ...tokenLines(text).map((tokens, i) =>
        h.div
          .key(String(i + 1))
          .class("policy-source-line")
          .attr("data-n", String(i + 1))
          .attr("data-lit", lit(i + 1) ? "true" : undefined)
          .children(
            h.span
              .class("policy-source-code")
              .children(
                tokens.length === 0
                  ? " "
                  : tokens.map((token) =>
                      token.kind === "plain"
                        ? token.text
                        : h.span.class(`hj-${token.kind}`).children(token.text),
                    ),
              ),
          ),
      ),
    );
};
