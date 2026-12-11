import { describe, expect, test } from "bun:test";
import { buildGraph } from "../src/graph.ts";
import { device, service, snapshot } from "./fixtures/tailnet.ts";

const mac = device("mac", { ips: ["100.64.0.1", "fd7a::1"], os: "macOS" });
const web = device("web", { ips: ["100.64.0.3"], tags: ["tag:web"] });
const db = device("db", {
  ips: ["100.64.0.4"],
  tags: ["tag:db"],
  online: false,
  lastSeen: "2026-12-01T00:00:00Z",
});
const storage = service("svc:storage", {
  ips: ["100.100.0.1", "fd7a::1"],
  hosts: ["web"],
  ports: ["tcp:443"],
});

const graph = buildGraph(
  snapshot(
    {
      grants: [
        { src: ["autogroup:admin"], dst: ["*"], ip: ["*"] },
        { src: ["tag:web"], dst: ["tag:db"], ip: ["tcp:5432"] },
        { src: ["tag:web"], dst: ["tag:db"], ip: ["443", "tcp:22"] },
        { src: ["tag:web"], dst: ["svc:storage"], ip: ["tcp:443"] },
        { src: ["autogroup:admin"], dst: ["autogroup:internet"], ip: ["*"] },
      ],
      ssh: [
        {
          action: "check",
          src: ["autogroup:admin"],
          dst: ["tag:db"],
          users: ["root", "admin"],
        },
      ],
    },
    [mac, web, db],
    [storage],
  ),
);
const edge = (from: string, to: string, kind?: string) =>
  graph.edges.find(
    (e) => e.from === from && e.to === to && (!kind || e.kind === kind),
  );

describe("buildGraph", () => {
  test("a node per device, per Service and for the Internet", () => {
    expect(graph.nodes.map((node) => [node.id, node.family])).toEqual([
      ["db", "tagged"],
      ["mac", "admin"],
      ["web", "tagged"],
      ["svc:storage", "service"],
      ["autogroup:internet", "other"],
    ]);
    const node = graph.nodes.find((n) => n.id === "db");
    expect(node?.status).toBe("offline");
    expect(node?.lastSeen).toBe("2026-12-01T00:00:00Z");
    expect(graph.nodes.find((n) => n.id === "mac")?.address).toBe("100.64.0.1");
  });

  test("machines and Services expose hostnames, addresses and Service endpoints", () => {
    const machine = graph.nodes.find((node) => node.id === "web");
    expect(machine?.fields).toContainEqual({ name: "Hostname", value: "web" });
    expect(machine?.fields).toContainEqual({
      name: "MagicDNS",
      value: "web.example.test",
    });
    expect(machine?.fields).toContainEqual({
      name: "Tailnet IPs",
      value: "100.64.0.3",
    });
    expect(
      graph.nodes.find((node) => node.id === "mac")?.fields,
    ).toContainEqual({
      name: "Tailnet IPs",
      value: "100.64.0.1, fd7a::1",
    });

    const serviceNode = graph.nodes.find((node) => node.id === "svc:storage");
    expect(serviceNode?.fields).toContainEqual({
      name: "Hostname",
      value: "storage.example.test",
    });
    expect(serviceNode?.fields).toContainEqual({
      name: "MagicDNS",
      value: "storage.example.test",
    });
    expect(serviceNode?.fields).toContainEqual({
      name: "Tailnet IPs",
      value: "100.100.0.1, fd7a::1",
    });
    expect(serviceNode?.fields).toContainEqual({
      name: "Service endpoint",
      value: "storage.example.test:443",
    });
    expect(serviceNode?.fields).toContainEqual({
      name: "Service ports",
      value: "tcp:443",
    });
  });

  test("grants between a pair merge into one edge, ports sorted", () => {
    const merged = edge("web", "db");
    expect(merged?.kind).toBe("ports");
    expect(merged?.ports).toEqual(["tcp:22", "443", "tcp:5432"]);
    expect(merged?.label).toBe("tcp:22, 443, tcp:5432");
    expect(merged?.reasons.map((r) => r.rule)).toEqual([1, 2]);
  });

  test("all ports, Services, the Internet and hosting have their own kinds", () => {
    expect(edge("mac", "web")?.kind).toBe("all");
    expect(edge("mac", "web")?.label).toBe("all ports");
    expect(edge("web", "svc:storage")?.kind).toBe("service");
    expect(edge("mac", "autogroup:internet")?.label).toBe("exit node");
    expect(edge("svc:storage", "web")?.kind).toBe("hosts");
  });

  test("a Service with several hosts has a hosting edge to each", () => {
    const g = buildGraph(
      snapshot(
        {},
        [device("a"), device("b"), device("c")],
        [service("svc:x", { hosts: ["a", "b", "gone"] })],
      ),
    );
    expect(g.edges.filter((e) => e.kind === "hosts").map((e) => e.to)).toEqual([
      "a",
      "b",
    ]);
  });

  test("SSH rules become their own edge, check mode marked", () => {
    const ssh = edge("mac", "db", "ssh");
    expect(ssh?.label).toBe("ssh admin, root (check)");
    expect(ssh?.reasons).toEqual([
      {
        via: "ssh",
        rule: 0,
        src: "autogroup:admin",
        srcKind: "autogroup",
        srcWhy: "owned by admin@example.test, a tailnet admin",
        dst: "tag:db",
        dstKind: "tag",
        dstWhy: "carries tag:db",
        ports: [],
        broadest: true,
      },
    ]);
  });

  test("each reason carries its derivation chain, broadest first", () => {
    const [only] = edge("mac", "web")?.reasons ?? [];
    expect(only).toMatchObject({
      rule: 0,
      srcKind: "autogroup",
      dstKind: "wildcard",
      dstWhy: "* names every device",
      ports: ["*"],
      broadest: true,
    });
    const merged = edge("web", "db")?.reasons ?? [];
    expect(merged.map((r) => [r.rule, r.broadest, r.coveredBy])).toEqual([
      [1, true, undefined],
      [2, false, undefined],
    ]);
    expect(merged[1]?.ports).toEqual(["tcp:22", "443"]);
  });

  test("rules are listed as written for the details card", () => {
    expect(graph.rules[1]).toEqual({
      via: "grant",
      index: 1,
      src: ["tag:web"],
      dst: ["tag:db"],
      ip: ["tcp:5432"],
      text: JSON.stringify(
        { src: ["tag:web"], dst: ["tag:db"], ip: ["tcp:5432"] },
        null,
        2,
      ),
      reach: 1,
      sources: 1,
      targets: 1,
    });
    expect(graph.rules[0]).toMatchObject({ reach: 4, sources: 1, targets: 4 });
    expect(graph.rules.at(-1)?.via).toBe("ssh");
    expect(graph.issues).toEqual([]);
  });

  test("rules keep their source text when the snapshot recorded it", () => {
    const policyText = [
      "{",
      '  "grants": [',
      "    // Web talks to its database.",
      '    {"src": ["tag:web"], "dst": ["tag:db"], "ip": ["tcp:5432"]},',
      "  ],",
      "}",
    ].join("\n");
    const withText = buildGraph({
      ...snapshot(
        { grants: [{ src: ["tag:web"], dst: ["tag:db"], ip: ["tcp:5432"] }] },
        [web, db],
      ),
      policyText,
    });
    expect(withText.rules[0]).toMatchObject({
      line: 4,
      text: '// Web talks to its database.\n{"src": ["tag:web"], "dst": ["tag:db"], "ip": ["tcp:5432"]}',
    });
  });
});

describe("buildGraph: hosting and exit-node entries", () => {
  const policyText = [
    "{",
    '  "tagOwners": {',
    '    "tag:web": ["autogroup:admin"],',
    "  },",
    '  "autoApprovers": {',
    '    "services": { "svc:approved": ["tag:web"] },',
    '    "exitNode": ["tag:web"],',
    "  },",
    "}",
  ].join("\n");
  const graph = buildGraph({
    ...snapshot(
      {
        tagOwners: { "tag:web": ["autogroup:admin"] },
        autoApprovers: {
          services: { "svc:approved": ["tag:web"] },
          exitNode: ["tag:web"],
        },
        grants: [
          { src: ["autogroup:admin"], dst: ["autogroup:internet"], ip: ["*"] },
        ],
      },
      [mac, web],
      [
        service("svc:approved", { hosts: ["web"] }),
        service("svc:manual", { hosts: ["web"] }),
      ],
    ),
    policyText,
  });
  const entriesOf = (from: string, to: string) =>
    graph.edges.find((e) => e.from === from && e.to === to)?.entries;

  test("a hosting line names its autoApprovers entry, else nothing", () => {
    expect(entriesOf("svc:approved", "web")).toEqual([
      { section: "autoApprovers.services", key: "svc:approved" },
    ]);
    expect(entriesOf("svc:manual", "web")).toEqual([]);
  });

  test("an exit-node line names autoApprovers.exitNode", () => {
    expect(entriesOf("mac", "autogroup:internet")).toEqual([
      { section: "autoApprovers.exitNode", key: "exitNode" },
    ]);
  });

  test("the entries as written", () => {
    expect(graph.entries).toEqual([
      {
        section: "tagOwners",
        key: "tag:web",
        line: 3,
        text: '"tag:web": ["autogroup:admin"]',
      },
      {
        section: "autoApprovers.services",
        key: "svc:approved",
        line: 6,
        text: '"svc:approved": ["tag:web"]',
      },
      {
        section: "autoApprovers.exitNode",
        key: "exitNode",
        line: 7,
        text: '"exitNode": ["tag:web"]',
      },
    ]);
  });
});

describe("buildGraph: Funnel", () => {
  const policyText = [
    "{",
    '  "nodeAttrs": [',
    "    // Funnel for web.",
    '    { "target": ["tag:web"], "attr": ["funnel"] },',
    "  ],",
    "}",
  ].join("\n");
  const graph = buildGraph({
    ...snapshot({ nodeAttrs: [{ target: ["tag:web"], attr: ["funnel"] }] }, [
      mac,
      web,
    ]),
    policyText,
  });

  test("an Internet line to each device that may publish, on Funnel's ports", () => {
    const funnel = graph.edges.filter((edge) => edge.kind === "funnel");
    expect(
      funnel.map(({ from, to, label, ports }) => ({ from, to, label, ports })),
    ).toEqual([
      {
        from: "autogroup:internet",
        to: "web",
        label: "funnel 443, 8443, 10000",
        ports: ["tcp:443", "tcp:8443", "tcp:10000"],
      },
    ]);
    expect(funnel[0]?.funnel).toEqual({
      rule: 0,
      target: "tag:web",
      why: "carries tag:web",
    });
    expect(funnel[0]?.reasons).toEqual([]);
  });

  test("the nodeAttrs entry as written", () => {
    expect(graph.nodeAttrs).toEqual([
      {
        index: 0,
        target: ["tag:web"],
        attr: ["funnel"],
        line: 4,
        text: '// Funnel for web.\n{ "target": ["tag:web"], "attr": ["funnel"] },'.replace(
          /,$/,
          "",
        ),
      },
    ]);
  });
});

describe("buildGraph: app capability grants", () => {
  const idp = device("idp", { ips: ["100.64.0.9"], tags: ["tag:idp"] });
  const capped = buildGraph(
    snapshot(
      {
        grants: [
          {
            src: ["autogroup:admin"],
            dst: ["tag:idp"],
            app: { "example.com/cap/idp": [{ admin: true }] },
          },
          {
            src: ["tag:web"],
            dst: ["tag:idp"],
            ip: ["tcp:443"],
            app: { "example.com/cap/idp": [{}] },
          },
        ],
      },
      [mac, web, idp],
    ),
  );

  test("carries each capability, with its grant, selectors and values", () => {
    expect(capped.capabilities).toEqual([
      {
        from: "mac",
        to: "idp",
        rule: 0,
        src: "autogroup:admin",
        dst: "tag:idp",
        name: "example.com/cap/idp",
        values: [{ admin: true }],
      },
      {
        from: "web",
        to: "idp",
        rule: 1,
        src: "tag:web",
        dst: "tag:idp",
        name: "example.com/cap/idp",
        values: [{}],
      },
    ]);
  });

  test("draws no line and counts toward no reach; ip keeps its edge", () => {
    expect(capped.edges.map((e) => [e.from, e.to, e.kind])).toEqual([
      ["web", "idp", "ports"],
    ]);
    const [appOnly, both] = capped.rules;
    expect(appOnly).toMatchObject({ app: ["example.com/cap/idp"], reach: 0 });
    expect(appOnly?.ip).toBeUndefined();
    expect(both).toMatchObject({
      app: ["example.com/cap/idp"],
      ip: ["tcp:443"],
      reach: 1,
    });
  });
});

describe("buildGraph: issues", () => {
  const policyText = [
    "{",
    '  "grants": [',
    '    {"src": ["*"], "dst": ["tag:idp"], "app": {"example.com/cap/x": [{}]}},',
    '    {"src": ["autogroup:shared"], "dst": ["tag:db"], "ip": ["tcp:5432"]},',
    "  ],",
    "}",
  ].join("\n");
  const graph = buildGraph({
    ...snapshot(
      {
        grants: [
          {
            src: ["*"],
            dst: ["tag:idp"],
            app: { "example.com/cap/x": [{}] },
          },
          { src: ["autogroup:shared"], dst: ["tag:db"], ip: ["tcp:5432"] },
        ],
        acls: [{}],
      },
      [web, db],
    ),
    policyText,
  });

  test("each issue has its severity, text and rule lines, warnings first", () => {
    expect(graph.issues).toEqual([
      {
        kind: "unknown-selector",
        severity: "warn",
        title: 'Unknown selector "autogroup:shared"',
        detail:
          "It matches nothing: a typo or a selector the explorer does not read.",
        rules: [{ via: "grant", index: 1, line: 4 }],
      },
      {
        kind: "legacy-acls",
        severity: "warn",
        title: "Legacy acls are not evaluated",
        detail:
          "Only grants and SSH rules are read, so reach may be understated.",
        rules: [],
      },
    ]);
  });

  test("a rule without a recorded line is referenced without one", () => {
    const bare = buildGraph(
      snapshot({ grants: [{ src: ["*"], dst: ["*"], ip: ["http"] }] }, [web]),
    );
    expect(bare.issues).toEqual([
      expect.objectContaining({
        kind: "bad-port-spec",
        severity: "warn",
        title: 'Port spec "http" does not parse',
        rules: [{ via: "grant", index: 0 }],
      }),
    ]);
  });

  test("via and srcPosture are warnings", () => {
    const issues = buildGraph(
      snapshot(
        {
          grants: [
            {
              src: ["*"],
              dst: ["*"],
              ip: ["*"],
              via: ["tag:exit"],
              srcPosture: ["posture:latest"],
            },
          ],
        },
        [web],
      ),
    ).issues;
    expect(issues.map((issue) => [issue.kind, issue.severity])).toEqual([
      ["via-not-evaluated", "warn"],
      ["posture-not-evaluated", "warn"],
    ]);
  });
});
