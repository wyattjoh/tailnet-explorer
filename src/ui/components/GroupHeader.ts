import type { Html } from "effect/ui/html";
import { Skeleton } from "./Skeleton.ts";

/** A heading row for a group of rows, with the group's size. */
export const GroupHeader = <M>(
  h: Html.H<M>,
  options: {
    readonly family: string;
    readonly title: string;
    readonly count: number;
  },
) =>
  h.li
    .key(`group:${options.family}`)
    .class("group-header")
    .attr("data-family", options.family)
    .children(
      h.h2.children(options.title),
      h.span.children(String(options.count)),
    );

/** A group heading whose family and size are still to come. */
export const GroupHeaderPlaceholder = <M>(
  h: Html.H<M>,
  options: { readonly key: string },
) =>
  h.li
    .key(`group:${options.key}`)
    .class("group-header")
    .children(
      h.h2.children(Skeleton(h, { width: "sm" })),
      h.span.children(Skeleton(h, { width: "2xs" })),
    );
