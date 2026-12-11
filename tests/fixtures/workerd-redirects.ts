import { ACCESS_JWT_HEADER, authorizeRequest } from "../../src/access.ts";
import { SnapshotError } from "../../src/snapshot.ts";
import { tailscaleApiSource } from "../../src/tailscale-api-source.ts";
import { accessSigner } from "./access-signing.ts";

const keysUrl = "https://upstream.example.test/keys";
let fixtureKey: unknown;

// workerd routes all regression Worker Fetch requests here, not to the network.
export default {
  async fetch(request: Request) {
    const { href, hostname, pathname } = new URL(request.url);
    if (href === keysUrl && request.method === "PUT") {
      fixtureKey = await request.json();
      return new Response(null, { status: 204 });
    }
    if (
      pathname === "/cdn-cgi/access/certs" &&
      hostname.startsWith("redirect.")
    )
      return Response.redirect(keysUrl);
    if (href === keysUrl || pathname === "/cdn-cgi/access/certs")
      return Response.json({ keys: [fixtureKey] });
    if (pathname.endsWith("/oauth/token")) {
      return Response.json({ access_token: "fixture-token", expires_in: 3600 });
    }
    if (pathname === "/api/v2/tailnet/redirect/devices")
      return Response.redirect("https://upstream.example.test/devices", 307);
    if (pathname.endsWith("/acl")) return new Response("{}");
    return Response.json({});
  },
};

export const tailscale = {
  async test() {
    const source = tailscaleApiSource({
      clientId: "fixture-id",
      clientSecret: "fixture-secret",
    });
    const snapshot = await source.read();
    if (snapshot.policyText !== "{}")
      throw new Error("Expected fixture policy");

    const redirected = tailscaleApiSource({
      clientId: "fixture-id",
      clientSecret: "fixture-secret",
      tailnet: "redirect",
    });
    const failure = await redirected.read().then(
      () => undefined,
      (error: unknown) => error,
    );
    if (!(failure instanceof SnapshotError) || failure.status !== 502)
      throw new Error("Expected workerd to reject the upstream API redirect");
  },
};

export const access = {
  async test() {
    const signing = await accessSigner("fixture-key");
    const setup = await fetch(keysUrl, {
      method: "PUT",
      body: JSON.stringify(signing.jwk),
    });
    if (!setup.ok) throw new Error("Could not install fixture JWKS");

    const authorize = async (team: string) => {
      const env = {
        EXPLORER_AUTH: "access",
        EXPLORER_ACCESS_TEAM_DOMAIN: `${team}.cloudflareaccess.com`,
        EXPLORER_ACCESS_AUD: "fixture-audience",
      };
      const token = await signing.token(env);
      return authorizeRequest(
        new Request("https://explorer.example.test/", {
          headers: { [ACCESS_JWT_HEADER]: token },
        }),
        env,
      );
    };
    if ((await authorize("fixture")) !== undefined)
      throw new Error(
        "Expected valid fixture assertion to authorize in workerd",
      );
    if ((await authorize("redirect")) === undefined)
      throw new Error("Expected workerd to reject the JWKS redirect");
  },
};
