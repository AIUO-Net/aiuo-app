# iOS App Store 上架资料包 & 审核备忘录

用于提交 **AIUO**（Bundle ID: `net.aiuo.app`，App ID: `6854958688`）至 App Store Connect。

---

## 一、必填链接（App Store Connect 直接复制）

> ⚠️ 提交审核前请务必先将当前改动 push 到 GitHub `main` 分支，确保下面链接均可直接访问（返回 HTTP 200）。

| 字段 | 填写内容 |
| --- | --- |
| **隐私政策 URL（Privacy Policy URL）** | `https://github.com/AIUO-Net/aiuo-app/blob/main/docs/PRIVACY.md` |
| **技术支持 URL（Support URL）** | `https://github.com/AIUO-Net/aiuo-app/blob/main/docs/SUPPORT.md` |
| **营销 URL（Marketing URL，可选）** | `https://docs.aiuo.net/` |
| **使用条款（Terms of Use，如填自定义）** | `https://github.com/AIUO-Net/aiuo-app/blob/main/docs/TERMS.md`（或保留 Apple 标准 EULA） |

---

## 二、App 隐私（营养标签 / App Privacy Questionnaire）

在 App Store Connect → **App 隐私（App Privacy）** 中按如下勾选：

1. **隐私政策 URL**：填入 `https://github.com/AIUO-Net/aiuo-app/blob/main/docs/PRIVACY.md`
2. **你或你的第三方合作伙伴是否会从此 App 收集数据？**
   - 选 **「否，我们不会从此 App 收集数据」（No, we do not collect data from this app）**。
   - **依据核对**：
     - 无自有账号登录、无云端同步、无广告 SDK、无统计分析/崩溃上报 SDK（`NSPrivacyTracking = false`）。
     - API Key、MCP Token、配对凭据仅保存在本机 Keychain；聊天记录与工作区仅存在本机 SQLite。
     - 用户主动配置第三方模型 API 后，请求由设备直连用户指定的服务商接口（BYOK 模式），不经由 AIUO 服务器。
     - `https://models.dev/api.json` 仅为匿名 GET 静态元数据目录，不附带用户或设备标识。

---

## 三、出口合规（Export Compliance）

- `app.json` 已设置 `ITSAppUsesNonExemptEncryption: false`。
- 说明：AIUO 为开源软件（`https://github.com/AIUO-Net/aiuo-app`），模型请求使用标准 HTTPS/TLS，与用户自有电脑的局域网配对通信使用开源 Noise 协议仅用于身份认证与私有端到端加密。
- 如 App Store Connect 弹出确认，按开源/标准加密豁免项如实确认即可。

---

## 四、年龄分级 & 分类建议

- **主分类**：开发者工具（Developer Tools）
- **副分类**：效率（Productivity）
- **年龄分级**：由于支持自由 AI 对话及 `WebFetch` 无限制访问用户指定网页，建议按问卷如实勾选「无限制网页访问 / 聊天功能」，通常分级为 **12+** 或 **17+**（按 App Store Connect 问卷自动计算结果为准）。
- **销售范围提醒（中国大陆区）**：含大模型对话功能的 App 在中国大陆区经常触发生成式 AI / 算法备案审核；如暂未取得备案号，首次上架建议先取消勾选中国大陆区。

---

## 五、商店文案（中英文可直接粘贴）

### English (U.S.)

- **Name**: `AIUO`
- **Subtitle** *(≤30 chars)*: `AI Agents & Own-Key Models`
- **Promotional Text** *(≤170 chars)*:
  `Supervise AI agents across your paired computers over encrypted RACP, or chat directly with OpenAI, Anthropic, Gemini, DeepSeek, and custom model APIs using your own keys.`
- **Keywords** *(≤100 chars)*:
  `ai,agent,llm,openai,claude,gemini,deepseek,mcp,developer,coding,local,byok,chat,terminal`
- **Description**:
  ```text
  AIUO is a local-first mobile command center for supervising AI agents on your computers and chatting directly with your own AI model services—without cloud lock-in or accounts.

  TWO MODES IN ONE APP
  • Paired Computers (PI-Desktop / pi-host): Pair your laptops, desktops, or servers over your local or private network with end-to-end encrypted RACP (Noise protocol). Browse projects and sessions in one unified feed, inspect line-by-line diffs, approve tool calls and plans, answer agent questions, and monitor background tasks from anywhere.
  • Standalone Models (Bring Your Own Key): Connect directly from your iPhone or iPad to OpenAI, Anthropic, Google Gemini, DeepSeek, OpenRouter, xAI, and any OpenAI- or Anthropic-compatible endpoint. Supports streaming Markdown, syntax-highlighted code blocks, LaTeX math, MCP servers, Skills (SKILL.md), and on-device workspace tools.

  LOCAL-FIRST & PRIVATE BY DESIGN
  • No AIUO account required, no ads, and no tracking.
  • API keys, MCP tokens, and device pairing credentials are stored exclusively in the iOS Keychain.
  • Conversations and sandbox workspace files stay on your device in local SQLite storage, with one-tap Markdown/JSON export and cleanup tools.
  • Full support for iPhone and iPad split-view, Light/Dark themes, and instant English / Simplified Chinese switching.
  ```

### 简体中文（zh-Hans）

- **名称**：`AIUO`
- **副标题** *（≤30 字）*：`远程 AI 代理与自带密钥对话`
- **宣传文本** *（≤170 字）*：
  `通过端到端加密 RACP 随时管理电脑上的 PI-Desktop 智能体与代码审批，或在手机上自带 API Key 直连 OpenAI、Claude、Gemini、DeepSeek 及自定义模型服务。`
- **关键词** *（≤100 字符）*：
  `AI,智能体,大模型,Agent,Claude,OpenAI,DeepSeek,MCP,开发者,编程,本地优先,密钥`
- **描述**：
  ```text
  AIUO 是一款本地优先的移动端 AI 指挥中心：既可远程管理你电脑上运行的 PI-Desktop / pi-host 智能体，也可在手机或 iPad 上使用你自己的 API Key 直连各大模型服务，无需注册 AIUO 账号。

  一套应用，两种工作模式
  • 远程管理电脑智能体（PI-Desktop / pi-host）：通过局域网或私有网络以 Noise 端到端加密协议配对你的电脑，在一个统一列表中查看所有项目与会话，随时查看代码 Diff、批准工具调用与执行计划、回复代理提问，并实时掌握后台任务进度。
  • 本机直连模型服务（自带 API Key）：无需电脑即可直连 OpenAI、Anthropic、Google Gemini、DeepSeek、阿里云百炼、Moonshot、智谱、硅基流动、火山方舟、OpenRouter、xAI 及任意兼容接口。支持流式 Markdown、代码高亮、LaTeX 公式、MCP 工具、SKILL.md 技能与本地工作区文件。

  本地优先，隐私可控
  • 无需登录 AIUO 账号，无广告，无追踪统计。
  • 所有 API Key、MCP 令牌与配对凭据仅保存在 iOS 系统钥匙串中。
  • 对话记录与工作区文件完全保存在设备本地 SQLite，支持随时导出 Markdown/JSON 备份与清理缓存。
  • 原生适配 iPhone 与 iPad 分栏视图，支持深浅色主题及应用内中英文即时切换。
  ```

---

## 六、App Review Notes（审核备注，替换 `<...>` 后粘贴）

```text
AIUO is a local-first Bring-Your-Own-Key (BYOK) AI client and companion app for PI-Desktop (an open-source desktop coding agent at https://github.com/vastsa/PI-Desktop).

No account sign-in is required. You can test the full standalone AI chat, workspace file tools, and settings directly on iPhone or iPad using the temporary test API key below:

1. On the start screen, tap "Only use models on this phone".
2. Select "<PROVIDER_NAME e.g. OpenRouter / OpenAI / DeepSeek>".
3. Enter this temporary review API key (budget-capped for App Review):
   <TEST_API_KEY>
4. Tap "Get models", select any model (e.g., <MODEL_ID>), and tap "Save".
5. Tap the compose button to start a conversation, ask a question, or test workspace file creation and approval.

Desktop Companion Mode:
- "Scan the code" pairs with a user's own computer running PI-Desktop on the local network (Camera permission is only used to scan the pairing QR code; Local Network permission connects to the paired computer).
- A short demo video of desktop pairing, remote diff approval, and task monitoring is available at: <DEMO_VIDEO_URL>

Privacy & Platform Notes:
- All API keys are stored solely in the iOS Keychain and sent directly from the device to the user's chosen third-party model endpoint (disclosed in-app on the provider setup screen and in our Privacy Policy).
- On iOS, local agent file access is strictly limited to the app sandbox and folders explicitly selected by the user via the system Files picker (UIDocumentPickerViewController). Dynamic JS execution is disabled on iOS.
```

---

## 七、提交前最后检查清单

- [ ] 提交并推送全部代码与 `docs/PRIVACY.md`、`docs/TERMS.md`、`docs/SUPPORT.md` 到 GitHub `main`
- [ ] 在浏览器验证隐私政策 URL 与技术支持 URL 均可匿名公开访问（HTTP 200）
- [ ] 升级 `app.json` 与 `package.json` 版本号（如 `0.3.1`），运行 GitHub Actions `Release`（`platform=ios`, `upload_testflight=true`）
- [ ] 在 iPhone 与 iPad 上实测：首次引导页、添加模型页（含隐私披露与跳转）、设置页语言切换、授权外部文件夹、备份导出分享弹窗
- [ ] 在 App Store Connect 上传 **iPhone 6.9"** 与 **iPad 13"** 截图
- [ ] 替换上面 Review Notes 中的 `<TEST_API_KEY>`、`<PROVIDER_NAME>`、`<MODEL_ID>` 与 `<DEMO_VIDEO_URL>`
