<img src="assets/icon.png" width="88" alt="dsh-ephemeral-chat icon" />

# dsh-ephemeral-chat

**Select it, ask about it, keep your main thread clean.**

English | [简体中文](README.zh.md)

[![CI](https://github.com/ZZM-6/dsh-ephemeral-chat/actions/workflows/ci.yml/badge.svg)](https://github.com/ZZM-6/dsh-ephemeral-chat/actions/workflows/ci.yml)

**dsh-ephemeral-chat** is a plugin for DeepSeek Harness that opens a small **Quick Chat / 临时对话** side chat about text selected in a conversation. It is for the moment when a term, acronym, error message, or sentence is unfamiliar but not worth a detour in the main thread.

![The Quick Chat side chat with the Include context switch and preview](assets/screenshots/side-chat.png)

## What it does

- **Select text → ask.** Select a word or passage in the main conversation; a small **Quick Chat / 临时对话** button appears above the selection.
- **A separate thread.** Clicking the button opens a native DSH right-sidebar tab and prefills a question such as `What does "API gateway" mean?` / `“API 网关”是什么意思？`.
- **Not part of the main conversation.** By default, the side chat sees only the selected excerpt and what you type into it—not the main conversation, its files, its tools, or its memory. An optional **Include context / 带上下文** switch can attach the single message that contained the selection; the side chat's messages are still never written into the main session.
- **Follow-up questions.** Keep asking in the sidebar; every turn stays in that one temporary conversation.
- **Streaming replies.** Answers appear as the model generates them. You can stop a stream mid-reply.
- **Stop or start over.** Cancel a request with the stop button, or clear the thread with **New chat**.
- **Native look.** Uses DSH design tokens, follows the active light/dark theme, and supports English and Simplified Chinese UI.
- **Your DSH default model.** By default it uses the same model you selected as your DSH default. You can pin a different `provider` / `model` in plugin config.

![Selecting text shows the Quick Chat launcher](assets/screenshots/selection-launcher.png)

## Requirements

- DeepSeek Harness **0.2.1-rc.5 or newer**, running the **Web** UI (the Desktop app embeds it).
- A model configured in DSH (or an explicit `provider` + `model` in this plugin's config).
- Node.js 20+ to run the repository's tests; the plugin itself is plain JavaScript and has no build step or runtime dependencies.

The plugin relies on the Web right-sidebar extension API, so it is not available in TUI or headless hosts. It was tested against DSH 0.2.1-rc.5 on Windows; host internals can change between DSH versions.

## Installation

### From DSH (recommended)

1. Open **Plugins** in DSH.
2. Install this plugin from the plugin market (when listed), or from <https://github.com/ZZM-6/dsh-ephemeral-chat>.
3. Enable `dsh-ephemeral-chat` if it is not already enabled.
4. Reload the Web GUI if DSH asks you to.

From a non-Desktop DSH profile, you can install the GitHub repository directly:

```sh
dsh plugin --profile <profile> add github:ZZM-6/dsh-ephemeral-chat
```

To install from a local checkout during development:

```sh
dsh plugin --profile <profile> add link:/absolute/path/to/dsh-ephemeral-chat
```

On Windows, Desktop manages its `desktop` profile itself; use the Plugins page in the app rather than a CLI profile command. The CLI is useful for other DSH profiles.

The repository package contains a `dsh.bundle` patch and declares the DSH version it was tested with, so DSH's plugin manager can load it without extra setup.

## Usage

1. In the main conversation, select a term or a sentence.
2. Click **Quick Chat** (or **临时对话**) above the selection.
3. The right-sidebar tab opens with a prefilled question. Edit it if you like, then press **Enter** to send. Use **Shift+Enter** for a newline.
4. If the tab shows an **Include context / 带上下文** switch, turn it on to attach the single main-conversation message that contained the selection. It is off by default and remembers your last choice. Open the preview to see exactly what will be sent.
5. Ask follow-ups in the side chat. The selected text is shown at the top, separate from any optional message context.
6. Use **Stop** to cancel a request, or **New chat** to clear the conversation and selection.

The side-chat history lives only in the browser tab's memory. Reloading DSH, closing the tab, or clicking **New chat** clears it. Nothing is written to the main conversation.

## Configuration

No configuration is required: the side chat uses your current DSH default model. To pin a different model, add an override to your profile's `cordis.patch.yml`:

```yaml
- id: dsh-ephemeral-chat
  config:
    provider: deepseek-account
    model: deepseek-flash
```

| Key | Type | Default | Notes |
| --- | --- | --- | --- |
| `provider` | string | DSH default | Must be set together with `model`; a lone provider is ignored. |
| `model` | string | DSH default | Must be set together with `provider`; a lone model is ignored. |
| `systemPrompt` | string | built-in | Replaces the built-in system prompt; truncated at 10,000 characters. |
| `maxTokens` | number | `2048` | Clamped to `1..8192`. |
| `temperature` | number | omitted | Clamped to `0..2`. Leave unset to use the provider default. |
| `reasoningEffort` | string | omitted | Passed through to the provider when set (for example `low`, `medium`, `high`). |

The request also enforces these limits: at most 40 messages per thread, 24,000 characters per message, 60,000 characters in total, and 8,000 characters in the optional message context. Start a new chat when you reach a limit.

## How it works

- `client.js` runs in the DSH Web client. It watches text selections inside the conversation viewport, renders the launcher, and registers a native right-sidebar tab with a React UI. The UI is prebuilt JavaScript loaded through DSH's module loader.
- Clicking the launcher opens the sidebar tab and passes the selected text to it as tab parameters. The optional message context is kept in the client's memory instead of the tab parameters. The chat prefers the plugin's authenticated stream route and falls back to DSH's Connection RPC carrier when streaming is unavailable.
- `index.js` runs on the DSH host. It registers `/dsh-ephemeral-chat/chat` (JSON fallback) and `/dsh-ephemeral-chat/stream` (Server-Sent Events) on DSH's web server and applies DSH Connection's `requestRejection` check before reading the body. If that check is unavailable, both routes fail closed—there is no unauthenticated model endpoint.
- The host validates the transcript and optional context, chooses the model, flattens the side-chat transcript into one user turn, and calls DSH's `llm.stream` with **no tools**. On the stream route it forwards text deltas as SSE events; if streaming is unavailable, the RPC route returns the finished answer at once. The UI shows a thinking indicator until the first text arrives.
- The original conversation is not included by default. The selected excerpt is sent only because the user explicitly selected it and asked about it. When the user turns on **Include context / 带上下文**, only the message containing the selection is attached, labeled as reference material and not instructions.

Because the question and follow-ups go through your configured model provider, they are subject to that provider's data policy. DSH's own authentication and origin checks protect the route that starts the model call.

## Limitations

- Web UI only; no TUI or headless support.
- Text only; no image or file attachments.
- No access to the main conversation, files, tools, or memory—except for the single message containing the selection when you turn on **Include context / 带上下文**. It is not available for chats opened from the sidebar guide with no selection, and only the rendered message text is captured.
- Answers are model-generated and may be wrong; use them as a starting point, not an authoritative source.
- If streaming is unavailable, the answer appears only after the model finishes.
- Side-chat history is in-memory only.
- The side chat consumes your configured model quota like any other DSH conversation.

## Development

```sh
npm run check   # node --check on both halves
npm test        # 16 host-side unit tests
```

There is no build step. To try it in DSH, link a checkout into a DSH profile and open the Web GUI. The plugin only needs `index.js`, `client.js`, and `cordis.patch.yml` at runtime.

| Path | Purpose |
| --- | --- |
| `index.js` | Host half: config, payload validation, model selection, LLM call, authenticated chat/stream routes. |
| `client.js` | Browser half: selection launcher, sidebar tab, streaming chat UI, markdown rendering, styling. |
| `cordis.patch.yml` | Bundle patch that inserts the plugin into a DSH profile. |
| `test/host.test.mjs` | Node tests for config normalization, request validation including optional context, model selection, and stream results. |
| `assets/screenshots/` | Screenshots referenced by `screenshots.json`. |

## License

[MIT](LICENSE)
