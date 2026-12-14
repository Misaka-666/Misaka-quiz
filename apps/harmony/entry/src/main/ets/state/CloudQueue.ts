import { Journal, Batch, Change, Page, beginBatch, staleBatch, mergePage, chooseConflict, track, project } from './CloudCodec';
import type { Doc, Docs } from './CloudCodec';

export interface CloudIO {
  save: (data: Doc, journal: Journal, apply: boolean) => boolean;
  flush: () => boolean;
  push: (batch: Batch) => Promise<number>;
  pull: (cursor: number) => Promise<Page>;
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

export class CloudQueue {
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
    this.journal = journal;
    this.state = state;
    this.docs = initial ? new Map<string, Doc>() : project(state, journal.parked);
  }

  stop(): void { this.stopped = true; }

  private commit(j: Journal, data: Doc = this.state, apply: boolean = false, docs: Docs = this.docs): void {
    if (this.stopped) { throw new Error('同步已停止'); }
    if (!this.io.save(data, j, apply)) { throw new Error('本机保存失败'); }
    this.state = data;
    this.journal = j;
    this.docs = docs;
  }

  capture(state: Doc): boolean {
    const j = copyJournal(this.journal);
    const docs = project(state, j.parked);
    const current = state['practiceSession'] as Doc;
    j.remote = j.remote.filter((id: string): boolean => id !== current['sessionId'] && docs.has('session:' + encodeURIComponent(id)));
    const snapshots = (state['savedPractices'] as Doc[]).concat([current]);
    j.parked = j.parked.filter((key: string): boolean => snapshots.some((s: Doc): boolean =>
      key === String(s['sessionId']) + '/' + String(s['revision'])));
    j.pending = track(this.docs, docs, j.pending);
    if (this.initialImport) {
      for (const p of j.pending) { if (p.key.startsWith('wrong:')) { p.imported = true; } }
    }
    // 首批直接随本地作答落盘。网络期间的新操作另排队，不能改写正在发送的批次。
    if (!this.running && !j.flight && j.pending.length > 0 && !j.conflicts.length) { beginBatch(j, docs); }
    this.commit(j, state, false, docs);
    this.initialImport = false;
    return j.pending.length > 0 || j.flight !== null;
  }

  resolve(useRemote: boolean): void {
    const j = copyJournal(this.journal);
    const data = chooseConflict(this.state, j, useRemote);
    this.commit(j, data, useRemote, project(data, j.parked));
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
      if (this.journal.conflicts.length > 0) { throw new Error('有冲突待处理'); }
      if (!this.journal.flight && this.journal.pending.length > 0) {
        const ready = copyJournal(this.journal);
        beginBatch(ready, this.docs);
        this.commit(ready);
      }
      const batch = this.journal.flight;
      if (batch !== null) {
        this.status('正在上传');
        const version = await this.io.push(batch);
        const ack = copyJournal(this.journal);
        if (version === -1) {
          staleBatch(ack);
        } else {
          if (version !== batch.Base + batch.Changes.length) { throw new Error('服务器版本未确认'); }
          ack.cursor = version;
          ack.sending = [];
          ack.flight = null;
          changed = true;
        }
        // 下次原子写一并保存回执。中途退出仍可用原批次编号向服务端重取回执。
        this.journal = ack;
      }
      this.status('正在核对更新');
      let cursor = this.journal.cursor;
      const updates = new Map<string, Change>();
      while (true) {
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
        cursor = page.Next;
        if (cursor === page.Head) { break; }
      }
      this.ensureSaved();
      if (updates.size > 0) {
        this.status('正在保存');
        const next = copyJournal(this.journal);
        const data = mergePage(this.state, next, Array.from(updates.values()), cursor);
        this.commit(next, data, true, project(data, next.parked));
        changed = true;
        continue;
      }
      if (this.journal.pending.length > 0 || this.journal.flight !== null || this.journal.conflicts.length > 0) { continue; }
      const done = copyJournal(this.journal);
      done.last = Date.now();
      this.commit(done);
      return changed;
    }
    throw new Error('同步已停止');
  }
}
