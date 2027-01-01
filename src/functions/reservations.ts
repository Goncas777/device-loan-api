import { withLoanEvent } from "../loan-events";
import { app, type InvocationContext } from "@azure/functions";
import { handleCreateReservation } from "../reservations/create-reservation-handler";
import { getCosmosDatabase } from "../data/cosmos-database";
import { handleCancelReservation } from "../reservations/cancel-reservation-handler";
import { handleCollectReservation } from "../reservations/collect-reservation-handler";
import { handleReturnReservation } from "../reservations/return-reservation-handler";
import { handleStaffHistory } from "../reservations/staff-history-handler";
import { handleStudentHistory } from "../reservations/student-history-handler";
import { createRequestAuthenticator } from "../auth/authenticate-request";
import { handleSubscriptions } from "../subscriptions/handler";

const poolId = "main-campus";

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

  return { container: database.container("loan-state"), models: database.container("models") };
}

const authenticate = createRequestAuthenticator(
  process.env.AUTH0_DOMAIN,
  process.env.AUTH0_AUDIENCE,
);

app.http("reservations", {
  methods: ["POST"],
  authLevel: "anonymous",
  handler: (request, context) =>
    handleCreateReservation(request, authenticate, () => getLocalLoanState(context), poolId, context),
});

app.http("staffHistory", {
  methods: ["GET"],
  route: "reservations",
  authLevel: "anonymous",
  handler: (request, context) =>
    handleStaffHistory(request, authenticate, () => getLocalLoanState(context), poolId),
});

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
  authLevel: "anonymous",
  handler: (request, context) =>
    handleCancelReservation(request, authenticate, () => getLocalLoanState(context), poolId),
});

app.http("collectReservation", {
  methods: ["POST"],
  route: "reservations/{id:guid}/collect",
  authLevel: "anonymous",
  ...withLoanEvent(poolId, (request, context) =>
    handleCollectReservation(request, authenticate, () => getLocalLoanState(context), poolId),
  ),
});

app.http("returnReservation", {
  methods: ["POST"],
  route: "reservations/{id:guid}/return",
  authLevel: "anonymous",
  ...withLoanEvent(poolId, (request, context) =>
    handleReturnReservation(request, authenticate, () => getLocalLoanState(context), poolId),
  ),
});

app.http("studentSubscriptions", {
  methods: ["GET"],
  route: "subscriptions",
  authLevel: "anonymous",
  handler: (request, context) =>
    handleSubscriptions(request, authenticate, () => getLocalLoanState(context), poolId),
});

app.http("modelSubscription", {
  methods: ["PUT", "DELETE"],
  route: "subscriptions/{modelId}",
  authLevel: "anonymous",
  handler: (request, context) =>
    handleSubscriptions(request, authenticate, () => getLocalLoanState(context), poolId),
});
