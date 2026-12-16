import { app } from "@azure/functions";
import { getCosmosDatabase } from "../data/cosmos-database";

app.http("models", {
  methods: ["GET"],
  authLevel: "anonymous",
  handler: async (_request, context) => {
    const database = getCosmosDatabase();

    if (!database) {
      context.error("COSMOS_ENDPOINT or COSMOS_DATABASE is missing.");
      return { status: 500, jsonBody: { error: "Catalogue unavailable" } };
    }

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
