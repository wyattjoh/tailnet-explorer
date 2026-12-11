import { Effect, Layer } from "effect";
import { FetchHttpClient } from "effect/http";
import { Router } from "effect/ui";
import { BrowserHost, BrowserRouter } from "effect/ui/html";
import { App } from "./ui/App.ts";
import { adoptPreviewParam } from "./ui/previews/PreviewStorage.ts";
import { delayFrom, layerLoading } from "./ui/loading/index.ts";
import { AppRoute } from "./ui/routes.ts";
import { TailnetGraph } from "./ui/services/TailnetGraph.ts";

const container = document.getElementById("app");

if (container !== null) {
  // `?delay=<ms>` holds the graph in dev, to inspect a loading view.
  const delay = import.meta.env.DEV ? delayFrom(location.search) : 0;
  // Before the Router reads the address: a PR link's `?preview=N` moves to
  // the session.
  const previewsEnabled = import.meta.env.VITE_EXPLORER_PREVIEWS === "true";
  adoptPreviewParam(previewsEnabled);
  const props = Router.props(AppRoute).pipe(
    Effect.map((props) => ({ ...props, previewsEnabled })),
  );
  const Main = BrowserHost.mount(App, props, container).pipe(
    Layer.provide(
      layerLoading(delay).pipe(
        Layer.provide(TailnetGraph.layerHttp(previewsEnabled)),
      ),
    ),
    Layer.provide([
      BrowserRouter.layer({ routes: AppRoute }),
      FetchHttpClient.layer,
    ]),
  );
  Layer.launch(Main).pipe(Effect.runFork);
}
