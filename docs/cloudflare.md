# Deploy on Cloudflare Workers

Use [the synthetic quickstart](../README.md#quickstart-a-synthetic-tailnet) before connecting real infrastructure. This guide uses the stock `alchemy.run.ts` entry and a Cloudflare Access self-hosted application. Use an authorized scratch Cloudflare account or isolated deployment and an authorized scratch tailnet to verify the full setup before any production cutover.

## Tailscale OAuth scopes

Create a dedicated OAuth client for the Explorer with exactly these five read scopes. Do not reuse an admin or policy-deploy credential.

| Tailscale API call                                                 | Documented read scopes                                                                                      |
| ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| `listTailnetDevices` (`GET /tailnet/{tailnet}/devices?fields=all`) | `devices:core:read`                                                                                         |
| `listUsers`                                                        | `users:read`                                                                                                |
| `listServices`                                                     | `services:read`                                                                                             |
| `getPolicyFile` (`GET /tailnet/{tailnet}/acl`)                     | `policy_file:read`; the scope table also requires `devices:posture_attributes:read` and `devices:core:read` |

See the [Tailscale scope table](https://tailscale.com/docs/reference/trust-credentials#scopes) and the [Tailscale API OpenAPI schema](https://api.tailscale.com/api/v2?outputOpenapiSchema=true).

If the tailnet has Services, the Explorer also calls `listServiceHosts` (`GET /tailnet/{tailnet}/services/{serviceName}/devices`) for each Service. The OpenAPI schema lists `services` and `devices:core` for that endpoint, not their read-only variants. Whether the five read scopes also suffice for Service host discovery has not been verified. A tailnet with no Services exercises only the baseline. Test separately with a Service present. If the call returns 403, the current Explorer can fail to load the whole graph; report the limitation rather than adding write scopes.

## Configuration reference

Copy [`.env.example`](../.env.example) to `.env.cloudflare` at the repository root. Keep the file untracked. Shell settings override the file; leave an empty file if supplying everything from the environment. Do not pass `--env-file` to the Alchemy CLI: this stack declares its own dotenv secrets provider.

| Setting                         | Default / requirement                                                     | Purpose                                                                                                                                                                                       |
| ------------------------------- | ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TAILSCALE_OAUTH_CLIENT_ID`     | Required unless using the synthetic fixture                               | Dedicated read-only OAuth client ID.                                                                                                                                                          |
| `TAILSCALE_OAUTH_CLIENT_SECRET` | Required unless using the synthetic fixture                               | OAuth client secret. Keep it server-side.                                                                                                                                                     |
| `TAILSCALE_TAILNET`             | `-` (the OAuth client's own tailnet)                                      | Optional Tailscale API tailnet identifier.                                                                                                                                                    |
| `EXPLORER_AUTH`                 | Set to `access` for a live deploy                                         | The stock entry requires `access` live. Use `none` for local development only; local mode does not enforce user auth.                                                                         |
| `EXPLORER_ACCESS_TEAM_DOMAIN`   | Required live                                                             | Bare hostname such as `<team>.cloudflareaccess.com`, without a scheme or path.                                                                                                                |
| `EXPLORER_ACCESS_AUD`           | Required live                                                             | Application Audience (AUD) tag from the Access application, not the team name or a service token ID.                                                                                          |
| `EXPLORER_ALLOWED_LOGINS`       | Empty                                                                     | Optional comma-separated email allowlist, matched without regard to case. Empty means no additional email restriction beyond Access.                                                          |
| `EXPLORER_WORKER_NAME`          | `tailnet-explorer`                                                        | Physical Worker name. Use lowercase letters, digits, and internal hyphens, up to 63 characters. Use a different name for each deployment in an account; `tailnet-explorer-state` is reserved. |
| `EXPLORER_SELF_DEVICE`          | Empty                                                                     | Optional hostname to mark as “this device” for all viewers. It is not an identity check or access filter.                                                                                     |
| `EXPLORER_PREVIEWS`             | `false`                                                                   | Set to `true` to provision a preview KV namespace and enable the preview UI and API.                                                                                                          |
| `EXPLORER_PREVIEW_TOKEN`        | Empty                                                                     | Dedicated bearer secret for preview uploads and deletes. Used only with previews enabled; empty disables writes. Not a viewer login.                                                          |
| `EXPLORER_DEV_FIXTURE`          | `false`                                                                   | Set to `true` only in local mode to use synthetic data. Keep `false` live.                                                                                                                    |
| `EXPLORER_DEV_PORT`             | `4411`                                                                    | Local port, an integer from 1 to 65535. The server fails if the port is in use.                                                                                                               |
| `CLOUDFLARE_ACCOUNT_ID`         | Set in the shell for environment-based Alchemy authentication             | Cloudflare deployment account ID; not a Worker setting.                                                                                                                                       |
| `CLOUDFLARE_API_TOKEN`          | Set in the shell with the account ID for environment-based authentication | Cloudflare deploy/state credential; not a Worker setting. Prefer a dedicated profile for interactive deployment.                                                                              |

The stock entry derives `VITE_EXPLORER_PREVIEWS`, the `PREVIEWS` KV binding, and `EXPLORER_SELF_URL` (the Worker's own URL). They are not dotenv options.

## Deploy

1. Choose the Cloudflare account and enable its `workers.dev` subdomain. Create an Alchemy profile for that account. Use credentials restricted to the account and the required Worker and state operations; add KV permissions only if enabling previews.

   ```sh
   bun alchemy profile create <profile>
   bun alchemy profile edit --profile <profile> --add cloudflare
   ```

2. Create a Cloudflare Access self-hosted application covering the viewer hostname and all its paths, with an Allow policy for the intended identities. Use a custom hostname if you want a separate direct-Worker test; attach the custom hostname to the Worker after deploying. Copy the Access team's hostname and the application's AUD tag into `.env.cloudflare`. Use the five read scopes above, set `EXPLORER_AUTH=access`, keep `EXPLORER_DEV_FIXTURE=false`, and leave previews off for the first deployment.
3. From the repository root, confirm the account, profile, stage, Worker name, and state target. Deploy:

   ```sh
   bun alchemy deploy --stage <stage> --profile <profile>
   ```

   The default entry is `alchemy.run.ts`. Keep the same stage and Worker name for redeploys of the same instance. A stage called `dev` does not make a deploy local: only `alchemy dev` uses local mode.

### State and operation risks

Live commands use a separate Alchemy state Worker named `tailnet-explorer-state`, shared by deployments using this state backend within an account. Alchemy can bootstrap remote state during initialization, **even for a plan**. Do not use live planning as a read-only credential or account check. Deploy can create, replace, or delete managed resources when reconciling changes. Review the account, target, resource changes, and recovery plan before authorizing them.

Optional explicit bootstrap (a live write, not needed for local dev):

```sh
bun alchemy state bootstrap --backend cloudflare --name tailnet-explorer-state --profile <profile>
```

See the [Alchemy state CLI reference](https://alchemy.run/cli/state). Preserve access to existing state; do not delete it to recover from a failed command.

## Verify before exposing real data

These live checks have not been verified for this release. Local tests and fixture smoke do not establish that OAuth scopes, Access policies, Worker hostnames, or live teardown work. Use a scratch deployment to check:

- An authorized viewer can open the shell and `/api/graph` through the Access hostname and sees only the intended tailnet's data.
- An unauthorized viewer is denied. If you use the email allowlist, a valid Access identity outside that list is denied.
- Every reachable Worker hostname denies unauthenticated viewer requests to `/` and `/api/graph`. For a direct origin not fronted by Access, expect the Worker's 403 for a missing assertion, an invalid or wrong-audience Access JWT, or a request presenting only a caller-supplied `Tailscale-User-Login`. Check any version or preview URLs and configured routes, not just the preferred hostname.
- The read-only baseline works. Separately verify Service host discovery with a Service present; leave scopes unchanged if it fails.
- If [previews](previews.md) are enabled, verify upload, authenticated viewing, rejection of missing or invalid bearer credentials, and deletion. Verify the link reviewers receive opens the protected hostname.

### Remove a deployment

After confirming the resources to remove and your recovery plan, run with the same account profile, stage, Worker name, and state backend as deployment:

```sh
bun alchemy destroy --stage <stage> --profile <profile>
```

Destroy removes stack resources, including the preview KV namespace and any stored previews if enabled. Verify the Worker and stack-owned resources are gone. Review manually managed Access, DNS, or domain configuration separately. The state Worker is not owned by this stack; keep it while any deployment depends on it. Remove separately managed resources only after verifying ownership and dependencies. Revoke any credentials dedicated to the removed deployment once no retained instance uses them.
