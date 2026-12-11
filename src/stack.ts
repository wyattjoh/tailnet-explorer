import * as Alchemy from "alchemy";
import { defaultProviderMode } from "alchemy/ProviderMode";
import type { StackSecrets } from "alchemy/Stack";
import { Stage } from "alchemy/Stage";
import * as Cloudflare from "@alchemy.run/cloudflare";
import type {
  Worker,
  WorkerProps,
} from "@alchemy.run/cloudflare/Workers/Worker";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Result from "effect/Result";

import {
  allowedLogins as parseAllowedLogins,
  normalizeAccessTeamDomain,
} from "./auth-config.ts";
import { decodeWorkerEnv, WorkerEnv as DataEnv } from "./worker-env.ts";

/**
 * Infrastructure, identity, and authentication supplied by a stack caller.
 */
export interface ExplorerStackOptions {
  providers: unknown;
  state: unknown;
  secrets?: StackSecrets;
  stackName: string;
  workerLogicalId: string;
  workerName?: { stage: string; name: string };
  /** Deployment metadata from the caller, separate from entry, routing and auth. */
  workerExtras?: Pick<
    WorkerProps,
    "tags" | "observability" | "placement" | "limits"
  >;
  authMode?: string;
  allowedLogins?: readonly string[];
  accessTeamDomain?: string;
  accessAud?: string;
  /** Stage where previews are always enabled, regardless of EXPLORER_PREVIEWS. */
  previewsStage?: string;
  /** Read the public Cloudflare settings; do not trust proxy identity headers. */
  publicCloudflare?: { stateWorkerName: string; fixtureMain: string };
}

const readSetting = (key: string) =>
  Effect.gen(function* () {
    const provider = yield* ConfigProvider.ConfigProvider;
    const node = yield* provider.load([key]).pipe(Effect.orDie);
    return node === undefined
      ? undefined
      : node._tag === "Value"
        ? node.value
        : null;
  });

const readWorkerConfig = (previewsPinned: boolean, fixture: boolean) =>
  Effect.gen(function* () {
    const flag = previewsPinned
      ? "true"
      : yield* readSetting("EXPLORER_PREVIEWS");
    const fields = Object.keys(DataEnv.fields).filter(
      (key) =>
        key !== "EXPLORER_PREVIEWS" &&
        (key !== "EXPLORER_PREVIEW_TOKEN" || flag === "true"),
    );
    const values = yield* Effect.forEach(fields, (key) =>
      Effect.map(
        fixture && key.startsWith("TAILSCALE_OAUTH_")
          ? Effect.succeed("fixture")
          : readSetting(key),
        (value) => [key, value] as const,
      ),
    );
    return decodeWorkerEnv(
      Object.fromEntries(
        [...values, ["EXPLORER_PREVIEWS", flag] as const].filter(
          ([, value]) => value !== undefined,
        ),
      ),
    );
  });

/**
 * Validate the caller's auth config in Alchemy's effective provider mode
 * and return the normalized binding values and whether the run is local.
 */
export const validateAuthConfig = (
  config: {
    authMode: string | undefined;
    allowedLogins: string;
    accessTeamDomain: string | undefined;
    accessAud: string | undefined;
    accessOnly?: boolean;
  },
  invalidEnvKeys: readonly string[] = [],
) =>
  Effect.gen(function* () {
    // This is the mode that Alchemy's providers and state layers use.
    // A stage called `dev` and an absent context both remain live by default.
    const local = (yield* defaultProviderMode) === "local";
    const mode = config.authMode;
    const issues: string[] = [];
    if (invalidEnvKeys.length > 0)
      issues.push(`Missing or invalid settings: ${invalidEnvKeys.join(", ")}.`);
    if (
      mode !== "access" &&
      (config.accessOnly || mode !== "tailnet-header") &&
      !(local && (mode === undefined || mode === "none"))
    ) {
      issues.push(
        config.accessOnly
          ? "EXPLORER_AUTH must be access for a live Cloudflare Worker (none is local only); this entry does not trust Tailscale-User-Login."
          : "EXPLORER_AUTH must be one of: access, tailnet-header, none (local only).",
      );
    }
    const teamDomain = normalizeAccessTeamDomain(config.accessTeamDomain);
    const audience = config.accessAud?.trim();
    if (
      !local &&
      !config.accessOnly &&
      mode === "tailnet-header" &&
      !parseAllowedLogins(config.allowedLogins).size
    ) {
      issues.push(
        "EXPLORER_ALLOWED_LOGINS is required for tailnet-header auth.",
      );
    }
    if (!local && mode === "access") {
      if (!teamDomain)
        issues.push(
          "EXPLORER_ACCESS_TEAM_DOMAIN (team.cloudflareaccess.com) is required for access auth.",
        );
      if (!audience)
        issues.push("EXPLORER_ACCESS_AUD is required for access auth.");
    }
    if (issues.length > 0) throw new Error(issues.join(" "));
    return {
      local,
      mode: mode ?? "none",
      teamDomain: teamDomain ?? "",
      audience: audience ?? "",
    };
  });

const readPublicConfig = (stateWorkerName: string) =>
  Effect.gen(function* () {
    const local = (yield* defaultProviderMode) === "local";
    const nameSetting = yield* readSetting("EXPLORER_WORKER_NAME");
    const name = nameSetting ?? "tailnet-explorer";
    const fixture = yield* readSetting("EXPLORER_DEV_FIXTURE");
    const logins = yield* readSetting("EXPLORER_ALLOWED_LOGINS");
    const issues: string[] = [];
    if (
      nameSetting === null ||
      !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(name) ||
      name === stateWorkerName
    )
      issues.push("EXPLORER_WORKER_NAME");
    if (
      fixture !== undefined &&
      fixture !== "false" &&
      !(local && fixture === "true")
    )
      issues.push("EXPLORER_DEV_FIXTURE");
    if (logins === null) issues.push("EXPLORER_ALLOWED_LOGINS");
    return {
      workerName: name,
      fixture: local && fixture === "true",
      allowedLogins: logins ?? "",
      authMode: (yield* readSetting("EXPLORER_AUTH")) ?? undefined,
      accessTeamDomain:
        (yield* readSetting("EXPLORER_ACCESS_TEAM_DOMAIN")) ?? undefined,
      accessAud: (yield* readSetting("EXPLORER_ACCESS_AUD")) ?? undefined,
      issues,
    };
  });

/**
 * Define the Explorer resources using caller-provided infrastructure and
 * return an Alchemy stack with the Worker URL and caller-mapped outputs.
 */
export const createExplorerStack = <Outputs extends object>({
  providers,
  state,
  secrets,
  stackName,
  workerLogicalId,
  workerName,
  workerExtras,
  authMode,
  allowedLogins = [],
  accessTeamDomain,
  accessAud,
  previewsStage,
  publicCloudflare,
  outputs,
}: ExplorerStackOptions & { outputs: (worker: Worker) => Outputs }) => {
  const previews = Cloudflare.KV.Namespace("Previews", {
    title: "tailnet-explorer-previews",
  });
  const explorer = Cloudflare.Website.EffectUI(
    workerLogicalId,
    Effect.gen(function* () {
      const stage = yield* Effect.serviceOption(Stage);
      const publicSettings = publicCloudflare
        ? yield* readPublicConfig(publicCloudflare.stateWorkerName)
        : undefined;
      const auth = publicSettings ?? {
        authMode,
        allowedLogins: allowedLogins.join(","),
        accessTeamDomain,
        accessAud,
      };
      const settings = yield* readWorkerConfig(
        previewsStage !== undefined && Option.contains(stage, previewsStage),
        publicSettings?.fixture ?? false,
      );
      const { local, mode, teamDomain, audience } = yield* validateAuthConfig(
        { ...auth, accessOnly: publicSettings !== undefined },
        [
          ...(Result.isFailure(settings) ? settings.failure : []),
          ...(publicSettings?.issues ?? []),
        ],
      );
      const config = Result.getOrThrow(settings);
      const enabled = config.EXPLORER_PREVIEWS === "true";
      const previewBinding = enabled ? yield* previews : undefined;
      const token = config.EXPLORER_PREVIEW_TOKEN;
      return {
        ...workerExtras,
        ...(publicSettings
          ? { name: publicSettings.workerName }
          : workerName && Option.contains(stage, workerName.stage)
            ? { name: workerName.name }
            : {}),
        dev: {
          host: "127.0.0.1",
          port: config.EXPLORER_DEV_PORT ?? 4411,
          strictPort: true,
        },
        main:
          publicSettings?.fixture && publicCloudflare
            ? publicCloudflare.fixtureMain
            : "src/worker.ts",
        assets: { runWorkerFirst: local ? ["/api/*"] : ["/*"] },
        env: {
          ...(publicSettings?.fixture
            ? {}
            : {
                TAILSCALE_OAUTH_CLIENT_ID: config.TAILSCALE_OAUTH_CLIENT_ID,
                TAILSCALE_OAUTH_CLIENT_SECRET: Redacted.make(
                  config.TAILSCALE_OAUTH_CLIENT_SECRET,
                ),
              }),
          TAILSCALE_TAILNET: config.TAILSCALE_TAILNET,
          EXPLORER_SELF_DEVICE: config.EXPLORER_SELF_DEVICE,
          EXPLORER_AUTH: mode,
          EXPLORER_ALLOWED_LOGINS: auth.allowedLogins,
          EXPLORER_ACCESS_TEAM_DOMAIN: teamDomain,
          EXPLORER_ACCESS_AUD: audience,
          EXPLORER_PREVIEWS: String(enabled),
          VITE_EXPLORER_PREVIEWS: String(enabled),
          ...(previewBinding === undefined
            ? {}
            : {
                PREVIEWS: previewBinding,
                EXPLORER_SELF_URL: Cloudflare.Worker.URL,
                ...(token
                  ? { EXPLORER_PREVIEW_TOKEN: Redacted.make(token) }
                  : {}),
              }),
        },
      };
    }),
  );

  return Alchemy.Stack(
    stackName,
    // Alchemy's provider service type is chosen by the caller's Layer; this
    // generic factory's Worker effect cannot express that provider union.
    { providers, ...(secrets ? { secrets } : {}), state } as never,
    Effect.gen(function* () {
      const worker = yield* explorer;
      return {
        url: worker.url,
        ...outputs(worker),
      };
    }),
  );
};

/**
 * Native runtime bindings supplied to the Explorer Worker.
 */
export type WorkerEnv = {
  TAILSCALE_OAUTH_CLIENT_ID: string;
  TAILSCALE_OAUTH_CLIENT_SECRET: string;
  TAILSCALE_TAILNET: string;
  EXPLORER_SELF_DEVICE: string;
  EXPLORER_AUTH: string;
  EXPLORER_ALLOWED_LOGINS: string;
  EXPLORER_ACCESS_TEAM_DOMAIN: string;
  EXPLORER_ACCESS_AUD: string;
  EXPLORER_PREVIEWS: "true" | "false";
  VITE_EXPLORER_PREVIEWS: "true" | "false";
  PREVIEWS?: KVNamespace;
  EXPLORER_SELF_URL?: string;
  EXPLORER_PREVIEW_TOKEN?: string;
};
