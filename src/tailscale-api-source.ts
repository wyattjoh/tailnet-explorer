import * as Tailscale from "@distilled.cloud/tailscale";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpClient from "effect/http/HttpClient";
import { PolicyFromHujson } from "./policy.ts";
import {
  SnapshotError,
  type Device,
  type Service,
  type Snapshot,
  type SnapshotSource,
} from "./snapshot.ts";

const decodePolicy = Schema.decodeUnknownSync(PolicyFromHujson);

/** How long one Worker instance keeps a snapshot before reading again. */
const SNAPSHOT_TTL_MS = 60_000;

/** Roles whose members `autogroup:admin` names. */
const ADMIN_ROLES = new Set(["owner", "admin"]);

/** A Service's hosts are looked up this many at a time. */
const HOST_LOOKUPS = 5;

const FAKE_TAILNET = "tailnet";

/**
 * What the API returns, as far as the mapping reads it. `hosts` holds the
 * node IDs from the Service's host list.
 */
export type ApiInput = {
  takenAt: string;
  devices: readonly Tailscale.Device[];
  users: readonly Tailscale.User[];
  services: readonly {
    service: Tailscale.VIPServiceInfo;
    hosts: readonly string[];
  }[];
  policyText: string;
  /** Hostname of the device the viewer uses (`EXPLORER_SELF_DEVICE`). */
  selfDevice?: string | undefined;
};

const label = (dnsName: string | undefined) =>
  (dnsName ?? "").split(".")[0] ?? "";

const OFFERS_EXIT = new Set(["0.0.0.0/0", "::/0"]);

const subnetRoutesOf = (device: Tailscale.Device) =>
  (device.enabledRoutes ?? []).filter((route) => !OFFERS_EXIT.has(route));

const toDevice = (device: Tailscale.Device, selfDevice: string): Device => {
  const subnetRoutes = subnetRoutesOf(device).sort();
  const tags = [...(device.tags ?? [])].sort();
  const online = Boolean(device.connectedToControl);
  const hostName = device.hostname ?? "";
  return {
    id:
      label(device.name) ||
      (hostName || device.nodeId || "unknown").toLowerCase(),
    hostName,
    dnsName: (device.name ?? "").replace(/\.$/, ""),
    os: device.os ?? "",
    ips: [...(device.addresses ?? [])],
    tags,
    owner: tags.length ? "tagged-devices" : (device.user ?? ""),
    online,
    ...(device.lastSeen && !online ? { lastSeen: device.lastSeen } : {}),
    // Approved routes only: an offered but unapproved exit node is no exit node.
    exitNode: (device.enabledRoutes ?? []).some((route) =>
      OFFERS_EXIT.has(route),
    ),
    self: selfDevice !== "" && hostName.toLowerCase() === selfDevice,
    ...(device.expires ? { expires: device.expires } : {}),
    ...(device.keyExpiryDisabled !== undefined
      ? { keyExpiryDisabled: device.keyExpiryDisabled }
      : {}),
    ...(device.updateAvailable !== undefined
      ? { updateAvailable: device.updateAvailable }
      : {}),
    ...(device.clientVersion ? { clientVersion: device.clientVersion } : {}),
    ...(device.authorized !== undefined
      ? { authorized: device.authorized }
      : {}),
    ...(subnetRoutes.length ? { subnetRoutes } : {}),
  };
};

/**
 * The tailnet's MagicDNS suffix (`<tailnet>.ts.net`): a device's name minus
 * its first label. Shared-in devices carry their own tailnet's suffix, so
 * the first member device decides.
 */
const tailnetOf = (devices: readonly Tailscale.Device[]) => {
  const own = devices.find((device) => !device.isExternal && device.name);
  const dns = (own?.name ?? "").replace(/\.$/, "");
  return dns.split(".").slice(1).join(".") || FAKE_TAILNET;
};

/**
 * Pure: the API's devices, users, Services (with their host lists) and
 * policy text as the explorer's snapshot. Host node IDs that name no listed
 * device are dropped; admins are the members whose role is owner or admin.
 */
export const toSnapshot = (input: ApiInput): Snapshot => {
  const selfDevice = (input.selfDevice ?? "").trim().toLowerCase();
  const mapped = input.devices.map((device) => ({
    node: device.nodeId,
    device: toDevice(device, selfDevice),
  }));
  const devices = mapped
    .map(({ device }) => device)
    .sort((a, b) => a.id.localeCompare(b.id));
  const idOfNode = new Map(
    mapped.flatMap(({ node, device }) =>
      node ? [[node, device.id] as const] : [],
    ),
  );
  const services = input.services
    .map(({ service, hosts }): Service => ({
      name: (service.name ?? "").startsWith("svc:")
        ? (service.name ?? "")
        : `svc:${service.name ?? ""}`,
      ips: [...(service.addrs ?? [])],
      hosts: hosts.flatMap((node) => idOfNode.get(node) ?? []),
      tags: [...(service.tags ?? [])].sort(),
      ports: [...(service.ports ?? [])].sort(),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const admins = input.users
    .filter(
      (user) =>
        user.type !== "shared" &&
        ADMIN_ROLES.has(user.role ?? "") &&
        user.loginName,
    )
    .map((user) => user.loginName as string)
    .sort();
  const people = input.users
    .filter((user) => user.type !== "shared" && user.loginName)
    .map((user) => ({
      login: user.loginName as string,
      name: user.displayName || (user.loginName as string),
    }))
    .sort((a, b) => a.login.localeCompare(b.login));
  return {
    takenAt: input.takenAt,
    tailnet: tailnetOf(input.devices),
    admins,
    people,
    devices,
    services,
    policy: decodePolicy(input.policyText),
    policyText: input.policyText,
  };
};

/**
 * A failed API call as the error `/api/graph` shows: what went wrong and,
 * for a refusal, which scopes the OAuth client needs. Never includes the
 * credentials or response bodies.
 */
export const toSnapshotError = (cause: unknown): SnapshotError => {
  if (cause instanceof SnapshotError) return cause;
  const tag = (cause as { _tag?: string } | null)?._tag ?? "";
  if (tag === "TokenRequestFailed")
    return new SnapshotError(
      "Tailscale refused the OAuth client. Check the configured OAuth client ID and secret.",
      503,
    );
  if (tag === "Forbidden" || tag === "Unauthorized")
    return new SnapshotError(
      "Tailscale refused a read: the OAuth client needs the scopes devices:core:read, users:read, services:read, policy_file:read and devices:posture_attributes:read.",
      502,
    );
  if (tag === "TooManyRequests")
    return new SnapshotError(
      "Tailscale is rate limiting the explorer; try again shortly.",
      502,
    );
  if (cause instanceof Schema.SchemaError)
    return new SnapshotError(
      `The policy file did not parse: ${cause.message}`,
      502,
    );
  return new SnapshotError(
    `Could not read the Tailscale API (${tag || "unexpected error"}).`,
    502,
  );
};

const readApi = (tailnet: string, selfDevice: string | undefined) =>
  Effect.gen(function* () {
    const [devices, users, services, policy] = yield* Effect.all(
      [
        Tailscale.listTailnetDevices({ tailnet, fields: "all" }),
        Tailscale.listUsers({ tailnet, type: "all" }),
        Tailscale.listServices({ tailnet }),
        Tailscale.getPolicyFile({ tailnet, accept: "application/hujson" }),
      ],
      { concurrency: "unbounded" },
    );
    const withHosts = yield* Effect.forEach(
      services.vipServices ?? [],
      (service) =>
        Tailscale.listServiceHosts({
          tailnet,
          serviceName: service.name ?? "",
        }).pipe(
          Effect.map((response) => ({
            service,
            hosts: (response.hosts ?? []).flatMap((host) => host.nodeId ?? []),
          })),
        ),
      { concurrency: HOST_LOOKUPS },
    );
    return toSnapshot({
      takenAt: new Date().toISOString(),
      devices: devices.devices ?? [],
      users: users.users ?? [],
      services: withHosts,
      policyText: policy.body,
      selfDevice,
    });
  });

/** What `tailscaleApiSource` needs: the OAuth client and where it reads. */
export type ApiSourceOptions = {
  clientId: string;
  clientSecret: string;
  /** `-` (default) is the OAuth client's own tailnet. */
  tailnet?: string | undefined;
  selfDevice?: string | undefined;
  /** Replaces `fetch` (tests). */
  fetch?: typeof globalThis.fetch;
  /** Replaces the clock (tests). */
  now?: () => number;
};

/**
 * The live tailnet through the Tailscale API: one snapshot per minute per
 * Worker instance, kept as plain data. Each read that misses the cache
 * fetches its own OAuth token and makes its own calls; nothing in flight is
 * shared between requests. A failed read is not cached.
 */
export const tailscaleApiSource = (
  options: ApiSourceOptions,
): SnapshotSource => {
  const now = options.now ?? Date.now;
  const tailnet = options.tailnet || "-";
  const origin = new URL(Tailscale.DEFAULT_API_BASE_URL).origin;
  const fetchTailscale = (async (
    input: RequestInfo | URL,
    init?: RequestInit,
  ) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.origin !== origin)
      throw new Error("Unexpected Tailscale API origin.");
    // Workerd does not support redirect: "error". Never replay credentials.
    return (options.fetch ?? globalThis.fetch)(input, {
      ...init,
      redirect: "manual",
    });
  }) as typeof globalThis.fetch;
  // Reject redirects (including opaque status 0) as HTTP status failures, not
  // transport failures the SDK would retry. Let the SDK classify other errors.
  const http = Layer.effect(
    HttpClient.HttpClient,
    Effect.map(
      HttpClient.HttpClient,
      HttpClient.filterStatus(
        (status) => status !== 0 && (status < 300 || status >= 400),
      ),
    ),
  ).pipe(
    Layer.provide(FetchHttpClient.layer),
    Layer.provide(Layer.succeed(FetchHttpClient.Fetch, fetchTailscale)),
  );
  // Built per read, never shared: workerd drops a promise created by one
  // request and settled in another, so an in-flight read or a token
  // refresh held across requests would fail every later request.
  const client = Tailscale.fromClientCredentials({
    clientId: options.clientId,
    clientSecret: Redacted.make(options.clientSecret),
  }).pipe(Layer.provideMerge(http));
  let cached: { at: number; snapshot: Snapshot } | undefined;
  return {
    read: async () => {
      if (cached && now() - cached.at < SNAPSHOT_TTL_MS) return cached.snapshot;
      const snapshot = await Effect.runPromise(
        readApi(tailnet, options.selfDevice).pipe(Effect.provide(client)),
      ).catch((cause) => {
        throw toSnapshotError(cause);
      });
      cached = { at: now(), snapshot };
      return snapshot;
    },
  };
};
