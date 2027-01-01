# 正式签名与自动发版配置指南（App Store & Google Play）

本仓库通过 [plugins/withReleaseSigning.js](../plugins/withReleaseSigning.js) 和 GitHub Actions 流水线 [.github/workflows/release.yml](../.github/workflows/release.yml) 实现原生签名与自动发版：

- **Android**：在 `ubuntu-latest` 上默认仅编译正式签名的 `.apk` 并发布到 GitHub Release（Google Play 的 `.aab` 编译与自动上传当前为 TODO 默认关闭，开启 `upload_google_play` 后自动启用）。
- **iOS**：在 `macos-26` 上导入正式证书与描述文件，用 Xcode Archive 导出 `.ipa`，并自动上传至 App Store Connect / TestFlight。
- **版本与构建号**：`APP_VERSION`（取自 Git Tag 如 `v0.1.0`，或手动输入）与 `APP_BUILD_NUMBER`（默认取自 `github.run_number`）会在 `expo prebuild` 阶段自动同步到 `ios.buildNumber`、`android.versionCode` 及 Xcode 工程。

> **当前状态（TODO）**：
> - [x] iOS 正式签名、App Store Connect（App ID `6854958688`）与 TestFlight 自动上传已就绪
> - [x] Android 正式签名（APK / AAB）与 GitHub Release 自动发布已就绪
> - [ ] **TODO**：Google Play Console 建应用、手动上传首个 `.aab`、配置 `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON` 并在 `.github/workflows/release.yml` 中开启 `UPLOAD_GOOGLE_PLAY="true"`

---

## 一、GitHub Secrets 清单

在 GitHub 仓库的 **Settings → Secrets and variables → Actions → Repository secrets** 中添加以下 Secrets：

### Android（Google Play）

| Secret 名称 | 说明 | 是否必填 |
|---|---|---|
| `ANDROID_KEYSTORE_BASE64` | 正式 Upload Keystore 文件的 Base64 编码 | 必填 |
| `ANDROID_KEYSTORE_PASSWORD` | Keystore 密码（`storePassword`） | 必填 |
| `ANDROID_KEY_ALIAS` | 密钥别名（例如 `aiuo`） | 必填 |
| `ANDROID_KEY_PASSWORD` | 密钥密码（`keyPassword`） | 必填 |
| `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON` | Google Play 开发者服务账号 JSON 全文 | 自动上传 Play 必填 |

### iOS（App Store / TestFlight）

| Secret 名称 | 说明 | 是否必填 |
|---|---|---|
| `APPLE_DISTRIBUTION_CERT_P12_BASE64` | **Apple Distribution** 证书导出的 `.p12` 文件 Base64 编码 | 必填 |
| `APPLE_DISTRIBUTION_CERT_PASSWORD` | 导出 `.p12` 时设置的密码 | 必填 |
| `APPLE_PROVISIONING_PROFILE_BASE64` | 对应 `net.aiuo.app` 的 **App Store Connect** 分发描述文件（`.mobileprovision`）Base64 编码 | 必填 |
| `APPLE_TEAM_ID` | Apple Developer 10 位 Team ID（不填也会自动从描述文件中读取） | 可选 |
| `ASC_API_KEY_P8_BASE64` | App Store Connect API Key（`.p8` 文件）的 Base64 编码 | 自动上传 TestFlight 必填 |
| `ASC_API_KEY_ID` | App Store Connect API Key ID（10 位字母数字） | 自动上传 TestFlight 必填 |
| `ASC_API_ISSUER_ID` | App Store Connect Issuer ID（UUID） | 自动上传 TestFlight 必填 |

---

## 二、准备签名材料步骤

### 1. 生成 Android 正式 Keystore

在本地执行一次（**请将生成的 `.keystore` 文件和密码离线加密备份，遗失将导致无法更新应用**）：

```sh
keytool -genkeypair -v -storetype PKCS12 \
  -keystore aiuo-release.keystore \
  -alias aiuo \
  -keyalg RSA -keysize 2048 -validity 10000
```

在 macOS 上生成 Base64（自动复制到剪贴板，填入 `ANDROID_KEYSTORE_BASE64`）：

```sh
base64 -i aiuo-release.keystore | tr -d '\n' | pbcopy
```

### 2. 配置 Google Play 服务账号（用于 CI 自动上传）

1. 在 Google Play Console 创建应用，包名与 [app.json](../app.json) 一致：`net.aiuo.app`，开启 **Play App Signing**。
2. **首次上架注意**：Google Play API 要求**第一个 `.aab` 必须手动上传一次**（可先通过 GitHub Actions 手动触发并关闭 `upload_stores`，下载 workflow artifact 中的 `.aab` 手动上传到 Play Console 的内部测试轨道），之后 CI 才能自动上传后续版本。
   - 若应用在 Play Console 仍处于未审核的 Draft 状态，手动触发发版时将 `play_status` 选为 `draft`。
3. 在 Google Cloud Console：
   - 启用 **Google Play Android Developer API**。
   - 创建一个 Service Account 并生成 JSON 密钥文件。
4. 回到 Google Play Console → **用户和权限** → 邀请该服务账号邮箱，为 `net.aiuo.app` 授予 **发布到测试轨道 / 管理正式版发布** 权限。
5. 将 JSON 文件全文填入 `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON`。

### 3. 准备 Apple Distribution 证书与描述文件

1. 登录 [Apple Developer](https://developer.apple.com/account/)：
   - **Identifiers**：注册 App ID `net.aiuo.app`。
   - **Certificates**：创建 **Apple Distribution** 证书，下载后双击导入本机「钥匙串访问」，展开证书同时选中证书和私钥 → 右键导出为 `.p12` 并设密码。
   - **Profiles**：创建 **App Store Connect** 类型的 Distribution Provisioning Profile，绑定 App ID `net.aiuo.app` 与刚创建的 Apple Distribution 证书，下载 `.mobileprovision`。
2. 在 macOS 上转 Base64：
   ```sh
   base64 -i distribution.p12 | tr -d '\n' | pbcopy
   base64 -i AIUO_AppStore.mobileprovision | tr -d '\n' | pbcopy
   ```

### 4. 创建 App Store Connect API Key（用于 CI 自动上传 TestFlight）

1. 登录 [App Store Connect](https://appstoreconnect.apple.com/)：
   - 在 **Apps** 中新建应用，Bundle ID 选择 `net.aiuo.app`。
   - 在 **用户和访问 → 集成 → App Store Connect API** 中创建一个密钥（权限选 **App 管理 / App Manager**），下载 `.p8` 文件（仅可下载一次），记下 **Key ID** 与页面顶部的 **Issuer ID**。
2. 转 Base64（填入 `ASC_API_KEY_P8_BASE64`）：
   ```sh
   base64 -i AuthKey_XXXXXXXXXX.p8 | tr -d '\n' | pbcopy
   ```

---

## 三、如何触发发版

### 方式 1：打版本 Tag 自动全量发版

```sh
# 1. 更新 app.json 中的 version（例如 0.1.0）并提交
git tag v0.1.0
git push origin v0.1.0
```

流水线会自动：
1. 执行 `pnpm typecheck` 与 `pnpm test`；
2. 编译正式签名的 Android `.apk`（Google Play `.aab` 构建与自动上传当前为 TODO 默认关闭）；
3. 编译正式签名的 iOS `.ipa`，并自动上传到 App Store Connect / TestFlight；
4. 自动创建 GitHub Release（仅附带已签名的 `.apk`）。

### 方式 2：GitHub Actions 页面手动触发

在仓库 **Actions → Release → Run workflow** 中可以按需选择：
- `platform`：`all` / `android` / `ios`（方便先单独验证某一端）；
- `upload_testflight`：是否上传 iOS `.ipa` 到 TestFlight（默认开启）；
- `upload_google_play`：是否上传 Android `.aab` 到 Google Play（TODO，默认关闭）；
- `play_track` / `play_status`：启用 Google Play 后可切换 `internal` / `alpha` / `beta` / `production` 与 `draft` / `completed`。

---

## 四、本地正式签名打包（可选）

如果需要在本机直接打 Android 正式包，在 `~/.gradle/gradle.properties` 中添加（不要提交到仓库）：

```properties
AIUO_UPLOAD_STORE_FILE=/absolute/path/to/aiuo-release.keystore
AIUO_UPLOAD_STORE_PASSWORD=你的keystore密码
AIUO_UPLOAD_KEY_ALIAS=aiuo
AIUO_UPLOAD_KEY_PASSWORD=你的key密码
```

然后执行：

```sh
CI=1 pnpm exec expo prebuild --platform android --clean
cd android && ./gradlew assembleRelease
# 若需同时构建 Google Play AAB，请单独执行（AAB 会自动关闭 ABI 分包）：
# ./gradlew bundleRelease
```
