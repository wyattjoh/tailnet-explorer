import type { Html } from "effect/ui/html";

/**
 * A placeholder for content still loading: a shimmering line, pill, circle
 * (a family chip's size), icon (an icon's size) or block, hidden from
 * assistive technology (the loading view announces itself instead). `width`
 * sets a line's or pill's length; `2xs` fits a count.
 */
export const Skeleton = <M>(
  h: Html.H<M>,
  options: {
    readonly shape?: "line" | "pill" | "circle" | "icon" | "block";
    readonly width?: "2xs" | "xs" | "sm" | "md" | "lg" | "full";
  } = {},
) =>
  h.span
    .class("skeleton")
    .attr("aria-hidden", "true")
    .attr("data-shape", options.shape ?? "line")
    .attr("data-width", options.width ?? "md");
