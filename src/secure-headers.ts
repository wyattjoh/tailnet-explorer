import { Effect } from "effect";
import { HttpRouter, HttpServerResponse } from "effect/http";

/**
 * The page loads its data with `fetch` from this Worker and nothing else: its
 * own script and styles, inline style attributes, no external requests, no
 * framing. Left off in development, where Vite injects inline scripts and
 * opens a websocket for hot reload.
 */
export const CONTENT_SECURITY_POLICY = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self'",
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join("; ");

/**
 * The policy the app shell carries as a `<meta>` tag, since static assets
 * serve it without the Worker: `frame-ancestors` is left out, as a `<meta>`
 * policy cannot set it.
 */
export const DOCUMENT_CONTENT_SECURITY_POLICY = CONTENT_SECURITY_POLICY.split(
  "; ",
)
  .filter((directive) => !directive.startsWith("frame-ancestors"))
  .join("; ");

/**
 * Every response: no referrer, no content sniffing, and, when `production`,
 * the Content-Security-Policy.
 */
export const SecureHeaders = (production: boolean) =>
  HttpRouter.middleware(
    Effect.succeed((httpApp) =>
      Effect.map(httpApp, (response) =>
        HttpServerResponse.setHeaders(response, {
          "Referrer-Policy": "no-referrer",
          "X-Content-Type-Options": "nosniff",
          ...(production
            ? { "Content-Security-Policy": CONTENT_SECURITY_POLICY }
            : {}),
        }),
      ),
    ),
    { global: true },
  );
