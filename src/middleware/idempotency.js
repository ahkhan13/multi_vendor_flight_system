import { ERROR_MESSAGES } from "../shared/errors.js";
function requireIdempotencyKey(request, response, next) {
  const key = request.header("Idempotency-Key");
  if (!key?.trim()) {
    response.status(400).json({ error: ERROR_MESSAGES.IDEMPOTENCY_KEY_REQUIRED });
    return;
  }
  request.idempotencyKey = key.trim();
  next();
}
function createIdempotencyReplayMiddleware(bookingService) {
  return async function idempotencyReplay(request, response, next) {
    const vendor = request.authenticatedVendor;
    const key = request.idempotencyKey;
    if (!vendor || !key) {
      response.status(401).json({ error: ERROR_MESSAGES.UNAUTHORIZED });
      return;
    }
    try {
      const existing = await bookingService.replayIfExists(vendor.id, key, request.body);
      if (!existing) {
        next();
        return;
      }
      response.status(existing.httpStatus).json(existing.body);
    } catch (error) {
      next(error);
    }
  };
}
export {
  createIdempotencyReplayMiddleware,
  requireIdempotencyKey
};
