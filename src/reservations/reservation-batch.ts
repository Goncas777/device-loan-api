import { createHash } from "node:crypto";
import type { OperationInput } from "@azure/cosmos";
import type { createReservationRecord } from "./reservation";

type ReservationRecord = ReturnType<typeof createReservationRecord>;

export function activeStudentId(studentId: string): string {
  const key = createHash("sha256").update(studentId).digest("hex");
  return `active-student:${key}`;
}

export function buildReservationBatch(
  poolId: string,
  reservation: ReservationRecord,
  deviceEtag: string,
): OperationInput[] {
  return [
    {
      operationType: "Create",
      resourceBody: {
        id: activeStudentId(reservation.studentId),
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

type VersionedItem = { id: string; _etag: string };

export function buildReleaseBatch(
  reservation: VersionedItem,
  device: VersionedItem,
  marker: VersionedItem,
  status: "cancelled" | "expired",
  releasedAt: string,
): OperationInput[] {
  return [
    {
      operationType: "Patch",
      id: reservation.id,
      ifMatch: reservation._etag,
      resourceBody: {
        operations: [
          { op: "set", path: "/status", value: status },
          { op: "set", path: status === "cancelled" ? "/cancelledAt" : "/expiredAt", value: releasedAt },
        ],
      },
    },
    ...buildReleaseOperations(device, marker),
  ];
}

export function buildReturnBatch(
  reservation: VersionedItem,
  device: VersionedItem,
  marker: VersionedItem,
  returnedAt: string,
): OperationInput[] {
  return [
    {
      operationType: "Patch",
      id: reservation.id,
      ifMatch: reservation._etag,
      resourceBody: {
        operations: [
          { op: "set", path: "/status", value: "returned" },
          { op: "set", path: "/returnedAt", value: returnedAt },
        ],
      },
    },
    ...buildReleaseOperations(device, marker),
  ];
}

function buildReleaseOperations(
  device: VersionedItem,
  marker: VersionedItem,
): OperationInput[] {
  return [
    {
      operationType: "Patch",
      id: device.id,
      ifMatch: device._etag,
      resourceBody: {
        operations: [{ op: "set", path: "/status", value: "available" }],
      },
    },
    // Delete has no ifMatch in this SDK. Guard the marker in the same batch.
    {
      operationType: "Patch",
      id: marker.id,
      ifMatch: marker._etag,
      resourceBody: {
        operations: [{ op: "remove", path: "/reservationId" }],
      },
    },
    { operationType: "Delete", id: marker.id },
  ];
}

export function buildCollectionBatch(
  reservation: VersionedItem,
  device: VersionedItem,
  marker: VersionedItem,
  collectedAt: string,
  dueAt: string,
): OperationInput[] {
  return [
    {
      operationType: "Patch",
      id: reservation.id,
      ifMatch: reservation._etag,
      resourceBody: {
        operations: [
          { op: "set", path: "/status", value: "collected" },
          { op: "set", path: "/collectedAt", value: collectedAt },
          { op: "set", path: "/dueAt", value: dueAt },
        ],
      },
    },
    {
      operationType: "Patch",
      id: device.id,
      ifMatch: device._etag,
      resourceBody: {
        operations: [{ op: "set", path: "/status", value: "on-loan" }],
      },
    },
    // Keep the student's slot occupied and check its version in the same batch.
    {
      operationType: "Patch",
      id: marker.id,
      ifMatch: marker._etag,
      resourceBody: {
        operations: [
          { op: "replace", path: "/reservationId", value: reservation.id },
        ],
      },
    },
  ];
}
