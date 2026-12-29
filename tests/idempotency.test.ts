import { describe, expect, it } from "vitest";
import { canonicalJson, deriveIdempotencyKey } from "../src/idempotency.ts";

const SUBMISSION = {
    connector: "sanity.document.patch",
    target: { document_id: "homepage", field_path: "hero.headline" },
    content_type: "page",
    content_kind: "text",
    action_type: "update",
    after: "Build faster. Ship safer.",
    ai_vendor: "Anthropic",
    ai_model: "Opus 5",
    submitted_by: "example-agent",
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

describe("canonicalJson", () => {
    it("does not care what order the keys arrive in", () => {
        expect(canonicalJson({ b: 1, a: 2 })).toBe(canonicalJson({ a: 2, b: 1 }));
    });

    it("sorts nested keys too", () => {
        expect(canonicalJson({ t: { z: 1, a: 2 } })).toBe(canonicalJson({ t: { a: 2, z: 1 } }));
    });

    it("keeps the order of an array", () => {
        expect(canonicalJson({ plan: ["one", "two"] })).not.toBe(canonicalJson({ plan: ["two", "one"] }));
    });

    it("reads an undefined value and a missing key as the same absence", () => {
        expect(canonicalJson({ a: 1, b: undefined })).toBe(canonicalJson({ a: 1 }));
    });

    it("keeps an explicit null, which is not an absence", () => {
        expect(canonicalJson({ a: 1, b: null })).not.toBe(canonicalJson({ a: 1 }));
    });
});

describe("deriveIdempotencyKey", () => {
    it("is a UUID", () => {
        expect(deriveIdempotencyKey(SUBMISSION)).toMatch(UUID);
    });

    it("is version 8 with the RFC 9562 variant", () => {
        const key = deriveIdempotencyKey(SUBMISSION);
        expect(key[14]).toBe("8");
        expect("89ab").toContain(key[19]);
    });

    it("gives the same key for the same submission, so a retry is safe", () => {
        expect(deriveIdempotencyKey(SUBMISSION)).toBe(deriveIdempotencyKey({ ...SUBMISSION }));
    });

    it("does not care what order the fields arrived in", () => {
        const reversed = Object.fromEntries(Object.entries(SUBMISSION).reverse());
        expect(deriveIdempotencyKey(reversed)).toBe(deriveIdempotencyKey(SUBMISSION));
    });

    it("changes when any single field changes", () => {
        const original = deriveIdempotencyKey(SUBMISSION);
        const keys = Object.keys(SUBMISSION);
        expect(keys.length).toBeGreaterThan(0);
        for (const field of keys) {
            const changed = deriveIdempotencyKey({ ...SUBMISSION, [field]: "something else entirely" });
            expect(changed, `changing ${field} must change the key`).not.toBe(original);
        }
    });

    it("gives different keys to two different edits of the same target", () => {
        const first = deriveIdempotencyKey({ ...SUBMISSION, after: "One headline" });
        const second = deriveIdempotencyKey({ ...SUBMISSION, after: "A completely different headline" });
        expect(first).not.toBe(second);
    });
});
