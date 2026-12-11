import { Layer } from "effect";
import { HttpRouter } from "effect/http";
import { authorizeRequest, forbidden, isPreviewWrite } from "./access.ts";
import { ApiRoutes } from "./api.ts";
import type { SnapshotSource } from "./snapshot.ts";
import { layerWorker } from "./ui/services/TailnetGraphWorker.ts";

type Env = Parameters<typeof authorizeRequest>[1] & {
  readonly ASSETS: { fetch: (request: Request) => Promise<Response> };
  readonly EXPLORER_PREVIEWS?: string;
  readonly [binding: string]: unknown;
};

/**
 * Build the Worker's request handler, optionally over a fixture snapshot source.
 * The API and its Tailscale token and snapshot caches outlive each request.
 */
export const createExplorerWorker = ({
  local,
  production,
  source,
}: {
  local: boolean;
  production: boolean;
  source?: SnapshotSource;
}) => {
  let web: { handler: (request: Request) => Promise<Response> } | undefined;
  return {
    async fetch(request: Request, env: Env): Promise<Response> {
      const { pathname } = new URL(request.url);
      const previews = env.EXPLORER_PREVIEWS === "true";
      if (!local && !(previews && isPreviewWrite(request.method, pathname))) {
        const denial = await authorizeRequest(request, env);
        if (denial !== undefined) return forbidden(denial);
      }
      if (!pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
      return (web ??= HttpRouter.toWebHandler(
        ApiRoutes(production, previews).pipe(
          Layer.provide(layerWorker(env, source)),
        ),
        { disableLogger: local },
      )).handler(request);
    },
  };
};

export default createExplorerWorker({
  // Alchemy dev routes only API requests here and skips user auth.
  local: import.meta.env.DEV === true,
  production: import.meta.env.MODE === "production",
});
