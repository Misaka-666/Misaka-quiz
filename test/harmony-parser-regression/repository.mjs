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
  ...notes, ...data, ...models, ...practice, ...exam, ...wrong, ...groups, ...judgeRepair, FileStore, AppSettings,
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
  r.savedPractices = [r.practice.snapshot()];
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
console.log('repository: 存档、暂存练习、判题修复、笔记、分组、题图同步通过');
