import "dotenv/config";
import { Client, Pool } from "pg";
import { ERROR_MESSAGES } from "../shared/errors.js";
import { logEvent } from "./logger.js";

function pgUrl(value = process.env.PG_URL) {
  if (!value) throw new Error(ERROR_MESSAGES.PG_URL_REQUIRED);
  return value;
}

function createPostgresPool(connectionString = pgUrl(), logger = console) {
  const pool = new Pool({ connectionString });
  pool.on("error", (error) => {
    logEvent(logger, "error", "Unexpected PostgreSQL idle client error", { err: error });
  });
  return pool;
}

function createPostgresClient(connectionString = pgUrl()) {
  return new Client({ connectionString });
}

export { createPostgresClient, createPostgresPool, pgUrl };
