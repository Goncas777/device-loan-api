const assert = require("node:assert/strict");
const test = require("node:test");
const { reserveDevice } = require("../dist/src/reservations/reserve-device.js");

function reserveWithBatch(batch) {
  const device = { id: "dell-001", _etag: "original-version" };
  const container = {
    items: {
      query: () => ({ fetchAll: async () => ({ resources: [device] }) }),
      batch,
    },
  };

  return reserveDevice(container, "test-campus", "dell", "student");
}

test("a stale device version keeps all the batch status codes", async () => {
  const result = await reserveWithBatch(async () => ({
    result: [{ statusCode: 424 }, { statusCode: 412 }, { statusCode: 424 }],
  }));

  assert.deepEqual(result, { outcome: "rejected", operationStatuses: [424, 412, 424] });
});

test("a conflict thrown by Cosmos rejects the reservation", async () => {
  const result = await reserveWithBatch(async () => {
    throw Object.assign(new Error("Conflict"), { code: 409 });
  });

  assert.deepEqual(result, { outcome: "rejected", operationStatuses: [409] });
});

test("a wrapped version conflict rejects the reservation", async () => {
  const result = await reserveWithBatch(async () => {
    throw new Error("Batch failed", { cause: { code: 412 } });
  });

  assert.deepEqual(result, { outcome: "rejected", operationStatuses: [412] });
});

test("unexpected batch errors reach the caller unchanged", async () => {
  const error = new Error("Batch failed", { cause: { code: 503 } });

  await assert.rejects(reserveWithBatch(async () => {
    throw error;
  }), (failure) => failure === error);
});
