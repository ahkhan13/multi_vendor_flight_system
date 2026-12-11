import assert from "node:assert/strict";
import test from "node:test";
import { BookingsRepository } from "../src/modules/bookings/bookings.repository.js";

function fakePool(query) {
  return {
    connect: async () => ({
      query,
      release() {}
    })
  };
}

test("reservation commits an insufficient-balance result without recording a debit", async () => {
  const statements = [];
  const pool = fakePool(async (sql) => {
    statements.push(sql);
    if (sql.includes("INSERT INTO bookings")) return { rows: [{ id: 8 }] };
    if (sql.includes("SELECT id FROM vendor_wallets")) return { rows: [{ id: 2 }] };
    if (sql.includes("balance = balance -")) return { rows: [] };
    return { rows: [] };
  });
  const repository = new BookingsRepository(pool, console);

  const result = await repository.reserve(4, "idem-8", 3, "hash", {}, {
    amount: "20.0000",
    currency: "INR"
  });

  assert.deepEqual(result, { kind: "insufficient_balance" });
  assert.ok(statements.includes("COMMIT"));
  assert.equal(statements.some((sql) => sql.includes("INSERT INTO wallet_transactions")), false);
});

test("reservation rolls back and preserves the original transaction error", async () => {
  const statements = [];
  const failure = new Error("debit ledger failed");
  const pool = fakePool(async (sql) => {
    statements.push(sql);
    if (sql.includes("INSERT INTO bookings")) return { rows: [{ id: 9 }] };
    if (sql.includes("SELECT id FROM vendor_wallets")) return { rows: [{ id: 2 }] };
    if (sql.includes("balance = balance -")) return { rows: [{ id: 2 }] };
    if (sql.includes("INSERT INTO wallet_transactions")) throw failure;
    return { rows: [] };
  });
  const repository = new BookingsRepository(pool, console);

  await assert.rejects(
    repository.reserve(4, "idem-9", 3, "hash", {}, { amount: "20.0000", currency: "INR" }),
    (error) => error === failure
  );
  assert.ok(statements.includes("ROLLBACK"));
});

test("refund is recorded and wallet balance restored in one transaction", async () => {
  const statements = [];
  const pool = fakePool(async (sql) => {
    statements.push(sql);
    if (sql.includes("RETURNING wallet_id, amount::text")) {
      return { rows: [{ wallet_id: 2, amount: "20.0000" }] };
    }
    return { rows: [] };
  });
  const repository = new BookingsRepository(pool, console);

  await repository.failAndRefund(10, { error: "MAPPING_ERROR" }, 422);

  assert.ok(statements.some((sql) => sql.includes("event_type, amount, currency, reference_key")));
  assert.ok(statements.some((sql) => sql.includes("balance = balance +")));
  assert.ok(statements.includes("COMMIT"));
});
