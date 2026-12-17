# Contributing

Use the pinned Bun version in [`package.json`](package.json) and install dependencies with `bun install --frozen-lockfile`. The [synthetic quickstart](README.md#quickstart-a-synthetic-tailnet) is enough to develop UI, API, and policy evaluation changes without credentials.

- For bugs, describe what you expected and what happened. Include a minimal synthetic fixture or regression test, not a real policy, export, or screenshot. Follow [SECURITY.md](SECURITY.md) for vulnerabilities.
- For evaluator changes, add tests for the rule or selector behavior and for any unsupported condition the UI should surface. Do not use this project as the source of truth for Tailscale semantics.
- For changes to authentication, Worker routing, or previews, test both authorization and rejection. Use fixtures or mocked upstreams by default. Live validation requires separately authorized scratch resources; it is not part of routine contribution checks.
- Keep changes focused. Update the public configuration and deployment docs when settings or resource requirements change.

## Checks

Before submitting, format changed files with `bun run format` (or pass the changed paths), then run:

```sh
bun run format:check
bun run lint
bun run typecheck
bun run test
bun run build
bun run smoke:cloudflare
```

The smoke test uses the fixture and checks the shell and graph in the local Worker runtime. These checks do not verify a live deployment.

## Releases

Use [Conventional Commits](https://www.conventionalcommits.org/) on `main`. [Release Please](https://github.com/googleapis/release-please) turns them into a release PR that updates `CHANGELOG.md` and the version in `package.json`. Merging that PR tags the version and publishes a GitHub release. The workflow then commits the release's version and SHA to the example in [the preview action's guide](actions/preview/README.md), so do not edit that pin by hand. Before 1.0, features and breaking changes bump the minor version and fixes bump the patch version.
