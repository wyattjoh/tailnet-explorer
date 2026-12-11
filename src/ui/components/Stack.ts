import type { Html } from "effect/ui/html";

/** Inline children stacked in a column, truncating each line. */
export const Stack = <M>(h: Html.H<M>) => h.span.class("stack");
