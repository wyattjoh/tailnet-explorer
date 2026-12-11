import type { Html } from "effect/ui/html";
import { Skeleton } from "./Skeleton.ts";

export type BadgeTone =
  | "neutral"
  | "ssh"
  | "funnel"
  | "exit"
  | "broadest"
  | "covered";

/** A small outlined pill; the tone only picks its text colour. */
export const Badge = <M>(
  h: Html.H<M>,
  options: { readonly label: string; readonly tone?: BadgeTone },
) =>
  h.span
    .class("badge")
    .attr("data-tone", options.tone ?? "neutral")
    .children(options.label);

/**
 * Badges in one row, a gap apart, cut short at the row's edge; `more` adds a
 * "+N" badge. `title` is the whole list for the hover.
 */
export const BadgeList = <M>(
  h: Html.H<M>,
  options: {
    readonly items: readonly string[];
    readonly more?: number;
    readonly title?: string;
  },
) =>
  h.span
    .class("badge-list")
    .attr("title", options.title)
    .children(
      options.items.map((label) => Badge(h, { label }).key(label)),
      options.more === undefined || options.more === 0
        ? null
        : Badge(h, { label: `+${options.more}` })
            .key("more")
            .attr("data-more", "true"),
    );

/** A badge's outline with its label still to come. */
export const BadgePlaceholder = <M>(h: Html.H<M>) =>
  h.span
    .class("badge")
    .attr("data-tone", "neutral")
    .children(Skeleton(h, { width: "2xs" }));
