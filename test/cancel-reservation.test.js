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

const { expireReservations } = require("../dist/src/reservations/expire-reservations");
const deadline = new Date("2026-12-27T10:00:00.000Z");

function expiryFixture() {
  const fixture = cancellationFixture();
  const { container, reservation } = fixture;
  reservation.expiresAt = deadline.toISOString();
  const candidates = [{ id: reservation.id, studentId }];
  container.items.query = (statement, options) => {
    assert.equal(options.partitionKey, "test-pool");
    assert.match(statement.query, /c.status = "reserved"/);
    assert.match(statement.query, /c.expiresAt <= @now/);
    assert.equal(statement.parameters[0].value, deadline.toISOString());
    return { fetchAll: async () => ({ resources: candidates }) };
  };
  const expire = () => expireReservations(container, "test-pool", deadline);
  return { ...fixture, expire, candidates };
}

test("expiry releases the device and student together at the collection deadline", async () => {
  const { expire, container, reservation, device, marker } = expiryFixture();
  container.items.batch = async (operations, pool) => {
    assert.equal(pool, "test-pool");
    const [booking, release, guard, remove] = operations;
    assert.equal(booking.id, reservation.id);
    assert.equal(booking.ifMatch, reservation._etag);
    assert.deepEqual(booking.resourceBody.operations, [
      { op: "set", path: "/status", value: "expired" },
      { op: "set", path: "/expiredAt", value: deadline.toISOString() },
    ]);
    assert.equal(release.id, device.id);
    assert.equal(release.ifMatch, device._etag);
    assert.equal(release.resourceBody.operations[0].value, "available");
    assert.equal(guard.id, marker.id);
    assert.equal(guard.ifMatch, marker._etag);
    assert.deepEqual(remove, { operationType: "Delete", id: marker.id });
    reservation.status = "expired";
    return { result: operations.map(() => ({ statusCode: 200 })) };
  };
  assert.deepEqual(await expire(), { expired: 1, skipped: 0 });
  assert.deepEqual(await expire(), { expired: 0, skipped: 1 });
});

test("expiry rechecks deadlines and ignores collected and closed reservations", async () => {
  const { reservation, expire } = expiryFixture();
  for (const status of ["collected", "cancelled", "returned", "expired"]) {
    reservation.status = status;
    assert.equal((await expire()).skipped, 1);
  }
  reservation.status = "reserved";
  for (const expiresAt of [new Date(deadline.getTime() + 1).toISOString(), "invalid"]) {
    reservation.expiresAt = expiresAt;
    assert.equal((await expire()).skipped, 1);
  }
});

test("expiry cannot release a newer reservation or a device already on loan", async () => {
  const { marker, device, reservation, expire } = expiryFixture();
  marker.reservationId = "new-booking";
  assert.equal((await expire()).skipped, 1);
  marker.reservationId = reservation.id;
  device.status = "on-loan";
  assert.equal((await expire()).skipped, 1);
});

test("a concurrent change aborts expiry without overwriting the new state", async () => {
  const { container, expire } = expiryFixture();
  container.items.batch = async () => ({
    result: [412, 424, 424, 424].map(statusCode => ({ statusCode })),
  });
  assert.deepEqual(await expire(), { expired: 0, skipped: 1 });
});
