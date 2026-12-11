import type { Html } from "effect/ui/html";
import { Icon } from "./Icon.ts";

/**
 * A search box; `onInput` gets the text and returns the caller's message.
 * Without `onInput` the box is disabled, for a placeholder page.
 */
export const SearchField = <M>(
  h: Html.H<M>,
  options: {
    readonly label: string;
    readonly name: string;
    readonly value: string;
    readonly placeholder?: string;
    /** Whether the magnifier shows; on by default. */
    readonly icon?: boolean;
    /** A keyboard hint shown at the right, such as `⌘K`. */
    readonly hint?: string;
    /** The input's id, for a shortcut that focuses it. */
    readonly id?: string;
    readonly onInput?: (value: string) => M;
  },
) => {
  const onInput = options.onInput;
  const input = h.input
    .attrs({
      type: "search",
      name: options.name,
      placeholder: options.placeholder ?? options.label,
      autocomplete: "off",
    })
    .attr("id", options.id)
    .value(options.value)
    .disabled(onInput === undefined);
  return h.label
    .class("search-field")
    .children(
      h.span.class("sr-only").children(options.label),
      options.icon === false ? null : Icon(h, { name: "search", size: "sm" }),
      onInput === undefined
        ? input
        : input.on("input", ({ value }) => onInput(value)),
      options.hint === undefined
        ? null
        : h.kbd.class("search-hint").children(options.hint),
    );
};
