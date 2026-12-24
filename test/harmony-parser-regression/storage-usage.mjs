// 存储统计纯逻辑自检（Node）：UTF-8 字节、容量格式化、路径归一、引用采集、无主与临时文件、AI 缓存按库统计
import assert from 'node:assert/strict';

const mod = await import(new URL('../../apps/harmony/entry/src/main/ets/state/StorageUsage.ts', import.meta.url));
const {
  ORPHAN_GRACE_MS,
  StorageFile,
  utf8Bytes,
  formatBytes,
  normalizePath,
  collectImagePaths,
  isTempName,
  pickOrphans,
  aiCacheUsageByBank,
  sumSizes
} = mod;

// 1. utf8Bytes 与 Buffer.byteLength 对齐（ASCII、中文、emoji、空串、孤立代理）
for (const sample of ['', 'abc123', '题库管理与缓存', '混合Text 123 😀🎉', 'a\u0080\u07ff\u0800\uffff😀', '\ud800x']) {
  assert.equal(utf8Bytes(sample), Buffer.byteLength(sample, 'utf8'), `utf8Bytes mismatch for ${JSON.stringify(sample)}`);
}

// 2. formatBytes 各边界
assert.equal(formatBytes(-10), '0 B');
assert.equal(formatBytes(0), '0 B');
assert.equal(formatBytes(NaN), '0 B');
assert.equal(formatBytes(512), '512 B');
assert.equal(formatBytes(1023), '1023 B');
assert.equal(formatBytes(1024), '1.0 KB');
assert.equal(formatBytes(Math.round(1.2 * 1024)), '1.2 KB');
assert.equal(formatBytes(Math.round(3.4 * 1024 * 1024)), '3.4 MB');
assert.equal(formatBytes(Math.round(1.1 * 1024 * 1024 * 1024)), '1.1 GB');

// 3. normalizePath 与 collectImagePaths
assert.equal(normalizePath('  /data//storage///question_assets/a.png  '), '/data/storage/question_assets/a.png');
assert.equal(normalizePath('file:///data/storage//b.png'), '/data/storage/b.png');
assert.equal(normalizePath('/data/cache/'), '/data/cache');

const refs = collectImagePaths([
  null,
  {
    banks: [
      {
        id: 'b1',
        questions: [
          { id: 'q1', images: [{ localPath: '/data//assets/a.png' }, { localPath: '' }] },
          { id: 'q2', images: [{ localPath: '   ' }] }
        ]
      }
    ],
    wrongBook: [
      { bankId: 'b1', question: { images: [{ localPath: 'file:///data/assets///b.jpg' }] } }
    ],
    cloud: {
      pending: [{ localPath: '/data/assets/cloud/sha1' }]
    }
  }
]);
assert.deepEqual(
  Array.from(refs).sort(),
  ['/data/assets/a.png', '/data/assets/b.jpg', '/data/assets/cloud/sha1']
);

// 4. pickOrphans：保留已引用、跳过宽限期内文件及 .tmp，返回到期无主文件
const now = 2_000_000_000_000;
const files = [
  new StorageFile('/data/assets//a.png', 100, now - ORPHAN_GRACE_MS * 2),
  new StorageFile('/data/assets/orphan_old.png', 250, now - ORPHAN_GRACE_MS),
  new StorageFile('/data/assets/orphan_fresh.png', 300, now - ORPHAN_GRACE_MS + 1),
  new StorageFile('/data/assets/orphan_future.png', 400, now + 5000),
  new StorageFile('/data/assets/cloud/abc.tmp', 500, now - ORPHAN_GRACE_MS * 5),
  new StorageFile('/data/assets/orphan_zero.png', 0, now - ORPHAN_GRACE_MS * 3)
];
const orphans = pickOrphans(files, refs, now, ORPHAN_GRACE_MS);
assert.deepEqual(orphans.map((f) => f.path), ['/data/assets/orphan_old.png', '/data/assets/orphan_zero.png']);
assert.equal(sumSizes(orphans), 250);

// 5. isTempName 正反例
assert.equal(isTempName('tmp_import_123.zip'), true);
assert.equal(isTempName('/data/misaka/tmp_export_999'), true);
assert.equal(isTempName('/data/misaka/tmp_backup_abc.zip'), true);
assert.equal(isTempName('/data/misaka/state.json.tmp'), true);
assert.equal(isTempName('/data/question_assets/cloud/sha.tmp'), true);
assert.equal(isTempName('state.json'), false);
assert.equal(isTempName('single_question_ai_cache.json'), false);
assert.equal(isTempName('/data/misaka/backup_tmp.json'), false);

// 6. aiCacheUsageByBank：多库统计 + 坏键忽略
const e1Key = JSON.stringify(['b1', 'q1', ['stem'], [], []]);
const e1Val = { bankId: 'b1', questionId: 'q1', updatedAt: 1, analysis: { summary: '解析文本' } };
const e2Key = JSON.stringify(['b2', 'q2', ['题干'], [], []]);
const e2Val = { bankId: 'b2', questionId: 'q2', updatedAt: 2, analysis: { summary: 'B2解析' } };
const c1Key = JSON.stringify(['b1', 'q1', ['stem']]);
const c1Val = [{ id: 't1', prompt: '为什么选A', reply: '因为...' }, { id: 't2', prompt: '再问', reply: '补充' }];
const c2Key = JSON.stringify(['b2', 'q2', ['题干']]);
const c2Val = [{ id: 't3', prompt: '问', reply: '答' }];

const aiRoot = {
  version: 1,
  entries: {
    [e1Key]: e1Val,
    [e2Key]: e2Val,
    badEntry: { bankId: '', questionId: 'q0' }
  },
  conversations: {
    [c1Key]: c1Val,
    [c2Key]: c2Val,
    'not-json': [{ id: 'x', prompt: 'p', reply: 'r' }],
    '["", "q"]': [{ id: 'y', prompt: 'p', reply: 'r' }],
    '["b1", "q9"]': []
  }
};
const usageMap = aiCacheUsageByBank(aiRoot);
assert.equal(usageMap.size, 2);
const b1Usage = usageMap.get('b1');
assert.equal(b1Usage.analyses, 1);
assert.equal(b1Usage.turns, 2);
assert.equal(
  b1Usage.bytes,
  utf8Bytes(e1Key) + utf8Bytes(JSON.stringify(e1Val)) + utf8Bytes(c1Key) + utf8Bytes(JSON.stringify(c1Val))
);
const b2Usage = usageMap.get('b2');
assert.equal(b2Usage.analyses, 1);
assert.equal(b2Usage.turns, 1);
assert.equal(
  b2Usage.bytes,
  utf8Bytes(e2Key) + utf8Bytes(JSON.stringify(e2Val)) + utf8Bytes(c2Key) + utf8Bytes(JSON.stringify(c2Val))
);
assert.equal(aiCacheUsageByBank(null).size, 0);

console.log('STORAGE_USAGE_PASS');
