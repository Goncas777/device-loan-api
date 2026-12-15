const assert = require("node:assert/strict");
const test = require("node:test");
const {
  isLoanOverdue,
} = require("../dist/src/reservations/is-loan-overdue.js");

const loan = {
  status: "collected",
  dueAt: "2026-12-16T10:00:00.000Z",
};

test("a loan is not overdue just before the deadline", () => {
  const now = new Date("2026-12-16T09:59:59.999Z");

  assert.equal(isLoanOverdue(loan, now), false);
});

test("a loan is still on time at the exact deadline", () => {
  assert.equal(isLoanOverdue(loan, new Date(loan.dueAt)), false);
});

test("a collected device is overdue once the deadline has passed", () => {
  const now = new Date("2026-12-16T10:00:00.001Z");

  assert.equal(isLoanOverdue(loan, now), true);
});

test("a returned device is no longer overdue even if it was returned late", () => {
  const returned = {
    ...loan,
    status: "returned",
    returnedAt: "2026-12-16T11:00:00.000Z",
  };
  const now = new Date("2026-12-16T12:00:00.000Z");

  assert.equal(isLoanOverdue(returned, now), false);
});

test("an uncollected reservation is not an overdue loan", () => {
  const now = new Date("2026-12-16T12:00:00.000Z");

  for (const status of ["reserved", "cancelled", "expired"]) {
    assert.equal(isLoanOverdue({ status }, now), false, status);
  }
});
