import { createHash } from "node:crypto";

/** Serialise a JSON value the same way every time: object keys sorted, arrays in their own order, undefined left out. */
export function canonicalJson(value: unknown): string {
    if (value === null || typeof value !== "object") return JSON.stringify(value ?? null);
    if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
    const entries = Object.entries(value)
        .filter(([, entry]) => entry !== undefined)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${canonicalJson(entry)}`).join(",")}}`;
}

/**
 * Derive the idempotency key from the submission itself, as a version 8 UUID (RFC 9562).
 * The same submission always gets the same key, so a retry never creates a second item.
 */
export function deriveIdempotencyKey(submission: Record<string, unknown>): string {
    const bytes = createHash("sha256").update(canonicalJson(submission)).digest().subarray(0, 16);
    bytes[6] = (bytes[6] & 0x0f) | 0x80;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;

    const hex = bytes.toString("hex");
    return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}
