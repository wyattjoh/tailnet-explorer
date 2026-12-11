import type { Html } from "effect/ui/html";
import { Button, Icon, Notice, SegmentedControl } from "../components/index.ts";
import type { PreviewSummary } from "../../previews.ts";
import { previewLabel } from "./model.ts";
import type { PreviewSession } from "./PreviewStorage.ts";

/**
 * The strip at the top of the page while the session has a PR preview: the
 * PR's number and title (just the number until the list has it), a link to
 * the PR once the list gives its url, the Live | Changes toggle (the session's
 * `mode`) and, at the far right, a close button that ends the preview. It
 * stays on Live, to switch back.
 */
export const PreviewBanner = <M>(
  h: Html.H<M>,
  options: {
    readonly session: PreviewSession;
    readonly preview: PreviewSummary | undefined;
    readonly onMode: (mode: string) => M;
    readonly onDismiss: () => M;
  },
) => {
  const { preview } = options;
  const number = options.session.number;
  return Notice(h, { tone: "info", banner: true })
    .attr("data-preview-bar", "")
    .children(
      Icon(h, { name: "pull-request", size: "sm" }),
      h.span.class("notice-text").children(
        preview === undefined
          ? h.span
              .class("preview-link")
              .attr("title", `PR #${number}`)
              .children(`PR #${number}`)
          : h.a
              .class("preview-link")
              .attrs({
                href: preview.url,
                target: "_blank",
                rel: "noreferrer",
                title: previewLabel(preview),
              })
              .children(previewLabel(preview)),
      ),
      SegmentedControl(h, {
        key: "compare",
        label: "Policy shown",
        options: [
          { value: "live", label: "Live" },
          { value: "changes", label: "Changes" },
        ],
        value: options.session.mode,
        onSelect: options.onMode,
      }),
      Button(h, {
        label: "Close preview",
        variant: "icon",
        icon: "close",
        onClick: options.onDismiss,
      }),
    );
};
