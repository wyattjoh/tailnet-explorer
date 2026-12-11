import { inMemoryState } from "alchemy";
import { describe, expect, it } from "bun:test";
import { AlchemyContext } from "alchemy/AlchemyContext";
import { Stage } from "alchemy/Stage";
import { ConfigProvider, Effect, Layer } from "effect";
import { createExplorerStack } from "../src/stack.ts";

const stack = createExplorerStack({
  providers: Layer.empty,
  state: inMemoryState(),
  stackName: "ExampleCloudflare",
  workerLogicalId: "Explorer",
  publicCloudflare: {
    stateWorkerName: "example-state",
    fixtureMain: "tests/fixtures/dev-worker.ts",
  },
  outputs: () => ({}),
});

const oauth = {
  TAILSCALE_OAUTH_CLIENT_ID: "example-id",
  TAILSCALE_OAUTH_CLIENT_SECRET: "example-secret",
};

const access = {
  EXPLORER_AUTH: "access",
  EXPLORER_ACCESS_TEAM_DOMAIN: "team.cloudflareaccess.com",
  EXPLORER_ACCESS_AUD: "example-audience",
};

const compile = (env: Record<string, string>) =>
  Effect.runPromise(
    stack.pipe(
      Effect.scoped,
      // Even a deployed stage named "dev" is not an alchemy dev run.
      Effect.provideService(Stage, "dev"),
      Effect.provideService(AlchemyContext, {
        dotAlchemy: ".alchemy",
        adopt: false,
        dev: false,
      }),
      Effect.provide(ConfigProvider.layer(ConfigProvider.fromUnknown(env))),
    ),
  );

describe("plain Cloudflare stack", () => {
  it("deploys one Worker with Access and the default name", async () => {
    const plan = await compile({ ...oauth, ...access });
    expect(Object.keys(plan.resources)).toEqual(["Explorer"]);
    expect(plan.resources.Explorer?.Props).toMatchObject({
      name: "tailnet-explorer",
      source: { options: { main: "src/worker.ts" } },
      assets: { runWorkerFirst: ["/*"] },
      env: { ...access, EXPLORER_PREVIEWS: "false", TAILSCALE_TAILNET: "-" },
    });
  });

  it("accepts a custom Worker name and optional login restriction", async () => {
    const plan = await compile({
      ...oauth,
      ...access,
      EXPLORER_WORKER_NAME: "my-explorer",
      EXPLORER_ALLOWED_LOGINS: "admin@example.test",
    });
    expect(plan.resources.Explorer?.Props).toMatchObject({
      name: "my-explorer",
      env: { EXPLORER_ALLOWED_LOGINS: "admin@example.test" },
    });
  });

  it.each([{}, { EXPLORER_AUTH: "none" }, { EXPLORER_AUTH: "tailnet-header" }])(
    "refuses live deploy without Access (%p)",
    async (mode) => {
      await expect(
        compile({
          ...oauth,
          ...mode,
          EXPLORER_ALLOWED_LOGINS: "admin@example.test",
        }),
      ).rejects.toThrow("EXPLORER_AUTH must be access");
    },
  );

  it("reports invalid deployment settings together without showing values", async () => {
    const attempt = compile({
      EXPLORER_AUTH: "access",
      EXPLORER_DEV_PORT: "oops",
      EXPLORER_DEV_FIXTURE: "true",
    });
    await expect(attempt).rejects.toThrow(
      /TAILSCALE_OAUTH_CLIENT_ID.*TAILSCALE_OAUTH_CLIENT_SECRET.*EXPLORER_DEV_PORT.*EXPLORER_DEV_FIXTURE.*EXPLORER_ACCESS_TEAM_DOMAIN.*EXPLORER_ACCESS_AUD/,
    );
    await expect(attempt).rejects.not.toThrow("oops");
  });
});
