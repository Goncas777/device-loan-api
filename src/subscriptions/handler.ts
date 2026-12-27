import { createHash } from "node:crypto";
import type { Container } from "@azure/cosmos";
import type { HttpRequest, HttpResponseInit } from "@azure/functions";
import type { createRequestAuthenticator } from "../auth/authenticate-request";
import { requireStudent } from "../auth/require-student";

type State = { container: Container; models: Container };

export async function handleSubscriptions(
  request: HttpRequest,
  authenticate: ReturnType<typeof createRequestAuthenticator>,
  getState: () => State | HttpResponseInit,
  poolId: string,
): Promise<HttpResponseInit> {
  const access = await requireStudent(request, authenticate, "manage:subscriptions");
  if (!("studentId" in access)) return access;

  const state = getState();
  if (!("container" in state)) return state;
  const { studentId } = access;
  const { container, models } = state;

  if (request.method === "GET") {
    const { resources } = await container.items.query<string>({
      query: 'SELECT VALUE c.modelId FROM c WHERE c.type = "subscription" AND c.studentId = @studentId',
      parameters: [{ name: "@studentId", value: studentId }],
    }, { partitionKey: poolId }).fetchAll();
    return { status: 200, jsonBody: { modelIds: resources } };
  }

  const modelId = request.params.modelId?.trim();
  if (!modelId) return { status: 400, jsonBody: { error: "Model ID required" } };

  const key = createHash("sha256").update(JSON.stringify([studentId, modelId])).digest("hex");
  const id = `subscription:${key}`;

  if (request.method === "DELETE") {
    try {
      await container.item(id, poolId).delete();
    } catch (error) {
      if (error.code !== 404) throw error;
    }
    return { status: 204 };
  }

  const { resources } = await models.items.query<string>({
    query: "SELECT VALUE c.id FROM c WHERE c.id = @modelId",
    parameters: [{ name: "@modelId", value: modelId }],
  }).fetchAll();
  if (!resources.length) return { status: 404, jsonBody: { error: "Model not found" } };

  await container.items.upsert({ id, type: "subscription", poolId, studentId, modelId });
  return { status: 204 };
}
