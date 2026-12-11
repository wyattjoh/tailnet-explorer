import { stringEnd } from "./hujson.ts";

/**
 * A rule as `policy.hujson` writes it: the 1-based line its opening brace
 * is on, and its text with the comment lines directly above it and the
 * common indentation removed.
 */
export type RuleSource = { line: number; text: string };

/** An object member as written: its key, the line the key is on, and its text. */
export type EntrySource = RuleSource & { key: string };

/**
 * Where each rule of the policy's top-level `grants`, `ssh` and
 * `nodeAttrs` arrays is written, in array order; each `tagOwners` and
 * `autoApprovers.services` entry, in file order; and
 * `autoApprovers.exitNode`, if written.
 */
export type RuleSources = {
  grants: RuleSource[];
  ssh: RuleSource[];
  nodeAttrs: RuleSource[];
  tagOwners: EntrySource[];
  serviceApprovers: EntrySource[];
  exitNode?: RuleSource;
};

const SECTIONS = new Set(["grants", "ssh", "nodeAttrs"]);

/**
 * The text from the start of `start`'s line, comments directly above
 * included; from `start` itself when something else precedes it on its
 * line (an entry written inline).
 */
const sourceOf = (text: string, start: number, end: number): RuleSource => {
  const lineStart = text.lastIndexOf("\n", start - 1) + 1;
  const inline = text.slice(lineStart, start).trim() !== "";
  let from = inline ? start : lineStart;
  while (!inline && from > 0) {
    const previous = text.lastIndexOf("\n", from - 2) + 1;
    if (
      !text
        .slice(previous, from - 1)
        .trim()
        .startsWith("//")
    )
      break;
    from = previous;
  }
  const lines = text.slice(from, end).split("\n");
  const indent = Math.min(
    ...lines
      .filter((line, i) => line.trim() && !(inline && i === 0))
      .map((line) => line.length - line.trimStart().length),
  );
  return {
    line: text.slice(0, lineStart).split("\n").length,
    text: lines
      .map((line, i) =>
        (inline && i === 0) || indent === Infinity
          ? line.trimEnd()
          : line.slice(indent).trimEnd(),
      )
      .join("\n"),
  };
};

/**
 * An open object or array: the member key it is the value of (`""` in an
 * array or at the top), where it opened, and, in an object, the member
 * being read (its key, where the key starts, and whether its `:` is past).
 */
type Frame = {
  readonly object: boolean;
  readonly key: string;
  readonly start: number;
  member: string;
  memberStart: number;
  afterColon: boolean;
};

/**
 * Finds every element of the top-level `grants`, `ssh` and `nodeAttrs`
 * arrays, every member of `tagOwners` and `autoApprovers.services`, and
 * `autoApprovers.exitNode` in a HuJSON policy, skipping strings and
 * comments, so the explorer can show each exactly as written. Array
 * elements that are not objects are skipped.
 */
export const locateRules = (text: string): RuleSources => {
  const found: RuleSources = {
    grants: [],
    ssh: [],
    nodeAttrs: [],
    tagOwners: [],
    serviceApprovers: [],
  };
  const stack: Frame[] = [];
  const pathOf = () =>
    stack
      .slice(1)
      .map((frame) => frame.key)
      .join(".");
  /** A member of the innermost object, ending at `end`. */
  const member = (frame: Frame, end: number) => {
    const path = pathOf();
    const source = () => ({
      key: frame.member,
      ...sourceOf(text, frame.memberStart, end),
    });
    if (path === "tagOwners") found.tagOwners.push(source());
    else if (path === "autoApprovers.services")
      found.serviceApprovers.push(source());
    else if (path === "autoApprovers" && frame.member === "exitNode")
      found.exitNode = sourceOf(text, frame.memberStart, end);
  };
  let i = 0;
  while (i < text.length) {
    const char = text[i];
    const next = text[i + 1];
    const top = stack.at(-1);
    if (char === '"') {
      const end = stringEnd(text, i);
      if (top?.object && !top.afterColon) {
        top.member = JSON.parse(text.slice(i, end)) as string;
        top.memberStart = i;
      } else if (top?.object) member(top, end);
      i = end;
      continue;
    }
    if (char === "/" && next === "/") {
      const end = text.indexOf("\n", i);
      i = end === -1 ? text.length : end;
      continue;
    }
    if (char === "/" && next === "*") {
      const end = text.indexOf("*/", i + 2);
      i = end === -1 ? text.length : end + 2;
      continue;
    }
    if (char === "{" || char === "[") {
      stack.push({
        object: char === "{",
        key: top?.object ? top.member : "",
        start: i,
        member: "",
        memberStart: -1,
        afterColon: false,
      });
    } else if (char === "}" || char === "]") {
      const closed = stack.pop();
      const parent = stack.at(-1);
      if (closed && parent?.object) member(parent, i + 1);
      else if (closed?.object && parent && stack.length === 2) {
        const section = parent.key;
        if (SECTIONS.has(section))
          found[section as "grants" | "ssh" | "nodeAttrs"].push(
            sourceOf(text, closed.start, i + 1),
          );
      }
    } else if (char === ":" && top?.object) top.afterColon = true;
    else if (char === "," && top?.object) top.afterColon = false;
    i++;
  }
  return found;
};
