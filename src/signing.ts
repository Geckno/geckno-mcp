const encoder = new TextEncoder();

/**
 * Sign a request with HMAC-SHA256 over `<timestamp>.<message>`.
 * Returns the value of the signature header: `v1=<lowercase hex>`.
 */
export async function sign(secret: string, timestampSeconds: number, message: Uint8Array): Promise<string> {
    if (secret.length === 0) throw new TypeError("secret must not be empty");
    if (!Number.isInteger(timestampSeconds) || timestampSeconds < 0)
        throw new TypeError("timestampSeconds must be a non-negative integer");

    const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
        "sign",
    ]);
    const mac = await crypto.subtle.sign("HMAC", key, joinBytes(encoder.encode(`${timestampSeconds}.`), message));
    return `v1=${Buffer.from(mac).toString("hex")}`;
}

/** The message signed for a file upload: the request path, a newline, then the file itself. */
export function uploadMessage(path: string, file: Uint8Array): Uint8Array {
    return joinBytes(encoder.encode(`${path}\n`), file);
}

function joinBytes(head: Uint8Array, tail: Uint8Array): Uint8Array<ArrayBuffer> {
    const joined = new Uint8Array(head.length + tail.length);
    joined.set(head, 0);
    joined.set(tail, head.length);
    return joined;
}
