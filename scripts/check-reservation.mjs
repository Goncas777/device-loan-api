import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { CosmosClient } from "@azure/cosmos";
import { AzureCliCredential } from "@azure/identity";
import settings from "../local.settings.json" with { type: "json" };
import { reserveDevice } from "../dist/src/reservations/reserve-device.js";
import { cancelReservation } from "../dist/src/reservations/cancel-reservation.js";
import { collectReservation } from "../dist/src/reservations/collect-reservation.js";
import { returnReservation } from "../dist/src/reservations/return-reservation.js";
import { getStaffHistory } from "../dist/src/reservations/staff-history.js";
import { getStudentHistory } from "../dist/src/reservations/student-history.js";
import { calculateLoanDueDate } from "../dist/src/reservations/loan-due-date.js";
import { findAvailableDevice } from "../dist/src/reservations/find-available-device.js";
import { createReservationRecord } from "../dist/src/reservations/reservation.js";
import {
  activeStudentId,
  buildCollectionBatch,
  buildReservationBatch,
  buildReturnBatch,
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

async function assertStaleBatch(operations) {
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
}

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

  await assertStaleBatch(operations);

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

  const loanId = next.reservation.id;
  const loanItem = container.item(loanId, poolId);
  const dellItem = container.item(deviceId, poolId);
  const { resource: reservedLoan } = await loanItem.read();
  const { resource: reservedDell } = await dellItem.read();
  const { resource: originalMarker } = await marker.read();
  const collectedAt = new Date();
  const dueAt = calculateLoanDueDate(collectedAt);
  const staleCollection = buildCollectionBatch(
    reservedLoan,
    reservedDell,
    originalMarker,
    collectedAt.toISOString(),
    dueAt.toISOString(),
  );

  // Change the marker after reading it to reproduce a concurrent update.
  await marker.patch([
    { op: "set", path: "/testRevision", value: 1 },
  ]);
  assert.notEqual((await marker.read()).resource._etag, originalMarker._etag);
  await assertStaleBatch(staleCollection);
  const { resource: afterConflict } = await loanItem.read();
  assert.equal(afterConflict.status, "reserved");
  assert.equal(afterConflict.collectedAt, undefined);
  assert.equal(afterConflict.dueAt, undefined);
  assert.equal((await dellItem.read()).resource.status, "reserved");
  assert.equal((await marker.read()).resource.reservationId, loanId);
  console.log("OK: stale marker rejected and collection rolled back");

  const collected = await collectReservation(container, poolId, loanId);
  assert.equal(collected.outcome, "collected");

  const { resource: loan } = await loanItem.read();
  assert.equal(loan.status, "collected");
  assert.equal(loan.deviceId, deviceId);
  assert.equal(loan.expiresAt, reservedLoan.expiresAt);
  assert.ok(Number.isFinite(Date.parse(loan.collectedAt)));
  assert.equal(Date.parse(loan.dueAt) - Date.parse(loan.collectedAt), 172_800_000);
  assert.equal((await dellItem.read()).resource.status, "on-loan");
  assert.equal((await marker.read()).resource.reservationId, loanId);
  console.log("OK: collection recorded a 48-hour loan and kept the student marker");

  const repeatedCollection = await collectReservation(container, poolId, loanId);
  assert.equal(repeatedCollection.outcome, "conflict");
  const cancelAfterCollection = await cancelReservation(container, poolId, loanId, studentId);
  assert.equal(cancelAfterCollection.outcome, "conflict");

  const reserveDuringLoan = await reserveDevice(container, poolId, ipadModelId, studentId);
  assert.equal(reserveDuringLoan.outcome, "rejected");
  assert.ok(reserveDuringLoan.operationStatuses.includes(409));
  const { resource: loanAfterRetries } = await loanItem.read();
  assert.equal(loanAfterRetries._etag, loan._etag);
  assert.equal((await marker.read()).resource.reservationId, loanId);
  assert.equal(await findAvailableDevice(container, poolId, modelId), undefined);
  assert.equal((await findAvailableDevice(container, poolId, ipadModelId))?.id, ipadDeviceId);
  console.log("OK: repeat collection, cancellation and another reservation were refused");
  console.log("OK: Dell remained unavailable and iPad remained available");

  // Backdate the loan in this test partition to exercise an overdue return.
  const threeDaysMs = 3 * 24 * 60 * 60 * 1000;
  await loanItem.patch(
    ["reservedAt", "expiresAt", "collectedAt", "dueAt"].map((field) => ({
      op: "set",
      path: `/${field}`,
      value: new Date(Date.parse(loan[field]) - threeDaysMs).toISOString(),
    })),
  );
  const { resource: overdueLoan } = await loanItem.read();
  assert.ok(Date.parse(overdueLoan.dueAt) < Date.now());

  const beforeReturn = await getStaffHistory(container, poolId);
  const overdue = beforeReturn.filter((entry) => entry.overdue);
  assert.deepEqual(overdue.map((entry) => entry.id), [loanId]);
  console.log("OK: staff identified the overdue loan");

  const { resource: loanedDell } = await dellItem.read();
  const { resource: loanMarker } = await marker.read();
  const staleReturn = buildReturnBatch(
    overdueLoan,
    loanedDell,
    loanMarker,
    new Date().toISOString(),
  );
  await marker.patch([{ op: "set", path: "/testRevision", value: 2 }]);
  assert.notEqual((await marker.read()).resource._etag, loanMarker._etag);
  await assertStaleBatch(staleReturn);
  const { resource: stillOnLoan } = await loanItem.read();
  assert.equal(stillOnLoan._etag, overdueLoan._etag);
  assert.equal(stillOnLoan.status, "collected");
  assert.equal(stillOnLoan.returnedAt, undefined);
  assert.equal((await dellItem.read()).resource.status, "on-loan");
  assert.equal((await marker.read()).resource.reservationId, loanId);
  console.log("OK: stale marker rejected and return rolled back");

  const returned = await returnReservation(container, poolId, loanId);
  assert.equal(returned.outcome, "returned");

  const { resource: returnedLoan } = await loanItem.read();
  assert.equal(returnedLoan.status, "returned");
  assert.equal(returnedLoan.studentId, studentId);
  assert.equal(returnedLoan.deviceId, deviceId);
  assert.equal(returnedLoan.collectedAt, overdueLoan.collectedAt);
  assert.equal(returnedLoan.dueAt, overdueLoan.dueAt);
  assert.ok(Date.parse(returnedLoan.returnedAt) > Date.parse(returnedLoan.dueAt));
  assert.equal((await marker.read()).statusCode, 404);
  assert.equal((await findAvailableDevice(container, poolId, modelId))?.id, deviceId);
  assert.equal((await findAvailableDevice(container, poolId, ipadModelId))?.id, ipadDeviceId);
  console.log("OK: overdue return preserved history and released the Dell");

  const afterReturn = await reserveDevice(container, poolId, modelId, studentId);
  assert.equal(afterReturn.outcome, "reserved");
  assert.equal(afterReturn.reservation.deviceId, deviceId);
  const repeatedReturn = await returnReservation(container, poolId, loanId);
  assert.equal(repeatedReturn.outcome, "conflict");
  assert.equal((await loanItem.read()).resource._etag, returnedLoan._etag);
  assert.equal((await marker.read()).resource.reservationId, afterReturn.reservation.id);
  assert.equal((await dellItem.read()).resource.status, "reserved");
  console.log("OK: the student reserved again and repeating the return left it intact");

  const otherStudentId = "another-test-student";
  const other = await reserveDevice(container, poolId, ipadModelId, otherStudentId);
  assert.equal(other.outcome, "reserved");

  const studentHistory = await getStudentHistory(container, poolId, studentId);
  // The returned loan was backdated by three days to simulate a late return.
  assert.deepEqual(
    studentHistory.map((entry) => entry.id),
    [afterReturn.reservation.id, id, loanId],
  );

  const otherHistory = await getStudentHistory(container, poolId, otherStudentId);
  assert.deepEqual(otherHistory.map((entry) => entry.id), [other.reservation.id]);
  console.log("OK: each student sees only their own reservations, newest first");

  const staffHistory = await getStaffHistory(container, poolId);
  assert.deepEqual(
    staffHistory.map((entry) => [entry.id, entry.studentId, entry.status]),
    [
      [other.reservation.id, otherStudentId, "reserved"],
      [afterReturn.reservation.id, studentId, "reserved"],
      [id, studentId, "cancelled"],
      [loanId, studentId, "returned"],
    ],
  );
  assert.ok(staffHistory.every((entry) => entry.overdue === false));
  console.log("OK: staff saw both students' reservations and no overdue loans after return");
} finally {
  const { resources } = await container.items
    .query("SELECT c.id FROM c", { partitionKey: poolId })
    .fetchAll();

  for (const { id } of resources) {
    await container.item(id, poolId).delete();
  }

  const { resources: remaining } = await container.items
    .query("SELECT c.id FROM c", { partitionKey: poolId })
    .fetchAll();
  assert.equal(remaining.length, 0, "Test partition was not emptied");
  console.log("OK: test partition cleaned up");
}
