import { describe, expect, test } from "bun:test";
import { Schema } from "effect";
import { SnapshotError } from "../src/snapshot.ts";
import { sourceOf } from "../src/ui/services/TailnetGraphWorker.ts";
import { WorkerEnv } from "../src/worker-env.ts";

const decode = Schema.decodeUnknownSync(WorkerEnv);
const OAUTH = {
  TAILSCALE_OAUTH_CLIENT_ID: "id",
  TAILSCALE_OAUTH_CLIENT_SECRET: "secret",
};

describe("WorkerEnv", () => {
  test("defaults the tailnet to - and the self device to none", () => {
    expect(decode(OAUTH)).toEqual({
      ...OAUTH,
      TAILSCALE_TAILNET: "-",
      EXPLORER_SELF_DEVICE: "",
    });
  });

  test("an empty setting falls back, a set one is kept, extra keys are ignored", () => {
    expect(
      decode({
        ...OAUTH,
        TAILSCALE_TAILNET: "",
        EXPLORER_SELF_DEVICE: "laptop",
        OTHER: 1,
      }),
    ).toEqual({
      ...OAUTH,
      TAILSCALE_TAILNET: "-",
      EXPLORER_SELF_DEVICE: "laptop",
    });
  });

  test("a missing or empty OAuth value fails the decode", () => {
    expect(() => decode({})).toThrow();
    expect(() =>
      decode({ ...OAUTH, TAILSCALE_OAUTH_CLIENT_SECRET: "" }),
    ).toThrow();
  });
});

describe("sourceOf", () => {
  test("reports all invalid bindings in one error without echoing values", async () => {
    const error = await sourceOf({
      TAILSCALE_OAUTH_CLIENT_ID: "",
      TAILSCALE_OAUTH_CLIENT_SECRET: ["do not echo this"],
      TAILSCALE_TAILNET: 42,
      EXPLORER_PREVIEWS: "sometimes",
    })
      .read()
      .catch((cause: unknown) => cause);
    expect(error).toBeInstanceOf(SnapshotError);
    const message = String(error);
    for (const key of [
      "TAILSCALE_OAUTH_CLIENT_ID",
      "TAILSCALE_OAUTH_CLIENT_SECRET",
      "TAILSCALE_TAILNET",
      "EXPLORER_PREVIEWS",
    ])
      expect(message).toContain(key);
    expect(message).not.toContain("do not echo this");
  });
  test("without the OAuth client the source answers 503, not configured", async () => {
    const error = await sourceOf({ TAILSCALE_OAUTH_CLIENT_ID: "" })
      .read()
      .catch((cause: unknown) => cause);
    if (!(error instanceof SnapshotError))
      throw new Error("expected a SnapshotError");
    expect(error.status).toBe(503);
    expect(error.message).toContain("not configured");
  });
});
