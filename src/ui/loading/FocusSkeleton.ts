import type { Html } from "effect/ui/html";
import { FilterBarPlaceholder } from "../directory/FilterBar.ts";
import { type Filters } from "../directory/model.ts";
import { savedNavWidth } from "../directory/NavWidth.ts";
import { savedDetailsWidth } from "../focus/DetailsWidth.ts";
import {
  Button,
  LegendPlaceholder,
  Panel,
  SearchField,
  Sidebar,
  SegmentedPreview,
  SidebarFieldsPlaceholder,
  SidebarGroup,
  SidebarItemPlaceholder,
  SidebarTitlePlaceholder,
  Skeleton,
  Toolbar,
} from "../components/index.ts";

type Width = "xs" | "sm" | "md" | "lg";

/** The device list's placeholder rows: label and detail widths. */
const ITEMS: readonly (readonly [Width, Width])[] = [
  ["md", "sm"],
  ["sm", "xs"],
  ["lg", "sm"],
  ["md", "md"],
  ["sm", "sm"],
  ["md", "xs"],
  ["lg", "sm"],
  ["sm", "md"],
];

/** The details column's placeholder rows per group: label widths. */
const ATTRIBUTES: readonly Width[] = ["md", "lg", "lg", "sm", "md", "sm"];
/** The action buttons' placeholder widths. */
const ACTIONS: readonly Width[] = ["md", "sm"];
const PEERS: readonly Width[] = ["md", "sm"];

const TABS = [
  { value: "overview", label: "Overview" },
  { value: "policy", label: "Policy" },
];

/** A peers group (Outbound or Inbound) of placeholder rows. */
const peers = <M>(h: Html.H<M>, title: string) =>
  SidebarGroup(h, {
    level: "h3",
    title,
    children: PEERS.map((width, index) =>
      SidebarItemPlaceholder(h, { key: String(index), width }),
    ),
  });

/** A panel's fold button, inert. */
const fold = <M>(h: Html.H<M>, label: string) =>
  Button(h, {
    label,
    icon: "sidebar",
    variant: "icon",
    expanded: true,
    disabled: true,
  });

/**
 * Focus's layout with its data to come: the rail (brand, search, a group of
 * device rows), the centre (the title row, the filter bar, the canvas and the
 * legend bar) and the details column (its title, the Overview | Policy
 * control, then the Attributes group, the action buttons, and the Outbound and
 * Inbound groups), as Focus first
 * opens them (both panels open), shimmering where the tailnet's data goes.
 */
export const FocusSkeleton = <M>(
  h: Html.H<M>,
  options: { readonly home: string; readonly filters: Filters },
) => {
  const navWidth = savedNavWidth();
  const detailsWidth = savedDetailsWidth();
  return (
    h.main
      .class("shell loading-skeleton")
      // The saved column widths, as the loaded page has them from its first frame.
      .style({
        "--nav-size": navWidth === null ? undefined : `${navWidth}px`,
        "--details-size":
          detailsWidth === null ? undefined : `${detailsWidth}px`,
      })
      .attrs({
        role: "status",
        "aria-busy": "true",
        "aria-label": "Reading the tailnet",
      })
      .children(
        h.div
          .class("focus-layout")
          .attr("data-devices", "open")
          .attr("data-details", "open")
          .attr("aria-hidden", "true")
          .children(
            Sidebar(h, {
              title: "Tailnet explorer",
              subtitle: Skeleton(h, { width: "md" }),
              collapsed: false,
              href: options.home,
              linkTitle: "Back to all devices",
              search: SearchField(h, {
                label: "Find a device, tag or Service",
                placeholder: "Find a device...",
                name: "find",
                value: "",
              }),
              children: [
                h.nav.class("sidebar-nav").children(
                  h.div.class("sidebar-group").children(
                    h.h2
                      .class("sidebar-heading")
                      .children(Skeleton(h, { width: "md" })),
                    ITEMS.map(([width, detail], index) =>
                      SidebarItemPlaceholder(h, {
                        key: String(index),
                        width,
                        detail,
                      }),
                    ),
                  ),
                ),
              ],
            }),
            h.section.class("centre").children(
              Toolbar(h, {
                start: fold(h, "Device list"),
                end: fold(h, "Details").attr("data-flip", "true"),
                children: [Skeleton(h, { shape: "pill", width: "md" })],
              }),
              FilterBarPlaceholder(h, options.filters),
              h.div
                .class("canvas")
                .children(
                  h.div
                    .class("canvas-hud")
                    .children(
                      h.div
                        .class("minimap")
                        .children(h.div.class("minimap-placeholder")),
                      Skeleton(h, { shape: "pill", width: "md" }),
                    ),
                ),
              LegendPlaceholder(h),
            ),
            Panel(h, {
              side: "right",
              title: "Details",
              open: true,
              children: [
                h.div.class("details").children(
                  SidebarTitlePlaceholder(h),
                  SegmentedPreview(h, { options: TABS, value: "overview" }),
                  SidebarGroup(h, {
                    level: "h3",
                    title: "Attributes",
                    children: [
                      SidebarFieldsPlaceholder(h, { rows: ATTRIBUTES }),
                    ],
                  }),
                  h.div
                    .class("cluster")
                    .children(
                      ACTIONS.map((width, index) =>
                        Skeleton(h, { shape: "pill", width }).key(
                          String(index),
                        ),
                      ),
                    ),
                  peers(h, "Outbound"),
                  peers(h, "Inbound"),
                ),
              ],
            }),
          ),
      )
  );
};
