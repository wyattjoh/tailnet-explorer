import { inMemoryState } from "alchemy";
import { AlchemyContext } from "alchemy/AlchemyContext";
import { Stage } from "alchemy/Stage";
import { describe, expect, it } from "bun:test";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { createExplorerStack, validateAuthConfig } from "../src/stack.ts";

const config = (
  overrides: Partial<Parameters<typeof validateAuthConfig>[0]> = {},
) => ({
  authMode: "access",
  allowedLogins: "",
  accessTeamDomain: "team.cloudflareaccess.com",
  accessAud: "audience",
  ...overrides,
});

const validate = (
  overrides: Parameters<typeof config>[0],
  stage = "prod",
  dev = false,
) =>
  Effect.runSync(
    validateAuthConfig(config(overrides)).pipe(
      Effect.provideService(Stage, stage),
      Effect.provideService(AlchemyContext, {
        dotAlchemy: ".alchemy",
        dev,
        adopt: false,
      }),
      Effect.provide(
        ConfigProvider.layer(
          ConfigProvider.fromUnknown({ ALCHEMY_DEV: "true" }),
        ),
      ),
    ),
  );

const compile = (
  env: Record<string, string>,
  previewsStage?: string,
  stage = "prod",
) =>
  Effect.runPromise(
    createExplorerStack({
      providers: Layer.empty,
      state: inMemoryState(),
      stackName: "ExampleExplorer",
      workerLogicalId: "Explorer",
      authMode: "tailnet-header",
      allowedLogins: ["reviewer@example.test"],
      workerExtras: { tags: ["example-deployment"] },
      ...(previewsStage === undefined ? {} : { previewsStage }),
      outputs: () => ({}),
    }).pipe(
      Effect.scoped,
      Effect.provideService(Stage, stage),
      Effect.provide(ConfigProvider.layer(ConfigProvider.fromUnknown(env))),
    ),
  );

const oauth = {
  TAILSCALE_OAUTH_CLIENT_ID: "fixture-id",
  TAILSCALE_OAUTH_CLIENT_SECRET: "fixture-secret",
};

describe("Explorer stack preview resources", () => {
  it.each([{}, { EXPLORER_PREVIEWS: "false" }])(
    "does not declare KV with %p",
    async (settings) => {
      const stack = await compile({
        ...oauth,
        EXPLORER_PREVIEW_TOKEN: "fixture-token",
        ...settings,
      });
      expect(Object.keys(stack.resources)).toEqual(["Explorer"]);
      expect(stack.resources.Explorer?.Props).toMatchObject({
        tags: ["example-deployment"],
        source: { options: { main: "src/worker.ts" } },
        assets: { runWorkerFirst: ["/*"] },
        env: {
          EXPLORER_AUTH: "tailnet-header",
          EXPLORER_PREVIEWS: "false",
          VITE_EXPLORER_PREVIEWS: "false",
        },
      });
      expect(stack.resources.Explorer?.Props.env).not.toHaveProperty(
        "PREVIEWS",
      );
      expect(stack.resources.Explorer?.Props.env).not.toHaveProperty(
        "EXPLORER_PREVIEW_TOKEN",
      );
    },
  );

  it.each([
    [{ EXPLORER_PREVIEWS: "true" }, undefined],
    [{ EXPLORER_PREVIEWS: "false" }, "prod"],
  ] as const)(
    "reuses the existing KV identity when enabled with %p and override %p",
    async (settings, pinnedStage) => {
      const stack = await compile({ ...oauth, ...settings }, pinnedStage);
      expect(Object.keys(stack.resources).sort()).toEqual([
        "Explorer",
        "Previews",
      ]);
      expect(stack.resources.Previews?.Props).toMatchObject({
        title: "tailnet-explorer-previews",
      });
      expect(stack.resources.Explorer?.Props).toMatchObject({
        env: {
          EXPLORER_PREVIEWS: "true",
          VITE_EXPLORER_PREVIEWS: "true",
          PREVIEWS: stack.resources.Previews,
        },
      });
    },
  );

  it("a production pin leaves other stages disabled by default", async () => {
    const stack = await compile(oauth, "prod", "dev");
    expect(Object.keys(stack.resources)).toEqual(["Explorer"]);
  });

  it("lists all invalid deployment env keys together", async () => {
    const attempt = compile({
      EXPLORER_PREVIEWS: "maybe",
      EXPLORER_DEV_PORT: "oops",
    });
    await expect(attempt).rejects.toThrow(
      /TAILSCALE_OAUTH_CLIENT_ID.*TAILSCALE_OAUTH_CLIENT_SECRET.*EXPLORER_PREVIEWS.*EXPLORER_DEV_PORT/,
    );
  });
});

describe("Explorer stack authentication configuration", () => {
  it.each([undefined, "none"])(
    "rejects auth mode %p for live stage dev even when ALCHEMY_DEV is set",
    (authMode) => {
      expect(() => validate({ authMode }, "dev")).toThrow(
        "EXPLORER_AUTH must be one of: access, tailnet-header",
      );
    },
  );

  it("does not assume missing Alchemy context or stage means local", () => {
    expect(() =>
      Effect.runSync(validateAuthConfig(config({ authMode: undefined }))),
    ).toThrow("EXPLORER_AUTH must be one of: access, tailnet-header");
  });

  it("rejects a tailnet allowlist containing only separators and whitespace", () => {
    expect(() =>
      validate({ authMode: "tailnet-header", allowedLogins: " , , " }),
    ).toThrow("EXPLORER_ALLOWED_LOGINS");
  });

  it.each(["", "team.example.com", "https://team.cloudflareaccess.com"])(
    "rejects invalid Access team domain %p even with an audience",
    (accessTeamDomain) => {
      expect(() => validate({ accessTeamDomain })).toThrow(
        "EXPLORER_ACCESS_TEAM_DOMAIN",
      );
    },
  );

  it("requires an Access audience", () => {
    expect(() => validate({ accessAud: " " })).toThrow("EXPLORER_ACCESS_AUD");
  });

  it("normalizes Access fields before binding them", () => {
    expect(
      validate({
        accessTeamDomain: "  Team.CloudflareAccess.COM ",
        accessAud: " audience ",
      }),
    ).toMatchObject({
      teamDomain: "team.cloudflareaccess.com",
      audience: "audience",
    });
  });

  it.each([undefined, "none"])(
    "allows auth mode %p in a local run regardless of stage",
    (authMode) => {
      expect(validate({ authMode }, "prod", true)).toMatchObject({
        local: true,
        mode: "none",
      });
    },
  );
});
