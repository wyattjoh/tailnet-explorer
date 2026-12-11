import type { Html } from "effect/ui/html";

/** One value inside a copy row that copies on its own. */
export type CopyPart<M> = {
  readonly key: string;
  readonly value: string;
  readonly onCopy: () => M;
};

/**
 * A row of values to copy: the label muted at the left as plain text, the
 * values at the right, each a small button that copies only itself (a long
 * value is cut short, its whole text in the title). Several parts wrap onto
 * further lines with muted commas between; a single part is a one-part row.
 */
export const CopyRow = <M>(
  h: Html.H<M>,
  options: {
    readonly key: string;
    readonly label: string;
    readonly parts: readonly CopyPart<M>[];
  },
) =>
  h.div
    .key(options.key)
    .class("copy-row")
    .children(
      h.span.class("copy-row-label").children(options.label),
      h.span.class("copy-row-value").children(
        options.parts.flatMap((part, i) => [
          i === 0 ? null : h.span.class("copy-row-sep").children(", "),
          h.button
            .key(part.key)
            .class("copy-row-part")
            .attrs({ type: "button", title: `Copy ${part.value}` })
            .on("click", part.onCopy())
            .children(part.value),
        ]),
      ),
    );
