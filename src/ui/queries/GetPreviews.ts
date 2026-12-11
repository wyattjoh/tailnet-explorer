import { Effect, Schema } from "effect";
import { Query } from "effect/ui";
import { PreviewSummary } from "../../previews.ts";
import { GraphError, TailnetGraph } from "../services/TailnetGraph.ts";

/** The stored PR policy previews, newest PR first, for the banner. */
export class GetPreviews extends Query.Service<GetPreviews>()(
  "explorer/GetPreviews",
  {
    success: Schema.Array(PreviewSummary),
    error: GraphError,
    staleTime: "60 seconds",
  },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const graph = yield* TailnetGraph;
      return () => graph.previews;
    }),
  );
}
