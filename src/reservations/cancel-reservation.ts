import type { Container } from "@azure/cosmos";
import { releaseReservation } from "./release-reservation";

export function cancelReservation(
  container: Container,
  poolId: string,
  reservationId: string,
  studentId: string,
) {
  return releaseReservation(container, poolId, reservationId, studentId, "cancelled");
}
