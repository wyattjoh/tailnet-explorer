import { Select } from "effect/ui/kit";
import type { Html } from "effect/ui/html";
import { Icon } from "./Icon.ts";

export type SelectOption = {
  readonly value: string;
  readonly label: string;
  readonly count?: number;
};

/** The trigger's face: the field's label, the choice's summary and a caret. */
const triggerFace = <M>(h: Html.H<M>, label: string, summary: string) => [
  h.span.class("select-label").children(label),
  h.span.children(summary),
  Icon(h, { name: "caret", size: "sm" }),
];

/**
 * A select field's trigger with nothing to open: disabled and busy, for a
 * placeholder of a filter bar before its options arrive. `summary` is what
 * the field would show (`selectSummary` or `multiSelectSummary`).
 */
export const SelectPlaceholder = <M>(
  h: Html.H<M>,
  options: {
    readonly key: string;
    readonly label: string;
    readonly summary: string;
  },
) =>
  h.div
    .key(options.key)
    .class("select-field")
    .children(
      h.button
        .class("button", "select-trigger")
        .attrs({ type: "button", "aria-busy": "true" })
        .disabled(true)
        .children(triggerFace(h, options.label, options.summary)),
    );

const picked = (value: string | readonly string[] | null): readonly string[] =>
  value === null ? [] : typeof value === "string" ? [value] : value;

/**
 * The kit's `Select` styled once, for `SelectField` and `MultiSelectField`.
 * The owner keeps `open` and the value in its own state. Not exported from the
 * index: use one of the two fields (or `SelectPlaceholder` while loading).
 */
export const SelectBase = <M>(
  h: Html.H<M>,
  options: {
    readonly key: string;
    readonly label: string;
    readonly options: readonly SelectOption[];
    readonly value: readonly string[];
    readonly multiple: boolean;
    readonly open: boolean;
    readonly summary: string;
    readonly onOpen: () => M;
    readonly onClose: () => M;
    readonly onPick: (values: readonly string[]) => M;
  },
) =>
  Select(h, {
    key: options.key,
    props: {
      open: options.open,
      items: options.options.map(({ value, label }) => ({ value, label })),
      value: options.multiple ? options.value : (options.value[0] ?? null),
      multiple: options.multiple,
    },
    onEmit: {
      Picked: ({ value }) => options.onPick(picked(value)),
      RequestedOpen: () => options.onOpen(),
      RequestedClose: () => options.onClose(),
      Settled: () => undefined,
    },
    view: (select) =>
      h.div.class("select-field").children(
        select
          .trigger(h.button.class("button", "select-trigger"))
          .children(triggerFace(h, options.label, options.summary)),
        select.positioner(h.div.class("select-positioner")).children(
          select.popup(h.div.class("select-popup")).children(
            options.options.map((option) =>
              select
                .item({
                  element: h.div.class("select-option"),
                  value: option.value,
                })
                .children(
                  select
                    .itemIndicator({
                      element: h.span.class("select-check"),
                      value: option.value,
                    })
                    ?.children(Icon(h, { name: "check", size: "sm" })),
                  select
                    .itemText(h.div.class("select-text"))
                    .children(option.label),
                  option.count === undefined
                    ? null
                    : h.span
                        .class("select-count")
                        .children(String(option.count)),
                ),
            ),
          ),
        ),
      ),
  });
