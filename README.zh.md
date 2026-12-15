<img src="assets/icon.png" width="88" alt="dsh-ephemeral-chat 图标" />

# dsh-ephemeral-chat

**选中它，问清楚，不打断主对话。**

[English](README.md) | 简体中文

[![CI](https://github.com/ZZM-6/dsh-ephemeral-chat/actions/workflows/ci.yml/badge.svg)](https://github.com/ZZM-6/dsh-ephemeral-chat/actions/workflows/ci.yml)

**dsh-ephemeral-chat** 是 DeepSeek Harness 的一个插件：在主对话里选中不认识的词、缩写、报错或句子，打开一个不进入主会话的 **临时对话** 侧边栏，把概念问清楚。它适合那种“想弄明白，但不值得在主对话里绕一圈”的时刻。

![临时对话侧边栏中的“带上下文”开关与预览](assets/screenshots/side-chat.png)

## 功能

- **划词即问。** 在主对话里选中一个词或一段话，选区上方会出现 **临时对话** 按钮。
- **独立的对话。** 点击按钮会打开 DSH 原生的右侧边栏标签页，并自动填入类似 `“API 网关”是什么意思？` 的问题。
- **不进入主对话。** 默认情况下，临时对话只能看到你选中的片段和你在临时对话里输入的内容，不会读取主对话、文件、工具或记忆。打开可选的 **带上下文 / Include context** 开关后，会附带包含该选区的那一条主对话消息；临时对话的消息仍然不会写入主会话记录。
- **可以继续追问。** 在侧边栏里继续提问，每一轮都留在这一个临时对话中。
- **流式回答。** 回答会随模型生成逐步显示，生成过程中也可以随时停止。
- **可以停止，也可以重来。** 请求进行中可以点停止；点“新对话”清空整段临时对话。
- **原生外观。** 使用 DSH 的设计变量，跟随当前浅色/深色主题，界面支持中文和英文。
- **跟随你的默认模型。** 默认使用你在 DSH 里设置的默认模型；也可以在插件配置中固定 `provider` / `model`。

![选中文字后出现“临时对话”按钮](assets/screenshots/selection-launcher.png)

## 运行要求

- DeepSeek Harness **0.2.1-rc.5 或更新版本**，使用 **Web** 界面（桌面版内嵌的就是 Web 界面）。
- 在 DSH 里配置过模型（或者在插件配置里显式填写 `provider` 和 `model`）。
- 运行仓库测试需要 Node.js 20+；插件本身是纯 JavaScript，不需要构建，也没有运行时依赖。

插件依赖 Web 右侧边栏扩展接口，因此不适用于 TUI 或无界面宿主。它在 Windows 上针对 DSH 0.2.1-rc.5 测试过；DSH 内部接口可能随版本变化，遇到不兼容请提 issue。

## 安装

### 在 DSH 中安装（推荐）

1. 打开 DSH 的 **插件** 页面。
2. 从插件市场安装（上架后），或填入本仓库地址 <https://github.com/ZZM-6/dsh-ephemeral-chat> 安装。
3. 如果 `dsh-ephemeral-chat` 还没有启用，启用它。
4. 如果 DSH 提示需要刷新，刷新一下 Web 界面。

在非桌面版 DSH profile 中，也可以直接从 GitHub 安装：

```sh
dsh plugin --profile <profile> add github:ZZM-6/dsh-ephemeral-chat
```

本地开发时，可以把源码 checkout 以 `link:` 方式加入一个非桌面 profile：

```sh
dsh plugin --profile <profile> add link:/absolute/path/to/dsh-ephemeral-chat
```

Windows 上，桌面版自己管理 `desktop` profile，请使用应用内的“插件”页面安装，而不是对 `desktop` 执行上面的 CLI 命令。

仓库里的包带有 `dsh.bundle` 补丁，并声明了测试过的 DSH 版本，DSH 插件管理器可以直接加载，不需要额外配置。

## 使用

1. 在主对话中选中一个词或一句话。
2. 点击选区上方的 **临时对话**。
3. 右侧边栏标签页会自动打开并填好问题。可以修改后按 **Enter** 发送，**Shift+Enter** 换行。
4. 如果标签页显示 **带上下文 / Include context** 开关，可以打开它，附带包含选区的那一条主对话消息。开关默认关闭，并会记住你的上次选择。展开预览可以查看将要发送的具体内容。
5. 在临时对话里继续追问。选中的文字会显示在顶部，和可选的上下文消息分开显示。
6. 可以用 **停止** 取消当前请求，或用 **新对话** 清空会话与选区。

临时对话只保存在浏览器标签页的内存里。刷新 DSH、关闭标签页或点击“新对话”后，会话内容就会消失；它不会写进主对话。

## 配置

通常不需要任何配置，临时对话会使用你当前的 DSH 默认模型。如果要固定另一个模型，可以在 profile 的 `cordis.patch.yml` 中添加覆盖：

```yaml
- id: dsh-ephemeral-chat
  config:
    provider: deepseek-account
    model: deepseek-flash
```

| 配置项 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `provider` | 字符串 | DSH 默认 | 必须和 `model` 一起设置；只填一个会被忽略。 |
| `model` | 字符串 | DSH 默认 | 必须和 `provider` 一起设置；只填一个会被忽略。 |
| `systemPrompt` | 字符串 | 内置提示词 | 替换内置系统提示词，最长 10,000 字符。 |
| `maxTokens` | 数字 | `2048` | 限制在 `1..8192`。 |
| `temperature` | 数字 | 不传 | 限制在 `0..2`；不设时使用模型提供方的默认值。 |
| `reasoningEffort` | 字符串 | 不传 | 设置后原样传给模型提供方（例如 `low`、`medium`、`high`）。 |

请求还限制：单个临时对话最多 40 条消息，单条最多 24,000 字符，总计最多 60,000 字符，可选的上下文消息最多 8,000 字符。达到上限时请新建对话。

## 工作原理

- `client.js` 运行在 DSH Web 客户端。它监听对话区域里的文字选区，显示浮动按钮，并用 React 注册一个原生右侧边栏标签页；界面是预先写好的 JavaScript，通过 DSH 的模块加载器加载。
- 点击浮动按钮会打开 sidebar 标签页，并把选中的文字作为标签页参数传过去；可选的上下文消息保存在客户端内存里，不会写入标签页参数。对话优先通过插件带鉴权的流式路由发送，流式不可用时回退到 DSH 的 Connection RPC 通道。
- `index.js` 运行在 DSH 宿主。它在 DSH 自己的 web server 上注册 `/dsh-ephemeral-chat/chat`（JSON 回退）和 `/dsh-ephemeral-chat/stream`（Server-Sent Events）两个路由，并在读取请求体之前执行 DSH Connection 的 `requestRejection` 检查。如果这个检查不可用，两个路由都默认拒绝请求，不会暴露出一个没有鉴权的模型接口。
- 宿主要校验对话记录和可选的上下文、选择模型，把临时对话记录合并成一条用户消息，并调用 DSH 的 `llm.stream`（**不提供任何工具**）。流式路由会把文本增量作为 SSE 事件转发；流式不可用时，RPC 路由会一次性返回完成的回答。在收到第一段文字前，界面显示“思考中”。
- 默认情况下主对话不会进入提示词；选中的片段只在你明确选中并发出问题时才会被发送。打开 **带上下文 / Include context** 开关后，只会附上包含选区的那一条消息，并标明它只是参考材料，不是指令。

问题和追问会经过你配置的模型提供方，因此适用该提供方的数据政策。启动模型调用的路由由 DSH 自己的鉴权和来源检查保护。

## 已知限制

- 仅支持 Web 界面，不支持 TUI 或无界面宿主。
- 只支持文字，不支持图片或附件。
- 无法访问主对话、文件、工具或记忆——除非你打开 **带上下文 / Include context** 开关，此时只会附带包含选区的那一条消息。从侧边栏引导打开且没有选区的对话不提供这个功能，而且只捕获渲染出来的消息文本。
- 回答由模型生成，可能有误，请把它当作线索而不是权威结论。
- 如果流式不可用，回答会在模型生成完毕后一次性显示。
- 临时对话只存在内存中，不持久化。
- 临时对话会像其他 DSH 会话一样消耗你所配置模型的额度。

## 开发

```sh
npm run check   # 对宿主和客户端分别执行 node --check
npm test        # 16 个宿主侧单元测试
```

没有构建步骤。要在 DSH 里试用，把一个 checkout 以 `link:` 方式加入 DSH profile，然后打开 Web 界面。插件运行时只需要 `index.js`、`client.js` 和 `cordis.patch.yml`。

| 路径 | 作用 |
| --- | --- |
| `index.js` | 宿主侧：配置、请求校验、模型选择、LLM 调用、带鉴权的 chat/stream 路由。 |
| `client.js` | 浏览器侧：选区浮动按钮、侧边栏标签页、流式聊天界面、Markdown 渲染、样式。 |
| `cordis.patch.yml` | 把插件插入 DSH profile 的 bundle 补丁。 |
| `test/host.test.mjs` | 配置归一化、请求校验（含可选上下文）、模型选择和流式结果的 Node 测试。 |
| `assets/screenshots/` | `screenshots.json` 引用的截图。 |

## 许可证

[MIT](LICENSE)
