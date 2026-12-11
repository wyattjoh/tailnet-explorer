import { Schema } from "effect";
import { Policy, type PolicyInput } from "../../src/policy.ts";
import type { Device, Service, Snapshot } from "../../src/snapshot.ts";

/** A synthetic device with defaults: untagged, owned by a test user, online. */
export const device = (id: string, props: Partial<Device> = {}): Device => ({
  id,
  hostName: id,
  dnsName: `${id}.example.test`,
  os: "linux",
  ips: [],
  tags: [],
  owner: props.tags?.length ? "tagged-devices" : "admin@example.test",
  online: true,
  exitNode: false,
  self: false,
  ...props,
});

export const service = (
  name: string,
  props: Partial<Service> = {},
): Service => ({
  name,
  ips: [],
  hosts: [],
  tags: [],
  ports: [],
  ...props,
});

/** A snapshot of these devices and Services under this policy. */
export const snapshot = (
  policy: PolicyInput,
  devices: Device[],
  services: Service[] = [],
  admins: string[] = ["admin@example.test"],
): Snapshot => ({
  takenAt: "2026-12-07T00:00:00.000Z",
  tailnet: "example.test",
  admins,
  people: [],
  devices,
  services,
  policy: Schema.decodeUnknownSync(Policy)(policy),
});
