import { describe, expect, test } from "bun:test";
import { inPrefix, isAddress } from "../src/addresses.ts";

describe("inPrefix", () => {
  test("matches a bare IPv4 address exactly", () => {
    expect(inPrefix("192.0.2.51", "192.0.2.51")).toBe(true);
    expect(inPrefix("192.0.2.52", "192.0.2.51")).toBe(false);
  });

  test("matches an IPv4 prefix", () => {
    expect(inPrefix("192.0.2.51", "192.0.2.0/24")).toBe(true);
    expect(inPrefix("10.0.0.1", "100.64.0.0/10")).toBe(false);
  });

  test("matches compressed IPv6 addresses and prefixes", () => {
    expect(inPrefix("2001:db8::a1", "2001:db8:0:0:0:0:0:a1")).toBe(true);
    expect(inPrefix("2001:db8:1::1", "2001:db8:1::/48")).toBe(true);
    expect(inPrefix("2001:db8:2::1", "2001:db8:1::/48")).toBe(false);
  });

  test("never matches across families or on garbage", () => {
    expect(inPrefix("192.0.2.51", "::/0")).toBe(false);
    expect(inPrefix("nope", "100.64.0.0/10")).toBe(false);
  });
});

describe("isAddress", () => {
  test("recognises addresses and prefixes, not names", () => {
    expect(isAddress("100.64.0.0/10")).toBe(true);
    expect(isAddress("fd7a::1")).toBe(true);
    expect(isAddress("server")).toBe(false);
  });
});
