const assert = require("node:assert/strict");
const test = require("node:test");
const {
  buildReturnBatch,
} = require("../dist/src/reservations/reservation-batch.js");

test("a return records the timestamp, releases the device and guards the marker before deleting it", () => {
  const reservation = { id: "loan", _etag: "reservation-version" };
  const device = { id: "dell-001", _etag: "device-version" };
  const marker = { id: "active-student:test", _etag: "marker-version" };
  const returnedAt = "2026-12-16T10:00:00.000Z";

  assert.deepEqual(buildReturnBatch(reservation, device, marker, returnedAt), [
    {
      operationType: "Patch",
      id: "loan",
      ifMatch: "reservation-version",
      resourceBody: {
        operations: [
          { op: "set", path: "/status", value: "returned" },
          { op: "set", path: "/returnedAt", value: "2026-12-16T10:00:00.000Z" },
        ],
      },
    },
    {
      operationType: "Patch",
      id: "dell-001",
      ifMatch: "device-version",
      resourceBody: {
        operations: [{ op: "set", path: "/status", value: "available" }],
      },
    },
    {
      operationType: "Patch",
      id: "active-student:test",
      ifMatch: "marker-version",
      resourceBody: {
        operations: [{ op: "remove", path: "/reservationId" }],
      },
    },
    { operationType: "Delete", id: "active-student:test" },
  ]);
});
