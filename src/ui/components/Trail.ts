import type { Html } from "effect/ui/html";

export type TrailStep = {
  readonly key: string;
  readonly label: string;
  /** Absent for a step that only marks where earlier ones were left out. */
  readonly href?: string;
  /** A second segment in the step's pill, such as the device's family. */
  readonly badge?: string;
};

/** A breadcrumb of pills: each step links back; the last is the current page. */
export const Trail = <M>(
  h: Html.H<M>,
  options: { readonly label: string; readonly steps: readonly TrailStep[] },
) =>
  h.nav
    .class("trail")
    .attr("aria-label", options.label)
    .children(
      h.ol.children(
        options.steps.map((step, i) => {
          const current = i === options.steps.length - 1;
          return h.li.key(step.key).children(
            step.href === undefined
              ? h.span.children(step.label)
              : h.span
                  .class("trail-pill")
                  .attr("data-current", current ? "true" : undefined)
                  .children(
                    h.a
                      .attr("href", step.href)
                      .attr("aria-current", current ? "page" : undefined)
                      .children(step.label),
                    step.badge === undefined
                      ? null
                      : h.span.class("trail-badge").children(step.badge),
                  ),
          );
        }),
      ),
    );
