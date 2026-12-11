import { describe, expect, test } from "bun:test";
import type { GraphData, GraphIssue } from "../src/ui/graph-schema.ts";
import {
  affectedNodes,
  headlineOf,
  pillItems,
  ruleId,
  worstOf,
} from "../src/ui/issues.ts";

const node = (
  id: string,
  over: Partial<GraphData["nodes"][number]> = {},
): GraphData["nodes"][number] => ({
  id,
  name: id,
  kind: "device",
  family: "tagged",
  type: "linux",
  status: "online",
  tags: [],
  fields: [],
  ...over,
});

const reason = (rule: number, via: "grant" | "ssh" = "grant") => ({
  via,
  rule,
  src: "*",
  srcKind: "all",
  srcWhy: "",
  dst: "*",
  dstKind: "all",
  dstWhy: "",
  ports: [],
  broadest: true,
});

const rule = (
  index: number,
  dst: string[],
  via: "grant" | "ssh" = "grant",
): GraphData["rules"][number] => ({
  via,
  index,
  src: ["*"],
  dst,
  text: "",
  reach: 0,
  sources: 0,
  targets: 0,
});

const issue = (
  severity: "info" | "warn",
  rules: GraphIssue["rules"] = [],
): GraphIssue => ({
  kind: severity === "warn" ? "unknown-selector" : "via-not-evaluated",
  severity,
  title: `${severity} issue`,
  detail: "What it means.",
  rules,
});

const graph = {
  tailnet: "t",
  takenAt: "2026-01-01T00:00:00Z",
  people: [],
  nodes: [
    node("a"),
    node("b"),
    node("idp", { tags: ["tag:idp"] }),
    node("svc:x", { kind: "service", name: "svc:x" }),
    node("autogroup:internet", { kind: "internet" }),
  ],
  edges: [
    {
      from: "a",
      to: "b",
      kind: "all",
      label: "*",
      ports: [],
      reasons: [reason(0)],
    },
    {
      from: "a",
      to: "autogroup:internet",
      kind: "internet",
      label: "",
      ports: [],
      reasons: [reason(1)],
    },
    {
      from: "b",
      to: "a",
      kind: "ssh",
      label: "",
      ports: [],
      reasons: [reason(0, "ssh")],
    },
  ],
  rules: [
    rule(0, ["b"]),
    rule(1, ["autogroup:internet"]),
    rule(2, ["tag:idp", "svc:x"]),
    rule(0, ["a"], "ssh"),
  ],
  nodeAttrs: [],
  capabilities: [],
  entries: [],
  issues: [],
} as unknown as GraphData;

describe("affectedNodes", () => {
  test("the ends of the edges an issue's rules draw, then the nodes they name", () => {
    expect(
      affectedNodes(graph, issue("warn", [{ via: "grant", index: 0 }])),
    ).toEqual(["a", "b"]);
  });

  test("a rule with no edges touches the nodes its destinations name by tag, id or name", () => {
    expect(
      affectedNodes(graph, issue("info", [{ via: "grant", index: 2 }])),
    ).toEqual(["idp", "svc:x"]);
  });

  test("the Internet is left out", () => {
    expect(
      affectedNodes(graph, issue("warn", [{ via: "grant", index: 1 }])),
    ).toEqual(["a"]);
  });

  test("an SSH rule matches its own edges, not a grant with its index", () => {
    expect(
      affectedNodes(graph, issue("warn", [{ via: "ssh", index: 0 }])),
    ).toEqual(["b", "a"]);
  });

  test("an issue without rules touches nothing", () => {
    expect(affectedNodes(graph, issue("warn"))).toEqual([]);
  });
});

describe("issue labels", () => {
  test("the headline counts warnings, then notes", () => {
    expect(headlineOf([issue("warn"), issue("warn"), issue("info")])).toBe(
      "2 policy warnings, 1 note",
    );
    expect(headlineOf([issue("warn")])).toBe("1 policy warning");
    expect(headlineOf([issue("info"), issue("info")])).toBe("2 policy notes");
  });

  test("the worst severity is warn when any issue warns", () => {
    expect(worstOf([issue("info"), issue("warn")])).toBe("warn");
    expect(worstOf([issue("info")])).toBe("info");
  });

  test("rules read G and S, numbered from 1", () => {
    expect(ruleId({ via: "grant", index: 16 })).toBe("G17");
    expect(ruleId({ via: "ssh", index: 0 })).toBe("S1");
  });

  test("rows carry the issue's text, its rule ids and the action", () => {
    const items = pillItems<string>(
      [
        issue("info", [
          { via: "grant", index: 16, line: 3 },
          { via: "grant", index: 17 },
        ]),
      ],
      () => ({ href: "/x" }),
    );
    expect(items).toEqual([
      {
        key: "via-not-evaluated:info issue",
        severity: "info",
        title: "info issue",
        detail: "What it means.",
        rules: "G17, G18",
        href: "/x",
      },
    ]);
  });
});
