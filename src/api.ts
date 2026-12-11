import { Layer } from "effect";
import { GraphRoute } from "./graph-route.ts";
import { PreviewRoute } from "./preview-route.ts";
import { SecureHeaders } from "./secure-headers.ts";

/**
 * The Worker's routes: `GraphRoute` and `PreviewRoute` behind
 * `SecureHeaders` (with the Content-Security-Policy when `production`).
 * `TailnetGraph` and `Previews` are left to the caller: the Worker reads
 * the Tailscale API and its KV namespace, tests pass fakes.
 */
export const ApiRoutes = (production: boolean, previews: boolean) =>
  (previews
    ? Layer.mergeAll(GraphRoute(true), PreviewRoute)
    : GraphRoute(false)
  ).pipe(Layer.provide(SecureHeaders(production)));
