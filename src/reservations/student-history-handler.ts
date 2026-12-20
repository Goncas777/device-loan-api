import type { HttpRequest, HttpResponseInit } from "@azure/functions";
import type { Container } from "@azure/cosmos";
import { errors } from "jose";
import type { createRequestAuthenticator } from "../auth/authenticate-request";
import { getStudentHistory } from "./student-history";

export async function handleStudentHistory(
  request: HttpRequest,
  authenticate: ReturnType<typeof createRequestAuthenticator>,
  getState: () => { container: Container } | HttpResponseInit,
  poolId: string,
): Promise<HttpResponseInit> {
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

  if (user.role !== "student" || !user.permissions.includes("read:own-history")) {
    return { status: 403, jsonBody: { error: "Access denied" } };
  }

  const state = getState();
  if (!("container" in state)) {
    return state;
  }

  const reservations = await getStudentHistory(state.container, poolId, user.id);
  return { status: 200, jsonBody: { reservations } };
}
