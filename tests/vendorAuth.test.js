import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";
import test from "node:test";
import { createVendorAuth, signaturePayload } from "../src/middleware/vendorAuth.js";
import { encryptVendorSecret } from "../src/shared/crypto.js";

const encryptionKey = "a".repeat(64);
const signingSecret = "vendor-signing-secret";
const body = Buffer.from('{"airline_code":"6E"}');
const idempotencyKey = "booking-001";
const timestamp = () => String(Math.floor(Date.now() / 1000));

function signedRequest({
  bodyValue = body,
  key = idempotencyKey,
  signatureKey = idempotencyKey,
  time = timestamp(),
  nonce = randomBytes(16).toString("hex")
} = {}) {
  const signature = createHmac("sha256", signingSecret)
    .update(signaturePayload(time, nonce, signatureKey, body))
    .digest("hex");
  return {
    idempotencyKey: key,
    rawBody: bodyValue,
    headers: {
      "x-api-key": "vendor-api-key",
      authorization: "Bearer vendor-token",
      "x-timestamp": time,
      "x-nonce": nonce,
      "x-signature": signature
    }
  };
}

function mockResponse() {
  return {
    statusCode: null,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(value) {
      this.body = value;
      return this;
    }
  };
}

async function authenticate({ requestParts, redisSet = async () => "OK" }) {
  const request = {
    ...requestParts,
    header(name) {
      return this.headers[name.toLowerCase()];
    },
    ip: "127.0.0.1",
    socket: { remoteAddress: "127.0.0.1" }
  };
  const response = mockResponse();
  let nextCalled = false;
  const vendor = {
    id: 21,
    allowed_ips: [],
    signing_secret_encrypted: encryptVendorSecret(signingSecret, encryptionKey)
  };
  const middleware = createVendorAuth(
    { findActiveByCredentials: async () => vendor },
    encryptionKey,
    { set: redisSet },
    { error() {} }
  );
  await middleware(request, response, (error) => {
    if (error) throw error;
    nextCalled = true;
  });
  return { request, response, nextCalled };
}

test("vendor signatures bind the timestamp, nonce, idempotency key, and exact body", async () => {
  const accepted = await authenticate({ requestParts: signedRequest() });
  assert.equal(accepted.nextCalled, true);
  assert.equal(accepted.request.authenticatedVendor.id, 21);
  assert.equal(accepted.response.statusCode, null);

  const alteredBody = await authenticate({
    requestParts: signedRequest({ bodyValue: Buffer.from('{"airline_code":"AI"}') })
  });
  assert.equal(alteredBody.nextCalled, false);
  assert.equal(alteredBody.response.statusCode, 401);

  const alteredKey = await authenticate({
    requestParts: signedRequest({ key: "booking-002" })
  });
  assert.equal(alteredKey.nextCalled, false);
  assert.equal(alteredKey.response.statusCode, 401);

  const staleTimestamp = String(Math.floor(Date.now() / 1000) - 301);
  const stale = await authenticate({
    requestParts: signedRequest({ time: staleTimestamp })
  });
  assert.equal(stale.nextCalled, false);
  assert.equal(stale.response.statusCode, 401);
});

test("vendor authentication rejects reused nonces and fails closed if Redis is unavailable", async () => {
  const usedNonces = new Set();
  const redisSet = async (key) => {
    if (usedNonces.has(key)) return null;
    usedNonces.add(key);
    return "OK";
  };
  const requestParts = signedRequest();
  const first = await authenticate({ requestParts, redisSet });
  const replay = await authenticate({ requestParts, redisSet });
  assert.equal(first.nextCalled, true);
  assert.equal(replay.nextCalled, false);
  assert.equal(replay.response.statusCode, 401);

  const unavailable = await authenticate({
    requestParts: signedRequest(),
    redisSet: async () => {
      throw new Error("Redis unavailable");
    }
  });
  assert.equal(unavailable.nextCalled, false);
  assert.equal(unavailable.response.statusCode, 503);
});
