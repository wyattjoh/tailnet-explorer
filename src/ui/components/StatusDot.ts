import type { Html } from "effect/ui/html";

/** A dot for online (green) or anything else (grey), named for screen readers. */
export const StatusDot = <M>(
  h: Html.H<M>,
  options: { readonly status: string },
) =>
  h.span
    .class("status-dot")
    .attr("data-state", options.status === "online" ? "ok" : "offline")
    .attr("role", "img")
    .attr("aria-label", options.status === "" ? "no host" : options.status);
