import type { HttpRequest, HttpResponseInit } from "@azure/functions";
import type { Container } from "@azure/cosmos";
import { requireStudent } from "../auth/require-student";
import type { createRequestAuthenticator } from "../auth/authenticate-request";
import { getStudentHistory } from "./student-history";

export async function handleStudentHistory(
  request: HttpRequest,
  authenticate: ReturnType<typeof createRequestAuthenticator>,
  getState: () => { container: Container } | HttpResponseInit,
  poolId: string,
): Promise<HttpResponseInit> {
  const student = await requireStudent(request, authenticate, "read:own-history");
  if (!("studentId" in student)) {
    return student;
  }

  const state = getState();
  if (!("container" in state)) {
    return state;
  }

  const reservations = await getStudentHistory(state.container, poolId, student.studentId);
  return { status: 200, jsonBody: { reservations } };
}
