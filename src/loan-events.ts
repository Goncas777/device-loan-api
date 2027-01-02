import { createHash } from "node:crypto";
import { output, type HttpHandler, type HttpRequest, type HttpResponseInit, type InvocationContext } from "@azure/functions";

type LoanDetails = {
  studentId: string;
  deviceId: string;
  modelId: string;
} & (
  | { type: "collected"; collectedAt: string; dueAt: string }
  | { type: "returned"; returnedAt: string }
);

export type LoanResponse = HttpResponseInit & { loan?: LoanDetails };

export function withLoanEvent(
  poolId: string,
  handler: (request: HttpRequest, context: InvocationContext) => Promise<LoanResponse>,
) {
  const queue = process.env.LOAN_QUEUE_STORAGE || process.env.LOAN_QUEUE_STORAGE__queueServiceUri
    ? output.storageQueue({ queueName: "device-loan-events", connection: "LOAN_QUEUE_STORAGE" })
    : undefined;

  const publish: HttpHandler = async (request, context) => {
    const { loan, ...response } = await handler(request, context);
    if (queue && response.status === 204 && loan) {
      const { studentId, ...details } = loan;
      const studentRef = createHash("sha256").update(studentId).digest("hex").slice(0, 16);
      const event = { ...details, studentRef, poolId, reservationId: request.params.id };
      context.extraOutputs.set(queue, JSON.stringify(event));
    }
    return response;
  };

  return { extraOutputs: queue ? [queue] : [], handler: publish };
}
