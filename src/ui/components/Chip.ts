import type { Html } from "effect/ui/html";

/** A short inline label such as a tag; the caller keys it in a list. */
export const Chip = <M>(h: Html.H<M>, options: { readonly label: string }) =>
  h.span.class("chip").children(options.label);
