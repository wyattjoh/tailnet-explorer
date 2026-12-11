import { Effect, Layer } from "effect";
import { HttpRouter } from "effect/http";
import { GraphRoute } from "../../src/graph-route.ts";
import type { SnapshotSource } from "../../src/snapshot.ts";
import { layerSource } from "../../src/ui/services/TailnetGraphWorker.ts";

/** Answers `GET /api/graph` through the real route, reading from `source`. */
export const getGraph = async (source: SnapshotSource): Promise<Response> => {
  const { handler, dispose } = HttpRouter.toWebHandler(
    GraphRoute(false).pipe(Layer.provide(layerSource(Effect.succeed(source)))),
    { disableLogger: true },
  );
  try {
    return await handler(new Request("http://localhost/api/graph"));
  } finally {
    await dispose();
  }
};
