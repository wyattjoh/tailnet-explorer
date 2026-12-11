import type { Html } from "effect/ui/html";
import { SegmentedControl, SidebarGroup } from "../components/index.ts";
import { ago } from "../directory/model.ts";
import { ActionButtons } from "./ActionButtons.ts";
import { dateOf, ipv4Of, ipv6Of } from "./device.ts";
import { DetailsHeader } from "./DetailsHeader.ts";
import { DETAILS_TABS, type DetailsPanelProps } from "./DetailsPanelProps.ts";
import { CapabilityRows, PeerRows, peersOf } from "./PeerRows.ts";
import { capabilityRows } from "./capabilities.ts";
import { PolicySource } from "./PolicySource.ts";
import { copyRow, tagRows } from "./copy-rows.ts";
import type { DetailsSection } from "./sections.ts";

const tabOf = (value: string) =>
  DETAILS_TABS.find((tab) => tab === value) ?? "overview";

/** The rows to copy, those the node has: addresses, then a device's facts. */
const factsOf = <M>(props: DetailsPanelProps<M>) => {
  const { node } = props;
  const attributes = node.fields
    .filter(
      ({ name }) =>
        name !== "Tailnet IPs" && name !== "Virtual IPs" && name !== "Tags",
    )
    .map(({ name, value }) => ({
      key: name.toLowerCase().replaceAll(/[^a-z0-9]+/g, "-"),
      label: name,
      value: name === "MagicDNS" ? value.replace(/\.$/, "") : value,
    }));
  const device =
    node.kind !== "device"
      ? []
      : [
          {
            key: "seen",
            label: "Last seen",
            value:
              node.status === "online"
                ? "Online now"
                : ago(node.lastSeen, props.takenAt),
          },
          {
            key: "expiry",
            label: "Key expiry",
            value:
              node.keyExpiryDisabled === true
                ? "Disabled"
                : dateOf(node.expires),
          },
        ];
  return [
    { key: "ipv4", label: "IPv4", value: ipv4Of(node) },
    { key: "ipv6", label: "IPv6", value: ipv6Of(node) },
    ...attributes,
    ...device,
  ].flatMap(({ key, label, value }) =>
    value === undefined || value === "" ? [] : [{ key, label, value }],
  );
};

/**
 * Overview: every fact and the tags as rows to copy, the actions, then the
 * peers each way and the application capabilities. Each group folds from its
 * heading.
 */
const overview = <M>(h: Html.H<M>, props: DetailsPanelProps<M>) => {
  const group = (section: DetailsSection, title: string, count?: number) => ({
    level: "h3" as const,
    title,
    ...(count === undefined ? {} : { count }),
    collapsed: props.collapsed.includes(section),
    onToggle: () => props.onToggleSection(section),
  });
  const peers = (section: DetailsSection, title: string, out: boolean) => {
    const relation =
      props.node.kind === "service" && out ? "non-hosts" : undefined;
    const list = peersOf(props, out, relation);
    return SidebarGroup(h, {
      ...group(section, title, list.length),
      children: PeerRows(h, props, list),
    });
  };
  const hosts = () => {
    const list = peersOf(props, true, "hosts");
    const online = list.filter(({ node }) => node.status === "online").length;
    return SidebarGroup(h, {
      ...group("hosts", `Hosts (${online} online)`, list.length),
      children: PeerRows(h, props, list, true),
    });
  };
  const capabilities = () => {
    const rows = capabilityRows(props.graph, props.index.nodes, props.focus);
    return SidebarGroup(h, {
      ...group("capabilities", "Capabilities", rows.length),
      children: CapabilityRows(h, props, rows),
    });
  };
  return [
    SidebarGroup(h, {
      ...group("attributes", "Attributes"),
      children: [
        h.div
          .class("copy-rows")
          .children(
            [...factsOf(props), ...tagRows(props.node.tags)].map((row) =>
              copyRow(h, props, row),
            ),
          ),
      ],
    }),
    ActionButtons(h, props, { dns: false }),
    ...(props.node.kind === "service" ? [hosts()] : []),
    peers("outbound", "Outbound", true),
    peers("inbound", "Inbound", false),
    capabilities(),
  ];
};

/**
 * The focused node's details: its header and the tabs, pinned, then Overview
 * (the facts and tags as rows that copy on click, the actions, the peers each
 * way, the capabilities) or Policy (the policy file with the rules behind
 * what is hovered, traced or clicked highlighted) scrolling beneath them.
 */
export const DetailsPanel = <M>(h: Html.H<M>, props: DetailsPanelProps<M>) => {
  const tab = props.tab;
  return h.div
    .class("details")
    .attr("data-tab", tab)
    .children(
      DetailsHeader(h, props.details),
      SegmentedControl(h, {
        label: "Details",
        value: tab,
        options: [
          { value: "overview", label: "Overview" },
          { value: "policy", label: "Policy" },
        ],
        onSelect: (value) => props.onTab(tabOf(value)),
      }),
      h.div
        .key(tab)
        .class("details-body")
        .attr("role", "tabpanel")
        .attr("aria-label", tab)
        .children(
          tab === "overview" ? overview(h, props) : PolicySource(h, props),
        ),
    );
};
