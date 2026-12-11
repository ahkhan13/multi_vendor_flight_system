class AppError extends Error {
  constructor(message, { status = 500, code = ERROR_MESSAGES.INTERNAL_ERROR } = {}) {
    super(message);
    this.name = new.target.name;
    this.status = status;
    this.code = code;
  }
}

class NotFoundError extends AppError {
  constructor(message = ERROR_MESSAGES.NOT_FOUND, code = ERROR_MESSAGES.NOT_FOUND) {
    super(message, { status: 404, code });
  }
}

class ConflictError extends AppError {
  constructor(message, code = ERROR_MESSAGES.IN_PROGRESS) {
    super(message, { status: 409, code });
  }
}

const API_ERROR_MESSAGES = {
  VALIDATION_ERROR: "VALIDATION_ERROR",
  INTERNAL_ERROR: "INTERNAL_ERROR",
  UNAUTHORIZED: "UNAUTHORIZED",
  IP_NOT_ALLOWED: "IP_NOT_ALLOWED",
  IDEMPOTENCY_KEY_REQUIRED: "IDEMPOTENCY_KEY_REQUIRED",
  KEY_REUSED: "KEY_REUSED",
  IN_PROGRESS: "IN_PROGRESS",
  AIRLINE_NOT_FOUND: "AIRLINE_NOT_FOUND",
  AIRLINE_NOT_ALLOWED: "AIRLINE_NOT_ALLOWED",
  MAPPING_NOT_FOUND: "MAPPING_NOT_FOUND",
  MAPPING_ERROR: "MAPPING_ERROR",
  INSUFFICIENT_BALANCE: "INSUFFICIENT_BALANCE",
  RATE_LIMITED: "RATE_LIMITED",
  RATE_LIMIT_UNAVAILABLE: "RATE_LIMIT_UNAVAILABLE",
  AUTH_NONCE_UNAVAILABLE: "AUTH_NONCE_UNAVAILABLE",
  NOT_FOUND: "NOT_FOUND",
  PAYLOAD_TOO_LARGE: "PAYLOAD_TOO_LARGE"
};
const ERROR_MESSAGES = {
  ...API_ERROR_MESSAGES,
  PG_URL_REQUIRED: "PG_URL is required",
  MONGO_URL_REQUIRED: "MONGO_URL is required",
  MONGO_DB_REQUIRED: "MONGO_DB is required",
  REDIS_URL_REQUIRED: "REDIS_URL is required",
  ENCRYPTION_KEY_REQUIRED: "VENDOR_SECRET_ENCRYPTION_KEY must be 64 hexadecimal characters",
  SECRET_DECRYPT_FAILED: "Could not decrypt vendor signing secret",
  ISSUE_TOKEN_USAGE: "Usage: npm run issue-token -- <vendorId>",
  VENDOR_NOT_FOUND: (vendorId) => `Vendor not found: ${vendorId}`,
  CREDIT_WALLET_USAGE: "Usage: npm run wallet:credit -- <vendorId> <CURRENCY> <amount> <reference>",
  ACTIVE_VENDOR_NOT_FOUND: "Active vendor not found",
  WALLET_CREATE_FAILED: "Wallet could not be created",
  CREDIT_REFERENCE_REUSED: "CREDIT_REFERENCE_REUSED",
  ACTIVE_MAPPING_MISSING: (airlineCode) => `Active ${airlineCode} mapping missing after seed`,
  DUPLICATE_MAPPING_INSERT_SUCCEEDED: "Expected second active 6E mapping to fail",
  MISSING_REQUEST_MAP_ACCEPTED: "Expected missing request_map document to fail validation",
  AMOUNT_DECIMAL_SCALE: "Amount supports up to 4 decimal places",
  BOOKING_NOT_FINALIZED: "Booking reservation could not be finalized",
  PNR_ALLOCATION_FAILED: "Unable to allocate unique PNR",
  MAPPING_DID_NOT_PRODUCE_BOOKING: "Airline mapping did not produce a valid standard booking request",
  MAPPING_PATH_EMPTY: "Mapping path cannot be empty",
  MAPPING_PATH_INVALID: (path) => `Invalid mapping path: ${path}`,
  MAPPING_REQUEST_PATH_INVALID: (path) => `Invalid request mapping path: ${path}`,
  MAPPING_EXPECTED_ARRAY: (path) => `Expected an array at mapping path ${path}`,
  MAPPING_ARRAY_PATH_MISMATCH: (path) => `Source and target array paths do not match for ${path}`,
  MAPPING_TRANSFORM_UNSUPPORTED: (kind) => `Unsupported transform: ${kind}`,
  MAPPING_ENUM_NOT_UNIQUE: (value) => `No unique enum mapping for value ${value}`,
  MAPPING_ENUM_NOT_FOUND: (value) => `No enum mapping for value ${value}`,
  MAPPING_TYPE_MISSING: "Missing or unsupported type for airline request mapping",
  MAPPING_AIRLINE_CODE_OVERRIDE: "Mapping cannot override airline_code",
  MAPPING_RESPONSE_FIELD_MISSING: (field) => `Response mapping is missing ${field}`
};
export {
  AppError,
  ConflictError,
  API_ERROR_MESSAGES,
  ERROR_MESSAGES,
  NotFoundError
};
