import { CosmosClient } from "@azure/cosmos";
import { app } from "@azure/functions";
import { AzureCliCredential } from "@azure/identity";

let client: CosmosClient | undefined;

app.http("models", {
  methods: ["GET"],
  authLevel: "anonymous",
  handler: async (_request, context) => {
    const endpoint = process.env.COSMOS_ENDPOINT;
    const databaseName = process.env.COSMOS_DATABASE;

    if (!endpoint || !databaseName) {
      context.error("COSMOS_ENDPOINT or COSMOS_DATABASE is missing.");
      return { status: 500, jsonBody: { error: "Catalogue unavailable" } };
    }

    client ??= new CosmosClient({
      endpoint,
      aadCredentials: new AzureCliCredential(),
    });

    const database = client.database(databaseName);

    const { resources: models } = await database
      .container("models")
      .items.query("SELECT c.id, c.brand, c.model, c.category FROM c")
      .fetchAll();

    const { resources: availability } = await database
      .container("loan-state")
      .items.query<{ modelId: string; availableCount: number }>(
        `
        SELECT c.modelId, COUNT(1) AS availableCount
        FROM c
        WHERE c.poolId = "main-campus"
          AND c.type = "device"
          AND c.status = "available"
        GROUP BY c.modelId
      `,
      )
      .fetchAll();

    const countsByModel = new Map(
      availability.map(({ modelId, availableCount }) => [
        modelId,
        availableCount,
      ]),
    );

    return {
      status: 200,
      jsonBody: {
        models: models.map((model) => ({
          ...model,
          availableCount: countsByModel.get(model.id) ?? 0,
        })),
      },
    };
  },
});
