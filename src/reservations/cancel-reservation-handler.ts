import type { HttpRequest, HttpResponseInit } from "@azure/functions";
import type { Container } from "@azure/cosmos";
import { requireStudent } from "../auth/require-student";
import type { createRequestAuthenticator } from "../auth/authenticate-request";
import { cancelReservation } from "./cancel-reservation";

export async function handleCancelReservation(
  request: HttpRequest,
  authenticate: ReturnType<typeof createRequestAuthenticator>,
  getState: () => { container: Container } | HttpResponseInit,
  poolId: string,
): Promise<HttpResponseInit> {
  const student = await requireStudent(request, authenticate, "cancel:reservations");
  if (!("studentId" in student)) {
    return student;
  }

  const state = getState();
  if (!("container" in state)) {
    return state;
  }

  const result = await cancelReservation(
    state.container,
    poolId,
    request.params.id,
    student.studentId,
  );

  if (result.outcome === "not-found") {
    return { status: 404, jsonBody: { error: "Reservation not found" } };
  }
  if (result.outcome === "conflict") {
    return {
      status: 409,
      jsonBody: { error: "Reservation cannot be cancelled" },
    };
  }

  return { status: 204 };
}
