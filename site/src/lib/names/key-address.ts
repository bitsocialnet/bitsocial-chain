/** The BSIP-10 / BSIP-13 text record key for Bitsocial communities and profiles. */
export const RECORD_KEY = "bitsocial";

const BASE58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

// BSIP-10 key address: base58btc of an identity multihash (0x00 0x24) over a libp2p Ed25519
// PublicKey protobuf (0x08 0x01 0x12 0x20) and the 32 key bytes.
const PREFIX = [0x00, 0x24, 0x08, 0x01, 0x12, 0x20];
const LENGTH = 38;

/** Whether a string is a BSIP-10 key address, the only value a `bitsocial` record may start with. */
export function isKeyAddress(value: string): boolean {
  if (value.length !== 52 || !value.startsWith("12D3KooW")) return false;
  let number = 0n;
  for (const character of value) {
    const digit = BASE58.indexOf(character);
    if (digit < 0) return false;
    number = number * 58n + BigInt(digit);
  }
  const bytes: number[] = [];
  while (number > 0n) {
    bytes.unshift(Number(number % 256n));
    number /= 256n;
  }
  // Each leading "1" is a leading zero byte that the number above cannot hold.
  for (let i = 0; i < value.length && value[i] === "1"; i++) bytes.unshift(0);
  return bytes.length === LENGTH && PREFIX.every((byte, index) => bytes[index] === byte);
}

export type ParsedBitsocialRecord = {
  publicKey: string;
  metadata: { key: string; value: string }[];
};

export type BitsocialRecordValidation =
  | { ok: true; parsed: ParsedBitsocialRecord }
  | { ok: false; reason: "invalidKey" | "invalidSegment" | "reservedKey" | "duplicateKey" };

/**
 * Parses and validates a non-empty BSIP-10 `bitsocial` text record:
 * `<keyAddress>[;key=value;...]`. Empty strings must be checked by the caller first.
 */
export function parseBitsocialRecord(raw: string): BitsocialRecordValidation {
  const segments = raw.split(";").map((segment) => segment.trim());
  const publicKey = segments[0] ?? "";
  if (!isKeyAddress(publicKey)) return { ok: false, reason: "invalidKey" };

  const metadata: { key: string; value: string }[] = [];
  const seen = new Set<string>();
  for (const segment of segments.slice(1)) {
    const equals = segment.indexOf("=");
    if (equals <= 0) return { ok: false, reason: "invalidSegment" };
    const key = segment.slice(0, equals).trim();
    const value = segment.slice(equals + 1).trim();
    if (!key) return { ok: false, reason: "invalidSegment" };
    if (key === "publicKey") return { ok: false, reason: "reservedKey" };
    if (seen.has(key)) return { ok: false, reason: "duplicateKey" };
    seen.add(key);
    metadata.push({ key, value });
  }

  return { ok: true, parsed: { publicKey, metadata } };
}
