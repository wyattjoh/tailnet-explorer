/**
 * Parse the comma-separated login allowlist, ignoring blank entries and case.
 * An unset or empty list allows no one in tailnet-header mode.
 */
export const allowedLogins = (list: string | undefined): ReadonlySet<string> =>
  new Set(
    (list ?? "")
      .split(",")
      .map((login) => login.trim().toLowerCase())
      .filter((login) => login.length > 0),
  );

/**
 * Return the canonical bare Cloudflare Access team hostname, or `undefined`
 * for a missing or invalid domain. The team must be a single DNS label.
 */
export const normalizeAccessTeamDomain = (
  raw: string | undefined,
): string | undefined => {
  const domain = raw?.trim().toLowerCase();
  return domain &&
    /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.cloudflareaccess\.com$/.test(domain)
    ? domain
    : undefined;
};
