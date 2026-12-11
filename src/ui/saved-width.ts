import { Effect, Schema } from "effect";
import { Command } from "effect/ui";

/**
 * Remembers a resizable column's width under `key` in `localStorage`; null
 * forgets it, back to the default.
 */
export class SaveWidth extends Command.Service<SaveWidth>()(
  "explorer/SaveWidth",
  {
    args: { key: Schema.String, width: Schema.NullOr(Schema.Number) },
    success: Schema.Null,
  },
) {
  static readonly layer = this.toLayer(
    Effect.succeed(({ key, width }) =>
      Effect.sync(() => {
        // Storage may be off; the column still keeps its width until a reload.
        if (width === null) localStorage.removeItem(key);
        else localStorage.setItem(key, String(Math.round(width)));
        return null;
      }).pipe(Effect.catchCause(() => Effect.succeed(null))),
    ),
  );
}

/**
 * What `SaveWidth` kept under `key`, or null when nothing usable was saved.
 * Read synchronously as a page starts, so a saved width is there from the
 * first frame rather than flashing the default.
 */
export const savedWidth = (key: string): number | null => {
  try {
    const width = Number(localStorage.getItem(key) ?? "");
    return Number.isFinite(width) && width > 0 ? width : null;
  } catch {
    return null;
  }
};
