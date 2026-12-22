# Android 正式签名迁移与老用户升级方案（PX-2595）

> 状态：止血与 v3 轮换发布门控 PR 已就绪（待审查合并）；正式 keystore 与轮换链生成及 GitHub Actions Secrets 配置留给仓库维护者 Andrew 本人执行。
> 适用仓库：`andrew05060414/pxview`（公开仓库，`visibility: PUBLIC`）
> 核实基线：`main` HEAD `6b6cfde`（`versionName "6.0.3"` / `versionCode 603`）

## 1. 现状核实证据

| 检查项 | 实测结果 | 源码 / 证据位置 |
| --- | --- | --- |
| 正式发布工作流 | 使用仓库内 `debug.keystore`、密码 `android`、别名 `androiddebugkey` 直接签名并附加到公开 Release（v6.0.3 已上传 3 个 APK） | `.github/workflows/android-release.yml`（修复前）；run `45904941324` |
| `debug.keystore` 对象 | Git 对象 `364e105ed39fbfd62001429a68140672b06ec0de`；CN=`Android Debug`；`SHA1withRSA` 2048-bit RSA；JKS 格式；有效期 `2013-12-31` 至 `2052-04-30` | `android/app/debug.keystore` |
| 公开证书指纹 | SHA-256: `FA:C6:17:45:DC:09:03:78:6F:B9:ED:E6:2A:96:2B:39:9F:73:48:F0:BB:6F:89:9B:83:32:66:75:91:03:3B:9C` | `keytool -list -v` |
| Gradle SDK 与签名配置 | `minSdkVersion = 24`（Android 7.0）、`targetSdkVersion = 36`、`compileSdkVersion = 37`；未显式配置 v1/v2/v3/v4 签名开关；`signingConfigs.release` 在缺少 `PXVIEWR_RELEASE_*` 时默认回退到 `debug.keystore` | `android/build.gradle:3-8`、`android/app/build.gradle:41-66` |
| GitHub Actions Secrets | 当前未配置任何仓库 Secrets | `gh secret list -R andrew05060414/pxview`（空） |
| 分支保护 / Rulesets | `main` 分支无 branch protection，无 rulesets | `gh api .../branches/main/protection`（404）、`rulesets`（`[]`） |
| CI 内部构建 | `ci.yml` 的 `android-release` job 不传 `PXVIEWR_RELEASE_*`，依赖 `build.gradle` 回退完成内部编译检查，不向公开 Release 附加 APK | `.github/workflows/ci.yml:108-151` |
| 本地发布脚本 | `scripts/build-android-release.{sh,ps1}` 未传环境变量时仍默认使用 `android/app/debug.keystore`，仅用于本地调试/内部编译，**严禁将其产物手工上传到公开 GitHub Release** | `scripts/build-android-release.sh`、`scripts/build-android-release.ps1` |
| 系统 Auto Backup | `android:allowBackup="false"`（已关闭系统云备份） | `android/app/src/main/AndroidManifest.xml:20` |
| 应用内备份 / 恢复能力 | `Settings -> Backup` 仅备份/恢复 **13** 个切片（阅读、存图、启动页、点赞、热搜、高亮标签、屏蔽设置/标签/用户、小说设置/排行、主题、搜索历史），写入 `<SDCardDir>/pxviewr/backup/backup.json`，支持通过 `PXFilePicker` 选择 JSON 恢复 | `src/screens/MyPage/Backup.js`、`src/common/actions/dataBackup.js` |
| 未被备份的用户数据 | `configureStore.js` 共持久化 **24** 个切片；以下 **11** 个切片不在 `Backup.js` 中：`auth`、`bookmarkLibrary`、`readingProgress`、`browsingHistoryIllusts`、`browsingHistoryNovels`、`followingInsights`、`aiSettings`、`classifications`、`bookmarkRules`、`entities`、`i18n`。其中 `bookmarkLibrary` 仅有 CSV/JSON 导出（`CollectionExportSection.js`），**无导入恢复能力**；另有 `pxview.events.token` 存于 `react-native-keychain`（系统 Keystore，卸载即丢） | `src/common/store/configureStore.js:560-593`、`src/components/CollectionExportSection.js`、`src/screens/App/Root.js:25-42` |

## 2. 两条迁移路径对比

| 维度 | 方案 A：Android APK Signature Scheme v3 密钥轮换（`debug.keystore -> 新 release.keystore`） | 方案 B：更换全新独立签名 + 迁移引导（卸载重装） |
| --- | --- | --- |
| 老用户升级方式（Android 9+ / API 28+） | **直接覆盖安装**（`adb install -r` 或点击 APK），无需卸载 | 必须卸载旧包再安装新包（系统拒绝不同签名覆盖） |
| 用户数据保留（24 个 Redux 切片 + Keychain） | **完整保留**（含 `bookmarkLibrary`、`readingProgress`、浏览历史、登录态、PXRead token） | **严重丢失**：`Backup.js` 只覆盖 13/24 切片，且 `bookmarkLibrary` 没有导入功能，违背“不要求用户卸载、不删数据” |
| Android 7.0–8.1（API 24–27，`minSdkVersion = 24`） | 忽略 v3 块，仍验证 v1/v2 的旧签名，可继续覆盖安装但该分段仍受限于公开旧密钥 | 同样必须卸载重装并丢失数据 |
| 公开旧密钥风险边界 | Android 9+ 设备一旦升级到携带轮换链（`debug -> new`）的正式包，系统将锁定新私钥，仅持 `debug.keystore` 的攻击者无法伪造后续更新；**未升级设备**和 **API 24–27 设备**仍处于风险窗口 | 理论风险窗口彻底切断，但代价是强制全体用户卸载丢数据 |
| 回滚能力 | 若新版本应用代码有问题，可用同一套新私钥 + 轮换链发布更高 `versionCode` 修复包；不建议允许回滚到 `debug.keystore`（显式 `--set-rollback false`） | 一旦用户卸载重装到新签名包，无法覆盖退回旧版 `v6.0.3` |
| 前置工程改动 | 无需重写应用内全量导入/导出；只需生成正式 keystore、创建 `lineage.bin` 并在发布时接入 `apksigner` 轮换签名 | 必须先开发完备的全量导出/导入（含 `bookmarkLibrary`、阅读进度等）并经过验证，才不会丢失用户数据 |

## 3. 唯一默认主推方案：方案 A（APK Signature Scheme v3 密钥轮换）

**选择方案 A** 作为唯一默认主推路径，原因只有两条：

1. 当前应用内备份仅覆盖 13/24 持久化切片且缺少 `bookmarkLibrary` 导入，强行换无关新签名会直接造成老用户丢数据，违背工单“不要求用户卸载、不删用户数据”的要求。
2. 借助 v3 Proof-of-Rotation（`--rotation-min-sdk-version 28` + 旧签名 `--set-rollback false`），Android 9+ 老用户可无痛原地覆盖升级，且**完成一次升级后即不再信任已公开的 `debug.keystore`**。

### 安全边界与已知限制（必须公开说明）

- **已升级的 Android 9+（API 28+）设备**：升级到轮换正式包后，设备记录的签名链为 `debug -> new` 且禁止回滚到 `debug`，攻击者仅靠仓库里的 `debug.keystore` 无法伪造合法更新（无法签出 `new` 签名，也无法合法延续 `new` 链）。
- **尚未升级的设备（仍停留在 v6.0.3）**：在首次安装我们的官方轮换包前，系统仍只信任 `debug.keystore`。发布时必须在 Release Notes 中提示用户仅从 GitHub Releases 官方页下载安装。
- **Android 7.0–8.1（API 24–27）设备**：系统不支持 APK Signature Scheme v3。若为兼容 `minSdkVersion = 24` 保留 v1/v2 由 `debug.keystore` 签署，则该分段设备仍可覆盖升级，但无法脱离 `debug.keystore` 的信任根；若未来需彻底淘汰 `debug.keystore`，需单独评估将 `minSdkVersion` 提升至 28 或在补齐应用内全量导入/导出后执行引导迁移。
- **Android < 12 的共享旧证书能力标志缺陷**（`apksigner 35.0.0 rotate --help` 注明）：在 Android 12 之前，若多个 App 的签名链共享同一旧证书（如公开 `debug.keystore`）但能力标志不同，系统存在串用 Bug。生成轮换链时只关闭旧签名 `--set-rollback false`，其余能力标志（`installed-data` / `shared-uid` / `permission` / `auth`）保持 `true`，降低兼容风险。
- **`debug.keystore` 本身使用 `SHA1withRSA`**：生成 `lineage.bin` 时 `apksigner` 可能输出 SHA-1 弱算法警告，生成后须实测 `apksigner verify --verbose --print-certs` 确认新 APK 在 Android 9+ 上通过 v3 验证并可从 `v6.0.3` 原地覆盖升级。

## 4. Andrew 本人待办清单（凭据生成、备份与 Secrets 配置）

> 以下操作涉及正式密钥与账号安全，AI 不代办、不写入仓库、不在聊天或工单中粘贴明文密钥或密码。

### 4.1 生成正式 Release Keystore（PKCS12，离线保存）

在个人安全机器（不要在仓库目录内）执行：

```bash
# 建议放到仓库外的独立目录，例如 ~/pxview-signing/
mkdir -p ~/pxview-signing
chmod 700 ~/pxview-signing

keytool -genkeypair -v \
  -storetype PKCS12 \
  -keystore ~/pxview-signing/pxviewr-release.p12 \
  -alias pxviewr-release \
  -keyalg RSA \
  -keysize 4096 \
  -sigalg SHA256withRSA \
  -validity 10000
```

输入强随机 Store Password 与 Key Password（推荐同时存入 **1Password**，建议两者使用独立条目记录）。

### 4.2 生成 v3 密钥轮换链（`lineage.bin`）

使用 Android SDK Build-Tools 35.0.0+ 中的 `apksigner`（从本机仓库根目录读取公开的 `android/app/debug.keystore`，新密钥仍在仓库外）：

```bash
# Windows 下可改用 apksigner.bat；密码建议通过环境变量传入避免进入 shell 历史
read -rs OLD_PASS <<< "android"
# 交互式读取新密码（不要直接写在命令里）
read -rs -p "New keystore password: " NEW_STORE_PASS; echo
read -rs -p "New key password: " NEW_KEY_PASS; echo
export OLD_PASS NEW_STORE_PASS NEW_KEY_PASS

apksigner rotate \
  --out ~/pxview-signing/pxviewr-rotation.lineage \
  --old-signer \
    --ks /path/to/pxview/android/app/debug.keystore \
    --ks-key-alias androiddebugkey \
    --ks-pass env:OLD_PASS \
    --key-pass env:OLD_PASS \
    --set-installed-data true \
    --set-shared-uid true \
    --set-permission true \
    --set-rollback false \
    --set-auth true \
  --new-signer \
    --ks ~/pxview-signing/pxviewr-release.p12 \
    --ks-key-alias pxviewr-release \
    --ks-pass env:NEW_STORE_PASS \
    --key-pass env:NEW_KEY_PASS

unset OLD_PASS NEW_STORE_PASS NEW_KEY_PASS
```

> 说明：本 PR 已在 `.github/workflows/android-release.yml` 中完整接入 5 个必需 Secrets、`apksigner sign --min-sdk-version 24 --rotation-min-sdk-version 28 --lineage ... --next-signer ...` 轮换重签，以及发布前的 v2 + v3 + lineage 校验门控（校验 Signer #1 锚定 `debug.keystore` 且禁用 rollback、叶节点签名者匹配 V3.0 Signer 且非公开调试证书）。5 个 Secrets 未配齐时不会向公开 Release 附加 APK；只有全部 5 个配齐并通过校验后才会附加。首个正式轮换包生成后仍需完成真机 `v6.0.3 -> 新版` 覆盖升级实测。

### 4.3 离线备份（至少 2 份独立介质）

需要备份的文件与信息：

1. `pxviewr-release.p12`（正式签名私钥库）
2. `pxviewr-rotation.lineage`（v3 轮换链文件，后续版本签名与再轮换必需）
3. `Store Password`、`Key Password`、`Key Alias`（`pxviewr-release`）及证书 SHA-256 指纹

建议方式：
- 主份：1Password 安全附件 + 密码条目；
- 备份：离线加密 U 盘或独立离线加密磁盘备份；
- 校验：`sha256sum ~/pxview-signing/pxviewr-release.p12 ~/pxview-signing/pxviewr-rotation.lineage` 记录校验和，恢复演练一次确保可正常执行 `keytool -list`。

### 4.4 配置到 `andrew05060414/pxview` GitHub Actions Secrets

打开仓库 `Settings -> Secrets and variables -> Actions -> New repository secret`，写入以下确切名称：

| Secret 名称 | 必需性 | 格式 / 内容说明 |
| --- | --- | --- |
| `ANDROID_KEYSTORE_BASE64` | 必需（本 PR 已接入） | `pxviewr-release.p12` 的单行 Base64 字符串（macOS/Linux：`base64 -w 0 ~/pxview-signing/pxviewr-release.p12`；macOS 可用 `base64 -i ... \| tr -d '\n'`） |
| `ANDROID_KEYSTORE_PASSWORD` | 必需（本 PR 已接入） | 正式 keystore 的 Store Password |
| `ANDROID_KEY_ALIAS` | 必需（本 PR 已接入） | 正式签名别名（上例为 `pxviewr-release`） |
| `ANDROID_KEY_PASSWORD` | 必需（本 PR 已接入） | 正式签名私钥的 Key Password |
| `ANDROID_KEYSTORE_LINEAGE_BASE64` | 必需（本 PR 已接入） | `pxviewr-rotation.lineage` 的单行 Base64 字符串 |

> **必须一次性配齐全部 5 个 Secret**。若仅配置了 1–4 个 Secret，`android-release.yml` 会主动报错失败（只打印缺失的 Secret 名称），防止误以默认 `debug.keystore` 或缺失 v3 轮换链的方式发布不兼容安装包。
> 另注意：本地脚本 `scripts/build-android-release.{sh,ps1}` 仍默认回退到 `android/app/debug.keystore`，仅用于本地内部构建与调试，**不得用其产物手工上传公开 Release**。

## 5. 验证与回滚步骤

### 5.1 首个正式轮换包上线前验证（真机）

1. 在测试设备上先安装已发布的 `v6.0.3`（`debug.keystore` 签名），确认存在登录态、本地收藏夹与阅读进度。
2. 对新构建的 APK 执行签名验证：
   ```bash
   apksigner verify --verbose --print-certs PxViewR-<tag>-arm64-v8a.apk
   ```
   确认：`Verified using v3 scheme (APK Signature Scheme v3): true`，且轮换后证书 SHA-256 为新正式证书指纹（非 `FAC61745...`）。
3. 使用 `adb install -r PxViewR-<tag>-arm64-v8a.apk` 执行覆盖安装，确认无需卸载、安装成功、24 项持久化数据与 `pxview.events.token` 完整保留。

### 5.2 回滚方式

- **本止血 PR 回滚**：直接在 GitHub 合并 revert PR 即可恢复原 `android-release.yml`（不推荐，会重新暴露用公开调试签名发布正式包的风险）。
- **Secrets 误配置回滚**：若某次发布误用错误 Secrets，工作流发布前校验会拒绝 `debug.keystore` 证书；若需撤回未验证完成的公开构建，删除或禁用对应 GitHub Actions Secret 即可让工作流回到“仅编译检查、不附加 Release APK”的安全状态。
- **已发布轮换包存在业务 Bug 时的回滚**：由于 v3 轮换已禁用 `--set-rollback false`，Android 9+ 用户无法降级覆盖回 `v6.0.3`；正确做法是使用同一套 `pxviewr-release.p12` + `pxviewr-rotation.lineage`，将上一稳定提交重新打包为更高 `versionCode` 的热修版本覆盖升级。
- **不撤回已发布历史包**：按工单约束，已发布的 `v6.0.3` 及更早版本 APK 保持原样，避免已有用户失去历史版本或下载链接失效。
