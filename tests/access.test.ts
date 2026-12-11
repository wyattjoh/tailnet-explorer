import { describe, expect, it, mock } from "bun:test";
import worker, { createExplorerWorker } from "../src/worker.ts";
import { accessDenial, forbidden, authorizeRequest } from "../src/access.ts";
import { allowedLogins } from "../src/auth-config.ts";

const allowed = allowedLogins("admin@github, admin@passkey");

const base64url = (binary: string) =>
  btoa(binary).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");

const accessWorker = (team: string) => ({
  env: {
    EXPLORER_AUTH: "access",
    EXPLORER_ACCESS_TEAM_DOMAIN: `${team}.cloudflareaccess.com`,
    EXPLORER_ACCESS_AUD: "expected-aud",
    EXPLORER_ALLOWED_LOGINS: "admin@example.test",
    ASSETS: { fetch: async () => new Response("asset") },
  },
  request: (jwt: string) =>
    new Request("https://explorer.example/", {
      headers: { "Cf-Access-Jwt-Assertion": jwt },
    }),
});

const accessSigner = async (kid: string) => {
  const pair = await crypto.subtle.generateKey(
    {
      name: "RSASSA-PKCS1-v1_5",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    },
    true,
    ["sign", "verify"],
  );
  return {
    jwk: { ...(await crypto.subtle.exportKey("jwk", pair.publicKey)), kid },
    token: async (
      env: ReturnType<typeof accessWorker>["env"],
      claims: Record<string, unknown> = {},
      corruptSignature = false,
    ) => {
      const header = base64url(JSON.stringify({ alg: "RS256", kid }));
      const payload = base64url(
        JSON.stringify({
          iss: `https://${env.EXPLORER_ACCESS_TEAM_DOMAIN}`,
          aud: env.EXPLORER_ACCESS_AUD,
          exp: Math.floor(Date.now() / 1000) + 60,
          email: "admin@example.test",
          ...claims,
        }),
      );
      const input = `${header}.${payload}`;
      const signature = new Uint8Array(
        await crypto.subtle.sign(
          "RSASSA-PKCS1-v1_5",
          pair.privateKey,
          new TextEncoder().encode(input),
        ),
      );
      if (corruptSignature) signature[0] = signature[0]! ^ 1;
      return `${input}.${base64url(String.fromCharCode(...signature))}`;
    },
  };
};

const withKeyFetch = async (
  fetchKeys: (url: string, init?: RequestInit) => Promise<Response>,
  run: () => Promise<void>,
) => {
  const previousFetch = globalThis.fetch;
  globalThis.fetch = fetchKeys as typeof fetch;
  try {
    await run();
  } finally {
    globalThis.fetch = previousFetch;
  }
};

describe("allowedLogins", () => {
  it("trims and lowercases each login and drops empty entries", () => {
    expect([...allowedLogins(" A@github ,,b@passkey, ")]).toEqual([
      "a@github",
      "b@passkey",
    ]);
  });

  it.each([undefined, "", " , "])("allows no one for %p", (list) => {
    expect(allowedLogins(list).size).toBe(0);
  });
});

describe("accessDenial", () => {
  it.each(["admin@github", "admin@passkey", " Admin@GitHub "])(
    "allows %p",
    (login) => {
      expect(accessDenial(login, allowed)).toBeUndefined();
    },
  );

  it.each([null, "", "   "])("refuses a missing login (%p)", (login) => {
    expect(accessDenial(login, allowed)).toBe(
      "Forbidden: no tailnet identity on this request.",
    );
  });

  it("refuses a login not on the list", () => {
    expect(accessDenial("viewer@github", allowed)).toBe(
      "Forbidden: this tailnet login may not use the explorer.",
    );
  });

  it("refuses everyone when the list is empty", () => {
    expect(accessDenial("admin@github", allowedLogins(""))).toBeDefined();
  });
});

describe("authorizeRequest", () => {
  it("the Worker admits an allowed tailnet-header login and refuses other logins", async () => {
    const env = {
      EXPLORER_AUTH: "tailnet-header",
      EXPLORER_ALLOWED_LOGINS: "admin@example.test",
      ASSETS: { fetch: async () => new Response("asset", { status: 200 }) },
    };
    const allowedResponse = await worker.fetch(
      new Request("https://explorer.example/", {
        headers: { "Tailscale-User-Login": "admin@example.test" },
      }),
      env,
    );
    expect(allowedResponse.status).toBe(200);
    const refusedResponse = await worker.fetch(
      new Request("https://explorer.example/", {
        headers: { "Tailscale-User-Login": "other@example.test" },
      }),
      env,
    );
    expect(refusedResponse.status).toBe(403);
  });

  it("the Worker rejects a forged tailnet header in Access mode", async () => {
    const response = await worker.fetch(
      new Request("https://explorer.example/", {
        headers: { "Tailscale-User-Login": "admin@example.test" },
      }),
      {
        EXPLORER_AUTH: "access",
        EXPLORER_ACCESS_TEAM_DOMAIN: "team.cloudflareaccess.com",
        EXPLORER_ACCESS_AUD: "expected-aud",
        ASSETS: { fetch: async () => new Response("asset", { status: 200 }) },
      },
    );
    expect(response.status).toBe(403);
  });

  it("the Worker denies missing auth configuration and the none strategy", async () => {
    const assets = {
      fetch: async () => new Response("asset", { status: 200 }),
    };
    for (const env of [
      { EXPLORER_AUTH: "tailnet-header", ASSETS: assets },
      { EXPLORER_AUTH: "none", ASSETS: assets },
      { EXPLORER_AUTH: "access", ASSETS: assets },
    ]) {
      const response = await worker.fetch(
        new Request("https://explorer.example/"),
        env,
      );
      expect(response.status).toBe(403);
    }
  });

  it("tailnet-header admits only an allowed login", async () => {
    const request = new Request("https://explorer.example/", {
      headers: { "Tailscale-User-Login": "admin@example.test" },
    });
    expect(
      await authorizeRequest(request, {
        EXPLORER_AUTH: "tailnet-header",
        EXPLORER_ALLOWED_LOGINS: "admin@example.test",
      }),
    ).toBeUndefined();
    expect(
      await authorizeRequest(
        new Request(request.url, {
          headers: { "Tailscale-User-Login": "intruder@example.test" },
        }),
        {
          EXPLORER_AUTH: "tailnet-header",
          EXPLORER_ALLOWED_LOGINS: "admin@example.test",
        },
      ),
    ).toContain("may not use");
  });

  it("tailnet-header is denied when its allowed-login list is missing", async () => {
    expect(
      await authorizeRequest(new Request("https://explorer.example/"), {
        EXPLORER_AUTH: "tailnet-header",
      }),
    ).toContain("not configured");
  });

  it("access mode rejects missing assertions and ignores the tailnet header", async () => {
    const request = new Request("https://explorer.example/", {
      headers: { "Tailscale-User-Login": "admin@example.test" },
    });
    expect(
      await authorizeRequest(request, {
        EXPLORER_AUTH: "access",
        EXPLORER_ACCESS_TEAM_DOMAIN: "team.cloudflareaccess.com",
        EXPLORER_ACCESS_AUD: "audience",
      }),
    ).toContain("Access JWT");
  });

  it("rejects malformed Access team domains without fetching keys", async () => {
    const { env, request } = accessWorker("disallowed");
    const signing = await accessSigner("disallowed-key");
    const fetchKeys = mock(async () => Response.json({ keys: [signing.jwk] }));
    await withKeyFetch(fetchKeys, async () => {
      for (const domain of [
        "disallowed.cloudflareaccess.com:8443",
        "disallowed.cloudflareaccess.com?query",
        "https://disallowed.cloudflareaccess.com",
        "disallowed.cloudflareaccess.com.",
        "disallowed.example.test",
      ]) {
        const bindings = { ...env, EXPLORER_ACCESS_TEAM_DOMAIN: domain };
        expect(
          (await worker.fetch(request(await signing.token(bindings)), bindings))
            .status,
        ).toBe(403);
      }
      expect(fetchKeys).not.toHaveBeenCalled();
    });
  });

  it("rejects redirects when fetching Access signing keys", async () => {
    const { env, request } = accessWorker("redirect");
    const signing = await accessSigner("redirect-key");
    const fetchKeys = mock(async (_url: string, init?: RequestInit) =>
      init?.redirect === "error"
        ? Response.redirect("https://other.example.test/keys")
        : Response.json({ keys: [signing.jwk] }),
    );
    await withKeyFetch(fetchKeys, async () => {
      expect(
        (await worker.fetch(request(await signing.token(env)), env)).status,
      ).toBe(403);
      expect(fetchKeys).toHaveBeenCalledTimes(1);
    });
  });

  it("does not share pending JWKS fetches between cold Worker requests", async () => {
    const { env, request } = accessWorker("concurrent");
    const signing = await accessSigner("concurrent-key");
    const token = await signing.token(env);
    const pending = Promise.withResolvers<Response>();
    const fetchKeys = mock(async () =>
      Response.json({ keys: [signing.jwk] }),
    ).mockImplementationOnce(() => pending.promise);
    await withKeyFetch(fetchKeys, async () => {
      const first = worker.fetch(request(token), env);
      const second = worker.fetch(request(token), env);
      try {
        expect(fetchKeys).toHaveBeenCalledTimes(2);
        expect((await second).status).toBe(200);
      } finally {
        // Cancellation of the first request's I/O must not deny the second.
        pending.reject(new Error("first request was cancelled"));
        await Promise.all([first, second]);
      }
      expect((await first).status).toBe(403);
      expect((await worker.fetch(request(token), env)).status).toBe(200);
      expect(fetchKeys).toHaveBeenCalledTimes(2);
    });
  });

  it("refreshes cached keys once for an unknown kid and uses the rotated key", async () => {
    const { env, request } = accessWorker("rotation");
    const old = await accessSigner("old-key");
    const rotated = await accessSigner("rotated-key");
    const fetchKeys = mock(async () =>
      Response.json({ keys: [rotated.jwk] }),
    ).mockImplementationOnce(async () => Response.json({ keys: [old.jwk] }));
    await withKeyFetch(fetchKeys, async () => {
      expect(
        (await worker.fetch(request(await old.token(env)), env)).status,
      ).toBe(200);
      const rotatedToken = await rotated.token(env);
      expect((await worker.fetch(request(rotatedToken), env)).status).toBe(200);
      expect(fetchKeys).toHaveBeenCalledTimes(2);
      expect((await worker.fetch(request(rotatedToken), env)).status).toBe(200);
      expect(fetchKeys).toHaveBeenCalledTimes(2);
      expect(
        (await worker.fetch(request(await old.token(env)), env)).status,
      ).toBe(403);
      expect(fetchKeys).toHaveBeenCalledTimes(3);
    });
  });

  it("the Worker verifies Access JWT signature, issuer, audience, expiry and optional login", async () => {
    const { env, request } = accessWorker("claims");
    const { jwk, token } = await accessSigner("claims-key");
    const fetchKeys = mock(async () => Response.json({ keys: [jwk] }));
    await withKeyFetch(fetchKeys, async () => {
      const normalizedBindings = {
        ...env,
        EXPLORER_ACCESS_TEAM_DOMAIN: " CLAIMS.CloudflareAccess.com ",
      };
      expect(
        (await worker.fetch(request(await token(env)), normalizedBindings))
          .status,
      ).toBe(200);
      expect(fetchKeys).toHaveBeenCalledWith(
        `https://${env.EXPLORER_ACCESS_TEAM_DOMAIN}/cdn-cgi/access/certs`,
        { redirect: "error" },
      );
      const invalid = [
        ["forged signature", await token(env, {}, true)],
        ["wrong audience", await token(env, { aud: "wrong-aud" })],
        ["expired token", await token(env, { exp: 1 })],
        [
          "wrong issuer",
          await token(env, { iss: "https://wrong.example.test" }),
        ],
      ] as const;
      for (const [reason, jwt] of invalid) {
        const response = await worker.fetch(request(jwt), env);
        expect(response.status, reason).toBe(403);
        expect(await response.text()).toContain("invalid or expired");
      }
      const otherLogin = await token(env, { email: "other@example.test" });
      expect((await worker.fetch(request(otherLogin), env)).status).toBe(403);
      expect(
        (
          await worker.fetch(request(otherLogin), {
            ...env,
            EXPLORER_ALLOWED_LOGINS: "",
          })
        ).status,
      ).toBe(200);
    });
  });
});

describe("the Worker's preview auth", () => {
  it("keeps preview writes bearer-only in every auth mode without opening reads", async () => {
    const stored = new Map<string, string>();
    const previewWorker = createExplorerWorker({
      local: false,
      production: true,
    });
    const base = {
      ...accessWorker("preview").env,
      EXPLORER_PREVIEWS: "true",
      EXPLORER_PREVIEW_TOKEN: "fixture-preview-token",
      PREVIEWS: {
        get: async (key: string) => stored.get(key) ?? null,
        put: async (key: string, value: string) => {
          stored.set(key, value);
        },
        delete: async (key: string) => {
          stored.delete(key);
        },
        list: async () => ({ keys: [], list_complete: true }),
      },
    };
    const url = "https://explorer.example/api/previews/7";
    const valid = "Bearer fixture-preview-token";
    const body = JSON.stringify({
      policy: '{ "grants": [] }',
      title: "Preview fixture",
      url: "https://git.example.test/pr/7",
      headSha: "0123456789abcdef0123456789abcdef01234567",
    });
    for (const EXPLORER_AUTH of ["access", "tailnet-header", "none"]) {
      const env = { ...base, EXPLORER_AUTH };
      const send = (method: string, bearer: string | undefined) =>
        previewWorker.fetch(
          new Request(url, {
            method,
            headers: bearer === undefined ? {} : { Authorization: bearer },
            ...(method === "PUT" ? { body } : {}),
          }),
          env,
        );
      for (const bearer of [undefined, "Bearer wrong-token"]) {
        expect((await send("PUT", bearer)).status, EXPLORER_AUTH).toBe(401);
      }
      expect(stored.size).toBe(0);
      expect((await send("PUT", valid)).status, EXPLORER_AUTH).toBe(200);
      expect(stored.has("preview:7")).toBe(true);
      for (const bearer of [undefined, "Bearer wrong-token"]) {
        expect((await send("DELETE", bearer)).status, EXPLORER_AUTH).toBe(401);
      }
      expect(stored.has("preview:7")).toBe(true);
      expect((await send("DELETE", valid)).status, EXPLORER_AUTH).toBe(204);
      expect(stored.size).toBe(0);
      expect(
        (
          await previewWorker.fetch(
            new Request("https://explorer.example/api/previews", {
              headers: { Authorization: valid },
            }),
            env,
          )
        ).status,
        EXPLORER_AUTH,
      ).toBe(403);
    }
  });
});

describe("forbidden", () => {
  it("answers 403 in plain text, never cached", async () => {
    const response = forbidden("Forbidden: nope.");
    expect(response.status).toBe(403);
    expect(response.headers.get("Content-Type")).toBe(
      "text/plain; charset=utf-8",
    );
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.text()).toBe("Forbidden: nope.");
  });
});
