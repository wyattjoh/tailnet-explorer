import { describe, expect, test } from "bun:test";
import { Layer } from "effect";
import { HttpRouter, HttpServerResponse } from "effect/http";
import {
  CONTENT_SECURITY_POLICY,
  DOCUMENT_CONTENT_SECURITY_POLICY,
  SecureHeaders,
} from "../src/secure-headers.ts";

const headersOf = async (production: boolean) => {
  const page = HttpRouter.add("GET", "/", HttpServerResponse.text("ok"));
  const { handler, dispose } = HttpRouter.toWebHandler(
    page.pipe(Layer.provide(SecureHeaders(production))),
    { disableLogger: true },
  );
  const response = await handler(new Request("http://localhost/"));
  await dispose();
  return response.headers;
};

describe("SecureHeaders", () => {
  test("production adds the Content-Security-Policy", async () => {
    const headers = await headersOf(true);
    expect(headers.get("content-security-policy")).toBe(
      CONTENT_SECURITY_POLICY,
    );
    expect(headers.get("referrer-policy")).toBe("no-referrer");
    expect(headers.get("x-content-type-options")).toBe("nosniff");
  });

  test("the app shell's <meta> policy drops only frame-ancestors", () => {
    expect(DOCUMENT_CONTENT_SECURITY_POLICY).not.toContain("frame-ancestors");
    expect(DOCUMENT_CONTENT_SECURITY_POLICY).toContain("script-src 'self'");
    expect(CONTENT_SECURITY_POLICY).toContain("frame-ancestors 'none'");
  });

  test("development leaves the policy off so Vite's hot reload works", async () => {
    const headers = await headersOf(false);
    expect(headers.get("content-security-policy")).toBeNull();
    expect(headers.get("referrer-policy")).toBe("no-referrer");
  });
});
