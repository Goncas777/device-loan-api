import { createRemoteJWKSet, errors, jwtVerify, type JWTVerifyGetKey } from "jose";

export function createAccessTokenVerifier(
  domain: string,
  audience: string,
  getKey?: JWTVerifyGetKey,
) {
  if (!domain?.trim() || !audience?.trim()) {
    throw new Error("Auth0 domain and audience are required");
  }

  const issuer = `https://${domain}/`;
  const keys = getKey ?? createRemoteJWKSet(new URL(".well-known/jwks.json", issuer));

  return async function verifyAccessToken(token: string) {
    const { payload } = await jwtVerify(token, keys, {
      issuer,
      audience,
      algorithms: ["RS256"],
      requiredClaims: ["sub", "exp"],
    });

    if (typeof payload.sub !== "string" || !payload.sub.trim()) {
      throw new errors.JWTClaimValidationFailed("Missing user ID", payload, "sub");
    }

    return payload;
  };
}
