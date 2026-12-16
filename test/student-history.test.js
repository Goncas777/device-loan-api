const assert = require("node:assert/strict");
const test = require("node:test");
const {
  getStudentHistory,
} = require("../dist/src/reservations/student-history.js");

test("history requests only the student's reservations in the selected pool, newest first", async () => {
  const studentId = "auth0|student-1";
  const history = [
    { id: "latest", status: "reserved" },
    { id: "previous", status: "returned", returnedAt: "2026-12-10T10:00:00.000Z" },
  ];
  const container = {
    items: {
      query(spec, options) {
        assert.equal(options.partitionKey, "test-campus");
        assert.match(spec.query, /WHERE c\.type = "reservation"\s+AND c\.studentId = @studentId/);
        assert.deepEqual(spec.parameters, [{ name: "@studentId", value: studentId }]);
        assert.match(spec.query, /ORDER BY c\.reservedAt DESC/);
        return { fetchAll: async () => ({ resources: history }) };
      },
    },
  };

  const result = await getStudentHistory(container, "test-campus", studentId);
  assert.deepEqual(result, history);
});

test("a student with no reservations gets an empty history", async () => {
  const container = {
    items: {
      query: () => ({ fetchAll: async () => ({ resources: [] }) }),
    },
  };

  const result = await getStudentHistory(container, "test-campus", "new-student");
  assert.deepEqual(result, []);
});
