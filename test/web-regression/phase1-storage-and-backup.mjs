// 阶段一自动化回归：Core 54模块 / IndexedDB 迁移与持久化 / Option.analysis / 判断题判分与历史修复 / 重命名与级联删库 / v3 ZIP 双向互通
// 运行：node test/web-regression/phase1-storage-and-backup.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const MisakaCore = require('../../apps/web/js/harmony-core.js');
const MisakaWebStorage = require('../../apps/web/js/web-storage.js');
const MisakaStateAdapter = require('../../apps/web/js/web-state-adapter.js');

const Models = MisakaCore.load('domain/Models');
const BackupCodec = MisakaCore.load('state/BackupCodec');

// ---------- 1. Core 58 模块与排除项校验 ----------
assert.equal(MisakaCore.moduleIds.length, 58, `应加载 58 个纯 TS 模块，实际 ${MisakaCore.moduleIds.length}`);
assert.equal(MisakaCore.moduleIds.includes('importer/HandbookImport'), false, '不得包含 HandbookImport');
assert.equal(MisakaCore.moduleIds.includes('importer/HandbookIndex'), false, '不得包含 HandbookIndex');
for (const id of MisakaCore.moduleIds) {
  const mod = MisakaCore.load(id);
  assert.equal(typeof mod, 'object', `模块 ${id} 应可加载`);
}

// ---------- 2. IndexedDB 存储迁移与读写模拟 ----------
{
  const idbStores = { kv: new Map(), assets: new Map() };
  const fakeStorage = new Map();
  fakeStorage.set('misaka_quiz_state_v28_4_c1', JSON.stringify({
    schemaVersion: 1,
    banks: [{ id: 'ls_b1', name: '旧 localStorage 题库', questions: [] }],
    activeBankId: 'ls_b1',
    wrongBook: {},
    favorites: {},
    records: [],
    settings: {}
  }));

  const makeReq = (exec) => {
    const req = { result: undefined, error: null, onsuccess: null, onerror: null, onupgradeneeded: null };
    queueMicrotask(() => {
      try {
        req.result = exec();
        if (req.onsuccess) req.onsuccess({ target: req });
      } catch (err) {
        req.error = err;
        if (req.onerror) req.onerror({ target: req });
      }
    });
    return req;
  };

  const fakeDb = {
    objectStoreNames: { contains: (name) => name === 'kv' || name === 'assets' },
    transaction: (storeName) => {
      const tx = { oncomplete: null, onerror: null, onabort: null, error: null };
      const finish = () => queueMicrotask(() => { if (tx.oncomplete) tx.oncomplete(); });
      return {
        objectStore: () => ({
          get: (k) => { const r = makeReq(() => idbStores[storeName].get(k)); finish(); return r; },
          put: (v, k) => {
            const key = storeName === 'assets' ? v.id : k;
            const r = makeReq(() => { idbStores[storeName].set(key, v); return key; });
            finish();
            return r;
          },
          delete: (k) => { const r = makeReq(() => idbStores[storeName].delete(k)); finish(); return r; },
          clear: () => { const r = makeReq(() => idbStores[storeName].clear()); finish(); return r; },
          getAll: () => { const r = makeReq(() => [...idbStores[storeName].values()]); finish(); return r; },
          index: () => ({
            get: (sha) => {
              const r = makeReq(() => [...idbStores.assets.values()].find(x => x.sha256 === sha));
              finish();
              return r;
            }
          })
        }),
        set oncomplete(fn) { tx.oncomplete = fn; },
        get oncomplete() { return tx.oncomplete; },
        set onerror(fn) { tx.onerror = fn; },
        get onerror() { return tx.onerror; },
        set onabort(fn) { tx.onabort = fn; },
        get onabort() { return tx.onabort; }
      };
    }
  };

  const prevLs = globalThis.localStorage;
  const prevIdb = globalThis.indexedDB;
  globalThis.localStorage = {
    getItem: (k) => fakeStorage.has(k) ? fakeStorage.get(k) : null,
    setItem: (k, v) => fakeStorage.set(k, String(v)),
    removeItem: (k) => fakeStorage.delete(k)
  };
  globalThis.indexedDB = {
    open: () => makeReq(() => fakeDb)
  };

  try {
    const targetState = JSON.parse(fakeStorage.get('misaka_quiz_state_v28_4_c1'));
    let booted = false;
    await MisakaWebStorage.boot(targetState, () => { booted = true; });
    assert.equal(booted, true);
    assert.equal(MisakaWebStorage.isReady(), true);
    assert.equal(fakeStorage.get('misaka_quiz_idb_migrated_v1'), '1', '首次升级应写入 IDB 迁移标记');
    assert.equal(idbStores.kv.get('main_state').banks[0].name, '旧 localStorage 题库', '旧 localStorage 应迁移进 IndexedDB');

    targetState.banks[0].name = 'IDB 新名';
    await MisakaWebStorage.scheduleSave(targetState, true);
    assert.equal(idbStores.kv.get('main_state').banks[0].name, 'IDB 新名', 'scheduleSave(immediate=true) 应落盘到 IndexedDB');

    const samplePng = new Uint8Array([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3, 4]);
    const putRes = await MisakaWebStorage.putAssetBytes(samplePng, 'image/png', 'demo.png');
    assert.match(putRes.sha256, /^[a-f0-9]{64}$/);
    const fetched = await MisakaWebStorage.getAssetBytesBySha256(putRes.sha256);
    assert.deepEqual(Array.from(fetched), Array.from(samplePng));
  } finally {
    globalThis.localStorage = prevLs;
    globalThis.indexedDB = prevIdb;
  }
}

// ---------- 3. Option.analysis 保留测试 ----------
{
  const rawOpts = [
    { key: 'A', text: '错误', analysis: 'A 选项解析：该说法违背交通法规。' },
    { key: 'B', text: '正确', analysis: 'B 选项解析：符合规定，正确。' }
  ];
  const strippedByLegacy = [{ key: 'A', text: '错误' }, { key: 'B', text: '正确' }];
  const preserved = MisakaStateAdapter.preserveOptionAnalysis(rawOpts, strippedByLegacy);
  assert.equal(preserved[0].analysis, 'A 选项解析：该说法违背交通法规。');
  assert.equal(preserved[1].analysis, 'B 选项解析：符合规定，正确。');

  const hq = MisakaStateAdapter.webQuestionToHarmony({
    id: 'q_opt',
    type: 'single',
    question: '测试逐项解析',
    options: preserved,
    answer: ['B']
  });
  const roundWeb = MisakaStateAdapter.harmonyQuestionToWeb(hq, 0);
  assert.equal(roundWeb.options[0].analysis, 'A 选项解析：该说法违背交通法规。');
  assert.equal(roundWeb.options[1].analysis, 'B 选项解析：符合规定，正确。');
}

// ---------- 4. 判断题反向选项判分与历史误判修复 ----------
{
  const reverseJudgeQ = {
    id: 'judge_rev_1',
    type: 'judge',
    question: '机动车驾驶人饮酒后可以短距离驾驶。',
    options: [
      { key: 'A', text: '错误', analysis: '酒驾违法' },
      { key: 'B', text: '正确', analysis: '' }
    ],
    answer: ['正确']
  };
  assert.equal(MisakaStateAdapter.evaluateWebQuestion(reverseJudgeQ, ['B']).correct, true, 'answer=["正确"] 选 B 应判对');
  assert.equal(MisakaStateAdapter.evaluateWebQuestion(reverseJudgeQ, ['A']).correct, false, 'answer=["正确"] 选 A 应判错');

  const reverseJudgeKeyQ = { ...reverseJudgeQ, answer: ['B'] };
  assert.equal(MisakaStateAdapter.evaluateWebQuestion(reverseJudgeKeyQ, ['正确']).correct, true, 'answer=["B"] 选 "正确" 应判对');
  assert.equal(MisakaStateAdapter.evaluateWebQuestion(reverseJudgeKeyQ, ['B']).correct, true, 'answer=["B"] 选 B 应判对');

  // 历史误判错题与记录自动修复
  const stateForRepair = {
    banks: [{
      id: 'jb1',
      name: '判断题库',
      groupName: '',
      questions: [{
        id: 'jq1',
        type: 'judge',
        question: '逆序判断题',
        options: [{ key: 'A', text: '错误' }, { key: 'B', text: '正确' }],
        answer: ['正确']
      }]
    }],
    activeBankId: 'jb1',
    wrongBook: {
      jb1: [
        {
          id: 'jq1',
          wrongCount: 1,
          rightCount: 0,
          lastAnswer: ['B'],
          source: 'web',
          timestamp: 1758000000000,
          lastWrongAt: '2025-09-16T00:00:00.000Z',
          status: '未掌握'
        },
        {
          id: 'jq1_keep',
          wrongCount: 2,
          rightCount: 0,
          lastAnswer: ['B'],
          source: 'web',
          timestamp: 1758000000000,
          lastWrongAt: '2025-09-16T00:00:00.000Z',
          status: '未掌握',
          nativeQuestion: {
            id: 'jq1_keep',
            type: 'judge',
            question: '错2次的题',
            options: [{ key: 'A', text: '错误' }, { key: 'B', text: '正确' }],
            answer: ['正确']
          }
        }
      ]
    },
    favorites: {},
    records: [{
      id: 'rec_old_judge',
      mode: '练习',
      bankId: 'jb1',
      bankName: '判断题库',
      total: 1,
      answered: 1,
      correct: 0,
      wrong: 1,
      accuracy: 0,
      score: null,
      date: '2025-09-16T00:00:00.000Z',
      details: [{
        questionId: 'jq1',
        type: 'judge',
        question: '逆序判断题',
        chosen: ['B'],
        userAnswer: ['B'],
        answer: ['正确'],
        correct: false,
        sourceBankId: 'jb1',
        sourceBankName: '判断题库',
        nativeQuestion: {
          id: 'jq1',
          type: 'judge',
          question: '逆序判断题',
          options: [{ key: 'A', text: '错误' }, { key: 'B', text: '正确' }],
          answer: ['正确']
        }
      }]
    }],
    settings: {}
  };

  const repaired = MisakaStateAdapter.runLegacyJudgeRepairOnce(stateForRepair);
  assert.equal(repaired, true, '历史误判应触发修复');
  assert.equal(stateForRepair.settings.judgeRepairedV0931, true);
  assert.equal(stateForRepair.wrongBook.jb1.length, 1, 'wrongCount 从 1 降为 0 的条目应自动移出错题本');
  assert.equal(stateForRepair.wrongBook.jb1[0].id, 'jq1_keep');
  assert.equal(stateForRepair.wrongBook.jb1[0].wrongCount, 1, 'wrongCount=2 应减为 1');
  assert.equal(stateForRepair.records[0].correct, 1, '学习记录 correct 应从 0 修为 1');
  assert.equal(stateForRepair.records[0].wrong, 0);
  assert.equal(stateForRepair.records[0].accuracy, 100);
  assert.equal(stateForRepair.records[0].details[0].correct, true);
  assert.equal(MisakaStateAdapter.runLegacyJudgeRepairOnce(stateForRepair), false, '修复标志已置位时不重复执行');
}

// ---------- 5. 同组重命名撞名与删库级联清理 ----------
{
  const stateOps = {
    banks: [
      { id: 'b1', name: '科目一', groupName: '驾考', questions: [{ id: 'q1', type: 'single', question: 'Q1', options: [{ key: 'A', text: '甲' }], answer: ['A'] }] },
      { id: 'b2', name: '科目四', groupName: '驾考', questions: [{ id: 'q2', type: 'single', question: 'Q2', options: [{ key: 'A', text: '乙' }], answer: ['A'] }] },
      { id: 'b3', name: '科目一', groupName: '医学', questions: [{ id: 'q3', type: 'single', question: 'Q3', options: [{ key: 'A', text: '丙' }], answer: ['A'] }] }
    ],
    activeBankId: 'b2',
    wrongBook: { b1: [{ id: 'q1', wrongCount: 1 }], b2: [{ id: 'q2', wrongCount: 1 }] },
    favorites: { b1: ['q1'], b2: ['q2'] },
    slashedQuestions: [{ bankId: 'b2', questionKey: 'q2', slashedAt: 100 }, { bankId: 'b1', questionKey: 'q1', slashedAt: 100 }],
    pendingNotes: [{ bankId: 'b2', questionId: 'q2', addedAt: 100 }, { bankId: 'b1', questionId: 'q1', addedAt: 200 }],
    records: [
      { id: 'r1', bankId: 'b2', bankName: '科目四', details: [{ questionId: 'q2', sourceBankId: 'b2', sourceBankName: '科目四' }] },
      { id: 'r2', bankId: '', bankName: '驾考分组', details: [{ questionId: 'q2', sourceBankId: 'b2', sourceBankName: '科目四' }, { questionId: 'q1', sourceBankId: 'b1', sourceBankName: '科目一' }] }
    ],
    practiceSequentialProgress: { 'b2': 1, 'BANK:b2': 1, 'BANK:b1': 2, 'GROUP:驾考': 1, 'GROUP:医学': 0 },
    practiceSession: { version: 1, scopeType: 'BANK', scopeValue: 'b2', banks: { 'b2#q2': 'b2' } },
    savedPractices: [{ version: 1, scopeType: 'BANK', scopeValue: 'b2', banks: { 'b2#q2': 'b2' } }, { version: 1, scopeType: 'BANK', scopeValue: 'b1', banks: { 'b1#q1': 'b1' } }],
    settings: {}
  };

  // 同组改名撞名：把 b2 改为与 b1 同名的“科目一”
  const renameRes = MisakaStateAdapter.renameBankSafely(stateOps, 'b2', '科目一', '驾考');
  assert.equal(renameRes.name, '科目一 2', '同组撞名应自动追加 " 2"');
  assert.equal(stateOps.banks[1].name, '科目一 2');
  assert.equal(stateOps.records[0].bankName, '科目一 2');
  assert.equal(stateOps.records[0].details[0].sourceBankName, '科目一 2');
  assert.equal(stateOps.records[1].details[0].sourceBankName, '科目一 2');

  // 跨组不撞名：把 b3 改名为“科目一 2”（在医学组中不存在）
  const crossRes = MisakaStateAdapter.renameBankSafely(stateOps, 'b3', '科目一 2', '医学');
  assert.equal(crossRes.name, '科目一 2', '跨组同名不应误追编号');

  // 级联删除 b2
  MisakaStateAdapter.cascadeDeleteBanks(stateOps, new Set(['b2']));
  assert.equal(stateOps.banks.some(b => b.id === 'b2'), false);
  assert.equal('b2' in stateOps.wrongBook, false);
  assert.equal('b2' in stateOps.favorites, false);
  assert.deepEqual(stateOps.slashedQuestions.map(s => s.bankId), ['b1']);
  assert.deepEqual(stateOps.pendingNotes.map(n => n.bankId), ['b1']);
  assert.equal(stateOps.records.some(r => r.id === 'r1'), false, 'b2 随库记录应删除');
  assert.equal(stateOps.records.some(r => r.id === 'r2'), true, '无 bankId 分组记录应保留');
  assert.equal('b2' in stateOps.practiceSequentialProgress, false);
  assert.equal('BANK:b2' in stateOps.practiceSequentialProgress, false);
  assert.equal(stateOps.practiceSequentialProgress['BANK:b1'], 2);
  assert.equal(stateOps.practiceSession, null, '引用被删题库的当前练习应清空');
  assert.equal(stateOps.savedPractices.length, 1, '引用被删题库的暂存练习应清除');
  assert.equal(stateOps.activeBankId, 'b1');
}

// ---------- 6. v3 ZIP 双向无损互通（Web <-> 鸿蒙原生 BackupCodec） ----------
{
  // 真实 1x1 PNG
  const pngBytes = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64'
  );
  const pngDataUrl = `data:image/png;base64,${pngBytes.toString('base64')}`;

  const webState = {
    banks: [{
      id: 'wb_1',
      name: '全量互通测试库',
      groupName: '临床医学',
      questions: [
        {
          id: 'wq_1',
          type: 'single',
          number: '1',
          question: `看图单选题\n![心电图](${pngDataUrl})`,
          options: [
            { key: 'A', text: '正常心律', analysis: 'Web 逐项解析 A' },
            { key: 'B', text: '房颤', analysis: 'Web 逐项解析 B' }
          ],
          answer: ['B'],
          analysis: '总解析文本',
          images: [{
            id: 'img_ecg',
            localPath: pngDataUrl,
            dataUrl: pngDataUrl,
            sourceName: '心电图.png',
            order: 1,
            sizeBytes: pngBytes.length
          }]
        },
        {
          id: 'wq_2',
          type: 'judge',
          number: '2',
          question: '反向选项判断题',
          options: [
            { key: 'A', text: '错误', analysis: '错的理由' },
            { key: 'B', text: '正确', analysis: '对的理由' }
          ],
          answer: ['B'],
          analysis: ''
        }
      ]
    }],
    activeBankId: 'wb_1',
    wrongBook: {
      wb_1: [{
        id: 'wq_1',
        wrongCount: 3,
        rightCount: 1,
        reviewRightCount: 1,
        streakCorrectCount: 1,
        lastWrongAt: '2026-06-01T10:00:00.000Z',
        lastCorrectAt: '',
        nextReviewAt: '2026-06-08T10:00:00.000Z',
        reviewLevel: 2,
        lastAnswer: ['A'],
        source: '练习',
        timestamp: 1780308000000,
        status: '复习中'
      }]
    },
    favorites: { wb_1: ['wq_2'] },
    pendingNotes: [{ bankId: 'wb_1', questionId: 'wq_2', addedAt: 1780309000000 }],
    slashedQuestions: [{ bankId: 'wb_1', questionKey: 'wq_1', slashedAt: 1780309500000 }],
    practiceSequentialProgress: { 'BANK:wb_1': 1, 'GROUP:临床医学': 1 },
    records: [{
      id: 'wrec_1',
      mode: '练习',
      bankId: 'wb_1',
      bankName: '全量互通测试库',
      total: 2,
      answered: 2,
      correct: 1,
      wrong: 1,
      accuracy: 50,
      date: '2026-06-01T10:05:00.000Z',
      duration: 45,
      details: [{
        questionId: 'wq_1',
        type: 'single',
        question: '看图单选题',
        userAnswer: ['A'],
        chosen: ['A'],
        answer: ['B'],
        correct: false,
        sourceBankId: 'wb_1',
        sourceBankName: '全量互通测试库'
      }]
    }],
    settings: { judgeRepairedV0931: true },
    crossPlatformMeta: { favoriteQuestions: { wb_1: { wq_2: { favoritedAt: 1780308500000 } } } }
  };

  // A. Web 导出真实 ZIP -> 鸿蒙原生 BackupCodec 解码验证
  const pkg = await MisakaStateAdapter.exportFullBackupZip(webState, false);
  assert.equal(pkg.zipBytes[0], 0x50);
  assert.equal(pkg.zipBytes[1], 0x4B);
  const unzippedMap = await MisakaWebStorage.readZipArchive(pkg.zipBytes);
  assert.equal(unzippedMap.has('backup.json'), true);
  assert.equal(unzippedMap.has('assets/img_ecg.png'), true, 'ZIP 应含 assets/img_ecg.png');
  assert.deepEqual(Array.from(unzippedMap.get('assets/img_ecg.png')), Array.from(pngBytes), 'ZIP 内 PNG 字节必须无损');

  const decodedJsonText = new TextDecoder('utf-8').decode(unzippedMap.get('backup.json'));
  const decodedJsonObj = JSON.parse(decodedJsonText);
  assert.equal(decodedJsonObj.kind, 'misaka_quiz_full_backup');
  assert.equal(decodedJsonObj.version, 3);
  assert.equal(decodedJsonObj.slashedQuestions.length, 1);
  assert.equal(decodedJsonObj.slashedQuestions[0].questionKey, 'wq_1');

  const harmonyAssets = new Map();
  for (const [k, v] of unzippedMap.entries()) {
    if (k.startsWith('assets/')) harmonyAssets.set(k, v);
  }
  const writtenAssets = [];
  const harmonyOutcome = BackupCodec.importBackupText(
    decodedJsonText,
    [],
    harmonyAssets,
    (name, bytes) => { writtenAssets.push({ name, bytes }); return `/harmony_assets/${name}`; },
    () => `hq_${writtenAssets.length + 1}`,
    1780400000000
  );
  assert.equal(harmonyOutcome.ok, true, `鸿蒙 BackupCodec 解码应成功: ${harmonyOutcome.message}`);
  const hb = harmonyOutcome.banks[0];
  assert.equal(hb.name, '全量互通测试库');
  assert.equal(hb.groupName, '临床医学');
  assert.equal(hb.questions[0].options[0].analysis, 'Web 逐项解析 A');
  assert.equal(hb.questions[0].options[1].analysis, 'Web 逐项解析 B');
  assert.equal(hb.questions[0].images[0].localPath, '/harmony_assets/img_ecg.png');
  assert.equal(hb.questions[0].question.includes('data:image'), false, '鸿蒙侧题干不应残余 base64 DataURI');
  assert.equal(hb.questions[0].question.includes('【心电图】'), true);
  assert.equal(harmonyOutcome.wrongBook.length, 1);
  assert.equal(harmonyOutcome.wrongBook[0].wrongCount, 3);
  assert.equal(harmonyOutcome.favorites.length, 1);
  assert.equal(harmonyOutcome.pendingNotes.length, 1);
  assert.equal(harmonyOutcome.pendingNotes[0].questionId, 'wq_2');
  assert.equal(harmonyOutcome.records.length, 1);
  assert.equal(harmonyOutcome.progress['BANK:' + hb.id], 1);
  assert.equal(harmonyOutcome.progress['GROUP:临床医学'], 1);

  // B. 构造鸿蒙 DEFLATE 压缩 v3 ZIP 反向导入 Web（验证 merge 与 overwrite 两种模式）
  const hBank = new Models.QuizBank('h_b1', '全量互通测试库', '临床医学');
  const hq1 = new Models.Question('hq_1', Models.QuestionType.SINGLE, '鸿蒙题目一\n【图1】');
  hq1.number = '017';
  hq1.options = [
    new Models.Option('A', '甲', '鸿蒙选项甲解析'),
    new Models.Option('B', '乙', '鸿蒙选项乙解析')
  ];
  hq1.answer = ['A'];
  hq1.images = [new Models.QuestionImage('h_img1', 'assets/h_img1.png', '图1.png', 1, 1, 1, pngBytes.length)];
  hBank.questions = [hq1];

  const hWrong = new Models.WrongQuestionEntry('h_b1', '全量互通测试库', hq1, ['B'], '练习', 1780500000000);
  hWrong.wrongCount = 4;
  const hFav = new Models.FavoriteQuestionEntry('h_b1', '全量互通测试库', hq1, 1780500100000);
  const hNote = new (MisakaCore.load('state/PendingNotes').PendingNoteEntry)('h_b1', 'hq_1', 1780500200000);
  const hRec = new Models.StudyRecord('h_rec1', '全量互通测试库', '练习', '顺序练习', 1, 0, 1780500300000);
  hRec.bankId = 'h_b1';
  hRec.questionResults = [new Models.StudyQuestionResult(hq1, ['B'], false, 'A')];

  const hJsonObj = BackupCodec.buildBackupJson(
    BackupCodec.BACKUP_KIND_FULL,
    [hBank],
    'h_b1',
    [hWrong],
    [hFav],
    [hRec],
    true,
    true,
    true,
    (img) => img.localPath,
    1780500400000,
    { 'BANK:h_b1': 0, 'GROUP:临床医学': 0 },
    [hNote]
  );
  hJsonObj.slashedQuestions = [Models.slashedEntryToJson(new Models.SlashedQuestionEntry('h_b1', 'hq_1', 1780500500000))];

  // 构造 DEFLATE 压缩 ZIP（压缩方式 8）验证 readZipArchive 支持标准 zlib 压缩包
  function buildDeflateZip(items) {
    const localParts = [];
    const cdParts = [];
    let offset = 0;
    let cdSize = 0;
    const enc = new TextEncoder();
    for (const item of items) {
      const nameB = enc.encode(item.name);
      const plain = item.bytes;
      const comp = zlib.deflateRawSync(plain);
      const crc = zlib.crc32(plain);
      const lfh = Buffer.alloc(30 + nameB.length);
      lfh.writeUInt32LE(0x04034b50, 0);
      lfh.writeUInt16LE(20, 4);
      lfh.writeUInt16LE(0x0800, 6);
      lfh.writeUInt16LE(8, 8); // DEFLATE
      lfh.writeUInt32LE(crc >>> 0, 14);
      lfh.writeUInt32LE(comp.length, 18);
      lfh.writeUInt32LE(plain.length, 22);
      lfh.writeUInt16LE(nameB.length, 26);
      nameB.forEach((b, idx) => { lfh[30 + idx] = b; });
      localParts.push(lfh, comp);

      const cdh = Buffer.alloc(46 + nameB.length);
      cdh.writeUInt32LE(0x02014b50, 0);
      cdh.writeUInt16LE(20, 4);
      cdh.writeUInt16LE(20, 6);
      cdh.writeUInt16LE(0x0800, 8);
      cdh.writeUInt16LE(8, 10);
      cdh.writeUInt32LE(crc >>> 0, 16);
      cdh.writeUInt32LE(comp.length, 20);
      cdh.writeUInt32LE(plain.length, 24);
      cdh.writeUInt16LE(nameB.length, 28);
      cdh.writeUInt32LE(offset, 42);
      nameB.forEach((b, idx) => { cdh[46 + idx] = b; });
      cdParts.push(cdh);
      offset += lfh.length + comp.length;
      cdSize += cdh.length;
    }
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(cdParts.length, 8);
    eocd.writeUInt16LE(cdParts.length, 10);
    eocd.writeUInt32LE(cdSize, 12);
    eocd.writeUInt32LE(offset, 16);
    return new Uint8Array(Buffer.concat([...localParts, ...cdParts, eocd]));
  }

  const harmonyZipBytes = buildDeflateZip([
    { name: 'backup.json', bytes: Buffer.from(JSON.stringify(hJsonObj, null, 2), 'utf8') },
    { name: 'assets/h_img1.png', bytes: pngBytes }
  ]);

  // B1. merge 模式：保留原库与本机同组进度，新增库名自动去重
  const mergeTarget = JSON.parse(JSON.stringify(webState));
  const mergeRes = await MisakaStateAdapter.importBackupBytes(mergeTarget, harmonyZipBytes, 'harmony-v3.zip', 'merge', 1780600000000);
  assert.equal(mergeRes.ok, true);
  assert.equal(mergeTarget.banks.length, 2);
  assert.equal(mergeTarget.banks[1].name, '全量互通测试库 导入2', 'merge 模式同组同名应自动加 " 导入2"');
  assert.equal(mergeTarget.banks[1].questions[0].options[0].analysis, '鸿蒙选项甲解析');
  assert.match(mergeTarget.banks[1].questions[0].images[0].dataUrl, /^data:image\/png;base64,/);
  assert.equal(mergeTarget.practiceSequentialProgress['GROUP:临床医学'], 1, 'merge 模式保留本机已有同组进度');
  assert.equal(mergeTarget.pendingNotes.length, 2);
  assert.equal(mergeTarget.slashedQuestions.length, 2);

  // B2. overwrite 模式：完整替换，保留原库名与全部进度
  const overwriteTarget = JSON.parse(JSON.stringify(webState));
  const overwriteRes = await MisakaStateAdapter.importBackupBytes(overwriteTarget, harmonyZipBytes, 'harmony-v3.zip', 'overwrite', 1780700000000);
  assert.equal(overwriteRes.ok, true);
  assert.equal(overwriteTarget.banks.length, 1);
  assert.equal(overwriteTarget.banks[0].name, '全量互通测试库');
  assert.equal(overwriteTarget.banks[0].questions[0].number, '017');
  assert.equal(overwriteTarget.banks[0].questions[0].options[1].analysis, '鸿蒙选项乙解析');
  assert.equal(overwriteTarget.wrongBook[overwriteTarget.banks[0].id][0].wrongCount, 4);
  assert.equal(overwriteTarget.favorites[overwriteTarget.banks[0].id][0], 'hq_1');
  assert.equal(overwriteTarget.pendingNotes.length, 1);
  assert.equal(overwriteTarget.slashedQuestions.length, 1);
  assert.equal(overwriteTarget.slashedQuestions[0].bankId, overwriteTarget.banks[0].id);
  assert.equal(overwriteTarget.practiceSequentialProgress['GROUP:临床医学'], 0);
  assert.equal(overwriteTarget.practiceSequentialProgress['BANK:' + overwriteTarget.banks[0].id], 0);
}

// ---------- 7. 配置文件、HTML 脚本加载与版本一致性校验 ----------
{
  const pagesYml = fs.readFileSync(path.resolve('.github/workflows/pages.yml'), 'utf8');
  assert.match(pagesYml, /branches:\s*\[Harmony\]/);

  const html = fs.readFileSync(path.resolve('apps/web/index.html'), 'utf8');
  assert.equal(/type=["']module["']/i.test(html), false, '禁止使用 type="module"');
  const order = ['harmony-core.js', 'web-storage.js', 'web-state-adapter.js', 'app.js'].map(s => html.indexOf(s));
  assert.ok(order.every(idx => idx >= 0) && order[0] < order[1] && order[1] < order[2] && order[2] < order[3],
    '脚本引入顺序必须为 harmony-core.js -> web-storage.js -> web-state-adapter.js -> app.js');

  const appJs = fs.readFileSync(path.resolve('apps/web/app.js'), 'utf8');
  const verMatch = appJs.match(/const APP_VERSION\s*=\s*'([^']+)'/);
  assert.ok(verMatch, 'app.js 必须定义 APP_VERSION');
  const verTag = (verMatch[1].match(/v\d+\.\d+\.\d+-web/) || [])[0];
  assert.ok(verTag, `APP_VERSION 应包含 vX.Y.Z-web 版本号，实际：${verMatch[1]}`);
  assert.ok(html.includes(`<title>Misaka Quiz - ${verTag}`), 'index.html <title> 必须同步 Web 版本号');
  assert.ok(html.includes(`id="home-version-label">${verTag}`), 'index.html #home-version-label 必须同步 Web 版本号');
  const changelog = fs.readFileSync(path.resolve('CHANGELOG.md'), 'utf8');
  assert.ok(changelog.includes(`| \`${verTag}\``), 'CHANGELOG.md ## Web 版 必须包含当前 Web 版本行');
}

// ---------- 8. 鸿蒙目录零改动红线检查 ----------
if (process.env.SKIP_HARMONY_GIT_CLEAN !== '1') {
  const statusOut = execSync('git status --porcelain apps/harmony test/harmony-parser-regression', { encoding: 'utf8' }).trim();
  assert.equal(statusOut, '', `严禁修改鸿蒙端任何文件，检测到变更：\n${statusOut}`);
}

console.log('phase1-storage-and-backup ALL PASS');
