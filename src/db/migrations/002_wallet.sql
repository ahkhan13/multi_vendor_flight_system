CREATE TABLE vendor_wallets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vendor_id uuid NOT NULL REFERENCES vendors(id),
  currency char(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  balance numeric(19, 4) NOT NULL DEFAULT 0 CHECK (balance >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (vendor_id, currency)
);

COMMENT ON TABLE vendor_wallets IS 'Current vendor wallet balance per currency.';

CREATE TABLE wallet_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  wallet_id uuid NOT NULL REFERENCES vendor_wallets(id),
  booking_id uuid REFERENCES bookings(id),
  event_type text NOT NULL CHECK (event_type IN ('CREDIT', 'DEBIT', 'REFUND')),
  amount numeric(19, 4) NOT NULL CHECK (amount > 0),
  currency char(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  reference_key text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (wallet_id, booking_id, event_type)
);

CREATE INDEX idx_wallet_transactions_wallet_created
  ON wallet_transactions(wallet_id, created_at DESC);
CREATE INDEX idx_wallet_transactions_booking
  ON wallet_transactions(booking_id);

COMMENT ON TABLE wallet_transactions IS 'Immutable wallet credits, booking debits, and automatic refunds.';
