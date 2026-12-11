import { AppError, ERROR_MESSAGES } from "../../shared/errors.js";
class MappingError extends AppError {
  constructor(message) {
    super(message, { status: 422, code: ERROR_MESSAGES.MAPPING_ERROR });
  }
}
function parsePath(path) {
  if (!path) throw new MappingError(ERROR_MESSAGES.MAPPING_PATH_EMPTY);
  return path.split(".").map((part) => {
    const array = part.endsWith("[]");
    const key = array ? part.slice(0, -2) : part;
    if (!key) throw new MappingError(ERROR_MESSAGES.MAPPING_PATH_INVALID(path));
    return { key, array };
  });
}
function readPath(root, path) {
  const parts = parsePath(path);
  const values = [];
  const visit = (value, partIndex, indexes) => {
    if (partIndex === parts.length) {
      if (value !== void 0) values.push({ value, indexes });
      return;
    }
    if (value === null || typeof value !== "object") return;
    const { key, array } = parts[partIndex];
    const next = value[key];
    if (next === void 0 || next === null) return;
    if (!array) {
      visit(next, partIndex + 1, indexes);
      return;
    }
    if (!Array.isArray(next)) {
      throw new MappingError(ERROR_MESSAGES.MAPPING_EXPECTED_ARRAY(path));
    }
    next.forEach((item, index) => visit(item, partIndex + 1, [...indexes, index]));
  };
  visit(root, 0, []);
  return values;
}
function writePath(root, path, indexes, value) {
  const parts = parsePath(path);
  const expectedArrayCount = parts.filter((part) => part.array).length;
  if (indexes.length !== expectedArrayCount) {
    throw new MappingError(ERROR_MESSAGES.MAPPING_ARRAY_PATH_MISMATCH(path));
  }
  let current = root;
  let arrayIndex = 0;
  for (let i = 0; i < parts.length; i += 1) {
    const { key, array } = parts[i];
    const isLast = i === parts.length - 1;
    if (array) {
      if (!Array.isArray(current[key])) current[key] = [];
      const targetArray = current[key];
      const index = indexes[arrayIndex];
      arrayIndex += 1;
      if (index === void 0) {
        throw new MappingError(ERROR_MESSAGES.MAPPING_ARRAY_PATH_MISMATCH(path));
      }
      if (isLast) {
        targetArray[index] = value;
        return;
      }
      if (typeof targetArray[index] !== "object" || targetArray[index] === null) {
        targetArray[index] = {};
      }
      current = targetArray[index];
      continue;
    }
    if (isLast) {
      current[key] = value;
      return;
    }
    if (typeof current[key] !== "object" || current[key] === null || Array.isArray(current[key])) {
      current[key] = {};
    }
    current = current[key];
  }
}
function convertValue(value, entry, direction) {
  if (!entry.transform) return value;
  if (entry.transform.kind !== "enum_map") {
    throw new MappingError(ERROR_MESSAGES.MAPPING_TRANSFORM_UNSUPPORTED(entry.transform.kind));
  }
  const map = entry.transform.map;
  if (direction === "request-to-internal" || direction === "response-to-airline") {
    const matches = Object.entries(map).filter(([, mapped]) => mapped === value);
    if (matches.length !== 1) {
      throw new MappingError(ERROR_MESSAGES.MAPPING_ENUM_NOT_UNIQUE(String(value)));
    }
    return matches[0][0];
  }
  const key = String(value);
  if (!Object.hasOwn(map, key)) {
    throw new MappingError(ERROR_MESSAGES.MAPPING_ENUM_NOT_FOUND(key));
  }
  return map[key];
}
function applyMapping(source, entries, direction) {
  const output = {};
  for (const entry of entries) {
    const sourcePath = direction === "request" || direction === "response-to-airline" ? entry.internal : entry.airline;
    const targetPath = direction === "request" || direction === "response-to-airline" ? entry.airline : entry.internal;
    const sourceValues = readPath(source, sourcePath);
    for (const sourceValue of sourceValues) {
      const converted = convertValue(sourceValue.value, entry, direction);
      writePath(output, targetPath, sourceValue.indexes, converted);
    }
  }
  return output;
}
function mapBookingRequest(source, mapping) {
  return applyMapping(source, mapping.request_map, "request");
}
function mapAirlineRequestToStandard(source, mapping) {
  return applyMapping(source, mapping.request_map, "request-to-internal");
}
function mapAirlineResponse(source, mapping) {
  return applyMapping(source, mapping.response_map, "response");
}
function mapStandardResponseToAirline(source, mapping) {
  return applyMapping(source, mapping.response_map, "response-to-airline");
}
export {
  MappingError,
  mapAirlineRequestToStandard,
  mapAirlineResponse,
  mapBookingRequest,
  mapStandardResponseToAirline
};
