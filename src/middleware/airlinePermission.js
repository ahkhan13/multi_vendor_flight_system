import { ERROR_MESSAGES } from "../shared/errors.js";
function createAirlinePermissionMiddleware(airlinesRepository) {
  return async function airlinePermission(request, response, next) {
    const airlineCode = request.body.airline_code;
    const vendor = request.authenticatedVendor;
    if (!vendor) {
      response.status(401).json({ error: ERROR_MESSAGES.UNAUTHORIZED });
      return;
    }
    try {
      const airline = await airlinesRepository.findForVendor(vendor.id, airlineCode);
      if (!airline || !airline.airline_is_active) {
        response.status(404).json({ error: ERROR_MESSAGES.AIRLINE_NOT_FOUND });
        return;
      }
      if (!airline.permission_is_active) {
        response.status(403).json({ error: ERROR_MESSAGES.AIRLINE_NOT_ALLOWED });
        return;
      }
      request.authorizedAirline = { id: airline.id, code: airline.code };
      next();
    } catch (error) {
      next(error);
    }
  };
}
export {
  createAirlinePermissionMiddleware
};
