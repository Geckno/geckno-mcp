import { inspect } from "node:util";
import { GecknoError } from "./errors.ts";

export const KEY_ID_VARIABLE = "GECKNO_KEY_ID";
export const KEY_SECRET_VARIABLE = "GECKNO_KEY_SECRET";
export const SETUP_KEY_ID_VARIABLE = "GECKNO_SETUP_KEY_ID";
export const SETUP_KEY_SECRET_VARIABLE = "GECKNO_SETUP_KEY_SECRET";
export const API_URL_VARIABLE = "GECKNO_API_URL";

export const DEFAULT_API_URL = "https://api.geckno.com";

/** An intake key sends work in for review. A setup key sets a workspace up. */
export type KeyKind = "intake" | "setup";

export interface SigningKey {
    keyId: string;
    secret: string;
}

export interface Config {
    intake: SigningKey | null;
    setup: SigningKey | null;
    apiUrl: string;
    toJSON(): Record<string, unknown>;
    [inspect.custom](): Record<string, unknown>;
}

/** Read the configuration from the environment. Printing or serialising the result never shows a secret. */
export function readConfig(env: Record<string, string | undefined> = process.env): Config {
    const intake = readKey(env, KEY_ID_VARIABLE, KEY_SECRET_VARIABLE);
    const setup = readKey(env, SETUP_KEY_ID_VARIABLE, SETUP_KEY_SECRET_VARIABLE);
    if (intake === null && setup === null) {
        throw new GecknoError("config_no_key", {
            intake: `${KEY_ID_VARIABLE} and ${KEY_SECRET_VARIABLE}`,
            setup: `${SETUP_KEY_ID_VARIABLE} and ${SETUP_KEY_SECRET_VARIABLE}`,
        });
    }

    const apiUrl = (trimmed(env[API_URL_VARIABLE]) || DEFAULT_API_URL).replace(/\/+$/, "");
    const hidden = (key: SigningKey | null) => (key === null ? null : { keyId: key.keyId, secret: "[redacted]" });
    const redacted = (): Record<string, unknown> => ({ intake: hidden(intake), setup: hidden(setup), apiUrl });

    return { intake, setup, apiUrl, toJSON: redacted, [inspect.custom]: redacted };
}

/** One key pair, or null when neither half is set. Half a pair is an error. */
function readKey(
    env: Record<string, string | undefined>,
    idVariable: string,
    secretVariable: string,
): SigningKey | null {
    const keyId = trimmed(env[idVariable]);
    const secret = trimmed(env[secretVariable]);
    if (keyId === "" && secret === "") return null;
    if (keyId === "") throw new GecknoError("config_missing", { variable: idVariable });
    if (secret === "") throw new GecknoError("config_missing", { variable: secretVariable });
    return { keyId, secret };
}

function trimmed(value: string | undefined): string {
    return value?.trim() ?? "";
}
