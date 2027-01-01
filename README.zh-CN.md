<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/logo-dark.png" />
  <source media="(prefers-color-scheme: light)" srcset="docs/readme/logo.png" />
  <img src="docs/readme/logo.png" alt="AIUO" width="108" />
</picture>

# AIUO

### PI-Desktop 移动端与独立 AI 模型客户端

**通过端到端加密的 RACP 远程掌控多台电脑上的 AI Agent，也可以直接在手机上调用你自己的模型服务。**

本地优先 · Noise 端到端加密 · Liquid Glass · iOS / Android

<br />

[![Release](https://img.shields.io/github/v/release/AIUO-Net/aiuo-app?label=release)](https://github.com/AIUO-Net/aiuo-app/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/AIUO-Net/aiuo-app/total?label=downloads)](https://github.com/AIUO-Net/aiuo-app/releases)
[![Stars](https://img.shields.io/github/stars/AIUO-Net/aiuo-app?style=flat&label=stars)](https://github.com/AIUO-Net/aiuo-app/stargazers)
[![CI](https://github.com/AIUO-Net/aiuo-app/actions/workflows/ci.yml/badge.svg)](https://github.com/AIUO-Net/aiuo-app/actions/workflows/ci.yml)
[![Platform](https://img.shields.io/badge/platform-iOS%20%7C%20Android-17181A)](https://github.com/AIUO-Net/aiuo-app/releases/latest)
[![Reddit](https://img.shields.io/badge/Reddit-r%2FAIUO-FF4500?logo=reddit&logoColor=white)](https://www.reddit.com/r/AIUO/)
[![QQ 群：点击加入开发者交流群](https://img.shields.io/badge/QQ-%E5%8A%A0%E5%85%A5%E5%BC%80%E5%8F%91%E8%80%85%E4%BA%A4%E6%B5%81%E7%BE%A4-12B7F5?logo=tencentqq&logoColor=white)](https://qm.qq.com/q/iWP8i0XxIc)

<br />

**[立即下载](https://github.com/AIUO-Net/aiuo-app/releases/latest)** ·
[PI-Desktop](https://github.com/vastsa/PI-Desktop) ·
[签名与发版指南](docs/RELEASE.md) ·
[English](README.md)

<br />

<img src="docs/readme/hero_zh.webp" alt="AIUO 移动端预览" width="94%" />

<br />

**你的电脑由你掌控 · 你的密钥留在本地 · 你的工作随身延续**

</div>

---

## 为什么是 AIUO？

桌面端 Agent 往往在你离开工位时仍在持续推进任务。

AIUO 把完整的 Agent 工作台装进口袋，同时不牺牲安全性、克制感与控制权：

> **一个安静、原生的移动端应用，统一管理多台运行 PI-Desktop 或 `aiuo-host` 的电脑，并支持直连你自己的模型服务。**

<table>
<tr>

<td width="25%" valign="top">

### 多机统一掌控

配对笔记本、台式机、迷你主机与无头 `aiuo-host` 服务器。

所有项目与会话汇聚为统一可搜索的会话流。

</td>

<td width="25%" valign="top">

### 随时审批决策

在手机上直接审批终端命令、逐行审阅代码 Diff、回答 Agent 提问、批准实施计划。

</td>

<td width="25%" valign="top">

### 独立直连模型

无需连接电脑，即可在手机上直连 OpenAI、Anthropic、Gemini、DeepSeek 或局域网网关。

</td>

<td width="25%" valign="top">

### 液态玻璃工艺

原生支持 iOS 26 Liquid Glass 悬浮控件、平板双栏分屏，以及仅用于提醒决策的橙色信号。

</td>

</tr>
</table>

<div align="center">

**它不是套壳网页，也不绑定任何一家云厂商。**

### 它是专为 Agent 与自由模型打造的原生移动指挥台。

</div>

---

## 一个应用，串联两种 AI 工作流

<div align="center">

<img src="docs/readme/architecture_zh.webp" alt="AIUO 双模协同架构" width="94%" />

</div>

<br />

AIUO 既是电脑端 Agent 的**随身控制台**，也是一台纯粹、隐私优先的**独立移动端模型客户端**：

| 能力 | 已配对电脑（`PI-Desktop` / `aiuo-host`） | 这台手机（独立模式） |
| --- | --- | --- |
| **通信协议** | **RACP over Noise** 端到端加密通道 | 直连 **HTTPS**（私有局域网支持 HTTP） |
| **会话管理** | 跨项目与临时会话浏览、搜索、置顶、归档、重命名、批量管理 | 本机 SQLite 离线持久化存储 |
| **对话与执行** | 发送与排队指令、随时中止、折叠工具执行轨迹、分片读取临时图片 | 流式 Markdown、代码块与 LaTeX 数学公式 |
| **交互审批** | 工具调用与 Diff 审查、单选/多选提问、计划审批、专家结果确认 | — |
| **模型与推理** | 新建或进行中的会话均可查看并切换远端模型与推理强度 | 内置 11+ 主流预设，支持自定义 OpenAI / Anthropic 接口 |
| **密钥安全** | 设备令牌存系统钥匙串 / Keystore，严格校验主机公钥 | API Key 仅存于本机钥匙串 / Keystore |

---

## 界面与核心体验

<table>
<tr>

<td width="50%">

<img src="docs/readme/waiting_zh.webp" alt="多机统一会话流与等你处理提示" />

<p align="center"><sub>多机统一会话流 —— 只有 Agent 等你拍板时才点亮橙色信号</sub></p>

</td>

<td width="50%">

<img src="docs/readme/decision_zh.webp" alt="逐行 Diff 审批与交互提问面板" />

<p align="center"><sub>逐行红绿 Diff、高风险标记、提问回答与计划审批一屏完成</sub></p>

</td>

</tr>

<tr>

<td width="50%">

<img src="docs/readme/composer_zh.webp" alt="可折叠液态玻璃输入框与推理滑块" />

<p align="center"><sub>可折叠液态玻璃输入框，聚焦展开远端/本机模型选择与推理强度滑块</sub></p>

</td>

<td width="50%">

<img src="docs/readme/providers_zh.webp" alt="模型服务预设与外观设置" />

<p align="center"><sub>内置 11+ 主流模型预设、自定义网关与跟随系统 / 浅色 / 深色外观</sub></p>

</td>

</tr>
</table>

---

## 为真实工程任务而设计的对话体验

AIUO 在对话渲染与交互细节上与 [PI-Desktop](https://github.com/vastsa/PI-Desktop) 保持对齐，从桌面切到手机毫无割裂感：

* **富文本 Markdown 与代码** — 完整支持标题、表格、列表、引用与代码块一键复制
* **LaTeX 数学公式** — 基于 `mathjax-full` 与原生 SVG 渲染行内与块级公式
* **临时目录图片流式预览** — 通过分片 `blob/read` 按需拉取远端会话临时目录中的图片，支持全屏缩放查看
* **结构化工具轨迹** — 折叠展示命令、标准输出/错误、文件改动、Diff 与匹配统计，不淹没对话正文
* **远端模型与推理深度控制** — 在新建或进行中的远端会话中随时切换模型，并滑动调节推理档位（`omit · off · minimal · low · medium · high · xhigh · max`）
* **高效的会话整理** — 跨多台在线电脑全局搜索、临时会话置顶展示、置顶 / 重命名 / 归档 / 恢复与批量管理

---

## 十秒完成配对

<table>
<tr>

<td width="25%" valign="top">

### 01

**开启局域网服务**

在 PI-Desktop 打开：**设置 › 系统 › 局域网 WebUI › 添加设备 › 手机 App**

</td>

<td width="25%" valign="top">

### 02

**扫码或粘贴**

用 AIUO 扫描电脑上的二维码，或粘贴 `aiuo-host pair` 输出的配对码

</td>

<td width="25%" valign="top">

### 03

**加密握手与命名**

完成 Noise 身份认证，为笔记本、台式机、迷你主机或服务器命名

</td>

<td width="25%" valign="top">

### 04

**随时随地继续**

查看运行进度、审批代码修改、切换模型并继续下达任务

</td>

</tr>
</table>

### 接入无头服务器（`aiuo-host`）

在没有桌面环境的 Linux 服务器、开发机或家庭实验室中，只需直接启动 `aiuo-host`：

```bash
aiuo-host --host <address>
aiuo-host pair
```

将输出的配对码粘贴进 AIUO，即可通过同一套 Noise 端到端加密通道安全连接。

### 四级细粒度权限

每台已配对手机的权限均可在宿主机随时调整：

```text
只看  →  操作  →  操作与审批  →  完全控制
```

所有高权限命令、文件编辑与计划变更始终经过宿主机权限层；审批面板弹出后会静默等待 450 ms 再激活按钮，避免面板突然出现导致误触通过。

---

## 在手机上自由切换模型

即使不连接任何电脑，AIUO 本身也是一台轻量、私密的独立模型客户端。

**内置服务商预设：**

**OpenAI · Anthropic · Google Gemini · DeepSeek · 阿里云百炼 · Moonshot · 智谱 · 硅基流动 · 火山方舟 · OpenRouter · xAI**

同时支持添加任意 **OpenAI 兼容** 或 **Anthropic** 协议的自定义服务，包括自建网关以及局域网内的 Ollama / LM Studio。

* 一键拉取服务商可用模型列表，也支持手动添加任意 Model ID
* 随时为当前会话切换模型，记忆常用默认模型
* 独立会话全部保存在手机本地 SQLite 中

---

## 安全与本地优先

AIUO 不强制注册账号，也不在手机与电脑之间经过第三方云端中转。

| 数据与链路 | 默认行为 |
| --- | --- |
| 手机 ↔ 电脑通信 | **RACP over Noise** 端到端加密；严格校验主机公钥，无明文降级 |
| 设备令牌与 API Key | **iOS 钥匙串 / Android Keystore** 本地安全保存，永不上传 |
| 手机独立会话 | 本机 **SQLite**（`expo-sqlite`）本地存储 |
| 公网模型服务地址 | **强制 HTTPS**（仅私有局域网允许明文 HTTP） |
| AIUO 云端账号 / 中转 | **无** |

当某个配对地址上的设备无法证明其加密身份时，AIUO 会直接拒绝连接并立即发出警示。

---

## 界面设计理念

AIUO 在视觉与交互工程上坚持几条克制而明确的原则：

* **内容为主，控件悬浮** — 内容铺满整个页面，交互控件以悬浮层承载。`src/ui/Glass.tsx` 在 iOS 26+ 上通过 `expo-glass-effect` 呈现原生 **Liquid Glass**，在其他系统上呈现克制的浮起表面。
* **色彩只做信号** — 极简黑白灰基底（`#FFFFFF` / `#0D0D0E`）。**橙色**（`#C2410C` / `#FF8A50`）只留给「等待你处理」的事项；**红色**仅用于错误与移除。
* **全尺寸自适应** — 在 `900 × 600 pt` 及以上（iPad / 平板）自动保持左侧会话列表常驻；在低于 `480 pt` 高度（手机横屏）时自动收紧输入区，确保键盘弹出后仍可顺畅输入。
* **锚定倒序对话流** — `Transcript.tsx` 在你位于底部时紧跟最新输出，向上翻阅历史时牢牢锁住阅读位置不被流式刷新带偏。
* **可折叠液态玻璃输入框** — 静置时保持单行极简胶囊，聚焦后平滑展开模型与推理控制栏。

---

## 获取应用

<div align="center">

### [下载最新版本 →](https://github.com/AIUO-Net/aiuo-app/releases/latest)

**Android（正式签名 APK）· iOS（TestFlight / 源码构建）**

</div>

| 平台 | 分发方式 | 说明 |
| --- | --- | --- |
| **Android** | 正式签名 `.apk` | 每次发布自动附带于 [GitHub Releases](https://github.com/AIUO-Net/aiuo-app/releases) |
| **iOS** | TestFlight / App Store Connect | 由 Release 流水线自动构建上传，也可使用 Xcode 本地编译运行 |

---

## 开发者

### 目录结构

| 路径 | 职责 |
| --- | --- |
| `src/machines` | 已配对电脑：RACP Noise 连接、会话同步、审批决策、图片分片流、配对 |
| `src/models` | 手机独立模型服务、服务商预设、流式协议与本地 SQLite 会话存储 |
| `src/app` | 页面路由（Expo Router） |
| `src/ui`, `src/theme`, `src/i18n` | UI 组件、设计 Token、中英文文案 |
| `vendor/racp` | 来自 PI-Desktop 的 RACP 客户端包，通过 `pnpm sync:racp` 同步 |

除 `registry.ts` 与 `chat-db.ts` 外，`src/machines` 与 `src/models` 不依赖 React Native 运行时，可直接在 Node 环境中高速运行单元测试与真实宿主机联调测试。

### 从源码运行

<details>
<summary><strong>开发环境与常用命令</strong></summary>

<br />

#### 环境要求

* Node.js `>=22.19`
* `pnpm`
* Xcode `26.3+`（构建 iOS）
* JDK `17+` 与 Android SDK `37`（构建 Android）

#### 安装并运行

```bash
git clone https://github.com/AIUO-Net/aiuo-app.git
cd aiuo-app

pnpm install
pnpm ios        # 或：pnpm android
```

#### 测试与同步

```bash
pnpm typecheck  # TypeScript 类型检查
pnpm test       # Vitest 单元测试
pnpm test:host  # 与同级 PI-Desktop 仓库中的真实 aiuo-host 进行联调测试
pnpm sync:racp  # 从 PI-Desktop 重新同步 vendor/racp
```

#### 构建补丁说明

`patches/expo-modules-jsi` 用于让 Expo 58 兼容 Swift 6.2（Xcode 26.3）；当所有构建环境升级至 Xcode 26.4+ 后即可移除。

</details>

### 相关文档

[正式签名与自动发版指南](docs/RELEASE.md) ·
[隐私政策](docs/PRIVACY.md) ·
[使用条款](docs/TERMS.md) ·
[技术支持与帮助](docs/SUPPORT.md) ·
[PI-Desktop 桌面端](https://github.com/vastsa/PI-Desktop) ·
[PI-Desktop 使用文档](https://pi-docs.aiuo.net/)

---

## 参与贡献

欢迎提交 Issue、Pull Request、文案改进与体验反馈：

**[提交 Issue](https://github.com/AIUO-Net/aiuo-app/issues/new)** ·
[查看 Issues](https://github.com/AIUO-Net/aiuo-app/issues) ·
[r/AIUO 社区](https://www.reddit.com/r/AIUO/)
