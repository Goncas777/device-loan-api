const assert = require("node:assert/strict");
const test = require("node:test");
const { handleSubscriptions } = require("../dist/src/subscriptions/handler");

const student = { id: "alice", role: "student", permissions: ["manage:subscriptions"] };

test("only students with manage:subscriptions reach storage", async () => {
  for (const method of ["GET", "PUT", "DELETE"]) {
    for (const [user, status] of [
      [undefined, 401],
      [{ ...student, role: "staff" }, 403],
      [{ ...student, permissions: [] }, 403],
    ]) {
      const result = await handleSubscriptions(
        { method }, async () => user, () => assert.fail("Unexpected database access"), "test",
      );
      assert.equal(result.status, status);
    }
  }
});

function setup() {
  const records = new Map();
  const models = {
    items: {
      query: ({ parameters }) => ({
        fetchAll: async () => ({
          resources: parameters[0].value === "dell" ? ["dell"] : [],
        }),
      }),
    },
  };
  const container = {
    items: {
      upsert(record) {
        assert.equal(record.poolId, "test");
        assert.equal(record.type, "subscription");
        records.set(record.id, record);
      },
      query({ query, parameters }, options) {
        assert.equal(options.partitionKey, "test");
        assert.match(query, /c.studentId = @studentId/);
        const resources = [...records.values()]
          .filter(row => row.studentId === parameters[0].value)
          .map(row => row.modelId);
        return { fetchAll: async () => ({ resources }) };
      },
    },
    item(id, poolId) {
      assert.equal(poolId, "test");
      return {
        delete() {
          if (!records.delete(id)) throw Object.assign(new Error("Missing"), { code: 404 });
        },
      };
    },
  };

  return (method, id, modelId) => handleSubscriptions(
    { method, params: { modelId }, json: async () => ({ studentId: "bob" }) },
    async () => ({ ...student, id }),
    () => ({ container, models }),
    "test",
  );
}

test("repeated subscriptions and removals affect only the signed-in student", async () => {
  const request = setup();
  for (const id of ["alice", "alice", "bob"]) {
    assert.equal((await request("PUT", id, "dell")).status, 204);
  }
  assert.deepEqual((await request("GET", "alice")).jsonBody.modelIds, ["dell"]);
  assert.equal((await request("DELETE", "alice", "dell")).status, 204);
  assert.equal((await request("DELETE", "alice", "dell")).status, 204);
  assert.deepEqual((await request("GET", "alice")).jsonBody.modelIds, []);
  assert.deepEqual((await request("GET", "bob")).jsonBody.modelIds, ["dell"]);
});

test("blank and unknown models do not create subscriptions", async () => {
  const request = setup();
  assert.equal((await request("PUT", "alice", " ")).status, 400);
  assert.equal((await request("PUT", "alice", "unknown")).status, 404);
  assert.deepEqual((await request("GET", "alice")).jsonBody.modelIds, []);
});
