import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { CosmosClient } from "@azure/cosmos";
import { AzureCliCredential } from "@azure/identity";
import settings from "../local.settings.json" with { type: "json" };
import { reserveDevice } from "../dist/src/reservations/reserve-device.js";
import { cancelReservation } from "../dist/src/reservations/cancel-reservation.js";
import { findAvailableDevice } from "../dist/src/reservations/find-available-device.js";
import { createReservationRecord } from "../dist/src/reservations/reservation.js";
import {
  activeStudentId,
  buildReservationBatch,
} from "../dist/src/reservations/reservation-batch.js";

const { COSMOS_ENDPOINT, COSMOS_DATABASE } = settings.Values;
const client = new CosmosClient({
  endpoint: COSMOS_ENDPOINT,
  aadCredentials: new AzureCliCredential(),
});
const container = client.database(COSMOS_DATABASE).container("loan-state");

const poolId = `reservation-check-${randomUUID()}`;
const modelId = "test-dell";
const deviceId = "test-dell-001";

try {
  await container.items.create({
    id: deviceId,
    modelId,
    poolId,
    type: "device",
    status: "available",
  });

  const candidate = await findAvailableDevice(container, poolId, modelId);
  assert.ok(candidate, "Expected to find the test device before reserving it");
  const result = await reserveDevice(
    container,
    poolId,
    modelId,
    "test-student",
  );
  assert.equal(result.outcome, "reserved", JSON.stringify(result));
  assert.equal(result.reservation.deviceId, deviceId);

  const { resource: device } = await container.item(deviceId, poolId).read();
  assert.equal(device.status, "reserved");

  console.log("OK: reservation saved and device marked as reserved");
  const secondReservation = createReservationRecord({
    id: randomUUID(),
    studentId: "another-test-student",
    modelId,
    deviceId: candidate.id,
    reservedAt: new Date(),
  });

  const operations = buildReservationBatch(
    poolId,
    secondReservation,
    candidate._etag,
  );

  let statuses;

  try {
    const { result } = await container.items.batch(operations, poolId);
    statuses = result.map((operation) => operation.statusCode);
  } catch (error) {
    const failure = error.cause ?? error;
    if (Number(failure.code) !== 412) {
      throw error;
    }

    statuses = [412];
  }

  assert.ok(statuses.includes(412), `Expected 412, got ${statuses.join(", ")}`);

  const { resources: leftovers } = await container.items
    .query({
      query: `
    SELECT c.id FROM c
    WHERE c.poolId = @poolId
      AND (c.id = @reservationId OR c.reservationId = @reservationId)
  `,
      parameters: [
        { name: "@poolId", value: poolId },
        { name: "@reservationId", value: secondReservation.id },
      ],
    })
    .fetchAll();

  assert.equal(leftovers.length, 0);
  console.log(
    "OK: stale device version rejected and second reservation rolled back",
  );
  const ipadModelId = "test-ipad";
  const ipadDeviceId = "test-ipad-001";

  await container.items.create({
    id: ipadDeviceId,
    modelId: ipadModelId,
    poolId,
    type: "device",
    status: "available",
  });
  const duplicate = await reserveDevice(
    container,
    poolId,
    ipadModelId,
    "test-student",
  );

  assert.equal(duplicate.outcome, "rejected", JSON.stringify(duplicate));
  assert.ok(
    duplicate.operationStatuses.includes(409),
    `Expected 409, got ${duplicate.operationStatuses.join(", ")}`,
  );

  const { resource: ipad } = await container.item(ipadDeviceId, poolId).read();
  assert.equal(ipad.status, "available");

  console.log(
    "OK: student cannot reserve another model while a reservation is active",
  );

  const { id, studentId } = result.reservation;
  const marker = container.item(activeStudentId(studentId), poolId);
  const denied = await cancelReservation(container, poolId, id, "another-test-student");
  assert.equal(denied.outcome, "not-found");
  assert.equal((await marker.read()).resource.reservationId, id);

  const cancelled = await cancelReservation(container, poolId, id, studentId);
  assert.equal(cancelled.outcome, "cancelled");
  const { resource: history } = await container.item(id, poolId).read();
  assert.equal(history.status, "cancelled");
  assert.equal(history.deviceId, deviceId);
  assert.ok(Number.isFinite(Date.parse(history.cancelledAt)));
  assert.equal((await container.item(deviceId, poolId).read()).resource.status, "available");
  assert.equal((await marker.read()).statusCode, 404);
  console.log("OK: cancellation preserved history and released the device and student");

  const next = await reserveDevice(container, poolId, modelId, studentId);
  assert.equal(next.outcome, "reserved");
  assert.equal(next.reservation.deviceId, deviceId);
  const repeated = await cancelReservation(container, poolId, id, studentId);
  assert.equal(repeated.outcome, "conflict");
  assert.equal((await marker.read()).resource.reservationId, next.reservation.id);
  assert.equal((await container.item(deviceId, poolId).read()).resource.status, "reserved");
  console.log("OK: repeating a cancellation did not release a newer reservation");
} finally {
  const { resources } = await container.items
    .query({
      query: "SELECT c.id FROM c WHERE c.poolId = @poolId",
      parameters: [{ name: "@poolId", value: poolId }],
    })
    .fetchAll();

  for (const { id } of resources) {
    await container.item(id, poolId).delete();
  }
}
