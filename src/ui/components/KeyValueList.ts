import type { Html } from "effect/ui/html";

/** Names and their values, as a definition list. */
export const KeyValueList = <M>(
  h: Html.H<M>,
  options: {
    readonly items: readonly {
      readonly name: string;
      readonly value: string;
    }[];
  },
) =>
  h.dl
    .class("key-values")
    .children(
      options.items.map((item, i) =>
        h.div
          .key(`${i}:${item.name}`)
          .children(h.dt.children(item.name), h.dd.children(item.value)),
      ),
    );
