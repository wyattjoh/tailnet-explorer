import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";

/** A page's shell: the app's main area with its title, then the children. */
export const Page = <M, C extends View.Children<M>>(
  h: Html.H<M>,
  options: { readonly title: string; readonly children: C },
) =>
  h.main.class("app").children(h.h1.children(options.title), options.children);
