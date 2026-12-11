import { Schema } from "effect";

const Field = Schema.Struct({ name: Schema.String, value: Schema.String });

const SelectorKind = Schema.Literals([
  "wildcard",
  "user",
  "group",
  "autogroup",
  "tag",
  "host",
  "address",
  "service",
  "internet",
  "self",
]);

const Node = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  kind: Schema.Literals(["device", "service", "internet"]),
  family: Schema.Literals(["admin", "tagged", "service", "other"]),
  type: Schema.String,
  status: Schema.Literals(["online", "offline", "service", "internet"]),
  tags: Schema.Array(Schema.String),
  owner: Schema.optional(Schema.String),
  os: Schema.optional(Schema.String),
  address: Schema.optional(Schema.String),
  lastSeen: Schema.optional(Schema.String),
  expires: Schema.optional(Schema.String),
  keyExpiryDisabled: Schema.optional(Schema.Boolean),
  updateAvailable: Schema.optional(Schema.Boolean),
  clientVersion: Schema.optional(Schema.String),
  authorized: Schema.optional(Schema.Boolean),
  subnetRoutes: Schema.optional(Schema.Array(Schema.String)),
  self: Schema.optional(Schema.Boolean),
  fields: Schema.Array(Field),
});

const Reason = Schema.Struct({
  via: Schema.Literals(["grant", "ssh"]),
  rule: Schema.Number,
  src: Schema.String,
  srcKind: SelectorKind,
  srcWhy: Schema.String,
  dst: Schema.String,
  dstKind: SelectorKind,
  dstWhy: Schema.String,
  ports: Schema.Array(Schema.String),
  broadest: Schema.Boolean,
  coveredBy: Schema.optional(Schema.Number),
});

const EntrySection = Schema.Literals([
  "tagOwners",
  "autoApprovers.services",
  "autoApprovers.exitNode",
]);

const EntryRef = Schema.Struct({ section: EntrySection, key: Schema.String });

const Edge = Schema.Struct({
  from: Schema.String,
  to: Schema.String,
  kind: Schema.Literals([
    "all",
    "ports",
    "service",
    "internet",
    "ssh",
    "hosts",
    "funnel",
  ]),
  label: Schema.String,
  ports: Schema.Array(Schema.String),
  reasons: Schema.Array(Reason),
  funnel: Schema.optional(
    Schema.Struct({
      rule: Schema.Number,
      target: Schema.String,
      why: Schema.String,
    }),
  ),
  entries: Schema.optional(Schema.Array(EntryRef)),
});

const Rule = Schema.Struct({
  via: Schema.Literals(["grant", "ssh"]),
  index: Schema.Number,
  src: Schema.Array(Schema.String),
  dst: Schema.Array(Schema.String),
  ip: Schema.optional(Schema.Array(Schema.String)),
  app: Schema.optional(Schema.Array(Schema.String)),
  action: Schema.optional(Schema.String),
  users: Schema.optional(Schema.Array(Schema.String)),
  line: Schema.optional(Schema.Number),
  text: Schema.String,
  reach: Schema.Number,
  sources: Schema.Number,
  targets: Schema.Number,
});

const NodeAttr = Schema.Struct({
  index: Schema.Number,
  target: Schema.Array(Schema.String),
  attr: Schema.Array(Schema.String),
  line: Schema.optional(Schema.Number),
  text: Schema.String,
});

const Capability = Schema.Struct({
  from: Schema.String,
  to: Schema.String,
  rule: Schema.Number,
  src: Schema.String,
  dst: Schema.String,
  name: Schema.String,
  values: Schema.Array(Schema.Unknown),
});

const Entry = Schema.Struct({
  section: EntrySection,
  key: Schema.String,
  line: Schema.optional(Schema.Number),
  text: Schema.String,
});

const Issue = Schema.Struct({
  kind: Schema.Literals([
    "via-not-evaluated",
    "posture-not-evaluated",
    "legacy-acls",
    "bad-port-spec",
    "unknown-selector",
  ]),
  severity: Schema.Literals(["info", "warn"]),
  title: Schema.String,
  detail: Schema.String,
  rules: Schema.Array(
    Schema.Struct({
      via: Schema.Literals(["grant", "ssh"]),
      index: Schema.Number,
      line: Schema.optional(Schema.Number),
    }),
  ),
});
export type GraphIssue = typeof Issue.Type;

// What a preview changes
// against the live policy (`src/ui/previews/changes/diff.ts`).
const EdgeSide = Schema.Struct({
  from: Schema.String,
  to: Schema.String,
  /** The strongest kind, as the canvas draws the pair. */
  kind: Edge.fields.kind,
  kinds: Schema.Array(Edge.fields.kind),
  ports: Schema.Array(Schema.String),
  label: Schema.String,
});

const RuleRef = Schema.Struct({
  via: Schema.Literals(["grant", "ssh"]),
  index: Schema.Number,
  line: Schema.optional(Schema.Number),
  text: Schema.String,
});

const GraphDiff = Schema.Struct({
  /** Directed pairs: gained, lost, or kept with other kinds or ports. */
  edges: Schema.Struct({
    added: Schema.Array(EdgeSide),
    removed: Schema.Array(EdgeSide),
    changed: Schema.Array(
      Schema.Struct({
        from: Schema.String,
        to: Schema.String,
        before: EdgeSide,
        after: EdgeSide,
        portsAdded: Schema.Array(Schema.String),
        portsRemoved: Schema.Array(Schema.String),
      }),
    ),
  }),
  rules: Schema.Struct({
    added: Schema.Array(RuleRef),
    removed: Schema.Array(RuleRef),
    changed: Schema.Array(Schema.Struct({ before: RuleRef, after: RuleRef })),
  }),
  /** Per node, the pairs it gained, lost or changed each way (hosting lines aside). */
  nodes: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      outGained: Schema.Number,
      outLost: Schema.Number,
      outChanged: Schema.Number,
      inGained: Schema.Number,
      inLost: Schema.Number,
      inChanged: Schema.Number,
    }),
  ),
});
export type GraphDiff = typeof GraphDiff.Type;

/**
 * The schema of `Graph` (src/graph.ts) as it crosses the wire: what
 * `/api/graph` answers and the browser's query decodes. Optional keys accept both a missing key and
 * `undefined`, since JSON drops the latter. `Graph` is assignable to it.
 */
export const GraphData = Schema.Struct({
  tailnet: Schema.String,
  takenAt: Schema.String,
  people: Schema.Array(
    Schema.Struct({ login: Schema.String, name: Schema.String }),
  ),
  nodes: Schema.Array(Node),
  edges: Schema.Array(Edge),
  rules: Schema.Array(Rule),
  nodeAttrs: Schema.Array(NodeAttr),
  /** Application capabilities by grant, holder and target; never network access. */
  capabilities: Schema.Array(Capability),
  entries: Schema.Array(Entry),
  /** The policy file as written, when the snapshot recorded it. */
  policyText: Schema.optional(Schema.String),
  /** What the evaluation could not read, warnings first. */
  issues: Schema.Array(Issue),
  /** With `?preview=`, what the preview changes against the live policy. */
  diff: Schema.optional(GraphDiff),
});
export type GraphData = typeof GraphData.Type;
