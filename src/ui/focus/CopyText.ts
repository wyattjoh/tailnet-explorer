import { Effect, Schema } from "effect";
import { Command } from "effect/ui";
import { Toaster } from "effect/ui/kit";

/** The longest copied text a toast shows whole. */
const TOAST_TEXT = 40;

const cut = (text: string) =>
  text.length > TOAST_TEXT ? `${text.slice(0, TOAST_TEXT - 1)}…` : text;

/**
 * Copies text to the clipboard and confirms it with a toast ("Copied <text>",
 * cut short; one toast, replaced by the next copy); a refused write toasts
 * that it could not copy.
 */
export class CopyText extends Command.Service<CopyText>()("explorer/CopyText", {
  args: { text: Schema.String },
  success: Schema.Null,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const toaster = yield* Toaster;
      return ({ text }) =>
        Effect.tryPromise(() => navigator.clipboard.writeText(text)).pipe(
          Effect.andThen(
            toaster.add({ id: "copied", title: `Copied ${cut(text)}` }),
          ),
          Effect.catchCause(() =>
            toaster.add({
              id: "copied",
              title: "Could not copy",
              type: "error",
            }),
          ),
          Effect.as(null),
        );
    }),
  );
}
