import { describe, expect, test } from "bun:test";
import {
  allows,
  evaluate,
  funnelAllowed,
  hostingEntries,
  INTERNET,
} from "../src/grants.ts";
import { Schema } from "effect";
import { Policy, PolicyFromHujson, type PolicyInput } from "../src/policy.ts";
import type { Device, Service } from "../src/snapshot.ts";
import { device, service, snapshot } from "./fixtures/tailnet.ts";

const reach = (
  policy: PolicyInput,
  devices: Device[],
  services: Service[] = [],
) => {
  const { accesses, unsupported } = evaluate(
    snapshot(policy, devices, services),
  );
  return {
    unsupported,
    can: (from: string, to: string, port: number, proto = "tcp") =>
      allows(accesses, from, to, proto, port),
    ssh: accesses.filter((access) => access.via === "ssh"),
  };
};

const mac = device("mac", { ips: ["100.64.0.1"] });
const phone = device("phone", {
  ips: ["100.64.0.2"],
  owner: "bob@example.com",
});
const server = device("server", { ips: ["100.64.0.3"], tags: ["tag:web"] });
const db = device("db", { ips: ["100.64.0.4"], tags: ["tag:db"] });

describe("funnelAllowed", () => {
  test("names each device a nodeAttrs funnel entry targets, by its selector", () => {
    const policy: PolicyInput = {
      nodeAttrs: [
        { target: ["*"], attr: ["mullvad"] },
        { target: ["tag:web", "autogroup:admin"], attr: ["funnel"] },
      ],
    };
    expect(funnelAllowed(snapshot(policy, [mac, phone, server, db]))).toEqual([
      { device: "mac", rule: 1, target: "autogroup:admin" },
      { device: "server", rule: 1, target: "tag:web" },
    ]);
  });

  test("no nodeAttrs, no Funnel", () => {
    expect(funnelAllowed(snapshot({}, [mac, server]))).toEqual([]);
  });
});

describe("hostingEntries", () => {
  const policy: PolicyInput = {
    tagOwners: { "tag:web": ["autogroup:admin"], "tag:apps": ["tag:web"] },
    autoApprovers: {
      services: {
        "svc:storage": ["tag:web"],
        "tag:apps": ["tag:web", "tag:db"],
        "svc:draw-*": ["tag:web"],
        "svc:other": ["tag:web"],
      },
    },
  };
  const entries = hostingEntries(snapshot(policy, [server, db]));

  test("the autoApprovers.services keys naming the Service whose approvers name the host", () => {
    expect(entries(service("svc:storage"), server)).toEqual([
      { section: "autoApprovers.services", key: "svc:storage" },
    ]);
    expect(entries(service("svc:app", { tags: ["tag:apps"] }), server)).toEqual(
      [{ section: "autoApprovers.services", key: "tag:apps" }],
    );
    expect(entries(service("svc:draw-two"), server)).toEqual([
      { section: "autoApprovers.services", key: "svc:draw-*" },
    ]);
  });

  test("a Service approved by hand has no entries", () => {
    expect(entries(service("svc:storage"), db)).toEqual([]);
    expect(entries(service("svc:manual"), server)).toEqual([]);
  });
});

describe("evaluate: sources", () => {
  const grant = (src: string) => ({
    grants: [{ src: [src], dst: ["tag:db"], ip: ["5432"] }],
  });

  test("autogroup:admin is untagged admin-owned devices", () => {
    const { can } = reach(grant("autogroup:admin"), [mac, phone, server, db]);
    expect(can("mac", "db", 5432)).toBe(true);
    expect(can("phone", "db", 5432)).toBe(false);
    expect(can("server", "db", 5432)).toBe(false);
  });

  test("autogroup:member is every untagged device", () => {
    const { can } = reach(grant("autogroup:member"), [mac, phone, server, db]);
    expect(can("mac", "db", 5432)).toBe(true);
    expect(can("phone", "db", 5432)).toBe(true);
    expect(can("server", "db", 5432)).toBe(false);
  });

  test("autogroup:tagged is every tagged device", () => {
    const { can } = reach(grant("autogroup:tagged"), [mac, server, db]);
    expect(can("server", "db", 5432)).toBe(true);
    expect(can("mac", "db", 5432)).toBe(false);
  });

  test("a user login matches only that user's untagged devices", () => {
    const tagged = device("ci", { tags: ["tag:ci"], owner: "bob@example.com" });
    const { can } = reach(grant("bob@example.com"), [mac, phone, tagged, db]);
    expect(can("phone", "db", 5432)).toBe(true);
    expect(can("mac", "db", 5432)).toBe(false);
    expect(can("ci", "db", 5432)).toBe(false);
  });

  test("a group matches its members' untagged devices", () => {
    const { can } = reach(
      { ...grant("group:dba"), groups: { "group:dba": ["bob@example.com"] } },
      [mac, phone, db],
    );
    expect(can("phone", "db", 5432)).toBe(true);
    expect(can("mac", "db", 5432)).toBe(false);
  });

  test("a host alias and a literal prefix match by address", () => {
    const { can } = reach(
      {
        hosts: { laptop: "100.64.0.1" },
        grants: [
          { src: ["laptop"], dst: ["tag:db"], ip: ["1"] },
          { src: ["100.64.0.2/32"], dst: ["tag:db"], ip: ["2"] },
        ],
      },
      [mac, phone, db],
    );
    expect(can("mac", "db", 1)).toBe(true);
    expect(can("mac", "db", 2)).toBe(false);
    expect(can("phone", "db", 2)).toBe(true);
  });

  test("an unknown selector matches nothing and is reported", () => {
    const { can, unsupported } = reach(grant("autogroup:shared"), [mac, db]);
    expect(can("mac", "db", 5432)).toBe(false);
    expect(unsupported).toEqual(["autogroup:shared"]);
  });
});

describe("evaluate: destinations and ports", () => {
  const storage = service("svc:storage", {
    ips: ["100.100.0.1"],
    hosts: ["server"],
  });

  test("* reaches every device and Service but not the Internet", () => {
    const policy = { grants: [{ src: ["mac"], dst: ["*"], ip: ["*"] }] };
    const { can } = reach(
      { ...policy, hosts: { mac: "100.64.0.1" } },
      [mac, server],
      [storage],
    );
    expect(can("mac", "server", 22)).toBe(true);
    expect(can("mac", "svc:storage", 443)).toBe(true);
    expect(can("mac", INTERNET, 443)).toBe(false);
  });

  test("autogroup:internet reaches only the Internet", () => {
    const { can } = reach(
      {
        grants: [
          { src: ["autogroup:admin"], dst: ["autogroup:internet"], ip: ["*"] },
        ],
      },
      [mac, server],
    );
    expect(can("mac", INTERNET, 443)).toBe(true);
    expect(can("mac", "server", 443)).toBe(false);
  });

  test("svc: names one Service", () => {
    const other = service("svc:draw");
    const { can } = reach(
      { grants: [{ src: ["tag:web"], dst: ["svc:storage"], ip: ["tcp:443"] }] },
      [server],
      [storage, other],
    );
    expect(can("server", "svc:storage", 443)).toBe(true);
    expect(can("server", "svc:draw", 443)).toBe(false);
  });

  test("a bare port admits TCP and UDP; tcp: admits only TCP", () => {
    const { can } = reach(
      {
        grants: [
          { src: ["tag:web"], dst: ["tag:db"], ip: ["443"] },
          { src: ["tag:web"], dst: ["tag:db"], ip: ["tcp:22", "udp:53-54"] },
        ],
      },
      [server, db],
    );
    expect(can("server", "db", 443, "udp")).toBe(true);
    expect(can("server", "db", 22, "tcp")).toBe(true);
    expect(can("server", "db", 22, "udp")).toBe(false);
    expect(can("server", "db", 54, "udp")).toBe(true);
    expect(can("server", "db", 55, "udp")).toBe(false);
  });

  test("SSH rules reach devices, including autogroup:self", () => {
    const own = device("own", { ips: ["100.64.0.9"] });
    const { ssh } = reach(
      {
        ssh: [
          {
            action: "accept",
            src: ["autogroup:admin"],
            dst: ["autogroup:self"],
            users: ["autogroup:nonroot"],
          },
          {
            action: "check",
            src: ["autogroup:admin"],
            dst: ["autogroup:tagged"],
            users: ["root"],
          },
        ],
      },
      [mac, own, phone, server],
    );
    const pairs = ssh.map((access) => `${access.from}>${access.to}`).sort();
    expect(pairs).toEqual([
      "mac>mac",
      "mac>own",
      "mac>server",
      "own>mac",
      "own>own",
      "own>server",
    ]);
  });
});

/**
 * The example policy's `tests`, run against a synthetic tailnet: one device
 * per host alias, one device per tag
 * identity carrying only that tag, one untagged device per user, and one
 * Service per `svc:` name. Tag-source tests exercise the tag identity, as
 * Tailscale's own tests do.
 */
describe("configured policy tests", async () => {
  const policyPath =
    process.env.TAILNET_POLICY_PATH ?? "tests/fixtures/example-policy.hujson";
  const policy = Schema.decodeUnknownSync(PolicyFromHujson)(
    await Bun.file(policyPath).text(),
  );
  const ADMINS = (process.env.TAILNET_POLICY_ADMINS ?? "admin@example.test")
    .split(",")
    .filter(Boolean);
  const tests = policy.tests ?? [];
  const names = tests.flatMap((t) => [
    t.src,
    ...[...(t.accept ?? []), ...(t.deny ?? [])].map((dst) =>
      dst.slice(0, dst.lastIndexOf(":")),
    ),
  ]);
  const hosts = policy.hosts ?? {};
  const devices = new Map<string, Device>();
  for (const [alias, ip] of Object.entries(hosts)) {
    devices.set(alias, device(alias, { ips: [ip], tags: ["tag:untested"] }));
  }
  let n = 0;
  const idOf = (name: string) => {
    if (name in hosts) return name;
    if (name.startsWith("svc:")) return name;
    const id = `identity ${name}`;
    if (!devices.has(id))
      devices.set(
        id,
        device(id, {
          ips: [`192.0.2.${++n}`],
          ...(name.startsWith("tag:")
            ? { tags: [name] }
            : {
                tags: [],
                owner: name === "autogroup:admin" ? "admin@example.test" : name,
              }),
        }),
      );
    return id;
  };
  for (const name of names) idOf(name);
  const services = [...new Set(names.filter((s) => s.startsWith("svc:")))].map(
    (name) => service(name),
  );
  const { accesses, unsupported } = evaluate(
    snapshot(
      Schema.encodeSync(Policy)(policy),
      [...devices.values()],
      services,
      ADMINS,
    ),
  );

  test("every selector the policy uses is understood", () => {
    expect(unsupported).toEqual([]);
  });

  for (const t of tests) {
    const proto = t.proto ?? "tcp";
    for (const [verdict, dsts] of [
      [true, t.accept ?? []],
      [false, t.deny ?? []],
    ] as const)
      for (const dst of dsts) {
        const at = dst.lastIndexOf(":");
        test(`${t.src} ${verdict ? "reaches" : "cannot reach"} ${dst} (${proto})`, () => {
          expect(
            allows(
              accesses,
              idOf(t.src),
              idOf(dst.slice(0, at)),
              proto,
              Number(dst.slice(at + 1)),
            ),
          ).toBe(verdict);
        });
      }
  }
});

describe("evaluate: issues", () => {
  const issuesOf = (policy: PolicyInput) =>
    evaluate(snapshot(policy, [mac, server, db])).issues;

  test("an unknown selector is one issue naming every rule that uses it, once each", () => {
    expect(
      issuesOf({
        grants: [
          { src: ["autogroup:shared"], dst: ["tag:db"], ip: ["443"] },
          { src: ["tag:web"], dst: ["tag:db"], ip: ["22"] },
          {
            src: ["autogroup:shared", "group:nope"],
            dst: ["tag:db"],
            ip: ["80"],
          },
        ],
        ssh: [
          {
            action: "accept",
            src: ["autogroup:shared"],
            dst: ["tag:db"],
            users: ["root"],
          },
        ],
      }),
    ).toEqual([
      {
        kind: "unknown-selector",
        subject: "autogroup:shared",
        rules: [
          { via: "grant", index: 0 },
          { via: "grant", index: 2 },
          { via: "ssh", index: 0 },
        ],
      },
    ]);
  });

  test("a selector that is neither a known form nor an alias is unknown", () => {
    expect(
      issuesOf({ grants: [{ src: ["nope"], dst: ["*"], ip: ["*"] }] }),
    ).toEqual([
      {
        kind: "unknown-selector",
        subject: "nope",
        rules: [{ via: "grant", index: 0 }],
      },
    ]);
  });

  test("each kind is reported with its subject and rules", () => {
    const issues = issuesOf({
      grants: [
        { src: ["*"], dst: ["tag:db"], app: { "example.com/cap/x": [{}] } },
        { src: ["*"], dst: ["*"], ip: ["443", "http", "9-1"] },
        { src: ["*"], dst: ["*"], ip: ["*"], via: ["tag:exit"] },
        { src: ["*"], dst: ["*"], ip: ["*"], srcPosture: ["posture:x"] },
        { src: ["*"], dst: ["tag:db"], app: { "example.com/cap/y": [{}] } },
      ],
      acls: [{}],
    });
    expect(issues).toEqual([
      {
        kind: "bad-port-spec",
        subject: "http",
        rules: [{ via: "grant", index: 1 }],
      },
      {
        kind: "bad-port-spec",
        subject: "9-1",
        rules: [{ via: "grant", index: 1 }],
      },
      {
        kind: "via-not-evaluated",
        subject: "",
        rules: [{ via: "grant", index: 2 }],
      },
      {
        kind: "posture-not-evaluated",
        subject: "",
        rules: [{ via: "grant", index: 3 }],
      },
      { kind: "legacy-acls", subject: "", rules: [] },
    ]);
  });

  test("the issues and the unsupported labels say the same", () => {
    const { unsupported, issues } = evaluate(
      snapshot(
        {
          grants: [{ src: ["*"], dst: ["*"], ip: ["http"], via: ["tag:exit"] }],
        },
        [mac],
      ),
    );
    expect(unsupported).toEqual(["grant via", "port spec http"]);
    expect(issues.map((issue) => issue.kind)).toEqual([
      "via-not-evaluated",
      "bad-port-spec",
    ]);
  });

  test("a policy the evaluation reads whole has no issues", () => {
    expect(
      issuesOf({ grants: [{ src: ["tag:web"], dst: ["tag:db"], ip: ["*"] }] }),
    ).toEqual([]);
  });
});

describe("evaluate: app capability grants", () => {
  const idp = device("idp", { ips: ["100.64.0.9"], tags: ["tag:idp"] });
  const app = service("svc:app", { tags: ["tag:apps"] });
  const capsOf = (policy: PolicyInput, services: Service[] = []) =>
    evaluate(snapshot(policy, [mac, phone, server, idp], services));

  test("matches src devices to dst targets as network grants do, one record per name", () => {
    const { capabilities, accesses } = capsOf({
      grants: [
        {
          src: ["autogroup:admin"],
          dst: ["tag:idp"],
          app: { "example.com/cap/idp": [{ admin: true }] },
        },
      ],
    });
    expect(capabilities).toEqual([
      {
        from: "mac",
        to: "idp",
        rule: 0,
        src: "autogroup:admin",
        dst: "tag:idp",
        name: "example.com/cap/idp",
        values: [{ admin: true }],
      },
    ]);
    expect(accesses).toEqual([]);
  });

  test("lists both directions: what a device holds and what is held on it", () => {
    const { capabilities } = capsOf({
      grants: [
        {
          src: ["autogroup:member"],
          dst: ["tag:idp"],
          app: { "example.com/cap/idp": [{ claims: true }] },
        },
        {
          src: ["tag:idp"],
          dst: ["tag:web"],
          app: { "example.com/cap/push": [] },
        },
      ],
    });
    const held = (id: string) =>
      capabilities.filter((cap) => cap.from === id).map((cap) => cap.to);
    const on = (id: string) =>
      capabilities.filter((cap) => cap.to === id).map((cap) => cap.from);
    expect(held("mac")).toEqual(["idp"]);
    expect(held("phone")).toEqual(["idp"]);
    expect(on("idp")).toEqual(["mac", "phone"]);
    expect(held("idp")).toEqual(["server"]);
    expect(held("server")).toEqual([]);
  });

  test("carries every capability and its values as written", () => {
    const { capabilities } = capsOf({
      grants: [
        {
          src: ["mac"],
          dst: ["idp"],
          app: {
            "example.com/cap/a": [{ x: 1 }, { y: [2, 3] }],
            "example.com/cap/b": [],
          },
        },
      ],
      hosts: { mac: "100.64.0.1", idp: "100.64.0.9" },
    });
    expect(capabilities.map((cap) => [cap.name, cap.values])).toEqual([
      ["example.com/cap/a", [{ x: 1 }, { y: [2, 3] }]],
      ["example.com/cap/b", []],
    ]);
  });

  test("a grant with ip and app keeps its network access and adds capabilities", () => {
    const { accesses, capabilities } = capsOf({
      grants: [
        {
          src: ["tag:web"],
          dst: ["tag:idp"],
          ip: ["tcp:443"],
          app: { "example.com/cap/idp": [{}] },
        },
      ],
    });
    expect(allows(accesses, "server", "idp", "tcp", 443)).toBe(true);
    expect(accesses).toHaveLength(1);
    expect(capabilities.map((cap) => [cap.from, cap.to, cap.rule])).toEqual([
      ["server", "idp", 0],
    ]);
  });

  test("an app-only grant gives no network access", () => {
    const { accesses } = capsOf({
      grants: [{ src: ["*"], dst: ["*"], app: { "example.com/cap/x": [{}] } }],
    });
    expect(accesses).toEqual([]);
    expect(allows(accesses, "mac", "idp", "tcp", 443)).toBe(false);
  });

  test("Services are targets, the Internet is not", () => {
    const { capabilities } = capsOf(
      {
        grants: [
          {
            src: ["mac"],
            dst: ["tag:apps", "autogroup:internet"],
            app: { "example.com/cap/x": [{}] },
          },
        ],
        hosts: { mac: "100.64.0.1" },
      },
      [app],
    );
    expect(capabilities.map((cap) => [cap.to, cap.dst])).toEqual([
      ["svc:app", "tag:apps"],
    ]);
  });

  test("app grants raise no issue", () => {
    const { issues, unsupported } = capsOf({
      grants: [
        { src: ["*"], dst: ["tag:idp"], app: { "example.com/cap/x": [{}] } },
      ],
    });
    expect(issues).toEqual([]);
    expect(unsupported).toEqual([]);
  });
});
