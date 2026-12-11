import { strict as assert } from "node:assert";
import { cp, mkdir, mkdtemp, symlink } from "node:fs/promises";
import { join, resolve } from "node:path";
import { Schema } from "effect";
import { GraphData } from "../src/ui/graph-schema.ts";

const explorer = resolve(import.meta.dir, "..");
const scratch = join(explorer, ".scratch");
await mkdir(scratch, { recursive: true });
const run = await mkdtemp(join(scratch, "explorer-smoke-"));
const cwd = join(run, "app");
await mkdir(cwd);
// Use a throwaway project so neither Alchemy's dotenv loader nor Vite sees a live .env file.
await Promise.all([
  ...[
    "alchemy.run.ts",
    "index.html",
    "package.json",
    "vite.config.ts",
    "tsconfig.json",
    "src",
    "public",
    "tests/fixtures",
  ].map((path) =>
    cp(join(explorer, path), join(cwd, path), { recursive: true }),
  ),
  symlink(join(explorer, "node_modules"), join(cwd, "node_modules"), "dir"),
]);

const listener = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch: () => new Response(),
});
const port = listener.port;
await listener.stop(true);
const url = `http://127.0.0.1:${port}`;
await Bun.write(
  join(cwd, ".env.cloudflare"),
  `EXPLORER_AUTH=none\nEXPLORER_DEV_FIXTURE=true\nEXPLORER_DEV_PORT=${port}\n`,
);
const server = Bun.spawn(
  [
    process.execPath,
    "--no-env-file",
    "node_modules/alchemy/bin/cli.js",
    "dev",
    "--stage",
    "smoke",
  ],
  {
    cwd,
    detached: true,
    env: {
      PATH: process.env.PATH,
      HOME: run,
      ALCHEMY_HOME: join(run, "home"),
      ALCHEMY_DIR: join(run, "state"),
      CI: "true",
    },
    stdout: "inherit",
    stderr: "inherit",
  },
);

let stopped = true;
try {
  let shell: Response | undefined;
  let last: unknown;
  const deadline = performance.now() + 45_000;
  while (performance.now() < deadline && server.exitCode === null) {
    try {
      shell = await fetch(url, { signal: AbortSignal.timeout(1_000) });
      break;
    } catch (error) {
      last = error;
      await Bun.sleep(150);
    }
  }
  assert(
    shell,
    `alchemy dev did not serve ${url} (exit ${server.exitCode}, last error: ${String(last)})`,
  );
  assert.equal(shell.status, 200);
  assert.match(shell.headers.get("content-type") ?? "", /text\/html/);
  assert.match(await shell.text(), /<div id="app"><\/div>/);

  const response = await fetch(`${url}/api/graph`, {
    signal: AbortSignal.timeout(5_000),
  });
  assert.equal(response.status, 200, await response.clone().text());
  const graph = Schema.decodeUnknownSync(GraphData)(await response.json());
  assert.equal(graph.tailnet, "example.test");
  assert(graph.nodes.some(({ id }) => id === "smoke-client"));
  assert(graph.nodes.some(({ id }) => id === "smoke-server"));
  assert(
    graph.edges.some(
      ({ from, to }) => from === "smoke-client" && to === "smoke-server",
    ),
  );
} finally {
  if (server.exitCode === null) {
    // Signal the entire isolated dev session, including the exec child.
    process.kill(-server.pid, "SIGINT");
    stopped = await Promise.race([
      server.exited.then(() => true),
      Bun.sleep(5_000).then(() => false),
    ]);
    if (!stopped) process.kill(-server.pid, "SIGKILL");
  }
}
assert(stopped, "alchemy dev did not exit within 5 seconds after SIGINT");
console.log(
  "Cloudflare smoke passed: app shell, synthetic tailnet graph and expected edge.",
);
