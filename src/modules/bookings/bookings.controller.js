import { ERROR_MESSAGES } from "../../shared/errors.js";

function createBookingController(bookingService) {
  return async (request, response) => {
    const vendor = request.authenticatedVendor;
    const airline = request.authorizedAirline;
    const idempotencyKey = request.idempotencyKey;
    if (!vendor || !airline || !idempotencyKey) {
      response.status(401).json({ error: ERROR_MESSAGES.UNAUTHORIZED });
      return;
    }
    const outcome = await bookingService.createFromRequest(
      vendor.id,
      idempotencyKey,
      airline,
      request.body
    );
    response.status(outcome.httpStatus).json(outcome.body);
  };
}
export {
  createBookingController
};
