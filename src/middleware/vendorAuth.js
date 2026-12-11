import { createHmac, timingSafeEqual } from "node:crypto";
import { ERROR_MESSAGES } from "../shared/errors.js";
import { decryptVendorSecret } from "../shared/crypto.js";
import { logEvent } from "../infra/logger.js";
function unauthorized(response) {
  response.status(401).json({ error: ERROR_MESSAGES.UNAUTHORIZED });
}
function normalizeIp(ip) {
  return ip.startsWith("::ffff:") ? ip.slice(7) : ip;
}
function signaturePayload(timestamp, nonce, idempotencyKey, rawBody) {
  return Buffer.concat([
    Buffer.from(`${timestamp}\n${nonce}\n${idempotencyKey}\n`, "utf8"),
    rawBody
  ]);
}
function validTimestamp(timestamp) {
  if (!/^\d{10}$/.test(timestamp ?? "")) return false;
  return Math.abs(Math.floor(Date.now() / 1000) - Number(timestamp)) <= 300;
}
function validSignature(secret, rawBody, received, timestamp, nonce, idempotencyKey) {
  if (!/^[a-fA-F0-9]{64}$/.test(received)) return false;
  const expected = createHmac("sha256", secret)
    .update(signaturePayload(timestamp, nonce, idempotencyKey, rawBody))
    .digest();
  const actual = Buffer.from(received, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
function createVendorAuth(vendorsRepository, encryptionKey, redis, logger = console) {
  return async function vendorAuth(request, response, next) {
    const apiKey = request.header("x-api-key");
    const authorization = request.header("authorization");
    const bearer = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
    const timestamp = request.header("x-timestamp");
    const nonce = request.header("x-nonce");
    const idempotencyKey = request.idempotencyKey;
    if (
      !apiKey ||
      !bearer ||
      !idempotencyKey ||
      !validTimestamp(timestamp) ||
      !/^[A-Za-z0-9_-]{22,128}$/.test(nonce ?? "")
    ) {
      unauthorized(response);
      return;
    }
    try {
      const vendor = await vendorsRepository.findActiveByCredentials(apiKey, bearer);
      if (!vendor) {
        unauthorized(response);
        return;
      }
      const allowedIps = vendor.allowed_ips ?? [];
      if (allowedIps.length > 0) {
        const requestIp = normalizeIp(request.ip || request.socket.remoteAddress || "");
        if (!allowedIps.some((ip) => normalizeIp(ip) === requestIp)) {
          response.status(403).json({ error: ERROR_MESSAGES.IP_NOT_ALLOWED });
          return;
        }
      }
      const signature = request.header("x-signature");
      const signingSecret = vendor.signing_secret_encrypted
        ? decryptVendorSecret(vendor.signing_secret_encrypted, encryptionKey)
        : null;
      if (!signingSecret || !signature || !request.rawBody || !validSignature(
        signingSecret,
        request.rawBody,
        signature,
        timestamp,
        nonce,
        idempotencyKey
      )) {
        unauthorized(response);
        return;
      }
      let acceptedNonce;
      try {
        acceptedNonce = await redis.set(
          `auth:nonce:v1:vendor:${vendor.id}:${nonce}`,
          "1",
          "EX",
          660,
          "NX"
        );
      } catch (error) {
        logEvent(logger, "error", "Request nonce store unavailable", {
          err: error,
          request,
          vendorId: vendor.id
        });
        response.status(503).json({ error: ERROR_MESSAGES.AUTH_NONCE_UNAVAILABLE });
        return;
      }
      if (acceptedNonce !== "OK") {
        unauthorized(response);
        return;
      }
      request.authenticatedVendor = {
        id: vendor.id,
        allowed_ips: vendor.allowed_ips
      };
      next();
    } catch (error) {
      next(error);
    }
  };
}
export {
  createVendorAuth,
  signaturePayload,
  validSignature,
  validTimestamp
};
