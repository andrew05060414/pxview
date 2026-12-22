# PXView 校验、回归与发布护栏

这份文档把 PX-198 收进来的旧票映射到当前代码、自动检查和人工停点。每次改动先读状态矩阵，再按风险从小到大运行检查。构建通过只表示工程可构建，不表示真机 UAT 通过。

## 当前状态矩阵

| 旧票 | 当前结论 | 代码或证据 | 下一步 |
| --- | --- | --- | --- |
| PX-1690 vector-icons | 实验票已取消。主线仍使用 `react-native-vector-icons@10.3.0`，Android 通过 `fonts.gradle` 打包字体。官方分包迁移没有进入当前主线。 | `package.json`、`android/app/build.gradle`、`git log --all --grep=vector-icons` | 只有重新排期时才迁到 `@react-native-vector-icons/*`，迁移时保留图标快照和回滚点。 |
| PX-1691 Firebase 26 | 依赖已是 26.4.0。没有真实配置时，Gradle 和 JS 防护会关闭采集；Perf 包仍在依赖中，未声称已移除。 | `package.json`、`android/app/build.gradle`、`src/common/helpers/firebase.js`、`PROJECT.md` | 若要删除 Perf，单独验证无配置构建和有配置构建，不提交任何 Firebase 配置。 |
| PX-1710 性能基线 | 已有可重复的未登录 Android 五轮基线。数据只覆盖冷启动和窗口帧，不覆盖登录后阅读器。 | `docs/android-performance-baseline-zh.md` | 使用授权测试会话补采登录后首页、阅读器、图片缓存和内存，保持同一设备与操作序列。 |
| PX-1717 排行榜筛选 | 入口、简体中文筛选、默认恢复和状态持久化已有实现与 Jest 覆盖。 | `src/screens/Ranking/NovelRankingLanguageFilter.js`、`__tests__/sagas/novelRankingLanguage.spec.js`、`__tests__/store/novelRankingPersistence.spec.js` | 真机确认入口、筛选结果、恢复默认和重启后状态。 |
| PX-2650 自动刷新令牌 | 已落地。迁移重试时，旧版登出优先；同账号自动刷新保留文件存储中的最新 token；用户切换仍保留当前状态并等待后续迁移。 | `src/common/store/getStoredStateMigrateToFileSystemStorage.js`、`__tests__/store/legacyMigrationReadFailure.spec.js` 中 PX-2650 测试 | 继续保留迁移回归测试。出现新的登录优先级规则时先更新测试和本表。 |
| PX-2952 损坏 entities 与历史清空 | 已落地。孤儿历史 ID 进入持久化隔离记录，实体后来恢复也不会因缓存回温而复活；隔离记录写失败时保留旧键并重试。 | `src/common/store/getStoredStateMigrateToFileSystemStorage.js`、`__tests__/store/legacyMigrationReadFailure.spec.js` 中 PX-2952 测试 | 任何清理逻辑改动都要覆盖损坏、恢复、清空、重启四步。 |
| PX-205 PXView→PXRead 分享桥 | 只验证现有 URL 分享载荷，不新增 native、文件或正文通路。票已取消。 | `src/common/helpers/novelShare.js`、`src/screens/Shared/NovelDetail.js`、`__tests__` 中分享相关测试 | 需要 PXRead 已部署、有效 Cookie 和指定实体手机。按下方清单做一次人工 UAT。 |
| PX-206 折叠屏 | 代码已有窗口尺寸监听、网格重排和折叠回折叠回归测试。票已取消，当前没有本轮实体三星折叠屏证据。 | `src/components/withWindowWidth.js`、`src/common/helpers/gridColumns.js`、`__tests__/components/foldableResize.spec.js` | 在同一 APK 上完成折叠、展开、旋转、后台恢复和阅读位置检查。 |

相关票据结论：PX-207 稳定候选来源审计已完成。PX-208 平台迁移可行性记录已完成后冻结。PX-556 RN 0.87 Android 实验已冻结，实验分支不等同于主线发布候选。

## 每次改动的自动检查

在仓库根目录执行：

```powershell
npm run verify:dependencies
npm test -- --runInBand __tests__/store/legacyMigrationReadFailure.spec.js
```

涉及排行榜、折叠屏或分享桥时，追加对应定向测试：

```powershell
npm test -- --runInBand `
  __tests__/sagas/novelRankingLanguage.spec.js `
  __tests__/helpers/novelRankingLanguage.spec.js `
  __tests__/store/novelRankingPersistence.spec.js `
  __tests__/components/foldableResize.spec.js `
  __tests__/components/withWindowWidth.spec.js
```

涉及 Android 工程或依赖时，在依赖检查通过后再构建一次目标变体。不要把多个 Gradle 构建并行运行。

## PX-205 分享桥人工清单

1. 在 PXView 打开指定测试小说详情页。
2. 点“发送到 PXRead”，确认系统分享面板出现 PXRead 目标。
3. 在 PXRead 导入页确认抽取出的 Pixiv novel ID 与测试实体一致。
4. 在有效 Cookie 环境打开预览，确认正文可见。
5. 记录 PXView SHA、PXRead 版本或 SHA、设备、截图和失败码。
6. 含图小说只记录图片能力是否仍受 PXRead 现有限制，不把 URL 分享成功写成插图导入成功。

没有 PXRead 部署、有效 Cookie 或指定设备时，结果写 `BLOCKED`，不要用模拟分享、Jest 或 APK 安装替代 UAT。

## PX-206 折叠屏人工清单

在不卸载、不清数据、不重置现有用户数据的前提下，记录设备型号、One UI、Android 版本、APK SHA 和折叠/展开窗口尺寸，然后按顺序检查：

1. 冷启动和首屏。
2. 小说列表、详情、正文阅读。
3. 含图正文的图片位置和失败提示。
4. 阅读设置、字号、主题和阅读方向。
5. 展开后再折叠、折叠后再展开，以及旋转。
6. 进入后台再恢复，确认阅读位置和输入状态没有丢失。
7. 记录 logcat、每种姿态截图和任何可复现的布局截断、输入丢失、位置丢失或 fatal crash。

发现明确缺陷时另开窄修复票，附复现步骤和自动化回归接缝。本清单不把一次设备观察扩大成全型号兼容结论。

## 交付闸门

- 代码改动必须有定向测试输出和可回滚提交。
- 存储、权限、原生工程或多模块改动需要独立审查。
- UI、分享桥和折叠屏自动检查通过后仍等待人工 UAT。
- PR 进入 Ready for Review 后再交 Reviewer；没有合并或发布动作由本票执行工完成。
