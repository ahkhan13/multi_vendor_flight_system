import { z } from "zod";
import { MappingError } from "./mapping.engine.js";
import { ERROR_MESSAGES } from "../../shared/errors.js";
function node() {
  return { required: false, array: false, children: /* @__PURE__ */ new Map() };
}
function insertPath(root, entry) {
  const parts = entry.airline.split(".");
  let children = root;
  let current;
  for (const [index, rawPart] of parts.entries()) {
    const array = rawPart.endsWith("[]");
    const key = array ? rawPart.slice(0, -2) : rawPart;
    if (!key) throw new MappingError(ERROR_MESSAGES.MAPPING_REQUEST_PATH_INVALID(entry.airline));
    current = children.get(key);
    if (!current) {
      current = node();
      children.set(key, current);
    }
    current.array ||= array;
    current.required ||= entry.required === true;
    if (index < parts.length - 1) {
      children = current.children;
      continue;
    }
    current.type = entry.type;
    current.transform = entry.transform;
  }
}
function leafSchema(entry) {
  switch (entry.type) {
    case "string":
      return z.string().min(1);
    case "email":
      return z.string().email();
    case "date":
      return z.string().date();
    case "datetime":
      return z.string().datetime({ offset: true });
    case "number":
      return z.number().finite();
    case "boolean":
      return z.boolean();
    default:
      throw new MappingError(ERROR_MESSAGES.MAPPING_TYPE_MISSING);
  }
}
function buildNodeSchema(entry) {
  let schema;
  if (entry.children.size > 0) {
    const shape = {};
    for (const [key, child] of entry.children) {
      let childSchema = buildNodeSchema(child);
      if (!child.required) childSchema = childSchema.optional();
      shape[key] = childSchema;
    }
    schema = z.object(shape).strict();
  } else {
    schema = leafSchema(entry);
  }
  if (entry.array) schema = z.array(schema).min(entry.required ? 1 : 0);
  return schema;
}
function createAirlineRequestSchema(mapping) {
  const root = /* @__PURE__ */ new Map();
  for (const entry of mapping.request_map) insertPath(root, entry);
  const shape = {
    airline_code: z.string().regex(/^[A-Z0-9]{2,3}$/)
  };
  for (const [key, entry] of root) {
    if (key === "airline_code") {
      throw new MappingError(ERROR_MESSAGES.MAPPING_AIRLINE_CODE_OVERRIDE);
    }
    let fieldSchema = buildNodeSchema(entry);
    if (!entry.required) fieldSchema = fieldSchema.optional();
    shape[key] = fieldSchema;
  }
  return z.object(shape).strict();
}
export {
  createAirlineRequestSchema
};
