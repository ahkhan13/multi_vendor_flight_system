import { ERROR_MESSAGES } from "../shared/errors.js";
import { logEvent } from "../infra/logger.js";
const INCREMENT_WINDOW_SCRIPT = `
  local count = redis.call('INCR', KEYS[1])
  if count == 1 then
    redis.call('EXPIRE', KEYS[1], ARGV[1])
  end
  return count
`;
function createVendorRateLimitMiddleware(redis, logger = console, limit = 60, windowMs = 6e4) {
  const windowSeconds = Math.ceil(windowMs / 1e3);
  return async function vendorRateLimit(request, response, next) {
    const vendor = request.authenticatedVendor;
    if (!vendor) {
      response.status(401).json({ error: ERROR_MESSAGES.UNAUTHORIZED });
      return;
    }
    const now = Date.now();
    const windowId = Math.floor(now / windowMs);
    const resetAtMs = (windowId + 1) * windowMs;
    const key = `rate-limit:v1:vendor:${vendor.id}:${windowId}`;
    try {
      const count = Number(await redis.eval(
        INCREMENT_WINDOW_SCRIPT,
        1,
        key,
        windowSeconds
      ));
      const remaining = Math.max(0, limit - count);
      const retryAfterSeconds = Math.max(1, Math.ceil((resetAtMs - now) / 1e3));
      response.setHeader("RateLimit-Limit", limit);
      response.setHeader("RateLimit-Remaining", remaining);
      response.setHeader("RateLimit-Reset", Math.ceil(resetAtMs / 1e3));
      if (count > limit) {
        response.setHeader("Retry-After", retryAfterSeconds);
        response.status(429).json({ error: ERROR_MESSAGES.RATE_LIMITED });
        return;
      }
      next();
    } catch (error) {
      logEvent(logger, "error", "Redis rate limiter unavailable", {
        err: error,
        request,
        vendorId: vendor.id
      });
      response.status(503).json({ error: ERROR_MESSAGES.RATE_LIMIT_UNAVAILABLE });
    }
  };
}
export {
  createVendorRateLimitMiddleware
};
