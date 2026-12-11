import { describe, expect, test } from "bun:test";
import { runPreview } from "../actions/preview/github.ts";

const sha = "0123456789abcdef0123456789abcdef01234567";
const repository = { id: 42, full_name: "example/policy", fork: false };
const pull = {
  number: 7,
  title: "Change $(touch nope)\n::warning::not a command",
  html_url: "https://github.com/example/policy/pull/7",
  head: { repo: repository, sha },
  base: { repo: repository, sha },
};
const config = {
  eventName: "pull_request_target",
  repository: repository.full_name,
  apiUrl: "https://api.github.test",
  githubToken: "github-secret",
  policyPath: "policy.hujson",
  explorerUrl: "https://explorer.test",
  previewToken: "preview-secret",
  accessClientId: "",
  accessClientSecret: "",
};
const event = { action: "opened", repository, pull_request: pull };
const api = "/repos/example/policy";
const files = `${api}/pulls/7/files?per_page=100&page=1`;
const comments = `${api}/issues/7/comments`;
const previewUrl = "https://explorer.test/?preview=7";
const marker = "<!-- tailnet-explorer-preview -->";
const path = "policies/policy #? $(touch nope).hujson";
const policy = '{"grants": []}\n// ::warning::not a command\n';
const route = "/api/previews/7";

const candidate = () => ({
  [`GET ${files}`]: Response.json([{ filename: path, status: "modified" }]),
  [`GET ${api}/pulls/7`]: Response.json({ ...pull, state: "open" }),
  [`GET ${api}/git/commits/${sha}`]: Response.json({
    tree: { sha: "1".repeat(40) },
  }),
  [`GET ${api}/git/trees/${"1".repeat(40)}`]: Response.json({
    tree: [{ path: "policies", type: "tree", sha: "2".repeat(40) }],
  }),
  [`GET ${api}/git/trees/${"2".repeat(40)}`]: Response.json({
    tree: [
      {
        path: path.split("/")[1],
        type: "blob",
        mode: "100644",
        sha: "3".repeat(40),
      },
    ],
  }),
  [`GET ${api}/git/blobs/${"3".repeat(40)}`]: Response.json({
    encoding: "base64",
    content: btoa(policy),
  }),
});

const fixture = (routes: Record<string, Response> = {}) => {
  const requests: Request[] = [];
  const send = async (url: string | URL, init: RequestInit) => {
    const request = new Request(url, init);
    requests.push(request);
    const key = `${request.method} ${new URL(url).pathname}${new URL(url).search}`;
    const response = routes[key];
    if (!response) throw new Error(`Unexpected request: ${key}`);
    return response;
  };
  return { send, requests };
};

describe("GitHub policy preview action", () => {
  test("ignores forks, missing identity, other repositories and unrelated events without credentials", async () => {
    const { send, requests } = fixture();
    const noSecrets = { ...config, githubToken: "", previewToken: "" };
    const withHead = (repo: unknown) => ({
      ...event,
      pull_request: { ...pull, head: { ...pull.head, repo } },
    });
    for (const input of [
      withHead({ ...repository, fork: true }),
      withHead(null),
      withHead({ full_name: repository.full_name }),
      withHead({ ...repository, full_name: "somewhere/else" }),
      { ...withHead(null), action: "closed" },
      { ...event, action: "labeled" },
    ]) {
      expect(await runPreview(noSecrets, input, send)).toBe("skipped");
    }
    expect(
      await runPreview({ ...noSecrets, eventName: "push" }, event, send),
    ).toBe("skipped");
    expect(requests).toHaveLength(0);
  });

  test("an unrelated change needs only the GitHub file list, not Explorer credentials", async () => {
    const { send, requests } = fixture({
      [`GET ${files}`]: Response.json([{ filename: "another-policy.hujson" }]),
    });
    expect(await runPreview({ ...config, previewToken: "" }, event, send)).toBe(
      "skipped",
    );
    expect(requests.map((request) => request.method)).toEqual(["GET"]);
  });

  test("uploads the immutable head's changed policy as data and links to the configured Access hostname", async () => {
    const { send, requests } = fixture({
      ...candidate(),
      [`PUT ${route}`]: Response.json({
        url: "https://origin.workers.dev/?preview=7",
      }),
      [`GET ${comments}?per_page=100&page=1`]: Response.json([]),
      [`POST ${comments}`]: Response.json({}, { status: 201 }),
    });
    expect(await runPreview({ ...config, policyPath: path }, event, send)).toBe(
      "uploaded",
    );
    const upload = requests.find((request) => request.method === "PUT")!;
    expect(upload.url).toBe(`https://explorer.test${route}`);
    expect(await upload.json()).toEqual({
      policy,
      title: pull.title,
      url: pull.html_url,
      headSha: sha,
    });
    expect(upload.headers.get("authorization")).toBe("Bearer preview-secret");
    expect(upload.headers.has("CF-Access-Client-Id")).toBe(false);
    expect(upload.redirect).toBe("error");
    const comment = requests.find((request) => request.method === "POST")!;
    const { body } = (await comment.json()) as { body: string };
    expect(body.startsWith(marker)).toBe(true);
    expect(body).toContain(`(${previewUrl})`);
    expect(body).toContain("`0123456789ab`");
    expect(body).not.toContain(pull.title);
    expect(comment.headers.get("authorization")).toBe("Bearer github-secret");
    expect(comment.headers.has("CF-Access-Client-Secret")).toBe(false);
  });

  test("paginates changed files and comments and updates only the Actions bot's marked comment", async () => {
    const next = {
      headers: { Link: '<https://not-the-api.test/?page=2>; rel="next"' },
    };
    const bot = { login: "github-actions[bot]", type: "Bot" };
    const { send, requests } = fixture({
      ...candidate(),
      [`GET ${files}`]: Response.json([{ filename: "README.md" }], next),
      [`GET ${files.replace("&page=1", "&page=2")}`]: Response.json([
        { filename: path, status: "renamed" },
      ]),
      [`PUT ${route}`]: Response.json({ url: previewUrl }),
      [`GET ${comments}?per_page=100&page=1`]: Response.json(
        [{ id: 2, body: marker, user: { login: "contributor", type: "User" } }],
        next,
      ),
      [`GET ${comments}?per_page=100&page=2`]: Response.json([
        { id: 3, body: `> ${marker}`, user: bot },
        { id: 4, body: `${marker}\nold preview`, user: bot },
      ]),
      [`PATCH ${api}/issues/comments/4`]: Response.json({}),
    });
    expect(await runPreview({ ...config, policyPath: path }, event, send)).toBe(
      "uploaded",
    );
    expect(
      requests.filter((request) => request.method === "POST"),
    ).toHaveLength(0);
    const update = requests.find((request) => request.method === "PATCH")!;
    expect((await update.json()) as { body: string }).toHaveProperty(
      "body",
      expect.stringContaining(previewUrl),
    );
    expect(
      requests.every(
        (request) => new URL(request.url).hostname !== "not-the-api.test",
      ),
    ).toBe(true);
  });

  test("a close deletes an earlier preview even after the policy change is reverted", async () => {
    const { send, requests } = fixture({
      [`GET ${comments}?per_page=100&page=1`]: Response.json([
        {
          id: 4,
          body: marker,
          user: { login: "github-actions[bot]", type: "Bot" },
        },
      ]),
      [`GET ${api}/pulls/7`]: Response.json({ state: "closed" }),
      [`DELETE ${route}`]: new Response(null, { status: 204 }),
    });
    expect(await runPreview(config, { ...event, action: "closed" }, send)).toBe(
      "deleted",
    );
    expect(
      requests.map((request) => [
        request.method,
        new URL(request.url).pathname,
      ]),
    ).toEqual([
      ["GET", comments],
      ["GET", `${api}/pulls/7`],
      ["DELETE", route],
    ]);
    const writes = requests.filter((request) => request.method !== "GET");
    expect(writes[0]?.headers.get("Authorization")).toBe(
      "Bearer preview-secret",
    );
    expect(writes[0]?.redirect).toBe("error");
  });

  test("skips close for an unrelated PR and skips a close replay after reopen", async () => {
    const close = { ...event, action: "closed" };
    const unrelated = fixture({
      [`GET ${files}`]: Response.json([{ filename: "README.md" }]),
      [`GET ${comments}?per_page=100&page=1`]: Response.json([]),
    });
    expect(
      await runPreview({ ...config, previewToken: "" }, close, unrelated.send),
    ).toBe("skipped");
    expect(unrelated.requests).toHaveLength(2);
    expect(
      unrelated.requests.every((request) => request.method === "GET"),
    ).toBe(true);
    const reopened = fixture({
      [`GET ${comments}?per_page=100&page=1`]: Response.json([
        {
          id: 4,
          body: marker,
          user: { login: "github-actions[bot]", type: "Bot" },
        },
      ]),
      [`GET ${api}/pulls/7`]: Response.json({ state: "open" }),
    });
    expect(await runPreview(config, close, reopened.send)).toBe("skipped");
    expect(reopened.requests.every((request) => request.method === "GET")).toBe(
      true,
    );
  });

  test("sends the optional Access credentials only to Explorer, on PUT and DELETE", async () => {
    const access = {
      ...config,
      policyPath: path,
      accessClientId: "access-id",
      accessClientSecret: "access-secret",
    };
    const { send, requests } = fixture({
      ...candidate(),
      [`PUT ${route}`]: Response.json({ url: previewUrl }),
      [`GET ${comments}?per_page=100&page=1`]: Response.json([]),
      [`POST ${comments}`]: Response.json({}, { status: 201 }),
    });
    const cleanupRoutes = () => ({
      [`GET ${comments}?per_page=100&page=1`]: Response.json([]),
      [`GET ${files}`]: Response.json([
        {
          filename: "renamed.hujson",
          previous_filename: path,
          status: "renamed",
        },
      ]),
      [`GET ${api}/pulls/7`]: Response.json({ state: "closed" }),
    });
    const cleanup = fixture({
      ...cleanupRoutes(),
      [`DELETE ${route}`]: new Response(null, { status: 204 }),
    });
    await runPreview(access, event, send);
    expect(
      await runPreview(access, { ...event, action: "closed" }, cleanup.send),
    ).toBe("deleted");
    for (const request of [...requests, ...cleanup.requests]) {
      const explorer = new URL(request.url).hostname === "explorer.test";
      expect(request.headers.get("CF-Access-Client-Id")).toBe(
        explorer ? "access-id" : null,
      );
      expect(request.headers.get("CF-Access-Client-Secret")).toBe(
        explorer ? "access-secret" : null,
      );
      expect(request.headers.get("Authorization")).toBe(
        explorer ? "Bearer preview-secret" : "Bearer github-secret",
      );
      expect(request.redirect).toBe("error");
    }
    for (const pair of [{ accessClientId: "" }, { accessClientSecret: "" }]) {
      const invalid = fixture(cleanupRoutes());
      await expect(
        runPreview(
          { ...access, ...pair },
          { ...event, action: "closed" },
          invalid.send,
        ),
      ).rejects.toThrow(
        "Supply both Cloudflare Access credentials or neither.",
      );
      expect(
        invalid.requests.every((request) => request.method === "GET"),
      ).toBe(true);
    }
  });

  test("reports a comment permission failure without echoing the response body", async () => {
    const { send } = fixture({
      ...candidate(),
      [`PUT ${route}`]: Response.json({ url: previewUrl }),
      [`GET ${comments}?per_page=100&page=1`]: Response.json([]),
      [`POST ${comments}`]: new Response(
        "Resource not accessible by integration: github-secret",
        { status: 403 },
      ),
    });
    await expect(
      runPreview({ ...config, policyPath: path }, event, send),
    ).rejects.toThrow(/^GitHub returned HTTP 403\.$/);
  });

  test("does not upload a stale head, a removed policy, or a symbolic link", async () => {
    const stale = fixture({
      ...candidate(),
      [`GET ${api}/pulls/7`]: Response.json({
        ...pull,
        state: "open",
        head: { ...pull.head, sha: "4".repeat(40) },
      }),
    });
    expect(
      await runPreview({ ...config, policyPath: path }, event, stale.send),
    ).toBe("skipped");
    expect(stale.requests).toHaveLength(2);
    const removed = fixture({
      [`GET ${files}`]: Response.json([{ filename: path, status: "removed" }]),
    });
    expect(
      await runPreview({ ...config, policyPath: path }, event, removed.send),
    ).toBe("skipped");
    expect(removed.requests).toHaveLength(1);
    const symlink = fixture({
      ...candidate(),
      [`GET ${api}/git/trees/${"2".repeat(40)}`]: Response.json({
        tree: [
          {
            path: path.split("/")[1],
            type: "blob",
            mode: "120000",
            sha: "3".repeat(40),
          },
        ],
      }),
    });
    await expect(
      runPreview({ ...config, policyPath: path }, event, symlink.send),
    ).rejects.toThrow("The policy path is not a regular file.");
    expect(symlink.requests.every((request) => request.method === "GET")).toBe(
      true,
    );
  });
});
