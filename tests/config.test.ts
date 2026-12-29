import { inspect } from "node:util";
import { describe, expect, it } from "vitest";
import {
    API_URL_VARIABLE,
    DEFAULT_API_URL,
    KEY_ID_VARIABLE,
    KEY_SECRET_VARIABLE,
    SETUP_KEY_ID_VARIABLE,
    SETUP_KEY_SECRET_VARIABLE,
    readConfig,
} from "../src/config.ts";
import { GecknoError } from "../src/errors.ts";

const COMPLETE = { [KEY_ID_VARIABLE]: "key-id", [KEY_SECRET_VARIABLE]: "the-secret" };

describe("readConfig", () => {
    it("refuses to start without a key id, and names the variable", () => {
        expect(() => readConfig({ [KEY_SECRET_VARIABLE]: "the-secret" })).toThrow(GecknoError);
        try {
            readConfig({ [KEY_SECRET_VARIABLE]: "the-secret" });
        } catch (error) {
            expect((error as GecknoError).code).toBe("config_missing");
            expect((error as GecknoError).message).toContain(KEY_ID_VARIABLE);
        }
    });

    it("refuses to start without a secret, and names the variable to set", () => {
        try {
            readConfig({ [KEY_ID_VARIABLE]: "key-id" });
            expect.unreachable("a missing secret must not start");
        } catch (error) {
            expect((error as GecknoError).code).toBe("config_missing");
            expect((error as GecknoError).message).toContain(KEY_SECRET_VARIABLE);
        }
    });

    it("treats a blank variable as missing", () => {
        expect(() => readConfig({ ...COMPLETE, [KEY_SECRET_VARIABLE]: "   " })).toThrow(GecknoError);
    });

    it("defaults to the fixed public host", () => {
        expect(readConfig(COMPLETE).apiUrl).toBe(DEFAULT_API_URL);
    });

    it("strips a trailing slash from the address", () => {
        expect(readConfig({ ...COMPLETE, [API_URL_VARIABLE]: "http://127.0.0.1:54321/functions/v1/" }).apiUrl).toBe(
            "http://127.0.0.1:54321/functions/v1",
        );
    });

    it("never serialises the secret", () => {
        const serialised = JSON.stringify(readConfig(COMPLETE));
        expect(serialised).not.toContain("the-secret");
        expect(serialised).toContain("[redacted]");
    });

    it("never prints the secret in a dump either", () => {
        const dumped = inspect(readConfig(COMPLETE));
        expect(dumped).not.toContain("the-secret");
        expect(dumped).toContain("[redacted]");
    });

    it("still hands the secret to the code that signs with it", () => {
        expect(readConfig(COMPLETE).intake?.secret).toBe("the-secret");
    });

    it("ignores variables that are not its own", () => {
        const config = readConfig({ ...COMPLETE, SOMETHING_ELSE: "ignored" });
        expect(Object.values(config)).not.toContain("ignored");
    });
});

describe("a setup key", () => {
    const SETUP = { [SETUP_KEY_ID_VARIABLE]: "setup-id", [SETUP_KEY_SECRET_VARIABLE]: "the-setup-secret" };

    it("starts the server on its own, with no intake key", () => {
        const config = readConfig(SETUP);
        expect(config.intake).toBeNull();
        expect(config.setup).toEqual({ keyId: "setup-id", secret: "the-setup-secret" });
    });

    it("sits beside an intake key", () => {
        const config = readConfig({ ...COMPLETE, ...SETUP });
        expect(config.intake?.keyId).toBe("key-id");
        expect(config.setup?.keyId).toBe("setup-id");
    });

    it("refuses half of a setup key, naming the half that is missing", () => {
        try {
            readConfig({ ...COMPLETE, [SETUP_KEY_ID_VARIABLE]: "setup-id" });
            expect.unreachable("half a key must not start");
        } catch (error) {
            expect((error as GecknoError).code).toBe("config_missing");
            expect((error as GecknoError).message).toContain(SETUP_KEY_SECRET_VARIABLE);
        }
    });

    it("refuses to start with no key at all, and names both kinds", () => {
        try {
            readConfig({});
            expect.unreachable("no key must not start");
        } catch (error) {
            expect((error as GecknoError).code).toBe("config_no_key");
            expect((error as GecknoError).message).toContain(KEY_ID_VARIABLE);
            expect((error as GecknoError).message).toContain(SETUP_KEY_ID_VARIABLE);
        }
    });

    it("never prints either secret, in a log line or a dump", () => {
        const config = readConfig({ ...COMPLETE, ...SETUP });
        for (const shown of [JSON.stringify(config), inspect(config)]) {
            expect(shown).not.toContain("the-secret");
            expect(shown).not.toContain("the-setup-secret");
        }
    });
});
