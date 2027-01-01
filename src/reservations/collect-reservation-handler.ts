import type { LoanResponse } from "../loan-events";
import type { HttpRequest, HttpResponseInit } from "@azure/functions";
import type { Container } from "@azure/cosmos";
import { requireAccess } from "../auth/require-access";
import type { createRequestAuthenticator } from "../auth/authenticate-request";
import { collectReservation } from "./collect-reservation";

export async function handleCollectReservation(
  request: HttpRequest,
  authenticate: ReturnType<typeof createRequestAuthenticator>,
  getState: () => { container: Container } | HttpResponseInit,
  poolId: string,
): Promise<LoanResponse> {
  const access = await requireAccess(request, authenticate, "staff", "collect:devices");
  if (!("userId" in access)) {
    return access;
  }

  const state = getState();
  if (!("container" in state)) {
    return state;
  }

  const result = await collectReservation(
    state.container,
    poolId,
    request.params.id,
  );

  if (result.outcome === "not-found") {
    return { status: 404, jsonBody: { error: "Reservation not found" } };
  }
  if (result.outcome === "conflict") {
    return {
      status: 409,
      jsonBody: { error: "Reservation cannot be collected" },
    };
  }

  return { status: 204, loan: result.loan };
}
