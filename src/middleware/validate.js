import { ERROR_MESSAGES } from "../shared/errors.js";

function validate(schema, source = "body") {
  return (request, response, next) => {
    const result = schema.safeParse(request[source]);
    if (!result.success) {
      response.status(400).json({
        error: ERROR_MESSAGES.VALIDATION_ERROR,
        details: result.error.flatten()
      });
      return;
    }
    request[source] = result.data;
    next();
  };
}

export { validate };
