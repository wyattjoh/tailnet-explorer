import { Effect, Layer, Option } from "effect";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";
import {
  Previews,
  PreviewStoreError,
  type PreviewSettings,
} from "./preview-store.ts";
import {
  bearerMatches,
  checkUpload,
  MAX_POLICY_BYTES,
  previewNumber,
  previewUrl,
} from "./previews.ts";

const HEADERS = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};

const answer = (body: unknown, status: number) =>
  HttpServerResponse.jsonUnsafe(body, { status, headers: HEADERS });

/** Room for the JSON around a largest policy (title, url, escapes). */
const MAX_BODY_BYTES = MAX_POLICY_BYTES * 2;

const tooLarge = () => answer({ error: "The request body is too large." }, 413);

/**
 * Where previews are shown: the Worker's own URL (`EXPLORER_SELF_URL`,
 * bound by `alchemy.run.ts`), or the request's origin only when it is
 * unbound, as in tests.
 */
const originOf = (
  settings: PreviewSettings,
  request: HttpServerRequest.HttpServerRequest,
) =>
  settings.url.length > 0
    ? settings.url.replace(/\/+$/, "")
    : Option.match(HttpServerRequest.toURL(request), {
        onNone: () => "",
        onSome: (url) => url.origin,
      });

const failure = (cause: unknown) =>
  cause instanceof PreviewStoreError
    ? answer({ error: cause.message }, cause.status)
    : answer({ error: "The preview store failed." }, 502);

/**
 * Runs `handle` only for a request bearing the CI token: 503 when none is
 * configured, 401 otherwise. The token is never echoed.
 */
const authorized = <R>(
  previews: typeof Previews.Service,
  handle: (
    settings: PreviewSettings,
    request: HttpServerRequest.HttpServerRequest,
  ) => Effect.Effect<HttpServerResponse.HttpServerResponse, never, R>,
) =>
  Effect.gen(function* () {
    const settings = yield* previews.settings;
    const request = yield* HttpServerRequest.HttpServerRequest;
    if (settings.token.length === 0)
      return answer({ error: "Preview uploads are not configured." }, 503);
    if (
      !bearerMatches(request.headers["authorization"] ?? null, settings.token)
    )
      return answer({ error: "A valid preview token is required." }, 401);
    return yield* handle(settings, request);
  });

const put = (previews: typeof Previews.Service) =>
  authorized(previews, (settings, request) =>
    Effect.gen(function* () {
      // A declared length over the cap is refused unread; an undeclared or
      // understated one is measured once read.
      const length = Number(request.headers["content-length"] ?? "0");
      if (!Number.isFinite(length) || length > MAX_BODY_BYTES)
        return tooLarge();
      const { number } = yield* HttpRouter.params;
      const body = yield* request.text.pipe(Effect.orElseSucceed(() => ""));
      if (new TextEncoder().encode(body).byteLength > MAX_BODY_BYTES)
        return tooLarge();
      const check = checkUpload(number, body, new Date());
      if (!check.ok) return answer({ error: check.error }, 400);
      const origin = originOf(settings, request);
      return yield* Effect.tryPromise(() =>
        settings.store.put(check.record),
      ).pipe(
        Effect.map(() =>
          answer({ url: previewUrl(origin, check.record.number) }, 200),
        ),
        Effect.catch((error) => Effect.succeed(failure(error.cause))),
      );
    }),
  );

const remove = (previews: typeof Previews.Service) =>
  authorized(previews, (settings) =>
    Effect.gen(function* () {
      const number = previewNumber((yield* HttpRouter.params).number);
      if (number === undefined)
        return answer(
          { error: "The PR number must be a positive integer." },
          400,
        );
      return yield* Effect.tryPromise(() => settings.store.remove(number)).pipe(
        Effect.map(() =>
          HttpServerResponse.empty({ status: 204, headers: HEADERS }),
        ),
        Effect.catch((error) => Effect.succeed(failure(error.cause))),
      );
    }),
  );

/**
 * CI's preview uploads, authenticated by the bearer token
 * `EXPLORER_PREVIEW_TOKEN` instead of a tailnet login (the Worker lets only
 * these two through without one, `isPreviewWrite`): `PUT
 * /api/previews/:number` stores a PR's policy and answers `{ url }`, the
 * preview's page on the Worker's own URL; `DELETE /api/previews/:number` removes it, 204 whether or
 * not it was there. `Previews` is taken when the Layer is built.
 */
export const PreviewRoute = Layer.unwrap(
  Effect.gen(function* () {
    const previews = yield* Previews;
    return Layer.mergeAll(
      HttpRouter.add("PUT", "/api/previews/:number", put(previews)),
      HttpRouter.add("DELETE", "/api/previews/:number", remove(previews)),
    );
  }),
);
