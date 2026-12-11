import type { Html } from "effect/ui/html";
import { SelectBase, type SelectOption } from "./SelectBase.ts";

const ANY = "__any";

/** What a `SelectField`'s trigger shows: the chosen option's label, or Any. */
export const selectSummary = (
  options: readonly SelectOption[],
  value: string,
  allLabel = "Any",
): string =>
  options.find((option) => option.value === value)?.label ?? allLabel;

/**
 * A single-choice dropdown with an "Any" choice first. `value` is the chosen
 * option's value, or "" for Any; `onChange` gets the same.
 */
export const SelectField = <M>(
  h: Html.H<M>,
  options: {
    readonly key: string;
    readonly label: string;
    readonly options: readonly SelectOption[];
    readonly value: string;
    readonly open: boolean;
    readonly allLabel?: string;
    readonly onOpen: () => M;
    readonly onClose: () => M;
    readonly onChange: (value: string) => M;
  },
) => {
  const all = options.allLabel ?? "Any";
  return SelectBase(h, {
    key: options.key,
    label: options.label,
    options: [{ value: ANY, label: all }, ...options.options],
    value: [options.value === "" ? ANY : options.value],
    multiple: false,
    open: options.open,
    summary: selectSummary(options.options, options.value, all),
    onOpen: options.onOpen,
    onClose: options.onClose,
    onPick: (values) => {
      const value = values.find((item) => item !== ANY);
      return options.onChange(value ?? "");
    },
  });
};
