# Migrate or roll back an Explorer deployment

Treat the standalone deployment as a new instance, not an in-place takeover of an existing Worker or state store. The Explorer does not own the tailnet policy or inventory, so moving the UI does not require applying policy or changing devices.

1. Record the previous deployment's known-good version, hostname, authentication boundary, state location, and preview workflow target. Keep its access controls and rollback path available through validation.
2. Bring up the standalone Explorer alongside it with distinct Worker and stage identifiers. Use dedicated credentials and recreate only the needed settings from [the configuration reference](cloudflare.md#configuration-reference). Do not copy deployment state, tokens, or preview KV blindly across installations.
3. Complete the [live verification checks](cloudflare.md#verify-before-exposing-real-data), first with authorized scratch resources. Compare representative graph results with what you expect from Tailscale; live verification is not implied by a successful fixture smoke test. If previews are used, start with an empty preview store and regenerate active previews through the trusted workflow after moving its target.
4. Switch viewer links or routing, and the optional preview workflow, only after the new instance meets the acceptance checks. Keep the old instance available for your rollback window.

If validation or cutover fails, stop sending users and preview writes to the new instance. Restore the previous viewer route or links and workflow settings, then verify authentication and graph access on the restored instance. If rolling back a release in place, redeploy the known-good revision with its original account, stage, Worker name, configuration, and state backend; review the changes first. A redeploy does not recover deleted KV records. Do not re-enable an unsafe ingress to regain availability.

Once rollback is no longer needed, separately authorize cleanup of the unused deployment and its credentials. Follow the [removal checklist](cloudflare.md#remove-a-deployment) for stack-owned resources and verify that shared state, routing, and credentials used elsewhere are not removed.
