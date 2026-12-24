// Phase 8 回归（对应鸿蒙 0.9.61）：逐题练习提交后修改答案、草稿持久化、错题回滚重放、旧题与外部改动拦截、云端 answerReplaced 冲突保护
// 运行：node test/web-regression/phase8-practice-answer-edit.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
globalThis.MisakaCore = require('../../apps/web/js/harmony-core.js');
globalThis.MisakaWebStorage = require('../../apps/web/js/web-storage.js');
globalThis.MisakaStateAdapter = require('../../apps/web/js/web-state-adapter.js');
globalThis.MisakaWebSession = require('../../apps/web/js/web-practice-exam-p3.js');
globalThis.MisakaWebCloud = require('../../apps/web/js/web-cloud-sync-p6.js');

const Core = globalThis.MisakaCore;
const Adapter = globalThis.MisakaStateAdapter;
const WebSession = globalThis.MisakaWebSession;
const WebCloud = globalThis.MisakaWebCloud;
const CloudCodec = Core.load('state/CloudCodec');
const CloudQueueMod = Core.load('state/CloudQueue');

function makeBank() {
  return {
    id: 'bank_edit_1',
    name: '改答测试库',
    groupName: '默认分组',
    createdAt: 1000,
    questions: [
      {
        id: 'q_s1', number: '1', type: 'single', question: '单选题1',
        options: [{ key: 'A', text: '错项', analysis: '' }, { key: 'B', text: '对项', analysis: '' }],
        answer: ['B'], analysis: '选B'
      },
      {
        id: 'q_m1', number: '2', type: 'multiple', question: '多选题1',
        options: [{ key: 'A', text: '项A', analysis: '' }, { key: 'B', text: '项B', analysis: '' }, { key: 'C', text: '项C', analysis: '' }],
        answer: ['A', 'C'], analysis: '选AC'
      },
      {
        id: 'q_s2', number: '3', type: 'single', question: '已有错题1',
        options: [{ key: 'A', text: '对项', analysis: '' }, { key: 'B', text: '错项', analysis: '' }],
        answer: ['A'], analysis: '选A'
      }
    ]
  };
}

function makeState(bank) {
  return Adapter.ensureExtendedState({
    schemaVersion: 1,
    banks: [bank],
    activeBankId: bank.id,
    wrongBook: {},
    favorites: {},
    records: [],
    settings: {}
  });
}

function itemsOf(bank) {
  return bank.questions.map(q => ({ sessionKey: `${bank.id}#${q.id}`, bankId: bank.id, bankName: bank.name, question: q }));
}

// ---------- 1. 首次答错 -> 改对移出本次新增错题 + 取消修改恢复原成绩 ----------
{
  const bank = makeBank();
  const st = makeState(bank);
  const s = WebSession.createPracticeSession({ items: itemsOf(bank), title: bank.name, scopeValue: bank.id, instantMode: true, reciteMode: false });
  st.practiceSession = s;

  // 第 1 题答错 A -> 写入错题本
  const r1 = WebSession.submitInstantQuestion(st, s, 0, ['A'], { nowMs: 10000 });
  assert.equal(r1.entry.correct, false);
  assert.equal(st.wrongBook[bank.id].length, 1);
  assert.equal(st.wrongBook[bank.id][0].wrongCount, 1);

  // 开始修改并清空草稿（[] 代表正在修改且已清空），正式成绩暂不变
  const beg = WebSession.beginAnswerEdit(st, s, 0, 11000);
  assert.equal(beg.ok, true);
  assert.equal(WebSession.isEditingAnswer(s, 0), true);
  WebSession.updateAnswerEditDraft(s, 0, [], 11500);
  assert.deepEqual(s.submittedMap[s.keys[0]].practiceEdit.draft, []);
  assert.deepEqual(s.submittedMap[s.keys[0]].userAnswer, ['A'], '未重交前正式成绩保持不变');

  // 取消修改 -> 恢复原成绩
  WebSession.cancelAnswerEdit(s, 0, 12000);
  assert.equal(WebSession.isEditingAnswer(s, 0), false);
  assert.deepEqual(s.submittedMap[s.keys[0]].userAnswer, ['A']);

  // 再次修改并重交正确答案 B -> 新增错题被撤回移除，不残留僵尸错题
  assert.equal(WebSession.beginAnswerEdit(st, s, 0, 13000).ok, true);
  const r2 = WebSession.submitInstantQuestion(st, s, 0, ['B'], { nowMs: 14000 });
  assert.equal(r2.edited, true);
  assert.equal(r2.entry.correct, true);
  assert.equal(WebSession.isEditingAnswer(s, 0), false);
  assert.equal(st.wrongBook[bank.id].length, 0, '本次答错改对后应移出新增错题');
  assert.equal(WebSession.computeSessionAccuracy(s).percent, 100);
  console.log('[PASS] 1. 首次答错改对移出新增错题 + 取消修改还原');
}

// ---------- 2. 已有错题改对恢复掌握进度 + 多选切题与冷启动保留草稿 ----------
{
  const bank = makeBank();
  const st = makeState(bank);
  // q_s2 原本是“复习中”（streakCorrectCount=1），若答对一次会变“已掌握”
  st.wrongBook[bank.id] = [{
    id: 'q_s2', wrongCount: 2, rightCount: 1, reviewRightCount: 1, streakCorrectCount: 1,
    reviewLevel: 1, lastAnswer: ['B'], source: 'web', timestamp: 5000, status: '复习中',
    lastWrongAt: new Date(4000).toISOString(), lastCorrectAt: new Date(5000).toISOString(),
    lastReviewedAt: new Date(5000).toISOString(), nextReviewAt: new Date(9000).toISOString()
  }];

  const s = WebSession.createPracticeSession({ items: itemsOf(bank), title: bank.name, scopeValue: bank.id, instantMode: true, reciteMode: false });
  st.practiceSession = s;

  // 先误答错 B（重置为未掌握、wrongCount 2->3），再改答正确 A -> 按原 before 重放为“已掌握”且 wrongCount 仍为 2！
  WebSession.submitInstantQuestion(st, s, 2, ['B'], { nowMs: 20000 });
  assert.equal(st.wrongBook[bank.id][0].status, '未掌握');
  assert.equal(st.wrongBook[bank.id][0].wrongCount, 3);

  assert.equal(WebSession.beginAnswerEdit(st, s, 2, 21000).ok, true);
  WebSession.submitInstantQuestion(st, s, 2, ['A'], { nowMs: 22000 });
  assert.equal(st.wrongBook[bank.id][0].status, '已掌握', '按提交前原进度重放应晋级已掌握');
  assert.equal(st.wrongBook[bank.id][0].wrongCount, 2, 'wrongCount 应回滚为原值 2，不重复累计');
  assert.equal(st.wrongBook[bank.id][0].streakCorrectCount, 2);

  // 多选题进入改答并保存草稿，切题 + JSON 冷启动后草稿保留
  WebSession.submitInstantQuestion(st, s, 1, ['A'], { nowMs: 23000 });
  assert.equal(WebSession.beginAnswerEdit(st, s, 1, 24000).ok, true);
  WebSession.updateAnswerEditDraft(s, 1, ['A', 'C'], 25000);
  s.currentIndex = 0; // 切题
  const cold = JSON.parse(JSON.stringify(st));
  assert.equal(WebSession.isEditingAnswer(cold.practiceSession, 1), true);
  assert.deepEqual(cold.practiceSession.submittedMap[cold.practiceSession.keys[1]].practiceEdit.draft, ['A', 'C']);

  // 结算 StudyRecord 绝不写入 practiceEdit
  const settled = WebSession.finishPracticeSettle(cold);
  assert.equal(cold.records.length, 1);
  assert.ok(cold.records[0].details.every(d => !Object.prototype.hasOwnProperty.call(d, 'practiceEdit')));
  console.log('[PASS] 2. 原错题改对按提交前进度恢复掌握 + 多选草稿冷启动保留 + 结算不带 practiceEdit');
}

// ---------- 3. 旧版无快照、错题被外部修改、批量/背题拦截 ----------
{
  const bank = makeBank();
  const st = makeState(bank);
  const s = WebSession.createPracticeSession({ items: itemsOf(bank), title: bank.name, scopeValue: bank.id, instantMode: true, reciteMode: false });
  st.practiceSession = s;

  // 旧版无 practiceEdit
  s.submittedMap[s.keys[0]] = { questionId: 'q_s1', userAnswer: ['A'], correct: false, autoScored: true, revealed: false };
  const errLegacy = WebSession.getAnswerEditError(st, s, 0);
  assert.ok(errLegacy.includes('缺少判题记录'));

  // 正常提交后，错题本被外部手动改写 -> 拦截修改并给出明确原因
  WebSession.submitInstantQuestion(st, s, 1, ['A'], { nowMs: 30000 });
  st.wrongBook[bank.id].find(w => w.id === 'q_m1').status = '已掌握';
  const errChanged = WebSession.getAnswerEditError(st, s, 1);
  assert.ok(errChanged.includes('错题记录已更新'));

  // 批量与背题模式不可修改
  const batchS = WebSession.createPracticeSession({ items: itemsOf(bank), title: '批量', scopeValue: bank.id, instantMode: false, reciteMode: false });
  WebSession.submitBatchGroup(st, batchS, 0);
  assert.ok(WebSession.getAnswerEditError(st, batchS, 0).length > 0);
  const reciteS = WebSession.createPracticeSession({ items: itemsOf(bank), title: '背题', scopeValue: bank.id, instantMode: true, reciteMode: true });
  assert.ok(WebSession.getAnswerEditError(st, reciteS, 0).length > 0);
  console.log('[PASS] 3. 旧版快照缺失 / 错题被外部更新 / 批量与背题模式均正确拦截');
}

// ---------- 4. 离线改答同步到云端触发 answerReplaced 冲突保护 ----------
{
  const bank = makeBank();
  const st = makeState(bank);
  const s = WebSession.createPracticeSession({ items: itemsOf(bank), title: bank.name, scopeValue: bank.id, instantMode: true, reciteMode: false });
  st.practiceSession = s;
  WebSession.submitInstantQuestion(st, s, 0, ['A'], { nowMs: 40000 });

  const docBefore = WebCloud.webStateToCloudDoc(st);
  const docsBefore = CloudCodec.project(docBefore);

  // 本机离线改答：将 q_s1 由错改对（移出错题本）
  assert.equal(WebSession.beginAnswerEdit(st, s, 0, 41000).ok, true);
  WebSession.submitInstantQuestion(st, s, 0, ['B'], { nowMs: 42000 });
  const docAfter = WebCloud.webStateToCloudDoc(st);
  const docsAfter = CloudCodec.project(docAfter);

  const pending = CloudCodec.track(docsBefore, docsAfter, []);
  const wrongPending = pending.find(p => p.key.startsWith('wrong:'));
  assert.ok(wrongPending, '改答移除错题后应追踪到 wrong:* 变更');
  assert.equal(wrongPending.answerReplaced, true, 'CloudCodec.track 应自动标记 answerReplaced=true 以触发冲突页保护');
  console.log('[PASS] 4. 离线改答透传 practiceEdit 并触发云同步 answerReplaced 冲突保护');
}

console.log('\n=== Phase 8 全部自动化回归通过 ===');
