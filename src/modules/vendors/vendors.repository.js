import { createHash } from "node:crypto";

function digest(value) {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

class VendorsRepository {
  constructor(pool) {
    this.pool = pool;
  }

  async findActiveByCredentials(apiKey, token) {
    const result = await this.pool.query(
      `SELECT v.id, v.signing_secret AS signing_secret_encrypted, v.allowed_ips
       FROM vendors AS v
       JOIN vendor_tokens AS t ON t.vendor_id = v.id
       WHERE v.api_key_hash = $1
         AND t.token_hash = $2
         AND v.is_active = true
         AND t.is_active = true
         AND t.expires_at > now()
       LIMIT 1`,
      [digest(apiKey), digest(token)]
    );
    return result.rows[0] ?? null;
  }
}

export { VendorsRepository };
