import { describe, expect, test } from "bun:test";
import { buildGraph } from "../src/graph.ts";
import {
  filtersFromSearch,
  matches,
  nextSearch,
  visibleRows,
  buildRows,
  pageTitle,
  rulePatch,
  tabPatch,
  viewPatch,
  type Row,
} from "../src/ui/directory/model.ts";
import {
  countIn,
  prChanges,
  prMembers,
  viewMembers,
} from "../src/ui/previews/changes/rail.ts";
import { diffGraphs } from "../src/ui/previews/changes/diff.ts";
import { device, snapshot } from "./fixtures/tailnet.ts";

const DEVICES = ["a", "b", "c", "d", "e", "f"].map((name) =>
  device(name, { tags: [`tag:${name}`] }),
);

const graphOf = (grants: object[]) =>
  buildGraph(snapshot({ tagOwners: {}, grants } as never, DEVICES));

// live: a->f, a->b(22), b->c, d->e(22); preview: c->a in place of b->c (G3
// removed and added), d->e on 443 (G4 changed).
const live = graphOf([
  { src: ["tag:a"], dst: ["tag:f"], ip: ["*"] },
  { src: ["tag:a"], dst: ["tag:b"], ip: ["tcp:22"] },
  { src: ["tag:b"], dst: ["tag:c"], ip: ["*"] },
  { src: ["tag:d"], dst: ["tag:e"], ip: ["tcp:22"] },
]);
const next = graphOf([
  { src: ["tag:a"], dst: ["tag:f"], ip: ["*"] },
  { src: ["tag:a"], dst: ["tag:b"], ip: ["tcp:22"] },
  { src: ["tag:c"], dst: ["tag:a"], ip: ["*"] },
  { src: ["tag:d"], dst: ["tag:e"], ip: ["tcp:443"] },
]);
const preview = { ...next, diff: diffGraphs(live, next) };
const idOf = (name: string) =>
  live.nodes.find((node) => node.name === name)?.id ?? name;
const ids = (names: string[]) => names.map(idOf).toSorted();
const sorted = (set: ReadonlySet<string> | undefined) =>
  [...(set ?? [])].toSorted();

describe("prChanges", () => {
  const changes = prChanges(preview, live);

  test("names the devices with gained, lost and port-changed pairs", () => {
    expect(sorted(changes?.gained)).toEqual(ids(["a", "c"]));
    expect(sorted(changes?.lost)).toEqual(ids(["b", "c"]));
    expect(sorted(changes?.ports)).toEqual(ids(["d", "e"]));
  });

  test("lists each changed rule with its selectors and the devices it moves", () => {
    expect(
      changes?.rules.map((rule) => [rule.key, rule.label, sorted(rule.ids)]),
    ).toEqual([
      ["added:G3", "tag:c → tag:a", ids(["a", "c"])],
      ["removed:G3", "tag:b → tag:c", ids(["b", "c"])],
      ["changed:G4", "tag:d → tag:e", ids(["d", "e"])],
    ]);
  });

  test("a removed rule needs the live graph for its devices", () => {
    const alone = prChanges({ ...preview }, undefined);
    const removed = alone?.rules.find((rule) => rule.change === "removed");
    expect(removed?.label).toBe("");
    expect(removed?.ids.size).toBe(0);
  });

  test("is undefined without a diff, and cached per graph pair", () => {
    expect(prChanges(live, live)).toBeUndefined();
    expect(prChanges(preview, live)).toBe(changes);
  });

  test("prMembers picks a view's devices; an unknown rule shows none", () => {
    expect(prMembers(changes, "pr-lost", "")).toBe(changes?.lost);
    expect(sorted(prMembers(changes, "pr-rule", "changed:G4"))).toEqual(
      ids(["d", "e"]),
    );
    expect(prMembers(changes, "pr-rule", "added:G9")?.size).toBe(0);
    expect(prMembers(undefined, "pr-gained", "")).toBeUndefined();
  });

  test("countIn counts the listed ids", () => {
    expect(countIn(new Set(["x", "y"]), ["y", "z"])).toBe(1);
  });
});

describe("PR rail views in the directory's filters", () => {
  const filters = filtersFromSearch({ view: "pr-gained" });

  const row = (id: string) =>
    ({ views: [], node: { id }, search: id }) as unknown as Row;

  test("a PR view keeps its members, and narrows nothing while they are unknown", () => {
    expect(matches(row("a"), filters, new Set(["a"]))).toBe(true);
    expect(matches(row("b"), filters, new Set(["a"]))).toBe(false);
    expect(matches(row("b"), filters)).toBe(true);
  });

  test("viewMembers reads only PR views", () => {
    const changes = prChanges(preview, live);
    expect(viewMembers(changes, filters)).toBe(changes?.gained);
    expect(viewMembers(changes, { view: "exit", rule: "" })).toBeUndefined();
    expect(viewMembers(undefined, filters)).toBeUndefined();
  });

  test("the visible rows (the title's count) follow a PR view", () => {
    const changes = prChanges(preview, live);
    const rows = buildRows(preview);
    const all = [...rows.devices, ...rows.services];
    const visible = visibleRows(all, filters, viewMembers(changes, filters));
    expect(visible.map((r) => r.node.id).toSorted()).toEqual(
      [...(changes?.gained ?? [])].toSorted(),
    );
    expect(visible.length).toBeLessThan(all.length);
  });

  test("a rule item replaces the filters and clears itself when lit", () => {
    expect(rulePatch(filtersFromSearch({ q: "x" }), "added:G3")).toMatchObject({
      q: undefined,
      view: "pr-rule",
      rule: "added:G3",
    });
    expect(
      rulePatch(
        filtersFromSearch({ view: "pr-rule", rule: "added:G3" }),
        "added:G3",
      ),
    ).toEqual({ view: undefined, rule: undefined });
  });

  test("a lit view clears the rule with it", () => {
    expect(viewPatch(filters, "pr-gained")).toEqual({
      view: undefined,
      rule: undefined,
    });
  });

  test("the rule key survives the search and Services drops it", () => {
    expect(nextSearch({ view: "pr-rule", rule: "removed:G3" }, {})).toEqual({
      view: "pr-rule",
      rule: "removed:G3",
    });
    expect(tabPatch("services")).toMatchObject({
      view: undefined,
      rule: undefined,
    });
  });

  test("the title names the view, or the rule's id", () => {
    expect(pageTitle(filters).label).toBe("Gained access");
    expect(
      pageTitle(filtersFromSearch({ view: "pr-rule", rule: "changed:G4" }))
        .label,
    ).toBe("Rule G4");
  });
});
