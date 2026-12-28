import { app } from "@azure/functions";
import { getCosmosDatabase } from "../data/cosmos-database";
import { expireReservations } from "../reservations/expire-reservations";

const poolId = process.env.RESERVATION_EXPIRY_POOL_ID?.trim();

if (poolId) {
  app.timer("expireReservations", {
    schedule: "0 * * * * *",
    handler: async (_timer, context) => {
      const database = getCosmosDatabase();
      if (!database) throw new Error("Missing Cosmos DB configuration");

      const result = await expireReservations(database.container("loan-state"), poolId);
      context.log(`Reservations expired: ${result.expired}, skipped: ${result.skipped}`);
    },
  });
}
