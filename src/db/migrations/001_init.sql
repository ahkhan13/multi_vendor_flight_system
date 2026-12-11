CREATE TABLE vendors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  api_key_hash text NOT NULL UNIQUE,
  signing_secret text,
  allowed_ips text[] NOT NULL DEFAULT '{}',
  is_active boolean NOT NULL DEFAULT true
);

COMMENT ON TABLE vendors IS 'Airline vendor accounts and API authentication credentials.';

CREATE TABLE vendor_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vendor_id uuid NOT NULL REFERENCES vendors(id),
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  is_active boolean NOT NULL DEFAULT true
);

CREATE INDEX idx_vendor_tokens_vendor_id ON vendor_tokens(vendor_id);

COMMENT ON TABLE vendor_tokens IS 'Hashed bearer tokens issued to vendor accounts.';

CREATE TABLE airlines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  is_active boolean NOT NULL DEFAULT true
);

COMMENT ON TABLE airlines IS 'Airlines managed by this flight booking prototype.';

CREATE TABLE vendor_airline_permissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vendor_id uuid NOT NULL REFERENCES vendors(id),
  airline_id uuid NOT NULL REFERENCES airlines(id),
  is_active boolean NOT NULL DEFAULT true,
  UNIQUE (vendor_id, airline_id)
);

COMMENT ON TABLE vendor_airline_permissions IS 'Vendor access permissions scoped to individual airlines.';

CREATE TABLE bookings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_ref text NOT NULL,
  vendor_id uuid NOT NULL REFERENCES vendors(id),
  airline_id uuid NOT NULL REFERENCES airlines(id),
  idempotency_key text NOT NULL,
  request_hash text NOT NULL,
  request_body jsonb NOT NULL,
  status text NOT NULL CHECK (status IN ('PENDING','CONFIRMED','FAILED')),
  airline_pnr text UNIQUE,
  airline_payload jsonb,
  response_body jsonb,
  http_status int,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (vendor_id, idempotency_key)
);

CREATE INDEX idx_bookings_vendor_created_at ON bookings(vendor_id, created_at DESC);

COMMENT ON TABLE bookings IS 'Flight booking requests and authoritative booking processing results.';
