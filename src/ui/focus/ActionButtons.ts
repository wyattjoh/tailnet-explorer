import type { Html } from "effect/ui/html";
import { Button, Cluster, LinkButton } from "../components/index.ts";
import { fieldOf, ipv4Of } from "./device.ts";
import type { DetailsPanelProps } from "./DetailsPanelProps.ts";

/**
 * The few things to do with the node, as one row of buttons: copy its
 * MagicDNS name (with `dns`), copy `ssh <name>` when an SSH rule reaches it,
 * open it in the admin console, and trace its broadest rule. Null when none
 * apply.
 */
export const ActionButtons = <M>(
  h: Html.H<M>,
  props: DetailsPanelProps<M>,
  options: { readonly dns: boolean },
) => {
  const { node, details } = props;
  const dns = options.dns
    ? fieldOf(node, "MagicDNS")?.replace(/\.$/, "")
    : undefined;
  const ssh = props.graph.edges.some(
    (edge) => edge.kind === "ssh" && edge.to === node.id,
  );
  const ipv4 = node.kind === "device" ? ipv4Of(node) : undefined;
  const broadest = details.rules[0];
  const buttons = [
    dns === undefined
      ? null
      : Button(h, {
          label: "Copy MagicDNS",
          icon: "grid",
          onClick: () => props.onCopy(dns),
        }),
    ssh
      ? Button(h, {
          label: `Copy ssh ${node.name}`,
          icon: "terminal",
          onClick: () => props.onCopy(`ssh ${node.name}`),
        })
      : null,
    ipv4 === undefined
      ? null
      : LinkButton(h, {
          label: "Admin console",
          icon: "exit",
          href: `https://login.tailscale.com/admin/machines/${ipv4}`,
        })
          .attr("target", "_blank")
          .attr("rel", "noreferrer"),
    broadest === undefined
      ? null
      : Button(h, {
          label: `Trace ${broadest.badge}`,
          icon: "target",
          pressed:
            props.pinned !== null &&
            props.pinned.via === broadest.trace.via &&
            props.pinned.rule === broadest.trace.rule,
          onClick: () => props.onPin(broadest.trace),
        }),
  ];
  return buttons.every((button) => button === null)
    ? null
    : Cluster(h).children(buttons);
};
