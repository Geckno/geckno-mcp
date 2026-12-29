import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GecknoClient } from "../src/client.ts";
import { type KeyKind, readConfig } from "../src/config.ts";
import { SERVER_NAME, createServer } from "../src/server.ts";
import { toolDefinitions } from "../src/tools.ts";

const names = (kinds: KeyKind[]) =>
    toolDefinitions(kinds)
        .map((tool) => tool.name)
        .sort();
const BIN = fileURLToPath(new URL("../src/bin.ts", import.meta.url));

function intakeClient(): GecknoClient {
    return new GecknoClient(
        readConfig({ GECKNO_KEY_ID: "key-id", GECKNO_KEY_SECRET: "test-secret" }),
        () => 1754400000,
    );
}

async function connected(): Promise<Client> {
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "test-client", version: "0.0.0" });
    await Promise.all([createServer(intakeClient()).connect(serverSide), client.connect(clientSide)]);
    return client;
}

function stubFetch(status: number, body: unknown) {
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify(body), { status }));
}

afterEach(() => {
    vi.unstubAllGlobals();
});

describe("over the protocol", () => {
    it("offers exactly the tools its key can use", async () => {
        const listed = await (await connected()).listTools();
        expect(listed.tools.map((tool) => tool.name).sort()).toEqual(names(["intake"]));
    });

    it("offers every tool when it holds both keys", async () => {
        const both = new GecknoClient(
            readConfig({
                GECKNO_KEY_ID: "key-id",
                GECKNO_KEY_SECRET: "test-secret",
                GECKNO_SETUP_KEY_ID: "setup-id",
                GECKNO_SETUP_KEY_SECRET: "test-setup-secret",
            }),
            () => 1754400000,
        );
        const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
        const client = new Client({ name: "test-client", version: "0.0.0" });
        await Promise.all([createServer(both).connect(serverSide), client.connect(clientSide)]);
        expect((await client.listTools()).tools.map((tool) => tool.name).sort()).toEqual(names(["intake", "setup"]));
    });

    it("gives every tool a description and a schema", async () => {
        const listed = await (await connected()).listTools();
        for (const tool of listed.tools) {
            expect(tool.description, `${tool.name} has no description`).toBeTruthy();
            expect(tool.inputSchema).toBeTruthy();
        }
    });

    it("carries an acceptance back to the agent", async () => {
        stubFetch(200, { status: "accepted", item_id: "an-item", revision: 1, warnings: [] });
        const result = await (
            await connected()
        ).callTool({
            name: "submit_for_review",
            arguments: {
                connector: "sanity.document.patch",
                content_type: "page",
                content_kind: "text",
                action_type: "create",
                after: "Hello",
                ai_vendor: "Anthropic",
                ai_model: "Opus 5",
                submitted_by: "example-agent",
            },
        });

        expect(result.isError).toBe(false);
        const content = result.content as Array<{ text: string }>;
        expect(JSON.parse(content[0].text).item_id).toBe("an-item");
    });

    it("carries a rejection back as an error", async () => {
        stubFetch(422, {
            status: "rejected",
            problems: [{ code: "field_missing", message: "…", field: "connector" }],
            warnings: [],
        });
        const result = await (await connected()).callTool({ name: "submit_for_review", arguments: { after: "Hello" } });

        expect(result.isError).toBe(true);
        const content = result.content as Array<{ text: string }>;
        expect(JSON.parse(content[0].text).problems[0].field).toBe("connector");
    });

    it("explains that Geckno cannot be reached", async () => {
        vi.stubGlobal("fetch", async () => {
            throw new Error("connect ECONNREFUSED");
        });
        const result = await (await connected()).callTool({ name: "get_standards", arguments: {} });

        expect(result.isError).toBe(true);
        const content = result.content as Array<{ text: string }>;
        expect(JSON.parse(content[0].text).code).toBe("door_unreachable");
    });
});

describe("the binary a client launches", () => {
    it("boots over stdio, names itself, and offers its tools", async () => {
        const client = new Client({ name: "test-client", version: "0.0.0" });
        const transport = new StdioClientTransport({
            command: process.execPath,
            args: ["--experimental-strip-types", "--no-warnings", BIN],
            env: { GECKNO_KEY_ID: "key-id", GECKNO_KEY_SECRET: "test-secret", PATH: process.env.PATH ?? "" },
        });

        try {
            await client.connect(transport);
            expect(client.getServerVersion()?.name).toBe(SERVER_NAME);
            const listed = await client.listTools();
            expect(listed.tools.map((tool) => tool.name).sort()).toEqual(names(["intake"]));
        } finally {
            await transport.close();
        }
    }, 30_000);

    it("refuses to start without a key, and says which variable is missing", async () => {
        const exit = await new Promise<{ code: number | null; stderr: string; stdout: string }>((resolve) => {
            const child = spawn(process.execPath, ["--experimental-strip-types", "--no-warnings", BIN], {
                env: { PATH: process.env.PATH ?? "" },
                stdio: ["ignore", "pipe", "pipe"],
            });
            let stderr = "";
            let stdout = "";
            child.stderr.on("data", (chunk) => (stderr += String(chunk)));
            child.stdout.on("data", (chunk) => (stdout += String(chunk)));
            child.on("close", (code) => resolve({ code, stderr, stdout }));
        });

        expect(exit.code).not.toBe(0);
        expect(exit.stderr).toContain("GECKNO_KEY_ID");
        expect(exit.stdout).toBe("");
    }, 30_000);
});
