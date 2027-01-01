<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/logo-dark.png" />
  <source media="(prefers-color-scheme: light)" srcset="docs/readme/logo.png" />
  <img src="docs/readme/logo.png" alt="AIUO" width="108" />
</picture>

# AIUO

### The mobile companion for PI-Desktop and standalone AI models

**Control AI agents across your paired computers over encrypted RACP, and chat directly with your own model services — on iOS and Android.**

Local-first · Noise E2E Encrypted · Liquid Glass · iOS / Android

<br />

[![Release](https://img.shields.io/github/v/release/AIUO-Net/aiuo-app?label=release)](https://github.com/AIUO-Net/aiuo-app/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/AIUO-Net/aiuo-app/total?label=downloads)](https://github.com/AIUO-Net/aiuo-app/releases)
[![Stars](https://img.shields.io/github/stars/AIUO-Net/aiuo-app?style=flat&label=stars)](https://github.com/AIUO-Net/aiuo-app/stargazers)
[![CI](https://github.com/AIUO-Net/aiuo-app/actions/workflows/ci.yml/badge.svg)](https://github.com/AIUO-Net/aiuo-app/actions/workflows/ci.yml)
[![Platform](https://img.shields.io/badge/platform-iOS%20%7C%20Android-17181A)](https://github.com/AIUO-Net/aiuo-app/releases/latest)
[![Reddit](https://img.shields.io/badge/Reddit-r%2FAIUO-FF4500?logo=reddit&logoColor=white)](https://www.reddit.com/r/AIUO/)

<br />

**[Download](https://github.com/AIUO-Net/aiuo-app/releases/latest)** ·
[PI-Desktop](https://github.com/vastsa/PI-Desktop) ·
[Release Guide](docs/RELEASE.md) ·
[简体中文](README.zh-CN.md)

<br />

<img src="docs/readme/hero_en.webp" alt="AIUO Mobile App" width="94%" />

<br />

**Your computers stay yours · Your keys stay on-device · Your work follows you anywhere**

</div>

---

## Why AIUO?

Desktop agents do their heaviest work when you are away from your desk.

AIUO brings your entire agent workspace into your pocket — without giving up security, clarity, or control:

> **One calm mobile app to supervise every computer running PI-Desktop or `aiuo-host`, plus direct chat with any model service you bring.**

<table>
<tr>

<td width="25%" valign="top">

### Multi-Computer Control

Pair laptops, desktops, mini PCs, and headless `aiuo-host` servers.

All projects and sessions merge into one searchable feed.

</td>

<td width="25%" valign="top">

### Decide Anywhere

Approve shell commands, inspect line-by-line diffs, answer agent questions, and confirm plans in one tap.

</td>

<td width="25%" valign="top">

### Standalone Models

Chat directly from your phone with OpenAI, Anthropic, Gemini, DeepSeek, or local LAN gateways — no computer required.

</td>

<td width="25%" valign="top">

### Liquid Glass Craft

Native iOS 26 Liquid Glass floating controls, tablet split-view layout, and orange reserved strictly for items waiting on you.

</td>

</tr>
</table>

<div align="center">

**Not a web wrapper. Not tied to one cloud vendor.**

### A native mobile command center for your agents and models.

</div>

---

## One app, two seamless worlds

<div align="center">

<img src="docs/readme/architecture_en.webp" alt="AIUO Dual-Mode Architecture" width="94%" />

</div>

<br />

AIUO works both as a **remote control surface** for your computers and as a **standalone AI client** on your phone:

| Capability | Paired Computers (`PI-Desktop` / `aiuo-host`) | This Phone (Standalone) |
| --- | --- | --- |
| **Transport** | RACP over **Noise protocol** (E2E encrypted) | Direct **HTTPS** (or private LAN HTTP) |
| **Conversations** | Browse projects, temporary sessions, pin, archive, rename, batch manage | Stored locally in on-device SQLite |
| **Agent Interaction** | Send & queue prompts, stop runs, inspect collapsible tool traces & scratch images | Streaming Markdown, code & LaTeX math |
| **Approvals** | Tool approvals with diffs, multi-choice questions, plan approvals, expert confirmations | — |
| **Model Control** | View & switch remote models and reasoning levels inside new or active sessions | 11+ built-in presets + custom OpenAI / Anthropic endpoints |
| **Credentials** | Device tokens in Keychain / Keystore + strict host public-key pinning | API keys stored in Keychain / Keystore only |

---

## See AIUO in action

<table>
<tr>

<td width="50%">

<img src="docs/readme/waiting_en.webp" alt="Multi-computer feed and Waiting for you signal" />

<p align="center"><sub>Unified multi-computer feed — orange appears only when an agent waits for you</sub></p>

</td>

<td width="50%">

<img src="docs/readme/decision_en.webp" alt="In-place tool diff approval and questions" />

<p align="center"><sub>Review line-by-line diffs, risk badges, questions, and plans before execution</sub></p>

</td>

</tr>

<tr>

<td width="50%">

<img src="docs/readme/composer_en.webp" alt="Collapsible Liquid Glass composer and reasoning slider" />

<p align="center"><sub>Collapsible Liquid Glass composer with remote/local model picker & reasoning slider</sub></p>

</td>

<td width="50%">

<img src="docs/readme/providers_en.webp" alt="Standalone model providers and appearance settings" />

<p align="center"><sub>11+ built-in model presets, custom gateways, and System / Light / Dark themes</sub></p>

</td>

</tr>
</table>

---

## Rich transcripts built for real engineering work

Conversations in AIUO are aligned closely with [PI-Desktop](https://github.com/vastsa/PI-Desktop) so nothing is lost when you switch from desk to phone:

* **Rich Markdown & Code** — headings, tables, lists, blockquotes, and syntax-styled code blocks with one-tap copy
* **LaTeX Math Rendering** — inline and display math powered by `mathjax-full` + native SVG
* **Chunked Scratch Images** — inspect images generated in remote session scratch directories via chunked `blob/read` streaming with full-screen zoom viewer
* **Collapsible Tool Traces** — read commands, stdout/stderr, file edits, diffs, file matches, and step counts without drowning the transcript
* **Remote Model & Reasoning Control** — pick models configured on your computer and slide reasoning levels (`omit · off · minimal · low · medium · high · xhigh · max`) right from the focus-expanded composer
* **Session Organization** — search across all online computers, place temporary sessions at the top of project lists, pin, rename, archive, restore, or batch-manage sessions

---

## Pair in seconds

<table>
<tr>

<td width="25%" valign="top">

### 01

**Enable LAN WebUI**

In PI-Desktop: **Settings › System › LAN WebUI › Add device › Phone app**

</td>

<td width="25%" valign="top">

### 02

**Scan or Paste**

Point AIUO's camera at the QR code, or paste the pairing code from `aiuo-host pair`

</td>

<td width="25%" valign="top">

### 03

**Verify & Name**

Confirm the Noise handshake and label your Laptop, Desktop, Mini PC, or Server

</td>

<td width="25%" valign="top">

### 04

**Continue Anywhere**

Monitor agents, approve diffs, switch models, and send follow-ups on the go

</td>

</tr>
</table>

### Headless servers with `aiuo-host`

Running a Linux server, devbox, or homelab without a desktop UI? Start `aiuo-host` directly:

```bash
aiuo-host --host <address>
aiuo-host pair
```

Paste the pairing code into AIUO to connect over the same Noise-encrypted RACP channel.

### Granular access levels

Each paired phone receives a clear permission level controlled on the host computer:

```text
View only  →  Operate  →  Operate and approve  →  Control everything
```

Every privileged tool call, file edit, or plan change still respects the host's permission layer — and approval panels wait 450 ms before arming buttons so a panel appearing under your thumb never triggers an accidental tap.

---

## Swap models freely on your phone

Use AIUO on its own whenever you want a fast, private mobile chat client without touching any computer.

**Built-in presets:**

**OpenAI · Anthropic · Google Gemini · DeepSeek · Alibaba Bailian · Moonshot · Zhipu · SiliconFlow · Volcengine · OpenRouter · xAI**

Plus **Custom Services** for any **OpenAI-compatible** or **Anthropic** endpoint — including self-hosted gateways, Ollama, and LM Studio on your local network.

* Fetch model lists directly from the provider, or add any model ID manually
* Switch models mid-conversation or pick a default per session
* All conversations stay on-device in SQLite

---

## Security & local-first

AIUO has no mandatory account and no cloud relay between your phone and your computers.

| Data & Channel | Default behavior |
| --- | --- |
| Phone ↔ Computer link | **RACP over Noise** (end-to-end encrypted; strict host public-key verification; no plaintext fallback) |
| Device tokens & API keys | **iOS Keychain / Android Keystore** (never exported or synced to a third-party server) |
| Standalone phone chats | **Local SQLite** on device (`expo-sqlite`) |
| Public model endpoints | **HTTPS strictly enforced** (plain HTTP permitted on private networks only) |
| AIUO cloud account / relay | **None** |

If a device at a paired computer's address cannot prove its cryptographic identity, AIUO refuses to connect and alerts you immediately.

---

## Craft & interface principles

AIUO is engineered around a few deliberate visual and interaction rules:

* **Floating Glass Over Content** — Content owns the entire page while controls float above it. `src/ui/Glass.tsx` renders native **Liquid Glass** on iOS 26+ through `expo-glass-effect`, and a crisp raised surface everywhere else.
* **Signal-Only Color** — Neutral charcoal ink on light/dark plates (`#FFFFFF` / `#0D0D0E`). **Orange** (`#C2410C` / `#FF8A50`) is reserved solely for items waiting for your action; **Red** is strictly for failure and removal.
* **Adaptive Layouts** — At `900 × 600 pt` and wider (iPad / tablets), the conversation list stays open beside the active conversation. Under `480 pt` of height (landscape phones), controls collapse cleanly so typing stays comfortable above the keyboard.
* **Anchored Inverted Transcript** — `Transcript.tsx` anchors the list to the end while you follow live output, and locks onto your reading position when you scroll up.
* **Collapsible Composer** — At rest, the composer stays a single clean glass pill; focusing smoothly unfolds the model & reasoning bar below the input.

---

## Download

<div align="center">

### [Download Latest Release →](https://github.com/AIUO-Net/aiuo-app/releases/latest)

**Android (Signed APK) · iOS (TestFlight / Build from Source)**

</div>

| Platform | Distribution | Details |
| --- | --- | --- |
| **Android** | Signed `.apk` | Attached automatically to every [GitHub Release](https://github.com/AIUO-Net/aiuo-app/releases) |
| **iOS** | TestFlight / App Store Connect | Uploaded automatically by the Release CI pipeline; or build locally with Xcode |

---

## For Developers

### Project Layout

| Path | Responsibility |
| --- | --- |
| `src/machines` | Paired computers: RACP Noise links, conversations, approvals, media streaming, pairing |
| `src/models` | Standalone phone model services, presets, streaming protocols, local SQLite chat store |
| `src/app` | Screens & routes (Expo Router) |
| `src/ui`, `src/theme`, `src/i18n` | Components, design tokens, English & Simplified Chinese copy |
| `vendor/racp` | PI-Desktop's RACP client bundle, synced via `pnpm sync:racp` |

`src/machines` and `src/models` have zero React Native runtime dependencies (except `registry.ts` and `chat-db.ts`), allowing fast pure-Node unit and host-integration testing.

### Run from source

<details>
<summary><strong>Development Setup & Commands</strong></summary>

<br />

#### Requirements

* Node.js `>=22.19`
* `pnpm`
* Xcode `26.3+` (for iOS)
* JDK `17+` & Android SDK `37` (for Android)

#### Install & Run

```bash
git clone https://github.com/AIUO-Net/aiuo-app.git
cd aiuo-app

pnpm install
pnpm ios        # or: pnpm android
```

#### Validate & Sync

```bash
pnpm typecheck  # TypeScript check
pnpm test       # Vitest unit test suite
pnpm test:host  # Integration tests against two real aiuo-hosts from a sibling PI-Desktop checkout
pnpm sync:racp  # Re-sync vendor/racp from PI-Desktop
```

#### Build Patches

`patches/expo-modules-jsi` allows Expo 58 to compile with Swift 6.2 (Xcode 26.3). Remove it once all build machines use Xcode 26.4+.

</details>

### Documentation

[Release & Signing Guide](docs/RELEASE.md) ·
[Privacy Policy](docs/PRIVACY.md) ·
[Terms of Use](docs/TERMS.md) ·
[Support](docs/SUPPORT.md) ·
[PI-Desktop](https://github.com/vastsa/PI-Desktop) ·
[PI-Desktop Documentation](https://pi-docs.aiuo.net/)

---

## Contributing

Issues, pull requests, translations, and bug reports are welcome:

**[Report an Issue](https://github.com/AIUO-Net/aiuo-app/issues/new)** ·
[Open Issues](https://github.com/AIUO-Net/aiuo-app/issues) ·
[r/AIUO Community](https://www.reddit.com/r/AIUO/)
