const RESERVATION_DURATION_MS = 2 * 24 * 60 * 60 * 1000;

export function calculateReservationExpiry(reservedAt: Date): Date {
  return new Date(reservedAt.getTime() + RESERVATION_DURATION_MS);
}