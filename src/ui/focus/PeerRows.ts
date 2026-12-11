import type { Html } from "effect/ui/html";
import {
  BadgeList,
  FamilyChip,
  iconForType,
  SidebarEmpty,
  SidebarItem,
} from "../components/index.ts";
import { familyOf, pairKey, type Edge, type Node } from "./layout.ts";
import type { DetailsPanelProps } from "./DetailsPanelProps.ts";
import { fitBadges, portSpecs } from "./ports.ts";
import type { CapabilityRow } from "./capabilities.ts";

type Peer = { readonly node: Node; readonly specs: readonly string[] };

/** An edge's ports, one entry per port spec or SSH rule, as its line captions them. */
const specsOf = (edges: readonly Edge[]) =>
  portSpecs(
    edges.map((edge) => (edge.kind === "hosts" ? "hosts" : edge.label)),
  );

/** The nodes the focus reaches (`out`) or that reach it, by name. */
export const peersOf = <M>(
  props: DetailsPanelProps<M>,
  out: boolean,
  kind?: Edge["kind"] | "non-hosts",
): readonly Peer[] =>
  [...(props.index.links.get(props.focus) ?? [])]
    .flatMap(([other, link]): Peer[] => {
      const node = props.index.nodes.get(other);
      const edges = link.edges.filter(
        (edge) =>
          (kind === undefined ||
            (kind === "non-hosts"
              ? edge.kind !== "hosts"
              : edge.kind === kind)) &&
          (out ? edge.from === props.focus : edge.to === props.focus),
      );
      return node === undefined || edges.length === 0
        ? []
        : [{ node, specs: specsOf(edges) }];
    })
    .toSorted((a, b) => a.node.name.localeCompare(b.node.name));

/**
 * One row per peer one way: its family icon, name and its ports at the right,
 * one small badge each (what does not fit is a "+N" badge; the title lists
 * all). Click focuses; hover lights the line.
 */
export const PeerRows = <M>(
  h: Html.H<M>,
  props: DetailsPanelProps<M>,
  peers: readonly Peer[],
  showStatus = false,
) =>
  peers.length === 0
    ? [SidebarEmpty(h, { message: "None." })]
    : peers.map(({ node, specs }) => {
        const { shown, more } = fitBadges(specs);
        let detail: string | undefined;
        if (showStatus) {
          detail = node.status === "online" ? "Online" : "Offline";
        }
        return SidebarItem(h, {
          key: node.id,
          label: node.name,
          mark: FamilyChip(h, {
            family: familyOf(node),
            icon: iconForType(node.type),
          }),
          detail,
          title: `${node.name}\n${specs.join(", ")}`,
          trailing: BadgeList(h, { items: shown, more }),
          onClick: () => props.onFocus(node.id),
          onEnter: () => props.onHoverLine(pairKey(props.focus, node.id)),
          onLeave: () => props.onHoverLine(null),
        });
      });

/**
 * One row per peer and direction holding application capabilities: its
 * family icon, name, whether the focus holds them (outbound) or the peer
 * does (inbound), and the capability names as badges; the title lists
 * every value. Click focuses; hover lights the peer and the grants behind.
 */
export const CapabilityRows = <M>(
  h: Html.H<M>,
  props: DetailsPanelProps<M>,
  rows: readonly CapabilityRow[],
) =>
  rows.length === 0
    ? [SidebarEmpty(h, { message: "None." })]
    : rows.map(({ key, node, out, names, values, grants }) => {
        const { shown, more } = fitBadges(names);
        return SidebarItem(h, {
          key,
          label: node.name,
          mark: FamilyChip(h, {
            family: familyOf(node),
            icon: iconForType(node.type),
          }),
          detail: out ? "outbound" : "inbound",
          title: `${out ? `Held on ${node.name}` : `${node.name} holds`}\n${values.join("\n")}`,
          trailing: BadgeList(h, { items: shown, more }),
          onClick: () => props.onFocus(node.id),
          onEnter: () => props.onHoverCapability(node.id, grants),
          onLeave: () => props.onHoverCapability(null, []),
        });
      });
