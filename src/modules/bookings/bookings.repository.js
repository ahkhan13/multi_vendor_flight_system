import { ERROR_MESSAGES } from "../../shared/errors.js";
import { logEvent } from "../../infra/logger.js";

class BookingsRepository {
  constructor(pool, logger = console) {
    this.pool = pool;
    this.logger = logger;
  }

  async findByIdempotencyKey(vendorId, idempotencyKey) {
    const result = await this.pool.query(
      `SELECT id, request_hash, status, response_body, http_status
       FROM bookings
       WHERE vendor_id = $1 AND idempotency_key = $2`,
      [vendorId, idempotencyKey]
    );
    return result.rows[0] ?? null;
  }

  async reserve(vendorId, idempotencyKey, airlineId, hash, requestBody, charge) {
    const client = await this.pool.connect();
    let conflict = false;
    try {
      await client.query("BEGIN");
      const inserted = await client.query(
        `INSERT INTO bookings (
           booking_ref, vendor_id, airline_id, idempotency_key, request_hash,
           request_body, status
         )
         VALUES ($1, $2, $3, $4, $5, $6::jsonb, 'PENDING')
         ON CONFLICT (vendor_id, idempotency_key) DO NOTHING
         RETURNING id`,
        [idempotencyKey, vendorId, airlineId, idempotencyKey, hash, JSON.stringify(requestBody)]
      );
      const bookingId = inserted.rows[0]?.id;
      if (!bookingId) {
        conflict = true;
        await client.query("COMMIT");
      } else if (charge) {
        const wallet = await client.query(
          `SELECT id FROM vendor_wallets
           WHERE vendor_id = $1 AND currency = $2
           FOR UPDATE`,
          [vendorId, charge.currency]
        );
        const walletId = wallet.rows[0]?.id;
        const debit = walletId ? await client.query(
          `UPDATE vendor_wallets
           SET balance = balance - $2, updated_at = now()
           WHERE id = $1 AND balance >= $2
           RETURNING id`,
          [walletId, charge.amount]
        ) : { rows: [] };
        if (!debit.rows[0]) {
          await client.query(
            `UPDATE bookings
             SET status = 'FAILED', response_body = $2::jsonb, http_status = $3
             WHERE id = $1`,
            [
              bookingId,
              JSON.stringify({ error: ERROR_MESSAGES.INSUFFICIENT_BALANCE }),
              402
            ]
          );
          await client.query("COMMIT");
          return { kind: "insufficient_balance" };
        }
        await client.query(
          `INSERT INTO wallet_transactions(
             wallet_id, booking_id, event_type, amount, currency, reference_key
           )
           VALUES ($1, $2, 'DEBIT', $3, $4, $5)`,
          [
            walletId,
            bookingId,
            charge.amount,
            charge.currency,
            `booking:${bookingId}:debit`
          ]
        );
        await client.query("COMMIT");
        return { kind: "created", id: bookingId };
      } else {
        await client.query("COMMIT");
        return { kind: "created", id: bookingId };
      }
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch (rollbackError) {
        logEvent(this.logger, "error", "PostgreSQL booking rollback failed", { err: rollbackError });
      }
      throw error;
    } finally {
      client.release();
    }

    if (!conflict) return { kind: "missing" };
    const existing = await this.findByIdempotencyKey(vendorId, idempotencyKey);
    return existing ? { kind: "existing", existing } : { kind: "missing" };
  }

  async finalize(bookingId, bookingRef, pnr, airlinePayload, responseBody, httpStatus) {
    const updated = await this.pool.query(
      `UPDATE bookings
       SET booking_ref = $2,
           status = 'CONFIRMED',
           airline_pnr = $3,
           airline_payload = $4::jsonb,
           response_body = $5::jsonb,
           http_status = $6
       WHERE id = $1`,
      [
        bookingId,
        bookingRef,
        pnr,
        JSON.stringify(airlinePayload),
        JSON.stringify(responseBody),
        httpStatus
      ]
    );
    if (updated.rowCount !== 1) {
      throw new Error(ERROR_MESSAGES.BOOKING_NOT_FINALIZED);
    }
  }

  async failAndRefund(bookingId, responseBody, httpStatus) {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        `UPDATE bookings
         SET status = 'FAILED', response_body = $2::jsonb, http_status = $3
         WHERE id = $1`,
        [bookingId, JSON.stringify(responseBody), httpStatus]
      );
      const refund = await client.query(
        `INSERT INTO wallet_transactions(
           wallet_id, booking_id, event_type, amount, currency, reference_key
         )
         SELECT wallet_id, booking_id, 'REFUND', amount, currency, $2
         FROM wallet_transactions
         WHERE booking_id = $1 AND event_type = 'DEBIT'
         ON CONFLICT (reference_key) DO NOTHING
         RETURNING wallet_id, amount::text`,
        [bookingId, `booking:${bookingId}:refund`]
      );
      if (refund.rows[0]) {
        await client.query(
          `UPDATE vendor_wallets
           SET balance = balance + $2, updated_at = now()
           WHERE id = $1`,
          [refund.rows[0].wallet_id, refund.rows[0].amount]
        );
      }
      await client.query("COMMIT");
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch (rollbackError) {
        logEvent(this.logger, "error", "PostgreSQL refund rollback failed", { err: rollbackError });
      }
      throw error;
    } finally {
      client.release();
    }
  }
}

export { BookingsRepository };
