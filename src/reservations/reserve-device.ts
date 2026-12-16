import { randomUUID } from "node:crypto";
import type { Container } from "@azure/cosmos";
import { findAvailableDevice } from "./find-available-device";
import { createReservationRecord } from "./reservation";
import { buildReservationBatch } from "./reservation-batch";

export async function reserveDevice(
  container: Container,
  poolId: string,
  modelId: string,
  studentId: string,
) {
  const device = await findAvailableDevice(container, poolId, modelId);

  if (!device) {
    return { outcome: "unavailable" } as const;
  }

  const reservation = createReservationRecord({
    id: randomUUID(),
    studentId,
    modelId,
    deviceId: device.id,
    reservedAt: new Date(),
  });

  const operations = buildReservationBatch(poolId, reservation, device._etag);
  let operationStatuses: number[];
  try {
    const { result } = await container.items.batch(operations, poolId);
    operationStatuses = result.map((operation) => operation.statusCode);
  } catch (error) {
    const status = Number(error?.cause?.code ?? error?.code);
    if (status === 409 || status === 412) {
      return { outcome: "rejected", operationStatuses: [status] } as const;
    }
    throw error;
  }

  if (
    operationStatuses.length !== operations.length ||
    operationStatuses.some((status) => status < 200 || status >= 300)
  ) {
    return { outcome: "rejected", operationStatuses } as const;
  }

  return { outcome: "reserved", reservation } as const;
}