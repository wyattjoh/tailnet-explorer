import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";

/** A list of `ListItem`s. */
export const ItemList = <M, C extends View.Children<M>>(
  h: Html.H<M>,
  options: { readonly children: C },
) => h.ul.class("item-list").children(options.children);
