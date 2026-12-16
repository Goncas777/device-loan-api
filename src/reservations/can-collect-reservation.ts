type ReservationForCollection = {
  status: string;
  expiresAt: string;
};

export function canCollectReservation(
  reservation: ReservationForCollection,
  now: Date,
): boolean {
  return (
    reservation.status === "reserved" &&
    now.getTime() < new Date(reservation.expiresAt).getTime()
  );
}
