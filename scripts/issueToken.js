import { randomBytes, createHash } from "node:crypto";
import { z } from "zod";
import { createPostgresPool } from "../src/infra/postgres.js";
import { ERROR_MESSAGES } from "../src/shared/errors.js";
import { writeSensitiveFile } from "../src/shared/secureFile.js";
const vendorIdSchema = z.coerce.number().int().positive().safe();
function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}
async function issueToken() {
  const parsedVendorId = vendorIdSchema.safeParse(process.argv[2]);
  if (!parsedVendorId.success) {
    throw new Error(ERROR_MESSAGES.ISSUE_TOKEN_USAGE);
  }
  const vendorId = parsedVendorId.data;
  const pool = createPostgresPool();
  const client = await pool.connect();
  const token = `fgw_${randomBytes(32).toString("hex")}`;
  try {
    await client.query("BEGIN");
    const vendor = await client.query(
      "SELECT id FROM vendors WHERE id = $1",
      [vendorId]
    );
    if (vendor.rows.length === 0) {
      throw new Error(ERROR_MESSAGES.VENDOR_NOT_FOUND(vendorId));
    }
    await client.query(
      `INSERT INTO vendor_tokens(vendor_id, token_hash, expires_at, is_active)
       VALUES ($1, $2, now() + interval '6 months', true)`,
      [vendorId, sha256(token)]
    );
    const tokenFile = await writeSensitiveFile(
      `vendor-${vendorId}-token-${randomBytes(6).toString("hex")}.txt`,
      `${token}\n`
    );
    await client.query("COMMIT");
    console.log(`Token saved in ${tokenFile} with owner-only permissions.`);
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}
issueToken().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
