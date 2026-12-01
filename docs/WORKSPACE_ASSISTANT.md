# QQ-33 · Workspace assistant

This opt-in panel supports Write, Outline, Storyboard, Story Bible and Overview. In Write it occupies the existing context pane on a wide screen. When that space is unavailable it opens in a dismissible dialog. The dialog follows the visible viewport and keeps the question field outside its scrolling content.

## What a writer shares

Each Send includes the workspace name, the question and up to four explicitly selected sources. Begin with no sources. The picker can include a saved project description, scene plan and beats, plot point, outline note or Bible summary. Sources show the exact text to be shared, capped at 2,400 characters each. A changed saved source requires a new preview. Title searches return up to 40 matches and disclose titles only to the signed-in writer.

In Write, **Include manuscript text** unlocks a saved excerpt or the current editor selection. Send reads the selected passage directly from the editor and labels it as potentially unsaved. The assistant never flushes autosave or reads local recovery journals. Numbered citations open the corresponding supplied snapshots in place. The writer can compare an assistant suggestion with the exact version that informed it.

The current workspace keeps up to 12 exchanges in tab memory. Closing the panel keeps the conversation and composer. **New chat** clears both and aborts an active reply. Leaving that workspace or writing document, changing accounts or projects, or reloading clears the chat. A retry replaces the failed turn and uses its original source selection. Writers can quote an earlier reply into the next question and edit or remove the quote before sending.

## Server boundary

All assistant routes require the normal authenticated session and check project ownership inside PostgreSQL's existing read-only, repeatable-read transaction. Record and plot-parent membership are checked there. Saved content is read again and compared with the preview fingerprint. Strict request schemas admit only source reads and questions. The provider receives plain source data through a fixed HTTPS endpoint. There is no command dispatcher, browsing or story-write capability. The client renders output as text. Only citation numbers that correspond to supplied snapshots open cards.

## Provider and usage

The server adapter streams the OpenAI Responses API using the pinned `gpt-5.4-mini-2026-03-17` model, `store: false`, no tools and up to 800 output tokens. A question is capped at 1,500 characters and the visible reply at 6,000 characters. Requests time out after 60 seconds. Leaving the project or stopping a reply aborts the upstream fetch. QQ sends no story content until a writer presses Send.

### Personal OpenAI connection

From any project workspace, open **Assistant → Setup → Your OpenAI key**. **Open the API key guide** opens the three-page guide in a separate tab. The writer enters a key in the masked **Personal API key** field, checks **I agree to use my OpenAI API billing.**, then selects **Test connection**. OpenAI bills the writer’s API project for this test and for subsequent questions. ChatGPT subscriptions have separate billing. Writing, saving and recovery work with the assistant disconnected. [Tester guide](../client/public/help/openai-api-key-guide.pdf)

Use a dedicated OpenAI project with API billing and access to `gpt-5.4-mini-2026-03-17`. Create a project key with **Restricted** permissions. Set **Responses** (`/v1/responses`) to **Write** (`api.responses.write`) and leave every other endpoint at **None**. The connection test and chat both call this single endpoint. QQ pins its model and does not list models or use files, tools, assistants or administration APIs. [OpenAI project key permissions](https://help.openai.com/en/articles/9186755-managing-projects-in-the-api-platform) · [OpenAI permission names](https://developers.openai.com/api/docs/guides/terraform/service-accounts)

The test sends only “Reply with OK.”, caps output at 16 tokens and times out after 20 seconds. QQ clears the input at submission. Once the test succeeds, the server holds the key in process memory for that QQ account and login session for up to eight hours. Tabs and projects in the same login share that connection. A separate sign-in requires its own connection. Disconnect, sign-out, replacing the signed-in account, expiry and server restart remove access. Disconnect also cancels active requests. Provider work already submitted may incur charges. QQ stores no personal key in its database, usage ledger, browser storage, response bodies or application logs.

To rotate a key, disconnect in QQ, revoke the old project key in the OpenAI dashboard, then connect its replacement. Revocation at OpenAI also invalidates copies used by other sessions or applications.

### Deployment settings

The installation uses one billing mode at a time. Choose `personal` for the tester pilot. In that mode every paid request requires a verified personal connection. A missing, rejected, disconnected or expired personal key leaves generation unavailable, even if a managed key exists in the environment. The default `managed` mode preserves the existing operator-funded configuration.

| Setting | Purpose |
| --- | --- |
| `QQ_ASSISTANT_BILLING_MODE` | `personal` for individual writer keys or `managed` for the operator-funded provider |
| `QQ_ASSISTANT_OPENAI_KEY` | Private server setting used only for managed mode. Omit it in personal mode. |
| `QQ_ASSISTANT_USAGE_DB` | Absolute SQLite filename on the private persistent disk, for example `/var/data/assistant/usage.sqlite`. Create the private parent directory outside upload and web roots. |
| `QQ_ASSISTANT_DAILY_CALLS` | Total allowed provider attempts per UTC day, including connection tests |
| `QQ_ASSISTANT_ACCOUNT_DAILY_CALLS` | Allowed attempts per QQ account per UTC day, including connection tests |

Both modes require the ledger and both positive integer limits (maximum 10,000 each). Restart the service after changing settings. To disable generation in either mode, unset a required limit and restart. Use the existing HTTPS service and keep request-body/header capture disabled on the credential route and upstream transport, including proxy and APM logs.

The ledger reserves each attempt before provider dispatch. Failed or cancelled attempts and retries count. Each account can start up to four attempts per minute and run one at a time. Reservations survive restarts. An abandoned concurrency lease expires after 90 seconds. The ledger stores only an account ID, time, reservation ID and active flag. New reservations prune rows older than the previous UTC day. This implementation assumes QQ’s existing single service instance and persistent disk. Multiple instances would need shared connection and allowance handling. There is no credential table, encryption secret, database migration or backup to rotate. A rollback can leave the usage ledger in place.

For a pilot with a limit of 20 attempts per UTC day across QQ and four per writer, set the two limits to `20` and `4`, respectively. A successful connection test uses one of the writer’s attempts. Actual API charges depend on token use. [OpenAI model and pricing](https://developers.openai.com/api/docs/models/gpt-5.4-mini)

## Review evidence

The personal connection builds on the integrated workspace assistant. Each feature PR carries check results for its candidate commit.

The browser fixture uses the fictional Lantern Coast project and visibly identifies its deterministic provider as **Test fixture**. The production entry point has no fixture mode. To preview locally with Node 24, build the app and run the showcase in an unused loopback port.

```sh
npm run build
NODE_ENV=test QQ_SHOWCASE_PORT=57993 QQ_DEMO_ASSISTANT=1 node --import tsx tests/showcase-server.ts
```

Use the showcase credentials in `docs/DEVELOPMENT_WORKFLOW.md`. The screenshots show the actual application. [Write](images/assistant/write-desktop.png) · [Outline](images/assistant/outline-desktop.png) · [Storyboard](images/assistant/storyboard-desktop.png) · [Story Bible](images/assistant/story-bible-desktop.png) · [Overview](images/assistant/overview-desktop.png) · [Phone](images/assistant/write-phone.png) · [Tablet](images/assistant/write-tablet.png)

- `tests/personal-assistant.test.ts` exercises authenticated connection changes, concurrency, expiry, stale sessions, fixed provider requests and the usage ledger with synthetic credentials.
- `tests/browser-personal-assistant.mjs` runs the setup, guide, billing consent, shared-browser account switch, disconnect and editor saves in Chromium and WebKit. The local showcase selects its synthetic personal provider with `QQ_DEMO_ASSISTANT=personal`.
- `tests/workspace-assistant.test.ts` exercises authorization, explicit manuscript consent, unsupported fields, stale revisions, untrusted source data, provider framing, interrupted streams, durable allowances and byte-for-byte story equality.
- `tests/postgres-assistant.ts` exercises the real storage reader on a fresh synthetic database, verifies PostgreSQL rejects an attempted write inside its read-only snapshot, and compares all 18 PostgreSQL tables before and after.
- `tests/browser-workspace-assistant.mjs` runs against Chromium and WebKit. It covers all workspaces, citation cards, retries, cancellation, account and project changes, rapid typing, the 820/390/320-pixel layouts, editor identity, focus, selection and geometry. History, Word Finder, duplication, guided Bible and existing recovery tests continue in CI.
- Physical iPad typing, software-keyboard positioning on hardware, live model quality and the QQ provider account remain unverified. Use a fictional question for the first provider smoke test after configuration.

PM coordinates PR review, merge and release. The local MCP feature and its reserved migration stay on their own branch.
