import { Effect, Option, Schema } from "effect";
import { Command } from "effect/ui";
import { previewNumber } from "../../previews.ts";
import { isPrView } from "../directory/overview.ts";

const KEY = "tailnet-explorer:preview";

/**
 * The PR preview this browser session is on: its number, and which side the
 * banner shows (`live`: the live policy over the whole tailnet; `changes`:
 * the PR's policy over only the nodes it changes). Held in `sessionStorage`
 * rather than the URL, so links carry none of it.
 */
export const PreviewSession = Schema.Struct({
  number: Schema.Int.check(Schema.isGreaterThan(0)),
  mode: Schema.Literals(["live", "changes"]),
});
export type PreviewSession = typeof PreviewSession.Type;

const Stored = Schema.fromJsonString(PreviewSession);
const decodeStored = Schema.decodeUnknownOption(Stored);

/** The saved text as a session, or null when it is empty or does not decode. */
export const sessionFrom = (stored: string): PreviewSession | null =>
  Option.getOrNull(decodeStored(stored));

/** The session's saved text. */
export const storeSession = (session: PreviewSession): string =>
  Schema.encodeSync(Stored)(session);

/**
 * The session `SavePreview` kept, or null. Read synchronously as the app
 * starts, so a reload opens on the preview from the first frame.
 */
export const savedSession = (): PreviewSession | null => {
  try {
    return sessionFrom(sessionStorage.getItem(KEY) ?? "");
  } catch {
    return null;
  }
};

/** Remembers the session's preview for this browser session; null forgets it. */
export class SavePreview extends Command.Service<SavePreview>()(
  "explorer/SavePreview",
  { args: { session: Schema.NullOr(PreviewSession) }, success: Schema.Null },
) {
  static readonly layer = this.toLayer(
    Effect.succeed(({ session }) =>
      Effect.sync(() => {
        // Storage may be off; the page keeps the preview until a reload.
        if (session === null) sessionStorage.removeItem(KEY);
        else sessionStorage.setItem(KEY, storeSession(session));
        return null;
      }).pipe(Effect.catchCause(() => Effect.succeed(null))),
    ),
  );
}

/**
 * An entry URL's `?preview=N` (the PR comment's link): the session it opens
 * (the PR in Changes mode; undefined when N is not a PR number) and the URL
 * (path, search and hash) without the key. Undefined when the URL has none.
 */
export const adoptedPreview = (
  url: string,
  previewsEnabled: boolean,
):
  | { readonly url: string; readonly session: PreviewSession | undefined }
  | undefined => {
  const parsed = new URL(url, "http://localhost");
  const params = parsed.searchParams;
  const prView = !previewsEnabled && isPrView(params.get("view") ?? "");
  if (!params.has("preview") && !prView) return undefined;
  const number = previewsEnabled
    ? previewNumber(params.get("preview") ?? undefined)
    : undefined;
  params.delete("preview");
  if (prView) {
    params.delete("view");
    params.delete("rule");
  }
  return {
    url: parsed.pathname + parsed.search + parsed.hash,
    session: number === undefined ? undefined : { number, mode: "changes" },
  };
};

/**
 * Moves an entry URL's `?preview=N` into `sessionStorage` and out of the
 * address (replace history) before the Router first reads it. Browser only.
 */
export const adoptPreviewParam = (previewsEnabled: boolean): void => {
  const adopted = adoptedPreview(
    location.pathname + location.search + location.hash,
    previewsEnabled,
  );
  if (adopted === undefined) return;
  if (adopted.session !== undefined)
    try {
      sessionStorage.setItem(KEY, storeSession(adopted.session));
    } catch {
      // Storage is off: the preview is lost with the key, as on a reload.
    }
  history.replaceState(history.state, "", adopted.url);
};
