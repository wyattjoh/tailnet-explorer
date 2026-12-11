import type { Html } from "effect/ui/html";
import { SelectBase, type SelectOption } from "./SelectBase.ts";

/** What a `MultiSelectField`'s trigger shows: Any, the one choice, or a count. */
export const multiSelectSummary = (
  options: readonly SelectOption[],
  values: readonly string[],
  allLabel = "Any",
): string =>
  values.length === 0
    ? allLabel
    : values.length === 1
      ? (options.find((option) => option.value === values[0])?.label ??
        values[0] ??
        "")
      : `${values.length} selected`;

/** A multiple-choice dropdown; the trigger shows the choice or a count. */
export const MultiSelectField = <M>(
  h: Html.H<M>,
  options: {
    readonly key: string;
    readonly label: string;
    readonly options: readonly SelectOption[];
    readonly values: readonly string[];
    readonly open: boolean;
    readonly allLabel?: string;
    readonly onOpen: () => M;
    readonly onClose: () => M;
    readonly onChange: (values: readonly string[]) => M;
  },
) =>
  SelectBase(h, {
    key: options.key,
    label: options.label,
    options: options.options,
    value: options.values,
    multiple: true,
    open: options.open,
    summary: multiSelectSummary(
      options.options,
      options.values,
      options.allLabel,
    ),
    onOpen: options.onOpen,
    onClose: options.onClose,
    onPick: options.onChange,
  });
