import { createExplorerWorker } from "../../src/worker.ts";
import { device, snapshot } from "./tailnet.ts";

const fixture = snapshot(
  { grants: [{ src: ["tag:client"], dst: ["tag:server"], ip: ["tcp:443"] }] },
  [
    device("smoke-client", { ips: ["100.64.0.1"], tags: ["tag:client"] }),
    device("smoke-server", { ips: ["100.64.0.2"], tags: ["tag:server"] }),
  ],
);

export default createExplorerWorker({
  local: import.meta.env.DEV === true,
  production: false,
  source: { read: async () => fixture },
});
