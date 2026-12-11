import express from "express";
import { createBookingsRouter } from "./modules/bookings/bookings.routes.js";
import { asyncHandler } from "./shared/asyncHandler.js";
import { createErrorHandler } from "./middleware/errorHandler.js";
import { notFoundHandler } from "./middleware/notFound.js";
import { createRequestLogger } from "./middleware/requestLogger.js";
import { logEvent } from "./infra/logger.js";

function createApp(dependencies) {
  const { pool, mongo, redis, logger, environment = process.env.NODE_ENV ?? "development" } = dependencies;
  const app = express();

  app.use(createRequestLogger(logger, environment));
  app.use(express.json({
    limit: "1mb",
    verify: (request, _response, body) => {
      request.rawBody = Buffer.from(body);
    }
  }));
  app.get("/health/live", (_request, response) => {
    response.json({ status: "ok" });
  });
  app.get("/health/ready", asyncHandler(async (_request, response) => {
    const checks = await Promise.allSettled([
      pool.query("SELECT 1"),
      mongo.connect().then(({ db }) => db.command({ ping: 1 })),
      redis.ping()
    ]);
    const dependenciesStatus = {
      postgres: checks[0].status === "fulfilled" ? "ok" : "degraded",
      mongodb: checks[1].status === "fulfilled" ? "ok" : "degraded",
      redis: checks[2].status === "fulfilled" ? "ok" : "degraded"
    };
    checks.forEach((result, index) => {
      if (result.status === "rejected") {
        logEvent(logger, "error", `${Object.keys(dependenciesStatus)[index]} readiness check failed`, {
          err: result.reason,
          environment
        });
      }
    });
    const ready = Object.values(dependenciesStatus).every((status) => status === "ok");
    response.status(ready ? 200 : 503).json({
      status: ready ? "ok" : "degraded",
      dependencies: dependenciesStatus
    });
  }));
  app.use("/api/v1", createBookingsRouter(dependencies));
  app.use(notFoundHandler);
  app.use(createErrorHandler(logger));
  return app;
}

export { createApp };
