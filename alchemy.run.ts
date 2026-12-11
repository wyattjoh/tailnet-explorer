import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Alchemy from "alchemy";
import { defaultProviderMode } from "alchemy/ProviderMode";
import { Effect, Layer } from "effect";
import { createExplorerStack } from "./src/stack.ts";

const stateWorkerName = "tailnet-explorer-state";

export default createExplorerStack({
  providers: Cloudflare.providers(),
  state: Layer.unwrap(
    Effect.map(defaultProviderMode, (mode) =>
      mode === "local"
        ? Alchemy.localState()
        : Cloudflare.state({ workerName: stateWorkerName }),
    ),
  ),
  secrets: [Alchemy.Secrets.DotEnv({ path: ".env.cloudflare" })],
  stackName: "TailnetExplorerCloudflare",
  workerLogicalId: "Explorer",
  publicCloudflare: {
    stateWorkerName,
    fixtureMain: "tests/fixtures/dev-worker.ts",
  },
  outputs: () => ({}),
});
