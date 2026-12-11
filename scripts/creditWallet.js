import { z } from "zod";
import { createPostgresPool } from "../src/infra/postgres.js";
import { ERROR_MESSAGES } from "../src/shared/errors.js";
const vendorIdSchema = z.coerce.number().int().positive().safe();
const currencySchema = z.string().regex(/^[A-Z]{3}$/);
const amountSchema = z.string().regex(/^\d{1,15}(?:\.\d{1,4})?$/).refine((value) => Number(value) > 0);
async function creditWallet() {
  const [vendorId, currency, amount, reference] = process.argv.slice(2);
  const parsedVendor = vendorIdSchema.safeParse(vendorId);
  const parsedCurrency = currencySchema.safeParse(currency);
  const parsedAmount = amountSchema.safeParse(amount);
  if (!parsedVendor.success || !parsedCurrency.success || !parsedAmount.success || !reference?.trim()) {
    throw new Error(ERROR_MESSAGES.CREDIT_WALLET_USAGE);
  }
  const pool = createPostgresPool();
  const client = await pool.connect();
  const referenceKey = `admin-credit:${reference.trim()}`;
  try {
    await client.query("BEGIN");
    const vendor = await client.query(
      "SELECT id FROM vendors WHERE id = $1 AND is_active = true",
      [parsedVendor.data]
    );
    if (vendor.rowCount !== 1) throw new Error(ERROR_MESSAGES.ACTIVE_VENDOR_NOT_FOUND);
    await client.query(
      `INSERT INTO vendor_wallets(vendor_id, currency)
       VALUES ($1, $2)
       ON CONFLICT (vendor_id, currency) DO NOTHING`,
      [parsedVendor.data, parsedCurrency.data]
    );
    const wallet = await client.query(
      `SELECT id FROM vendor_wallets
       WHERE vendor_id = $1 AND currency = $2
       FOR UPDATE`,
      [parsedVendor.data, parsedCurrency.data]
    );
    const walletId = wallet.rows[0]?.id;
    if (!walletId) throw new Error(ERROR_MESSAGES.WALLET_CREATE_FAILED);
    const inserted = await client.query(
      `INSERT INTO wallet_transactions(
         wallet_id, event_type, amount, currency, reference_key
       )
       VALUES ($1, 'CREDIT', $2, $3, $4)
       ON CONFLICT (reference_key) DO NOTHING
       RETURNING id`,
      [walletId, parsedAmount.data, parsedCurrency.data, referenceKey]
    );
    if (inserted.rowCount === 0) {
      const previous = await client.query(
        `SELECT wallet_id, amount::text, currency
         FROM wallet_transactions WHERE reference_key = $1`,
        [referenceKey]
      );
      const existing = previous.rows[0];
      if (!existing || existing.wallet_id !== walletId || Number(existing.amount) !== Number(parsedAmount.data) || existing.currency.trim() !== parsedCurrency.data) {
        throw new Error(ERROR_MESSAGES.CREDIT_REFERENCE_REUSED);
      }
      await client.query("COMMIT");
      console.log("Credit already applied; wallet was not credited again.");
      return;
    }
    await client.query(
      `UPDATE vendor_wallets
       SET balance = balance + $2, updated_at = now()
       WHERE id = $1`,
      [walletId, parsedAmount.data]
    );
    await client.query("COMMIT");
    console.log(`Credited ${parsedAmount.data} ${parsedCurrency.data} to vendor ${parsedVendor.data}.`);
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}
creditWallet().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
