import { calculateReservationExpiry } from "./reservation-expiry";

type NewReservation = {
  id: string;
  studentId: string;
  modelId: string;
  deviceId: string;
  reservedAt: Date;
};

export function createReservationRecord(reservation: NewReservation) {
  return {
    id: reservation.id,
    studentId: reservation.studentId,
    modelId: reservation.modelId,
    deviceId: reservation.deviceId,
    status: "reserved" as const,
    reservedAt: reservation.reservedAt.toISOString(),
    expiresAt: calculateReservationExpiry(reservation.reservedAt).toISOString(),
  };
}