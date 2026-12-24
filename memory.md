# 项目记忆（memory.md）

- 鸿蒙从 `0.9.62-harmony` 起默认记录本机诊断日志。入口为「我的 → 数据管理 → 诊断日志」。仅记录固定事件和数字，可导出 TXT。最多保留 7 天和两份各 512 KiB 的记录。不进入主存档、题库备份或私人云。按系统备份配置排除该目录。

- 从 `0.9.61-harmony` 起，鸿蒙逐题练习允许修改已提交的答案。修改时 `lastResult` 为空，`answerResults` 仍是正式成绩。快照在每条 `questionResults` 内单独保存 `practiceEdit`，随云端单题作答同步，不写入结算记录。草稿为 `[]` 表示已清空，缺少草稿表示未在修改。批量、背题和考试没有改答入口。

- 列表搜索只用于找题。收藏夹和错题本搜本页全部题，临时忽略分组、题库、题型和掌握状态。练习和背题按原筛选出题。关键词不持久化。题库管理只搜库名和组名，跨库搜题用单独的「搜题」入口。

- 笔记本只记录待办。用题库 ID 和题目 ID 关联最新原题。列表和详情共用 `NoteRow.title()`，优先显示原题号。缺号时按所属题库中的位置补号，和笔记排序无关。练习页笔记在收藏左边，首页笔记本在收藏夹右边。按加入时间升序。完成即移出，重新加入排到末尾。只进完整备份和私人云同步。

- 云同步 V4 由管理员在服务器创建账号和重设密码。应用只存独立设备凭证。退出后保留服务器、账号 ID、游标和待发批次。账号或服务器不同不得接管存档，换人前导出并清空本机数据。服务端回执按账号和操作 ID 去重，重新登录换设备凭证后仍能找回旧回执。V3 非空库必须显式指定唯一归属账号。
- 2026-12-14 起按用户新要求加入可选私人云同步。云端使用独立设备凭证。同步只投影题库、待做笔记、学习记录和练习，不传 AI 凭证、缓存、用量或本机设置。应用被强制结束时不保证完成网络上传。原设备重启后按持久批次重试。

- 鸿蒙 AI 设置和请求共用 `aiThinkingOptions`。Gemini 2.5 使用思考预算，3 及以上的已知文本模型使用思考等级。未识别的模型不传思考配置。
- 练习追问自 `0.9.58-harmony` 起改为按题目级键（`singleQuestionAiQuestionKey`：`bankId + question.id + 题目内容指纹`）完全共享，旧版分散在多作答/乱序 5 元组键下的对话在读取时自动合并去重并记录/推断 `displayOrder`。每次发送先保存独立问题，流结束后按请求起点题目快照与提问 ID 补写 Markdown 原文。提交答案或背题后自动展示历史追问（可收起）与「继续追问」，收藏夹与错题本列表卡也通过共享半模态直接翻看。
- 练习页单题 AI 总解析使用 `parseAiAnalysisMarkdown` / `aiAnalysisParagraphs` 排版。只对超过 100 字的连续文本尝试按句分段，缓存仍存原文。题库原解析和追问各自渲染。

## Web 端同步架构事实（v0.8.0-web 起）

- **鸿蒙纯 `.ts` 只读提取**：`tools/build-web-core.mjs` 使用 Node 24 `stripTypeScriptTypes` 将 `apps/harmony/entry/src/main/ets/**/*.ts`（排除 `HandbookImport.ts` / `HandbookIndex.ts`）提取为静态非 module 脚本 `apps/web/js/harmony-core.js`（挂载 `window.MisakaCore`），禁用 `<script type="module">` 以兼容 `file://` 双击和 WebView。严禁改动鸿蒙源目录。
- **Web 同步内存 + 异步 IndexedDB 桥**：`apps/web/app.js` 维持 `state` 同步读写与 `saveSilent()` 接口；末尾通过 `MisakaWebStorage.boot(state, init)` 在初始化前读取 IndexedDB `misaka_quiz_web_db`（`kv` 与 `assets` 两个 store），首次启动自动迁移旧 `localStorage` 并打标 `misaka_quiz_idb_migrated_v1`，`resetData()` 须 `await clearStoredState()` 后再刷新。
- **Web ↔ 鸿蒙模型适配**：`apps/web/js/web-state-adapter.js` 负责小写/大写题型互转、分桶 `wrongBook`/`favorites` 与扁平条目互转、`Option.analysis` 保留、`AnswerJudge`/`JudgeResultRepair` 判断题统一判分与一次性修复、同组重命名去重与级联删库、以及含 `slashedQuestions` / `pendingNotes` / `practiceSequentialProgress` / `assets/` 图片的 v3 ZIP 双向互通。
- **Pages 工作流**：`.github/workflows/pages.yml` 已从 `branches: [main]` 切至 `branches: [Harmony]`。
- **鸿蒙解析器桥接与编辑细节（v0.8.1-web）**：`apps/web/js/web-importer-p2.js` 复用 `MisakaCore` 的 `QuizImportParser`、`XmlDecoders`、`ExcelQuestionTableParser` 与 `DualFileMerger`；双文件导入前会先跑 `rewriteTypedChoiceGroups` 再与答案合并，确保双文件 A3/B1 同样生效；从鸿蒙解析器产出并带 `_harmonyParsed` 标记的题目，在 `confirmImport` 落库前跳过 Web 旧正则二次清洗，防止多行代码题干换行被压缩、也防止跨卷同号（如两个 `'85'`）被顺序重排。注意 `apps/web/styles.css` 没有全局 `.hidden { display:none }` 规则，新加可切换显隐的区块（如 `#edit-option-analyses-wrap`、`.import-drop-hint-v2`）需同步设置 `hidden` 属性或内联 `display`。
- **练习/考试会话与可拖动分栏（v0.8.2-web）**：`apps/web/js/web-practice-exam-p3.js`（`MisakaWebSession`）与全 CSS 变量样式 `apps/web/css/misaka-v2.css` 接管 `startPractice` / `startSingleFavoritePracticeV596` / `startExam` / `submitExam`；复用鸿蒙 `OptionShuffle`（固定 `sessionSeed` 渲染展示键 `A/B/C/D`、`data-original-key` 存原始键、`practiceAnswersForDisplay` 升序映射结果区答案与逐项解析）、`QuestionSplitLayout`（练习/考试共用 `state.settings.questionSheetRatio`，`<80px` 吸附收起为 `0`，按钮 `width:100%; max-width:40px; height:40px` 且翻题/判题仅更新按钮 class 不重建滚动区）与 `AnswerJudge.parseQuickEditAnswer`；练习判题原地更新 `#p-question-body-wrap` 选项状态与 `#p-feedback` 而不重建题干节点以保持滚动位置，考试倒计时每秒仅更新 `#exam-timer`/`#exam-focus-timer` 文本；退出练习保留 `state.practiceSession` 并通过首页 `#home-resume-banner-wrap` 冷启动续答，结束结算仅把 `submittedMap` 已判分题写入 `state.records` 并记入 `completedPracticeIds`；斩题过滤练习池但不影响考试全量抽题。`phase1`～`phase3` 回归脚本均采用动态解析 `APP_VERSION` 校验 `index.html`/`CHANGELOG.md` 同步，避免后续阶段升版误伤旧回归。
- **待做笔记本、五页搜索与分块列表（v0.8.3-web）**：`apps/web/js/web-lists-search-p4.js`（`MisakaWebLists`）接管 `#notebook`、`#search`、`#wrongbook`、`#favorites`、题库详情与 `#records`；IndexedDB 主状态键为 `kv['main_state']`（直接存对象而非字符串）；错题本（`state.settings.wrongBookScope`）与收藏夹（`state.settings.favoriteScope`）独立管理 `ALL`/`GROUP`/`BANK` 范围且「未分组」严格按 `normalizeBankGroupName === '未分组'` 匹配；两页搜索框搜本页全量题，开练严格使用未叠加搜索词的 `practicePool`，切页（`onViewChange`）自动清空五页搜索词；列表均采用 40 条/块 `IntersectionObserver` 按需渲染与 `removeKeyInPlace`/`replaceKeyInPlace` 单题局部刷新；跨库搜题在只读副本上将 `Option.analysis` 并入解析检索字段以完整覆盖四字段搜索。
- **AI 全家桶与 Token 用量（v0.8.4-web）**：`apps/web/js/web-ai-suite-p5.js`（`MisakaWebAI`）直接复用鸿蒙全部 11 个纯逻辑 AI 模块；AI 多配置元数据存 IndexedDB `kv['ai_profiles']`、密钥独立存 `kv['ai_secrets']`（首次迁移旧 `state.settings.aiConfig` 后清空 `state` 内明文密钥，确保绝不进备份/云同步）；单题与题库 AI 缓存分别存 `kv['ai_single_cache']` 与 `kv['ai_bank_cache']` 且在 `deleteBanksV32` 删库时联动清理；Token 实报按月存 `kv['ai_usage_YYYY-MM']`，`getUsageReport` 按实际月份天数计算月末日期，`AiUsage.usageReport` 会补齐整月每日槽位。流式传输内置停滞看门狗（每 chunk 重置），并放行 `http://127.0.0.1`/`localhost` 供本地回环联调。
- **三主题外观与私人云同步 V4（v0.8.5-web）**：`apps/web/js/web-theme-appearance-p6.js`（`MisakaWebTheme`）对齐鸿蒙浅色/暗色/护眼 21 个核心语义色令牌，并在 `index.html` `<head>` 通过 `localStorage` 快键（`misaka_web_theme_fast`）同步写入 `data-theme` 避免刷新白屏闪烁（FOUC）；外观变更需同时触发 `MisakaWebStorage.scheduleSave(state, true)` 立即刷盘，避免刷新瞬间 IndexedDB 防抖窗口未落盘导致回滚。`apps/web/js/web-cloud-sync-p6.js`（`MisakaWebCloud`）复用鸿蒙 `CloudCodec`/`CloudQueue`/`PracticeData`，其 `WebCloudTransport` 必须使用 `globalObj.fetch.bind(globalObj)` 调用，避免浏览器中直接提取 `fetch` 触发 `TypeError: Illegal invocation`；云同步设备凭证独立存于 IndexedDB `kv['cloud_token_*']`，与业务 `state` 及备份文件严格隔离。`apps/sync/main.go` 新增 `SYNC_CORS_ORIGIN` 环境变量支持浏览器跨域访问（默认 `*`，配置白名单时精确回显 `Origin` + `Vary: Origin`，`OPTIONS` 预检返回 `204`）。
- **Web 版本号与鸿蒙同步（v0.9.62-web，2026-12-24）**：Web 端版本号已对齐鸿蒙 `v0.9.62-harmony`，使用简洁格式 `v0.9.62-web`（与鸿蒙 `APP_VERSION_LABEL` 一致）。
- **鸿蒙平板态 UI 全面重构（v0.10.0-web，2026-12-24）**：新增 `apps/web/css/harmony-tablet.css` 与 `apps/web/js/web-harmony-shell.js` 将 Web 布局 1:1 对齐鸿蒙平板展开态（`Index.ets` / `AppearancePage.ets` / `DataManagerPage.ets` / `ExamSetupPage.ets` / `AboutPage.ets`）：宽屏（≥600px 且开启「平板侧边导航」，快键 `misaka_web_sidenav_fast`）使用 88px 左侧四 Tab 导航轨（首页/练习/导入/我的），窄屏自动回落 56px 全宽底部四 Tab 栏；首页蓝色品牌横幅内嵌云同步按钮（`web-cloud-sync-p6.js` 识别 `.hm-home-banner` 切鸿蒙紧凑按钮态）、3 格指标卡（首卡点击弹分组/题库范围选择器）、继续训练/远端续答胶囊与 2×3 快捷卡；「我的」通过 `#settings[data-me-subpage]` 路由将外观偏好、AI 设置、数据管理（含 2×2 操作格 + `#settings-data-tools-p10` 存储与诊断）与关于页拆为带 `‹ 返回` 的独立子页，同时保持全部底层 DOM 节点与业务插件零破坏存活。
- **Web 全栈跨模块审查与互通修复（v0.9.3-web，2026-12-24）**：`web-cloud-sync-p6.js` 云同步题图下载改用真实 `Storage.getAssetBytesBySha256` / `Storage.putAssetBytes` 并向 `applyCloudDocToWebState` 透传 `assetMetaByDataUrl`（确保 `img.sha256` 被 `web-storage-diagnostics-p10.js` 识别为已引用资产）；`web-practice-exam-p3.js` 顺序练习进度键统一为鸿蒙大写 `BANK:` / `GROUP:`；`syncNow` 结束后对同步期间新增的 `pending` 自动补推；`cloudSessionDocToWeb` 恢复 `batch_review` 会话时自动补齐 `submittedGroups`。
- **云同步落盘原子顺序与全量重拉（v0.9.2-web，2026-12-24）**：`web-cloud-sync-p6.js` `io.save(data, j, true)` 必须先 `applyCloudDocToWebState` 并立即 `Storage.scheduleSave(webState, true)`（期间设 `suppressCapture = true` 避免 `renderAll`/`saveSilent` 误触发 `captureLocalChange`），最后再持久化推进后的 `cloud_journal` 游标；同时提供 `resyncFromCloud()`（「重新拉取云端全量数据」）供游标超前场景一键拉回全部云端题库与记录。
- **首页云同步常驻按钮、快捷弹窗与学习记录互转修复（v0.9.1-web，2026-12-24）**：`apps/web/js/web-cloud-sync-p6.js` 对齐鸿蒙 `Index.ets`，首页 `#home-cloud-bar-p6` 常驻渲染云同步入口与主按钮（`开启同步`/`重新登录`/`同步中`/`处理冲突`/`重试`/`✓ 同步`/`同步`），点击未登录/冲突状态或状态栏/「管理」按钮直接在首页打开共享弹窗 `#misaka-v2-modal-root`（`data-modal-owner="cloud-p6"`，默认预填 `https://quiz.misaka.fan`），与设置页 `#settings-cloud-panel-p6` 双向同步。同时 `webStateToCloudDoc` / `applyCloudDocToWebState` 统一复用 `web-state-adapter.js` 的 `webStateToHarmonyCollections(..., fallbackNow=1)`、`convertHarmonyRecordToWeb` 与 `convertHarmonyWrongToWeb`，根治 `StudyRecord` / `StudyQuestionResult` 字段与构造参数失配引发的 `Cannot read properties of undefined (reading 'slice')` 崩溃，并补齐 Web↔鸿蒙练习快照互认必填字段。
- **完整追平鸿蒙 `v0.9.62-harmony`（v0.9.0-web，2026-12-24）**：`harmony-core.js` 升级至 58 个纯 `.ts` 模块（新增 `PracticeRetention` / `LatexDisplayFormatter` / `StorageUsage` / `Diagnostics`，仍跳过 `HandbookImport` / `HandbookIndex`）。`web-practice-exam-p3.js` 接入 5 场有效提交暂存、无阻塞弹窗自动暂存与逐题即时练习改答（`practiceEdit` 提交前错题快照 + 确定性重放 + 结算剥离），`web-cloud-sync-p6.js` 练习快照对齐鸿蒙 `version:1 / index / mode / drafts / lastActiveAt / isCurrent / practiceEdit` 规范并接入独立清理批次与 `protectActive` 现场保护。`app.js` 停用易 404 的 `ensureMathJaxV56()` 外部脚本并统一切至离线 `LatexDisplayFormatter`；`web-ai-suite-p5.js` 与 `web-lists-search-p4.js` 落地扩展 Markdown 8 种块、`loadWithFallback` 乱序重映射、问 AI 跨页共享、错题/收藏 O(1) 「AI 记录」弹层及笔记本详情共用交互式 AI 面板。`web-storage.js` 与新增 `web-storage-diagnostics-p10.js` 落地设置页「存储空间」（三分类互斥、按库单题 AI 缓存清理、1 小时宽限期无主题图清理）与「本机诊断日志」（独立 IndexedDB 键 `diag_log_slot_0/1`，纯数值枚举不进备份与云同步）。Phase 1/3/4/5/6 回归脚本的鸿蒙目录 git-clean 守卫支持 `SKIP_HARMONY_GIT_CLEAN=1` 环境变量，便于在鸿蒙目录存在未提交改动时独立回归 Web。

> 跨会话需保留的**已核实**事实、决策与踩坑。活跃任务看 `plan.md`，里程碑进度看 `docs/harmony/移植进度.md`。阶段结束时增量更新；与 plan.md 不重复维护待办清单。

## 关键事实（有文件依据）

- 三端：`apps/web`（纯静态零构建）/ `apps/android`（native Compose，行为基准 v1.3.4-native）/ `apps/harmony`（ArkTS API 26，bundleName `com.reqir.misakaquiz`，单 HAP）。
- 鸿蒙持久化：题库等大 JSON → `filesDir/misaka/state.json`（临时文件+rename 原子写）；轻量设置 → preferences；图片 → `filesDir/question_assets/`（与 Android 同名目录保 ZIP 三端互通）。实现：`entry/src/main/ets/state/QuizRepository.ets`。
- 鸿蒙构建产物：`apps/harmony/entry/build/default/outputs/default/entry-default-unsigned.hap`（**未签名**，`build/` 下每次覆盖、不入 git）。
- 示例题库：`docs/标准题库格式示例/标准题库格式示例.docx` 与 `apps/harmony/entry/src/main/resources/rawfile/sample_bank.docx` 内容相同。Word 为可直接导入的 10 道题，PDF 为同版样例，排版说明见同目录 Markdown。更新 Word 后应同步应用内文件并核对包内副本。
- 逐项解析从鸿蒙 0.9.26 起存在 `Option.analysis`，整题 `Question.analysis` 是总解析。选项打乱时随选项传递内容与解析，只重算显示字母。B1 共用选项时，每个小题各自绑定理由。单题 AI 按请求里的显示键回填，批量 AI 按题库原选项键回填。
- Android 发布模式：根目录 `create-releases.cmd` 用 `gh release create` 附 `apps/android/releases/` 下的 debug APK（目录现存至 v1.1.1）。
- 鸿蒙 `oh-package.json5` 运行时依赖为空（仅 dev 的 hypium/hamock）。无测试 CI。Web 部署工作流 `.github/workflows/pages.yml` 仍限定原 `main` 分支，推送 `Android` 不会触发。
- GitHub 仓库：`Misaka-666/Misaka-quiz`。默认分支是 `Harmony`。本地和 GitHub 上的原 `main` 均已改名为 `Android`，本地 `Android` 跟踪 `origin/Android`。

## 已确认决策（含理由/限制）

- 鸿蒙一级分组按题库归属，最后一个题库移走后组自动消失。普通练习、收藏夹、错题本各自选范围。切换练习范围不改考试当前库。组名可能叫“收藏夹”或“错题本”，练习来源判定要先看会话类型。
- 完整备份可带 `practiceSequentialProgress`。还原时按新题库 ID 映射单库进度。已有同名组时保留本机进度。仅分享题库不带进度。

1. **原生 ArkTS/ArkUI 完整移植**（非 WebView 壳）——对齐 Android 原生体验与三端语义一致；代价是工作量大于壳方案。
2. **核心闭环优先、AI 后置**——导入/练习/考试/错题/收藏/记录/备份先行，AI 全家桶放 M8（已完成）。
3. **鸿蒙移植里程碑为 M0–M8。**
4. **Android native 是唯一行为基准**，Web 只作数据互通对象（`docs/harmony/实施方案/00-总体计划与实施顺序.md` §1）。
5. **阔折叠为 UI 主线验证环境**。WideFoldM4 模拟器（`devecocli run --device 127.0.0.1:5555`）。练习和考试展开竖屏用手机单栏，横屏且窗口宽度至少 540vp 才用双栏。
6. **版本纪律**（AGENTS.md Notes 原有约束）：每次版本改动四处同步——app.json5（versionCode/versionName）+ `QuizWidgets.ets` `APP_VERSION_LABEL` + `CHANGELOG.md` HarmonyOS 段 + `docs/harmony/移植进度.md`。
7. **git 提交排除会话/工具文件**：`.zcode/`、`.zcodeignore`、`.reasonix/`、`reasonix.toml` 不入库（用户指令）。

## 已证实的问题与解法（踩坑记录）

- **判断题误判（0.9.31）**。AI 导入曾保留「正确／错误」文字，答题页保存字母。现在两种格式都用实际选项匹配。旧记录按答题时的题目复核。错题本只留最近一次错答，较早次数无法从学习记录可靠绑定到当前条目。复习答对可能替换错题快照，此时保留旧次数。

- **ArkTS 禁 `delete`**：删 Record 键用「重建 Record 过滤目标键再整体赋值」（`deleteBank` 先例，v0.9.6 A4）。
- **普通对象读取的 UI 刷新**：tick 奇偶重建或表达式接 `tick >= 0` 可驱动仓库状态刷新。但已有 `@State` 的 AI 加载、结果、错误不得再 bump 整页，否则 Scroll 会重建并回到顶部。0.9.8 已修复练习页 AI 路径。
- **AI 思考预览（0.9.18）**：单题与题库分析共用 `AiSse.ts` 的单行预览逻辑和 `QuizWidgets.ets` 的显示组件。空行保留上一个有内容的行，长行保留尾部。正式结果通过 `content` 累积，流结束后解析。练习换题后通过请求代次忽略旧回调。题库分析期间重新打开弹层会继续显示原队列。
- **折叠和旋转**。练习和考试用 `getUIContext().getMediaQuery().matchMediaSync(QUESTION_TWO_PANE_QUERY)` 监听窗口变化。进入双栏时收起弹出的答题卡，离开页面时移除监听。首页侧边导航和开屏图独立判断宽度。
- **横屏分栏（0.9.40）**。练习和考试在本机共用 `question_sheet_ratio`。未设置时默认 300vp，0 表示收起。拖动结束才保存。旋转和窗口变化只限制显示宽度，不覆盖用户保存的比例。竖屏弹出的答题卡仍是六列。
- **主题与系统栏**：`AppSettings.ets` 在页面加载成功和应用内切换主题时更新窗口色。护眼与浅色共用系统浅色模式，应用组件用 `@StorageProp('quizThemeMode')` 原地换色。手动 `setColorMode` 不触发 `onConfigurationUpdate`。SDK 有窗口背景兼容性警告，真机待验证。
- **考试页每秒 `bump()` = 整树重建**（滚动复位/输入中断）：独立 `clockTick` 只驱动 header 表达式（v0.9.5 A7）。
- **M-Pen 空鼠翻题**。API 26 TestKit 在 WideFoldM4 模拟书写键和智慧键单击，依次派发 2012、2013。练习与考试在稳定页面根节点预处理按键，松键时切题。配对真笔仍需实测。
- **展开态答题卡（0.9.16）**。练习和考试只在右侧题目与按钮上使用 `tick` 奇偶分支。左侧题号样式读 `tick`，保留滚动组件实例和题号键。隐藏滚动条需同时设置外层 `Scroll` 和内层 `Grid`。
- **答题卡最右列（0.9.20）**。300 vp 的侧栏扣除内边距与列间距后，每格略窄于 40 vp。题号宽度用 `100%`，再限制最大宽度为 40 vp。检查边框时对照 `GridItem` 和题号 `Text` 的横向坐标。
- **练习页笔记和收藏（0.9.51）**。图标和中文分别用 15 fp 的 `Text`，同一行居中对齐。铅笔和勾号分别下移和上移 1.75 vp，校正笔画重心。点击和无障碍标签放在整行。不要再把符号和中文放进同一个 `Text`，不同字体会改变中文基线。
- **`Uint8Array.buffer` 子视图落盘**：byteOffset≠0 或长度不等时会写整段底层 buffer；对齐判断 + `data.slice().buffer`（v0.9.6 B8）。
- **`requestInStream` 停滞永久挂起**：收到响应头后无数据无 dataEnd 时无回调触发；停滞看门狗（dataReceive 重置，不照搬 Android 流式 readTimeout=0 的「无超时」语义）（v0.9.6 B5）。
- **devecocli 自动化语义**：`ui text <text> x y` = 按自身坐标先点一下定位光标再**插入**（非替换/追加），中文注入经 bash 链路失败、用 ASCII；`ui layout --format json --mode simplified` 属性扁平（直接取 `n.text`/`n.clickable`）、JSON 后有版本提示尾巴需 `raw_decode`；dump 文件写仓库相对路径（Git Bash `/tmp` 与 Windows python 不映射）；Back 键 `hdc shell uitest uiInput keyEvent 2`。
- **DevEco 模拟器安装**。`devecocli device app install` 用 HAP 的绝对路径。模拟器显示运行中但没有序列号时，启动可指定 `--hdcport`。端口开始监听后，可用 SDK 的 `hdc tconn 127.0.0.1:<端口>` 连接。

- **练习复盘状态**：Android 页面用 savedResult 补足翻题后清空的即时结果。鸿蒙从 0.9.7 起由 PracticeSessionCore.restoreSelectionForCurrent 统一恢复已存答案和判题结果；只恢复选项会使页面误判未提交。查看解析必须取消待跳题且不重新判分。

- **完整练习续答（0.9.8）**：`state.json.practiceSession` 与错题、学习记录一起原子保存，避免分开写导致重复结算。输入和翻题由 checkpoint 合并到 250ms 窗口，退出/后台立即落盘；强杀窗口内的最后一次未提交编辑可能尚未写入。大题库耗时未量测。
- **练习退出语义（0.9.8 用户新增需求）**：退出保留当前现场，结束练习结算并清空现场。只保存当前一场练习；这是本次对 Android 旧语义的明确扩展。恢复只重建状态，不重复应用判题副作用。

- **首页续答（0.9.41）**。首页和练习页共用 `Index.ets` 的 `resumePracticeButton`。显示的是当前练习题号和总题数，与当前筛选题量、已答题数和暂存列表无关。
- **练习顶栏正确率（0.9.35）**。按现有自动判分结果计算，沿用 Android 版的整数算法。答对 2 道、判分 3 道显示 66%。续答从已保存的判分结果重算。

- **从外观偏好回到「我的」**。首页 `onPageShow` 会更新 `tick`。插画的显示条件须读取 `tick`，返回时才会按刚保存的 Misaka 模式刷新。
- **开屏截图**。冷启动后连拍几帧。第一帧可能是系统启动页，最后一帧可能已经淡出。横图铺满应用内容区，标题组单独留底部间距。

- **错题随机复习（0.9.15）**。`WrongBookOps.ts` 在已选题库范围内叠加掌握状态和题型。`QuizRepository.ets` 复用会话启动时的随机排序。列表采用最近错顺序，今日复习按到期顺序。续答读取保存的会话顺序。
- **收藏夹和错题本（0.9.53）**。按分组或题库叠加题型筛选。开练用完整筛选结果，不能按屏幕内的题卡取题。收藏列表保留原顺序。`ReviewListSource` 通过 `onDataDelete` 和 `onDataChange` 通知单项变更。掌握状态改变导致重排时按键重新加载。
- **错题和收藏背题（0.9.22）**。页面开关初始取首页默认值。开始筛选练习或打开单道错题时，将显式模式传给 `PracticeSessionCore.start`，在首次自动保存前写入快照。旧入口传 `null` 时才回退到首页默认值。错题背题允许已掌握题，题数和开练共用同一过滤规则。
- **AI 列表滚动（0.9.43）**。「选择模型」和「切换 AI 配置」直接把内容交给 `bindSheet`。在 WideFoldM4 上多套一层未限高的 `Scroll` 会导致无法上下滑动。
- **AI 多配置（0.9.42）**。配置元数据、当前 ID 和待清理的密钥引用在 `filesDir/misaka/ai_profiles.json`。密钥只存本机 Asset Store。首次升级在设置加载后迁移，密钥回读成功并原子保存配置后才清理旧偏好。AI 开关和处理限制仍全局共用。
- **AI 思考等级**。Gemini 按型号发送原生思考参数。未知型号沿用服务端默认值。其余服务商沿用 AiCodec。测试连接读取表单草稿，正式请求使用保存的配置。切换配置不改变练习缓存键，模型名由发起请求的快照提供。
- **AI 追问排版（0.9.32）**。原生组件支持段落、粗体、标题、列表和表格。解析只发生在显示层。最小列宽为 112 vp，表格超宽时内部横向滚动。

- **系统分享导入（0.9.23）**。Manifest 注册 DOCX、XLSX、TXT 的精确 UTD。接收页复用现有解码和预览。单次读取上限为 50 MiB。退出预览时清理本次提取的图片；确认入库后保留图片。
- **A3、B1 单文件导入（0.9.24）**。先按分卷、题型和组标题展开材料与选项，再检查集中答案。范围说明只作识别线索，以实际组边界为准。测试见 `test/harmony-parser-regression/grouped-questions.mjs`。

## 必须保留的约束

- `AGENTS.md` 全部规则（Notes + 项目协作规则 + Ponytail）。
- 验证如实报告（通过/失败/未执行三分）；非平凡逻辑留一个可运行检查。
- 新依赖默认拒绝；构建产物与 .env/凭据不入库。

## 待用户确认（不是已确认结论）

- `plan.md` / `memory.md` 两个新文件何时随提交入库（本次未自动提交）。
- 模拟器数据会变化，需现场读取；旧的 C1 393 题记录不能当作当前状态。

- **乱序答案展示（0.9.9 起）**：判分和保存保留 originalKey。练习页把同一份 PracticeDisplayOption 列表传给选项和结果区。0.9.13 起，正确答案、用户答案和背题参考答案先映射到 displayKey，再排序。填空和简答保留原顺序。练习题内容由 tick 刷新。0.9.34 起，题目滚动容器只在换题时重建。解析和背题使用 AnswerResultBlock 时关闭 showVerdict。

- **单题 AI 错因分析（0.9.10）**：复用 aiDisplayQuestionWithAnswer 与 singleQuestionUserPayload 的 userAnswer。提示词要求在 analysis 中解释错选、漏选和纠正思路；空答案不编造错因。此为用户明确要求的提示词增强，Android 提示词未同步。

- **单题 AI 解析本地缓存（0.9.30）**：练习页单题分析结果原子保存在 `filesDir/misaka/single_question_ai_cache.json`（`AiSingleQuestionCacheCodec.ts` / `AiSingleQuestionCache.ets`），独立于 `state.json` 与题库原解析。键包含 `bankId`、`question.id`、题目内容指纹（题型/题干/选项键与文本及原解析/标准答案/多空答案/原总解析）、展示选项映射与规范化作答（选择题按展示键组合去重排序，多空填空保留空位顺序）。进入、切题、提交与续答自动读取；生成期间切题仍按请求起点快照落库且不污染新题页面；「重新分析本题」仅在完整有效结果返回后覆盖，失败或无效时保留旧缓存。删题库与清除全部数据时同步清理。

## 鸿蒙旧练习兼容（0.9.55，2026-12-14）

- 系统接续已移除。当前练习和暂存列表仍保存在 `state.json`。私人云同步仍使用会话编号、修订号和已完成练习编号。
- 带 `transferred: true` 的旧练习首次打开时另存新会话，保留原作答。保存失败时恢复原快照。
- 旧版题图仍可能引用 `question_assets/continuation/`。不要清理或改名。

## 鸿蒙最近 5 场练习保护（0.9.56，2026-12-14）

- 统一常量 `MAX_SAVED_PRACTICES = 5` 与纯逻辑集中在 `state/PracticeRetention.ts`。当前练习（1 场）不占用 5 个历史暂存名额；仅至少提交过一道非空有效答案的未结束练习具备暂存资格（检查 `results.questionResults[].userAnswer` 与 `userBlankAnswers`，不看草稿或题号）。
- 全部练习入口（普通/顺序/错题/收藏/今日复习/单题）统一走 `QuizRepository.runPracticeTransaction`，切换期间通过 `PracticeSessionCore.beginTransaction()` 抑制中间 `checkpoint()` 并清除防抖定时器，一次原子落盘、失败全量回滚。自动暂存与自动淘汰严禁调用 `endSession()`/`completeSession()` 或生成 `StudyRecord`。
- 快照新增 `lastActiveAt`（仅真实用户操作单调递增，且高于已观察远端最大值；冷启动/渲染/后台保存/同步拉取不刷新）和 `isCurrent`（区分当前候选与历史练习）；旧存档缺失时在 `restoreSnapshot` 重算 `startedAt` 前回退原 `startedAt -> 0`。
- 云同步 V4 全账号共用 1 当前 + 5 暂存：正在 `PracticePage` 查看时通过 `practicePageActive` + `deferredPracticeSession` + `journal.parked` 保护本机现场不强制跳转，离开页面且未修改时再释放；超量淘汰使用独立清理批次（`flightIsCleanup`），普通作答优先上传，清理遇 409 版本冲突撤销重算、不经 `staleBatch` 重放旧删除。

## 鸿蒙 AI 显示格式化（0.9.57，2026-12-15）

- `state/LatexDisplayFormatter.ts` 仅在 UI 展示时将 LaTeX 公式（含 `\rho`/`\nu`/`\chi`/`\alpha`、重音、分式/根式、上下标及 `cases`/`aligned`/`pmatrix`）转为 Unicode 数学文本，绝不修改题库与缓存原文；使用单遍词法命令查表防前缀碰撞，并跳过 `` `...` `` 代码、`$50-$100` 货币及 `snake_case`。
- `ai/AiAnswerMarkdown.ts` 与 `AiAnswerMarkdownView.ets` 统一支持分隔线、块级公式、代码块、引用块、斜体/粗斜体/删除线、嵌套列表与表格内公式竖线防护；练习页单题 AI 总解析通过 `parseAiAnalysisMarkdown` 兼顾超 100 字智能分段与完整 Markdown 渲染，块键含内容哈希以保障同位置重新分析原地刷新。

## 鸿蒙单题 AI 缓存跨场景共享与多页翻看（0.9.58，2026-12-15）

- `AiSingleQuestionCacheCodec.ts` 与 `AiSingleQuestionCache.ets` 维持 `schemaVersion = 1` 原文件位置，将「问 AI」对话历史升级为按题目级 3 元组键 `singleQuestionAiQuestionKey`（`[bankId, question.id, questionSignature]`）完全共享；读取旧版 5 元组 `conversations` 时自动按 `turn.id` 去重合并，并从旧键提取/保存 `displayOrder`（仅乱序时存储 `displayKey:originalKey`），供跨乱序/原序视图渲染顺序提示（`formatDisplayOrderDiffNote`）。
- 单题 AI 参考分析保留精确 5 元组存储并在 `SingleQuestionAiCacheStore` 维护 O(1) 二级索引 `latestEntryKeyByQuestionKey`；`loadWithFallback` 优先匹配当前 `(选项顺序, 作答)`，未命中时回退最近一次缓存并重映射 `optionAnalyses`、单/多选纯字母 `suggestedAnswer` 与 `cachedUserAnswerDisplay`（`formatFallbackAnalysisNote` 标注当时作答）。
- `pages/common/AiQuestionCacheView.ets` 提取共用 `AiSingleAnalysisCard`（经导出纯函数 `optionAnalysisForKey` 查选项理由，规避 ArkTS `@Prop` 深拷贝剥离类原型方法）、`AiTurnCard` 与 `AiQuestionCacheSheet`；弹层复用系统自带 `✕` 关闭按钮（移除重叠的顶部「关闭」文字）并以 `this.themeColors().BG` 作 `bindSheet` 底色确保三主题卡片分层；`FavoritePage` 与 `WrongBookPage` 列表通过 O(1) `summary()` 条件渲染「AI 记录」入口，并将第二套 `bindSheet` 拆至顶部标题栏稳定节点规避 ArkUI 双 sheet 冲突。

## 鸿蒙笔记本详情接入 AI 解析与问 AI（0.9.59，2026-12-15）

- `pages/common/AiSingleQuestionPanel.ets` 封装交互式单题 AI 解析与「问 AI」多轮追问面板（独立 `@State` 避免进入 `PracticePage` `tick` 奇偶重建分支），直接挂载于 `NotebookPage.ets` 详情页 `Scroll` 内题目卡下方，通过 `AiSingleQuestionCache.addHistoryListener` 与 `PracticePage` 等页面双向同步。
- 笔记本详情遵守 `aiSingleQuestionAnalysisEnabled` 开关控制交互按钮显示；开关关闭时隐藏配置切换、分析按钮与追问输入框，但仍只读保留该题已缓存的 AI 参考分析与「问 AI」历史记录。

## 鸿蒙存储管理（0.9.60，2026-12-16）

- Android 原生版无对应功能，属按用户要求新增的鸿蒙端特性：入口放在 `DataManagerPage` 内「存储空间」分区，二级页 `StorageDetailPage` 按 `view=banks` / `view=cache` 展示明细并清理。
- 总占用取 `storageStatistics.getCurrentBundleStats()` 的 `appSize + dataSize`（`dataSize` 已含 `cacheSize`，不叠加）；`题库`、`缓存`、`其他`（`dataSize - 题库 - 缓存` 向下截断至 0）三分类互斥；`deleteBank` 仍保持与 Android 一致不删磁盘题图，残留图片经「缓存 → 无主题图」清理。
- 无主题图扫描 `question_assets/`（`.tmp` 归入临时文件），汇总 `state.json`、`pre-cloud.json` 及内存题库/错题/收藏/学习记录/练习存档的 `localPath` 引用；任一存档文件存在但读/解失败时直接禁用无主清理，且无主题图与临时文件统一跳过 1 小时内（`ORPHAN_GRACE_MS`）新修改文件；AI 题库分析、Token 用量与 `pre-cloud.json` 计入「其他」，不纳入缓存清理。
