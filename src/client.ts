import type { Config, KeyKind, SigningKey } from "./config.ts";
import { GecknoError } from "./errors.ts";
import { sign, uploadMessage } from "./signing.ts";

export const WEBHOOK_V1 = "/webhook/v1";
export const STANDARDS_V1 = "/standards/v1";

/** An API address that ends in this suffix serves each API under a name of its own. */
const GATEWAY_SUFFIX = "/functions/v1";
const GATEWAY_NAMES: Readonly<Record<string, string>> = {
    [WEBHOOK_V1]: "/webhook-v1",
    [STANDARDS_V1]: "/standards-v1",
};

export interface Answer {
    status: number;
    body: unknown;
}

interface SignedRequest {
    method: "GET" | "POST" | "PUT";
    path: string;
    signed: Uint8Array;
    body?: Uint8Array;
    contentType?: string;
    kind?: KeyKind;
}

/** The URL to call for a published path. The published path is what gets signed. */
export function servedUrl(apiUrl: string, publishedPath: string): string {
    if (!apiUrl.endsWith(GATEWAY_SUFFIX)) return apiUrl + publishedPath;

    for (const [published, served] of Object.entries(GATEWAY_NAMES)) {
        if (publishedPath === published || publishedPath.startsWith(published + "/")) {
            return apiUrl + served + publishedPath.slice(published.length);
        }
    }
    return apiUrl + publishedPath;
}

/** Signs each request and sends it to the Geckno API. Answers are passed back unchanged. */
export class GecknoClient {
    private readonly config: Config;
    private readonly now: () => number;

    constructor(config: Config, now: () => number = () => Math.floor(Date.now() / 1000)) {
        this.config = config;
        this.now = now;
    }

    /** The kinds of key this client holds. */
    keyKinds(): KeyKind[] {
        return (["intake", "setup"] as const).filter((kind) => this.config[kind] !== null);
    }

    async standards(): Promise<Answer> {
        return await this.get(STANDARDS_V1);
    }

    async targets(): Promise<Answer> {
        return await this.get(`${WEBHOOK_V1}/targets`);
    }

    /** The content model of one destination. The address parts are sorted, so the same address is always the same request. */
    async targetModel(connector: string, target: Record<string, string>): Promise<Answer> {
        const search = new URLSearchParams();
        for (const name of Object.keys(target).sort()) search.set(name, target[name]);

        const query = search.size === 0 ? "" : `?${search.toString()}`;
        return await this.get(`${WEBHOOK_V1}/targets/${encodeURIComponent(connector)}/model${query}`);
    }

    async submit(submission: Record<string, unknown>): Promise<Answer> {
        return await this.post(`${WEBHOOK_V1}/submit`, submission);
    }

    async item(itemId: string): Promise<Answer> {
        return await this.get(`${WEBHOOK_V1}/items/${encodeURIComponent(itemId)}`);
    }

    async ask(question: Record<string, unknown>): Promise<Answer> {
        return await this.post(`${WEBHOOK_V1}/questions`, question);
    }

    async question(questionId: string): Promise<Answer> {
        return await this.get(`${WEBHOOK_V1}/questions/${encodeURIComponent(questionId)}`);
    }

    async reserveUpload(reservation: Record<string, unknown>): Promise<Answer> {
        return await this.post(`${WEBHOOK_V1}/uploads`, reservation);
    }

    async sendUpload(uploadId: string, file: Uint8Array, mediaType: string): Promise<Answer> {
        const path = `${WEBHOOK_V1}/uploads/${encodeURIComponent(uploadId)}`;
        return await this.send({
            method: "PUT",
            path,
            signed: uploadMessage(path, file),
            body: file,
            contentType: mediaType,
        });
    }

    async startVideo(video: Record<string, unknown>): Promise<Answer> {
        return await this.post(`${WEBHOOK_V1}/videos`, video);
    }

    async setupState(): Promise<Answer> {
        return await this.get(`${WEBHOOK_V1}/setup`, "setup");
    }

    async addClient(name: string, shortIdPrefix: unknown): Promise<Answer> {
        return await this.post(`${WEBHOOK_V1}/setup/clients`, { name, short_id_prefix: shortIdPrefix }, "setup");
    }

    async readModels(connectionId: string): Promise<Answer> {
        return await this.post(`${WEBHOOK_V1}/setup/read-models`, { connection_id: connectionId }, "setup");
    }

    async endSetup(): Promise<Answer> {
        return await this.post(`${WEBHOOK_V1}/setup/end`, {}, "setup");
    }

    /** A GET has no body, so its path is signed. */
    private async get(path: string, kind?: KeyKind): Promise<Answer> {
        return await this.send({ method: "GET", path, signed: new TextEncoder().encode(path), kind });
    }

    /** A POST signs exactly the bytes it sends. */
    private async post(path: string, payload: Record<string, unknown>, kind?: KeyKind): Promise<Answer> {
        const body = new TextEncoder().encode(JSON.stringify(payload));
        return await this.send({ method: "POST", path, signed: body, body, kind });
    }

    private key(kind: KeyKind): SigningKey {
        const key = this.config[kind];
        if (key === null) throw new Error(`no ${kind} key is set`);
        return key;
    }

    private async send({
        method,
        path,
        signed,
        body,
        contentType = "application/json",
        kind = "intake",
    }: SignedRequest): Promise<Answer> {
        const key = this.key(kind);
        const timestamp = this.now();
        const signature = await sign(key.secret, timestamp, signed);

        let status: number;
        let text: string;
        try {
            const response = await fetch(servedUrl(this.config.apiUrl, path), {
                method,
                headers: {
                    "content-type": contentType,
                    "x-geckno-key": key.keyId,
                    "x-geckno-timestamp": String(timestamp),
                    "x-geckno-signature": signature,
                    "x-geckno-transport": "mcp",
                },
                body,
            });
            status = response.status;
            text = await response.text();
        } catch {
            // A write may have arrived before the connection failed, so only a read can say that nothing changed.
            throw new GecknoError(method === "GET" ? "door_unreachable" : "door_outcome_unknown", {
                url: this.config.apiUrl,
            });
        }

        try {
            return { status, body: JSON.parse(text) };
        } catch {
            throw new GecknoError("door_unreadable", { status });
        }
    }
}
