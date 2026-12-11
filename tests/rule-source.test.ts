import { describe, expect, test } from "bun:test";
import { locateRules } from "../src/rule-source.ts";

const policy = `{
  // Not a rule: "grants": [{}]
  "hosts": { "server": "100.64.0.9" },
  "grants": [
    // Admins reach everything.
    // Two comment lines.
    {
      "src": ["autogroup:admin"],
      "dst": ["*"], // trailing note
      "ip":  ["*"],
    },

    // Separated by a blank line: only this comment belongs to the next rule.
    {"src": ["tag:web"], "dst": ["tag:db"], "ip": ["tcp:5432"]},
  ],
  "tests": [{ "src": "x", "accept": ["y:1"] }],
  "ssh": [
    { "action": "check", "src": ["autogroup:admin"], "dst": ["tag:db"], "users": ["root"] },
  ],
}`;

describe("locateRules", () => {
  const found = locateRules(policy);

  test("finds each grant and SSH rule in order with its line", () => {
    expect(found.grants.map((rule) => rule.line)).toEqual([7, 14]);
    expect(found.ssh.map((rule) => rule.line)).toEqual([18]);
  });

  test("keeps the comments directly above and drops shared indentation", () => {
    expect(found.grants[0]?.text).toBe(
      [
        "// Admins reach everything.",
        "// Two comment lines.",
        "{",
        '  "src": ["autogroup:admin"],',
        '  "dst": ["*"], // trailing note',
        '  "ip":  ["*"],',
        "}",
      ].join("\n"),
    );
    expect(found.grants[1]?.text).toBe(
      [
        "// Separated by a blank line: only this comment belongs to the next rule.",
        '{"src": ["tag:web"], "dst": ["tag:db"], "ip": ["tcp:5432"]}',
      ].join("\n"),
    );
  });

  test("finds tagOwners and autoApprovers entries by key, comments above included", () => {
    const keyed = locateRules(`{
  "tagOwners": {
    // Web servers.
    "tag:web": ["autogroup:admin"],
    "tag:db":  ["autogroup:admin", "tag:web"],
  },
  "autoApprovers": {
    "routes": { "10.0.0.0/8": ["tag:web"] },
    "services": {
      "svc:storage": ["tag:web"],
      // App Services.
      "tag:apps": [
        "tag:web",
      ],
    },
    "exitNode": ["tag:db"],
  },
}`);
    expect(keyed.tagOwners).toEqual([
      {
        key: "tag:web",
        line: 4,
        text: '// Web servers.\n"tag:web": ["autogroup:admin"]',
      },
      {
        key: "tag:db",
        line: 5,
        text: '"tag:db":  ["autogroup:admin", "tag:web"]',
      },
    ]);
    expect(keyed.serviceApprovers).toEqual([
      { key: "svc:storage", line: 10, text: '"svc:storage": ["tag:web"]' },
      {
        key: "tag:apps",
        line: 12,
        text: '// App Services.\n"tag:apps": [\n  "tag:web",\n]',
      },
    ]);
    expect(keyed.exitNode).toEqual({
      line: 16,
      text: '"exitNode": ["tag:db"]',
    });
    expect(found.tagOwners).toEqual([]);
    expect(found.exitNode).toBeUndefined();
  });

  test("ignores braces inside strings and comments, and other arrays", () => {
    const tricky = locateRules(
      '{"grants": [{"src": ["{not}"], /* { */ "dst": ["]"], "ip": ["*"]}]}',
    );
    expect(tricky.grants).toHaveLength(1);
    expect(tricky.ssh).toEqual([]);
  });
});
