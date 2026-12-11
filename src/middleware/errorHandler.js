import { AppError, ERROR_MESSAGES } from "../shared/errors.js";
import { logEvent } from "../infra/logger.js";
function getBodyError(error) {
  if (!error || typeof error !== "object") return null;
  if (
    error.type === "entity.parse.failed" ||
    error.type === "request.size.invalid" ||
    error instanceof SyntaxError && error.status === 400
  ) {
    return { status: 400, code: ERROR_MESSAGES.VALIDATION_ERROR };
  }
  if (error.type === "entity.too.large" || error.status === 413) {
    return { status: 413, code: ERROR_MESSAGES.PAYLOAD_TOO_LARGE };
  }
  return null;
}
function createErrorHandler(logger = console) {
  return (error, request, response, next) => {
    if (response.headersSent) {
      next(error);
      return;
    }
    const bodyError = getBodyError(error);
    if (bodyError) {
      response.status(bodyError.status).json({ error: bodyError.code });
      return;
    }
    if (error instanceof AppError) {
      response.status(error.status).json({ error: error.code });
      return;
    }
    logEvent(logger, "error", "Unhandled API error", { err: error, request });
    response.status(500).json({ error: ERROR_MESSAGES.INTERNAL_ERROR });
  };
}

export { createErrorHandler };
