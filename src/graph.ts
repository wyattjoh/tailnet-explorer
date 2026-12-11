import { Schema } from "effect";
import {
  evaluate,
  FUNNEL_PORTS,
  funnelAllowed,
  hostingEntries,
  INTERNET,
  targetsOf,
  type Access,
  type Capability,
  type EvaluationIssue,
  type IssueKind,
  type PolicyEntry,
} from "./grants.ts";
import {
  formatPortRule,
  Grant,
  isAllPorts,
  sortRules,
  type PortRule,
} from "./policy.ts";
import { locateRules, type RuleSource } from "./rule-source.ts";
import type { Device, Service, Snapshot } from "./snapshot.ts";
import {
  rankContributions,
  selectorKind,
  sourceWhy,
  targetWhy,
  type SelectorKind,
  type WhyContext,
} from "./why.ts";

/**
 * Node colour families: untagged admin-owned devices, tagged devices,
 * Tailscale Services, and everything else (other users' devices and the
 * Internet).
 */
export type Family = "admin" | "tagged" | "service" | "other";

/** A labelled value for the details card. */
export type GraphField = { name: string; value: string };

/**
 * A device, Service or the Internet. Device IDs are MagicDNS labels,
 * Service IDs `svc:<name>`, and the Internet is `autogroup:internet`.
 * `type` picks the icon: the device's OS, `Service` or `Internet`.
 */
export type GraphNode = {
  id: string;
  name: string;
  kind: "device" | "service" | "internet";
  family: Family;
  type: string;
  status: "online" | "offline" | "service" | "internet";
  tags: string[];
  owner: string | undefined;
  os: string | undefined;
  /** The first tailnet (or virtual) IP, IPv4 first. */
  address: string | undefined;
  lastSeen?: string;
  /** ISO time the node key expires. */
  expires?: string;
  keyExpiryDisabled?: boolean;
  updateAvailable?: boolean;
  clientVersion?: string;
  authorized?: boolean;
  /** Enabled non-exit routes (a subnet router). */
  subnetRoutes?: string[];
  /** The device the snapshot was taken on. */
  self?: boolean;
  fields: GraphField[];
};

/**
 * Why an edge exists, as a derivation chain: a grant or SSH rule (its index
 * in the policy's `grants` or `ssh`), the selector that matched each end
 * with its kind and a phrase saying why it matched, and the rule's ports
 * (grants only). An edge's reasons come broadest first: `broadest` marks
 * the first, and `coveredBy` names the broadest rule when it alone admits
 * everything this one does on this edge.
 */
export type GraphReason = {
  via: "grant" | "ssh";
  rule: number;
  src: string;
  srcKind: SelectorKind;
  srcWhy: string;
  dst: string;
  dstKind: SelectorKind;
  dstWhy: string;
  ports: string[];
  broadest: boolean;
  coveredBy?: number;
};

/**
 * What one device can reach on another node, merged over every grant:
 * `all` (every port and protocol), `ports` (some), `service` (a
 * Tailscale Service), `internet` (exit-node traffic), `ssh` (a Tailscale
 * SSH rule), `hosts` (a Service to the device that serves it) or `funnel`
 * (the Internet to a device `nodeAttrs` let publish over Funnel; `funnel`
 * names the entry, and no grant governs it). `entries` names the keyed
 * policy entries behind a line no rule draws: a hosting line's
 * `autoApprovers.services` member (none when approved by hand),
 * an exit-node line's `autoApprovers.exitNode`.
 */
export type GraphEdge = {
  from: string;
  to: string;
  kind: "all" | "ports" | "service" | "internet" | "ssh" | "hosts" | "funnel";
  label: string;
  /** Port rules as the policy writes them (`*`, `443`, `tcp:22`). */
  ports: string[];
  reasons: GraphReason[];
  funnel?: GraphFunnel;
  entries?: PolicyEntry[];
};

/** A keyed policy entry as written (`line` when the snapshot recorded the file). */
export type GraphEntry = PolicyEntry & { line?: number; text: string };

/**
 * Why a device may publish over Funnel: the `nodeAttrs` entry (its index),
 * the target selector that names the device, and why.
 */
export type GraphFunnel = { rule: number; target: string; why: string };

/**
 * A `nodeAttrs` entry that grants `funnel`, as written.
 */
export type GraphNodeAttr = {
  index: number;
  target: string[];
  attr: string[];
  line?: number;
  text: string;
};

/**
 * A grant or SSH rule as written, for the details card: its selectors, its
 * source text (`line` in `policy.hujson`, when the snapshot recorded the
 * file) and how far it reaches tailnet-wide: the (source, target) pairs it
 * grants and the distinct sources and targets among them.
 */
export type GraphRule = {
  via: "grant" | "ssh";
  index: number;
  src: string[];
  dst: string[];
  ip?: string[];
  /** A grant's application capability names. */
  app?: string[];
  action?: string;
  users?: string[];
  line?: number;
  text: string;
  reach: number;
  sources: number;
  targets: number;
};

/** The transport-neutral graph `/api/graph` returns. */
export type Graph = {
  tailnet: string;
  /** When the snapshot was read; relative-time decisions measure from it. */
  takenAt: string;
  /** Members by login, for showing an owner by name. */
  people: { login: string; name: string }[];
  nodes: GraphNode[];
  edges: GraphEdge[];
  rules: GraphRule[];
  nodeAttrs: GraphNodeAttr[];
  /**
   * The application capabilities grants give, one per (grant, holder,
   * target, name); they draw no lines and count toward no reach.
   */
  capabilities: GraphCapability[];
  /** The `tagOwners` and `autoApprovers` entries edges point at. */
  entries: GraphEntry[];
  /** The policy file as written, which rules' `line` index into. */
  policyText: string | undefined;
  /** What the evaluation could not read, warnings first; empty when it read everything. */
  issues: GraphIssue[];
};

/**
 * An application capability a grant gives `from` on `to`: the grant's
 * index, the selectors that matched, the capability's name and its values.
 */
export type GraphCapability = Capability;

/**
 * Something the evaluation could not read: `info` when the graph is still
 * right, `warn` when it may be wrong or the policy likely has a mistake.
 */
export type GraphIssue = {
  kind: IssueKind;
  severity: "info" | "warn";
  /** One line saying what happened. */
  title: string;
  /** What it means for the graph. */
  detail: string;
  /** The rules it came from, with the line each starts on when the file was recorded. */
  rules: { via: "grant" | "ssh"; index: number; line?: number }[];
};

const ISSUE_TEXT: Record<
  IssueKind,
  (subject: string) => Pick<GraphIssue, "severity" | "title" | "detail">
> = {
  "via-not-evaluated": () => ({
    severity: "warn",
    title: "Grant via is ignored",
    detail:
      "The grant is drawn as if via were absent, so reach may be overstated.",
  }),
  "posture-not-evaluated": () => ({
    severity: "warn",
    title: "srcPosture is ignored",
    detail: "Posture conditions are not checked, so reach may be overstated.",
  }),
  "legacy-acls": () => ({
    severity: "warn",
    title: "Legacy acls are not evaluated",
    detail: "Only grants and SSH rules are read, so reach may be understated.",
  }),
  "bad-port-spec": (part) => ({
    severity: "warn",
    title: `Port spec "${part}" does not parse`,
    detail: "It admits nothing; Tailscale would reject it.",
  }),
  "unknown-selector": (selector) => ({
    severity: "warn",
    title: `Unknown selector "${selector}"`,
    detail:
      "It matches nothing: a typo or a selector the explorer does not read.",
  }),
};

/** The evaluation's issues with their severity, text and rule lines, warnings first. */
const graphIssues = (
  issues: EvaluationIssue[],
  rules: GraphRule[],
): GraphIssue[] =>
  issues
    .map((issue): GraphIssue => ({
      kind: issue.kind,
      ...ISSUE_TEXT[issue.kind](issue.subject),
      rules: issue.rules.map((ref) => {
        const line = rules.find(
          (rule) => rule.via === ref.via && rule.index === ref.index,
        )?.line;
        return line === undefined ? ref : { ...ref, line };
      }),
    }))
    .toSorted(
      (a, b) => Number(b.severity === "warn") - Number(a.severity === "warn"),
    );

const firstIp = (ips: string[]) =>
  ips.find((ip) => !ip.includes(":")) ?? ips[0];

const familyOf = (device: Device, admins: Set<string>): Family => {
  if (device.tags.length) return "tagged";
  return admins.has(device.owner) ? "admin" : "other";
};

const deviceNode = (device: Device, admins: Set<string>): GraphNode => ({
  id: device.id,
  name: device.id,
  kind: "device",
  family: familyOf(device, admins),
  type: device.os || "unknown",
  status: device.online ? "online" : "offline",
  tags: device.tags,
  owner: device.tags.length || !device.owner ? undefined : device.owner,
  os: device.os || undefined,
  address: firstIp(device.ips),
  ...(device.lastSeen ? { lastSeen: device.lastSeen } : {}),
  ...(device.self ? { self: true } : {}),
  ...(device.expires ? { expires: device.expires } : {}),
  ...(device.keyExpiryDisabled !== undefined
    ? { keyExpiryDisabled: device.keyExpiryDisabled }
    : {}),
  ...(device.updateAvailable !== undefined
    ? { updateAvailable: device.updateAvailable }
    : {}),
  ...(device.clientVersion ? { clientVersion: device.clientVersion } : {}),
  ...(device.authorized !== undefined ? { authorized: device.authorized } : {}),
  ...(device.subnetRoutes?.length ? { subnetRoutes: device.subnetRoutes } : {}),
  fields: [
    { name: "Hostname", value: device.hostName || "unknown" },
    { name: "MagicDNS", value: device.dnsName },
    { name: "Tailnet IPs", value: device.ips.join(", ") || "unknown" },
    { name: "OS", value: device.os || "unknown" },
    {
      name: device.tags.length ? "Tags" : "Owner",
      value: device.tags.length
        ? device.tags.join(", ")
        : device.owner || "unknown",
    },
    {
      name: "Status",
      value: device.online
        ? "online"
        : device.lastSeen
          ? `offline, last seen ${device.lastSeen}`
          : "offline",
    },
    ...(device.exitNode ? [{ name: "Exit node", value: "offered" }] : []),
  ],
});

const serviceNode = (service: Service, tailnet: string): GraphNode => {
  const magicDns = `${service.name.replace(/^svc:/, "")}.${tailnet}`;
  const endpoints = service.ports.flatMap((port) => {
    const match = /^tcp:(\d+)$/.exec(port);
    return match ? [`${magicDns}:${match[1]}`] : [];
  });
  return {
    id: service.name,
    name: service.name,
    kind: "service",
    family: "service",
    type: "Service",
    status: "service",
    tags: service.tags,
    owner: undefined,
    os: undefined,
    address: firstIp(service.ips),
    fields: [
      { name: "Service", value: service.name },
      { name: "Hostname", value: magicDns },
      { name: "MagicDNS", value: magicDns },
      { name: "Tailnet IPs", value: service.ips.join(", ") || "unknown" },
      { name: "Virtual IPs", value: service.ips.join(", ") || "unknown" },
      ...(endpoints.length
        ? [{ name: "Service endpoint", value: endpoints.join(", ") }]
        : []),
      ...(service.ports.length
        ? [{ name: "Service ports", value: service.ports.join(", ") }]
        : []),
      { name: "Hosted on", value: service.hosts.join(", ") || "unknown" },
      ...(service.tags.length
        ? [{ name: "Tags", value: service.tags.join(", ") }]
        : []),
    ],
  };
};

const INTERNET_NODE: GraphNode = {
  id: INTERNET,
  name: "Internet",
  kind: "internet",
  family: "other",
  type: "Internet",
  status: "internet",
  tags: [],
  owner: undefined,
  os: undefined,
  address: undefined,
  fields: [
    {
      name: "Reached through",
      value: "an exit node, for devices granted autogroup:internet",
    },
  ],
};

/** Explains an access group's rules, ranked broadest first. */
type Explain = (group: Access[]) => GraphReason[];

const ruleKey = (via: string, rule: number) => `${via}:${rule}`;

/** How far each rule reaches: pairs, distinct sources and targets. */
const reachOf = (accesses: Access[]) => {
  const reach = new Map<
    string,
    { pairs: number; sources: Set<string>; targets: Set<string> }
  >();
  for (const access of accesses) {
    const key = ruleKey(access.via, access.rule);
    const entry = reach.get(key) ?? {
      pairs: 0,
      sources: new Set<string>(),
      targets: new Set<string>(),
    };
    entry.pairs++;
    entry.sources.add(access.from);
    entry.targets.add(access.to);
    reach.set(key, entry);
  }
  return reach;
};

const explainer = (
  snapshot: Snapshot,
  reach: ReturnType<typeof reachOf>,
): Explain => {
  const context: WhyContext = {
    admins: new Set(snapshot.admins),
    hosts: snapshot.policy.hosts ?? {},
    groups: snapshot.policy.groups ?? {},
  };
  const devices = new Map(
    snapshot.devices.map((device) => [device.id, device]),
  );
  const targets = new Map(
    targetsOf(snapshot).map((target) => [target.id, target]),
  );
  return (group) => {
    const ranks = rankContributions(
      group.map((access) => ({
        rule: access.rule,
        ports: access.via === "grant" ? access.ports : [],
        reach: reach.get(ruleKey(access.via, access.rule))?.pairs ?? 0,
      })),
    );
    return ranks.map(({ index, broadest, coveredBy }): GraphReason => {
      const access = group[index]!;
      const source = devices.get(access.from)!;
      const target = targets.get(access.to)!;
      return {
        via: access.via,
        rule: access.rule,
        src: access.src,
        srcKind: selectorKind(access.src, context.hosts),
        srcWhy: sourceWhy(access.src, source, context),
        dst: access.dst,
        dstKind: selectorKind(access.dst, context.hosts),
        dstWhy: targetWhy(access.dst, target, source, context),
        ports:
          access.via === "grant"
            ? sortRules(access.ports).map(formatPortRule)
            : [],
        broadest,
        ...(coveredBy === undefined ? {} : { coveredBy }),
      };
    });
  };
};

const encodeGrant = Schema.encodeSync(Grant);

/** A rule's text as written, or its JSON when the file was not recorded. */
const ruleSource = (
  found: RuleSource | undefined,
  rule: unknown,
): Pick<GraphRule, "line" | "text"> =>
  found
    ? { line: found.line, text: found.text }
    : { text: JSON.stringify(rule, null, 2) };

const pairKey = (from: string, to: string) => `${from}\n${to}`;

const groupByPair = (accesses: Access[]): Access[][] => {
  const groups = new Map<string, Access[]>();
  for (const access of accesses) {
    const key = pairKey(access.from, access.to);
    groups.set(key, [...(groups.get(key) ?? []), access]);
  }
  return [...groups.values()];
};

/** One network edge per device pair, merging every grant between them. */
const networkEdge = (
  group: Access[],
  kindOf: Map<string, GraphNode["kind"]>,
  explain: Explain,
): GraphEdge => {
  const [{ from, to }] = group as [Access, ...Access[]];
  const rules = sortRules(
    group.flatMap((access): PortRule[] =>
      access.via === "grant" ? access.ports : [],
    ),
  );
  const all = isAllPorts(rules);
  const ports = all ? ["*"] : rules.map(formatPortRule);
  const target = kindOf.get(to);
  const kind =
    target === "internet"
      ? "internet"
      : target === "service"
        ? "service"
        : all
          ? "all"
          : "ports";
  return {
    from,
    to,
    kind,
    label:
      kind === "internet" ? "exit node" : all ? "all ports" : ports.join(", "),
    ports,
    reasons: explain(group),
  };
};

/** One SSH edge per device pair: its login users, check mode marked. */
const sshEdge = (group: Access[], explain: Explain): GraphEdge => {
  const [{ from, to }] = group as [Access, ...Access[]];
  const users = new Set<string>();
  let check = false;
  for (const access of group) {
    if (access.via !== "ssh") continue;
    for (const user of access.users) users.add(user);
    if (access.action === "check") check = true;
  }
  return {
    from,
    to,
    kind: "ssh",
    label: `ssh ${[...users].sort().join(", ")}${check ? " (check)" : ""}`,
    ports: [],
    reasons: explain(group),
  };
};

/**
 * Evaluates a snapshot into the explorer's graph: a node per device, per
 * Service and for the Internet; an edge per device pair for network
 * grants, another for SSH rules, and one from each Service to the device
 * hosting it. Every edge keeps the rules behind it.
 */
export const buildGraph = (snapshot: Snapshot): Graph => {
  const admins = new Set(snapshot.admins);
  const { accesses, capabilities, issues } = evaluate(snapshot);
  const reach = reachOf(accesses);
  const explain = explainer(snapshot, reach);
  const sources = snapshot.policyText
    ? locateRules(snapshot.policyText)
    : locateRules("");
  const reachFields = (via: string, index: number) => {
    const entry = reach.get(ruleKey(via, index));
    return {
      reach: entry?.pairs ?? 0,
      sources: entry?.sources.size ?? 0,
      targets: entry?.targets.size ?? 0,
    };
  };
  const nodes = [
    ...snapshot.devices
      .map((device) => deviceNode(device, admins))
      .sort((a, b) => a.name.localeCompare(b.name)),
    ...snapshot.services
      .map((service) => serviceNode(service, snapshot.tailnet))
      .sort((a, b) => a.name.localeCompare(b.name)),
    INTERNET_NODE,
  ];
  const kindOf = new Map(nodes.map((node) => [node.id, node.kind]));
  const ids = new Set(snapshot.devices.map((device) => device.id));
  const grants = groupByPair(
    accesses.filter((access) => access.via === "grant"),
  ).map((group) => networkEdge(group, kindOf, explain));
  const ssh = groupByPair(
    accesses.filter((access) => access.via === "ssh"),
  ).map((group) => sshEdge(group, explain));
  const devicesById = new Map(snapshot.devices.map((d) => [d.id, d]));
  const hostedBy = hostingEntries(snapshot);
  const hosting = snapshot.services.flatMap((service): GraphEdge[] =>
    service.hosts
      .filter((host) => ids.has(host))
      .map((host) => ({
        from: service.name,
        to: host,
        kind: "hosts",
        label: "hosted on",
        ports: [],
        reasons: [],
        entries: hostedBy(service, devicesById.get(host)!),
      })),
  );
  const exitNode: PolicyEntry[] = snapshot.policy.autoApprovers?.exitNode
    ? [{ section: "autoApprovers.exitNode", key: "exitNode" }]
    : [];
  const network = grants.map((edge) =>
    edge.kind === "internet" && exitNode.length
      ? { ...edge, entries: exitNode }
      : edge,
  );
  const rules: GraphRule[] = [
    ...(snapshot.policy.grants ?? []).map((grant, index): GraphRule => ({
      via: "grant",
      index,
      src: grant.src,
      dst: grant.dst,
      ...(grant.ip ? { ip: grant.ip.map((spec) => spec.text) } : {}),
      ...(grant.app ? { app: Object.keys(grant.app) } : {}),
      ...ruleSource(sources.grants[index], encodeGrant(grant)),
      ...reachFields("grant", index),
    })),
    ...(snapshot.policy.ssh ?? []).map((ssh, index): GraphRule => ({
      via: "ssh",
      index,
      src: ssh.src,
      dst: ssh.dst,
      action: ssh.action,
      users: ssh.users,
      ...ruleSource(sources.ssh[index], ssh),
      ...reachFields("ssh", index),
    })),
  ];
  const whyContext: WhyContext = {
    admins,
    hosts: snapshot.policy.hosts ?? {},
    groups: snapshot.policy.groups ?? {},
  };
  const funnel = funnelAllowed(snapshot).map(
    ({ device, rule, target }): GraphEdge => ({
      from: INTERNET,
      to: device,
      kind: "funnel",
      label: `funnel ${FUNNEL_PORTS.map((port) => port.slice(4)).join(", ")}`,
      ports: FUNNEL_PORTS,
      reasons: [],
      funnel: {
        rule,
        target,
        why: sourceWhy(target, devicesById.get(device)!, whyContext),
      },
    }),
  );
  const nodeAttrs = (snapshot.policy.nodeAttrs ?? []).flatMap(
    (entry, index): GraphNodeAttr[] =>
      entry.attr?.includes("funnel")
        ? [
            {
              index,
              target: entry.target,
              attr: entry.attr,
              ...ruleSource(sources.nodeAttrs[index], entry),
            },
          ]
        : [],
  );
  const entries: GraphEntry[] = [
    ...Object.entries(snapshot.policy.tagOwners ?? {}).map(
      ([key, owners]): GraphEntry => ({
        section: "tagOwners",
        key,
        ...ruleSource(
          sources.tagOwners.find((entry) => entry.key === key),
          { [key]: owners },
        ),
      }),
    ),
    ...Object.entries(snapshot.policy.autoApprovers?.services ?? {}).map(
      ([key, approvers]): GraphEntry => ({
        section: "autoApprovers.services",
        key,
        ...ruleSource(
          sources.serviceApprovers.find((entry) => entry.key === key),
          { [key]: approvers },
        ),
      }),
    ),
    ...(snapshot.policy.autoApprovers?.exitNode
      ? [
          {
            section: "autoApprovers.exitNode" as const,
            key: "exitNode",
            ...ruleSource(sources.exitNode, {
              exitNode: snapshot.policy.autoApprovers.exitNode,
            }),
          },
        ]
      : []),
  ];
  return {
    tailnet: snapshot.tailnet,
    takenAt: snapshot.takenAt,
    people: snapshot.people,
    nodes,
    edges: [...network, ...ssh, ...hosting, ...funnel],
    rules,
    nodeAttrs,
    capabilities,
    entries,
    policyText: snapshot.policyText,
    issues: graphIssues(issues, rules),
  };
};
