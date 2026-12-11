import { describe, expect, test } from "bun:test";
import type * as Tailscale from "@distilled.cloud/tailscale";
import { buildGraph } from "../src/graph.ts";
import { SnapshotError } from "../src/snapshot.ts";
import { tailscaleApiSource, toSnapshot } from "../src/tailscale-api-source.ts";
import { getGraph } from "./fixtures/graph-route.ts";

// Invented tailnet; never paste real device data here.
const POLICY = `{
  // admins may reach everything
  "grants": [{ "src": ["autogroup:admin"], "dst": ["*"], "ip": ["*"] }],
}`;

const DEVICES = [
  {
    nodeId: "nA",
    name: "laptop.example-tail.example.test.",
    hostname: "Laptop",
    os: "macOS",
    addresses: ["100.64.0.1"],
    user: "alice@example.com",
    connectedToControl: true,
    tags: [],
    enabledRoutes: [],
  },
  {
    nodeId: "nB",
    name: "box.example-tail.example.test.",
    hostname: "box",
    os: "linux",
    addresses: ["100.64.0.2"],
    user: "alice@example.com",
    connectedToControl: false,
    lastSeen: "2026-12-01T00:00:00Z",
    tags: ["tag:server", "tag:dev"],
    enabledRoutes: ["0.0.0.0/0", "::/0"],
    advertisedRoutes: ["0.0.0.0/0", "::/0"],
  },
  {
    nodeId: "nC",
    name: "relay.example-tail.example.test.",
    hostname: "relay",
    user: "alice@example.com",
    tags: ["tag:server"],
    advertisedRoutes: ["0.0.0.0/0", "::/0"],
    enabledRoutes: [],
  },
  {
    nodeId: "nD",
    name: "friend.other-tail.example.test.",
    hostname: "friend",
    user: "bob@other.example",
    isExternal: true,
  },
];

const USERS: Tailscale.User[] = [
  { loginName: "alice@example.com", role: "owner", type: "member" },
  { loginName: "carol@example.com", role: "member", type: "member" },
  { loginName: "dave@example.com", role: "admin", type: "member" },
  { loginName: "bob@other.example", role: "member", type: "shared" },
];

const SERVICES = [
  {
    service: {
      name: "svc:wiki",
      addrs: ["100.100.0.1"],
      tags: ["tag:web"],
      ports: ["tcp:443"],
    },
    hosts: ["nB", "nC", "nZ"],
  },
  { service: { name: "svc:idle", addrs: [] }, hosts: [] },
];

const input = {
  takenAt: "2026-12-07T00:00:00.000Z",
  devices: DEVICES,
  users: USERS,
  services: SERVICES,
  policyText: POLICY,
};

describe("toSnapshot", () => {
  const snap = toSnapshot({ ...input, selfDevice: "LAPTOP" });
  const byId = new Map(snap.devices.map((d) => [d.id, d]));

  test("maps devices", () => {
    expect(snap.devices.map((d) => d.id)).toEqual([
      "box",
      "friend",
      "laptop",
      "relay",
    ]);
    expect(byId.get("laptop")).toMatchObject({
      dnsName: "laptop.example-tail.example.test",
      owner: "alice@example.com",
      online: true,
      ips: ["100.64.0.1"],
    });
    expect(byId.get("laptop")?.lastSeen).toBeUndefined();
    expect(byId.get("box")).toMatchObject({
      owner: "tagged-devices",
      online: false,
      lastSeen: "2026-12-01T00:00:00Z",
      tags: ["tag:dev", "tag:server"],
    });
  });

  test("an exit node needs approved routes", () => {
    expect(byId.get("box")?.exitNode).toBe(true);
    expect(byId.get("relay")?.exitNode).toBe(false);
  });

  test("self comes from the configured hostname only", () => {
    expect(snap.devices.filter((d) => d.self).map((d) => d.id)).toEqual([
      "laptop",
    ]);
    expect(toSnapshot(input).devices.some((d) => d.self)).toBe(false);
  });

  test("admins are members with an owner or admin role", () => {
    expect(snap.admins).toEqual(["alice@example.com", "dave@example.com"]);
  });

  test("an untagged device with no user has no owner", () => {
    const solo = toSnapshot({
      ...input,
      devices: [
        {
          nodeId: "nX",
          name: "solo.example-tail.example.test.",
          hostname: "solo",
        },
      ],
    });
    expect(solo.devices[0]?.owner).toBe("");
    const node = buildGraph(solo).nodes.find((item) => item.id === "solo");
    expect(node?.owner).toBeUndefined();
  });

  test("shared-in devices are kept, with their own owner", () => {
    expect(byId.get("friend")?.owner).toBe("bob@other.example");
  });

  test("Services list every known host", () => {
    expect(snap.services).toEqual([
      { name: "svc:idle", ips: [], hosts: [], tags: [], ports: [] },
      {
        name: "svc:wiki",
        ips: ["100.100.0.1"],
        hosts: ["box", "relay"],
        tags: ["tag:web"],
        ports: ["tcp:443"],
      },
    ]);
  });

  test("the tailnet is the members' MagicDNS suffix; the policy keeps its text", () => {
    expect(snap.tailnet).toBe("example-tail.example.test");
    expect(snap.policyText).toBe(POLICY);
    expect(snap.policy.grants).toHaveLength(1);
  });
});

const json = (body: unknown, status = 200) => Response.json(body, { status });

/** A fake Tailscale API; `calls` records each request's path. */
const fakeApi = (overrides: Record<string, () => Response> = {}) => {
  const calls: string[] = [];
  const seen: { auth: string | null; body: string }[] = [];
  const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const request =
      input instanceof Request ? input : new Request(String(input), init);
    const { pathname } = new URL(request.url);
    calls.push(pathname);
    if (pathname.endsWith("/oauth/token"))
      seen.push({ auth: null, body: await request.text() });
    else seen.push({ auth: request.headers.get("authorization"), body: "" });
    const handler = overrides[pathname];
    if (handler) return handler();
    if (pathname.endsWith("/oauth/token"))
      return json({ access_token: "tok", expires_in: 3600 });
    if (pathname.includes("/services/"))
      return json({
        hosts: pathname.includes("wiki")
          ? [{ nodeId: "nB" }, { nodeId: "nC" }]
          : [],
      });
    if (pathname.endsWith("/devices")) return json({ devices: DEVICES });
    if (pathname.endsWith("/users")) return json({ users: USERS });
    if (pathname.endsWith("/services"))
      return json({ vipServices: SERVICES.map((s) => s.service) });
    if (pathname.endsWith("/acl"))
      return new Response(POLICY, {
        headers: { "Content-Type": "application/hujson", ETag: '"x"' },
      });
    return json({ message: "not found" }, 404);
  }) as typeof globalThis.fetch;
  return { fetch, calls, seen };
};

const source = (api: ReturnType<typeof fakeApi>, now = () => 0) =>
  tailscaleApiSource({
    clientId: "client-id",
    clientSecret: "client-secret",
    fetch: api.fetch,
    now,
  });

describe("tailscaleApiSource", () => {
  test("reads the tailnet with a bearer token and caches it for a minute", async () => {
    const api = fakeApi();
    let clock = 0;
    const live = source(api, () => clock);
    const first = await live.read();
    expect(first.devices).toHaveLength(4);
    expect(first.services.map((s) => s.name)).toEqual(["svc:idle", "svc:wiki"]);
    const calls = api.calls.length;
    expect(api.calls.filter((p) => p.endsWith("/oauth/token"))).toHaveLength(1);
    expect(
      api.seen
        .filter((s) => s.auth !== null)
        .every((s) => s.auth === "Bearer tok"),
    ).toBe(true);

    clock = 30_000;
    expect(await live.read()).toBe(first);
    expect(api.calls).toHaveLength(calls);

    clock = 61_000;
    await live.read();
    expect(api.calls.length).toBeGreaterThan(calls);
    // A read that misses the cache gets its own token: nothing in flight
    // outlives the request that started it.
    expect(api.calls.filter((p) => p.endsWith("/oauth/token"))).toHaveLength(2);
  });

  test("concurrent reads share nothing in flight", async () => {
    // workerd drops a promise settled in a request other than the one that
    // created it, so two requests that miss the cache each read on their own.
    const api = fakeApi();
    const live = source(api);
    const [a, b] = await Promise.all([live.read(), live.read()]);
    expect(a).not.toBe(b);
    expect(a.devices).toEqual(b.devices);
    expect(
      api.calls.filter((p) => p.endsWith("/tailnet/-/devices")),
    ).toHaveLength(2);
  });

  test.each([
    ["/api/v2/oauth/token", 307, 503],
    ["/api/v2/tailnet/-/devices", 307, 502],
    ["/api/v2/tailnet/-/devices", 0, 502],
  ] as const)(
    "does not follow or retry upstream redirects from %s (status %i)",
    async (path, upstreamStatus, status) => {
      const origin = "https://api.tailscale.com";
      const destination = "https://unexpected.example.test";
      const requests: Request[] = [];
      const api = fakeApi();
      const transport = (async (
        input: RequestInfo | URL,
        init?: RequestInit,
      ) => {
        const request = new Request(input, init);
        requests.push(request);
        const url = new URL(request.url);
        if (url.pathname === path)
          return upstreamStatus === 0
            ? Response.error()
            : Response.redirect(destination + "/redirect", upstreamStatus);
        if (url.origin !== origin) throw new Error("Cross-origin request");
        return api.fetch(input, init);
      }) as typeof globalThis.fetch;
      const response = await getGraph(
        tailscaleApiSource({
          clientId: "client-id",
          clientSecret: "fixture-secret",
          fetch: transport,
        }),
      );
      expect(response.status).toBe(status);
      expect(
        requests.filter(({ url }) => new URL(url).pathname === path),
      ).toHaveLength(1);
      expect(requests.every(({ url }) => new URL(url).origin === origin)).toBe(
        true,
      );
      expect(requests.every(({ redirect }) => redirect === "manual")).toBe(
        true,
      );
      if (status === 503) expect(requests).toHaveLength(1);
      expect(await response.text()).not.toContain("fixture-secret");
    },
  );

  test("a rejected OAuth client is a 503 that names no secret", async () => {
    const api = fakeApi({
      "/api/v2/oauth/token": () =>
        json({ message: "invalid_client: client-secret" }, 401),
    });
    const error = await source(api)
      .read()
      .catch((cause) => cause);
    expect(error).toBeInstanceOf(SnapshotError);
    expect(error.status).toBe(503);
    expect(error.message).toContain("OAuth client");
    expect(error.message).not.toContain("client-secret");
  });

  test("a refused read is a 502 naming the scopes, and is not cached", async () => {
    let refuse = true;
    const api = fakeApi({
      "/api/v2/tailnet/-/users": () =>
        refuse ? json({ message: "forbidden" }, 403) : json({ users: USERS }),
    });
    const live = source(api);
    const error = await live.read().catch((cause) => cause);
    expect(error).toBeInstanceOf(SnapshotError);
    expect(error.status).toBe(502);
    expect(error.message).toContain("users:read");
    refuse = false;
    expect((await live.read()).admins).toHaveLength(2);
  });

  test("/api/graph shows the error to the page", async () => {
    const api = fakeApi({
      "/api/v2/oauth/token": () => json({ message: "invalid_client" }, 401),
    });
    const response = await getGraph(source(api));
    expect(response.status).toBe(503);
    expect(((await response.json()) as { error: string }).error).toContain(
      "OAuth client",
    );
  });

  test("/api/graph draws a hosting edge for each host", async () => {
    const response = await getGraph(source(fakeApi()));
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      edges: { kind: string; from: string; to: string }[];
    };
    expect(
      body.edges
        .filter((e) => e.kind === "hosts")
        .map((e) => e.from + ">" + e.to),
    ).toEqual(["svc:wiki>box", "svc:wiki>relay"]);
  });
});
