import { describe, expect, test } from "bun:test";
import { parseHujson } from "../src/hujson.ts";

describe("parseHujson", () => {
  test("drops line and block comments and trailing commas", () => {
    expect(
      parseHujson(`{
        // a comment
        "a": [1, 2,], /* block */
        "b": { "c": "d", },
      }`),
    ).toEqual({ a: [1, 2], b: { c: "d" } });
  });

  test("keeps comment markers and commas inside strings", () => {
    expect(parseHujson('{"url": "https://x/*y*/", "s": "a,]"}')).toEqual({
      url: "https://x/*y*/",
      s: "a,]",
    });
  });

  test("keeps escaped quotes inside strings", () => {
    expect(parseHujson('["a\\"//b"]')).toEqual(['a"//b']);
  });

  test("drops a trailing comma followed by a comment", () => {
    expect(parseHujson("[1, // last\n]")).toEqual([1]);
  });
});
