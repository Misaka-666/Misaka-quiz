import { diagnostics } from './Diagnostics';
import { connection } from '@kit.NetworkKit';
import { fileIo } from '@kit.CoreFileKit';
import { CloudQueue, CloudIO, resumeAccount } from './CloudQueue';
import { CloudTransport } from './CloudTransport';
import { CloudAuthError, Doc, Batch, Journal, Page, project } from './CloudCodec';
import { FileStore } from './FileStore';

export class CloudSync {
  private queue: CloudQueue | null = null;
  private transport: CloudTransport | null = null;
  private dir: string = '';
  private retry: number = -1;
  private wait: number = 2000;
  private online: connection.NetConnection | null = null;
  private failedSave: boolean = false;
  private task: Promise<void> | null = null;
  private manual: boolean = false;
  private epoch: number = 0;
  private draft: number = -1;
  private dirtyDraft: boolean = false;
  saveLocal: () => boolean = (): boolean => false;
  saveState: (state: Doc, apply: boolean) => boolean = (_s: Doc, _a: boolean): boolean => false;
  protectActive: () => boolean = (): boolean => false;
  notify: (refresh: boolean, toast: string) => void = (_r: boolean, _t: string): void => {};
  private expired: boolean = false;
  busy: boolean = false;
  message: string = '';
  failure: string = '';
  success: number = 0;

  journal(): Journal { return this.queue?.journal ?? new Journal(); }
  enabled(): boolean { return this.queue !== null; }
  signedIn(): boolean {
    const j = this.journal();
    return !this.expired && !!j.userId && !!j.device;
  }
  pending(): number {
    const j = this.journal();
    return j.pending.length + j.sending.length + (j.flightIsCleanup && j.flight !== null ? 1 : 0);
  }
  isParked(sessionId: string, revision: string): boolean {
    if (!sessionId || !this.queue) { return false; }
    return (this.journal().parked ?? []).includes(sessionId + '/' + revision);
  }
  stageEvictCandidates(candidates: Doc[]): void {
    this.queue?.stageEvictCandidates(candidates);
  }

  private reset(remove: boolean): void {
    this.epoch++;
    this.queue?.stop();
    this.transport?.stop(remove);
    if (this.online) { try { this.online.unregister((): void => {}); } catch (_) {} }
    this.online = null;
    this.queue = null;
    this.transport = null;
    this.task = null;
    this.busy = false;
    this.manual = false;
    this.expired = false;
    this.failedSave = false;
    this.failure = '';
    this.message = '';
    this.success = 0;
    this.wait = 2000;
    this.dirtyDraft = false;
    clearTimeout(this.retry);
    clearTimeout(this.draft);
  }

  init(dir: string, state: Doc | null): void {
    this.reset(false);
    this.dir = dir;
    if (state && state['cloud']) {
      const j = state['cloud'] as Journal;
      this.attach(state, j, new CloudTransport(dir, j), false);
    }
  }

  private attach(state: Doc, j: Journal, transport: CloudTransport, initial: boolean): void {
    const io: CloudIO = {
      save: (data: Doc, journal: Journal, apply: boolean): boolean => {
        const stored: Doc = {};
        for (const key of Object.keys(data)) { if (key !== 'cloud') { stored[key] = data[key]; } }
        stored['cloud'] = journal;
        const saved = this.saveState(stored, apply);
        if (saved && apply) { this.notify(true, ''); }
        return saved;
      },
      flush: (): boolean => !this.failedSave && (!this.dirtyDraft || this.saveLocal()),
      push: (batch: Batch): Promise<number> => transport.push(batch),
      pull: (cursor: number): Promise<Page> => transport.pull(cursor),
      protectActive: (): boolean => this.protectActive()
    };
    this.transport = transport;
    this.queue = new CloudQueue(state, j, io, initial);
    this.queue.status = (text: string): void => { this.message = text; this.notify(false, ''); };
    if (!this.signedIn()) { return; }
    const epoch = this.epoch;
    try {
      const net = connection.createNetConnection();
      this.online = net;
      net.on('netAvailable', (): void => { if (this.epoch === epoch && this.signedIn()) { this.sync(false); } });
      net.on('netLost', (): void => {
        if (this.epoch === epoch && this.signedIn()) {
          this.failure = '网络已断开';
          this.notify(false, '');
          this.schedule(1000);
        }
      });
      net.register((): void => {});
    } catch (_) {}
  }

  async login(url: string, name: string, password: string, confirm: () => Promise<boolean>): Promise<boolean> {
    if (this.signedIn() || this.busy || !this.saveLocal()) { throw new Error('请先检查本地保存状态'); }
    const login = new Journal();
    login.url = url.trim().replace(/\/+$/, '').toLowerCase();
    if (this.queue && login.url !== this.journal().url.toLowerCase()) {
      throw new Error('本机数据已绑定其他服务器，请先备份并清除本机数据');
    }
    const channel = new CloudTransport(this.dir, login);
    this.busy = true;
    this.message = '正在登录';
    const epoch = this.epoch;
    let attached = false;
    try {
      const legacyOwner = await channel.login(login, name.trim(), password);
      if (epoch !== this.epoch) { return false; }
      const initial = !this.queue;
      if (this.queue) { resumeAccount(this.queue.journal, login, legacyOwner); }
      const before = FileStore.readJson(this.dir, 'misaka/state.json');
      if (!before) { throw new Error('无法读取存档'); }
      if ((initial || !this.journal().userId) && project(before).size > 0 && !await confirm()) { return false; }
      if (epoch !== this.epoch) { return false; }
      if (!this.saveLocal()) { throw new Error('本机保存失败'); }
      const state = FileStore.readJson(this.dir, 'misaka/state.json');
      if (!state) { throw new Error('无法读取存档'); }
      const old = this.queue?.journal ?? null;
      const j = resumeAccount(old, login, legacyOwner);
      if (!old?.userId) {
        const saved = FileStore.writeTextAtomic(this.dir, 'misaka/pre-cloud.json', JSON.stringify(state));
        diagnostics.record('合并前备份', saved ? '完成' : '写入失败');
        if (!saved) { throw new Error('无法保存合并前备份'); }
      }
      this.reset(true);
      try {
        this.attach(state, j, channel, initial);
        this.busy = true;
        if (!this.saveLocal()) { throw new Error('本机保存失败'); }
        attached = true;
      } catch (err) {
        this.init(this.dir, state);
        throw err as Error;
      }
    } finally {
      if (!attached && login.device) { channel.logout(); }
      if (attached || this.epoch === epoch) { this.busy = false; this.notify(false, ''); }
    }
    this.sync(true);
    return true;
  }

  // Keep tracking offline edits against the same account, even after logout.
  private pause(): void {
    this.expired = true;
    clearTimeout(this.retry);
    const j = this.journal();
    j.device = '';
    if (!this.saveLocal()) { throw new Error('本机保存失败'); }
  }

  async disconnect(): Promise<boolean> {
    if (this.busy) { throw new Error('请等待本次同步结束'); }
    const channel = this.transport;
    if (!channel) { return true; }
    this.busy = true;
    this.message = '正在退出';
    try {
      this.pause();
      return await channel.logout();
    } finally {
      this.busy = false;
      this.notify(true, '');
    }
  }

  clearLocal(): void {
    if (this.busy) { throw new Error('请等待本次同步结束'); }
    const path = this.dir + '/misaka/pre-cloud.json';
    if (fileIo.accessSync(path)) { fileIo.unlinkSync(path); }
    if (this.signedIn()) { this.transport?.logout(); }
    this.reset(true);
  }

  checkpoint(draft: boolean): void {
    clearTimeout(this.draft);
    this.dirtyDraft = true;
    if (draft) { this.draft = setTimeout((): void => { this.saveLocal(); }, 500); }
    else { this.saveLocal(); }
  }

  capture(state: Doc): boolean {
    const q = this.queue;
    if (!q) { return this.saveState(state, false); }
    try {
      const pending = q.capture(state);
      this.failedSave = false;
      this.dirtyDraft = false;
      clearTimeout(this.draft);
      if (pending && this.signedIn() && !this.busy) { this.schedule(0); }
      this.notify(false, '');
      return true;
    } catch (err) {
      this.failedSave = true;
      this.failure = (err as Error).message;
      this.notify(false, '');
      return false;
    }
  }

  resolve(remote: boolean): void {
    if (!this.queue || this.busy) { return; }
    this.queue.resolve(remote);
    this.notify(true, '');
    if (!this.journal().conflicts.length) { this.sync(true); }
  }

  private schedule(ms: number): void {
    clearTimeout(this.retry);
    this.retry = setTimeout((): void => { this.sync(false); }, ms);
  }

  sync(manual: boolean): void {
    const q = this.queue;
    if (!q || !this.signedIn() || this.journal().conflicts.length > 0) { return; }
    if (manual) { this.manual = true; }
    if (this.task || this.busy) { return; }
    clearTimeout(this.retry);
    this.busy = true;
    this.failure = '';
    const op = diagnostics.begin(manual ? '手动同步' : '自动同步', this.pending());
    q.trace = op;
    this.message = '正在保存';
    this.notify(false, '');
    if ((manual || this.failedSave) && !this.saveLocal()) {
      diagnostics.end(op, '写入失败');
      this.busy = false;
      this.failure = '本机保存失败';
      this.manual = false;
      this.notify(false, this.failure);
      return;
    }
    const epoch = this.epoch;
    this.task = q.run().then((changed: boolean): void => {
      if (epoch !== this.epoch) { diagnostics.end(op, '取消'); return; }
      diagnostics.end(op, changed ? '完成' : '无需更新', this.pending());
      this.wait = 2000;
      this.failure = '';
      this.message = changed ? '同步完成' : '已是最新';
      if (this.pending() === 0 && this.manual) { this.success++; }
    }).catch((err: Error): void => {
      if (epoch !== this.epoch) { diagnostics.end(op, '取消'); return; }
      diagnostics.end(op, err instanceof CloudAuthError ? '登录失效' : '失败', this.pending());
      this.failure = /[\u4e00-\u9fff]/.test(err.message) ? err.message : '同步数据异常';
      if (err instanceof CloudAuthError) {
        this.transport?.stop(true);
        try { this.pause(); } catch (_) { this.failure = '登录已失效，本机保存失败'; }
      } else if (!q.journal.conflicts.length) {
        diagnostics.record('等待重试', '等待', this.wait, 0, op);
        this.schedule(this.wait);
        this.wait = Math.min(60000, this.wait * 2);
      }
    }).finally((): void => {
      if (epoch !== this.epoch) { return; }
      this.busy = false;
      this.task = null;
      const tell = this.manual;
      this.manual = false;
      if (!this.failure && this.pending() > 0) { this.sync(tell); return; }
      this.notify(true, tell ? this.failure || this.message : '');
    });
  }
}
