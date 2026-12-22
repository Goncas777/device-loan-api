const assert = require("node:assert/strict");
const test = require("node:test");
const { HttpRequest } = require("@azure/functions");
const { readBearerToken } = require("../dist/src/auth/read-bearer-token.js");

function makeRequest(headers) {
  return new HttpRequest({
    url: "http://localhost:7071/api/reservations/me",
    method: "GET",
    headers,
  });
}

test("reads the bearer token without changing its case", () => {
  const request = makeRequest({ Authorization: "Bearer AbC.def.XYZ" });

  assert.equal(readBearerToken(request), "AbC.def.XYZ");
});

test("accepts a lowercase bearer scheme and extra spaces", () => {
  const request = makeRequest({ authorization: "bearer   abc.def.xyz" });

  assert.equal(readBearerToken(request), "abc.def.xyz");
});

test("returns undefined when the authorization header is missing", () => {
  assert.equal(readBearerToken(makeRequest({})), undefined);
});

test("rejects other schemes, missing tokens and multiple credentials", () => {
  for (const value of ["Basic abc", "Bearer", "Bearer abc def", "Bearer abc,Bearer def"]) {
    const request = makeRequest({ Authorization: value });

    assert.equal(readBearerToken(request), undefined);
  }
});
