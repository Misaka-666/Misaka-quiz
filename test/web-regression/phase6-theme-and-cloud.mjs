// 运行：node test/web-regression/phase6-theme-and-cloud.mjs
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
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
const WebTheme = require(path.join(repoRoot, 'apps/web/js/web-theme-appearance-p6.js'));
const WebCloud = require(path.join(repoRoot, 'apps/web/js/web-cloud-sync-p6.js'));
const Adapter = globalThis.MisakaStateAdapter;
const Models = globalThis.MisakaCore.load('domain/Models');
const CloudCodec = WebCloud.CloudCodec;
const CloudQueueMod = WebCloud.CloudQueueMod;

function sha256File(fp) {
  return crypto.createHash('sha256').update(fs.readFileSync(fp)).digest('hex');
}

function readHarmonyColors(relPath) {
  const obj = JSON.parse(fs.readFileSync(path.join(repoRoot, relPath), 'utf8'));
  const map = {};
  for (const item of obj.color) map[item.name] = item.value.toUpperCase();
  return map;
}

// =========================================================================
// 1. 三套主题（light / dark / eye_care）21 个核心颜色令牌与鸿蒙源文件 100% 一致
// =========================================================================
{
  const hLight = readHarmonyColors('apps/harmony/entry/src/main/resources/base/element/color.json');
  const hDark = readHarmonyColors('apps/harmony/entry/src/main/resources/dark/element/color.json');
  const hEye = WebTheme.EyeCareColors;

  const mapPairs = [
    ['startBg', 'start_window_background'],
    ['blue', 'misaka_primary'],
    ['blue2', 'misaka_primary_soft'],
    ['onBrand', 'misaka_on_brand'],
    ['onBrandSub', 'misaka_on_brand_sub'],
    ['bg', 'misaka_bg'],
    ['card', 'misaka_card'],
    ['ink', 'misaka_text'],
    ['muted', 'misaka_text_sub'],
    ['textTertiary', 'misaka_text_tertiary'],
    ['textDisabled', 'misaka_text_disabled'],
    ['surfaceMuted', 'misaka_muted'],
    ['line', 'misaka_border'],
    ['green', 'misaka_green'],
    ['green2', 'misaka_green_soft'],
    ['red', 'misaka_red'],
    ['red2', 'misaka_red_soft'],
    ['amber', 'misaka_amber'],
    ['amber2', 'misaka_amber_soft'],
    ['warn', 'misaka_warn'],
    ['accentPurple', 'misaka_accent_purple']
  ];
  assert.equal(mapPairs.length, 21, '应校验全部 21 个核心语义色令牌');

  for (const [webKey, hKey] of mapPairs) {
    assert.equal(WebTheme.THEME_TOKENS.light[webKey].toUpperCase(), hLight[hKey], `light.${webKey} 必须对齐鸿蒙 ${hKey}`);
    assert.equal(WebTheme.THEME_TOKENS.dark[webKey].toUpperCase(), hDark[hKey], `dark.${webKey} 必须对齐鸿蒙 ${hKey}`);
  }

  const eyePairs = [
    ['blue', 'PRIMARY'], ['blue2', 'PRIMARY_SOFT'], ['onBrand', 'ON_BRAND'], ['onBrandSub', 'ON_BRAND_SUB'],
    ['bg', 'BG'], ['card', 'CARD'], ['ink', 'TEXT'], ['muted', 'TEXT_SUB'],
    ['textTertiary', 'TEXT_TERTIARY'], ['textDisabled', 'TEXT_DISABLED'], ['surfaceMuted', 'MUTED'],
    ['line', 'BORDER'], ['green', 'GREEN'], ['green2', 'GREEN_SOFT'], ['red', 'RED'], ['red2', 'RED_SOFT'],
    ['amber', 'AMBER'], ['amber2', 'AMBER_SOFT'], ['warn', 'WARN'], ['accentPurple', 'ACCENT_PURPLE'], ['action', 'ACTION']
  ];
  assert.equal(eyePairs.length, 21);
  for (const [webKey, hKey] of eyePairs) {
    assert.equal(WebTheme.THEME_TOKENS.eye_care[webKey].toUpperCase(), hEye[hKey].toUpperCase(), `eye_care.${webKey} 必须对齐 EyeCareColors.${hKey}`);
  }

  // styles.css 中三套 data-theme 区块色值完整
  const stylesCss = fs.readFileSync(path.join(repoRoot, 'apps/web/styles.css'), 'utf8');
  assert.ok(stylesCss.includes(':root[data-theme="light"]'));
  assert.ok(stylesCss.includes(':root[data-theme="dark"]'));
  assert.ok(stylesCss.includes(':root[data-theme="eye_care"]'));
  assert.ok(stylesCss.includes('--bg:#0E1627') && stylesCss.includes('--card:#17233D'));
  assert.ok(stylesCss.includes('--bg:#EDE5DA') && stylesCss.includes('--card:#FAF7F0') && stylesCss.includes('--blue:#265759'));
  console.log('[PASS] 1. 三主题（light/dark/eye_care）全部 21 个核心令牌与鸿蒙 100% 一致');
}

// =========================================================================
// 2. 版本一致性校验（app.js / index.html / CHANGELOG.md 首行完全一致）
// =========================================================================
{
  const appJs = fs.readFileSync(path.join(repoRoot, 'apps/web/app.js'), 'utf8');
  const html = fs.readFileSync(path.join(repoRoot, 'apps/web/index.html'), 'utf8');
  const changelog = fs.readFileSync(path.join(repoRoot, 'CHANGELOG.md'), 'utf8');

  const verMatch = appJs.match(/const APP_VERSION\s*=\s*'([^']+)'/);
  assert.ok(verMatch, 'app.js 必须定义 APP_VERSION');
  const fullVer = verMatch[1];
  const verTag = (fullVer.match(/v\d+\.\d+\.\d+-web/) || [])[0];
  assert.ok(verTag, `APP_VERSION 应包含 vX.Y.Z-web，实际：${fullVer}`);
  assert.ok(html.includes(`<title>Misaka Quiz - ${fullVer}</title>`), 'index.html <title> 必须与 APP_VERSION 完全一致');
  assert.ok(html.includes(`<h2 id="home-version-label">${fullVer}</h2>`), 'index.html #home-version-label 必须与 APP_VERSION 完全一致');

  const webFirstRow = changelog.match(/\|\s*`(v\d+\.\d+\.\d+-web)`\s*\|/);
  assert.ok(webFirstRow, 'CHANGELOG.md 必须包含 Web 版本表格行');
  assert.equal(webFirstRow[1], verTag, `CHANGELOG.md 首行 Web 版本(${webFirstRow[1]}) 必须等于 ${verTag}`);
  assert.ok(html.includes('./js/web-theme-appearance-p6.js'));
  assert.ok(html.includes('./js/web-cloud-sync-p6.js'));
  assert.ok(html.includes('misaka_web_theme_fast'), 'index.html <head> 应内置防 FOUC 主题首屏读取脚本');
  console.log('[PASS] 2. 版本一致性校验（app.js / index.html / CHANGELOG.md 首行完全对齐）');
}

// =========================================================================
// 3. 3 张重绘版 Misaka WebP 素材存在且字节哈希与鸿蒙源文件完全一致
// =========================================================================
{
  for (const name of ['illus_splash.webp', 'illus_splash_wide.webp', 'illus_me.webp']) {
    const src = path.join(repoRoot, 'apps/harmony/entry/src/main/resources/base/media', name);
    const dst = path.join(repoRoot, 'apps/web/media', name);
    assert.ok(fs.existsSync(dst), `缺少 Web 素材：${name}`);
    assert.equal(sha256File(dst), sha256File(src), `${name} SHA-256 必须与鸿蒙源文件逐字节一致`);
  }
  console.log('[PASS] 3. 3 张重绘版 Misaka WebP 素材字节哈希与鸿蒙源文件完全一致');
}

// =========================================================================
// 4. Web ↔ 鸿蒙双客户端云同步 V4 联调（含并发错题、跨端续答、丢包幂等、换号拒绝与题图 SHA-256）
// =========================================================================
{
  // 内存 V4 同步服务端（精确模拟 apps/sync/main.go 的 commit/receipt/pull/images 语义）
  class MemorySyncServer {
    constructor() {
      this.head = 0;
      this.docs = new Map();       // key -> { value, version }
      this.receipts = new Map();   // opId -> version
      this.images = new Map();     // sha256 -> Uint8Array
      this.dropNextReply = false;
    }
    commit(batch) {
      if (this.receipts.has(batch.ID)) {
        return { status: 200, Version: this.receipts.get(batch.ID), ID: batch.ID };
      }
      if (batch.Base !== this.head) {
        return { status: 409 };
      }
      for (const c of batch.Changes) {
        this.head += 1;
        this.docs.set(c.Key, { value: JSON.parse(JSON.stringify(c.Value)), version: this.head });
      }
      this.receipts.set(batch.ID, this.head);
      if (this.dropNextReply) {
        this.dropNextReply = false;
        throw new Error('模拟提交成功后回执丢包');
      }
      return { status: 200, Version: this.head, ID: batch.ID };
    }
    pull(since) {
      const changes = [];
      for (const [k, row] of this.docs.entries()) {
        if (row.version > since) {
          changes.push({ Key: k, Value: JSON.parse(JSON.stringify(row.value)), version: row.version });
        }
      }
      changes.sort((a, b) => a.version - b.version);
      const p = new CloudCodec.Page();
      p.Head = this.head;
      p.Next = this.head;
      p.Changes = changes.map(x => new CloudCodec.Change(x.Key, x.Value));
      return p;
    }
  }

  const srv = new MemorySyncServer();

  // 初始化两套独立客户端：Web 端（经过 WebCloud 投影转换）与 鸿蒙端（直接驱动规范 Doc）
  const webState = {
    banks: [],
    activeBankId: '',
    wrongBook: {},
    favorites: {},
    crossPlatformMeta: { favoriteQuestions: {} },
    slashedQuestions: [],
    pendingNotes: [],
    records: [],
    practiceSequentialProgress: {},
    completedPracticeIds: [],
    practiceSession: null,
    savedPractices: [],
    settings: { appearance: { themeMode: 'dark' } }
  };
  Adapter.ensureExtendedState(webState);

  let harmonyDoc = {
    banks: [],
    wrongBook: [],
    favoriteQuestions: [],
    slashedQuestions: [],
    studyRecords: [],
    pendingNotes: [],
    practiceSequentialProgress: {},
    completedPracticeIds: [],
    savedPractices: [],
    practiceSession: {}
  };

  const makeJournal = (device) => {
    const j = new CloudCodec.Journal();
    j.url = 'https://sync.misaka.example';
    j.userId = 'a'.repeat(32);
    j.username = 'misaka';
    j.device = device;
    return j;
  };

  const makeIo = (onSave) => ({
    save: (data, _j, apply) => { if (apply) onSave(data); return true; },
    flush: () => true,
    async push(batch) {
      const res = srv.commit(batch);
      return res.status === 409 ? -1 : res.Version;
    },
    async pull(cursor) {
      return srv.pull(cursor);
    }
  });

  const webQueue = new CloudQueueMod.CloudQueue(
    WebCloud.webStateToCloudDoc(webState),
    makeJournal('1111111111111111'),
    makeIo((doc) => WebCloud.applyCloudDocToWebState(webState, doc)),
    false
  );
  const harmonyQueue = new CloudQueueMod.CloudQueue(
    harmonyDoc,
    makeJournal('2222222222222222'),
    makeIo((doc) => { harmonyDoc = doc; }),
    false
  );

  // (a) Web 端新建 10 题题库 + 收藏 + 斩题 + 待做笔记 + 错题，上传后鸿蒙端拉取验证
  const qs = [];
  for (let i = 1; i <= 10; i++) {
    qs.push({
      id: `q_${i}`, number: String(i), type: 'single', question: `同步测试题${i}`,
      options: [{ key: 'A', text: '选项A', analysis: 'A理由' }, { key: 'B', text: '选项B', analysis: '' }],
      answer: ['A'], analysis: `解析${i}`
    });
  }
  webState.banks.push({ id: 'bank_sync_1', name: '云同步药理库', groupName: '临床', questions: qs });
  webState.activeBankId = 'bank_sync_1';
  webState.favorites['bank_sync_1'] = ['q_1'];
  webState.slashedQuestions.push({ bankId: 'bank_sync_1', questionKey: 'q_9', slashedAt: 1000 });
  webState.pendingNotes.push({ bankId: 'bank_sync_1', questionId: 'q_2', addedAt: 1000 });
  webState.wrongBook['bank_sync_1'] = [{
    id: 'q_1', wrongCount: 1, rightCount: 0, reviewRightCount: 0, streakCorrectCount: 0,
    status: '未掌握', lastAnswer: ['B'], source: 'web', timestamp: 1000, lastWrongAt: 1000
  }];

  webQueue.capture(WebCloud.webStateToCloudDoc(webState));
  await webQueue.run();
  await harmonyQueue.run();

  assert.equal(harmonyDoc.banks.length, 1);
  assert.equal(harmonyDoc.favoriteQuestions.length, 1);
  assert.equal(harmonyDoc.slashedQuestions.length, 1);
  assert.equal(harmonyDoc.pendingNotes.length, 1);
  assert.equal(harmonyDoc.wrongBook.length, 1);
  assert.equal(webState.settings.appearance.themeMode, 'dark', '云同步绝不覆盖本机外观设置');

  // (b) 双端离线并发做同一道错题 q_1：Web 端答错 +1（wrongCount 1->2），鸿蒙端答对 +1（rightCount 0->1）
  webState.wrongBook['bank_sync_1'][0].wrongCount = 2;
  webState.wrongBook['bank_sync_1'][0].timestamp = 2000;
  webQueue.capture(WebCloud.webStateToCloudDoc(webState));

  harmonyDoc = JSON.parse(JSON.stringify(harmonyDoc));
  harmonyDoc.wrongBook[0].rightCount = 1;
  harmonyDoc.wrongBook[0].reviewRightCount = 1;
  harmonyDoc.wrongBook[0].streakCorrectCount = 1;
  harmonyDoc.wrongBook[0].timestamp = 2500;
  harmonyQueue.capture(harmonyDoc);

  await webQueue.run();     // Web 先提交 wrongCount=2
  await harmonyQueue.run(); // 鸿蒙遇 409 拉取后 mergeWrong 累加 rightCount=1 & wrongCount=2 再回传
  await webQueue.run();     // Web 拉取最终合并结果

  assert.equal(webState.wrongBook['bank_sync_1'][0].wrongCount, 2, '并发错题合并应保留 Web 端新增错次');
  assert.equal(webState.wrongBook['bank_sync_1'][0].rightCount, 1, '并发错题合并应保留鸿蒙端新增对次');

  // (c) 鸿蒙端练习答到第 3/10 题上传 -> Web 端拉取后接着答到第 6/10 题回传，并测试回执丢包幂等重发
  harmonyDoc = JSON.parse(JSON.stringify(harmonyDoc));
  const sessionId = 'sess_cross_device_1';
  const hQs = harmonyDoc.banks[0].questions;
  const hKeys = hQs.map(q => `bank_sync_1#${q.id}`);
  const hBanks = {};
  hKeys.forEach(k => { hBanks[k] = 'bank_sync_1'; });
  harmonyDoc.practiceSession = {
    version: 1,
    sessionId, revision: 'rev_1', title: '云同步药理库', scopeType: 'BANK', scopeValue: 'bank_sync_1',
    sequentialBankId: '', mode: 'instant_feedback', index: 2, currentIndex: 2, instantMode: true, batchSize: 5, reciteMode: false,
    shuffleEnabled: false, sessionSeed: 7, transferred: false, elapsedMs: 1000, startedAt: 3000, lastActiveAt: 3100, isCurrent: true,
    keys: hKeys, banks: hBanks, questions: hQs, drafts: {},
    resultKeys: [hKeys[0], hKeys[1], hKeys[2]],
    results: {
      answered: 3, correct: 3, wrong: 0,
      questionResults: [0, 1, 2].map(i => ({ questionId: `q_${i + 1}`, userAnswer: ['A'], userBlankAnswers: [], correct: true, autoScored: true, revealed: false, selfGraded: false, score: 1, fullScore: 1 }))
    }
  };
  harmonyQueue.capture(harmonyDoc);
  await harmonyQueue.run();
  await webQueue.run();

  assert.ok(webState.practiceSession || webState.savedPractices.length > 0, 'Web 端应收到鸿蒙练习现场');
  const pulledSess = webState.practiceSession || webState.savedPractices.find(s => s.sessionId === sessionId);
  assert.equal(pulledSess.currentIndex, 2);
  assert.equal(Object.keys(pulledSess.submittedMap).length, 3);

  // Web 端接着答到第 6/10 题，并模拟首次提交回执丢包
  webState.practiceSession = pulledSess;
  webState.savedPractices = webState.savedPractices.filter(s => s.sessionId !== sessionId);
  pulledSess.currentIndex = 5;
  pulledSess.revision = 'rev_2';
  pulledSess.lastActiveAt = 4000;
  for (let i = 3; i < 6; i++) {
    pulledSess.submittedMap[hKeys[i]] = { questionId: `q_${i + 1}`, userAnswer: ['A'], correct: true, autoScored: true, revealed: false, selfGraded: false, score: 1, fullScore: 1 };
  }
  webQueue.capture(WebCloud.webStateToCloudDoc(webState));
  const headBeforeDrop = srv.head;
  srv.dropNextReply = true;
  let droppedErr = null;
  try { await webQueue.run(); } catch (e) { droppedErr = e; }
  assert.ok(droppedErr, '模拟丢包应抛出网络异常');
  const headAfterCommit = srv.head;
  assert.ok(headAfterCommit > headBeforeDrop, '服务端已提交落盘');

  // 网络恢复重试同一批次 ID：服务端按 receipt 幂等返回原版本号，head 不应重复递增！
  await webQueue.run();
  assert.equal(srv.head, headAfterCommit, '同批次 ID 重发必须幂等去重，绝不重复写入');
  await harmonyQueue.run();
  const remoteOnHarmony = harmonyDoc.practiceSession && harmonyDoc.practiceSession.sessionId === sessionId
    ? harmonyDoc.practiceSession
    : harmonyDoc.savedPractices.find(s => s.sessionId === sessionId);
  assert.ok(remoteOnHarmony, '鸿蒙端应同步收到 Web 最新练习进度');
  assert.equal(remoteOnHarmony.index, 5);
  assert.equal(remoteOnHarmony.resultKeys.length, 6);

  // (d) 删库孤儿笔记清理：Web 离线新增 note:q_5，同时鸿蒙删掉整个 bank_sync_1
  webState.pendingNotes.push({ bankId: 'bank_sync_1', questionId: 'q_5', addedAt: 5000 });
  webQueue.capture(WebCloud.webStateToCloudDoc(webState));

  harmonyDoc = JSON.parse(JSON.stringify(harmonyDoc));
  harmonyDoc.banks = [];
  harmonyDoc.pendingNotes = [];
  harmonyDoc.practiceSession = {};
  harmonyQueue.capture(harmonyDoc);
  await harmonyQueue.run();
  try {
    await webQueue.run();
  } catch (e) {
    assert.match(e.message, /冲突/, '正在练习的题库被云端删除时应进入冲突待处理态');
  }
  // 触发 bank 删库冲突时，选择采用云端删库并清理孤儿笔记
  while (webQueue.journal.conflicts.length > 0) {
    webQueue.resolve(true);
  }
  await webQueue.run();
  assert.equal(webState.pendingNotes.length, 0, '删库后孤儿待做笔记必须自动清理');

  // (e) 换号拦截与换服务器拦截
  const otherUserLogin = makeJournal('3333333333333333');
  otherUserLogin.userId = 'b'.repeat(32);
  assert.throws(() => CloudQueueMod.resumeAccount(webQueue.journal, otherUserLogin, false), /其他账号/);
  const otherHostLogin = makeJournal('4444444444444444');
  otherHostLogin.url = 'https://other.example.com';
  assert.throws(() => CloudQueueMod.resumeAccount(webQueue.journal, otherHostLogin, false), /其他账号/);

  // (f) WebCloudTransport SHA-256 题图去重上传/下载 + 错误码对齐（401 / 429 / 400 note / 409）
  const imgBytes = new Uint8Array([0x89, 0x50, 0x4E, 0x47, 1, 2, 3, 4]);
  const expectedSha = await WebCloud.sha256Hex(imgBytes);
  const dataUri = 'data:image/png;base64,' + Buffer.from(imgBytes).toString('base64');
  const uploadedImgs = new Map();
  let headCount = 0;
  let putCount = 0;

  const mockFetch = async (url, init = {}) => {
    const m = (init.method || 'GET').toUpperCase();
    if (url.endsWith('/v1/login')) {
      return { status: 200, async json() { return { Token: 'f'.repeat(64), Device: '1234567890abcdef', UserID: 'a'.repeat(32), Username: 'misaka', LegacyOwner: false }; } };
    }
    if (url.includes('/v1/images/')) {
      const sha = url.split('/v1/images/')[1];
      if (m === 'HEAD') { headCount++; return { status: uploadedImgs.has(sha) ? 204 : 404 }; }
      if (m === 'PUT') { putCount++; uploadedImgs.set(sha, new Uint8Array(init.body)); return { status: 204 }; }
      if (m === 'GET') { return { status: 200, async arrayBuffer() { return uploadedImgs.get(sha).buffer; } }; }
    }
    if (url.endsWith('/v1/commit')) {
      const b = JSON.parse(init.body);
      assert.equal(b.Changes[0].Value.images[0].localPath, expectedSha, '上传 JSON 中的 localPath 必须替换为 SHA-256');
      return { status: 200, async json() { return { Version: 1, ID: b.ID }; } };
    }
    if (url.includes('/v1/pull')) {
      return { status: 200, async json() { return { Head: 1, Next: 1, Changes: [{ Key: 'bank:img1', Value: { images: [{ localPath: expectedSha }] } }] }; } };
    }
    return { status: 404 };
  };

  const tj = makeJournal('');
  tj.url = 'https://sync.misaka.example';
  const trans = new WebCloud.WebCloudTransport(tj, mockFetch);
  await trans.login(tj, 'misaka', 'strong-password-1234');
  const imgBatch = new CloudCodec.Batch();
  imgBatch.Base = 0;
  imgBatch.Changes = [new CloudCodec.Change('bank:img1', { images: [{ localPath: dataUri }] })];
  const ver = await trans.push(imgBatch);
  assert.equal(ver, 1);
  assert.equal(headCount, 1);
  assert.equal(putCount, 1);
  const pulled = await trans.pull(0);
  const imgDataUrl = String(pulled.Changes[0].Value.images[0].localPath);
  assert.ok(imgDataUrl.startsWith('data:image/png;base64,'), '下载题图校验 SHA-256 后应还原为可渲染图片引用');
  assert.equal(trans.assetMetaByDataUrl.get(imgDataUrl)?.sha256, expectedSha, '下载题图必须记录 sha256 元数据防存储管理误判无主');
  // 再次拉取同一 SHA 题图必须命中 MisakaWebStorage 本地缓存，不再重复发起 HTTP GET
  let secondGetCount = 0;
  const cachedTrans = new WebCloud.WebCloudTransport(tj, async (url, init = {}) => {
    if ((init.method || 'GET').toUpperCase() === 'GET' && url.includes('/v1/images/')) {
      secondGetCount++;
    }
    return mockFetch(url, init);
  });
  const pulled2 = await cachedTrans.pull(0);
  assert.equal(pulled2.Changes[0].Value.images[0].localPath, imgDataUrl);
  assert.equal(secondGetCount, 0, '已缓存 SHA-256 题图二次拉取必须命中本地缓存，0 次重复 HTTP GET');

  // 批量模式云端快照恢复必须补齐 submittedGroups
  const batchRestored = WebCloud.cloudSessionDocToWeb({
    version: 1, sessionId: 'batch_sync_1', revision: 'r1', mode: 'batch_review',
    index: 0, batchGroupSize: 2, batchSubmitted: true,
    keys: ['b1#q1', 'b1#q2', 'b1#q3'],
    banks: { 'b1#q1': 'b1', 'b1#q2': 'b1', 'b1#q3': 'b1' },
    questions: [
      Models.questionToJson(new Models.Question('q1', Models.QuestionType.SINGLE, 'Q1')),
      Models.questionToJson(new Models.Question('q2', Models.QuestionType.SINGLE, 'Q2')),
      Models.questionToJson(new Models.Question('q3', Models.QuestionType.SINGLE, 'Q3'))
    ],
    drafts: {},
    resultKeys: ['b1#q1'],
    results: { questionResults: [{ questionId: 'q1', userAnswer: ['A'], correct: true }] }
  });
  assert.equal(batchRestored.submittedGroups[0], true, '批量练习云端快照恢复应标记第 0 组已提交');
  assert.equal(batchRestored.submittedGroups[1], undefined);

  // 401 -> CloudAuthError, 429 -> 限流提示, 400 note -> 升级服务提示, 409 commit -> -1
  const errTrans = (status) => new WebCloud.WebCloudTransport(tj, async () => ({ status }));
  await assert.rejects(() => errTrans(401).pull(0), (e) => e instanceof CloudCodec.CloudAuthError);
  await assert.rejects(() => errTrans(429).pull(0), /60 秒/);
  const noteBatch = new CloudCodec.Batch();
  noteBatch.Changes = [new CloudCodec.Change('note:b1:q1', { bankId: 'b1', questionId: 'q1', addedAt: 1 })];
  await assert.rejects(() => errTrans(400).push(noteBatch), /升级同步服务/);
  assert.equal(await errTrans(409).push(noteBatch), -1);

  // (f2) 真实鸿蒙 StudyRecord（含 questionResults 与多空填空）双向云同步回归（防 qr.correctAnswer.slice / q.answer.slice 崩溃）
  {
    const hqRec = new Models.Question('q_rec_1', Models.QuestionType.SINGLE, '云同步学习记录测试题');
    hqRec.options = [new Models.Option('A', '甲', ''), new Models.Option('B', '乙', '')];
    hqRec.answer = ['A'];
    const hRec = new Models.StudyRecord('rec_harmony_1', '生理学', 'PRACTICE', '顺序练习', 1, 1, 1700000100000);
    hRec.bankId = 'bank_rec_1';
    hRec.durationSeconds = 45;
    hRec.earnedScore = 1;
    hRec.totalScore = 1;
    const hQr = new Models.StudyQuestionResult(hqRec, ['A'], true, 'A');
    hQr.earnedScore = 1;
    hQr.maxScore = 1;
    hQr.sourceBankId = 'bank_rec_1';
    hQr.sourceBankName = '生理学';
    hRec.questionResults.push(hQr);

    const hBankRec = new Models.QuizBank('bank_rec_1', '生理学', '未分组');
    hBankRec.questions.push(hqRec);

    const cloudDocFromHarmony = {
      banks: [Models.bankToJson(hBankRec)],
      wrongBook: [],
      favoriteQuestions: [],
      slashedQuestions: [],
      studyRecords: [Models.studyRecordToJson(hRec)],
      pendingNotes: [],
      practiceSequentialProgress: {},
      completedPracticeIds: [],
      savedPractices: [],
      practiceSession: {}
    };

    const targetWebState = { banks: [], wrongBook: {}, favorites: {}, records: [], settings: {} };
    WebCloud.applyCloudDocToWebState(targetWebState, cloudDocFromHarmony);
    assert.equal(targetWebState.records.length, 1);
    assert.equal(targetWebState.records[0].id, 'rec_harmony_1');
    assert.equal(targetWebState.records[0].details.length, 1);
    assert.deepEqual(targetWebState.records[0].details[0].answer, ['A']);
    assert.deepEqual(targetWebState.records[0].details[0].chosen, ['A']);
    assert.equal(targetWebState.records[0].details[0].questionId, 'q_rec_1');

    // Web 回推到云端再由鸿蒙 parseStudyRecord 解析，必须无异常且字段完整
    const pushedDoc = WebCloud.webStateToCloudDoc(targetWebState);
    assert.equal(pushedDoc.studyRecords.length, 1);
    const reparsed = Models.parseStudyRecord(pushedDoc.studyRecords[0]);
    assert.ok(reparsed && reparsed.questionResults.length === 1);
    assert.deepEqual(reparsed.questionResults[0].question.answer, ['A']);
    assert.deepEqual(reparsed.questionResults[0].userAnswer, ['A']);

    // 校验 Web 练习快照包含鸿蒙 PracticeSessionCore.restoreSnapshot 必填字段
    const sampleSession = {
      sessionId: 'sess_interop_1',
      revision: 'rev1',
      title: '生理学',
      scopeType: 'BANK',
      scopeValue: 'bank_rec_1',
      currentIndex: 0,
      instantMode: true,
      batchSize: 10,
      sessionSeed: 42,
      startedAt: 1700000100000,
      lastActiveAt: 1700000200000,
      keys: ['bank_rec_1#q_rec_1'],
      banks: { 'bank_rec_1#q_rec_1': 'bank_rec_1' },
      questions: [Adapter.harmonyQuestionToWeb(hqRec, 0)],
      draftAnswers: {},
      submittedMap: {
        'bank_rec_1#q_rec_1': {
          questionId: 'q_rec_1',
          sourceBankId: 'bank_rec_1',
          sourceBankName: '生理学',
          userAnswer: ['A'],
          correct: true,
          score: 1,
          fullScore: 1
        }
      }
    };
    const snapDoc = WebCloud.webSessionToCloudDoc(sampleSession);
    assert.equal(snapDoc.sourceLabel, '生理学');
    assert.equal(snapDoc.batchGroupSize, 10);
    assert.equal(snapDoc.batchGroupStartIndex, 0);
    assert.equal(snapDoc.optionShuffleSeed, 42);
    assert.equal(snapDoc.results.id, 'draft');
    assert.ok(Models.parseStudyRecord(snapDoc.results)?.questionResults.length === 1, '练习快照 results 必须可被鸿蒙 parseStudyRecord 解析');
  }

  // (g) 首页云同步按钮文案/状态机与时间格式化（对齐鸿蒙 Index.ets）
  assert.equal(WebCloud.DEFAULT_CLOUD_URL, 'https://quiz.misaka.fan');
  assert.equal(WebCloud.getCloudButtonLabel({ enabled: false, signedIn: false }), '开启同步');
  assert.equal(WebCloud.getCloudButtonLabel({ enabled: true, signedIn: false }), '重新登录');
  assert.equal(WebCloud.getCloudButtonLabel({ enabled: true, signedIn: true, busy: true }), '同步中');
  assert.equal(WebCloud.getCloudButtonLabel({ enabled: true, signedIn: true, conflicts: 1 }), '处理冲突');
  assert.equal(WebCloud.getCloudButtonLabel({ enabled: true, signedIn: true, failure: '网络失败' }), '重试');
  assert.equal(WebCloud.getCloudButtonLabel({ enabled: true, signedIn: true, checkVisible: true, pending: 0 }), '✓ 同步');
  assert.equal(WebCloud.getCloudButtonLabel({ enabled: true, signedIn: true, checkVisible: true, pending: 2 }), '同步');
  assert.equal(WebCloud.getCloudButtonLabel({ enabled: true, signedIn: true }), '同步');
  assert.equal(WebCloud.formatLastSyncTime(0), '尚未同步');
  const nowSameDay = new Date(2026, 11, 24, 15, 30, 0).getTime();
  const tsSameDay = new Date(2026, 11, 24, 9, 5, 0).getTime();
  const tsOtherDay = new Date(2026, 11, 20, 8, 7, 0).getTime();
  assert.equal(WebCloud.formatLastSyncTime(tsSameDay, nowSameDay), '上次 09:05');
  assert.equal(WebCloud.formatLastSyncTime(tsOtherDay, nowSameDay), '12月20日 08:07');
  assert.match(WebCloud.getCloudStatusText({ enabled: false }), /未开启/);
  assert.match(WebCloud.getCloudStatusText({ enabled: true, signedIn: false, username: 'misaka', pending: 2 }), /同步已暂停.*misaka.*待同步 2 项/);
  assert.match(WebCloud.getCloudStatusText({ enabled: true, signedIn: true, conflicts: 1 }), /有冲突待处理/);

  console.log('[PASS] 4. Web↔鸿蒙双客户端云同步 V4 联调与首页按钮状态机对齐');
}

// =========================================================================
// 5. Go 服务端 CORS 代码校验、misaka-v2.css 零硬编码白底 & 鸿蒙零改动终检
// =========================================================================
{
  const goMain = fs.readFileSync(path.join(repoRoot, 'apps/sync/main.go'), 'utf8');
  assert.ok(goMain.includes('SYNC_CORS_ORIGIN') && goMain.includes('Access-Control-Allow-Origin') && goMain.includes('http.MethodOptions'));
  const goTest = fs.readFileSync(path.join(repoRoot, 'apps/sync/main_test.go'), 'utf8');
  assert.ok(goTest.includes('func TestCORS'));
  const caddy = fs.readFileSync(path.join(repoRoot, 'apps/sync/Caddyfile'), 'utf8');
  assert.ok(caddy.includes('file_server'));

  const cssText = fs.readFileSync(path.join(repoRoot, 'apps/web/css/misaka-v2.css'), 'utf8');
  assert.ok(!/#fff(?:fff)?\b/i.test(cssText), 'misaka-v2.css 严禁硬编码 #fff 白底');

  if (process.env.SKIP_HARMONY_GIT_CLEAN !== '1') {
    const harmonyDiff = execSync('git status --porcelain apps/harmony test/harmony-parser-regression', { cwd: repoRoot, encoding: 'utf8' }).trim();
    assert.equal(harmonyDiff, '', `严禁改动鸿蒙端目录，检测到改动：\n${harmonyDiff}`);
  }
  console.log('[PASS] 5. Go CORS 补齐 / CSS 零白底约束 / 鸿蒙目录零改动终检');
}

console.log('ALL PHASE 6 TESTS PASSED!');
