import { Schema, SchemaGetter } from "effect";
import { Hujson } from "./hujson.ts";

/**
 * One port rule: a protocol (`*` for TCP, UDP and ICMP alike) and a port
 * range, with the numbers decoded once. `every` marks `*` (every port;
 * `low` and `high` span them all), `text` is the ports as written.
 */
export const PortRule = Schema.Struct({
  proto: Schema.String,
  text: Schema.String,
  low: Schema.Number,
  high: Schema.Number,
  every: Schema.Boolean,
});
export type PortRule = typeof PortRule.Type;

/**
 * One `ip` entry decoded: `text` as written, its `rules`, and the parts
 * that are not ports (`invalid`), which admit nothing. A bad part never
 * rejects the policy.
 */
export const PortSpecParts = Schema.Struct({
  text: Schema.String,
  rules: Schema.mutable(Schema.Array(PortRule)),
  invalid: Schema.mutable(Schema.Array(Schema.String)),
});

const MAX_PORT = 65535;

const portRule = (proto: string, part: string): PortRule | undefined => {
  if (part === "*")
    return { proto, text: part, low: 0, high: MAX_PORT, every: true };
  const bounds = /^(\d+)(?:-(\d+))?$/.exec(part);
  if (!bounds) return undefined;
  const from = Number(bounds[1]);
  const to = Number(bounds[2] ?? bounds[1]);
  if (!(from <= to && to <= MAX_PORT)) return undefined;
  return { proto, text: part, low: from, high: to, every: false };
};

/**
 * Splits an `ip` entry into rules: `*` is every protocol and port,
 * `tcp:443` one protocol, a bare `443` or `80,443` every protocol on
 * those ports.
 */
const splitSpec = (text: string): typeof PortSpecParts.Type => {
  const colon = text.lastIndexOf(":");
  const proto =
    text === "*" || colon === -1 ? "*" : text.slice(0, colon).toLowerCase();
  const ports = text === "*" || colon === -1 ? text : text.slice(colon + 1);
  const parts = ports.split(",").map((part) => part.trim());
  const rules = parts.map((part) => ({ part, rule: portRule(proto, part) }));
  return {
    text,
    rules: rules.flatMap(({ rule }) => (rule ? [rule] : [])),
    invalid: rules.flatMap(({ part, rule }) => (rule ? [] : [part])),
  };
};

/** An `ip` entry (`*`, `443`, `80,443`, `tcp:22`, `udp:1000-2000`, `tcp:*`) as rules. */
export const PortSpec = Schema.String.pipe(
  Schema.decodeTo(PortSpecParts, {
    decode: SchemaGetter.transform(splitSpec),
    encode: SchemaGetter.transform(
      (spec: typeof PortSpecParts.Type) => spec.text,
    ),
  }),
);
export type PortSpec = typeof PortSpec.Type;

/** The rules of an `ip` entry, as written. */
export const parsePortSpec = (text: string): PortRule[] =>
  splitSpec(text).rules;

/** A rule as the policy writes it: `*`, `443` or `tcp:443`. */
export const formatPortRule = ({ proto, text }: PortRule): string =>
  proto === "*" ? text : `${proto}:${text}`;

/**
 * Rules deduplicated and ordered: all-ports first, then by port, then by
 * protocol (any protocol before a named one).
 */
export const sortRules = (rules: PortRule[]): PortRule[] => {
  const unique = new Map(rules.map((rule) => [formatPortRule(rule), rule]));
  return [...unique.values()].sort(
    (a, b) =>
      (a.every ? -1 : a.low) - (b.every ? -1 : b.low) ||
      (a.proto === "*" ? 0 : 1) - (b.proto === "*" ? 0 : 1) ||
      a.proto.localeCompare(b.proto),
  );
};

/** Whether a rule admits this protocol and port. */
export const admits = (rule: PortRule, proto: string, port: number): boolean =>
  (rule.proto === "*" || rule.proto === proto) &&
  port >= rule.low &&
  port <= rule.high;

/** Whether a rule covers every protocol and port. */
export const isEveryPort = (rule: PortRule): boolean =>
  rule.proto === "*" && rule.every;

/** Whether any rule covers every protocol and port. */
export const isAllPorts = (rules: PortRule[]): boolean =>
  rules.some(isEveryPort);

const Strings = Schema.mutable(Schema.Array(Schema.String));
const Capabilities = Schema.Record(Schema.String, Schema.Unknown);

/**
 * A network grant. `ip` holds port specs; a grant with only `app`
 * carries application capabilities, not network access.
 */
export const Grant = Schema.Struct({
  src: Strings,
  dst: Strings,
  ip: Schema.optionalKey(Schema.mutable(Schema.Array(PortSpec))),
  app: Schema.optionalKey(Capabilities),
  via: Schema.optionalKey(Strings),
  srcPosture: Schema.optionalKey(Strings),
});
export type Grant = typeof Grant.Type;

/** A `nodeAttrs` entry: attributes (such as `funnel`) for its targets. */
export const NodeAttr = Schema.Struct({
  target: Strings,
  attr: Schema.optionalKey(Strings),
  app: Schema.optionalKey(Capabilities),
});
export type NodeAttr = typeof NodeAttr.Type;

export const SshRule = Schema.Struct({
  action: Schema.Literals(["accept", "check"]),
  src: Strings,
  dst: Strings,
  users: Strings,
});
export type SshRule = typeof SshRule.Type;

/**
 * `autoApprovers`: who may advertise subnet routes, exit nodes and Services
 * (keyed by `svc:` name or the Service's tag) without manual approval.
 */
export const AutoApprovers = Schema.Struct({
  routes: Schema.optionalKey(Schema.Record(Schema.String, Strings)),
  exitNode: Schema.optionalKey(Strings),
  services: Schema.optionalKey(Schema.Record(Schema.String, Strings)),
});

/** One entry of the policy's `tests` array. */
export const PolicyTest = Schema.Struct({
  src: Schema.String,
  proto: Schema.optionalKey(Schema.String),
  accept: Schema.optionalKey(Strings),
  deny: Schema.optionalKey(Strings),
});
export type PolicyTest = typeof PolicyTest.Type;

/**
 * The parts of a Tailscale policy file the explorer evaluates (`nodeAttrs`
 * only for Funnel; `tagOwners` and `autoApprovers` only to point at the
 * entries behind hosting and exit nodes). Other keys are kept but unused.
 */
export const Policy = Schema.StructWithRest(
  Schema.Struct({
    hosts: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
    groups: Schema.optionalKey(Schema.Record(Schema.String, Strings)),
    grants: Schema.optionalKey(Schema.mutable(Schema.Array(Grant))),
    acls: Schema.optionalKey(Schema.mutable(Schema.Array(Schema.Unknown))),
    ssh: Schema.optionalKey(Schema.mutable(Schema.Array(SshRule))),
    nodeAttrs: Schema.optionalKey(Schema.mutable(Schema.Array(NodeAttr))),
    tests: Schema.optionalKey(Schema.mutable(Schema.Array(PolicyTest))),
    tagOwners: Schema.optionalKey(Schema.Record(Schema.String, Strings)),
    autoApprovers: Schema.optionalKey(AutoApprovers),
  }),
  [Schema.Record(Schema.String, Schema.Unknown)],
);
export type Policy = typeof Policy.Type;

/** A policy as it is written: `ip` entries are still text. */
export type PolicyInput = typeof Policy.Encoded;

/**
 * Policy file text (HuJSON: comments and trailing commas allowed) decoded
 * into a `Policy`. A failure carries the issue path, such as
 * `["grants"][2]["src"]`.
 */
export const PolicyFromHujson = Hujson.pipe(
  Schema.decodeTo(Schema.fromJsonString(Policy)),
);
