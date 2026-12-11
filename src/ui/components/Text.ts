import type { Html } from "effect/ui/html";

/** Inline text in the app's secondary styles. */
export const Text = <M>(
  h: Html.H<M>,
  options: { readonly variant: "mono" | "muted" | "count" | "dim" },
) => h.span.class("text").attr("data-variant", options.variant);
