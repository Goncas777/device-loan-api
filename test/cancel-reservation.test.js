const assert = require("node:assert/strict");
const test = require("node:test");
const {
  cancelReservation,
} = require("../dist/src/reservations/cancel-reservation.js");
const {
  activeStudentId,
} = require("../dist/src/reservations/reservation-batch.js");

const {
  handleCancelReservation,
} = require("../dist/src/reservations/cancel-reservation-handler.js");

const studentId = "test-student";
const markerId = activeStudentId(studentId);

function cancellationFixture() {
  const reservation = {
    id: "reservation-1",
    type: "reservation",
    studentId,
    deviceId: "dell-001",
    modelId: "dell",
    status: "reserved",
    expiresAt: "2099-01-01T00:00:00.000Z",
    _etag: "reservation-version",
  };
  const marker = {
    id: markerId,
    type: "active-student",
    studentId,
    reservationId: reservation.id,
    _etag: "marker-version",
  };
  const device = {
    id: reservation.deviceId,
    type: "device",
    modelId: reservation.modelId,
    status: "reserved",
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
    items: { batch: () => assert.fail("Unexpected cancellation write") },
  };
  function cancel(id = reservation.id, student = studentId) {
    return cancelReservation(container, "test-pool", id, student);
  }
  return { container, reservation, device, marker, cancel };
}

test("missing, non-reservation and other students' documents are not exposed", async () => {
  const { cancel, reservation, marker } = cancellationFixture();
  assert.equal((await cancel("missing")).outcome, "not-found");
  assert.equal((await cancel(marker.id)).outcome, "not-found");
  const other = await cancel(reservation.id, "another-student");
  assert.equal(other.outcome, "not-found");
});

test("an old cancellation cannot remove the marker of a newer reservation", async () => {
  const { cancel, marker } = cancellationFixture();
  marker.reservationId = "reservation-2";
  const result = await cancel();
  assert.equal(result.outcome, "conflict");
});

test("a collected device cannot be released by a cancellation", async () => {
  const { cancel, device } = cancellationFixture();
  device.status = "collected";
  const result = await cancel();
  assert.equal(result.outcome, "conflict");
});

test("a stale version reported by Cosmos is a cancellation conflict", async () => {
  const { container, cancel } = cancellationFixture();
  container.items.batch = async () => {
    throw new Error("Batch request error", { cause: { code: 412 } });
  };
  const result = await cancel();
  assert.equal(result.outcome, "conflict");
});

test("a stale marker aborts the batch even if the device version still matches", async () => {
  const { container, cancel, reservation, device, marker } = cancellationFixture();
  container.items.batch = async (operations, poolId) => {
    assert.equal(poolId, "test-pool");
    const patches = operations.filter((op) => op.operationType === "Patch");
    for (const doc of [reservation, device, marker]) {
      assert.equal(patches.find((op) => op.id === doc.id)?.ifMatch, doc._etag);
    }
    return { result: [424, 424, 412, 424].map((statusCode) => ({ statusCode })) };
  };
  assert.equal((await cancel()).outcome, "conflict");
});

async function cancelAsOwner(container, reservation) {
  const request = { params: { id: reservation.id } };
  const authenticate = async () => ({
    id: studentId,
    role: "student",
    permissions: ["cancel:reservations"],
  });

  return handleCancelReservation(request, authenticate, () => ({ container }), "test-pool");
}

test("the owner receives 204 after the cancellation batch succeeds", async () => {
  const { container, reservation } = cancellationFixture();
  container.items.batch = async (operations) => ({
    result: operations.map(() => ({ statusCode: 200 })),
  });

  const response = await cancelAsOwner(container, reservation);

  assert.equal(response.status, 204);
});

test("the owner receives 409 if the reservation has expired", async () => {
  const { container, reservation } = cancellationFixture();
  reservation.expiresAt = "2020-01-01T00:00:00.000Z";

  const response = await cancelAsOwner(container, reservation);

  assert.equal(response.status, 409);
});
