import "dotenv/config";
import { MongoClient } from "mongodb";
import { ERROR_MESSAGES } from "../shared/errors.js";

function createMongoConnection(url = process.env.MONGO_URL, dbName = process.env.MONGO_DB) {
  if (!url) throw new Error(ERROR_MESSAGES.MONGO_URL_REQUIRED);
  if (!dbName) throw new Error(ERROR_MESSAGES.MONGO_DB_REQUIRED);

  let client;
  let connection;

  async function connect() {
    if (!connection) {
      client = new MongoClient(url);
      connection = client.connect().catch((error) => {
        client = undefined;
        connection = undefined;
        throw error;
      });
    }
    const connectedClient = await connection;
    return { client: connectedClient, db: connectedClient.db(dbName) };
  }

  async function close() {
    const currentClient = client;
    client = undefined;
    connection = undefined;
    await currentClient?.close();
  }

  return { close, connect };
}

export { createMongoConnection };
