import { inPrefix, isAddress } from "./addresses.ts";
import { admits, type Grant, type PortRule } from "./policy.ts";
import type { Device, Service, Snapshot } from "./snapshot.ts";

/** The ID of the one Internet destination (exit-node traffic). */
export const INTERNET = "autogroup:internet";

/** Where a grant can lead: a device, a Service or the Internet. */
export type Target =
  | { kind: "device"; id: string; device: Device }
  | { kind: "service"; id: string; service: Service }
  | { kind: "internet"; id: typeof INTERNET };

/**
 * One reason `from` can reach `to`: a grant (by its index in the policy's
 * `grants`) or an SSH rule (by its index in `ssh`), with the source and
 * destination selectors that matched. A grant carries its port rules; an
 * SSH rule its action and users (Tailscale SSH also needs a grant on 22).
 */
export type Access =
  | {
      via: "grant";
      from: string;
      to: string;
      rule: number;
      src: string;
      dst: string;
      ports: PortRule[];
    }
  | {
      via: "ssh";
      from: string;
      to: string;
      rule: number;
      src: string;
      dst: string;
      action: string;
      users: string[];
    };

/**
 * An application capability a grant gives `from` on `to` (by the grant's
 * index in the policy's `grants`), with the selectors that matched, the
 * capability's name and its values as written. It is not network access.
 */
export type Capability = {
  from: string;
  to: string;
  rule: number;
  src: string;
  dst: string;
  name: string;
  values: unknown[];
};

/** A grant or SSH rule, by its index in the policy's `grants` or `ssh`. */
export type IssueRule = { via: "grant" | "ssh"; index: number };

/** What the evaluation could not read. */
export type IssueKind =
  | "via-not-evaluated"
  | "posture-not-evaluated"
  | "legacy-acls"
  | "bad-port-spec"
  | "unknown-selector";

/**
 * Something the evaluation could not read, once per kind and `subject` (the
 * selector or port spec part, empty for the kinds without one), with the
 * rules it came from in policy order (none for legacy `acls`).
 */
export type EvaluationIssue = {
  kind: IssueKind;
  subject: string;
  rules: IssueRule[];
};

/**
 * Every access and application capability the policy grants, plus what it
 * could not read: as labels, and as issues.
 */
export type Evaluation = {
  accesses: Access[];
  capabilities: Capability[];
  unsupported: string[];
  issues: EvaluationIssue[];
};

/** What selector matching needs besides the selector and the device. */
type Context = {
  admins: Set<string>;
  hosts: Record<string, string>;
  groups: Record<string, string[]>;
  unsupported: Set<string>;
  /** The rule being evaluated, which the issues it raises name. */
  rule: IssueRule | null;
  issues: Map<string, EvaluationIssue>;
};

const TAGGED_OWNER = "tagged-devices";

const isTagged = (device: Device) => device.tags.length > 0;

/** A user identity: untagged and owned by this login. */
const ownedBy = (device: Device, login: string) =>
  !isTagged(device) && device.owner === login;

const contextOf = (snapshot: Snapshot): Context => ({
  admins: new Set(snapshot.admins),
  hosts: snapshot.policy.hosts ?? {},
  groups: snapshot.policy.groups ?? {},
  unsupported: new Set(),
  rule: null,
  issues: new Map(),
});

/**
 * Records what the evaluation could not read: its `unsupported` label, and
 * the issue of this kind and subject, naming the rule being evaluated.
 */
const flag = (
  context: Context,
  label: string,
  kind: IssueKind,
  subject = "",
) => {
  context.unsupported.add(label);
  const key = `${kind}:${subject}`;
  const issue = context.issues.get(key) ?? { kind, subject, rules: [] };
  context.issues.set(key, issue);
  const { rule } = context;
  if (
    rule !== null &&
    !issue.rules.some((r) => r.via === rule.via && r.index === rule.index)
  )
    issue.rules.push(rule);
};

/** A host alias's or literal address's prefix, if the selector is one. */
const addressOf = (selector: string, context: Context) => {
  const alias = context.hosts[selector];
  if (alias !== undefined) return alias;
  return isAddress(selector) ? selector : undefined;
};

const atAddress = (ips: string[], prefix: string) =>
  ips.some((ip) => inPrefix(ip, prefix));

/**
 * Whether a selector names this device as a source or destination.
 * User, group, `autogroup:member` and `autogroup:admin` rules never apply
 * to tagged devices.
 */
const matchesDevice = (
  selector: string,
  device: Device,
  context: Context,
): boolean => {
  if (selector === "*") return true;
  if (selector === "autogroup:tagged") return isTagged(device);
  if (selector === "autogroup:member")
    return !isTagged(device) && device.owner !== TAGGED_OWNER;
  if (selector === "autogroup:admin")
    return !isTagged(device) && context.admins.has(device.owner);
  if (selector.startsWith("tag:")) return device.tags.includes(selector);
  if (selector.startsWith("group:"))
    return (context.groups[selector] ?? []).some((login) =>
      ownedBy(device, login),
    );
  if (selector.includes("@")) return ownedBy(device, selector);
  const address = addressOf(selector, context);
  if (address !== undefined) return atAddress(device.ips, address);
  flag(context, selector, "unknown-selector", selector);
  return false;
};

/**
 * Whether a destination selector names this target, for traffic from
 * `source` (`autogroup:self` means the source owner's own devices).
 */
const matchesTarget = (
  selector: string,
  target: Target,
  source: Device,
  context: Context,
): boolean => {
  if (target.kind === "internet") return selector === INTERNET;
  if (selector === INTERNET) return false;
  if (target.kind === "service") {
    const { service } = target;
    if (selector === "*") return true;
    if (selector.startsWith("svc:")) return selector === service.name;
    if (selector.startsWith("tag:")) return service.tags.includes(selector);
    const address = addressOf(selector, context);
    return address !== undefined && atAddress(service.ips, address);
  }
  if (selector.startsWith("svc:")) return false;
  if (selector === "autogroup:self")
    return !isTagged(source) && ownedBy(target.device, source.owner);
  return matchesDevice(selector, target.device, context);
};

/** The ports Funnel can publish to the public Internet. */
export const FUNNEL_PORTS = ["tcp:443", "tcp:8443", "tcp:10000"];

/**
 * A device a `nodeAttrs` entry lets publish over Funnel: the entry's index
 * and the target selector that named it. Whether it does publish lives in
 * the node's serve config, which neither the policy nor the Tailscale API
 * shows.
 */
export type FunnelAllow = { device: string; rule: number; target: string };

/**
 * Every device the policy's `nodeAttrs` grant the `funnel` attribute,
 * by the first entry and target selector that names it.
 */
export const funnelAllowed = (snapshot: Snapshot): FunnelAllow[] => {
  const context = contextOf(snapshot);
  const entries = snapshot.policy.nodeAttrs ?? [];
  return snapshot.devices.flatMap((device): FunnelAllow[] => {
    for (const [rule, entry] of entries.entries()) {
      if (!entry.attr?.includes("funnel")) continue;
      const target = entry.target.find((selector) =>
        matchesDevice(selector, device, context),
      );
      if (target) return [{ device: device.id, rule, target }];
    }
    return [];
  });
};

/**
 * A keyed policy entry: a `tagOwners` or `autoApprovers.services` member,
 * or `autoApprovers.exitNode` (key `exitNode`).
 */
export type PolicyEntry = {
  section: "tagOwners" | "autoApprovers.services" | "autoApprovers.exitNode";
  key: string;
};

/** Whether an `autoApprovers.services` key names this Service: its name, one of its tags, or a `*` pattern. */
const namesService = (key: string, service: Service) =>
  key === service.name ||
  service.tags.includes(key) ||
  (key.endsWith("*") && service.name.startsWith(key.slice(0, -1)));

/**
 * The policy entries behind a device hosting a Service: the
 * `autoApprovers.services` members that name the Service and whose
 * approvers name the host; none when it was approved by hand.
 */
export const hostingEntries = (snapshot: Snapshot) => {
  const context = contextOf(snapshot);
  const approvers = Object.entries(
    snapshot.policy.autoApprovers?.services ?? {},
  );
  return (service: Service, host: Device): PolicyEntry[] =>
    approvers
      .filter(
        ([key, selectors]) =>
          namesService(key, service) &&
          selectors.some((selector) => matchesDevice(selector, host, context)),
      )
      .map(([key]): PolicyEntry => ({
        section: "autoApprovers.services",
        key,
      }));
};

/** Every device, Service and the Internet, as targets. */
export const targetsOf = (snapshot: Snapshot): Target[] => [
  ...snapshot.devices.map((device): Target => ({
    kind: "device",
    id: device.id,
    device,
  })),
  ...snapshot.services.map((service): Target => ({
    kind: "service",
    id: service.name,
    service,
  })),
  { kind: "internet", id: INTERNET },
];

const firstMatch = (selectors: string[], test: (s: string) => boolean) =>
  selectors.find(test);

/**
 * Evaluates the policy's grants and SSH rules over the snapshot's devices:
 * one access per (rule, source device, target), naming the selectors that
 * matched. Grants are additive, so nothing here ever removes access. A
 * grant's `app` gives one capability per (rule, source device, device or
 * Service target, capability name), matched the same way; it is never an
 * access, whether or not the grant also has `ip`. `via` and posture
 * conditions are reported as unsupported.
 */
export const evaluate = (snapshot: Snapshot): Evaluation => {
  const context = contextOf(snapshot);
  const targets = targetsOf(snapshot);
  const accesses: Access[] = [];
  const capabilities: Capability[] = [];
  const grants: Grant[] = snapshot.policy.grants ?? [];
  grants.forEach((grant, rule) => {
    context.rule = { via: "grant", index: rule };
    if (grant.via?.length) flag(context, "grant via", "via-not-evaluated");
    if (grant.srcPosture?.length)
      flag(context, "srcPosture", "posture-not-evaluated");
    const app = Object.entries(grant.app ?? {});
    if (!grant.ip?.length && app.length === 0) return;
    for (const spec of grant.ip ?? [])
      for (const part of spec.invalid)
        flag(context, `port spec ${part}`, "bad-port-spec", part);
    const ports = (grant.ip ?? []).flatMap((spec) => spec.rules);
    for (const source of snapshot.devices) {
      const src = firstMatch(grant.src, (s) =>
        matchesDevice(s, source, context),
      );
      if (!src) continue;
      for (const target of targets) {
        const dst = firstMatch(grant.dst, (s) =>
          matchesTarget(s, target, source, context),
        );
        if (!dst) continue;
        const pair = { from: source.id, to: target.id, rule, src, dst };
        if (grant.ip?.length) accesses.push({ via: "grant", ...pair, ports });
        // No application runs on the Internet to read a capability.
        if (target.kind === "internet") continue;
        for (const [name, values] of app)
          capabilities.push({
            ...pair,
            name,
            values: Array.isArray(values) ? values : [values],
          });
      }
    }
  });
  (snapshot.policy.ssh ?? []).forEach((ssh, rule) => {
    context.rule = { via: "ssh", index: rule };
    for (const source of snapshot.devices) {
      const src = firstMatch(ssh.src, (s) => matchesDevice(s, source, context));
      if (!src) continue;
      for (const target of targets) {
        if (target.kind !== "device") continue;
        const dst = firstMatch(ssh.dst, (s) =>
          matchesTarget(s, target, source, context),
        );
        if (dst)
          accesses.push({
            via: "ssh",
            from: source.id,
            to: target.id,
            rule,
            src,
            dst,
            action: ssh.action,
            users: ssh.users,
          });
      }
    }
  });
  context.rule = null;
  if (snapshot.policy.acls?.length) flag(context, "legacy acls", "legacy-acls");
  return {
    accesses,
    capabilities,
    unsupported: [...context.unsupported].sort(),
    issues: [...context.issues.values()],
  };
};

/**
 * Whether the grants let `from` reach `to` over this protocol and port,
 * from an evaluation's accesses.
 */
export const allows = (
  accesses: Access[],
  from: string,
  to: string,
  proto: string,
  port: number,
): boolean =>
  accesses.some(
    (access) =>
      access.via === "grant" &&
      access.from === from &&
      access.to === to &&
      access.ports.some((rule) => admits(rule, proto, port)),
  );
