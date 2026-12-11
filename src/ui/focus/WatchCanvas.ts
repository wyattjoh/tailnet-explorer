import { Effect, Queue, Schema, Stream } from "effect";
import { Mount } from "effect/ui";
import { makeSceneMotion, type SceneEvent } from "./sceneMotion.ts";

/**
 * What the canvas element reports: its size and how far the minimap and zoom controls reach
 * in from its right edge, a pan getting under way, and the camera a wheel or
 * drag left.
 */
export type CanvasEvent =
  | {
      readonly _tag: "Resized";
      readonly width: number;
      readonly height: number;
      readonly right: number;
    }
  | SceneEvent;

const Box = Schema.Struct({
  x: Schema.Number,
  y: Schema.Number,
  width: Schema.Number,
  height: Schema.Number,
});

/** What the view drew: the focus, the filters, the fitted viewBox, the canvas and the camera. */
const CanvasArgs = Schema.Struct({
  focus: Schema.String,
  filter: Schema.String,
  fit: Box,
  size: Schema.Struct({ width: Schema.Number, height: Schema.Number }),
  right: Schema.Number,
  camera: Schema.Struct({
    focus: Schema.String,
    k: Schema.Number,
    tx: Schema.Number,
    ty: Schema.Number,
  }),
});

const OVERLAY_GAP = 24;
const OVERLAYS = ".canvas-hud";
const MINIMAP = ".minimap";
/** Below this width the minimap overlaps the graph instead of reserving room. */
const MINIMAP_MIN_CANVAS = 640;

/** The width kept clear for the minimap and the zoom controls at the canvas's right, plus a gap. */
const overlayInsets = (node: HTMLElement) => {
  const box = node.getBoundingClientRect();
  const minimap = node.querySelector(OVERLAYS);
  return {
    right:
      minimap === null || box.width <= MINIMAP_MIN_CANVAS
        ? 0
        : minimap.getBoundingClientRect().width + OVERLAY_GAP,
  };
};

const WHEEL_LINE = 16;
const WHEEL_LIMIT = 160;
const WHEEL_PINCH = 3;

/** A wheel turn in pixels: lines and pages converted, clamped, and a pinch (ctrl) stronger. */
const wheelPixels = (event: WheelEvent, node: HTMLElement) => {
  const scale =
    event.deltaMode === WheelEvent.DOM_DELTA_LINE
      ? WHEEL_LINE
      : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
        ? node.clientHeight
        : 1;
  const pixels = Math.max(
    -WHEEL_LIMIT,
    Math.min(WHEEL_LIMIT, event.deltaY * scale),
  );
  return event.ctrlKey ? pixels * WHEEL_PINCH : pixels;
};

/**
 * Watches and drives the canvas element. It reports the canvas's size (a
 * ResizeObserver) and owns the camera between renders: the wheel (which
 * element events lack; non-passive, so the page does not scroll) and drags
 * move the scene once per frame and report the camera only when they settle,
 * and each render's focus, filters and camera are eased to (`makeSceneMotion`).
 * Everything is released with the element.
 */
export const WatchCanvas = Mount.makeStream(
  "WatchCanvas",
  { args: CanvasArgs },
  (node: HTMLElement, args, changes) =>
    Stream.callback<CanvasEvent>(
      Effect.fnUntraced(function* (queue) {
        const emit = (event: CanvasEvent) => Queue.offerUnsafe(queue, event);
        // Where the canvas is, as of its last resize: reading it per wheel
        // turn would force a layout between frames.
        let place: DOMRect | null = null;
        yield* Effect.acquireRelease(
          Effect.sync(() => {
            const observer = new ResizeObserver(() => {
              const box = node.getBoundingClientRect();
              place = box;
              emit({
                _tag: "Resized",
                width: box.width,
                height: box.height,
                ...overlayInsets(node),
              });
            });
            observer.observe(node);
            for (const overlay of node.querySelectorAll(OVERLAYS))
              observer.observe(overlay);
            return observer;
          }),
          (observer) => Effect.sync(() => observer.disconnect()),
        );
        const motion = yield* Effect.acquireRelease(
          Effect.sync(() => makeSceneMotion(node, args, emit)),
          (motion) => Effect.sync(() => motion.dispose()),
        );
        yield* Effect.acquireRelease(
          Effect.sync(() => {
            const stop = new AbortController();
            const options = { signal: stop.signal };
            // The overlays (minimap, trace chip) are not the canvas.
            const onCanvas = (event: Event) =>
              event.target instanceof Element &&
              event.target.closest(".canvas-svg") !== null &&
              event.target.closest(OVERLAYS) === null;
            node.addEventListener(
              "wheel",
              (event) => {
                if (!onCanvas(event)) return;
                event.preventDefault();
                const box = place ?? node.getBoundingClientRect();
                motion.wheel(
                  event.clientX - box.left - box.width / 2,
                  event.clientY - box.top - box.height / 2,
                  wheelPixels(event, node),
                );
              },
              { passive: false, signal: stop.signal },
            );
            // A press on the minimap holds or jumps its viewport rectangle and
            // drags it: the pointer stays on the minimap until it lets go.
            node.addEventListener(
              "pointerdown",
              (event) => {
                if (event.button !== 0 || !(event.target instanceof Element))
                  return;
                const minimap = event.target.closest(MINIMAP);
                if (!(minimap instanceof HTMLElement)) return;
                event.preventDefault();
                minimap.setPointerCapture(event.pointerId);
                motion.minimapPress(event.clientX, event.clientY, minimap);
              },
              options,
            );
            // A press anywhere on the canvas, nodes and lines included, can
            // become a pan; the moves stay on it, so leaving ends the drag.
            node.addEventListener(
              "pointerdown",
              (event) => {
                if (event.button === 0 && onCanvas(event))
                  motion.press(event.clientX, event.clientY);
              },
              options,
            );
            node.addEventListener(
              "pointermove",
              (event) => motion.move(event.clientX, event.clientY),
              options,
            );
            node.addEventListener(
              "pointerup",
              () => motion.release(true),
              options,
            );
            node.addEventListener(
              "pointercancel",
              () => motion.release(false),
              options,
            );
            node.addEventListener(
              "pointerleave",
              () => motion.release(false),
              options,
            );
            // A touch or pen pan ends without a click, so the next press
            // anywhere spends what is left of it.
            window.addEventListener("pointerdown", () => motion.swallows(), {
              capture: true,
              signal: stop.signal,
            });
            // Ahead of the app's own listener, so the click that ends a pan
            // never reaches the node or line under it.
            window.addEventListener(
              "click",
              (event) => {
                if (!motion.swallows()) return;
                event.stopPropagation();
                event.preventDefault();
              },
              { capture: true, signal: stop.signal },
            );
            return stop;
          }),
          (stop) => Effect.sync(() => stop.abort()),
        );
        yield* Stream.runForEach(changes, (next) =>
          Effect.sync(() => motion.update(next)),
        ).pipe(Effect.forkScoped);
      }),
    ),
);
