import assert from "node:assert/strict";
import test from "node:test";
import { createApp } from "../src/app.js";

test("app factory serves health endpoints without creating infrastructure connections", async () => {
  const logs = [];
  const capture = (level) => (fields, message) => logs.push({ fields, level, message });
  const app = createApp({
    pool: { query: async () => ({ rows: [] }) },
    mongo: { connect: async () => ({ db: { command: async () => ({ ok: 1 }) } }) },
    redis: { ping: async () => "PONG" },
    logger: {
      error: capture("error"),
      info: capture("info"),
      warn: capture("warn")
    },
    environment: "test",
    vendorRepository: {},
    airlineRepository: {},
    bookingService: {},
    encryptionKey: "a".repeat(64)
  });
  const server = await new Promise((resolve, reject) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
    listener.once("error", reject);
  });
  const address = server.address();

  try {
    const live = await fetch(`http://127.0.0.1:${address.port}/health/live`);
    assert.equal(live.status, 200);
    assert.deepEqual(await live.json(), { status: "ok" });
    const requestId = live.headers.get("x-request-id");
    assert.match(requestId, /^[0-9a-f-]{36}$/i);

    const ready = await fetch(`http://127.0.0.1:${address.port}/health/ready`);
    assert.equal(ready.status, 200);
    assert.deepEqual(await ready.json(), {
      status: "ok",
      dependencies: { postgres: "ok", mongodb: "ok", redis: "ok" }
    });
    const requestLog = logs.find(({ fields }) => fields.request_id === requestId);
    assert.equal(requestLog.level, "info");
    assert.equal(requestLog.fields.log_level, "info");
    assert.equal(requestLog.fields.vendor_id, null);
    assert.equal(requestLog.fields.environment, "test");
    assert.equal(requestLog.fields.idempotency_key, null);
    assert.equal(requestLog.fields.method, "GET");
    assert.equal(requestLog.fields.status_code, 200);
    assert.ok(Number.isFinite(Date.parse(requestLog.fields.timestamp)));

    const versionedBooking = await fetch(`http://127.0.0.1:${address.port}/api/v1/bookings`, {
      method: "POST"
    });
    assert.equal(versionedBooking.status, 400);
    assert.deepEqual(await versionedBooking.json(), { error: "IDEMPOTENCY_KEY_REQUIRED" });

    const unversionedBooking = await fetch(`http://127.0.0.1:${address.port}/api/bookings`, {
      method: "POST"
    });
    assert.equal(unversionedBooking.status, 404);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  }
});
