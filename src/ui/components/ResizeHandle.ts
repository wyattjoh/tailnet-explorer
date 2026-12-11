import { Effect, Queue, Schema, Stream } from "effect";
import { Mount } from "effect/ui";
import type { Html } from "effect/ui/html";

/** The tokens a handle sizes by: the property it writes, and the default, least and most widths it reads. */
const Tokens = Schema.Struct({
  size: Schema.String,
  width: Schema.String,
  min: Schema.String,
  max: Schema.String,
});

const ResizeArgs = Schema.Struct({
  value: Schema.NullOr(Schema.Number),
  target: Schema.String,
  grows: Schema.Literals(["left", "right"]),
  step: Schema.Number,
  tokens: Tokens,
});

/**
 * Drives a resize handle. A drag writes the size to the target's custom
 * property once per frame (the target carries `data-resizing` meanwhile, so
 * its transitions wait) and reports the width on release; arrow keys step it
 * and a double click reports null, the default. It owns the handle's
 * `aria-value*`, measured from the tokens, and follows the committed value.
 */
const TrackResize = Mount.makeStream(
  "TrackResize",
  { args: ResizeArgs },
  (node: HTMLElement, args, changes) =>
    Stream.callback<number | null>(
      Effect.fnUntraced(function* (queue) {
        const emit = (value: number | null) => Queue.offerUnsafe(queue, value);
        const target = node.closest<HTMLElement>(args.target);
        if (target === null) return;
        const { tokens, grows, step } = args;
        // Tokens may be in any unit (`vw`, `rem`): a hidden probe resolves them.
        const probe = yield* Effect.acquireRelease(
          Effect.sync(() => {
            const probe = document.createElement("div");
            probe.setAttribute("aria-hidden", "true");
            probe.style.cssText =
              "position:absolute;visibility:hidden;height:0;pointer-events:none";
            document.body.appendChild(probe);
            return probe;
          }),
          (probe) => Effect.sync(() => probe.remove()),
        );
        const px = (token: string) => {
          probe.style.width = `var(${token})`;
          return probe.getBoundingClientRect().width;
        };
        let committed = args.value;
        let bounds = { min: 0, max: 0, width: 0 };
        const measure = () => {
          const min = px(tokens.min);
          bounds = {
            min,
            max: Math.max(min, px(tokens.max)),
            width: px(tokens.width),
          };
          node.setAttribute("aria-valuemin", String(Math.round(bounds.min)));
          node.setAttribute("aria-valuemax", String(Math.round(bounds.max)));
        };
        const clamp = (value: number) =>
          Math.min(bounds.max, Math.max(bounds.min, value));
        const widthOf = (value: number | null) => clamp(value ?? bounds.width);
        const paint = (value: number | null) => {
          if (value === null) target.style.removeProperty(tokens.size);
          else target.style.setProperty(tokens.size, `${value}px`);
          node.setAttribute(
            "aria-valuenow",
            String(Math.round(widthOf(value))),
          );
        };
        const commit = (value: number | null) => {
          committed = value;
          paint(value);
          emit(value);
        };
        measure();
        paint(committed);

        let drag: {
          id: number;
          x: number;
          from: number;
          next: number;
          frame: number;
        } | null = null;
        const end = (keep: boolean) => {
          if (drag === null) return;
          cancelAnimationFrame(drag.frame);
          const { next, from } = drag;
          drag = null;
          // A press that did not move leaves the default a default.
          if (keep && next !== from) commit(next);
          else paint(committed);
          // Only now, so the last frame snaps rather than eases.
          target.removeAttribute("data-resizing");
          node.removeAttribute("data-active");
        };
        yield* Effect.acquireRelease(
          Effect.sync(() => {
            const stop = new AbortController();
            const options = { signal: stop.signal };
            node.addEventListener(
              "pointerdown",
              (event) => {
                if (event.button !== 0 || drag !== null) return;
                event.preventDefault();
                node.setPointerCapture(event.pointerId);
                measure();
                const from = widthOf(committed);
                drag = {
                  id: event.pointerId,
                  x: event.clientX,
                  from,
                  next: from,
                  frame: 0,
                };
                target.setAttribute("data-resizing", "true");
                node.setAttribute("data-active", "true");
              },
              options,
            );
            node.addEventListener(
              "pointermove",
              (event) => {
                if (drag === null || event.pointerId !== drag.id) return;
                const moved =
                  grows === "left"
                    ? drag.x - event.clientX
                    : event.clientX - drag.x;
                drag.next = clamp(drag.from + moved);
                if (drag.frame !== 0) return;
                drag.frame = requestAnimationFrame(() => {
                  if (drag === null) return;
                  drag.frame = 0;
                  paint(drag.next);
                });
              },
              options,
            );
            node.addEventListener("pointerup", () => end(true), options);
            node.addEventListener("pointercancel", () => end(false), options);
            node.addEventListener(
              "lostpointercapture",
              () => end(true),
              options,
            );
            node.addEventListener("dblclick", () => commit(null), options);
            node.addEventListener(
              "keydown",
              (event) => {
                if (event.key !== "ArrowLeft" && event.key !== "ArrowRight")
                  return;
                event.preventDefault();
                measure();
                const grow = (event.key === "ArrowLeft") === (grows === "left");
                commit(clamp(widthOf(committed) + (grow ? step : -step)));
              },
              options,
            );
            // The most may be a share of the window.
            window.addEventListener(
              "resize",
              () => {
                measure();
                paint(committed);
              },
              options,
            );
            return stop;
          }),
          (stop) =>
            Effect.sync(() => {
              stop.abort();
              end(false);
            }),
        );
        yield* Stream.runForEach(changes, (next) =>
          Effect.sync(() => {
            // Its own commits are painted already; a value from elsewhere
            // (the saved width arriving) jumps rather than slides.
            if (next.value === committed) return;
            committed = next.value;
            if (drag !== null) return;
            target.setAttribute("data-resizing", "true");
            paint(committed);
            void target.offsetWidth;
            target.removeAttribute("data-resizing");
          }),
        ).pipe(Effect.forkScoped);
      }),
    ),
);

/**
 * A thin vertical handle on a column's edge, invisible until hovered,
 * dragged or focused. It is a focusable separator: dragging or the arrow
 * keys resize, a double click resets to the default. `target` (a selector
 * among its ancestors) gets the width as the `tokens.size` custom property,
 * clamped by the `tokens.min` and `tokens.max` widths; null is
 * `tokens.width`. `grows` is the direction that widens. The owner hears
 * the width (or null) on release, per key and on reset.
 */
export const ResizeHandle = <M>(
  h: Html.H<M>,
  options: {
    readonly label: string;
    readonly value: number | null;
    readonly target: string;
    readonly grows: "left" | "right";
    readonly step?: number;
    readonly tokens: typeof Tokens.Type;
    readonly onResize: (value: number | null) => M;
  },
) =>
  h.div
    .class("resize-handle")
    .attr("role", "separator")
    .attr("aria-orientation", "vertical")
    .attr("aria-label", options.label)
    .attr("tabindex", "0")
    .attr("data-grows", options.grows)
    .onMount(
      TrackResize({
        value: options.value,
        target: options.target,
        grows: options.grows,
        step: options.step ?? 16,
        tokens: options.tokens,
      }).pipe(Mount.map(options.onResize)),
    );
