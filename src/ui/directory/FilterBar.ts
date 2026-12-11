import type { Html } from "effect/ui/html";
import {
  Button,
  MultiSelectField,
  multiSelectSummary,
  SegmentedControl,
  SegmentedPreview,
  SelectField,
  SelectPlaceholder,
  selectSummary,
} from "../components/index.ts";
import { SEGMENTS, STATUSES, TYPES } from "./chrome.ts";
import {
  ACCESS,
  accessOptions,
  clearPatch,
  type Filters,
  isFiltered,
  osOptions,
  pickPatch,
  type Row,
  type SearchPatch,
  type Tab,
  tabFrom,
  tabPatch,
  tagCounts,
} from "./model.ts";

/** One filter dropdown's open state, as the owner's Model holds it. */
export type FilterMenu<M> = {
  readonly key: string;
  readonly open: boolean;
  readonly onOpen: () => M;
  readonly onClose: () => M;
};

/**
 * The filter bar the directory and the Focus ribbon share: an All | Machines
 * | Services segmented control at the left, the tab's filter fields at the
 * right (Status is Host on Services, which also hide Type, Access and OS and
 * show Host tags). `rows` are the tab's rows, which the OS, Access and Tags
 * options come from; `counts` label the segments.
 */
export const FilterBar = <M>(
  h: Html.H<M>,
  options: {
    readonly filters: Filters;
    readonly rows: readonly Row[];
    readonly counts: Readonly<Record<Tab, number>>;
    readonly menu: (key: string) => FilterMenu<M>;
    readonly onChange: (patch: SearchPatch) => M;
  },
) => {
  const { filters, rows, counts, menu, onChange } = options;
  const servicesTab = filters.tab === "services";
  const oses = osOptions(rows);
  const tags = tagCounts(rows);
  return h.div.class("directory-bar").children(
    SegmentedControl(h, {
      label: "Show",
      key: "show",
      options: SEGMENTS.map((segment) => ({
        ...segment,
        count: counts[segment.value],
      })),
      value: filters.tab,
      onSelect: (value) => {
        const tab = tabFrom(value);
        return onChange(tab === undefined ? {} : tabPatch(tab));
      },
    }),
    h.div.class("directory-filters").children(
      isFiltered(filters)
        ? Button(h, {
            label: "Clear filters",
            variant: "quiet",
            onClick: () => onChange(clearPatch),
          })
        : null,
      SelectField(h, {
        ...menu("status"),
        label: servicesTab ? "Host" : "Status",
        options: STATUSES,
        value: filters.status,
        onChange: (value) => onChange(pickPatch("status", [value])),
      }),
      !servicesTab
        ? SelectField(h, {
            ...menu("family"),
            label: "Type",
            options: TYPES,
            value: filters.family,
            onChange: (value) => onChange(pickPatch("family", [value])),
          })
        : null,
      !servicesTab
        ? MultiSelectField(h, {
            ...menu("access"),
            label: "Access",
            options: accessOptions(rows),
            values: filters.access,
            onChange: (values) => onChange(pickPatch("access", values)),
          })
        : null,
      !servicesTab && oses.length > 1
        ? SelectField(h, {
            ...menu("os"),
            label: "OS",
            options: oses.map((os) => ({ value: os, label: os })),
            value: filters.os,
            onChange: (value) => onChange(pickPatch("os", [value])),
          })
        : null,
      tags.length > 0
        ? MultiSelectField(h, {
            ...menu("tags"),
            label: servicesTab ? "Host tags" : "Tags",
            options: tags.map(([tag, count]) => ({
              value: tag,
              label: tag,
              count,
            })),
            values: filters.tags,
            onChange: (values) => onChange(pickPatch("tags", values)),
          })
        : null,
    ),
  );
};

const ACCESS_OPTIONS = ACCESS.map(([value, label]) => ({ value, label }));

/**
 * The bar as the route sets it, nothing to open: the segmented control on
 * the current tab with its counts to come, and the tab's filter fields
 * showing Any or the route's choice. OS and Tags always show: the loaded bar
 * drops them only for a tailnet with one OS or no tags, which is not known
 * yet, and most tailnets keep both.
 */
export const FilterBarPlaceholder = <M>(h: Html.H<M>, filters: Filters) => {
  const services = filters.tab === "services";
  const field = (key: string, label: string, summary: string) =>
    SelectPlaceholder(h, { key, label, summary });
  const asOptions = (values: readonly string[]) =>
    values.map((value) => ({ value, label: value }));
  return h.div.class("directory-bar").children(
    SegmentedPreview(h, { options: SEGMENTS, value: filters.tab }),
    h.div.class("directory-filters").children(
      isFiltered(filters)
        ? Button(h, {
            label: "Clear filters",
            variant: "quiet",
            disabled: true,
          })
        : null,
      field(
        "status",
        services ? "Host" : "Status",
        selectSummary(STATUSES, filters.status),
      ),
      services
        ? null
        : field("family", "Type", selectSummary(TYPES, filters.family)),
      services
        ? null
        : field(
            "access",
            "Access",
            multiSelectSummary(ACCESS_OPTIONS, filters.access),
          ),
      services
        ? null
        : field(
            "os",
            "OS",
            selectSummary(
              asOptions(filters.os === "" ? [] : [filters.os]),
              filters.os,
            ),
          ),
      field(
        "tags",
        services ? "Host tags" : "Tags",
        multiSelectSummary(asOptions(filters.tags), filters.tags),
      ),
    ),
  );
};
