import { diagnostics, revisionTag, logReport } from '../../apps/harmony/entry/src/main/ets/state/Diagnostics.ts';
// node --import ./test/harmony-parser-regression/ts-node.mjs test/harmony-parser-regression/repository.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { stripTypeScriptTypes } from 'node:module';
import * as notes from '../../apps/harmony/entry/src/main/ets/state/PendingNotes.ts';
import * as data from '../../apps/harmony/entry/src/main/ets/state/PracticeData.ts';
import * as retention from '../../apps/harmony/entry/src/main/ets/state/PracticeRetention.ts';
import * as models from '../../apps/harmony/entry/src/main/ets/domain/Models.ts';
import * as practice from '../../apps/harmony/entry/src/main/ets/state/PracticeSessionCore.ts';
import * as exam from '../../apps/harmony/entry/src/main/ets/state/ExamSessionCore.ts';
import * as groups from '../../apps/harmony/entry/src/main/ets/state/BankGroups.ts';
import * as wrong from '../../apps/harmony/entry/src/main/ets/state/WrongBookOps.ts';
import * as judgeRepair from '../../apps/harmony/entry/src/main/ets/state/JudgeResultRepair.ts';
import { Journal } from '../../apps/harmony/entry/src/main/ets/state/CloudCodec.ts';
import { CloudQueue } from '../../apps/harmony/entry/src/main/ets/state/CloudQueue.ts';

const base = new URL('../../apps/harmony/entry/src/main/ets/state/', import.meta.url);
function loadEts(name, dependencies, exported) {
  Object.assign(dependencies, {diagnostics, revisionTag, StoreResult: class {result='完成'}});
  const source = fs.readFileSync(new URL(name, base), 'utf8')
    .replace(/^import[\s\S]*?;\r?\n/gm, '').replace(/^export /gm, '');
  return Function(...Object.keys(dependencies), `${stripTypeScriptTypes(source)}\nreturn {${exported.join(',')}};`)(...Object.values(dependencies));
}

const memory = new Map();
let failSave = false;
const FileStore = {
  readJson(dir) { return memory.has(dir) ? structuredClone(memory.get(dir)) : null; },
  writeTextAtomic(dir, _name, text) { if (failSave) return false; memory.set(dir, JSON.parse(text)); return true; }
};
class AppSettings { static load() { return new AppSettings(); } practiceReciteModeEnabled = false; practiceOptionShuffleEnabled = true; }
const { CloudSync } = loadEts('CloudSync.ets', { FileStore, Journal, CloudQueue, fileIo: {accessSync: () => false} }, ['CloudSync']);
const { QuizRepository } = loadEts('QuizRepository.ets', {
  CloudSync,
  AiUsageStore: { init() {} },
  createProfileBook: () => ({}),
  ...notes, ...data, ...retention, ...models, ...practice, ...exam, ...wrong, ...groups, ...judgeRepair, FileStore, AppSettings,
  promptAction: { showToast() {} }
}, ['QuizRepository']);

function bank(id = 'bank') {
  const b = new models.QuizBank(id, '测试题库');
  for (let i = 0; i < 3; i++) {
    const q = new models.Question(`q${i}`, models.QuestionType.SINGLE, `题目 ${i}`);
    q.options = [new models.Option('A', '甲', `题目 ${i} 的选项解析`), new models.Option('B', '乙')];
    q.answer = ['A']; b.questions.push(q);
  }
  return b;
}
function repo(name, b = bank()) {
  const r = new QuizRepository(); r.init({ filesDir: name }); r.banks = [b]; r.activeBankId = b.id;
  r.practice.start(practice.bankPoolSources(b, () => false), [models.QuestionType.SINGLE], false, practice.PRACTICE_MODE_INSTANT, 10, null, b.name);
  r.preparePracticeView(); return r;
}
{
  const legacyBank = bank('legacy-judge-bank');
  const question = legacyBank.questions[0];
  question.type = models.QuestionType.JUDGE;
  question.options = [new models.Option('A', '正确'), new models.Option('B', '错误')];
  question.answer = ['正确'];
  const legacy = new QuizRepository();
  legacy.init({ filesDir: 'legacy-judge-source' });
  legacy.banks = [legacyBank];
  legacy.activeBankId = legacyBank.id;
  legacy.practice.start(practice.bankPoolSources(legacyBank, () => false), [models.QuestionType.JUDGE], false,
    practice.PRACTICE_MODE_INSTANT, 10, null, legacyBank.name);
  legacy.preparePracticeView();
  legacy.practice.toggleAnswer('A', false);
  assert.ok(legacy.practice.submitQuestion().correct);
  const oldEntry = new models.WrongQuestionEntry(legacyBank.id, legacyBank.name, question, ['A'], '练习', Date.now());
  assert.ok(legacy.persist());
  const oldState = structuredClone(memory.get('legacy-judge-source'));
  oldState.practiceSession.results.questionResults[0].correct = false;
  oldState.wrongBook = [models.wrongEntryToJson(oldEntry)];
  memory.set('legacy-judge-restart', oldState);
  const repaired = new QuizRepository();
  repaired.init({ filesDir: 'legacy-judge-restart' });
  assert.ok(repaired.practice.lastResult.correct);
  assert.equal(repaired.wrongBook.length, 0);
  const repairedState = structuredClone(memory.get('legacy-judge-restart'));
  assert.equal(repairedState.practiceSession.results.questionResults[0].correct, true);
  new QuizRepository().init({ filesDir: 'legacy-judge-restart' });
  assert.deepEqual(memory.get('legacy-judge-restart'), repairedState, '重复启动不再修正或写盘');
}
{
  const r = repo('notes');
  r.banks.push(bank('second'));
  r.practice.toggleAnswer('B', false);
  const revision = r.practice.revision;
  assert.ok(r.setPendingNote('bank','q0',true));
  assert.ok(r.setPendingNote('bank','q0',true));
  assert.ok(r.setPendingNote('second','q0',true));
  assert.equal(r.pendingNotes.length,2);
  assert.equal(r.practice.revision,revision);
  assert.deepEqual(r.practice.selectedAnswer,['B']);
  failSave = true;
  assert.equal(r.setPendingNote('bank','q0',false),false);
  assert.equal(r.setPendingNote('bank','q1',true),false);
  assert.equal(r.pendingNotes.length,2);
  assert.equal(r.hasPendingNote('bank','q0'),true);
  failSave = false;
  assert.ok(r.setPendingNote('bank','q0',false));
  assert.ok(r.setPendingNote('bank','q0',true));
  assert.deepEqual(r.pendingNotes.map(n=>n.bankId),['second','bank']);
  r.practice.toggleCurrentFavorite();
  r.practice.toggleCurrentFavorite();
  const changed = bank().questions[0]; changed.question='已编辑';
  assert.ok(r.practice.updateCurrentQuestion(changed));
  assert.equal(notes.noteRows(r.pendingNotes,r.banks)[1].question.question,'已编辑');
  r.practice.slashCurrent();
  assert.equal(r.pendingNotes.length,2);
  const restored = new QuizRepository(); restored.init({filesDir:'notes'});
  assert.equal(restored.pendingNotes.length,2);
  restored.deleteBank('second');
  assert.deepEqual(restored.pendingNotes.map(n=>n.bankId),['bank']);
}
{
  const r = repo('note-modes');
  r.settings.resolvePreferredBatchGroupSize = () => 10;
  const peer = bank('other:bank');
  r.banks.push(peer);
  const q = peer.questions[0];
  const pool = practice.bankPoolSources(peer, () => false);
  const favorite = new models.FavoriteQuestionEntry(peer.id,peer.name,q,1);
  const wrong = new models.WrongQuestionEntry(peer.id,peer.name,q,['B'],'练习',1);
  for (const start of [
    () => r.practice.start(pool,[],false,practice.PRACTICE_MODE_BATCH,2,'GROUP','跨库'),
    () => r.practice.start(pool,[],false,practice.PRACTICE_MODE_INSTANT,2,'GROUP','跨库',true),
    () => r.startFavoritePractice([favorite]),
    () => r.startWrongBookPractice([wrong],true,'错题本')
  ]) {
    assert.ok(start());
    const session = r.practice;
    const id = session.bankIdAt(session.index);
    assert.ok(r.setPendingNote(id,session.currentQuestion().id,true));
    assert.ok(r.hasPendingNote(peer.id,q.id));
    assert.equal(r.hasPendingNote('bank',q.id),false);
    assert.ok(r.setPendingNote(peer.id,q.id,false));
    assert.equal(r.pendingNotes.length,0);
    assert.equal(r.studyRecords.length,0);
  }
}

{
  const source = repo('source');
  source.practice.toggleAnswer('B', false);
  source.practice.submitQuestion();
  source.practice.nextQuestion();
  source.practice.toggleAnswer('A', false);
  const saved = source.practice.snapshot();
  saved.transferred = true;
  const target = repo('target');
  target.practice.toggleAnswer('A', false);
  target.practice.submitQuestion();
  const previous = target.practice.sessionId;
  target.savedPractices = [saved];
  assert.ok(target.persist());
  const restart = new QuizRepository();
  restart.init({ filesDir: 'target' });
  failSave = true;
  assert.equal(restart.switchSavedPractice(0), false);
  assert.equal(restart.practice.sessionId, previous);
  assert.equal(restart.savedPractices[0].sessionId, saved.sessionId);
  failSave = false;
  assert.ok(restart.switchSavedPractice(0));
  failSave = true;
  assert.equal(restart.preparePracticeView(), false);
  assert.equal(restart.practice.sessionId, saved.sessionId);
  assert.equal(restart.practice.transferred, true);
  failSave = false;
  assert.ok(restart.preparePracticeView());
  const fork = restart.practice.sessionId;
  assert.notEqual(fork, saved.sessionId);
  assert.notEqual(restart.practice.revision, saved.revision);
  assert.equal(restart.practice.transferred, false);
  assert.ok(restart.switchSavedPractice(0));
  assert.equal(restart.practice.sessionId, previous);
  assert.ok(restart.switchSavedPractice(0));
  const restored = new QuizRepository();
  restored.init({ filesDir: 'target' });
  assert.ok(restored.preparePracticeView());
  assert.equal(restored.practice.sessionId, fork);
  assert.equal(restored.savedPractices[0].sessionId, previous);
  assert.equal(restored.practice.index, 1);
  assert.equal(restored.practice.answerResults.size, 1);
  assert.deepEqual(restored.practice.selectedAnswer, ['A']);
  assert.equal(restored.practice.currentQuestion().options[0].analysis, '题目 1 的选项解析');
  assert.equal(restored.practice.optionShuffleSeed, source.practice.optionShuffleSeed);
  const { sessionId, revision, transferred, ...legacy } = saved;
  assert.ok(restored.practice.restoreSnapshot(legacy), '旧存档兼容');
}

// 移动、改名和解散不能替换正在答的题。
{
  const r = repo('group-test', bank('a'));
  r.banks.push(bank('b'), bank('c'));
  const ids = ['a', 'b'];
  const original = r.practice.snapshot();
  const wrongEntries = r.banks.map(b => new models.WrongQuestionEntry(b.id, b.name, b.questions[0], ['B'], '练习', 100));
  r.wrongBook = wrongEntries;
  failSave = true;
  assert.equal(r.moveBanks(ids, '甲组'), false);
  assert.equal(r.banks[1].groupName, models.DEFAULT_BANK_GROUP_NAME);
  assert.equal(r.wrongBook[1].bankName, '测试题库');
  failSave = false;
  assert.ok(r.moveBanks(ids, '甲组'));
  assert.equal(r.wrongBook[1].bankName, '测试题库 2');
  assert.ok(r.setPracticeScope('GROUP', '甲组'));
  assert.equal(r.poolSources().length, 6);
  assert.equal(r.activeBankId, 'a');
  const afterMove = r.practice.snapshot();
  assert.deepEqual({ ...afterMove, elapsedMs: original.elapsedMs }, original);
  r.practiceSequentialProgress = { 'BANK:a': 2, 'GROUP:甲组': 5 };
  r.practice.startSequential(r.poolSources(), [], 4, practice.SEQUENTIAL_START_FIRST, 1,
    r.sequentialProgressKey(), 0, practice.PRACTICE_MODE_INSTANT, 10, '甲组', 'GROUP');
  r.practice.toggleAnswer('A', false);
  r.practice.submitQuestion();
  const savedSeq = structuredClone(r.practice.snapshot());
  savedSeq.sessionId = 'saved-seq-group';
  savedSeq.isCurrent = false;
  r.savedPractices = [savedSeq];
  assert.ok(r.moveBanks(ids, '乙组', '甲组'));
  const loaded = new QuizRepository();
  loaded.init({ filesDir: 'group-test' });
  assert.equal(loaded.practiceLabel(), '乙组');
  assert.equal(loaded.sequentialProgressValue(), 5);
  assert.equal(loaded.practice.sequentialKey(), 'GROUP:乙组');
  assert.equal(loaded.savedPractices[0].sequentialBankId, 'GROUP:乙组');
  assert.equal(loaded.practice.bankIdAt(3), 'b');
  assert.ok(loaded.moveBanks(['b'], '丙组'));
  assert.equal(loaded.sequentialProgressValue(), 2);
  loaded.settings.wrongBookScopeMode = wrong.WRONG_BOOK_SCOPE_GROUP;
  loaded.settings.wrongBookScopeGroupName = models.DEFAULT_BANK_GROUP_NAME;
  loaded.clearWrongBookForScope();
  assert.deepEqual(loaded.wrongBook.map(e => e.bankId), ['a', 'b']);
  loaded.clearWrongBookForScope();
  assert.equal(loaded.wrongBook.length, 2);
  assert.ok(loaded.moveBanks(['a'], models.DEFAULT_BANK_GROUP_NAME));
  assert.equal(loaded.practiceScopeType, 'BANK');
  assert.equal(loaded.practice.sequentialKey(), null);
  assert.equal(loaded.savedPractices[0].sequentialBankId, '');
  assert.equal(loaded.practice.questions.length, 4);
  assert.deepEqual(loaded.practiceSequentialProgress, { 'BANK:a': 2 });
}
const deleteRepo = repo('deleteCheck');
const draft = deleteRepo.practice.snapshot();
deleteRepo.savedPractices = [structuredClone(draft)];
deleteRepo.deleteBank('bank');
assert.equal(deleteRepo.savedPractices.length, 0, '删除题库清理关联暂存练习');
deleteRepo.savedPractices = [structuredClone(draft)];
deleteRepo.completedPracticeIds = ['done'];
deleteRepo.clearAllLocalData();
assert.deepEqual(deleteRepo.savedPractices, []); assert.deepEqual(deleteRepo.completedPracticeIds, []);

// 旧题图的本地恢复和云同步。仅模拟系统文件、摘要和网络接口。
const handles = new Map();
const fileIo = {
  OpenMode: { READ_ONLY: 0, READ_WRITE: 2, CREATE: 64, TRUNC: 512 },
  async open(p, flags) { const h = await fsp.open(p, flags === 0 ? 'r' : 'w+'); handles.set(h.fd, h); return { fd: h.fd }; },
  async close(f) { const h = handles.get(f.fd); handles.delete(f.fd); await h.close(); },
  async stat(p) { const s = await fsp.stat(p); return { size: s.size, isFile: () => s.isFile(), ctime: s.ctimeMs, mtime: s.mtimeMs }; },
  async read(fd, b) { return (await handles.get(fd).read(new Uint8Array(b), 0, b.byteLength, null)).bytesRead; },
  async write(fd, b) { return (await handles.get(fd).write(new Uint8Array(b), 0, b.byteLength, null)).bytesWritten; },
  accessSync: fs.existsSync, mkdir: (p, recursive) => fsp.mkdir(p, { recursive }), rename: fsp.rename, unlink: fsp.unlink
};
const cryptoFramework = { createMd() { const hash = createHash('sha256'); return {
  async update({ data }) { hash.update(data); }, async digest() { return { data: new Uint8Array(hash.digest()) }; }
}; } };
const files = loadEts('ImageFiles.ets', { fileIo, cryptoFramework }, ['readBytes', 'writeBytes', 'digest']);
const http = { RequestMethod: { HEAD: 'HEAD', PUT: 'PUT', GET: 'GET' } };
const { CloudTransport } = loadEts('CloudTransport.ets', { ...data, ...files, fileIo, http }, ['CloudTransport']);
const temp = await fsp.mkdtemp(path.join(os.tmpdir(), 'misaka-images-'));
try {
  const root = temp.replaceAll('\\', '/');
  const dir = root + '/question_assets/continuation';
  await fsp.mkdir(dir, { recursive: true });
  const path = dir + '/old.png';
  const bytes = Buffer.from([137, 80, 78, 71, 1, 2, 3]);
  await fsp.writeFile(path, bytes);
  const imageBank = bank();
  imageBank.questions[0].images = [new models.QuestionImage('image', path, '图', 1)];
  const r = repo(root, imageBank);
  const loaded = new QuizRepository();
  loaded.init({ filesDir: root });
  assert.equal(loaded.practice.questions[0].images[0].localPath, path);
  assert.equal(loaded.banks[0].questions[0].images[0].localPath, path);
  const transport = new CloudTransport(root, new Journal());
  let uploaded;
  transport.request = async (method, url, body) => {
    assert.equal(url, 'images/' + createHash('sha256').update(bytes).digest('hex'));
    if (method === 'HEAD') return { responseCode: 404 };
    if (method === 'PUT') { uploaded = body; return { responseCode: 200 }; }
    return { result: uploaded };
  };
  const changes = [{ Value: models.bankToJson(r.banks[0]), text: path }];
  const remote = await transport.images(changes, true);
  assert.equal(remote[0].text, path);
  assert.deepEqual(Buffer.from(uploaded), bytes);
  const valid = uploaded;
  uploaded = new ArrayBuffer(1);
  await assert.rejects(transport.images(remote, false), /题图校验失败/);
  uploaded = valid;
  const local = await transport.images(remote, false);
  const mapped = local[0].Value.questions[0].images[0].localPath;
  assert.ok(mapped.startsWith(root + '/question_assets/cloud/'));
  assert.deepEqual(await fsp.readFile(mapped), bytes);
  assert.deepEqual(await fsp.readFile(path), bytes);
} finally {
  await fsp.rm(temp, { recursive: true, force: true });
}

// ---------- 最近 5 场练习进度保护回归（R01-R24） ----------
{
  const makeBank = (id, name, count = 4) => {
    const b = new models.QuizBank(id, name);
    for (let i = 0; i < count; i++) {
      const q = new models.Question(`q${i}`, models.QuestionType.SINGLE, `${name}-题目${i}`);
      q.options = [new models.Option('A', '甲'), new models.Option('B', '乙')];
      q.answer = ['A'];
      b.questions.push(q);
    }
    return b;
  };
  const submitFirst = (r, answer = 'A') => {
    r.practice.toggleAnswer(answer, false);
    assert.ok(r.practice.submitQuestion());
  };

  // R01: 连续创建七场有效练习 -> 1 当前 + 5 历史，且 R16 自动淘汰不生成学习记录
  const r = new QuizRepository();
  r.init({ filesDir: 'ret-r01' });
  r.settings.resolvePreferredBatchGroupSize = () => 10;
  const b1 = makeBank('rb1', '病理学');
  const b2 = makeBank('rb2', '药理学');
  r.banks = [b1, b2];
  r.activeBankId = b1.id;
  const ids = [];
  for (let i = 0; i < 7; i++) {
    const srcBank = i % 2 === 0 ? b1 : b2;
    assert.ok(r.startPractice(practice.bankPoolSources(srcBank, () => false), [models.QuestionType.SINGLE],
      false, practice.PRACTICE_MODE_INSTANT, 10, 'BANK', srcBank.name));
    submitFirst(r);
    ids.push(r.practice.sessionId);
  }
  assert.equal(r.practice.sessionId, ids[6], 'R01: 第 7 场为当前练习');
  assert.deepEqual(r.savedPractices.map(s => s.sessionId), [ids[5], ids[4], ids[3], ids[2], ids[1]],
    'R01: 保留最近 5 场且按最新排序，最旧第 1 场被淘汰');
  assert.equal(r.studyRecords.length, 0, 'R16: 自动淘汰不生成学习记录');
  assert.equal(r.completedPracticeIds.length, 0, 'R16: 自动淘汰不写入 completedPracticeIds');

  // R02: 连续误开十场空练习不继续淘汰有效历史
  const savedBeforeEmpty = r.savedPractices.map(s => s.sessionId);
  // 先再开一场空练习，把 ids[6]（已提交）推入历史，淘汰 ids[1]
  assert.ok(r.startPractice(practice.bankPoolSources(b1, () => false), [models.QuestionType.SINGLE],
    false, practice.PRACTICE_MODE_INSTANT, 10, 'BANK', b1.name));
  const expectedAfterPush = [ids[6], ids[5], ids[4], ids[3], ids[2]];
  assert.deepEqual(r.savedPractices.map(s => s.sessionId), expectedAfterPush);
  for (let i = 0; i < 10; i++) {
    assert.ok(r.startPractice(practice.bankPoolSources(b2, () => false), [models.QuestionType.SINGLE],
      false, practice.PRACTICE_MODE_INSTANT, 10, 'BANK', b2.name));
  }
  assert.deepEqual(r.savedPractices.map(s => s.sessionId), expectedAfterPush, 'R02: 连续十场空练习不淘汰有效历史');

  // R03 & R04 & R06: 恢复最旧暂存与中间暂存（不错误淘汰、顺序更新、无重复会话）
  // 当前为空练习，先提交一题让当前也具备暂存资格 -> 变成 1 当前 + 5 历史
  submitFirst(r);
  const fullCurrentId = r.practice.sessionId;
  const oldestId = r.savedPractices[4].sessionId;
  assert.ok(r.resumeSavedPractice(oldestId), 'R03: 恢复最旧暂存');
  assert.equal(r.practice.sessionId, oldestId);
  assert.equal(r.savedPractices.length, 5, 'R03: 交换后不错误淘汰');
  assert.equal(r.savedPractices[0].sessionId, fullCurrentId);
  assert.ok(!r.savedPractices.some(s => s.sessionId === oldestId), 'R06: 当前不与历史重复');
  const middleId = r.savedPractices[2].sessionId;
  assert.ok(r.resumeSavedPractice(middleId), 'R04: 恢复中间暂存');
  assert.equal(r.practice.sessionId, middleId);
  assert.equal(r.savedPractices[0].sessionId, oldestId, 'R04: 最新使用顺序正确');
  assert.equal(new Set([r.practice.sessionId, ...r.savedPractices.map(s => s.sessionId)]).size, 6, 'R06: 无重复会话');

  // R05: 同一题库创建多场练习不错误去重
  const sameBankRepo = new QuizRepository();
  sameBankRepo.init({ filesDir: 'ret-r05' });
  sameBankRepo.banks = [b1];
  sameBankRepo.activeBankId = b1.id;
  for (let i = 0; i < 4; i++) {
    assert.ok(sameBankRepo.startPractice(practice.bankPoolSources(b1, () => false), [models.QuestionType.SINGLE],
      false, practice.PRACTICE_MODE_INSTANT, 10, 'BANK', b1.name));
    submitFirst(sameBankRepo);
  }
  assert.equal(sameBankRepo.savedPractices.length, 3, 'R05: 同一题库多场练习独立保留');

  // R07, R08, R09, R10: 错题本、收藏夹、今日复习、单道错题均自动暂存原练习
  const entryRepo = new QuizRepository();
  entryRepo.init({ filesDir: 'ret-entries' });
  entryRepo.settings.resolvePreferredBatchGroupSize = () => 10;
  entryRepo.settings.wrongBookSmartReviewEnabled = true;
  entryRepo.settings.wrongBookScopeMode = wrong.WRONG_BOOK_SCOPE_ALL_BANKS;
  entryRepo.settings.wrongBookScopeGroupName = '';
  entryRepo.settings.wrongBookScopeBankId = '';
  entryRepo.banks = [b1, b2];
  entryRepo.activeBankId = b1.id;
  const wrongEntry = new models.WrongQuestionEntry(b1.id, b1.name, b1.questions[0], ['B'], '练习', Date.now() - 86400000);
  wrongEntry.nextReviewAt = Date.now() - 1000;
  entryRepo.wrongBook = [wrongEntry];
  entryRepo.favoriteQuestions = [new models.FavoriteQuestionEntry(b2.id, b2.name, b2.questions[0], Date.now())];

  assert.ok(entryRepo.startPractice(practice.bankPoolSources(b1, () => false), [models.QuestionType.SINGLE],
    false, practice.PRACTICE_MODE_INSTANT, 10, 'BANK', b1.name));
  submitFirst(entryRepo);
  const normalId = entryRepo.practice.sessionId;
  // R07: 进入错题本
  assert.ok(entryRepo.startWrongBookPractice(entryRepo.wrongBook, true, '错题本'));
  assert.ok(entryRepo.savedPractices.some(s => s.sessionId === normalId), 'R07: 错题本自动暂存原练习');
  submitFirst(entryRepo, 'B');
  entryRepo.wrongBook[0].nextReviewAt = Date.now() - 1000;
  const wrongSessionId = entryRepo.practice.sessionId;
  // R08: 进入收藏夹
  assert.ok(entryRepo.startFavoritePractice(entryRepo.favoriteQuestions));
  assert.ok(entryRepo.savedPractices.some(s => s.sessionId === wrongSessionId), 'R08: 收藏夹自动暂存原练习');
  submitFirst(entryRepo);
  const favSessionId = entryRepo.practice.sessionId;
  // R09: 今日复习
  assert.ok(entryRepo.startTodayWrongBookReview());
  assert.ok(entryRepo.savedPractices.some(s => s.sessionId === favSessionId), 'R09: 今日复习自动暂存原练习');
  submitFirst(entryRepo);
  const todaySessionId = entryRepo.practice.sessionId;
  // R10: 打开单道错题
  assert.ok(entryRepo.openWrongQuestion(wrongEntry));
  assert.ok(entryRepo.savedPractices.some(s => s.sessionId === todaySessionId), 'R10: 单道错题自动暂存原练习');

  // R11: 新练习题目为空 -> 原现场完整保留
  const beforeEmptyFail = entryRepo.practice.sessionId;
  const savedBeforeEmptyFail = entryRepo.savedPractices.map(s => s.sessionId);
  assert.equal(entryRepo.startPractice([], [models.QuestionType.SINGLE], false, practice.PRACTICE_MODE_INSTANT, 10, 'BANK', '空'), false);
  assert.equal(entryRepo.practice.sessionId, beforeEmptyFail, 'R11: 空题池保持原练习');
  assert.deepEqual(entryRepo.savedPractices.map(s => s.sessionId), savedBeforeEmptyFail);

  // R12 & R13: 新练习保存失败 / 切换历史保存失败 -> 全部回滚
  submitFirst(entryRepo);
  const beforeFailId = entryRepo.practice.sessionId;
  const beforeFailSaved = entryRepo.savedPractices.map(s => s.sessionId);
  failSave = true;
  assert.equal(entryRepo.startPractice(practice.bankPoolSources(b2, () => false), [models.QuestionType.SINGLE],
    false, practice.PRACTICE_MODE_INSTANT, 10, 'BANK', b2.name), false, 'R12: 新练习保存失败返回 false');
  assert.equal(entryRepo.practice.sessionId, beforeFailId, 'R12: 当前练习回滚');
  assert.deepEqual(entryRepo.savedPractices.map(s => s.sessionId), beforeFailSaved, 'R12: 历史列表回滚');
  assert.equal(entryRepo.resumeSavedPractice(beforeFailSaved[0]), false, 'R13: 切换历史保存失败返回 false');
  assert.equal(entryRepo.practice.sessionId, beforeFailId, 'R13: 当前练习回滚');
  assert.deepEqual(entryRepo.savedPractices.map(s => s.sessionId), beforeFailSaved, 'R13: 历史列表回滚');
  failSave = false;

  // R14: 损坏快照恢复失败 -> 不覆盖原现场
  const corruptSnap = { version: 1, sessionId: 'corrupt-id', questions: 'bad' };
  entryRepo.savedPractices.push(corruptSnap);
  assert.equal(entryRepo.resumeSavedPractice('corrupt-id'), false, 'R14: 损坏快照恢复失败');
  assert.equal(entryRepo.practice.sessionId, beforeFailId, 'R14: 原现场未受污染');
  entryRepo.savedPractices = entryRepo.savedPractices.filter(s => s.sessionId !== 'corrupt-id');
  assert.ok(entryRepo.persist());

  // R15: 冷启动恢复数量、顺序与答案
  const cold = new QuizRepository();
  cold.init({ filesDir: 'ret-entries' });
  assert.equal(cold.practice.sessionId, beforeFailId, 'R15: 冷启动当前练习一致');
  assert.deepEqual(cold.savedPractices.map(s => s.sessionId), beforeFailSaved, 'R15: 冷启动历史顺序一致');
  assert.equal(cold.practice.answerResults.size, 1, 'R15: 冷启动答案完整');

  // R17: 主动结束生成一次学习记录，不自动提升历史，不改历史列表
  const historyBeforeComplete = cold.savedPractices.map(s => s.sessionId);
  cold.practice.completeSession();
  assert.equal(cold.practice.questions.length, 0, 'R17: 主动结束后无当前练习');
  assert.equal(cold.studyRecords.length, 1, 'R17: 生成一条学习记录');
  assert.deepEqual(cold.savedPractices.map(s => s.sessionId), historyBeforeComplete, 'R17: 其他历史练习不受影响');

  // R23: 恢复历史中的错题不重复增加错题次数
  const wrongCheck = new QuizRepository();
  wrongCheck.init({ filesDir: 'ret-r23' });
  wrongCheck.banks = [b1, b2];
  wrongCheck.activeBankId = b1.id;
  assert.ok(wrongCheck.startPractice(practice.bankPoolSources(b1, () => false), [models.QuestionType.SINGLE],
    false, practice.PRACTICE_MODE_INSTANT, 10, 'BANK', b1.name));
  wrongCheck.practice.toggleAnswer('B', false);
  wrongCheck.practice.submitQuestion();
  assert.equal(wrongCheck.wrongBook[0].wrongCount, 1);
  const wrongSid = wrongCheck.practice.sessionId;
  assert.equal(wrongCheck.practice.beginAnswerEdit(), '');
  wrongCheck.practice.toggleAnswer('A', false);
  assert.ok(wrongCheck.startPractice(practice.bankPoolSources(b2, () => false), [models.QuestionType.SINGLE],
    false, practice.PRACTICE_MODE_INSTANT, 10, 'BANK', b2.name));
  assert.ok(wrongCheck.resumeSavedPractice(wrongSid));
  assert.equal(wrongCheck.wrongBook[0].wrongCount, 1, 'R23: 恢复历史不重复增加错题次数');
  const resumedEdit = new QuizRepository();
  resumedEdit.init({ filesDir: 'ret-r23' });
  assert.ok(resumedEdit.practice.isEditingAnswer());
  assert.deepEqual(resumedEdit.practice.selectedAnswer, ['A']);
  assert.equal(resumedEdit.practice.resultCorrectAt(0), false);
  assert.ok(resumedEdit.practice.submitQuestion().correct);
  assert.equal(resumedEdit.wrongBook.length, 0);

  // R18: 删除关联题库只清理相关快照，保留无关题库的当前/历史练习
  assert.ok(wrongCheck.startPractice(practice.bankPoolSources(b2, () => false), [models.QuestionType.SINGLE],
    false, practice.PRACTICE_MODE_INSTANT, 10, 'BANK', b2.name));
  submitFirst(wrongCheck);
  const b2Current = wrongCheck.practice.sessionId;
  wrongCheck.deleteBank(b1.id);
  assert.equal(wrongCheck.practice.sessionId, b2Current, 'R18: 删除无关题库保留当前练习');
  assert.equal(wrongCheck.savedPractices.length, 0, 'R18: 清理关联 b1 的暂存练习');

  // R21: 旧存档存在超过五条暂存（无云同步时升级保留最新 5 条）
  const legacyDir = 'ret-r21';
  const seedRepo = new QuizRepository();
  seedRepo.init({ filesDir: legacyDir });
  seedRepo.banks = [b1];
  seedRepo.activeBankId = b1.id;
  const legacySaved = [];
  for (let i = 0; i < 7; i++) {
    assert.ok(seedRepo.startPractice(practice.bankPoolSources(b1, () => false), [models.QuestionType.SINGLE],
      false, practice.PRACTICE_MODE_INSTANT, 10, 'BANK', b1.name));
    submitFirst(seedRepo);
    const snap = structuredClone(seedRepo.practice.snapshot());
    delete snap.lastActiveAt;
    delete snap.isCurrent;
    snap.startedAt = 1750000000000 + i * 1000;
    legacySaved.push(snap);
  }
  const diskLegacy = structuredClone(memory.get(legacyDir));
  diskLegacy.practiceSession = {};
  diskLegacy.savedPractices = legacySaved;
  memory.set(legacyDir, diskLegacy);
  const upgraded = new QuizRepository();
  upgraded.init({ filesDir: legacyDir });
  assert.equal(upgraded.savedPractices.length, 5, 'R21: 旧存档超量截断到最新 5 条');
  assert.deepEqual(upgraded.savedPractices.map(s => s.sessionId),
    legacySaved.slice(2).reverse().map(s => s.sessionId), 'R21: 按旧 startedAt 降序保留');

  // R22: 当前练习只有草稿，普通退出后冷启动仍可恢复
  const draftRepo = new QuizRepository();
  draftRepo.init({ filesDir: 'ret-r22' });
  draftRepo.banks = [b1];
  draftRepo.activeBankId = b1.id;
  assert.ok(draftRepo.startPractice(practice.bankPoolSources(b1, () => false), [models.QuestionType.SINGLE],
    false, practice.PRACTICE_MODE_INSTANT, 10, 'BANK', b1.name));
  draftRepo.practice.toggleAnswer('B', false);
  assert.ok(draftRepo.persist());
  const draftCold = new QuizRepository();
  draftCold.init({ filesDir: 'ret-r22' });
  assert.deepEqual(draftCold.practice.selectedAnswer, ['B'], 'R22: 当前空提交练习保留草稿恢复');

  // R24: 快速重入启动不重复创建练习
  let reentrantResult = null;
  const origWrite = FileStore.writeTextAtomic;
  let triggeredOnce = false;
  FileStore.writeTextAtomic = (dir, name, text) => {
    if (!triggeredOnce && dir === 'ret-r22') {
      triggeredOnce = true;
      reentrantResult = draftCold.startPractice(practice.bankPoolSources(b1, () => false), [models.QuestionType.SINGLE],
        false, practice.PRACTICE_MODE_INSTANT, 10, 'BANK', b1.name);
    }
    return origWrite(dir, name, text);
  };
  try {
    assert.ok(draftCold.startPractice(practice.bankPoolSources(b1, () => false), [models.QuestionType.SINGLE],
      false, practice.PRACTICE_MODE_INSTANT, 10, 'BANK', b1.name));
    assert.equal(reentrantResult, false, 'R24: 重入启动被拦截，不重复创建练习');
  } finally {
    FileStore.writeTextAtomic = origWrite;
  }

  // R19: 清空本机清除全部练习状态
  draftCold.clearAllLocalData();
  assert.equal(draftCold.practice.questions.length, 0, 'R19: 清空当前练习');
  assert.deepEqual(draftCold.savedPractices, [], 'R19: 清空暂存练习');
  assert.deepEqual(draftCold.deferredPracticeSession, {}, 'R19: 清空待切换练习');
}
// 用真实仓库的原子写替身核对修改编号和重试。耗时仅用于本地观察，不作为真机性能。
{
  let body = '', writes = 0;
  const disk = {read: async i => i ? '' : body, replace: async (i,s) => {if (!i) body=s},
    append: async s => {body+=s}, rotate: async () => {body=''}};
  const write = FileStore.writeTextAtomic;
  FileStore.writeTextAtomic = (...args) => { writes++; return write(...args); };
  async function hundred(name) {
    const b=bank('synthetic-private');
    b.questions=Array.from({length:100},(_,i)=>Object.assign(structuredClone(b.questions[0]),{id:'test-'+i}));
    const r=repo(name,b);
    writes=0;
    const started=performance.now();
    for(let i=0;i<100;i++){
      r.practice.toggleAnswer('A',false);
      assert.ok(r.practice.submitQuestion());
      if(i<99) r.practice.nextQuestion();
      if(i%10===9) await new Promise(resolve=>setImmediate(resolve));
    }
    assert.equal(r.practice.answerResults.size,100);
    return {ms:Math.round(performance.now()-started),writes};
  }
  const before=await hundred('off');
  diagnostics.init(disk,'v0.9.62-harmony');
  const after=await hundred('on');
  const view=await diagnostics.view();
  assert.equal(after.writes,before.writes);
  assert.doesNotMatch(logReport(view),/synthetic-private|题目 0/);
  console.log('100 submissions (Node memory)',{before,after,logBytes:view.bytes});
  await diagnostics.clear();
  const r=repo('trace');
  r.practice.toggleAnswer('B',false);
  r.practice.submitQuestion();
  assert.equal(r.practice.beginAnswerEdit(),'');
  r.practice.toggleAnswer('A',false);
  failSave=true;
  assert.ok(r.practice.submitQuestion().correct);
  failSave=false;
  assert.ok(r.persist());
  const cold=new QuizRepository();
  cold.init({filesDir:'trace'});
  assert.ok(cold.practice.lastResult.correct);
  assert.ok(r.exam.start(r.banks[0].questions,1,1,[models.QuestionType.SINGLE],new Map(),false,[]));
  assert.ok(r.exam.submit(false));
  const text=logReport(await diagnostics.view());
  assert.match(text,/修改答案 已排队[\s\S]*提交答案 已排队[\s\S]*本机保存 写入失败 修改 (\d+–\d+)[\s\S]*本机保存 完成 修改 \1[\s\S]*恢复练习 完成/);
  assert.match(text,/交卷 完成/);
  disk.append=async()=>{throw Error('full')};
  r.practice.nextQuestion();
  r.practice.toggleAnswer('A',false);
  assert.ok(r.practice.submitQuestion());
  await diagnostics.flush();
  assert.ok(r.persist());
  disk.append=async s=>{body+=s};
  await diagnostics.view();
  FileStore.writeTextAtomic=write;
}
console.log('repository: 存档、暂存练习、R01-R24 保护与回滚、判题修复、笔记、分组、题图同步通过');
