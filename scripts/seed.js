import { randomBytes, createHash } from "node:crypto";
import { createPostgresPool } from "../src/infra/postgres.js";
import { encryptVendorSecret } from "../src/shared/crypto.js";
import { writeSensitiveFile } from "../src/shared/secureFile.js";
function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}
async function seed() {
  const pool = createPostgresPool();
  const client = await pool.connect();
  const apiKey = `fgk_${randomBytes(24).toString("hex")}`;
  const token = `fgw_${randomBytes(32).toString("hex")}`;
  const signingSecret = randomBytes(32).toString("hex");
  try {
    await client.query("BEGIN");
    const airline6E = await client.query(
      `INSERT INTO airlines(code, name, is_active)
       VALUES ('6E', 'IndiGo', true)
       ON CONFLICT (code) DO UPDATE
       SET name = EXCLUDED.name, is_active = EXCLUDED.is_active
       RETURNING id`
    );
    const airlineAI = await client.query(
      `INSERT INTO airlines(code, name, is_active)
       VALUES ('AI', 'Air India', true)
       ON CONFLICT (code) DO UPDATE
       SET name = EXCLUDED.name, is_active = EXCLUDED.is_active
       RETURNING id`
    );
    const vendor = await client.query(
      `INSERT INTO vendors(name, api_key_hash, signing_secret, allowed_ips, is_active)
       VALUES ($1, $2, $3, '{}', true)
       RETURNING id`,
      ["Demo Vendor", sha256(apiKey), encryptVendorSecret(signingSecret)]
    );
    const vendorId = vendor.rows[0].id;
    await client.query(
      `INSERT INTO vendor_tokens(vendor_id, token_hash, expires_at, is_active)
       VALUES ($1, $2, now() + interval '6 months', true)`,
      [vendorId, sha256(token)]
    );
    await client.query(
      `INSERT INTO vendor_airline_permissions(vendor_id, airline_id, is_active)
       VALUES ($1, $2, true), ($1, $3, true)
       ON CONFLICT (vendor_id, airline_id) DO UPDATE
       SET is_active = EXCLUDED.is_active`,
      [vendorId, airline6E.rows[0].id, airlineAI.rows[0].id]
    );
    const credentialsFile = await writeSensitiveFile(
      `vendor-${vendorId}-${randomBytes(6).toString("hex")}.json`,
      `${JSON.stringify({ vendorId, apiKey, token, signingSecret }, null, 2)}\n`
    );
    await client.query("COMMIT");
    console.log(`Vendor ID: ${vendorId}`);
    console.log(`Credentials saved in ${credentialsFile} with owner-only permissions.`);
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}
seed().catch((error) => {
  console.error(error);
  process.exit(1);
});
