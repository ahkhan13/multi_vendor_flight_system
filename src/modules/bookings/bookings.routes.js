import { Router } from "express";
import { validate } from "../../middleware/validate.js";
import { createAirlinePermissionMiddleware } from "../../middleware/airlinePermission.js";
import { createVendorAuth } from "../../middleware/vendorAuth.js";
import {
  createIdempotencyReplayMiddleware,
  requireIdempotencyKey
} from "../../middleware/idempotency.js";
import { createVendorRateLimitMiddleware } from "../../middleware/rateLimit.js";
import { createBookingController } from "./bookings.controller.js";
import { asyncHandler } from "../../shared/asyncHandler.js";
import { airlineSelectorSchema } from "./bookings.schemas.js";

function createBookingsRouter({ redis, logger, vendorRepository, airlineRepository, bookingService, encryptionKey }) {
  const router = Router();
  router.post(
    "/bookings",
    requireIdempotencyKey,
    asyncHandler(createVendorAuth(vendorRepository, encryptionKey, redis, logger)),
    asyncHandler(createVendorRateLimitMiddleware(redis, logger)),
    validate(airlineSelectorSchema),
    asyncHandler(createAirlinePermissionMiddleware(airlineRepository)),
    asyncHandler(createIdempotencyReplayMiddleware(bookingService)),
    asyncHandler(createBookingController(bookingService))
  );
  return router;
}
export {
  createBookingsRouter
};
