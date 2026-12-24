# M6 AI 配置、解析与历史

**前置**　M1 提供本机存储，M2 提供题目与选项结构，M3、M4 提供题目身份、展示顺序和实际作答。协议与模拟响应可先做，不必等待云端联调。

## 从已有链路扩展

- 安卓 `apps/android/app/src/native/java/com/yiqiu/misakaquiz/`。保留 `ai/MisakaAiClient.kt` 的 `testConnection`、`reviewQuestions`、`generateAnalysisStreaming`、`analyzeSingleQuestion`、`freeAskStreaming`、`analyzeBankStreaming` 和 `refactorQuestions`。核对 `ai/AiPrompts.kt`、`state/QuizRepository.kt` 的 `setAiInterfaceConfig`、`ui/components/AiAnalysisFillPanel.kt` 和各页面调用者。
- 鸿蒙参考 `ai/AiProfiles.ts`、`AiProfileStore.ets`、`Gemini.ts`、`AiSse.ts`、`AiUsage.ts`、`AiSingleQuestionCacheCodec.ts`、`AiSingleQuestionCache.ets`、`AiAnswerMarkdown.ts`、`pages/common/AiSingleQuestionPanel.ets`、`AiQuestionCacheView.ets`。以仓库内实现和测试样本为对照，实际服务兼容性另测。

## 实施建议

1. **迁移单配置。** 读取旧服务、地址、模型和开关。有效配置只迁一次。配置保存 `id/name/provider/baseUrl/model/thinking/keyRef`，另存 `activeId`。秘密值放安卓受保护的本机存储，通过引用获取。写入和回读均成功才切换。失败保留旧配置，不输出密钥，不进入备份或云端。
2. **统一选择。** 设置、练习和笔记详情共用当前配置。地址可改，默认使用对应服务的官方地址。变更服务来源时不能把旧凭证自动发送给新主机。删除、重命名、切换和空配置都要验证。长模型列表可完整滚动。每次请求和整批任务启动时固定配置，切换只影响之后的请求。
3. **区分服务协议。** 沿用现有兼容接口，按鸿蒙样本补 Gemini 原生请求、模型选择和思考参数。已知模型按映射发送预算或等级，未知模型不猜参数。把正文、思考预览、结束原因、用量和错误分开处理。覆盖流式分块跨行、断流、取消、限流和异常响应。失败保留旧历史。
4. **绑定题目和作答。** 每次请求固定来源库、题目版本、展示顺序和规范化作答。回调只更新请求对应的数据。切题或退出后结果不能串到当前页。题干、答案或选项改变后不得误命中旧版。切换模型保留原分析及来源，主动重新分析才生成新结果。
5. **覆盖所有页面。** 练习和笔记详情支持解析、重新分析与多轮追问。收藏和错题提供只读历史翻看。关闭单题 AI 后保留历史可见性。导入纠错、批量补解析、题库报告保留原有预览和确认流程。应用到题库的解析走 M2、M5，临时问答不上传。
6. **用量和清理。** 对照 `AiUsageStore.ets` 显示本机用量、来源和统计区间，同一请求完成只记一次。未提供用量时避免伪造数值。按库提供清理清单，单题缓存、题库报告、用量和凭证分开管理。

## 同一道题怎样匹配

| 场景 | 结果 |
| --- | --- |
| 同库同题，内容、展示顺序和作答一致 | 优先精确命中该次解析 |
| 练习乱序，回到笔记本原序 | 按题目级键回退近期解析，按原选项身份重新对应并提示来源，无法可靠对应时不误标字母 |
| 作答变化 | 新解析按新作答保存。回退的历史不能冒充本次分析 |
| 相同题目在做题、背题、收藏、错题间切换 | 按库 ID、题目 ID 和内容指纹共享该题追问。不同库同题号、不同题目版本不得串用 |
| 单题和批量回填 | 单题按请求中的显示键映射，批量按题库原始键映射。总解析与逐项理由分开 |

## 验收与交接

- 制作无真实凭证的响应样本。按 `ai-client.mjs`、`ai-usage.mjs`、`ai-answer-markdown.mjs`、`ai-analysis-paragraphs.mjs`、`latex-display.mjs` 编写安卓测试。检查表格、代码、公式、普通金额、长段落与原文编辑。
- 在两配置间切换，模拟旧请求迟到、批处理时更换模型、重复完成回调、清空配置、缓存损坏。核对结果归属、用量计数和失败后的老记录。
- 用 F2、F3 跨页面查看解析和连续三轮追问。验证正确选项文字与解析对应。交给 M7 缓存分类和界面状态。模拟响应、实际在线调用分别报告，未经授权不消耗真实服务额度。
