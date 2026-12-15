# Changelog

## 0.2.0 — 2026-12-15

- Responses now stream into the side chat as the model generates them, using an authenticated SSE route with the existing Connection RPC route as a fallback.
- Added an optional **带上下文 / Include context** switch, off by default and remembered between chats. When enabled, it attaches the single main-conversation message that contained the selection (up to 8,000 characters) as reference material.
- Captured context stays in the browser tab's memory and is never added to the right-sidebar tab parameters.
- Added host tests for the optional context and for streamed text deltas (16 tests total).
- The side chat still never writes into the main session; the main conversation is not included unless the switch is on.

## 0.1.0 — 2026-12-15

Initial public release.

- Selecting text in a DeepSeek Harness conversation now shows a small **Quick Chat / 临时对话** launcher.
- The launcher opens a native right-sidebar tab, separate from the main conversation.
- The sidebar prefills a question about the selection and supports follow-up messages.
- The side chat cannot read the main conversation, its files, tools, or memory; it only sees what is sent to it.
- Uses the active DSH default model, with optional per-plugin `provider` / `model` overrides.
- Supports canceling a request, starting a new chat, light/dark DSH themes, and English/Chinese UI.
- Host route is protected by DSH's own Connection authentication check and fails closed without it.
- No build step, no runtime dependencies.
