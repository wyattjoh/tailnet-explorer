import { test } from "bun:test";
import { cp, mkdir, mkdtemp } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(import.meta.dir, "..");

test("OAuth and Access requests use workerd Fetch without following redirects", async () => {
  const scratch = join(root, ".scratch");
  await mkdir(scratch, { recursive: true });
  const run = await mkdtemp(join(scratch, "workerd-redirects-"));
  await Bun.build({
    entrypoints: [join(import.meta.dir, "fixtures/workerd-redirects.ts")],
    outdir: run,
    target: "browser",
    throw: true,
  });
  await cp(
    join(import.meta.dir, "fixtures/workerd-redirects.capnp"),
    join(run, "workerd-redirects.capnp"),
  );
  const result = Bun.spawnSync(
    [
      fileURLToPath(import.meta.resolve("workerd/bin/workerd")),
      "test",
      "workerd-redirects.capnp",
      "regression",
    ],
    { cwd: run, timeout: 10_000, env: {} },
  );
  if (!result.success) {
    throw new Error(`${result.stdout}\n${result.stderr}`);
  }
}, 15_000);
