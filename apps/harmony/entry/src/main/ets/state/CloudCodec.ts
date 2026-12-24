import { jsonRecord, jsonArray, newPracticeId, copyJson } from './PracticeData';
import {
  MAX_SAVED_PRACTICES, snapshotLastActiveAt, snapshotSessionId,
  selectAccountPractices, shallowCopyRecord
} from './PracticeRetention';
import { parseWrongEntry, wrongEntryToJson, QuizBank } from '../domain/Models';
import { noteKey, parsePendingNote } from './PendingNotes';
import { applyWrongRight } from './WrongBookOps';

export class CloudAuthError extends Error {
  constructor() { super('登录已失效，请重新登录'); }
}

export type Doc = Record<string, Object>;
export type Docs = Map<string, Doc>;
export class Change {
  Key: string;
  Value: Doc | null;
  constructor(key: string, value: Doc | null) { this.Key = key; this.Value = value; }
}
export class Batch {
  ID: string = newPracticeId();
  Base: number = 0;
  Changes: Change[] = [];
}
export class Page {
  Head: number = 0;
  Next: number = 0;
  Changes: Change[] = [];
}
export class Pending {
  key: string;
  wrong: number;
  right: number;
  imported: boolean = false;
  answerReplaced: boolean = false;
  constructor(key: string, old?: Doc) {
    this.key = key;
    this.wrong = Number(old?.['wrongCount'] ?? 0);
    this.right = Number(old?.['rightCount'] ?? 0);
  }
}
export class Journal {
  url: string = '';
  userId: string = '';
  username: string = '';
  device: string = '';
  cursor: number = 0;
  last: number = 0;
  pending: Pending[] = [];
  sending: Pending[] = [];
  flight: Batch | null = null;
  conflicts: Change[] = [];
  remote: string[] = [];
  parked: string[] = [];
  // 仅本机保存的自动清理状态，不向服务器新增记录类型。
  evictCandidates: Doc[] = [];
  demotePending: string[] = [];
  flightIsCleanup: boolean = false;
  cleanupRevisions: Record<string, string> = {};
}

export class CleanupPlan {
  batch: Batch;
  revisions: Record<string, string>;
  constructor(batch: Batch, revisions: Record<string, string>) {
    this.batch = batch;
    this.revisions = revisions;
  }
}

export class CleanupAckResult {
  state: Doc;
  docs: Docs;
  uiChanged: boolean;
  constructor(state: Doc, docs: Docs, uiChanged: boolean) {
    this.state = state;
    this.docs = docs;
    this.uiChanged = uiChanged;
  }
}

const parts: string[] = ['banks', 'wrongBook', 'favoriteQuestions', 'slashedQuestions', 'studyRecords', 'pendingNotes'];
const prefixes: string[] = ['bank:', 'wrong:', 'fav:', 'slash:', 'record:', 'note:'];

function rowKey(i: number, item: Doc): string {
  if (parts[i] === 'pendingNotes') {
    const note = parsePendingNote(item);
    if (!note) { throw new Error('待做笔记格式错误'); }
    return 'note:' + noteKey(note);
  }
  if (i === 0 || i === 4) { return prefixes[i] + encodeURIComponent(String(item['id'])); }
  const question = i === 3 ? item['questionKey'] : jsonRecord(item['question'])['id'];
  return prefixes[i] + encodeURIComponent(String(item['bankId'])) + ':' + encodeURIComponent(String(question));
}

// 练习固定题序只发一次。结果按题分开，作答不会反复上传整张试卷。
function splitPractice(docs: Docs, raw: Doc, defaultIsCurrent: boolean = false): void {
  const id = encodeURIComponent(String(raw['sessionId']));
  const sheet: Doc = { 'questions': raw['questions'], 'keys': raw['keys'], 'banks': raw['banks'] };
  const header: Doc = {};
  for (const field of Object.keys(raw)) {
    if (field !== 'keys' && field !== 'banks' && field !== 'questions' && field !== 'results') { header[field] = raw[field]; }
  }
  if (header['isCurrent'] === undefined) { header['isCurrent'] = defaultIsCurrent; }
  if (header['lastActiveAt'] === undefined) { header['lastActiveAt'] = snapshotLastActiveAt(raw); }
  const keys = jsonArray(raw['resultKeys']);
  const results = jsonRecord(raw['results']);
  const summary: Doc = {};
  for (const field of Object.keys(results)) {
    if (field !== 'questionResults') { summary[field] = results[field]; }
  }
  header['results'] = summary;
  const answers = jsonArray(results['questionResults']);
  for (let i = 0; i < keys.length; i++) {
    docs.set('answer:' + id + ':' + encodeURIComponent(String(keys[i])), jsonRecord(answers[i]));
  }
  docs.set('sheet:' + id, sheet);
  docs.set('session:' + id, header);
}

function isParkedSnapshot(raw: Doc, parked: string[]): boolean {
  const sid = snapshotSessionId(raw);
  return sid.length > 0 && parked.includes(sid + '/' + String(raw['revision'] ?? ''));
}

export function project(state: Doc, parked: string[] = [], evictCandidates: Doc[] = []): Docs {
  const docs: Docs = new Map<string, Doc>();
  for (let i = 0; i < parts.length; i++) {
    if (parts[i] === 'pendingNotes' && state[parts[i]] === undefined) { continue; }
    for (const value of jsonArray(state[parts[i]])) {
      const row = jsonRecord(value);
      const key = rowKey(i, row);
      if (docs.has(key)) { throw new Error('存在重复的数据编号，请检查题库'); }
      docs.set(key, row);
    }
  }
  const progress = jsonRecord(state['practiceSequentialProgress']);
  for (const key of Object.keys(progress)) {
    docs.set('progress:' + encodeURIComponent(key), { 'index': progress[key] } as Doc);
  }
  for (const id of jsonArray(state['completedPracticeIds'])) {
    docs.set('done:' + encodeURIComponent(String(id)), { 'id': id } as Doc);
  }
  for (const saved of jsonArray(state['savedPractices'])) {
    const snapshot = jsonRecord(saved);
    if (snapshotSessionId(snapshot).length > 0 && !isParkedSnapshot(snapshot, parked)) {
      splitPractice(docs, snapshot, false);
    }
  }
  const deferredRaw = state['deferredPracticeSession'];
  if (deferredRaw !== undefined && deferredRaw !== null && typeof deferredRaw === 'object' && !Array.isArray(deferredRaw)) {
    const deferred = deferredRaw as Doc;
    if (snapshotSessionId(deferred).length > 0 && !isParkedSnapshot(deferred, parked)) {
      splitPractice(docs, deferred, true);
    }
  }
  const active = jsonRecord(state['practiceSession']);
  if (snapshotSessionId(active).length > 0 && !isParkedSnapshot(active, parked)) {
    splitPractice(docs, active, true);
  }
  for (let i = 0; i < evictCandidates.length; i++) {
    const candidate = evictCandidates[i];
    const sid = snapshotSessionId(candidate);
    if (sid.length === 0 || isParkedSnapshot(candidate, parked)) { continue; }
    if (!docs.has('session:' + encodeURIComponent(sid))) {
      splitPractice(docs, candidate, false);
    }
  }
  return docs;
}

export function joinPractice(docs: Docs, id: string): Doc {
  const snap = copyJson(jsonRecord(docs.get('session:' + id)));
  if (encodeURIComponent(String(snap['sessionId'])) !== id) { throw new Error('练习编号不一致'); }
  const sheet = jsonRecord(docs.get('sheet:' + id));
  for (const field of ['keys', 'banks', 'questions']) { snap[field] = sheet[field]; }
  const answers: Doc[] = [];
  for (const key of jsonArray(snap['resultKeys'])) {
    answers.push(jsonRecord(docs.get('answer:' + id + ':' + encodeURIComponent(String(key)))));
  }
  jsonRecord(snap['results'])['questionResults'] = answers;
  return snap;
}

function tryJoinPractice(docs: Docs, id: string): Doc | null {
  try {
    return joinPractice(docs, id);
  } catch (_err) {
    return null;
  }
}

export function belongs(key: string, id: string): boolean {
  return key === 'sheet:' + id || key === 'session:' + id || key.startsWith('answer:' + id + ':');
}

function sessionIdFromDocKey(key: string): string {
  if (key.startsWith('session:')) { return key.substring(8); }
  if (key.startsWith('sheet:')) { return key.substring(6); }
  if (key.startsWith('answer:')) {
    const rest = key.substring(7);
    const sep = rest.indexOf(':');
    return sep >= 0 ? rest.substring(0, sep) : '';
  }
  return '';
}

function assemble(
  state: Doc,
  docs: Docs,
  journal: Journal,
  protectActive: boolean,
  preservedParked: Doc | null,
  liveId: string,
  wasParked: boolean,
  liveBeforeMerge: Doc | null
): Doc {
  const result: Doc = {};
  for (const field of Object.keys(state)) { result[field] = state[field]; }
  const progress: Doc = {};
  const allSessions: Doc[] = [];
  const done: string[] = [];
  const orphaned = new Set<string>();
  const bankIds = new Set<string>();
  result['practiceSession'] = {} as Doc;
  result['deferredPracticeSession'] = {} as Doc;
  for (const part of parts) { result[part] = new Array<Doc>(); }
  for (const key of docs.keys()) {
    const row = docs.get(key) as Doc;
    const i = prefixes.indexOf(key.substring(0, key.indexOf(':') + 1));
    if (i >= 0) {
      if (rowKey(i, row) !== key) { throw new Error('同步数据编号不一致'); }
      // 另一端可能在删库前离线新增笔记。补发移出，避免留下没有原题的待办。
      if (key.startsWith('note:') && !docs.has('bank:' + encodeURIComponent(String(row['bankId'])))) {
        orphaned.add(key);
        continue;
      }
      if (i === 0 && typeof row['id'] === 'string') { bankIds.add(row['id'] as string); }
      (result[parts[i]] as Doc[]).push(row);
    } else if (key.startsWith('progress:')) {
      const name = decodeURIComponent(key.substring(9));
      if (name === '__proto__' || name === 'constructor' || name === 'prototype') { throw new Error('进度名称无效'); }
      progress[name] = row['index'];
    } else if (key.startsWith('done:')) {
      done.push(String(row['id']));
    } else if (key.startsWith('session:')) {
      allSessions.push(joinPractice(docs, key.substring(8)));
    }
  }
  if (orphaned.size) {
    journal.conflicts = journal.conflicts.filter((c: Change): boolean => !orphaned.has(c.Key));
    for (const p of journal.pending) { orphaned.delete(p.key); }
    for (const key of orphaned) { journal.pending.push(new Pending(key)); }
  }
  const selection = selectAccountPractices(allSessions, done, MAX_SAVED_PRACTICES, bankIds);
  const accountCurrent = selection.current;
  const saved = selection.saved;
  const keepIds = new Set<string>();
  if (accountCurrent !== null) { keepIds.add(snapshotSessionId(accountCurrent)); }
  for (let i = 0; i < saved.length; i++) { keepIds.add(snapshotSessionId(saved[i])); }
  // 将超量、无有效作答或已完成但仍在云端残留的练习保留到本机待清理候选，避免误进普通删除队列。
  const nextEvicts: Doc[] = [];
  for (let i = 0; i < allSessions.length; i++) {
    const sid = snapshotSessionId(allSessions[i]);
    if (!keepIds.has(sid)) {
      nextEvicts.push(allSessions[i]);
    }
  }
  journal.evictCandidates = nextEvicts;
  const savedIds = new Set<string>(saved.map((s: Doc): string => snapshotSessionId(s)));
  const demoteSet = new Set<string>(selection.demotedIds);
  for (let i = 0; i < (journal.demotePending ?? []).length; i++) {
    const sid = journal.demotePending[i];
    if (savedIds.has(sid)) { demoteSet.add(sid); }
  }
  journal.demotePending = Array.from(demoteSet);

  if (wasParked && preservedParked !== null) {
    if (protectActive) {
      result['practiceSession'] = preservedParked;
      result['deferredPracticeSession'] = accountCurrent !== null ? accountCurrent : ({} as Doc);
    } else {
      const pKey = snapshotSessionId(preservedParked) + '/' + String(preservedParked['revision'] ?? '');
      journal.parked = journal.parked.filter((k: string): boolean => k !== pKey);
      result['practiceSession'] = accountCurrent !== null ? accountCurrent : ({} as Doc);
      result['deferredPracticeSession'] = {} as Doc;
    }
  } else if (protectActive && liveId.length > 0 &&
    (accountCurrent === null || snapshotSessionId(accountCurrent) !== liveId)) {
    const liveSnap = allSessions.find((s: Doc): boolean => snapshotSessionId(s) === liveId) ?? liveBeforeMerge;
    if (liveSnap !== null && snapshotSessionId(liveSnap).length > 0) {
      const parkedCopy = copyJson(liveSnap);
      const next = newPracticeId();
      parkedCopy['sessionId'] = next;
      journal.parked.push(next + '/' + String(parkedCopy['revision'] ?? ''));
      result['practiceSession'] = parkedCopy;
      result['deferredPracticeSession'] = accountCurrent !== null ? accountCurrent : ({} as Doc);
    } else {
      result['practiceSession'] = accountCurrent !== null ? accountCurrent : ({} as Doc);
      result['deferredPracticeSession'] = {} as Doc;
    }
  } else {
    result['practiceSession'] = accountCurrent !== null ? accountCurrent : ({} as Doc);
    result['deferredPracticeSession'] = {} as Doc;
  }

  const activeNow = snapshotSessionId(jsonRecord(result['practiceSession']));
  journal.remote = journal.remote.filter((id: string): boolean => id !== activeNow && savedIds.has(id));
  result['savedPractices'] = saved;
  result['completedPracticeIds'] = done;
  result['practiceSequentialProgress'] = progress;
  return result;
}

export function equal(key: string, a: Doc | undefined, b: Doc | undefined): boolean {
  if (a === b) { return true; }
  if (a === undefined || b === undefined) { return false; }
  // elapsedMs 和 startedAt 在恢复后会变，不能因此制造同步循环。
  if (key.startsWith('session:')) {
    return a['revision'] === b['revision'] && a['transferred'] === b['transferred'] &&
      a['reciteMode'] === b['reciteMode'] && a['shuffleEnabled'] === b['shuffleEnabled'] &&
      a['sequentialBankId'] === b['sequentialBankId'] &&
      snapshotLastActiveAt(a) === snapshotLastActiveAt(b) &&
      (a['isCurrent'] !== false) === (b['isCurrent'] !== false);
  }
  return JSON.stringify(a) === JSON.stringify(b);
}

export function track(before: Docs, after: Docs, pending: Pending[]): Pending[] {
  const changes = pending.slice();
  const known = new Set<string>(pending.map((p: Pending): string => p.key));
  const replaced = new Set<string>();
  const compare = (key: string): void => {
    if (key.startsWith('answer:')) {
      const old = before.get(key)?.['practiceEdit'] as Doc | undefined;
      const row = after.get(key);
      const edit = row?.['practiceEdit'] as Doc | undefined;
      if (old && edit && row && row['sourceBankId'] && (old['submittedAt'] !== edit['submittedAt'] ||
        (old['draft'] !== undefined && edit['draft'] === undefined))) {
        const wrongKey = rowKey(1, { 'bankId': row['sourceBankId'], 'question': row['question'] });
        if (!equal(wrongKey, before.get(wrongKey), after.get(wrongKey))) { replaced.add(wrongKey); }
      }
    }
    if (!known.has(key) && !equal(key, before.get(key), after.get(key))) {
      changes.push(new Pending(key, before.get(key)));
      known.add(key);
    }
  };
  for (const key of before.keys()) { compare(key); }
  for (const key of after.keys()) { if (!before.has(key)) { compare(key); } }
  return markReplacedAnswers(changes, replaced);
}

function markReplacedAnswers(changes: Pending[], keys: Set<string>): Pending[] {
  if (keys.size === 0) { return changes; }
  return changes.map((p: Pending): Pending => {
    if (!keys.has(p.key) || p.answerReplaced) { return p; }
    const updated = new Pending(p.key);
    updated.wrong = p.wrong;
    updated.right = p.right;
    updated.imported = p.imported;
    updated.answerReplaced = true;
    return updated;
  });
}

export function beginBatch(j: Journal, docs: Docs): void {
  const b = new Batch();
  b.Base = j.cursor;
  for (const p of j.pending) { b.Changes.push(new Change(p.key, docs.get(p.key) ?? null)); }
  j.sending = j.pending;
  j.pending = [];
  j.flight = b;
  j.flightIsCleanup = false;
  j.cleanupRevisions = {};
}

export function staleBatch(j: Journal): void {
  if (j.flightIsCleanup) {
    j.flight = null;
    j.flightIsCleanup = false;
    j.cleanupRevisions = {};
    j.sending = [];
    return;
  }
  const keys = new Set<string>(j.sending.map((p: Pending): string => p.key));
  const replaced = new Set<string>(j.pending.filter((p: Pending): boolean => p.answerReplaced)
    .map((p: Pending): string => p.key));
  j.pending = markReplacedAnswers(j.sending, replaced).concat(j.pending.filter((p: Pending): boolean => !keys.has(p.key)));
  j.sending = [];
  j.flight = null;
}

function apply(docs: Docs, c: Change): void {
  if (c.Value === null) { docs.delete(c.Key); } else { docs.set(c.Key, c.Value); }
}

function usesBank(snapshot: Doc, id: string): boolean {
  if (!snapshot['banks']) { return false; }
  const refs = jsonRecord(snapshot['banks']);
  return Object.keys(refs).some((k: string): boolean => refs[k] === id);
}

function mergeWrong(local: Doc, cloud: Doc, base: Pending): Doc {
  const wrong = Math.max(0, Number(local['wrongCount']) - base.wrong);
  const right = Math.max(0, Number(local['rightCount']) - base.right);
  // 对方也复习了同一道题时，接着对方的进度推进连续答对和复习时间。
  const entry = parseWrongEntry(cloud);
  if (entry && wrong === 0 && right > 0 && right <= 10000) {
    const book = [entry];
    const bank = new QuizBank(entry.bankId, entry.bankName);
    for (let i = 0; i < right; i++) { applyWrongRight(book, bank, entry.question, Number(local['timestamp'])); }
    return wrongEntryToJson(book[0]);
  }
  const merged = copyJson(local);
  merged['wrongCount'] = wrong + Number(cloud['wrongCount']);
  merged['rightCount'] = right + Number(cloud['rightCount']);
  return merged;
}

// 遇到过期提交，先在副本上合并。只有整批通过校验并落盘后才推进游标。
export function mergePage(state: Doc, j: Journal, incoming: Change[], head: number, protectActive: boolean = false): Doc {
  const docs = project(state, j.parked, j.evictCandidates ?? []);
  const dirty = new Map<string, Pending>();
  for (const p of j.pending) { dirty.set(p.key, p); }
  const rawActive = jsonRecord(state['practiceSession']);
  let liveId = snapshotSessionId(rawActive);
  let wasParked = isParkedSnapshot(rawActive, j.parked);
  let preservedParked: Doc | null = wasParked ? rawActive : null;
  const liveBeforeMerge: Doc | null = liveId.length > 0 ? copyJson(rawActive) : null;

  for (const c of incoming) {
    if (!c.Key.startsWith('session:')) { continue; }
    const id = c.Key.substring(8);
    const local = docs.get(c.Key);
    const name = decodeURIComponent(id);
    j.remote = j.remote.filter((s: string): boolean => s !== name);
    if (c.Value !== null) { j.remote.unshift(name); }
    if (local === undefined || equal(c.Key, local, c.Value ?? undefined)) { continue; }
    let hasLocalEdit = false;
    for (const k of dirty.keys()) {
      if (belongs(k, id)) {
        hasLocalEdit = true;
        break;
      }
    }
    const isProtectedLive = protectActive && !wasParked && liveId === name;
    if (!hasLocalEdit && !isProtectedLive) { continue; }
    const fork = tryJoinPractice(docs, id);
    if (fork === null) { continue; }
    const next = newPracticeId();
    fork['sessionId'] = next;
    // 本机只看过上一版且正在答题页查看时，保留可切回的现场。等实际作答后才发布新分支。
    if (hasLocalEdit) {
      if (liveId === name) { liveId = next; }
      const branch = new Map<string, Doc>();
      splitPractice(branch, fork, fork['isCurrent'] !== false);
      for (const k of branch.keys()) {
        docs.set(k, branch.get(k) as Doc);
        dirty.set(k, new Pending(k));
      }
    } else {
      j.parked.push(next + '/' + String(fork['revision'] ?? ''));
      preservedParked = fork;
      wasParked = true;
      liveId = next;
    }
    for (const k of dirty.keys()) { if (belongs(k, id)) { dirty.delete(k); } }
  }
  for (const c of incoming) {
    const key = c.Key;
    if (key.startsWith('note:') && c.Value && rowKey(parts.indexOf('pendingNotes'), c.Value) !== key) {
      throw new Error('待做笔记编号不一致');
    }
    const p = dirty.get(key);
    const local = docs.get(key);
    if (key.startsWith('bank:') && local && c.Value === null &&
      usesBank(jsonRecord(state['practiceSession']), String(local['id']))) {
      dirty.set(key, new Pending(key));
      j.conflicts.push(c);
      continue;
    }
    if (p === undefined) { apply(docs, c); continue; }
    // 离线改答可能撤销一次判题甚至移除整条错题。并发复习不能按新增次数合并或直接覆盖。
    if (key.startsWith('wrong:') && p.answerReplaced) {
      if (equal(key, local, c.Value ?? undefined)) { dirty.delete(key); }
      else {
        j.conflicts = j.conflicts.filter((v: Change): boolean => v.Key !== key);
        j.conflicts.push(c);
      }
    } else if (key.startsWith('wrong:') && local && c.Value && p.imported) {
      if (equal(key, local, c.Value)) { dirty.delete(key); }
      else {
        const latest = Number(local['timestamp']) > Number(c.Value['timestamp']) ? local : c.Value;
        const restored = copyJson(latest);
        restored['wrongCount'] = Math.max(Number(local['wrongCount']), Number(c.Value['wrongCount']));
        restored['rightCount'] = Math.max(Number(local['rightCount']), Number(c.Value['rightCount']));
        docs.set(key, restored);
        dirty.set(key, new Pending(key, c.Value));
      }
    } else if (key.startsWith('wrong:') && local && c.Value) {
      docs.set(key, mergeWrong(local, c.Value, p));
      dirty.set(key, new Pending(key, c.Value));
    } else if (equal(key, local, c.Value ?? undefined)) {
      dirty.delete(key);
    } else if (key.startsWith('note:') && local && c.Value) {
      // 同时加入时保留最早时间。远端已是较早记录就不再回传。
      if (Number(c.Value['addedAt']) <= Number(local['addedAt'])) {
        apply(docs, c);
        dirty.delete(key);
      }
    } else if (key.startsWith('bank:') || key.startsWith('record:') || key.startsWith('note:')) {
      j.conflicts = j.conflicts.filter((v: Change): boolean => v.Key !== key);
      j.conflicts.push(c);
    }
  }
  j.pending = Array.from(dirty.values());
  j.cursor = head;
  return assemble(state, docs, j, protectActive, preservedParked, liveId, wasParked, liveBeforeMerge);
}

/**
 * 在普通队列清空且已拉取最新远端版本后，计算独立的云端自动清理批次：
 * - 删除超出 5 场限制、无有效提交的非当前练习、已完成但仍残留的练习（session:/sheet:/answer:*）；
 * - 将并发产生的多余 isCurrent=true 保留练习降级为 isCurrent=false（确保云端当前候选唯一）；
 * - 清理无对应 session: 的孤立 sheet:/answer:*。
 */
export function buildCleanupPlan(j: Journal, docs: Docs): CleanupPlan | null {
  const done: string[] = [];
  const bankIds = new Set<string>();
  const allSessions: Doc[] = [];
  const sessionHeaders = new Map<string, Doc>();
  for (const key of docs.keys()) {
    const row = docs.get(key) as Doc;
    if (key.startsWith('done:')) {
      done.push(String(row['id']));
    } else if (key.startsWith('bank:')) {
      if (typeof row['id'] === 'string') { bankIds.add(row['id'] as string); }
    } else if (key.startsWith('session:')) {
      const encId = key.substring(8);
      sessionHeaders.set(encId, row);
      const joined = tryJoinPractice(docs, encId);
      if (joined !== null) {
        allSessions.push(joined);
      }
    }
  }
  const selection = selectAccountPractices(allSessions, done, MAX_SAVED_PRACTICES, bankIds);
  const keepIds = new Set<string>();
  if (selection.current !== null) { keepIds.add(snapshotSessionId(selection.current)); }
  for (let i = 0; i < selection.saved.length; i++) { keepIds.add(snapshotSessionId(selection.saved[i])); }

  const changes: Change[] = [];
  const queuedKeys = new Set<string>();
  const revisions: Record<string, string> = {};

  // 1. 删除应淘汰、无有效提交、已完成残留或损坏的会话及其全部 sheet:/answer:*
  for (const encId of sessionHeaders.keys()) {
    let sid = '';
    try { sid = decodeURIComponent(encId); } catch (_err) { sid = ''; }
    if (sid.length > 0 && keepIds.has(sid)) { continue; }
    const header = sessionHeaders.get(encId);
    if (sid.length > 0) {
      revisions[sid] = String(header?.['revision'] ?? '');
    }
    for (const k of docs.keys()) {
      if (belongs(k, encId) && !queuedKeys.has(k)) {
        queuedKeys.add(k);
        changes.push(new Change(k, null));
      }
    }
  }

  // 2. 清理无对应 session: 的孤立 sheet:/answer:*
  for (const k of docs.keys()) {
    if ((k.startsWith('sheet:') || k.startsWith('answer:')) && !queuedKeys.has(k)) {
      const encId = sessionIdFromDocKey(k);
      if (encId.length > 0 && !sessionHeaders.has(encId)) {
        queuedKeys.add(k);
        changes.push(new Change(k, null));
      }
    }
  }

  // 3. 并发产生的落选当前候选若留在前 5 场中，将其云端头部降级为 isCurrent=false
  const demoteSet = new Set<string>(selection.demotedIds);
  for (let i = 0; i < (j.demotePending ?? []).length; i++) {
    demoteSet.add(j.demotePending[i]);
  }
  for (let i = 0; i < selection.saved.length; i++) {
    const sid = snapshotSessionId(selection.saved[i]);
    if (!demoteSet.has(sid)) { continue; }
    const encId = encodeURIComponent(sid);
    const headerKey = 'session:' + encId;
    const header = sessionHeaders.get(encId);
    if (header !== undefined && !queuedKeys.has(headerKey)) {
      const nextHeader = copyJson(header);
      nextHeader['isCurrent'] = false;
      queuedKeys.add(headerKey);
      changes.push(new Change(headerKey, nextHeader));
    }
  }

  if (changes.length === 0) {
    return null;
  }
  const batch = new Batch();
  batch.Base = j.cursor;
  batch.Changes = changes;
  return new CleanupPlan(batch, revisions);
}

/** 清理批次收到成功回执后，原子清理本机已确认淘汰的候选；若清理途中本机又编辑了该会话则自动重排上传。 */
export function applyCleanupAck(
  state: Doc,
  j: Journal,
  docs: Docs,
  batch: Batch,
  revisions: Record<string, string>
): CleanupAckResult {
  const nextState = shallowCopyRecord(state);
  const nextDocs = new Map<string, Doc>(docs);
  const current = jsonRecord(nextState['practiceSession']);
  const deferredRaw = nextState['deferredPracticeSession'];
  const deferred = (deferredRaw !== undefined && deferredRaw !== null && typeof deferredRaw === 'object' && !Array.isArray(deferredRaw))
    ? deferredRaw as Doc : ({} as Doc);
  let saved = jsonArray(nextState['savedPractices']).map((v: Object): Doc => jsonRecord(v));
  const pendingKeys = new Set<string>(j.pending.map((p: Pending): string => p.key));
  const revivedIds = new Set<string>();
  const evictedConfirmed = new Set<string>();

  const findLocalRevision = (sid: string): string | null => {
    if (snapshotSessionId(current) === sid) { return String(current['revision'] ?? ''); }
    if (snapshotSessionId(deferred) === sid) { return String(deferred['revision'] ?? ''); }
    const found = saved.find((s: Doc): boolean => snapshotSessionId(s) === sid);
    return found !== undefined ? String(found['revision'] ?? '') : null;
  };

  for (const sid of Object.keys(revisions)) {
    const localRev = findLocalRevision(sid);
    if (localRev !== null && localRev !== revisions[sid]) {
      // 清理在途期间本机又恢复或作答了该练习：不删除本机数据，把整场练习重新排入普通队列。
      revivedIds.add(sid);
      const encId = encodeURIComponent(sid);
      for (const k of nextDocs.keys()) {
        if (belongs(k, encId) && !pendingKeys.has(k)) {
          pendingKeys.add(k);
          j.pending.push(new Pending(k));
        }
      }
    } else {
      evictedConfirmed.add(sid);
    }
  }

  let uiChanged = false;
  const beforeSavedLen = saved.length;
  saved = saved.filter((s: Doc): boolean => !evictedConfirmed.has(snapshotSessionId(s)));
  if (saved.length !== beforeSavedLen) { uiChanged = true; }
  nextState['savedPractices'] = saved;

  j.evictCandidates = (j.evictCandidates ?? []).filter((s: Doc): boolean => {
    const sid = snapshotSessionId(s);
    return !evictedConfirmed.has(sid) && !revivedIds.has(sid);
  });
  j.remote = j.remote.filter((sid: string): boolean => !evictedConfirmed.has(sid));
  j.parked = j.parked.filter((entry: string): boolean => {
    const slash = entry.indexOf('/');
    const sid = slash >= 0 ? entry.substring(0, slash) : entry;
    return !evictedConfirmed.has(sid);
  });

  const demotedConfirmed = new Set<string>();
  for (let i = 0; i < batch.Changes.length; i++) {
    const c = batch.Changes[i];
    const encId = sessionIdFromDocKey(c.Key);
    let sid = '';
    try { sid = encId.length > 0 ? decodeURIComponent(encId) : ''; } catch (_err) { sid = ''; }
    if (sid.length > 0 && revivedIds.has(sid)) { continue; }
    if (c.Value === null) {
      nextDocs.delete(c.Key);
    } else if (c.Key.startsWith('session:')) {
      if (!pendingKeys.has(c.Key)) {
        nextDocs.set(c.Key, c.Value);
      }
      if (sid.length > 0) { demotedConfirmed.add(sid); }
    }
  }
  j.demotePending = (j.demotePending ?? []).filter((sid: string): boolean =>
    !demotedConfirmed.has(sid) && !evictedConfirmed.has(sid));

  return new CleanupAckResult(nextState, nextDocs, uiChanged);
}

export function chooseConflict(state: Doc, j: Journal, useRemote: boolean): Doc {
  const conflict = j.conflicts.shift();
  if (!conflict || !useRemote) { return state; }
  const docs = project(state, j.parked, j.evictCandidates ?? []);
  apply(docs, conflict);
  j.pending = j.pending.filter((p: Pending): boolean => p.key !== conflict.Key);
  if (conflict.Key.startsWith('bank:') && conflict.Value === null) {
    const id = decodeURIComponent(conflict.Key.substring(5));
    const removed: string[] = [];
    for (const k of docs.keys()) {
      if (k.startsWith('sheet:') && usesBank(docs.get(k) as Doc, id)) { removed.push(k.substring(6)); }
    }
    for (const k of docs.keys()) {
      if (removed.some((sid: string): boolean => belongs(k, sid))) { docs.delete(k); }
    }
    j.pending = j.pending.filter((p: Pending): boolean => !removed.some((sid: string): boolean => belongs(p.key, sid)));
  }
  const rawActive = jsonRecord(state['practiceSession']);
  const liveId = snapshotSessionId(rawActive);
  return assemble(state, docs, j, false, null, liveId, false, null);
}
