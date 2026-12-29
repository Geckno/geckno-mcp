/** Input schemas for the two tools with the largest payloads. */

export type JsonSchema = Record<string, unknown>;

/** A proposed change: where it lands, what it holds and who made it. */
export const SUBMIT_FOR_REVIEW_SCHEMA: JsonSchema = {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    type: "object",
    additionalProperties: true,
    properties: {
        thread_key: {
            description:
                "Groups every attempt at one change into one thread. Send the same key on each attempt, so a retry lands beside the first. Leave it out and each submission starts a thread of its own.",
            type: "string",
            examples: ["homepage-hero"],
        },
        title: {
            description:
                "A short name a person reads in their queue, like a headline. Optional: without one we use the first line of the briefing, then of the ai_note, then where it lands or what it says. A label only, it never joins two submissions; thread_key does that.",
            type: "string",
            examples: ["Homepage hero: new spring headline"],
        },
        batch_id: {
            description:
                "Your own word for submissions that belong together, like twenty product descriptions from one run. Optional, up to 200 characters. Send the same value on each of them and a reviewer sees them as one group. Each one is still its own item with its own decision; batch_id never joins attempts into a thread, thread_key does that.",
            type: "string",
            examples: ["spring-descriptions-2026-10"],
        },
        connector: {
            description:
                "Which connector this change is for, for example sanity.document.patch. Without it we cannot publish, fetch the before, or run the last-second check.",
            type: "string",
            examples: ["sanity.document.patch"],
        },
        target: {
            description:
                "Where the change lands, in the shape the connector declares. Required for an update, send, schedule or delete; a create may let the connector place it.",
            type: "object",
            examples: [
                {
                    project_id: "abc123",
                    dataset: "production",
                    document_id: "homepage",
                    field_path: "hero.headline",
                },
            ],
        },
        client: {
            description: "A cross-check only; the key is already client scoped. A value that disagrees is refused.",
            type: "string",
            examples: ["wobble-bikes"],
        },
        content_type: {
            description:
                "What the item is, editorially. One of: blog, page, social, email, document. An unknown type is refused, never guessed.",
            type: "string",
            enum: ["blog", "page", "social", "email", "document"],
            examples: ["blog"],
        },
        content_kind: {
            description:
                "What the content is made of. One of: text, richtext, code, structured, spreadsheet, image, video, audio, document, post.",
            type: "string",
            enum: [
                "text",
                "richtext",
                "code",
                "structured",
                "spreadsheet",
                "image",
                "video",
                "audio",
                "document",
                "post",
            ],
            examples: ["text"],
        },
        action_type: {
            description: "What to do. One of: create, update, send, schedule, delete.",
            type: "string",
            enum: ["create", "update", "send", "schedule", "delete"],
            examples: ["update"],
        },
        format: {
            description:
                "For text, richtext, code and structured, one of portable_text, html or markdown. For a spreadsheet, csv. An uploaded file and a post may leave it out, because the file already told us its type when you uploaded it. Anything you do send is still checked, and for a media kind it must be a MIME type.",
            type: "string",
            examples: ["markdown"],
        },
        after: {
            description:
                'The proposed content: inline up to 30,000 characters, or an object, or {"upload_ref":"..."} for a picture you uploaded first with create_upload. A post is {"caption":"...","image":{"upload_ref":"..."}}. Leave it out for a delete, which refuses one.',
            oneOf: [
                {
                    type: "string",
                    maxLength: 30000,
                },
                {
                    type: "object",
                },
            ],
            examples: ["Build faster. Ship safer."],
        },
        before: {
            description:
                "What the target holds now, required for an update, a send or a delete and absent for a create. The reviewer is shown it, and just before writing a connector that can read refuses a before that disagrees with what is there. Never guess it: if you cannot read the target, ask a person what is there now.",
            oneOf: [
                {
                    type: "string",
                    maxLength: 30000,
                },
                {
                    type: "object",
                },
            ],
            examples: ["Build fast."],
        },
        locale: {
            description: "BCP 47, for example en-GB. Used to show the content and to route it per language.",
            type: "string",
            examples: ["en-GB"],
        },
        encoding: {
            description:
                "utf8, the only encoding taken today. Send the content as plain text: base64 is refused rather than stored as base64.",
            type: "string",
            enum: ["utf8"],
            examples: ["utf8"],
        },
        ai_vendor: {
            description: "The AI vendor, for example Anthropic. Vendor and model are two fields, never one.",
            type: "string",
            examples: ["Anthropic"],
        },
        ai_model: {
            description: "The AI model, for example Opus 5.",
            type: "string",
            examples: ["Opus 5"],
        },
        submitted_by: {
            description: "The automation or agent that sent this, for example n8n-blog-pipeline.",
            type: "string",
            examples: ["n8n-blog-pipeline"],
        },
        role_hint: {
            description: "A routing suggestion. The platform decides; this is advisory.",
            type: "string",
            examples: ["copywriter"],
        },
        deadline: {
            description: "An ISO 8601 time that drives ordering and notifications.",
            type: "string",
            format: "date-time",
            examples: ["2026-08-06T16:00:00Z"],
        },
        ai_note: {
            description: "Your why, shown below the diff and labelled as yours.",
            type: "string",
            examples: ["Client asked for a shorter headline."],
        },
        briefing: {
            description: "The instruction that produced this change. A second attempt may carry a different one.",
            type: "string",
            examples: ["Rewrite the hero for the spring campaign"],
        },
        risk_signals: {
            description:
                'Say "look harder", never "skip this one". {"raise": true, "reasons": [{"code": "...", "detail": "..."}]}. raise must be true; send no risk_signals at all when nothing is off. One to five reasons. code is one of: first_run_after_prompt_change, low_confidence, legal_or_medical_claim, price_or_number_changed, personal_data, new_destination, other. detail is optional plain text, at most 280 UTF-16 code units: nearly every character is one unit and a code point above U+FFFF is two, so one emoji, which is often several code points with joiners between them, can cost several units. Count the string rather than the emoji. It is shown to the reviewer as yours. Any other key is refused. A raised signal can add reviewers, and a sample step checks it unless the customer switched that off; it can never lower review.',
            type: "object",
            examples: [
                {
                    raise: true,
                    reasons: [
                        {
                            code: "first_run_after_prompt_change",
                            detail: "New prompt since this morning.",
                        },
                    ],
                },
            ],
        },
        preview: {
            description:
                'A PDF of how the change will look, shown to the reviewer beside it and never published: for example the card a print service will print. Upload the PDF first with create_upload, then send {"upload_ref":"..."}. Optional.',
            type: "object",
            examples: [
                {
                    upload_ref: "6f1c2d3e-4b5a-4c7d-8e9f-0a1b2c3d4e5f",
                },
            ],
        },
        categories: {
            description: "Your own labels. Shown on the inbox row, never a reason to refuse.",
            type: "array",
            examples: [["spring-campaign"]],
        },
    },
    required: ["connector", "content_type", "content_kind", "action_type", "ai_vendor", "ai_model", "submitted_by"],
};

/** A question for a person, with two to five options. */
export const ASK_HUMAN_SCHEMA: JsonSchema = {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    type: "object",
    additionalProperties: false,
    properties: {
        question: {
            type: "string",
            maxLength: 200,
            description:
                "The question itself, in plain words a person understands without your context. One question at a time.",
        },
        reason: {
            type: "string",
            maxLength: 1000,
            description:
                "Why you ask, and what a person needs to know to choose. Shown beside the question as your words.",
        },
        options: {
            type: "array",
            minItems: 2,
            maxItems: 5,
            description:
                'Two to five answers a person can pick, in the order you want them read: the first is A. Do not add an "other" option: Geckno always offers a person to type their own answer.',
            items: {
                type: "object",
                additionalProperties: false,
                properties: {
                    title: {
                        type: "string",
                        maxLength: 120,
                        description: "The answer in a few words.",
                    },
                    detail: {
                        type: "string",
                        maxLength: 300,
                        description: "What picking it means, in one line. Optional.",
                    },
                },
                required: ["title"],
            },
        },
        suggested: {
            type: "string",
            enum: ["A", "B", "C", "D", "E"],
            description:
                "The letter of the option you would pick, if you have one. It is marked as your pick and never chosen for the person.",
        },
        action: {
            type: "object",
            additionalProperties: false,
            description:
                "Only when you ask permission to do something yourself: what you will do after a yes. Geckno never does it for you.",
            properties: {
                what: {
                    type: "string",
                    maxLength: 300,
                    description: "What you want to do, for example: delete 214 old test records.",
                },
                where: {
                    type: "string",
                    maxLength: 300,
                    description: "Where, for example the system and the folder.",
                },
                can_undo: {
                    type: "boolean",
                    description:
                        "false when it cannot be taken back. The person sees a warning. Leave it out when you are not sure.",
                },
            },
            required: ["what"],
        },
        deadline: {
            type: "string",
            format: "date-time",
            description:
                "An ISO 8601 time after which an answer is of no use. Without one the question stays open for 30 days.",
        },
        client: {
            type: "string",
            maxLength: 200,
            description: "A cross-check only; the key is already client scoped. A value that disagrees is refused.",
        },
        ai_vendor: {
            type: "string",
            maxLength: 200,
            description: "The AI vendor, for example Anthropic.",
        },
        ai_model: {
            type: "string",
            maxLength: 200,
            description: "The AI model, for example Opus 5.",
        },
    },
    required: ["question", "options", "ai_vendor", "ai_model"],
};
