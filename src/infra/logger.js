import { AsyncLocalStorage } from "node:async_hooks";
import pino from "pino";

const logContext = new AsyncLocalStorage();

function createLogger(level = process.env.LOG_LEVEL ?? "info") {
  return pino({ level });
}

function runWithLogContext(context, callback) {
  return logContext.run(context, callback);
}

function logEvent(logger, level, message, context = {}) {
  const activeContext = logContext.getStore() ?? {};
  const request = context.request ?? activeContext.request;
  const {
    request: _request,
    environment,
    vendorId,
    idempotencyKey,
    ...fields
  } = context;
  const method = logger?.[level];
  if (typeof method !== "function") {
    throw new TypeError(`Logger does not support level: ${level}`);
  }

  method.call(logger, {
    ...fields,
    request_id: request?.requestId ?? activeContext.requestId ?? null,
    log_level: level,
    vendor_id: request?.authenticatedVendor?.id ?? vendorId ?? activeContext.vendorId ?? null,
    environment: environment ?? activeContext.environment ?? process.env.NODE_ENV ?? "development",
    timestamp: new Date().toISOString(),
    idempotency_key: request?.idempotencyKey ?? idempotencyKey ?? activeContext.idempotencyKey ?? null
  }, message);
}

export { createLogger, logEvent, runWithLogContext };
