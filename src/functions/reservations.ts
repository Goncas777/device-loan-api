import { app } from "@azure/functions";
import { readReservationModelId } from "../reservations/read-reservation-model-id";
import { getCosmosDatabase } from "../data/cosmos-database";
import { reserveDevice } from "../reservations/reserve-device";

app.http("reservations", {
  methods: ["POST"],
  authLevel: "function",
  handler: async (request, context) => {
    let body: unknown;

    try {
      body = await request.json();
    } catch {
      return { status: 400, jsonBody: { error: "Invalid JSON" } };
    }

    const modelId = readReservationModelId(body);

    if (modelId === undefined) {
      return { status: 400, jsonBody: { error: "modelId is required" } };
    }

    const localTestEnabled =
      process.env.AZURE_FUNCTIONS_ENVIRONMENT === "Development" &&
      process.env.RESERVATIONS_LOCAL_TEST === "1" &&
      !process.env.WEBSITE_INSTANCE_ID;

    if (!localTestEnabled) {
      return {
        status: 503,
        jsonBody: { error: "Local reservation test is disabled" },
      };
    }

    const database = getCosmosDatabase();

    if (!database) {
      context.error("COSMOS_ENDPOINT or COSMOS_DATABASE is missing.");
      return {
        status: 500,
        jsonBody: { error: "Reservation service unavailable" },
      };
    }

    const result = await reserveDevice(
      database.container("loan-state"),
      "main-campus",
      modelId,
      "http-test-student",
    );

    if (result.outcome === "reserved") {
      return { status: 201, jsonBody: result.reservation };
    }

    if (
      result.outcome === "unavailable" ||
      result.operationStatuses.some(
        (status) => status === 409 || status === 412,
      )
    ) {
      return { status: 409, jsonBody: { error: "Reservation conflict" } };
    }

    context.error("Reservation batch failed", result.operationStatuses);
    return { status: 500, jsonBody: { error: "Reservation failed" } };
  },
});
