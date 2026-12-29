import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { GecknoClient } from "./client.ts";
import { GecknoError } from "./errors.ts";
import { callTool, errorResult, toolDefinitions } from "./tools.ts";

export const SERVER_NAME = "@geckno/mcp";
export const SERVER_VERSION = "0.3.2";

/** An MCP server that offers the tools its keys allow. */
export function createServer(client: GecknoClient): Server {
    const server = new Server({ name: SERVER_NAME, version: SERVER_VERSION }, { capabilities: { tools: {} } });

    server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: toolDefinitions(client.keyKinds()) }));

    server.setRequestHandler(CallToolRequestSchema, async (request): Promise<CallToolResult> => {
        try {
            return await callTool(client, request.params.name, request.params.arguments ?? {});
        } catch (error) {
            if (error instanceof GecknoError) return errorResult(error);
            throw error;
        }
    });

    return server;
}
