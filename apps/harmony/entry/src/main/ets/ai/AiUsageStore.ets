import { fileIo } from '@kit.CoreFileKit';
import { FileStore } from '../state/FileStore';
import { AiConnection } from './AiProfiles';
import { UsageRow, UsageTokens, addUsage, mergeUsage, readUsageMonth, usageRow } from './AiUsage';

const USAGE_DIR = 'misaka/ai_usage';

export class UsageRequest {
  row: UsageRow;
  epoch: number;
  constructor(row: UsageRow, epoch: number) {
    this.row = row;
    this.epoch = epoch;
  }
}

export class AiUsageStore {
  private static root: string = '';
  private static epoch: number = 0;
  private static month: string = '';
  private static rows: UsageRow[] = [];
  static warning: boolean = false;
  static onChange: () => void = (): void => {};

  static init(filesDir: string): void {
    AiUsageStore.root = filesDir;
  }

  static begin(config: AiConnection, feature: string, bankId: string = '', name: string = ''): UsageRequest {
    return new UsageRequest(usageRow(config, feature, bankId, name), AiUsageStore.epoch);
  }

  private static load(month: string): UsageRow[] {
    if (month === AiUsageStore.month) { return AiUsageStore.rows; }
    const path = USAGE_DIR + '/' + month + '.json';
    let exists = false;
    try { exists = fileIo.accessSync(AiUsageStore.root + '/' + path); }
    catch (_) { throw new Error('统计文件无法访问'); }
    if (!exists) { return []; }
    const raw = FileStore.readText(AiUsageStore.root, path);
    if (raw === null) { throw new Error('统计读取失败'); }
    return readUsageMonth(raw, month);
  }

  // AI 客户端在同一 ArkTS 线程结算。读改写之间不 await，避免并发请求覆盖同一个月。
  static finish(request: UsageRequest, tokens: UsageTokens | null): void {
    const row = request.row;
    if (request.epoch !== AiUsageStore.epoch || row.calls > 0 || !AiUsageStore.root) { return; }
    try {
      if (tokens) { addUsage(row, tokens); } else { row.calls = 1; }
      const month = row.day.slice(0, 7);
      const rows = AiUsageStore.load(month);
      mergeUsage(rows, row);
      AiUsageStore.rows = rows;
      AiUsageStore.month = month;
      if (!FileStore.writeTextAtomic(AiUsageStore.root, USAGE_DIR + '/' + month + '.json', JSON.stringify(rows))) {
        AiUsageStore.warning = true;
      }
    } catch (_) { AiUsageStore.warning = true; }
    try { AiUsageStore.onChange(); } catch (_) { AiUsageStore.warning = true; }
  }

  static range(start: string, end: string): UsageRow[] {
    const result: UsageRow[] = [];
    try {
      const dir = AiUsageStore.root + '/' + USAGE_DIR;
      const months = new Set<string>();
      if (fileIo.accessSync(dir)) {
        for (const name of fileIo.listFileSync(dir)) {
          if (/^\d{4}-\d{2}\.json$/.test(name)) { months.add(name.slice(0, 7)); }
        }
      }
      if (AiUsageStore.month) { months.add(AiUsageStore.month); }
      for (const month of Array.from(months)) {
        if (month < start.slice(0, 7) || month > end.slice(0, 7)) { continue; }
        try {
          for (const row of AiUsageStore.load(month)) { result.push(row); }
        } catch (_) { AiUsageStore.warning = true; }
      }
    } catch (_) { AiUsageStore.warning = true; }
    return result;
  }

  static clear(): boolean {
    AiUsageStore.epoch++;
    AiUsageStore.rows = [];
    AiUsageStore.month = '';
    AiUsageStore.warning = false;
    try {
      const dir = AiUsageStore.root + '/' + USAGE_DIR;
      if (AiUsageStore.root && fileIo.accessSync(dir)) {
        for (const name of fileIo.listFileSync(dir)) {
          if (/^\d{4}-\d{2}\.json(\.tmp)?$/.test(name)) { fileIo.unlinkSync(dir + '/' + name); }
        }
      }
    } catch (_) { AiUsageStore.warning = true; }
    return !AiUsageStore.warning;
  }
}
