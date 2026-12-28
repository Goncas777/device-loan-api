import type { Container } from "@azure/cosmos";
import { canCancelReservation } from "./can-cancel-reservation";
import { activeStudentId, buildReleaseBatch } from "./reservation-batch";

type ReservationDocument = {
  type: string;
  studentId: string;
  deviceId: string;
  modelId: string;
  status: string;
  expiresAt: string;
};

export async function releaseReservation(
  container: Container,
  poolId: string,
  reservationId: string,
  studentId: string,
  status: "cancelled" | "expired",
  cutoff?: Date,
) {
  const { resource: reservation } = await container
    .item(reservationId, poolId)
    .read<ReservationDocument>();

  if (reservation?.type !== "reservation" || reservation.studentId !== studentId) {
    return { outcome: "not-found" } as const;
  }

  if (!studentId || !reservation.deviceId || !reservation.modelId || !reservation._etag) {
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
    .item(reservation.deviceId, poolId)
    .read<{ type: string; status: string; modelId: string }>();

  const now = cutoff ?? new Date();
  const allowed = status === "cancelled"
    ? canCancelReservation(reservation, studentId, now)
    : reservation.status === "reserved" && Date.parse(reservation.expiresAt) <= now.getTime();
  if (
    device?.type !== "device" ||
    device.status !== "reserved" ||
    device.modelId !== reservation.modelId ||
    !device._etag ||
    !allowed
  ) {
    return { outcome: "conflict" } as const;
  }

  const operations = buildReleaseBatch(
    reservation,
    device,
    marker,
    status,
    now.toISOString(),
  );

  try {
    const { result } = await container.items.batch(operations, poolId);
    const statuses = result.map((operation) => operation.statusCode);

    if (statuses.some(isConflict)) {
      return { outcome: "conflict" } as const;
    }

    if (
      statuses.length !== operations.length ||
      !statuses.every((status) => status >= 200 && status < 300)
    ) {
      throw new Error(`Reservation release batch failed: ${statuses.join(", ")}`);
    }
  } catch (error) {
    const failure = error.cause ?? error;
    if (isConflict(Number(failure.code))) {
      return { outcome: "conflict" } as const;
    }
    throw error;
  }

  return { outcome: status } as const;
}

function isConflict(status: number): boolean {
  return status === 404 || status === 409 || status === 412;
}
