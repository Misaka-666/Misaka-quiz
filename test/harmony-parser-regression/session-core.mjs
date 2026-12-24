// M4：练习/考试会话核心移植自检（判分、顺序进度、批量、斩题收藏、考试交卷）
// 运行：node --import ./test/harmony-parser-regression/ts-node.mjs test/harmony-parser-regression/session-core.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';

const base = '../../apps/harmony/entry/src/main/ets';
const { Question, QuestionType, Option, QuizBank, FavoriteQuestionEntry, WrongStatus, WrongQuestionEntry,
  StudyQuestionResult, StudyRecord, parseWrongEntry, wrongEntryToJson
} = await import(new URL(`${base}/domain/Models.ts`, import.meta.url));
const { evaluateQuestion, normalizeBlankAnswer, isAutoScoredQuestionType, parseQuickEditAnswer } = await import(new URL(`${base}/state/AnswerJudge.ts`, import.meta.url));
const { formatJudgeAnswer } = await import(new URL(`${base}/importer/model/JudgeAnswer.ts`, import.meta.url));
const { repairJudgeRecord, repairJudgeSnapshot, repairJudgeWrongEntry } = await import(new URL(`${base}/state/JudgeResultRepair.ts`, import.meta.url));
const { JavaRandom, javaStringHashCode, practiceDisplayKey, practiceDisplayOptions, practiceAnswersForDisplay } = await import(new URL(`${base}/state/OptionShuffle.ts`, import.meta.url));
const {
  PracticeSessionCore, PracticeHost, PracticeQuestionSource, bankPoolSources,
  ALL_QUESTION_TYPES, PRACTICE_MODE_INSTANT, PRACTICE_MODE_BATCH, SEQUENTIAL_START_LAST, resolveSequentialStartIndex
} = await import(new URL(`${base}/state/PracticeSessionCore.ts`, import.meta.url));
const { ExamSessionCore, defaultExamTypeScores } = await import(new URL(`${base}/state/ExamSessionCore.ts`, import.meta.url));
const { applyWrongAnswer, applyWrongRight } = await import(new URL(`${base}/state/WrongBookOps.ts`, import.meta.url));
const { appendAiReasoningPreview } = await import(new URL(`${base}/ai/AiSse.ts`, import.meta.url));
const { cloneQuestion } = await import(new URL(`${base}/importer/model/MultiBlankSupport.ts`, import.meta.url));
const {
  AiQuestionTurn, SingleQuestionAiCacheStorage, SingleQuestionAiCacheStore,
  displayOptionOrderCode, formatFallbackAnalysisNote, isCompleteSingleQuestionAnalysis,
  singleQuestionAiQuestionKey
} = await import(new URL(`${base}/ai/AiSingleQuestionCacheCodec.ts`, import.meta.url));
const { AiStreamCallback } = await import(new URL(`${base}/ai/AiTypes.ts`, import.meta.url));

// ---------- JavaRandom 与 java.util.Random 逐位一致 ----------
assert.equal(new JavaRandom(0).nextInt(), -1155484576, 'Random(0).nextInt() 公认值');
assert.equal(new JavaRandom(42).nextInt(), -1170105035, 'Random(42).nextInt() 公认值');
assert.equal(javaStringHashCode(''), 0);
assert.equal(javaStringHashCode('abc'), 'abc'.split('').reduce((h, c) => h * 31 + c.charCodeAt(0), 0) | 0);
for (let seed = 1; seed < 50; seed++) {
  const bound = 3 + seed;
  const value = new JavaRandom(seed).nextInt(bound);
  assert.ok(value >= 0 && value < bound, `nextInt(${bound}) 在界内`);
}

// ---------- 判分 ----------
function single(id, answer, options) {
  const q = new Question(id, QuestionType.SINGLE, `题干-${id}`);
  q.options = options ?? [new Option('A', '甲'), new Option('B', '乙')];
  q.answer = answer;
  return q;
}
function multiBlank(id, groups) {
  const q = new Question(id, QuestionType.BLANK, `多空-${id}`);
  q.blankAnswers = groups;
  q.answer = groups.map((g) => g[0]);
  return q;
}

assert.ok(evaluateQuestion(single('s1', ['A']), ['A']).correct, '单选答对');
assert.ok(!evaluateQuestion(single('s2', ['A']), ['B']).correct, '单选答错');
assert.ok(!evaluateQuestion(single('s3', ['A']), []).correct, '未作答判错');

const mq = single('m1', ['A', 'C']);
mq.type = QuestionType.MULTIPLE;
mq.options = [new Option('A', '1'), new Option('B', '2'), new Option('C', '3')];
assert.ok(evaluateQuestion(mq, ['C', 'A']).correct, '多选乱序判对');
assert.ok(!evaluateQuestion(mq, ['A']).correct, '多选漏选判错');

// 填空归一化：全角/大小写/空白/边界句点
assert.ok(evaluateQuestion(single('b1', ['Ａｂｃ。'], [new Option('A', 'x')]), [' ａｂc ．']).correct
  || normalizeBlankAnswer(' ａｂc ．') === normalizeBlankAnswer('Ａｂｃ。'), '填空全角等价');
assert.equal(normalizeBlankAnswer('　ＸＹ　。'), 'xy', '全角+空白+边界句点');
assert.equal(normalizeBlankAnswer('（１，２）；'), '(1,2)', '全角标点转半角+边界分号');
const bq = single('b2', ['正确答案/同义答案'], [new Option('A', 'x')]);
bq.type = QuestionType.BLANK;
assert.ok(evaluateQuestion(bq, ['同义答案']).correct, '斜杠备选答案');
const sq = new Question('sh1', QuestionType.SHORT, '简述');
assert.ok(!evaluateQuestion(sq, ['任意长回答']).correct, '简答不自动判对');
assert.ok(!isAutoScoredQuestionType(QuestionType.SHORT), '简答非自动判分');

// 多空填空：第 2 空有备选
const mb = multiBlank('mb1', [['甲'], ['乙', 'also乙'], ['丙']]);
assert.ok(evaluateQuestion(mb, ['甲', 'also乙', '丙']).correct, '多空命中备选');
assert.ok(!evaluateQuestion(mb, ['甲', '', '丙']).correct, '多空有空判错');
assert.ok(!evaluateQuestion(mb, ['甲', '乙']).correct, '多空缺一空判错');

// ---------- 快速编辑答案解析（对齐 Android parseQuickEditAnswer） ----------
const abOptions = [new Option('A', '正确'), new Option('B', '错误')];
const reverseJudgeOptions = [new Option('A', '错误'), new Option('B', '正确')];
function judgeQuestion(id, answer, options = abOptions) {
  const question = new Question(id, QuestionType.JUDGE, '判断题回归');
  question.options = options;
  question.answer = answer;
  return question;
}
for (const answer of ['正确', '对', '是', '√', 'true', 'Ｔ', 'A']) {
  const question = judgeQuestion('right', [answer]);
  assert.ok(evaluateQuestion(question, ['A']).correct, `${answer} 应判 A 正确`);
  assert.ok(!evaluateQuestion(question, ['B']).correct, `${answer} 应判 B 错误`);
}
for (const answer of ['错误', '错', '否', '×', 'X', 'False', 'ｆ', 'B']) {
  const question = judgeQuestion('false', [answer]);
  assert.ok(evaluateQuestion(question, ['B']).correct, `${answer} 应判 B 正确`);
  assert.ok(!evaluateQuestion(question, ['A']).correct, `${answer} 应判 A 错误`);
}
assert.ok(evaluateQuestion(judgeQuestion('reverse', ['正确'], reverseJudgeOptions), ['B']).correct);
assert.ok(evaluateQuestion(judgeQuestion('literal-key', ['A'], reverseJudgeOptions), ['A']).correct);
assert.ok(evaluateQuestion(judgeQuestion('default', ['正确'], []), ['A']).correct);
assert.ok(!evaluateQuestion(judgeQuestion('ambiguous', ['对'], [new Option('A', '正确'), new Option('B', '√')]), ['A']).correct);
assert.ok(!evaluateQuestion(judgeQuestion('unknown', ['待定']), ['A']).correct);
assert.ok(!evaluateQuestion(judgeQuestion('conflict', ['正确', '错误']), ['A']).correct);
assert.ok(!evaluateQuestion(judgeQuestion('unanswered', ['正确']), []).correct);
assert.equal(formatJudgeAnswer(['错'], reverseJudgeOptions), 'A 错误');
assert.deepEqual(parseQuickEditAnswer('对', QuestionType.JUDGE, reverseJudgeOptions), ['B']);
const abcdOptions = ['A', 'B', 'C', 'D'].map((k) => new Option(k, `选项${k}`));
assert.deepEqual(parseQuickEditAnswer('  ', QuestionType.JUDGE, abOptions), [], '空串');
assert.deepEqual(parseQuickEditAnswer('对', QuestionType.JUDGE, abOptions), ['A'], '判断题「对」→A');
assert.deepEqual(parseQuickEditAnswer('正确', QuestionType.JUDGE, abOptions), ['A']);
assert.deepEqual(parseQuickEditAnswer('√', QuestionType.JUDGE, abOptions), ['A'], '√→A');
assert.deepEqual(parseQuickEditAnswer('×', QuestionType.JUDGE, abOptions), ['B'], '×→B');
assert.deepEqual(parseQuickEditAnswer('X', QuestionType.JUDGE, abOptions), ['B'], 'X→B');
assert.deepEqual(parseQuickEditAnswer('FALSE', QuestionType.JUDGE, abOptions), ['B']);
assert.deepEqual(parseQuickEditAnswer('ABC', QuestionType.MULTIPLE, abcdOptions), ['A', 'B', 'C'], '多字母拆单键');
assert.deepEqual(parseQuickEditAnswer('a、c', QuestionType.MULTIPLE, abcdOptions), ['A', 'C'], '小写+顿号分隔');
assert.deepEqual(parseQuickEditAnswer('A,C,A', QuestionType.MULTIPLE, abcdOptions), ['A', 'C'], '去重');
assert.deepEqual(parseQuickEditAnswer('E', QuestionType.SINGLE, abcdOptions), [], '非法选项键过滤');
assert.deepEqual(parseQuickEditAnswer('对 错', QuestionType.JUDGE, abOptions), [], '部分 token 不做对错映射（整串才映射）');
assert.deepEqual(parseQuickEditAnswer(' 任意长答案 ', QuestionType.SHORT, abcdOptions), ['任意长答案'], '主观题整串保留');
assert.deepEqual(parseQuickEditAnswer('甲/乙', QuestionType.BLANK, abcdOptions), ['甲/乙'], '填空不按选项键过滤');


const shuffleQ = single('sh-q', ['B'], [
  new Option('A', '重复的选项', '原 A 的理由'), new Option('B', '2', '原 B 的理由'),
  new Option('C', '重复的选项', '原 C 的理由'), new Option('D', '4', '原 D 的理由')
]);
const d1 = practiceDisplayOptions(shuffleQ, true, 12345, 'bank#sh-q');
const d2 = practiceDisplayOptions(shuffleQ, true, 12345, 'bank#sh-q');
assert.deepEqual(d1.map((o) => `${o.displayKey}:${o.originalKey}`), d2.map((o) => `${o.displayKey}:${o.originalKey}`), '同种子打乱稳定');
const d3 = practiceDisplayOptions(shuffleQ, true, 67890, 'bank#sh-q');
assert.ok(JSON.stringify(d1) !== JSON.stringify(d3) || practiceDisplayOptions(shuffleQ, true, 999, 'bank#sh-q').some((o, i) => o.originalKey !== d1[i].originalKey), '换种子顺序变化');
const dNo = practiceDisplayOptions(shuffleQ, false, 12345, 'bank#sh-q');
assert.deepEqual(dNo.map((o) => o.originalKey), ['A', 'B', 'C', 'D'], '关闭打乱保持原序');
assert.deepEqual(dNo.map((o) => o.displayKey), ['A', 'B', 'C', 'D'], '不打乱时展示键=原键');
const moved = practiceDisplayOptions(shuffleQ, true, 3000, 'bank#sh-q');
assert.deepEqual(practiceAnswersForDisplay(shuffleQ.answer, moved), ['D']);
assert.equal(moved[3].text, '2');
assert.equal(moved[3].analysis, '原 B 的理由');
assert.deepEqual(moved.map(option => option.analysis), moved.map(option =>
  shuffleQ.options.find(original => original.key === option.originalKey).analysis));

// ---------- 会话流程 ----------
const FIXED_NOW = 1750000000000;
class FakeHost extends PracticeHost {
  constructor(bank) {
    super();
    this.bankRef = bank;
    this.wrongBookArr = [];
    this.slashedArr = [];
    this.favoritesArr = [];
    this.records = [];
    this.progressMap = new Map();
    this.persistCount = 0;
  }
  banks = () => [this.bankRef];
  activeBankId = () => this.bankRef.id;
  wrongBook = () => this.wrongBookArr;
  slashedQuestions = () => this.slashedArr;
  favoriteQuestions = () => this.favoritesArr;
  isSlashed = (bankId, q) => this.slashedArr.some((e) => e.bankId === bankId && e.questionKey === q.id);
  addRecord = (r) => { this.records.unshift(r); };
  sequentialProgress = (k) => (this.progressMap.has(k) ? this.progressMap.get(k) : null);
  setSequentialProgress = (k, v) => { this.progressMap.set(k, v); };
  now = () => FIXED_NOW;
  persist = () => { this.persistCount += 1; };
}

// 旧判分写入的明细与错题。模拟冷启动重复读写。
{
  const question = judgeQuestion('legacy', ['正确']);
  const newBank = new QuizBank('old-bank', '旧题库');
  newBank.questions = [question];
  const oldHost = new FakeHost(newBank);
  const oldPractice = new PracticeSessionCore(oldHost);
  oldPractice.start(bankPoolSources(newBank, oldHost.isSlashed), [QuestionType.JUDGE], false,
    PRACTICE_MODE_INSTANT, 10, null, '旧题库');
  oldPractice.toggleAnswer('A', false);
  assert.ok(oldPractice.submitQuestion().correct);
  const snapshot = JSON.parse(JSON.stringify(oldPractice.snapshot()));
  snapshot.results.questionResults[0].correct = false;
  assert.ok(repairJudgeSnapshot(snapshot));
  assert.ok(snapshot.results.questionResults[0].practiceEdit);
  assert.ok(!repairJudgeSnapshot(snapshot));
  const resumed = new PracticeSessionCore(oldHost);
  assert.ok(resumed.restoreSnapshot(snapshot));
  assert.ok(resumed.lastResult.correct);
  assert.equal(resumed.answeredCount(), 1);
  assert.equal(resumed.autoScoredCorrectCount(), 1);
  assert.deepEqual(resumed.selectedAnswer, ['A']);
  const batch = new PracticeSessionCore(oldHost);
  batch.start(bankPoolSources(newBank, oldHost.isSlashed), [QuestionType.JUDGE], false,
    PRACTICE_MODE_BATCH, 1, null, '旧题库');
  batch.toggleAnswer('A', false);
  assert.ok(batch.submitBatch());
  assert.equal(batch.resultCorrectAt(0), true);
  assert.ok(batch.beginAnswerEdit());
  assert.equal(batch.isEditingAnswer(), false);

  const oldResult = new StudyQuestionResult(question, ['A'], false, '正确');
  oldResult.maxScore = 2.5;
  oldResult.earnedScore = 0;
  const actualWrong = new StudyQuestionResult(question, ['B'], false, '正确');
  const oldExam = new StudyRecord('old-exam', '旧题库', '考试', '原生考试', 2, 0, FIXED_NOW);
  oldExam.questionResults = [oldResult, actualWrong];
  oldExam.earnedScore = 0;
  oldExam.totalScore = 5;
  assert.ok(repairJudgeRecord(oldExam));
  assert.equal(oldExam.correct, 1);
  assert.equal(oldExam.earnedScore, 2.5);
  assert.equal(oldResult.earnedScore, 2.5);
  assert.equal(actualWrong.correct, false);
  assert.ok(!repairJudgeRecord(oldExam));
  oldExam.questionResults = [];
  assert.ok(!repairJudgeRecord(oldExam), '仅有汇总时保留原成绩');

  const mistaken = new WrongQuestionEntry(newBank.id, newBank.name, question, ['A'], '练习', FIXED_NOW);
  assert.ok(repairJudgeWrongEntry(mistaken), '唯一一次错答为误判');
  const mixed = new WrongQuestionEntry(newBank.id, newBank.name, question, ['A'], '练习', FIXED_NOW);
  mixed.wrongCount = 3;
  mixed.nextReviewAt = FIXED_NOW + 86400000;
  assert.ok(!repairJudgeWrongEntry(mixed));
  const reread = parseWrongEntry(wrongEntryToJson(mixed));
  assert.ok(!repairJudgeWrongEntry(reread));
  assert.equal(reread.wrongCount, 2);
  assert.equal(reread.nextReviewAt, mixed.nextReviewAt);
  const overwritten = new WrongQuestionEntry(newBank.id, newBank.name, question, ['A'], '练习', FIXED_NOW);
  overwritten.rightCount = 1;
  overwritten.lastCorrectAt = FIXED_NOW + 1000;
  assert.ok(!repairJudgeWrongEntry(overwritten), '复习答对可能替换错题快照');
  assert.equal(overwritten.wrongCount, 1);

  const newExam = new ExamSessionCore(oldHost);
  assert.ok(newExam.startByTypeCounts(newBank.questions, new Map([[QuestionType.JUDGE, 1]]), 5, defaultExamTypeScores()));
  newExam.toggleAnswer('A', false);
  assert.equal(newExam.submit(false).summary.correct, 1);
  assert.equal(oldHost.wrongBookArr.length, 0);
}

const bank = new QuizBank('b1', '自检题库');
bank.questions = [
  single('q1', ['A']), single('q2', ['B']), single('q3', ['A']),
  mq, multiBlank('mb2', [['x'], ['y']]), new Question('sh2', QuestionType.SHORT, '简答2')
];

// 改答只替换本场本题的贡献。用一次正常判题的完整错题状态作对照。
{
  const editBank = new QuizBank('edit', '修改答案');
  editBank.questions = [shuffleQ, mq, mb, sq, judgeQuestion('edit-j', ['正确']), bq];
  const h = new FakeHost(editBank);
  const s = new PracticeSessionCore(h);
  s.start(bankPoolSources(editBank, h.isSlashed), ALL_QUESTION_TYPES, false, PRACTICE_MODE_INSTANT, 10, null, null);
  const order = () => practiceDisplayOptions(s.currentQuestion(), true, s.optionShuffleSeed, s.currentSessionKey());
  const originalOrder = order();
  s.toggleAnswer('A', false);
  assert.equal(s.submitQuestion().correct, false);
  assert.equal(s.submitQuestion(), null);
  assert.equal(s.beginAnswerEdit(), '');
  assert.equal(s.lastResult, null);
  assert.deepEqual(s.selectedAnswer, ['A']);
  s.toggleAnswer('B', false);
  assert.equal(s.resultCorrectAt(0), false);
  assert.equal(s.answeredCount(), 1);
  s.nextQuestion();
  s.toggleAnswer('A', true);
  s.submitQuestion();
  assert.equal(s.beginAnswerEdit(), '');
  s.toggleAnswer('A', true);
  const snap = JSON.parse(JSON.stringify(s.snapshot()));
  assert.ok(s.restoreSnapshot(snap));
  assert.equal(s.isEditingAnswer(), true);
  assert.deepEqual(s.selectedAnswer, []);
  s.cancelAnswerEdit();
  assert.deepEqual(s.selectedAnswer, ['A']);
  assert.equal(s.lastResult.correct, false);
  s.previousQuestion();
  assert.deepEqual(order(), originalOrder);
  assert.deepEqual(s.selectedAnswer, ['B']);
  assert.ok(s.submitQuestion().correct);
  assert.equal(h.wrongBookArr.length, 1);
  assert.equal(s.autoScoredAccuracyPercent(), 50);
  assert.equal(s.beginAnswerEdit(), '');
  s.toggleAnswer('C', false);
  assert.equal(s.submitQuestion().correct, false);
  assert.equal(s.beginAnswerEdit(), '');
  s.toggleAnswer('D', false);
  s.submitQuestion();
  assert.equal(h.wrongBookArr[0].wrongCount, 1);
  assert.deepEqual(h.wrongBookArr[0].lastAnswer, ['D']);
  assert.equal(s.answeredCount(), 2);
  s.nextQuestion();
  assert.equal(s.beginAnswerEdit(), '');
  s.toggleAnswer('C', true);
  assert.ok(s.submitQuestion().correct);
  s.nextQuestion();
  s.updateBlankAnswer(2, '丙');
  s.submitQuestion();
  assert.equal(s.beginAnswerEdit(), '');
  assert.deepEqual(s.selectedAnswer, ['', '', '丙']);
  s.updateBlankAnswer(0, '甲');
  s.updateBlankAnswer(1, '乙');
  assert.ok(s.submitQuestion().correct);
  s.nextQuestion();
  s.updateTextAnswer('初稿');
  s.submitQuestion();
  assert.equal(s.beginAnswerEdit(), '');
  s.updateTextAnswer('修订');
  assert.equal(s.submitQuestion().autoScored, false);
  s.nextQuestion();
  s.toggleAnswer('B', false);
  s.submitQuestion();
  assert.equal(s.beginAnswerEdit(), '');
  s.toggleAnswer('A', false);
  assert.ok(s.submitQuestion().correct);
  s.nextQuestion();
  s.updateTextAnswer('错');
  s.submitQuestion();
  assert.equal(s.beginAnswerEdit(), '');
  s.updateTextAnswer('同义答案');
  assert.ok(s.submitQuestion().correct);
  assert.equal(s.autoScoredAccuracyPercent(), 80);
  assert.equal(s.beginAnswerEdit(), '');
  s.updateTextAnswer('未提交');
  s.completeSession();
  assert.equal(h.records[0].questionResults.length, 6);
  assert.equal(h.records[0].correct, 4);
  assert.deepEqual(h.records[0].questionResults[3].userAnswer, ['修订']);
  assert.deepEqual(h.records[0].questionResults[5].userAnswer, ['同义答案']);
  assert.equal(h.wrongBookArr.length, 1);
}
{
  const h = new FakeHost(bank);
  const s = new PracticeSessionCore(h);
  const q = bank.questions[0];
  applyWrongAnswer(h.wrongBookArr, bank, q, ['B'], '考试', FIXED_NOW - 5000);
  applyWrongRight(h.wrongBookArr, bank, q, FIXED_NOW - 3000);
  const before = wrongEntryToJson(h.wrongBookArr[0]);
  s.start(bankPoolSources(bank, h.isSlashed), [], false, PRACTICE_MODE_INSTANT, 10, null, null);
  let now = FIXED_NOW;
  h.now = () => ++now;
  for (const answer of ['A', 'A', 'B', 'B', 'A']) {
    if (s.lastResult) assert.equal(s.beginAnswerEdit(), '');
    s.toggleAnswer(answer, false);
    assert.ok(s.submitQuestion());
    const expected = [parseWrongEntry(before)];
    const at = h.wrongBookArr[0].timestamp;
    if (answer === 'A') applyWrongRight(expected, bank, q, at);
    else applyWrongAnswer(expected, bank, q, [answer], '练习', at);
    assert.deepEqual(h.wrongBookArr, expected);
    assert.ok(s.restoreSnapshot(JSON.parse(JSON.stringify(s.snapshot()))));
  }
  const legacy = s.snapshot();
  delete legacy.results.questionResults[0].practiceEdit;
  const old = new PracticeSessionCore(h);
  assert.ok(old.restoreSnapshot(legacy));
  assert.match(old.beginAnswerEdit(), /旧版练习/);
  assert.ok(old.lastResult.correct);
  assert.equal(s.beginAnswerEdit(), '');
  s.toggleAnswer('B', false);
  applyWrongAnswer(h.wrongBookArr, bank, q, ['B'], '考试', ++now);
  const changed = structuredClone(h.wrongBookArr);
  assert.equal(s.submitQuestion(), null);
  assert.equal(s.resultCorrectAt(0), true);
  assert.deepEqual(structuredClone(h.wrongBookArr), changed);
  s.cancelAnswerEdit();
  assert.match(s.beginAnswerEdit(), /错题记录已更新/);
  assert.equal(s.isEditingAnswer(), false);
}

// 顶栏正确率只统计已自动判分的结果，续答从快照重算。
{
  const host = new FakeHost(bank);
  const practice = new PracticeSessionCore(host);
  assert.ok(practice.start(bankPoolSources(bank, host.isSlashed), [QuestionType.SINGLE, QuestionType.SHORT],
    false, PRACTICE_MODE_INSTANT, 4, null, null));
  assert.equal(practice.autoScoredAccuracyPercent(), 0);
  for (const expected of [100, 50, 66]) {
    practice.toggleAnswer('A', false);
    assert.ok(practice.submitQuestion());
    assert.equal(practice.autoScoredAccuracyPercent(), expected);
    practice.nextQuestion();
  }
  practice.updateTextAnswer('简答作答');
  assert.equal(practice.autoScoredAccuracyPercent(), 66, '未提交的作答不计入');
  assert.equal(practice.submitQuestion()?.autoScored, false);
  assert.equal(practice.autoScoredAccuracyPercent(), 66, '简答题不计入');
  const resumed = new PracticeSessionCore(host);
  assert.ok(resumed.restoreSnapshot(JSON.parse(JSON.stringify(practice.snapshot()))));
  assert.equal(resumed.autoScoredAccuracyPercent(), 66);
}

const host = new FakeHost(bank);
const session = new PracticeSessionCore(host);
const pool = bankPoolSources(bank, host.isSlashed);
assert.equal(pool.length, 6, '未斩题时池=全部');

// 两库同题号。即使组名与特殊来源相同，整组练习仍按普通练习记账。
{
  const second = new QuizBank('b2', '另一个库', '收藏夹');
  second.questions = [bank.questions[0], bank.questions[1]];
  const h = new FakeHost(bank);
  h.banks = () => [bank, second];
  const groupPool = [pool[0], ...bankPoolSources(second, h.isSlashed)];
  const first = new PracticeSessionCore(h);
  assert.ok(first.startSequential(groupPool, [], 2, SEQUENTIAL_START_LAST, 1, 'GROUP:收藏夹', 0,
    PRACTICE_MODE_INSTANT, 10, '收藏夹', 'GROUP'));
  assert.ok(first.canSlashCurrent(true));
  first.toggleCurrentFavorite();
  first.toggleAnswer('A', false);
  first.submitQuestion();
  first.nextQuestion();
  first.setSequentialKey('GROUP:改名');
  const restored = new PracticeSessionCore(h);
  assert.ok(restored.restoreSnapshot(JSON.parse(JSON.stringify(first.snapshot()))));
  assert.equal(restored.bankIdAt(1), 'b2');
  assert.equal(restored.sessionScopeType, 'GROUP');
  restored.toggleCurrentFavorite();
  assert.deepEqual(h.favoritesArr.map(f => f.bankId).sort(), ['b1', 'b2']);
  restored.toggleAnswer('B', false);
  restored.submitQuestion();
  assert.equal(h.wrongBookArr[0].bankId, 'b2');
  restored.completeSession();
  assert.equal(h.progressMap.get('GROUP:改名'), 2);
  assert.equal(h.progressMap.size, 1);
  assert.equal(h.records[0].source, '练习');
  assert.equal(h.records[0].scopeName, '收藏夹');
  assert.equal(h.records[0].bankId, null);
  assert.deepEqual(h.records[0].questionResults.map(r => r.sourceBankId), ['b1', 'b2']);
}

// 顺序练习：3 题，从进度 0
assert.ok(session.startSequential(pool, [], 3, SEQUENTIAL_START_LAST, 1, 'BANK:b1', 0, 'instant_feedback', 10, '自检题库'));
assert.equal(session.questions.length, 3);
assert.equal(session.currentQuestion().id, 'q1');
assert.equal(session.sessionKeyAt(0), 'b1#q1');

// 答对第 1 题
session.toggleAnswer('A', false);
session.submitQuestion();
assert.ok(session.lastResult.correct);
assert.equal(host.wrongBookArr.length, 0, '答对不进错题本');

// 第 2 题答错 → 入错题本 + 复习排期明天
session.nextQuestion();
session.toggleAnswer('A', false);
const wrongResult = session.submitQuestion();
assert.ok(!wrongResult.correct);
assert.equal(host.wrongBookArr.length, 1);
assert.equal(host.wrongBookArr[0].question.id, 'q2');
assert.equal(host.wrongBookArr[0].wrongCount, 1);
assert.equal(host.wrongBookArr[0].status, '未掌握');
const dayMs = 24 * 60 * 60 * 1000;
const startOfFixed = new Date(new Date(FIXED_NOW).getFullYear(), new Date(FIXED_NOW).getMonth(), new Date(FIXED_NOW).getDate()).getTime();
assert.equal(host.wrongBookArr[0].nextReviewAt, startOfFixed + dayMs, 'nextReviewAt=明日零点');

// 返回已答题应恢复结果，不把复盘当作新一次作答。
const persistBeforeReview = host.persistCount;
session.previousQuestion();
assert.deepEqual(session.selectedAnswer, ['A'], '返回保留刚才的答案');
assert.equal(session.lastResult.correct, true, '返回恢复已提交的正确结果');
session.goToQuestion(1);
assert.deepEqual(session.selectedAnswer, ['A'], '答题卡跳转保留错误答案');
assert.equal(session.lastResult.correct, false, '答题卡跳转恢复错误结果');
session.previousQuestion();
session.nextQuestion();
assert.equal(session.lastResult.correct, false, '向前翻题也恢复结果');
assert.equal(host.persistCount, persistBeforeReview, '复盘不重复持久化或判分');
assert.equal(host.wrongBookArr[0].wrongCount, 1, '复盘不重复累计错题');

// 第 3 题单选答对
session.nextQuestion();
assert.equal(session.lastResult, null, '未答题仍为未提交');
session.toggleAnswer('A', false);
assert.ok(session.submitQuestion().correct);

// 完成会话 → 记录 + 顺序进度推进到 3
session.completeSession();
assert.equal(host.records.length, 1);
assert.equal(host.records[0].source, '练习');
assert.equal(host.records[0].total, 3);
assert.equal(host.records[0].correct, 2);
assert.equal(host.progressMap.get('BANK:b1'), 3, '顺序进度推进到 3');
assert.equal(session.questions.length, 0, '会话已重置');

// 再次顺序练习：客观题池只有 4 题（BLANK/SHORT 默认过滤），从进度 3 起只剩多选 1 题
assert.ok(session.startSequential(pool, [], 2, SEQUENTIAL_START_LAST, 1, 'BANK:b1', host.progressMap.get('BANK:b1'), 'instant_feedback', 10, '自检题库'));
assert.equal(session.questions.length, 1);
assert.equal(session.currentQuestion().id, 'm1', '从第 4 题继续');
session.toggleAnswer('A', true);
session.toggleAnswer('C', true);
assert.ok(session.submitQuestion().correct);
assert.ok(session.canSaveSequentialProgressOnExit(false));
session.endSessionSavingSequentialProgress(false);
assert.equal(host.progressMap.get('BANK:b1'), 0, '客观池做满后进度回绕到 0');

// 同一题再答对两次 → 掌握
const wb = host.wrongBookArr[0];
applyWrongRight(host.wrongBookArr, bank, wb.question, FIXED_NOW);
applyWrongRight(host.wrongBookArr, bank, wb.question, FIXED_NOW);
assert.equal(host.wrongBookArr[0].status, '已掌握', '连续 2 次答对判掌握');
applyWrongAnswer(host.wrongBookArr, bank, wb.question, ['A'], '练习', FIXED_NOW);
assert.equal(host.wrongBookArr[0].status, '未掌握', '再错复位');

// ---------- 批量模式 ----------
const batchSession = new PracticeSessionCore(host);
assert.ok(batchSession.start(pool, ['SINGLE','MULTIPLE','JUDGE','BLANK','SHORT'], false, PRACTICE_MODE_BATCH, 4, null, '自检题库'));
assert.deepEqual(batchSession.batchIndexes(), [0, 1, 2, 3], '第 1 批 0-3');
assert.equal(batchSession.batchGroupCount(), 2);
batchSession.nextQuestion();
batchSession.nextQuestion();
batchSession.toggleAnswer('A', false); // q3 的草稿（index 2）
assert.equal(batchSession.draftAnsweredCount(), 1);
batchSession.goToQuestion(0);
batchSession.toggleAnswer('A', false); // q1 草稿
assert.equal(batchSession.submitQuestion(), null, '批量未提交时即时提交返回 null');
assert.ok(batchSession.submitBatch());
assert.equal(batchSession.answerResults.size, 4);
assert.equal(batchSession.batchSubmitted, true);
assert.equal(batchSession.index, 0, '提交后回到批首');
// 提交后重进第 3 题能看到结果
batchSession.goToQuestion(2);
assert.equal(batchSession.resultCorrectAt(2), true);
assert.ok(batchSession.canStartNextBatchGroup());
assert.ok(batchSession.startNextBatchGroup());
assert.deepEqual(batchSession.batchIndexes(), [4, 5]);
batchSession.previousQuestion();
assert.equal(batchSession.index, 4, '上一题停在当前组的第一题');
batchSession.nextQuestion();
batchSession.nextQuestion();
assert.equal(batchSession.index, 5, '下一题停在当前组的最后一题');
batchSession.previousQuestion();
batchSession.updateTextAnswer('');
assert.equal(batchSession.isDraftAnswered(4), false);
assert.ok(batchSession.submitBatch());
assert.ok(batchSession.isAllBatchGroupsSubmitted(), '全部批次已提交');
batchSession.completeSession();
assert.equal(host.records[0].source, '练习');
assert.equal(host.records[0].total, 6);

// ---------- 斩题 / 收藏 ----------
const slashSession = new PracticeSessionCore(host);
assert.ok(slashSession.start(pool, ['SINGLE','MULTIPLE','JUDGE','BLANK','SHORT'], false, 'instant_feedback', 10, null, '自检题库'));
slashSession.goToQuestion(1);
const slashTarget = slashSession.currentQuestion();
assert.ok(slashSession.canSlashCurrent(true));
assert.ok(slashSession.slashCurrent());
assert.equal(host.slashedArr.length, 1);
assert.equal(slashSession.questions.length, 5);
assert.equal(bankPoolSources(bank, host.isSlashed).length, 5, '斩后池缩小');
assert.ok(!slashSession.canSlashCurrent(false), '开关关闭时不可斩');
assert.ok(slashSession.toggleCurrentFavorite());
assert.equal(host.favoritesArr.length, 1);
assert.ok(slashSession.isCurrentFavorited());
assert.ok(slashSession.toggleCurrentFavorite());
assert.equal(host.favoritesArr.length, 0);
slashSession.endSession();

// ---------- 考试 ----------
const examHost = new FakeHost(bank);
const exam = new ExamSessionCore(examHost);
const counts = new Map();
counts.set(QuestionType.SINGLE, 2);
counts.set(QuestionType.MULTIPLE, 1);
assert.ok(exam.startByTypeCounts(bank.questions, counts, 5, defaultExamTypeScores()));
assert.equal(exam.questions.length, 3);
assert.equal(exam.remainingSeconds, 300);
// 逐题作答：单选×2 对、多选错
const singleList = exam.questions.filter((q) => q.type === QuestionType.SINGLE);
for (const q of singleList) {
  exam.jumpToQuestion(exam.questions.indexOf(q));
  exam.toggleAnswer(q.answer[0], false);
}
const multiQ = exam.questions.find((q) => q.type === QuestionType.MULTIPLE);
exam.jumpToQuestion(exam.questions.indexOf(multiQ));
exam.toggleAnswer('A', true); // 答案 AC → 错
assert.equal(exam.answeredCount(), 3);
// 分值：单选 1×2 + 多选 2 = 4 总分；得分 2
const outcome = exam.submit(false);
assert.equal(outcome.summary.total, 3);
assert.equal(outcome.summary.correct, 2);
assert.equal(outcome.summary.totalScore, 4);
assert.equal(outcome.summary.earnedScore, 2);
assert.equal(examHost.records.length, 1);
assert.equal(examHost.records[0].source, '考试');
assert.equal(examHost.records[0].earnedScore, 2);
assert.equal(examHost.wrongBookArr.length, 1, '多选错进错题本');
assert.ok(exam.finished);
assert.equal(exam.submit(false), null, '重复交卷无效');

// 倒计时自动交卷
const exam2 = new ExamSessionCore(examHost);
assert.ok(exam2.start(bank.questions, 2, 1, [QuestionType.JUDGE, QuestionType.SINGLE], defaultExamTypeScores(), false,
  ['SINGLE', 'MULTIPLE', 'JUDGE']));
exam2.remainingSeconds = 1;
exam2.tick();
assert.equal(exam2.remainingSeconds, 0);
assert.ok(exam2.finished);
assert.ok(exam2.autoSubmitted, '到点自动交卷');

const pageSource = readFileSync(new URL(`${base}/pages/PracticePage.ets`, import.meta.url), 'utf8');
const { dragSheetWidth, settleSheetWidth, restoreSheetWidth, sheetColumnCount, sheetScrollOffset } =
  await import(new URL(`${base}/pages/common/QuestionSplitLayout.ts`, import.meta.url));
assert.equal(restoreSheetWidth(940, -1), 300);
assert.equal(restoreSheetWidth(540, -1), 188);
assert.equal(dragSheetWidth(940, -60), 0);
assert.equal(dragSheetWidth(940, 800), 470);
assert.equal(dragSheetWidth(940, 52), 52);
assert.equal(settleSheetWidth(940, 79), 0);
assert.equal(settleSheetWidth(940, 80), 160);
assert.equal(restoreSheetWidth(940, 0), 0);
assert.equal(restoreSheetWidth(540, 160 / 1500), 160);
assert.equal(restoreSheetWidth(1200, 320 / 800), 480);
assert.equal(restoreSheetWidth(940, Number.NaN), 300);
assert.equal(sheetColumnCount(300), 6);
assert.equal(sheetColumnCount(0), 3);
assert.equal(sheetScrollOffset(0, 39, 6, 3), 0);
assert.equal(sheetScrollOffset(39 + 5 * 48 + 7, 39, 6, 3), 39 + 10 * 48 + 7);
assert.equal(sheetScrollOffset(39 + 10 * 48 + 7, 39, 3, 8), 39 + 3 * 48 + 7);
for (let width = 160; width <= 600; width++) {
  const count = sheetColumnCount(width);
  assert.ok((width - 24 - 8 * (count - 1)) / count >= 39);
}
// 静态检查两页共用的分栏条件，窗口旋转效果在 WideFoldM4 上验证。
const widgets = readFileSync(new URL(`${base}/pages/common/QuizWidgets.ets`, import.meta.url), 'utf8');
const examSource = readFileSync(new URL(`${base}/pages/ExamPage.ets`, import.meta.url), 'utf8');
assert.match(widgets, /QUESTION_TWO_PANE_QUERY = '\(min-width: 540vp\) and \(orientation: landscape\)'/);
for (const source of [pageSource, examSource]) {
  assert.match(source, /matchMediaSync\(QUESTION_TWO_PANE_QUERY\)/, '练习和考试仅在宽屏横向时显示双栏');
}

// 执行页面的实际提交方法，用可控定时器验证查看解析与自动跳题的区别。
const submitMethod = pageSource.slice(pageSource.indexOf('  private cancelAutoNext('), pageSource.indexOf('  private unsubmittedCount('));
const timers = new Map();
let timerId = 0;
const PageHarness = new Function('setTimeout', 'clearTimeout', 'QuestionType', 'PRACTICE_MODE_BATCH',
  `${stripTypeScriptTypes(`class PageHarness { ${submitMethod} }`)}; return PageHarness;`
)((callback) => { timers.set(++timerId, callback); return timerId; }, (id) => timers.delete(id), QuestionType, PRACTICE_MODE_BATCH);
const page = new PageHarness();
const reviewSession = new PracticeSessionCore(new FakeHost(bank));
reviewSession.start(pool, [], false, 'instant_feedback', 10, null, '自检题库');
page.session = reviewSession;
page.repo = { settings: { practiceAutoNextEnabled: true } };
page.autoNextTimer = -1;
let restoreCalls = 0;
page.restoreCachedAiForCurrent = () => { restoreCalls += 1; };
page.bump = () => {};
page.isSubmittedNow = () => reviewSession.lastResult !== null;
page.goNext = () => reviewSession.nextQuestion();
const runTimers = () => { const pending = [...timers.values()]; timers.clear(); pending.forEach((fn) => fn()); };
reviewSession.toggleAnswer('A', false);
page.submitCurrent();
assert.equal(restoreCalls, 1, '提交答案后检查单题 AI 缓存');
assert.equal(timers.size, 1, '首次答对仍安排自动跳题');
runTimers();
assert.equal(reviewSession.index, 1);
reviewSession.previousQuestion();
page.submitCurrent(false);
assert.equal(timers.size, 0, '返回看解析不再次跳题');
assert.equal(reviewSession.lastResult.correct, true);
reviewSession.nextQuestion();
reviewSession.toggleAnswer('B', false);
page.submitCurrent(false);
assert.equal(timers.size, 0, '未提交题点击查看解析也不自动跳题');
assert.equal(reviewSession.lastResult.correct, true);
reviewSession.nextQuestion();
reviewSession.toggleAnswer('A', false);
page.submitCurrent();
assert.equal(timers.size, 1);
page.submitCurrent(false);
assert.equal(timers.size, 0, '查看解析取消已经排队的跳题');
page.syncTextMirrors = () => {};
page.resetAiIfQuestionChanged = (force) => assert.equal(force, true);
page.isRecite = () => false;
page.toggleAnswerEdit();
page.repo.settings.practiceAutoSubmitEnabled = false;
page.onOptionTap({originalKey:'B'});
assert.ok(reviewSession.isEditingAnswer());
assert.equal(reviewSession.resultCorrectAt(2), true);
page.toggleAnswerEdit();
assert.deepEqual(reviewSession.selectedAnswer, ['A']);
page.repo.settings.practiceAutoSubmitEnabled = true;
page.toggleAnswerEdit();
page.onOptionTap({originalKey:'B'});
assert.equal(reviewSession.lastResult.correct, false);
page.toggleAnswerEdit();
page.onOptionTap({originalKey:'A'});
assert.equal(timers.size, 1);
page.toggleAnswerEdit();
assert.equal(timers.size, 0, '修改答案取消已经排队的跳题');
assert.ok(reviewSession.isEditingAnswer());
assert.match(pageSource, /label: '查看解析'[\s\S]*?this\.submitCurrent\(false\)/, '解析按钮使用不跳题路径');

console.log('session-core self-check: ALL PASS');

{
  const editableBank = new QuizBank('editable', '逐项解析');
  editableBank.questions = [shuffleQ];
  const host = new FakeHost(editableBank);
  const practice = new PracticeSessionCore(host);
  practice.start(bankPoolSources(editableBank, host.isSlashed), [QuestionType.SINGLE], false,
    PRACTICE_MODE_INSTANT, 2, null, null);
  const updated = single(shuffleQ.id, ['B'], shuffleQ.options.map(option =>
    new Option(option.key, option.text, option.key === 'B' ? '更新后的理由' : option.analysis)));
  updated.analysis = '总解析';
  assert.ok(practice.updateCurrentQuestion(updated));
  assert.deepEqual(editableBank.questions[0].options.map(option => option.analysis),
    ['原 A 的理由', '更新后的理由', '原 C 的理由', '原 D 的理由']);
  const resumed = new PracticeSessionCore(host);
  assert.ok(resumed.restoreSnapshot(JSON.parse(JSON.stringify(practice.snapshot()))));
  assert.deepEqual(resumed.currentQuestion().options, editableBank.questions[0].options);
  assert.equal(resumed.currentQuestion().analysis, '总解析');
}

// 自动保存：模拟序列化、重启和续答，不得再次计分。
{
  const h = new FakeHost(bank);
  let checkpoints = 0;
  h.checkpoint = () => checkpoints++;
  const original = new PracticeSessionCore(h);
  original.startSequential(bankPoolSources(bank, h.isSlashed), [], 3,
    SEQUENTIAL_START_LAST, 1, 'BANK:b1', 0, 'instant_feedback', 10, bank.name);
  original.toggleAnswer('B', false);
  original.submitQuestion();
  original.nextQuestion();
  original.toggleAnswer('B', false); // 尚未提交
  const stored = JSON.parse(JSON.stringify(original.snapshot()));
  const effects = JSON.stringify(h.wrongBookArr);
  const resumed = new PracticeSessionCore(h);
  assert.ok(resumed.restoreSnapshot(stored));
  assert.equal(resumed.index, 1);
  assert.deepEqual(resumed.selectedAnswer, ['B']);
  assert.equal(resumed.lastResult, null);
  assert.equal(resumed.optionShuffleSeed, original.optionShuffleSeed);
  assert.deepEqual(resumed.questions.map(q => q.id), original.questions.map(q => q.id));
  resumed.previousQuestion();
  assert.deepEqual(resumed.selectedAnswer, ['B']);
  assert.equal(resumed.lastResult.correct, false);
  assert.equal(JSON.stringify(h.wrongBookArr), effects);
  resumed.nextQuestion();
  assert.deepEqual(resumed.selectedAnswer, ['B']);
  resumed.submitQuestion();
  let committed;
  h.persist = () => { committed = JSON.parse(JSON.stringify(resumed.snapshot())); };
  resumed.completeSession();
  assert.deepEqual(committed, {}, '结束时原子保存记录和清空的会话');
  assert.equal(h.records.length, 1);
  assert.equal(h.records[0].total, 2);
  assert.ok(checkpoints >= 5, '开始、输入和翻题均触发自动保存');
  assert.equal(new PracticeSessionCore(h).restoreSnapshot({}), false);
  assert.equal(original.restoreSnapshot({ ...stored, index: 999 }), false);
  assert.equal(original.index, 1, '坏存档不改当前会话');
  assert.equal(original.restoreSnapshot({ ...stored, keys: ['same', 'same', 'same'] }), false);
  assert.equal(original.restoreSnapshot({ ...stored, drafts: { [stored.keys[1]]: [42] } }), false);
}
{
  const h = new FakeHost(bank);
  const first = new PracticeSessionCore(h);
  first.start(bankPoolSources(bank, h.isSlashed), [QuestionType.SINGLE], true, PRACTICE_MODE_BATCH, 2, null, null);
  first.toggleAnswer('B', false);
  first.nextQuestion();
  const restored = new PracticeSessionCore(h);
  assert.ok(restored.restoreSnapshot(JSON.parse(JSON.stringify(first.snapshot()))));
  assert.equal(restored.batchSubmitted, false);
  restored.previousQuestion();
  assert.deepEqual(restored.selectedAnswer, ['B']);
  restored.submitBatch();
  const reviewed = new PracticeSessionCore(h);
  assert.ok(reviewed.restoreSnapshot(JSON.parse(JSON.stringify(restored.snapshot()))));
  assert.equal(reviewed.batchSubmitted, true);
  assert.equal(reviewed.answerResults.size, 2);
  assert.ok(reviewed.lastResult);
  assert.ok(reviewed.startNextBatchGroup());
  const nextGroup = new PracticeSessionCore(h);
  assert.ok(nextGroup.restoreSnapshot(JSON.parse(JSON.stringify(reviewed.snapshot()))));
  assert.equal(nextGroup.batchGroupStartIndex, 2);
  assert.equal(nextGroup.batchSubmitted, false);
}
{
  const h = new FakeHost(bank);
  const first = new PracticeSessionCore(h);
  first.start(bankPoolSources(bank, h.isSlashed), [QuestionType.BLANK, QuestionType.SHORT], false, 'instant_feedback', 10, null, null);
  first.updateBlankAnswer(1, 'y');
  first.nextQuestion();
  first.updateTextAnswer('未写完的简答');
  const restored = new PracticeSessionCore(h);
  assert.ok(restored.restoreSnapshot(JSON.parse(JSON.stringify(first.snapshot()))));
  assert.deepEqual(restored.selectedAnswer, ['未写完的简答']);
  restored.previousQuestion();
  assert.deepEqual(restored.selectedAnswer, ['', 'y']);
}
// 收藏和错题使用当前筛选。题序和背题模式在第一次保存时就进入会话快照。
{
  const favoritePage = readFileSync(new URL(`${base}/pages/FavoritePage.ets`, import.meta.url), 'utf8');
  const source = readFileSync(new URL(`${base}/pages/common/ReviewListSource.ets`, import.meta.url), 'utf8');
  const ReviewListSource = new Function(stripTypeScriptTypes(source.replace('export class', 'class')) +
    '\nreturn ReviewListSource;')();
  const rows = new ReviewListSource();
  const notifications = [];
  const watcher = {
    onDataReloaded: () => notifications.push('reload'),
    onDataDelete: i => notifications.push('delete:' + i),
    onDataChange: i => notifications.push('change:' + i)
  };
  rows.registerDataChangeListener(watcher);
  rows.registerDataChangeListener(watcher);
  const large = Array.from({ length: 1000 }, (_, id) => ({ id }));
  rows.update(large);
  assert.equal(rows.totalCount(), 1000);
  assert.equal(rows.getData(999), large[999]);
  const revised = large.with(50, { id: 50, mastered: true });
  rows.update(revised, large[50]);
  rows.update(revised.toSpliced(50, 1), revised[50]);
  assert.equal(rows.getData(50), large[51]);
  rows.update(rows.entries.toReversed(), large[51]);
  rows.unregisterDataChangeListener(watcher);
  rows.update([]);
  assert.deepEqual(notifications, ['reload', 'change:50', 'delete:50', 'reload']);
  const repository = readFileSync(new URL(`${base}/state/QuizRepository.ets`, import.meta.url), 'utf8');
  const refresh = favoritePage.slice(favoritePage.indexOf('  private refresh('), favoritePage.indexOf('  private favorites('));
  const { searchTokens, matchesListQuestion } = await import(new URL(`${base}/state/QuestionSearch.ts`, import.meta.url));
  const { filterWrongEntries, sortWrongEntries } = await import(new URL(`${base}/state/WrongBookOps.ts`, import.meta.url));
  const wrongPage = readFileSync(new URL(`${base}/pages/WrongBookPage.ets`, import.meta.url), 'utf8');
  const wrongRefresh = wrongPage.slice(wrongPage.indexOf('  private refresh('), wrongPage.indexOf('  private bankCounts'));
  const wrongPractice = wrongPage.slice(wrongPage.indexOf('  private startFilteredPractice('), wrongPage.indexOf('  private startTodayReview('));
  const filter = favoritePage.slice(favoritePage.indexOf('  private filtered('), favoritePage.indexOf('  private filterLabel('));
  const start = favoritePage.slice(favoritePage.indexOf('  private startPractice('), favoritePage.indexOf('  private isGroupExpanded('));
  const wrongStart = repository.slice(repository.indexOf('  wrongBookPracticeEntries('), repository.indexOf('  removeFavoriteQuestion('));
  const favoriteStart = repository.slice(repository.indexOf('  startFavoritePractice('), repository.indexOf('  findStudyRecord('));
  const sourceStart = repository.slice(repository.indexOf('  private startSourceEntryPractice('), repository.indexOf('  importWebBankJson('));
  const harness = stripTypeScriptTypes(`
    class FavoritePageHarness { ${refresh} ${filter} ${start} }
    class WrongPageHarness { ${wrongRefresh} ${wrongPractice} }
    class SourceRepositoryHarness { logPractice() {}  ${wrongStart} ${favoriteStart} ${sourceStart} }
  `);
  const {
    MAX_SAVED_PRACTICES, hasSubmittedAnswer, snapshotSessionId, computeSavedRetention, shallowCopyRecord
  } = await import(new URL(`${base}/state/PracticeRetention.ts`, import.meta.url));
  let opens = 0;
  const [FavoritePageHarness, SourceRepositoryHarness, WrongPageHarness] = new Function(
    'diagnostics', 'matchesListQuestion', 'filterWrongEntries', 'sortWrongEntries', 'WRONG_SORT_RANDOM',
    'PracticeQuestionSource', 'ALL_QUESTION_TYPES', 'PRACTICE_MODE_INSTANT', 'WrongStatus', 'router',
    'MAX_SAVED_PRACTICES', 'hasSubmittedAnswer', 'snapshotSessionId', 'computeSavedRetention', 'shallowCopyRecord',
    `${harness}; return [FavoritePageHarness, SourceRepositoryHarness, WrongPageHarness];`
  )({record() {}}, matchesListQuestion, filterWrongEntries, sortWrongEntries, 'random',
    PracticeQuestionSource, ALL_QUESTION_TYPES, PRACTICE_MODE_INSTANT, WrongStatus,
    { pushUrl: () => { opens += 1; return Promise.resolve(); } },
    MAX_SAVED_PRACTICES, hasSubmittedAnswer, snapshotSessionId, computeSavedRetention, shallowCopyRecord);
  const h = new FakeHost(bank);
  const practice = new PracticeSessionCore(h);
  const repo = new SourceRepositoryHarness();
  let stored;
  repo.practice = practice;
  repo.savedPractices = [];
  repo.completedPracticeIds = [];
  repo.deferredPracticeSession = {};
  repo.practiceSaveTimer = -1;
  repo.switchingPractice = false;
  repo.persist = () => { stored = JSON.parse(JSON.stringify(practice.snapshot())); return true; };
  repo.settings = { resolvePreferredBatchGroupSize: () => 10, practiceReciteModeEnabled: false };
  repo.groupNameOfBank = (id) => id === bank.id ? '甲组' : '乙组';
  const entries = bank.questions.map((q) => new FavoriteQuestionEntry(bank.id, bank.name, q, FIXED_NOW));
  entries.push(new FavoriteQuestionEntry('b2', '另一个题库', bank.questions[0], FIXED_NOW));
  const favorite = new FavoritePageHarness();
  Object.assign(favorite, {
    repo, rows, tokens: [], favorites: () => entries, groupNameOf: (entry) => repo.groupNameOfBank(entry.bankId),
    favBankFilter: null, favGroupFilter: null, questionType: '', randomize: false, reciteMode: false, launchingPractice: false
  });
  assert.deepEqual(favorite.filtered(), entries, '全部题型保留填空和简答');
  favorite.favBankFilter = 'b2';
  favorite.questionType = QuestionType.SINGLE;
  assert.deepEqual(favorite.filtered(), [entries.at(-1)]);
  favorite.favBankFilter = null;
  favorite.favGroupFilter = '甲组';
  favorite.refresh();
  assert.equal(favorite.filteredCount, 3);
  entries.at(-1).question = new Question('q1', QuestionType.MULTIPLE, '跨分组独有题');
  favorite.tokens = searchTokens('跨分组');
  favorite.updateList();
  assert.deepEqual(rows.entries, [entries.at(-1)]);
  assert.equal(favorite.filteredCount, 3);
  favorite.startPractice();
  favorite.launchingPractice = false;
  assert.deepEqual(practice.questions.map(q => q.id), ['q1', 'q2', 'q3']);
  assert.equal(practice.sourceLabel, '收藏夹');
  assert.equal(practice.reciteMode, false);
  favorite.randomize = true;
  favorite.reciteMode = true;
  favorite.tokens = searchTokens('没有任何结果');
  favorite.updateList();
  assert.equal(favorite.searchCount, 0);
  h.checkpoint = () => { stored = JSON.parse(JSON.stringify(practice.snapshot())); };
  const random = Math.random;
  try {
    Math.random = () => 0;
    favorite.startPractice();
    favorite.launchingPractice = false;
  } finally {
    Math.random = random;
  }
  const restored = new PracticeSessionCore(h);
  assert.ok(restored.restoreSnapshot(stored));
  assert.equal(restored.reciteMode, true);
  assert.deepEqual(restored.questions.map(q => q.id), ['q2', 'q3', 'q1']);
  assert.equal(repo.settings.practiceReciteModeEnabled, false);
  favorite.questionType = QuestionType.JUDGE;
  favorite.refresh();
  favorite.startPractice();
  assert.equal(opens, 2, '无匹配题时不进入练习');

  const outside = { ...entries.at(-1), status: WrongStatus.MASTERED };
  const inside = { ...entries[0], status: WrongStatus.NOT_MASTERED };
  let started;
  const wrong = Object.assign(new WrongPageHarness(), {
    rows, tokens: searchTokens('跨分组'), sort: 'recent_wrong', filter: 'not_mastered',
    questionType: QuestionType.SINGLE, reciteMode: false,
    repo: {
      settings: {}, wrongBook: [inside, outside], wrongBookEntriesForScope: () => [inside],
      currentWrongBookScopeLabel: () => '甲组', wrongBookPracticeEntries: list => list,
      startWrongBookPractice: list => { started = list; return false; }
    }
  });
  wrong.refresh();
  assert.deepEqual(rows.entries, [outside], '跨分组、题型、掌握状态搜错题');
  wrong.startFilteredPractice();
  assert.deepEqual(started, [inside]);
  wrong.tokens = searchTokens('零命中');
  wrong.updateList();
  wrong.toggleRecite();
  assert.equal(wrong.reviewCount, 1);
  wrong.startFilteredPractice();
  assert.deepEqual(started, [inside]);
  wrong.tokens = [];
  wrong.updateList();
  assert.deepEqual(rows.entries, [inside]);

  const mastered = { bankId: bank.id, bankName: bank.name, question: bank.questions[0], status: WrongStatus.MASTERED };
  repo.banks = [bank];
  repo.isQuestionSlashed = h.isSlashed;
  repo.todaySmartReviewEntries = () => [mastered];
  assert.equal(repo.startWrongBookPractice([mastered], false, '错题本', false, false), false);
  assert.ok(repo.startWrongBookPractice([mastered], true, '错题本', false, true));
  assert.equal(stored.reciteMode, true);
  assert.deepEqual(practice.questions, [mastered.question]);
  assert.ok(repo.openWrongQuestion(mastered, true));
  assert.equal(stored.reciteMode, true);
  assert.ok(repo.startTodayWrongBookReview());
  assert.equal(practice.reciteMode, null, '今日复习沿用原本的首页设置逻辑');
}

// AI @State 自行更新；禁止异步解析路径翻转整页 tick。
{
  const page = readFileSync(new URL(`${base}/pages/PracticePage.ets`, import.meta.url), 'utf8');
  const ai = page.slice(page.indexOf('  private runSingleQuestionAiAnalysis'), page.indexOf('  private sessionKey()'));
  assert.ok(!ai.includes('this.bump()'));
  assert.equal((ai.match(/requestGeneration !== this.aiRequestGeneration/g) ?? []).length, 6);
}
console.log('practice autosave + AI view regression: ALL PASS');

// 执行真实页面分析与问 AI 方法：缓存恢复（含按题回退）、切题落库、失败保留旧结果与过期 UI 隔离。
{
  const page = readFileSync(new URL(`${base}/pages/PracticePage.ets`, import.meta.url), 'utf8');
  const methods = page.slice(page.indexOf('  private runSingleQuestionAiAnalysis'), page.indexOf('  private sessionKey()'));
  const restoreBlock = page.slice(page.indexOf('  private cacheFilesDir'), page.indexOf('  private isSubmittedNow()'));
  const cacheFiles = new Map();
  const cacheStore = new SingleQuestionAiCacheStore(new SingleQuestionAiCacheStorage(
    (scope) => cacheFiles.has(scope) ? JSON.parse(cacheFiles.get(scope)) : null,
    (scope, text) => { cacheFiles.set(scope, text); return true; }
  ));
  let onHistoryChanged = () => {};
  const CacheBridge = {
    beginRequest: (b, q, d, a) => cacheStore.beginRequest(b, q, d, a),
    load: (s, b, q, d, a) => cacheStore.load(s, b, q, d, a),
    loadWithFallback: (s, b, q, d, a) => cacheStore.loadWithFallback(s, b, q, d, a),
    save: (s, b, q, d, a, r, t) => cacheStore.save(s, b, q, d, a, r, t),
    history: (s, k) => cacheStore.history(s, k),
    saveTurn: (s, k, turn) => {
      const ok = cacheStore.saveTurn(s, k, turn);
      if (ok) { onHistoryChanged(k); }
      return ok;
    }
  };
  let resolveRequest, rejectRequest, emitReasoning;
  let resolveAsk, rejectAsk, emitAskCallback;
  let uuidSeq = 0;
  const Client = {
    analyzeSingleQuestion: (_config, _question, _answer, onReasoning, _timeout, bankId, bankName) => new Promise((resolve, reject) => {
      assert.deepEqual([bankId, bankName], ['b1', '原题库 A']);
      resolveRequest = resolve; rejectRequest = reject;
      emitReasoning = onReasoning;
    }),
    freeAskStreaming: (_config, _question, _prompt, callback, _timeout, bankId, bankName) => new Promise((resolve, reject) => {
      assert.deepEqual([bankId, bankName], ['b1', '原题库 A']);
      emitAskCallback = callback;
      resolveAsk = resolve; rejectAsk = reject;
    })
  };
  const Harness = new Function(
    'MisakaAiClient', 'aiDisplayQuestionWithAnswer', 'appendAiReasoningPreview',
    'AiSingleQuestionCache', 'cloneQuestion', 'isCompleteSingleQuestionAnalysis',
    'AiQuestionTurn', 'AiStreamCallback', 'displayOptionOrderCode',
    'formatFallbackAnalysisNote', 'singleQuestionAiQuestionKey', 'util',
    stripTypeScriptTypes(`class Harness { ${methods}\n${restoreBlock} }`) + '; return Harness;'
  )(
    Client,
    (q, options, answer) => ({ question: q, userAnswer: answer }),
    appendAiReasoningPreview,
    CacheBridge,
    cloneQuestion,
    isCompleteSingleQuestionAnalysis,
    AiQuestionTurn,
    AiStreamCallback,
    displayOptionOrderCode,
    formatFallbackAnalysisNote,
    singleQuestionAiQuestionKey,
    { generateRandomUUID: () => `uuid-${++uuidSeq}` }
  );
  const q1 = single('q1', ['A']);
  const q2 = single('q2', ['B']);
  const view = new Harness();
  onHistoryChanged = (k) => view.restoreAskHistory(k);
  let currentKey = 'b1#q1';
  let currentQ = q1;
  let submitted = true;
  view.repo = { isAiConfigured: () => true, aiProfiles: { connection: { model: 'fixture' } }, settings: { aiSingleQuestionAnalysisEnabled: true }, filesDir: () => '/cache' };
  view.session = {
    index: 0,
    currentQuestion: () => currentQ,
    lastResult: null,
    selectedAnswer: ['A'],
    bankIdAt: () => 'b1',
    currentSourceBank: () => ({ name: '原题库 A' })
  };
  view.currentDisplayOptions = () => [];
  view.sessionKey = () => currentKey;
  view.canShowAiPanels = () => view.repo.settings.aiSingleQuestionAnalysisEnabled && submitted;
  view.aiQuestionAnalysis = null;
  view.aiAnalysisCacheNote = '';
  view.aiQuestionError = '';
  view.aiQuestionLoading = false;
  view.aiQuestionReasoning = '';
  view.freeAskHistoryCollapsed = false;
  view.freeAskComposerOpen = false;
  view.freeAskInput = '';
  view.freeAskHistory = [];
  view.freeAskError = '';
  view.freeAskLoading = false;
  view.freeAskStream = '';
  view.aiRequestGeneration = 1;
  view.bump = () => { throw new Error('AI must not rebuild page'); };

  // 1) 首次分析成功并写入缓存
  view.runSingleQuestionAiAnalysis();
  assert.equal(view.aiQuestionLoading, true);
  emitReasoning('先核对题干\n正在比对选项');
  assert.equal(view.aiQuestionReasoning, '正在比对选项');
  resolveRequest({ questionId: 'q1', suggestedAnswer: 'A', matchesLocalAnswer: true, analysis: '已完成', confidence: 'HIGH', needsReview: false, warning: '', optionAnalyses: [] });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(view.aiQuestionAnalysis.analysis, '已完成');
  assert.equal(view.aiAnalysisCacheNote, '');
  assert.equal(view.aiQuestionLoading, false);
  assert.equal(view.aiQuestionReasoning, '');

  // 2) 重新分析失败：保留旧结果且展示错误
  view.runSingleQuestionAiAnalysis();
  emitReasoning('正在思考');
  rejectRequest(new Error('network test'));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(view.aiQuestionError, 'network test');
  assert.equal(view.aiQuestionReasoning, '');
  assert.equal(view.aiQuestionAnalysis.analysis, '已完成', '重新分析失败时保留上次成功结果');

  // 3) 重新分析返回无效内容：保留旧结果与旧缓存
  view.runSingleQuestionAiAnalysis();
  resolveRequest({ questionId: 'q1', suggestedAnswer: '无法判断', matchesLocalAnswer: null, analysis: 'AI 未返回有效解析。', confidence: 'LOW', needsReview: true, warning: '', optionAnalyses: [] });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(view.aiQuestionError, 'AI 未返回有效解析。');
  assert.equal(view.aiQuestionAnalysis.analysis, '已完成');

  // 4) 切题后收到单题分析与问 AI 结果：不污染当前题 UI，结果归属原题并在切回时自动恢复
  view.runSingleQuestionAiAnalysis();
  view.freeAskInput = '为什么选A？';
  view.runFreeAsk();
  assert.equal(view.freeAskHistory.length, 1);
  assert.equal(view.freeAskLoading, true);
  emitAskCallback.onContent('流式部分内容');
  assert.equal(view.freeAskStream, '流式部分内容');

  currentQ = q2;
  currentKey = 'b1#q2';
  view.session.selectedAnswer = ['B'];
  view.aiRequestGeneration++;
  view.aiQuestionAnalysis = null;
  view.aiAnalysisCacheNote = '';
  view.freeAskHistory = [];
  view.freeAskStream = '';
  emitReasoning('旧思考内容');
  emitAskCallback.onContent('迟到流式内容');
  assert.equal(view.aiQuestionReasoning, '');
  assert.equal(view.freeAskStream, '');
  resolveRequest({ questionId: 'q1', suggestedAnswer: 'A', matchesLocalAnswer: true, analysis: '更新版解析', confidence: 'HIGH', needsReview: false, warning: '', optionAnalyses: [] });
  resolveAsk('因为甲是正确答案');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(view.aiQuestionAnalysis, null, '切到 Q2 后不会显示 Q1 的解析');
  assert.deepEqual(view.freeAskHistory, [], '切到 Q2 后不会显示 Q1 的问 AI 回复');

  currentQ = q1;
  currentKey = 'b1#q1';
  view.session.selectedAnswer = ['A'];
  view.restoreCachedAiForCurrent();
  assert.equal(view.aiQuestionAnalysis.analysis, '更新版解析', '切回 Q1 从本地缓存读到新结果');
  assert.equal(view.freeAskHistory.length, 1);
  assert.equal(view.freeAskHistory[0].reply, '因为甲是正确答案', '切回 Q1 自动恢复后台完成的问 AI 回答');

  // 4b) 换作答（或背题）：AI 解析自动回退并带说明，问 AI 完全共享历史
  view.session.selectedAnswer = ['B'];
  view.restoreCachedAiForCurrent();
  assert.equal(view.aiQuestionAnalysis.analysis, '更新版解析', '换作答自动回退显示本题最近解析');
  assert.ok(view.aiAnalysisCacheNote.includes('当时作答：A'));
  assert.equal(view.freeAskHistory.length, 1, '换作答仍自动显示本题问 AI 历史');

  // 5) 未提交前（非背题）不提前显示缓存解析与问 AI 历史
  submitted = false;
  view.restoreCachedAiForCurrent();
  assert.equal(view.aiQuestionAnalysis, null, '普通答题提交前不提前显示解析');
  assert.deepEqual(view.freeAskHistory, [], '普通答题提交前不提前显示问 AI 历史');
  submitted = true;
  view.session.selectedAnswer = ['A'];
  view.restoreCachedAiForCurrent();
  assert.equal(view.aiQuestionAnalysis.analysis, '更新版解析', '提交后立即显示匹配缓存');
  assert.equal(view.aiAnalysisCacheNote, '');
  assert.equal(view.freeAskHistory.length, 1, '提交后立即自动显示问 AI 历史');

  // 6) 错题/收藏跨题库映射仍取真实来源 bankId
  const bankA = new QuizBank('bank-a', 'A');
  bankA.questions.push(q1);
  const bankB = new QuizBank('bank-b', 'B');
  bankB.questions.push(q2);
  const hCross = new FakeHost(bankA);
  hCross.banks = () => [bankA, bankB];
  hCross.activeBankId = () => 'bank-a';
  const crossSession = new PracticeSessionCore(hCross);
  crossSession.start([new PracticeQuestionSource('bank-b', 'B', '默认', q2)], [QuestionType.SINGLE], false, PRACTICE_MODE_INSTANT, 10, null, '错题本');
  assert.equal(crossSession.bankIdAt(0), 'bank-b');
}
console.log('AI asynchronous view state: ALL PASS');

// 执行页面实际展示方法：先映射当前字母，再按字母排序。
{
  const methods = pageSource.slice(pageSource.indexOf('  private reciteAnswerText('), pageSource.indexOf('  private nextButtonLabel('));
  const DisplayHarness = new Function('QuestionType', 'practiceAnswersForDisplay', 'hasStructuredAnswers',
    stripTypeScriptTypes(`class Harness { ${methods} }`) + '; return Harness;')(
      QuestionType, practiceAnswersForDisplay, q => q.blankAnswers.length > 0);
  for (const type of [QuestionType.SINGLE, QuestionType.MULTIPLE]) {
    const q = single('display', type === QuestionType.SINGLE ? ['C'] : ['E', 'B', 'D'],
      'ABCDE'.split('').map(key => new Option(key, key === 'A' || key === 'B' ? '相同文字' : `内容-${key}`, `理由-${key}`)));
    q.type = type;
    const original = JSON.stringify(q);
    const userAnswer = q.answer.slice().reverse();
    for (let seed = 0; seed < 30; seed++) {
      for (const shuffled of [false, true]) {
        const options = practiceDisplayOptions(q, shuffled, seed, 'display');
        const view = new DisplayHarness();
        view.session = { lastResult: evaluateQuestion(q, userAnswer) };
        const expected = options.filter(option => q.answer.includes(option.originalKey)).map(option => option.displayKey);
        assert.equal(view.resultAnswerText(q, options), expected.join(' / '));
        assert.deepEqual(options.map(option => option.analysis), options.map(option => `理由-${option.originalKey}`));
        assert.equal(view.resultUserAnswerText(q, options), `你的答案：${expected.join('、')}`);
        assert.equal(view.session.lastResult.correct, true);
        assert.deepEqual(view.session.lastResult.userAnswer, userAnswer);
        const wrongOption = options.find(option => !q.answer.includes(option.originalKey));
        view.session.lastResult = evaluateQuestion(q, [wrongOption.originalKey]);
        assert.equal(view.session.lastResult.correct, false);
        assert.equal(view.resultAnswerText(q, options), expected.join(' / '));
        assert.equal(view.resultUserAnswerText(q, options), `你的答案：${wrongOption.displayKey}`);
        if (type === QuestionType.MULTIPLE) {
          view.session.lastResult = evaluateQuestion(q, [q.answer[0], wrongOption.originalKey]);
          assert.equal(view.session.lastResult.correct, false, '同时错选与漏选');
          assert.equal(view.resultUserAnswerText(q, options),
            `你的答案：${options.filter(option => view.session.lastResult.userAnswer.includes(option.originalKey))
              .map(option => option.displayKey).join('、')}`);
        }
        view.session.lastResult = null;
        assert.equal(view.resultAnswerText(q, options), expected.join(' / '), '背题使用同一映射');
        assert.equal(view.resultUserAnswerText(q, options), '未作答');
        assert.equal(JSON.stringify(q), original);
      }
    }
  }
  const manyOptions = Array.from({ length: 28 }, (_, index) => new Option(practiceDisplayKey(index), `选项${index + 1}`));
  const longQuestion = single('display-many', ['28', 'Z', '27'], manyOptions);
  longQuestion.type = QuestionType.MULTIPLE;
  assert.deepEqual(practiceAnswersForDisplay(longQuestion.answer, practiceDisplayOptions(longQuestion, false, 0, 'display')),
    ['Z', '27', '28']);

  const q = multiBlank('display-blank', [['B'], ['A', '甲']]);
  const view = new DisplayHarness();
  view.session = { lastResult: evaluateQuestion(q, ['B', 'A']) };
  assert.equal(view.resultAnswerText(q, []), view.session.lastResult.answerText);
  assert.equal(view.resultUserAnswerText(q, []), '你的答案：B、A');
  assert.ok(!pageSource.includes("AnswerResultBlock({ correct: true"), '解析和背题不能伪造答对状态');
  console.log('乱序结果展示：单选、多选、背题、填空、原始数据不变通过');
}

// ---------- 最近 5 场练习保护：有效提交、活动时间、恢复与旧存档兼容（S01-S15） ----------
{
  const {
    MAX_SAVED_PRACTICES, hasSubmittedAnswer, snapshotLastActiveAt,
    computeSavedRetention, selectAccountPractices
  } = await import(new URL(`${base}/state/PracticeRetention.ts`, import.meta.url));
  assert.equal(MAX_SAVED_PRACTICES, 5);

  let clock = 1760000000000;
  const retentionBank = new QuizBank('ret-bank', '保护测试题库');
  retentionBank.questions = [
    single('rq1', ['A']),
    single('rq2', ['B']),
    multiBlank('rq3', [['甲'], ['乙']]),
    new Question('rq4', QuestionType.SHORT, '简答题')
  ];
  const makeHost = () => {
    const h = new FakeHost(retentionBank);
    h.now = () => clock;
    return h;
  };
  const retPool = bankPoolSources(retentionBank, () => false);

  // S01: 新开空练习不具备暂存资格
  {
    const s = new PracticeSessionCore(makeHost());
    assert.ok(s.start(retPool, ALL_QUESTION_TYPES, false, PRACTICE_MODE_INSTANT, 10, 'BANK', '保护测试题库'));
    assert.equal(hasSubmittedAnswer(s.snapshot()), false, 'S01: 新开空练习不能暂存');
    assert.equal(s.snapshot().isCurrent, true);
    assert.equal(s.snapshot().lastActiveAt, clock);
  }

  // S02: 仅选择答案（草稿）不具备暂存资格
  {
    const s = new PracticeSessionCore(makeHost());
    s.start(retPool, ALL_QUESTION_TYPES, false, PRACTICE_MODE_INSTANT, 10, 'BANK', '保护测试题库');
    s.toggleAnswer('A', false);
    s.nextQuestion();
    s.goToQuestion(2);
    s.updateBlankAnswer(0, '甲');
    assert.equal(hasSubmittedAnswer(s.snapshot()), false, 'S02: 仅选草稿不能暂存');
  }

  // S03: 提交正确答案可以暂存
  {
    const s = new PracticeSessionCore(makeHost());
    s.start(retPool, ALL_QUESTION_TYPES, false, PRACTICE_MODE_INSTANT, 10, 'BANK', '保护测试题库');
    s.toggleAnswer('A', false);
    assert.ok(s.submitQuestion().correct);
    assert.equal(hasSubmittedAnswer(s.snapshot()), true, 'S03: 提交正确答案可暂存');
  }

  // S04: 提交错误答案可以暂存
  {
    const s = new PracticeSessionCore(makeHost());
    s.start(retPool, ALL_QUESTION_TYPES, false, PRACTICE_MODE_INSTANT, 10, 'BANK', '保护测试题库');
    s.toggleAnswer('B', false);
    assert.equal(s.submitQuestion().correct, false);
    assert.equal(hasSubmittedAnswer(s.snapshot()), true, 'S04: 提交错误答案可暂存');
  }

  // S05: 单题提交空白不能暂存（含空白主观题）
  {
    const s = new PracticeSessionCore(makeHost());
    s.start(retPool, ALL_QUESTION_TYPES, false, PRACTICE_MODE_INSTANT, 10, 'BANK', '保护测试题库');
    s.submitQuestion();
    s.goToQuestion(3);
    s.updateTextAnswer('   ');
    s.submitQuestion();
    assert.equal(hasSubmittedAnswer(s.snapshot()), false, 'S05: 提交空白不能暂存');
    // 提交有内容的主观题可以暂存
    const s2 = new PracticeSessionCore(makeHost());
    s2.start(retPool, ALL_QUESTION_TYPES, false, PRACTICE_MODE_INSTANT, 10, 'BANK', '保护测试题库');
    s2.goToQuestion(3);
    s2.updateTextAnswer('0');
    s2.submitQuestion();
    assert.equal(hasSubmittedAnswer(s2.snapshot()), true, '主观题非空作答可暂存');
  }

  // S06: 批量全部空白不能暂存
  {
    const s = new PracticeSessionCore(makeHost());
    s.start(retPool, ALL_QUESTION_TYPES, false, PRACTICE_MODE_BATCH, 2, 'BANK', '保护测试题库');
    assert.ok(s.submitBatch());
    assert.equal(s.answerResults.size, 2);
    assert.equal(hasSubmittedAnswer(s.snapshot()), false, 'S06: 批量全部空白不能暂存');
  }

  // S07: 批量部分作答可以暂存
  {
    const s = new PracticeSessionCore(makeHost());
    s.start(retPool, ALL_QUESTION_TYPES, false, PRACTICE_MODE_BATCH, 2, 'BANK', '保护测试题库');
    s.nextQuestion();
    s.toggleAnswer('B', false);
    assert.ok(s.submitBatch());
    assert.equal(hasSubmittedAnswer(s.snapshot()), true, 'S07: 批量部分作答可暂存');
  }

  // S08: 填空题多个空，只有一空有内容可以暂存
  {
    const s = new PracticeSessionCore(makeHost());
    s.start(retPool, ALL_QUESTION_TYPES, false, PRACTICE_MODE_INSTANT, 10, 'BANK', '保护测试题库');
    s.goToQuestion(2);
    s.updateBlankAnswer(1, '乙');
    s.submitQuestion();
    assert.equal(hasSubmittedAnswer(s.snapshot()), true, 'S08: 多空填空一空非空可暂存');
  }

  // S09: 仅背题翻页不能暂存
  {
    const s = new PracticeSessionCore(makeHost());
    s.start(retPool, ALL_QUESTION_TYPES, false, PRACTICE_MODE_INSTANT, 10, 'BANK', '保护测试题库', true);
    s.nextQuestion();
    s.nextQuestion();
    assert.equal(hasSubmittedAnswer(s.snapshot()), false, 'S09: 仅背题翻页不能暂存');
  }

  // S10 & S11: 有效提交后保留其他题草稿，随机题序及选项种子恢复不变
  {
    const h = makeHost();
    const s = new PracticeSessionCore(h);
    s.start(retPool, ALL_QUESTION_TYPES, true, PRACTICE_MODE_INSTANT, 10, 'BANK', '保护测试题库');
    const orderBefore = s.questions.map(q => q.id);
    const seedBefore = s.optionShuffleSeed;
    const firstQ = s.currentQuestion();
    if (firstQ.type === QuestionType.SINGLE) { s.toggleAnswer('A', false); }
    else if (firstQ.type === QuestionType.BLANK) { s.updateBlankAnswer(0, '甲'); }
    else { s.updateTextAnswer('答'); }
    s.submitQuestion();
    s.nextQuestion();
    const secondQ = s.currentQuestion();
    if (secondQ.type === QuestionType.SINGLE) { s.toggleAnswer('B', false); }
    else if (secondQ.type === QuestionType.BLANK) { s.updateBlankAnswer(0, '草稿'); }
    else { s.updateTextAnswer('草稿'); }
    const draftBefore = s.selectedAnswer.slice();
    const snap = JSON.parse(JSON.stringify(s.snapshot()));
    assert.equal(hasSubmittedAnswer(snap), true);
    const resumed = new PracticeSessionCore(h);
    assert.ok(resumed.restoreSnapshot(snap));
    assert.deepEqual(resumed.questions.map(q => q.id), orderBefore, 'S11: 随机题序不变');
    assert.equal(resumed.optionShuffleSeed, seedBefore, 'S11: 随机选项种子不变');
    assert.deepEqual(resumed.selectedAnswer, draftBefore, 'S10: 恢复其他题草稿完整');
  }

  // S12: 批量交卷恢复（批次位置与提交状态不变）
  {
    const h = makeHost();
    const s = new PracticeSessionCore(h);
    s.start(retPool, ALL_QUESTION_TYPES, false, PRACTICE_MODE_BATCH, 2, 'BANK', '保护测试题库');
    s.toggleAnswer('A', false);
    assert.ok(s.submitBatch());
    assert.ok(s.startNextBatchGroup());
    s.updateBlankAnswer(0, '草稿一');
    const snap = JSON.parse(JSON.stringify(s.snapshot()));
    const resumed = new PracticeSessionCore(h);
    assert.ok(resumed.restoreSnapshot(snap));
    assert.equal(resumed.batchGroupStartIndex, 2, 'S12: 批次位置不变');
    assert.equal(resumed.batchSubmitted, false, 'S12: 批次提交状态不变');
    assert.equal(resumed.answerResults.size, 2, 'S12: 前一组判题结果保留');
    assert.deepEqual(resumed.selectedAnswer, ['草稿一', ''], 'S12: 当前组草稿保留');
  }

  // S13: 暂存一小时后恢复，暂存时间不计入答题耗时
  {
    const h = makeHost();
    const s = new PracticeSessionCore(h);
    clock = 1760000000000;
    s.start(retPool, ALL_QUESTION_TYPES, false, PRACTICE_MODE_INSTANT, 10, 'BANK', '保护测试题库');
    clock += 90_000; // 答题 90 秒
    s.toggleAnswer('A', false);
    s.submitQuestion();
    const savedSnap = JSON.parse(JSON.stringify(s.snapshot()));
    assert.equal(savedSnap.elapsedMs, 90_000);
    clock += 3600_000; // 暂存一小时
    const resumed = new PracticeSessionCore(h);
    assert.ok(resumed.restoreSnapshot(savedSnap));
    const afterRestoreSnap = resumed.snapshot();
    assert.equal(afterRestoreSnap.elapsedMs, 90_000, 'S13: 暂存一小时不计入耗时');
  }

  // S14: 旧版快照无 lastActiveAt 和 isCurrent 正常恢复并从 startedAt 兼容时间
  {
    const h = makeHost();
    const s = new PracticeSessionCore(h);
    clock = 1760000010000;
    s.start(retPool, ALL_QUESTION_TYPES, false, PRACTICE_MODE_INSTANT, 10, 'BANK', '保护测试题库');
    s.toggleAnswer('A', false);
    s.submitQuestion();
    const legacySnap = JSON.parse(JSON.stringify(s.snapshot()));
    delete legacySnap.lastActiveAt;
    delete legacySnap.isCurrent;
    legacySnap.startedAt = 1759999000000;
    legacySnap.elapsedMs = 15_000;
    clock = 1760005000000;
    const resumed = new PracticeSessionCore(h);
    assert.ok(resumed.restoreSnapshot(legacySnap), 'S14: 旧快照恢复成功');
    assert.equal(resumed.lastActiveAt, 1759999000000, 'S14: 重算 startedAt 前读取旧时间');
    assert.equal(resumed.isCurrent, true, 'S14: 旧活动快照默认当前候选');
    assert.equal(snapshotLastActiveAt({}), 0, 'S14: 缺失时间回退 0');
  }

  // S15: 调用 snapshot() 和自动保存、不产生实际变化的输入均不刷新活动时间；同毫秒操作严格递增
  {
    const h = makeHost();
    const s = new PracticeSessionCore(h);
    clock = 1760010000000;
    s.start(retPool, ALL_QUESTION_TYPES, false, PRACTICE_MODE_INSTANT, 10, 'BANK', '保护测试题库');
    const t0 = s.lastActiveAt;
    clock += 5000;
    const snap1 = s.snapshot();
    const snap2 = s.snapshot();
    assert.equal(snap1.lastActiveAt, t0, 'S15: snapshot 不刷新活动时间');
    assert.equal(snap2.lastActiveAt, t0, 'S15: 连续 snapshot 不刷新活动时间');
    // 边界重复翻页不改变题号 -> 不刷新活动时间
    s.previousQuestion();
    assert.equal(s.lastActiveAt, t0, 'S15: 题号未变不刷新活动时间');
    // 同一毫秒连续真实操作严格递增
    clock = t0;
    s.nextQuestion();
    const t1 = s.lastActiveAt;
    s.toggleAnswer('A', false);
    const t2 = s.lastActiveAt;
    s.submitQuestion();
    const t3 = s.lastActiveAt;
    assert.ok(t1 > t0 && t2 > t1 && t3 > t2, 'S15: 同毫秒连续真实操作严格递增');
    // 观察到远端更大时间后，下次本地操作必须严格高于远端最大时间
    s.observeActiveAt(t3 + 60_000);
    assert.equal(s.lastActiveAt, t3, '观察远端时间不改写当前 lastActiveAt');
    s.nextQuestion();
    assert.ok(s.lastActiveAt > t3 + 60_000, '本地新操作高于已观察远端最大时间');
  }

  // 排序稳定性（同时间按 sessionId 升序）与账号选择
  {
    const mkSnap = (sid, ts, current, answered = true) => ({
      version: 1, sessionId: sid, revision: 'r-' + sid, questions: [{ id: 'rq1' }], keys: ['ret-bank#rq1'],
      banks: { 'ret-bank#rq1': 'ret-bank' }, drafts: {}, index: 0, mode: PRACTICE_MODE_INSTANT,
      resultKeys: answered ? ['ret-bank#rq1'] : [],
      results: { questionResults: answered ? [{ userAnswer: ['A'], userBlankAnswers: [] }] : [] },
      lastActiveAt: ts, isCurrent: current
    });
    const list = [
      mkSnap('s-b', 100, false), mkSnap('s-a', 100, false),
      mkSnap('s-c', 200, false), mkSnap('s-empty', 500, false, false),
      mkSnap('s-cur-old', 300, true), mkSnap('s-cur-new', 400, true)
    ];
    const sel = selectAccountPractices(list, [], MAX_SAVED_PRACTICES);
    assert.equal(sel.current.sessionId, 's-cur-new');
    assert.deepEqual(sel.saved.map(x => x.sessionId), ['s-cur-old', 's-c', 's-a', 's-b']);
    assert.deepEqual(sel.demotedIds, ['s-cur-old']);
    assert.deepEqual(sel.unqualifiedIds, ['s-empty']);
    const ret = computeSavedRetention(list, 's-cur-new', ['s-c'], 2);
    assert.deepEqual(ret.saved.map(x => x.sessionId), ['s-cur-old', 's-a']);
    assert.deepEqual(ret.evictedIds, ['s-b']);
  }

  console.log('练习保护 S01-S15 纯逻辑与快照自检：ALL PASS');
}
