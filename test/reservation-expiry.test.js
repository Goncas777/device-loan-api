const assert = require("node:assert/strict");
const test = require("node:test");
const {
  calculateReservationExpiry,
} = require("../dist/src/reservations/reservation-expiry.js");

test("a reservation expires 48 hours after it was created", () => {
  const reservedAt = new Date("2026-12-31T23:30:00.000Z");

  const expiresAt = calculateReservationExpiry(reservedAt);

  assert.equal(expiresAt.toISOString(), "2027-01-02T23:30:00.000Z");
});