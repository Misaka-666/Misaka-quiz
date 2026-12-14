# 项目记忆（memory.md）

- 笔记本只记录待办。用题库 ID 和题目 ID 关联最新原题。练习页笔记在收藏左边，首页笔记本在收藏夹右边。按加入时间升序。完成即移出，重新加入排到末尾。只进完整备份和私人云同步，不进入系统接续。

- 云同步 V4 由管理员在服务器创建账号和重设密码。应用只存独立设备凭证。退出后保留服务器、账号 ID、游标和待发批次。账号或服务器不同不得接管存档，换人前导出并清空本机数据。服务端回执按账号和操作 ID 去重，重新登录换设备凭证后仍能找回旧回执。V3 非空库必须显式指定唯一归属账号。
- 2026-12-14 起按用户新要求加入可选私人云同步。此前“不做异地同步”只保留为系统接续的范围。云端使用独立设备凭证。同步只投影题库、待做笔记、学习记录和练习，不传 AI 凭证、缓存、用量或本机设置。应用被强制结束时不保证完成网络上传。原设备重启后按持久批次重试。

- 鸿蒙 AI 设置和请求共用 `aiThinkingOptions`。Gemini 2.5 使用思考预算，3 及以上的已知文本模型使用思考等级。未识别的模型不传思考配置。
- 练习追问复用单题 AI 缓存键。每次发送先保存独立问题，流结束后按提问 ID 补写 Markdown 原文。旧格式只有单题解析，也能继续读取。
- 练习页单题 AI 总解析使用 `aiAnalysisParagraphs` 排版。只对超过 100 字的连续文本尝试按句分段，缓存仍存原文。题库原解析和追问各自渲染。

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
- **收藏夹练习（0.9.19）**。`FavoritePage.ets` 把题型和分组或题库叠加筛选。列表、题数和开练共用筛选结果。通过 `startFavoritePractice` 将随机选项传给已有会话入口。列表保留原顺序。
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

## 鸿蒙练习接续（0.9.11，2026-11-18）

- 系统接续只带当前练习和所需题库。接收端已有练习必须保留。独立的私人云同步见上文。两个入口都不接续计时考试。
- 当前练习与暂存列表同存 `state.json`。同一会话不同修订保留分支；源端接续后只暂存，不结算。再次在源端做题生成新会话标识。
- 接续使用单个文件资产。小 Want 参数不带完整题库；接收端数据对象属性初始为 undefined，先监听 restored 再加入组网。落盘回执后才让源端退出练习。
- 题库冲突需重映射 snapshot.banks、判题结果的 bankId 和 BANK: 顺序进度键。图片以 SHA-256 摘要比较和校验，不比较两台设备的绝对路径。
- 模拟器只能验界面和本地保存，不能证明系统接续可用。双真机、签名身份与大题库性能仍待验证。细节见 `docs/harmony/练习接续.md`。
