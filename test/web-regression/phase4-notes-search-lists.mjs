// 运行：node test/web-regression/phase4-notes-search-lists.mjs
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
require(path.join(repoRoot, 'apps/web/js/web-practice-exam-p3.js'));
const WebLists = require(path.join(repoRoot, 'apps/web/js/web-lists-search-p4.js'));
const Adapter = globalThis.MisakaStateAdapter;

function makeQ(id, number, type, stem, extra = {}) {
  return {
    id,
    number,
    type,
    question: stem,
    options: extra.options || (
      type === 'blank' || type === 'short'
        ? []
        : [
            { key: 'A', text: `${stem}-选项A`, analysis: extra.optAAnalysis || '' },
            { key: 'B', text: `${stem}-选项B`, analysis: extra.optBAnalysis || '' },
            { key: 'C', text: `${stem}-选项C`, analysis: '' },
            { key: 'D', text: `${stem}-选项D`, analysis: '' }
          ]
    ),
    answer: extra.answer || (type === 'multiple' ? ['A', 'B'] : ['A']),
    blankAnswers: extra.blankAnswers,
    analysis: extra.analysis || '',
    category: extra.category || ''
  };
}

// =========================================================================
// 1. 待做笔记：倒序加入（缺号第17位 & "2"），完成第一条不重编，删库自动清理
// =========================================================================
{
  const questions = [];
  for (let i = 1; i <= 20; i++) {
    questions.push(makeQ(`nq_${i}`, i === 17 ? '' : String(i), 'single', `笔记测试题干${i}`));
  }
  const st = {
    banks: [{ id: 'nb_1', name: '笔记本测试库', groupName: '临床', questions }],
    activeBankId: 'nb_1',
    wrongBook: {},
    favorites: {},
    records: [],
    pendingNotes: [
      // 倒序加入：先加入第 17 位（缺号），再加入第 2 题（号为 "2"）
      { bankId: 'nb_1', questionId: 'nq_17', addedAt: 1000 },
      { bankId: 'nb_1', questionId: 'nq_2', addedAt: 2000 }
    ],
    settings: {}
  };
  Adapter.ensureExtendedState(st);

  const rows = WebLists.getNotebookRows(st, '');
  assert.equal(rows.length, 2);
  assert.equal(rows[0].title, '17. 笔记测试题干17', '缺号第17位应按题库位置补号为 17.');
  assert.equal(rows[1].title, '2. 笔记测试题干2', '后加入的第2题排在第二位且保留原题号 2.');

  // 按题号搜 17 应命中
  const search17 = WebLists.getNotebookRows(st, '17');
  assert.equal(search17.length, 1);
  assert.equal(search17[0].entry.questionId, 'nq_17');

  // 完成第一条（nq_17）后，剩余条目仍显示 "2. ..."，绝不重编为 "1."
  assert.equal(WebLists.completePendingNote(st, 'nb_1', 'nq_17'), true);
  const remain = WebLists.getNotebookRows(st, '');
  assert.equal(remain.length, 1);
  assert.equal(remain[0].title, '2. 笔记测试题干2', '完成第一条后剩余笔记仍保留原题号 2.');

  // 删库后关联待做笔记自动清除
  Adapter.cascadeDeleteBanks(st, ['nb_1']);
  assert.equal(st.pendingNotes.length, 0, '删除题库后关联笔记必须自动清理');
  console.log('[PASS] 1. 待做笔记顺序/原题号补号/完成不重编/删库清理');
}

// =========================================================================
// 2. 1,000 道模拟题：一级分组 / 二级题库 / 未分组（不误含已分组） / 五题型 / 掌握状态
// =========================================================================
{
  const TYPES = ['single', 'multiple', 'judge', 'blank', 'short'];
  // 4 个库：A 组 2 库（300 + 200），B 组 1 库（250），未分组 1 库（250）= 1000 题
  const defs = [
    { id: 'b_a1', name: 'A组题库1', groupName: 'A组', count: 300 },
    { id: 'b_a2', name: 'A组题库2', groupName: 'A组', count: 200 },
    { id: 'b_b1', name: 'B组题库1', groupName: 'B组', count: 250 },
    { id: 'b_u1', name: '未分组库1', groupName: '', count: 250 }
  ];
  const st = {
    banks: [],
    activeBankId: 'b_a1',
    wrongBook: {},
    favorites: {},
    records: [],
    settings: {
      practiceScope: { type: 'bank', value: 'b_a1' }
    }
  };
  let seq = 0;
  for (const def of defs) {
    const qs = [];
    const wrongs = [];
    const favs = [];
    for (let i = 0; i < def.count; i++) {
      seq++;
      const t = TYPES[i % 5];
      const qid = `${def.id}_q_${i + 1}`;
      qs.push(makeQ(qid, String(i + 1), t, `${def.name}第${i + 1}题`));
      wrongs.push({
        id: qid,
        wrongCount: (i % 4) + 1,
        rightCount: i % 2 === 0 ? 2 : 0,
        streakCorrectCount: i % 2 === 0 ? 2 : 0,
        status: i % 2 === 0 ? '已掌握' : '未掌握',
        lastWrongAt: new Date(1700000000000 + seq * 1000).toISOString(),
        timestamp: 1700000000000 + seq * 1000
      });
      favs.push(qid);
    }
    st.banks.push({ id: def.id, name: def.name, groupName: def.groupName, questions: qs });
    st.wrongBook[def.id] = wrongs;
    st.favorites[def.id] = favs;
  }
  Adapter.ensureExtendedState(st);

  // 全量 1000 道
  const wAll = WebLists.filterWrongList(st, { scope: { mode: 'ALL', value: '' }, statusFilter: 'all' });
  assert.equal(wAll.displayItems.length, 1000);
  const fAll = WebLists.filterFavoriteList(st, { scope: { mode: 'ALL', value: '' } });
  assert.equal(fAll.displayItems.length, 1000);

  // 一级分组 A组 = 500 题（未掌握 250 / 已掌握 250）
  const wGroupA = WebLists.filterWrongList(st, { scope: { mode: 'GROUP', value: 'A组' }, statusFilter: 'not_mastered' });
  assert.equal(wGroupA.practicePool.length, 250);
  const fGroupA = WebLists.filterFavoriteList(st, { scope: { mode: 'GROUP', value: 'A组' } });
  assert.equal(fGroupA.practicePool.length, 500);

  // 二级具体题库 b_a2 = 200 题，多选题 = 40 题
  const wBankA2Multi = WebLists.filterWrongList(st, {
    scope: { mode: 'BANK', value: 'b_a2' },
    questionType: 'multiple',
    statusFilter: 'all'
  });
  assert.equal(wBankA2Multi.practicePool.length, 40);
  const fBankA2Short = WebLists.filterFavoriteList(st, {
    scope: { mode: 'BANK', value: 'b_a2' },
    questionType: 'short'
  });
  assert.equal(fBankA2Short.practicePool.length, 40);

  // 「未分组」严格只含 b_u1（250 题），绝不误含已分组库（0.9.38）
  const wUngrouped = WebLists.filterWrongList(st, { scope: { mode: 'GROUP', value: '未分组' }, statusFilter: 'all' });
  assert.equal(wUngrouped.practicePool.length, 250, '未分组必须严格只包含未分组题库');
  assert.ok(wUngrouped.practicePool.every(x => x.bankId === 'b_u1'));
  const fUngrouped = WebLists.filterFavoriteList(st, { scope: { mode: 'GROUP', value: '未分组' } });
  assert.equal(fUngrouped.practicePool.length, 250);

  // 切换独立 scope 绝不修改 practiceScope 与 activeBankId
  WebLists.setListScope(st, 'wrongBookScope', { mode: 'GROUP', value: 'B组' });
  WebLists.setListScope(st, 'favoriteScope', { mode: 'BANK', value: 'b_u1' });
  assert.deepEqual(st.settings.practiceScope, { type: 'bank', value: 'b_a1' });
  assert.equal(st.activeBankId, 'b_a1');

  // 五种题型各占 200 道
  for (const t of TYPES) {
    const wt = WebLists.filterWrongList(st, { scope: { mode: 'ALL', value: '' }, questionType: t, statusFilter: 'all' });
    assert.equal(wt.practicePool.length, 200, `错题题型 ${t} 应为 200 题`);
    const ft = WebLists.filterFavoriteList(st, { scope: { mode: 'ALL', value: '' }, questionType: t });
    assert.equal(ft.practicePool.length, 200, `收藏题型 ${t} 应为 200 题`);
  }
  console.log('[PASS] 2. 1000 模拟题：一级分组/二级单库/未分组严格隔离/五题型/独立范围');
}

// =========================================================================
// 3. 错题本背题模式纳入已掌握错题，关闭后恢复未掌握筛选（0.9.22）
// =========================================================================
{
  const b = {
    id: 'b_recite',
    name: '背题错题库',
    groupName: '临床',
    questions: [
      makeQ('rq1', '1', 'single', '未掌握错题1'),
      makeQ('rq2', '2', 'single', '已掌握错题2'),
      makeQ('rq3', '3', 'single', '已掌握错题3')
    ]
  };
  const st = {
    banks: [b],
    activeBankId: b.id,
    wrongBook: {
      b_recite: [
        { id: 'rq1', wrongCount: 2, status: '未掌握', timestamp: 1000 },
        { id: 'rq2', wrongCount: 1, status: '已掌握', timestamp: 2000 },
        { id: 'rq3', wrongCount: 3, status: '已掌握', timestamp: 3000 }
      ]
    },
    favorites: {},
    records: [],
    settings: {}
  };
  Adapter.ensureExtendedState(st);

  const normal = WebLists.filterWrongList(st, {
    scope: { mode: 'ALL', value: '' },
    statusFilter: 'not_mastered',
    reciteMode: false
  });
  assert.equal(normal.practicePool.length, 1);
  assert.equal(normal.displayItems.length, 1);

  const recite = WebLists.filterWrongList(st, {
    scope: { mode: 'ALL', value: '' },
    statusFilter: 'not_mastered',
    reciteMode: true
  });
  assert.equal(recite.practicePool.length, 3, '开启背题模式后已掌握错题必须纳入开练池');
  assert.equal(recite.displayItems.length, 3, '开启背题模式后已掌握错题必须纳入展示列表');

  const backNormal = WebLists.filterWrongList(st, {
    scope: { mode: 'ALL', value: '' },
    statusFilter: 'not_mastered',
    reciteMode: false
  });
  assert.equal(backNormal.practicePool.length, 1, '关闭背题模式后恢复未掌握筛选');
  console.log('[PASS] 3. 错题本背题模式纳入已掌握 & 关闭后恢复未掌握');
}

// =========================================================================
// 4. 五页搜索隔离红线：错题本筛选 A组·未掌握(3题)，搜索命中 B组已掌握，开练仍为原 3 题
// =========================================================================
{
  const st = {
    banks: [
      {
        id: 'ba',
        name: 'A库',
        groupName: 'A组',
        questions: [
          makeQ('a1', '1', 'single', 'A组未掌握题一'),
          makeQ('a2', '2', 'single', 'A组未掌握题二'),
          makeQ('a3', '3', 'single', 'A组未掌握题三')
        ]
      },
      {
        id: 'bb',
        name: 'B库',
        groupName: 'B组',
        questions: [
          makeQ('b1', '1', 'single', 'B组特殊关键词甲硝唑已掌握题')
        ]
      }
    ],
    activeBankId: 'ba',
    wrongBook: {
      ba: [
        { id: 'a1', wrongCount: 1, status: '未掌握', timestamp: 1000 },
        { id: 'a2', wrongCount: 1, status: '未掌握', timestamp: 2000 },
        { id: 'a3', wrongCount: 1, status: '未掌握', timestamp: 3000 }
      ],
      bb: [
        { id: 'b1', wrongCount: 2, status: '已掌握', timestamp: 4000 }
      ]
    },
    favorites: {
      ba: ['a1', 'a2'],
      bb: ['b1']
    },
    records: [],
    settings: {}
  };
  Adapter.ensureExtendedState(st);

  const wRes = WebLists.filterWrongList(st, {
    scope: { mode: 'GROUP', value: 'A组' },
    statusFilter: 'not_mastered',
    reciteMode: false,
    query: '甲硝唑'
  });
  assert.equal(wRes.isSearching, true);
  assert.equal(wRes.displayItems.length, 1, '搜索必须临时忽略分组与掌握状态，命中 B 组已掌握题');
  assert.equal(wRes.displayItems[0].question.id, 'b1');
  assert.equal(wRes.practicePool.length, 3, '开练题池必须严格保持原筛选的 A组·未掌握 3 题');
  assert.deepEqual(wRes.practicePool.map(x => x.question.id).sort(), ['a1', 'a2', 'a3']);

  const fRes = WebLists.filterFavoriteList(st, {
    scope: { mode: 'GROUP', value: 'A组' },
    query: '甲硝唑'
  });
  assert.equal(fRes.displayItems.length, 1);
  assert.equal(fRes.displayItems[0].question.id, 'b1');
  assert.equal(fRes.practicePool.length, 2, '收藏夹开练题池严格保持原筛选 A组 2 题');

  // 题库管理搜库名/组名
  assert.equal(WebLists.filterBanksList(st, 'B组').length, 1);
  assert.equal(WebLists.filterBanksList(st, 'A库').length, 1);
  console.log('[PASS] 4. 五页搜索隔离红线（搜索命中跨组已掌握，开练仍为原筛选 3 题）');
}

// =========================================================================
// 5. 跨库搜题四字段（题干、选项、多空答案、逐项/总解析）+ 多词空白分词 + 全角标点归一 + 分组管理/斩题恢复
// =========================================================================
{
  const st = {
    banks: [
      {
        id: 'sb1',
        name: '内科题库',
        groupName: '临床医学',
        questions: [
          makeQ('sq1', '1', 'single', '哮喘控制标准，核心指标是什么？', {
            options: [
              { key: 'A', text: '夜间憋醒次数（关键）', analysis: '支气管扩张剂缓解迅速' },
              { key: 'B', text: '血常规白细胞', analysis: '' }
            ],
            answer: ['A'],
            analysis: 'GINA指南明确规定：无日间症状。'
          }),
          makeQ('sq2', '2', 'blank', '心脏传导系统起搏点为____，第二站为____。', {
            answer: ['窦房结；房室结'],
            blankAnswers: [['窦房结', 'SA node'], ['房室结', 'AV node']],
            analysis: '生理学基础'
          })
        ]
      },
      {
        id: 'sb2',
        name: '药理题库',
        groupName: '基础医学',
        questions: [
          makeQ('sq3', '1', 'single', '阿司匹林作用机制', {
            options: [{ key: 'A', text: '抑制环氧化酶COX', analysis: '不可逆乙酰化血小板COX-1' }],
            answer: ['A'],
            analysis: '小剂量抗血小板聚集'
          })
        ]
      }
    ],
    activeBankId: 'sb1',
    wrongBook: {},
    favorites: {},
    slashedQuestions: [{ bankId: 'sb1', questionKey: 'sq1', slashedAt: 1000 }],
    records: [{ id: 'r1', mode: '练习', bankName: '内科题库', details: [] }],
    settings: {}
  };
  Adapter.ensureExtendedState(st);

  // 题干 + 全角标点归一（"，" -> ","）+ 选项 + 逐项解析 多词跨字段命中
  const hit1 = WebLists.searchCrossBanks(st, '控制标准, 憋醒 扩张剂', 'all');
  assert.equal(hit1.length, 1);
  assert.equal(hit1[0].question.id, 'sq1');
  assert.deepEqual(hit1[0].matchedFields, ['题干', '选项', '解析']);

  // 多空答案命中（英文别名 + 中文）
  const hit2 = WebLists.searchCrossBanks(st, '窦房结 av', 'all');
  assert.equal(hit2.length, 1);
  assert.equal(hit2[0].question.id, 'sq2');
  assert.deepEqual(hit2[0].matchedFields, ['答案']);

  // 总解析全角冒号归一 + 指定分组搜索
  const hit3 = WebLists.searchCrossBanks(st, '指南明确规定: 哮喘', 'group:临床医学');
  assert.equal(hit3.length, 1);
  assert.equal(hit3[0].question.id, 'sq1');
  assert.equal(WebLists.searchCrossBanks(st, '指南明确规定: 哮喘', 'group:基础医学').length, 0);

  // 逐项解析命中药理题库
  const hit4 = WebLists.searchCrossBanks(st, '乙酰化', 'bank:sb2');
  assert.equal(hit4.length, 1);
  assert.deepEqual(hit4[0].matchedFields, ['解析']);

  // 分组重命名 & 解散 & 斩题恢复 & 删除记录
  assert.equal(WebLists.renameBankGroup(st, '基础医学', '药学组').ok, true);
  assert.equal(st.banks[1].groupName, '药学组');
  assert.equal(WebLists.dissolveBankGroup(st, '药学组').ok, true);
  assert.equal(st.banks[1].groupName, '');
  assert.equal(WebLists.getSlashedForBank(st, 'sb1').length, 1);
  assert.equal(WebLists.restoreSlashedQuestions(st, 'sb1', ['sq1']), 1);
  assert.equal(WebLists.getSlashedForBank(st, 'sb1').length, 0);
  assert.equal(WebLists.deleteRecordById(st, 'r1'), true);
  assert.equal(st.records.length, 0);
  console.log('[PASS] 5. 跨库搜题四字段/多词/全角标点归一 + 分组操作/斩题恢复/删记录');
}

// =========================================================================
// 6. 版本同步、HTML 挂载与鸿蒙目录零改动红线检查
// =========================================================================
{
  const html = fs.readFileSync(path.join(repoRoot, 'apps/web/index.html'), 'utf8');
  const appJs = fs.readFileSync(path.join(repoRoot, 'apps/web/app.js'), 'utf8');
  const cssText = fs.readFileSync(path.join(repoRoot, 'apps/web/css/misaka-v2.css'), 'utf8');

  const verMatch = appJs.match(/const APP_VERSION\s*=\s*'([^']+)'/);
  assert.ok(verMatch, 'app.js 必须定义 APP_VERSION');
  const verTag = (verMatch[1].match(/v\d+\.\d+\.\d+-web/) || [])[0];
  assert.ok(verTag, `APP_VERSION 应包含 vX.Y.Z-web 版本号，实际：${verMatch[1]}`);
  assert.ok(html.includes(`<title>Misaka Quiz - ${verTag}`), 'index.html <title> 需同步');
  assert.ok(html.includes(`id="home-version-label">${verTag}`), 'index.html #home-version-label 需同步');

  assert.ok(html.includes('data-view="notebook"'));
  assert.ok(html.includes('id="nav-note-badge"'));
  assert.ok(html.includes('data-view="search"'));
  assert.ok(html.includes('<section id="notebook"'));
  assert.ok(html.includes('<section id="search"'));
  assert.ok(html.includes('./js/web-lists-search-p4.js'));
  // 首页快捷入口：笔记本必须在收藏夹右侧（HTML 中出现在收藏夹之后）
  const favHomeIdx = Math.max(html.indexOf('data-hm-go="favorites"'), html.indexOf('data-view=&quot;favorites&quot;'));
  const noteHomeIdx = Math.max(html.indexOf('data-hm-go="notebook"'), html.indexOf('data-view=&quot;notebook&quot;'));
  assert.ok(favHomeIdx > 0 && noteHomeIdx > favHomeIdx, '首页快捷入口笔记本应在收藏夹右侧');
  assert.ok(!/#fff(?:fff)?\b/i.test(cssText), 'misaka-v2.css 严禁硬编码 #fff 白底');

  if (process.env.SKIP_HARMONY_GIT_CLEAN !== '1') {
    const harmonyDiff = execSync('git status --porcelain apps/harmony test/harmony-parser-regression', { cwd: repoRoot, encoding: 'utf8' }).trim();
    assert.equal(harmonyDiff, '', `严禁改动鸿蒙端目录，检测到改动：\n${harmonyDiff}`);
  }
  console.log('[PASS] 6. 版本同步/HTML结构/CSS变量约束/鸿蒙零改动');
}

console.log('ALL PHASE 4 TESTS PASSED!');
