import assert from "node:assert/strict";
import test from "node:test";
import { BookingService } from "../src/modules/bookings/bookings.service.js";

const requestMap = [
  ["booking_ref", "booking.reference", "string"],
  ["contact.name", "contact.name", "string"],
  ["contact.email", "contact.email", "email"],
  ["contact.phone", "contact.phone", "string"],
  ["segments[].origin", "journey[].origin", "string"],
  ["segments[].destination", "journey[].destination", "string"],
  ["segments[].departure_at", "journey[].departure", "datetime"],
  ["passengers[].first_name", "passengers[].first", "string"],
  ["passengers[].last_name", "passengers[].last", "string"],
  ["passengers[].email", "passengers[].email", "email"],
  ["passengers[].gender", "passengers[].gender", "string"],
  ["passengers[].date_of_birth", "passengers[].dob", "date"],
  ["payment.amount", "payment.amount", "number"],
  ["payment.currency", "payment.currency", "string"],
  ["payment.method", "payment.method", "string"]
].map(([internal, airline, type]) => ({ internal, airline, type, required: true }));

const responseMap = [
  { internal: "booking_ref", airline: "booking.reference" },
  { internal: "status", airline: "booking.status" },
  { internal: "airline_pnr", airline: "booking.pnr" },
  { internal: "total_amount", airline: "booking.total" }
];

const mapping = {
  airline_code: "6E",
  operation: "book",
  version: 1,
  request_map: requestMap,
  response_map: responseMap
};

const body = {
  airline_code: "6E",
  booking: { reference: "REF-100" },
  contact: { name: "Ada Lovelace", email: "ada@example.com", phone: "+15551234567" },
  journey: [{ origin: "DEL", destination: "BOM", departure: "2027-01-01T10:00:00Z" }],
  passengers: [{
    first: "Ada",
    last: "Lovelace",
    email: "ada@example.com",
    gender: "FEMALE",
    dob: "1990-01-01"
  }],
  payment: { amount: 20.25, currency: "INR", method: "card" }
};

test("booking service resolves mappings, validates, charges, and finalizes a booking", async () => {
  let reservation;
  let finalized;
  const repository = {
    reserve: async (...args) => {
      reservation = args;
      return { kind: "created", id: 21 };
    },
    finalize: async (...args) => {
      finalized = args;
    }
  };
  const service = new BookingService(repository, console, async () => mapping);

  const outcome = await service.createFromRequest(
    5,
    "idem-100",
    { id: 9, code: "6E" },
    body
  );

  assert.equal(outcome.httpStatus, 201);
  assert.equal(outcome.body.booking_ref, "REF-100");
  assert.equal(finalized[0], 21);
  assert.equal(finalized[1], "REF-100");
  assert.deepEqual(reservation.slice(0, 3), [5, "idem-100", 9]);
  assert.deepEqual(reservation[5], { amount: "20.2500", currency: "INR" });
});

test("booking service rejects invalid airline payloads before reserving", async () => {
  let reserved = false;
  const repository = {
    reserve: async () => {
      reserved = true;
      return { kind: "created", id: 22 };
    }
  };
  const service = new BookingService(repository, console, async () => mapping);

  const outcome = await service.createFromRequest(
    5,
    "idem-invalid",
    { id: 9, code: "6E" },
    { airline_code: "6E", booking: { reference: "REF-INVALID" } }
  );

  assert.equal(outcome.httpStatus, 400);
  assert.equal(outcome.body.error, "VALIDATION_ERROR");
  assert.equal(reserved, false);
});
