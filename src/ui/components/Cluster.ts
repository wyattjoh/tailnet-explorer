import type { Html } from "effect/ui/html";

/** Inline children in a wrapping row with the app's gap. */
export const Cluster = <M>(h: Html.H<M>) => h.span.class("cluster");
