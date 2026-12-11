/**
 * User authentication for the deployed explorer. Depending on EXPLORER_AUTH,
 * the request carries either a verified Cloudflare Access JWT or the tailnet
 * login set by an isolated, trusted tailnet ingress.
 */
import { allowedLogins, normalizeAccessTeamDomain } from "./auth-config.ts";

export const LOGIN_HEADER = "Tailscale-User-Login";
export const ACCESS_JWT_HEADER = "Cf-Access-Jwt-Assertion";

type AuthEnv = {
  readonly EXPLORER_AUTH?: string;
  readonly EXPLORER_ALLOWED_LOGINS?: string;
  readonly EXPLORER_ACCESS_TEAM_DOMAIN?: string;
  readonly EXPLORER_ACCESS_AUD?: string;
};

type Jwt = {
  readonly header: Record<string, unknown>;
  readonly claims: Record<string, unknown>;
  readonly signingInput: string;
  readonly signature: Uint8Array<ArrayBuffer>;
};
type AccessJwk = JsonWebKey & { readonly kid?: string };

let cachedJwks:
  | {
      readonly url: string;
      readonly expiresAt: number;
      readonly keys: readonly AccessJwk[];
    }
  | undefined;

/**
 * Why a request with this login header is refused, or `undefined` when its
 * login is allowed. Logins compare case-insensitively.
 */
export const accessDenial = (
  login: string | null,
  allowed: ReadonlySet<string>,
): string | undefined => {
  const normalized = login?.trim().toLowerCase() ?? "";
  if (normalized.length === 0) {
    return "Forbidden: no tailnet identity on this request.";
  }
  return allowed.has(normalized)
    ? undefined
    : "Forbidden: this tailnet login may not use the explorer.";
};

/**
 * Whether a request is one of CI's preview uploads (`PUT` or `DELETE`
 * `/api/previews/<number>`, the number as `previewNumber` reads it), which
 * carry a bearer token instead of a tailnet login: `preview-route.ts` checks
 * the token, so the login check is skipped for these alone.
 */
export const isPreviewWrite = (method: string, pathname: string): boolean =>
  (method === "PUT" || method === "DELETE") &&
  /^\/api\/previews\/[1-9][0-9]{0,15}$/.test(pathname);

/**
 * Checks the configured user-auth strategy. Preview writes are deliberately
 * excluded by the Worker before this function, so their route can enforce its
 * separate bearer credential.
 */
export const authorizeRequest = async (
  request: Request,
  env: AuthEnv,
): Promise<string | undefined> => {
  const mode = env.EXPLORER_AUTH;
  if (mode === "tailnet-header") {
    const allowed = allowedLogins(env.EXPLORER_ALLOWED_LOGINS);
    if (allowed.size === 0)
      return "Forbidden: tailnet-header auth is not configured with allowed logins.";
    return accessDenial(request.headers.get(LOGIN_HEADER), allowed);
  }
  if (mode !== "access")
    return "Forbidden: Explorer auth is not configured (valid modes: access, tailnet-header, none).";

  const team = normalizeAccessTeamDomain(env.EXPLORER_ACCESS_TEAM_DOMAIN);
  const audience = env.EXPLORER_ACCESS_AUD;
  if (!team || !audience)
    return "Forbidden: Access auth requires EXPLORER_ACCESS_TEAM_DOMAIN and EXPLORER_ACCESS_AUD.";
  const token = request.headers.get(ACCESS_JWT_HEADER);
  if (!token) return "Forbidden: a valid Access JWT is required.";
  try {
    const jwt = parseJwt(token);
    if (jwt.header.alg !== "RS256" || typeof jwt.header.kid !== "string")
      return "Forbidden: invalid Access JWT.";
    const issuer = `https://${team}`;
    const jwk = await getSigningKey(issuer, jwt.header.kid);
    if (!jwk) return "Forbidden: invalid Access JWT.";
    const key = await crypto.subtle.importKey(
      "jwk",
      jwk,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"],
    );
    const validSignature = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5",
      key,
      jwt.signature,
      new TextEncoder().encode(jwt.signingInput),
    );
    const now = Math.floor(Date.now() / 1000);
    const aud = jwt.claims.aud;
    if (
      !validSignature ||
      jwt.claims.iss !== issuer ||
      !(aud === audience || (Array.isArray(aud) && aud.includes(audience))) ||
      typeof jwt.claims.exp !== "number" ||
      jwt.claims.exp <= now ||
      (typeof jwt.claims.nbf === "number" && jwt.claims.nbf > now)
    )
      return "Forbidden: invalid or expired Access JWT.";
    const allowed = allowedLogins(env.EXPLORER_ALLOWED_LOGINS);
    if (allowed.size === 0) return undefined;
    const email =
      typeof jwt.claims.email === "string" ? jwt.claims.email : null;
    return accessDenial(email, allowed);
  } catch {
    return "Forbidden: invalid Access JWT.";
  }
};

const getSigningKey = async (
  issuer: string,
  kid: string,
): Promise<AccessJwk | undefined> => {
  const url = `${issuer}/cdn-cgi/access/certs`;
  const matches = (key: AccessJwk) => key?.kid === kid && key.kty === "RSA";
  if (cachedJwks?.url === url && cachedJwks.expiresAt > Date.now()) {
    const key = cachedJwks.keys.find(matches);
    if (key) return key;
  }

  // A cache miss may be key rotation. Fetch once and do not retry a fresh miss.
  // Workers subrequests belong to the current request. Only share resolved keys.
  // Workerd supports manual redirects; never fetch keys from a redirect target.
  const response = await fetch(url, { redirect: "manual" });
  // Non-ok includes both 3xx and opaque redirects (status 0).
  if (!response.ok) throw new Error("Could not load Access signing keys");
  const body: unknown = await response.json();
  if (
    typeof body !== "object" ||
    body === null ||
    !Array.isArray((body as { keys?: unknown }).keys)
  )
    throw new Error("Invalid Access signing keys");
  const keys: readonly AccessJwk[] = (body as { keys: AccessJwk[] }).keys;
  cachedJwks = { url, expiresAt: Date.now() + 10 * 60 * 1000, keys };
  return keys.find(matches);
};

const parseJwt = (token: string): Jwt => {
  const parts = token.split(".");
  if (parts.length !== 3) throw new Error("Malformed JWT");
  const decode = (part: string): string => {
    const normalized = part.replace(/-/g, "+").replace(/_/g, "/");
    return atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "="));
  };
  const header: unknown = JSON.parse(decode(parts[0]!));
  const claims: unknown = JSON.parse(decode(parts[1]!));
  if (
    typeof header !== "object" ||
    header === null ||
    typeof claims !== "object" ||
    claims === null
  )
    throw new Error("Malformed JWT");
  const binary = decode(parts[2]!);
  const signature = new Uint8Array(new ArrayBuffer(binary.length));
  for (let index = 0; index < binary.length; index++)
    signature[index] = binary.charCodeAt(index);
  return {
    header: header as Record<string, unknown>,
    claims: claims as Record<string, unknown>,
    signingInput: `${parts[0]}.${parts[1]}`,
    signature,
  };
};

/**
 * The 403 answer for a refused request: plain text, never cached.
 */
export const forbidden = (message: string) =>
  new Response(message, {
    status: 403,
    headers: {
      "Cache-Control": "no-store",
      "Content-Type": "text/plain; charset=utf-8",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
    },
  });
