import type { Node } from "./layout.ts";

const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;

/** A node's field by name, as the snapshot lists it. */
export const fieldOf = (node: Node, name: string) =>
  node.fields.find((field) => field.name === name)?.value;

/** A node's tailnet addresses. */
const ipsOf = (node: Node) =>
  (fieldOf(node, "Tailnet IPs") ?? node.address ?? "").split(", ");

/** The first IPv4 among a node's addresses. */
export const ipv4Of = (node: Node) => ipsOf(node).find((ip) => IPV4.test(ip));

/** The first IPv6 among a node's addresses. */
export const ipv6Of = (node: Node) =>
  ipsOf(node).find((ip) => ip.includes(":"));

/** A timestamp as a short local date, or undefined when it doesn't parse. */
export const dateOf = (when: string | undefined) => {
  const time = Date.parse(when ?? "");
  return Number.isNaN(time)
    ? undefined
    : new Date(time).toLocaleDateString(undefined, {
        year: "numeric",
        month: "short",
        day: "numeric",
      });
};
