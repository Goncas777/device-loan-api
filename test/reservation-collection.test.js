const assert = require("node:assert/strict");
const test = require("node:test");
const {
  canCollectReservation,
} = require("../dist/src/reservations/can-collect-reservation.js");
const {
  calculateLoanDueDate,
} = require("../dist/src/reservations/loan-due-date.js");

const reservation = {
  status: "reserved",
  expiresAt: "2026-12-15T10:00:00.000Z",
};

test("a reservation can be collected just before expiry", () => {
  const now = new Date("2026-12-15T09:59:59.999Z");

  assert.equal(canCollectReservation(reservation, now), true);
});

test("collection is refused at the exact expiry time", () => {
  const now = new Date(reservation.expiresAt);

  assert.equal(canCollectReservation(reservation, now), false);
});

test("collection is refused after expiry even if the status is still reserved", () => {
  const now = new Date("2026-12-15T10:00:00.001Z");

  assert.equal(canCollectReservation(reservation, now), false);
});

test("a cancelled, expired or already collected reservation cannot be collected", () => {
  const now = new Date("2026-12-14T16:00:00.000Z");

  for (const status of ["cancelled", "expired", "collected"]) {
    assert.equal(canCollectReservation({ ...reservation, status }, now), false, status);
  }
});

test("a loan is due 48 hours after collection", () => {
  const collectedAt = new Date("2026-12-14T16:00:00.000Z");

  const dueAt = calculateLoanDueDate(collectedAt);

  assert.equal(dueAt.toISOString(), "2026-12-16T16:00:00.000Z");
  assert.equal(collectedAt.toISOString(), "2026-12-14T16:00:00.000Z");
});
