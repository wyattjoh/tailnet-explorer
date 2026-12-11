import type { Html } from "effect/ui/html";
import { Button } from "./Button.ts";

/** Zoom out, the zoom level, zoom in, and Fit. */
export const ZoomControls = <M>(
  h: Html.H<M>,
  options: {
    readonly percent: number;
    readonly onZoomOut: () => M;
    readonly onZoomIn: () => M;
    readonly onFit: () => M;
  },
) =>
  h.div.class("zoom-controls").children(
    h.div
      .class("zoom")
      .attr("role", "group")
      .attr("aria-label", "Zoom")
      .children(
        Button(h, {
          label: "Zoom out",
          icon: "minus",
          variant: "icon",
          onClick: options.onZoomOut,
        }),
        h.output
          .attr("aria-label", "Zoom level")
          .children(`${options.percent}%`),
        Button(h, {
          label: "Zoom in",
          icon: "plus",
          variant: "icon",
          onClick: options.onZoomIn,
        }),
      ),
    Button(h, { label: "Fit", onClick: options.onFit }),
  );
