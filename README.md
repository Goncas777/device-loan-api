# Device Loan API

Students book a particular model using this API which then allocates a suitable
device. Models, devices, reservations and student information are stored in
Cosmos DB (in containers ‘models’ and ‘loan-state’ respectively).

## Local execution

Open this repo within a Dev Container. Node.js 22, Azure Functions Core Tools
4 and the Azure CLI are used. From the root of this repo execute:

```bash
npm ci
az login
```
Use an Azure CLI identity with the Cosmos DB Built-in Data Contributor
role on both containers in your development database. Note that the ‘loan-state’
container uses a partition key of ‘/poolId’. The API accesses Cosmos DB via
the Azure CLI.
If you don’t already have a ‘local.settings.json’ file, generate one at the
root of this repo. Update with your own document endpoint for the
development Cosmos DB account (do not commit this file to Git).
```json
{
  "IsEncrypted": false,
  "Values": {
    "FUNCTIONS_WORKER_RUNTIME": "node",
    "AzureWebJobsStorage": "UseDevelopmentStorage=true",
    "COSMOS_ENDPOINT": "https://<account>.documents.azure.com:443/",
    "COSMOS_DATABASE": "device-loan",
    "AUTH0_DOMAIN": "<tenant>.us.auth0.com",
    "AUTH0_AUDIENCE": "https://device-loan-api.example.com"
  }
}
```
Run the API (with local reservation functionality activated).
```bash
RESERVATIONS_LOCAL_TEST=1 npm start
```
This re-compiles the TypeScript code. Wait for the API routes to be listed.
Then open another terminal session within the Dev Container. The health
endpoint should return ‘{"status":"ok"}’.
```bash
curl -i http://localhost:7071/api/health
```

When running with the web app, use `make start` instead of the command above.
It builds the API and enables reservations on the Docker network set up in
the web README. Run `make test` in a second terminal once the host is ready.
Use `make install` for `npm ci` and `make build` to compile without starting.

## Azure configuration

On Azure, set `COSMOS_ENDPOINT`, `COSMOS_DATABASE` and `AZURE_CLIENT_ID`
to select the Cosmos database and the app's user-assigned managed identity.
Give it Cosmos data plane access to read models and update loan state.
The reservation routes are available in Azure with the same Auth0 role and
permission checks. The local reservation flag is only needed locally.

To publish to the queue with managed identity, configure
`LOAN_QUEUE_STORAGE__queueServiceUri`, `LOAN_QUEUE_STORAGE__credential`
(set to `managedidentity`) and `LOAN_QUEUE_STORAGE__clientId`.
Give the API identity permission to send to `device-loan-events`.
For Azurite, use `LOAN_QUEUE_STORAGE` with the local connection string.

## Deploying to Test

A push to `main` builds and tests the project before publishing the Linux
package to the `Test` Function App. Restrict its GitHub environment to
`main` and federate a dedicated Azure identity for the matching repository
and environment. Use the repository's OIDC subject with owner and repository
IDs when GitHub emits it in that format.

Set `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID`,
`AZURE_RESOURCE_GROUP` and `AZURE_FUNCTIONAPP_NAME` in `Test`. The identity
needs OneDeploy and verification access to this Function App, plus read
access to its Flex Consumption plan.

The workflow checks `EMAIL_MODE=mock` before publishing and checks health, catalogue access and the unauthenticated history response after publishing.

## Auth0 setup

Before starting the host, replace the example domain in `local.settings.json`
with your Auth0 domain (without `https://`). Set `AUTH0_AUDIENCE` to the
identifier of the Device Loan API.

In Auth0, register the API with RS256 signing. Under Settings, enable RBAC
and Add Permissions in the Access Token. Create the following roles and
assign the corresponding API permissions.

- `student` – `create:reservations`, `cancel:reservations`, `read:own-history`
  and `manage:subscriptions`. The last permission is for
  availability alerts.
- `staff` – `collect:devices`, `return:devices` and `read:all-history`.
  Assign this role manually to staff accounts.

Register Device Loan Web as a Single Page Application. For local testing,
add `http://localhost:5173` to Allowed Callback URLs, Allowed Logout URLs
and Allowed Web Origins. Under API Access, allow the web app to request
the seven permissions above via User-Delegated Access for Device Loan API.

### First login

Create a Machine-to-Machine application with just `create:role_members`
on the Auth0 Management API. In the first Action below, store the web
app's client ID as `WEB_CLIENT_ID`, the ID of the student role as
`STUDENT_ROLE_ID` and the Machine-to-Machine credentials as
`AUTH0_CLIENT_ID` and `AUTH0_CLIENT_SECRET`. Keep these in Action Secrets.

Deploy the two Actions and apply them to the Post Login flow in this order.

1. **Assign student role** runs on the first login through Device Loan Web
   if the user has no roles. It adds the user to the student role via the
   Management API. Only after the request succeeds does it set
   `studentRoleAssigned` to `true` in the login transaction metadata.
2. **Add device loan roles** writes the user's roles to the access token
   as an array under `https://device-loan-api.example.com/roles` for this
   API. If the role list is still empty and the first Action confirmed
   the assignment, it uses `["student"]` for this login.

To check the setup, register a new account and call `GET /api/reservations/me`
with its first access token. Expect 200 both immediately after registration
and after signing in again. The same request should return 403 for staff
and 401 without a token.

## Reservation API

Keep the local API host private. Each reservation request needs a valid
access token with exactly one role and the required permission.
Students can book a device, cancel their own booking before collection
and view their own history. Staff record collections and returns and
can view all bookings and loans for the campus.
Each entry includes the student ID and an `overdue` flag.

| Method | Path | Success |
| --- | --- | --- |
| GET | `/api/health` | 200 – returns host status |
| GET | `/api/models` | 200 – returns number of available devices per model |
| POST | `/api/reservations` | 201 – creates and returns new reservation (with ID) |
| GET | `/api/reservations` | 200 – returns the campus reservation history for staff |
| GET | `/api/reservations/me` | 200 – returns student’s reservations (latest first) |
| POST | `/api/reservations/{id}/cancel` | 204 – cancels reservation |
| POST | `/api/reservations/{id}/collect` | 204 – collects reservation |
| POST | `/api/reservations/{id}/return` | 204 – returns reservation |

With a student access token in ACCESS_TOKEN, this example would
book a Dell device using the ‘main-campus’ partition of the development
database.
```bash
curl -i http://localhost:7071/api/reservations \
-H "Authorization: Bearer $ACCESS_TOKEN" \
-H 'Content-Type: application/json' \
-d '{"modelId":"dell-latitude-5440"}'
```
To cancel before collection and expiry, use the ID returned when booking
and an access token for the same student.
```bash
curl -i -X POST 'http://localhost:7071/api/reservations/<reservation-id>/cancel' \
-H "Authorization: Bearer $ACCESS_TOKEN"
```
At any time, each student may have one active reservation (or loan). Reservations
expire after 48 hours. Enable the expiry timer below to release uncollected
devices and allow students to book again. When a device
is collected, a new 48 hour loan is initiated. Overdue devices remain
unavailable until staff mark them as returned.
If modelId is missing, blank or not a string, a 400 response code is
returned. An unknown modelId returns 409. Similarly, if there is a reservation conflict, or an attempt is
made to alter a reservation’s state incorrectly then a 409 code is given.
Ensure that you have launched the API host (with RESERVATIONS_LOCAL_TEST=1)
if any of the reservation API endpoints return a 503 error.

## Automatic reservation expiry

Set `RESERVATION_EXPIRY_POOL_ID` in the Function App settings or the
`Values` section of local.settings.json and restart the API. Leave it
unset to keep the timer off. For local testing, use a separate test
partition and start Azurite if using `UseDevelopmentStorage=true`.

Every minute the timer checks the configured partition for uncollected
reservations past their 48-hour deadline. It marks each one as expired,
makes the device available and frees the student's booking slot in one
Cosmos DB transaction. It leaves collected devices on loan until returned.
Setting the value to `main-campus` enables writes to the catalogue's
partition independently of the local HTTP reservation switch.

## Availability subscriptions

Students need `manage:subscriptions`. Use the same access token and local
settings as for reservations. The API takes the student ID from the token.

- `GET /api/subscriptions` returns the student's `modelIds` array.
- `PUT /api/subscriptions/{modelId}` subscribes to a catalogue model.
  An unknown model returns 404.
- `DELETE /api/subscriptions/{modelId}` removes that subscription.

PUT and DELETE need no body and return 204 even on repeat requests.
Subscriptions are stored in the campus partition of `loan-state`.
Email delivery is not connected yet.

## Testing

With the API host running (on port 7071), open another terminal and enter
the commands below to perform tests. Note that the health test uses the
local API for testing. Again, recompile the TypeScript code if changes are
made – tests reference files in the ‘dist’ directory.
```bash
npm run build && npm test
```
Separately, the Cosmos DB test script also executes. Prior to running this
script, verify the details of your development Cosmos DB endpoint and
database (from ‘local.settings.json’). Like the API, this script uses Azure
CLI authentication. It dynamically generates a test `reservation-check-<uuid>`
partition within the ‘loan-state’ Cosmos DB container. It then tests
reservations, detects conflicts and reviews both returned and student
reservations. Finally, it removes the test data and confirms that the
test partition has been successfully cleared.
```bash
npm run build && node scripts/check-reservation.mjs
```

## Populate development database

Use this process to add data to an initially empty development database.
Environment variables are accessed by the seed script. Once logged in, use
the following command for project development (using your own Cosmos DB
account):
```bash
export COSMOS_ENDPOINT="$(az cosmosdb show \
--resource-group rg-device-loan-dev \
--name cosmos-device-loan-dev-gv \
--query documentEndpoint \
--output tsv)"
COSMOS_DATABASE=device-loan node seed/load-demo-data.mjs
```

The script adds two models and then adds two Dell laptop computers and one
iPad to the ‘main-campus’ partition. On further executions it updates any
models, and ignores devices that already exist (leaving their existing
availability information unchanged).
