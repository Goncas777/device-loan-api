import type { Container } from "@azure/cosmos";
import { canCollectReservation } from "./can-collect-reservation";
import { calculateLoanDueDate } from "./loan-due-date";
import { activeStudentId, buildCollectionBatch } from "./reservation-batch";

type ReservationDocument = {
  type: string;
  studentId: string;
  deviceId: string;
  modelId: string;
  status: string;
  expiresAt: string;
};

export async function collectReservation(
  container: Container,
  poolId: string,
  reservationId: string,
) {
  const { resource: reservation } = await container
    .item(reservationId, poolId)
    .read<ReservationDocument>();

  if (reservation?.type !== "reservation") {
    return { outcome: "not-found" } as const;
  }

  const { studentId, deviceId, modelId } = reservation;
  if (
    typeof studentId !== "string" ||
    !studentId ||
    typeof deviceId !== "string" ||
    !deviceId ||
    !modelId ||
    !reservation._etag
  ) {
    return { outcome: "conflict" } as const;
  }

  const { resource: marker } = await container
    .item(activeStudentId(studentId), poolId)
    .read<{ type: string; studentId: string; reservationId: string }>();

  if (
    marker?.type !== "active-student" ||
    marker.studentId !== studentId ||
    marker.reservationId !== reservationId ||
    !marker._etag
  ) {
    return { outcome: "conflict" } as const;
  }

  const { resource: device } = await container
    .item(deviceId, poolId)
    .read<{ type: string; status: string; modelId: string }>();

  const collectedAt = new Date();
  if (
    device?.type !== "device" ||
    device.status !== "reserved" ||
    device.modelId !== modelId ||
    !device._etag ||
    !canCollectReservation(reservation, collectedAt)
  ) {
    return { outcome: "conflict" } as const;
  }

  const dueAt = calculateLoanDueDate(collectedAt);
  const operations = buildCollectionBatch(
    reservation,
    device,
    marker,
    collectedAt.toISOString(),
    dueAt.toISOString(),
  );

  const conflicts = [404, 409, 412];
  try {
    const { result } = await container.items.batch(operations, poolId);
    const statuses = result.map((operation) => operation.statusCode);

    if (statuses.some((status) => conflicts.includes(status))) {
      return { outcome: "conflict" } as const;
    }

    if (
      statuses.length !== operations.length ||
      !statuses.every((status) => status >= 200 && status < 300)
    ) {
      throw new Error(`Collection batch failed: ${statuses.join(", ")}`);
    }
  } catch (error) {
    const failure = error.cause ?? error;
    if (conflicts.includes(Number(failure.code))) {
      return { outcome: "conflict" } as const;
    }
    throw error;
  }

  return {
    outcome: "collected",
    loan: { type: "collected", studentId, deviceId, modelId, collectedAt: collectedAt.toISOString(), dueAt: dueAt.toISOString() },
  } as const;
}
