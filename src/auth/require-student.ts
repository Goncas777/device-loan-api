import type { HttpRequest, HttpResponseInit } from "@azure/functions";
import { requireAccess } from "./require-access";
import type { createRequestAuthenticator } from "./authenticate-request";

export async function requireStudent(
  request: HttpRequest,
  authenticate: ReturnType<typeof createRequestAuthenticator>,
  permission: string,
): Promise<{ studentId: string } | HttpResponseInit> {
  const access = await requireAccess(request, authenticate, "student", permission);
  if (!("userId" in access)) {
    return access;
  }

  return { studentId: access.userId };
}
