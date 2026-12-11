/**
 * The hidden line that marks the preview comment, so reruns edit it.
 */
export const MARKER = "<!-- tailnet-explorer-preview -->";

/**
 * Serialize the policy and PR metadata for the Explorer's preview API.
 */
export const uploadBody = (
  policy: string,
  title: string,
  url: string,
  headSha: string,
) => JSON.stringify({ policy, title, url, headSha });

/**
 * Render the marked preview comment with the preview URL and short commit SHA.
 */
export const commentBody = (url: string, sha: string) =>
  [
    MARKER,
    `**Policy preview:** [open in the tailnet explorer](${url})`,
    "",
    `The candidate \`policy.hujson\` at \`${sha.slice(0, 12)}\`, evaluated against the live tailnet. It is removed when this pull request closes.`,
  ].join("\n");

/**
 * Find the id of a comment that opens with the marker. A quoted marker does
 * not count.
 */
export const markedComment = (
  comments: readonly { id: number; body?: string }[],
): number | undefined =>
  comments.find((comment) => comment.body?.startsWith(MARKER))?.id;
