import { app, type InvocationContext } from "@azure/functions";
import { readReservationModelId } from "../reservations/read-reservation-model-id";
import { getCosmosDatabase } from "../data/cosmos-database";
import { reserveDevice } from "../reservations/reserve-device";
import { cancelReservation } from "../reservations/cancel-reservation";
import { collectReservation } from "../reservations/collect-reservation";
import { returnReservation } from "../reservations/return-reservation";
import { handleStudentHistory } from "../reservations/student-history-handler";
import { createRequestAuthenticator } from "../auth/authenticate-request";

const poolId = "main-campus";
const localStudentId = "http-test-student";

function getLocalLoanState(context: InvocationContext) {
  const enabled =
    process.env.AZURE_FUNCTIONS_ENVIRONMENT === "Development" &&
    process.env.RESERVATIONS_LOCAL_TEST === "1" &&
    !process.env.WEBSITE_INSTANCE_ID;

  if (!enabled) {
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

  return { container: database.container("loan-state") };
}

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

    const state = getLocalLoanState(context);
    if (!state.container) {
      return state;
    }

    const result = await reserveDevice(
      state.container,
      poolId,
      modelId,
      localStudentId,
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

const authenticate = createRequestAuthenticator(
  process.env.AUTH0_DOMAIN,
  process.env.AUTH0_AUDIENCE,
);

app.http("studentHistory", {
  methods: ["GET"],
  route: "reservations/me",
  authLevel: "anonymous",
  handler: (request, context) =>
    handleStudentHistory(request, authenticate, () => getLocalLoanState(context), poolId),
});

app.http("cancelReservation", {
  methods: ["POST"],
  route: "reservations/{id:guid}/cancel",
  authLevel: "function",
  handler: async (request, context) => {
    const state = getLocalLoanState(context);
    if (!state.container) {
      return state;
    }

    const result = await cancelReservation(
      state.container,
      poolId,
      request.params.id,
      localStudentId,
    );

    if (result.outcome === "not-found") {
      return { status: 404, jsonBody: { error: "Reservation not found" } };
    }
    if (result.outcome === "conflict") {
      return {
        status: 409,
        jsonBody: { error: "Reservation cannot be cancelled" },
      };
    }

    return { status: 204 };
  },
});

app.http("collectReservation", {
  methods: ["POST"],
  route: "reservations/{id:guid}/collect",
  authLevel: "function",
  handler: async (request, context) => {
    const state = getLocalLoanState(context);
    if (!state.container) {
      return state;
    }

    const result = await collectReservation(
      state.container,
      poolId,
      request.params.id,
    );

    if (result.outcome === "not-found") {
      return { status: 404, jsonBody: { error: "Reservation not found" } };
    }
    if (result.outcome === "conflict") {
      return {
        status: 409,
        jsonBody: { error: "Reservation cannot be collected" },
      };
    }

    return { status: 204 };
  },
});

app.http("returnReservation", {
  methods: ["POST"],
  route: "reservations/{id:guid}/return",
  authLevel: "function",
  handler: async (request, context) => {
    const state = getLocalLoanState(context);
    if (!state.container) {
      return state;
    }

    const result = await returnReservation(
      state.container,
      poolId,
      request.params.id,
    );

    if (result.outcome === "not-found") {
      return { status: 404, jsonBody: { error: "Reservation not found" } };
    }
    if (result.outcome === "conflict") {
      return {
        status: 409,
        jsonBody: { error: "Device cannot be returned" },
      };
    }

    return { status: 204 };
  },
});
