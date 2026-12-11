import { FAMILY_NAMES, FAMILY_ORDER, ago, plural } from "../directory/model.ts";
import {
  KIND_RANK,
  familyOf,
  linkKind,
  type Bounds,
  type Dir,
  type Edge,
  type Index,
  type Kind,
  type Line,
  type Link,
  type Node,
  type Spot,
} from "./layout.ts";
import type { Trace } from "./lit.ts";

export type Size = { readonly width: number; readonly height: number };

/** Canvas pixels the overlays (controls, legend, minimap) cover at each edge. */
export type Insets = {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
};

/** The room the minimap takes before the canvas has been measured. */
export const DEFAULT_INSETS: Insets = {
  top: 0,
  right: 244,
  bottom: 0,
  left: 0,
};

const NO_INSETS: Insets = { top: 0, right: 0, bottom: 0, left: 0 };

/** Pan and zoom relative to the fitted view: `k` times the fit, `tx`/`ty` in pixels. */
export type Camera = {
  readonly focus: string;
  readonly k: number;
  readonly tx: number;
  readonly ty: number;
};

export type ViewBox = {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
};

export const MIN_ZOOM = 0.3;
export const MAX_ZOOM = 6;
const MAX_FIT = 1.5;

export const homeCamera = (focus: string): Camera => ({
  focus,
  k: 1,
  tx: 0,
  ty: 0,
});

/** The camera for `focus`: a camera left from another focus is the fitted view. */
export const cameraFor = (camera: Camera | null, focus: string): Camera =>
  camera?.focus === focus ? camera : homeCamera(focus);

/**
 * The SVG viewBox for a camera. Its aspect always equals the element's, so a
 * pixel offset in the element maps straight to a world offset. The fitted
 * view frames the bounds in the area the `insets` leave free.
 */
export const viewBoxOf = (
  bounds: Bounds,
  size: Size,
  camera: Camera,
  insets: Insets = NO_INSETS,
): ViewBox => {
  const free = {
    width: Math.max(1, size.width - insets.left - insets.right),
    height: Math.max(1, size.height - insets.top - insets.bottom),
  };
  const fit = Math.min(
    free.width / (bounds.maxX - bounds.minX),
    free.height / (bounds.maxY - bounds.minY),
    MAX_FIT,
  );
  // The free area's centre, from the element's centre.
  const ox = (insets.left - insets.right) / 2;
  const oy = (insets.top - insets.bottom) / 2;
  const scale = fit * camera.k;
  const cx = (bounds.minX + bounds.maxX) / 2;
  const cy = (bounds.minY + bounds.maxY) / 2;
  return {
    x: cx - (size.width / 2 + camera.tx + ox) / scale,
    y: cy - (size.height / 2 + camera.ty + oy) / scale,
    width: size.width / scale,
    height: size.height / scale,
  };
};

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

/** Zooms by `factor` keeping the point under the pointer still; px, py are from the element's centre. */
export const zoomAt = (
  camera: Camera,
  px: number,
  py: number,
  factor: number,
): Camera => {
  const k = clamp(camera.k * factor, MIN_ZOOM, MAX_ZOOM);
  const f = k / camera.k;
  return {
    focus: camera.focus,
    k,
    tx: px - (px - camera.tx) * f,
    ty: py - (py - camera.ty) * f,
  };
};

export const panBy = (camera: Camera, dx: number, dy: number): Camera => ({
  ...camera,
  tx: camera.tx + dx,
  ty: camera.ty + dy,
});

/** The wheel's zoom factor for a scroll of `deltaY` pixels. */
export const wheelFactor = (deltaY: number) => Math.exp(-deltaY * 0.0015);

/**
 * The trail's steps, the opened device first: the walk the user made when the
 * focus is on it, else the device and the focus.
 */
export const trailFor = (
  trail: readonly string[],
  device: string,
  focus: string,
): readonly string[] => {
  if (trail[0] === device) {
    const at = trail.indexOf(focus);
    if (at >= 0) return trail.slice(0, at + 1);
  }
  return focus === device ? [device] : [device, focus];
};

const PAN_SLOP = 4;

/** Whether a press moved far enough to be a pan, so the click that ends it is not a choice. */
export const endedPan = (dragged: number) => dragged > PAN_SLOP;

export const TRAIL_STEPS = 5;

/** The last `TRAIL_STEPS` steps of the trail, and whether earlier ones were left out. */
export const windowTrail = <T>(steps: readonly T[]) => ({
  steps: steps.slice(-TRAIL_STEPS),
  cut: steps.length > TRAIL_STEPS,
});

/** Where stepping back from the focus leads: the trail's previous step, or null for the directory. */
export const backTarget = (
  trail: readonly string[],
  device: string,
  focus: string,
): string | null => {
  const walk = trailFor(trail, device, focus);
  return walk[walk.indexOf(focus) - 1] ?? null;
};

/** The walk after moving the focus to `id`: stepping back to a visited node cuts the rest. */
export const walkTo = (
  trail: readonly string[],
  device: string,
  focus: string,
  id: string,
): readonly string[] => {
  const walk = trailFor(trail, device, focus);
  const at = walk.indexOf(id);
  return at >= 0 ? walk.slice(0, at + 1) : [...walk, id];
};

export type SidebarGroup = {
  readonly family: string;
  readonly title: string;
  readonly nodes: readonly Node[];
};

/** The device list's groups, by family, each sorted by name. */
export const sidebarGroups = (
  nodes: readonly Node[],
): readonly SidebarGroup[] =>
  FAMILY_ORDER.map((family) => ({
    family,
    title: FAMILY_NAMES[family] ?? family,
    nodes: nodes
      .filter((node) => node.kind !== "internet" && node.family === family)
      .toSorted((a, b) => a.name.localeCompare(b.name)),
  })).filter((group) => group.nodes.length > 0);

/** The line kinds the legend tells apart: grants and Services share a solid line. */
export type LegendKind = "ports" | "ssh" | "internet" | "funnel" | "hosts";

const LEGEND_KINDS: readonly {
  readonly kind: LegendKind;
  readonly label: string;
  readonly of: readonly Kind[];
}[] = [
  { kind: "ports", label: "grant, Service", of: ["all", "ports", "service"] },
  { kind: "ssh", label: "Tailscale SSH", of: ["ssh"] },
  {
    kind: "internet",
    label: "Internet through an exit node",
    of: ["internet"],
  },
  {
    kind: "funnel",
    label: "Funnel: public Internet, if published",
    of: ["funnel"],
  },
  { kind: "hosts", label: "Hosted on", of: ["hosts"] },
];

export type Legend = {
  readonly dirs: readonly Dir[];
  readonly kinds: readonly { kind: LegendKind; label: string }[];
  readonly families: readonly ReturnType<typeof familyOf>[];
};

// Hosting has no direction colour of its own: it is the "hosting" kind.
const DIR_ORDER: readonly Dir[] = ["out", "in", "both"];

/** What is on screen: the directions, line kinds and families drawn. */
export const legendOf = (
  lines: readonly Line[],
  spots: readonly Spot[],
  index: Index,
): Legend => {
  const dirs = new Set(lines.map((line) => line.dir));
  const kinds = new Set(
    lines.flatMap((line) => line.edges.map((edge) => edge.kind)),
  );
  const families = new Set(
    spots.flatMap((spot) => {
      const node = index.nodes.get(spot.id);
      return node === undefined ? [] : [familyOf(node)];
    }),
  );
  return {
    dirs: DIR_ORDER.filter((dir) => dirs.has(dir)),
    kinds: LEGEND_KINDS.filter((entry) =>
      entry.of.some((kind) => kinds.has(kind)),
    ).map(({ kind, label }) => ({ kind, label })),
    families: (
      ["admin", "tagged", "service", "other", "internet"] as const
    ).filter((family) => families.has(family)),
  };
};

export const DIR_NAMES: Readonly<Record<Dir, string>> = {
  out: "Outbound",
  in: "Inbound",
  both: "Both ways",
  host: "hosting",
};

export const ruleName = (via: "grant" | "ssh", rule: number) =>
  via === "ssh" ? `SSH rule ${rule + 1}` : `grant ${rule + 1}`;

export const edgePhrase = (edge: Edge, outgoing: boolean) => {
  if (edge.kind === "hosts") return outgoing ? "hosted on it" : "hosts it";
  if (edge.kind === "internet")
    return outgoing ? "uses it as an exit node" : "exit node";
  if (edge.kind === "funnel")
    return outgoing
      ? "may reach it over Funnel, if published"
      : "Funnel allowed, if published";
  if (edge.kind === "ssh")
    return (outgoing ? "can " : "reached by ") + edge.label;
  return (outgoing ? "reaches it on " : "reached from it on ") + edge.label;
};

const connectionText = (id: string, link: Link) => {
  const other = link.a === id ? link.b : link.a;
  const rank = (a: Edge, b: Edge) => KIND_RANK[a.kind] - KIND_RANK[b.kind];
  const parts = [
    ...link.edges
      .filter((edge) => edge.from === id)
      .toSorted(rank)
      .map((edge) => [edge, true] as const),
    ...link.edges
      .filter((edge) => edge.from === other)
      .toSorted(rank)
      .map((edge) => [edge, false] as const),
  ];
  return parts
    .map(([edge, outgoing]) => {
      const rules = [
        ...new Set(edge.reasons.map((r) => ruleName(r.via, r.rule))),
      ];
      return `${edgePhrase(edge, outgoing)}${rules.length > 0 ? ` (${rules.join(", ")})` : ""}`;
    })
    .join("; ");
};

export type RuleRow = {
  readonly key: string;
  readonly via: "grant" | "ssh";
  readonly badge: string;
  readonly text: string;
  readonly detail: string;
  /** Destinations (or sources) the rule reaches here. */
  readonly count: number;
  /** "broadest for N" when the rule is broadest for some but not all of them. */
  readonly note: string | undefined;
  /** What hovering or pinning the row traces on the canvas: this rule, from or to the node. */
  readonly trace: Trace;
};

export type Connection = {
  readonly node: Node;
  readonly detail: string;
  readonly kind: Kind;
};

/** A rule row's "broadest for N", shown only when it differs from the row's count. */
export const broadestNote = (
  broadest: number,
  count: number,
): string | undefined =>
  broadest > 0 && broadest !== count ? `broadest for ${broadest}` : undefined;

/** A device's presence for the card's headline: Online, or how long ago it was seen. */
export const statusOf = (
  node: Node,
  takenAt: string,
): { readonly status: string; readonly label: string } | null =>
  node.kind !== "device"
    ? null
    : {
        status: node.status,
        label:
          node.status === "online" ? "Online" : ago(node.lastSeen, takenAt),
      };

/** One attribute row: its values, listed one per line (`stack`) or inline as tags. */
export type FieldRow = {
  readonly key: string;
  readonly name: string;
  readonly value: string;
  readonly values: readonly string[];
  readonly tone: "tag" | "text";
  readonly stack: boolean;
};

/** Address fields, named as `src/graph.ts` names them on device and Service nodes. */
const LISTED = /^(Tailnet IPs|Virtual IPs)$/;

/** A node's attributes as one-line rows: tags as tags, addresses one per line. */
export const fieldRows = (
  fields: readonly { readonly name: string; readonly value: string }[],
): readonly FieldRow[] =>
  fields.map(({ name, value }, i) => {
    const tags = name === "Tags";
    const stack = LISTED.test(name);
    return {
      key: `${i}:${name}`,
      name,
      value,
      values: tags || stack ? value.split(", ").filter(Boolean) : [value],
      tone: tags ? "tag" : "text",
      stack,
    };
  });

/** What the details card shows about the focused node. */
export type Details = {
  readonly node: Node;
  /** Presence, for a device; null for a Service or the Internet. */
  readonly status: { readonly status: string; readonly label: string } | null;
  readonly fields: readonly FieldRow[];
  readonly counts: {
    readonly reach: number;
    readonly reachedFrom: number;
    readonly hosts: number;
    readonly funnel: boolean;
  };
  readonly rulesTitle: string;
  readonly rules: readonly RuleRow[];
  readonly connectionsTitle: string;
  readonly connections: readonly Connection[];
  /** What the node reaches on itself, one line per self-edge. */
  readonly selfReach: readonly string[];
};

const emptySet = new Set<string>();

export const detailsOf = (index: Index, id: string): Details | null => {
  const node = index.nodes.get(id);
  if (node === undefined) return null;
  const { reach, graph } = index;
  const reachSet = reach.outbound.get(id) ?? emptySet;
  const fromSet = reach.inbound.get(id) ?? emptySet;
  const out = graph.edges.filter((e) => e.from === id && e.reasons.length > 0);
  const outgoing = out.length > 0;
  const edges = outgoing
    ? out
    : graph.edges.filter((e) => e.to === id && e.reasons.length > 0);
  const rows = new Map<
    string,
    { reason: Edge["reasons"][number]; others: Set<string>; broadest: number }
  >();
  for (const edge of edges)
    for (const reason of edge.reasons) {
      const key = `${reason.via}:${reason.rule}`;
      const row = rows.get(key) ?? { reason, others: new Set(), broadest: 0 };
      row.others.add(outgoing ? edge.to : edge.from);
      if (reason.broadest) row.broadest += 1;
      rows.set(key, row);
    }
  const rules = [...rows]
    .toSorted(
      ([, a], [, b]) =>
        b.broadest - a.broadest ||
        b.others.size - a.others.size ||
        a.reason.rule - b.reason.rule,
    )
    .map(([key, { reason, others, broadest }]): RuleRow => {
      const rule = graph.rules.find(
        (r) => r.via === reason.via && r.index === reason.rule,
      );
      return {
        key,
        via: reason.via,
        badge: `${reason.via === "ssh" ? "S" : "G"}${reason.rule + 1}`,
        text:
          rule === undefined
            ? ruleName(reason.via, reason.rule)
            : `${rule.src.join(", ")} → ${rule.dst.join(", ")}`,
        detail: `${ruleName(reason.via, reason.rule)}: ${plural(others.size, outgoing ? "destination" : "source")}${broadest > 0 ? `, broadest for ${broadest}` : ""}`,
        count: others.size,
        note: broadestNote(broadest, others.size),
        trace: {
          via: reason.via,
          rule: reason.rule,
          from: outgoing ? id : null,
          to: outgoing ? null : id,
          part: "rule",
        },
      };
    });
  const reaches = (other: string) => (reachSet.has(other) ? 0 : 1);
  const name = (other: string) => index.nodes.get(other)?.name ?? other;
  const connections = [...(index.links.get(id) ?? [])]
    .toSorted(
      ([a, x], [b, y]) =>
        reaches(a) - reaches(b) ||
        KIND_RANK[linkKind(x)] - KIND_RANK[linkKind(y)] ||
        name(a).localeCompare(name(b)),
    )
    .flatMap(([other, link]): Connection[] => {
      const target = index.nodes.get(other);
      return target === undefined
        ? []
        : [
            {
              node: target,
              detail: connectionText(id, link),
              kind: linkKind(link),
            },
          ];
    });
  return {
    node,
    status: statusOf(node, graph.takenAt),
    fields: fieldRows(node.fields),
    counts: {
      reach: reachSet.size,
      reachedFrom: fromSet.size,
      hosts: reach.hostedBy.get(id)?.size ?? 0,
      funnel: reach.funnelIn.has(id),
    },
    rulesTitle: `${outgoing ? "Why it reaches them" : "Why they reach it"}: ${plural(rows.size, "rule")}`,
    rules,
    connectionsTitle: `Reaches ${plural(reachSet.size, "destination")}, reached from ${plural(fromSet.size, "node")}`,
    connections,
    selfReach: graph.edges
      .filter((edge) => edge.from === id && edge.to === id)
      .map((edge) => {
        const rules = [
          ...new Set(edge.reasons.map((r) => ruleName(r.via, r.rule))),
        ];
        return `reaches itself on ${edge.label} (${rules.join(", ")})`;
      }),
  };
};
