import type { Policy } from "./policy.ts";

/**
 * A tailnet device as the Tailscale API lists it. `id` is the first label of its MagicDNS name,
 * unique in the tailnet; `owner` is the owner's login name, or
 * `tagged-devices` for a tagged device, or "" for an untagged device with no user.
 */
export type Device = {
  id: string;
  hostName: string;
  dnsName: string;
  os: string;
  ips: string[];
  tags: string[];
  owner: string;
  online: boolean;
  /** ISO time; absent while online or when never seen. */
  lastSeen?: string;
  /** Offers itself as an exit node and an admin approved the route. */
  exitNode: boolean;
  /** The device `EXPLORER_SELF_DEVICE` names, the one the viewer uses. */
  self: boolean;
  /** ISO time its node key expires. */
  expires?: string;
  keyExpiryDisabled?: boolean;
  updateAvailable?: boolean;
  clientVersion?: string;
  /** Absent when the API did not say; `false` waits for an admin. */
  authorized?: boolean;
  /** Enabled non-exit routes the device advertises (subnet router). */
  subnetRoutes?: string[];
};

/** A tailnet member as an owner is shown: login name and display name. */
export type Person = { login: string; name: string };

/**
 * A Tailscale Service (`svc:<name>`): its virtual IPs, tags and the ids of
 * the devices that host it (none, one or several).
 */
export type Service = {
  name: string;
  ips: string[];
  hosts: string[];
  tags: string[];
  ports: string[];
};

/**
 * Everything the explorer reads (`takenAt` is when it was read: every
 * relative-time decision measures from it): devices, Services, the parsed policy, and
 * the logins treated as `autogroup:admin` (users whose role is owner or
 * admin).
 */
export type Snapshot = {
  takenAt: string;
  tailnet: string;
  admins: string[];
  /** Members (not shared-in users), for showing an owner by name. */
  people: Person[];
  devices: Device[];
  services: Service[];
  policy: Policy;
  /** The policy file's text, so the explorer can show each rule as written. */
  policyText?: string;
};

/**
 * Why a snapshot could not be read: `status` is what `/api/graph` answers
 * (503 when the Worker is not set up to read, 502 when Tailscale failed it)
 * and `message` is shown on the page. Never carries a secret.
 */
export class SnapshotError extends Error {
  constructor(
    message: string,
    readonly status: 502 | 503,
  ) {
    super(message);
    this.name = "SnapshotError";
  }
}

/**
 * Where the Worker reads the snapshot from: the Tailscale API in production
 * (see `tailscale-api-source.ts`), a fake in tests. Fails with
 * `SnapshotError`.
 */
export type SnapshotSource = {
  read(): Promise<Snapshot>;
};
