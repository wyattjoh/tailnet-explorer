import type { Html } from "effect/ui/html";
import { ToastProvider, ToasterRelay } from "effect/ui/kit";

/**
 * The toasts: the kit's `ToastProvider` with its viewport, and a
 * `ToasterRelay` that passes the `Toaster` service's posts to it. Render it
 * once, last in the page; the component that owns it provides `Toaster.layer`.
 * A toast is one line of text that closes on its own.
 */
export const Toasts = <M>(h: Html.H<M>) =>
  ToastProvider(h, {
    key: "toasts",
    props: { timeout: 2500, limit: 1 },
    view: (toasts) =>
      h.div.class("toast-host").children(
        ToasterRelay(h, {}),
        toasts.viewport(h.div.class("toasts")).children(
          toasts.toasts.map((toast) =>
            toasts.root({ element: h.div.class("toast"), toast }).children(
              toasts
                .content({ element: h.div.class("toast-content"), toast })
                .children(
                  toasts
                    .title({
                      element: h.span.class("toast-title"),
                      toast,
                    })
                    .children(toast.title),
                ),
            ),
          ),
        ),
      ),
  });
