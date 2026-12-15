const assert = require("node:assert/strict");
const test = require("node:test");
const {
  getStaffHistory,
} = require("../dist/src/reservations/staff-history.js");

test("staff history includes all students in the pool and flags overdue loans", async () => {
  const now = new Date("2026-12-15T12:00:00.000Z");
  const dueAt = "2026-12-15T10:00:00.000Z";
  const reservation = { id: "latest", studentId: "a", status: "reserved" };
  const loan = { id: "loan", studentId: "b", status: "collected", dueAt };
  const returned = {
    id: "previous",
    studentId: "a",
    status: "returned",
    dueAt,
    returnedAt: "2026-12-15T11:00:00.000Z",
  };
  const container = {
    items: {
      query(sql, options) {
        assert.equal(options.partitionKey, "test-campus");
        assert.match(sql, /SELECT c\.id, c\.studentId,/);
        assert.match(sql, /WHERE c\.type = "reservation"\s+ORDER BY c\.reservedAt DESC/);
        return { fetchAll: async () => ({ resources: [reservation, loan, returned] }) };
      },
    },
  };

  const result = await getStaffHistory(container, "test-campus", now);
  assert.deepEqual(result, [
    { ...reservation, overdue: false },
    { ...loan, overdue: true },
    { ...returned, overdue: false },
  ]);
});

test("staff history is empty when the pool has no reservations", async () => {
  const container = {
    items: {
      query: () => ({ fetchAll: async () => ({ resources: [] }) }),
    },
  };

  assert.deepEqual(await getStaffHistory(container, "test-campus"), []);
});
