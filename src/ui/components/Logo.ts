import type { Html } from "effect/ui/html";

/** The project's mark, a hub and its peers, with variants for light and dark mode. */
export const Logo = <M>(h: Html.H<M>) =>
  h.picture
    .class("logo")
    .attr("aria-hidden", "true")
    .children(
      h.source.attrs({
        media: "(prefers-color-scheme: dark)",
        srcset: "/favicon-dark.svg",
      }),
      h.img.attrs({
        src: "/favicon.svg",
        width: "24",
        height: "24",
        alt: "",
      }),
    );
