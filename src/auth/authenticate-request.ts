import type { HttpRequest } from "@azure/functions";
import type { JWTVerifyGetKey } from "jose";
import { readBearerToken } from "./read-bearer-token";
import { createAccessTokenVerifier } from "./verify-access-token";

export function createRequestAuthenticator(
  domain: string,
  audience: string,
  getKey?: JWTVerifyGetKey,
) {
  let verifyAccessToken: ReturnType<typeof createAccessTokenVerifier>;

  return async function authenticateRequest(request: HttpRequest) {
    const token = readBearerToken(request);
    if (!token) {
      return undefined;
    }

    verifyAccessToken ??= createAccessTokenVerifier(domain, audience, getKey);
    const payload = await verifyAccessToken(token);
    const roles = payload[`${audience}/roles`];
    const role = Array.isArray(roles) && roles.length === 1 ? roles[0] : undefined;
    const permissions: string[] =
      Array.isArray(payload.permissions) &&
      payload.permissions.every((value) => typeof value === "string")
        ? payload.permissions
        : [];

    return {
      id: payload.sub,
      role: role === "student" || role === "staff" ? role : undefined,
      permissions,
    };
  };
}
