import { createPostgresPool } from "../src/infra/postgres.js";
import {
  encryptVendorSecret,
  validateVendorSecretEncryptionKey
} from "../src/shared/crypto.js";
import { ERROR_MESSAGES } from "../src/shared/errors.js";
async function encryptExistingSecrets() {
  validateVendorSecretEncryptionKey();
  const pool = createPostgresPool();
  const client = await pool.connect();
  let updatedCount = 0;
  try {
    await client.query("BEGIN");
    const vendors = await client.query(
      `SELECT id, signing_secret
       FROM vendors
       WHERE signing_secret IS NOT NULL
         AND signing_secret NOT LIKE 'enc:v1:%'
       FOR UPDATE`
    );
    for (const vendor of vendors.rows) {
      await client.query(
        "UPDATE vendors SET signing_secret = $2 WHERE id = $1",
        [vendor.id, encryptVendorSecret(vendor.signing_secret)]
      );
      updatedCount += 1;
    }
    await client.query("COMMIT");
    console.log(`Encrypted ${updatedCount} vendor signing secret(s).`);
  } catch (error) {
    await client.query("ROLLBACK");
    if (error instanceof Error && error.message === ERROR_MESSAGES.ENCRYPTION_KEY_REQUIRED) {
      throw error;
    }
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}
encryptExistingSecrets().catch((error) => {
  console.error(error);
  process.exit(1);
});
