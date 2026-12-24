// 运行：node test/web-regression/phase3-session-and-split.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../..');

require(path.join(repoRoot, 'apps/web/js/harmony-core.js'));
require(path.join(repoRoot, 'apps/web/js/web-storage.js'));
require(path.join(repoRoot, 'apps/web/js/web-state-adapter.js'));
const WebSession = require(path.join(repoRoot, 'apps/web/js/web-practice-exam-p3.js'));
const Adapter = globalThis.MisakaStateAdapter;
const QSL = WebSession.QuestionSplitLayout;

function makeSampleBank(count = 20) {
  const questions = [];
  for (let i = 0; i < count; i++) {
    const isMulti = i % 3 === 1;
    const isJudge = i % 5 === 4;
    if (isJudge) {
      questions.push({
        id: `q_${i + 1}`,
        number: String(i + 1),
        type: 'judge',
        question: `判断题 ${i + 1}：下列描述是否正确？`,
        options: [
          { key: 'A', text: '错误', analysis: `题${i + 1}-错误项解析` },
          { key: 'B', text: '正确', analysis: `题${i + 1}-正确项解析` }
        ],
        answer: ['B'],
        analysis: `题${i + 1}总解析`,
        category: '判断'
      });
    } else if (isMulti) {
      questions.push({
        id: `q_${i + 1}`,
        number: String(i + 1),
        type: 'multiple',
        question: `多选题 ${i + 1}：选择所有正确项`,
        options: [
          { key: 'A', text: `选项A-${i + 1}`, analysis: `理由A-${i + 1}` },
          { key: 'B', text: `选项B-${i + 1}`, analysis: `理由B-${i + 1}` },
          { key: 'C', text: `选项C-${i + 1}`, analysis: `理由C-${i + 1}` },
          { key: 'D', text: `选项D-${i + 1}`, analysis: `理由D-${i + 1}` }
        ],
        answer: ['D', 'A', 'B'],
        analysis: `多选题${i + 1}总解析`,
        category: '多选'
      });
    } else {
      questions.push({
        id: `q_${i + 1}`,
        number: String(i + 1),
        type: 'single',
        question: `单选题 ${i + 1}：选择唯一正确项`,
        options: [
          { key: 'A', text: `单选A-${i + 1}`, analysis: `单选理由A-${i + 1}` },
          { key: 'B', text: `单选B-${i + 1}`, analysis: `单选理由B-${i + 1}` },
          { key: 'C', text: `单选C-${i + 1}`, analysis: `单选理由C-${i + 1}` },
          { key: 'D', text: `单选D-${i + 1}`, analysis: `单选理由D-${i + 1}` }
        ],
        answer: ['C'],
        analysis: `单选题${i + 1}总解析`,
        category: '单选'
      });
    }
  }
  return { id: 'bank_p3', name: '阶段三测试题库', groupName: '默认', questions };
}

function makeFreshState(bank) {
  const st = {
    banks: [bank],
    activeBankId: bank.id,
    wrongBook: {},
    favorites: {},
    records: [],
    settings: {}
  };
  Adapter.ensureExtendedState(st);
  return st;
}

function bankToSessionItems(bank) {
  return bank.questions.map(q => ({
    sessionKey: `${bank.id}#${q.id}`,
    bankId: bank.id,
    bankName: bank.name,
    question: q
  }));
}

// =========================================================================
// 1. 选项乱序 30 组随机种子测试（单选 + 多选 + 升序字母 + 逐项解析跟随）
// =========================================================================
{
  const bank = makeSampleBank(6);
  const singleQ = bank.questions[0]; // answer ['C']
  const multiQ = bank.questions[1];  // answer ['D','A','B']
  let sawShuffledOrder = false;

  for (let s = 1; s <= 30; s++) {
    const seed = s * 987654321 % 0xFFFFFFFFFFFF;

    // 单选验证
    const dispSingle = WebSession.getDisplayOptions(singleQ, true, seed, `bank_p3#${singleQ.id}`);
    assert.equal(dispSingle.length, 4);
    assert.deepEqual(dispSingle.map(o => o.displayKey), ['A', 'B', 'C', 'D'], '展示字母必须固定 A/B/C/D');
    if (dispSingle.map(o => o.originalKey).join('') !== 'ABCD') sawShuffledOrder = true;

    const origToDispS = new Map(dispSingle.map(o => [o.originalKey, o.displayKey]));
    for (const opt of dispSingle) {
      const origOpt = singleQ.options.find(x => x.key === opt.originalKey);
      assert.equal(opt.text, origOpt.text, '选项文本应随 originalKey 绑定');
      assert.equal(opt.analysis, origOpt.analysis, '逐项解析 Option.analysis 应随打乱选项绑定');
    }
    const mappedAnsS = WebSession.mapAnswersForDisplay(singleQ, singleQ.answer, dispSingle);
    assert.deepEqual(mappedAnsS, [origToDispS.get('C')], '单选正确答案展示字母必须与高亮项一致');
    const wrongUserS = WebSession.mapAnswersForDisplay(singleQ, ['A'], dispSingle);
    assert.deepEqual(wrongUserS, [origToDispS.get('A')], '单选用户错选字母必须与展示项一致');

    // 多选验证（含升序排列）
    const dispMulti = WebSession.getDisplayOptions(multiQ, true, seed, `bank_p3#${multiQ.id}`);
    assert.deepEqual(dispMulti.map(o => o.displayKey), ['A', 'B', 'C', 'D']);
    const origToDispM = new Map(dispMulti.map(o => [o.originalKey, o.displayKey]));
    const expectedSorted = ['D', 'A', 'B'].map(k => origToDispM.get(k)).sort();
    const mappedAnsM = WebSession.mapAnswersForDisplay(multiQ, multiQ.answer, dispMulti);
    assert.deepEqual(mappedAnsM, expectedSorted, '多选展示答案必须映射并按字母升序排列');
    for (const opt of dispMulti) {
      const origOpt = multiQ.options.find(x => x.key === opt.originalKey);
      assert.equal(opt.analysis, origOpt.analysis, '多选逐项解析必须跟随打乱顺序');
    }
    // 背题模式展示答案与普通答案映射共用同一函数
    const reciteMapped = WebSession.mapAnswersForDisplay(multiQ, multiQ.answer, dispMulti);
    assert.deepEqual(reciteMapped, expectedSorted, '背题答案映射一致性');
  }
  assert.ok(sawShuffledOrder, '30 组随机种子中应至少产生过非原序打乱');
  console.log('[PASS] 1. 选项乱序 30 组随机种子 + 升序展示 + 逐项解析映射');
}

// =========================================================================
// 2. 即时练习翻回恢复 + 查看解析取消待跳题且不重复计入错题
// =========================================================================
{
  const bank = makeSampleBank(6);
  const st = makeFreshState(bank);
  WebSession.updatePracticePrefs(st, { instantMode: true, autoNextOnCorrect: true });

  const session = WebSession.createPracticeSession({
    items: bankToSessionItems(bank),
    title: bank.name,
    scopeType: 'BANK',
    scopeValue: bank.id,
    prefs: st.settings.practicePrefs
  });
  st.practiceSession = session;

  // 第 1 题答对，触发待跳题标记
  const res0 = WebSession.submitInstantQuestion(st, session, 0, ['C'], { reveal: false });
  assert.equal(res0.entry.correct, true);
  assert.equal(res0.shouldScheduleAutoNext, true);
  let autoFired = false;
  WebSession.scheduleAutoNext(500, () => { autoFired = true; });
  assert.equal(WebSession.isPendingAutoNext(), true);

  // 切换到第 2 题并调用看答案：先取消待跳题，且不写入错题本
  WebSession.cancelAutoNext();
  assert.equal(WebSession.isPendingAutoNext(), false);
  const wrongBefore = (st.wrongBook[bank.id] || []).length;
  const rev1 = WebSession.submitInstantQuestion(st, session, 1, [], { reveal: true });
  assert.equal(rev1.entry.revealed, true);
  assert.equal(rev1.entry.autoScored, false);
  assert.equal((st.wrongBook[bank.id] || []).length, wrongBefore, '查看解析绝不应计入错题本');

  // 翻回第 1 题：已选答案与判题状态完整恢复
  session.currentIndex = 0;
  const restoredKey = session.keys[0];
  assert.deepEqual(session.submittedMap[restoredKey].userAnswer, ['C']);
  assert.equal(session.submittedMap[restoredKey].correct, true);
  assert.equal(autoFired, false, '取消后的待跳题定时器绝不应触发');
  console.log('[PASS] 2. 即时练习翻回状态恢复 + 查看解析取消待跳题与零错题副作用');
}

// =========================================================================
// 3. 批量模式整组提交 + 背题模式零错题副作用 + 斩题过滤练习但考试全量
// =========================================================================
{
  // 3A. 批量模式
  const bank = makeSampleBank(10);
  const st = makeFreshState(bank);
  WebSession.updatePracticePrefs(st, { instantMode: false, batchSize: 5 });
  const batchSession = WebSession.createPracticeSession({
    items: bankToSessionItems(bank),
    title: bank.name,
    scopeType: 'BANK',
    scopeValue: bank.id,
    prefs: st.settings.practicePrefs
  });
  st.practiceSession = batchSession;
  assert.equal(WebSession.isBatchGroupSubmitted(batchSession, 0), false);
  WebSession.setDraftAnswer(batchSession, 0, ['C']);       // 对
  WebSession.setDraftAnswer(batchSession, 1, ['A', 'B', 'D']); // 对
  WebSession.setDraftAnswer(batchSession, 2, ['A']);       // 错（答案是 B? wait i=2 is single answer C）
  WebSession.setDraftAnswer(batchSession, 3, ['C']);       // 对
  WebSession.setDraftAnswer(batchSession, 4, ['A']);       // 错（判断题，正确项为 B）

  const groupResults = WebSession.submitBatchGroup(st, batchSession, 0);
  assert.equal(groupResults.length, 5, '批量模式应一次性判分本组全部 5 题');
  assert.equal(WebSession.isBatchGroupSubmitted(batchSession, 0), true, '提交后本组进入复盘态');
  assert.equal(WebSession.isBatchGroupSubmitted(batchSession, 5), false, '第二组未提交');
  const accBatch = WebSession.computeSessionAccuracy(batchSession);
  assert.equal(accBatch.correctCount, 3);
  assert.equal(accBatch.autoScoredCount, 5);
  assert.equal(accBatch.label, '60%');

  // 3B. 背题模式零错题副作用
  const stRecite = makeFreshState(bank);
  WebSession.updatePracticePrefs(stRecite, { reciteMode: true });
  const reciteSession = WebSession.createPracticeSession({
    items: bankToSessionItems(bank),
    title: bank.name,
    scopeType: 'BANK',
    scopeValue: bank.id,
    prefs: stRecite.settings.practicePrefs
  });
  stRecite.practiceSession = reciteSession;
  WebSession.submitInstantQuestion(stRecite, reciteSession, 0, ['A'], { reveal: false }); // 即使传入错答，背题模式也绝不写错题
  assert.equal((stRecite.wrongBook[bank.id] || []).length, 0, '背题模式绝不产生错题记录');

  // 3C. 斩题：练习池排除，考试池始终全量
  const stSlash = makeFreshState(bank);
  WebSession.updatePracticePrefs(stSlash, { slashEnabled: true });
  const slashSession = WebSession.createPracticeSession({
    items: bankToSessionItems(bank),
    title: bank.name,
    scopeType: 'BANK',
    scopeValue: bank.id,
    prefs: stSlash.settings.practicePrefs
  });
  stSlash.practiceSession = slashSession;
  const slashRes = WebSession.slashCurrentQuestion(stSlash, slashSession, 0);
  assert.equal(slashRes.slashed, true);
  assert.equal(slashSession.questions.length, 9, '斩题后当前队列应移除该题');
  assert.equal(WebSession.isSlashed(stSlash, bank.id, 'q_1'), true);

  const practicePool = WebSession.filterPracticeItemsForSlashed(stSlash, bankToSessionItems(bank));
  assert.equal(practicePool.length, 9, '练习抽题池必须过滤已斩题');
  assert.ok(!practicePool.some(item => item.question.id === 'q_1'));

  const examPool = WebSession.filterExamQuestions(bank, 'all', 'sequence', 50);
  assert.equal(examPool.length, 10, '考试抽题池必须保留全量题目，绝不过滤已斩题');
  assert.ok(examPool.some(q => q.id === 'q_1'));
  console.log('[PASS] 3. 批量整组提交 + 背题零错题 + 斩题练习排除/考试全量');
}

// =========================================================================
// 4. 退出保留现场 + 冷启动恢复 + 2/3 -> 66% 正确率重算 + 结束仅结算已答题 + 暂存切换
// =========================================================================
{
  const bank = makeSampleBank(20);
  const st = makeFreshState(bank);
  const s1 = WebSession.createPracticeSession({
    items: bankToSessionItems(bank),
    title: bank.name,
    scopeType: 'BANK',
    scopeValue: bank.id,
    prefs: WebSession.ensurePrefs(st)
  });
  st.practiceSession = s1;

  // 答对 2 道，答错 1 道，停在第 5 题（currentIndex = 4）
  WebSession.submitInstantQuestion(st, s1, 0, ['C'], { reveal: false }); // 对
  WebSession.submitInstantQuestion(st, s1, 1, ['D', 'A', 'B'], { reveal: false }); // 对
  WebSession.submitInstantQuestion(st, s1, 2, ['A'], { reveal: false }); // 错
  s1.currentIndex = 4;
  WebSession.setDraftAnswer(s1, 4, ['B']);
  const revBeforeExit = s1.revision;
  WebSession.exitPracticeKeepSession(st);
  assert.ok(st.practiceSession, '退出练习必须保留 state.practiceSession');
  assert.notEqual(st.practiceSession.revision, revBeforeExit);
  assert.equal(st.records.length, 0, '退出练习绝不生成结算记录');

  // 模拟冷启动 JSON 序列化恢复
  const coldState = JSON.parse(JSON.stringify(st));
  Adapter.ensureExtendedState(coldState);
  assert.equal(coldState.practiceSession.currentIndex, 4, '冷启动后应恢复在第 5 题（index=4）');
  const accCold = WebSession.computeSessionAccuracy(coldState.practiceSession);
  assert.equal(accCold.correctCount, 2);
  assert.equal(accCold.autoScoredCount, 3);
  assert.equal(accCold.percent, 66, '2/3 必须按整数向下取整算作 66%');
  assert.equal(accCold.label, '66%');

  // 暂存当前会话并开启新会话，在新会话提交 1 题后再切回原会话（对齐鸿蒙 0.9.56 有效提交暂存资格）
  const s2 = WebSession.createPracticeSession({
    items: bankToSessionItems(bank).slice(0, 6),
    title: '新练习会话',
    scopeType: 'BANK',
    scopeValue: bank.id,
    prefs: WebSession.ensurePrefs(coldState)
  });
  WebSession.stashCurrentAndReplace(coldState, s2);
  assert.equal(coldState.practiceSession.sessionId, s2.sessionId);
  assert.equal(coldState.savedPractices.length, 1);
  assert.equal(coldState.savedPractices[0].sessionId, s1.sessionId);
  WebSession.submitInstantQuestion(coldState, s2, 0, ['C'], { reveal: false });

  const switched = WebSession.switchSavedPractice(coldState, s1.sessionId);
  assert.equal(switched.sessionId, s1.sessionId);
  assert.equal(coldState.practiceSession.currentIndex, 4);
  assert.equal(coldState.savedPractices.length, 1);
  assert.equal(coldState.savedPractices[0].sessionId, s2.sessionId);

  // 点击结束练习：仅结算已判分的 3 道题，不结算未提交的 17 道题，并清空 practiceSession
  const settled = WebSession.finishPracticeSettle(coldState);
  assert.equal(coldState.practiceSession, null, '结束后 practiceSession 必须清空');
  assert.ok(coldState.completedPracticeIds.includes(s1.sessionId), 'sessionId 必须记入 completedPracticeIds');
  assert.equal(settled.answered, 3);
  assert.equal(settled.correct, 2);
  assert.equal(settled.wrong, 1);
  assert.equal(settled.accuracy, 66);
  assert.equal(coldState.records.length, 1);
  assert.equal(coldState.records[0].details.length, 3, 'StudyRecord 仅包含已判分的 3 道题');

  // 暂存上限 5 场断言（对齐鸿蒙 0.9.56 MAX_SAVED_PRACTICES = 5）
  for (let k = 0; k < 12; k++) {
    const tmp = WebSession.createPracticeSession({
      items: bankToSessionItems(bank).slice(0, 2),
      title: `场次${k}`,
      scopeType: 'BANK',
      scopeValue: bank.id
    });
    WebSession.submitInstantQuestion(coldState, tmp, 0, ['C'], { reveal: false });
    WebSession.stashCurrentAndReplace(coldState, tmp);
  }
  assert.equal(coldState.savedPractices.length, 5, '暂存练习最多保留 5 场');
  console.log('[PASS] 4. 退出保留现场 + 冷启动恢复 + 66% 正确率 + 结束结算 + 多场暂存切换');
}

// =========================================================================
// 5. QuestionSplitLayout 宽度钳制、收起吸附(<80->0)、列数(300->6)、滚动补偿
// =========================================================================
{
  assert.equal(QSL.SHEET_MIN_WIDTH, 160);
  assert.equal(QSL.SHEET_DEFAULT_WIDTH, 300);
  assert.equal(QSL.dragSheetWidth(1000, 700), 500, '左栏最多占容器一半');
  assert.equal(QSL.dragSheetWidth(600, 400), 248, '右侧至少保留 352 宽度');
  assert.equal(QSL.dragSheetWidth(1000, -50), 0, '负宽度钳制为 0');

  assert.equal(QSL.settleSheetWidth(1000, 79), 0, '小于 80 自动吸附收起为 0');
  assert.equal(QSL.settleSheetWidth(1000, 80), 160, '大于等于 80 钳制到最小宽度 160');
  assert.equal(QSL.settleSheetWidth(1000, 320), 320);

  assert.equal(QSL.restoreSheetWidth(1000, 0), 0, '保存比例 0 恢复收起');
  assert.equal(QSL.restoreSheetWidth(1000, -1), 300, '未设置比例恢复默认 300');
  assert.equal(QSL.restoreSheetWidth(1000, 0.35), 350);

  assert.equal(QSL.sheetColumnCount(300), 6, '300 宽度必须对应 6 列');
  assert.equal(QSL.sheetColumnCount(160), 3, '160 最小宽度对应 3 列');
  assert.equal(QSL.sheetColumnCount(400), 8, '400 宽度对应 8 列');

  // 6 列第 10 行（第 61 题）缩到 3 列时，行号变为 20，滚动偏移应精确补偿 +10*48 = +480
  const gridTop = 12;
  const startY = gridTop + 10 * 48; // 492
  const nextY = QSL.sheetScrollOffset(startY, gridTop, 6, 3);
  assert.equal(nextY, gridTop + 20 * 48, '6 列缩 3 列行锚点滚动补偿公式');
  const backY = QSL.sheetScrollOffset(nextY, gridTop, 3, 8);
  assert.equal(backY, gridTop + Math.floor(20 * 3 / 8) * 48, '3 列拉 8 列行锚点滚动补偿公式');
  console.log('[PASS] 5. QuestionSplitLayout 宽度钳制/吸附/列数/行锚点滚动补偿');
}

// =========================================================================
// 6. 快速编辑 parseQuickEditAnswer + 笔记切换 + CSS 零硬编码白底 + 版本 & 鸿蒙零改动
// =========================================================================
{
  const bank = makeSampleBank(5);
  const st = makeFreshState(bank);
  const session = WebSession.createPracticeSession({
    items: bankToSessionItems(bank),
    title: bank.name,
    scopeType: 'BANK',
    scopeValue: bank.id
  });
  st.practiceSession = session;

  // 第 5 题（index=4）是反向判断题：A=错误，B=正确；填入“错误”应解析为 ['A']
  const edited = WebSession.applyQuickEditToQuestion(st, session, 4, {
    type: 'judge',
    question: '快速编辑后的判断题干',
    answerRaw: '错误',
    analysis: '新总解析'
  });
  assert.deepEqual(edited.answer, ['A'], '快速编辑判断题应按实际选项将“错误”映射为 A');
  assert.equal(bank.questions[4].question, '快速编辑后的判断题干', '快速编辑必须同步回源题库');
  assert.deepEqual(bank.questions[4].answer, ['A']);

  // 待做笔记切换
  assert.equal(WebSession.hasPendingNote(st, bank.id, 'q_1'), false);
  assert.equal(WebSession.togglePendingNote(st, bank.id, 'q_1', 1000), true);
  assert.equal(WebSession.hasPendingNote(st, bank.id, 'q_1'), true);
  assert.equal(WebSession.togglePendingNote(st, bank.id, 'q_1', 2000), false);
  assert.equal(WebSession.hasPendingNote(st, bank.id, 'q_1'), false);

  // misaka-v2.css 不得硬编码 #fff / #ffffff
  const cssText = fs.readFileSync(path.join(repoRoot, 'apps/web/css/misaka-v2.css'), 'utf8');
  assert.ok(!/#fff(?:fff)?\b/i.test(cssText), 'misaka-v2.css 严禁硬编码 #fff 白底');
  assert.ok(cssText.includes('var(--card)') && cssText.includes('var(--ink)') && cssText.includes('var(--line)'));

  // 版本号一致性（index.html + app.js + CHANGELOG.md）
  const html = fs.readFileSync(path.join(repoRoot, 'apps/web/index.html'), 'utf8');
  const appJs = fs.readFileSync(path.join(repoRoot, 'apps/web/app.js'), 'utf8');
  const verMatch = appJs.match(/const APP_VERSION\s*=\s*'([^']+)'/);
  assert.ok(verMatch, 'app.js 必须定义 APP_VERSION');
  const verTag = (verMatch[1].match(/v\d+\.\d+\.\d+-web/) || [])[0];
  assert.ok(verTag, `APP_VERSION 应包含 vX.Y.Z-web 版本号，实际：${verMatch[1]}`);
  assert.ok(html.includes(`<title>Misaka Quiz - ${verTag}`), 'index.html title 应与 APP_VERSION 同步');
  assert.ok(html.includes(`id="home-version-label">${verTag}`), 'index.html home-version-label 应与 APP_VERSION 同步');
  assert.ok(html.includes('id="home-resume-banner-wrap"'));
  assert.ok(html.includes('id="exam-shuffle-options"'));
  assert.ok(html.includes('./css/misaka-v2.css'));
  assert.ok(html.includes('./js/web-practice-exam-p3.js'));

  // 鸿蒙目录零改动红线检查
  if (process.env.SKIP_HARMONY_GIT_CLEAN !== '1') {
    const harmonyDiff = execSync('git status --porcelain apps/harmony test/harmony-parser-regression', { cwd: repoRoot, encoding: 'utf8' }).trim();
    assert.equal(harmonyDiff, '', `严禁改动鸿蒙端目录，检测到改动：\n${harmonyDiff}`);
  }
  console.log('[PASS] 6. 快速编辑/笔记切换/CSS变量约束/版本同步/鸿蒙零改动');
}

console.log('ALL PHASE 3 TESTS PASSED!');
