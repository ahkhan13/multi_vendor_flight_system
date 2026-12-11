import { ERROR_MESSAGES } from "../shared/errors.js";

function notFoundHandler(_request, response) {
  response.status(404).json({ error: ERROR_MESSAGES.NOT_FOUND });
}

export { notFoundHandler };
