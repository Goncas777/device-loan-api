import type { Container } from "@azure/cosmos";
import { isLoanOverdue } from "./is-loan-overdue";
import type { HistoryEntry } from "./student-history";

type StaffHistoryEntry = HistoryEntry & { studentId: string };

export async function getStaffHistory(
  container: Container,
  poolId: string,
  now = new Date(),
) {
  const { resources } = await container.items
    .query<StaffHistoryEntry>(
      `
        SELECT c.id, c.studentId, c.modelId, c.deviceId, c.status, c.reservedAt,
               c.expiresAt, c.cancelledAt, c.collectedAt, c.dueAt, c.returnedAt
        FROM c
        WHERE c.type = "reservation"
        ORDER BY c.reservedAt DESC
      `,
      { partitionKey: poolId },
    )
    .fetchAll();

  return resources.map((entry) => ({
    ...entry,
    overdue: isLoanOverdue(entry, now),
  }));
}
