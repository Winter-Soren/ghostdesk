// AES-256-GCM for worker keys at rest (AGENTS.md §3.4). The key is derived from the CEO's EVM key with HKDF, so the
// state db needs no fourth secret and is unreadable without the CEO key.
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import type { Hex } from "viem";

const IV_BYTES = 12;
const TAG_BYTES = 16;
const KEY_BYTES = 32;

export function stateDbKey(ceoEvmKey: Hex): Buffer {
  return Buffer.from(hkdfSync("sha256", Buffer.from(ceoEvmKey.slice(2), "hex"), "ghostdesk", "state.db/aes-256-gcm/v1", KEY_BYTES));
}

/** base64(iv ‖ tag ‖ ciphertext), with `context` bound as AAD so a sealed value cannot be moved to another row. */
export function seal(key: Buffer, plaintext: string, context: string): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv).setAAD(Buffer.from(context));
  const body = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64");
}

/** Throws on a wrong key, a wrong context or any tampering. */
export function unseal(key: Buffer, sealed: string, context: string): string {
  const raw = Buffer.from(sealed, "base64");
  const decipher = createDecipheriv("aes-256-gcm", key, raw.subarray(0, IV_BYTES)).setAAD(Buffer.from(context));
  decipher.setAuthTag(raw.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));
  return Buffer.concat([decipher.update(raw.subarray(IV_BYTES + TAG_BYTES)), decipher.final()]).toString("utf8");
}
