import { commentBody, markedComment, uploadBody } from "./client.ts";

type Config = {
  eventName: string;
  repository: string;
  apiUrl: string;
  githubToken: string;
  policyPath: string;
  explorerUrl: string;
  previewToken: string;
  accessClientId: string;
  accessClientSecret: string;
};

type Repo = { id?: number; full_name?: string; fork?: boolean };
type Pull = {
  number?: number;
  title?: string;
  html_url?: string;
  head?: { repo?: Repo; sha?: string };
  base?: { repo?: Repo; sha?: string };
};
type Event = { action?: string; repository?: Repo; pull_request?: Pull };
type Send = (url: string, init: RequestInit) => Promise<Response>;
type GitHub = (
  path: string,
  method?: string,
  body?: string,
) => Promise<Response>;
type Entry = { path: string; type: string; mode: string; sha: string };
type Comment = {
  id: number;
  body?: string;
  user?: { login: string; type: string };
};

class PreviewError extends Error {}

const commitSha = (value: string | undefined): value is string =>
  typeof value === "string" && /^[0-9a-f]{40}$/.test(value);

const positiveId = (id: number | undefined): id is number =>
  id !== undefined && Number.isSafeInteger(id) && id > 0;

const https = (value: string, error: string) => {
  const url = URL.parse(value);
  if (
    !url ||
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    // oxlint-disable-next-line no-control-regex -- URL parsing silently strips some controls.
    /[\s\u0000-\u001f\u007f]/u.test(value)
  )
    throw new PreviewError(error);
  return url;
};

const endpoint = (value: string, error: string) => {
  const url = https(value, error);
  if (url.search || url.hash) throw new PreviewError(error);
  return url.href.replace(/\/+$/, "");
};

const request = async (
  send: Send,
  label: string,
  url: string,
  headers: Record<string, string>,
  method = "GET",
  body?: string,
) => {
  let response: Response;
  try {
    response = await send(url, {
      headers,
      method,
      body: body ?? null,
      redirect: "error",
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new PreviewError(`${label} request failed.`);
  }
  if (!response.ok)
    throw new PreviewError(`${label} returned HTTP ${response.status}.`);
  return response;
};

const explorerRequest = (
  send: Send,
  config: Config,
  number: number,
  method: "PUT" | "DELETE",
  body?: string,
) => {
  if (!config.previewToken)
    throw new PreviewError("Missing Explorer preview token.");
  const explorer = endpoint(config.explorerUrl, "Invalid Explorer URL.");
  const { accessClientId, accessClientSecret } = config;
  if (Boolean(accessClientId) !== Boolean(accessClientSecret))
    throw new PreviewError(
      "Supply both Cloudflare Access credentials or neither.",
    );
  const headers: Record<string, string> = {
    Authorization: `Bearer ${config.previewToken}`,
    "Content-Type": "application/json",
  };
  if (accessClientId && accessClientSecret) {
    headers["CF-Access-Client-Id"] = accessClientId;
    headers["CF-Access-Client-Secret"] = accessClientSecret;
  }
  return request(
    send,
    "Explorer",
    `${explorer}/api/previews/${number}`,
    headers,
    method,
    body,
  );
};

async function* pages<T>(github: GitHub, path: string) {
  for (let page = 1; ; page++) {
    const response = await github(`${path}?per_page=100&page=${page}`);
    yield (await response.json()) as T[];
    // Follow the pagination signal, not a URL that could send the token elsewhere.
    if (!/;\s*rel="next"/.test(response.headers.get("link") ?? "")) return;
  }
}

const changedPolicy = async (
  github: GitHub,
  number: number,
  path: string,
  includeRemoved: boolean,
) => {
  let seen = 0;
  for await (const files of pages<{
    filename: string;
    status: string;
    previous_filename?: string;
  }>(github, `/pulls/${number}/files`)) {
    if (
      files.some(
        (file) =>
          (file.filename === path &&
            (includeRemoved || file.status !== "removed")) ||
          (includeRemoved && file.previous_filename === path),
      )
    )
      return true;
    seen += files.length;
    // GitHub's file list ends at 3,000 files even when the PR is larger.
    if (seen >= 3_000)
      throw new PreviewError(
        "Cannot verify the policy path within GitHub's file limit.",
      );
  }
  return false;
};

const policyAt = async (github: GitHub, sha: string, path: string[]) => {
  const commit = (await (await github(`/git/commits/${sha}`)).json()) as {
    tree?: { sha: string };
  };
  let oid = commit.tree?.sha;
  for (const [index, segment] of path.entries()) {
    if (!commitSha(oid))
      throw new PreviewError("Invalid Git object returned by GitHub.");
    const listing = (await (await github(`/git/trees/${oid}`)).json()) as {
      truncated?: boolean;
      tree: Entry[];
    };
    if (listing.truncated)
      throw new PreviewError("GitHub truncated the policy tree.");
    const entry = listing.tree.find((item) => item.path === segment);
    if (index === path.length - 1) {
      // Do not follow symlinks or submodules, even inside the repository.
      if (entry?.type !== "blob" || !["100644", "100755"].includes(entry.mode))
        throw new PreviewError("The policy path is not a regular file.");
    } else if (entry?.type !== "tree") {
      throw new PreviewError("A policy path component is not a directory.");
    }
    oid = entry.sha;
  }
  if (!commitSha(oid))
    throw new PreviewError("Invalid policy blob returned by GitHub.");
  const blob = (await (await github(`/git/blobs/${oid}`)).json()) as {
    encoding?: string;
    content?: string;
  };
  if (blob.encoding !== "base64" || typeof blob.content !== "string")
    throw new PreviewError("Invalid policy blob returned by GitHub.");
  return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
    Uint8Array.fromBase64(blob.content),
  );
};

const actionComment = (comment: Comment) =>
  positiveId(comment.id) &&
  comment.user?.login === "github-actions[bot]" &&
  comment.user.type === "Bot";

const previewCommentId = async (github: GitHub, comments: string) => {
  for await (const listing of pages<Comment>(github, comments)) {
    const id = markedComment(listing.filter(actionComment));
    if (id !== undefined) return id;
  }
  return undefined;
};

/**
 * Handle a GitHub Actions event at the HTTP boundary. Reads the PR through the
 * GitHub API, never by executing files from the candidate commit.
 */
export const runPreview = async (
  config: Config,
  input: unknown,
  send: Send = fetch,
): Promise<"skipped" | "uploaded" | "deleted"> => {
  if (config.eventName !== "pull_request_target") return "skipped";
  const { action, repository, pull_request: pull } = (input ?? {}) as Event;
  const number = pull?.number;
  const repoId = repository?.id;
  const head = pull?.head?.repo;
  const base = pull?.base?.repo;
  if (
    !action ||
    !["opened", "synchronize", "reopened", "edited", "closed"].includes(
      action,
    ) ||
    !pull ||
    !positiveId(number) ||
    !positiveId(repoId) ||
    !/^[\w-]+\/[\w.-]+$/.test(config.repository) ||
    repository?.full_name !== config.repository ||
    base?.id !== repoId ||
    base.full_name !== config.repository ||
    head?.id !== repoId ||
    head.full_name !== config.repository ||
    head.fork !== false
  )
    return "skipped";

  if (!config.githubToken) throw new PreviewError("Missing GitHub token.");
  const githubBase = endpoint(config.apiUrl, "Invalid GitHub API URL.");
  const githubHeaders = {
    Authorization: `Bearer ${config.githubToken}`,
    Accept: "application/vnd.github+json",
    "Content-Type": "application/json",
  };
  const github = (path: string, method?: string, body?: string) =>
    request(
      send,
      "GitHub",
      `${githubBase}/repos/${config.repository}${path}`,
      githubHeaders,
      method,
      body,
    );
  const comments = `/issues/${number}/comments`;
  const currentPull = async () =>
    (await (await github(`/pulls/${number}`)).json()) as Pull & {
      state?: string;
    };
  if (action === "closed") {
    // The marker is evidence of an earlier preview even if the policy diff is gone.
    if (
      (await previewCommentId(github, comments)) === undefined &&
      !(await changedPolicy(github, number, config.policyPath, true))
    )
      return "skipped";
    // A replay of a close event must not remove a reopened PR's preview.
    if ((await currentPull()).state !== "closed") return "skipped";
    const response = await explorerRequest(send, config, number, "DELETE");
    if (response.status !== 204)
      throw new PreviewError("Explorer did not confirm deletion.");
    return "deleted";
  }
  if (!(await changedPolicy(github, number, config.policyPath, false)))
    return "skipped";

  // The file list is live, so discard stale events before reading the immutable head.
  const current = await currentPull();
  const sha = pull.head?.sha;
  if (
    current.state !== "open" ||
    !commitSha(sha) ||
    current.head?.sha !== sha ||
    current.head.repo?.id !== repoId ||
    !commitSha(pull.base?.sha) ||
    current.base?.sha !== pull.base.sha
  )
    return "skipped";
  if (typeof current.title !== "string" || typeof current.html_url !== "string")
    throw new PreviewError("Missing PR metadata from GitHub.");
  const path = config.policyPath.split("/");
  if (path.some((segment) => !segment || segment === "." || segment === ".."))
    throw new PreviewError(
      "The policy path must be relative to the repository root.",
    );
  const policy = await policyAt(github, sha, path);
  const response = await explorerRequest(
    send,
    config,
    number,
    "PUT",
    uploadBody(policy, current.title, current.html_url, sha),
  );
  const answer = (await response.json()) as { url?: string };
  const url = https(answer.url ?? "", "Invalid Explorer preview link.");
  if (url.pathname !== "/" || url.search !== `?preview=${number}` || url.hash)
    throw new PreviewError("Invalid Explorer preview link.");
  const id = await previewCommentId(github, comments);
  // The Worker can return its origin hostname rather than the Access hostname.
  const baseUrl = endpoint(config.explorerUrl, "Invalid Explorer URL.");
  const body = JSON.stringify({
    body: commentBody(`${baseUrl}/${url.search}`, sha),
  });
  if (id === undefined) await github(comments, "POST", body);
  else await github(`/issues/comments/${id}`, "PATCH", body);
  return "uploaded";
};

if (import.meta.main) {
  const env = process.env;
  try {
    const result = await runPreview(
      {
        eventName: env.GITHUB_EVENT_NAME ?? "",
        repository: env.GITHUB_REPOSITORY ?? "",
        apiUrl: env.GITHUB_API_URL ?? "",
        githubToken: env.PREVIEW_GITHUB_TOKEN ?? "",
        explorerUrl: env.PREVIEW_EXPLORER_URL ?? "",
        previewToken: env.PREVIEW_TOKEN ?? "",
        policyPath: env.PREVIEW_POLICY_PATH ?? "policy.hujson",
        accessClientId: env.PREVIEW_ACCESS_CLIENT_ID ?? "",
        accessClientSecret: env.PREVIEW_ACCESS_CLIENT_SECRET ?? "",
      },
      await Bun.file(env.GITHUB_EVENT_PATH ?? "").json(),
    );
    const message = {
      skipped: "No policy preview needed.",
      uploaded: "Policy preview uploaded and comment synced.",
      deleted: "Policy preview deleted.",
    };
    console.log(message[result]);
  } catch (error) {
    // Unexpected parser/transport errors may contain URLs, payloads or headers.
    console.error(
      error instanceof PreviewError
        ? error.message
        : "Policy preview action failed.",
    );
    process.exitCode = 1;
  }
}
