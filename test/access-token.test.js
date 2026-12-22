const assert = require("node:assert/strict");
const test = require("node:test");
const { generateKeyPairSync } = require("node:crypto");
const { SignJWT } = require("jose");
const { createAccessTokenVerifier } = require("../dist/src/auth/verify-access-token.js");

const {
  handleCreateReservation,
} = require("../dist/src/reservations/create-reservation-handler.js");
const {
  handleCancelReservation,
} = require("../dist/src/reservations/cancel-reservation-handler.js");
const {
  handleCollectReservation,
} = require("../dist/src/reservations/collect-reservation-handler.js");
const {
  handleReturnReservation,
} = require("../dist/src/reservations/return-reservation-handler.js");
const { handleStaffHistory } = require("../dist/src/reservations/staff-history-handler.js");
const { handleStudentHistory } = require("../dist/src/reservations/student-history-handler.js");
const { HttpRequest } = require("@azure/functions");
const { createRequestAuthenticator } = require("../dist/src/auth/authenticate-request.js");

const domain = "login.example.com";
const audience = "https://device-loan-api.example.com";
const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const verify = createAccessTokenVerifier(domain, audience, async () => publicKey);

function signToken(claims = {}) {
  return new SignJWT({
    iss: `https://${domain}/`,
    aud: audience,
    sub: "auth0|student-1",
    exp: Math.floor(Date.now() / 1000) + 60,
    ...claims,
  })
    .setProtectedHeader({ alg: "RS256" })
    .sign(privateKey);
}

test("a valid access token identifies the student", async () => {
  const token = await signToken();
  const user = await verify(token);

  assert.equal(user.sub, "auth0|student-1");
});

test("rejects a token signed with an untrusted key", async () => {
  const other = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const verifyOther = createAccessTokenVerifier(domain, audience, async () => other.publicKey);

  await assert.rejects(verifyOther(await signToken()), { code: "ERR_JWS_SIGNATURE_VERIFICATION_FAILED" });
});

test("rejects tokens from another issuer or for another API", async () => {
  await assert.rejects(verify(await signToken({ iss: "https://other.example.com/" })), { claim: "iss" });
  await assert.rejects(verify(await signToken({ aud: "another-api" })), { claim: "aud" });
});

test("rejects expired tokens and tokens without an expiry time", async () => {
  await assert.rejects(verify(await signToken({ exp: 0 })), { code: "ERR_JWT_EXPIRED" });
  await assert.rejects(verify(await signToken({ exp: undefined })), { claim: "exp" });
});

test("rejects a missing or blank user ID", async () => {
  await assert.rejects(verify(await signToken({ sub: undefined })), { claim: "sub" });
  await assert.rejects(verify(await signToken({ sub: " " })), /Missing user ID/);
});

const authenticate = createRequestAuthenticator(domain, audience, async () => publicKey);

function makeRequest(headers) {
  return new HttpRequest({
    url: "http://localhost:7071/api/reservations/me",
    method: "GET",
    headers,
  });
}

test("uses the signed identity and ignores user details in request headers", async () => {
  const token = await signToken({
    [`${audience}/roles`]: ["student"],
    permissions: ["read:own-history"],
  });
  const request = makeRequest({
    Authorization: `Bearer ${token}`,
    "X-User-Id": "another-user",
    "X-Role": "staff",
  });

  assert.deepEqual(await authenticate(request), {
    id: "auth0|student-1",
    role: "student",
    permissions: ["read:own-history"],
  });
});

test("identifies staff from a signed token", async () => {
  const token = await signToken({
    sub: "auth0|staff-1",
    [`${audience}/roles`]: ["staff"],
    permissions: ["collect:devices"],
  });

  const user = await authenticate(makeRequest({ Authorization: `Bearer ${token}` }));

  assert.equal(user.id, "auth0|staff-1");
  assert.equal(user.role, "staff");
  assert.deepEqual(user.permissions, ["collect:devices"]);
});

test("does not identify a user without a bearer token", async () => {
  assert.equal(await authenticate(makeRequest({})), undefined);
});

test("rejects a request with an expired token", async () => {
  const token = await signToken({ exp: 0 });
  const request = makeRequest({ Authorization: `Bearer ${token}` });

  await assert.rejects(authenticate(request), { code: "ERR_JWT_EXPIRED" });
});

test("does not assign a role or permissions from malformed claims", async () => {
  const token = await signToken({
    [`${audience}/roles`]: ["student", "staff"],
    permissions: "read:all-history",
  });

  const user = await authenticate(makeRequest({ Authorization: `Bearer ${token}` }));

  assert.equal(user.role, undefined);
  assert.deepEqual(user.permissions, []);
});

test("history rejects missing, malformed and expired tokens before reading data", async () => {
  const expired = await signToken({ exp: 0 });
  for (const headers of [{}, { Authorization: "Bearer invalid" }, { Authorization: `Bearer ${expired}` }]) {
    const response = await handleStudentHistory(makeRequest(headers), authenticate, assert.fail, "test-campus");

    assert.equal(response.status, 401);
    assert.equal(response.headers["WWW-Authenticate"], "Bearer");
  }
});

test("history requires both the student role and read:own-history", async () => {
  for (const [role, permissions] of [["staff", ["read:own-history"]], ["student", []]]) {
    const token = await signToken({ [`${audience}/roles`]: [role], permissions });
    const request = makeRequest({ Authorization: `Bearer ${token}` });

    const response = await handleStudentHistory(request, authenticate, assert.fail, "test-campus");

    assert.equal(response.status, 403);
  }
});

test("history queries only the student identified by the signed token", async () => {
  const token = await signToken({
    sub: "auth0|student-2",
    [`${audience}/roles`]: ["student"],
    permissions: ["read:own-history"],
  });
  const request = makeRequest({
    Authorization: `Bearer ${token}`,
    "X-User-Id": "http-test-student",
  });
  const container = {
    items: {
      query(spec) {
        assert.deepEqual(spec.parameters, [{ name: "@studentId", value: "auth0|student-2" }]);
        return { fetchAll: async () => ({ resources: [{ id: "reservation-2" }] }) };
      },
    },
  };

  const response = await handleStudentHistory(request, authenticate, () => ({ container }), "test-campus");

  assert.equal(response.status, 200);
  assert.deepEqual(response.jsonBody, { reservations: [{ id: "reservation-2" }] });
});

test("history reports an authentication outage separately from invalid tokens", async () => {
  const unavailable = async () => { throw new Error("Cannot fetch signing keys"); };
  const response = await handleStudentHistory(makeRequest({}), unavailable, assert.fail, "test-campus");

  assert.equal(response.status, 503);
});

async function postReservation(claims, body, getState = assert.fail) {
  const headers = {};
  if (claims) {
    headers.Authorization = `Bearer ${await signToken(claims)}`;
  }

  const request = new HttpRequest({
    method: "POST",
    url: "http://localhost:7071/api/reservations",
    headers,
    body: { string: JSON.stringify(body) },
  });
  return handleCreateReservation(request, authenticate, getState, "test-campus", { error: assert.fail });
}

const studentClaims = {
  [`${audience}/roles`]: ["student"],
  permissions: ["create:reservations"],
};

test("creating a reservation requires a valid token", async () => {
  const missing = await postReservation(null, {});
  const expired = await postReservation({ ...studentClaims, exp: 0 }, {});

  assert.equal(missing.status, 401);
  assert.equal(expired.status, 401);
});

test("only students with create:reservations can book a device", async () => {
  const staff = { ...studentClaims, [`${audience}/roles`]: ["staff"] };
  const reader = { ...studentClaims, permissions: ["read:own-history"] };

  assert.equal((await postReservation(staff, {})).status, 403);
  assert.equal((await postReservation(reader, {})).status, 403);
});

test("a student must supply a model before the database is queried", async () => {
  const response = await postReservation(studentClaims, { modelId: " " });

  assert.equal(response.status, 400);
});

test("a reservation and its active marker belong to the signed-in student", async () => {
  const device = { id: "dell-001", _etag: "original-version" };
  const container = {
    items: {
      query: () => ({ fetchAll: async () => ({ resources: [device] }) }),
      async batch(operations) {
        const [marker, , reservation] = operations;
        assert.equal(marker.resourceBody.studentId, "auth0|student-1");
        assert.equal(reservation.resourceBody.studentId, "auth0|student-1");
        return { result: operations.map(() => ({ statusCode: 200 })) };
      },
    },
  };
  const body = { modelId: "dell", studentId: "another-student" };

  const response = await postReservation(studentClaims, body, () => ({ container }));

  assert.equal(response.status, 201);
  assert.equal(response.jsonBody.studentId, "auth0|student-1");
});

test("an unavailable model still returns a reservation conflict", async () => {
  const container = {
    items: { query: () => ({ fetchAll: async () => ({ resources: [] }) }) },
  };

  const response = await postReservation(studentClaims, { modelId: "dell" }, () => ({ container }));

  assert.equal(response.status, 409);
});

async function postCancellation(claims, getState = assert.fail) {
  const id = "39d6c253-cd01-4fe2-9fb5-b7334455be08";
  const headers = claims ? { Authorization: `Bearer ${await signToken(claims)}` } : {};
  const request = new HttpRequest({
    method: "POST",
    url: `http://localhost:7071/api/reservations/${id}/cancel`,
    params: { id },
    headers,
    body: { string: JSON.stringify({ studentId: "another-student" }) },
  });

  return handleCancelReservation(request, authenticate, getState, "test-campus");
}

const cancellationClaims = {
  ...studentClaims,
  permissions: ["cancel:reservations"],
};

test("cancellation requires a valid token before reading a reservation", async () => {
  assert.equal((await postCancellation(null)).status, 401);
  const expired = await postCancellation({ ...cancellationClaims, exp: 0 });
  assert.equal(expired.status, 401);
});

test("staff and students without cancellation permission cannot cancel", async () => {
  const staff = { ...cancellationClaims, [`${audience}/roles`]: ["staff"] };

  assert.equal((await postCancellation(staff)).status, 403);
  assert.equal((await postCancellation(studentClaims)).status, 403);
});

test("a student cannot cancel someone else's reservation by supplying their ID", async () => {
  const reservation = { type: "reservation", studentId: "another-student" };
  const container = {
    item: () => ({ read: async () => ({ resource: reservation }) }),
  };

  const response = await postCancellation(cancellationClaims, () => ({ container }));

  assert.equal(response.status, 404);
});

async function postStaffAction(action, claims, getState = assert.fail) {
  const id = "39d6c253-cd01-4fe2-9fb5-b7334455be08";
  const headers = claims ? { Authorization: `Bearer ${await signToken(claims)}` } : {};
  const request = new HttpRequest({
    method: "POST",
    url: `http://localhost:7071/api/reservations/${id}/${action}`,
    params: { id },
    headers,
  });

  const handler = action === "collect" ? handleCollectReservation : handleReturnReservation;
  return handler(request, authenticate, getState, "test-campus");
}

const collectionClaims = {
  sub: "auth0|staff-1",
  [`${audience}/roles`]: ["staff"],
  permissions: ["collect:devices"],
};

test("collection rejects missing and expired tokens before reading a reservation", async () => {
  assert.equal((await postStaffAction("collect", null)).status, 401);
  const expired = await postStaffAction("collect", { ...collectionClaims, exp: 0 });
  assert.equal(expired.status, 401);
});

test("a student cannot record a collection even with collect:devices", async () => {
  const student = { ...studentClaims, permissions: ["collect:devices"] };
  assert.equal((await postStaffAction("collect", student)).status, 403);
});

test("staff with only return permission cannot record collections", async () => {
  const staff = { ...collectionClaims, permissions: ["return:devices"] };
  assert.equal((await postStaffAction("collect", staff)).status, 403);
});

test("authorised staff receive 404 for a missing reservation", async () => {
  const container = { item: () => ({ read: async () => ({ resource: undefined }) }) };
  const response = await postStaffAction("collect", collectionClaims, () => ({ container }));

  assert.equal(response.status, 404);
});

const returnClaims = { ...collectionClaims, permissions: ["return:devices"] };

test("returns reject missing and expired tokens before reading a reservation", async () => {
  assert.equal((await postStaffAction("return", null)).status, 401);
  const expired = await postStaffAction("return", { ...returnClaims, exp: 0 });
  assert.equal(expired.status, 401);
});

test("a student cannot record a return even with return:devices", async () => {
  const student = { ...studentClaims, permissions: ["return:devices"] };
  assert.equal((await postStaffAction("return", student)).status, 403);
});

test("staff with only collection permission cannot record returns", async () => {
  assert.equal((await postStaffAction("return", collectionClaims)).status, 403);
});

test("staff returning a device for a missing reservation receive 404", async () => {
  const container = { item: () => ({ read: async () => ({ resource: undefined }) }) };
  const response = await postStaffAction("return", returnClaims, () => ({ container }));

  assert.equal(response.status, 404);
});

function requestStaffHistory(token, getState = assert.fail) {
  const request = new HttpRequest({
    method: "GET",
    url: "http://localhost:7071/api/reservations",
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  return handleStaffHistory(request, authenticate, getState, "test-campus");
}

const staffHistoryClaims = {
  sub: "auth0|staff-1",
  [`${audience}/roles`]: ["staff"],
  permissions: ["read:all-history"],
};

test("staff history rejects missing or expired tokens before reading any data", async () => {
  const expired = await signToken({ ...staffHistoryClaims, exp: 0 });

  assert.equal((await requestStaffHistory()).status, 401);
  assert.equal((await requestStaffHistory(expired)).status, 401);
});

test("students cannot read staff history even with read:all-history", async () => {
  const token = await signToken({ ...studentClaims, permissions: ["read:all-history"] });

  assert.equal((await requestStaffHistory(token)).status, 403);
});

test("staff need read:all-history even if they can collect and return devices", async () => {
  const token = await signToken({
    ...staffHistoryClaims,
    permissions: ["collect:devices", "return:devices"],
  });

  assert.equal((await requestStaffHistory(token)).status, 403);
});

test("authorised staff see reservations across students and overdue loans", async () => {
  const token = await signToken(staffHistoryClaims);
  const booking = { id: "new", studentId: "a", status: "reserved" };
  const loan = { id: "old", studentId: "b", status: "collected", dueAt: "2000-01-01T12:00:00Z" };
  const container = {
    items: {
      query(sql, options) {
        assert.equal(options.partitionKey, "test-campus");
        return { fetchAll: async () => ({ resources: [booking, loan] }) };
      },
    },
  };

  const response = await requestStaffHistory(token, () => ({ container }));

  assert.equal(response.status, 200);
  assert.deepEqual(response.jsonBody, {
    reservations: [{ ...booking, overdue: false }, { ...loan, overdue: true }],
  });
});
