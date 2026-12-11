import "dotenv/config";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { createPostgresClient } from "../src/infra/postgres.js";
async function migrate() {
  const client = createPostgresClient();
  await client.connect();
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        name text PRIMARY KEY,
        applied_at timestamptz
      )
    `);
    const migrationDirectory = path.resolve(process.cwd(), "src/db/migrations");
    const files = (await readdir(migrationDirectory)).filter((file) => file.endsWith(".sql")).sort((a, b) => a.localeCompare(b, "en"));
    for (const file of files) {
      const { rows } = await client.query(
        "SELECT 1 FROM schema_migrations WHERE name = $1",
        [file]
      );
      if (rows.length > 0) {
        console.log(`SKIP ${file}`);
        continue;
      }
      const sql = await readFile(path.join(migrationDirectory, file), "utf8");
      await client.query("BEGIN");
      try {
        await client.query(sql);
        await client.query(
          "INSERT INTO schema_migrations(name, applied_at) VALUES ($1, now())",
          [file]
        );
        await client.query("COMMIT");
        console.log(`APPLIED ${file}`);
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      }
    }
  } finally {
    await client.end();
  }
}
migrate().catch((error) => {
  console.error(error);
  process.exit(1);
});
