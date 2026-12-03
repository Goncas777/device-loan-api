import { createHash } from "node:crypto";
import type { OperationInput } from "@azure/cosmos";
import type { createReservationRecord } from "./reservation";

type ReservationRecord = ReturnType<typeof createReservationRecord>;

export function buildReservationBatch(
  poolId: string,
  reservation: ReservationRecord,
  deviceEtag: string,
): OperationInput[] {
  const studentKey = createHash("sha256")
    .update(reservation.studentId)
    .digest("hex");

  return [
    {
      operationType: "Create",
      resourceBody: {
        id: `active-student:${studentKey}`,
        type: "active-student",
        poolId,
        studentId: reservation.studentId,
        reservationId: reservation.id,
      },
    },
    {
      operationType: "Patch",
      id: reservation.deviceId,
      ifMatch: deviceEtag,
      resourceBody: {
        operations: [{ op: "set", path: "/status", value: "reserved" }],
      },
    },
    {
      operationType: "Create",
      resourceBody: {
        ...reservation,
        type: "reservation",
        poolId,
      },
    },
  ];
}