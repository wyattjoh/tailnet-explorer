import { describe, expect, test } from "bun:test";
import { Effect, Layer } from "effect";
import { HttpRouter } from "effect/http";
import { isPreviewWrite } from "../src/access.ts";
import { ApiRoutes } from "../src/api.ts";
import { createExplorerWorker } from "../src/worker.ts";
import {
  kvPreviewStore,
  layerPreviews,
  type KvNamespace,
  type PreviewStore,
} from "../src/preview-store.ts";
import {
  bearerMatches,
  checkUpload,
  decodeStored,
  MAX_POLICY_BYTES,
  previewNumber,
  PREVIEW_TTL_SECONDS,
  type PreviewRecord,
} from "../src/previews.ts";
import type { SnapshotSource } from "../src/snapshot.ts";
import { layerSource } from "../src/ui/services/TailnetGraphWorker.ts";
import { device, snapshot } from "./fixtures/tailnet.ts";

const SHA = "0123456789abcdef0123456789abcdef01234567";
const NOW = new Date("2026-12-01T00:00:00.000Z");
const POLICY = `{
  // Only a to b.
  "grants": [{ "src": ["*"], "dst": ["*"], "ip": ["*"] },],
}`;
const upload = (fields: Record<string, unknown> = {}) =>
  JSON.stringify({
    policy: POLICY,
    title: "Add a grant",
    url: "https://git.example/pr/7",
    headSha: SHA,
    ...fields,
  });

describe("previewNumber", () => {
  test.each([
    ["7", 7],
    ["1234", 1234],
  ])("reads %p", (text, number) => {
    expect(previewNumber(text)).toBe(number);
  });

  test.each([
    undefined,
    "",
    "0",
    "07",
    "-1",
    "1.5",
    "1e3",
    "abc",
    "99999999999999999",
  ])("refuses %p", (text) => {
    expect(previewNumber(text)).toBeUndefined();
  });
});

describe("checkUpload", () => {
  test("keeps a valid upload as a record, the title trimmed", () => {
    expect(checkUpload("7", upload({ title: "  Add a grant " }), NOW)).toEqual({
      ok: true,
      record: {
        policy: POLICY,
        number: 7,
        title: "Add a grant",
        url: "https://git.example/pr/7",
        headSha: SHA,
        updatedAt: NOW.toISOString(),
      },
    });
  });

  test.each([
    ["a bad number", "x", upload(), "PR number"],
    ["a body that is not JSON", "7", "nope", "body"],
    ["a missing field", "7", JSON.stringify({ policy: POLICY }), "body"],
    [
      "a policy that does not parse",
      "7",
      upload({ policy: "{ grants: " }),
      "does not parse",
    ],
    [
      "a policy of the wrong shape",
      "7",
      upload({ policy: '{"grants": 3}' }),
      "does not parse",
    ],
    ["an empty title", "7", upload({ title: "  " }), "title"],
    ["a long title", "7", upload({ title: "x".repeat(301) }), "title"],
    ["an http url", "7", upload({ url: "http://git.example/pr/7" }), "https"],
    ["a url that is not one", "7", upload({ url: "not a url" }), "https"],
    [
      "a long url",
      "7",
      upload({ url: `https://x/${"a".repeat(2048)}` }),
      "https",
    ],
    ["a short sha", "7", upload({ headSha: "abc123" }), "headSha"],
  ])("refuses %s", (_, segment, body, words) => {
    const check = checkUpload(segment, body, NOW);
    expect(check.ok).toBe(false);
    if (!check.ok) expect(check.error).toContain(words);
  });

  test("refuses a policy over the size limit", () => {
    const policy = `{"grants": []}${" ".repeat(MAX_POLICY_BYTES)}`;
    const check = checkUpload("7", upload({ policy }), NOW);
    expect(check).toEqual({
      ok: false,
      error: `The policy is larger than ${MAX_POLICY_BYTES} bytes.`,
    });
  });
});

describe("bearerMatches", () => {
  test("matches the exact bearer token only", () => {
    expect(bearerMatches("Bearer s3cret", "s3cret")).toBe(true);
    expect(bearerMatches("Bearer s3cre", "s3cret")).toBe(false);
    expect(bearerMatches("Bearer s3cretx", "s3cret")).toBe(false);
    expect(bearerMatches("Bearer S3cret", "s3cret")).toBe(false);
    expect(bearerMatches("s3cret", "s3cret")).toBe(false);
    expect(bearerMatches("Basic s3cret", "s3cret")).toBe(false);
    expect(bearerMatches(null, "s3cret")).toBe(false);
  });

  test("an unconfigured token matches nothing", () => {
    expect(bearerMatches("Bearer ", "")).toBe(false);
    expect(bearerMatches("Bearer x", "")).toBe(false);
  });
});

describe("isPreviewWrite", () => {
  test.each([
    ["PUT", "/api/previews/7", true],
    ["DELETE", "/api/previews/7", true],
    ["GET", "/api/previews/7", false],
    ["GET", "/api/previews", false],
    ["PUT", "/api/previews", false],
    ["PUT", "/api/previews/7/x", false],
    ["PUT", "/api/previews/7/", false],
    ["PUT", "/api/previews/07", false],
    ["PUT", "/api/previews/abc", false],
    ["DELETE", "/api/previews/1%2F..", false],
    ["PUT", "/api/graph", false],
    ["DELETE", "/", false],
  ])("%s %s is %p", (method, path, expected) => {
    expect(isPreviewWrite(method, path)).toBe(expected);
  });
});

/** An in-memory KV namespace that records each put's options. */
const fakeKv = () => {
  const values = new Map<string, string>();
  const ttls = new Map<string, number>();
  const kv: KvNamespace = {
    get: async (key) => values.get(key) ?? null,
    put: async (key, value, { expirationTtl }) => {
      values.set(key, value);
      ttls.set(key, expirationTtl);
    },
    delete: async (key) => {
      values.delete(key);
    },
    list: async ({ prefix, cursor }) => {
      const names = [...values.keys()].filter((key) => key.startsWith(prefix));
      // Pages of one, to walk the cursor.
      const start = cursor === undefined ? 0 : Number(cursor);
      const done = start + 1 >= names.length;
      return {
        keys: names.slice(start, start + 1).map((name) => ({ name })),
        list_complete: done,
        ...(done ? {} : { cursor: String(start + 1) }),
      };
    },
  };
  return { kv, values, ttls };
};

const record = (number: number): PreviewRecord => ({
  policy: POLICY,
  number,
  title: `PR ${number}`,
  url: `https://git.example/pr/${number}`,
  headSha: SHA,
  updatedAt: NOW.toISOString(),
});

describe("kvPreviewStore", () => {
  test("puts each PR under its key with the TTL backstop and reads it back", async () => {
    const { kv, values, ttls } = fakeKv();
    const store = kvPreviewStore(kv);
    await store.put(record(7));
    expect([...values.keys()]).toEqual(["preview:7"]);
    expect(ttls.get("preview:7")).toBe(PREVIEW_TTL_SECONDS);
    expect(await store.get(7)).toEqual(record(7));
    expect(await store.get(8)).toBeUndefined();
  });

  test("lists every page, newest PR first, skipping values that do not decode", async () => {
    const { kv, values } = fakeKv();
    const store = kvPreviewStore(kv);
    await store.put(record(3));
    await store.put(record(12));
    values.set("preview:5", '{"number": "five"}');
    await store.put(record(9));
    expect((await store.list()).map(({ number }) => number)).toEqual([
      12, 9, 3,
    ]);
  });

  test("removes idempotently", async () => {
    const { kv } = fakeKv();
    const store = kvPreviewStore(kv);
    await store.put(record(7));
    await store.remove(7);
    await store.remove(7);
    expect(await store.get(7)).toBeUndefined();
  });

  test("a stored value is schema-decoded, a bad one is absent", () => {
    expect(decodeStored(JSON.stringify(record(7)))).toEqual(record(7));
    expect(
      decodeStored(JSON.stringify({ ...record(7), title: 1 })),
    ).toBeUndefined();
    expect(decodeStored("not json")).toBeUndefined();
    expect(decodeStored(null)).toBeUndefined();
  });
});

const LIVE: SnapshotSource = {
  read: async () => snapshot({ grants: [] }, [device("a"), device("b")]),
};

const TOKEN = "s3cret-token";

const serve = async (
  store: PreviewStore,
  request: Request,
  token = TOKEN,
  url = "",
) => {
  const { handler, dispose } = HttpRouter.toWebHandler(
    ApiRoutes(false, true).pipe(
      Layer.provide(layerSource(Effect.succeed(LIVE), Effect.succeed(store))),
      Layer.provide(layerPreviews(Effect.succeed({ store, token, url }))),
    ),
    { disableLogger: true },
  );
  try {
    return await handler(request);
  } finally {
    await dispose();
  }
};

const put = (number: string, body: string, auth = `Bearer ${TOKEN}`) =>
  new Request(`http://explorer.test/api/previews/${number}`, {
    method: "PUT",
    headers: {
      authorization: auth,
      "content-type": "application/json",
      host: "explorer.test",
    },
    body,
  });

const del = (number: string, auth = `Bearer ${TOKEN}`) =>
  new Request(`http://explorer.test/api/previews/${number}`, {
    method: "DELETE",
    headers: { authorization: auth },
  });

describe("the preview routes", () => {
  test("the live Worker keeps bearer writes and login-gated preview reads when enabled", async () => {
    const { kv } = fakeKv();
    const worker = createExplorerWorker({
      local: false,
      production: true,
      source: LIVE,
    });
    const env = {
      ASSETS: { fetch: async () => new Response("shell") },
      PREVIEWS: kv,
      EXPLORER_PREVIEWS: "true",
      EXPLORER_PREVIEW_TOKEN: TOKEN,
      EXPLORER_AUTH: "tailnet-header",
      EXPLORER_ALLOWED_LOGINS: "reviewer@example.test",
    };
    const graph = (authenticated: boolean) =>
      new Request("http://explorer.test/api/graph?preview=7", {
        headers: authenticated
          ? { "Tailscale-User-Login": "reviewer@example.test" }
          : {},
      });
    expect((await worker.fetch(put("7", upload(), ""), env)).status).toBe(401);
    expect((await worker.fetch(put("7", upload()), env)).status).toBe(200);
    expect((await worker.fetch(graph(false), env)).status).toBe(403);
    const preview = await worker.fetch(graph(true), env);
    expect(preview.status).toBe(200);
    expect(await preview.json()).toHaveProperty("diff");
    expect((await worker.fetch(del("7"), env)).status).toBe(204);
    expect((await worker.fetch(graph(true), env)).status).toBe(404);
  });

  test("the Worker serves only the live graph when previews are not enabled", async () => {
    const { kv, values } = fakeKv();
    const worker = createExplorerWorker({
      local: true,
      production: false,
      source: LIVE,
    });
    const env = {
      ASSETS: { fetch: async () => new Response("shell") },
      PREVIEWS: kv,
      EXPLORER_PREVIEW_TOKEN: TOKEN,
    };
    for (const request of [
      new Request("http://explorer.test/api/previews"),
      put("7", upload()),
      del("7"),
    ]) {
      expect((await worker.fetch(request, env)).status).toBe(404);
    }
    const graph = await worker.fetch(
      new Request("http://explorer.test/api/graph?preview=7"),
      env,
    );
    expect(graph.status).toBe(200);
    expect(await graph.json()).toMatchObject({ edges: [] });
    expect(values.size).toBe(0);
  });
  test("PUT stores the PR and answers its preview URL on the explorer's origin", async () => {
    const { kv } = fakeKv();
    const store = kvPreviewStore(kv);
    const response = await serve(store, put("7", upload()));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      url: "http://explorer.test/?preview=7",
    });
    expect((await store.get(7))?.title).toBe("Add a grant");
  });

  test("PUT answers the Worker's own URL when bound, whatever the Host", async () => {
    const { kv } = fakeKv();
    const response = await serve(
      kvPreviewStore(kv),
      put("7", upload()),
      TOKEN,
      "https://tailscale.example.example.test/",
    );
    expect(await response.json()).toEqual({
      url: "https://tailscale.example.example.test/?preview=7",
    });
  });

  test("PUT refuses an oversized body with 413, declared or not", async () => {
    const { kv, values } = fakeKv();
    const store = kvPreviewStore(kv);
    const big = "x".repeat(MAX_POLICY_BYTES * 2 + 1);
    const declared = put("7", big);
    declared.headers.set("content-length", String(big.length));
    expect((await serve(store, declared)).status).toBe(413);
    const bad = put("7", upload());
    bad.headers.set("content-length", "abc");
    expect((await serve(store, bad)).status).toBe(413);
    expect(values.size).toBe(0);
  });

  test("PUT refuses a wrong or missing token with 401, and stores nothing", async () => {
    const { kv, values } = fakeKv();
    const store = kvPreviewStore(kv);
    expect((await serve(store, put("7", upload(), "Bearer nope"))).status).toBe(
      401,
    );
    expect((await serve(store, put("7", upload(), ""))).status).toBe(401);
    const body = await (
      await serve(store, put("7", upload(), "Bearer nope"))
    ).text();
    expect(body).not.toContain(TOKEN);
    expect(values.size).toBe(0);
  });

  test("uploads answer 503 when no token is configured", async () => {
    const { kv } = fakeKv();
    const response = await serve(
      kvPreviewStore(kv),
      put("7", upload(), "Bearer "),
      "",
    );
    expect(response.status).toBe(503);
  });

  test("PUT answers 400 for an invalid upload", async () => {
    const { kv } = fakeKv();
    const store = kvPreviewStore(kv);
    expect((await serve(store, put("0", upload()))).status).toBe(400);
    const response = await serve(store, put("7", upload({ policy: "{" })));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: "The policy does not parse as a tailnet policy file.",
    });
  });

  test("DELETE removes a preview and answers 204 even when absent", async () => {
    const { kv } = fakeKv();
    const store = kvPreviewStore(kv);
    await store.put(record(7));
    expect((await serve(store, del("7"))).status).toBe(204);
    expect(await store.get(7)).toBeUndefined();
    expect((await serve(store, del("7"))).status).toBe(204);
    expect((await serve(store, del("7", "Bearer nope"))).status).toBe(401);
    expect((await serve(store, del("x"))).status).toBe(400);
  });

  test("GET /api/previews lists summaries without policy text", async () => {
    const { kv } = fakeKv();
    const store = kvPreviewStore(kv);
    await store.put(record(7));
    const response = await serve(
      store,
      new Request("http://explorer.test/api/previews"),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      previews: [
        {
          number: 7,
          title: "PR 7",
          url: "https://git.example/pr/7",
          updatedAt: NOW.toISOString(),
        },
      ],
    });
  });
});

describe("the graph under a preview", () => {
  const edgesOf = async (store: PreviewStore, path: string) => {
    const response = await serve(
      store,
      new Request(`http://explorer.test${path}`),
    );
    return {
      status: response.status,
      body: (await response.json()) as { edges?: unknown[]; error?: string },
    };
  };

  test("evaluates the stored policy against the live devices", async () => {
    const { kv } = fakeKv();
    const store = kvPreviewStore(kv);
    await store.put(record(7));
    const live = await edgesOf(store, "/api/graph");
    const preview = await edgesOf(store, "/api/graph?preview=7");
    expect(live.status).toBe(200);
    expect(live.body.edges).toHaveLength(0);
    expect(preview.status).toBe(200);
    expect(preview.body.edges?.length).toBeGreaterThan(0);
  });

  test("an unknown or expired preview is a 404 with a message", async () => {
    const { kv } = fakeKv();
    const missing = await edgesOf(kvPreviewStore(kv), "/api/graph?preview=8");
    expect(missing.status).toBe(404);
    expect(missing.body.error).toContain("PR #8");
  });

  test("a preview that is not a PR number is a 400", async () => {
    const { kv } = fakeKv();
    expect(
      (await edgesOf(kvPreviewStore(kv), "/api/graph?preview=x")).status,
    ).toBe(400);
  });
});
