# Security

## Report a vulnerability privately

Use [GitHub private vulnerability reporting](https://github.com/wyattjoh/tailnet-explorer/security/advisories/new). The form may not be available until the repository is published and private reporting is enabled. If it is unavailable, ask the maintainer for a private channel without including vulnerability details in a public issue or discussion.

Describe the affected version, deployment mode, impact, and steps to reproduce with synthetic data where possible. Do not include tokens, Access assertions, live graph output, policy files, device or user details, or private URLs. Do not test deployments you do not own or have permission to test.

## Threat model

- **Read access is sensitive.** The graph can expose device and Service names, IP addresses, routes, tags, identities, and raw policy, including comments. Viewers see the deployment's shared data, not a view filtered to their individual tailnet permissions. Restrict access to people trusted with that inventory and policy. Treat screenshots and graph exports as sensitive unless generated from the synthetic fixture.
- **Separate viewer, preview, and deployment credentials.** The stock live Worker requires a signed Cloudflare Access JWT for viewer requests, including static assets and graph and preview reads. It verifies the signature, team issuer, application audience, and expiry, and can check an email allowlist. Configure a narrow Access policy and protect sessions; an attacker with a valid accepted assertion may read the same data as that viewer. Local mode bypasses user auth; run it on loopback and prefer synthetic data.
- **Preview writes are separate.** When enabled, uploads and deletes are authenticated with the dedicated bearer token rather than the viewer JWT at the Worker. A leaked token can replace or remove previews and mislead reviewers; it does not apply policy to the tailnet or grant viewer access. Use Access Service Auth too when automation calls an Access-protected hostname. A valid Access JWT for the configured issuer and audience can grant graph reads; to exclude service identities, use a human-email allowlist and test it. Restrict who can read the preview KV namespace, which stores raw candidates.
- **Limit the impact of credential theft.** The Worker sends read-only OAuth credentials and API tokens only to `https://api.tailscale.com`; it rejects redirects. A stolen OAuth client secret can still expose sensitive tailnet data. Cloudflare deployment and state credentials can change the running application and its resources; give them only the permissions they need. Keep all credentials in a secret manager or untracked local configuration and out of logs, URLs, screenshots, and public reports. Rotate and revoke compromised credentials.
- **Analysis is not enforcement.** The Explorer does not test packets or enforce rules. The inventory can be stale, and the evaluator can report unsupported conditions or disagree with Tailscale. Never treat a missing graph edge as proof of isolation, or a displayed edge as proof that a connection works.

## Advanced: private tailnet header authentication

The stock Cloudflare entry is Access-only for live deployments. It never trusts `Tailscale-User-Login`; a caller can set that header themselves on a public endpoint. A separate advanced deployment of the shared stack may use `tailnet-header` only with a verified private ingress and a nonempty `EXPLORER_ALLOWED_LOGINS` list.

The ingress must authenticate the tailnet identity, strip any caller-supplied login header, and set it from the authenticated identity before forwarding. The Worker must be unreachable except through that ingress. Verify there is no direct origin, `workers.dev` hostname, version or preview URL, custom domain, or route that lets a caller bypass it. An allowlist, a proxy placed in front of a public origin, or disabling one URL does not establish the boundary. If you cannot verify all paths, use the stock Access deployment instead.
