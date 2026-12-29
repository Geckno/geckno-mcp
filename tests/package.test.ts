import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SERVER_NAME, SERVER_VERSION } from "../src/server.ts";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const manifest = JSON.parse(read("package.json")) as { name: string; version: string; bin: Record<string, string> };

describe("the package", () => {
    it("has the name and version the server reports", () => {
        expect(manifest.name).toBe(SERVER_NAME);
        expect(manifest.version).toBe(SERVER_VERSION);
    });

    it("starts from a file the build produces", () => {
        const source = manifest.bin["geckno-mcp"].replace(/^dist\//, "src/").replace(/\.js$/, ".ts");
        expect(existsSync(new URL(`../${source}`, import.meta.url))).toBe(true);
        expect(read(source).startsWith("#!/usr/bin/env node\n")).toBe(true);
    });
});
