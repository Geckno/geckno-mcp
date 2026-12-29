/** Every text an agent or a person reads from this server. */

export type MessageParams = Record<string, string | number>;

export const TOOL_DESCRIPTIONS = {
    get_standards:
        "List this client's editorial standards rules, in machine readable form. Read these before drafting anything. " +
        "Work that already meets the rules is accepted; work that breaks a blocking rule is refused, and learning the rules through refusals wastes a round trip each time. " +
        "Each rule has a rule_type and a config of literal text and numbers. Most judge the words and links you send. Three need more than that: " +
        "number_changed compares the after with the before, so send the content as it stands on every update; image_rules measures an uploaded picture from the stored file and wants alt text on every picture in the text; " +
        "personal_data finds email addresses, phone numbers, IBANs, BSNs and card numbers, so keep them out of content unless a person asked for them.",

    list_targets:
        "List the places this client has connected, so you know where you are allowed to write. " +
        "Each entry carries the part of the address that is already decided for you, and names the parts you have to supply yourself. " +
        "Call this before submitting anything, and use an address from it rather than one you were told or one you assumed. " +
        "An entry with a takes part says what the platform accepts: how long each text may be, whether marks like bold are refused, and which picture types. Write to fit it. " +
        "An entry that says it can be described has a content model you can read with describe_target.",

    describe_target:
        "Ask what a valid submission to one destination must actually contain, before you write anything. " +
        "The answer comes from the customer's own system, not from us, and it lists every field, its type, which are required, and a worked example. " +
        "Do this first for any destination you have not written to in this conversation. Never guess the fields: a submission that does not match them can be accepted for review and still not work in the customer's system. " +
        "The example covers the required fields only, and it is a starting point rather than the content: replace the placeholder text with the real work, and keep the shape of every value exactly as shown. " +
        "A field may carry a title, the name a person sees for it in the destination's own editor. Use the title when you talk to a person about a field, and always send the name. " +
        "If the example carries still_needed, it is incomplete: those fields are required and only a person can supply a value, so stop and ask rather than inventing one. " +
        "If it answers that nobody has read the content model yet, say so and ask a person; never invent the fields.",

    create_upload:
        "Put a picture into Geckno's waiting room, so a submission can point at it. Do this before submitting anything that carries an image. " +
        'You give it a path to a file on this machine and it hands back an upload_ref. Put that reference in your submission as the content, like {"upload_ref": "..."}, and never try to send the picture itself as text. ' +
        "Nothing is published by this and nobody has seen the file yet: it waits here until a person decides on the submission that names it, exactly like the words in a submission do. " +
        "The reference is good for twenty-four hours and can be sent once. If you need the same picture again after that, upload it again. " +
        'A PDF is different: it is never content. Upload a PDF of how the change will look and name it in the submission\'s preview field, like {"preview": {"upload_ref": "..."}}, so the reviewer can see it beside the change. It is never published.',

    start_video_upload:
        "Put a video on the customer's own YouTube channel, hidden, so a person can watch it before it goes public. Geckno passes the video on and keeps no copy. " +
        "This answers an upload_url that works for one day and needs no key, so keep it to yourself. Send the video file to it yourself, in order, with PUT requests of about 8 MB (at most 16777216 bytes), each with a header like Content-Range: bytes 0-16777215/52428800. Every piece but the last must be the same size, a multiple of 262144 bytes. " +
        "Each answer names next_byte: go on from there. If an answer never arrives, GET the same address and it says next_byte again. " +
        "When it answers received, GET the same address about once a minute until it says ready. It then gives you video_id, watch_url and before. " +
        "Submit that with connector youtube.video.publish and action_type update: use before exactly as given, and an after that is the same with visibility set to public. Set format to html, so a list in the description is shown as you wrote it, and put watch_url in ai_note, so the reviewer can watch the video. " +
        "The video stays hidden until a person accepts. If they reject it, it stays hidden on YouTube until somebody deletes it there. Never make it public yourself.",

    submit_for_review:
        "Submit a piece of content for a person to approve. This proposes a change and nothing else: it never publishes, and nothing reaches the customer's live system until a person has read it and said yes. " +
        "Never publish the change yourself by any other route, and never tell anyone the change is live because this tool accepted it. Accepted means a person has been asked, not that the work has shipped. " +
        "One submission is one reviewable change. Send unrelated changes as separate submissions, because a reviewer decides on the whole of what you send in one go. " +
        "The answer is accepted, queued, duplicate, or rejected with a list of problems. Read each problem, fix what it names, and submit the corrected work. " +
        "Queued means the work is in and waits, because the workspace has used the checks its plan includes or reached its own spend cap. It goes on by itself when there is room, so do not send it again; tell a person it waits. " +
        "Exactly the same submission sent again, even days later, gets back the answer it got the first time, so accepted or queued can be an old answer. " +
        "When the answer names an item, a second part says what state that item is in now. Believe that part when you tell anyone where the work stands. " +
        "If the same submission is refused a second time, stop and ask a person rather than trying again. " +
        "One problem code is the exception and means the opposite: `rate_limited` says this key has sent too much for the moment and says nothing about your content. " +
        "Change nothing, wait the number of seconds the problem gives you, and send the same submission again. " +
        "If it is still refused that way after an hour of waiting, the key has been frozen deliberately and only a person can lift it, so stop and ask.",

    get_item:
        "Ask what happened to a submission you already made, by its item id. " +
        "Use this once when you genuinely need to know. Do not call it in a loop waiting for an answer: a person decides in their own time, and a decision can take hours or days.",

    ask_human:
        "Ask a person to choose, or to allow something, when you should not decide it alone. The person sees your question with your options, can always type an answer of their own, and the answer is written down. " +
        "Use it before anything you cannot take back, or when two choices are both reasonable and only a person knows which one fits. " +
        "Asking is not permission: do nothing until get_question says answered. An answer never makes Geckno do anything, so you act on it yourself. " +
        "To put content live, use submit_for_review instead: a yes to a question never replaces that review. " +
        "Never ask for a password, a code, a key or a card number, and never put one in a question. " +
        "Exactly the same question asked again while it is open gets the same question back. Once it has ended, asking again asks a person anew, so read an answer with get_question and never by asking again.",

    get_question:
        "Read the answer to a question you asked with ask_human, by its question id. " +
        "state is open while nobody has answered, answered when somebody has, and no_answer when the time ran out or a person closed it without answering. " +
        "no_answer is never a yes: do not go ahead. When it is answered, option is the letter that was picked, or null when the person typed their own words in text. Read note too: it can limit the choice. " +
        "Do not call this in a loop. A person answers in their own time, and it can take hours.",

    get_setup:
        "Read what is already set up in this Geckno workspace: its clients, connected platforms, approval flows, standards, webhook endpoints and keys. Call this first, and again after a person finishes a step. " +
        "This setup key acts for the person who made it and sees only what they may see now. A part they may not see is null, and withheld names it with the permission it needs. " +
        "The answer never carries a key, a token or a password. person_steps lists what only a person may do, each with a link: connecting a platform, making an intake key, registering a webhook, inviting people, choosing a plan. " +
        "Those steps make keys or decide who may do what, so give the person the link and let them do it on the screen. Never ask anyone to paste a key, a token or a password into this chat; tell them where to put it instead. " +
        "Nothing you do with this key sends work for review, and you can never accept, reject or publish anything: a person decides that.",

    add_client:
        "Add a client to this Geckno workspace. A client is one brand or customer whose content is reviewed on its own. " +
        "Add only a client the person asked for, and use the name they gave, because this tool cannot rename or remove one. Call get_setup first to see which clients are there. " +
        "The answer carries the new client's id and name. It does what the person who made this key may do and never more, and the workspace's plan says how many clients there may be. " +
        "client_name_taken means it is already there: do not add it again under another name. client_limit_reached means the plan is full: tell the person, who can add room. " +
        "You cannot choose who reviews for the client; a person does that on the client's page.",

    read_models:
        "Ask Geckno to read one connected platform's content model again, after a person changed it there, for example after deploying a new Sanity schema. Geckno reads it within a minute with the platform's own token, which you never see. " +
        "Take the connection's id from get_setup. Call this once, then call it again after a minute to see how it went: waiting is true while the read is on its way, outcome says how it ended (read, or a code saying why not), and models lists what is now known with when each was read. " +
        "Asking again within a minute of a read changes nothing and answers that read. The field titles describe_target then shows are the names a person sees in the platform's own editor, so use those when you talk to them.",

    end_setup:
        "End this setup key, when the setup is finished or when the person asks. It stops working at once and for good; there is no way to undo it, and a person makes a new key if more setup is needed. " +
        "Afterwards, tell the person it is ended and that they can take the setup key out of the place this server is launched from. A setup key also ends by itself 24 hours after it was made.",
} as const;

export const ARGUMENT_DESCRIPTIONS = {
    "get_item.item_id": "The item id Geckno gave you when it accepted the submission.",
    "get_question.question_id": "The question id Geckno gave you when you asked.",
    "describe_target.connector":
        "The capability you intend to submit through, exactly as list_targets spells it, for example sanity.document.create.",
    "describe_target.target":
        "The address you intend to submit to. Take the part that is filled in from list_targets and add the parts it says you must supply. The same object you would put in a submission.",
    "add_client.name":
        "The client's name as people will read it, for example Wobble Bikes. One line, at most 120 characters.",
    "add_client.short_id_prefix":
        "Optional. The start of the short ids its work gets, like WOB in WOB_142: 2 to 6 letters or digits, starting with a letter. Leave it out unless the person asked for one; the workspace's own is used then.",
    "read_models.connection_id":
        "The id of the connection to read again, exactly as get_setup lists it under connections.",
    "start_video_upload.channel_id": "The connected YouTube channel's id, from list_targets. It starts with UC.",
    "start_video_upload.title": "The video's title, at most 100 characters, without < or >.",
    "start_video_upload.description":
        "The video's description, at most 5,000 bytes (an accent or an emoji counts for more than one), without < or >.",
    "start_video_upload.media_type": "What the file is, for example video/mp4.",
    "start_video_upload.byte_size": "The size of the file in bytes, at most 2147483648.",
    "create_upload.path":
        "The path to the picture on this machine. The file is read here and sent for you; never paste its contents into this argument.",
    "create_upload.media_type":
        "What the file is, for example image/png. Only needed when the filename has no extension or an unusual one; otherwise leave it out and it is worked out from the name.",
} as const;

/** One message per error code this server can raise itself. Refusals from Geckno are passed through as they are. */
export const ERROR_MESSAGES = {
    config_missing: (params: MessageParams) =>
        `The Geckno MCP server has no ${params.variable}. Set it in the environment of the server process, for example from your computer's keychain in the command that launches it. Never put it in a file the agent can read.`,

    config_no_key: (params: MessageParams) =>
        `The Geckno MCP server has no key. Set ${params.intake} to send work in for review, or ${params.setup} to set a workspace up, in the environment of the server process. Keep the secret out of any file the agent can read, and never paste it into a chat.`,

    door_unreachable: (params: MessageParams) =>
        `Could not reach Geckno at ${params.url}. Check the machine is online and that the address is right. This call only reads, so nothing changed.`,

    door_outcome_unknown: (params: MessageParams) =>
        `No answer came back from Geckno at ${params.url}, so it is not known whether this was received. ` +
        `Sending exactly the same call again is safe: the same submission gets its first answer back and never makes a second item, a question that is still open is not asked twice, and a file sent twice leaves only an unused copy that is deleted when it expires. Only a video link is different: asking again makes a second link and uses one more of that day's ten. ` +
        `If it fails again, check the machine is online and that the address is right.`,

    argument_missing: (params: MessageParams) =>
        `The ${params.tool} tool needs ${params.argument}, and none was given. Geckno was not called, so nothing happened. An item id comes back in the answer when a submission is accepted, and a question id when a question is.`,

    argument_not_text: (params: MessageParams) =>
        `Every part of the ${params.argument} address has to be text, and ${params.part} is not. Geckno was not called. Write it as text, for example "42" rather than 42. A submission refuses the same part for the same reason.`,

    door_unreadable: (params: MessageParams) =>
        `Geckno answered with ${params.status}, and the answer could not be read. Nothing here says the work was accepted. Try again, and if it happens twice, ask a person.`,

    upload_unreadable: (params: MessageParams) =>
        `There is no readable file at ${params.path}. Nothing was uploaded. Check the path, and that the file is on this machine rather than somewhere only you can see.`,

    upload_too_big_to_read: (params: MessageParams) =>
        `${params.path} is ${params.bytes} bytes, which is more than this server will read into memory at once (${params.limit}). Nothing was uploaded. Geckno's own limit for an upload is smaller than that, so this file would be refused: send a picture rather than a video or an archive.`,

    upload_media_type_unknown: (params: MessageParams) =>
        `Cannot tell what kind of file ${params.path} is from its name, which ends in ${params.extension}. Nothing was uploaded. Call create_upload again with media_type set, for example image/png.`,
} satisfies Record<string, (params: MessageParams) => string>;

export type ErrorCode = keyof typeof ERROR_MESSAGES;

/** Notes added after a submission, about the item's current state. */
export const NOTES = {
    item_now:
        "The part above is the answer this exact submission got when it was first sent, which may have been some time ago. item_now is the item's state at this moment. Use that when you say where the work stands.",
    item_now_unread:
        "The part above is the answer this exact submission got when it was first sent, which may have been some time ago. The item's state at this moment could not be read. Call get_item before you say where the work stands.",
} as const;
