import { diagnostics, logFeature, logReport } from '../../apps/harmony/entry/src/main/ets/state/Diagnostics.ts';
// M8：AI 客户端纯逻辑自检 — SSE 累积器 / 端点与错误格式化 / 请求体与载荷构建 /
// 五类结果解析（核对/补解析/单题分析/AI 重构/题库分析）/ 建议应用规则与练习页乱序映射
// 运行：node --import ./test/harmony-parser-regression/ts-node.mjs test/harmony-parser-regression/ai-client.mjs
import assert from 'node:assert/strict';

const base = '../../apps/harmony/entry/src/main/ets';
const { Question, QuestionType, Option } = await import(new URL(`${base}/domain/Models.ts`, import.meta.url));
const { AiStreamCallback, AiReviewSuggestion, AiAnalysisSuggestion, AiSingleQuestionAnalysis, AiOptionAnalysis } =
  await import(new URL(`${base}/ai/AiTypes.ts`, import.meta.url));
const { AiSseAccumulator, appendAiReasoningPreview } = await import(new URL(`${base}/ai/AiSse.ts`, import.meta.url));
const {
  validateAiConfig, normalizeChatEndpoint, formatAiHttpError, extractApiErrorMessage,
  buildChatRequestBody, contentFromChatResponse, reviewUserPayload, analysisUserPayload,
  singleQuestionUserPayload, freeAskUserPayload, bankAnalysisUserPayload, refactorUserPayload,
  parseReviewSuggestions, parseAnalysisSuggestions, parseSingleQuestionAnalysis,
  parseRefactorResult, parseBankAnalysis
} = await import(new URL(`${base}/ai/AiCodec.ts`, import.meta.url));
const {
  canApplyAiSuggestion, isActionableAiSuggestion, mergeAiReviewSuggestions, aiSuggestionsForQuestion,
  shouldApplyAiAnalysis, applyAiAnalysisSuggestion, applyAiReviewSuggestion, aiConfidenceLabel,
  aiSuggestionApplySummary, aiDisplayQuestionWithAnswer
} = await import(new URL(`${base}/ai/AiSuggestions.ts`, import.meta.url));
const prompts = await import(new URL(`${base}/ai/AiPrompts.ts`, import.meta.url));
const { practiceDisplayOptions } = await import(new URL(`${base}/state/OptionShuffle.ts`, import.meta.url));
const {
  AiQuestionTurn, SingleQuestionAiCacheStorage, SingleQuestionAiCacheStore, singleQuestionAiCacheKey,
  singleQuestionAiQuestionKey, displayOptionOrderCode, formatDisplayOrderDiffNote,
  formatFallbackAnalysisNote, normalizeUserAnswerForAiCache, isCompleteSingleQuestionAnalysis
} = await import(new URL(`${base}/ai/AiSingleQuestionCacheCodec.ts`, import.meta.url));

function makeQ(id, stem, type = QuestionType.SINGLE, answer = ['A'], analysis = '') {
  const q = new Question(id, type, stem);
  q.options = [new Option('A', '甲'), new Option('B', '乙'), new Option('C', '丙'), new Option('D', '丁')];
  q.answer = answer;
  q.number = id.replace('q', '');
  q.analysis = analysis;
  return q;
}

// ---------- SSE 累积器 ----------

function runSse(chunks) {
  let reasoning = '';
  let contentSnapshots = [];
  let doneWith = '';
  const acc = new AiSseAccumulator(new AiStreamCallback(
    (r) => { reasoning += r; },
    (c) => { contentSnapshots.push(c); },
    (f) => { doneWith = f; }));
  for (const chunk of chunks) {
    acc.push(chunk);
  }
  const full = acc.finish();
  return { reasoning, contentSnapshots, full, doneWith };
}

{
  const r = runSse([
    'data: {"choices":[{"delta":{"reasoning_content":"先想"}}]}\r\n\r',
    '\ndata: {"choices":[{"delta":{"reasoning_content":"再想"}}]}\n',
    'data: {"choices":[{"delta":{"content":"你好"}}]}\nda',
    'ta: {"choices":[{"delta":{"content":"，世界"}}]}\ndata: [DONE]\ndata: {"choices":[{"delta":{"content":"DONE后应忽略"}}]}\n'
  ]);
  assert.equal(r.reasoning, '先想再想', 'reasoning 两个增量拼接（含 \\r\\n 与块边界）');
  assert.deepEqual(r.contentSnapshots, ['你好', '你好，世界'], 'content 收到的是累计全文');
  assert.equal(r.full, '你好，世界', 'finish 返回 trim 后全文');
}

{
  const r = runSse([': keep-alive 注释行\n', 'event: x\n', 'data: not-json\n', 'data: {"no":"choices"}\n']);
  assert.equal(r.full, '', '非 data 行/坏 JSON/无 choices 全部静默跳过');
}

{
  // 无尾换行的残行由 finish() 冲刷
  const r = runSse(['data: {"choices":[{"delta":{"content":"tail"}}]}']);
  assert.equal(r.full, 'tail', 'finish 冲刷无换行残行');
}

{
  let preview = '';
  const acc = new AiSseAccumulator(new AiStreamCallback(
    (chunk) => { preview = appendAiReasoningPreview(preview, chunk); }, () => {}, () => {}));
  const push = (delta) => acc.push(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\n`);
  push({ reasoning_content: '第一段\r' });
  assert.equal(preview.trimEnd(), '第一段');
  push({ reasoning_content: '\n\n  ' });
  assert.equal(preview.trimEnd(), '第一段', '空行不清空预览，跨块换行保留边界');
  push({ reasoning_content: '第二段 ' });
  push({ reasoning_content: '接着写\n第三段' });
  push({ reasoning_content: '继续' });
  assert.equal(preview, '第三段继续', '预览只保留最新的非空行');
  push({ reasoning_content: '\n' + '🧠'.repeat(200) + '末尾' + ' '.repeat(200) });
  assert.equal(preview.trimEnd(), '🧠'.repeat(158) + '末尾', '长行保留尾部和完整字符');
  push({ content: '{"analysis":' });
  push({ content: '"正式分析"}' });
  assert.equal(acc.finish(), '{"analysis":"正式分析"}');
  assert.ok(preview.trimEnd().endsWith('末尾'), '正式结果不会进入思考预览');
}

// ---------- 端点与错误格式化 ----------

assert.equal(normalizeChatEndpoint('https://api.deepseek.com'), 'https://api.deepseek.com/chat/completions');
assert.equal(normalizeChatEndpoint('https://api.deepseek.com/'), 'https://api.deepseek.com/chat/completions');
assert.equal(normalizeChatEndpoint('https://x/v1/chat/completions'), 'https://x/v1/chat/completions', '已带后缀不重复拼');
assert.throws(() => normalizeChatEndpoint('http://api.deepseek.com'), /https/, '明文 HTTP 拒绝');
assert.throws(() => normalizeChatEndpoint(''), /https/);

assert.throws(() => validateAiConfig('', 'k', 'm'), /API 地址/);
assert.throws(() => validateAiConfig('u', '', 'm'), /API Key/);
assert.throws(() => validateAiConfig('u', 'k', ''), /模型名称/);

assert.equal(extractApiErrorMessage('{"error":{"message":"Authentication Fails, key bad"}}'), 'Authentication Fails, key bad');
assert.equal(extractApiErrorMessage('{"message":"root msg"}'), 'root msg');
assert.equal(extractApiErrorMessage('plain text body'), 'plain text body');
assert.equal(extractApiErrorMessage(''), '');

assert.match(formatAiHttpError(401, '{"error":{"message":"Auth Fails"}}'), /HTTP 401，API Key 无效、余额不足或无权限：Auth Fails/);
assert.match(formatAiHttpError(500, ''), /HTTP 500，服务商接口暂时异常$/);
assert.match(formatAiHttpError(404, ''), /API 地址或模型路径不正确/);
assert.match(formatAiHttpError(429, ''), /请求过于频繁或额度受限/);
assert.match(formatAiHttpError(400, ''), /请求格式或模型参数不被接口接受/);
assert.match(formatAiHttpError(322, ''), /接口返回异常/);

// ---------- 请求体 / 载荷构建 ----------

{
  const body = JSON.parse(buildChatRequestBody('deepseek-chat', ' sys ', 'user-payload', 64, false));
  assert.equal(body.model, 'deepseek-chat');
  assert.equal(body.temperature, 0.1);
  assert.equal(body.messages[0].role, 'system');
  assert.equal(body.messages[0].content, 'sys', 'system prompt trim');
  assert.equal(body.messages[1].content, 'user-payload');
  assert.equal(body.max_tokens, 64);
  assert.equal(body.stream, undefined);
  const streamBody = JSON.parse(buildChatRequestBody('m', 's', 'u', null, true));
  assert.equal(streamBody.stream, true);
  assert.equal(streamBody.max_tokens, undefined);
}

{
  const q = makeQ('q1', '题干一', QuestionType.SINGLE, ['A'], '已有解析');
  const q2 = new Question('q2', QuestionType.BLANK, '多空题');
  q2.number = '2';
  q2.blankAnswers = [['甲', '甲备'], ['乙']];
  const payload = JSON.parse(reviewUserPayload([q, q2]));
  assert.equal(payload.task, 'review_questions');
  assert.ok(payload.outputFormat.items[0].questionId === '题目ID', '输出契约存在');
  assert.equal(payload.questions.length, 2);
  assert.equal(payload.questions[0].type, 'single', '题型小写');
  assert.equal(payload.questions[0].questionId, 'q1');
  assert.equal(payload.questions[0].index, 0);
  assert.deepEqual(payload.questions[1].blankAnswers, [['甲', '甲备'], ['乙']], '多空嵌套数组');
}

{
  const question = makeQ('q1', '题');
  question.options[1].analysis = '原解析';
  const payload = JSON.parse(singleQuestionUserPayload(question, ['B']));
  assert.equal(payload.task, 'single_question_analysis');
  assert.equal(payload.question.questionId, 'q1');
  assert.deepEqual(payload.userAnswer, ['B']);
  assert.equal(payload.question.options[1].analysis, '原解析');
  assert.deepEqual(payload.outputFormat.optionAnalyses.map((item) => item.key), ['A']);
  assert.deepEqual(JSON.parse(analysisUserPayload([question])).outputFormat.items[0].optionAnalyses,
    payload.outputFormat.optionAnalyses);
  assert.match(payload.note, /不会自动修改题库/);
}

{
  const q = makeQ('q1', '判断题干', QuestionType.JUDGE, ['A'], '解析内容');
  const payload = JSON.parse(freeAskUserPayload(q, '  为什么选A？ '));
  assert.equal(payload.questionContext.type, 'judge');
  assert.deepEqual(payload.questionContext.answer, ['A']);
  assert.equal(payload.questionContext.options.length, 4);
  assert.equal(payload.userQuestion, '为什么选A？', 'userQuestion trim');
}

{
  const questions = [];
  for (let i = 0; i < 205; i++) {
    const q = makeQ(`q${i}`, `题${i}`);
    q.number = String(205 - i); // 逆序题号，验证按题号排序截断
    questions.push(q);
  }
  const req = bankAnalysisUserPayload(questions, '大库');
  assert.equal(req.truncated, true);
  assert.equal(req.sentCount, 200, '超 200 截断');
  const payload = JSON.parse(req.userPayload);
  assert.equal(payload.totalCount, 205);
  assert.match(payload.note, /题库共 205 题，已按题号排序取前 200 题/);
  assert.equal(payload.questions[0].number, '1', '按题号升序取前 200');
  assert.equal(payload.questions.length, 200);
  assert.equal(payload.questionTypes.single, 205);
  const small = bankAnalysisUserPayload([makeQ('q1', 'x')], '小库');
  assert.equal(small.truncated, false);
  assert.equal(JSON.parse(small.userPayload).note, '');
}

{
  const payload = JSON.parse(refactorUserPayload('原始文本', '答案文本', [makeQ('q1', 'x')], ['警告一']));
  assert.equal(payload.task, 'refactor_questions');
  assert.equal(payload.sourceText, '原始文本');
  assert.equal(payload.currentQuestionCount, 1);
  assert.deepEqual(payload.warnings, ['警告一']);
  assert.ok(payload.outputFormat.mode.includes('clean_text'));
}

// ---------- 非流式响应解析 ----------

assert.equal(contentFromChatResponse('{"choices":[{"message":{"content":"答案内容"}}]}'), '答案内容');
assert.throws(() => contentFromChatResponse('{"choices":[]}'), /没有返回 choices/);
assert.throws(() => contentFromChatResponse('{"choices":[{"message":{"content":""}}]}'), /返回内容为空/);
assert.throws(() => contentFromChatResponse('not json'), /无法解析/);

// ---------- 核对建议解析 + 应用规则 ----------

const reviewContent = JSON.stringify({ items: [
  { questionId: 'q1', status: 'warning', issueTypes: ['answer_mismatch'], reason: '答案与选项不符',
    suggestion: '请人工核对', riskLevel: 'needs_confirm', suggestedType: 'multiple',
    suggestedAnswer: ['a', 'c'], suggestedQuestion: 'null', suggestedOptions: [], suggestedAnalysis: null, confidence: 0.82 },
  { questionId: 'q2', status: 'ok', issueTypes: [], reason: '', suggestion: '', riskLevel: 'auto_safe',
    canApply: false, needHumanReview: false, suggestedType: null, suggestedAnswer: [], suggestedQuestion: null,
    suggestedOptions: [], suggestedAnalysis: null },
  { questionId: 'q3', status: 'error', reason: '缺选项', riskLevel: 'hard_error', canApply: true,
    suggestedType: 'single', suggestedAnswer: ['B'], confidence: 0.4 },
  { questionId: '', status: 'warning' }
]});
const suggestions = parseReviewSuggestions('```json\n' + reviewContent + '\n```');
assert.equal(suggestions.length, 3, '空 questionId 丢弃；代码块围栏剥离');
const s1 = suggestions[0];
assert.deepEqual(s1.suggestedAnswer, ['A', 'C'], '答案大写');
assert.equal(s1.suggestedQuestion, null, '字面量 "null" 视为 null');
assert.equal(s1.canApply, true, 'needs_confirm + 有结构化建议 → 默认可采纳');
assert.equal(s1.needHumanReview, true);
const s2 = suggestions[1];
assert.equal(isActionableAiSuggestion(s2), false, '纯 ok 项不可操作');
const s3 = suggestions[2];
assert.equal(canApplyAiSuggestion(s3), false, 'hard_error 即便模型给 canApply=true 也不可采纳');

assert.equal(aiSuggestionsForQuestion('q1', suggestions).length, 1);
assert.match(aiSuggestionApplySummary(s1), /题型→多选题、答案→AC/);

{
  const merged = mergeAiReviewSuggestions([s1, s2], [s3], ['q1']);
  assert.equal(merged.length, 2, '已处理的 q1 被替换；纯 ok 的 incoming 被过滤');
  assert.equal(merged[0].questionId, 'q2');
  assert.equal(merged[1].questionId, 'q3');
}

{
  // 采纳：题型改多选 + 选项替换 + 答案归一
  const q = makeQ('q1', '单选改多选', QuestionType.SINGLE, ['A'], '');
  const sugg = new AiReviewSuggestion('q1', 'warning', [], 'r', 's', 'multiple', ['c', 'a', 'c'],
    null, [new Option('A', '新甲'), new Option('C', '新丙')], null, 'needs_confirm', true, true, 0.9);
  const applied = applyAiReviewSuggestion(q, sugg);
  assert.equal(applied.type, QuestionType.MULTIPLE);
  assert.deepEqual(applied.answer, ['A', 'C'], '多选答案去重排序');
  assert.equal(applied.options.length, 2);
  assert.equal(q.type, QuestionType.SINGLE, '原题不被改动');

  const judge = applyAiReviewSuggestion(makeQ('q2', '判断', QuestionType.JUDGE, ['A']),
    new AiReviewSuggestion('q2', 'warning', [], '', '', 'judge', ['正确'], null,
      [new Option('A', '错误'), new Option('B', '正确')], null, 'needs_confirm', true, true, 0.9));
  assert.deepEqual(judge.answer, ['B'], '判断题建议与实际选项对应');

  const noOptionsJudge = applyAiReviewSuggestion(
    (() => { const q = makeQ('q3', '无选项判断', QuestionType.JUDGE, []); q.options = []; return q; })(),
    new AiReviewSuggestion('q3', 'warning', [], '', '', null, [], null, [], null, 'needs_confirm', true, true, 0.9));
  assert.equal(noOptionsJudge.options.length, 2, '判断题无选项时补默认选项');
}

// ---------- 补解析判定与写入 ----------

assert.equal(shouldApplyAiAnalysis(makeQ('q1', 'x', QuestionType.SINGLE, ['A'], '')), true);
assert.equal(shouldApplyAiAnalysis(makeQ('q1', 'x', QuestionType.SINGLE, ['A'], '短')), true, '<20 字算缺');
assert.equal(shouldApplyAiAnalysis(makeQ('q1', 'x', QuestionType.SINGLE, ['A'], '无')), true);
{
  const q = makeQ('q1', 'x', QuestionType.SINGLE, ['A'], '已有总解析');
  assert.equal(shouldApplyAiAnalysis(q), true, '有总解析，仍可补逐项理由');
  q.options.forEach((option) => { option.analysis = '已有逐项理由'; });
  assert.equal(shouldApplyAiAnalysis(q), false, '逐项理由与总解析均齐全');
}
{
  const subjective = makeQ('q1', '简答', QuestionType.SHORT, [], '');
  subjective.options = [];
  assert.equal(shouldApplyAiAnalysis(subjective), true, '简答无答案无选项也补');
  const applied = applyAiAnalysisSuggestion(subjective, new AiAnalysisSuggestion('q1', ' 参考作答内容 ', false, 1));
  assert.deepEqual(applied.answer, ['参考作答内容'], '简答无答案 → 参考作答进 answer');
  assert.equal(applied.analysis, '参考作答内容');
  const objective = applyAiAnalysisSuggestion(makeQ('q2', 'x', QuestionType.SINGLE, ['A'], ''),
    new AiAnalysisSuggestion('q2', '解析 X', false, 1));
  assert.deepEqual(objective.answer, ['A'], '客观题答案不动');
}

{
  const question = makeQ('q1', '多选题', QuestionType.MULTIPLE, ['A', 'B'], '已有总解析');
  question.options[0].analysis = '保留 A 项';
  question.options[1].text = question.options[0].text;
  const [suggestion] = parseAnalysisSuggestions(JSON.stringify({ items: [{
    questionId: 'q1', analysis: '', optionAnalyses: [
      { key: 'z', analysis: '未知项' },
      { key: ' b ', analysis: 'B 项新理由' },
      { key: 'A', analysis: 'A 项新理由' },
      { key: 'D', analysis: '冲突理由 1' },
      { key: 'd', analysis: '冲突理由 2' }
    ]
  }] }));
  const updated = applyAiAnalysisSuggestion(question, suggestion);
  assert.deepEqual(updated.options.map((option) => option.analysis), ['保留 A 项', 'B 项新理由', '', '']);
  assert.equal(updated.analysis, '已有总解析');
  assert.deepEqual(updated.answer, ['A', 'B']);
  assert.equal(question.options[1].analysis, '', '原题不因预览改变');
  assert.equal(applyAiAnalysisSuggestion(question, suggestion, true).options[0].analysis, 'A 项新理由');
}

// ---------- 单题分析解析 ----------

{
  const r = parseSingleQuestionAnalysis(JSON.stringify(
    { questionId: 'q1', suggestedAnswer: ['A', 'B'], matchesLocalAnswer: true, analysis: '排除法', confidence: 'high', needsReview: false, warning: '' }), 'fallback');
  assert.equal(r.suggestedAnswer, 'A / B', '数组答案 join');
  assert.equal(r.matchesLocalAnswer, true);
  assert.equal(r.confidence, 'HIGH');
  assert.equal(aiConfidenceLabel(r.confidence), '可信度 高');

  const r2 = parseSingleQuestionAnalysis(JSON.stringify({ suggestedAnswer: '正确', confidence: 'LOW' }), 'fb');
  assert.equal(r2.questionId, 'fb', '缺 id 回退');
  assert.equal(r2.matchesLocalAnswer, null, '缺字段为 null');
  assert.equal(r2.needsReview, true, 'LOW 置信度默认需复核');
  assert.equal(r2.analysis, 'AI 未返回有效解析。');
  assert.equal(r2.suggestedAnswer, '正确');
  const r2b = parseSingleQuestionAnalysis(JSON.stringify({ suggestedAnswer: '正确' }), 'fb');
  assert.equal(r2b.needsReview, false, '无置信度默认 MEDIUM 不复核');

  const r3 = parseSingleQuestionAnalysis('{"matchesLocalAnswer":null,"suggestedAnswer":"","confidence":""}', 'fb');
  assert.equal(r3.suggestedAnswer, '无法判断');
  assert.equal(r3.confidence, 'MEDIUM');
  const r4 = parseSingleQuestionAnalysis(JSON.stringify({
    optionAnalyses: [
      { key: 'D', analysis: '乱序后 D 项' },
      { key: 'Z', analysis: '不存在的选项' },
      { key: 'a', analysis: '乱序后 A 项' }
    ]
  }), 'fb', ['A', 'B', 'C', 'D']);
  assert.equal(r4.analysis, '');
  assert.deepEqual(['A', 'B', 'D'].map((key) => r4.optionAnalysisForKey(key)), ['乱序后 A 项', '', '乱序后 D 项']);
  assert.equal(r4.optionAnalysisForKey('Z'), '');
}

// ---------- AI 重构解析 ----------

{
  const cleaned = parseRefactorResult(JSON.stringify(
    { mode: '', cleanedText: '1.题干\n答案：A', cleanedAnswerText: '', questions: [], notes: ['n1'] }));
  assert.equal(cleaned.mode, 'clean_text', '无 mode 有 cleanedText → clean_text');
  assert.equal(cleaned.cleanedText, '1.题干\n答案：A');
  assert.deepEqual(cleaned.notes, ['n1']);

  const direct = parseRefactorResult(JSON.stringify({ mode: 'direct_questions', questions: [
    { number: '1', type: '判断题', question: '判断一', answer: '正确' },
    { number: '', type: '多选题', question: '多选一', options: [
      { key: 'a', text: '甲', analysis: '甲项理由' }, { key: '', text: '' }
    ], answer: ['C', 'A'] },
    { type: 'blank', question: '多空一', blankAnswers: [['主1', '备1', '备2', '备3'], ['第二空']], answer: [] },
    { question: '  ', type: 'single' },
    { number: '5', type: '填空', question: '单空', answer: '文本答案' }
  ]}));
  assert.equal(direct.questions.length, 4, '空题干丢弃');
  const [judge, multi, blank, single] = direct.questions;
  assert.equal(judge.type, QuestionType.JUDGE);
  assert.deepEqual(judge.answer, ['A'], 'AI 判断题用默认选项保存答案键');
  const reversed = parseRefactorResult(JSON.stringify({ mode: 'direct_questions', questions: [
    { type: '判断题', question: '选择实际选项', options: [{ key: 'A', text: '错误' }, { key: 'B', text: '正确' }],
      answer: '正确' }
  ]}));
  assert.deepEqual(reversed.questions[0].answer, ['B'], 'AI 判断题按实际选项保存');
  assert.equal(multi.number, '2', '缺号回退 index+1');
  assert.equal(multi.options.length, 1, 'key/text 全空选项丢弃');
  assert.equal(multi.options[0].analysis, '甲项理由', 'AI 重构保留原有逐项解析');
  assert.deepEqual(multi.answer, ['C', 'A'], '多选答案大写保序不排序（排序只在核对采纳路径，对齐 Android）');
  assert.equal(blank.type, QuestionType.BLANK);
  assert.deepEqual(blank.blankAnswers[0], ['主1', '备1', '备2'], '每空备选最多 3 个去重');
  assert.deepEqual(blank.answer, ['主1；第二空'], '多空兼容答案（首答案；连接）');
  assert.equal(single.type, QuestionType.BLANK);
  assert.deepEqual(single.answer, ['文本答案'], '填空答案不拆字母');
}

// ---------- 题库分析解析 ----------

{
  const raw = JSON.stringify({
    clusters: [{ topic: '  ', questionNumbers: ['1', ' ', '3'], reason: '同知识点' }, { topic: 'T2', questionNumbers: [] }],
    confusingPairs: [{ questionA: '1', questionB: '2', reason: 'r' }],
    progressions: [{ chain: ['1'], description: '链太短丢弃' }, { chain: ['1', '2', '3'], description: '递进' }],
    memoryTips: ['tip1', ' ', 'tip2'],
    entityKnowledgeMap: [
      { entity: '华法林', category: '药物类', appearances: [{ questionNumber: '5', knowledgePoint: '抗凝' }, { questionNumber: '12', knowledgePoint: '相互作用' }] },
      { entity: '孤儿', category: 'x', appearances: [{ questionNumber: '9', knowledgePoint: '仅一次丢弃' }] },
      { entity: '', category: 'y', appearances: [] }
    ]
  });
  const a = parseBankAnalysis('```json\n' + raw + '\n```');
  assert.equal(a.overview, 'AI 没有返回概述。', '空概述默认文案');
  assert.equal(a.clusters[0].topic, '未命名分组');
  assert.deepEqual(a.clusters[0].questionNumbers, ['1', '3']);
  assert.equal(a.clusters.length, 2);
  assert.equal(a.progressions.length, 1, '链长<2 丢弃');
  assert.deepEqual(a.memoryTips, ['tip1', 'tip2']);
  assert.equal(a.entityKnowledgeMap.length, 1, '出现<2 次实体丢弃');
  assert.equal(a.entityKnowledgeMap[0].entity, '华法林');
  assert.equal(a.reviewStrategy, '暂无特别建议。');
}

// ---------- 练习页乱序映射 ----------

{
  const q = makeQ('q1', '乱序题', QuestionType.MULTIPLE, ['A', 'C'], '解析');
  q.options[1].analysis = '乙项原解析';
  const display = practiceDisplayOptions(q, true, 42, 'session-key');
  if (display.some((o) => o.displayKey !== o.originalKey)) {
    const view = aiDisplayQuestionWithAnswer(q, display, ['A', 'B']);
    for (let i = 0; i < display.length; i++) {
      assert.equal(view.question.options[i].key, display[i].displayKey, '选项字母=展示字母');
      assert.equal(view.question.options[i].text, display[i].text);
      assert.equal(view.question.options[i].analysis,
        q.options.find((option) => option.key === display[i].originalKey).analysis);
    }
    const remap = (k) => display.find((o) => o.originalKey === k).displayKey;
    assert.deepEqual(view.question.answer, ['A', 'C'].map(remap), '答案跟随重映射（保持原顺序）');
    assert.deepEqual(view.userAnswer, ['A', 'B'].map(remap), '用户答案跟随重映射');
  } else {
    // ponytail: 种子 42 恰好未乱序时退化为恒等断言（OptionShuffle 行为另由 M4 回归覆盖）
    const view = aiDisplayQuestionWithAnswer(q, display, ['A']);
    assert.deepEqual(view.question.answer, ['A', 'C']);
    assert.deepEqual(view.userAnswer, ['A']);
  }
  const identity = aiDisplayQuestionWithAnswer(q, q.options.map((o) =>
    ({ displayKey: o.key, originalKey: o.key, text: o.text, analysis: o.analysis })), ['B']);
  assert.deepEqual(identity.question.answer, ['A', 'C'], '未乱序时恒等');
}

// ---------- 提示词契约 ----------

for (const key of ['AI_REVIEW_SYSTEM_PROMPT', 'AI_ANALYSIS_SYSTEM_PROMPT', 'AI_SINGLE_QUESTION_ANALYSIS_SYSTEM_PROMPT',
  'AI_REFACTOR_SYSTEM_PROMPT', 'AI_FREE_ASK_SYSTEM_PROMPT', 'AI_BANK_ANALYSIS_SYSTEM_PROMPT']) {
  assert.ok(typeof prompts[key] === 'string' && prompts[key].length > 200, `${key} 非空`);
}
assert.match(prompts.AI_REVIEW_SYSTEM_PROMPT, /hard_error/);
assert.match(prompts.AI_BANK_ANALYSIS_SYSTEM_PROMPT, /entityKnowledgeMap/);

console.log('ai-client ALL PASS');

// DeepSeek 思考档位在流式和非流式载荷中一致；默认不干扰兼容接口。
for (const stream of [false, true]) {
  for (const level of ['none', 'low', 'high', 'max']) {
    const body = JSON.parse(buildChatRequestBody('model', 'system', 'user', null, stream, level));
    assert.equal(body.reasoning_effort, level);
    assert.equal(body.thinking.type, level === 'none' ? 'disabled' : 'enabled');
    if (level !== 'none') assert.equal(body.temperature, undefined);
  }
  const defaults = JSON.parse(buildChatRequestBody('model', 'system', 'user', null, stream, 'default'));
  assert.equal(defaults.reasoning_effort, undefined);
  assert.equal(defaults.thinking, undefined);
}
console.log('AI thinking levels: ALL PASS');

// ---------- 单题 AI 解析本地缓存 ----------
{
  const files = new Map();
  const makeStore = () => new SingleQuestionAiCacheStore(new SingleQuestionAiCacheStorage(
    (scope) => files.has(scope) ? JSON.parse(files.get(scope)) : null,
    (scope, text) => { files.set(scope, text); return true; }
  ));
  const scope = '/data/app/files';
  let store = makeStore();
  const q = makeQ('q1', '单题缓存题干', QuestionType.SINGLE, ['A'], '原总解析');
  q.options[0].analysis = '甲原解析';
  const unshuffled = practiceDisplayOptions(q, false, 1, 'b1#q1');

  const fixedA = parseSingleQuestionAnalysis(JSON.stringify({
    questionId: 'q1',
    suggestedAnswer: 'A',
    matchesLocalAnswer: true,
    optionAnalyses: [
      { key: 'A', analysis: '选 A 正确理由' },
      { key: 'B', analysis: 'B 干扰项理由' }
    ],
    analysis: '选 A 的总解析',
    confidence: 'HIGH',
    needsReview: false,
    warning: '核对提示 A'
  }), 'q1', ['A', 'B', 'C', 'D']);
  const fixedB = parseSingleQuestionAnalysis(JSON.stringify({
    questionId: 'q1',
    suggestedAnswer: 'A',
    matchesLocalAnswer: true,
    optionAnalyses: [
      { key: 'A', analysis: '选 B 场景 A 理由' },
      { key: 'B', analysis: '选 B 错因分析' }
    ],
    analysis: '错选 B 的总解析',
    confidence: 'MEDIUM',
    needsReview: true,
    warning: '注意审题'
  }), 'q1', ['A', 'B', 'C', 'D']);

  fixedA.sourceModel = 'gemini-test';
  assert.equal(isCompleteSingleQuestionAnalysis(fixedA), true);
  assert.equal(store.save(scope, 'bank-1', q, unshuffled, ['A'], fixedA), true);
  assert.equal(store.load(scope, 'bank-1', q, unshuffled, ['B']), null, '选 B 时不显示 A 的错因');
  assert.equal(store.load(scope, 'bank-1', q, unshuffled, []), null, '未作答/背题不显示 A 的错因');
  assert.equal(store.load(scope, 'bank-2', q, unshuffled, ['A']), null, '不同来源题库隔离');

  assert.equal(store.save(scope, 'bank-1', q, unshuffled, ['B'], fixedB), true);
  // 模拟冷启动：新建 Store 从持久化 JSON 重读
  store = makeStore();
  const reloadedA = store.load(scope, 'bank-1', q, unshuffled, ['A']);
  const reloadedB = store.load(scope, 'bank-1', q, unshuffled, ['B']);
  assert.ok(reloadedA instanceof AiSingleQuestionAnalysis, '恢复完整类实例');
  assert.equal(reloadedA.suggestedAnswer, 'A');
  assert.equal(reloadedA.sourceModel, 'gemini-test');
  assert.equal(reloadedB.sourceModel, '');
  assert.equal(reloadedA.matchesLocalAnswer, true);
  assert.equal(reloadedA.warning, '核对提示 A');
  assert.equal(reloadedA.optionAnalysisForKey('A'), '选 A 正确理由');
  assert.equal(reloadedA.optionAnalysisForKey('B'), 'B 干扰项理由');
  assert.equal(reloadedA.analysis, '选 A 的总解析');
  assert.equal(reloadedB.needsReview, true);
  assert.equal(reloadedB.optionAnalysisForKey('B'), '选 B 错因分析');

  // 无效返回不写入且不覆盖旧缓存
  const invalid = parseSingleQuestionAnalysis('{}', 'q1', ['A', 'B', 'C', 'D']);
  assert.equal(isCompleteSingleQuestionAnalysis(invalid), false);
  assert.equal(store.save(scope, 'bank-1', q, unshuffled, ['A'], invalid), false);
  assert.equal(store.load(scope, 'bank-1', q, unshuffled, ['A']).analysis, '选 A 的总解析');

  // 多选题按选中的选项组合匹配（顺序无关）
  const multi = makeQ('qm', '多选题干', QuestionType.MULTIPLE, ['A', 'C'], '多选原解析');
  const multiDisplay = practiceDisplayOptions(multi, false, 1, 'b1#qm');
  assert.equal(store.save(scope, 'bank-1', multi, multiDisplay, ['C', 'A'], fixedA), true);
  assert.equal(store.load(scope, 'bank-1', multi, multiDisplay, ['A', 'C']).analysis, '选 A 的总解析');
  assert.equal(store.load(scope, 'bank-1', multi, multiDisplay, ['A']), null, '漏选组合不命中');

  // 填空题保留空位顺序
  const blankQ = new Question('qb', QuestionType.BLANK, '空一____ 空二____');
  blankQ.blankAnswers = [['甲'], ['乙']];
  assert.equal(store.save(scope, 'bank-1', blankQ, [], ['甲', '乙'], fixedA), true);
  assert.equal(store.load(scope, 'bank-1', blankQ, [], ['甲', '乙']).analysis, '选 A 的总解析');
  assert.equal(store.load(scope, 'bank-1', blankQ, [], ['乙', '甲']), null, '填空交换空位不命中');
  assert.equal(store.save(scope, 'bank-1', blankQ, [], ['甲', ''], fixedB), true);
  assert.equal(store.load(scope, 'bank-1', blankQ, [], ['', '甲']), null);
  assert.deepEqual(normalizeUserAnswerForAiCache(blankQ, [], []), ['', '']);

  // 选项乱序后字母对应内容改变即视为不同版本
  let shuffled = null;
  for (let seed = 1; seed < 50; seed++) {
    const candidate = practiceDisplayOptions(q, true, seed, 'b1#q1');
    if (candidate[0].text !== unshuffled[0].text) {
      shuffled = candidate;
      break;
    }
  }
  assert.ok(shuffled !== null);
  assert.equal(store.load(scope, 'bank-1', q, shuffled, ['A']), null, '打乱后字母内容变更不命中旧缓存');
  assert.equal(store.save(scope, 'bank-1', q, shuffled, ['A'], fixedB), true);
  assert.equal(store.load(scope, 'bank-1', q, shuffled, ['A']).analysis, '错选 B 的总解析');
  assert.equal(store.load(scope, 'bank-1', q, unshuffled, ['A']).analysis, '选 A 的总解析');

  // 编辑题干 / 选项 / 标准答案 / 原解析后旧缓存不再匹配
  const baseKey = singleQuestionAiCacheKey('bank-1', q, unshuffled, ['A']);
  // 旧版本缓存没有 conversations。升级后仍可先读旧解析，再写第一条追问。
  const legacy = JSON.parse(files.get(scope));
  delete legacy.conversations;
  files.set(scope, JSON.stringify(legacy));
  store = makeStore();
  assert.deepEqual(store.history(scope, baseKey), []);
  assert.equal(store.load(scope, 'bank-1', q, unshuffled, ['A']).analysis, fixedA.analysis);
  const otherKey = singleQuestionAiCacheKey('bank-2', q, unshuffled, ['A']);
  const turn = new AiQuestionTurn('one', '为什么选 A？');
  const next = new AiQuestionTurn('two', '再举一个例子');
  assert.ok(store.saveTurn(scope, baseKey, turn));
  assert.ok(store.saveTurn(scope, baseKey, next));
  assert.ok(store.saveTurn(scope, otherKey, turn));
  const answer = new AiQuestionTurn(next.id, next.prompt, '**示例**\n\n第二段', 'gemini-test');
  assert.ok(store.saveTurn(scope, baseKey, answer));
  assert.equal(makeStore().history(scope, baseKey)[1].sourceModel, 'gemini-test');
  store = makeStore();
  assert.deepEqual(store.history(scope, baseKey), [turn, answer]);
  assert.deepEqual(store.history(scope, otherKey), [turn]);
  // 问 AI 按题完全共享：换作答、背题空作答、选项乱序都能读取同一份历史
  assert.deepEqual(store.history(scope, singleQuestionAiCacheKey('bank-1', q, unshuffled, ['B'])), [turn, answer]);
  assert.deepEqual(store.historyForQuestion(scope, 'bank-1', q), [turn, answer]);
  assert.deepEqual(store.history(scope, singleQuestionAiCacheKey('bank-1', q, shuffled, ['B'])), [turn, answer]);
  assert.ok(store.saveTurn(scope, baseKey, new AiQuestionTurn(turn.id, turn.prompt, '稍后到达的回答')));
  assert.deepEqual(store.history(scope, baseKey)[1], answer);
  const readOnly = new SingleQuestionAiCacheStore(new SingleQuestionAiCacheStorage(
    () => JSON.parse(files.get(scope)), () => false
  ));
  assert.equal(readOnly.saveTurn(scope, baseKey, new AiQuestionTurn('third', '无法写入')), false);
  assert.deepEqual(readOnly.history(scope, baseKey), store.history(scope, baseKey));
  const editedStem = makeQ('q1', '修改后的题干', QuestionType.SINGLE, ['A'], '原总解析');
  editedStem.options[0].analysis = '甲原解析';
  assert.notEqual(singleQuestionAiCacheKey('bank-1', editedStem, unshuffled, ['A']), baseKey);
  assert.deepEqual(store.historyForQuestion(scope, 'bank-1', editedStem), [], '改题干后不误命中旧问 AI 历史');
  const editedOptText = makeQ('q1', '单题缓存题干', QuestionType.SINGLE, ['A'], '原总解析');
  editedOptText.options[0].text = '改甲';
  editedOptText.options[0].analysis = '甲原解析';
  assert.equal(store.load(scope, 'bank-1', editedOptText, practiceDisplayOptions(editedOptText, false, 1, 'b1#q1'), ['A']), null);
  assert.equal(store.loadWithFallback(scope, 'bank-1', editedOptText, unshuffled, ['A']), null);
  const editedOptAnalysis = makeQ('q1', '单题缓存题干', QuestionType.SINGLE, ['A'], '原总解析');
  editedOptAnalysis.options[0].analysis = '改甲原解析';
  assert.equal(store.load(scope, 'bank-1', editedOptAnalysis, unshuffled, ['A']), null);
  const editedAnswer = makeQ('q1', '单题缓存题干', QuestionType.SINGLE, ['B'], '原总解析');
  editedAnswer.options[0].analysis = '甲原解析';
  assert.equal(store.load(scope, 'bank-1', editedAnswer, unshuffled, ['A']), null);
  const editedTotalAnalysis = makeQ('q1', '单题缓存题干', QuestionType.SINGLE, ['A'], '改原总解析');
  editedTotalAnalysis.options[0].analysis = '甲原解析';
  assert.equal(store.load(scope, 'bank-1', editedTotalAnalysis, unshuffled, ['A']), null);

  // 问 AI 乱序记录提示 + 旧版 5 元组历史自动升级合并
  const shuffledOrderCode = displayOptionOrderCode(shuffled);
  assert.equal(displayOptionOrderCode(unshuffled), '');
  assert.ok(shuffledOrderCode.includes(':'));
  assert.equal(formatDisplayOrderDiffNote('', unshuffled), '');
  assert.equal(formatDisplayOrderDiffNote(shuffledOrderCode, shuffled), '');
  assert.ok(formatDisplayOrderDiffNote(shuffledOrderCode, unshuffled).includes('提问时选项曾打乱'));
  assert.ok(formatDisplayOrderDiffNote('', shuffled).includes('提问时为原题顺序'));

  const oldFiveKeyA = singleQuestionAiCacheKey('bank-1', q, unshuffled, ['A']);
  const oldFiveKeyB = singleQuestionAiCacheKey('bank-1', q, shuffled, ['B']);
  const upgradeScope = 'upgrade-cache';
  const upgradeFiles = new Map([[upgradeScope, JSON.stringify({
    version: 1,
    entries: {},
    conversations: {
      [oldFiveKeyA]: [
        { id: 'u1', prompt: '原序问题1', reply: '原序回答1', sourceModel: 'm1' },
        { id: 'u-dup', prompt: '重复问', reply: '' }
      ],
      [oldFiveKeyB]: [
        { id: 'u-dup', prompt: '重复问', reply: '补全回答', sourceModel: 'm2' },
        { id: 'u2', prompt: '乱序问题2', reply: '乱序回答2', sourceModel: 'm2' }
      ]
    }
  })]]);
  const upgradeStore = new SingleQuestionAiCacheStore(new SingleQuestionAiCacheStorage(
    (s) => upgradeFiles.has(s) ? JSON.parse(upgradeFiles.get(s)) : null,
    (s, text) => { upgradeFiles.set(s, text); return true; }
  ));
  const mergedHistory = upgradeStore.historyForQuestion(upgradeScope, 'bank-1', q);
  assert.equal(mergedHistory.length, 3, '旧版分散在多个作答/乱序键的问 AI 历史自动合并去重');
  assert.equal(mergedHistory[1].reply, '补全回答');
  assert.equal(mergedHistory[2].displayOrder, shuffledOrderCode, '旧版乱序键自动推断当时选项顺序');

  // AI 解析 loadWithFallback：精确优先 + 按题最新缓存回退 + 乱序选项/参考答案重映射 + summary()
  const fallbackFiles = new Map();
  let fbStore = new SingleQuestionAiCacheStore(new SingleQuestionAiCacheStorage(
    (s) => fallbackFiles.has(s) ? JSON.parse(fallbackFiles.get(s)) : null,
    (s, text) => { fallbackFiles.set(s, text); return true; }
  ));
  assert.deepEqual([fbStore.summary(scope, 'bank-1', q).hasAnalysis, fbStore.summary(scope, 'bank-1', q).askCount], [false, 0]);
  const shuffledAnalysis = parseSingleQuestionAnalysis(JSON.stringify({
    questionId: 'q1',
    suggestedAnswer: 'A',
    matchesLocalAnswer: true,
    optionAnalyses: shuffled.map((opt) => ({ key: opt.displayKey, analysis: `${opt.text}的理由` })),
    analysis: '乱序下选 A 的总解析',
    confidence: 'HIGH',
    needsReview: false,
    warning: ''
  }), 'q1', shuffled.map((opt) => opt.displayKey));
  // 模拟乱序下作答原 A 项（入参为 originalKey），保存时自动映射为乱序显示字母
  assert.equal(fbStore.save(scope, 'bank-1', q, shuffled, ['A'], shuffledAnalysis, null, 1000), true);
  // 原序精确未命中，但 loadWithFallback 回退并重映射回原序字母
  const fbRes = fbStore.loadWithFallback(scope, 'bank-1', q, unshuffled, ['B']);
  assert.ok(fbRes !== null);
  assert.equal(fbRes.exactMatch, false);
  assert.equal(fbRes.optionsRemapped, true);
  assert.deepEqual(fbRes.cachedUserAnswerDisplay, ['A']);
  const origKeyForShuffledA = shuffled.find((opt) => opt.displayKey === 'A').originalKey;
  assert.equal(fbRes.analysis.suggestedAnswer, origKeyForShuffledA, '单选参考答案随选项重映射回当前顺序');
  assert.equal(fbRes.analysis.optionAnalysisForKey('A'), '甲的理由');
  assert.equal(fbRes.analysis.optionAnalysisForKey('B'), '乙的理由');
  assert.ok(formatFallbackAnalysisNote(q, unshuffled, fbRes, ['B']).includes('当时作答：A'));
  assert.ok(formatFallbackAnalysisNote(q, unshuffled, fbRes, [], true).includes('选项字母已按当前顺序对应'));

  // 多选 suggestedAnswer 重映射 + 非纯字母文案保护
  const multiFbAnalysis = parseSingleQuestionAnalysis(JSON.stringify({
    questionId: 'qm',
    suggestedAnswer: 'BD',
    matchesLocalAnswer: true,
    optionAnalyses: shuffled.map((opt) => ({ key: opt.displayKey, analysis: `多选-${opt.text}` })),
    analysis: '多选乱序解析',
    confidence: 'HIGH',
    needsReview: false,
    warning: ''
  }), 'qm', shuffled.map((opt) => opt.displayKey));
  const multiQ = makeQ('qm', '多选题干', QuestionType.MULTIPLE, ['A', 'C'], '多选原解析');
  assert.equal(fbStore.save(scope, 'bank-1', multiQ, shuffled, ['A', 'C'], multiFbAnalysis, null, 2000), true);
  const multiUnshuffled = practiceDisplayOptions(multiQ, false, 1, 'b1#qm');
  const multiFbRes = fbStore.loadWithFallback(scope, 'bank-1', multiQ, multiUnshuffled, []);
  const expectedMultiRemapped = ['B', 'D']
    .map((dk) => shuffled.find((opt) => opt.displayKey === dk).originalKey)
    .sort()
    .join('');
  assert.equal(multiFbRes.analysis.suggestedAnswer, expectedMultiRemapped, '多选参考答案重映射并按字母升序');
  assert.deepEqual(multiFbRes.cachedUserAnswerDisplay, ['A', 'C']);

  const unjudgeable = parseSingleQuestionAnalysis(JSON.stringify({
    questionId: 'q1',
    suggestedAnswer: '无法判断',
    matchesLocalAnswer: null,
    optionAnalyses: [],
    analysis: '文本不足',
    confidence: 'LOW',
    needsReview: true,
    warning: ''
  }), 'q1', ['A', 'B', 'C', 'D']);
  assert.equal(fbStore.save(scope, 'bank-1', q, shuffled, [], unjudgeable, null, 3000), true);
  const latestFb = fbStore.loadWithFallback(scope, 'bank-1', q, unshuffled, []);
  assert.equal(latestFb.analysis.suggestedAnswer, '无法判断', '非纯选项字母文案不被误改');
  assert.ok(formatFallbackAnalysisNote(q, unshuffled, latestFb, []).includes('背题或未作答时生成'));

  assert.equal(fbStore.saveTurnForQuestion(scope, 'bank-1', q, new AiQuestionTurn('t1', '问一下', '回答')), false, '空 reply 更新未先保存问题应拒绝');
  assert.equal(fbStore.saveTurnForQuestion(scope, 'bank-1', q, new AiQuestionTurn('t1', '问一下')), true);
  const qSum = fbStore.summary(scope, 'bank-1', q);
  assert.equal(qSum.hasAnalysis, true);
  assert.equal(qSum.askCount, 1);

  // 笔记本详情场景：未作答原序加载练习乱序缓存 + 重分析生成原序精确缓存 + 双向问 AI 共享
  const nbNoteCheck = fbStore.loadWithFallback(scope, 'bank-1', q, unshuffled, []);
  assert.ok(nbNoteCheck !== null && nbNoteCheck.exactMatch === false);
  assert.equal(formatFallbackAnalysisNote(q, unshuffled, nbNoteCheck, [], true), '历史缓存（背题或未作答时生成，选项字母已按当前顺序对应）');
  const nbTok = fbStore.beginRequest('bank-1', q, unshuffled, []);
  const nbAnalysis = parseSingleQuestionAnalysis(JSON.stringify({
    questionId: 'q1',
    suggestedAnswer: 'A',
    matchesLocalAnswer: true,
    optionAnalyses: unshuffled.map((opt) => ({ key: opt.displayKey, analysis: `笔记本原序-${opt.text}` })),
    analysis: '笔记本原序生成总解析',
    confidence: 'HIGH',
    needsReview: false,
    warning: ''
  }), 'q1', unshuffled.map((opt) => opt.displayKey));
  assert.equal(fbStore.save(scope, 'bank-1', q, unshuffled, [], nbAnalysis, nbTok, 4000), true);
  const nbExact = fbStore.loadWithFallback(scope, 'bank-1', q, unshuffled, []);
  assert.ok(nbExact !== null && nbExact.exactMatch === true && nbExact.analysis.analysis === '笔记本原序生成总解析');
  assert.equal(formatFallbackAnalysisNote(q, unshuffled, nbExact, [], true), '');
  assert.equal(fbStore.loadWithFallback(scope, 'bank-1', q, shuffled, ['A']).exactMatch, true, '练习页原带作答精确缓存仍保留');
  assert.equal(fbStore.saveTurnForQuestion(scope, 'bank-1', q, new AiQuestionTurn('t-nb', '笔记本追问', '', 'deepseek-chat', '')), true);
  assert.equal(fbStore.saveTurnForQuestion(scope, 'bank-1', q, new AiQuestionTurn('t-nb', '笔记本追问', '笔记本追问回答', 'deepseek-chat', '')), true);
  assert.deepEqual(fbStore.historyForQuestion(scope, 'bank-1', q).map((item) => item.id), ['t1', 't-nb']);

  // 请求令牌防过期覆盖 + 删库清理
  const tok1 = store.beginRequest('bank-1', q, unshuffled, ['A']);
  const tok2 = store.beginRequest('bank-1', q, unshuffled, ['A']);
  assert.equal(store.save(scope, 'bank-1', q, unshuffled, ['A'], fixedB, tok2), true);
  assert.equal(store.save(scope, 'bank-1', q, unshuffled, ['A'], fixedA, tok1), false);
  assert.equal(store.load(scope, 'bank-1', q, unshuffled, ['A']).analysis, '错选 B 的总解析');
  assert.equal(store.save(scope, 'bank-2', q, unshuffled, ['A'], fixedA), true);
  store.clearBank(scope, 'bank-1');
  assert.deepEqual(store.history(scope, baseKey), []);
  assert.equal(store.summary(scope, 'bank-1', q).hasAnalysis, false);
  assert.equal(store.summary(scope, 'bank-1', q).askCount, 0);
  assert.equal(store.saveTurn(scope, baseKey, answer), false);
  assert.deepEqual(store.history(scope, otherKey), [turn]);
  assert.equal(store.load(scope, 'bank-1', q, unshuffled, ['A']), null);
  assert.equal(store.loadWithFallback(scope, 'bank-1', q, unshuffled, ['A']), null);
  assert.equal(store.load(scope, 'bank-2', q, unshuffled, ['A']).analysis, '选 A 的总解析');
  store.clearAll(scope);
  assert.deepEqual(makeStore().history(scope, otherKey), []);
  assert.equal(store.entryCount(scope), 0);
}
console.log('Single-question AI cache: ALL PASS');
// Gemini 和多配置。仅用本地构造的数据。
{
  const { AiProfile, AiConnection, AiProfileBook, aiOrigin } = await import(new URL(`${base}/ai/AiProfiles.ts`, import.meta.url));
  const { aiHeaders, aiThinkingOptions, geminiBody, geminiEndpoint, appendGeminiModels, geminiOutput, GEMINI_BASE } =
    await import(new URL(`${base}/ai/Gemini.ts`, import.meta.url));
  const draft = Object.assign(new AiProfile(), { name: '常用', provider: 'Gemini', model: 'gemini-3.1-flash-lite',
    baseUrl: GEMINI_BASE, thinking: 'medium' });
  const c = new AiConnection(draft, 'fixture');
  assert.equal(aiHeaders(c, true)['x-goog-api-key'], c.key);
  assert.equal(aiHeaders(c, true).Authorization, undefined);
  assert.equal(geminiEndpoint(c, false), GEMINI_BASE + '/models/' + c.model + ':generateContent');
  assert.equal(geminiEndpoint(c, true), GEMINI_BASE + '/models/' + c.model + ':streamGenerateContent?alt=sse');
  assert.equal(geminiEndpoint(c, false, true, 'a+b'), GEMINI_BASE + '/models?pageToken=a%2Bb');
  const body = JSON.parse(geminiBody(c, 'system', 'question', true));
  assert.equal(body.systemInstruction.parts[0].text, 'system');
  assert.equal(body.contents[0].parts[0].text, 'question');
  assert.deepEqual(body.generationConfig.thinkingConfig, { includeThoughts: true, thinkingLevel: 'MEDIUM' });
  c.baseUrl = 'https://ai.example.org/proxy/v1beta/models/';
  c.model = 'models/gemini-2.5-flash';
  assert.equal(geminiEndpoint(c, false), 'https://ai.example.org/proxy/v1beta/models/gemini-2.5-flash:generateContent');
  assert.equal(JSON.parse(geminiBody(c, '', '', false)).generationConfig.thinkingConfig.thinkingBudget, 8192);
  assert.deepEqual(aiThinkingOptions('Gemini', 'custom'), ['default']);
  for (const [model, levels] of [
    ['models/gemini-flash-latest', ['low', 'medium', 'high']],
    ['gemini-flash-lite-latest', ['minimal', 'low', 'medium', 'high']],
    ['gemini-pro-latest', ['low', 'medium', 'high']],
    ['gemini-3-pro-preview', ['low', 'high']],
    ['gemini-3.1-pro-preview-customtools', ['low', 'medium', 'high']],
    ['gemini-3.8-flash', ['low', 'medium', 'high']],
    ['gemini-4-neon', ['low', 'medium', 'high', 'xhigh']],
    ['gemini-2.5-flash-preview-09-2025', ['none', 'low', 'medium', 'high']],
    ['gemini-2.5-pro-001', ['low', 'medium', 'high']],
    ['gemini-2.5-pro-preview-tts', []],
    ['gemma-4-31b-it', []]
  ]) {
    assert.deepEqual(aiThinkingOptions('Gemini', model), ['default', ...levels], model);
    for (const stream of [true, false]) {
      for (const thinking of ['default', ...levels, 'max']) {
        const config = JSON.parse(geminiBody({ ...c, model, thinking }, '', '', stream)).generationConfig?.thinkingConfig;
        const expected = {};
        if (stream && levels.length && thinking !== 'none') expected.includeThoughts = true;
        if (levels.includes(thinking)) {
          if (model.startsWith('gemini-2.5')) {
            expected.thinkingBudget = { none: 0, low: 1024, medium: 8192, high: 24576 }[thinking];
          } else {
            expected.thinkingLevel = thinking.toUpperCase();
          }
        }
        assert.deepEqual(config, Object.keys(expected).length ? expected : undefined, model + ' ' + thinking);
      }
    }
  }
  assert.equal(aiOrigin('https://test.org@untrusted.invalid'), '');
  assert.equal(aiOrigin('https://test.org?q=1'), '');
  assert.notEqual(aiOrigin(c.baseUrl), aiOrigin(GEMINI_BASE));
  const models = [];
  const page = JSON.stringify({ models: [
    { name: 'models/embedding', supportedGenerationMethods: ['embedContent'] },
    { name: 'models/flash', supportedGenerationMethods: ['generateContent'] }
  ], nextPageToken: 'next' });
  assert.equal(appendGeminiModels(page, models), 'next');
  appendGeminiModels(page, models);
  assert.deepEqual(models, ['flash']);
  const part = (parts, finishReason) => JSON.stringify({ candidates: [{ content: { parts }, finishReason }] });
  const chunks = [part([{ thought: true, text: '摘要' }, { text: '答' }]), part([{ text: '案' }], 'STOP')];
  assert.equal(geminiOutput(part([{ text: '甲' }, { text: '乙' }], 'STOP'), false).text, '甲乙');
  let summary = '', output = '';
  const cb = new AiStreamCallback(s => summary += s, s => output = s, () => {});
  const stream = new AiSseAccumulator(cb, true);
  for (const ch of chunks.map(x => 'data: ' + x).join('\r\n\r\n')) stream.push(ch);
  assert.equal(stream.finish(), '答案');
  assert.equal(summary, '摘要');
  assert.equal(output, '答案');
  const cut = new AiSseAccumulator(cb, true);
  cut.push('data: ' + chunks[0]);
  assert.throws(() => cut.finish(), /中断/);
  assert.throws(() => geminiOutput(part([{ text: '半截' }], 'MAX_TOKENS'), false), /上限/);
  assert.throws(() => geminiOutput('{"promptFeedback":{"blockReason":"SAFETY"}}', true));
  const secrets = new Map();
  let serial = 0, disk = null, fail = false;
  const io = {
    id: () => String(++serial), write: data => { if (fail) return false; disk = data; return true; },
    add: key => { const id = io.id(); secrets.set(id, key); return id; },
    read: ref => { if (!secrets.has(ref)) throw Error('unavailable'); return secrets.get(ref); },
    remove: ref => secrets.delete(ref)
  };
  const legacy = Object.assign(new AiProfile(), { model: 'deepseek-chat', baseUrl: 'https://api.deepseek.com' });
  let book = new AiProfileBook(io);
  fail = true;
  assert.equal(book.load(null, legacy, 'fixture-a'), false);
  assert.equal(book.connection.key, 'fixture-a');
  assert.equal(secrets.size, 0);
  fail = false;
  book = new AiProfileBook(io);
  assert.ok(book.load(null, legacy, 'fixture-a'));
  const oldId = book.current().id;
  const oldBatch = book.connection;
  assert.equal(aiHeaders(oldBatch, false).Authorization, 'Bearer fixture-a');
  book.save(draft, 'fixture-b');
  const id = book.current().id;
  assert.equal(oldBatch.model, legacy.model);
  assert.equal(oldBatch.key, 'fixture-a');
  assert.ok(!disk.includes('fixture-'));
  assert.equal(book.connection.key, 'fixture-b');
  book.select(oldId);
  book = new AiProfileBook(io);
  assert.ok(book.load(disk, legacy, ''));
  assert.equal(book.connection.key, 'fixture-a');
  book.select(id);
  assert.equal(book.connection.thinking, 'medium');
  assert.equal(JSON.parse(geminiBody(book.connection, '', '', false)).generationConfig.thinkingConfig.thinkingLevel, 'MEDIUM');
  draft.id = id;
  draft.name = '改名';
  draft.baseUrl = 'https://custom.invalid/v1beta';
  fail = true;
  assert.throws(() => book.save(draft, 'fixture-c'));
  assert.equal(book.connection.key, 'fixture-b');
  assert.equal(secrets.size, 2);
  fail = false;
  book.save(draft, 'fixture-c');
  assert.equal(book.current().name, '改名');
  assert.equal(book.connection.baseUrl, draft.baseUrl);
  assert.equal(secrets.size, 2);
  book.remove(id);
  assert.equal(book.current().id, oldId);
  book.remove(oldId, true);
  assert.equal(book.connection.key, '');
  assert.equal(secrets.size, 0);
  assert.ok(!disk.includes('fixture-'));

  // 运行实际客户端。模拟分片的 UTF-8 网络回调，dataEnd 先于 HTTP 状态返回。
  const { readFileSync } = await import('node:fs');
  const { stripTypeScriptTypes } = await import('node:module');
  const src = readFileSync(new URL(`${base}/ai/MisakaAiClient.ets`, import.meta.url), 'utf8')
    .replace(/^import[\s\S]*?;\r?\n/gm, '').replace(/^export /gm, '');
  const requests = [];
  let status = 200;
  const settlements = [];
  const { parseUsage, usageRow } = await import(new URL(base + '/ai/AiUsage.ts', import.meta.url));
  const AiUsageStore = {
    begin: (...args) => ({row:usageRow(...args)}),
    finish: ({row}, tokens) => settlements.push({ row, tokens })
  };
  let rejectOptions = false;
  let responseStream = '';
  const http = {
    RequestMethod: { GET: 'GET', POST: 'POST' }, HttpDataType: { STRING: 'string' },
    createHttp() {
      const handlers = {};
      return {
        on(name, fn) { handlers[name] = fn; }, off(name) { delete handlers[name]; }, destroy() {},
        async request(url, options) {
          if (status === -1) throw {code:2300028};
          requests.push([url, options]);
          const result = options.method === 'GET' ? (url.includes('pageToken') ? '{"models":[]}' : page) :
            options.header.Authorization ? '{"choices":[{"message":{"content":"ok"}}]}' : chunks[1];
          if (options.method === 'GET') return { responseCode: status, result };
          const usage = options.header.Authorization ? { usage: { total_tokens: 22 } } :
            { usageMetadata: { totalTokenCount: 33 } };
          return { responseCode: status, result: JSON.stringify({ ...JSON.parse(result), ...usage }) };
        },
        async requestInStream(url, options) {
          requests.push([url, options]);
          const sse = options.header.Authorization ? 'data: {"choices":[{"delta":{"content":"正常"}}]}\n\ndata: [DONE]\n' :
            chunks.map(chunk => 'data: ' + chunk + '\n\n').join('');
          const unsupported = rejectOptions && JSON.parse(options.extraData).stream_options;
          const data = unsupported ? '{"error":{"message":"unsupported stream_options"}}' : responseStream || sse;
          for (const byte of new TextEncoder().encode(data)) handlers.dataReceive(Uint8Array.of(byte).buffer);
          handlers.dataEnd();
          return unsupported ? 400 : status;
        }
      };
    }
  };
  const deps = { diagnostics, logFeature,
    AiUsageStore, parseUsage,
    http, AiSseAccumulator, aiHeaders, geminiEndpoint, geminiBody, geminiOutput, appendGeminiModels,
    validateAiConfig, normalizeChatEndpoint, buildChatRequestBody, formatAiHttpError, contentFromChatResponse,
    freeAskUserPayload, AI_FREE_ASK_SYSTEM_PROMPT: prompts.AI_FREE_ASK_SYSTEM_PROMPT,
    AiStreamCallback, QuestionType, singleQuestionUserPayload, parseSingleQuestionAnalysis,
    AI_SINGLE_QUESTION_ANALYSIS_SYSTEM_PROMPT: prompts.AI_SINGLE_QUESTION_ANALYSIS_SYSTEM_PROMPT,
    util: { TextDecoder: { create() { const d = new TextDecoder(); return { decodeToString: d.decode.bind(d) }; } } }
  };
  const client = Function(...Object.keys(deps), stripTypeScriptTypes(src) + '\nreturn MisakaAiClient;')(...Object.values(deps));
  assert.deepEqual(await client.listGeminiModels(c, 30), ['flash']);
  assert.ok(requests[1][0].endsWith('/models?pageToken=next'));
  assert.match(await client.testConnection(c, 30), /连接成功/);
  assert.equal(await client.freeAskStreaming(c, makeQ('q1', '问题'), 'why', cb, 30), '答案');
  assert.match(await client.testConnection(oldBatch, 30), /连接成功/);
  assert.equal(await client.freeAskStreaming(oldBatch, makeQ('q1', '问题'), 'why', cb, 30), '正常');
  assert.ok(requests.every(([url, opts]) => !url.includes('fixture') && opts.maxRedirects === 0));
  status = 429;
  await assert.rejects(client.freeAskStreaming(c, makeQ('q1', '问题'), 'why', cb, 30), /429/);
  assert.deepEqual(settlements.map(s => s.tokens?.total), [33, undefined, 22, undefined, undefined]);
  assert.equal(settlements[0].row.feature, '测试连接');
  status = 200;
  const compatible = { ...oldBatch, provider: 'OpenAI 兼容' };
  rejectOptions = true;
  responseStream = 'data: {"choices":[{"delta":{"content":"ok"}}]}\n' +
    'data: {"choices":[],"usage":{"prompt_tokens":12,"completion_tokens":8,"total_tokens":20}}\n' +
    'data: [DONE]\n';
  assert.equal(await client.freeAskStreaming(compatible, makeQ('q1', '问题'), 'why', cb, 30, 'a', '内科'), 'ok');
  assert.equal(settlements.length, 6);
  assert.equal(settlements.at(-1).row.bank, 'bank:a');
  assert.equal(settlements.at(-1).tokens.total, 20);
  assert.equal(JSON.parse(requests.at(-2)[1].extraData).stream_options.include_usage, true);
  assert.equal(JSON.parse(requests.at(-1)[1].extraData).stream_options, undefined);
  rejectOptions = false;
  responseStream = 'data: {"candidates":[{"finishReason":"MAX_TOKENS"}],"usageMetadata":{"totalTokenCount":83}}\n';
  await assert.rejects(client.freeAskStreaming(c, makeQ('q1', '问题'), 'why', cb, 30), /上限/);
  assert.equal(settlements.at(-1).tokens.total, 83);
  assert.equal(settlements.length, 7);
  // 保存同一模型的两档强度，模拟重启与练习中切换。核对交给 HTTP 层的实际请求。
  const flash = { ...draft, id: '', model: 'gemini-flash-lite-latest', name: '快速', thinking: 'minimal' };
  book.save(flash, 'fixture-fast');
  const fastId = book.current().id;
  book.save({ ...flash, name: '深入', thinking: 'high' }, 'fixture-deep');
  const deepId = book.current().id;
  book = new AiProfileBook(io);
  assert.ok(book.load(disk, legacy, ''));
  const sentThinking = () => JSON.parse(requests.at(-1)[1].extraData).generationConfig.thinkingConfig;
  await client.testConnection(book.connection, 30);
  assert.deepEqual(sentThinking(), { thinkingLevel: 'HIGH' });
  const q = makeQ('q1', '题目');
  const text = JSON.stringify({ questionId: q.id, suggestedAnswer: 'A', analysis: '解析' });
  responseStream = 'data: ' + part([{ text }], 'STOP') + '\n\n';
  const pending = client.analyzeSingleQuestion(book.connection, q, ['A'], () => {}, 30, 'a', '内科');
  book.select(fastId);
  assert.equal((await pending).sourceModel, flash.model);
  assert.deepEqual(sentThinking(), { includeThoughts: true, thinkingLevel: 'HIGH' });
  responseStream = '';
  assert.equal(await client.freeAskStreaming(book.connection, q, '为什么', cb, 30, 'a', '内科'), '答案');
  assert.deepEqual(sentThinking(), { includeThoughts: true, thinkingLevel: 'MINIMAL' });
  book.save({ ...flash, model: 'gemini-2.5-flash', thinking: 'none' }, 'fixture-off');
  await client.freeAskStreaming(book.connection, q, '为什么', cb, 30, 'a', '内科');
  assert.deepEqual(sentThinking(), { thinkingBudget: 0 });
  book.select(deepId);
  await client.freeAsk(book.connection, q, '为什么', 30, 'a', '内科');
  assert.deepEqual(sentThinking(), { thinkingLevel: 'HIGH' });
  let logBody='';
  diagnostics.init({read:async i=>i?'':logBody,append:async s=>{logBody+=s},
    rotate:async()=>{},replace:async()=>{}},'v0.9.62-harmony');
  status=-1;
  await assert.rejects(client.testConnection(c,30),/超时/);
  const report=logReport(await diagnostics.view());
  assert.match(report,/AI 请求 超时 测试连接/);
  assert.doesNotMatch(report,/fixture|https:/);
  console.log('Gemini and AI profiles: ALL PASS');
}
