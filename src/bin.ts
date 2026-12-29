#!/usr/bin/env node

import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { GecknoClient } from "./client.ts";
import { readConfig } from "./config.ts";
import { createServer } from "./server.ts";

async function main(): Promise<void> {
    const server = createServer(new GecknoClient(readConfig()));
    await server.connect(new StdioServerTransport());
}

// stdout carries the MCP protocol, so diagnostics go to stderr.
main().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`geckno: ${message}\n`);
    process.exit(1);
});
