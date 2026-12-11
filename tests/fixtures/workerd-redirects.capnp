using Workerd = import "/workerd/workerd.capnp";

const config :Workerd.Config = (
  services = [
    (name = "regression", worker = (
      modules = [(name = "workerd-redirects.js", esModule = embed "workerd-redirects.js")],
      # Matches the compatibility date of the pinned Alchemy runtime.
      compatibilityDate = "2026-11-17",
      globalOutbound = "fixture-upstream",
    )),
    (name = "fixture-upstream", worker = (
      modules = [(name = "workerd-redirects.js", esModule = embed "workerd-redirects.js")],
      compatibilityDate = "2026-11-17",
    )),
  ],
);
