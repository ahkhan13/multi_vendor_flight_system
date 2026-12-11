import { z } from "zod";
import { ERROR_MESSAGES } from "../../shared/errors.js";
import { flightSegmentSchema } from "../flights/flights.schemas.js";
const codeSchema = z.string().regex(/^[A-Z0-9]{2,3}$/);
const airlineSelectorSchema = z.object({
  airline_code: codeSchema
}).passthrough();
const bookingSchema = z.object({
  airline_code: codeSchema,
  booking_ref: z.string().trim().min(1).max(100),
  contact: z.object({
    name: z.string().trim().min(1).max(200),
    email: z.string().email(),
    phone: z.string().trim().min(5).max(32)
  }),
  segments: z.array(flightSegmentSchema).min(1),
  passengers: z.array(z.object({
    first_name: z.string().trim().min(1).max(100),
    last_name: z.string().trim().min(1).max(100),
    email: z.string().email(),
    gender: z.enum(["MALE", "FEMALE", "OTHER"]),
    date_of_birth: z.string().date()
  })).min(1),
  payment: z.object({
    amount: z.number().positive().max(999999999999999).refine((value) => Number.isInteger(value * 1e4), ERROR_MESSAGES.AMOUNT_DECIMAL_SCALE),
    currency: z.string().regex(/^[A-Z]{3}$/),
    method: z.string().trim().min(1).max(50)
  })
});
export {
  airlineSelectorSchema,
  bookingSchema
};
