import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GecknoClient, STANDARDS_V1, WEBHOOK_V1, servedUrl } from "../src/client.ts";
import { type Config, readConfig } from "../src/config.ts";
import { ERROR_MESSAGES } from "../src/messages.ts";

const SECRET = "test-secret";
const NOW = 1754400000;

function config(apiUrl: string): Config {
    return readConfig({ GECKNO_KEY_ID: "key-id", GECKNO_KEY_SECRET: SECRET, GECKNO_API_URL: apiUrl });
}

function captureFetch(status = 200, body: unknown = { status: "accepted" }) {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        return new Response(JSON.stringify(body), { status });
    });
    return calls;
}

function header(init: RequestInit, name: string): string {
    return (init.headers as Record<string, string>)[name];
}

/** The signature as a receiver computes it, independent of the code under test. */
function expectedSignature(message: string | Uint8Array): string {
    return `v1=${createHmac("sha256", SECRET).update(`${NOW}.`).update(message).digest("hex")}`;
}

afterEach(() => {
    vi.unstubAllGlobals();
});

describe("servedUrl", () => {
    it("appends the published path to the public host", () => {
        expect(servedUrl("https://api.geckno.com", `${WEBHOOK_V1}/submit`)).toBe(
            "https://api.geckno.com/webhook/v1/submit",
        );
    });

    it("uses the served names when the address ends in /functions/v1", () => {
        const base = "http://127.0.0.1:54321/functions/v1";
        expect(servedUrl(base, `${WEBHOOK_V1}/submit`)).toBe(`${base}/webhook-v1/submit`);
        expect(servedUrl(base, `${WEBHOOK_V1}/items/abc`)).toBe(`${base}/webhook-v1/items/abc`);
        expect(servedUrl(base, STANDARDS_V1)).toBe(`${base}/standards-v1`);
    });
});

describe("the signed request", () => {
    it("sends the signing headers and names its transport", async () => {
        const calls = captureFetch();
        await new GecknoClient(config("https://api.geckno.com"), () => NOW).submit({ after: "hello" });

        expect(header(calls[0].init, "x-geckno-key")).toBe("key-id");
        expect(header(calls[0].init, "x-geckno-timestamp")).toBe(String(NOW));
        expect(header(calls[0].init, "x-geckno-signature")).toMatch(/^v1=[0-9a-f]{64}$/);
        expect(header(calls[0].init, "x-geckno-transport")).toBe("mcp");
    });

    it("signs exactly the bytes it sends", async () => {
        const calls = captureFetch();
        await new GecknoClient(config("https://api.geckno.com"), () => NOW).submit({ b: 1, a: 2 });

        const sent = calls[0].init.body as Uint8Array;
        expect(header(calls[0].init, "x-geckno-signature")).toBe(expectedSignature(sent));
    });

    it("signs the published path on a GET, not the served one", async () => {
        const calls = captureFetch(200, { item_id: "abc", state: "in_review" });
        const itemId = "0f9c1e2a-7c4d-4b1e-9a3f-2d8e5f6a7b8c";
        await new GecknoClient(config("http://127.0.0.1:54321/functions/v1"), () => NOW).item(itemId);

        expect(calls[0].url).toBe(`http://127.0.0.1:54321/functions/v1/webhook-v1/items/${itemId}`);

        expect(header(calls[0].init, "x-geckno-signature")).toBe(expectedSignature(`${WEBHOOK_V1}/items/${itemId}`));
    });

    it("signs the published path and the file together on a PUT", async () => {
        const calls = captureFetch(200, { status: "stored" });
        const uploadId = "0f9c1e2a-7c4d-4b1e-9a3f-2d8e5f6a7b8c";
        const file = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
        await new GecknoClient(config("http://127.0.0.1:54321/functions/v1"), () => NOW).sendUpload(
            uploadId,
            file,
            "image/png",
        );

        expect(calls[0].init.body).toBe(file);
        expect(header(calls[0].init, "x-geckno-signature")).toBe(
            expectedSignature(Buffer.concat([Buffer.from(`${WEBHOOK_V1}/uploads/${uploadId}\n`), file])),
        );
    });

    it("signs the published path for the standards", async () => {
        const calls = captureFetch(200, []);
        await new GecknoClient(config("http://127.0.0.1:54321/functions/v1"), () => NOW).standards();

        expect(header(calls[0].init, "x-geckno-signature")).toBe(expectedSignature(STANDARDS_V1));
    });

    it("never sends the secret", async () => {
        const calls = captureFetch();
        await new GecknoClient(config("https://api.geckno.com"), () => NOW).submit({ after: "hello" });

        const everything = JSON.stringify(calls[0]) + new TextDecoder().decode(calls[0].init.body as Uint8Array);
        expect(everything).not.toContain(SECRET);
    });
});

describe("when Geckno cannot answer", () => {
    function unreachable() {
        vi.stubGlobal("fetch", async () => {
            throw new Error("connect ECONNREFUSED");
        });
    }

    it("says a read could not reach Geckno", async () => {
        unreachable();
        await expect(new GecknoClient(config("https://api.geckno.com"), () => NOW).standards()).rejects.toMatchObject({
            code: "door_unreachable",
        });
    });

    it("says a submission's outcome is unknown", async () => {
        unreachable();
        await expect(
            new GecknoClient(config("https://api.geckno.com"), () => NOW).submit({ after: "hi" }),
        ).rejects.toMatchObject({ code: "door_outcome_unknown" });
    });

    it("says the same of a file upload", async () => {
        unreachable();
        await expect(
            new GecknoClient(config("https://api.geckno.com"), () => NOW).sendUpload(
                "an-upload",
                new Uint8Array([1]),
                "image/png",
            ),
        ).rejects.toMatchObject({
            code: "door_outcome_unknown",
        });
    });

    it("says the outcome is unknown when the connection drops after a 200", async () => {
        vi.stubGlobal("fetch", async () => ({
            status: 200,
            text: async () => {
                throw new TypeError("terminated");
            },
        }));
        await expect(
            new GecknoClient(config("https://api.geckno.com"), () => NOW).submit({ after: "hi" }),
        ).rejects.toMatchObject({ code: "door_outcome_unknown" });
    });

    it("tells the agent that sending the same call again is safe", () => {
        const message = ERROR_MESSAGES.door_outcome_unknown({ url: "https://api.geckno.com" });
        expect(message).toContain("Sending exactly the same call again is safe");
        expect(message).not.toMatch(/nothing (was submitted|changed)/i);
    });

    it("reports an answer it cannot parse", async () => {
        vi.stubGlobal("fetch", async () => new Response("<html>timeout</html>", { status: 504 }));
        await expect(
            new GecknoClient(config("https://api.geckno.com"), () => NOW).submit({ after: "hi" }),
        ).rejects.toMatchObject({ code: "door_unreadable" });
    });

    it("passes a refusal straight through, with its status", async () => {
        captureFetch(422, { status: "rejected", problems: [{ code: "field_missing", message: "…", field: "after" }] });
        const answer = await new GecknoClient(config("https://api.geckno.com"), () => NOW).submit({ after: "hi" });
        expect(answer.status).toBe(422);
        expect(answer.body).toEqual({
            status: "rejected",
            problems: [{ code: "field_missing", message: "…", field: "after" }],
        });
    });
});
