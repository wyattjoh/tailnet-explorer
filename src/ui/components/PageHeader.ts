import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { Icon, type IconName } from "./Icon.ts";

/** A page's title bar: the icon and title at the left, the children at the right. */
export const PageHeader = <M, C extends View.Children<M>>(
  h: Html.H<M>,
  options: {
    readonly icon: IconName;
    readonly title: string;
    readonly children: C;
  },
) =>
  h.header
    .class("page-header")
    .children(
      h.h1.children(Icon(h, { name: options.icon }), options.title),
      h.div.class("page-header-tools").children(options.children),
    );
