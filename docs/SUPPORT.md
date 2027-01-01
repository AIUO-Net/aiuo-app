# AIUO Support / 技术支持与帮助

- **Application / 应用名称**：AIUO (`net.aiuo.app`)
- **Documentation / 使用文档**：https://docs.aiuo.net/
- **Issue Tracker / 问题反馈**：https://github.com/AIUO-Net/aiuo-app/issues
- **Community / 社区讨论**：https://www.reddit.com/r/AIUO/
- **Privacy Policy / 隐私政策**：[PRIVACY.md](./PRIVACY.md) · **Terms of Use / 使用条款**：[TERMS.md](./TERMS.md)

---

## English

### Quick Start
1. **Use Standalone AI Models on Phone (No Computer Needed)**
   - Open AIUO → tap **Only use models on this phone** (or **Settings → Model services → Add a model service**).
   - Pick a provider preset (OpenAI, Anthropic, Google Gemini, DeepSeek, OpenRouter, etc.) or **Custom**.
   - Paste your API key → tap **Get models** → select one or more models → tap **Save**.
2. **Pair with PI-Desktop on Your Computer**
   - On your computer in PI-Desktop, open **Settings → System → LAN WebUI → Add device → Phone app**.
   - On your phone, tap **Scan the code** (or paste the pairing code) while both devices are on the same local/private network.

### Common Troubleshooting
- **Cannot connect to paired computer**
  - Verify both devices are on the same Wi-Fi / LAN (or private VPN such as Tailscale).
  - On iOS, open **System Settings → Privacy & Security → Local Network** and make sure **AIUO** is enabled.
  - Check that LAN WebUI is running in PI-Desktop and that your computer firewall allows local connections.
- **API key rejected or network error**
  - Double-check the API key, Base URL, and protocol (`OpenAI compatible` vs `Anthropic`).
  - Public endpoints require `https://` to protect your API key in transit.
- **Switch language**
  - Open **Settings → Language** to switch between **System**, **简体中文**, and **English** immediately.
- **Export or delete local data**
  - Open **Settings → Storage & backup** to export Markdown/JSON backups, prune tool caches, or clear workspace files.

### Report a Bug or Request Help
Please open an issue at https://github.com/AIUO-Net/aiuo-app/issues with:
- App version (shown at the bottom of **Settings**)
- Device model & OS version (iOS / iPadOS / Android)
- Steps to reproduce (please **never** include your API keys or pairing codes)

---

## 简体中文

### 快速上手
1. **仅在手机上直连模型（无需电脑）**
   - 打开 AIUO → 点击 **只在手机上使用模型**（或 **设置 → 模型服务 → 添加模型服务**）。
   - 选择内置服务商（OpenAI、Anthropic、Google Gemini、DeepSeek、阿里云百炼、OpenRouter 等）或 **自定义**。
   - 填入你的 API Key → 点击 **获取模型列表** → 勾选模型 → 点击 **保存**。
2. **配对电脑上的 PI-Desktop**
   - 在电脑的 PI-Desktop 中打开：**设置 › 系统 › 局域网 WebUI › 添加设备 › 手机 App**。
   - 确保手机与电脑在同一局域网或私有网络下，在手机上点击 **扫描二维码**（或粘贴配对码）即可完成配对。

### 常见问题排查
- **连不上已配对的电脑**
  - 确认电脑与手机连接在同一 Wi-Fi / 局域网（或同一私有网络如 Tailscale）。
  - 在 iOS 的 **系统设置 → 隐私与安全性 → 本地网络** 中确认已允许 **AIUO** 访问本地网络。
  - 确认电脑端 PI-Desktop 处于运行状态且系统防火墙未拦截局域网连接。
- **模型接口报错或 API Key 无效**
  - 检查 API Key、接口地址（Base URL）以及接口协议类型（`OpenAI 兼容` / `Anthropic`）是否正确。
  - 公网地址必须使用 `https://`，以防密钥明文传输。
- **切换界面语言**
  - 前往 **设置 → 语言**，可随时在 **跟随系统** / **简体中文** / **English** 之间即时切换。
- **导出或删除本地数据**
  - 前往 **设置 → 存储与备份**，支持导出完整备份（JSON）、裁剪工具缓存或清空沙盒工作区。

### 提交问题与联系支持
如遇到 Bug 或需要协助，请前往 https://github.com/AIUO-Net/aiuo-app/issues 提交 Issue，并附上：
- 应用版本号（见 **设置** 页面最底部）
- 设备型号与系统版本（iOS / iPadOS / Android）
- 复现步骤（**请勿**在 Issue 中粘贴你的 API Key 或配对码）
