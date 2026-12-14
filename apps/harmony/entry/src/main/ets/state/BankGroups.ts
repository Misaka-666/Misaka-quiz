import { QuizBank, DEFAULT_BANK_GROUP_NAME, normalizeBankGroupName, uniqueBankNameAmong } from '../domain/Models';

export class BankGroup {
  name: string;
  banks: QuizBank[] = [];
  total: number = 0;
  constructor(name: string) { this.name = name; }
}

/** 分组只取自题库。传入收藏或错题计数时，保留零题的组，方便切换。 */
export function bankGroups(banks: QuizBank[], counts: Map<string, number> | null = null): BankGroup[] {
  const byName = new Map<string, BankGroup>();
  const groups: BankGroup[] = [];
  for (const bank of banks) {
    const name = normalizeBankGroupName(bank.groupName);
    let group = byName.get(name);
    if (group === undefined) {
      group = new BankGroup(name);
      byName.set(name, group);
      groups.push(group);
    }
    group.banks.push(bank);
    group.total += counts === null ? bank.questions.length : (counts.get(bank.id) ?? 0);
  }
  return groups.sort((a: BankGroup, b: BankGroup): number => {
    if (a.name === b.name) { return 0; }
    if (a.name === DEFAULT_BANK_GROUP_NAME) { return 1; }
    if (b.name === DEFAULT_BANK_GROUP_NAME) { return -1; }
    return a.name < b.name ? -1 : 1;
  });
}

export function groupNameError(banks: QuizBank[], raw: string): string {
  const name = raw.trim();
  if (name.length === 0) { return '请输入分组名称'; }
  if (name === DEFAULT_BANK_GROUP_NAME || banks.some((b: QuizBank): boolean => b.groupName === name)) {
    return '分组名称已存在';
  }
  return '';
}

/** 不复制题目。目标组已有名称优先，按原题库顺序为移入项去重。 */
export function movedBanks(banks: QuizBank[], ids: string[], target: string): QuizBank[] {
  const selected = new Set<string>(ids);
  const next = banks.slice();
  for (let i = 0; i < next.length; i++) {
    const bank = next[i];
    if (!selected.has(bank.id) || bank.groupName === target) { continue; }
    const name = uniqueBankNameAmong(next, bank.name, target, bank.id, '未命名题库');
    const moved = new QuizBank(bank.id, name, target);
    moved.questions = bank.questions;
    next[i] = moved;
  }
  return next;
}

export function updatedGroupProgress(progress: Record<string, number>, groups: BankGroup[],
  renamed: string, target: string): Record<string, number> {
  const next: Record<string, number> = {};
  for (const key of Object.keys(progress)) {
    if (!key.startsWith('GROUP:')) { next[key] = progress[key]; }
  }
  for (const group of groups) {
    const from = renamed.length > 0 && group.name === target ? renamed : group.name;
    const value = progress['GROUP:' + from];
    if (value !== undefined && group.total > 0) {
      next['GROUP:' + group.name] = Math.min(value, group.total - 1);
    }
  }
  return next;
}
