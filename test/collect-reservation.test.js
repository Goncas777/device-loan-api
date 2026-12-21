const assert = require("node:assert/strict");
const test = require("node:test");
const {
  collectReservation,
} = require("../dist/src/reservations/collect-reservation.js");
const {
  activeStudentId,
} = require("../dist/src/reservations/reservation-batch.js");

const {
  handleCollectReservation,
} = require("../dist/src/reservations/collect-reservation-handler.js");

function collectionFixture() {
  const reservation = {
    id: "reservation-1",
    type: "reservation",
    studentId: "test-student",
    deviceId: "dell-001",
    modelId: "dell",
    status: "reserved",
    expiresAt: "2099-01-01T00:00:00.000Z",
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
    items: { batch: () => assert.fail("Unexpected collection write") },
  };
  function collect(id = reservation.id) {
    return collectReservation(container, "test-pool", id);
  }
  return { container, reservation, device, marker, collect };
}

test("collection updates the loan and device and keeps the same student marker", async () => {
  const { container, collect, reservation, device, marker } = collectionFixture();
  const start = Date.now();
  container.items.batch = async (operations, poolId) => {
    assert.equal(poolId, "test-pool");
    assert.equal(operations.length, 3);
    for (const doc of [reservation, device, marker]) {
      const patch = operations.find((op) => op.id === doc.id);
      assert.equal(patch.operationType, "Patch");
      assert.equal(patch.ifMatch, doc._etag);
      for (const change of patch.resourceBody.operations) {
        assert.ok(["set", "replace"].includes(change.op));
        doc[change.path.slice(1)] = change.value;
      }
    }
    return { result: operations.map(() => ({ statusCode: 200 })) };
  };

  assert.equal((await collect()).outcome, "collected");
  assert.equal(reservation.status, "collected");
  assert.equal(device.status, "on-loan");
  assert.equal(marker.reservationId, reservation.id);
  const collected = Date.parse(reservation.collectedAt);
  assert.ok(collected >= start && collected <= Date.now());
  assert.equal(Date.parse(reservation.dueAt) - collected, 48 * 60 * 60 * 1000);

  container.items.batch = () => assert.fail("Duplicate collection");
  assert.equal((await collect()).outcome, "conflict");
});

test("missing and non-reservation documents are not found", async () => {
  const { collect, device } = collectionFixture();
  assert.equal((await collect("missing")).outcome, "not-found");
  assert.equal((await collect(device.id)).outcome, "not-found");
});

test("an expired or cancelled reservation cannot start a loan", async () => {
  const { collect, reservation } = collectionFixture();
  reservation.status = "cancelled";
  assert.equal((await collect()).outcome, "conflict");
  reservation.status = "reserved";
  reservation.expiresAt = "2000-01-01T00:00:00.000Z";
  assert.equal((await collect()).outcome, "conflict");
});

test("collection refuses a marker linked to another reservation", async () => {
  const { collect, marker } = collectionFixture();
  marker.reservationId = "reservation-2";
  assert.equal((await collect()).outcome, "conflict");
});

test("collection requires a reserved device of the correct model", async () => {
  const { collect, device } = collectionFixture();
  device.status = "available";
  assert.equal((await collect()).outcome, "conflict");
  device.status = "reserved";
  device.modelId = "ipad";
  assert.equal((await collect()).outcome, "conflict");
});

test("collection handles stale versions in batch results and SDK errors", async () => {
  const { container, collect } = collectionFixture();
  container.items.batch = async () => ({
    result: [424, 424, 412].map((statusCode) => ({ statusCode })),
  });
  assert.equal((await collect()).outcome, "conflict");

  container.items.batch = async () => {
    throw new Error("Batch request error", { cause: { code: 412 } });
  };
  assert.equal((await collect()).outcome, "conflict");
});

test("incomplete results and unexpected errors cannot report collection success", async () => {
  const { container, collect } = collectionFixture();
  container.items.batch = async () => ({ result: [{ statusCode: 200 }] });
  await assert.rejects(collect(), /Collection batch failed/);

  container.items.batch = async () => {
    throw new Error("Connection failed");
  };
  await assert.rejects(collect(), /Connection failed/);
});

test("staff can record a collection only once", async () => {
  const { container, reservation } = collectionFixture();
  const request = { params: { id: reservation.id } };
  const authenticate = async () => ({
    id: "auth0|staff-1",
    role: "staff",
    permissions: ["collect:devices"],
  });
  const collect = () =>
    handleCollectReservation(request, authenticate, () => ({ container }), "test-pool");

  container.items.batch = async (operations) => {
    const patch = operations.find((op) => op.id === reservation.id);
    const status = patch.resourceBody.operations.find((change) => change.path === "/status");
    reservation.status = status.value;
    return { result: operations.map(() => ({ statusCode: 200 })) };
  };

  assert.equal((await collect()).status, 204);
  assert.equal((await collect()).status, 409);
});
