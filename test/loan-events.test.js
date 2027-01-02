const assert = require("node:assert/strict");
const test = require("node:test");
const { withLoanEvent } = require("../dist/src/loan-events.js");

const request = { params: { id: "booking-1" } };
const loan = { studentId: "test-student", deviceId: "test-1", modelId: "test" };

async function checkPublishing(t, env) {
  const original = process.env;
  t.after(() => { process.env = original; });
  process.env = env;
  const refs = new Set();
  for (const details of [
    { type: "collected", collectedAt: "2026-12-01T10:00:00Z", dueAt: "2026-12-03T10:00:00Z" },
    { type: "returned", returnedAt: "2026-12-02T09:00:00Z" },
  ]) {
    for (const status of [204, 401, 403, 404, 409, 500]) {
      const route = withLoanEvent("test", async () => ({ status, loan: { ...loan, ...details } }));
      const extraOutputs = new Map();
      assert.deepEqual(await route.handler(request, { extraOutputs }), { status });
      assert.equal(extraOutputs.size, status === 204 ? 1 : 0);
      if (status === 204) {
        const { studentRef, ...message } = JSON.parse(extraOutputs.get(route.extraOutputs[0]));
        assert.match(studentRef, /^[a-f0-9]{16}$/);
        refs.add(studentRef);
        assert.deepEqual(message, { ...details, deviceId: "test-1", modelId: "test", poolId: "test", reservationId: "booking-1" });
      }
    }
  }
  assert.equal(refs.size, 1);
}

test("the Azurite connection publishes only successful loan events", async t => {
  await checkPublishing(t, { LOAN_QUEUE_STORAGE: "UseDevelopmentStorage=true" });
});

test("the managed identity queue connection publishes only successful loan events", async t => {
  await checkPublishing(t, {
    LOAN_QUEUE_STORAGE__queueServiceUri: "https://teststorage.queue.core.windows.net",
    LOAN_QUEUE_STORAGE__credential: "managedidentity",
    LOAN_QUEUE_STORAGE__clientId: "test-client",
  });
});

test("without queue settings the API still responds without exposing loan data", async () => {
  delete process.env.LOAN_QUEUE_STORAGE;
  const route = withLoanEvent("test", async () => ({ status: 204, loan }));
  assert.deepEqual(await route.handler(request, {}), { status: 204 });
});
