import type { Html } from "effect/ui/html";
import { Tabs } from "effect/ui/kit";
import { Skeleton } from "./Skeleton.ts";

/**
 * A segmented control: one pill that slides under the selected option. The
 * kit's `Tabs` own the roles, the roving tab stop and the arrow keys (an
 * arrow selects as it moves). The pill is not the kit's `indicator`, which is
 * hidden until measured: it is placed by `data-index` and `data-count` in
 * CSS, so the first render puts it in the right place.
 */
export const SegmentedControl = <M>(
  h: Html.H<M>,
  options: {
    readonly label: string;
    /** Tells apart two controls in one view; the default suits a single one. */
    readonly key?: string;
    readonly options: readonly {
      readonly value: string;
      readonly label: string;
      readonly count?: number;
    }[];
    readonly value: string;
    readonly onSelect: (value: string) => M;
  },
) =>
  Tabs(h, {
    key: options.key ?? "segmented",
    props: {
      value: options.value,
      tabs: options.options.map(({ value }) => ({ value })),
      activateOnFocus: true,
    },
    onEmit: { Selected: ({ value }) => options.onSelect(value) },
    view: (tabs) =>
      tabs.root(h.div.class("segmented-root")).children(
        tabs
          .list(
            h.div
              .class("segmented")
              .attr("aria-label", options.label)
              .attr("data-count", String(options.options.length))
              .attr(
                "data-index",
                String(
                  options.options.findIndex(
                    (option) => option.value === options.value,
                  ),
                ),
              ),
          )
          .children(
            h.span.class("segmented-pill").attr("aria-hidden", "true"),
            options.options.map((option) =>
              tabs
                .tab({
                  element: h.button.class("segmented-option"),
                  value: option.value,
                })
                .children(
                  option.label,
                  option.count === undefined
                    ? null
                    : h.span
                        .class("segmented-count")
                        .children(String(option.count)),
                ),
            ),
          ),
      ),
  });

/**
 * The segmented control's look with nothing to press: the same track, pill
 * and labels, for a placeholder of the bar before its data arrives. Each
 * count is a placeholder until it is known.
 */
export const SegmentedPreview = <M>(
  h: Html.H<M>,
  options: {
    readonly options: readonly {
      readonly value: string;
      readonly label: string;
    }[];
    readonly value: string;
  },
) =>
  h.div
    .class("segmented")
    .attr("aria-hidden", "true")
    .attr("data-count", String(options.options.length))
    .attr(
      "data-index",
      String(
        options.options.findIndex((option) => option.value === options.value),
      ),
    )
    .children(
      h.span.class("segmented-pill"),
      options.options.map((option) =>
        h.span
          .key(option.value)
          .class("segmented-option")
          .attrs(option.value === options.value ? { "data-active": "" } : {})
          .children(
            option.label,
            h.span
              .class("segmented-count")
              .children(Skeleton(h, { width: "2xs" })),
          ),
      ),
    );
