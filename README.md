# Flight Booking API

Express API written in JavaScript with native ES modules.

## Project structure

```text
src/
  app.js                 # Express app factory; does not listen or connect
  server.js              # startup, dependency connection, graceful shutdown
  container.js           # constructs shared resources, repositories, services
  config/env.js          # validates runtime environment
  infra/                 # PostgreSQL, MongoDB, Redis, and Pino adapters
  middleware/            # HTTP middleware
  modules/
    airlines/            # airline access repository
    bookings/            # routes, controller, service, repository, schemas
    flights/             # flight segment schemas
    mappings/            # MongoDB mapping repository and transformations
    vendors/             # vendor credentials repository
  shared/                # errors, encryption, async handler
  db/
    migrations/
    seeds/
scripts/
tests/
```

PostgreSQL is the source of truth for vendors, permissions, bookings, idempotency, and wallet transactions. MongoDB stores versioned airline mappings. Redis provides rate limiting. Database access is composed once in `container.js`; the Express app is created separately for testability.

## Local setup

1. Copy `.env.example` to `.env`, set matching database credentials and generate `VENDOR_SECRET_ENCRYPTION_KEY` with `openssl rand -hex 32`.
2. Start dependencies and install packages:

   ```sh
   docker compose up -d
   npm install
   ```

3. Apply migrations and seed PostgreSQL and MongoDB:

   ```sh
   npm run migrate
   npm run seed:pg
   npm run seed:mongo
   ```

   `npm run seed:pg` prints the vendor ID and saves credentials in a randomly named `.secrets/` file with owner-only permissions. Keep that file private; it is excluded from Git and Docker build contexts.

4. Start the API with `npm run dev`. Local development binds to `127.0.0.1` over HTTP. Check `/health/live` for process liveness and `/health/ready` for dependency readiness.

Run `npm test` and `npm run check` for tests and syntax checks.

## Structured logging

Application logs use the shared `logEvent` helper in `src/infra/logger.js`. Each HTTP request receives a server-generated UUID in the `X-Request-ID` response header and a JSON completion log with `request_id`, `log_level`, `vendor_id`, `environment`, ISO `timestamp`, and `idempotency_key`, plus method, path, status, and duration. Vendor and idempotency fields are `null` until known; async request context carries them into downstream logs. Request bodies and credentials are not logged.

## Production TLS

Production startup requires both `TLS_CERT_FILE` and `TLS_KEY_FILE`; the server will use HTTPS and will not fall back to HTTP. Set `NODE_ENV=production`, mount the certificate and private key read-only, set both paths, and set `HOST=0.0.0.0` when running inside a container. Keep private keys out of the image and repository. The API container runs as the unprivileged `node` user.

Compose publishes database ports only on `127.0.0.1`. Do not change those bindings to all interfaces unless network access is explicitly required and protected by a firewall.

## Credit a vendor wallet

Use the vendor ID printed by `npm run seed:pg`:

```sh
npm run wallet:credit -- <VENDOR_ID> INR 5000 <UNIQUE_REFERENCE>
```

Use an uppercase three-letter currency, a positive amount (up to four decimal places), and a unique reference for each credit. Reusing the same reference does not credit the wallet again.

## Book using cURL

Set these values from the private JSON file created by `npm run seed:pg`. Replace the filename with the one printed by the seed command. Keep the file private, and ensure the vendor wallet has sufficient balance.

```sh
API_URL=http://localhost:3000/api/v1/bookings
CREDENTIAL_FILE='.secrets/vendor-<VENDOR_ID>-<RANDOM>.json'
API_KEY=$(node -e 'process.stdout.write(require(process.argv[1]).apiKey)' "./$CREDENTIAL_FILE")
BEARER_TOKEN=$(node -e 'process.stdout.write(require(process.argv[1]).token)' "./$CREDENTIAL_FILE")
SIGNING_SECRET=$(node -e 'process.stdout.write(require(process.argv[1]).signingSecret)' "./$CREDENTIAL_FILE")

sign_request() {
  SIGNING_SECRET="$SIGNING_SECRET" REQUEST_TIMESTAMP="$1" REQUEST_NONCE="$2" \
    REQUEST_IDEMPOTENCY_KEY="$3" REQUEST_BODY="$4" node --input-type=module -e '
      import { createHmac } from "node:crypto";
      const prefix = `${process.env.REQUEST_TIMESTAMP}\n${process.env.REQUEST_NONCE}\n${process.env.REQUEST_IDEMPOTENCY_KEY}\n`;
      process.stdout.write(createHmac("sha256", process.env.SIGNING_SECRET)
        .update(prefix + process.env.REQUEST_BODY).digest("hex"));
    '
}
```

Each signature binds the exact JSON body, current Unix timestamp, fresh nonce, and idempotency key.

### IndiGo (6E)

```sh
BODY_6E='{"airline_code":"6E","booking":{"reference":"DEMO-6E-001"},"contact":{"full_name":"Ada Lovelace","email_address":"ada@example.com","mobile":"+15551234567"},"journey":[{"from":"DEL","to":"BOM","departure_time":"2027-01-01T10:00:00Z"}],"travellers":[{"given_name":"Ada","surname":"Lovelace","email_address":"ada@example.com","sex":"F","birth_date":"1990-01-01"}],"payment":{"amount":125.5,"currency":"INR","type":"card"}}'
IDEMPOTENCY_KEY_6E=demo-6e-001
TIMESTAMP_6E=$(date +%s)
NONCE_6E=$(openssl rand -hex 16)
SIGNATURE_6E=$(sign_request "$TIMESTAMP_6E" "$NONCE_6E" "$IDEMPOTENCY_KEY_6E" "$BODY_6E")

curl --include --request POST "$API_URL" \
  --header "Content-Type: application/json" \
  --header "x-api-key: $API_KEY" \
  --header "Authorization: Bearer $BEARER_TOKEN" \
  --header "x-timestamp: $TIMESTAMP_6E" \
  --header "x-nonce: $NONCE_6E" \
  --header "x-signature: $SIGNATURE_6E" \
  --header "Idempotency-Key: $IDEMPOTENCY_KEY_6E" \
  --data-raw "$BODY_6E"
```

### Air India (AI)

```sh
BODY_AI='{"airline_code":"AI","booking":{"locator":"DEMO-AI-001"},"contact":{"name":"Ada Lovelace","email":"ada@example.com","telephone":"+15551234567"},"itinerary":[{"origin_code":"DEL","destination_code":"BOM","departure":"2027-01-01T10:00:00Z"}],"pax":[{"forename":"Ada","surname":"Lovelace","email":"ada@example.com","gender_code":"2","dob":"1990-01-01"}],"pricing":{"amount":125.5,"currency":"INR"},"payment":{"method":"card"}}'
IDEMPOTENCY_KEY_AI=demo-ai-001
TIMESTAMP_AI=$(date +%s)
NONCE_AI=$(openssl rand -hex 16)
SIGNATURE_AI=$(sign_request "$TIMESTAMP_AI" "$NONCE_AI" "$IDEMPOTENCY_KEY_AI" "$BODY_AI")

curl --include --request POST "$API_URL" \
  --header "Content-Type: application/json" \
  --header "x-api-key: $API_KEY" \
  --header "Authorization: Bearer $BEARER_TOKEN" \
  --header "x-timestamp: $TIMESTAMP_AI" \
  --header "x-nonce: $NONCE_AI" \
  --header "x-signature: $SIGNATURE_AI" \
  --header "Idempotency-Key: $IDEMPOTENCY_KEY_AI" \
  --data-raw "$BODY_AI"
```

Both successful requests return HTTP `201`. For a retry, generate a fresh timestamp, nonce, and signature, but reuse the same idempotency key and body; the API replays the stored response. A nonce can only be used once.
