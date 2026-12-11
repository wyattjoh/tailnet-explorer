import { Effect, Schema } from "effect";
import { Command } from "effect/ui";

/** The id of the sidebar's quick search, which `FocusSearch` focuses. */
export const SEARCH_ID = "directory-search";

/** Focuses the quick search, once the view has drawn it. */
export class FocusSearch extends Command.Service<FocusSearch>()(
  "explorer/FocusSearch",
  { success: Schema.Null },
) {
  static readonly layer = this.toLayer(
    Effect.succeed(() =>
      Effect.sync(() => {
        requestAnimationFrame(() => {
          const input = document.getElementById(SEARCH_ID);
          if (input instanceof HTMLInputElement) {
            input.focus();
            input.select();
          }
        });
        return null;
      }),
    ),
  );
}
