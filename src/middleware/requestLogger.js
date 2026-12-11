import { randomUUID } from "node:crypto";
import { logEvent, runWithLogContext } from "../infra/logger.js";

function createRequestLogger(logger, environment) {
  return function requestLogger(request, response, next) {
    request.requestId = randomUUID();
    response.setHeader("X-Request-ID", request.requestId);
    const startedAt = process.hrtime.bigint();

    response.on("finish", () => {
      const durationMs = Number(process.hrtime.bigint() - startedAt) / 1e6;
      const level = response.statusCode >= 500
        ? "error"
        : response.statusCode >= 400 ? "warn" : "info";
      logEvent(logger, level, "HTTP request completed", {
        request,
        environment,
        method: request.method,
        path: request.path,
        status_code: response.statusCode,
        duration_ms: durationMs
      });
    });

    runWithLogContext({ request, environment }, next);
  };
}

export { createRequestLogger };
