import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { ERROR_MESSAGES } from "./errors.js";
const PREFIX = "enc:v1";
function encryptionKey(value = process.env.VENDOR_SECRET_ENCRYPTION_KEY) {
  const key = value;
  if (!key || !/^[a-fA-F0-9]{64}$/.test(key)) {
    throw new Error(ERROR_MESSAGES.ENCRYPTION_KEY_REQUIRED);
  }
  return Buffer.from(key, "hex");
}
function validateVendorSecretEncryptionKey(key) {
  encryptionKey(key);
}
function encryptVendorSecret(secret, key) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(key), iv);
  const ciphertext = Buffer.concat([
    cipher.update(secret, "utf8"),
    cipher.final()
  ]);
  const tag = cipher.getAuthTag();
  return `${PREFIX}:${iv.toString("base64")}:${tag.toString("base64")}:${ciphertext.toString("base64")}`;
}
function decryptVendorSecret(encrypted, encryptionKeyValue) {
  const key = encryptionKey(encryptionKeyValue);
  try {
    const [prefix, version, ivValue, tagValue, ciphertextValue, ...extra] = encrypted.split(":");
    if (prefix !== "enc" || version !== "v1" || !ivValue || !tagValue || ciphertextValue === void 0 || extra.length > 0) {
      throw new Error(ERROR_MESSAGES.SECRET_DECRYPT_FAILED);
    }
    const decipher = createDecipheriv(
      "aes-256-gcm",
      key,
      Buffer.from(ivValue, "base64")
    );
    decipher.setAuthTag(Buffer.from(tagValue, "base64"));
    return Buffer.concat([
      decipher.update(Buffer.from(ciphertextValue, "base64")),
      decipher.final()
    ]).toString("utf8");
  } catch {
    throw new Error(ERROR_MESSAGES.SECRET_DECRYPT_FAILED);
  }
}
export {
  decryptVendorSecret,
  encryptVendorSecret,
  validateVendorSecretEncryptionKey
};
