import { Effect, Layer, Result } from "effect";
import { buildGraph } from "../../graph.ts";
import { diffGraphs } from "../previews/changes/diff.ts";
import {
  emptyStore,
  layerPreviews,
  previewsOf,
  PreviewStoreError,
  type PreviewStore,
} from "../../preview-store.ts";
import { parsePolicy, summaryOf, withPreviewPolicy } from "../../previews.ts";
import { SnapshotError, type SnapshotSource } from "../../snapshot.ts";
import { tailscaleApiSource } from "../../tailscale-api-source.ts";
import { messageOf } from "../../values.ts";
import { decodeWorkerEnv } from "../../worker-env.ts";
import { GraphError, TailnetGraph } from "./TailnetGraph.ts";

// Server only: kept out of `TailnetGraph.ts` so the browser bundle does not
// pull in the Tailscale client or `cloudflare:workers`.

/**
 * Reads the graph from a `SnapshotSource`, and PR previews from a
 * `PreviewStore`, each resolved on each read (so a lazy one resolves on the
 * first). A preview's graph is the live snapshot with the preview's stored
 * policy in place of the live one (`withPreviewPolicy`), built by the same
 * `buildGraph`; an unknown or expired preview is a 404. Tests pass fakes.
 */
export const layerSource = (
  source: Effect.Effect<SnapshotSource>,
  previews: Effect.Effect<PreviewStore> = Effect.succeed(emptyStore),
) =>
  Layer.succeed(
    TailnetGraph,
    TailnetGraph.of({
      read: (preview) =>
        Effect.all([source, previews]).pipe(
          Effect.flatMap(([live, store]) =>
            Effect.tryPromise({
              try: () => readGraph(live, store, preview),
              catch: toGraphError,
            }),
          ),
        ),
      previews: previews.pipe(
        Effect.flatMap((store) =>
          Effect.tryPromise({
            try: async () => (await store.list()).map(summaryOf),
            catch: toGraphError,
          }),
        ),
      ),
    }),
  );

/** Why a preview cannot be shown: 404 with its message. */
class PreviewMissing extends Error {
  readonly status = 404;
}

/** The graph under the live policy, or under preview `preview`'s. */
export const readGraph = async (
  source: SnapshotSource,
  store: PreviewStore,
  preview: number | undefined,
) => {
  if (preview === undefined) return buildGraph(await source.read());
  const [record, snapshot] = await Promise.all([
    store.get(preview),
    source.read(),
  ]);
  if (record === undefined)
    throw new PreviewMissing(
      `No preview for PR #${preview}: it was never uploaded, its PR was closed, or it expired.`,
    );
  const policy = parsePolicy(record.policy);
  if (policy === undefined)
    throw new PreviewMissing(`The preview for PR #${preview} does not parse.`);
  // The live graph of the same snapshot, for the preview's diff.
  const graph = buildGraph(withPreviewPolicy(snapshot, policy, record.policy));
  return { ...graph, diff: diffGraphs(buildGraph(snapshot), graph) };
};

/**
 * The Worker's implementation: the Tailscale API read, with the OAuth
 * client from the Worker's env, and the PR previews in its `PREVIEWS` KV
 * namespace (`TailnetGraph` and `Previews`). The source is built once, so
 * its token and snapshot caches last.
 */
export const layerWorker = (env: unknown, source = sourceOf(env)) => {
  const previews = previewsOf(env);
  return Layer.mergeAll(
    layerSource(Effect.succeed(source), Effect.succeed(previews.store)),
    layerPreviews(Effect.succeed(previews)),
  );
};

const toGraphError = (cause: unknown): GraphError =>
  cause instanceof SnapshotError ||
  cause instanceof PreviewMissing ||
  cause instanceof PreviewStoreError
    ? new GraphError({ status: cause.status, message: cause.message })
    : new GraphError({
        status: 502,
        message: `Could not read the snapshot: ${messageOf(cause)}`,
      });

/**
 * The source for this env, or a 503 source that names every invalid key.
 */
export const sourceOf = (env: unknown): SnapshotSource =>
  Result.match(decodeWorkerEnv(env), {
    onFailure: (keys) => ({
      read: () =>
        Promise.reject(
          new SnapshotError(
            `The Explorer is not configured. Missing or invalid settings: ${keys.join(", ")}.`,
            503,
          ),
        ),
    }),
    onSuccess: (settings) =>
      tailscaleApiSource({
        clientId: settings.TAILSCALE_OAUTH_CLIENT_ID,
        clientSecret: settings.TAILSCALE_OAUTH_CLIENT_SECRET,
        tailnet: settings.TAILSCALE_TAILNET,
        selfDevice: settings.EXPLORER_SELF_DEVICE,
      }),
  });
