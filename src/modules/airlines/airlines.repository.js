class AirlinesRepository {
  constructor(pool) {
    this.pool = pool;
  }

  async findForVendor(vendorId, airlineCode) {
    const result = await this.pool.query(
      `SELECT
         a.id,
         a.code,
         a.is_active AS airline_is_active,
         vap.is_active AS permission_is_active
       FROM airlines AS a
       LEFT JOIN vendor_airline_permissions AS vap
         ON vap.airline_id = a.id
        AND vap.vendor_id = $1
       WHERE a.code = $2
       LIMIT 1`,
      [vendorId, airlineCode]
    );
    return result.rows[0] ?? null;
  }
}

export { AirlinesRepository };
