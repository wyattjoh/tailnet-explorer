import { focusTreeModule, type FocusTree } from "../../focus-tree.ts";
import type { GraphData } from "../graph-schema.ts";

export type Node = GraphData["nodes"][number];
export type Edge = GraphData["edges"][number];
export type Kind = Edge["kind"];

/** The strongest kind first: a merged line takes the lowest rank among its edges. */
export const KIND_RANK: Readonly<Record<Kind, number>> = {
  all: 0,
  ports: 1,
  service: 2,
  ssh: 3,
  internet: 4,
  funnel: 5,
  hosts: 6,
};

export const KINDS = [
  "all",
  "ports",
  "service",
  "ssh",
  "internet",
  "funnel",
  "hosts",
] as const satisfies readonly Kind[];

/** The family a node is drawn in: the Internet has its own colour. */
export const familyOf = (node: Node): Node["family"] | "internet" =>
  node.kind === "internet" ? "internet" : node.family;

/** A line's colour: its direction relative to the focus, or hosting alone. */
export type Dir = "out" | "in" | "both" | "host";

/** Every edge between two nodes, merged into one line. */
export type Link = { a: string; b: string; edges: Edge[] };

const FocusTree = focusTreeModule();

/** A node's bridge: the path from the focus to it and everything beyond it in the tree. */
export const bridgeOf = FocusTree.bridgeOf;

/** The key of the line between two nodes, whichever end is named first. */
export const pairKey = (a: string, b: string) => [a, b].sort().join("\n");

/** Disc radii: the focus, then rings 1, 2 and 3. */
const RADIUS = { 0: 34, 1: 22, 2: 15, 3: 11 } as const;
/** A "+N more" marker's reach, as its tick line and bounds see it. */
const MORE_RADIUS = 12;
/** Ring 3 keeps at most this many kids per ring-2 node; one more ends in "+N". */
export const TWIG_CAP = 3;
/**
 * Ring geometry: the least gap from one ring to the next, and the arc each
 * node on a ring needs (ring 3's smaller nodes and labels pack closer).
 */
export const RINGS = {
  gap2: 160,
  gap3: 120,
  arc1: 130,
  arc2: 92,
  arc3: 66,
} as const;
/**
 * The outermost ring the fitted view frames: rings 1 and 2 keep their full
 * size, and ring 3 is context at the edge (pan, zoom or the minimap reach it).
 */
export const FIT_RING = 2;
const MORE = "more:";

/** The id of the "+N more" marker that hangs off a ring-1 or ring-2 node. */
export const moreId = (parent: string) => `${MORE}${parent}`;
export const isMore = (id: string) => id.startsWith(MORE);

/** The graph indexed by node and by pair, with the reach the Focus tree reads. */
export type Index = {
  nodes: Map<string, Node>;
  links: Map<string, Map<string, Link>>;
  reach: ReturnType<typeof FocusTree.reachIndex>;
  /**
   * The reach the tree is laid out over: `reach` plus a preview's
   * lost pairs (`graph.diff`), so a lost peer sits where its line would. It
   * places nodes only; counts, peers and lines read `reach` and the edges.
   * Without a diff it is `reach` itself.
   */
  placement: ReturnType<typeof FocusTree.reachIndex>;
  /** A node's edges to itself, which the tree leaves out. */
  selfEdges: Map<string, Edge[]>;
  graph: GraphData;
};

export const indexGraph = (graph: GraphData): Index => {
  const nodes = new Map(graph.nodes.map((node) => [node.id, node]));
  const links = new Map(
    graph.nodes.map((node) => [node.id, new Map<string, Link>()]),
  );
  const edges = graph.edges.filter(
    (edge) =>
      nodes.has(edge.from) && nodes.has(edge.to) && edge.from !== edge.to,
  );
  for (const edge of edges) {
    const link = links.get(edge.from)?.get(edge.to) ?? {
      a: edge.from,
      b: edge.to,
      edges: [],
    };
    link.edges.push(edge);
    links.get(edge.from)?.set(edge.to, link);
    links.get(edge.to)?.set(edge.from, link);
  }
  const reach = FocusTree.reachIndex(
    graph.nodes.map((node) => node.id),
    [...edges],
  );
  const lost = (graph.diff?.edges.removed ?? []).filter(
    (side) =>
      nodes.has(side.from) && nodes.has(side.to) && side.from !== side.to,
  );
  const placement =
    lost.length === 0
      ? reach
      : FocusTree.reachIndex(
          graph.nodes.map((node) => node.id),
          [...edges, ...lost],
        );
  const selfEdges = new Map<string, Edge[]>();
  for (const edge of graph.edges)
    if (nodes.has(edge.from) && edge.from === edge.to)
      selfEdges.set(edge.from, [...(selfEdges.get(edge.from) ?? []), edge]);
  return { nodes, links, reach, placement, selfEdges, graph };
};

export const linkKind = (link: Link): Kind =>
  link.edges.reduce<Kind>(
    (best, edge) => (KIND_RANK[edge.kind] < KIND_RANK[best] ? edge.kind : best),
    link.edges[0]?.kind ?? "hosts",
  );

export const linkDir = (link: Link, focus: string): Dir => {
  const edges = link.edges.filter((edge) => edge.kind !== "hosts");
  if (edges.length === 0) return "host";
  if (link.a !== focus && link.b !== focus) return "out";
  const fromFocus = edges.some((edge) => edge.from === focus);
  const toFocus = edges.some((edge) => edge.to === focus);
  return fromFocus && toFocus ? "both" : toFocus ? "in" : "out";
};

/** The distinct labels of a link's strongest kind, as the line is captioned. */
export const linkLabel = (link: Link): string => {
  const kind = linkKind(link);
  return [
    ...new Set(
      link.edges.filter((edge) => edge.kind === kind).map((e) => e.label),
    ),
  ].join(", ");
};

/** A node's tags or owner, and its address. */
export const whereOf = (node: Node): string => {
  if (node.kind === "internet") return "Exit-node traffic";
  const who =
    node.kind === "service"
      ? "Tailscale Service"
      : node.tags.length > 0
        ? node.tags.join(", ")
        : (node.owner ?? "");
  return node.address === undefined ? who : `${who}, ${node.address}`;
};

export const clip = (text: string, max: number): string =>
  text.length <= max ? text : `${text.slice(0, max - 1)}…`;

const byName = (index: Index) => (a: string, b: string) =>
  (index.nodes.get(a)?.name ?? a).localeCompare(index.nodes.get(b)?.name ?? b);

/** Rings 1 to 3 around `focus` (src/focus-tree.ts), strongest line first. */
export const treeOf = (index: Index, focus: string): FocusTree => {
  const rank = (id: string) => {
    const link = index.links.get(focus)?.get(id);
    return link === undefined ? 99 : KIND_RANK[linkKind(link)];
  };
  const name = byName(index);
  return FocusTree.treeAround(
    focus,
    index.placement,
    { first: (a, b) => rank(a) - rank(b) || name(a, b), kids: name },
    TWIG_CAP,
  );
};

export type Ring = 0 | 1 | 2 | 3;

export type Spot = {
  id: string;
  x: number;
  y: number;
  r: number;
  /** 0 the focus, then the ring it sits on (a "+N more" marker: its kids' ring). */
  ring: Ring;
  parent: string;
  /** For a "+N more" marker: how many destinations it stands for. */
  count: number;
  /** Under the label: the focus's whereabouts, or a ring-1 node's caption. */
  caption: string;
  label: string;
};

export type Layout = {
  spots: Spot[];
  tree: FocusTree;
  r1: number;
  r2: number;
  r3: number;
};

const FULL_TURN = Math.PI * 2;

/** A label's most characters, by ring. */
const LABEL_MAX: Readonly<Record<Ring, number>> = {
  0: 40,
  1: 18,
  2: 12,
  3: 10,
};

/** Rows on the next ring a parent holds: its kids plus a "+N" marker. */
const slotsOf = (branch: { kids: string[]; hidden: number } | undefined) =>
  branch === undefined ? 0 : branch.kids.length + (branch.hidden > 0 ? 1 : 0);

/**
 * Places the focus at the origin, ring 1 around it (grouped two-way, outbound,
 * inbound), each ring-1 node's own reach on ring 2 near it and each ring-2
 * node's own reach on ring 3 near that. Every node takes the angle its
 * descendants need, so a branch with a busy ring 3 gets a wider sector. A
 * crowded parent keeps a few kids and ends in a "+N more" marker.
 */
export const layoutAround = (index: Index, focus: string): Layout => {
  const tree = treeOf(index, focus);
  const named = (id: string) => index.nodes.get(id)?.name ?? id;
  const focusNode = index.nodes.get(focus);
  const spots = new Map<string, Spot>();
  spots.set(focus, {
    id: focus,
    x: 0,
    y: 0,
    r: RADIUS[0],
    ring: 0,
    parent: "",
    count: 0,
    label: clip(named(focus), LABEL_MAX[0]),
    caption: focusNode === undefined ? "" : clip(whereOf(focusNode), 44),
  });
  const twigs = new Map(tree.twigs.map((twig) => [twig.id, twig]));
  const { branches } = tree;
  const slots2 = branches.reduce((n, branch) => n + slotsOf(branch), 0);
  const slots3 = tree.twigs.reduce((n, twig) => n + slotsOf(twig), 0);
  // The angle each ring-2 row and each branch needs at the given radii.
  const needs = (r1: number, r2: number, r3: number) => {
    const row = (id: string | null) =>
      Math.max(
        RINGS.arc2 / r2,
        (slotsOf(id === null ? undefined : twigs.get(id)) * RINGS.arc3) / r3,
      );
    return branches.map((branch) => {
      const rows = [
        ...branch.kids.map(row),
        ...(branch.hidden > 0 ? [row(null)] : []),
      ];
      const kids = rows.reduce((n, need) => n + need, 0);
      return { rows, kids, need: Math.max(RINGS.arc1 / r1, kids) };
    });
  };
  // Grow every ring until each branch's rows fit around the circle.
  let r1 =
    branches.length > 0
      ? Math.max(190, (branches.length * RINGS.arc1) / FULL_TURN)
      : 0;
  let r2 = Math.max(r1 + RINGS.gap2, (slots2 * RINGS.arc2) / FULL_TURN);
  let r3 = Math.max(r2 + RINGS.gap3, (slots3 * RINGS.arc3) / FULL_TURN);
  for (let i = 0; i < 20 && r1 > 0; i++) {
    const total = needs(r1, r2, r3).reduce((n, b) => n + b.need, 0);
    if (total <= FULL_TURN + 1e-9) break;
    const grow = Math.min(1.5, total / FULL_TURN);
    r1 *= grow;
    r2 = Math.max(r1 + RINGS.gap2, r2 * grow);
    r3 = Math.max(r2 + RINGS.gap3, r3 * grow);
  }
  const need = needs(r1, r2, r3);
  const sum = need.reduce((n, b) => n + b.need, 0);
  const place = (
    id: string,
    ring: Ring,
    radius: number,
    a: number,
    parent: string,
  ) =>
    spots.set(id, {
      id,
      x: radius * Math.cos(a),
      y: radius * Math.sin(a),
      r: RADIUS[ring],
      ring,
      parent,
      count: 0,
      label: clip(named(id), LABEL_MAX[ring]),
      caption: "",
    });
  const marker = (
    parent: string,
    ring: Ring,
    radius: number,
    a: number,
    count: number,
  ) =>
    spots.set(moreId(parent), {
      id: moreId(parent),
      x: radius * Math.cos(a),
      y: radius * Math.sin(a),
      r: MORE_RADIUS,
      ring,
      parent,
      count,
      label: `+${count}`,
      caption: "",
    });
  // Ring 3 around a ring-2 node's angle, one arc apart.
  const placeTwig = (id: string, mid: number) => {
    const twig = twigs.get(id);
    if (twig === undefined) return;
    const step = RINGS.arc3 / r3;
    const start = mid - (step * (slotsOf(twig) - 1)) / 2;
    twig.kids.forEach((kid, i) => place(kid, 3, r3, start + i * step, id));
    if (twig.hidden > 0)
      marker(id, 3, r3, start + twig.kids.length * step, twig.hidden);
  };
  let angle =
    -Math.PI / 2 -
    (branches.length > 0 ? (Math.PI * (need[0]?.need ?? 0)) / sum : 0);
  branches.forEach((branch, b) => {
    const { rows, kids, need: own } = need[b] ?? { rows: [], kids: 0, need: 1 };
    const sector = (FULL_TURN * own) / sum;
    const mid = angle + sector / 2;
    place(branch.id, 1, r1, mid, focus);
    const head = spots.get(branch.id);
    if (head !== undefined && rows.length > 0)
      head.caption = tree.upstream.has(branch.id)
        ? `reaches ${clip(named(branch.id), LABEL_MAX[1])} ↗`
        : `${clip(named(branch.id), LABEL_MAX[1])}'s access ↗`;
    // Ring-2 rows sit side by side, each centred in the angle it needs.
    let at = mid - kids / 2;
    branch.kids.forEach((kid, i) => {
      const width = rows[i] ?? 0;
      place(kid, 2, r2, at + width / 2, branch.id);
      placeTwig(kid, at + width / 2);
      at += width;
    });
    if (branch.hidden > 0)
      marker(branch.id, 2, r2, at + (rows.at(-1) ?? 0) / 2, branch.hidden);
    angle += sector;
  });
  return {
    spots: [...spots.values()],
    tree,
    r1,
    r2: slots2 > 0 ? r2 : 0,
    r3: slots3 > 0 ? r3 : 0,
  };
};

/** The spots the fitted view frames: rings out to `FIT_RING`. */
export const framedSpots = (layout: Layout): Spot[] =>
  layout.spots.filter((spot) => spot.ring <= FIT_RING);

/** A drawn line between two spots, trimmed to their discs. */
export type Line = {
  key: string;
  /** The two ends, and the edges the line merges. */
  a: string;
  b: string;
  edges: readonly Edge[];
  kind: Kind | "more";
  dir: Dir;
  /** `primary` touches the focus, `outer` reaches ring 2, `far` ring 3. */
  tier: "primary" | "outer" | "far" | "more";
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** An arrowhead at the end (`forward`, toward b) and at the start. */
  forward: boolean;
  backward: boolean;
  /** The clipped caption and where it sits, when the line leaves room. */
  label: {
    text: string;
    full: string;
    x: number;
    y: number;
    deg: number;
  } | null;
};

const EDGE_LABEL = 14;
const LABEL_WIDTH = 6.7;

const trimmed = (from: Spot, to: Spot, startGap: number, endGap: number) => {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy) || 1;
  const ux = dx / length;
  const uy = dy / length;
  return {
    x1: from.x + ux * startGap,
    y1: from.y + uy * startGap,
    x2: to.x - ux * endGap,
    y2: to.y - uy * endGap,
    length,
  };
};

const labelAt = (
  line: ReturnType<typeof trimmed>,
  link: Link,
  tier: Line["tier"],
): Line["label"] => {
  const full = linkLabel(link);
  if (tier === "more" || full === "") return null;
  const room =
    line.length - 18 >= Math.min(EDGE_LABEL, full.length) * LABEL_WIDTH;
  if (!room) return null;
  const t = tier === "primary" ? 0.55 : 0.5;
  const deg =
    (Math.atan2(line.y2 - line.y1, line.x2 - line.x1) * 180) / Math.PI;
  return {
    text: clip(full, EDGE_LABEL),
    full,
    x: line.x1 + (line.x2 - line.x1) * t,
    y: line.y1 + (line.y2 - line.y1) * t,
    deg: deg > 90 ? deg - 180 : deg < -90 ? deg + 180 : deg,
  };
};

/**
 * The lines the tree draws: every one touches the focus or runs from a
 * parent to its own kid, merged per pair, plus a tick to each "+N more" marker.
 */
export const linesOf = (
  index: Index,
  focus: string,
  layout: Layout,
): Line[] => {
  const spots = new Map(layout.spots.map((spot) => [spot.id, spot]));
  const drawn = FocusTree.drawnEdges(
    focus,
    layout.tree,
    index.graph.edges.filter(
      (edge) => index.nodes.has(edge.from) && index.nodes.has(edge.to),
    ),
  );
  const pairs = new Map<string, Link>();
  for (const edge of drawn) {
    const key = pairKey(edge.from, edge.to);
    const link = pairs.get(key) ?? { a: edge.from, b: edge.to, edges: [] };
    link.edges.push(edge);
    pairs.set(key, link);
  }
  const lines: Line[] = [];
  for (const [key, link] of pairs) {
    const a = spots.get(link.a);
    const b = spots.get(link.b);
    if (a === undefined || b === undefined) continue;
    // A line between a parent and an upstream kid runs kid to parent: inbound.
    const dir =
      link.a !== focus &&
      link.b !== focus &&
      (layout.tree.upstream.has(link.a) || layout.tree.upstream.has(link.b))
        ? "in"
        : linkDir(link, focus);
    const directions = new Set(
      link.edges
        .filter((edge) => dir === "host" || edge.kind !== "hosts")
        .map((edge) => edge.from),
    );
    const forward = directions.has(link.a);
    const backward = directions.has(link.b);
    const line = trimmed(
      a,
      b,
      a.r + (backward ? 5 : 3),
      b.r + (forward ? 5 : 3),
    );
    if (line.length < a.r + b.r + 4) continue;
    const tier =
      link.a === focus || link.b === focus
        ? "primary"
        : Math.max(a.ring, b.ring) === 3
          ? "far"
          : "outer";
    lines.push({
      key,
      a: link.a,
      b: link.b,
      edges: link.edges,
      kind: linkKind(link),
      dir,
      tier,
      x1: line.x1,
      y1: line.y1,
      x2: line.x2,
      y2: line.y2,
      forward,
      backward,
      label: labelAt(line, link, tier),
    });
  }
  for (const spot of layout.spots) {
    if (!isMore(spot.id)) continue;
    const parent = spots.get(spot.parent);
    if (parent === undefined) continue;
    const line = trimmed(parent, spot, parent.r + 3, MORE_RADIUS + 2);
    lines.push({
      key: spot.id,
      a: parent.id,
      b: spot.id,
      edges: [],
      kind: "more",
      dir: "out",
      tier: "more",
      x1: line.x1,
      y1: line.y1,
      x2: line.x2,
      y2: line.y2,
      forward: false,
      backward: false,
      label: null,
    });
  }
  return lines;
};

export type Bounds = { minX: number; minY: number; maxX: number; maxY: number };

/** Half the width kept around a spot for its label and caption. */
const HALF_WIDTH = 70;

/** The box around every spot with room for its label and caption. */
export const boundsOf = (spots: readonly Spot[]): Bounds =>
  spots.reduce<Bounds>(
    (box, spot) => ({
      minX: Math.min(box.minX, spot.x - HALF_WIDTH),
      maxX: Math.max(box.maxX, spot.x + HALF_WIDTH),
      minY: Math.min(box.minY, spot.y - spot.r - 12),
      maxY: Math.max(box.maxY, spot.y + spot.r + 40),
    }),
    { minX: -60, minY: -60, maxX: 60, maxY: 60 },
  );

/** The focus's self-loop: where it turns, and its label. */
export type Loop = {
  readonly r: number;
  readonly turn: number;
  readonly flip: boolean;
  readonly label: string;
};

/**
 * The loop for a focus that reaches itself, turned toward the middle of the
 * widest gap between its ring-1 neighbours (straight down holds its label).
 */
export const loopOf = (
  index: Index,
  focus: string,
  layout: Layout,
): Loop | null => {
  const edges = index.selfEdges.get(focus);
  const center = layout.spots.find((spot) => spot.id === focus);
  if (edges === undefined || center === undefined) return null;
  const angles = layout.spots
    .filter((spot) => spot.ring === 1)
    .map((spot) => Math.atan2(spot.y - center.y, spot.x - center.x))
    .concat(Math.PI / 2)
    .toSorted((a, b) => a - b);
  const widest = angles.reduce(
    (best, angle, i) => {
      const next =
        i + 1 < angles.length
          ? (angles[i + 1] ?? angle)
          : (angles[0] ?? 0) + FULL_TURN;
      return next - angle > best.width
        ? { width: next - angle, mid: angle + (next - angle) / 2 }
        : best;
    },
    { width: -1, mid: -Math.PI / 2 },
  );
  const turn = (widest.mid * 180) / Math.PI + 90;
  return {
    r: center.r,
    turn,
    flip: Math.abs(turn) > 90 && Math.abs(turn) < 270,
    label: [...new Set(edges.map((edge) => edge.label))].join(", "),
  };
};
