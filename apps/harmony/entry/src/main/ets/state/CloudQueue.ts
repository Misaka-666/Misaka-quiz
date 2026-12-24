import { diagnostics, LogOperation } from './Diagnostics';
import {
  Journal, Batch, Change, Page, beginBatch, staleBatch, mergePage, chooseConflict,
  track, project, joinPractice, buildCleanupPlan, applyCleanupAck
} from './CloudCodec';
import type { Doc, Docs } from './CloudCodec';
import { snapshotSessionId, snapshotBanksExist } from './PracticeRetention';

export interface CloudIO {
  save: (data: Doc, journal: Journal, apply: boolean) => boolean;
  flush: () => boolean;
  push: (batch: Batch) => Promise<number>;
  pull: (cursor: number) => Promise<Page>;
  protectActive?: () => boolean;
}

function copyStringRecord(source: Record<string, string> | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (source === undefined || source === null) {
    return out;
  }
  const keys = Object.keys(source);
  for (let i = 0; i < keys.length; i++) {
    out[keys[i]] = source[keys[i]];
  }
  return out;
}

function copyJournal(source: Journal): Journal {
  const j = new Journal();
  j.url = source.url;
  j.userId = source.userId ?? '';
  j.username = source.username ?? '';
  j.device = source.device;
  j.cursor = source.cursor;
  j.last = source.last;
  j.pending = source.pending.slice();
  j.sending = source.sending;
  j.flight = source.flight;
  j.conflicts = source.conflicts.slice();
  j.remote = source.remote.slice();
  j.parked = (source.parked ?? []).slice();
  j.evictCandidates = (source.evictCandidates ?? []).slice();
  j.demotePending = (source.demotePending ?? []).slice();
  j.flightIsCleanup = source.flightIsCleanup === true;
  j.cleanupRevisions = copyStringRecord(source.cleanupRevisions);
  return j;
}

export function resumeAccount(previous: Journal | null, login: Journal, legacyOwner: boolean): Journal {
  if (!previous) { return login; }
  if (previous.url.toLowerCase() !== login.url ||
    (previous.userId ? previous.userId !== login.userId : !legacyOwner)) {
    throw new Error('本机数据属于其他账号。换人前请先在数据管理中备份并清除本机数据。');
  }
  const j = copyJournal(previous);
  j.url = login.url;
  j.userId = login.userId;
  j.username = login.username;
  j.device = login.device;
  return j;
}

function isObjectRecord(value: Object | undefined): boolean {
  return value !== undefined && value !== null && typeof value === 'object' && !Array.isArray(value);
}

export class CloudQueue {
  trace: LogOperation | null = null;
  journal: Journal;
  private state: Doc;
  private docs: Docs;
  private io: CloudIO;
  private stopped: boolean = false;
  private initialImport: boolean = false;
  private running: Promise<boolean> | null = null;
  status: (message: string) => void = (_message: string): void => {};

  constructor(state: Doc, journal: Journal, io: CloudIO, initial: boolean = false) {
    this.io = io;
    this.initialImport = initial;
    this.journal = copyJournal(journal);
    this.state = state;
    this.docs = initial ? new Map<string, Doc>() : project(state, this.journal.parked, this.journal.evictCandidates);
  }

  stop(): void { this.stopped = true; }

  private commit(j: Journal, data: Doc = this.state, apply: boolean = false, docs: Docs = this.docs): void {
    if (this.stopped) { throw new Error('同步已停止'); }
    if (!this.io.save(data, j, apply)) { throw new Error('本机保存失败'); }
    this.state = data;
    this.journal = j;
    this.docs = docs;
  }

  /** 将旧存档等外部超量候选挂入待核对列表，等待远端合并后再决定是否淘汰。 */
  stageEvictCandidates(candidates: Doc[]): void {
    if (candidates.length === 0) { return; }
    const existing = new Set<string>(this.journal.evictCandidates.map((s: Doc): string => snapshotSessionId(s)));
    for (let i = 0; i < candidates.length; i++) {
      const sid = snapshotSessionId(candidates[i]);
      if (sid.length > 0 && !existing.has(sid)) {
        this.journal.evictCandidates.push(candidates[i]);
        existing.add(sid);
      }
    }
    this.docs = project(this.state, this.journal.parked, this.journal.evictCandidates);
  }

  capture(state: Doc): boolean {
    const j = copyJournal(this.journal);
    const current = isObjectRecord(state['practiceSession']) ? state['practiceSession'] as Doc : ({} as Doc);
    const deferred = isObjectRecord(state['deferredPracticeSession']) ? state['deferredPracticeSession'] as Doc : ({} as Doc);
    const saved = Array.isArray(state['savedPractices']) ? (state['savedPractices'] as Object[]).filter((v: Object): boolean => isObjectRecord(v)) as Doc[] : [];
    const completed = new Set<string>(
      Array.isArray(state['completedPracticeIds'])
        ? (state['completedPracticeIds'] as Object[]).filter((v: Object): boolean => typeof v === 'string') as string[]
        : []
    );
    const validBankIds = new Set<string>();
    if (Array.isArray(state['banks'])) {
      const bankRows = state['banks'] as Object[];
      for (let i = 0; i < bankRows.length; i++) {
        if (isObjectRecord(bankRows[i])) {
          const id = (bankRows[i] as Doc)['id'];
          if (typeof id === 'string' && id.length > 0) { validBankIds.add(id as string); }
        }
      }
    }

    const snapshots: Doc[] = saved.slice();
    if (snapshotSessionId(current).length > 0) { snapshots.push(current); }
    if (snapshotSessionId(deferred).length > 0) { snapshots.push(deferred); }
    j.parked = j.parked.filter((key: string): boolean => snapshots.some((s: Doc): boolean =>
      key === snapshotSessionId(s) + '/' + String(s['revision'] ?? '')));

    const activeStateIds = new Set<string>();
    for (let i = 0; i < snapshots.length; i++) {
      const sid = snapshotSessionId(snapshots[i]);
      if (sid.length > 0) { activeStateIds.add(sid); }
    }

    // 保留本机超量或空替换的会话到 evictCandidates，避免误进普通删除队列；
    // 主动结束（completed）或关联题库被删的会话不进入 evictCandidates，走正常删除。
    const evictById = new Map<string, Doc>();
    for (let i = 0; i < j.evictCandidates.length; i++) {
      const cand = j.evictCandidates[i];
      const sid = snapshotSessionId(cand);
      if (sid.length > 0 && !activeStateIds.has(sid) && !completed.has(sid) && snapshotBanksExist(cand, validBankIds)) {
        evictById.set(sid, cand);
      }
    }
    for (const key of this.docs.keys()) {
      if (!key.startsWith('session:')) { continue; }
      const encId = key.substring(8);
      let sid = '';
      try { sid = decodeURIComponent(encId); } catch (_err) { continue; }
      if (sid.length === 0 || activeStateIds.has(sid) || completed.has(sid) || evictById.has(sid)) { continue; }
      try {
        const oldSnap = joinPractice(this.docs, encId);
        if (snapshotBanksExist(oldSnap, validBankIds)) {
          evictById.set(sid, oldSnap);
        }
      } catch (_err) {
        // 忽略结构不完整的旧投影条目，防止误判删除。
      }
    }
    j.evictCandidates = Array.from(evictById.values());

    const docs = project(state, j.parked, j.evictCandidates);
    const currentId = snapshotSessionId(current);
    const savedIds = new Set<string>(saved.map((s: Doc): string => snapshotSessionId(s)));
    j.remote = j.remote.filter((id: string): boolean => id !== currentId && savedIds.has(id) && docs.has('session:' + encodeURIComponent(id)));

    j.pending = track(this.docs, docs, j.pending);
    if (this.initialImport) {
      for (const p of j.pending) { if (p.key.startsWith('wrong:')) { p.imported = true; } }
    }
    // 首批直接随本地作答落盘。网络期间的新操作另排队，不能改写正在发送的批次。
    if (!this.running && !j.flight && j.pending.length > 0 && !j.conflicts.length) { beginBatch(j, docs); }
    this.commit(j, state, false, docs);
    this.initialImport = false;
    return j.pending.length > 0 || j.flight !== null || j.evictCandidates.length > 0 || j.demotePending.length > 0;
  }

  resolve(useRemote: boolean): void {
    const j = copyJournal(this.journal);
    const data = chooseConflict(this.state, j, useRemote);
    this.commit(j, data, useRemote, project(data, j.parked, j.evictCandidates));
  }

  run(): Promise<boolean> {
    if (this.running === null) {
      this.running = this.drain().finally((): void => { this.running = null; });
    }
    return this.running;
  }

  private ensureSaved(): void {
    if (this.stopped || !this.io.flush()) { throw new Error('本机尚未保存'); }
  }

  private async drain(): Promise<boolean> {
    let changed = false;
    while (!this.stopped) {
      this.ensureSaved();
      if (this.journal.conflicts.length > 0) {
        diagnostics.record('等待处理冲突', '等待', this.journal.conflicts.length, 0, this.trace);
        throw new Error('有冲突待处理');
      }
      if (!this.journal.flight && this.journal.pending.length > 0) {
        const ready = copyJournal(this.journal);
        beginBatch(ready, this.docs);
        this.commit(ready);
      }
      const batch = this.journal.flight;
      if (batch !== null) {
        const wasCleanup = this.journal.flightIsCleanup;
        const cleanupRevisions = copyStringRecord(this.journal.cleanupRevisions);
        this.status(wasCleanup ? '正在清理旧暂存' : '正在上传');
        diagnostics.record('推送', '开始', 0, 0, this.trace);
        const version = await this.io.push(batch);
        const ack = copyJournal(this.journal);
        if (version === -1) {
          diagnostics.record('冲突重算', '开始', 0, 0, this.trace);
          staleBatch(ack);
          if (wasCleanup) {
            // 自动清理遇到版本冲突：撤销旧淘汰决定，拉取远端合并后重算。
            this.commit(ack);
          } else {
            this.journal = ack;
          }
        } else {
          if (version !== batch.Base + batch.Changes.length) { throw new Error('服务器版本未确认'); }
          diagnostics.record('收到回执', '完成', batch.Changes.length, 0, this.trace);
          ack.cursor = version;
          ack.sending = [];
          ack.flight = null;
          ack.flightIsCleanup = false;
          ack.cleanupRevisions = {};
          if (wasCleanup) {
            const cleaned = applyCleanupAck(this.state, ack, this.docs, batch, cleanupRevisions);
            this.commit(ack, cleaned.state, cleaned.uiChanged, cleaned.docs);
          } else {
            // 下次原子写一并保存回执。中途退出仍可用原批次编号向服务端重取回执。
            this.journal = ack;
          }
          changed = true;
        }
      }
      this.status('正在核对更新');
      let cursor = this.journal.cursor;
      const updates = new Map<string, Change>();
      while (true) {
        diagnostics.record('拉取', '开始', 0, 0, this.trace);
        const page = await this.io.pull(cursor);
        if (!Number.isSafeInteger(page.Head) || !Number.isSafeInteger(page.Next) || page.Next > page.Head ||
          page.Next < cursor || !Array.isArray(page.Changes) ||
          (page.Next === cursor && (cursor !== page.Head || page.Changes.length > 0)) ||
          (page.Next > cursor && page.Changes.length === 0)) { throw new Error('服务器版本异常'); }
        for (const item of page.Changes) {
          if (typeof item.Key !== 'string' || !/^(bank|wrong|fav|slash|note|record|progress|session|sheet|answer|done):.+$/.test(item.Key) ||
            (item.Value !== null && (typeof item.Value !== 'object' || Array.isArray(item.Value)))) {
            throw new Error('无法识别云端记录');
          }
          updates.set(item.Key, item);
        }
        diagnostics.record('拉取', '完成', 0, 0, this.trace);
        cursor = page.Next;
        if (cursor === page.Head) { break; }
      }
      this.ensureSaved();
      if (updates.size > 0) {
        this.status('正在保存');
        const next = copyJournal(this.journal);
        const protect = this.io.protectActive !== undefined ? this.io.protectActive() : false;
        const data = mergePage(this.state, next, Array.from(updates.values()), cursor, protect);
        this.commit(next, data, true, project(data, next.parked, next.evictCandidates));
        changed = true;
        continue;
      }
      if (this.journal.pending.length > 0 || this.journal.flight !== null || this.journal.conflicts.length > 0) { continue; }
      // 普通队列空闲、无冲突且已核对最新服务器版本：按全账号规则生成独立自动清理批次。
      const plan = buildCleanupPlan(this.journal, this.docs);
      if (plan !== null) {
        const readyCleanup = copyJournal(this.journal);
        readyCleanup.flight = plan.batch;
        readyCleanup.flightIsCleanup = true;
        readyCleanup.cleanupRevisions = plan.revisions;
        readyCleanup.sending = [];
        this.commit(readyCleanup);
        continue;
      }
      const done = copyJournal(this.journal);
      done.last = Date.now();
      this.commit(done);
      return changed;
    }
    throw new Error('同步已停止');
  }
}
