import { Schema } from "effect";
import { Route } from "effect/ui";
import { FilterFields } from "./directory/model.ts";

const Text = Schema.optional(Schema.String);

/**
 * The explorer's routes. `/` is the whole app: `device` and `focus` open a
 * device's Focus, the rest are the directory's typed filters
 * (`FilterFields`; a multi-select repeats its key). `/*` is the catch-all `Router.props`
 * requires.
 */
export const AppRoute = Route.union({
  Index: Route.make("/", {
    search: {
      device: Text,
      focus: Text,
      ...FilterFields,
    },
  }),
  NotFound: Route.make("/*"),
});
