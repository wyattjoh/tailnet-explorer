# Tailnet Explorer policy previews

Use this composite action in the repository that holds your tailnet policy. Enable previews on your Explorer deployment and set `EXPLORER_PREVIEW_URL` (a trusted HTTPS base URL) as a repository variable and `EXPLORER_PREVIEW_TOKEN` (the deployment's preview bearer token) as a secret. If Cloudflare Access protects the preview endpoint, configure a Service Auth policy for a service token and pass both Access inputs; otherwise omit both. The preview bearer token is still required. When using Access, set the URL to the Access-protected hostname, not a direct origin URL. The PR comment links to that configured hostname. Reviewers need their own access to open the link.

Save the following as `.github/workflows/policy-preview.yml`. The example pins the action to the latest release's commit. Review that commit before using it, and keep a full commit SHA when you upgrade. If you run a fork, use its repository and commit instead.

```yaml
name: Policy preview
on:
  pull_request_target:
    types: [opened, synchronize, reopened, edited, closed]

concurrency:
  group: policy-preview-${{ github.event.pull_request.number }}
  cancel-in-progress: false

permissions:
  contents: read
  pull-requests: write

jobs:
  preview:
    if: >-
      github.event.pull_request.head.repo.fork == false &&
      github.event.pull_request.head.repo.full_name == github.repository
    runs-on: ubuntu-latest
    timeout-minutes: 5
    steps:
      - uses: wyattjoh/tailnet-explorer/actions/preview@1fb41d34f9b85c255faf79455e2baf74d9b0b9e0 # v0.2.0
        with:
          explorer-url: ${{ vars.EXPLORER_PREVIEW_URL }}
          preview-token: ${{ secrets.EXPLORER_PREVIEW_TOKEN }}
          # policy-path: policy.hujson
          # access-client-id: ${{ secrets.EXPLORER_ACCESS_CLIENT_ID }}
          # access-client-secret: ${{ secrets.EXPLORER_ACCESS_CLIENT_SECRET }}
```

Keep this workflow on a trusted base branch. Do **not** add PR head checkout, scripts, dependency installation, or other execution from the PR to this credentialed job. The action uses GitHub's built-in token to list changed files, read the regular file at the exact head SHA, and post or edit its marked PR comment. It never runs the checked policy or any PR files. `contents: read` allows Git object reads, and `pull-requests: write` allows PR reads and comments; no separate `issues: write` permission is required.

The action ignores forks and events without a verifiable same-repository identity. An open PR needs a changed policy that still exists at `policy-path`; an unrelated or removed policy is not uploaded. On close (merged or not), it deletes the preview if the PR is still closed and either touched the policy path or already has a marked preview comment. The comment stays as a record and its link stops resolving. If an upload lost its comment and the policy change was reverted, the preview's TTL handles cleanup. Use one policy repository per Explorer preview store: preview numbers are keyed by PR number, not repository.
