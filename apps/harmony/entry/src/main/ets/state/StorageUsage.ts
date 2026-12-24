/**
 * 存储统计与无主/临时文件判定纯逻辑（ArkTS 兼容子集，Node 可直跑）。
 */
import { mapImagePaths } from './PracticeData';

// ponytail: 无主题图与临时文件统一跳过 1 小时内修改过的条目，避免误删导入预览或云同步在途文件；
// 上限与误删风险随业务演进可通过调小此阈值或增加在途目录注册表替代。
export const ORPHAN_GRACE_MS = 60 * 60 * 1000;

export class StorageFile {
  path: string;
  size: number;
  mtime: number;

  constructor(path: string, size: number, mtime: number) {
    this.path = path;
    this.size = size;
    this.mtime = mtime;
  }
}

export class BankAiUsage {
  bytes: number = 0;
  analyses: number = 0;
  turns: number = 0;
}

export function utf8Bytes(text: string): number {
  let bytes = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code <= 0x7f) {
      bytes += 1;
    } else if (code <= 0x7ff) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      const next = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        i++;
      } else {
        bytes += 3;
      }
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

export function formatBytes(bytes: number): string {
  if (!isFinite(bytes) || bytes <= 0) {
    return '0 B';
  }
  if (bytes < 1024) {
    return `${Math.floor(bytes)} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  if (bytes < 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

export function normalizePath(p: string): string {
  let clean = p.trim();
  if (clean.startsWith('file://')) {
    clean = clean.substring(7);
  }
  clean = clean.replace(/\/+/g, '/');
  if (clean.length > 1 && clean.endsWith('/')) {
    clean = clean.slice(0, -1);
  }
  return clean;
}

export function collectImagePaths(values: Object[]): Set<string> {
  const paths = new Set<string>();
  for (const value of values) {
    if (value === null || value === undefined || typeof value !== 'object') {
      continue;
    }
    mapImagePaths(value, (raw: string): string => {
      const clean = normalizePath(raw);
      if (clean.length > 0) {
        paths.add(clean);
      }
      return raw;
    });
  }
  return paths;
}

export function isTempName(name: string): boolean {
  const clean = normalizePath(name);
  const slash = clean.lastIndexOf('/');
  const base = slash >= 0 ? clean.substring(slash + 1) : clean;
  if (base.length === 0) {
    return false;
  }
  return base.startsWith('tmp_import_') ||
    base.startsWith('tmp_export_') ||
    base.startsWith('tmp_backup_') ||
    base.endsWith('.tmp');
}

export function pickOrphans(
  files: StorageFile[],
  referenced: Set<string>,
  now: number,
  graceMs: number = ORPHAN_GRACE_MS
): StorageFile[] {
  const result: StorageFile[] = [];
  for (const file of files) {
    const norm = normalizePath(file.path);
    if (norm.length === 0 || referenced.has(norm) || isTempName(norm)) {
      continue;
    }
    if (graceMs > 0 && now - file.mtime < graceMs) {
      continue;
    }
    result.push(file);
  }
  return result;
}

function isRecord(value: Object | undefined): boolean {
  return value !== undefined && value !== null && typeof value === 'object' && !Array.isArray(value);
}

function ensureBankAiUsage(map: Map<string, BankAiUsage>, bankId: string): BankAiUsage {
  let usage = map.get(bankId);
  if (usage === undefined) {
    usage = new BankAiUsage();
    map.set(bankId, usage);
  }
  return usage;
}

export function aiCacheUsageByBank(root: Record<string, Object> | null): Map<string, BankAiUsage> {
  const result = new Map<string, BankAiUsage>();
  if (!isRecord(root as Object)) {
    return result;
  }
  const data = root as Record<string, Object>;
  if (isRecord(data['entries'])) {
    const entries = data['entries'] as Record<string, Object>;
    for (const key of Object.keys(entries)) {
      const raw = entries[key];
      if (!isRecord(raw)) {
        continue;
      }
      const item = raw as Record<string, Object>;
      const bankId = typeof item['bankId'] === 'string' ? (item['bankId'] as string).trim() : '';
      if (bankId.length === 0) {
        continue;
      }
      const usage = ensureBankAiUsage(result, bankId);
      usage.analyses += 1;
      usage.bytes += utf8Bytes(key) + utf8Bytes(JSON.stringify(item));
    }
  }
  if (isRecord(data['conversations'])) {
    const conversations = data['conversations'] as Record<string, Object>;
    for (const key of Object.keys(conversations)) {
      let parsed: Object;
      try {
        parsed = JSON.parse(key) as Object;
      } catch (_err) {
        continue;
      }
      if (!Array.isArray(parsed) || parsed.length < 1 || typeof parsed[0] !== 'string') {
        continue;
      }
      const bankId = (parsed[0] as string).trim();
      if (bankId.length === 0) {
        continue;
      }
      const rawTurns = conversations[key];
      if (!Array.isArray(rawTurns)) {
        continue;
      }
      const turns = rawTurns as Object[];
      if (turns.length === 0) {
        continue;
      }
      const usage = ensureBankAiUsage(result, bankId);
      usage.turns += turns.length;
      usage.bytes += utf8Bytes(key) + utf8Bytes(JSON.stringify(turns));
    }
  }
  return result;
}

export function sumSizes(files: StorageFile[]): number {
  let total = 0;
  for (const file of files) {
    if (isFinite(file.size) && file.size > 0) {
      total += file.size;
    }
  }
  return total;
}
