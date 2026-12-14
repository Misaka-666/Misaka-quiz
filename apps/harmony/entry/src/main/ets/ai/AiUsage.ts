import { aiOrigin, AiConnection } from './AiProfiles';
import { geminiModel } from './Gemini';

export function usageDay(date: Date): string {
  return date.getFullYear().toString() + '-' + String(date.getMonth() + 1).padStart(2, '0') +
    '-' + String(date.getDate()).padStart(2, '0');
}

export function shiftUsageDay(day: string, offset: number): string {
  const d = new Date(day + 'T12:00:00');
  d.setDate(d.getDate() + offset);
  return usageDay(d);
}

export function usageProvider(host: string): string {
  if (host === 'api.deepseek.com') { return 'DeepSeek'; }
  if (host === 'api.openai.com') { return 'OpenAI'; }
  if (host === 'generativelanguage.googleapis.com') { return 'Gemini'; }
  return host;
}

interface UsageFields {
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
  prompt_cache_hit_tokens?: number;
  prompt_tokens_details?: PromptDetails;
  completion_tokens_details?: CompletionDetails;
  promptTokenCount?: number;
  candidatesTokenCount?: number;
  thoughtsTokenCount?: number;
  cachedContentTokenCount?: number;
  totalTokenCount?: number;
  toolUsePromptTokenCount?: number;
}
interface PromptDetails { cached_tokens?: number; }
interface CompletionDetails { reasoning_tokens?: number; }

function valid(n?: number): boolean {
  return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;
}

export class UsageTokens {
  total: number = 0;
  input: number = 0;
  output: number = 0;
  thought: number = 0;
  cached: number = 0;
  cacheBase: number = 0;
  inputs: number = 0;
  outputs: number = 0;
  thoughts: number = 0;
  caches: number = 0;
  calls: number = 0;
  reported: number = 0;
}

// 各分项单独记录覆盖次数。未提供的字段不能算作实报零值。
export function parseUsage(raw: Object | undefined, gemini: boolean): UsageTokens | null {
  if (!raw || typeof raw !== 'object') { return null; }
  const u = raw as UsageFields;
  const t = new UsageTokens();
  const input = gemini ? u.promptTokenCount : u.prompt_tokens;
  const output = gemini ? u.candidatesTokenCount : u.completion_tokens;
  const total = gemini ? u.totalTokenCount : u.total_tokens;
  const thought = gemini ? u.thoughtsTokenCount : u.completion_tokens_details?.reasoning_tokens;
  const cached = gemini ? u.cachedContentTokenCount : u.prompt_tokens_details?.cached_tokens ?? u.prompt_cache_hit_tokens;
  if (valid(input)) {
    t.input = Number(input) + (gemini && valid(u.toolUsePromptTokenCount) ? Number(u.toolUsePromptTokenCount) : 0);
    t.inputs = 1;
  }
  if (valid(thought)) { t.thought = Number(thought); t.thoughts = 1; }
  if (valid(output)) {
    t.output = Number(output) + (gemini ? t.thought : 0);
    t.outputs = 1;
  }
  if (!valid(total) && !(t.inputs && t.outputs)) { return null; }
  t.total = valid(total) ? Number(total) : t.input + t.output;
  if (!valid(t.total)) { return null; }
  if (t.input + t.output > t.total) {
    t.input = 0;
    t.output = 0;
    t.inputs = 0;
    t.outputs = 0;
  }
  if (valid(cached) && t.inputs && Number(cached) <= t.input) {
    t.cached = Number(cached);
    t.cacheBase = t.input;
    t.caches = 1;
  }
  if (t.thought > (t.outputs ? t.output : t.total)) { t.thoughts = 0; t.thought = 0; }
  t.calls = 1;
  t.reported = 1;
  return t;
}

export class UsageRow extends UsageTokens {
  day: string = '';
  bank: string = '';
  name: string = '';
  model: string = '';
  host: string = '';
  feature: string = '';
}

export function usageRow(config: AiConnection, feature: string, bankId: string, name: string): UsageRow {
  const row = new UsageRow();
  row.day = usageDay(new Date());
  row.feature = feature;
  row.bank = bankId ? 'bank:' + bankId : feature.startsWith('导入') ? 'import' : 'none';
  row.name = bankId ? name : row.bank === 'import' ? '导入阶段' : '无关联题库';
  row.model = config.provider === 'Gemini' ? geminiModel(config.model) : config.model.trim();
  const host = aiOrigin(config.baseUrl).replace(/:\d+$/, '').replace(/\.$/, '');
  row.host = /^[a-z0-9_.-]+$|^\[[a-f0-9:.]+\]$/.test(host) ? host : '未知接口';
  return row;
}

export function addUsage(to: UsageTokens, from: UsageTokens): void {
  to.total += from.total;
  to.input += from.input;
  to.output += from.output;
  to.thought += from.thought;
  to.cached += from.cached;
  to.cacheBase += from.cacheBase;
  to.inputs += from.inputs;
  to.outputs += from.outputs;
  to.thoughts += from.thoughts;
  to.caches += from.caches;
  to.calls += from.calls;
  to.reported += from.reported;
}

export function mergeUsage(rows: UsageRow[], row: UsageRow): void {
  const found = rows.find((r: UsageRow): boolean => r.day === row.day && r.bank === row.bank &&
    r.host === row.host && r.model === row.model && r.feature === row.feature);
  if (!found) { rows.push(row); return; }
  found.name = row.name;
  addUsage(found, row);
}

export function readUsageMonth(raw: string, month: string): UsageRow[] {
  const rows = JSON.parse(raw) as UsageRow[];
  if (!Array.isArray(rows) || rows.some((r: UsageRow): boolean => !r ||
    ![r.bank, r.name, r.model, r.host, r.feature, r.day].every((s: string): boolean => typeof s === 'string') ||
    !/^\d{4}-\d{2}-\d{2}$/.test(r.day) || r.day < '2000-01-01' || !r.day.startsWith(month + '-') || shiftUsageDay(r.day, 0) !== r.day ||
    ![r.total, r.input, r.output, r.thought, r.cached, r.cacheBase, r.inputs, r.outputs, r.thoughts,
      r.caches, r.calls, r.reported].every((n: number): boolean => valid(n)) ||
    r.calls < r.reported || r.cached > r.cacheBase || r.cacheBase > r.input ||
    r.input + r.output > r.total || r.thought > r.total ||
    Math.max(r.inputs, r.outputs, r.thoughts, r.caches) > r.reported)) {
    throw new Error('统计文件损坏');
  }
  return rows;
}

export class UsageGroup extends UsageTokens {
  key: string;
  label: string;
  constructor(key: string, label: string) {
    super();
    this.key = key;
    this.label = label;
  }
}

export class UsageReport {
  summary: UsageTokens = new UsageTokens();
  days: UsageGroup[] = [];
  ranks: UsageGroup[] = [];
}

export function usageReport(rows: UsageRow[], start: string, end: string, filters: string[],
  dimension: number, banks: Map<string, string>): UsageReport {
  const result = new UsageReport();
  const daily = new Map<string, UsageGroup>();
  const groups = new Map<string, UsageGroup>();
  let first = start || end;
  for (const r of rows) {
    if (r.day < start || r.day > end) { continue; }
    const keys = [r.bank, r.model, r.host, r.feature];
    if (filters.some((f: string, i: number): boolean => !!f && f !== keys[i])) { continue; }
    if (r.day < first) { first = r.day; }
    addUsage(result.summary, r);
    const day = daily.get(r.day) ?? new UsageGroup(r.day, r.day.slice(5));
    addUsage(day, r);
    daily.set(r.day, day);
    const k = keys[dimension];
    let group = groups.get(k);
    if (!group) {
      let label = k;
      if (dimension === 0) {
        label = k.startsWith('bank:') ? banks.get(k.slice(5)) ?? (r.name + '（已删除）') : r.name;
      }
      if (dimension === 2) { label = usageProvider(k); }
      group = new UsageGroup(k, label);
      groups.set(k, group);
    }
    addUsage(group, r);
  }
  if (result.summary.calls) {
    for (let day = first; day <= end; day = shiftUsageDay(day, 1)) {
      result.days.push(daily.get(day) ?? new UsageGroup(day, day.slice(5)));
    }
  }
  result.ranks = Array.from(groups.values()).sort((a: UsageGroup, b: UsageGroup): number =>
    b.total - a.total || b.calls - a.calls || a.label.localeCompare(b.label));
  return result;
}
