import assert from "node:assert/strict";
import test from "node:test";
import express from "express";
import { asyncHandler } from "../src/shared/asyncHandler.js";
import { createErrorHandler } from "../src/middleware/errorHandler.js";
import { notFoundHandler } from "../src/middleware/notFound.js";
import { ConflictError } from "../src/shared/errors.js";

async function withTestServer(run) {
  const app = express();
  app.use(express.json({ limit: "1kb" }));
  app.get("/failure", asyncHandler(async () => {
    throw new Error("private internal detail");
  }));
  app.get("/conflict", asyncHandler(async () => {
    throw new ConflictError("private conflict detail", "KEY_REUSED");
  }));
  app.use(notFoundHandler);
  app.use(createErrorHandler(console));

  const server = await new Promise((resolve, reject) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
    listener.once("error", reject);
  });
  const address = server.address();

  try {
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  }
}

test("global middleware handles malformed JSON, oversized bodies, async errors, and unknown routes", async () => {
  const originalError = console.error;
  console.error = () => undefined;
  try {
    await withTestServer(async (baseUrl) => {
      const malformed = await fetch(`${baseUrl}/anything`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{"
      });
      assert.equal(malformed.status, 400);
      assert.deepEqual(await malformed.json(), { error: "VALIDATION_ERROR" });

      const oversized = await fetch(`${baseUrl}/anything`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ value: "x".repeat(2048) })
      });
      assert.equal(oversized.status, 413);
      assert.deepEqual(await oversized.json(), { error: "PAYLOAD_TOO_LARGE" });

      const unknown = await fetch(`${baseUrl}/missing`);
      assert.equal(unknown.status, 404);
      assert.deepEqual(await unknown.json(), { error: "NOT_FOUND" });

      const failed = await fetch(`${baseUrl}/failure`);
      assert.equal(failed.status, 500);
      assert.deepEqual(await failed.json(), { error: "INTERNAL_ERROR" });

      const conflict = await fetch(`${baseUrl}/conflict`);
      assert.equal(conflict.status, 409);
      assert.deepEqual(await conflict.json(), { error: "KEY_REUSED" });
    });
  } finally {
    console.error = originalError;
  }
});
