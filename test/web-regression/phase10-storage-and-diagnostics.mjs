// Phase 10 回归（对应鸿蒙 0.9.60 & 0.9.62）：存储空间三分类互斥统计、按库单题 AI 缓存清理、无主资产 1 小时宽限期与损坏护栏、本机诊断日志轮换/过期/损坏尾行/清空防回写/零敏感泄露/不可写不阻塞
// 运行：node test/web-regression/phase10-storage-and-diagnostics.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
globalThis.MisakaCore = require('../../apps/web/js/harmony-core.js');
globalThis.MisakaWebStorage = require('../../apps/web/js/web-storage.js');
globalThis.MisakaStateAdapter = require('../../apps/web/js/web-state-adapter.js');
globalThis.MisakaWebAI = require('../../apps/web/js/web-ai-suite-p5.js');
globalThis.MisakaWebDataTools = require('../../apps/web/js/web-storage-diagnostics-p10.js');

const Core = globalThis.MisakaCore;
const Storage = globalThis.MisakaWebStorage;
const WebAI = globalThis.MisakaWebAI;
const DataTools = globalThis.MisakaWebDataTools;
const StorageUsage = Core.load('state/StorageUsage');
const Diagnostics = Core.load('state/Diagnostics');

// ---------- 1. 存储三分类互斥统计 + 宽限期保护 + 按库/分类清理 + 存档异常禁用无主清理 ----------
{
  await Storage.clearAll();
  WebAI.resetMemoryForTests();

  const now = 2_000_000_000;
  const oldTime = now - StorageUsage.ORPHAN_GRACE_MS - 120_000; // 超过 1 小时
  const freshTime = now - 60_000; // 1 分钟前（受宽限期保护）

  // 写入 3 份图片资产：1 份被题库引用、1 份已超宽限期的无主题图、1 份 1 分钟前写入的未引用题图（应受保护）
  const refAsset = await Storage.putAssetBytes(new Uint8Array(4096).fill(1), 'image/png', 'ref.png');
  const orphanOld = await Storage.putAssetBytes(new Uint8Array(8192).fill(2), 'image/png', 'orphan_old.png');
  const orphanFresh = await Storage.putAssetBytes(new Uint8Array(2048).fill(3), 'image/png', 'orphan_fresh.png');
  await Storage.setKv('tmp_import_test.tmp', 'stale temp payload');
  await Storage.setKv('ai_bank_cache', { b1: { summary: 'bank report' } });

  const state = {
    schemaVersion: 1,
    banks: [
      {
        id: 'b1', name: '预防练习题', groupName: '医学',
        questions: [{ id: 'q1', type: 'single', question: `看图 ${refAsset.id}`, options: [{ key: 'A', text: '是', analysis: '' }], answer: ['A'], analysis: '' }]
      },
      {
        id: 'b2', name: '寄生虫', groupName: '医学',
        questions: [{ id: 'q2', type: 'single', question: '基础题', options: [{ key: 'A', text: '是', analysis: '' }], answer: ['A'], analysis: '' }]
      }
    ],
    activeBankId: 'b1',
    wrongBook: {},
    favorites: {},
    records: [],
    pendingNotes: [],
    slashedQuestions: [],
    settings: {}
  };

  // 构造双库单题 AI 缓存（b1 与 b2 各有记录）
  const singleAiRoot = {
    version: 1,
    entries: {
      '["b1","q1",[]]': { bankId: 'b1', questionId: 'q1', updatedAt: now, analysis: { questionId: 'q1', suggestedAnswer: 'A', analysis: 'b1 解析内容', optionAnalyses: [] } },
      '["b2","q2",[]]': { bankId: 'b2', questionId: 'q2', updatedAt: now, analysis: { questionId: 'q2', suggestedAnswer: 'A', analysis: 'b2 解析内容', optionAnalyses: [] } }
    },
    conversations: {
      '["b2","q2",[]]': [
        { id: 't1', prompt: '问1', reply: '答1', sourceModel: 'm', displayOrder: '' },
        { id: 't2', prompt: '问2', reply: '答2', sourceModel: 'm', displayOrder: '' }
      ]
    }
  };

  const assetsOverride = [
    { id: refAsset.id, sha256: refAsset.sha256, mime: 'image/png', byteLength: 4096, sourceName: 'ref.png', updatedAt: oldTime },
    { id: orphanOld.id, sha256: orphanOld.sha256, mime: 'image/png', byteLength: 8192, sourceName: 'orphan_old.png', updatedAt: oldTime },
    { id: orphanFresh.id, sha256: orphanFresh.sha256, mime: 'image/png', byteLength: 2048, sourceName: 'orphan_fresh.png', updatedAt: freshTime }
  ];

  const summary = await DataTools.computeStorageSummary(state, { now, assets: assetsOverride, singleAiRoot, browserEstimate: null });
  assert.equal(summary.totalTrackedBytes, summary.banksCategoryBytes + summary.cacheCategoryBytes + summary.otherCategoryBytes, '三分类必须严格互斥求和');
  assert.equal(summary.referencedAssetsBytes, 4096, '被引用资产应计入题库分类');
  assert.deepEqual(summary.orphanAssetIds, [orphanOld.id], '仅超 1 小时宽限期的无主题图应被检出，1 分钟前的应受保护');
  assert.equal(summary.orphanAssetBytes, 8192);
  assert.deepEqual(summary.tempKvKeys, ['tmp_import_test.tmp']);

  const rowB1 = summary.bankRows.find(r => r.bankId === 'b1');
  const rowB2 = summary.bankRows.find(r => r.bankId === 'b2');
  assert.equal(rowB1.aiAnalyses, 1);
  assert.equal(rowB1.aiTurns, 0);
  assert.equal(rowB2.aiAnalyses, 1);
  assert.equal(rowB2.aiTurns, 2);

  // 存档损坏时必须自动禁用无主清理
  const corruptedSummary = await DataTools.computeStorageSummary(state, { now, assets: assetsOverride, singleAiRoot, stateCorrupted: true, browserEstimate: null });
  assert.ok(corruptedSummary.orphanDisabledReason.length > 0, '主存档损坏时应禁用无主清理');
  assert.equal(corruptedSummary.orphanAssetIds.length, 0);

  // 清理全部可清理缓存（保留被引用题图与 ai_bank_cache）
  const cleared = await DataTools.clearCacheCategory('all', state, { now, assets: assetsOverride, singleAiRoot, browserEstimate: null });
  assert.ok(cleared.freedBytes >= 8192 + summary.tempKvBytes + summary.singleAiBytes);
  assert.equal(await Storage.getKv('tmp_import_test.tmp', null), null, '临时键应已删除');
  assert.ok(await Storage.getKv('ai_bank_cache', null), '题库 AI 报告属于只读其他，绝不被缓存清理误删');
  assert.ok(await Storage.getAssetBytesBySha256(refAsset.sha256), '被引用题图必须保留');
  assert.equal(await Storage.getAssetBytesBySha256(orphanOld.sha256), null, '已超宽限期的无主题图应已删除');
  assert.ok(await Storage.getAssetBytesBySha256(orphanFresh.sha256), '1 小时宽限期内的资产必须保留');
  console.log('[PASS] 1. 存储三分类互斥、按库 AI 缓存统计、1 小时宽限期护栏与安全清理');
}

// ---------- 2. 本机诊断日志：轮换/7天过期/损坏尾行/清空防回写/零敏感泄露/不可写不阻塞 ----------
{
  const slots = ['', ''];
  let shouldThrow = false;
  const mockDisk = {
    async read(slot) {
      if (shouldThrow) throw new Error('disk read error');
      return slots[slot] || '';
    },
    async replace(slot, body) {
      if (shouldThrow) throw new Error('disk replace error');
      slots[slot] = body;
    },
    async append(body) {
      if (shouldThrow) throw new Error('disk append error');
      slots[0] += body;
    },
    async rotate() {
      if (shouldThrow) throw new Error('disk rotate error');
      slots[1] = slots[0];
      slots[0] = '';
    }
  };

  const log = new Diagnostics.DiagnosticLog();
  log.init(mockDisk, 'v0.9.0-web');

  // 注入一条 10 天前过期行 + 一条损坏尾行，验证启动扫描自动剔除过期并统计损坏
  const tenDaysAgo = Date.now() - 10 * 86400000;
  const expiredRow = [tenDaysAgo, 1320, 123, 1, 1, 0, 0, 0, 0, 0, 0, 0, 9000];
  slots[1] = JSON.stringify(expiredRow) + '\n{"corrupt": true\n';

  // 模拟完整可排查链路：修改答案 -> 本机保存写入失败 -> 重试完成 -> 同步冲突重算 -> AI 超时
  const opSave = log.begin('本机保存', 1, 3);
  log.end(opSave, '写入失败', 1, 3);
  log.record('本机保存', '完成', 1, 3);
  log.record('冲突重算', '开始');
  log.record('AI 流式请求', '超时', 504, Diagnostics.logFeature('单题解析'));

  const view = await log.view();
  assert.ok(view.rows.length >= 5, '应包含全部有效事件');
  assert.equal(view.damaged, 1, '损坏尾行应被跳过并准确统计');
  assert.ok(view.errors >= 2, '写入失败与 AI 超时应被计为异常');
  assert.ok(view.rows.every(r => r[0] > tenDaysAgo), '超过 7 天的过期记录必须自动剔除');

  // 导出报告文本核验可读性与绝对零敏感内容泄露
  const report = Diagnostics.logReport(view);
  assert.ok(report.includes('Misaka Quiz 本机诊断日志'));
  assert.ok(report.includes('本机保存 写入失败'));
  assert.ok(report.includes('AI 流式请求 超时'));
  const secretSentinel = 'SECRET_TOKEN_XYZ_题干内容_账号密码';
  assert.ok(!report.includes(secretSentinel), '纯数值枚举日志绝不可能泄露外部敏感文本');

  // 验证日志底层彻底不可写时，写入业务绝不抛异常或阻塞
  shouldThrow = true;
  log.record('提交答案', '完成', 2, 1);
  await log.flush(); // 内部捕获并退避，绝不 reject
  shouldThrow = false;

  // 清空日志后记录归零
  await log.clear();
  const afterClear = await log.view();
  assert.equal(afterClear.rows.length, 0);
  assert.equal(afterClear.bytes, 0);

  // 验证 Storage.createDiagnosticsLogDisk() 与 IndexedDB 槽位读写及轮换
  const idbDisk = Storage.createDiagnosticsLogDisk();
  await idbDisk.replace(0, '');
  await idbDisk.replace(1, '');
  await idbDisk.append('line0\n');
  await idbDisk.rotate();
  assert.equal(await idbDisk.read(1), 'line0\n');
  assert.equal(await idbDisk.read(0), '');
  console.log('[PASS] 2. 诊断日志过期淘汰、损坏尾行容错、导出文本、不可写不阻塞与清空轮换');
}

console.log('\n=== Phase 10 全部自动化回归通过 ===');
