import { Effect, Schema } from "effect";
import { Query } from "effect/ui";
import { GraphData } from "../graph-schema.ts";
import { GraphError, TailnetGraph } from "../services/TailnetGraph.ts";

/**
 * The tailnet graph, under the live policy or a PR preview's (`preview`, its
 * number). The server snapshot caches for 60 s, so the browser keeps a
 * result as long, and reads it again that often while a page shows it.
 * Polling waits while the tab is hidden.
 */
export class GetGraph extends Query.Service<GetGraph>()("explorer/GetGraph", {
  args: { preview: Schema.optional(Schema.Number) },
  success: GraphData,
  error: GraphError,
  staleTime: "60 seconds",
  refetchInterval: "60 seconds",
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const graph = yield* TailnetGraph;
      return ({ preview }) => graph.read(preview);
    }),
  );
}
