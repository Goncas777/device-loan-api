import type { HttpRequest, HttpResponseInit } from "@azure/functions";
import { errors } from "jose";
import type { createRequestAuthenticator } from "./authenticate-request";

export async function requireAccess(
  request: HttpRequest,
  authenticate: ReturnType<typeof createRequestAuthenticator>,
  role: "student" | "staff",
  permission: string,
): Promise<{ userId: string } | HttpResponseInit> {
  let user: Awaited<ReturnType<typeof authenticate>>;
  try {
    user = await authenticate(request);
  } catch (error) {
    const invalidToken =
      error instanceof errors.JWTExpired ||
      error instanceof errors.JWTClaimValidationFailed ||
      error instanceof errors.JWTInvalid ||
      error instanceof errors.JWSInvalid ||
      error instanceof errors.JWSSignatureVerificationFailed ||
      error instanceof errors.JOSEAlgNotAllowed ||
      error instanceof errors.JWKSNoMatchingKey ||
      error instanceof errors.JOSENotSupported;

    if (!invalidToken) {
      return { status: 503, jsonBody: { error: "Authentication unavailable" } };
    }
  }

  if (!user) {
    return {
      status: 401,
      headers: { "WWW-Authenticate": "Bearer" },
      jsonBody: { error: "Authentication required" },
    };
  }

  if (user.role !== role || !user.permissions.includes(permission)) {
    return { status: 403, jsonBody: { error: "Access denied" } };
  }

  return { userId: user.id };
}
