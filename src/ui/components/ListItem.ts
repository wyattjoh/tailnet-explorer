import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { Skeleton } from "./Skeleton.ts";

/**
 * One row of an `ItemList`: a `mark` (a chip or a badge), a title and a
 * detail line. With an `href` the row is a link; `current` marks the page's
 * own row. `kind` colours the detail like a line of that kind. With
 * `onClick` the row is a toggle button (`pressed` says it is on), and
 * `onEnter`/`onLeave` follow the pointer and keyboard focus.
 */
export const ListItem = <M>(
  h: Html.H<M>,
  options: {
    readonly key: string;
    readonly title: string;
    readonly mark?: View.Content<M>;
    readonly detail?: string;
    readonly kind?: string;
    readonly href?: string;
    readonly current?: boolean;
    readonly onClick?: () => M;
    readonly pressed?: boolean;
    readonly onEnter?: () => M;
    readonly onLeave?: () => M;
    /** At the row's right edge, such as a status dot. */
    readonly trailing?: View.Content<M>;
    /** Keep the title and detail to one line each. */
    readonly truncate?: boolean;
  },
) => {
  const mark = options.mark ?? null;
  const trailing = options.trailing ?? null;
  const truncate = options.truncate === true ? "true" : undefined;
  const text = h.span
    .class("item-text")
    .children(
      h.span.class("item-title").children(options.title),
      options.detail === undefined || options.detail === ""
        ? null
        : h.span
            .class("item-detail")
            .attr("data-kind", options.kind)
            .children(options.detail),
    );
  const { onClick, onEnter, onLeave } = options;
  if (onClick !== undefined) {
    const button = h.button
      .class("item")
      .attr("type", "button")
      .attr("aria-pressed", options.pressed === true ? "true" : "false")
      .on("click", onClick())
      .attr("data-truncate", truncate)
      .children(mark, text, trailing);
    const entered =
      onEnter === undefined
        ? button
        : button
            .on("pointerenter", ({ pointerType }) =>
              pointerType === "touch" ? undefined : onEnter(),
            )
            .on("focus", onEnter());
    return h.li
      .key(options.key)
      .children(
        onLeave === undefined
          ? entered
          : entered.on("pointerleave", onLeave()).on("blur", onLeave()),
      );
  }
  return h.li.key(options.key).children(
    options.href === undefined
      ? h.div
          .class("item")
          .attr("data-truncate", truncate)
          .children(mark, text, trailing)
      : h.a
          .class("item")
          .attr("href", options.href)
          .attr("aria-current", options.current === true ? "page" : undefined)
          .attr("data-truncate", truncate)
          .children(mark, text, trailing),
  );
};

/** A `ListItem`'s shape with its mark, title and detail still to come. */
export const ListItemPlaceholder = <M>(
  h: Html.H<M>,
  options: {
    readonly key: string;
    readonly title: "xs" | "sm" | "md" | "lg";
    readonly detail: "xs" | "sm" | "md" | "lg";
  },
) =>
  h.li.key(options.key).children(
    h.div
      .class("item")
      .attr("data-truncate", "true")
      .children(
        Skeleton(h, { shape: "circle" }),
        h.span
          .class("item-text")
          .children(
            h.span
              .class("item-title")
              .children(Skeleton(h, { width: options.title })),
            h.span
              .class("item-detail")
              .children(Skeleton(h, { width: options.detail })),
          ),
      ),
  );
