import { defineConfig } from "vite";
import { DOCUMENT_CONTENT_SECURITY_POLICY } from "./src/secure-headers.ts";

/**
 * The browser build: the app shell and its bundle in `dist/client`, served
 * as static assets. Alchemy bundles the Worker (`src/worker.ts`, the
 * `main` in `alchemy.run.ts`) itself. A build gives the shell the
 * Content-Security-Policy as a `<meta>` tag; dev leaves it off, since Vite
 * injects inline scripts and opens a websocket.
 */
export default defineConfig({
  build: { outDir: "dist/client" },
  plugins: [
    {
      name: "document-content-security-policy",
      apply: "build",
      transformIndexHtml: () => [
        {
          tag: "meta",
          attrs: {
            "http-equiv": "Content-Security-Policy",
            content: DOCUMENT_CONTENT_SECURITY_POLICY,
          },
          injectTo: "head-prepend",
        },
      ],
    },
  ],
});
