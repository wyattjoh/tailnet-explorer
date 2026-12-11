import type { Html } from "effect/ui/html";
import { ResizeHandle } from "../components/index.ts";
import { SaveWidth, savedWidth } from "../saved-width.ts";

const KEY = "tailnet-explorer:nav-width";

/** Remembers the left rail's width, for the directory and Focus alike; null forgets it, back to the default. */
export const saveNavWidth = (width: number | null) =>
  SaveWidth.make({ key: KEY, width });

/**
 * What `saveNavWidth` kept, or null when nothing usable was saved. Read
 * synchronously in each page's init: the rail shows on both pages, which
 * remount on every move between them, so a width that arrived a frame late
 * would flash the default.
 */
export const savedNavWidth = (): number | null => savedWidth(KEY);

/**
 * The rail's resize handle, on its right edge: it writes `--nav-size` on
 * `target` (the page's grid or an ancestor), between `--nav-min-width` and `--nav-max-width`.
 */
export const NavResizeHandle = <M>(
  h: Html.H<M>,
  options: {
    readonly value: number | null;
    readonly target: string;
    readonly onResize: (width: number | null) => M;
  },
) =>
  ResizeHandle(h, {
    label: "Resize sidebar",
    value: options.value,
    target: options.target,
    grows: "right",
    tokens: {
      size: "--nav-size",
      width: "--nav-width",
      min: "--nav-min-width",
      max: "--nav-max-width",
    },
    onResize: options.onResize,
  });
