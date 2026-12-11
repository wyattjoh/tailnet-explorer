import { Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Head, Router, UiSchema } from "effect/ui";
import { Html, HtmlHead } from "effect/ui/html";
import { Page } from "./components/index.ts";
import { Directory } from "./directory/Directory.ts";
import { carriesFilters, CLEARED_FILTERS } from "./directory/model.ts";
import { isPrView } from "./directory/overview.ts";
import { Focus } from "./focus/Focus.ts";
import { changesMode, graphArgs } from "./previews/model.ts";
import { PreviewBanner } from "./previews/PreviewBanner.ts";
import {
  PreviewSession,
  SavePreview,
  savedSession,
} from "./previews/PreviewStorage.ts";
import { GetGraph } from "./queries/GetGraph.ts";
import { GetPreviews } from "./queries/GetPreviews.ts";
import { AppRoute } from "./routes.ts";

const AppMessage = UiSchema.TaggedEnum({
  ChangedRoute: { route: AppRoute },
  // The session's preview: the banner's Live | Changes toggle and its close
  // button.
  SelectedMode: { value: Schema.Literals(["live", "changes"]) },
  DismissedPreview: {},
});

/** The Index route, or none on the catch-all. */
const indexOf = (route: typeof AppRoute.Type) =>
  AppRoute.match(route, {
    Index: (index) => index,
    NotFound: () => undefined,
  });

/** The session's preview saved (null forgets it), as a Command. */
const savePreview = (session: PreviewSession | null) =>
  SavePreview.make({ session }).pipe(Command.asNoop);

/**
 * The root: follows the route and picks the page. A device in the search
 * opens its Focus; otherwise the directory is the home view. The session's
 * PR preview (`PreviewSession`, kept in `sessionStorage`, never in links)
 * puts `PreviewBanner` over the page until its close button ends it. The graph is read by the
 * pages, and its service is left to the entry module, which fetches
 * `/api/graph`.
 */
export const AppNoDeps = Html.component({
  name: "App",
  props: Schema.Struct({ route: AppRoute, previewsEnabled: Schema.Boolean }),
  model: Schema.Struct({
    route: AppRoute,
    preview: Schema.NullOr(PreviewSession),
  }),
  message: AppMessage,
  // The preview lives in the session, not the history entry: a reload, Back
  // or Forward reads it again rather than bringing back an old one.
  restore: false,
  queries: {
    previews: { query: GetPreviews, args: () => ({}) },
    // The side on show and the live graph stay read here, so a Live | Changes
    // flip finds both already there (the pages' entries).
    graph: {
      query: GetGraph,
      args: ($) => graphArgs($.model.preview),
    },
    live: { query: GetGraph, args: () => ({}) },
  },
}).make({
  // Browser only: the session's preview, there from the first frame.
  init: ($) => ({
    route: $.props.route,
    preview: $.props.previewsEnabled ? savedSession() : null,
  }),
  update: {
    // The directory and Focus keep their own filters: a move from one to the
    // other (a link, Escape, Back or Forward) arrives with none.
    ChangedRoute: ($, { route }) => {
      const previous = indexOf($.model.route);
      const next = indexOf(route);
      if (
        previous === undefined ||
        next === undefined ||
        !carriesFilters(previous.search, next.search)
      )
        return $.evolve({ route });
      const cleared = {
        ...next,
        search: { ...next.search, ...CLEARED_FILTERS },
      };
      return $.evolve({ route: cleared }).run(
        Router.patchSearch(AppRoute, next, CLEARED_FILTERS, {
          history: "replace",
        }).pipe(Command.asNoop),
      );
    },
    SelectedMode: ($, { value }) => {
      if ($.model.preview === null) return $.evolve({});
      const preview = { ...$.model.preview, mode: value };
      return $.evolve({ preview }).run(savePreview(preview));
    },
    // Closing the preview also leaves a PR rail view, which would list nothing.
    DismissedPreview: ($) => {
      const step = $.evolve({ preview: null }).run(savePreview(null));
      const index = indexOf($.model.route);
      if (index === undefined || !isPrView(index.search.view ?? ""))
        return step;
      const patch = { view: undefined, rule: undefined };
      return step.run(
        Router.patchSearch(AppRoute, index, patch, { history: "replace" }).pipe(
          Command.asNoop,
        ),
      );
    },
  },
  subscriptions: ({ model }) => [
    Router.subscription(AppRoute, model.route, (route) =>
      AppMessage.ChangedRoute({ route }),
    ),
  ],
  head: () => [
    Head.title("Tailnet grants"),
    HtmlHead.lang("en"),
    HtmlHead.meta({ name: "color-scheme", content: "light dark" }),
  ],
  view: (h, model) =>
    AppRoute.match(model.route, {
      Index: (route) => {
        const session = model.preview;
        const previews = AsyncResult.match(h.queries.previews, {
          onInitial: () => [],
          onFailure: () => [],
          onSuccess: ({ value }) => value,
        });
        return (
          h.div
            .class("app-frame")
            // Changes mode's line colours key off this (previews.css).
            .attr(
              "data-preview-mode",
              changesMode(session) ? "changes" : undefined,
            )
            .children(
              session === null
                ? null
                : PreviewBanner(h, {
                    session,
                    preview: previews.find(
                      (preview) => preview.number === session.number,
                    ),
                    onMode: (value) =>
                      AppMessage.SelectedMode({
                        value: value === "live" ? "live" : "changes",
                      }),
                    onDismiss: () => AppMessage.DismissedPreview(),
                  }),
              route.search.device !== undefined ||
                route.search.focus !== undefined
                ? Focus(h, {
                    key: "focus",
                    props: { route, preview: session },
                  })
                : Directory(h, {
                    key: "directory",
                    props: { route, preview: session },
                  }),
            )
        );
      },
      NotFound: () => Page(h, { title: "Not found", children: [] }),
    }),
});

export const App = AppNoDeps.pipe(
  Component.provide(SavePreview.layer),
  Component.provide(GetPreviews.layer),
  Component.provide(GetGraph.layer),
);
