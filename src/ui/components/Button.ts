import type { Html } from "effect/ui/html";
import { Icon, type IconName } from "./Icon.ts";

/**
 * A button; `onClick` returns the caller's message. Without `onClick` it is
 * inert, as in a loading placeholder of a page's chrome: pair it with
 * `disabled`.
 */
export const Button = <M>(
  h: Html.H<M>,
  options: {
    readonly label: string;
    readonly onClick?: () => M;
    readonly variant?: "default" | "quiet" | "compact" | "icon";
    readonly icon?: IconName;
    readonly pressed?: boolean;
    /** For a button that opens or folds something. */
    readonly expanded?: boolean;
    readonly disabled?: boolean;
  },
) => {
  const button = h.button
    .class("button")
    .attr("type", "button")
    .attr("data-variant", options.variant ?? "default")
    .attr(
      "aria-pressed",
      options.pressed === undefined
        ? undefined
        : options.pressed
          ? "true"
          : "false",
    )
    .attr(
      "aria-expanded",
      options.expanded === undefined
        ? undefined
        : options.expanded
          ? "true"
          : "false",
    )
    .attr("aria-label", options.variant === "icon" ? options.label : undefined)
    .attr("title", options.variant === "icon" ? options.label : undefined)
    .disabled(options.disabled ?? false);
  const onClick = options.onClick;
  const content = [
    options.icon === undefined
      ? null
      : Icon(h, {
          name: options.icon,
          size: options.variant === "icon" ? "md" : "sm",
        }),
    options.variant === "icon" ? null : options.label,
  ];
  return (
    onClick === undefined ? button : button.on("click", onClick())
  ).children(...content);
};
