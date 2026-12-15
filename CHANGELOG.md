# Changelog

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
