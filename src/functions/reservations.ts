import { app } from "@azure/functions";
import { readReservationModelId } from "../reservations/read-reservation-model-id";

app.http("reservations", {
  methods: ["POST"],
  authLevel: "function",
  handler: async (request) => {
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

    return {
      status: 501,
      jsonBody: { message: "Reservation creation pending", modelId },
    };
  },
});