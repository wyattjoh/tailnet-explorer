import type { Html } from "effect/ui/html";
import { Button } from "./Button.ts";

/** A message where a list would be, with an optional way out. */
export const EmptyState = <M>(
  h: Html.H<M>,
  options: {
    readonly message: string;
    readonly action?: { readonly label: string; readonly onClick: () => M };
    readonly busy?: boolean;
  },
) =>
  h.div
    .class("empty-state")
    .attrs(options.busy === true ? { "aria-busy": "true", role: "status" } : {})
    .children(
      h.p.children(options.message),
      options.action === undefined ? null : Button(h, options.action),
    );
