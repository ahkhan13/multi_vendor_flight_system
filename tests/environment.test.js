import assert from "node:assert/strict";
import test from "node:test";
import { loadConfig } from "../src/config/env.js";

const validEnvironment = {
  PG_URL: "postgresql://flight:secret@localhost:5432/flight",
  MONGO_URL: "mongodb://localhost:27017",
  MONGO_DB: "flight_booking",
  REDIS_URL: "redis://localhost:6379/0",
  VENDOR_SECRET_ENCRYPTION_KEY: "a".repeat(64)
};

test("validates and normalizes required runtime environment", () => {
  const config = loadConfig({
    ...validEnvironment,
    PORT: "3010"
  });

  assert.equal(config.port, 3010);
  assert.equal(config.mongoDb, "flight_booking");
  assert.equal(config.encryptionKey, "a".repeat(64));
  assert.equal(config.host, "127.0.0.1");
  assert.equal(config.nodeEnv, "development");
});

test("requires a certificate and private key together and in production", () => {
  assert.throws(
    () => loadConfig({ ...validEnvironment, NODE_ENV: "production" }),
    /TLS certificate and key are required in production/
  );
  assert.throws(
    () => loadConfig({ ...validEnvironment, TLS_CERT_FILE: "/run/tls/cert.pem" }),
    /TLS_CERT_FILE and TLS_KEY_FILE must be configured together/
  );

  const config = loadConfig({
    ...validEnvironment,
    NODE_ENV: "production",
    HOST: "0.0.0.0",
    TLS_CERT_FILE: "/run/tls/cert.pem",
    TLS_KEY_FILE: "/run/tls/key.pem"
  });
  assert.equal(config.tlsCertFile, "/run/tls/cert.pem");
  assert.equal(config.tlsKeyFile, "/run/tls/key.pem");
  assert.equal(config.host, "0.0.0.0");
});

test("reports invalid environment keys without including secret values", () => {
  assert.throws(
    () => loadConfig({ VENDOR_SECRET_ENCRYPTION_KEY: "do-not-print-this" }),
    (error) => error.message.includes("PG_URL") && !error.message.includes("do-not-print-this")
  );
});
