import { Effect, Layer, Option } from "effect";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";
import { previewNumber } from "./previews.ts";
import { GraphError, TailnetGraph } from "./ui/services/TailnetGraph.ts";

const HEADERS = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};

const answer = (body: unknown, status: number) =>
  HttpServerResponse.jsonUnsafe(body, { status, headers: HEADERS });

/** A read's answer: its value, or `{ error }` with the failure's own status. */
const respond = <A>(read: Effect.Effect<A, GraphError>) =>
  read.pipe(
    Effect.map((data) => answer(data, 200)),
    Effect.catchTag("GraphError", (error) =>
      Effect.succeed(answer({ error: error.message }, error.status)),
    ),
    Effect.catchCause(() =>
      Effect.succeed(answer({ error: "Could not read the snapshot." }, 502)),
    ),
  );

/**
 * `GET /api/graph`: the tailnet graph as JSON, under the live policy or,
 * with `?preview=<number>`, under that PR preview's stored policy (404 when
 * it is unknown or expired); `GET /api/previews`: the stored previews,
 * `{ previews }`, without their policy text. A read that fails answers
 * `{ error }` with its own status (503 unconfigured or rejected OAuth
 * client, 502 Tailscale failures), never a bare 500. `TailnetGraph` is taken
 * when the Layer is built, so every request shares it.
 */
export const GraphRoute = (previewsEnabled: boolean) =>
  Layer.unwrap(
    Effect.gen(function* () {
      const graph = yield* TailnetGraph;
      const graphOf = Effect.gen(function* () {
        const request = yield* HttpServerRequest.HttpServerRequest;
        const asked = Option.match(HttpServerRequest.toURL(request), {
          onNone: () => null,
          onSome: (url) => url.searchParams.get("preview"),
        });
        if (!previewsEnabled || asked === null)
          return yield* respond(graph.read(undefined));
        const number = previewNumber(asked);
        return number === undefined
          ? answer({ error: "The preview must be a PR number." }, 400)
          : yield* respond(graph.read(number));
      });
      const live = HttpRouter.add("GET", "/api/graph", graphOf);
      return previewsEnabled
        ? Layer.mergeAll(
            live,
            HttpRouter.add(
              "GET",
              "/api/previews",
              respond(
                graph.previews.pipe(Effect.map((previews) => ({ previews }))),
              ),
            ),
          )
        : live;
    }),
  );
