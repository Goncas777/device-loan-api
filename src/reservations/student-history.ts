import type { Container } from "@azure/cosmos";

export type HistoryEntry = {
  id: string;
  modelId: string;
  deviceId: string;
  status: "reserved" | "cancelled" | "collected" | "returned" | "expired";
  reservedAt: string;
  expiresAt: string;
  cancelledAt?: string;
  collectedAt?: string;
  dueAt?: string;
  returnedAt?: string;
};

export async function getStudentHistory(
  container: Container,
  poolId: string,
  studentId: string,
): Promise<HistoryEntry[]> {
  const { resources } = await container.items
    .query<HistoryEntry>(
      {
        query: `
          SELECT c.id, c.modelId, c.deviceId, c.status, c.reservedAt,
                 c.expiresAt, c.cancelledAt, c.collectedAt, c.dueAt, c.returnedAt
          FROM c
          WHERE c.type = "reservation" AND c.studentId = @studentId
          ORDER BY c.reservedAt DESC
        `,
        parameters: [{ name: "@studentId", value: studentId }],
      },
      { partitionKey: poolId },
    )
    .fetchAll();

  return resources;
}
