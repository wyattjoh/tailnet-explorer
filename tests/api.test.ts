import { describe, expect, test } from "bun:test";
import { Effect, Layer } from "effect";
import { HttpRouter } from "effect/http";
import { ApiRoutes } from "../src/api.ts";
import { CONTENT_SECURITY_POLICY } from "../src/secure-headers.ts";
import { emptyStore, layerPreviews } from "../src/preview-store.ts";
import type { SnapshotSource } from "../src/snapshot.ts";
import { layerSource } from "../src/ui/services/TailnetGraphWorker.ts";
import { device, snapshot } from "./fixtures/tailnet.ts";

const source: SnapshotSource = {
  read: async () =>
    snapshot({ grants: [{ src: ["*"], dst: ["*"], ip: ["*"] }] }, [
      device("a"),
    ]),
};

const request = async (path: string) => {
  const { handler, dispose } = HttpRouter.toWebHandler(
    ApiRoutes(true, false).pipe(
      Layer.provide(layerSource(Effect.succeed(source))),
      Layer.provide(
        layerPreviews(
          Effect.succeed({ store: emptyStore, token: "", url: "" }),
        ),
      ),
    ),
    { disableLogger: true },
  );
  try {
    return await handler(new Request(`http://localhost${path}`));
  } finally {
    await dispose();
  }
};

describe("the Worker's routes", () => {
  test("serve the graph behind the secure headers", async () => {
    const response = await request("/api/graph");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-security-policy")).toBe(
      CONTENT_SECURITY_POLICY,
    );
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
  });

  test("render no pages: the app shell is a static asset", async () => {
    const response = await request("/");
    expect(response.status).toBe(404);
  });
});
