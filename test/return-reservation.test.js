const assert = require("node:assert/strict");
const test = require("node:test");
const {
  activeStudentId,
} = require("../dist/src/reservations/reservation-batch.js");
const {
  returnReservation,
} = require("../dist/src/reservations/return-reservation.js");

const {
  handleReturnReservation,
} = require("../dist/src/reservations/return-reservation-handler.js");

function returnFixture() {
  const reservation = {
    id: "loan",
    type: "reservation",
    studentId: "test-student",
    deviceId: "dell-001",
    modelId: "dell",
    status: "collected",
    dueAt: "2000-01-03T10:00:00.000Z",
    _etag: "reservation-version",
  };
  const marker = {
    id: activeStudentId(reservation.studentId),
    type: "active-student",
    studentId: reservation.studentId,
    reservationId: reservation.id,
    _etag: "marker-version",
  };
  const device = {
    id: reservation.deviceId,
    type: "device",
    modelId: reservation.modelId,
    status: "on-loan",
    _etag: "device-version",
  };
  const documents = [reservation, marker, device];
  const container = {
    item(id, poolId) {
      assert.equal(poolId, "test-pool");
      return {
        async read() {
          return { resource: documents.find((doc) => doc.id === id) };
        },
      };
    },
    items: { batch: () => assert.fail("Unexpected return write") },
  };
  function recordReturn(id = reservation.id) {
    return returnReservation(container, "test-pool", id);
  }
  return { container, reservation, device, marker, recordReturn };
}

test("an overdue loan can be returned", async () => {
  const { container, reservation, recordReturn } = returnFixture();
  let batches = 0;
  container.items.batch = async (operations, poolId) => {
    batches++;
    assert.equal(poolId, "test-pool");
    assert.equal(operations[0].id, reservation.id);
    const changes = operations[0].resourceBody.operations;
    assert.equal(changes.find((change) => change.path === "/status").value, "returned");
    const returnedAt = changes.find((change) => change.path === "/returnedAt").value;
    assert.ok(Date.parse(returnedAt) > Date.parse(reservation.dueAt));
    return { result: operations.map(() => ({ statusCode: 200 })) };
  };

  assert.equal((await recordReturn()).outcome, "returned");
  assert.equal(batches, 1);
});

test("return requires an existing reservation document", async () => {
  const { device, recordReturn } = returnFixture();
  assert.equal((await recordReturn("missing")).outcome, "not-found");
  assert.equal((await recordReturn(device.id)).outcome, "not-found");
});

test("a loan must have been collected and cannot be returned twice", async () => {
  const { reservation, recordReturn } = returnFixture();
  for (const status of ["reserved", "cancelled", "expired", "returned"]) {
    reservation.status = status;
    assert.equal((await recordReturn()).outcome, "conflict", status);
  }
});

test("a return cannot remove the marker of another loan", async () => {
  const { marker, recordReturn } = returnFixture();
  marker.reservationId = "another-loan";
  assert.equal((await recordReturn()).outcome, "conflict");
});

test("a return requires an on-loan device of the correct model", async () => {
  const { device, recordReturn } = returnFixture();
  device.status = "available";
  assert.equal((await recordReturn()).outcome, "conflict");
  device.status = "on-loan";
  device.modelId = "ipad";
  assert.equal((await recordReturn()).outcome, "conflict");
});

test("a stale version is reported as a return conflict", async () => {
  const { container, recordReturn } = returnFixture();
  container.items.batch = async () => ({
    result: [424, 424, 412, 424].map((statusCode) => ({ statusCode })),
  });
  assert.equal((await recordReturn()).outcome, "conflict");

  container.items.batch = async () => {
    throw new Error("Batch request error", { cause: { code: 412 } });
  };
  assert.equal((await recordReturn()).outcome, "conflict");
});

test("incomplete results and unexpected errors cannot report a successful return", async () => {
  const { container, recordReturn } = returnFixture();
  container.items.batch = async () => ({ result: [{ statusCode: 200 }] });
  await assert.rejects(recordReturn(), /Return batch failed/);

  container.items.batch = async () => {
    throw new Error("Connection failed");
  };
  await assert.rejects(recordReturn(), /Connection failed/);
});

test("staff can record an overdue return only once", async () => {
  const { container, reservation } = returnFixture();
  const request = { params: { id: reservation.id } };
  const authenticate = async () => ({
    id: "auth0|staff-1",
    role: "staff",
    permissions: ["return:devices"],
  });
  const recordReturn = () =>
    handleReturnReservation(request, authenticate, () => ({ container }), "test-pool");

  container.items.batch = async (operations) => {
    const patch = operations.find((op) => op.id === reservation.id);
    const status = patch.resourceBody.operations.find((change) => change.path === "/status");
    reservation.status = status.value;
    return { result: operations.map(() => ({ statusCode: 200 })) };
  };

  assert.equal((await recordReturn()).status, 204);
  assert.equal(reservation.status, "returned");
  assert.equal((await recordReturn()).status, 409);
});
