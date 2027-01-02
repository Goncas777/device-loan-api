const assert = require("node:assert/strict");
const test = require("node:test");
const { app } = require("@azure/functions");
const { AzureCliCredential, ManagedIdentityCredential } = require("@azure/identity");

function startRoutes(t, env) {
  const originalEnv = process.env;
  process.env = {
    COSMOS_ENDPOINT: "https://test.documents.azure.com",
    COSMOS_DATABASE: "device-loan",
    AZURE_FUNCTIONS_ENVIRONMENT: "Development",
    ...env,
  };
  t.after(() => { process.env = originalEnv; });

  const cosmosPath = require.resolve("@azure/cosmos");
  require(cosmosPath);
  const cosmosModule = require.cache[cosmosPath];
  const cosmosExports = cosmosModule.exports;
  const credentials = [];
  cosmosModule.exports = { CosmosClient: class {
    constructor(options) { credentials.push(options.aadCredentials); }
    database(name) {
      assert.equal(name, "device-loan");
      return { container: name => ({ name }) };
    }
  } };
  t.after(() => { cosmosModule.exports = cosmosExports; });

  const auth = require("../dist/src/auth/authenticate-request.js");
  t.mock.method(auth, "createRequestAuthenticator", () => async request => request.user);
  const history = require("../dist/src/reservations/student-history.js");
  t.mock.method(history, "getStudentHistory", async (container, pool, student) => {
    assert.deepEqual([container.name, pool, student], ["loan-state", "main-campus", "test-student"]);
    return [];
  });
  let handler;
  t.mock.method(app, "http", (name, options) => {
    if (name === "studentHistory") handler = options.handler;
  });
  const dbPath = require.resolve("../dist/src/data/cosmos-database.js");
  const routesPath = require.resolve("../dist/src/functions/reservations.js");
  t.after(() => {
    delete require.cache[dbPath];
    delete require.cache[routesPath];
  });
  require(routesPath);

  return { credentials, history: user => handler({ user }, { error() {} }) };
}

const student = { id: "test-student", role: "student", permissions: ["read:own-history"] };

test("Azure uses managed identity and still checks the student's access", async t => {
  const { history, credentials } = startRoutes(t, {
    AZURE_FUNCTIONS_ENVIRONMENT: "Production",
    IDENTITY_ENDPOINT: "http://localhost:9000/identity",
    AZURE_CLIENT_ID: "test-managed-identity",
  });
  assert.equal((await history()).status, 401);
  assert.equal((await history({ ...student, role: "staff" })).status, 403);
  assert.equal((await history({ ...student, permissions: [] })).status, 403);
  assert.equal(credentials.length, 0);
  assert.deepEqual(await history(student), { status: 200, jsonBody: { reservations: [] } });
  assert.ok(credentials[0] instanceof ManagedIdentityCredential);
});

test("Azure without the managed identity client ID reports a configuration error", async t => {
  const { history, credentials } = startRoutes(t, { WEBSITE_INSTANCE_ID: "test-worker" });
  assert.equal((await history(student)).status, 500);
  assert.equal(credentials.length, 0);
});

test("local reservation routes still require opt-in", async t => {
  const { history, credentials } = startRoutes(t, {});
  assert.equal((await history(student)).status, 503);
  assert.equal(credentials.length, 0);
});

test("local opt-in uses Azure CLI authentication", async t => {
  const { history, credentials } = startRoutes(t, { RESERVATIONS_LOCAL_TEST: "1" });
  assert.equal((await history(student)).status, 200);
  assert.ok(credentials[0] instanceof AzureCliCredential);
});
