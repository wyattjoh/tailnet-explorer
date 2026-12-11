import { describe, expect, test } from "bun:test";
import { fitBadges, portSpecs } from "../src/ui/focus/ports.ts";
import { toggleSection } from "../src/ui/focus/sections.ts";
import { capabilityRows } from "../src/ui/focus/capabilities.ts";
import { indexGraph } from "../src/ui/focus/layout.ts";
import { peersOf } from "../src/ui/focus/PeerRows.ts";
import type { DetailsPanelProps } from "../src/ui/focus/DetailsPanelProps.ts";
import type { GraphData } from "../src/ui/graph-schema.ts";

describe("portSpecs", () => {
  test("splits a ports label into one entry per spec", () => {
    expect(portSpecs(["443, tcp:22"])).toEqual(["443", "tcp:22"]);
  });

  test("keeps an SSH or Funnel label whole and drops repeats", () => {
    expect(
      portSpecs(["all ports", "ssh autogroup:nonroot, root", "all ports"]),
    ).toEqual(["all ports", "ssh autogroup:nonroot, root"]);
    expect(portSpecs(["funnel 443, 8443"])).toEqual(["funnel 443, 8443"]);
  });
});

describe("fitBadges", () => {
  test("shows every spec that fits the budget", () => {
    expect(fitBadges(["443", "22"], 24)).toEqual({
      shown: ["443", "22"],
      more: 0,
    });
  });

  test("leaves the rest as a count, and always shows the first", () => {
    expect(fitBadges(["all ports", "ssh autogroup:nonroot"], 24)).toEqual({
      shown: ["all ports"],
      more: 1,
    });
    expect(
      fitBadges(["a very long spec indeed, longer than any budget"], 5),
    ).toEqual({
      shown: ["a very long spec indeed, longer than any budget"],
      more: 0,
    });
  });
});

describe("toggleSection", () => {
  test("folds an open section and unfolds a folded one", () => {
    expect(toggleSection([], "outbound")).toEqual(["outbound"]);
    expect(toggleSection(["outbound", "inbound"], "outbound")).toEqual([
      "inbound",
    ]);
  });
});

describe("service host peers", () => {
  const node = (
    id: string,
    kind: "device" | "service",
    status: "online" | "offline" | "service",
  ): GraphData["nodes"][number] => ({
    id,
    name: id,
    kind,
    family: kind === "service" ? "service" : "tagged",
    type: kind === "service" ? "Service" : "linux",
    status,
    tags: [],
    fields: [],
  });
  const graph: GraphData = {
    tailnet: "example.example.test",
    takenAt: "2026-12-07T00:00:00Z",
    people: [],
    issues: [],
    nodes: [
      node("svc:app", "service", "service"),
      node("online", "device", "online"),
      node("offline", "device", "offline"),
    ],
    edges: [
      {
        from: "svc:app",
        to: "online",
        kind: "hosts",
        label: "hosts",
        ports: [],
        reasons: [],
      },
      {
        from: "svc:app",
        to: "offline",
        kind: "hosts",
        label: "hosts",
        ports: [],
        reasons: [],
      },
      {
        from: "svc:app",
        to: "online",
        kind: "ports",
        label: "tcp:443",
        ports: ["tcp:443"],
        reasons: [],
      },
    ],
    rules: [],
    nodeAttrs: [],
    capabilities: [],
    entries: [],
  };
  const props = {
    focus: "svc:app",
    index: indexGraph(graph),
  } as DetailsPanelProps<never>;

  test("lists associated hosts with online status separately from peers", () => {
    const hosts = peersOf(props, true, "hosts");
    expect(hosts.map(({ node }) => [node.name, node.status])).toEqual([
      ["offline", "offline"],
      ["online", "online"],
    ]);
    expect(hosts.filter(({ node }) => node.status === "online")).toHaveLength(
      1,
    );
    expect(
      peersOf(props, true, "non-hosts").map(({ node }) => node.name),
    ).toEqual(["online"]);
  });
});

describe("capabilityRows", () => {
  type N = GraphData["nodes"][number];
  const node = (id: string): N => ({
    id,
    name: id,
    kind: "device",
    family: "tagged",
    type: "linux",
    status: "online",
    tags: [],
    fields: [],
  });
  const cap = (
    from: string,
    to: string,
    rule: number,
    name: string,
    values: unknown[],
  ): GraphData["capabilities"][number] => ({
    from,
    to,
    rule,
    src: "*",
    dst: "*",
    name,
    values,
  });
  const graph = {
    capabilities: [
      cap("b", "idp", 1, "example.com/cap/idp", [{ claims: true }]),
      cap("a", "idp", 0, "example.com/cap/idp", [{ admin: true }]),
      cap("a", "idp", 1, "example.com/cap/idp", [{ claims: true }]),
      cap("idp", "c", 2, "example.com/cap/push", []),
      cap("a", "c", 3, "example.com/cap/x", [{}]),
    ],
  } as unknown as GraphData;
  const nodes = new Map(["a", "b", "c", "idp"].map((id) => [id, node(id)]));

  test("held on others first, then held on the focus, merged per peer", () => {
    const rows = capabilityRows(graph, nodes, "idp");
    expect(
      rows.map(({ key, out, names, grants }) => [key, out, names, grants]),
    ).toEqual([
      ["out:c", true, ["example.com/cap/push"], [2]],
      ["in:a", false, ["example.com/cap/idp"], [0, 1]],
      ["in:b", false, ["example.com/cap/idp"], [1]],
    ]);
    expect(rows[1]?.values).toEqual([
      'example.com/cap/idp: {"admin":true}',
      'example.com/cap/idp: {"claims":true}',
    ]);
  });

  test("leaves out peers missing from the nodes", () => {
    const kept = new Map([...nodes].filter(([id]) => id !== "b"));
    expect(capabilityRows(graph, kept, "idp").map((row) => row.key)).toEqual([
      "out:c",
      "in:a",
    ]);
  });
});
