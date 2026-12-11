import type { Html } from "effect/ui/html";
import { CopyRow } from "../components/index.ts";
import type { DetailsPanelProps } from "./DetailsPanelProps.ts";

/**
 * One row to copy: its `parts` each copy alone (a tag per part), else its
 * `value` as the one part.
 */
export const copyRow = <M>(
  h: Html.H<M>,
  props: DetailsPanelProps<M>,
  row: {
    readonly key: string;
    readonly label: string;
    readonly value: string;
    readonly parts?: readonly string[];
  },
) =>
  CopyRow(h, {
    key: row.key,
    label: row.label,
    parts: (row.parts ?? [row.value]).map((part) => ({
      key: part,
      value: part,
      onCopy: () => props.onCopy(part),
    })),
  });

/**
 * The tags row for the attributes: each `tag:name` in full, copied alone,
 * with muted commas between. None without tags.
 */
export const tagRows = (
  tags: readonly string[],
): readonly {
  key: string;
  label: string;
  value: string;
  parts: readonly string[];
}[] =>
  tags.length === 0
    ? []
    : [{ key: "tags", label: "Tags", value: tags.join(", "), parts: tags }];
