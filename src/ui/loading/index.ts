import { Duration, Effect, Layer } from "effect";
import type { Html } from "effect/ui/html";
import { filtersFromSearch, type SearchPatch } from "../directory/model.ts";
import { DirectorySkeleton } from "./DirectorySkeleton.ts";
import { FocusSkeleton } from "./FocusSkeleton.ts";
import { TailnetGraph } from "../services/TailnetGraph.ts";

/**
 * What a page shows while `/api/graph` has not answered: the page's own
 * layout as a skeleton, its static chrome real and placeholders where the
 * data goes. A `device` or `focus` in the route's search shows Focus's,
 * otherwise the directory's, with the route's tab and filters.
 */
export const Loading = <M>(
  h: Html.H<M>,
  options: {
    readonly search: SearchPatch & {
      readonly device?: string | undefined;
      readonly focus?: string | undefined;
    };
    /** Focus's way back to the directory. */
    readonly home?: string;
  },
) => {
  const { search } = options;
  return search.device !== undefined || search.focus !== undefined
    ? FocusSkeleton(h, {
        home: options.home ?? "/",
        filters: filtersFromSearch(search),
      })
    : DirectorySkeleton(h, filtersFromSearch(search));
};

/** `?delay=<ms>` as milliseconds, or 0 when absent or not a positive number. */
export const delayFrom = (search: string): number => {
  const ms = Number(new URLSearchParams(search).get("delay") ?? "");
  return Number.isFinite(ms) && ms > 0 ? ms : 0;
};

/**
 * Wraps the provided `TailnetGraph`: when `delay` is above 0, every read is
 * held that long so the loading view can be inspected (the entry passes 0
 * outside dev).
 */
export const layerLoading = (delay: number) =>
  Layer.effect(
    TailnetGraph,
    Effect.gen(function* () {
      const graph = yield* TailnetGraph;
      return delay > 0
        ? TailnetGraph.of({
            read: (preview) =>
              Effect.delay(graph.read(preview), Duration.millis(delay)),
            previews: Effect.delay(graph.previews, Duration.millis(delay)),
          })
        : graph;
    }),
  );
