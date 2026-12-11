const base64url = (binary: string) =>
  btoa(binary).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");

/**
 * Creates a throwaway signing key and an issuer for synthetic Access assertions.
 */
export const accessSigner = async (kid: string) => {
  const pair = await crypto.subtle.generateKey(
    {
      name: "RSASSA-PKCS1-v1_5",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    },
    true,
    ["sign", "verify"],
  );
  return {
    jwk: { ...(await crypto.subtle.exportKey("jwk", pair.publicKey)), kid },
    token: async (
      env: { EXPLORER_ACCESS_TEAM_DOMAIN: string; EXPLORER_ACCESS_AUD: string },
      claims: Record<string, unknown> = {},
      corruptSignature = false,
    ) => {
      const header = base64url(JSON.stringify({ alg: "RS256", kid }));
      const payload = base64url(
        JSON.stringify({
          iss: `https://${env.EXPLORER_ACCESS_TEAM_DOMAIN}`,
          aud: env.EXPLORER_ACCESS_AUD,
          exp: Math.floor(Date.now() / 1000) + 60,
          email: "admin@example.test",
          ...claims,
        }),
      );
      const input = `${header}.${payload}`;
      const signature = new Uint8Array(
        await crypto.subtle.sign(
          "RSASSA-PKCS1-v1_5",
          pair.privateKey,
          new TextEncoder().encode(input),
        ),
      );
      if (corruptSignature) signature[0] = signature[0]! ^ 1;
      return `${input}.${base64url(String.fromCharCode(...signature))}`;
    },
  };
};
