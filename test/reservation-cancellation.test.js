const assert = require("node:assert/strict");
const test = require("node:test");
const {
  canCancelReservation,
} = require("../dist/src/reservations/can-cancel-reservation.js");

test("a student can cancel their own reservation before collection", () => {
  const reservation = {
    studentId: "test-student",
    status: "reserved",
    expiresAt: "2026-12-14T15:00:00.000Z",
  };

  const now = new Date("2026-12-13T15:00:00.000Z");

  const result = canCancelReservation(reservation, "test-student", now);

  assert.equal(result, true);
});

test("a student cannot cancel another student's reservation", () => {
  const reservation = {
    studentId: "test-student",
    status: "reserved",
    expiresAt: "2026-12-14T15:00:00.000Z",
  };

  const now = new Date("2026-12-13T15:00:00.000Z");

  const result = canCancelReservation(reservation, "another-student", now);

  assert.equal(result, false);
});

test("a student cannot cancel a reservation after collection", () => {
  const reservation = {
    studentId: "test-student",
    status: "collected",
    expiresAt: "2026-12-14T15:00:00.000Z",
  };

  const now = new Date("2026-12-13T15:00:00.000Z");

  const result = canCancelReservation(reservation, "test-student", now);

  assert.equal(result, false);
});

test("a student cannot cancel an expired reservation", () => {
  const reservation = {
    studentId: "test-student",
    status: "reserved",
    expiresAt: "2026-12-14T15:00:00.000Z",
  };

  const now = new Date("2026-12-15T15:00:00.000Z");

  const result = canCancelReservation(reservation, "test-student", now);

  assert.equal(result, false);
});

test("a student cannot cancel a reservation at its exact expiry time", () => {
  const reservation = {
    studentId: "test-student",
    status: "reserved",
    expiresAt: "2026-12-14T15:00:00.000Z",
  };

  const now = new Date(reservation.expiresAt);

  const result = canCancelReservation(reservation, "test-student", now);

  assert.equal(result, false);
});