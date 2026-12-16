type ReservationForCancellation = {
  studentId: string;
  status: string;
  expiresAt: string;
};

export function canCancelReservation(
  reservation: ReservationForCancellation,
  studentId: string,
  now: Date,
): boolean {
  return (
    reservation.studentId === studentId &&
    reservation.status === "reserved" &&
    now.getTime() < new Date(reservation.expiresAt).getTime()
  );
}
