import { inPrefix } from "./addresses.ts";
import { INTERNET, type Target } from "./grants.ts";
import { isAllPorts, type PortRule } from "./policy.ts";
import type { Device } from "./snapshot.ts";

/**
 * What a selector names, for the derivation chain: a source identity
 * (`user`, `group`, `autogroup`, `tag`) or a destination (`tag`,
 * `host` alias, `address`, `service`, `internet`, `self`), or
 * `wildcard` (`*`).
 */
export type SelectorKind =
  | "wildcard"
  | "user"
  | "group"
  | "autogroup"
  | "tag"
  | "host"
  | "address"
  | "service"
  | "internet"
  | "self";

/**
 * What explaining a match needs: the admin logins, host aliases and groups.
 */
export type WhyContext = {
  admins: Set<string>;
  hosts: Record<string, string>;
  groups: Record<string, string[]>;
};

/**
 * Classifies a selector as the policy writes it.
 */
export const selectorKind = (
  selector: string,
  hosts: Record<string, string>,
): SelectorKind => {
  if (selector === "*") return "wildcard";
  if (selector === "autogroup:self") return "self";
  if (selector === INTERNET) return "internet";
  if (selector.startsWith("autogroup:")) return "autogroup";
  if (selector.startsWith("tag:")) return "tag";
  if (selector.startsWith("group:")) return "group";
  if (selector.startsWith("svc:")) return "service";
  if (selector.includes("@")) return "user";
  if (hosts[selector] !== undefined) return "host";
  return "address";
};

const tagsText = (tags: string[]) => tags.join(", ");

/**
 * Why an address selector (host alias or prefix) holds one of these IPs.
 */
const addressWhy = (
  selector: string,
  ips: string[],
  context: WhyContext,
): string => {
  const alias = context.hosts[selector];
  const prefix = alias ?? selector;
  const ip = ips.find((candidate) => inPrefix(candidate, prefix)) ?? ips[0];
  if (alias === undefined) return `${prefix} holds ${ip}`;
  return alias === ip || alias === `${ip}/32`
    ? `host alias for ${ip}`
    : `host alias ${alias}, which holds ${ip}`;
};

/**
 * Why a source-style selector names this device.
 */
const deviceWhy = (
  selector: string,
  device: Device,
  context: WhyContext,
): string => {
  const kind = selectorKind(selector, context.hosts);
  if (kind === "wildcard") return "* names every device";
  if (selector === "autogroup:tagged")
    return `tagged device (${tagsText(device.tags)})`;
  if (selector === "autogroup:admin")
    return `owned by ${device.owner}, a tailnet admin`;
  if (selector === "autogroup:member")
    return `untagged, owned by member ${device.owner}`;
  if (kind === "tag") {
    const others = device.tags.filter((tag) => tag !== selector);
    return `carries ${selector}${others.length ? ` (also ${tagsText(others)})` : ""}`;
  }
  if (kind === "group") return `owner ${device.owner} is in ${selector}`;
  if (kind === "user") return `untagged, owned by ${selector}`;
  if (kind === "host" || kind === "address")
    return addressWhy(selector, device.ips, context);
  return `matched ${selector}`;
};

/**
 * Why a grant's or SSH rule's source selector names this device, in a
 * short phrase for the derivation chain.
 */
export const sourceWhy = (
  selector: string,
  device: Device,
  context: WhyContext,
): string => deviceWhy(selector, device, context);

/**
 * Why a destination selector names this target for traffic from
 * `source`, in a short phrase for the derivation chain.
 */
export const targetWhy = (
  selector: string,
  target: Target,
  source: Device,
  context: WhyContext,
): string => {
  if (target.kind === "internet") return "exit-node traffic to the Internet";
  const kind = selectorKind(selector, context.hosts);
  if (target.kind === "service") {
    const { service } = target;
    if (kind === "wildcard") return "* names every Service too";
    if (kind === "service") return "names this Service";
    if (kind === "tag") return `Service carries ${selector}`;
    return addressWhy(selector, service.ips, context);
  }
  if (kind === "self") return `owned by ${source.owner}, like the source`;
  return deviceWhy(selector, target.device, context);
};

/**
 * Whether rule `a` admits everything rule `b` does.
 */
const ruleCovers = (a: PortRule, b: PortRule): boolean => {
  if (a.proto !== "*" && a.proto !== b.proto) return false;
  return a.low <= b.low && b.high <= a.high;
};

/**
 * Whether port rules `a` admit everything rules `b` do, rule by rule.
 * Ranges are not merged, so `1-10` plus `11-20` does not cover `5-15`.
 */
export const covers = (a: PortRule[], b: PortRule[]): boolean =>
  b.every((rb) => a.some((ra) => ruleCovers(ra, rb)));

/**
 * One rule's part in an edge: its ports (empty for SSH) and how many
 * (source, target) pairs it grants across the whole tailnet.
 */
export type Contribution = {
  rule: number;
  ports: PortRule[];
  reach: number;
};

/**
 * Where a contribution ranks among an edge's rules: `broadest` marks the
 * one that admits the most here, `coveredBy` the broadest rule's index
 * when that rule alone admits everything this one does on this edge.
 */
export type Rank = {
  index: number;
  broadest: boolean;
  coveredBy: number | undefined;
};

const isEvery = isAllPorts;

/**
 * Orders the rules behind one edge, broadest first: every port before
 * some, then the one covering the most of the others, then the one that
 * reaches the most pairs tailnet-wide, then policy order. Returns each
 * contribution's input index with its rank.
 */
export const rankContributions = (items: Contribution[]): Rank[] => {
  const coverCount = items.map(
    (item, i) =>
      items.filter((other, j) => i !== j && covers(item.ports, other.ports))
        .length,
  );
  const order = items
    .map((_, index) => index)
    .sort((x, y) => {
      const a = items[x]!;
      const b = items[y]!;
      return (
        Number(isEvery(b.ports)) - Number(isEvery(a.ports)) ||
        coverCount[y]! - coverCount[x]! ||
        b.reach - a.reach ||
        a.rule - b.rule
      );
    });
  const top = items[order[0] ?? 0];
  return order.map((index, position) => {
    const item = items[index]!;
    const covered =
      position > 0 &&
      item.ports.length > 0 &&
      top !== undefined &&
      top.rule !== item.rule &&
      covers(top.ports, item.ports);
    return {
      index,
      broadest: position === 0,
      coveredBy: covered ? top.rule : undefined,
    };
  });
};
