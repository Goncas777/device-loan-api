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
    "COSMOS_DATABASE": "device-loan"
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

## Reservation API

Creating and cancelling reservations still uses a static student ID
(http-test-student) for local testing. These bookings will not appear
in an Auth0 student's history. Keep the API host private while staff
endpoints are still being developed.

For GET /api/reservations/me, set `AUTH0_DOMAIN` (without https://)
and `AUTH0_AUDIENCE` (the API identifier) in the Values section of
local.settings.json before starting the host. Send the student's access
token in the `Authorization: Bearer <token>` header. The API requires
the student role and the `read:own-history` permission.

| Method | Path | Success |
| --- | --- | --- |
| GET | `/api/health` | 200 – returns host status |
| GET | `/api/models` | 200 – returns number of available devices per model |
| POST | `/api/reservations` | 201 – creates and returns new reservation (with ID) |
| GET | `/api/reservations/me` | 200 – returns student’s reservations (latest first) |
| POST | `/api/reservations/{id}/cancel` | 204 – cancels reservation |
| POST | `/api/reservations/{id}/collect` | 204 – collects reservation |
| POST | `/api/reservations/{id}/return` | 204 – returns reservation |

Substitute {id} with the GUID of a reservation. For instance, this would
book a Dell device using the ‘main-campus’ partition of the development
database.
```bash
curl -i http://localhost:7071/api/reservations \
-H 'Content-Type: application/json' \
-d '{"modelId":"dell-latitude-5440"}'
```
To free a booked device, substitute `<reservation-id>` with the ID provided
when cancelling a reservation (before collecting).
```bash
curl -i -X POST 'http://localhost:7071/api/reservations/<reservation-id>/cancel'
```
At any time, each student may have one active reservation (or loan). Reservations
expire after 48 hours. Automatic release of uncollected devices remains to be implemented. So an old
reservation may prevent a student making a new reservation. When a device
is collected, a new 48 hour loan is initiated. Overdue devices remain
unavailable until staff mark them as returned.
If modelId is missing, blank or not a string, a 400 response code is
returned. An unknown modelId returns 409. Similarly, if there is a reservation conflict, or an attempt is
made to alter a reservation’s state incorrectly then a 409 code is given.
Ensure that you have launched the API host (with RESERVATIONS_LOCAL_TEST=1)
if any of the reservation API endpoints return a 503 error.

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
