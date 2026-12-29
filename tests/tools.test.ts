import { createHash } from "node:crypto";
import { mkdir, mkdtemp, open, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GecknoClient } from "../src/client.ts";
import { type KeyKind, readConfig } from "../src/config.ts";
import { NOTES, TOOL_DESCRIPTIONS } from "../src/messages.ts";
import { callTool, toolDefinitions } from "../src/tools.ts";

const SECRET = "test-secret";

const names = (kinds: KeyKind[]) => toolDefinitions(kinds).map((tool) => tool.name);

function intakeClient(): GecknoClient {
    return new GecknoClient(readConfig({ GECKNO_KEY_ID: "key-id", GECKNO_KEY_SECRET: SECRET }), () => 1754400000);
}

function setupClient(): GecknoClient {
    return new GecknoClient(
        readConfig({ GECKNO_SETUP_KEY_ID: "setup-key-id", GECKNO_SETUP_KEY_SECRET: SECRET }),
        () => 1754400000,
    );
}

function captureFetch(status = 200, body: unknown = { status: "accepted", item_id: "an-item", revision: 1 }) {
    const sent: Array<{ url: string; body: unknown }> = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
        const raw = init.body === undefined ? undefined : new TextDecoder().decode(init.body as Uint8Array);
        sent.push({ url, body: raw === undefined ? undefined : JSON.parse(raw) });
        return new Response(JSON.stringify(body), { status });
    });
    return sent;
}

const SUBMISSION = {
    connector: "sanity.document.patch",
    target: { document_id: "homepage", field_path: "hero.headline" },
    content_type: "page",
    content_kind: "text",
    action_type: "update",
    before: "Old headline",
    after: "Build faster. Ship safer.",
    format: "markdown",
    ai_vendor: "Anthropic",
    ai_model: "Opus 5",
    submitted_by: "example-agent",
};

function submissions(sent: Array<{ url: string; body: unknown }>): Array<Record<string, unknown>> {
    return sent
        .filter((request) => request.url.endsWith("/submit"))
        .map((request) => request.body as Record<string, unknown>);
}

afterEach(() => {
    vi.unstubAllGlobals();
});

describe("what an agent is offered", () => {
    it("offers each kind of key its own tools", () => {
        expect(names(["intake"])).toEqual([
            "get_standards",
            "list_targets",
            "describe_target",
            "create_upload",
            "start_video_upload",
            "submit_for_review",
            "get_item",
            "ask_human",
            "get_question",
        ]);
        expect(names(["setup"])).toEqual(["get_setup", "add_client", "read_models", "end_setup"]);
        expect(names(["intake", "setup"])).toHaveLength(13);
    });

    it("offers no fields an agent should not fill in", () => {
        const submit = toolDefinitions(["intake"]).find((tool) => tool.name === "submit_for_review");
        const properties = (submit?.inputSchema as { properties: Record<string, unknown> }).properties;
        expect(Object.keys(properties)).not.toContain("idempotency_key");
    });

    it("only requires fields that exist", () => {
        for (const { name, inputSchema } of toolDefinitions(["intake", "setup"])) {
            const { properties, required = [] } = inputSchema as {
                properties: Record<string, unknown>;
                required?: string[];
            };
            for (const field of required) expect(Object.keys(properties), name).toContain(field);
        }
    });

    it("offers no way for an agent to supply a key or a secret", () => {
        const offered = JSON.stringify(toolDefinitions(["intake", "setup"])).toLowerCase();
        expect(offered).not.toContain("geckno_key");
        expect(offered).not.toContain("secret");
    });
});

describe("submit_for_review", () => {
    it("adds the derived idempotency key to what the agent sent", async () => {
        const sent = captureFetch();
        await callTool(intakeClient(), "submit_for_review", SUBMISSION);

        const body = sent[0].body as Record<string, unknown>;
        expect(body.idempotency_key).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
        expect(body.after).toBe(SUBMISSION.after);
    });

    it("ignores an idempotency key the agent supplied and uses the derived one", async () => {
        const sent = captureFetch();
        await callTool(intakeClient(), "submit_for_review", {
            ...SUBMISSION,
            idempotency_key: "11111111-1111-1111-1111-111111111111",
        });
        await callTool(intakeClient(), "submit_for_review", SUBMISSION);

        const [first, second] = submissions(sent);
        const withSupplied = first.idempotency_key;
        const without = second.idempotency_key;
        expect(withSupplied).not.toBe("11111111-1111-1111-1111-111111111111");
        expect(withSupplied).toBe(without);
    });

    it("sends the same submission with the same key every time", async () => {
        const sent = captureFetch();
        await callTool(intakeClient(), "submit_for_review", SUBMISSION);
        await callTool(intakeClient(), "submit_for_review", { ...SUBMISSION });
        const [first, second] = submissions(sent);
        expect(first.idempotency_key).toBe(second.idempotency_key);
    });
});

function routeFetch(routes: { submit: [number, unknown]; item?: [number, unknown] | "unreachable" }) {
    const sent: Array<{ url: string; method: string }> = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
        sent.push({ url, method: String(init.method) });
        const route = url.endsWith("/submit") ? routes.submit : routes.item;
        if (route === undefined) throw new Error(`no answer for ${url}`);
        if (route === "unreachable") throw new Error("connect ECONNREFUSED");
        return new Response(JSON.stringify(route[1]), { status: route[0] });
    });
    return sent;
}

const ITEM = "0f9c1e2a-7c4d-4b1e-9a3f-2d8e5f6a7b8c";

describe("the current state after a submission", () => {
    it("reads the item's state now and puts it beside the answer", async () => {
        const kept = { status: "accepted", item_id: ITEM, revision: 1, warnings: [] };
        const sent = routeFetch({
            submit: [200, kept],
            item: [200, { item_id: ITEM, state: "rejected", decision: "reject" }],
        });

        const result = await callTool(intakeClient(), "submit_for_review", SUBMISSION);

        expect(result.isError).toBe(false);
        expect(JSON.parse(result.content[0].text)).toEqual(kept);
        const note = JSON.parse(result.content[1].text);
        expect(note.item_now).toEqual({ item_id: ITEM, state: "rejected", decision: "reject" });
        expect(note.message).toBe(NOTES.item_now);
        expect(sent[1]).toEqual({ url: `https://api.geckno.com/webhook/v1/items/${ITEM}`, method: "GET" });
    });

    it("reads the state after a duplicate too, which also names an item", async () => {
        routeFetch({
            submit: [200, { status: "duplicate", item_id: ITEM, warnings: [] }],
            item: [200, { item_id: ITEM, state: "in_review" }],
        });
        const result = await callTool(intakeClient(), "submit_for_review", SUBMISSION);
        expect(JSON.parse(result.content[1].text).item_now.state).toBe("in_review");
    });

    it("keeps the answer a success when the read fails", async () => {
        routeFetch({ submit: [200, { status: "accepted", item_id: ITEM }], item: "unreachable" });
        const result = await callTool(intakeClient(), "submit_for_review", SUBMISSION);

        expect(result.isError).toBe(false);
        expect(JSON.parse(result.content[1].text)).toEqual({ item_now: null, message: NOTES.item_now_unread });
    });

    it("says the state is unknown when the read is refused", async () => {
        routeFetch({ submit: [200, { status: "accepted", item_id: ITEM }], item: [404, { status: "rejected" }] });
        const result = await callTool(intakeClient(), "submit_for_review", SUBMISSION);
        expect(JSON.parse(result.content[1].text).item_now).toBeNull();
    });

    it("reads nothing after a refusal, which names no item", async () => {
        const sent = routeFetch({ submit: [422, { status: "rejected", problems: [], warnings: [] }] });
        const result = await callTool(intakeClient(), "submit_for_review", SUBMISSION);

        expect(sent).toHaveLength(1);
        expect(result.content).toHaveLength(1);
    });

    it("tells the agent that accepted or queued can be an old answer", () => {
        expect(TOOL_DESCRIPTIONS.submit_for_review).toContain("accepted or queued can be an old answer");
    });
});

describe("what comes back", () => {
    it("passes an acceptance back unchanged", async () => {
        captureFetch(200, { status: "accepted", item_id: "an-item", revision: 1, warnings: [] });
        const result = await callTool(intakeClient(), "submit_for_review", SUBMISSION);

        expect(result.isError).toBe(false);
        expect(JSON.parse(result.content[0].text)).toEqual({
            status: "accepted",
            item_id: "an-item",
            revision: 1,
            warnings: [],
        });
    });

    it("calls a duplicate a success", async () => {
        captureFetch(200, { status: "duplicate", item_id: "an-item", warnings: [] });
        expect((await callTool(intakeClient(), "submit_for_review", SUBMISSION)).isError).toBe(false);
    });

    it("marks a rejection as an error, with the original codes intact", async () => {
        captureFetch(422, {
            status: "rejected",
            problems: [{ code: "field_missing", message: "…", field: "after" }],
            warnings: [],
        });
        const result = await callTool(intakeClient(), "submit_for_review", SUBMISSION);

        expect(result.isError).toBe(true);
        expect(JSON.parse(result.content[0].text).problems[0].code).toBe("field_missing");
    });

    it("marks a refused key as an error too", async () => {
        captureFetch(401, {
            status: "rejected",
            problems: [{ code: "not_authorised", message: "…", field: null }],
            warnings: [],
        });
        const result = await callTool(intakeClient(), "submit_for_review", SUBMISSION);

        expect(result.isError).toBe(true);
        expect(JSON.parse(result.content[0].text).problems[0].code).toBe("not_authorised");
    });

    it("marks an item nobody can read as an error", async () => {
        captureFetch(404, {
            status: "rejected",
            problems: [{ code: "item_not_found", message: "…", field: null }],
            warnings: [],
        });
        expect(
            (await callTool(intakeClient(), "get_item", { item_id: "0f9c1e2a-7c4d-4b1e-9a3f-2d8e5f6a7b8c" })).isError,
        ).toBe(true);
    });
});

describe("get_standards and get_item", () => {
    it("asks the rule list for the client the key resolves to, with no arguments", async () => {
        const sent = captureFetch(200, [{ rule_id: "a-rule" }]);
        const result = await callTool(intakeClient(), "get_standards", {});

        expect(sent[0].url).toBe("https://api.geckno.com/standards/v1");
        expect(sent[0].body).toBeUndefined();
        expect(result.isError).toBe(false);
    });

    it("asks after one item by its id", async () => {
        const sent = captureFetch(200, { item_id: "abc", state: "in_review" });
        await callTool(intakeClient(), "get_item", { item_id: "0f9c1e2a-7c4d-4b1e-9a3f-2d8e5f6a7b8c" });
        expect(sent[0].url).toBe("https://api.geckno.com/webhook/v1/items/0f9c1e2a-7c4d-4b1e-9a3f-2d8e5f6a7b8c");
    });
});

describe("list_targets and describe_target", () => {
    it("asks for the targets of the client the key resolves to, with no arguments", async () => {
        const sent = captureFetch(200, { targets: [] });
        const result = await callTool(intakeClient(), "list_targets", {});

        expect(sent[0].url).toBe("https://api.geckno.com/webhook/v1/targets");
        expect(sent[0].body).toBeUndefined();
        expect(result.isError).toBe(false);
    });

    it("sends the address as a sorted query string", async () => {
        const sent = captureFetch(200, { fields: [] });
        await callTool(intakeClient(), "describe_target", {
            connector: "sanity.document.create",
            target: { document_type: "post", project_id: "abc123", dataset: "production" },
        });

        expect(sent[0].url).toBe(
            "https://api.geckno.com/webhook/v1/targets/sanity.document.create/model?dataset=production&document_type=post&project_id=abc123",
        );
    });

    it("refuses an address part that is not text, names it, and sends nothing", async () => {
        const sent = captureFetch();
        await expect(
            callTool(intakeClient(), "describe_target", {
                connector: "sanity.document.create",
                target: { project_id: 7, dataset: "production" },
            }),
        ).rejects.toMatchObject({ code: "argument_not_text", message: expect.stringContaining("project_id") });
        expect(sent).toHaveLength(0);
    });

    it("sends a part called __proto__ like any other", async () => {
        const sent = captureFetch(200, { fields: [] });
        await callTool(intakeClient(), "describe_target", {
            connector: "sanity.document.create",
            target: JSON.parse('{"__proto__": "x", "dataset": "production"}'),
        });
        expect(sent[0].url).toContain("__proto__=x");
    });

    it("refuses a part set to null the same way", async () => {
        captureFetch();
        await expect(
            callTool(intakeClient(), "describe_target", {
                connector: "wordpress.post.update",
                target: { post_id: null },
            }),
        ).rejects.toMatchObject({
            code: "argument_not_text",
        });
    });

    it("treats a target that is not an object as an empty address", async () => {
        const sent = captureFetch(422, { status: "rejected" });
        await callTool(intakeClient(), "describe_target", {
            connector: "sanity.document.create",
            target: "the homepage",
        });

        expect(sent[0].url).toBe("https://api.geckno.com/webhook/v1/targets/sanity.document.create/model");
    });

    it("refuses describe_target with no connector, and sends nothing", async () => {
        const sent = captureFetch();
        await expect(callTool(intakeClient(), "describe_target", { target: {} })).rejects.toMatchObject({
            code: "argument_missing",
        });
        expect(sent).toHaveLength(0);
    });
});

describe("required arguments", () => {
    it("refuses get_item with no item_id, and names what is missing", async () => {
        const sent = captureFetch();
        await expect(callTool(intakeClient(), "get_item", {})).rejects.toMatchObject({ code: "argument_missing" });
        expect(sent).toHaveLength(0);
    });

    it("refuses a blank item_id the same way", async () => {
        const sent = captureFetch();
        await expect(callTool(intakeClient(), "get_item", { item_id: "   " })).rejects.toMatchObject({
            code: "argument_missing",
        });
        expect(sent).toHaveLength(0);
    });

    it("says which tool and which argument, so the agent can fix it", async () => {
        captureFetch();
        await expect(callTool(intakeClient(), "get_item", {})).rejects.toThrow(/get_item.*item_id|item_id.*get_item/);
    });
});

describe("a tool that does not exist", () => {
    it("throws", async () => {
        captureFetch();
        await expect(callTool(intakeClient(), "publish_it_yourself", {})).rejects.toThrow(/unknown tool/);
    });
});

describe("start_video_upload", () => {
    it("asks for a link with what the agent said, and returns the answer", async () => {
        const ask = { channel_id: "UCxxxxxxxxxxxxxxxxxxxxxx", title: "Tour", media_type: "video/mp4", byte_size: 1000 };
        const sent: Array<{ url: string; body: unknown }> = [];
        vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
            sent.push({ url, body: JSON.parse(new TextDecoder().decode(init.body as Uint8Array)) });
            return new Response(
                JSON.stringify({ status: "started", upload_url: "https://example.com/video-upload/abc" }),
                { status: 201 },
            );
        });
        const result = await callTool(intakeClient(), "start_video_upload", ask);
        expect(sent).toHaveLength(1);
        expect(sent[0].url).toMatch(/\/webhook\/v1\/videos$/);
        expect(sent[0].body).toEqual(ask);
        expect(result.isError).toBe(false);
        expect(result.content[0].text).toContain("video-upload/abc");
    });
});

describe("create_upload", () => {
    const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);

    async function aFile(name = "picture.png", bytes: Uint8Array = PNG): Promise<string> {
        const path = join(await mkdtemp(join(tmpdir(), "geckno-upload-")), name);
        await writeFile(path, bytes);
        return path;
    }

    function captureRaw(answers: Array<{ status: number; body: unknown }>) {
        const sent: Array<{ url: string; method: string; contentType: string; bytes: Uint8Array | undefined }> = [];
        vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
            const headers = init.headers as Record<string, string>;
            sent.push({
                url,
                method: String(init.method),
                contentType: headers["content-type"],
                bytes: init.body === undefined ? undefined : new Uint8Array(init.body as Uint8Array),
            });
            const answer = answers.shift() ?? { status: 500, body: {} };
            return new Response(JSON.stringify(answer.body), { status: answer.status });
        });
        return sent;
    }

    it("reserves a place, then sends the file to it", async () => {
        const sent = captureRaw([
            { status: 201, body: { status: "reserved", upload_id: "an-upload", expires_at: "2026-09-04T00:00:00Z" } },
            { status: 200, body: { status: "stored", upload_id: "an-upload", sha256: "abc", byte_size: PNG.length } },
        ]);

        const result = await callTool(intakeClient(), "create_upload", { path: await aFile() });

        expect(sent).toHaveLength(2);
        expect(sent[0].method).toBe("POST");
        expect(sent[0].url).toMatch(/\/webhook\/v1\/uploads$/);
        expect(JSON.parse(new TextDecoder().decode(sent[0].bytes))).toEqual({
            media_type: "image/png",
            byte_size: PNG.length,
            sha256: createHash("sha256").update(PNG).digest("hex"),
        });

        expect(sent[1].method).toBe("PUT");
        expect(sent[1].url).toMatch(/\/webhook\/v1\/uploads\/an-upload$/);
        expect(sent[1].bytes).toEqual(PNG);
        expect(sent[1].contentType).toBe("image/png");

        expect(result.isError).toBe(false);
        expect(JSON.parse(result.content[0].text).upload_ref).toBe("an-upload");
    });

    it("hands back a refused reservation and sends no bytes", async () => {
        const sent = captureRaw([
            { status: 422, body: { status: "rejected", problems: [{ code: "upload_too_large" }] } },
        ]);

        const result = await callTool(intakeClient(), "create_upload", { path: await aFile() });

        expect(sent).toHaveLength(1);
        expect(result.isError).toBe(true);

        expect(JSON.parse(result.content[0].text).problems[0].code).toBe("upload_too_large");
    });

    it("refuses to send bytes when no upload id comes back", async () => {
        const sent = captureRaw([{ status: 201, body: { status: "reserved" } }]);
        await expect(callTool(intakeClient(), "create_upload", { path: await aFile() })).rejects.toMatchObject({
            code: "door_unreadable",
        });
        expect(sent).toHaveLength(1);
    });

    it("asks for the media type when the filename does not say, and sends nothing", async () => {
        const sent = captureRaw([]);
        await expect(callTool(intakeClient(), "create_upload", { path: await aFile("picture") })).rejects.toMatchObject(
            {
                code: "upload_media_type_unknown",
            },
        );
        expect(sent).toHaveLength(0);
    });

    it("takes the media type when it is given", async () => {
        const sent = captureRaw([
            { status: 201, body: { upload_id: "an-upload" } },
            { status: 200, body: { status: "stored" } },
        ]);
        await callTool(intakeClient(), "create_upload", { path: await aFile("picture"), media_type: "image/png" });
        expect(sent[1].contentType).toBe("image/png");
    });

    it("refuses a file over the memory cap before reading it", async () => {
        const sent = captureRaw([]);
        const path = join(await mkdtemp(join(tmpdir(), "geckno-upload-")), "enormous.png");
        const handle = await open(path, "w");
        await handle.truncate(65 * 1024 * 1024);
        await handle.close();

        await expect(callTool(intakeClient(), "create_upload", { path })).rejects.toMatchObject({
            code: "upload_too_big_to_read",
        });
        expect(sent).toHaveLength(0);
    });

    it("refuses a directory the same way it refuses a missing file", async () => {
        const sent = captureRaw([]);
        const directory = join(await mkdtemp(join(tmpdir(), "geckno-upload-")), "looks-like.png");
        await mkdir(directory);
        await expect(callTool(intakeClient(), "create_upload", { path: directory })).rejects.toMatchObject({
            code: "upload_unreadable",
        });
        expect(sent).toHaveLength(0);
    });

    it("reports a missing file and sends nothing", async () => {
        const sent = captureRaw([]);
        await expect(callTool(intakeClient(), "create_upload", { path: "/no/such/picture.png" })).rejects.toMatchObject(
            { code: "upload_unreadable" },
        );
        expect(sent).toHaveLength(0);
    });

    it("refuses a call with no path at all", async () => {
        const sent = captureRaw([]);
        await expect(callTool(intakeClient(), "create_upload", {})).rejects.toMatchObject({ code: "argument_missing" });
        expect(sent).toHaveLength(0);
    });
});

describe("ask_human and get_question", () => {
    const QUESTION = {
        question: "Which one?",
        options: [{ title: "Yes" }, { title: "No" }],
        ai_vendor: "Anthropic",
        ai_model: "Opus 5",
    };

    it("asks at its own path, with a key that stays the same for the same question", async () => {
        const sent = captureFetch(200, { status: "accepted", question_id: "a-question" });
        await callTool(intakeClient(), "ask_human", QUESTION);
        await callTool(intakeClient(), "ask_human", { ...QUESTION, idempotency_key: "made-up" });

        expect(sent).toHaveLength(2);
        expect(sent[0].url).toBe("https://api.geckno.com/webhook/v1/questions");
        expect(sent[0].body).toMatchObject(QUESTION);
        expect(sent[1]).toEqual(sent[0]);
    });

    it("reads one question by its id, and refuses without one", async () => {
        const sent = captureFetch(200, { state: "open" });
        expect((await callTool(intakeClient(), "get_question", { question_id: "a-question" })).isError).toBe(false);
        expect(sent.map((request) => request.url)).toEqual(["https://api.geckno.com/webhook/v1/questions/a-question"]);
        await expect(callTool(intakeClient(), "get_question", {})).rejects.toMatchObject({ code: "argument_missing" });
    });
});

describe("get_setup and end_setup", () => {
    it("reads the setup with the setup key, at the setup path", async () => {
        const seen: Array<{ url: string; method: string; key: string | null }> = [];
        vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
            seen.push({ url, method: init.method ?? "GET", key: new Headers(init.headers).get("x-geckno-key") });
            return new Response(JSON.stringify({ workspace: { slug: "pilot" } }), { status: 200 });
        });

        const result = await callTool(setupClient(), "get_setup", {});

        expect(result.isError).toBe(false);
        expect(seen).toEqual([{ url: "https://api.geckno.com/webhook/v1/setup", method: "GET", key: "setup-key-id" }]);
    });

    it("ends the key with a signed POST of an empty object", async () => {
        const sent = captureFetch(200, { ended: true });

        const result = await callTool(setupClient(), "end_setup", {});

        expect(result.isError).toBe(false);
        expect(sent).toEqual([{ url: "https://api.geckno.com/webhook/v1/setup/end", body: {} }]);
    });

    it("asks for a connection's model to be read again with a signed POST naming it", async () => {
        const sent = captureFetch(200, { waiting: true, models: [] });
        const id = "1f2e3d4c-5b6a-4789-8abc-def012345678";

        const result = await callTool(setupClient(), "read_models", { connection_id: id });

        expect(result.isError).toBe(false);
        expect(sent).toEqual([
            { url: "https://api.geckno.com/webhook/v1/setup/read-models", body: { connection_id: id } },
        ]);
    });

    it("adds a client with a signed POST naming it, the prefix only when one was given", async () => {
        const sent = captureFetch(200, { client: { id: "c", name: "Wobble Bikes", short_id_prefix: null } });

        expect((await callTool(setupClient(), "add_client", { name: "Wobble Bikes" })).isError).toBe(false);
        await callTool(setupClient(), "add_client", { name: "Wobble Bikes", short_id_prefix: "WOB" });

        const url = "https://api.geckno.com/webhook/v1/setup/clients";
        expect(sent).toEqual([
            { url, body: { name: "Wobble Bikes" } },
            { url, body: { name: "Wobble Bikes", short_id_prefix: "WOB" } },
        ]);
    });

    it("refuses add_client with no name, before anything is sent", async () => {
        const sent = captureFetch();
        await expect(callTool(setupClient(), "add_client", { name: " " })).rejects.toMatchObject({
            code: "argument_missing",
        });
        expect(sent).toEqual([]);
    });

    it("refuses read_models with no connection, before anything is sent", async () => {
        const sent = captureFetch();
        await expect(callTool(setupClient(), "read_models", {})).rejects.toMatchObject({ code: "argument_missing" });
        expect(sent).toEqual([]);
    });

    it("hands a refusal back as an error", async () => {
        captureFetch(403, {
            status: "rejected",
            problems: [{ code: "setup_not_allowed", message: "…", field: null }],
            warnings: [],
        });
        expect((await callTool(setupClient(), "get_setup", {})).isError).toBe(true);
    });

    it("refuses a tool whose key is not set", async () => {
        const sent = captureFetch();
        await expect(callTool(intakeClient(), "get_setup", {})).rejects.toThrow(/not offered/);
        await expect(callTool(setupClient(), "get_standards", {})).rejects.toThrow(/not offered/);
        expect(sent).toEqual([]);
    });
});
