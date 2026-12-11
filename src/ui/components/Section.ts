import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";

/** A titled block inside a panel. */
export const Section = <M, C extends View.Children<M>>(
  h: Html.H<M>,
  options: { readonly title: string; readonly children: C },
) =>
  h.section
    .class("section")
    .children(h.h3.children(options.title), options.children);
