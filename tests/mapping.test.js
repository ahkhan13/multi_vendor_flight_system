import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { EJSON } from "bson";
import { BookingService } from "../src/modules/bookings/bookings.service.js";
import { bookingSchema } from "../src/modules/bookings/bookings.schemas.js";
import { createVendorRateLimitMiddleware } from "../src/middleware/rateLimit.js";
import { decryptVendorSecret, encryptVendorSecret } from "../src/shared/crypto.js";
import {
  mapAirlineRequestToStandard,
  mapAirlineResponse,
  mapStandardResponseToAirline,
  MappingError
} from "../src/modules/mappings/mapping.engine.js";
import { createAirlineRequestSchema } from "../src/modules/mappings/request.schema.js";
const mapping = {
  airline_code: "6E",
  operation: "book",
  version: 1,
  is_active: true,
  created_at: /* @__PURE__ */ new Date("2026-01-01T00:00:00Z"),
  request_map: [
    { internal: "booking_ref", airline: "booking.reference", type: "string", required: true },
    { internal: "passengers[].first_name", airline: "Travellers[].GivenName", type: "string", required: true },
    {
      internal: "passengers[].gender",
      airline: "Travellers[].Gender",
      type: "string",
      required: true,
      transform: { kind: "enum_map", map: { MALE: "M", FEMALE: "F" } }
    }
  ],
  response_map: [
    {
      internal: "status",
      airline: "booking.status",
      transform: { kind: "enum_map", map: { OK: "CONFIRMED" } }
    },
    { internal: "airline_pnr", airline: "pnr" }
  ]
};
test("validates the airline-specific request shape and rejects other shapes", () => {
  const schema = createAirlineRequestSchema(mapping);
  assert.equal(schema.safeParse({
    airline_code: "6E",
    booking: { reference: "REF-1" },
    Travellers: [{ GivenName: "Ada", Gender: "M" }]
  }).success, true);
  assert.equal(schema.safeParse({
    airline_code: "6E",
    booking: { reference: "REF-1" },
    pax: [{ first_name: "Ada" }]
  }).success, false);
});
test("the 6E and AI seed mappings validate their own body shape and normalize it", () => {
  const seedPath = path.resolve(process.cwd(), "src/db/seeds/airline_field_mappings.json");
  const mappings = EJSON.parse(readFileSync(seedPath, "utf8"));
  const sixE = mappings.find((item) => item.airline_code === "6E");
  const airIndia = mappings.find((item) => item.airline_code === "AI");
  assert.ok(sixE);
  assert.ok(airIndia);
  const sixEBody = {
    airline_code: "6E",
    booking: { reference: "REF-6E" },
    contact: { full_name: "Ada Lovelace", email_address: "ada@example.com", mobile: "+15551234567" },
    journey: [{ from: "DEL", to: "BOM", departure_time: "2027-01-01T10:00:00Z" }],
    travellers: [{
      given_name: "Ada",
      surname: "Lovelace",
      email_address: "ada@example.com",
      sex: "F",
      birth_date: "1990-01-01"
    }],
    payment: { amount: 125.5, currency: "INR", type: "card" }
  };
  const parsed6E = createAirlineRequestSchema(sixE).parse(sixEBody);
  const normalized6E = mapAirlineRequestToStandard(parsed6E, sixE);
  assert.equal(bookingSchema.safeParse({ ...normalized6E, airline_code: "6E" }).success, true);
  const aiBody = {
    airline_code: "AI",
    booking: { locator: "REF-AI" },
    contact: { name: "Ada Lovelace", email: "ada@example.com", telephone: "+15551234567" },
    itinerary: [{ origin_code: "DEL", destination_code: "BOM", departure: "2027-01-01T10:00:00Z" }],
    pax: [{
      forename: "Ada",
      surname: "Lovelace",
      email: "ada@example.com",
      gender_code: "2",
      dob: "1990-01-01"
    }],
    pricing: { amount: 125.5, currency: "INR" },
    payment: { method: "card" }
  };
  const parsedAI = createAirlineRequestSchema(airIndia).parse(aiBody);
  const normalizedAI = mapAirlineRequestToStandard(parsedAI, airIndia);
  assert.equal(bookingSchema.safeParse({ ...normalizedAI, airline_code: "AI" }).success, true);
});
test("maps airline field names and enum values back to standard names", () => {
  const parsed = createAirlineRequestSchema(mapping).parse({
    airline_code: "6E",
    booking: { reference: "REF-1" },
    Travellers: [{ GivenName: "Ada", Gender: "M" }]
  });
  const standard = mapAirlineRequestToStandard(parsed, mapping);
  assert.deepEqual(standard, {
    booking_ref: "REF-1",
    passengers: [{ first_name: "Ada", gender: "MALE" }]
  });
});
test("round-trips the response mapping and rejects an unmapped enum", () => {
  const airline = mapStandardResponseToAirline({
    status: "CONFIRMED",
    airline_pnr: "ABC123"
  }, mapping);
  assert.deepEqual(mapAirlineResponse(airline, mapping), {
    status: "CONFIRMED",
    airline_pnr: "ABC123"
  });
  assert.throws(
    () => mapAirlineRequestToStandard({
      airline_code: "6E",
      booking: { reference: "REF-1" },
      Travellers: [{ GivenName: "Ada", Gender: "X" }]
    }, mapping),
    MappingError
  );
});
test("persists an unmapped enum as FAILED and returns 422", async () => {
  const failures = [];
  const repository = {
    reserve: async () => ({ kind: "created", id: 1 }),
    failAndRefund: async (...args) => failures.push(args)
  };
  const outcome = await new BookingService(repository, console).create(
    1,
    "idem-1",
    "6E",
    1,
    mapping,
    {
      airline_code: "6E",
      booking: { reference: "REF-1" },
      Travellers: [{ GivenName: "Ada", Gender: "X" }]
    },
    {
      airline_code: "6E",
      booking: { reference: "REF-1" },
      Travellers: [{ GivenName: "Ada", Gender: "X" }]
    },
    null
  );
  assert.equal(outcome.httpStatus, 422);
  assert.deepEqual(outcome.body, { error: "MAPPING_ERROR" });
  assert.deepEqual(failures, [[1, { error: "MAPPING_ERROR" }, 422]]);
});
test("records insufficient wallet balance without debiting", async () => {
  const repository = {
    reserve: async () => ({ kind: "insufficient_balance" })
  };
  const outcome = await new BookingService(repository, console).create(
    1,
    "idem-2",
    "6E",
    1,
    mapping,
    {},
    { airline_code: "6E" },
    { amount: "20.0000", currency: "INR" }
  );
  assert.equal(outcome.httpStatus, 402);
  assert.deepEqual(outcome.body, { error: "INSUFFICIENT_BALANCE" });
});
test("refunds the atomic wallet debit when booking processing fails", async () => {
  let reservedCharge;
  let failedBooking;
  const refundableMapping = {
    ...mapping,
    request_map: [
      { internal: "booking_ref", airline: "booking.reference", type: "string", required: true },
      { internal: "contact.name", airline: "contact.name", type: "string", required: true },
      { internal: "contact.email", airline: "contact.email", type: "email", required: true },
      { internal: "contact.phone", airline: "contact.phone", type: "string", required: true },
      { internal: "segments[].origin", airline: "journey[].from", type: "string", required: true },
      { internal: "segments[].destination", airline: "journey[].to", type: "string", required: true },
      { internal: "segments[].departure_at", airline: "journey[].departure", type: "datetime", required: true },
      { internal: "passengers[].first_name", airline: "pax[].first", type: "string", required: true },
      { internal: "passengers[].last_name", airline: "pax[].last", type: "string", required: true },
      { internal: "passengers[].email", airline: "pax[].email", type: "email", required: true },
      {
        internal: "passengers[].gender",
        airline: "pax[].sex",
        type: "string",
        required: true,
        transform: { kind: "enum_map", map: { MALE: "M" } }
      },
      { internal: "passengers[].date_of_birth", airline: "pax[].dob", type: "date", required: true },
      { internal: "payment.amount", airline: "payment.amount", type: "number", required: true },
      { internal: "payment.currency", airline: "payment.currency", type: "string", required: true },
      { internal: "payment.method", airline: "payment.method", type: "string", required: true }
    ],
    response_map: []
  };
  const body = {
    airline_code: "6E",
    booking: { reference: "REF-1" },
    contact: { name: "Ada", email: "ada@example.com", phone: "+15551234567" },
    journey: [{ from: "DEL", to: "BOM", departure: "2027-01-01T10:00:00Z" }],
    pax: [{
      first: "Ada",
      last: "Lovelace",
      email: "ada@example.com",
      sex: "M",
      dob: "1990-01-01"
    }],
    payment: { amount: 20, currency: "INR", method: "card" }
  };
  const repository = {
    reserve: async (...args) => {
      reservedCharge = args[5];
      return { kind: "created", id: 3 };
    },
    failAndRefund: async (...args) => {
      failedBooking = args;
    }
  };
  const outcome = await new BookingService(repository, console).create(
    1,
    "idem-3",
    "6E",
    1,
    refundableMapping,
    body,
    body,
    { amount: "20.0000", currency: "INR" }
  );
  assert.equal(outcome.httpStatus, 422);
  assert.deepEqual(reservedCharge, { amount: "20.0000", currency: "INR" });
  assert.deepEqual(failedBooking, [3, { error: "MAPPING_ERROR" }, 422]);
});
test("replays the stored final response for an identical idempotency request", async () => {
  const repository = {
    findByIdempotencyKey: async () => ({
        id: 1,
        request_hash: "not-matching",
        status: "CONFIRMED",
        response_body: { booking_ref: "REF-1" },
        http_status: 201
    })
  };
  const service = new BookingService(repository, console);
  const result = await service.replayIfExists(1, "idem-1", {});
  assert.equal(result?.httpStatus, 409);
  assert.deepEqual(result?.body, { error: "KEY_REUSED" });
  const matchingHashRepository = {
    findByIdempotencyKey: async () => ({
          id: 1,
          request_hash: createHash("sha256").update("{}").digest("hex"),
          status: "CONFIRMED",
          response_body: { booking_ref: "REF-1" },
          http_status: 201
    })
  };
  const matchingResult = await new BookingService(matchingHashRepository, console).replayIfExists(1, "idem-1", {});
  assert.deepEqual(matchingResult, {
    httpStatus: 201,
    body: { booking_ref: "REF-1" },
    replayed: true
  });
});
test("rate limit middleware rejects requests above the configured vendor limit", async () => {
  let redisKey = "";
  const fakeRedis = {
    eval: async (_script, _keyCount, key) => {
      redisKey = key;
      return 2;
    }
  };
  const middleware = createVendorRateLimitMiddleware(fakeRedis, console, 1, 6e4);
  const request = {
    authenticatedVendor: { id: 1, allowed_ips: [] }
  };
  const responseState = {
    code: 200,
    headers: {}
  };
  const response = {
    setHeader: (name, value) => {
      responseState.headers[name] = value;
    },
    status: (code) => {
      responseState.code = code;
      return response;
    },
    json: (body) => {
      responseState.body = body;
      return response;
    }
  };
  await middleware(request, response, () => void 0);
  assert.equal(responseState.code, 429);
  assert.deepEqual(responseState.body, { error: "RATE_LIMITED" });
  assert.match(redisKey, /vendor:1:/);
});
test("vendor signing secrets encrypt and decrypt with the environment key", () => {
  const originalKey = process.env.VENDOR_SECRET_ENCRYPTION_KEY;
  process.env.VENDOR_SECRET_ENCRYPTION_KEY = "a".repeat(64);
  try {
    const secret = "sample-signing-secret";
    const encrypted = encryptVendorSecret(secret);
    assert.notEqual(encrypted, secret);
    assert.equal(decryptVendorSecret(encrypted), secret);
  } finally {
    if (originalKey === void 0) delete process.env.VENDOR_SECRET_ENCRYPTION_KEY;
    else process.env.VENDOR_SECRET_ENCRYPTION_KEY = originalKey;
  }
});
