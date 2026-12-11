import type { Html } from "effect/ui/html";
import { Icon, type IconName } from "./Icon.ts";

/** A small, quiet icon that flags a row; its label is the tooltip and the screen-reader name. */
export const Hint = <M>(
  h: Html.H<M>,
  options: { readonly icon: IconName; readonly label: string },
) =>
  h.span
    .class("hint")
    .attrs({ title: options.label, role: "img" })
    .attr("aria-label", options.label)
    .children(Icon(h, { name: options.icon, size: "sm" }));
