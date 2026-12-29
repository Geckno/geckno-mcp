import { ERROR_MESSAGES } from "./messages.ts";
import type { ErrorCode, MessageParams } from "./messages.ts";

/** An error this server raises itself, with a stable code and a message that says how to fix it. */
export class GecknoError extends Error {
    readonly code: ErrorCode;

    constructor(code: ErrorCode, params: MessageParams = {}) {
        super(ERROR_MESSAGES[code](params));
        this.code = code;
        this.name = "GecknoError";
    }
}
