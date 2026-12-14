// node --import ./test/harmony-parser-regression/ts-node.mjs test/harmony-parser-regression/ai-usage.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import * as usage from '../../apps/harmony/entry/src/main/ets/ai/AiUsage.ts';
import { AiSseAccumulator } from '../../apps/harmony/entry/src/main/ets/ai/AiSse.ts';
const { parseUsage, usageReport, shiftUsageDay, readUsageMonth } = usage;
const base = new URL('../../apps/harmony/entry/src/main/', import.meta.url);
const read = path => readFileSync(new URL(path, base), 'utf8');
const config = { provider: 'OpenAI 兼容', model: 'alpha', key: 'secret-key', baseUrl: 'https://EXAMPLE.COM:8080/private/api' };
const chat = { prompt_tokens: 42, completion_tokens: 8, total_tokens: 50,
  prompt_tokens_details: { cached_tokens: 20 }, completion_tokens_details: { reasoning_tokens: 4 } };
const gemini = { promptTokenCount: 40, toolUsePromptTokenCount: 2, candidatesTokenCount: 4, thoughtsTokenCount: 4,
  cachedContentTokenCount: 20, totalTokenCount: 50 };
const tokens = parseUsage(chat, false);
assert.equal(tokens.total, 50);
assert.equal(tokens.output, 8);
assert.equal(tokens.cached, 20);
assert.equal(tokens.thought, 4);
assert.deepEqual(parseUsage(gemini, true), tokens);
assert.deepEqual(parseUsage({ ...gemini, totalTokenCount: undefined }, true), tokens);
assert.deepEqual(parseUsage({ ...chat, total_tokens: undefined, prompt_tokens_details: undefined,
  prompt_cache_hit_tokens: 20 }, false), tokens);
assert.equal(parseUsage({ total_tokens: 0 }, false).reported, 1);
assert.equal(parseUsage({ total_tokens: 4 }, false).inputs, 0);
for (const v of [null, undefined, {}, { total_tokens: -1 }, { total_tokens: 0.5 }, { total_tokens: '123' },
  { prompt_tokens: 2 }, { total_tokens: Number.MAX_SAFE_INTEGER + 1 }]) assert.equal(parseUsage(v, false), null);
assert.equal(usage.usageProvider('api.deepseek.com'), 'DeepSeek');
assert.equal(shiftUsageDay('2024-03-01', -1), '2024-02-29');
assert.equal(shiftUsageDay('2026-01-01', -1), '2025-12-31');
for (const isGemini of [false, true]) {
  const sse = new AiSseAccumulator({ onReasoning() {}, onContent() {} }, isGemini);
  const last = isGemini ? { usageMetadata: gemini } : { usage: chat, choices: [] };
  const first = isGemini ? { candidates: [{ content: { parts: [{ text: 'abc' }] }, finishReason: 'STOP' }],
    usageMetadata: { totalTokenCount: 2 } } : { choices: [{ delta: { content: 'abc' } }], usage: null };
  const stream = [first, last, last, {}].map(x => 'data: ' + JSON.stringify(x)).join('\r\n') + '\ndata: [DONE]';
  for (const ch of stream) sse.push(ch);
  assert.equal(sse.finish(), 'abc');
  assert.deepEqual(sse.usage, tokens);
}

// 使用实际 .ets 存储逻辑，内存文件系统模拟重启、读写失败和删除。
const disk = new Map();
let fail = false;
function open() {
  const fileIo = {
    accessSync: path => disk.has(path) || [...disk.keys()].some(k => k.startsWith(path + '/')),
    listFileSync: dir => [...disk.keys()].map(k => k.slice(dir.length + 1)),
    unlinkSync: path => disk.delete(path)
  };
  const FileStore = {
    readText: (root, name) => disk.get(root + '/' + name),
    writeTextAtomic(root, name, raw) {
      if (fail) return false;
      disk.set(root + '/' + name, raw);
      return true;
    }
  };
  const source = read('ets/ai/AiUsageStore.ets').replace(/^import .*;$/gm, '').replace(/^export /gm, '');
  const deps = { ...usage, fileIo, FileStore };
  const store = Function(...Object.keys(deps), stripTypeScriptTypes(source) + '\nreturn AiUsageStore;')(...Object.values(deps));
  store.init('files');
  return store;
}
let store = open();
const a = store.begin(config, '单题解析', 'a', '旧题库');
const b = store.begin(config, '题库分析', 'b', '同名');
const c = store.begin(config, '导入核对');
const d = store.begin(config, '问 AI', 'a', '旧题库');
const e = store.begin(config, '单题解析', 'a', '旧题库');
a.row.day = e.row.day = '2026-10-31';
b.row.day = c.row.day = d.row.day = '2026-11-02';
config.model = 'beta';
const f = store.begin(config, '测试连接');
f.row.day = '2026-11-02';
store.finish(b, tokens);
store.finish(a, tokens);
store.finish(a, tokens);
store.finish(e, tokens);
store.finish(d, null);
store.finish(c, tokens);
store.finish(f, parseUsage({ total_tokens: 25 }, false));
assert.equal(disk.size, 2);
assert.doesNotMatch([...disk.values()].join(''), /secret-key|private|8080|https:\/\//);
store = open();
const rows = store.range('', '2026-11-30');
assert.equal(rows.length, 5);
const names = new Map([['a', '新题库']]);
const report = (filters, dim, start = '2026-10-31') => usageReport(rows, start, '2026-11-02', filters, dim, names);
const all = report([], 0);
assert.equal(all.summary.calls, 6);
assert.equal(all.summary.reported, 5);
assert.equal(all.summary.total, 225);
assert.equal(all.summary.cacheBase, 168);
assert.equal(all.summary.cached, 80);
assert.deepEqual(all.days.map(d => d.total), [100, 0, 125]);
assert.equal(all.ranks[0].label, '新题库');
assert.ok(all.ranks.some(b => b.label === '同名（已删除）'));
assert.ok(all.ranks.some(b => b.label === '导入阶段'));
assert.equal(report(['bank:a', 'alpha', 'example.com', '单题解析'], 3).summary.total, 100);
assert.equal(report(['bank:a', 'beta'], 1).summary.calls, 0);
assert.equal(report([], 2, '2026-11-01').summary.total, 125);
assert.equal(report(['bank:a'], 0, '2026-11-01').summary.reported, 0);
assert.throws(() => readUsageMonth('[{}]', '2026-11'));
const history = Array.from({ length: 20000 }, (_, i) => ({
  ...rows[0], day: shiftUsageDay('2020-01-01', Math.floor(i / 10)), bank: 'bank:' + (i % 10)
}));
const long = usageReport(history, '', history.at(-1).day, [], 0, names);
assert.equal(long.days.length, 2000);
assert.equal(long.ranks.length, 10);
assert.equal(long.summary.calls, rows[0].calls * history.length);
assert.equal(usageReport(history, '', history.at(-1).day, ['bank:3'], 1, names).summary.calls, 2000 * rows[0].calls);
const path = 'files/misaka/ai_usage/2026-11.json';
disk.set(path, '{bad');
store = open();
const pending = store.begin(config, '测试连接');
pending.row.day = '2026-11-02';
store.finish(pending, tokens);
assert.equal(store.warning, true);
assert.equal(disk.get(path), '{bad');
const late = store.begin(config, '测试连接');
assert.ok(store.clear());
store.finish(late, tokens);
assert.equal(disk.size, 0);
fail = true;
store.finish(store.begin(config, '问 AI'), tokens);
assert.equal(store.warning, true);
assert.equal(disk.size, 0);
const backup = JSON.parse(read('resources/base/profile/backup_config.json'));
assert.ok(backup.excludes.some(s => s.endsWith('/files/misaka/ai_usage/')));
assert.doesNotMatch(read('ets/state/BackupFiles.ets'), /ai_usage/);
assert.match(read('ets/pages/DataManagerPage.ets'), /AiUsageStore.clear\(\)/);
console.log('AI usage: ALL PASS');
