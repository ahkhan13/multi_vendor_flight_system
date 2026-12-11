import "dotenv/config";
import { z } from "zod";

const optionalPath = z.preprocess(
  (value) => value === "" ? undefined : value,
  z.string().min(1).optional()
);

const environmentSchema = z.object({
  PG_URL: z.string().url(),
  MONGO_URL: z.string().url(),
  MONGO_DB: z.string().min(1),
  REDIS_URL: z.string().url(),
  VENDOR_SECRET_ENCRYPTION_KEY: z.string().regex(/^[a-fA-F0-9]{64}$/),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  HOST: z.string().min(1).default("127.0.0.1"),
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  TLS_CERT_FILE: optionalPath,
  TLS_KEY_FILE: optionalPath,
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info")
}).superRefine((value, context) => {
  const hasCertificate = Boolean(value.TLS_CERT_FILE);
  const hasKey = Boolean(value.TLS_KEY_FILE);
  if (hasCertificate !== hasKey) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: [hasCertificate ? "TLS_KEY_FILE" : "TLS_CERT_FILE"],
      message: "TLS_CERT_FILE and TLS_KEY_FILE must be configured together"
    });
  }
  if (value.NODE_ENV === "production" && !hasCertificate) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["TLS_CERT_FILE"],
      message: "TLS certificate and key are required in production"
    });
  }
});

function loadConfig(environment = process.env) {
  const parsed = environmentSchema.safeParse(environment);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`);
    throw new Error(`Invalid environment configuration: ${issues.join("; ")}`);
  }

  return {
    postgresUrl: parsed.data.PG_URL,
    mongoUrl: parsed.data.MONGO_URL,
    mongoDb: parsed.data.MONGO_DB,
    redisUrl: parsed.data.REDIS_URL,
    encryptionKey: parsed.data.VENDOR_SECRET_ENCRYPTION_KEY,
    port: parsed.data.PORT,
    host: parsed.data.HOST,
    nodeEnv: parsed.data.NODE_ENV,
    tlsCertFile: parsed.data.TLS_CERT_FILE,
    tlsKeyFile: parsed.data.TLS_KEY_FILE,
    logLevel: parsed.data.LOG_LEVEL
  };
}

export { loadConfig };
