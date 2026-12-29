# Tailnet Explorer

Tailnet Explorer visualizes what devices and Tailscale Services in a tailnet can reach and which policy rules explain that access. It reads inventory and policy through the Tailscale API; it does not join your tailnet, probe connectivity, or apply policy changes.

![Tailnet Explorer showing a synthetic tailnet](docs/screenshot.png)

This is an independent, unofficial reimplementation of Tailscale policy evaluation. It is not affiliated with or endorsed by Tailscale. The graph explains the Explorer's interpretation of a snapshot, not the access Tailscale actually enforces. For example, the Explorer flags conditions such as posture and `via` that it does not evaluate. Verify security decisions against Tailscale's own policy tests and actual connectivity.

## Quickstart: a synthetic tailnet

Install [Bun](https://bun.sh/) (see `package.json` for the pinned version). From the repository root:

```sh
bun install --frozen-lockfile
cp -n .env.example .env.cloudflare
```

In `.env.cloudflare`, set these two values:

```dotenv
EXPLORER_AUTH=none
EXPLORER_DEV_FIXTURE=true
```

Run `bun run dev` and open <http://localhost:4411>. The `dev` script uses Alchemy's local mode with stage `dev`. The synthetic fixture needs no Tailscale or Cloudflare credentials. Keep the development server on loopback: local mode bypasses user authentication. To check the shell and a known graph edge without configuring your own dotenv file, run `bun run smoke:cloudflare`.

## Deploy with live data

Use a dedicated read-only Tailscale OAuth client and protect the Cloudflare Worker with a Cloudflare Access application. Grant access only to users who should see the full graph and policy; there is no per-viewer filtering. Follow the [Cloudflare deployment guide](docs/cloudflare.md) for configuration, required OAuth scopes, and steps for verification and removal. Live deployment gates are not yet verified.

- [Security model and reporting](SECURITY.md)
- [Optional policy previews](docs/previews.md)
- [Migration and rollback](docs/migration.md)
- [Contributing](CONTRIBUTING.md)
- [MIT license](LICENSE)
