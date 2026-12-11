import { Effect, Schema, SchemaGetter, SchemaIssue } from "effect";
import { messageOf } from "./values.ts";

/**
 * Parses HuJSON (JSON with comments and trailing commas), the format of
 * `policy.hujson`: line and block comments and commas before a closing
 * bracket or brace are dropped, then the rest is parsed as JSON. Strings are
 * copied verbatim, so comment markers inside them survive.
 */
export const parseHujson = (text: string): unknown =>
  JSON.parse(standardize(text));

/**
 * HuJSON text standardized to JSON text: the first step of decoding a policy
 * file. An unterminated string or block comment is a decoding issue.
 */
export const Hujson = Schema.String.pipe(
  Schema.decodeTo(Schema.String, {
    decode: SchemaGetter.transformEffect((text: string) =>
      Effect.try({
        try: () => standardize(text),
        catch: (cause) =>
          new SchemaIssue.InvalidValue({ message: messageOf(cause) }, text),
      }),
    ),
    encode: SchemaGetter.passthrough(),
  }),
);

const standardize = (text: string): string => {
  let out = "";
  let i = 0;
  while (i < text.length) {
    const char = text[i]!;
    const next = text[i + 1];
    if (char === '"') {
      const end = stringEnd(text, i);
      out += text.slice(i, end);
      i = end;
    } else if (char === "/" && next === "/") {
      const end = text.indexOf("\n", i);
      i = end === -1 ? text.length : end;
    } else if (char === "/" && next === "*") {
      const end = text.indexOf("*/", i + 2);
      if (end === -1) throw new SyntaxError("Unterminated block comment");
      i = end + 2;
    } else if (char === ",") {
      const rest = text.slice(i + 1);
      const after = standardizeAhead(rest);
      if (after !== "]" && after !== "}") out += char;
      i++;
    } else {
      out += char;
      i++;
    }
  }
  return out;
};

/**
 * The index just past the string literal that opens at `start`.
 */
export const stringEnd = (text: string, start: number): number => {
  for (let i = start + 1; i < text.length; i++) {
    if (text[i] === "\\") i++;
    else if (text[i] === '"') return i + 1;
  }
  throw new SyntaxError("Unterminated string");
};

/** The first character after whitespace and comments, or "" at the end. */
const standardizeAhead = (text: string): string => {
  let i = 0;
  while (i < text.length) {
    const char = text[i]!;
    if (/\s/.test(char)) i++;
    else if (char === "/" && text[i + 1] === "/") {
      const end = text.indexOf("\n", i);
      i = end === -1 ? text.length : end;
    } else if (char === "/" && text[i + 1] === "*") {
      const end = text.indexOf("*/", i + 2);
      i = end === -1 ? text.length : end + 2;
    } else return char;
  }
  return "";
};
