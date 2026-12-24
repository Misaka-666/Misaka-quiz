// 事件、结果、格式和功能数组的下标会写入文件。只在末尾追加，不能重排。
// 每行依次为时间、时区偏移 + 840、启动号、序号、操作号、事件、结果、耗时、两个事件参数、修订摘要、修改号、版本。
// 落盘和导出都检查数值，禁止外部文本进入日志。
const events: string[] = [
  '应用启动','首页加载','进入前台','进入后台','读取存档','本机保存','同步落盘','合并前备份',
  '开始练习','恢复练习','修改答案','取消修改','提交答案','批量提交','保存草稿','练习结算',
  '暂存练习','超限淘汰','不符合暂存条件','保护答题现场','应用云端进度','手动同步','自动同步',
  '推送','拉取','收到回执','冲突重算','等待处理冲突','等待重试','交卷','保存考试结果',
  '导入题库','分享导入','恢复备份','导出备份','AI 请求','AI 流式请求','日志丢弃','恢复暂存',
  '应用暂缓进度','导入入库','AI 模型列表','恢复草稿','切换练习'
];
const outcomes: string[] = ['完成','开始','无存档','取消','已排队','无需更新','等待','失败','读取失败','空文件',
  '解析失败','序列化失败','建目录失败','打开失败','写入失败','写入不足','替换失败','登录失效',
  '网络异常','超时','流中断','HTTP 异常','解码失败','无有效题目','回执不符','存档校验失败','未完成','记录缺失'];
const formats: string[] = ['其他','txt','docx','xlsx','zip','json','doc','xls','csv'];
const features: string[] = ['测试连接', '导入核对', '导入补解析', '单题解析', '问 AI', '题库分析', '导入重构'];
export function logFeature(feature: string): number { return features.indexOf(feature) + 1; }
export function logFormat(name: string): number {
  return Math.max(0, formats.indexOf(name.slice(name.lastIndexOf('.') + 1).toLowerCase()));
}

export const LOG_LIMIT = 512 * 1024;
const week = 7 * 86400000;

export interface LogDisk {
  read: (slot: number) => Promise<string>;
  replace: (slot: number, body: string) => Promise<void>;
  append: (body: string) => Promise<void>;
  rotate: () => Promise<void>;
}

export class LogView {
  rows: number[][] = [];
  bytes: number = 0;
  damaged: number = 0;
  lost: number = 0;
  errors: number = 0;
}

export function logError(row: number[]): boolean { return row[6] >= 7; }

function validRow(row: number[]): boolean {
  return Array.isArray(row) && row.length === 13 &&
    row.every((v: number): boolean => Number.isSafeInteger(v) && v >= 0 && v < 1e14) &&
    row[1] <= 1680 && row[5] < events.length && row[6] < outcomes.length && row[12] <= 999999999;
}

export function logLine(r: number[]): string {
  const time = new Date(r[0] + (r[1] - 840) * 60000).toISOString().slice(0, 23).replace('T', ' ');
  const event = events[r[5]];
  let detail = '';
  if (event === '本机保存' || event === '同步落盘') {
    if (r[8]) { detail = ' 修改 ' + r[8] + '–' + r[9]; }
  } else if (event === '导入题库' || event === '分享导入' || event === '恢复备份') {
    detail = ' ' + (formats[r[8]] ?? '其他') + ' 数量 ' + r[9];
  } else if (event.startsWith('AI') || event === '推送' || event === '拉取') {
    if (r[8]) { detail = ' HTTP ' + r[8]; }
    if (r[9]) { detail += ' ' + (features[r[9] - 1] ?? '其他'); }
  } else if (r[8] && (r[10] || event === '提交答案' || event === '保存草稿')) {
    detail = ' 位置 ' + r[8] + ' 已交 ' + r[9];
  } else if (r[8]) { detail = event === '等待重试' ? ' ' + r[8] + 'ms' : ' 数量 ' + r[8]; }
  if (r[10]) { detail += ' 修订 ' + r[10].toString(16); }
  return time + '  ' + event + ' ' + outcomes[r[6]] + detail + (r[7] ? ' ' + r[7] + 'ms' : '') +
    '  #' + r[3] + '/' + r[4] + (r[11] ? ' 修改 ' + r[11] : '');
}

export function logReport(view: LogView): string {
  const rows = view.rows.filter(validRow);
  const lines = rows.map((r: number[]): string => 'v' + Math.floor(r[12] / 1000000) + '.' +
    Math.floor(r[12] / 1000) % 1000 + '.' + r[12] % 1000 +
    ' UTC' + (r[1] >= 840 ? '+' : '') + (r[1] - 840) / 60 + ' 启动 ' + r[2].toString(16) + ' ' + logLine(r));
  return ['Misaka Quiz 本机诊断日志', '异常 ' + view.errors + ' 条，丢弃 ' + view.lost + ' 条，损坏 ' + view.damaged +
    ' 条。缺少结束记录时证据不足，无法判断是否闪退。', '时间范围 ' +
    (rows.length ? new Date(rows[0][0]).toISOString() + ' 至 ' + new Date(rows[rows.length - 1][0]).toISOString() : '无记录'),
    '最近异常', ...lines.filter((_s: string, i: number): boolean => logError(rows[i])).slice(-5),
    '事件明细', ...lines].join('\n');
}

export function revisionTag(value: string): number {
  let tag = 0;
  for (let i = 0; i < value.length; i++) { tag = (Math.imul(tag, 31) + value.charCodeAt(i)) >>> 0; }
  return tag;
}

export class LogOperation {
  id: number;
  start: number = Date.now();
  event: string;
  constructor(id: number, event: string) { this.id = id; this.event = event; }
}

export class DiagnosticLog {
  private disk: LogDisk | null = null;
  private boot: number = Math.floor(Math.random() * 0xffffffff);
  private version: number = 0;
  private sequence: number = 0;
  private operation: number = 0;
  private pending: number[][] = [];
  private dropped: number = 0;
  private timer: number = -1;
  private tail: Promise<void> = Promise.resolve();
  private size: number = -1;
  private retryAt: number = 0;
  private generation: number = 0;
  private flushing: boolean = false;
  private lastPrune: number = 0;
  private damaged: number = 0;

  init(disk: LogDisk, version: string): void {
    if (this.disk !== null) { return; }
    this.disk = disk;
    const parts = version.split('.');
    const versionCode = Number(parts[0].replace(/^v/, '')) * 1000000 + Number(parts[1]) * 1000 + parseInt(parts[2]);
    this.version = Number.isSafeInteger(versionCode) && versionCode >= 0 && versionCode <= 999999999 ? versionCode : 0;
    this.record('应用启动');
    void this.flush();
  }

  begin(event: string, a: number = 0, b: number = 0): LogOperation {
    const op = new LogOperation(++this.operation, event);
    this.record(event, '开始', a, b, op);
    return op;
  }

  end(op: LogOperation, result: string, a: number = 0, b: number = 0, tag: number = 0): void {
    this.record(op.event, result, a, b, op, tag);
  }

  record(event: string, result: string = '完成', a: number = 0, b: number = 0, op: LogOperation | null = null,
    tag: number = 0, change: number = 0): void {
    if (!this.disk) { return; }
    const now = Date.now();
    const row = [now, 840 - new Date(now).getTimezoneOffset(), this.boot, ++this.sequence, op ? op.id : ++this.operation,
      events.indexOf(event), outcomes.indexOf(result), op ? Math.max(0, now - op.start) : 0, a, b, tag, change, this.version];
    if (!validRow(row)) { this.dropped++; return; }
    const last = this.pending[this.pending.length - 1];
    if (event === '保存草稿' && last && last[5] === row[5] && last[8] === a) {
      this.pending[this.pending.length - 1] = row;
      return;
    }
    if (this.pending.length >= 256) {
      const i = this.pending.findIndex((old: number[]): boolean => !logError(old));
      this.dropped++;
      if (i < 0 && !logError(row)) { return; }
      this.pending.splice(Math.max(0, i), 1);
    }
    this.pending.push(row);
    if (logError(row) || this.pending.length >= 32 || event === '进入后台') { void this.flush(); }
    else { this.schedule(); }
  }

  private schedule(): void {
    if (this.timer >= 0) { return; }
    this.timer = setTimeout((): void => {
      this.timer = -1;
      void this.flush();
    }, Math.max(1000, this.retryAt - Date.now()));
  }

  private serial(task: () => Promise<void>): Promise<void> {
    const run = this.tail.then(task);
    this.tail = run.catch((): void => {});
    return run;
  }

  private async scan(disk: LogDisk): Promise<LogView> {
    const view = new LogView();
    const now = Date.now();
    for (const slot of [1, 0]) {
      const raw = await disk.read(slot);
      let clean = '';
      let processed = 0;
      const seen = new Set<string>();
      for (const line of raw.split('\n')) {
        if (++processed % 500 === 0) { await new Promise<void>((resolve): void => { setTimeout(resolve, 0); }); }
        if (!line) { continue; }
        try {
          const row = JSON.parse(line) as number[];
          if (!validRow(row)) { this.damaged++; continue; }
          if (now - row[0] > week) { continue; }
          const key = row[2] + '/' + row[3];
          if (seen.has(key)) { continue; }
          seen.add(key);
          clean += JSON.stringify(row) + '\n';
          view.rows.push(row);
          if (logError(row)) { view.errors++; }
          if (events[row[5]] === '日志丢弃') { view.lost += row[8]; }
        } catch (_) { this.damaged++; }
      }
      if (clean !== raw) { await disk.replace(slot, clean); }
      if (slot === 0) { this.size = clean.length; }
      view.bytes += clean.length;
    }
    view.damaged = this.damaged;
    this.lastPrune = now;
    return view;
  }

  private async write(disk: LogDisk, epoch: number): Promise<void> {
    if (epoch !== this.generation) { return; }
    if (this.size < 0 || Date.now() - this.lastPrune > 86400000) { await this.scan(disk); }
    if (epoch !== this.generation) { return; }
    if (this.dropped > 0) {
      if (this.pending.length === 256) {
        const ordinary = this.pending.findIndex((r: number[]): boolean => !logError(r));
        this.pending.splice(Math.max(0, ordinary), 1);
        this.dropped++;
      }
      const count = this.dropped;
      this.dropped = 0;
      this.record('日志丢弃', '记录缺失', count);
    }
    const rows = this.pending;
    this.pending = [];
    if (!rows.length) { return; }
    // 数字数组序列化后全是 ASCII，字符数就是 UTF-8 字节数。
    const body = rows.map((r: number[]): string => JSON.stringify(r)).join('\n') + '\n';
    try {
      if (this.size + body.length > LOG_LIMIT) { await disk.rotate(); this.size = 0; }
      await disk.append(body);
      this.size += body.length;
    } catch (_) {
      this.size = -1;
      if (epoch === this.generation) {
        this.pending = rows.concat(this.pending);
        while (this.pending.length > 256) {
          const ordinary = this.pending.findIndex((r: number[]): boolean => !logError(r));
          this.pending.splice(Math.max(0, ordinary), 1);
          this.dropped++;
        }
      }
      throw new Error('日志写入失败');
    }
  }

  async flush(): Promise<void> {
    const disk = this.disk;
    if (!disk || this.flushing) { return; }
    if (Date.now() < this.retryAt) { this.schedule(); return; }
    this.flushing = true;
    const epoch = this.generation;
    try { await this.serial((): Promise<void> => this.write(disk, epoch)); }
    catch (_) { this.retryAt = Date.now() + 5000; }
    finally {
      this.flushing = false;
      if (this.pending.length || this.dropped) { this.schedule(); }
    }
  }

  async view(): Promise<LogView> {
    const disk = this.disk;
    let view = new LogView();
    const epoch = this.generation;
    if (disk) {
      await this.serial(async (): Promise<void> => {
        await this.write(disk, epoch);
        if (epoch === this.generation) { view = await this.scan(disk); }
      });
    }
    return epoch === this.generation ? view : new LogView();
  }

  async clear(): Promise<void> {
    const disk = this.disk;
    this.generation++;
    this.pending = [];
    this.dropped = 0;
    this.retryAt = 0;
    if (disk) {
      await this.serial(async (): Promise<void> => {
        await disk.replace(1, '');
        await disk.replace(0, '');
        this.size = 0;
        this.damaged = 0;
      });
    }
  }
}

export const diagnostics = new DiagnosticLog();
