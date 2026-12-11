import type { Html } from "effect/ui/html";

const PATHS = {
  caret: "M6 9l6 6 6-6",
  check: "M5 12l5 5 9-10",
  close: "M6 6l12 12M18 6 6 18",
  up: "M12 19V5M5 12l7-7 7 7",
  down: "M12 5v14M5 12l7 7 7-7",
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4",
  back: "M15 6l-6 6 6 6",
  forward: "M9 6l6 6-6 6",
  plus: "M12 5v14M5 12h14",
  minus: "M5 12h14",
  fit: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5",
  laptop: "M5 5h14v10H5ZM2.5 18.5h19L20 15H4Z",
  phone: "M7.5 2.5h9v19h-9ZM11 18.5h2",
  server: "M4 4h16v6H4ZM4 14h16v6H4ZM7.5 7h1M7.5 17h1",
  desktop: "M3 4h18v12H3ZM9 20h6M12 16v4",
  service: "M12 3 20 7.5v9L12 21l-8-4.5v-9ZM4 7.5 12 12l8-4.5M12 12v9",
  cloud:
    "M7 18.5a4.5 4.5 0 0 1-.7-8.95 6 6 0 0 1 11.5-1.3A5 5 0 0 1 17.5 18.5ZM12 12v4M10 14h4",
  generic: "M4 4h16v16H4ZM4 9h16M9 9v11",
  grid: "M5 5h6v6H5ZM13 5h6v6h-6ZM5 13h6v6H5ZM13 13h6v6h-6Z",
  shield: "M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6Z",
  tag: "M3 12V4h8l10 10-8 8ZM7.5 8.5h.01",
  terminal: "M4 5h16v14H4ZM8 10l3 2-3 2M13 15h3",
  funnel: "M4 5h16l-6 7v6l-4 2v-8Z",
  exit: "M10 4H5v16h5M15 8l4 4-4 4M9 12h10",
  target:
    "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16ZM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z",
  key: "M8 15a4 4 0 1 1 3.9-4.9L21 10v3h-2v2h-3v-2h-3.1A4 4 0 0 1 8 15ZM7 11h.01",
  clock: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16ZM12 8v4l3 2",
  route:
    "M6 4a2 2 0 1 0 0 4 2 2 0 0 0 0-4ZM18 16a2 2 0 1 0 0 4 2 2 0 0 0 0-4ZM8 6h5a3 3 0 0 1 0 6h-2a3 3 0 0 0 0 6h5",
  user: "M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM4.5 20c.5-4 3.5-6 7.5-6s7 2 7.5 6",
  alert: "M12 4 21.5 20h-19ZM12 10v4.5M12 17.2h.01",
  "pull-request":
    "M6 4a2 2 0 1 0 0 4 2 2 0 0 0 0-4ZM6 16a2 2 0 1 0 0 4 2 2 0 0 0 0-4ZM18 16a2 2 0 1 0 0 4 2 2 0 0 0 0-4ZM6 8v8M18 16V9a3 3 0 0 0-3-3h-4M13 4l-2 2 2 2",
  info: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16ZM12 11v5M12 8h.01",
  sidebar:
    "M5 4.5h14a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-11a2 2 0 0 1 2-2ZM9 4.5v15",
} as const;

/** Filled parts, drawn under the stroke (a pane of the sidebar icon). */
const FILLS: Partial<Record<keyof typeof PATHS, string>> = {
  sidebar: "M3.9 5.4h4.1v13.2H3.9Z",
};

export type IconName = keyof typeof PATHS;

/** The icon for a node's type: its OS, a Service or the Internet. */
export const iconForType = (type: string): IconName =>
  /^Internet$/.test(type)
    ? "cloud"
    : /^Service$/.test(type)
      ? "service"
      : /^(macOS|windows)$/i.test(type)
        ? "laptop"
        : /^(iOS|android|tvOS)$/i.test(type)
          ? "phone"
          : /^(linux|freebsd|openbsd|illumos|solaris)$/i.test(type)
            ? "server"
            : "generic";

/** An icon's shapes in a 24-unit box, for an `Icon` or a node's nested SVG. */
export const iconShapes = <M>(h: Html.H<M>, name: IconName) => {
  const fill = FILLS[name];
  return [
    fill === undefined ? null : h.path.class("icon-fill").attr("d", fill),
    h.path.attr("d", PATHS[name]),
  ];
};

/** The app's icon set: stroked, `currentColor`, sized by `size` (1em by default). */
export const Icon = <M>(
  h: Html.H<M>,
  options: { readonly name: IconName; readonly size?: "sm" | "md" },
) =>
  h.svg
    .class("icon")
    .attrs({ viewBox: "0 0 24 24", "aria-hidden": "true" })
    .attr("data-size", options.size ?? "md")
    .children(iconShapes(h, options.name));
