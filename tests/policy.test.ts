import { describe, expect, test } from "bun:test";
import { Schema } from "effect";
import { evaluate } from "../src/grants.ts";
import { PolicyFromHujson, PortSpec, parsePortSpec } from "../src/policy.ts";
import { device, snapshot } from "./fixtures/tailnet.ts";
import { toSnapshotError } from "../src/tailscale-api-source.ts";

const decode = Schema.decodeUnknownSync(PolicyFromHujson);

describe("PolicyFromHujson", () => {
  test("decodes comments, trailing commas and keeps unknown keys", () => {
    const policy = decode(`{
      // who may reach what
      "tagOwners": {"tag:a": ["autogroup:admin"]},
      "grants": [{"src": ["*"], "dst": ["tag:a"], "ip": ["tcp:22"],}],
      "ssh": [{"action": "check", "src": ["*"], "dst": ["*"], "users": ["root"]}],
    }`);
    expect(policy.grants?.map((grant) => grant.ip?.map((s) => s.text))).toEqual(
      [["tcp:22"]],
    );
    expect(policy.tagOwners).toEqual({ "tag:a": ["autogroup:admin"] });
  });

  test("a malformed policy fails with the path of the bad value", () => {
    const text = '{"grants": [{"src": ["*"], "dst": "tag:a"}]}';
    try {
      decode(text);
      throw new Error("expected a failure");
    } catch (cause) {
      const error = toSnapshotError(cause);
      expect(error.status).toBe(502);
      expect(error.message).toContain("grants");
    }
  });

  test("an unterminated comment is a decoding failure, mapped to a 502", () => {
    try {
      decode("{ /* open");
      throw new Error("expected a failure");
    } catch (cause) {
      const error = toSnapshotError(cause);
      expect(error.status).toBe(502);
      expect(error.message).toContain("The policy file did not parse");
      expect(error.message).toContain("Unterminated block comment");
    }
  });
});

describe("PortSpec", () => {
  const spec = Schema.decodeUnknownSync(PortSpec);
  const rule = (proto: string, text: string, low: number, high: number) => ({
    proto,
    text,
    low,
    high,
    every: text === "*",
  });

  test("* is every protocol and every port", () => {
    expect(spec("*").rules).toEqual([rule("*", "*", 0, 65535)]);
  });

  test("a bare port or list admits every protocol", () => {
    expect(spec("443").rules).toEqual([rule("*", "443", 443, 443)]);
    expect(spec("80,443").rules).toEqual([
      rule("*", "80", 80, 80),
      rule("*", "443", 443, 443),
    ]);
  });

  test("a protocol prefix limits it, for ports, ranges and *", () => {
    expect(spec("tcp:22").rules).toEqual([rule("tcp", "22", 22, 22)]);
    expect(spec("UDP:1000-2000").rules).toEqual([
      rule("udp", "1000-2000", 1000, 2000),
    ]);
    expect(spec("tcp:*").rules).toEqual([rule("tcp", "*", 0, 65535)]);
  });

  test("keeps the text, and an invalid part does not reject the entry", () => {
    const decoded = spec("80,abc,9-1,70000");
    expect(decoded.text).toBe("80,abc,9-1,70000");
    expect(decoded.rules).toEqual([rule("*", "80", 80, 80)]);
    expect(decoded.invalid).toEqual(["abc", "9-1", "70000"]);
    expect(Schema.encodeSync(PortSpec)(decoded)).toBe("80,abc,9-1,70000");
    expect(parsePortSpec("tcp:22")).toHaveLength(1);
  });

  test("an invalid spec admits nothing and is listed as not evaluated", () => {
    const { unsupported } = evaluate(
      snapshot({ grants: [{ src: ["*"], dst: ["*"], ip: ["443", "http"] }] }, [
        device("a"),
      ]),
    );
    expect(unsupported).toEqual(["port spec http"]);
  });
});
