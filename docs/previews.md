# Optional policy previews

Previews evaluate a candidate policy against the same tailnet inventory used by the live graph. They compare the result with the live policy; they never modify Tailscale. Enable this feature only if reviewers are allowed to see the inventory and candidate policies. Preview reads use the same viewer authorization as the live graph, not a separate policy per pull request.

## Enable and configure

1. Set `EXPLORER_PREVIEWS=true` and set `EXPLORER_PREVIEW_TOKEN` to a dedicated, high-entropy secret. Redeploy using the same account, stage, and Worker name. This provisions a KV namespace; store no credentials in candidate policy text.
2. Use the [preview action's example workflow](../actions/preview/README.md) in the repository that holds the policy. Pin the action to a reviewed full commit SHA. Set the repository variable `EXPLORER_PREVIEW_URL` to the trusted, Access-protected HTTPS origin that reviewers use. Set `EXPLORER_PREVIEW_TOKEN` as a repository secret. The action uses this configured origin in its PR comment.
3. Configure a separate Access Service Auth policy for the automation. In the example workflow, pass `EXPLORER_ACCESS_CLIENT_ID` and `EXPLORER_ACCESS_CLIENT_SECRET` as repository secrets. The Access service token lets the workflow reach that endpoint; the Explorer bearer token separately authorizes KV writes. A preview bearer alone does not grant viewer access. If Access issues the service identity a valid JWT for the same audience, the Worker can accept it for reads unless the login allowlist excludes it. When automation should only write previews, set a human-email allowlist and verify that the service identity cannot read the graph.

PR numbers are keys, so use one policy repository per preview store to avoid collisions. Upload and delete are keyed by PR number (`PUT /api/previews/:number` and `DELETE /api/previews/:number`). The upload body contains string fields `policy` (HuJSON, up to 1 MiB), `title`, `url` (HTTPS), and `headSha` (full lowercase hex commit hash). A record expires 30 days after its last upload if not deleted sooner. Authenticated viewers can list previews and open `/?preview=<number>` on the Access hostname.

Reviewers still need their own viewer sessions. When calling the API without the action, share the preview path on the Access hostname; the URL returned by the Worker may use its own origin rather than your custom hostname.

## Keep the workflow trusted

The supplied action handles same-repository pull requests only. Its example uses `pull_request_target` so secrets and write permission stay in a workflow loaded from the trusted base branch. Keep PR head checkouts, PR scripts, PR dependencies, and other untrusted execution out of that job. The action reads the candidate policy as data at a specific commit; it does not run the policy or other PR files. Keep both tokens out of logs and rotate them if disclosed.

If previews are not needed, leave them off. When turning them off after use, review whether redeployment will delete the KV namespace and its contents.
