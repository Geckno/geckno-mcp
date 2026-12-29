import { createHash } from "node:crypto";
import { open, stat } from "node:fs/promises";
import { extname } from "node:path";
import { GecknoError } from "./errors.ts";

/** The most this process reads into memory. Geckno applies its own, smaller limits per file type. */
const READABLE_CAP_BYTES = 64 * 1024 * 1024;
const CHUNK_BYTES = 1024 * 1024;

const MEDIA_TYPES: Readonly<Record<string, string>> = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".gif": "image/gif",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    ".pdf": "application/pdf",
};

export interface LocalFile {
    bytes: Uint8Array;
    mediaType: string;
    sha256: string;
    byteSize: number;
}

/** Read one file from disk, with its media type, size and SHA-256. A declared media type wins over the file name. */
export async function readLocalFile(path: string, declaredMediaType = ""): Promise<LocalFile> {
    const extension = extname(path).toLowerCase();
    const mediaType = declaredMediaType.trim().toLowerCase() || MEDIA_TYPES[extension];
    if (mediaType === undefined) {
        throw new GecknoError("upload_media_type_unknown", { path, extension: extension || "(none)" });
    }

    let size: number;
    try {
        const found = await stat(path);
        if (!found.isFile()) throw new Error("not a file");
        size = found.size;
    } catch {
        throw new GecknoError("upload_unreadable", { path });
    }

    if (size > READABLE_CAP_BYTES) {
        throw new GecknoError("upload_too_big_to_read", { path, bytes: size, limit: READABLE_CAP_BYTES });
    }

    const bytes = await readBounded(path);

    return {
        bytes,
        mediaType,
        sha256: createHash("sha256").update(bytes).digest("hex"),
        byteSize: bytes.byteLength,
    };
}

/** Read in chunks, so a file that grows while it is read still stops at the cap. */
async function readBounded(path: string): Promise<Buffer> {
    const chunks: Buffer[] = [];
    let total = 0;
    let handle: Awaited<ReturnType<typeof open>>;
    try {
        handle = await open(path, "r");
    } catch {
        throw new GecknoError("upload_unreadable", { path });
    }
    try {
        for (;;) {
            const chunk = Buffer.allocUnsafe(CHUNK_BYTES);
            let bytesRead: number;
            try {
                ({ bytesRead } = await handle.read(chunk, 0, CHUNK_BYTES, null));
            } catch {
                throw new GecknoError("upload_unreadable", { path });
            }
            if (bytesRead === 0) break;
            total += bytesRead;
            if (total > READABLE_CAP_BYTES) {
                throw new GecknoError("upload_too_big_to_read", { path, bytes: total, limit: READABLE_CAP_BYTES });
            }
            chunks.push(chunk.subarray(0, bytesRead));
        }
    } finally {
        await handle.close();
    }
    return Buffer.concat(chunks, total);
}
