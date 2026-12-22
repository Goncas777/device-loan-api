import type { HttpRequest, HttpResponseInit } from "@azure/functions";
import type { Container } from "@azure/cosmos";
import { requireAccess } from "../auth/require-access";
import type { createRequestAuthenticator } from "../auth/authenticate-request";
import { getStaffHistory } from "./staff-history";

export async function handleStaffHistory(
  request: HttpRequest,
  authenticate: ReturnType<typeof createRequestAuthenticator>,
  getState: () => { container: Container } | HttpResponseInit,
  poolId: string,
): Promise<HttpResponseInit> {
  const access = await requireAccess(request, authenticate, "staff", "read:all-history");
  if (!("userId" in access)) {
    return access;
  }

  const state = getState();
  if (!("container" in state)) {
    return state;
  }

  const reservations = await getStaffHistory(state.container, poolId);
  return { status: 200, jsonBody: { reservations } };
}
