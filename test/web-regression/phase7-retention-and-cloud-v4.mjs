// Phase 7 回归（对应鸿蒙 0.9.56）：58 模块核心、最近 5 场练习自动暂存、有效提交资格、删库定向清理、云同步 V4 独立清理批次与答题现场保护
// 运行：node test/web-regression/phase7-retention-and-cloud-v4.mjs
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
const PracticeRetention = Core.load('state/PracticeRetention');
const CloudCodec = Core.load('state/CloudCodec');
const CloudQueueMod = Core.load('state/CloudQueue');

function makeBank(id, name, count = 6) {
  const questions = [];
  for (let i = 1; i <= count; i++) {
    questions.push({
      id: `${id}_q${i}`,
      number: String(i),
      type: 'single',
      question: `${name} 第 ${i} 题`,
      options: [
        { key: 'A', text: '选项A', analysis: '' },
        { key: 'B', text: '选项B', analysis: '' }
      ],
      answer: ['A'],
      analysis: '解析'
    });
  }
  return { id, name, groupName: '默认分组', createdAt: 1000, questions };
}

function bankItems(bank) {
  return bank.questions.map(q => ({
    sessionKey: `${bank.id}#${q.id}`,
    bankId: bank.id,
    bankName: bank.name,
    question: q
  }));
}

function makeState(banks) {
  const st = {
    schemaVersion: 1,
    banks,
    activeBankId: banks[0].id,
    wrongBook: {},
    favorites: {},
    records: [],
    settings: {}
  };
  return Adapter.ensureExtendedState(st);
}

// ---------- 1. 核心 58 模块 & 常量一致性 ----------
assert.equal(Core.moduleIds.length, 58, 'harmony-core.js 应包含全部 58 个纯 TS 模块');
for (const modName of ['state/PracticeRetention', 'state/LatexDisplayFormatter', 'state/StorageUsage', 'state/Diagnostics']) {
  assert.ok(Core.moduleIds.includes(modName), `应包含新增模块 ${modName}`);
}
assert.equal(WebSession.MAX_SAVED_PRACTICES, 5);
assert.equal(PracticeRetention.MAX_SAVED_PRACTICES, 5);
console.log('[PASS] 1. 58 个纯 TS 模块与 MAX_SAVED_PRACTICES=5 对齐');

// ---------- 2. 有效提交资格 + 5 场上限排序淘汰 + 不生成 StudyRecord ----------
{
  const b1 = makeBank('b1', '药理库', 5);
  const b2 = makeBank('b2', '病理库', 5);
  const st = makeState([b1, b2]);
  WebSession.resetObservedActiveAt();

  // 空会话（仅草稿未提交）切新会话后不得进入暂存
  const emptySess = WebSession.createPracticeSession({ items: bankItems(b1), title: '空草稿会话', scopeValue: b1.id });
  WebSession.setDraftAnswer(emptySess, 0, ['A']);
  WebSession.stashCurrentAndReplace(st, emptySess, 10000);
  const s1 = WebSession.createPracticeSession({ items: bankItems(b1), title: '有效场1', scopeValue: b1.id });
  WebSession.stashCurrentAndReplace(st, s1, 11000);
  assert.equal(st.savedPractices.length, 0, '仅草稿未提交的旧练习不得占用暂存名额');

  // 连续构造 7 场有效已提交练习（场1~场7），最终当前为场7，暂存保留场6~场2（共5场），场1淘汰且不写记录
  const sessions = [s1];
  WebSession.submitInstantQuestion(st, s1, 0, ['A'], { reveal: false });
  for (let i = 2; i <= 7; i++) {
    const bank = i % 2 === 0 ? b2 : b1;
    const next = WebSession.createPracticeSession({ items: bankItems(bank), title: `有效场${i}`, scopeValue: bank.id });
    WebSession.stashCurrentAndReplace(st, next, 10000 + i * 1000);
    WebSession.submitInstantQuestion(st, next, 0, ['A'], { reveal: false });
    sessions.push(next);
  }
  assert.equal(st.practiceSession.title, '有效场7');
  assert.equal(st.savedPractices.length, 5, '暂存列表严格最多 5 场');
  assert.deepEqual(
    st.savedPractices.map(s => s.title),
    ['有效场6', '有效场5', '有效场4', '有效场3', '有效场2'],
    '暂存列表按 lastActiveAt 降序保留最新 5 场'
  );
  assert.equal(st.records.length, 0, '自动暂存与自动淘汰绝不能生成 StudyRecord');
  assert.equal(st.completedPracticeIds.length, 0, '自动淘汰绝不能记入 completedPracticeIds');

  // 按 sessionId 恢复场3，场7 自动转入暂存首位
  const resumed = WebSession.resumeSavedPracticeChecked(st, sessions[2].sessionId, 30000);
  assert.equal(resumed.ok, true);
  assert.equal(st.practiceSession.title, '有效场3');
  assert.equal(st.practiceSession.isCurrent, true);
  assert.equal(st.savedPractices[0].title, '有效场7');
  assert.equal(st.savedPractices[0].isCurrent, false);

  // 删库 b2 仅清理引用 b2 的暂存，保留 b1 的当前与暂存会话
  Adapter.cascadeDeleteBanks(st, ['b2']);
  assert.equal(st.practiceSession.title, '有效场3', '当前练习引用 b1 应保留');
  assert.ok(st.savedPractices.every(s => Object.values(s.banks).every(bid => bid === 'b1')), '引用已删库 b2 的暂存应被定向清除');
  assert.ok(st.savedPractices.some(s => s.title === '有效场7'), '未受影响的 b1 暂存应保留');

  // 恢复已删题库的损坏快照应返回明确错误并移除
  st.savedPractices.push({
    version: 1, sessionId: 'broken_sess', revision: 'r1', title: '损坏场', currentIndex: 0,
    keys: ['b2#b2_q1'], banks: { 'b2#b2_q1': 'b2' }, questions: [b2.questions[0]],
    submittedMap: { 'b2#b2_q1': { userAnswer: ['A'] } }, draftAnswers: {}
  });
  const badRes = WebSession.resumeSavedPracticeChecked(st, 'broken_sess', 31000);
  assert.equal(badRes.ok, false);
  assert.ok(badRes.error.includes('题库已删除') || badRes.error.includes('损坏'));
  assert.ok(!st.savedPractices.some(s => s.sessionId === 'broken_sess'));
  console.log('[PASS] 2. 有效提交暂存资格 + 5 场排序淘汰 + 零结算副作用 + 删库定向清理与损坏提示');
}

// ---------- 3. 云同步 V4 全账号 1 当前 + 5 暂存、独立清理批次、409 重算与答题现场保护 ----------
class MockV4Server {
  constructor() {
    this.head = 0;
    this.log = [];
    this.docs = new Map();
    this.receipts = new Map();
  }
  push(batch) {
    if (this.receipts.has(batch.ID)) return this.receipts.get(batch.ID);
    if (batch.Base !== this.head) return -1;
    for (const c of batch.Changes) {
      this.head += 1;
      if (c.Value === null) this.docs.delete(c.Key);
      else this.docs.set(c.Key, JSON.parse(JSON.stringify(c.Value)));
      this.log.push({ version: this.head, key: c.Key, value: c.Value === null ? null : JSON.parse(JSON.stringify(c.Value)) });
    }
    this.receipts.set(batch.ID, this.head);
    return this.head;
  }
  pull(cursor) {
    const page = new CloudCodec.Page();
    page.Head = this.head;
    page.Next = this.head;
    page.HasMore = false;
    const latest = new Map();
    for (const item of this.log) {
      if (item.version > cursor) latest.set(item.key, item.value);
    }
    for (const [k, v] of latest.entries()) {
      page.Changes.push(new CloudCodec.Change(k, v === null ? null : JSON.parse(JSON.stringify(v))));
    }
    return page;
  }
}

{
  const srv = new MockV4Server();
  const b1 = makeBank('b_cloud', '云端题库', 6);
  const webState = makeState([b1]);
  let harmonyDoc = WebCloud.webStateToCloudDoc(webState);

  const webJournal = new CloudCodec.Journal();
  webJournal.userId = 'u1'; webJournal.device = 'web_dev';
  const harmonyJournal = new CloudCodec.Journal();
  harmonyJournal.userId = 'u1'; harmonyJournal.device = 'hmos_dev';

  let webProtected = false;
  const webQueue = new CloudQueueMod.CloudQueue(WebCloud.webStateToCloudDoc(webState), webJournal, {
    save(data, j, apply) { if (apply) WebCloud.applyCloudDocToWebState(webState, data); return true; },
    flush() { return true; },
    push: async (b) => srv.push(b),
    pull: async (c) => srv.pull(c),
    protectActive: () => webProtected
  }, true);
  const harmonyQueue = new CloudQueueMod.CloudQueue(harmonyDoc, harmonyJournal, {
    save(data, j, apply) { if (apply) harmonyDoc = JSON.parse(JSON.stringify(data)); return true; },
    flush() { return true; },
    push: async (b) => srv.push(b),
    pull: async (c) => srv.pull(c)
  }, false);

  // 初始化题库到云端
  webQueue.capture(WebCloud.webStateToCloudDoc(webState));
  await webQueue.run();
  await harmonyQueue.run();

  // Web 端制造 7 场会话：通过 stageEvictCandidates 与连续新建验证最终云端只保留 1 当前 + 5 暂存
  for (let i = 1; i <= 7; i++) {
    const s = WebSession.createPracticeSession({ items: bankItems(b1), title: `云端场${i}`, scopeValue: b1.id });
    WebSession.stashCurrentAndReplace(webState, s, 50000 + i * 1000);
    WebSession.submitInstantQuestion(webState, s, 0, ['A'], { reveal: false });
    webQueue.capture(WebCloud.webStateToCloudDoc(webState));
    await webQueue.run();
  }
  await harmonyQueue.run();

  const serverSessions = [...srv.docs.keys()].filter(k => k.startsWith('session:'));
  assert.equal(serverSessions.length, 6, `全账号云端应通过独立清理批次保持 1 当前 + 5 暂存 = 6 场，实际 ${serverSessions.length}`);
  assert.equal(harmonyDoc.practiceSession.title, '云端场7');
  assert.equal(harmonyDoc.savedPractices.length, 5);

  // 验证 Web 练习页前台保护（protectActive = true）：鸿蒙切新当前练习并上传，Web 拉取时不强制跳走，暂存至 deferredPracticeSession
  webProtected = true;
  const localLiveIdBefore = webState.practiceSession.sessionId;
  const hNew = WebSession.createPracticeSession({ items: bankItems(b1), title: '鸿蒙新开当前场', scopeValue: b1.id });
  hNew.lastActiveAt = 90000;
  hNew.submittedMap[hNew.keys[0]] = { questionId: b1.questions[0].id, userAnswer: ['A'], correct: true, autoScored: true };
  const hNewDoc = WebCloud.webSessionToCloudDoc(hNew);
  harmonyDoc = JSON.parse(JSON.stringify(harmonyDoc));
  harmonyDoc.savedPractices.unshift({ ...harmonyDoc.practiceSession, isCurrent: false });
  harmonyDoc.savedPractices = harmonyDoc.savedPractices.slice(0, 5);
  harmonyDoc.practiceSession = hNewDoc;
  harmonyQueue.capture(harmonyDoc);
  await harmonyQueue.run();

  await webQueue.run();
  assert.ok(webState.practiceSession, '答题页前台受保护时本机当前练习不得消失');
  assert.equal(webState.practiceSession.title, '云端场7', '受保护现场仍停留在原题页面');
  assert.ok(webState.deferredPracticeSession, '远端新当前练习应暂缓到 deferredPracticeSession');
  assert.equal(webState.deferredPracticeSession.title, '鸿蒙新开当前场');
  assert.ok(webQueue.journal.parked.length > 0, '未修改的受保护副本应记入 journal.parked');
  assert.notEqual(webState.practiceSession.sessionId, localLiveIdBefore, '受保护现场应持有独立 parked 副本编号');
  console.log('[PASS] 3. 云同步 V4 全账号 1+5 独立清理批次与 Web 练习页前台现场保护');
}

console.log('\n=== Phase 7 全部自动化回归通过 ===');
