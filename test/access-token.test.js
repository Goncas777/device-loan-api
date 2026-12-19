const assert = require("node:assert/strict");
const test = require("node:test");
const { generateKeyPairSync } = require("node:crypto");
const { SignJWT } = require("jose");
const { createAccessTokenVerifier } = require("../dist/src/auth/verify-access-token.js");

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
