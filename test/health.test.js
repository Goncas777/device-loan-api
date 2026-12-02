const assert = require("node:assert/strict");
const test = require("node:test");

test("GET /api/health returns 200 and reports ok", async () => {
  const response = await fetch("http://localhost:7071/api/health");

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: "ok" });
});