import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { Answer, GecknoClient } from "./client.ts";
import type { KeyKind } from "./config.ts";
import { GecknoError } from "./errors.ts";
import { deriveIdempotencyKey } from "./idempotency.ts";
import { ARGUMENT_DESCRIPTIONS, NOTES, TOOL_DESCRIPTIONS } from "./messages.ts";
import { ASK_HUMAN_SCHEMA, SUBMIT_FOR_REVIEW_SCHEMA } from "./schemas.ts";
import type { JsonSchema } from "./schemas.ts";
import { readLocalFile } from "./upload.ts";

export type ToolName = keyof typeof TOOL_DESCRIPTIONS;

export interface ToolDefinition {
    name: ToolName;
    description: string;
    inputSchema: JsonSchema;
}

export interface ToolResult extends CallToolResult {
    content: Array<{ type: "text"; text: string }>;
    isError: boolean;
}

/** The tools, in the order an agent sees them, each with the kind of key it needs. */
const TOOLS: ReadonlyArray<{ name: ToolName; key: KeyKind; inputSchema: JsonSchema }> = [
    { name: "get_standards", key: "intake", inputSchema: objectSchema({}) },
    { name: "list_targets", key: "intake", inputSchema: objectSchema({}) },
    {
        name: "describe_target",
        key: "intake",
        inputSchema: objectSchema(
            {
                connector: { type: "string", description: ARGUMENT_DESCRIPTIONS["describe_target.connector"] },
                target: { type: "object", description: ARGUMENT_DESCRIPTIONS["describe_target.target"] },
            },
            ["connector", "target"],
        ),
    },
    {
        name: "create_upload",
        key: "intake",
        inputSchema: objectSchema(
            {
                path: { type: "string", description: ARGUMENT_DESCRIPTIONS["create_upload.path"] },
                media_type: { type: "string", description: ARGUMENT_DESCRIPTIONS["create_upload.media_type"] },
            },
            ["path"],
        ),
    },
    {
        name: "start_video_upload",
        key: "intake",
        inputSchema: objectSchema(
            {
                channel_id: { type: "string", description: ARGUMENT_DESCRIPTIONS["start_video_upload.channel_id"] },
                title: { type: "string", description: ARGUMENT_DESCRIPTIONS["start_video_upload.title"] },
                description: { type: "string", description: ARGUMENT_DESCRIPTIONS["start_video_upload.description"] },
                media_type: { type: "string", description: ARGUMENT_DESCRIPTIONS["start_video_upload.media_type"] },
                byte_size: { type: "integer", description: ARGUMENT_DESCRIPTIONS["start_video_upload.byte_size"] },
            },
            ["channel_id", "title", "media_type", "byte_size"],
        ),
    },
    { name: "submit_for_review", key: "intake", inputSchema: SUBMIT_FOR_REVIEW_SCHEMA },
    {
        name: "get_item",
        key: "intake",
        inputSchema: objectSchema(
            { item_id: { type: "string", format: "uuid", description: ARGUMENT_DESCRIPTIONS["get_item.item_id"] } },
            ["item_id"],
        ),
    },
    { name: "ask_human", key: "intake", inputSchema: ASK_HUMAN_SCHEMA },
    {
        name: "get_question",
        key: "intake",
        inputSchema: objectSchema(
            {
                question_id: {
                    type: "string",
                    format: "uuid",
                    description: ARGUMENT_DESCRIPTIONS["get_question.question_id"],
                },
            },
            ["question_id"],
        ),
    },
    { name: "get_setup", key: "setup", inputSchema: objectSchema({}) },
    {
        name: "add_client",
        key: "setup",
        inputSchema: objectSchema(
            {
                name: { type: "string", description: ARGUMENT_DESCRIPTIONS["add_client.name"] },
                short_id_prefix: { type: "string", description: ARGUMENT_DESCRIPTIONS["add_client.short_id_prefix"] },
            },
            ["name"],
        ),
    },
    {
        name: "read_models",
        key: "setup",
        inputSchema: objectSchema(
            {
                connection_id: {
                    type: "string",
                    format: "uuid",
                    description: ARGUMENT_DESCRIPTIONS["read_models.connection_id"],
                },
            },
            ["connection_id"],
        ),
    },
    { name: "end_setup", key: "setup", inputSchema: objectSchema({}) },
];

function objectSchema(properties: JsonSchema, required?: string[]): JsonSchema {
    return { type: "object", properties, ...(required && { required }), additionalProperties: false };
}

/** The tools the given kinds of key may use. */
export function toolDefinitions(kinds: readonly KeyKind[]): ToolDefinition[] {
    return TOOLS.filter((tool) => kinds.includes(tool.key)).map(({ name, inputSchema }) => ({
        name,
        description: TOOL_DESCRIPTIONS[name],
        inputSchema,
    }));
}

/** Run one tool. Throws a GecknoError the agent can act on, or a plain Error for a tool that was never offered. */
export async function callTool(client: GecknoClient, name: string, args: Record<string, unknown>): Promise<ToolResult> {
    const tool = TOOLS.find((candidate) => candidate.name === name);
    if (tool === undefined) throw new Error(`unknown tool: ${name}`);
    if (!client.keyKinds().includes(tool.key)) throw new Error(`tool not offered: ${name}`);

    switch (tool.name) {
        case "get_standards":
            return toResult(await client.standards());
        case "list_targets":
            return toResult(await client.targets());
        case "describe_target":
            return toResult(
                await client.targetModel(requiredText(args, "connector", tool.name), addressParts(args.target)),
            );
        case "create_upload":
            return await createUpload(client, args);
        case "start_video_upload":
            return toResult(await client.startVideo(args));
        case "submit_for_review":
            return await submitForReview(client, args);
        case "get_item":
            return toResult(await client.item(requiredText(args, "item_id", tool.name)));
        case "ask_human":
            return toResult(await client.ask(withIdempotencyKey(args)));
        case "get_question":
            return toResult(await client.question(requiredText(args, "question_id", tool.name)));
        case "get_setup":
            return toResult(await client.setupState());
        case "add_client":
            return toResult(await client.addClient(requiredText(args, "name", tool.name), args.short_id_prefix));
        case "read_models":
            return toResult(await client.readModels(requiredText(args, "connection_id", tool.name)));
        case "end_setup":
            return toResult(await client.endSetup());
    }
}

/** An error of this server, as a tool result the agent can read. */
export function errorResult(error: GecknoError): ToolResult {
    return {
        content: [
            {
                type: "text",
                text: JSON.stringify({ status: "error", code: error.code, message: error.message }, null, 2),
            },
        ],
        isError: true,
    };
}

function toResult({ status, body }: Answer): ToolResult {
    return {
        content: [{ type: "text", text: JSON.stringify(body, null, 2) }],
        isError: status !== 200 && status !== 201,
    };
}

function requiredText(args: Record<string, unknown>, argument: string, tool: ToolName): string {
    const value = args[argument];
    const text = typeof value === "string" ? value.trim() : "";
    if (text === "") throw new GecknoError("argument_missing", { tool, argument });
    return text;
}

function addressParts(target: unknown): Record<string, string> {
    if (target === null || typeof target !== "object" || Array.isArray(target)) return {};
    for (const [part, value] of Object.entries(target)) {
        if (typeof value !== "string") throw new GecknoError("argument_not_text", { argument: "target", part });
    }
    return target as Record<string, string>;
}

/** The key is always derived here; one the agent sends is ignored. */
function withIdempotencyKey(args: Record<string, unknown>): Record<string, unknown> {
    const { idempotency_key: _ignored, ...sent } = args;
    return { ...sent, idempotency_key: deriveIdempotencyKey(sent) };
}

/** Reserve a place for the file, then send its bytes there. */
async function createUpload(client: GecknoClient, args: Record<string, unknown>): Promise<ToolResult> {
    const path = requiredText(args, "path", "create_upload");
    const file = await readLocalFile(path, typeof args.media_type === "string" ? args.media_type : undefined);

    const reserved = await client.reserveUpload({
        media_type: file.mediaType,
        byte_size: file.byteSize,
        sha256: file.sha256,
    });
    if (reserved.status !== 201) return toResult(reserved);

    const uploadId = readId(reserved.body, "upload_id");
    if (uploadId === null) throw new GecknoError("door_unreadable", { status: reserved.status });

    const sent = await client.sendUpload(uploadId, file.bytes, file.mediaType);
    if (sent.status !== 200) return toResult(sent);
    return toResult({ status: sent.status, body: { ...(sent.body as Record<string, unknown>), upload_ref: uploadId } });
}

/** Submit the work, then add the item's current state: a repeated submission gets its first answer back, which may be old. */
async function submitForReview(client: GecknoClient, args: Record<string, unknown>): Promise<ToolResult> {
    const submitted = await client.submit(withIdempotencyKey(args));
    const result = toResult(submitted);
    const itemId = submitted.status === 200 ? readId(submitted.body, "item_id") : null;
    if (itemId === null) return result;

    const state = await currentState(client, itemId);
    const note = { item_now: state, message: state === null ? NOTES.item_now_unread : NOTES.item_now };
    result.content.push({ type: "text", text: JSON.stringify(note, null, 2) });
    return result;
}

/** Null when the state could not be read. That never turns an accepted submission into an error. */
async function currentState(client: GecknoClient, itemId: string): Promise<unknown> {
    try {
        const read = await client.item(itemId);
        return read.status === 200 ? read.body : null;
    } catch (error) {
        if (error instanceof GecknoError) return null;
        throw error;
    }
}

function readId(body: unknown, key: "upload_id" | "item_id"): string | null {
    if (typeof body !== "object" || body === null) return null;
    const id = (body as Record<string, unknown>)[key];
    return typeof id === "string" && id.trim() !== "" ? id : null;
}
