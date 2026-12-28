import type { Container } from "@azure/cosmos";
import { releaseReservation } from "./release-reservation";

export async function expireReservations(container: Container, poolId: string, now = new Date()) {
  const { resources } = await container.items
    .query<{ id: string; studentId: string }>(
      {
        query: `SELECT c.id, c.studentId FROM c
                WHERE c.type = "reservation" AND c.status = "reserved"
                  AND c.expiresAt <= @now`,
        parameters: [{ name: "@now", value: now.toISOString() }],
      },
      { partitionKey: poolId },
    )
    .fetchAll();

  let expired = 0;
  let failed = 0;
  for (const { id, studentId } of resources) {
    try {
      const result = await releaseReservation(container, poolId, id, studentId, "expired", now);
      if (result.outcome === "expired") expired++;
    } catch (error) {
      // A failure on one booking should not block other students.
      failed++;
      console.error("Could not expire reservation", id, error.code);
    }
  }

  if (failed) throw new Error(`Failed to expire ${failed} reservation(s)`);
  return { expired, skipped: resources.length - expired };
}
