import type { Html } from "effect/ui/html";

/**
 * A banner for an error or a note; the caller adds the text with
 * `.children`. `banner` lays it out as a strip across the page, its parts
 * in a row.
 */
export const Notice = <M>(
  h: Html.H<M>,
  options: { readonly tone: "error" | "info"; readonly banner?: boolean },
) => {
  const notice = h.p
    .class("notice")
    .attr("data-tone", options.tone)
    .attr("role", options.tone === "error" ? "alert" : "status");
  return options.banner === true
    ? notice.attr("data-layout", "banner")
    : notice;
};
