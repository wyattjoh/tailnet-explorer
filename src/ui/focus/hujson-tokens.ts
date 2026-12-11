/** What a run of HuJSON text is, for colouring. */
export type TokenKind =
  | "comment"
  | "key"
  | "string"
  | "number"
  | "literal"
  | "punct"
  | "plain";

/** A run of HuJSON text of one kind. */
export type Token = { readonly kind: TokenKind; readonly text: string };

const PATTERNS: readonly (readonly [TokenKind, RegExp])[] = [
  ["comment", /\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)/y],
  ["string", /"(?:[^"\\\n]|\\.)*"?/y],
  ["number", /-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/y],
  ["literal", /\b(?:true|false|null)\b/y],
  ["punct", /[{}[\]:,]/y],
  ["plain", /\s+|[^\s"/{}[\]:,\d-]+|./y],
];

/** The next token at `at`; every position matches `plain` at worst. */
const tokenAt = (text: string, at: number): Token => {
  for (const [kind, pattern] of PATTERNS) {
    pattern.lastIndex = at;
    const match = pattern.exec(text);
    if (match !== null && match[0] !== "") return { kind, text: match[0] };
  }
  return { kind: "plain", text: text.charAt(at) };
};

/** Skips whitespace and comments, which may sit between a key and its colon. */
const skippable = (token: Token) =>
  token.kind === "comment" ||
  (token.kind === "plain" && token.text.trim() === "");

/** A string is a key when the next token past whitespace and comments is `:`. */
const keyed = (tokens: readonly Token[]): Token[] =>
  tokens.map((token, i) => {
    if (token.kind !== "string") return token;
    let next = i + 1;
    while (next < tokens.length && skippable(tokens[next]!)) next += 1;
    return tokens[next]?.kind === "punct" && tokens[next]?.text === ":"
      ? { kind: "key", text: token.text }
      : token;
  });

/** HuJSON text as tokens, in order; their texts join back to `text`. */
export const tokenize = (text: string): Token[] => {
  const tokens: Token[] = [];
  for (let at = 0; at < text.length;) {
    const token = tokenAt(text, at);
    tokens.push(token);
    at += token.text.length;
  }
  return keyed(tokens);
};

/**
 * HuJSON text's tokens line by line, one array per `\n`-separated line, a
 * block comment or other token spanning lines split at each break.
 */
export const tokenLines = (text: string): Token[][] =>
  tokenize(text).reduce<Token[][]>(
    (lines, token) => {
      token.text.split("\n").forEach((part, i) => {
        if (i > 0) lines.push([]);
        if (part !== "") lines.at(-1)?.push({ kind: token.kind, text: part });
      });
      return lines;
    },
    [[]],
  );
