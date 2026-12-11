import type { Html } from "effect/ui/html";
import { Icon, type IconName } from "./Icon.ts";

/** A link that looks like a `Button`; the Router intercepts clicks on app URLs. */
export const LinkButton = <M>(
  h: Html.H<M>,
  options: {
    readonly label: string;
    readonly href: string;
    readonly variant?: "default" | "quiet" | "compact";
    readonly icon?: IconName;
  },
) =>
  h.a
    .class("button")
    .attr("href", options.href)
    .attr("data-variant", options.variant ?? "default")
    .children(
      options.icon === undefined
        ? null
        : Icon(h, { name: options.icon, size: "sm" }),
      options.label,
    );
