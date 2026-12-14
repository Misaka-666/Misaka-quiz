import { jsonRecord, jsonArray, newPracticeId, copyJson } from './ContinuationCodec';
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
function splitPractice(docs: Docs, raw: Doc): void {
  const id = encodeURIComponent(String(raw['sessionId']));
  const sheet: Doc = { 'questions': raw['questions'], 'keys': raw['keys'], 'banks': raw['banks'] };
  const header: Doc = {};
  for (const field of Object.keys(raw)) {
    if (field !== 'keys' && field !== 'banks' && field !== 'questions' && field !== 'results') { header[field] = raw[field]; }
  }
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

export function project(state: Doc, parked: string[] = []): Docs {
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
    if (!parked.includes(String(snapshot['sessionId']) + '/' + String(snapshot['revision']))) { splitPractice(docs, snapshot); }
  }
  const active = jsonRecord(state['practiceSession']);
  if (active['sessionId'] && !parked.includes(String(active['sessionId']) + '/' + String(active['revision']))) {
    splitPractice(docs, active);
  }
  return docs;
}

function joinPractice(docs: Docs, id: string): Doc {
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

function assemble(state: Doc, docs: Docs, active: string, journal: Journal): Doc {
  const result: Doc = {};
  for (const field of Object.keys(state)) { result[field] = state[field]; }
  const progress: Doc = {};
  const saved: Doc[] = [];
  const done: string[] = [];
  const orphaned = new Set<string>();
  result['practiceSession'] = {} as Doc;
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
      (result[parts[i]] as Doc[]).push(row);
    } else if (key.startsWith('progress:')) {
      const name = decodeURIComponent(key.substring(9));
      if (name === '__proto__' || name === 'constructor' || name === 'prototype') { throw new Error('进度名称无效'); }
      progress[name] = row['index'];
    } else if (key.startsWith('done:')) {
      done.push(String(row['id']));
    } else if (key.startsWith('session:')) {
      const snap = joinPractice(docs, key.substring(8));
      if (snap['sessionId'] === active) { result['practiceSession'] = snap; }
      else { saved.push(snap); }
    }
  }
  if (orphaned.size) {
    journal.conflicts = journal.conflicts.filter((c: Change): boolean => !orphaned.has(c.Key));
    for (const p of journal.pending) { orphaned.delete(p.key); }
    for (const key of orphaned) { journal.pending.push(new Pending(key)); }
  }
  result['savedPractices'] = saved;
  result['completedPracticeIds'] = done;
  result['practiceSequentialProgress'] = progress;
  return result;
}

function equal(key: string, a: Doc | undefined, b: Doc | undefined): boolean {
  if (a === b) { return true; }
  if (a === undefined || b === undefined) { return false; }
  // elapsedMs 和 startedAt 在恢复后会变，不能因此制造同步循环。
  if (key.startsWith('session:')) {
    return a['revision'] === b['revision'] && a['transferred'] === b['transferred'] &&
      a['reciteMode'] === b['reciteMode'] && a['shuffleEnabled'] === b['shuffleEnabled'] &&
      a['sequentialBankId'] === b['sequentialBankId'];
  }
  return JSON.stringify(a) === JSON.stringify(b);
}

export function track(before: Docs, after: Docs, pending: Pending[]): Pending[] {
  const changes = pending.slice();
  const known = new Set<string>(pending.map((p: Pending): string => p.key));
  const compare = (key: string): void => {
    if (!known.has(key) && !equal(key, before.get(key), after.get(key))) {
      changes.push(new Pending(key, before.get(key)));
      known.add(key);
    }
  };
  for (const key of before.keys()) { compare(key); }
  for (const key of after.keys()) { if (!before.has(key)) { compare(key); } }
  return changes;
}

export function beginBatch(j: Journal, docs: Docs): void {
  const b = new Batch();
  b.Base = j.cursor;
  for (const p of j.pending) { b.Changes.push(new Change(p.key, docs.get(p.key) ?? null)); }
  j.sending = j.pending;
  j.pending = [];
  j.flight = b;
}

export function staleBatch(j: Journal): void {
  const keys = new Set<string>(j.sending.map((p: Pending): string => p.key));
  j.pending = j.sending.concat(j.pending.filter((p: Pending): boolean => !keys.has(p.key)));
  j.sending = [];
  j.flight = null;
}

function apply(docs: Docs, c: Change): void {
  if (c.Value === null) { docs.delete(c.Key); } else { docs.set(c.Key, c.Value); }
}

function belongs(key: string, id: string): boolean {
  return key === 'sheet:' + id || key === 'session:' + id || key.startsWith('answer:' + id + ':');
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
export function mergePage(state: Doc, j: Journal, incoming: Change[], head: number): Doc {
  const docs = project(state);
  const dirty = new Map<string, Pending>();
  for (const p of j.pending) { dirty.set(p.key, p); }
  let active = String(jsonRecord(state['practiceSession'])['sessionId'] ?? '');
  for (const c of incoming) {
    if (!c.Key.startsWith('session:')) { continue; }
    const id = c.Key.substring(8);
    const local = docs.get(c.Key);
    const name = decodeURIComponent(id);
    j.remote = j.remote.filter((s: string): boolean => s !== name);
    if (c.Value !== null) { j.remote.unshift(name); }
    if (local === undefined || equal(c.Key, local, c.Value ?? undefined)) { continue; }
    if (active !== name && !dirty.has(c.Key)) { continue; }
    const fork = joinPractice(docs, id);
    const next = newPracticeId();
    fork['sessionId'] = next;
    // 本机只看过上一版时，保留可切回的现场。等实际作答后才发布新分支。
    const publish = dirty.has(c.Key);
    if (!publish) { j.parked.push(next + '/' + String(fork['revision'])); }
    if (active === name) { active = next; }
    const branch = new Map<string, Doc>();
    splitPractice(branch, fork);
    for (const k of branch.keys()) {
      docs.set(k, branch.get(k) as Doc);
      if (publish) { dirty.set(k, new Pending(k)); }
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
    if (key.startsWith('wrong:') && local && c.Value && p.imported) {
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
  return assemble(state, docs, active, j);
}

export function chooseConflict(state: Doc, j: Journal, useRemote: boolean): Doc {
  const conflict = j.conflicts.shift();
  if (!conflict || !useRemote) { return state; }
  const docs = project(state);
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
  return assemble(state, docs, String(jsonRecord(state['practiceSession'])['sessionId'] ?? ''), j);
}
