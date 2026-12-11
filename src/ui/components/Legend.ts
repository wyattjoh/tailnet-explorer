import type { Html } from "effect/ui/html";
import type { Family } from "./FamilyChip.ts";
import type { LinkDir, LinkKind } from "./LinkLine.ts";
import { Cluster } from "./Cluster.ts";
import { Skeleton } from "./Skeleton.ts";

export type LegendSample =
  | { readonly type: "dir"; readonly dir: LinkDir }
  | { readonly type: "kind"; readonly kind: LinkKind }
  | { readonly type: "family"; readonly family: Family }
  /** A preview's change, drawn like a direction (`previews.css` colours it). */
  | {
      readonly type: "change";
      readonly change: "added" | "removed" | "changed";
    };

/**
 * What the canvas shows, as a footer bar: a sample of each line direction
 * and kind on the left, each family on the right.
 */
export const Legend = <M>(
  h: Html.H<M>,
  options: {
    readonly label: string;
    readonly items: readonly {
      readonly key: string;
      readonly label: string;
      readonly sample: LegendSample;
    }[];
  },
) => {
  const item = (entry: (typeof options.items)[number]) => {
    const { sample } = entry;
    return h.li
      .key(entry.key)
      .attr("data-dir", sample.type === "dir" ? sample.dir : undefined)
      .attr("data-kind", sample.type === "kind" ? sample.kind : undefined)
      .attr("data-family", sample.type === "family" ? sample.family : undefined)
      .attr("data-change", sample.type === "change" ? sample.change : undefined)
      .children(
        sample.type === "family"
          ? h.svg
              .class("legend-dot")
              .attrs({ viewBox: "0 0 10 10", "aria-hidden": "true" })
              .children(h.circle.attrs({ cx: "5", cy: "5", r: "4" }))
          : h.svg
              .class("legend-sample")
              .attrs({ viewBox: "0 0 28 10", "aria-hidden": "true" })
              .children(
                h.path
                  .class("legend-line")
                  .attr(
                    "d",
                    sample.type === "dir" || sample.type === "change"
                      ? "M1 5h20"
                      : "M1 5h26",
                  ),
                sample.type === "dir" || sample.type === "change"
                  ? h.path.class("legend-arrow").attr("d", "m19 1 8 4-8 4z")
                  : null,
              ),
        entry.label,
      );
  };
  return h.footer.class("legend-bar").children(
    h.ul
      .class("legend")
      .attr("aria-label", options.label)
      .children(
        options.items
          .filter((entry) => entry.sample.type !== "family")
          .map(item),
      ),
    h.ul
      .class("legend")
      .attr("aria-label", "Device colours")
      .children(
        options.items
          .filter((entry) => entry.sample.type === "family")
          .map(item),
      ),
  );
};

/** The legend bar with its entries still to come. */
export const LegendPlaceholder = <M>(h: Html.H<M>) =>
  h.footer
    .class("legend-bar")
    .attr("aria-hidden", "true")
    .children(
      Cluster(h).children(
        Skeleton(h, { width: "sm" }),
        Skeleton(h, { width: "sm" }),
        Skeleton(h, { width: "md" }),
      ),
      Cluster(h).children(Skeleton(h, { width: "md" })),
    );
