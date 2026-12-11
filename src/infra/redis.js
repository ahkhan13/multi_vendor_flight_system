import "dotenv/config";
import Redis from "ioredis";
import { ERROR_MESSAGES } from "../shared/errors.js";
import { logEvent } from "./logger.js";

function createRedisClient(url = process.env.REDIS_URL, logger = console) {
  if (!url) throw new Error(ERROR_MESSAGES.REDIS_URL_REQUIRED);
  const client = new Redis(url, {
    lazyConnect: true,
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
    retryStrategy: (attempt) => attempt < 3 ? 250 : null
  });
  client.on("error", (error) => {
    logEvent(logger, "error", "Redis client error", { err: error });
  });
  return client;
}

async function closeRedis(client) {
  if (client.status === "ready") {
    await client.quit();
  } else if (client.status !== "end") {
    client.disconnect();
  }
}

export { closeRedis, createRedisClient };
