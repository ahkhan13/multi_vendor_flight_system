import "dotenv/config";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { EJSON } from "bson";
import { MongoClient, MongoServerError } from "mongodb";
import { MappingRepository } from "../src/modules/mappings/mapping.repository.js";
import { ERROR_MESSAGES } from "../src/shared/errors.js";
const collectionName = "airline_field_mappings";
const validator = {
  $jsonSchema: {
    bsonType: "object",
    required: [
      "airline_code",
      "operation",
      "version",
      "request_map",
      "response_map",
      "is_active",
      "created_at"
    ],
    additionalProperties: false,
    properties: {
      _id: {},
      airline_code: {
        bsonType: "string",
        pattern: "^[A-Z0-9]{2,3}$"
      },
      operation: {
        enum: ["book"]
      },
      version: {
        bsonType: "int",
        minimum: 1
      },
      request_map: {
        bsonType: "array",
        items: {
          bsonType: "object",
          required: ["internal", "airline", "type", "required"],
          additionalProperties: false,
          properties: {
            internal: { bsonType: "string", minLength: 1 },
            airline: { bsonType: "string", minLength: 1 },
            type: { enum: ["string", "email", "date", "datetime", "number", "boolean"] },
            required: { bsonType: "bool" },
            transform: {
              bsonType: "object",
              required: ["kind", "map"],
              additionalProperties: false,
              properties: {
                kind: { enum: ["enum_map"] },
                map: { bsonType: "object" }
              }
            }
          }
        }
      },
      response_map: {
        bsonType: "array",
        items: {
          bsonType: "object",
          required: ["internal", "airline"],
          additionalProperties: false,
          properties: {
            internal: { bsonType: "string", minLength: 1 },
            airline: { bsonType: "string", minLength: 1 },
            transform: {
              bsonType: "object",
              required: ["kind", "map"],
              additionalProperties: false,
              properties: {
                kind: { enum: ["enum_map"] },
                map: { bsonType: "object" }
              }
            }
          }
        }
      },
      is_active: { bsonType: "bool" },
      created_at: { bsonType: "date" }
    }
  }
};
async function seedMongo() {
  const url = process.env.MONGO_URL;
  const dbName = process.env.MONGO_DB;
  if (!url) throw new Error(ERROR_MESSAGES.MONGO_URL_REQUIRED);
  if (!dbName) throw new Error(ERROR_MESSAGES.MONGO_DB_REQUIRED);
  const client = new MongoClient(url);
  await client.connect();
  try {
    const db = client.db(dbName);
    const existing = await db.listCollections({ name: collectionName }).hasNext();
    if (!existing) {
      await db.createCollection(collectionName, {
        validator,
        validationLevel: "strict",
        validationAction: "error"
      });
      console.log(`CREATED collection ${collectionName}`);
    } else {
      await db.command({
        collMod: collectionName,
        validator,
        validationLevel: "strict",
        validationAction: "error"
      });
      console.log(`VALIDATOR UPDATED collection ${collectionName}`);
    }
    const collection = db.collection(collectionName);
    await collection.createIndex(
      { airline_code: 1, operation: 1, version: 1 },
      { unique: true, name: "uniq_airline_operation_version" }
    );
    await collection.createIndex(
      { airline_code: 1, operation: 1 },
      {
        unique: true,
        partialFilterExpression: { is_active: true },
        name: "uniq_active_airline_operation"
      }
    );
    const seedPath = path.resolve(process.cwd(), "src/db/seeds/airline_field_mappings.json");
    const json = await readFile(seedPath, "utf8");
    const documents = EJSON.parse(json);
    for (const document of documents) {
      await collection.updateOne(
        {
          airline_code: document.airline_code,
          operation: document.operation,
          version: document.version
        },
        { $set: document },
        { upsert: true }
      );
    }
    console.log(`SEEDED ${documents.length} airline mappings`);
    const repository = new MappingRepository(db);
    for (const airlineCode of ["6E", "AI"]) {
      const active = await repository.getActiveMapping(airlineCode, "book");
      console.log(`ACTIVE ${airlineCode}: ${EJSON.stringify(active)}`);
    }
    const active6E = await repository.getActiveMapping("6E", "book");
    if (!active6E) throw new Error(ERROR_MESSAGES.ACTIVE_MAPPING_MISSING("6E"));
    const { _id: _oldId, ...active6ESnapshot } = active6E;
    void _oldId;
    try {
      await collection.insertOne({
        ...active6ESnapshot,
        version: active6ESnapshot.version + 1,
        is_active: true
      });
      throw new Error(ERROR_MESSAGES.DUPLICATE_MAPPING_INSERT_SUCCEEDED);
    } catch (error) {
      if (error instanceof MongoServerError && error.code === 11e3) {
        console.log("DUPLICATE ACTIVE 6E: duplicate key error (11000) confirmed");
      } else if (error instanceof Error && error.message === ERROR_MESSAGES.DUPLICATE_MAPPING_INSERT_SUCCEEDED) {
        throw error;
      } else {
        throw error;
      }
    }
    try {
      await collection.insertOne({
        airline_code: "AI",
        operation: "book",
        version: 2,
        response_map: [],
        is_active: false,
        created_at: /* @__PURE__ */ new Date()
      });
      throw new Error(ERROR_MESSAGES.MISSING_REQUEST_MAP_ACCEPTED);
    } catch (error) {
      if (error instanceof MongoServerError && error.code === 121) {
        console.log("VALIDATOR: missing request_map rejected (121) confirmed");
      } else if (error instanceof Error && error.message === ERROR_MESSAGES.MISSING_REQUEST_MAP_ACCEPTED) {
        throw error;
      } else {
        throw error;
      }
    }
  } finally {
    await client.close();
  }
}
seedMongo().catch((error) => {
  console.error(error);
  process.exit(1);
});
