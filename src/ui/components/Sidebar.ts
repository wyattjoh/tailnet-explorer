import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { Icon, type IconName } from "./Icon.ts";
import { Logo } from "./Logo.ts";
import { Skeleton } from "./Skeleton.ts";
import { StatusDot } from "./StatusDot.ts";

/**
 * The app's left rail: the brand over the tailnet's name, then the children
 * (the nav), and an optional footer. A `search` is pinned under the brand while
 * the children scroll beneath it. A collapsed rail keeps only icons. An
 * `edge` (a resize handle) sits on its right edge.
 */
export const Sidebar = <M, C extends View.Children<M>>(
  h: Html.H<M>,
  options: {
    readonly title: string;
    /** The tailnet's name, or a placeholder while it loads. */
    readonly subtitle: View.Children<M, never>[number];
    readonly collapsed: boolean;
    readonly children: C;
    /** The search field, pinned above the children, which scroll beneath it. */
    readonly search?: View.Content<M>;
    /** A bar at the bottom; the rail runs to the bottom without one. */
    readonly footer?: View.Content<M>;
    /** Makes the header (brand and tailnet's name) a link, such as home. */
    readonly href?: string;
    /** The link's title; `title` by default. */
    readonly linkTitle?: string;
    /** A resize handle on the right edge. */
    readonly edge?: View.Content<M>;
  },
) => {
  const brand = [
    Logo(h),
    h.div
      .class("sidebar-brand")
      .children(
        h.span.children(options.title),
        h.strong.children(options.subtitle),
      ),
  ];
  return h.aside
    .class("sidebar")
    .attr("data-collapsed", options.collapsed ? "true" : "false")
    .attr("aria-label", options.title)
    .children(
      options.href === undefined
        ? h.div.class("sidebar-header").children(brand)
        : h.a
            .class("sidebar-header")
            .attrs({
              href: options.href,
              title: options.linkTitle ?? options.title,
            })
            .children(brand),
      options.search === undefined
        ? null
        : h.div.class("sidebar-search").children(options.search),
      h.div.class("sidebar-body").children(options.children),
      options.footer === undefined
        ? null
        : h.div.class("sidebar-footer").children(options.footer),
      options.edge ?? null,
    );
};

/**
 * A titled group of `SidebarItem`s. With `onToggle` the heading is a button
 * (`aria-expanded`, a chevron after the count) that folds the group's items
 * away; the owner keeps `collapsed`.
 */
export const SidebarGroup = <M, C extends View.Children<M>>(
  h: Html.H<M>,
  options: {
    readonly title: string;
    /** The heading's level: h2 in the rail, h3 under a panel's own title. */
    readonly level?: "h2" | "h3";
    /** How many items the group holds, shown at the heading's right. */
    readonly count?: number;
    /** Makes the heading a toggle that sends this message. */
    readonly onToggle?: () => M;
    /** Whether the items are folded away; only with `onToggle`. */
    readonly collapsed?: boolean;
    readonly children: C;
  },
) => {
  const { onToggle } = options;
  const collapsed = onToggle !== undefined && options.collapsed === true;
  const count =
    options.count === undefined
      ? null
      : h.span.class("sidebar-count").children(String(options.count));
  return h.div
    .class("sidebar-group")
    .attr("role", "group")
    .attr("aria-label", options.title)
    .children(
      (options.level === "h3" ? h.h3 : h.h2).class("sidebar-heading").children(
        onToggle === undefined
          ? [options.title, count]
          : h.button
              .class("sidebar-toggle")
              .attrs({ type: "button" })
              .attr("aria-expanded", collapsed ? "false" : "true")
              .on("click", onToggle())
              .children(
                options.title,
                h.span
                  .class("sidebar-toggle-end")
                  .children(count, Icon(h, { name: "caret", size: "sm" })),
              ),
      ),
      collapsed ? null : options.children,
    );
};

/**
 * One row of the rail: a lead (an `icon`, or a `mark` such as a chip), a
 * label, an optional muted `detail` line, and a count at the right; `kind`
 * colours the detail and icon as a line of that kind. With `onClick` it is a
 * toggle (`active` lights it; `onEnter`/`onLeave` follow the pointer and
 * keyboard focus); with an `href`, a link; with neither, a static row.
 * `title` defaults to the label; `wrap` lets a long label wrap instead of
 * truncating.
 */
export const SidebarItem = <M>(
  h: Html.H<M>,
  options: {
    readonly key: string;
    readonly label: string;
    readonly icon?: IconName;
    readonly mark?: View.Content<M>;
    readonly count?: number;
    /** Content at the right, after the count, such as a muted badge. */
    readonly trailing?: View.Content<M>;
    /** Presence: true shows the green online dot, false or absent shows none. */
    readonly online?: boolean;
    readonly detail?: string | undefined;
    readonly kind?: string | undefined;
    readonly title?: string;
    readonly wrap?: boolean;
    readonly active?: boolean;
    readonly onClick?: () => M;
    readonly href?: string;
    readonly onEnter?: () => M;
    readonly onLeave?: () => M;
  },
) => {
  const label = h.span.class("sidebar-label").children(options.label);
  const children = [
    options.mark ??
      (options.icon === undefined ? null : Icon(h, { name: options.icon })),
    options.detail === undefined || options.detail === ""
      ? label
      : h.span
          .class("sidebar-text")
          .children(
            label,
            h.span.class("sidebar-detail").children(options.detail),
          ),
    options.online === true ? StatusDot(h, { status: "online" }) : null,
    options.count === undefined
      ? null
      : h.span.class("sidebar-count").children(String(options.count)),
    options.trailing ?? null,
  ];
  const title = options.title ?? options.label;
  const wrap = options.wrap === true ? "true" : undefined;
  const { onClick, onEnter, onLeave } = options;
  if (onClick === undefined)
    return options.href === undefined
      ? h.div
          .key(options.key)
          .class("sidebar-item")
          .attr("title", title)
          .attr("data-kind", options.kind)
          .attr("data-wrap", wrap)
          .children(children)
      : h.a
          .key(options.key)
          .class("sidebar-item")
          .attrs({ href: options.href, title })
          .attr("aria-current", options.active === true ? "page" : undefined)
          .attr("data-kind", options.kind)
          .attr("data-wrap", wrap)
          .children(children);
  const button = h.button
    .key(options.key)
    .class("sidebar-item")
    .attrs({ type: "button", title })
    .attr("aria-pressed", options.active === true ? "true" : "false")
    .attr("data-kind", options.kind)
    .attr("data-wrap", wrap)
    .on("click", onClick())
    .children(children);
  const entered =
    onEnter === undefined
      ? button
      : button
          .on("pointerenter", ({ pointerType }) =>
            pointerType === "touch" ? undefined : onEnter(),
          )
          .on("focus", onEnter());
  return onLeave === undefined
    ? entered
    : entered.on("pointerleave", onLeave()).on("blur", onLeave());
};

/**
 * Names and their values as one-line rail rows: the name at the left, the
 * value at the right, cut short with its whole text as the title. A
 * `stack` row lists its values one per line.
 */
export const SidebarFields = <M>(
  h: Html.H<M>,
  options: {
    readonly items: readonly {
      readonly key: string;
      readonly name: string;
      /** The whole value, for the title. */
      readonly title: string;
      readonly value: View.Children<M, never>;
      readonly stack?: boolean;
    }[];
  },
) =>
  h.dl.class("sidebar-fields").children(
    options.items.map((item) =>
      h.div
        .key(item.key)
        .class("sidebar-field")
        .children(
          h.dt.children(item.name),
          h.dd
            .attr("title", item.title)
            .attr("data-stack", item.stack === true ? "true" : undefined)
            .children(item.value),
        ),
    ),
  );

/** `SidebarFields`' rows with their names and values still to come. */
export const SidebarFieldsPlaceholder = <M>(
  h: Html.H<M>,
  options: { readonly rows: readonly ("xs" | "sm" | "md" | "lg")[] },
) =>
  h.dl.class("sidebar-fields").children(
    options.rows.map((width, index) =>
      h.div
        .key(String(index))
        .class("sidebar-field")
        .children(
          h.dt.children(Skeleton(h, { width: "xs" })),
          h.dd.children(Skeleton(h, { width })),
        ),
    ),
  );

/**
 * A rail-style heading for a panel: a `mark` beside the title, and a muted
 * line under it.
 */
export const SidebarTitle = <M>(
  h: Html.H<M>,
  options: {
    readonly title: string;
    readonly mark?: View.Content<M>;
    readonly sub: View.Children<M, never>;
  },
) =>
  h.header
    .class("sidebar-title")
    .children(
      options.mark ?? null,
      h.div
        .class("sidebar-title-text")
        .children(
          h.h2.children(options.title),
          h.span.class("sidebar-sub").children(options.sub),
        ),
    );

/** `SidebarTitle`'s layout with its mark, title and line still to come. */
export const SidebarTitlePlaceholder = <M>(h: Html.H<M>) =>
  h.header
    .class("sidebar-title")
    .children(
      Skeleton(h, { shape: "circle" }),
      h.div
        .class("sidebar-title-text")
        .children(Skeleton(h, { width: "md" }), Skeleton(h, { width: "lg" })),
    );

/** A quiet line in place of a group's items when there is nothing to list. */
export const SidebarEmpty = <M>(
  h: Html.H<M>,
  options: { readonly message: string },
) => h.p.class("sidebar-empty").children(options.message);

/**
 * A `SidebarItem`'s shape with its icon and label still to come; a `detail`
 * width adds the muted line under the label.
 */
export const SidebarItemPlaceholder = <M>(
  h: Html.H<M>,
  options: {
    readonly key: string;
    readonly width: "xs" | "sm" | "md" | "lg";
    readonly detail?: "xs" | "sm" | "md" | "lg";
  },
) =>
  h.div
    .key(options.key)
    .class("sidebar-item")
    .attr("data-placeholder", "true")
    .children(
      Skeleton(h, { shape: options.detail === undefined ? "icon" : "circle" }),
      options.detail === undefined
        ? h.span
            .class("sidebar-label")
            .children(Skeleton(h, { width: options.width }))
        : h.span
            .class("sidebar-text")
            .children(
              h.span
                .class("sidebar-label")
                .children(Skeleton(h, { width: options.width })),
              h.span
                .class("sidebar-detail")
                .children(Skeleton(h, { width: options.detail })),
            ),
    );
