# 批次一（v0.9.4-harmony / versionCode 14）：UI 刷新与陈旧状态 9 项

范围为你确认的 A+B 全 17 项中的第 1 批。所有 file:line 已逐一重新核对，B2/B7 已对照 Android 基准（PracticeScreen.kt L880-960 / parseQuickEditAnswer L3118-3143）确认行为口径。

## 修复明细

**A1 题库管理列表不刷新**（pages/BankListPage.ets）
- build 里 Scroll 内容抽成 `@Builder listBody()`（空态 + 分组 ForEach），Scroll 内用 `if (this.tick % 2 === 0) { this.listBody() } else { this.listBody() }`（WrongBookPage L201 已验证模式）。
- header「共 N 库」改 `this.tick >= 0 ? ... : ''`（RecordsPage L83 模式）。
- 覆盖：删除库、设为当前（徽标）、改名保存（ForEach 按 id 复用不会更新名字，分支重建才会）。

**A2 题库详情不刷新**（pages/BankDetailPage.ets）
- Scroll 内容（InfoNotice 计数 + 题目列表 + 已斩区）抽 `@Builder detailBody()` + tick 奇偶重建。
- header「设为当前」的 if 条件加 `this.tick >= 0 &&` 前缀。
- 覆盖：恢复斩题（已斩区消失、计数更新）、设为当前（按钮消失）。

**A3 导入备份 busy 卡死**（pages/DataManagerPage.ets L147-150）
- bytes 为空的提前 return 前补 `this.busy = false;`（其余路径 catch/正常流已有复位）。

**A8 返回首页练习配置被回滚**（pages/Index.ets L288-289）
- 删除 onPageShow 里的 `this.loadPracticePreferences()`（保留 bump + splash）。已核实全部 `preferredPractice*` / `practiceReciteModeEnabled` 写入点均在 Index.ets 自身（persistPracticePreferences、背诵开关 L515），无跨页同步需求；aboutToAppear 的首次加载保留。

**A9 斩题不清 AI 状态**（pages/PracticePage.ets L679-683）
- 斩题 onClick 在 `this.bump()` 前补 `this.resetAiIfQuestionChanged();`（对齐 goPrev/goNext/goToQuestion 既有调用）。

**B2 批量复盘死按钮**（pages/PracticePage.ets L1032）
- else-if 条件改为 `!this.isRecite() && !(this.session.mode === PRACTICE_MODE_BATCH && this.session.batchSubmitted && this.isSubmittedNow())`：批量已提交且当前题已答时隐藏整行死按钮；未答题的复盘题仍保留可用提交按钮（Android 允许补交草稿，保留该能力）；即时模式行为不变。

**B3 删除导入题不清 AI 建议**（pages/ImportPage.ets L453-459）
- removeQuestion 里先 `this.aiSuggestions = this.aiSuggestions.filter(s => s.questionId !== removed.id)`。

**B4 导入编辑弹窗溢出**（pages/ImportPage.ets L981-990）
- 遮罩层 Column 改为 `Scroll() { this.editorPanel() }.width('100%').height('100%').align(Alignment.Center)`（BankDetailPage previewSheet 同款；短内容居中、超高滚动），onClick 关闭语义不变。

**B7 快速编辑判断题答案不归一**（PracticePage.ets L412-436 + state/AnswerJudge.ts）
- 1:1 移植 Android `parseQuickEditAnswer`（PracticeScreen.kt L3118-3143）到 AnswerJudge.ts（纯函数、Node 可测、与 evaluateQuestion 同居）：对/正确/是/TRUE/T/√→A、错/错误/否/FALSE/F/×/X→B，多字母 token 拆分，过滤合法选项键去重。
- saveQuickEdit 的 SINGLE/MULTIPLE/JUDGE 分支改调它。
- session-core.mjs 加一组 parseQuickEditAnswer 断言（对/√/ABC→A,B,C/非法键过滤）。

## 收尾（AGENTS.md 纪律）
- 版本三处同步：AppScope/app.json5 → 0.9.4-harmony / 14；QuizWidgets.ets APP_VERSION_LABEL；meTab 版本文案。
- CHANGELOG.md HarmonyOS 段 + docs/harmony/移植进度.md 记录 9 项（含根因）。
- git 提交（排除 .zcode/、.zcodeignore、.reasonix/、reasonix.toml）。

## 验证
1. `devecocli build` BUILD SUCCESSFUL。
2. 七项 Node 自检全绿（session-core 含新断言）。
3. WideFoldM4 实测：A1 三操作即时刷新；A2 恢复斩题/设为当前即时生效；A3 选空 zip 后按钮可再点；A8 改配置→进题库管理→返回不回滚；A9 斩题后 AI 面板清空；B2 批量复盘无死按钮；B7 判断题填「对」判为正确；B4 折叠窄屏编辑弹窗可滚到保存按钮。

批次二（v0.9.5 考试页 A6/A7/B1）、批次三（v0.9.6 仓库层 A4/A5/B6/B8/B5）在批次一提交后按同一流程执行。