import { createLogger } from "./infra/logger.js";
import { createPostgresPool } from "./infra/postgres.js";
import { createMongoConnection } from "./infra/mongo.js";
import { closeRedis, createRedisClient } from "./infra/redis.js";
import { createApp } from "./app.js";
import { AirlinesRepository } from "./modules/airlines/airlines.repository.js";
import { BookingsRepository } from "./modules/bookings/bookings.repository.js";
import { BookingService } from "./modules/bookings/bookings.service.js";
import { MappingRepository } from "./modules/mappings/mapping.repository.js";
import { VendorsRepository } from "./modules/vendors/vendors.repository.js";

function createContainer(config) {
  const logger = createLogger(config.logLevel);
  const pool = createPostgresPool(config.postgresUrl, logger);
  const mongo = createMongoConnection(config.mongoUrl, config.mongoDb);
  const redis = createRedisClient(config.redisUrl, logger);
  const bookingsRepository = new BookingsRepository(pool, logger);
  const resolveMapping = async (airlineCode, operation) => {
    const { db } = await mongo.connect();
    return new MappingRepository(db).getActiveMapping(airlineCode, operation);
  };
  const bookingService = new BookingService(bookingsRepository, logger, resolveMapping);
  const dependencies = {
    pool,
    mongo,
    redis,
    logger,
    environment: config.nodeEnv,
    vendorRepository: new VendorsRepository(pool),
    airlineRepository: new AirlinesRepository(pool),
    bookingsRepository,
    bookingService,
    encryptionKey: config.encryptionKey
  };
  const app = createApp(dependencies);

  async function connect() {
    const results = await Promise.allSettled([
      pool.query("SELECT 1"),
      mongo.connect(),
      redis.connect().then(() => redis.ping())
    ]);
    const failures = results
      .filter((result) => result.status === "rejected")
      .map((result) => result.reason);
    if (failures.length > 0) {
      throw new AggregateError(failures, "One or more database services failed to connect");
    }
  }

  async function close() {
    const results = await Promise.allSettled([
      pool.end(),
      mongo.close(),
      closeRedis(redis)
    ]);
    const failures = results
      .filter((result) => result.status === "rejected")
      .map((result) => result.reason);
    if (failures.length > 0) {
      throw new AggregateError(failures, "One or more resources failed to close");
    }
  }

  return { app, close, connect, environment: config.nodeEnv, logger };
}

export { createContainer };
