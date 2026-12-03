import type { Container } from "@azure/cosmos";

type AvailableDevice = {
  id: string;
  _etag: string;
};

export async function findAvailableDevice(
  container: Container,
  poolId: string,
  modelId: string,
): Promise<AvailableDevice | undefined> {
  const { resources } = await container.items
    .query<AvailableDevice>({
      query: `
        SELECT TOP 1 c.id, c._etag
        FROM c
        WHERE c.poolId = @poolId
          AND c.modelId = @modelId
          AND c.type = "device"
          AND c.status = "available"
        ORDER BY c.id
      `,
      parameters: [
        { name: "@poolId", value: poolId },
        { name: "@modelId", value: modelId },
      ],
    })
    .fetchAll();

  return resources[0];
}