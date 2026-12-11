import { describe, expect, test } from "bun:test";
import {
  tokenize,
  tokenLines,
  type Token,
} from "../src/ui/focus/hujson-tokens.ts";

const kinds = (tokens: readonly Token[]) =>
  tokens
    .filter((token) => token.kind !== "plain")
    .map((token) => [token.kind, token.text]);

describe("tokenize", () => {
  test("keys, strings, numbers, literals and punctuation", () => {
    expect(
      kinds(
        tokenize('{"src": ["tag:ci"], "n": -1.5e3, "ok": true, "x": null}'),
      ),
    ).toEqual([
      ["punct", "{"],
      ["key", '"src"'],
      ["punct", ":"],
      ["punct", "["],
      ["string", '"tag:ci"'],
      ["punct", "]"],
      ["punct", ","],
      ["key", '"n"'],
      ["punct", ":"],
      ["number", "-1.5e3"],
      ["punct", ","],
      ["key", '"ok"'],
      ["punct", ":"],
      ["literal", "true"],
      ["punct", ","],
      ["key", '"x"'],
      ["punct", ":"],
      ["literal", "null"],
      ["punct", "}"],
    ]);
  });

  test("a key is found past whitespace and comments before its colon", () => {
    expect(kinds(tokenize('"a" /* c */ : "b"'))).toEqual([
      ["key", '"a"'],
      ["comment", "/* c */"],
      ["punct", ":"],
      ["string", '"b"'],
    ]);
  });

  test("escapes and comment markers inside strings stay in the string", () => {
    expect(kinds(tokenize('"a\\"b // c"'))).toEqual([
      ["string", '"a\\"b // c"'],
    ]);
  });

  test("line comments end at the line; block comments may be unterminated", () => {
    expect(kinds(tokenize("// one\n1 /* two"))).toEqual([
      ["comment", "// one"],
      ["number", "1"],
      ["comment", "/* two"],
    ]);
  });

  test("the tokens join back to the text", () => {
    const text = '{\n  // c\n  "a": [1, true], /* x\ny */ "b": "c",\n}\n';
    expect(
      tokenize(text)
        .map((token) => token.text)
        .join(""),
    ).toBe(text);
  });
});

describe("tokenLines", () => {
  test("splits a block comment across its lines", () => {
    const lines = tokenLines('/* a\nb */ "k": 1\n\n');
    expect(lines.map(kinds)).toEqual([
      [["comment", "/* a"]],
      [
        ["comment", "b */"],
        ["key", '"k"'],
        ["punct", ":"],
        ["number", "1"],
      ],
      [],
      [],
    ]);
  });

  test("gives one array per line, matching split", () => {
    const text = '{\n  "a": 1,\n}';
    expect(tokenLines(text)).toHaveLength(text.split("\n").length);
  });
});
