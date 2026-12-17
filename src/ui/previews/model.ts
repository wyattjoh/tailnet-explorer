import { Cause, Option } from "effect";
import { AsyncResult } from "effect/reactivity";
import type { PreviewSummary } from "../../previews.ts";
import type { GraphData } from "../graph-schema.ts";
import type { GraphError } from "../services/TailnetGraph.ts";
import type { PreviewSession } from "./PreviewStorage.ts";

/** Whether the session's preview shows its Changes mode. */
export const changesMode = (session: PreviewSession | null): boolean =>
  session?.mode === "changes";

/**
 * The session's preview as the graph query's args: the PR's policy in
 * Changes mode, the live graph otherwise (no preview, or Live).
 */
export const graphArgs = (
  session: PreviewSession | null,
): { readonly preview?: number } =>
  session === null || session.mode !== "changes"
    ? {}
    : { preview: session.number };

const COULD_NOT_READ = "Could not read the tailnet.";

/**
 * The notice for a failed graph read: a missing or expired PR preview (404)
 * says so in the server's words; anything else is the usual notice.
 */
export const failureMessage = (cause: Cause.Cause<GraphError>): string =>
  Option.match(Cause.findErrorOption(cause), {
    onNone: () => COULD_NOT_READ,
    onSome: (error) => (error.status === 404 ? error.message : COULD_NOT_READ),
  });

/**
 * A graph read as a page shows it: when a refetch cannot reach the tailnet
 * (502), the last graph stays up and the next poll tries again. Any other
 * failure shows, such as a refused viewer or a preview that expired.
 */
export const keepLastGraph = (
  result: AsyncResult.AsyncResult<GraphData, GraphError>,
): AsyncResult.AsyncResult<GraphData, GraphError> =>
  AsyncResult.isFailure(result) &&
  Option.exists(
    Cause.findErrorOption(result.cause),
    (error) => error.status === 502,
  )
    ? Option.getOrElse(result.previousSuccess, () => result)
    : result;

/** A preview as the banner names it. */
export const previewLabel = (preview: PreviewSummary) =>
  `PR #${preview.number}: ${preview.title}`;
