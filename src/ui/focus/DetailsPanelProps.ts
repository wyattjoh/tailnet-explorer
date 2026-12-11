import type { GraphData } from "../graph-schema.ts";
import type { Index, Line, Node } from "./layout.ts";
import type { Lit, Trace } from "./lit.ts";
import type { Details } from "./model.ts";
import type { DetailsSection } from "./sections.ts";

/** The details panel's tabs. */
export const DETAILS_TABS = ["overview", "policy"] as const;
export type DetailsTab = (typeof DETAILS_TABS)[number];

/** Everything the details panel reads, and the messages it sends. */
export type DetailsPanelProps<M> = {
  readonly graph: GraphData;
  readonly index: Index;
  /** The node the canvas is centred on, and the device the Focus opened on. */
  readonly focus: string;
  readonly device: string;
  readonly node: Node;
  /** The focused node's name, presence, attributes and rules. */
  readonly details: Details;
  /** The lines drawn around the focus; a line's key is `pairKey(a, b)`. */
  readonly lines: readonly Line[];
  /** The walk from the opened device to the focus, the focus last. */
  readonly trail: readonly string[];
  readonly lit: Lit | null;
  readonly hoverNode: string | null;
  readonly hoverLine: string | null;
  /** The grants behind a hovered capability row. */
  readonly hoverGrants: readonly number[] | null;
  /** The line clicked on the canvas, whose rules stay lit in the Policy tab. */
  readonly selectedLine: string | null;
  readonly hoverTrace: Trace | null;
  readonly pinned: Trace | null;
  readonly takenAt: string;
  /** The open tab. */
  readonly tab: DetailsTab;
  /** Opens a tab. */
  readonly onTab: (tab: DetailsTab) => M;
  /** The sections folded away; the rest are open. */
  readonly collapsed: readonly DetailsSection[];
  /** Folds or unfolds a section. */
  readonly onToggleSection: (section: DetailsSection) => M;
  /** A node's Focus link. */
  readonly href: (id: string) => string;
  /** Moves the focus to a node (a trail step, like clicking it on the canvas). */
  readonly onFocus: (id: string) => M;
  /** Lights a node's bridge, as hovering it on the canvas does; null clears. */
  readonly onHoverNode: (id: string | null) => M;
  /** Lights one line (by key) without a tip; null clears. */
  readonly onHoverLine: (key: string | null) => M;
  /** Lights a capability row's peer and its grants; a null peer clears. */
  readonly onHoverCapability: (
    peer: string | null,
    grants: readonly number[],
  ) => M;
  /** Lights a rule while hovered; null clears. */
  readonly onTrace: (trace: Trace | null) => M;
  /** Pins (or unpins) a rule's trace. */
  readonly onPin: (trace: Trace) => M;
  /** Copies text to the clipboard and toasts that it did. */
  readonly onCopy: (text: string) => M;
};
