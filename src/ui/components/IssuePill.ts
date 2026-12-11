import type { Html } from "effect/ui/html";
import { Popover } from "effect/ui/kit";
import { Icon } from "./Icon.ts";
import { SidebarGroup, SidebarItem } from "./Sidebar.ts";

export type IssueSeverity = "info" | "warn";

/** One issue as a row: what it says, the rules behind it, and what a click does. */
export type IssuePillItem<M> = {
  readonly key: string;
  readonly severity: IssueSeverity;
  readonly title: string;
  readonly detail: string;
  /** The rules' short ids, such as "G17, G18". */
  readonly rules: string;
  /** A message to send, a link to follow, or neither for a row that does nothing. */
  readonly onClick?: () => M;
  readonly href?: string;
};

const iconFor = (severity: IssueSeverity) =>
  severity === "warn" ? "alert" : "info";

const row = <M>(h: Html.H<M>, item: IssuePillItem<M>) => {
  const { onClick, href } = item;
  return SidebarItem(h, {
    key: item.key,
    label: item.title,
    icon: iconFor(item.severity),
    detail: item.detail,
    title: `${item.title}\n${item.detail}`,
    trailing: h.span.class("sidebar-count").children(item.rules),
    ...(onClick === undefined ? {} : { onClick }),
    ...(href === undefined ? {} : { href }),
  }).attr("data-severity", item.severity);
};

/**
 * A pill for a title row that names how many issues there are (`label`,
 * toned by the worst `severity`) and opens a popover listing them as rail
 * rows, warnings then notes. The owner keeps `open`; Escape, a press outside
 * and Tab leaving ask to close, and a row's `onClick` should close it too.
 */
export const IssuePill = <M>(
  h: Html.H<M>,
  options: {
    readonly key: string;
    readonly label: string;
    readonly severity: IssueSeverity;
    readonly items: readonly IssuePillItem<M>[];
    readonly open: boolean;
    readonly onOpen: () => M;
    readonly onClose: () => M;
  },
) => {
  const group = (severity: IssueSeverity, title: string) => {
    const items = options.items.filter((item) => item.severity === severity);
    return items.length === 0
      ? null
      : SidebarGroup(h, {
          title,
          count: items.length,
          children: items.map((item) => row(h, item)),
        }).key(severity);
  };
  return Popover(h, {
    key: options.key,
    props: { open: options.open, side: "bottom", align: "end", sideOffset: 4 },
    onEmit: {
      RequestedOpen: () => options.onOpen(),
      RequestedClose: () => options.onClose(),
      Settled: () => undefined,
    },
    view: (popover) =>
      h.div.class("issue-pill-field").children(
        popover
          .trigger({
            element: h.button
              .class("issue-pill")
              .attr("type", "button")
              .attr("data-severity", options.severity),
          })
          .children(
            Icon(h, { name: iconFor(options.severity), size: "sm" }),
            options.label,
            Icon(h, { name: "caret", size: "sm" }),
          ),
        popover
          .portal(h.div)
          ?.children(
            popover
              .positioner(h.div.class("issue-positioner"))
              .children(
                popover
                  .popup(h.div.class("issue-popup"))
                  .attr("aria-label", options.label)
                  .children(group("warn", "Warnings"), group("info", "Notes")),
              ),
          ),
      ),
  });
};
