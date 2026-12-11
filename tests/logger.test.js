import assert from "node:assert/strict";
import test from "node:test";
import { logEvent, runWithLogContext } from "../src/infra/logger.js";

test("common logger adds request and environment fields to structured events", async () => {
  let event;
  const logger = {
    warn(fields, message) {
      event = { fields, message };
    }
  };
  const request = {
    requestId: "request-123",
    authenticatedVendor: { id: 42 },
    idempotencyKey: "booking-123"
  };

  await new Promise((resolve) => {
    runWithLogContext({ request, environment: "test" }, () => {
      setImmediate(() => {
        logEvent(logger, "warn", "Authentication rejected", { status_code: 401 });
        resolve();
      });
    });
  });

  assert.equal(event.message, "Authentication rejected");
  assert.deepEqual({
    request_id: event.fields.request_id,
    log_level: event.fields.log_level,
    vendor_id: event.fields.vendor_id,
    environment: event.fields.environment,
    idempotency_key: event.fields.idempotency_key,
    status_code: event.fields.status_code
  }, {
    request_id: "request-123",
    log_level: "warn",
    vendor_id: 42,
    environment: "test",
    idempotency_key: "booking-123",
    status_code: 401
  });
  assert.ok(Number.isFinite(Date.parse(event.fields.timestamp)));
});
