# Agent instructions

- Use the pinned Bun version and `bun install --frozen-lockfile`. Use synthetic fixtures or mocks for development, tests, screenshots, and reproduction steps. Keep real tailnet data, credentials, and deployment metadata out of the repository and public output.
- Run the checks in [CONTRIBUTING.md](CONTRIBUTING.md#checks) for changes. Use `bun run dev` for local mode; a live stage named `dev` is not local.
- **Deployment or config:** Read [docs/cloudflare.md](docs/cloudflare.md) before touching the entry, env settings, OAuth scopes, or state. Obtain explicit authorization before any live command, including an Alchemy plan that can bootstrap remote state. Keep Tailscale credentials read-only.
- **Auth or routing:** Read [SECURITY.md](SECURITY.md#threat-model). Keep the stock entry Access-only live and cover rejection as well as happy paths.
- **Previews or PR automation:** Read [docs/previews.md](docs/previews.md) and [the action's usage guide](actions/preview/README.md). Keep untrusted PR code out of credentialed jobs.
- **Releases:** Release Please owns `CHANGELOG.md`, the `package.json` version, and the action pin in `actions/preview/README.md`; do not edit them by hand. See [CONTRIBUTING.md](CONTRIBUTING.md#releases).
- **Evaluator:** Add synthetic regressions for changed semantics; flag unsupported conditions rather than implying authoritative Tailscale access.

## Layout

- `alchemy.run.ts` selects the standalone Cloudflare provider and state; `src/stack.ts` defines resources and bindings.
- `src/worker.ts` gates requests and serves assets or the API. `src/access.ts` verifies identities; `src/tailscale-api-source.ts` builds live snapshots.
- `src/policy.ts`, `src/grants.ts`, and `src/graph.ts` decode policy, evaluate rules, and assemble graph data. `src/ui/` is the Effect UI client.
- `actions/preview/` is the optional composite action. `tests/` includes synthetic fixtures and HTTP-boundary tests.
