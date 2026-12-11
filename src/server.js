import { createServer as createHttpServer } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import { readFile } from "node:fs/promises";
import { loadConfig } from "./config/env.js";
import { createContainer } from "./container.js";
import { logEvent } from "./infra/logger.js";

let runtime;
let shuttingDown = false;
let shutdownRequested = false;
let requestedSignal;

async function startServer() {
  const config = loadConfig();
  const container = createContainer(config);
  try {
    await container.connect();
    if (shutdownRequested) {
      await container.close();
      return;
    }
    const tlsOptions = config.tlsCertFile
      ? {
          cert: await readFile(config.tlsCertFile),
          key: await readFile(config.tlsKeyFile)
        }
      : null;
    const listener = tlsOptions
      ? createHttpsServer(tlsOptions, container.app)
      : createHttpServer(container.app);
    const server = await new Promise((resolve, reject) => {
      listener.once("error", reject);
      listener.listen(config.port, config.host, () => resolve(listener));
    });
    runtime = { container, server, environment: config.nodeEnv };
    logEvent(container.logger, "info", "Flight booking API listening", {
      environment: config.nodeEnv,
      host: config.host,
      port: config.port,
      protocol: tlsOptions ? "https" : "http"
    });
    server.on("error", (error) => handleFatalError("HTTP server error", error));
    if (shutdownRequested) await shutdown(requestedSignal);
  } catch (error) {
    try {
      await container.close();
    } catch (closeError) {
      logEvent(container.logger, "error", "Startup cleanup failed", {
        err: closeError,
        environment: config.nodeEnv
      });
    }
    throw error;
  }
}

async function shutdown(signal) {
  shutdownRequested = true;
  requestedSignal ??= signal;
  if (shuttingDown || !runtime) return;
  shuttingDown = true;
  const { container, server } = runtime;
  logEvent(container.logger, "info", "Graceful shutdown started", {
    environment: runtime.environment,
    signal
  });

  const serverClosed = await new Promise((resolve) => {
    if (!server.listening) {
      resolve(true);
      return;
    }
    server.close((error) => {
      if (error) {
        logEvent(container.logger, "error", "HTTP server shutdown failed", {
          err: error,
          environment: runtime.environment
        });
      }
      resolve(!error);
    });
  });
  try {
    await container.close();
  } catch (error) {
    logEvent(container.logger, "error", "Resource shutdown failed", {
      err: error,
      environment: runtime.environment
    });
    process.exitCode = 1;
  }
  if (!serverClosed) process.exitCode = 1;
}

function handleFatalError(label, error) {
  if (runtime) {
    logEvent(runtime.container.logger, "fatal", label, {
      err: error,
      environment: runtime.environment
    });
  } else {
    logEvent(console, "error", label, { err: error });
  }
  process.exitCode = 1;
  shutdown(label).catch((shutdownError) => {
    logEvent(console, "error", "Graceful shutdown failed", { err: shutdownError });
    process.exitCode = 1;
  });
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("unhandledRejection", (error) => handleFatalError("Unhandled promise rejection", error));
process.on("uncaughtException", (error) => handleFatalError("Uncaught exception", error));

startServer().catch((error) => {
  console.error("API startup failed", error);
  process.exitCode = 1;
});
