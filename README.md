# Geckno MCP server

[Geckno](https://geckno.com) is approval software for content changes made by AI. An AI agent proposes a change, a person sees exactly what would change, and only an accepted change goes live.

This MCP server connects an AI agent to Geckno. It runs on your own machine, signs each request with your key and passes Geckno's answer back to the agent.

You need a Geckno account, an API key and Node 20.11 or later. The documentation is at [docs.geckno.com](https://docs.geckno.com).

## Quick start

Add the server to your MCP client. This example reads the secret from the macOS keychain at launch, so the configuration itself holds no secret:

```json
{
    "mcpServers": {
        "geckno": {
            "command": "sh",
            "args": ["-c", "GECKNO_KEY_SECRET=$(security find-generic-password -s geckno -w) npx -y @geckno/mcp"],
            "env": { "GECKNO_KEY_ID": "your-key-id" }
        }
    }
}
```

## Configuration

The server reads these environment variables and nothing else:

| Variable                  | Required              | Description                                         |
| ------------------------- | --------------------- | --------------------------------------------------- |
| `GECKNO_KEY_ID`           | to send work in       | The id of your intake key.                          |
| `GECKNO_KEY_SECRET`       | to send work in       | The secret of your intake key.                      |
| `GECKNO_SETUP_KEY_ID`     | to set a workspace up | The id of your setup key.                           |
| `GECKNO_SETUP_KEY_SECRET` | to set a workspace up | The secret of your setup key.                       |
| `GECKNO_API_URL`          | no                    | The API address. Default: `https://api.geckno.com`. |

At least one complete key is required. Both kinds may be set at the same time.

## Tools

With an intake key:

| Tool                 | Description                                                                                              |
| -------------------- | -------------------------------------------------------------------------------------------------------- |
| `get_standards`      | Lists the editorial rules the work must meet.                                                            |
| `list_targets`       | Lists the destinations the agent may write to.                                                           |
| `describe_target`    | Describes what a submission to one destination must contain.                                             |
| `create_upload`      | Uploads a picture, an Office file or a PDF preview from disk.                                            |
| `start_video_upload` | Returns a link to send one video to a connected YouTube channel, where it stays unlisted until approved. |
| `submit_for_review`  | Submits a change for review.                                                                             |
| `get_item`           | Reads the status of a submission.                                                                        |
| `ask_human`          | Asks a person a question with a few options.                                                             |
| `get_question`       | Reads the answer to a question.                                                                          |

With a setup key, which you create in Geckno under Settings and which expires after 24 hours:

| Tool          | Description                                                             |
| ------------- | ----------------------------------------------------------------------- |
| `get_setup`   | Reads what is set up, with a link for each step only a person can take. |
| `add_client`  | Adds a client to the workspace.                                         |
| `read_models` | Asks Geckno to read the fields of a connected platform again.           |
| `end_setup`   | Ends the setup key.                                                     |

## How it behaves

- **Submitting never publishes.** A change goes live only after it is approved in Geckno.
- **Retries are safe.** The server derives an idempotency key from the submission, so the same submission never creates a second item.
- **Refusals are passed on unchanged,** with a code and a message that say what to fix.
- **File contents stay out of the model.** `create_upload` takes a path and sends the file itself.

## Keeping your key safe

The server never gives the secret to the model: no tool takes or returns it, and it is redacted when the configuration is printed.

- Store the secret in a keychain or secret manager and pass it only to the process that starts the server.
- Do not put it in a file inside your project, in your shell profile or in a chat.
- An agent that can run commands under your account may be able to read what your account can read, including your keychain. If the agent must not be able to reach the secret, send work in through the Geckno webhook from a separate system instead.

## Development

Building and testing need Node 22.18 or later.

```bash
npm ci
npm run typecheck
npm test
npm run build
```

## Licence

[MIT](LICENSE)
