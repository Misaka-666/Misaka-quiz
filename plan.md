# 当前任务计划（plan.md）

> 更新：2026-12-24。本文件记录当前任务。安卓和鸿蒙的阶段计划分别见 `docs/native/实施方案/` 和 `docs/harmony/实施方案/`。跨会话事实与决策见 `memory.md`。

## 已完成：Web 端版本号与鸿蒙同步（`v0.9.62-web`，2026-12-24）

- [x] 将 Web 版版本号与鸿蒙当前版本 `v0.9.62-harmony` 同步为 `v0.9.62-web`（`apps/web/app.js` / `apps/web/index.html` / `apps/web/js/web-harmony-shell.js` / `CHANGELOG.md` / `plan.md` / `memory.md`），首页横幅与页面标题对齐鸿蒙简洁版本号格式。

## 已完成：Web 端按鸿蒙平板态 UI 全面重构布局（`v0.10.0-web`，2026-12-24）

用户要求：重新布局 Web 版，完全按照鸿蒙版的 UI（平板展开态）来设计，保持全部业务能力与三主题完整可用。未修改 `apps/harmony/`、`apps/android/`、`apps/sync/`。

- [x] **外观与布局样式表（`apps/web/css/harmony-tablet.css`）**：88px 左侧四 Tab 导航栏（≥600px 且开启平板侧边导航）/ 56px 全宽底部四 Tab 栏（<600px 窄屏或关闭侧边导航），全 CSS 变量（零硬编码 `#fff`/`#ffffff`）适配浅色/暗色/护眼三主题，统一 PillButton/SmallChip/SettingToggleRow/二级页 `‹ 返回` 顶栏与鸿蒙开屏叠层；隐藏旧版顶栏、渐变底色、页头插画条与角落挂件，并修正沉浸练习/考试双栏居中宽度。
- [x] **鸿蒙平板壳与交互控制器（`apps/web/js/web-harmony-shell.js`）**：
  - 首页 1:1 复刻 `Index.ets` `homeTab()`：蓝色品牌横幅内嵌云同步按钮与状态、3 格指标卡（点击首卡弹分组/题库练习范围选择器）、继续训练/远端续答胶囊、开始练习/开始考试双主按钮、2×3 快捷入口卡（题库管理/错题本/收藏夹/笔记本/学习记录/跨库搜题）。
  - 练习页 1:1 复刻 `Index.ets` `practiceTab()`：顶部范围卡+开始练习、继续练习与暂存练习（`X/5`）分隔列表、随机/顺序与起点控制、背题开关、即时/批量与每组题数、题型/题量 SmallChip 与步进器，并与底层表单及 `MisakaWebSession` 双向同步。
  - 导入页对齐 `importTab()`：内置 C1 题库卡 + 单文件/双文件分段切换。
  - 我的页 1:1 复刻 `Index.ets` `meTab()`：顶部 `Me / 设置与资料` + 主题菜单、Misaka 英雄卡、`功能与档案` 6 条目（外观偏好 / AI 设置 / Token 用量 / 云同步 / 数据管理 / 关于 Misaka Quiz，分别进入带 `‹ 返回` 的聚焦子页或原生弹窗）与 5 项 `刷题偏好` 开关卡；数据管理页对齐 `DataManagerPage.ets`（2×2 操作格 + 存储空间 + 本机诊断日志）；外观偏好新增「平板侧边导航」开关。
  - 考试设置对齐 `ExamSetupPage.ets`（快捷题量/时长胶囊 + 乱序开关 + 主按钮 + 折叠高级配置），所有二级页统一带 `‹ 返回` 顶栏。
- [x] **接线、升版与验收**：接入 `apps/web/index.html`、`apps/web/app.js`、`apps/web/js/web-cloud-sync-p6.js`；升版 `v0.10.0-web`；全部 12 份 Web JS `node --check` 通过；新增 `test/web-regression/phase11-harmony-tablet-ui.mjs`，Phase 1–11 全部 11 套 Node 回归通过；Playwright 无头 Edge 实测平板 `1280×800`（浅色/护眼/暗色）与窄屏 `390×844` 7/7 项全通（`0 pageerror`、`0 404`）并逐页截图视觉核验。
- [ ] 未执行项：尚未推送到 GitHub Pages（等待用户确认后再 `git commit` / `git push`）；真实移动端触摸设备未测。

## 已完成：Web 全栈跨模块审查与 5 项云同步/互通缺陷修复（`v0.9.3-web`，2026-12-24）

- [x] 全量静态跨模块导出/桥接审查（10 份 Web JS + `harmony-core.js` + `host.*` 契约）与人工端到端走读，定位并修复 5 项缺陷：
  1. `web-cloud-sync-p6.js` 题图下载/缓存改用真实 `Storage.getAssetBytesBySha256` / `Storage.putAssetBytes` 并向 `applyCloudDocToWebState` 透传 `assetMetaByDataUrl`（填充 `sha256`，防止存储管理误判无主题图）；
  2. `web-practice-exam-p3.js` 顺序进度键统一为鸿蒙规范大写 `BANK:` / `GROUP:`；
  3. `web-cloud-sync-p6.js` `syncNow` 结束后若期间产生新 `pending` 且无错误/冲突自动补推；
  4. `web-cloud-sync-p6.js` `onLeavePracticeView` 改为先立即落盘再持久化 `journal` 并抑制冗余回捕；
  5. `web-cloud-sync-p6.js` `cloudSessionDocToWeb` 恢复批量练习时按 `submittedMap`/`batchSubmitted` 补齐 `submittedGroups`。
- [x] 升版 `v0.9.3-web`，全部 11 份 Web JS `node --check`、跨模块静态审计 0 错误、Phase 1–10 全量回归与 Playwright 无头 Edge E2E 全通过。

## 已完成：修复云同步游标落盘顺序与新增「重新拉取云端全量数据」（`v0.9.2-web`，2026-12-24）

- [x] 修复 `apps/web/js/web-cloud-sync-p6.js` `io.save` 在 `applyCloudDocToWebState` 之前即持久化 `cloud_journal` 导致的游标超前缺陷：改为先应用云端数据并立即 `Storage.scheduleSave(webState, true)` 刷盘（抑制期间 `captureLocalChange` 冗余回捕），再持久化推进后的 `journal`。
- [x] 在首页云同步管理弹窗与设置页新增「重新拉取云端全量数据」（`resyncFromCloud`），无损重置游标为 `0` 并拉回服务端全量题库与记录；升版 `v0.9.2-web` 并通过全部 10 套 Node 回归与 Playwright E2E 实测。

## 已完成：Web 首页常驻云同步按钮与快捷弹窗 + 真实学习记录云同步修复（`v0.9.1-web`，2026-12-24）

- [x] 对齐鸿蒙 `Index.ets` 的 `cloudButton()` / `cloudSettings()`：改造 `apps/web/js/web-cloud-sync-p6.js` 与 `apps/web/css/misaka-v2.css`，首页 `#home-cloud-bar-p6` 常驻显示云同步状态栏与操作按钮（「开启同步」/「重新登录」/「同步中」/「处理冲突」/「重试」/「✓ 同步」/「同步」），未绑定或有冲突时点击直接打开首页快捷弹窗（默认预填 `https://quiz.misaka.fan`），已登录时一键同步并支持点状态区或「管理」查看账号/设备号/冲突明细/退出登录；设置页同步卡片默认地址与合并确认提示同步更新。
- [x] 修复真实云同步 `Cannot read properties of undefined (reading 'slice')`：在 `apps/web/js/web-state-adapter.js` 导出带确定性兜底时间戳与去重的 `webStateToHarmonyCollections` / `convertHarmonyRecordToWeb` / `convertHarmonyWrongToWeb`，`apps/web/js/web-cloud-sync-p6.js` 改为复用共享转换器（根治拉取鸿蒙 `StudyRecord` 访问不存在的 `qr.correctAnswer.slice()` 及推送构造错参导致的 `q.answer.slice()` 崩溃），并补齐 Web↔鸿蒙练习快照互认必填字段（`sourceLabel` / `batchGroupSize` / `batchGroupStartIndex` / `optionShuffleSeed` / `results`）。
- [x] 升版 `v0.9.1-web`（`app.js` / `index.html` / `CHANGELOG.md` / `plan.md` / `memory.md`），扩充 `test/web-regression/phase6-theme-and-cloud.mjs` 真实鸿蒙学习记录与练习快照互转 + 状态机断言，全量 Node 回归与 Playwright 无头 Edge 实测验证。

## 已完成：Web 端完整追平鸿蒙 `v0.9.62-harmony`（统一升至 `v0.9.0-web`，2026-12-24）

用户已确认：不拆中间小版本、统一升至 `v0.9.0-web`；维持不移植 `HandbookImport.ts`；全面采用鸿蒙离线 `LatexDisplayFormatter` 并停用遗留 MathJax 外部加载。未修改 `apps/harmony/`、`apps/android/`、`apps/sync/`。

- [x] **Phase 7（核心重提取 + 5 场暂存 + 云同步 V4 协议对齐，对应 `0.9.56`）**：`node tools/build-web-core.mjs` 更新 `harmony-core.js` 至 58 模块（全部加载通过）；`web-practice-exam-p3.js` 接入 `PracticeRetention`（`MAX_SAVED_PRACTICES = 5`、`hasSubmittedAnswer`、`lastActiveAt`、`isCurrent`、移除开新练习阻塞弹窗、首页 `X/5` 内联暂存卡片与损坏提示）；`web-cloud-sync-p6.js` 升级鸿蒙原生练习快照 Schema（`version: 1`/`index`/`mode`/`drafts`/`lastActiveAt`/`isCurrent`/`practiceEdit`）、`Journal` 独立清理批次字段与 `protectActive` 练习页前台现场保护；新增 `test/web-regression/phase7-retention-and-cloud-v4.mjs` 通过。
- [x] **Phase 8（逐题练习提交后修改答案，对应 `0.9.61`）**：`web-practice-exam-p3.js` 实现逐题非背题改答（`practiceEdit` 提交前错题快照、草稿持久化、取消还原、单选/判断自动重交、多选/填空/简答确认重交、按原快照重放错题本不双计、旧题与外部改动拦截提示）；`web-cloud-sync-p6.js` 透传 `practiceEdit` 触发 `CloudCodec.track` `answerReplaced` 冲突保护；新增 `test/web-regression/phase8-practice-answer-edit.mjs` 通过。
- [x] **Phase 9（离线 LaTeX/Markdown + 跨页 AI 缓存共享 + 笔记本 AI 面板，对应 `0.9.57`–`0.9.59`）**：全量只读展示位接入 `LatexDisplayFormatter` 并停用遗留 MathJax 404 外部加载器；`web-ai-suite-p5.js` 升级扩展 Markdown 8 种块与行内修饰渲染、`loadWithFallback` 乱序重映射、问 AI 题目级合并与顺序差异提示、O(1) `summary()` 错题本/收藏夹「AI 记录」共享弹层与笔记本详情页共用交互式 AI 面板（含多监听同步与开关只读降级）；新增 `test/web-regression/phase9-latex-markdown-ai-sharing.mjs` 通过。
- [x] **Phase 10（存储空间管理 + 本机诊断日志，对应 `0.9.60` & `0.9.62`）**：扩展 `web-storage.js` IndexedDB 盘点/无主资产删除/`LogDisk` 槽位；新增 `apps/web/js/web-storage-diagnostics-p10.js` 接入 `StorageUsage` 与 `Diagnostics`（纯数值枚举隐私安全日志、存档/练习/云同步/AI 公共入口埋点、设置页存储空间三分类明细清理与诊断日志查看/上下文展开/导出 `.txt`/清空）；新增 `test/web-regression/phase10-storage-and-diagnostics.mjs` 通过。
- [x] **收尾与验收**：统一升版 `v0.9.0-web`（`app.js` / `index.html` / `CHANGELOG.md` / `plan.md` / `memory.md`）；全部 11 份 Web JS `node --check` 通过；Phase 1–10 全部 10 套 Node 回归通过（`SKIP_HARMONY_GIT_CLEAN=1` 绕过仓库既有未提交的鸿蒙 `0.9.56`–`0.9.62` 改动）；Playwright 无头 Edge + 本地静态服务 + 本地模拟 SSE 服务实测 7 项端到端场景全通（`0 pageerror`、`0 404`）；`git diff --check` 通过。
- [ ] 未执行项：真实在线 AI 接口（DeepSeek/Gemini）与真实线上云同步 V4 服务器双端实测未执行（由本地模拟 SSE / 内存 V4 联调覆盖）；`apps/sync/` `go test` 因本机未安装 Go 工具链仍未执行；移动端真机浏览器触控实测未执行。

## 方案待审阅：原生安卓版全面追平鸿蒙版

- 本次由鸿蒙向安卓移植。原生安卓已有行为和解析回归继续保留，新增能力按鸿蒙现状对照。只编写方案，不开发或发布。
- 按依赖编写总索引、功能对照表和 M0 至 M8 独立方案。首次同步保留同名异号题库，确认前提示。各阶段单独验收，不要求单独发布。
- [总索引](docs/native/实施方案/README.md) 和 [功能对照表](docs/native/实施方案/功能对照表.md) 已整理。共 11 份 Markdown。已检查 10 个索引链接、29 项功能、12 组验收编号和文中引用的 94 个源码及测试文件名。未改应用代码，未运行构建、回归、设备或在线服务测试。

## 已完成：鸿蒙本机诊断日志（`0.9.62-harmony` / 72，2026-12-16）

用户已确认：默认记录关键步骤和错误。日志留在本机，需要时手动导出。覆盖常见问题，先做存档和练习进度。范围限鸿蒙客户端，不改同步协议、服务端或其他端。

**排查目标**：例如用户说“昨晚改完答案，今天打开又变回去了”。按发生时间找到那次操作，能看出改答是否提交、哪次保存包含它、写盘是否成功、同步是否替换或暂缓应用、重启时恢复了什么。缺少记录时明确显示证据不足。日志不参与判题、存档修复或数据恢复。

### 1. 先建独立的本机日志

- [x] 在 `entryability/EntryAbility.ets` 调用仓库初始化前启动日志。记录版本、启动、首页加载结果、前后台切换。每次启动生成随机短编号。每条记录带时间和时区、递增序号、模块、操作编号、阶段、结果、耗时和固定错误码。异步任务传递各自的编号，避免并发串线。
- [x] 在 `state/` 用纯 TS 定义允许的事件和字段，ArkTS 负责文件读写。业务侧只传枚举、有范围的数值和固定格式的摘要。未知错误用固定分类兜底。禁写原始异常、堆栈、账号、设备标识、凭证、地址、文件名、路径、题库和题目 ID、题目内容、答案、笔记、AI 对话及请求响应正文。现有 HiLog 也检查原样输出异常的地方。
- [x] 在 `filesDir/misaka/diagnostics/` 按行追加 UTF-8 JSON。最多两份，每份 512 KiB。写前按实际字节轮换，先到上限先淘汰。启动及导出时剔除超过 7 天的记录。按行容错，跳过损坏行并统计。与存档分开，不进 ZIP、私人云或系统备份。按 `backup_config.json` 已有两种目录写法补排除项。
- [x] 单队列异步批量写。满 32 条或 1 秒写一次，错误和退后台时尽快写。队列最多 256 条，优先合并重复事件和丢弃普通记录，恢复后报告丢弃数。写失败限频重试，不能递归报错、弹窗或阻塞业务。不要每次切题、倒计时、输入或 AI 流式分片都写文件。强杀可能丢最后一批，不能凭缺失的结束事件断定闪退。

### 2. 按排查价值接入

- [x] **存档读写**。在 `FileStore.ets` 能判断原因的位置区分首次无文件、读失败、空文件和解析失败。写入区分序列化、建目录、打开、写入不足和替换失败。沿用原返回值和异常处理。由 `QuizRepository.ets` 关联业务原因，只在最终替换成功后记保存成功。区分本地提交、云端合并落盘和合并前备份。
- [x] **练习进度**。在 `PracticeSessionCore.ts`、`QuizRepository.ets` 和 `PracticeRetention.ts` 的调用处记录开始、改答草稿、取消、提交、暂存、淘汰原因、结算和恢复结果。只记题目位置、提交数、草稿标记和修订标识的短摘要。`revision` 含随机串，摘要只用于跨启动核对是否为同一修订，不能排序。给待保存修改单独编号，250 ms 合并保存时记录覆盖的编号范围，失败后保留待写范围。不向存档新增诊断字段。
- [x] **云同步**。在 `CloudSync.ets`、`CloudQueue.ts` 和 `CloudTransport.ets` 串联手动或自动触发、待发数、推送、回执、拉取和应用。区分断网重试、登录失效、409 重算、待用户处理的冲突、保护答题现场和本机落盘失败。分别记录本机保存和服务端确认。
- [x] **其他常见故障**。考试记录交卷和结果保存。普通导入、分享导入和备份恢复记录格式、数量、失败阶段与耗时。导出区分取消和写入失败。AI 在 `MisakaAiClient.ets` 的公共请求处记录操作类别、HTTP 状态、超时、流中断和解析结果。每项操作只记一次最终结果。

### 3. 用户查看和导出

- [x] 在「我的 → 数据管理」增加「诊断日志」。默认按时间倒序显示最近异常，点开能看同次操作前后的步骤。可切换到全部记录。显示本机占用，提供「导出日志」和「清空日志」。不自动上传。
- [x] 复用 `DataManagerPage.ets` 的系统保存选择器。导出前等待已排队记录，按时间顺序生成可直接阅读的 UTF-8 文本。包含版本、时间范围、异常摘要、丢弃数和事件明细。导出前再校验字段。取消或失败保留原日志。清空时串行处理待写队列和旧文件，避免旧记录回写。「清除本地全部数据」同步清理日志，已导出副本由用户管理。

### 4. 验收与交付

- [x] 新增 `test/harmony-parser-regression/diagnostics.mjs`。用模拟时钟和文件错误验证并发编号、合并保存、失败重试、轮换、过期、损坏尾行和清空期间写入。用虚构敏感内容检查日志和导出文本。验证日志不可写时答题、存档、同步仍正常。
- [x] 复现三条路径：改答后保存失败再重试、保存成功后遇到同步冲突、重启时存档解析失败。只看导出文件就能指出最后成功步骤和首个失败阶段。另抽测导入失败、考试交卷及 AI 超时。确认正常首次启动和用户取消不报错。
- [x] 跑相关 Node 回归，至少覆盖 repository、session-core、cloud-sync、backup-roundtrip、ai-client、storage-usage 和 theme-tokens。用 WideFoldM4 展开和折叠实测查看、导出、清空及重启。对比同一题库连续作答 100 次的耗时、存档写入次数和日志体积，确认无额外存档写入。真机、系统备份恢复及真实多端同步单列结果。
- [x] 版本已递增，更新版本标签、变更记录、移植进度和模块入口，运行 `apps/harmony/build-hap.ps1` 并归档。

### 验证结果

- ArkTS 检查 52 个文件，0 错误，151 条警告。构建通过。归档 `apps/harmony/dist/haps/Misaka-Quiz-0.9.62-harmony-72-unsigned.hap`。已核对包内版本、包名和两处系统备份排除路径。项目未配置签名。
- 12 项 Node 检查通过。包括 diagnostics、repository、session-core、cloud-sync、ai-client、ai-usage、backup-roundtrip、storage-usage、theme-tokens、run-regression（39 例）、models-roundtrip、study-ops。
- 用替身验证改答写入失败后重试、云端版本冲突和回执、AI 超时、考试交卷、导入解码失败和取消导出。日志不可写时，主存档与内存双端同步仍正常。
- Node 内存替身连续作答 100 题。关闭和开启记录各写主存档 100 次，单次测得 68 ms 和 61 ms，日志 27,569 字节。耗时仅作参考，不能说明真机性能。
- WideFoldM4 独立测试包展开及折叠均验证查看、导出、清空。核对了导出内容。模拟器注入读取失败、替换失败和 JSON 解析失败。重启后可看到上次记录。未验证真机、系统备份恢复和线上双端同步。

## 已完成：鸿蒙逐题练习修改答案（`0.9.61-harmony` / 71，2026-12-16）

- [x] 首次判题保存错题状态。按题保存修改草稿。提交前再检查错题记录，按最后一次提交重算。离线改答遇到另一端更新同一错题时，交给现有云同步冲突页处理。
- [x] 接入修改、取消和自动提交。保留滚动与乱序。批量、背题和考试不变。
- [x] ArkTS 检查无错误，构建通过。最终归档为 `apps/harmony/dist/haps/Misaka-Quiz-0.9.61-harmony-71-unsigned-2.hap`。项目未配置签名。
- [x] Node 自检通过。包括 session-core、repository、cloud-sync（内存双端）、theme-tokens、study-ops、models-roundtrip、ai-client 和 storage-usage。
- [x] WideFoldM4 横屏和折叠竖屏实测通过。长题改答不回顶，单选自动提交，多选切题及冷启动保留草稿。取消恢复原答案。改对可移除本次新增错题，也能按原进度恢复掌握。旧版及错题变更提示正确。批量提交和考试交卷流程正常。原存档与设置恢复后哈希一致。未验真机及线上同步。

## 已完成：鸿蒙存储管理（`0.9.60-harmony` / 70，2026-12-16）

- [x] **阶段一（纯逻辑与 Node 自检）**：新增 `state/StorageUsage.ts`（UTF-8 字节计数、容量格式化、路径规范化、`mapImagePaths` 引用采集、1 小时宽限期无主文件筛选、临时文件识别、单题 AI 缓存按库统计）与 `test/harmony-parser-regression/storage-usage.mjs`（6 节断言通过）。
- [x] **阶段二（平台文件扫描与清理壳）**：新增 `state/StorageFiles.ets`（调用 `storageStatistics.getCurrentBundleStats()` 计算应用总占用 `appSize + dataSize`，新增 `hasReliableDataStats()` 识别模拟器无配额上报 `dataSize === 0` 的兜底展示，汇总互斥「题库 / 缓存 / 其他」三分类；按题库统计题目/题图/AI 缓存与只读学习数据；收集 AI 单题缓存、无主题图、临时文件与系统缓存并提供安全清理）。
- [x] **阶段三（数据管理页与二级详情页）**：在 `pages/DataManagerPage.ets` 新增「存储空间」分区并自动异步刷新；新增 `pages/StorageDetailPage.ets`（`view=banks` 题库明细与按库清理 AI 缓存、`view=cache` 四类缓存单项清理与「全部清理」），注册 `main_pages.json`。
- [x] **阶段四（版本同步、全量回归、构包与 WideFoldM4 实测）**：同步版本 `0.9.60-harmony` / 70（`app.json5` / `QuizWidgets.ets` / `CHANGELOG.md` / `docs/harmony/移植进度.md`），补充 `memory.md` 与 `AGENTS.md`；全部 23 项鸿蒙 Node 自检、`devecocli check arkts`（51 文件 0 error）、`build-hap.ps1` 构建归档（最终包 `apps/harmony/dist/haps/Misaka-Quiz-0.9.60-harmony-70-unsigned-2.hap`）与 `git diff --check` 通过；`WideFoldM4` 实测覆盖护眼/暗色/浅色三主题与展开横屏/竖屏旋转、`hasReliableDataStats()` 无配额兜底显示、导入 75.2 KB 带图备份并在 `题库存储` 展示、双库 AI 缓存按单库独立清理（仅删「预防练习题」保留「寄生虫」1 解析/2 问答）、删除测试题库后 1 小时内受宽限期保护、推进系统时间 +2 小时后「无主题图」检出 `75.2 KB · 1 个文件」、以及系统缓存单项清理（释放 `32.0 KB`）与「全部清理」（分项列举并释放 `109.9 KB`，沙箱磁盘清零）；测试后已恢复系统时间、删除临时导入包与测试空目录、还原原 `state.json`/`ai_profiles.json`/`misaka_settings`（SHA-256 核验一致；原 `single_question_ai_cache.json` 为 45 字节空壳已被清理移除）。
- [ ] 未执行项：真机未测（真机正常返回 `dataSize > 0` 的分支仅由静态代码及边界条件推演，未在真机实测）、`WideFoldM4` 物理折叠动作未测（竖屏排版由旋转 90° 补验）、界面端「临时文件」实机写入旧时间戳残留并清理未单独构造触发（由 `storage-usage.mjs` 规则自检与共用 `removeFiles` 路径覆盖）。

## 已完成：鸿蒙笔记本详情页接入「AI 解析」与「问 AI」（`0.9.59-harmony` / 69，2026-12-15）

- [x] **阶段一（缓存监听与共享组件加固）**：`ai/AiSingleQuestionCache.ets` 新增 `addHistoryListener` 多监听注册与解绑接口（兼容现有 `onHistoryChanged`）；`pages/common/AiQuestionCacheView.ets` 的 `AiTurnCard` 新增 `pendingHintText` 属性以区分交互式页面与只读翻看提示。
- [x] **阶段二（共享交互式 AI 面板）**：新增 `pages/common/AiSingleQuestionPanel.ets`，与 `PracticePage.ets` 共用 `single_question_ai_cache.json`、AI 多配置（`AiProfileList` 单 `bindSheet`）与 `MisakaAiClient` / `AiUsageStore`；支持原序 `loadWithFallback` 回显与重映射回退提示、「AI 分析本题 / 重新分析本题」流式思维链预览、请求快照安全落库（防返回/完成笔记后串题或丢失）、以及「问 AI / 继续追问」多轮追问历史（展开/收起、流式预览、Markdown/LaTeX 渲染）；遵循「启用题目页 AI 分析」开关，关闭时隐藏操作入口但继续只读保留已缓存记录。
- [x] **阶段三（笔记本页面与设置同步）**：`pages/NotebookPage.ets` 在详情页题目卡片下方挂载 `AiSingleQuestionPanel`，并在返回列表和「完成笔记」前清除输入框焦点；`pages/AiSettingsPage.ets` 同步更新开关说明文案。
- [x] **阶段四（回归测试、构包与 WideFoldM4 实测）**：扩充 `test/harmony-parser-regression/ai-client.mjs`（验证练习乱序缓存回落到笔记本原序、笔记本重分析精确命中与双端追问历史互通）；同步版本 `0.9.59-harmony` / 69（`app.json5` / `QuizWidgets.ets` / `CHANGELOG.md` / `docs/harmony/移植进度.md`）；全量 21 项鸿蒙 Node 自检、`devecocli check arkts`（49 文件 0 error）、`build-hap.ps1` 构建归档（`apps/harmony/dist/haps/Misaka-Quiz-0.9.59-harmony-69-unsigned.hap`）与 `git diff --check` 通过；WideFoldM4（展开横屏护眼/暗色/浅色三主题）实测通过：笔记本详情渲染「切换 AI 配置」「重新分析本题」「AI 参考分析」与「问 AI 记录（3）」（含表格/公式/代码 Markdown）、开启/收起追问输入框并输入文本、「切换 AI 配置」弹窗、历史「收起/展开」、关闭「启用题目页 AI 分析」开关后隐藏操作按钮但保留只读缓存展示、以及「完成笔记」正常移出；测试后已还原模拟器原存档/缓存/配置/设置并核验 4 份文件 SHA-256 完全一致。
- [ ] 未执行项：真机未测（未签名包仅验证模拟器）、在线真实 AI 接口 200 响应与在笔记本页真实发起流式请求落盘未实测（因配置校验仅允许 `https://` 且不消耗真实 API Key，已由 Node 模拟流式客户端与预置缓存及代码路径覆盖）、WideFoldM4 折叠竖屏未单独实测。

## 已完成：鸿蒙版「问 AI」与单题 AI 解析跨场景共享及多页翻看（`0.9.58-harmony` / 68，2026-12-15）

- [x] **阶段一（缓存键分层与旧数据兼容）**：升级 `ai/AiSingleQuestionCacheCodec.ts` 与 `ai/AiSingleQuestionCache.ets`：「问 AI」改为按题目级键（`singleQuestionAiQuestionKey`：`bankId + question.id + 题目指纹`）完全共享，旧版分散在多作答/乱序 5 元组键下的对话历史加载时自动合并去重并推断乱序记录 `displayOrder`（`displayOptionOrderCode` / `formatDisplayOrderDiffNote`）；单题 AI 解析新增 `loadWithFallback`（O(1) 二级索引 `latestEntryKeyByQuestionKey`：优先精确匹配当前作答，未命中时回退显示本题最新缓存并自动重映射 `optionAnalyses`、单/多选纯字母 `suggestedAnswer` 与 `cachedUserAnswerDisplay`）与 O(1) 卡片摘要 `summary()`。
- [x] **阶段二（共享查看组件与全入口接入）**：新增 `pages/common/AiQuestionCacheView.ets`（`AiSingleAnalysisCard`、`AiTurnCard`、`AiQuestionCacheSheet`、`aiCacheSummaryLabel`），零内联色、全量适配浅色/暗色/护眼三主题；接入 `PracticePage.ets`（提交或背题后自动展开历史「问 AI 记录」支持收起/展开，保留「继续追问」输入并记录乱序提示，严格保持防剧透与切题隔离、不翻转整页 `tick`）、`FavoritePage.ets` 与 `WrongBookPage.ets`（列表卡片条件展示「AI 记录」入口，顶部稳定节点挂载 `AiQuestionCacheSheet` 规避双 `bindSheet` 冲突，从两页进入做题或背题无缝互通）。
- [x] **阶段三（自检、构包与 WideFoldM4 实测）**：扩充 `test/harmony-parser-regression/ai-client.mjs` 与 `session-core.mjs`；同步版本 `0.9.58-harmony` / 68（`app.json5` / `QuizWidgets.ets` / `CHANGELOG.md` / `docs/harmony/移植进度.md`）；全量 21 项鸿蒙 Node 自检、`devecocli check arkts`（0 error）、`build-hap.ps1` 构建归档（最终包 `apps/harmony/dist/haps/Misaka-Quiz-0.9.58-harmony-68-unsigned-2.hap`）与 `git diff --check` 通过；WideFoldM4（展开横屏护眼与暗色主题）实测通过：收藏夹/错题本列表仅对有缓存题显示「AI 记录」入口、共享半模态完整渲染乱序重映射解析与含 Markdown 表格/公式/乱序提示的「问 AI」记录且不与「按分组/错题范围」弹窗冲突；错题本「打开本题」在普通练习提交前严守不剧透、提交后（含不同随机乱序）自动展示回退分析与「问 AI 记录（2）」（含收起/展开与继续追问输入框）、背题模式即时展示；测试后已还原模拟器原存档/缓存/配置/设置并核验 SHA-256 一致。
- [ ] 未执行项：真机未测（未签名包仅验证模拟器）、在线真实 AI 接口 200 响应与发送新追问真实流式落盘未实测（由预置缓存与 Node 模拟并发流式测试覆盖）、`WideFoldM4` 折叠竖屏未单独实测。

## 已完成：鸿蒙 AI 解析与题目公式/Markdown 显示修复（`0.9.57-harmony` / 67，2026-12-15）

- [x] **阶段一（LaTeX 格式化核心）**：新增纯 TS 模块 `state/LatexDisplayFormatter.ts`（单遍词法命令匹配、大小写希腊字母、重音、分式根式、上下标与环境，内置货币与 `snake_case`/行内代码防误伤），新增 `test/harmony-parser-regression/latex-display.mjs` 全通。
- [x] **阶段二（Markdown 解析与原生渲染）**：升级 `ai/AiAnswerMarkdown.ts`（分隔线、块级公式、围栏代码、行内代码、引用块、斜体/粗斜体/删除线、嵌套列表、链接、表格公式内 `|` 防护与 `<br>`、内容哈希 block key、以及融合 `aiAnalysisParagraphs` 超 100 字分段能力的 `parseAiAnalysisMarkdown`）与 `pages/common/AiAnswerMarkdownView.ets`（全令牌三主题适配），扩充 `test/harmony-parser-regression/ai-answer-markdown.mjs` 全通。
- [x] **阶段三（全量界面接入）**：接入 `PracticePage.ets`、`QuizWidgets.ets`、`BankListPage.ets`、`ImportPage.ets`、`ExamPage.ets`、`QuestionSearchPage.ets`、`BankDetailPage.ets`、`FavoritePage.ets`、`WrongBookPage.ets`、`NotebookPage.ets`、`RecordDetailPage.ets`、`ExamResultPage.ets` 只读展示位，编辑输入框与本地缓存原文保持不动。
- [x] **阶段四（回归测试、构包与 WideFoldM4 实测）**：同步版本 `0.9.57-harmony` / 67；13 项鸿蒙 Node 自检、`devecocli check arkts`（47 文件 0 error）、`build-hap.ps1` 构建归档（`apps/harmony/dist/haps/Misaka-Quiz-0.9.57-harmony-67-unsigned.hap`）与 `git diff --check` 通过；WideFoldM4（展开横屏护眼/浅色/暗色三主题 + 折叠竖屏暗色 + `BankDetailPage`）实测通过（核对两张用户截图全部公式与 `---` 分隔线、Q2 超百字 3 段智能拆分、Q3 `cases` 与 `$50-$100` 货币保护、扩展 Markdown 全语法）；已清除测试缓存与临时密钥并还原原存档/配置/设置（SHA-256 校验一致）。
- [x] **阶段五（第二轮全量实机补测，基于合入后的 `0.9.59-harmony` / 69，2026-12-15）**：`WideFoldM4` 重测并补齐第一轮未点开的页面：收藏夹/错题本列表卡与共享 `AiQuestionCacheSheet`（解析、表格与 3 轮追问）、笔记本列表与详情 3 轮对话/代码/引用/含竖线表格、`PracticePage`「✎ 编辑」快速编辑 `TextArea` 保留原始 `$...$` 未格式化、跨库 `QuestionSearchPage` 搜 `0.05` 展开态公式、题库管理 `AI 题库分析` 弹窗、`ExamPage` → 交卷 `ExamResultPage` → `RecordDetailPage`、以及 `ImportPage` 粘贴解析预览格式化 vs 编辑框保留 raw LaTeX；同时全量重跑 `22` 项鸿蒙 Node 自检、`devecocli check arkts`（49 文件 0 error）与 `git diff --check` 通过；测试后已完整写回原 4 份设备文件并核验 SHA-256 一致，冷启动恢复 `预防医学 章节小测`（6 库）后正常停机。
- [ ] 未执行项：真机未测（未签名包仅验证模拟器）、在线真实 AI 接口 200 响应未实测（由预置本地单题缓存复现，题库 AI 报告六大板块因设备无预置 `ai_cache.json` 未做在线生成实测，已由静态代码与 `ai-answer-markdown.mjs` 覆盖）、`apps/web` 按范围规则未修改。

## 已完成：鸿蒙版最近 5 场练习进度保护（`0.9.56-harmony` / 66，2026-12-14）

- [x] **阶段一（现状核对）**：核对协作文档、鸿蒙 `0.9.55-harmony` / 65、Android `QuizRepository.kt` 基准、全部练习入口与云同步 V4 队列；保留工作区既有 Web/sync 改动；确认本机无 Go 工具链。
- [x] **阶段二（纯逻辑与快照）**：新增 `state/PracticeRetention.ts`（`MAX_SAVED_PRACTICES = 5`、`hasSubmittedAnswer`、`snapshotLastActiveAt`、`computeSavedRetention`、`selectAccountPractices`）；扩展 `PracticeSessionCore.ts` 的 `lastActiveAt`、`isCurrent`、`observeActiveAt`、切换事务抑制与旧存档兼容；`session-core.mjs` 补齐 S01–S15 全通。
- [x] **阶段三（本地自动暂存与回滚）**：`QuizRepository.ets` 建立统一练习启动事务 `runPracticeTransaction`、`startPractice`、`startSequentialPractice` 与 `resumeSavedPractice(sessionId)`，接入普通/顺序/错题/收藏/今日复习/单题入口，优化 `deleteBank`（仅清理引用被删题库的会话）与 `applyBackupImport`（合并导入保留有效练习）；`repository.mjs` 补齐 R01–R24 全通。
- [x] **阶段四（云同步保留与独立自动淘汰）**：扩展 `CloudCodec.ts` / `CloudQueue.ts` / `CloudSync.ets` 支持 `lastActiveAt` / `isCurrent` 头部同步、全账号唯一当前练习选择、`PracticePage` 本机现场保护（`deferredPracticeSession` + `parked`）以及与普通编辑队列分离的独立自动清理批次（`flightIsCleanup`、`buildCleanupPlan`、`applyCleanupAck`，409 撤销重算、同操作编号重试、防旧设备复活）；`cloud-sync.mjs` 补齐 C01–C20 及 8 项服务端不变量校验全通。
- [x] **阶段五（界面优化与模拟器实测）**：`Index.ets` 移除开始新练习结束弹窗并改用列表卡片展示暂存练习（`X/5`、标题省略号、题号、时间、按 `sessionId` 恢复及失效/损坏提示），`PracticePage.ets` 接入 `setPracticePageActive` / `leavePracticePage`，`WrongBookPage.ets` / `FavoritePage.ets` 增加防连点；WideFoldM4（展开横屏浅色/护眼/暗色）与 PhoneAPI26（窄屏竖屏超长题库名省略）实测场景 A–F 全部通过，两台模拟器原存档与设置还原后 SHA-256 均与测试前一致。
- [x] **阶段六（性能验证、版本同步与归档）**：5 组规模性能基准通过（6 场 × 1000 题存档 2.33 MB、冷启动 10.3 ms、恢复 13.1 ms、切换增量仅 1704 B 且不重传 `sheet:`）；同步 `0.9.56-harmony` / 66（`app.json5` / `QuizWidgets.ets` / `CHANGELOG.md` / `docs/harmony/移植进度.md`）；18 项鸿蒙 Node 自检、`devecocli check arkts`（0 error）、`build-hap.ps1` 归档（`apps/harmony/dist/haps/Misaka-Quiz-0.9.56-harmony-66-unsigned.hap`）与 `git diff --check` 通过。
- [ ] 未执行项：本机未安装 Go，未跑 `apps/sync` `go test -run TestHarmonyQueues` 真实回环测试；未测两台真机与线上云服务；未测 WideFoldM4 真折叠动作（窄屏竖屏由 PhoneAPI26 补验）。

## 已完成：鸿蒙版更新同步至 Web 版（六阶段全部完成，`v0.8.5-web`）

- [x] **阶段一（`v0.8.0-web`，2026-12-14）**：只读提取鸿蒙 54 个纯 `.ts` 模块至 `apps/web/js/harmony-core.js`（跳过 `HandbookImport.ts` / `HandbookIndex.ts`）；新增 `apps/web/js/web-storage.js`（IndexedDB `misaka_quiz_web_db` 持久化 + `localStorage` 首次迁移 + 纯 JS STORE ZIP 打包器）；新增 `apps/web/js/web-state-adapter.js`（保留 `Option.analysis`、接入鸿蒙 `AnswerJudge` 与 `JudgeResultRepair` 修复历史判断题误判、同组重命名撞名后缀与删库级联清理、v3 ZIP/JSON 完整备份双向互通）；局部挂载 `apps/web/index.html`、`apps/web/app.js` 与 `.github/workflows/pages.yml`（`branches: [Harmony]`）。
- [x] 阶段一验证：Node `node tools/build-web-core.mjs` 生成 54 个模块并全部 `load` 通过；`node test/web-regression/phase1-storage-and-backup.mjs` 通过（IndexedDB 模拟迁移与落盘、`Option.analysis` 保留、反向判断题判分与历史误判自动修复、同组重命名与级联删库、Web ↔ 鸿蒙含 PNG/逐项解析/待做笔记/斩题/顺序进度 v3 ZIP 双向合并与覆盖互通）；临时本地静态服务浏览器实测首页启动、版本标签、`#save-all-btn` 数据库保存提示、`#export-all-zip-btn` 导出 v3 ZIP（307,364 字节，0 控制台错误）；`git diff --exit-code apps/harmony test/harmony-parser-regression` 输出为空。
- [x] **阶段二（`v0.8.1-web`，2026-12-14）**：新增 `apps/web/js/web-importer-p2.js`（`MisakaWebImporter`，桥接鸿蒙 `QuizImportParser` / `XmlDecoders` / `ExcelQuestionTableParser` / `DualFileMerger`，实现 A3/B1 展开、选项数组独立克隆、`Option.analysis` 与原字符串题号保留、DOCX/XLSX 解码、10 题标准示例与导入区单/双文件拖拽）；`apps/web/index.html` 与 `apps/web/app.js` 接入单/双文件导入、`loadSample()`、表格 `A项解析` 等列解析、`#edit-modal` 逐项解析动态编辑区及「总解析」标签、`stripImportAnalysis` 清空选项解析与确认导入/二次编辑题号保留。
- [x] 阶段二验证：`node --check apps/web/js/web-importer-p2.js` 与 `node --check apps/web/app.js` 通过；`node test/web-regression/phase2-parser-parity.mjs` 通过（39 个基准回归样本 100% 匹配、11 题 A3/B1 分卷跨卷同号与 B1 `options[]` 隔离 + 双文件合并、`docs/标准题库格式示例/标准题库格式示例.docx` 真文件与 10 题示例 10 题/10 答案/0 警告完全对齐、XLSX/CSV 逐项解析列识别、`CodeLikeTextGuard` 代码防误判、UI/版本校验）；临时本地静态服务浏览器实测 10 题示例一键填入/识别、A3/B1 B1 第 9/10 题各自逐项解析独立回显与保存、切换 `blank` 后 `#edit-option-analyses-wrap` 彻底隐藏且常态不显示拖拽提示条、创建 10 题新题库（0 控制台错误）；`phase1-storage-and-backup.mjs` 与 `git diff --exit-code apps/harmony test/harmony-parser-regression` 通过。
- [x] **阶段三（`v0.8.2-web`，2026-12-14）**：新增 `apps/web/css/misaka-v2.css`（全 CSS 变量，零硬编码白底）与 `apps/web/js/web-practice-exam-p3.js`（`MisakaWebSession`，复用鸿蒙 `OptionShuffle` / `QuestionSplitLayout` / `AnswerJudge` / `PracticeData` / `PendingNotes`），挂载 `apps/web/index.html` 与 `apps/web/app.js`；补齐刷题偏好（即时/批量与每组题数、背题模式、斩题模式、练习/考试独立选项乱序与升序答案及逐项解析跟随、自动下一题及查看解析防呆取消）、`state.practiceSession` 退出保留现场 vs 结束仅结算已判题、首页「继续训练（X / Y）」与最多 10 场暂存切换、顶栏整数正确率（向下取整）、快速编辑与双 `<span>` 对齐笔记/收藏工具栏、判题原地更新不跳滚动条、练习与考试共用横屏可拖动分栏答题卡（`<80px` 吸附收起、列数与行锚点滚动补偿、窄屏自动切抽屉）、`PageUp`/`PageDown` 翻页、考试配置记忆与仅文本刷新的倒计时、成绩页「只看错题」与逐项解析。
- [x] 阶段三验证：`node --check apps/web/js/web-practice-exam-p3.js`、`node --check apps/web/app.js` 与 `node test/web-regression/phase1-storage-and-backup.mjs`、`phase2-parser-parity.mjs`（同步动态版本断言）、`phase3-session-and-split.mjs` 三套回归全过；本地静态服务 + Playwright 无头 Edge 实测 `1280×820` 横屏双栏 `300px/6列`、分隔条拖拽缩至 `200px/3列`→左拖吸附收起→拉手恢复 `300px`、笔记在收藏左侧且双 `<span>` 对齐、判题原地更新不重建题干节点、翻回已答题恢复反馈、`PageUp`/`PageDown` 翻页、`430×840` 窄屏抽屉在扩回横屏时自动收起、退出保留现场→页面刷新 IndexedDB 冷启动恢复「继续训练（5 / 10）」→结束结算清横幅、考试双栏与倒计时仅更新文本不重建 DOM 及成绩页「只看错题」（0 运行时异常，仅原有可选 `/libs/mathjax/tex-mml-chtml.js` 404）；`git diff --check` 与 `git status --porcelain apps/harmony test/harmony-parser-regression` 输出为空。
- [x] **阶段四（`v0.8.3-web`，2026-12-14）**：新增 `apps/web/js/web-lists-search-p4.js`（`MisakaWebLists`，复用鸿蒙 `PendingNotes` / `QuestionSearch` / `WrongBookOps` / `BankGroups` / `AnswerJudge`），补充 `apps/web/js/web-practice-exam-p3.js`（`startCustomPractice`、单题背题覆盖与记笔记角标刷新）与 `apps/web/css/misaka-v2.css`（全 CSS 变量，零硬编码白底），局部挂载 `apps/web/index.html`、`apps/web/app.js` 与 `CHANGELOG.md`；补齐待做笔记本（`#notebook`，按加入升序、缺号补题库位、原地完成与侧栏/首页角标同步）、错题本/收藏夹独立两级范围选择器（`wrongBookScope` / `favoriteScope`，左箭头展开二级库、未分组严格隔离、不改首页练习与考试范围）、五题型胶囊、错题背题允许已掌握、全页搜索与原筛选开练严格隔离及切页清空搜索词、40 条/块 `IntersectionObserver` 按需渲染与单题原地刷新、题库管理搜索/分组批量移动重命名解散与全量题库详情（含已斩题恢复）、独立跨库「搜题」（`#search`，四字段含逐项解析）及学习记录单条删除与完整明细「只看错题」。
- [x] 阶段四验证：`node --check` 语法检查通过；`node test/web-regression/phase1-storage-and-backup.mjs`、`phase2-parser-parity.mjs`、`phase3-session-and-split.mjs`、`phase4-notes-search-lists.mjs` 四套回归全绿；本地静态服务 + Playwright 无头 Edge 实测 1,000 题模拟数据：错题本/收藏夹切页首屏仅渲染 `40` 张卡片（含点击切换耗时 `109ms` / `47ms`）、点击追加至 `80` 张、单题标记已掌握原地移除不重建其余卡片、全页搜「阿莫西林」命中 B 组已掌握且横幅明确保持原筛选范围 `299` 道、切页自动清空搜索词、待做笔记本按 `17. 测试题17` / `2. 测试题2` 顺序展示且完成第一条后仍显示 `2. 测试题2` 并同步侧栏角标 `2 -> 1`、跨库搜题命中逐项解析、题库详情一键恢复已斩题、学习记录完整明细「只看错题」筛选（0 页面异常）；`git diff --check` 与 `git status --porcelain apps/harmony test/harmony-parser-regression` 输出为空。
- [x] **阶段五（`v0.8.4-web`，2026-12-14）**：新增 `apps/web/js/web-ai-suite-p5.js`（`MisakaWebAI`，直接复用鸿蒙全部 11 个纯逻辑 AI 模块：`AiProfiles` / `Gemini` / `AiCodec` / `AiPrompts` / `AiSse` / `AiSuggestions` / `AiTypes` / `AiSingleQuestionCacheCodec` / `AiAnswerMarkdown` / `AiAnalysisParagraphs` / `AiUsage`），补充 `apps/web/css/misaka-v2.css`（全 CSS 变量，零硬编码白底），局部挂载 `apps/web/js/web-practice-exam-p3.js`、`apps/web/index.html`、`apps/web/app.js` 与 `CHANGELOG.md`；补齐 AI 多配置与独立密钥存储（IndexedDB `kv['ai_profiles']`/`kv['ai_secrets']`，旧单配置自动无损迁移）、Gemini 原生协议/模型列表限高弹窗/动态思考强度（2.5 预算 & 3+ 等级）、全局 6 项功能开关与 3 项限额、统一 SSE 流式传输与停滞看门狗（Watchdog）及 28px 固定高度单行思考尾迹、练习页单题 AI 错因分析（独立「AI 总解析」标题、来源模型与一致性徽标、超 100 字智能分段不拆公式、逐项理由、切题快照隔离、重分析失败保旧缓存）与「问 AI」多轮追问 XSS 安全原生 Markdown 渲染、导入页 AI 三件套（核对建议卡一键采纳/补解析/重构原文）与 `#edit-modal` 单题 AI 补解析、题库管理多选顺序流式「AI 分析题库」六段式报告与知识点关联图谱、以及按月实报「Token 用量统计」每日趋势与四维交叉下钻排行。
- [x] 阶段五验证：`node --check apps/web/js/web-ai-suite-p5.js` 通过；`node test/web-regression/phase1-storage-and-backup.mjs`、`phase2-parser-parity.mjs`、`phase3-session-and-split.mjs`、`phase4-notes-search-lists.mjs`、`phase5-ai-suite.mjs` 五套回归全绿（含旧配置迁移、Gemini 思考强度与 `geminiBody`、`AiSse` 跨块半行/坏行/单行预览、单题缓存隔离/重分析保旧/并发追问乱序按 ID 回填/删库清缓存、Markdown 防 XSS 与公式不拆断分段、OpenAI/Gemini 实报 `AiUsage` 四维交叉统计）；本地模拟 SSE 服务 + Playwright 无头 Edge 实测 Gemini `2.5-flash` 思考档位动态联动、配置保存、练习判题后流式单题分析（3 段智能分段保留 `$a+b=c。d=1$` 公式与来源模型徽标）、「问 AI」追问渲染 GFM 表格且 `<img onerror>` 零 XSS 泄露、Token 统计弹窗实报汇总（总 `400` / 输入 `240` / 输出 `160` / `2` 次调用，0 页面异常）；`git diff --check` 与 `git status --porcelain apps/harmony test/harmony-parser-regression` 输出为空。
- [x] **阶段六（`v0.8.5-web`，2026-12-14）**：新增 `apps/web/js/web-theme-appearance-p6.js`（`MisakaWebTheme`）与 `apps/web/js/web-cloud-sync-p6.js`（`MisakaWebCloud`），只读复制鸿蒙 3 张重绘版 Misaka WebP 素材（`illus_splash.webp` / `illus_splash_wide.webp` / `illus_me.webp`）；在 `styles.css` 与 `misaka-v2.css` 落地浅色/暗色/护眼三套视觉主题（21 个核心语义色令牌 100% 对齐鸿蒙）、`<head>` 同步读 `localStorage` 防白屏闪烁（FOUC）与 `<meta name="theme-color">` 同步、顶栏/侧栏快捷切换、刷题字号缩放（88%/100%/114%/128%）、紧凑选项、Misaka 插画与开屏开关及简洁关于卡片；完整接入私人云同步 V4（复用 `CloudCodec` / `CloudQueue` / `PracticeData`，设备凭证独立存 IndexedDB `kv['cloud_token_*']`，支持 SHA-256 题图去重、首页 `#home-cloud-bar-p6` 状态条与远端练习接续/冲突处理、换号拦截与首次合并前备份，并修复 `WebCloudTransport` `fetch` 绑定与主题切换立即刷盘）；`apps/sync/` 新增 `SYNC_CORS_ORIGIN` 环境变量支持浏览器 CORS、Caddy 同域托管注释及 `TestCORS` 单元测试。
- [x] 阶段六验证：`node --check apps/web/js/web-theme-appearance-p6.js` / `web-cloud-sync-p6.js` / `app.js` 语法检查通过；阶段一～阶段六全量 Node 回归（`phase1-storage-and-backup.mjs` 至 `phase6-theme-and-cloud.mjs`）全部通过；本地静态服务 + 模拟 V4 同步服务 + Playwright 无头 Edge 实测通过（版本号 `v0.8.5-web` 对齐、顶栏 `light -> dark (#0E1627) -> eye_care (#EDE5DA)` 切换及刷新后保持 `eye_care` 且无 FOUC、设置页关闭 Misaka 模式生效 `.misaka-mode-off` 与字号缩放 `128%`、连接本地模拟 V4 同步服务确认合并登录并完成初次提交 `head=1`、设置页显示退出按钮 `#cloud-logout-btn-p6`、首页显示 `#home-cloud-bar-p6` 状态条与账号、全程 `pageerror = 0`）；`git diff --check` 与 `git status --porcelain apps/harmony test/harmony-parser-regression` 输出为空。
- [ ] 环境受限未执行项：本机未安装 Go 工具链（`go` 命令不可用），`apps/sync/` 下 `go test -v ./...`（含原有 `TestSync`/`TestEmptyUpgradeAndLimits` 与新增 `TestCORS`）待在具备 Go 环境或 CI 中补跑。

## 已完成：移除鸿蒙系统接续（2026-12-14）

- [x] 0.9.55-harmony / 65。移除系统注册、传输和接收页。保留旧版数据、分享导入、本机续答和私人云同步。
- [x] 共用方法移至 PracticeData.ts 和 ImageFiles.ets。repository.mjs 覆盖旧存档、分支、失败回滚、判题修复、笔记、分组和旧题图同步。
- [x] WideFoldM4 独立测试包验证暂存切换、答题卡跳题、快速编辑和冷启动续答。修复返回时练习进度和暂存列表未刷新的问题，复测通过。系统分享面板冷、热启动均预览 TXT 1 题，识别 1 个答案。取消后原练习仍在第 4 题。
- [x] ArkTS 6 个文件检查无错误，89 条警告。修订后复查 Index 无错误，85 条警告。10 项 Node 自检通过。云同步用内存双端和模拟网络，未测真机或线上服务。
- [x] 未签名 HAP 构建、包内清单、路由、字节码检查及归档哈希核对通过。最终文件为 Misaka-Quiz-0.9.55-harmony-65-unsigned-2.hap。

## 已完成：五个列表页搜索（2026-12-14）

- [x] 题库管理搜名称和分组，题库详情和笔记本搜原题。保留跨库搜题。
- [x] 收藏夹和错题本搜索全页。列表和练习范围分开，兼容按需加载。
- [x] 0.9.54-harmony / 64。主包构建并归档。自动化覆盖跨分组、已掌握、零命中和原筛选练习。
- [x] ArkTS 检查无错误。8 项 Node 自检通过，含 39 条解析回归。归档 `Misaka-Quiz-0.9.54-harmony-64-unsigned-3.hap` 与默认输出哈希一致。
- [x] WideFoldM4 独立包使用 1000 道模拟题。展开态验证五页搜索、取消收藏、标记掌握、完成笔记和已斩题恢复。错题搜索命中其他库的已掌握题，练习仍为原筛选的 3 题。折叠暗色验证题库搜索、详情定位、返回保留关键词和错题搜索。未测真机。

## 已完成：错题本和收藏夹打开速度（2026-12-14）

- [x] 0.9.53-harmony / 63。两页用 List 和 LazyForEach，缓存附近两项。复用筛选结果，单题操作局部刷新。练习使用全部符合条件的题目。
- [x] 搜索接入前独立构建。3 个 ArkTS 文件检查无错误，70 条警告。session-core、study-ops、theme-tokens、backup-roundtrip 通过。未签名 HAP 归档与构建产物哈希一致。
- [x] 手机和阔折叠展开态均验证筛选、空结果、100 道多选题进入练习和返回、取消收藏、标记掌握和移出错题。阔折叠验证收藏快滑到第 300 题。掌握和移出后，错题开练显示 1 / 298。
- [x] 手机上从 1000 道错题筛出 333 道多选，快滑到底后显示原题号 996 和 999。阔折叠错题滑动途中切到了并行测试包，该次未验到末尾。

独立测试包用同一组模拟题，错题开启智能复习。每项重复 5 次。从首页发起路由跳转开始，到返回按钮首次布局后主线程执行下一次定时回调为止。用这个时间估算首屏响应，未测物理触摸到屏幕显示的延迟。单位为毫秒，每格记中位数 / 最长时间。

| 场景 | PhoneAPI26 旧版 | PhoneAPI26 新版 | WideFoldM4 旧版 | WideFoldM4 新版 |
| --- | --- | --- | --- | --- |
| 30 道收藏题 | 138 / 151 | 65 / 101 | 114 / 135 | 62 / 80 |
| 30 道错题 | 230 / 306 | 59 / 66 | 204 / 229 | 47 / 67 |
| 300 道收藏题 | 1197 / 1348 | 62 / 101 | 1102 / 1576 | 54 / 65 |
| 300 道错题 | 4196 / 10251 | 85 / 98 | 3878 / 8107 | 59 / 72 |
| 1000 道收藏题 | 15691.5 / 16424（2 次） | 63 / 1676 | 15536 / 17118（3 次） | 48 / 205 |
| 1000 道错题 | 无有效计时 | 59 / 78 | 无有效计时 | 50 / 59 |
| 300 道长解析收藏题 | 14994 / 16963 | 57 / 65 | 12807 / 13447（3 次） | 53 / 104 |

旧版为 0.9.52。部分大题量测试在计时结束前进程退出，表中只统计收到回调的样本，括号注明不足 5 次的数量。新版 70 次均完成。模拟器负载有波动，结果不代表真机。

手机模拟器 1000 道收藏题首轮有一次 1676 毫秒。单独重测 5 次为 96、71、74、73、64 毫秒。中位数 73 毫秒，最长 96 毫秒。未查明首轮慢响应的原因。

## 已完成：笔记本题号（2026-12-14）

- [x] 0.9.52-harmony / 62。列表和详情在题干前显示原题号。缺号时用该题在题库中的位置。保留笔记加入顺序。
- [x] WideFoldM4 展开态独立测试包倒序加入两题。列表和详情分别显示「2.」和「017.」。完成第一条后仍显示「017.」。未测真机。
- [x] ArkTS 检查两份页面文件，0 错误、58 条警告。backup-roundtrip、theme-tokens、continuation 和 cloud-sync 内存测试通过。PowerShell 7 构建成功，未签名 HAP 归档与构建产物哈希一致。

## 已完成：按版本保留鸿蒙 HAP（2026-12-14）

- [x] 构建入口会在 DevEco 覆盖默认产物前先归档已有文件，再归档成功构建的 HAP。归档按包内版本命名。
- [x] 当前 0.9.51-harmony / 61 未签名包已归档。DevEco 构建及 `hap-archive.ps1` 通过。回归覆盖相同内容复用、同版本不同内容编号、不同版本保留旧包。

## 已完成：微调笔记铅笔图标（2026-12-14）

- [x] 0.9.51-harmony / 61。铅笔下移 0.75 vp。WideFoldM4 折叠竖屏复测四种组合。和 0.9.50 同题截图相比，铅笔相对星标下移 2 像素。按笔画与背景色差加权，默认状态两按钮整体重心相差约 0.1 像素。
- [x] ArkTS 两文件检查无错误，有 78 条警告。未签名 HAP、theme-tokens、session-core、continuation 和 git diff --check 通过。未测真机。

## 已完成：练习页笔记和收藏对齐（2026-12-14）

- [x] 0.9.50-harmony / 60。拆开图标和文字，笔记在左，收藏在右。保留点击区域和分行规则。
- [x] WideFoldM4 独立包复测。折叠竖屏四种组合中文上沿一致，默认状态的笔记和收藏均为 y=229–266。展开横屏同时选中时文字和图标中心均为 y=310.5。未测真机。
- [x] ArkTS 两文件检查无错误，有 78 条警告。未签名 HAP 构建、theme-tokens、session-core 和 continuation 通过。

## 已完成：已有 V4 的笔记同步升级交接（2026-12-14）

- [x] 对照 0.9.48，运行代码仅增加 note: 类型。已打包 Linux amd64 预编译程序和 V4-UPGRADE.md。文件为 apps/sync/misaka-sync-0.9.49-linux-amd64.zip，SHA-256 为 `93dd7dea5489846428e8b8db88e0c540609f2de6b2c4767013fdd0c94060eb6e`。
- [x] 校验 ZIP、所有归档文件摘要和 ELF 架构。六段 Bash 语法检查通过。临时 SQLite 验证版本 4 可通过、版本 0 被拒绝。未连接线上服务器，未实测 Docker 切换。

## 已实现：鸿蒙待做笔记（2026-12-14）

- [x] 0.9.49-harmony / 59。按最新要求，练习页笔记在收藏左侧。首页第二行是收藏夹和笔记本，第三行是学习记录。待办按最早加入优先，详情读取原题，完成即移出。
- [x] 本机原子保存，完整备份可恢复。同步服务与客户端支持逐题增删、离线重试和冲突选择。旧服务拒绝时保留原批次。未部署。
- [x] 11 组 Node 自检通过。覆盖普通、批量、背题、收藏与错题练习、跨库同号、编辑、删除、保存失败和备份。Go 4 组测试通过，含 SQLite 与两份客户端队列联调、账号隔离。go vet、依赖验证和 Linux amd64 构建通过。
- [x] ArkTS 检查 9 个文件无错误，有 116 条警告。未签名 HAP 构建通过。WideFoldM4 独立包用内置题库验证折叠竖屏、展开横屏、浅色及暗色。斩题和编辑同时开启。滚动后切换笔记不改变题目位置和答案。完成后从 15 题变为 14 题，保留列表位置。
- [ ] 两台真机和线上服务未验。旧服务拒绝使用 HTTP 替身验证。

## 已实现：多账号云同步 V4（2026-12-14）

- [x] 服务端按账号隔离，管理员管理账号。保留 V3 数据并显式指定归属。
- [x] 鸿蒙改用账号密码，首次合并确认，退出和失效后保留离线队列。版本 0.9.48-harmony / 58。
- [x] 11 组 Node 回归、Go 校验和静态检查、4 组 Go 测试、鸿蒙 ArkTS 五文件检查和未签名 HAP 构建通过。已校验 Linux amd64 升级包及交接文档。
- [x] WideFoldM4 独立包和本机 Go 服务通过展开横屏、账号键盘、折叠竖屏、取消合并及 393 题首次上传测试。禁用再启用账号，失效期间判错一题后强制停止。重启保留第 1/20 题，重新登录补传，重复同步未多计。
- [x] 用户确认已按之前的 V4 方案部署。未独立验证生产 HTTPS、Docker 切换、两台真机的互通、延迟、耗电和大题库性能。

## 已实现：私人云同步 V3（2026-12-14）

- [x] 0.9.47-harmony / 57。Go、SQLite 服务，设备配对、增量同步、图片、每日备份和 Compose。保留系统接续和既有 Token 用量工作。
- [x] 鸿蒙持久队列、判题上传、草稿、冲突保留、首页同步与跨设备继续。11 组 Node 回归、Go 依赖校验、静态检查、服务端和双队列联调通过。Linux amd64、鸿蒙 HAP 构建通过。8 个 ArkTS 文件检查无错误，有 107 条警告。
- [x] WideFoldM4 展开横屏、折叠竖屏和两个独立测试包验证。测试包用回环转发接入临时 Go 服务。断开服务后判题立即强制结束，重启保留第 2/5 题和两道错题。恢复后补传，另一个包接着答到第 3 题。复测远端进度更新两次核对，旧现场没有新建云端分支。
- [x] 据 V3 服务器部署报告，公网 HTTPS 和 Docker 已验证。双真机延迟、耗电及大题库性能仍待验。

## 进行中：鸿蒙 Token 用量（2026-12-13）

- [ ] 接入实报用量、按月本机存储和清除。导入单列，服务商按主机名区分。
- [ ] 在「我的」新增统计页，支持每日趋势、四类排行和交叉筛选。
- [ ] 运行 Node 回归、构建和 WideFoldM4 折叠及展开验收，更新版本和交接。

## 已完成：鸿蒙 Gemini 思考强度（2026-12-13）

- [x] 0.9.45-harmony / 55。补齐 latest 别名和版本模型的档位识别。思考强度随配置保存和切换。
- [x] 追加客户端回归。模拟重新加载配置和解析中切换，核对普通请求、单题解析、追问交给 HTTP 层的思考参数。十组 Node 自检通过。仅补测试，未调用在线接口。
- [x] ai-client、theme-tokens、session-core、构建和差异检查通过。两个 ArkTS 文件检查无错误，有 50 条警告。已核对未签名 HAP 版本和网络权限。
- [x] WideFoldM4 用模拟列表验证展开时保存「最低」并切回配置，换模型恢复默认。折叠时验证「高」、语音模型默认和 2.5 Flash 的「关闭」。独立测试包已卸载。真机和在线接口未测。

## 已完成：鸿蒙练习页 AI 总解析排版（2026-12-13）

- [x] 0.9.44-harmony / 54。练习页 AI 总解析独立显示标题。截图原文分成三段，保留 AI 原文和缓存。
- [x] ai-analysis-paragraphs、ai-client、session-core、theme-tokens 和构建通过。ArkTS 检查无错误，66 条警告。已核对未签名 HAP 的版本。
- [x] WideFoldM4 独立测试包使用模拟 AI 结果。展开和折叠分别检查浅色、深色和护眼模式。切题回到题首，返回原题恢复缓存，重新分析保持滚动位置。测试包已卸载。真机和在线接口未测。

## 已完成：鸿蒙「选择模型」长列表滚动（2026-12-13）

- [x] 0.9.43-harmony / 53。WideFoldM4 展开、折叠均复现。移除两个 AI 选择弹窗内多余的 Scroll。
- [x] 独立测试包用 40 个模拟模型验证折叠时滑到底再回到顶部，展开时选中最后一项并回填。另将练习页配置弹窗放在测试入口，确认能滑到最后一套配置。测试包已卸载。
- [x] ai-client、session-core、theme-tokens、差异检查和构建通过。三份 ArkTS 文件检查无错误，有 67 条警告。已核对 HAP 版本。真机和在线接口未测。

## 已完成：鸿蒙 Gemini 与 AI 多配置（2026-12-13）

- [x] 0.9.42-harmony / 52。Gemini 接入原生普通请求、流式请求和模型列表。地址默认官方，可修改和恢复。配置与密钥分开保存，旧版单配置自动迁移。
- [x] 设置页和练习页可全局切换。题库队列固定使用启动时的配置。相同题目和作答保留解析与问答，新增来源模型。
- [x] 八组 Node 回归、差异检查、八个文件的 ArkTS 检查、DevEco 构建通过。ArkTS 有 86 条警告。已核对未签名 HAP 版本和网络权限。
- [x] WideFoldM4 独立包使用测试密钥、固定模型列表与回复。验证迁移、修改地址、重启恢复、恢复官方地址、另存为、三种主题以及展开和折叠练习切换。切换前后题号和滚动位置不变，解析和回答分别保留原模型名。独立测试包已卸载。
- [ ] 真实 Gemini、其他在线接口和真机未验。

## 已完成：鸿蒙首页继续训练

- [x] 首页统计卡片下方显示当前练习的题号和总题数。点「继续训练」直接回到原题。保留新练习和考试入口。
- [x] 升至 `0.9.41-harmony` / 51。session-core、theme-tokens、两处改动的 ArkTS 检查、构建和差异检查通过。ArkTS 仍有警告。已核对未签名 HAP 中的版本。
- [x] WideFoldM4 独立测试包验证展开、折叠和三种主题。无练习时隐藏按钮。第 12 题退出、重启和切换题库后，原题和判分结果保留。翻题返回时显示 13/20。结束并重启后按钮消失。启动检查通过。原应用存档和设置的 SHA-256 未变。真机未测。

## 已完成：鸿蒙横屏可拖动分栏

- [x] 练习和考试共用横屏分栏手柄。向左拖到底收起，向右拉出。按宽度调整列数，两页共用上次松手的比例。
- [x] 升至 `0.9.40-harmony` / 50。八项 Node 自检、ArkTS 检查、构建和差异检查通过。ArkTS 有 149 条警告。已核对未签名 HAP 中的版本。
- [x] WideFoldM4 用 712 道模拟题验证三种主题、收起再拉开、上限、跳题和滑动切题。六列缩到三列后第 61 题仍在第一行。再收起并拉到八列，第 61 题也在第一行。重启后从考试进入练习，收起和八列两种状态都能恢复。
- [x] 考试在展开横屏、展开竖屏和折叠竖屏间切换，答案保留，倒计时继续。已恢复旋转锁定、存档和设置。两份文件的 SHA-256 与测试前一致。未测真机和拖动帧率。

## 已完成：鸿蒙练习和考试竖屏单栏

- [x] 练习和考试共用横屏且窗口宽度至少 540vp 的双栏条件。竖屏沿用手机布局。切换到双栏时收起弹出的答题卡。
- [x] 升至 `0.9.39-harmony` / 49。核对了未签名 HAP 版本。session-core、theme-tokens、ArkTS 检查和构建通过。仍有弃用等警告。
- [x] WideFoldM4 上两页都测了折叠竖屏、展开竖屏、展开横屏和答题卡跳题。练习保留作答和判题结果，考试已答数不变、倒计时继续。长题选 E 前后位置一致，下一题回到题首。已恢复模拟器旋转锁定，存档和设置还原后 SHA-256 一致。真机未测。

## 已完成：鸿蒙题库分组与分组练习

- [x] 支持批量和单库移组、改组名、解散、导入选组。普通练习、收藏、错题独立选范围。完整备份可带顺序进度。版本为 `0.9.38-harmony` / 48。
- [x] 修复未分组错题筛选和清空越界。八项 Node 自检、ArkTS 检查、DevEco 构建和差异检查通过。ArkTS 仍有弃用等警告。已核对未签名 HAP 版本。
- [x] WideFoldM4 展开态用六个模拟库测试。四库共 1085 题，切换单库显示 769 题。随机 20 题跨库，收藏与错题各练 4 题。清空未分组 2 条后，其余 4 条仍在。
- [x] 折叠态验证改长组名、收起、护眼主题、冷启动、导入 10 题到已有组、单库移组和解散。搜索、改名和 AI 面板可打开。还原存档和设置后 SHA-256 一致。真机和系统分享入口未实测。

## 已完成：接入展开态扩展开屏背景

- [x] 将已扩展的横图整理为独立 WebP。图片只含插画，给标题、进度条和加载提示留白。
- [x] 展开态用横图铺满开屏，折叠态沿用竖图。同步版本 `0.9.37-harmony` / 47。版本自检、ArkTS 检查和 DevEco 构建通过。已核对 HAP 内版本和两张开屏图。
- [x] WideFoldM4 实测展开和折叠冷启动。展开用横图铺满应用内容区，折叠用竖图。两态都只出现一套标题和进度条。真机未测。

## 已完成：重绘鸿蒙 Misaka 模式插画

- [x] 以原图为底图，将开屏和「我的」「关于」共用插画重绘为御坂美琴。按原图核对画风、姿势和构图。
- [x] 原位替换两张 WebP。ArkTS 检查、版本自检和 DevEco 构建通过。包内版本为 `0.9.36-harmony` / 46，两张图与源码文件一致，尺寸和透明格式符合要求。
- [x] WideFoldM4 折叠和展开实测开屏及「我的」「关于」插画。展开态完整显示人物和道具。关闭模式后，返回「我的」立即隐藏插画，「关于」也隐藏插画，冷启动跳过开屏。单独关闭开屏后仍显示页面插画。测试后恢复原设置。真机未测。

## 已完成：鸿蒙练习页顶栏显示正确率

- [x] 顶栏正确率按本轮已自动判分的题计算。版本和变更记录同步到 `0.9.35-harmony` / 45。
- [x] 会话自检、版本检查、ArkTS 检查和 DevEco 构建通过。已核对未签名 HAP 版本。
- [x] WideFoldM4 展开态续答显示 33%。新练习从 0% 即时更新到 100%。折叠后保留 100%，答错一题更新到 50%。原存档已还原，SHA-256 一致。真机未测。

## 已完成：练习判题后保留滚动位置

- [x] ArkTS 检查、DevEco 构建、会话回归和版本检查通过。WideFoldM4 滑到底部点 D，判题前后选项纵坐标相同。点下一题后回到题首。

## 已完成：保存鸿蒙练习页的 AI 提问

- [x] 按题目、选项顺序和本次作答保存每次提问。发送前先保存问题。完整回答按提问 ID 回填。
- [x] AI 回归覆盖连续提问、乱序返回、旧缓存升级、写入失败及删库清理。Markdown、版本一致性、ArkTS 和 DevEco 构建通过。未签名 HAP 内部版本为 0.9.33 / 43。
- [x] 独立测试包使用固定回复。WideFoldM4 连发两问，页面显示和实际缓存文件均匹配。PhoneAPI26 实测另一题不串记录，翻回、退出续答和强制停止后冷启动均读回两组问答。真机和真实 AI 服务未测。

## 并行任务：修复鸿蒙练习追问的 Markdown 显示

- [x] 把完整回答解析成原生段落、标题、列表和表格。生成中保留现有预览。
- [x] WideFoldM4 用固定流式回答验证展开和折叠。护眼主题下粗体和空表头显示正确，长单元格可换行。生成期间切题，迟到的回答留在原题。翻回原题后，历史回复也按 Markdown 显示。
- [ ] 真机和在线 AI 接口待实测。
- [x] 变更记入 0.9.32 / 42，已随并行的问答历史功能合入 0.9.33 / 43。Markdown、AI 客户端、会话、备份和版本一致性自检通过。ArkTS 检查与 DevEco 构建通过。

## 历史任务：修复鸿蒙判断题误判

- [x] 用同一规则解析判断题选项、判分和显示。AI 导入、采纳建议和快速编辑按实际选项保存。
- [x] 修正有原题和作答依据的旧记录、续答现场和错题次数。旧备份和旧接续包复用修正规则。
- [x] 同步版本 0.9.31-harmony / 41。16 项 Node 自检、ArkTS 检查及 DevEco 构建通过。
- [x] WideFoldM4 展开态验证续答、两次启动结果一致、错题本、练习红绿反馈与考试 4/4 分。旧考试测试记录由 0 分补至 2.5 分。原存档已还原并校验 SHA-256。
- [ ] 真机与用户实际题库待验收。

## 历史任务：鸿蒙练习页保留单题 AI 解析（2026-12-07）

- [x] 设计并实现单题 AI 解析本地缓存纯逻辑与原子持久化（`AiSingleQuestionCacheCodec.ts` + `AiSingleQuestionCache.ets`，存 `filesDir/misaka/single_question_ai_cache.json`，独立于题库原解析；按来源题库、题目内容、展示选项顺序、规范化作答匹配；多选按选项组合，填空保空位顺序；删库/清数据时同步清理）。
- [x] 接入鸿蒙练习页（含错题本、收藏夹进入）：进入、切题、提交、批量提交/翻组、续答自动读缓存，遵守普通答题提交前不提前显示规则；生成期间切题仍保存到原题且不串题；重分析仅在有效完整返回后覆盖，失败/断网/无效保留旧结果。
- [x] 版本升至 `0.9.30-harmony` / 40（顺延于 `0.9.28` 护眼主题与 `0.9.29` 翻页键之后）。10 项 Node 自检（含 `ai-client` / `session-core` / `theme-tokens`）、`devecocli check arkts`（0 error）与 `devecocli build` 通过，HAP 内部版本为 `40 / 0.9.30-harmony`。
- [x] WideFoldM4 展开态实测：同题翻回、提交前隐藏/提交后展示、退出续答、断网冷启动零自动请求、重分析失败保留旧结果、错题本与收藏夹进入及不同作答隔离均通过；测试后还原原 `state.json` 与 `misaka_settings`（SHA-256 一致）。因无可用真实 API Key，设备端缓存样本由 `AiSingleQuestionCacheCodec.ts` 生成写入，真实生成落库、乱序失效、编辑失效与切题收尾由固定响应在 Node 回归覆盖；真机与真实在线 200 接口尚未实测。

## 已完成：华为手写笔翻题（2026-12-08）

- [x] TestKit 模拟空鼠书写键与智慧键，确认方向键 2012 和 2013。接入练习和考试的切题操作。
- [x] 变更记入 0.9.29，合并后的 0.9.30 HAP 构建和版本校验通过。会话回归覆盖批量组边界。
- [x] WideFoldM4 展开和折叠通过练习双向翻题、首尾题、已答状态与弹窗检查。PhoneAPI26 通过考试翻题、首尾题、已选答案、答题卡和交卷确认检查。
- [ ] 配对真笔待验收。自动下一题与笔键同时到达的时序由代码处理，未单独做设备计时测试。

## 并行任务：鸿蒙护眼主题（2026-12-07）

- [x] 在外观页和「我的」主题菜单接入护眼配色。继承原深浅色偏好。
- [x] 护眼改动记入 0.9.28-harmony / 38。工作区随后升到 0.9.29-harmony / 39，合并后的 API 26 HAP 构建通过。
- [x] 主题对比度、偏好兼容和版本一致性检查通过。练习会话回归通过。
- [x] 手机模拟器实测两个入口、三主题即时切换和冷启动保留。练习页判分红绿与考试选中浅青通过截图核对。
- [x] WideFoldM4 外屏和展开态均显示护眼配色。截图核对上下系统边缘与页面同色。
- [x] 手机模拟器冷启动后打开「继续练习（2/2）」，回到第 2 题并显示护眼配色。

## 历史任务：逐项解析与题库示例（2026-12-07）

- [x] 为每个选项保存解析，接入题库导入、编辑、练习、复盘和 AI。
- [x] 更新十道题的 Word、PDF、Markdown 和内置题库，同步版本 0.9.26-harmony / 36。Word 和 Markdown 解析结果一致。PDF 已逐页检查。
- [x] 选择题乱序、编辑保存、备份和接续往返均通过回归。AI 响应用模拟数据验证。DevEco 构建通过，包内示例与 Word 一致。
- [x] WideFoldM4 展开态实测。原 B 项排到 D。提交 A 后显示正确答案 D。长解析可换行滚动。退出并冷启动后仍是已提交。应用内打开内置题库，预览显示 10 道题和 10 个答案。
- [x] 已恢复 WideFoldM4 原存档，SHA-256 一致。真机和真实 AI 接口尚未实测。
- [x] 鸿蒙 0.9.22 至 0.9.26 的源码、文档和回归检查已随 `34f8c57` 推送。GitHub 的 Harmony 与本地提交一致。

## 历史任务：新版标准题库示例（2026-12-07）

- [x] Word、PDF 和鸿蒙内置题库已更新。十道示例覆盖普通题型、A3 与 B1。
- [x] 鸿蒙解析器识别 10 题、10 个答案，无警告。已核对多空答案和 A3、B1 题组。两页版式已逐页检查。
- [x] 版本一致性检查和 DevEco 构建通过。已核对 HAP 版本和包内示例。应用内入口本次未装机复测。
- [x] Markdown 保留完整排版说明，并提供可复制的 10 道题。将代码块正文送入鸿蒙解析器，题目和答案与 Word 一致。

## 历史任务：导入 A3、B1 题组（2026-12-07）

- [x] 鸿蒙单文件导入将 A3 与 B1 展开成单选题。保留原题号与顺序。实际组边界优先于范围说明。
- [x] 原始 Word 四个分卷依次为 10、20、36、20 道单选题。已逐题核对公共材料、选项和顺序。分卷十第 44 题原文有四个选项。已识别答案为 0。
- [x] 题组回归、现有 39 项解析回归、版本检查和 DevEco 构建通过。已核对未签名 HAP 的完整性和内部版本。
- [x] WideFoldM4 应用内选取原始 Word 文件，预览显示 86 题和 0 个答案。
- [x] WideFoldM4 从文件管理器冷启动系统分享，预览显示 86 题和 0 个答案。
- [x] 系统分享确认入库后核对第 71 题的材料、第 84 至 87 题的选项和跨卷同号题。模拟器原存档已还原，SHA-256 一致。真机待验收。

## 历史任务：从系统分享导入题目（2026-11-30）

- [x] 接收单个 DOCX、XLSX 或 TXT 文件。冷启动和热启动都打开题目预览。用户确认后入库。
- [x] WideFoldM4 展开态从文件管理器实测三种格式。与应用内手选的题数、答案数和图片数一致。验证损坏文件后可重新分享、取消不入库、重复点按只入库一份。练习中打开预览后，返回原题。
- [x] 九项 Node 自检、ArkTS 检查和构建通过。未签名 HAP 的内部版本和分享类型已核对。模拟器原存档已还原，SHA-256 一致。
- 真机及聊天应用的分享入口待验收。

## 历史任务：错题本和收藏夹加入背题模式（2026-11-19）

- [x] 核对 Android 基准和鸿蒙的会话、筛选、判题与保存流程。
- [x] 在两个页面增加背题开关。沿用当前题型、范围和题序，将模式保存到本场练习。
- [x] 八项 Node 自检、ArkTS 检查和构建通过。未签名 HAP 完整性和内部版本已校验。构建仍有工具链告警。
- [x] WideFoldM4 展开态验证已掌握错题背诵、单题入口、答案和解析、冷启动续答、结束后错题和学习记录一致。收藏夹验证题型筛选、随机背题、翻题和续答。
- [x] PhoneAPI26 窄屏验证收藏夹背题，关闭开关后恢复普通答题。
- WideFoldM4 切换折叠时断开。已恢复连接，实际窄屏验收使用 PhoneAPI26。真机未测。
- [x] 两台模拟器的原存档均已还原，SHA-256 一致。

## 历史任务：重写鸿蒙版 README（2026-11-19）

- [x] 核对默认分支首页、鸿蒙源码和版本资料。
- [x] 重写仓库首页。加入 WideFoldM4 展开、折叠的同题截图。保留 Android、Web 和开发文档入口。
- [x] 在桌面和 390 像素窄屏复核排版。相对链接、图片替代文字、Git 差异检查和 39 项题库解析回归通过。
- [x] 还原 WideFoldM4 存档并核对 SHA-256。
- [x] README 和两张截图已推送。GitHub 默认分支 `Harmony` 和本地均指向 `dbbc7f0`。

## 历史任务：推送 Android 分支（2026-11-19）

- [x] 将本地 `Android` 的 25 个提交推送到 GitHub 的 `Android` 分支。两端均指向 `e08a847`。
- [x] 核对 GitHub 默认分支仍为 `Harmony`。

## 历史任务：将 main 分支改名为 Android（2026-11-19）

- [x] 核对本地分支。本地 `main` 为 `e08a847`，比上次核对的远端 `main` 多 25 个提交。
- [x] GitHub 上的 `main` 已改名为 `Android`，仍指向 `7cb269b`。`Harmony` 仍是默认分支。
- [x] 本地 `main` 已改名为 `Android`，仍指向 `e08a847`，跟踪 `origin/Android`。25 个领先提交保留在本地分支。
- Pages 工作流仍限定 `main`。推送 `Android` 不会触发该工作流。

## 历史任务：推送鸿蒙分支到 GitHub（2026-11-19）

- [x] 核对远端。`origin/main` 是本地 `Harmony` 的祖先，远端暂无 `Harmony`。
- [x] 检查待提交改动。八项鸿蒙 Node 自检和 Git 差异检查均通过。
- [x] 在 `Harmony` 提交鸿蒙源码、测试和版本文档，提交号为 `8bac128`。
- [x] 用户确认将 `Harmony` 的 42 个新提交推送到 `Misaka-666/Misaka-quiz`，并将该分支设为 GitHub 默认分支。
- [x] 推送 `Harmony`。远端 `Harmony` 和本地提交一致，均为 `8bac128`。
- [x] GitHub 默认分支已切换到 `Harmony`，原远端 `main` 仍为 `7cb269b`。本地 `origin/HEAD` 已同步。

## 历史任务：鸿蒙设置与关于页去掉多余说明（2026-11-19）

- [x] 删除「我的」页底部说明卡片。「关于」页版本栏只显示版本号。
- [x] 同步至 `0.9.21-harmony` / 31。八项 Node 自检、ArkTS 检查和构建通过。未签名 HAP 的包内版本已核对。
- [x] WideFoldM4 折叠与展开两态、PhoneAPI26 窄屏均通过界面检查。刷题偏好是「我的」页最后一块内容。「关于」页版本栏只显示版本号，可返回设置。真机未测。

## 历史任务：鸿蒙展开态答题卡右缘（2026-11-19）

- [x] 核对练习与考试的答题卡。WideFoldM4 测得练习题号块比格子宽 2 像素。
- [x] 让题号块在格子内显示，版本同步至 `0.9.20-harmony` / 30。
- [x] 八项 Node 自检、ArkTS 检查和构建通过。未签名 HAP 已校验。构建仍有既有告警。
- [x] WideFoldM4 用 240 题练习和 100 题考试验证。展开态最右列完整，滚动后从题号的右边缘点击可跳题，答题卡位置不变。折叠态打开答题卡后可点第六列跳题。真机未测。
- [x] 已切回展开态并恢复模拟器原存档。原文件和恢复文件的 SHA-256 一致。

## 并行任务：鸿蒙收藏夹题型筛选与随机练习（2026-11-19）

- [x] 核对收藏夹、错题本和 Android 基准。收藏夹原先只按分组或题库筛选，按列表顺序开练。
- [x] 增加五种题型筛选和随机出题。列表、题数和练习共用筛选结果。
- [x] 变更记入 `0.9.19-harmony` / 29。并行答题卡改动随后升到 `0.9.20-harmony` / 30。八项 Node 自检、ArkTS 检查和构建通过，确认最新版 HAP 包含两项改动。
- [x] WideFoldM4 展开态验证五种题型、分组与题库交叉筛选、顺序练习、随机开练、重启续答和空结果。PhoneAPI26 窄屏验证换行、选中状态和简答题开练。
- [x] 两台模拟器从十题筛到一题时，筛选栏坐标不变。原存档均已还原并校验 SHA-256。真机未测。

## 历史任务：鸿蒙 AI 思考单行预览（2026-11-19）

- [x] 核对鸿蒙与 Android 的单题分析和题库分析。鸿蒙单题分析使用非流式请求。题库分析将思考和生成中的结果显示在同一区域。
- [x] 单题分析复用流式请求。两处分析在固定高度只显示最新一行思考，保留正式结果和错误处理。
- [x] 更新至 `0.9.18-harmony` / 28。八项 Node 自检、ArkTS 检查、构建和差异检查通过。已校验未签名 HAP 与版本。仍有既有编译告警。
- [x] WideFoldM4 展开态使用独立测试包和本地流式接口。单题和题库都可从首行更新到末行。行高、滚动位置保持一致。分析结束后展示正式结果。截图在 `apps/harmony/entry/build/ai-stream-fixture/`。
- 折叠态、真机和真实 AI 服务未测。

## 历史任务：鸿蒙答题页收藏按钮（2026-11-19）

- [x] 核对练习页按钮。收藏文字与星标共用 13 fp，底部操作按钮为 15 fp。
- [x] 将收藏文字和星标调到 15 fp，四周加 6 vp 内边距。同步到 `0.9.17-harmony` / 27。
- [x] 八项 Node 自检、ArkTS 检查和鸿蒙构建通过。已校验未签名 HAP 和包内版本。编译仍有既有告警。
- [x] WideFoldM4 展开态实测收藏和取消收藏。展开、折叠两态的按钮显示正常。已切回展开态并还原原存档，SHA-256 一致。真机未测。

## 历史任务：鸿蒙展开态答题卡滚动（2026-11-19）

- [x] 核对练习页、考试页和 Android 答题卡。鸿蒙刷新题目时也重建了左侧滚动区。
- [x] 保留左侧滚动容器和题号网格。展开态关闭两层滚动条。题号样式由 `tick` 刷新。
- [x] 同步至 `0.9.16-harmony` / 26。八项 Node 自检、ArkTS 检查和构建通过。已校验未签名 HAP。
- [x] WideFoldM4 展开态实测。练习 240 题，选答案、提交和翻题后，第 175–240 题坐标一致。考试 100 题，作答和翻题后，第 31–100 题坐标一致。题号颜色正常更新。滑动截图未见滚动条。
- [x] WideFoldM4 折叠态的考试答题卡可打开并跳题。真机未测。
- [x] 还原 WideFoldM4 原存档，SHA-256 一致。模拟器已切回展开态。

## 上一任务：鸿蒙错题题型筛选与随机复习（2026-11-19）

- [x] 核对 Android 基准、鸿蒙错题本入口和练习会话的排序逻辑。
- [x] 加入单选、多选、判断筛选。列表和「刷当前筛选」共用筛选结果。
- [x] 复用练习的随机排序，在每次开始复习时洗牌。今日复习按到期顺序。
- [x] 更新至 `0.9.15-harmony` / 25。八项 Node 自检、ArkTS 检查和构建通过。校验未签名 HAP 的完整性和版本。工具链仍有兼容性和弃用告警。
- [x] WideFoldM4 展开、折叠两态通过。验证单选、多选、判断、掌握状态组合、可刷题数、三场随机顺序和冷启动续答。原存档已还原并核验 SHA-256。
- 真机未测。HAP 和模拟器截图在 `apps/harmony/entry/build/`。

## 历史任务：鸿蒙上下系统栏融入页面（2026-11-19）

- [x] 核对窄屏、展开截图和主窗口代码。黑边在系统状态栏和底部手势区。
- [x] 复用主题背景色绘制窗口边缘，保留系统栏和控件避让。同步版本与变更记录。
- [x] 八项 Node 自检、鸿蒙构建和模拟器启动检查通过。SDK 对窗口背景接口提示设备兼容性警告。
- [x] WideFoldM4 折叠、展开两种形态均通过深浅色检查。截图采样确认上下系统区域与练习页同色。折叠态点击下一题和上一题可正常往返。已切回模拟器原有浅色主题。
- [x] 检查 HAP 完整性与内部版本。版本为 `0.9.14-harmony` / 24，包未签名。真机和三键导航未验证。

## 历史任务：鸿蒙练习答案按字母显示（2026-11-18）

- [x] 核对鸿蒙练习页和 Android 基准。现有逻辑映射了选项字母，但沿用了题库和作答的顺序。
- [x] 练习结果和背题参考答案先换成页面字母，再排序。同步到 0.9.13-harmony / 23。
- [x] session-core、theme-tokens、ArkTS 检查和构建通过。已校验 HAP 内容与版本。构建仍有既有警告。
- [x] WideFoldM4 用示例多选题复现乱序映射。正确答案显示 `A / C / D`。依次点击 D、B 后，用户答案显示 `B、D`。原存档已还原并校验 SHA-256。
- 验证截图为 `apps/harmony/entry/build/answer-order-013.png`。真机和用户原题库待验证。HAP 未签名。

## 历史任务：移除鸿蒙发布里程碑（2026-11-18）

- [x] 核对项目文档，确认该里程碑涵盖签名、升级验收和发布 HAP。
- [x] 删除专项方案和发布待办，更新移植范围、索引及协作记录。
- [x] 核对移植路线为 M0–M8。实施方案的 27 个本地链接和 `git diff --check` 通过。
- 本次只改文档。应用构建与设备测试未执行。

## 历史任务：再次排查打乱选项后答案字母不一致（2026-11-18）

- [x] 核对 Android 基准、鸿蒙显示链路和现有 HAP 的版本。0.9.11 包含先前的答案映射。
- [x] 练习选项与结果区使用同一份展示选项。单选、多选、错选、背题、填空和未作答回归通过。
- [x] 同步至 0.9.12-harmony / 22。session-core、ai-client、theme-tokens、ArkTS 检查、构建和 git diff --check 通过。仍有既有编译警告。
- [x] 检查 HAP 内部版本与完整性，保存独立命名的 `entry/build/Misaka-Quiz-0.9.12-harmony-unsigned.hap`。
- [x] WideFoldM4 展开态通过。0.9.11 的示例旧进度原本显示一致。覆盖安装 0.9.12 后，旧题高亮 C，正确答案 C，错选 A；新题提交后高亮 A，正确答案与用户答案均为 A。答题卡跳回后结果一致。模拟器示例练习新增一题作答。
- 未验证截图中的安装版本、用户真机和原 238 题题库。模拟器折叠指令未切到单栏。HAP 未签名。

## 历史任务：鸿蒙练习接续（2026-11-18）

- 范围：仅系统接续。携带当前练习、所需题库和图片；保留接收端已有练习。不做云同步和考试接续。
- [x] 核对存档、窗口生命周期和官方数据迁移接口。已连接 WideFoldM4 模拟器；用户暂时无法连接两台真机，真机通路待验证。
- [x] 实现可测接续协议、题库冲突处理、多场练习和原子接收。
- [x] 接入分布式数据对象、文件资产、冷启动及热启动。
- [x] 八项 Node 自检和鸿蒙构建通过。WideFoldM4 通过旧存档恢复、暂存列表、两场切换和冷启动恢复；测试后原存档已还原，SHA-256 一致。
- 0.9.55 移除系统接续，原双真机验收取消。
- 版本：0.9.11-harmony / 21。HAP 未签名，仍有编译警告。
- 构建与界面证据在 `apps/harmony/entry/build/continuation-*`，不入库。
- 保留已有未提交改动，不签名、提交或发布。

## 历史任务：AI 解析加入个人错因分析（2026-11-17）

- [x] 核对现有答案传递、乱序映射和 Android 提示词。
- [x] 补充单题分析要求，覆盖错选、漏选、未作答和非选择题。
- [x] 执行 AI 自检、版本检查和构建，更新交接记录。
- 范围：只增强鸿蒙单题 AI 提示词，复用现有答案载荷和解析展示。
- 版本：0.9.10-harmony / 20。ai-client、theme-tokens、devecocli build 通过。无界面结构改动，未做本版装机验证。未连接真实 AI 服务，尚未验证实际生成质量。HAP 未签名，未提交或发布。

## 历史任务：修复乱序答案显示（2026-11-17）

- [x] 核对截图、Android 基准和全部结果组件调用处。
- [x] 修复正确答案、用户答案和背题答案的展示映射。去掉解析中的判题标签。
- [x] 补回归，运行自检、构建和 WideFoldM4 验证。
- [x] 同步 0.9.9-harmony / 19 和交接文档。保留已有未提交改动。

- 通过：session-core（新增单选、多选各 30 个种子，开关乱序、背题、填空和原数据不变）、theme-tokens、devecocli build、git diff --check。
- WideFoldM4 通过：示例单选题乱序后绿色 C 与正确答案 C 一致；选择 A 显示 A；翻题返回仍一致；解析无额外判题标签。截图在 entry/build/answer-display-099.png。
- 未执行：用户真机和原 238 题库验收；本次未重跑其他五项 Node 自检。构建仍有既有警告，HAP 未签名。
- 模拟器开启了选项打乱，留有一场示例练习和一条测试错题。未提交、推送或发布。

## 历史任务：AI 思考等级、解析滚动和练习自动保存（2026-11-17）

- 范围：鸿蒙端。保留上次未提交修复，不改 Android/Web。
- [x] 核对文档、现有改动、Android 对应逻辑和 DeepSeek 官方接口。
- [x] AI 设置增加默认、关闭、低、高、最高；统一覆盖全部 AI 请求。
- [x] AI 状态更新不重建练习页面，换题后丢弃旧请求结果。
- [x] 自动保存完整练习；重启后可继续，完成后清除续答状态。
- [x] 补充回归，构建和模拟器验证；版本升至 0.9.8-harmony / 18。
- 通过：七项 Node 自检（解析 39/39）、最终构建、git diff --check。
- 模拟器通过：强制停止后续答、原答案恢复、AI 提示更新时解析坐标不变、思考档位展示、结束练习只结算已答题，结束后冷启动不再显示续答。
- AI 成功、失败和过期回调已运行页面方法检查；未连接真实 AI 服务。未做真机、存储耗尽和大题库性能验收。
- 保存当前一场练习。退出保留；结束结算。普通练习入口开始新练习前确认覆盖。
- 模拟器使用原有 9 题示例，新增一条 1/1 的练习记录。思考等级设为高，题目页 AI 分析已开启，无可用 API 凭据。
- 保留此前所有改动；未提交、推送或发布。
- 已确认差异：现有顺序进度只存题号。完整续答是本次新增需求，超出 Android 现有基准。
- DeepSeek 依据：https://api-docs.deepseek.com/guides/thinking_mode/

## 历史任务：修复练习返回与查看解析（2026-11-17）

- 目标：返回已答题保留答案和判题结果；查看解析不触发自动跳题。
- 范围：鸿蒙练习状态与页面，版本同步至 0.9.7-harmony / 17。
- 已核实：Android 页面用 savedResult 恢复已答状态；鸿蒙即时模式翻题只恢复答案，lastResult 被清空。
- [x] 读取协作文档，检查现有改动与调用链。原有工具配置和 AGENTS.md 改动保留。HANDOFF.md 不存在。
- [x] 修复共享恢复逻辑，区分查看解析与自动跳题。
- [x] session-core、theme-tokens、鸿蒙构建通过。WideFoldM4 实测答对跳题、返回保留 B 答案及已提交结果、查看解析后停留原题，统计不重复。
- [x] 同步版本、变更记录和实际验证结果。
- 验证说明：首次构建受本机编译缓存访问限制失败，取得工具访问权限后构建成功。仍有弃用接口等警告；产物未签名。
- 未执行：真机测试、全部七项 Node 自检、发布与签名验收。
- 没有提交、推送或发布。只安装到本地模拟器做验证。

## 历史任务：建立 AI 协作文档（已闭环）

- **目标**：建立 `AGENTS.md`（规则入口）/ `plan.md`（任务计划）/ `memory.md`（跨会话事实）三件套；增量更新，不弱化既有约束。
- **范围**：仅协作文档；**非目标**：不改业务代码、依赖、构建配置；不规划新功能。

### 清单

- [x] 检查项目：README、目录结构、构建配置（oh-package.json5 / build-profile.json5 / .github/workflows）、测试目录、现有文档、git status
- [x] `AGENTS.md` 增量更新：原「Project memory / Notes」与 Ponytail 逐字保留，新增项目概况/已核实命令/编码约束/修改原则/安全边界/验证要求/上下文维护
- [x] 创建 `plan.md`（本文件）
- [x] 创建 `memory.md`
- [x] 验证：`theme-tokens`（21 tokens · 版本一致）与 `models-roundtrip` 实跑通过；文档内容均有文件依据

### 验收标准（均已满足）

- 三文件存在、相互引用一致；AGENTS.md 原有内容未删改。
- 无编造命令/架构；未核实事项标「待确认」。

## 项目当前状态（已有能力，非本任务产出）

- 鸿蒙移植 **M0–M8 已完成**。接手基线为 `v0.9.6-harmony` / versionCode 16。
- 全量审查 17 项问题（A 级 9 + B 级 8）分三批修复（v0.9.4 / v0.9.5 / v0.9.6）**全部闭环**。
- 构建产物 `entry-default-unsigned.hap` 未签名。

## 风险与约定

- `plan.md` / `memory.md` 与 `docs/harmony/移植进度.md` 有信息重叠：分工为「活跃任务归 plan、长期事实归 memory、里程碑归移植进度」，避免双写漂移。
- 两个新文件尚未提交入库（待用户授权后随下次提交加入）。
