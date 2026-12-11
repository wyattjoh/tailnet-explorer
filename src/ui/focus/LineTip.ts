import type { Html } from "effect/ui/html";
import { Text, Tip } from "../components/index.ts";
import type { TipView } from "./chain.ts";

/** The tip on a hovered line: each direction's broadest chain and how many more rules apply. */
export const LineTip = <M>(
  h: Html.H<M>,
  options: {
    readonly x: number;
    readonly y: number;
    readonly view: TipView;
  },
) =>
  Tip(h, {
    x: options.x,
    y: options.y,
    label: "Why this connection exists",
    children: options.view.directions.map((direction) =>
      h.div
        .key(direction.key)
        .class("tip-direction")
        .children(
          h.p.class("tip-head").children(direction.heading),
          direction.rows.map((row) =>
            h.div
              .key(row.key)
              .class("tip-row")
              .attr("data-kind", row.kind)
              .children(
                row.text !== null
                  ? h.p.class("tip-chain").children(row.text)
                  : h.p.class("tip-chain").children(
                      row.steps.map((step, i) =>
                        h.span
                          .key(step.key)
                          .class("tip-step-group")
                          .children(
                            i === 0
                              ? null
                              : h.span.class("tip-arrow").children("→"),
                            h.span
                              .class("tip-step")
                              .attr("data-step", step.key)
                              .children(step.text),
                          ),
                      ),
                    ),
                row.more > 0
                  ? Text(h, { variant: "muted" }).children(
                      `+${row.more} more ${row.more === 1 ? "rule" : "rules"}; click the line for every chain`,
                    )
                  : null,
              ),
          ),
        ),
    ),
  });
