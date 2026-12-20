import type { HttpRequest, HttpResponseInit, InvocationContext } from "@azure/functions";
import type { Container } from "@azure/cosmos";
import { requireStudent } from "../auth/require-student";
import type { createRequestAuthenticator } from "../auth/authenticate-request";
import { reserveDevice } from "./reserve-device";
import { readReservationModelId } from "./read-reservation-model-id";

export async function handleCreateReservation(
  request: HttpRequest,
  authenticate: ReturnType<typeof createRequestAuthenticator>,
  getState: () => { container: Container } | HttpResponseInit,
  poolId: string,
  context: InvocationContext,
): Promise<HttpResponseInit> {
  const student = await requireStudent(request, authenticate, "create:reservations");
  if (!("studentId" in student)) {
    return student;
  }

  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return { status: 400, jsonBody: { error: "Invalid JSON" } };
  }

  const modelId = readReservationModelId(body);

  if (modelId === undefined) {
    return { status: 400, jsonBody: { error: "modelId is required" } };
  }

  const state = getState();
  if (!("container" in state)) {
    return state;
  }

  const result = await reserveDevice(
    state.container,
    poolId,
    modelId,
    student.studentId,
  );

  if (result.outcome === "reserved") {
    return { status: 201, jsonBody: result.reservation };
  }

  if (
    result.outcome === "unavailable" ||
    result.operationStatuses.some(
      (status) => status === 409 || status === 412,
    )
  ) {
    return { status: 409, jsonBody: { error: "Reservation conflict" } };
  }

  context.error("Reservation batch failed", result.operationStatuses);
  return { status: 500, jsonBody: { error: "Reservation failed" } };
}
