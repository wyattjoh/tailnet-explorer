import { describe, expect, test } from "bun:test";
import type { Target } from "../src/grants.ts";
import { parsePortSpec } from "../src/policy.ts";
import {
  covers,
  rankContributions,
  selectorKind,
  sourceWhy,
  targetWhy,
  type WhyContext,
} from "../src/why.ts";
import type { Device } from "../src/snapshot.ts";
import { device, service } from "./fixtures/tailnet.ts";

const context: WhyContext = {
  admins: new Set(["admin@example.test"]),
  hosts: { server: "100.64.0.9", lan: "100.64.0.0/24" },
  groups: { "group:family": ["bob@example.com"] },
};
const mac = device("mac", { ips: ["100.64.0.1"] });
const bobs = device("bobs", { ips: ["100.64.0.2"], owner: "bob@example.com" });
const server = device("server", {
  ips: ["100.64.0.9"],
  tags: ["tag:server", "tag:dev"],
});
const on = (target: Device): Target => ({
  kind: "device",
  id: target.id,
  device: target,
});
const ports = (...specs: string[]) => specs.flatMap(parsePortSpec);

describe("selectorKind", () => {
  test("names each selector family", () => {
    expect(
      [
        "*",
        "autogroup:self",
        "autogroup:internet",
        "autogroup:admin",
        "tag:dev",
        "group:family",
        "svc:storage",
        "bob@example.com",
        "server",
        "100.64.0.0/10",
      ].map((s) => selectorKind(s, context.hosts)),
    ).toEqual([
      "wildcard",
      "self",
      "internet",
      "autogroup",
      "tag",
      "group",
      "service",
      "user",
      "host",
      "address",
    ]);
  });
});

describe("sourceWhy and targetWhy", () => {
  test("say why an identity matched the source", () => {
    expect(sourceWhy("autogroup:admin", mac, context)).toBe(
      "owned by admin@example.test, a tailnet admin",
    );
    expect(sourceWhy("group:family", bobs, context)).toBe(
      "owner bob@example.com is in group:family",
    );
    expect(sourceWhy("bob@example.com", bobs, context)).toBe(
      "untagged, owned by bob@example.com",
    );
    expect(sourceWhy("tag:dev", server, context)).toBe(
      "carries tag:dev (also tag:server)",
    );
    expect(sourceWhy("autogroup:tagged", server, context)).toBe(
      "tagged device (tag:server, tag:dev)",
    );
  });

  test("say why a destination selector matched", () => {
    expect(targetWhy("server", on(server), mac, context)).toBe(
      "host alias for 100.64.0.9",
    );
    expect(targetWhy("lan", on(bobs), mac, context)).toBe(
      "host alias 100.64.0.0/24, which holds 100.64.0.2",
    );
    expect(targetWhy("autogroup:self", on(mac), mac, context)).toBe(
      "owned by admin@example.test, like the source",
    );
    const storage = service("svc:storage", { ips: ["100.100.0.1"] });
    expect(
      targetWhy(
        "svc:storage",
        { kind: "service", id: storage.name, service: storage },
        mac,
        context,
      ),
    ).toBe("names this Service");
    expect(
      targetWhy(
        "autogroup:internet",
        { kind: "internet", id: "autogroup:internet" },
        mac,
        context,
      ),
    ).toBe("exit-node traffic to the Internet");
  });
});

describe("covers", () => {
  test("compares protocols and port ranges rule by rule", () => {
    expect(covers(ports("*"), ports("tcp:22", "udp:53"))).toBe(true);
    expect(covers(ports("443"), ports("tcp:443"))).toBe(true);
    expect(covers(ports("tcp:443"), ports("443"))).toBe(false);
    expect(covers(ports("tcp:1000-2000"), ports("tcp:1500"))).toBe(true);
    expect(covers(ports("tcp:22"), ports("tcp:*"))).toBe(false);
  });
});

describe("rankContributions", () => {
  test("puts every-port rules first and marks what they cover", () => {
    const ranks = rankContributions([
      { rule: 4, ports: ports("tcp:22"), reach: 3 },
      { rule: 0, ports: ports("*"), reach: 40 },
      { rule: 7, ports: ports("udp:53"), reach: 1 },
    ]);
    expect(ranks).toEqual([
      { index: 1, broadest: true, coveredBy: undefined },
      { index: 0, broadest: false, coveredBy: 0 },
      { index: 2, broadest: false, coveredBy: 0 },
    ]);
  });

  test("then the rule covering most others, then tailnet-wide reach", () => {
    const ranks = rankContributions([
      { rule: 1, ports: ports("tcp:443"), reach: 10 },
      { rule: 2, ports: ports("443", "tcp:22"), reach: 2 },
      { rule: 3, ports: ports("tcp:8080"), reach: 30 },
    ]);
    expect(ranks.map((rank) => [rank.index, rank.coveredBy])).toEqual([
      [1, undefined],
      [2, undefined],
      [0, 2],
    ]);
  });

  test("SSH rules (no ports) rank by reach and are never covered", () => {
    const ranks = rankContributions([
      { rule: 0, ports: [], reach: 1 },
      { rule: 1, ports: [], reach: 5 },
    ]);
    expect(ranks).toEqual([
      { index: 1, broadest: true, coveredBy: undefined },
      { index: 0, broadest: false, coveredBy: undefined },
    ]);
  });
});
