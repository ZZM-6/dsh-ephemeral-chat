# Publishing dsh-ephemeral-chat

This file is a maintainer checklist, not part of the runtime plugin.

## 1. Push to GitHub

The target repository is <https://github.com/ZZM-6/dsh-ephemeral-chat>. Create it as a public repository, then push this project's `main` branch:

```sh
git remote add origin https://github.com/ZZM-6/dsh-ephemeral-chat.git
git push -u origin main
```

The repository metadata (`repository`, `homepage`, `bugs`) and README badges already use this URL. Set the GitHub topic **`dsh-plugin`** on the repository (the plugin catalog requires it). A GitHub Release with a tag such as `v0.2.0` is recommended but not required for a bundle that is installable from source.

## 2. Optional: publish to npm

Publishing to npm is optional and does not affect eligibility for the DSH plugin catalog. It lets DSH's plugin page install this package by name and lets storefronts show npm download counts.

If you publish, make sure `package.json`'s `repository` field points to this repository. The package has no dependencies and no build step, so `npm publish` is enough. Version `0.2.0` adds streaming replies and optional message context.

## 3. Submit to the DSH plugin catalog (marketplace)

The catalog behind the DSH plugin market is **`awesome-dsh-plugin/awesome-dsh-plugin`**. Its READMEs are generated from `data/plugins/*.yml`, so submit a pull request that adds **one** YAML file and do not edit any README by hand.

File name:

```text
data/plugins/ZZM-6__dsh-ephemeral-chat.yml
```

Entry:

```yaml
url: https://github.com/ZZM-6/dsh-ephemeral-chat
name: ZZM-6/dsh-ephemeral-chat
category: ui
icon: https://raw.githubusercontent.com/ZZM-6/dsh-ephemeral-chat/main/assets/icon.png
description:
  en: Opens a temporary side chat about text selected in a DeepSeek Harness conversation, with streaming replies and optional message context.
  zh: 在 DeepSeek Harness 对话中划选文字，打开不进入主对话的临时对话，支持流式回答和可选的上下文消息。
```

Rules that apply to this submission:

- Keep the YAML free of comments; CI parses it directly.
- `url` and `name` must match the repository.
- `description.en` is required, single-line, factual, and ends with a period. `description.zh` should end with `。`.
- Do not add marketing claims or superlatives.
- The repository must be at least one day old at review time, contain real working code, declare `dsh.bundle`, and have the `dsh-plugin` topic.
- A pull request may add at most three plugin entries; submit only this one.
- `screenshots.json` at the repository root points to `assets/screenshots/selection-launcher.png` and `assets/screenshots/side-chat.png`. Keep both files in the repository so storefronts can display them.
- `assets/icon.png` is the optional icon, referenced by the GitHub-hosted raw URL above. Keep the image path stable if you rename the default branch.
- Prebuilt tarballs are optional when the plugin is installable from its source. This plugin is, so no release asset is needed.

After opening the pull request, wait for the catalog's automatic checks and a maintainer review. The repository must satisfy the one-day age rule, so if the repository was created today, open the pull request the next day.

## 4. Release checklist

- [ ] `npm run check` passes.
- [ ] `npm test` reports 16 passing tests.
- [ ] The plugin is enabled in a DSH Web profile and the screenshots match the current UI.
- [ ] `.dsh-test/`, `.pnpm-store/`, and credentials are not committed.
- [ ] The repository is public, has the `dsh-plugin` topic, and uses the `main` branch.
- [ ] The test profile and browser test server used during development are cleaned up.
