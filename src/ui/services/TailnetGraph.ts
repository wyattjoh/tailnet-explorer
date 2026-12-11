import { Context, Effect, Layer, Schema } from "effect";
import { FetchHttpClient, HttpClient, HttpClientResponse } from "effect/http";
import { PreviewList, type PreviewSummary } from "../../previews.ts";
import { GraphData } from "../graph-schema.ts";

/**
 * Why the tailnet graph could not be read: 503 when the OAuth client is
 * missing or rejected, 502 when Tailscale refuses or fails a read, 404 when
 * the asked-for PR preview is unknown or expired. `message` is what the page
 * shows as a notice.
 */
export class GraphError extends Schema.TaggedError<GraphError>()("GraphError", {
  status: Schema.Number,
  message: Schema.String,
}) {}

/**
 * All of the UI's tailnet I/O goes through this service: `read` is the
 * graph under the live policy, or under a PR preview's policy when given its
 * number; `previews` lists the stored PR previews.
 */
export class TailnetGraph extends Context.Service<
  TailnetGraph,
  {
    readonly read: (
      preview: number | undefined,
    ) => Effect.Effect<GraphData, GraphError>;
    readonly previews: Effect.Effect<readonly PreviewSummary[], GraphError>;
  }
>()("explorer/TailnetGraph") {
  /**
   * The browser's implementation: `/api/graph` (`?preview=<number>` for a
   * preview) and `/api/previews` on the page's own origin. An error body is
   * `{ error }`, with its status.
   */
  static layerHttp = (previewsEnabled: boolean) =>
    Layer.effect(
      TailnetGraph,
      Effect.gen(function* () {
        const client = yield* HttpClient.HttpClient;
        const get = <A>(path: string, schema: Schema.Codec<A, any>) =>
          client.get(path).pipe(
            Effect.mapError(
              (error) =>
                new GraphError({ status: 502, message: error.message }),
            ),
            Effect.flatMap((response) =>
              response.status === 200
                ? HttpClientResponse.schemaBodyJson(schema)(response).pipe(
                    Effect.mapError(
                      (error) =>
                        new GraphError({ status: 502, message: error.message }),
                    ),
                  )
                : failedRead(response),
            ),
          );
        return TailnetGraph.of({
          read: (preview) =>
            get(
              preview === undefined
                ? "/api/graph"
                : `/api/graph?preview=${preview}`,
              GraphData,
            ),
          previews: previewsEnabled
            ? get("/api/previews", PreviewList).pipe(
                Effect.map(({ previews }) => previews),
              )
            : Effect.succeed([]),
        });
      }),
    ).pipe(Layer.provide(FetchHttpClient.layer));
}

const ErrorBody = Schema.Struct({ error: Schema.String });

const failedRead = (response: HttpClientResponse.HttpClientResponse) =>
  HttpClientResponse.schemaBodyJson(ErrorBody)(response).pipe(
    Effect.map(({ error }) => error),
    Effect.orElseSucceed(() => `The graph answered ${response.status}.`),
    Effect.flatMap((message) =>
      Effect.fail(new GraphError({ status: response.status, message })),
    ),
  );
