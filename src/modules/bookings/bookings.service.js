import { randomInt, createHash } from "node:crypto";
import {
  MappingError,
  mapAirlineRequestToStandard,
  mapAirlineResponse,
  mapBookingRequest,
  mapStandardResponseToAirline
} from "../mappings/mapping.engine.js";
import { createAirlineRequestSchema } from "../mappings/request.schema.js";
import { bookingSchema } from "./bookings.schemas.js";
import { ERROR_MESSAGES } from "../../shared/errors.js";
import { logEvent } from "../../infra/logger.js";

const PNR_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const sorted = Object.keys(value).sort().map(
      (key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`
    );
    return `{${sorted.join(",")}}`;
  }
  return JSON.stringify(value);
}

function requestHash(request) {
  return createHash("sha256").update(canonicalJson(request)).digest("hex");
}

function generatePnr() {
  return Array.from({ length: 6 }, () => PNR_ALPHABET[randomInt(PNR_ALPHABET.length)]).join("");
}

function failure(error, httpStatus) {
  return { httpStatus, body: { error }, replayed: false };
}

function isPgError(error, code) {
  return typeof error === "object" && error !== null && "code" in error && error.code === code;
}

class BookingService {
  constructor(repository, logger = console, resolveMapping = async () => null) {
    this.repository = repository;
    this.logger = logger;
    this.resolveMapping = resolveMapping;
  }

  async createFromRequest(vendorId, idempotencyKey, airline, originalBody) {
    const airlineCode = airline.code;
    try {
      const mapping = await this.resolveMapping(airlineCode, "book");
      if (!mapping) {
        return this.create(
          vendorId,
          idempotencyKey,
          airlineCode,
          airline.id,
          null,
          originalBody,
          originalBody,
          null
        );
      }

      const validatedAirlineBody = createAirlineRequestSchema(mapping).safeParse(originalBody);
      if (!validatedAirlineBody.success) {
        return {
          httpStatus: 400,
          body: {
            error: ERROR_MESSAGES.VALIDATION_ERROR,
            details: validatedAirlineBody.error.flatten()
          },
          replayed: false
        };
      }

      let standard;
      try {
        standard = mapAirlineRequestToStandard(validatedAirlineBody.data, mapping);
      } catch (error) {
        if (!(error instanceof MappingError)) throw error;
        return failure(ERROR_MESSAGES.MAPPING_ERROR, 500);
      }
      const canonical = bookingSchema.safeParse({ ...standard, airline_code: airlineCode });
      if (!canonical.success) {
        return {
          httpStatus: 400,
          body: {
            error: ERROR_MESSAGES.VALIDATION_ERROR,
            details: canonical.error.flatten()
          },
          replayed: false
        };
      }

      return this.create(
        vendorId,
        idempotencyKey,
        airlineCode,
        airline.id,
        mapping,
        validatedAirlineBody.data,
        originalBody,
        {
          amount: canonical.data.payment.amount.toFixed(4),
          currency: canonical.data.payment.currency
        }
      );
    } catch (error) {
      if (error instanceof MappingError) {
        return failure(ERROR_MESSAGES.MAPPING_ERROR, 500);
      }
      throw error;
    }
  }

  async replayIfExists(vendorId, idempotencyKey, originalBody) {
    const existing = await this.repository.findByIdempotencyKey(vendorId, idempotencyKey);
    return existing ? this.resolveExisting(existing, requestHash(originalBody)) : null;
  }

  async create(vendorId, idempotencyKey, airlineCode, airlineId, mapping, validatedAirlineBody, originalBody, charge) {
    const hash = requestHash(originalBody);
    const reservation = await this.repository.reserve(
      vendorId,
      idempotencyKey,
      airlineId,
      hash,
      originalBody,
      charge
    );
    if (reservation.kind === "insufficient_balance") {
      return failure(ERROR_MESSAGES.INSUFFICIENT_BALANCE, 402);
    }
    if (reservation.kind === "existing") {
      return this.resolveExisting(reservation.existing, hash);
    }
    if (reservation.kind !== "created") {
      return failure(ERROR_MESSAGES.INTERNAL_ERROR, 500);
    }
    const bookingId = reservation.id;
    if (!mapping) return this.finishFailure(bookingId, ERROR_MESSAGES.MAPPING_NOT_FOUND, 500);

    try {
      const standard = mapAirlineRequestToStandard(validatedAirlineBody, mapping);
      const parsed = bookingSchema.safeParse({ ...standard, airline_code: airlineCode });
      if (!parsed.success) {
        throw new MappingError(ERROR_MESSAGES.MAPPING_DID_NOT_PRODUCE_BOOKING);
      }
      const request = parsed.data;
      const airlineRequest = mapBookingRequest(request, mapping);
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const pnr = generatePnr();
        const standardResponse = {
          booking_ref: request.booking_ref,
          status: "CONFIRMED",
          airline_pnr: pnr,
          total_amount: request.payment.amount
        };
        const airlineResponse = mapStandardResponseToAirline(standardResponse, mapping);
        const vendorResponse = mapAirlineResponse(airlineResponse, mapping);
        for (const key of ["booking_ref", "status", "airline_pnr", "total_amount"]) {
          if (!Object.hasOwn(vendorResponse, key)) {
            throw new MappingError(ERROR_MESSAGES.MAPPING_RESPONSE_FIELD_MISSING(key));
          }
        }
        const airlinePayload = { request: airlineRequest, response: airlineResponse };
        const outcome = {
          httpStatus: 201,
          body: vendorResponse,
          replayed: false
        };
        try {
          await this.repository.finalize(
            bookingId,
            request.booking_ref,
            pnr,
            airlinePayload,
            outcome.body,
            outcome.httpStatus
          );
          return outcome;
        } catch (error) {
          if (isPgError(error, "23505") && attempt < 4) continue;
          throw error;
        }
      }
      throw new Error(ERROR_MESSAGES.PNR_ALLOCATION_FAILED);
    } catch (error) {
      if (error instanceof MappingError) {
        return this.finishFailure(bookingId, ERROR_MESSAGES.MAPPING_ERROR, 422);
      }
      logEvent(this.logger, "error", "Booking processing failed", {
        err: error,
        vendorId,
        idempotencyKey
      });
      return this.finishFailure(bookingId, ERROR_MESSAGES.INTERNAL_ERROR, 500);
    }
  }

  resolveExisting(existing, hash) {
    if (existing.request_hash !== hash) return failure(ERROR_MESSAGES.KEY_REUSED, 409);
    if (existing.status === "PENDING") return failure(ERROR_MESSAGES.IN_PROGRESS, 409);
    return {
      httpStatus: existing.http_status ?? 500,
      body: existing.response_body ?? { error: ERROR_MESSAGES.INTERNAL_ERROR },
      replayed: true
    };
  }

  async finishFailure(bookingId, error, httpStatus) {
    const outcome = failure(error, httpStatus);
    await this.repository.failAndRefund(bookingId, outcome.body, outcome.httpStatus);
    return outcome;
  }
}

export { BookingService };
