/**
 * 练习自动暂存保留规则（纯逻辑，Node 24 与 ArkTS 共用）。
 * 统一定义暂存上限、有效作答判定、活动时间读取、去重排序、本地淘汰与全账号当前练习选择。
 */

export const MAX_SAVED_PRACTICES: number = 5;

function isRecord(value: Object | undefined): boolean {
  return value !== undefined && value !== null && typeof value === 'object' && !Array.isArray(value);
}

function hasNonBlankText(list: Object | undefined): boolean {
  if (!Array.isArray(list)) {
    return false;
  }
  const items = list as Object[];
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (typeof item === 'string' && (item as string).trim().length > 0) {
      return true;
    }
  }
  return false;
}

/** 浅拷贝顶层字段（不深拷贝 questions/results 数组，避免大题库频繁序列化拷贝）。 */
export function shallowCopyRecord(raw: Record<string, Object>): Record<string, Object> {
  const out: Record<string, Object> = {};
  const keys = Object.keys(raw);
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    out[key] = raw[key];
  }
  return out;
}

export function snapshotSessionId(raw: Record<string, Object>): string {
  const id = raw['sessionId'];
  return typeof id === 'string' ? id as string : '';
}

/**
 * 读取练习快照最后活动时间（毫秒）。
 * 旧存档兼容顺序：有效 lastActiveAt -> 原快照有效 startedAt -> 0。
 */
export function snapshotLastActiveAt(raw: Record<string, Object>): number {
  const active = raw['lastActiveAt'];
  if (typeof active === 'number' && Number.isFinite(active) && (active as number) > 0) {
    return Math.floor(active as number);
  }
  const started = raw['startedAt'];
  if (typeof started === 'number' && Number.isFinite(started) && (started as number) > 0) {
    return Math.floor(started as number);
  }
  return 0;
}

/**
 * 判断练习快照是否至少提交过一道具有实际作答内容的题目。
 * 找到第一条有效提交即提前返回，不依赖草稿、题号或判题条目数量。
 */
export function hasSubmittedAnswer(snapshot: Record<string, Object>): boolean {
  if (!isRecord(snapshot)) {
    return false;
  }
  const resultsRaw = snapshot['results'];
  if (!isRecord(resultsRaw)) {
    return false;
  }
  const results = resultsRaw as Record<string, Object>;
  const listRaw = results['questionResults'];
  if (!Array.isArray(listRaw)) {
    return false;
  }
  const list = listRaw as Object[];
  for (let i = 0; i < list.length; i++) {
    const itemRaw = list[i];
    if (!isRecord(itemRaw)) {
      continue;
    }
    const item = itemRaw as Record<string, Object>;
    if (hasNonBlankText(item['userAnswer']) || hasNonBlankText(item['userBlankAnswers'])) {
      return true;
    }
  }
  return false;
}

export function snapshotUsesBank(snapshot: Record<string, Object>, bankId: string): boolean {
  if (!isRecord(snapshot) || bankId.length === 0) {
    return false;
  }
  const banksRaw = snapshot['banks'];
  if (!isRecord(banksRaw)) {
    return false;
  }
  const banks = banksRaw as Record<string, Object>;
  const keys = Object.keys(banks);
  for (let i = 0; i < keys.length; i++) {
    if (banks[keys[i]] === bankId) {
      return true;
    }
  }
  return false;
}

export function snapshotBanksExist(snapshot: Record<string, Object>, validBankIds: Set<string>): boolean {
  if (!isRecord(snapshot)) {
    return false;
  }
  const banksRaw = snapshot['banks'];
  if (banksRaw === undefined) {
    return true;
  }
  if (!isRecord(banksRaw)) {
    return false;
  }
  const banks = banksRaw as Record<string, Object>;
  const keys = Object.keys(banks);
  for (let i = 0; i < keys.length; i++) {
    const value = banks[keys[i]];
    if (typeof value === 'string' && !validBankIds.has(value as string)) {
      return false;
    }
  }
  return true;
}

/** 轻量结构校验：排除损坏或缺少必要字段的练习快照，防止顶掉健康练习。 */
export function isValidPracticeSnapshot(raw: Record<string, Object>, validBankIds: Set<string> | null = null): boolean {
  if (!isRecord(raw)) {
    return false;
  }
  if (raw['version'] !== 1) {
    return false;
  }
  const sessionId = snapshotSessionId(raw);
  if (sessionId.length === 0) {
    return false;
  }
  const questionsRaw = raw['questions'];
  const keysRaw = raw['keys'];
  if (!Array.isArray(questionsRaw) || !Array.isArray(keysRaw)) {
    return false;
  }
  const questions = questionsRaw as Object[];
  const keys = keysRaw as Object[];
  if (questions.length === 0 || questions.length !== keys.length) {
    return false;
  }
  const index = raw['index'];
  if (typeof index !== 'number' || !Number.isSafeInteger(index) || (index as number) < 0 || (index as number) >= keys.length) {
    return false;
  }
  const mode = raw['mode'];
  if (mode !== 'instant_feedback' && mode !== 'batch_review') {
    return false;
  }
  const resultsRaw = raw['results'];
  const resultKeysRaw = raw['resultKeys'];
  if (!isRecord(resultsRaw) || !Array.isArray(resultKeysRaw)) {
    return false;
  }
  const questionResultsRaw = (resultsRaw as Record<string, Object>)['questionResults'];
  if (!Array.isArray(questionResultsRaw) || (questionResultsRaw as Object[]).length !== (resultKeysRaw as Object[]).length) {
    return false;
  }
  if (!isRecord(raw['banks']) || !isRecord(raw['drafts'])) {
    return false;
  }
  if (validBankIds !== null && !snapshotBanksExist(raw, validBankIds)) {
    return false;
  }
  return true;
}

/** 按 lastActiveAt 降序（最新在前），时间相同时按 sessionId 字典序升序稳定排序。 */
export function comparePracticeSnapshots(a: Record<string, Object>, b: Record<string, Object>): number {
  const diff = snapshotLastActiveAt(b) - snapshotLastActiveAt(a);
  if (diff !== 0) {
    return diff;
  }
  const idA = snapshotSessionId(a);
  const idB = snapshotSessionId(b);
  if (idA < idB) {
    return -1;
  }
  if (idA > idB) {
    return 1;
  }
  return 0;
}

export class RetentionResult {
  saved: Record<string, Object>[] = [];
  evicted: Record<string, Object>[] = [];
  evictedIds: string[] = [];
  unqualified: Record<string, Object>[] = [];
  unqualifiedIds: string[] = [];
}

/**
 * 计算历史暂存保留范围：
 * 排除无效快照、已完成会话、当前练习和无有效提交的练习，按 sessionId 去重并保留最新 limit 场。
 */
export function computeSavedRetention(
  candidates: Record<string, Object>[],
  activeSessionId: string,
  completedIds: string[],
  limit: number = MAX_SAVED_PRACTICES,
  validBankIds: Set<string> | null = null
): RetentionResult {
  const result = new RetentionResult();
  const completed = new Set<string>(completedIds);
  const byId = new Map<string, Record<string, Object>>();
  for (let i = 0; i < candidates.length; i++) {
    const snap = candidates[i];
    if (!isValidPracticeSnapshot(snap, validBankIds)) {
      continue;
    }
    const sid = snapshotSessionId(snap);
    if (sid === activeSessionId || completed.has(sid)) {
      continue;
    }
    const existing = byId.get(sid);
    if (existing === undefined || snapshotLastActiveAt(snap) > snapshotLastActiveAt(existing)) {
      byId.set(sid, snap);
    }
  }
  const eligible: Record<string, Object>[] = [];
  for (const snap of byId.values()) {
    if (!hasSubmittedAnswer(snap)) {
      result.unqualified.push(snap);
      result.unqualifiedIds.push(snapshotSessionId(snap));
      continue;
    }
    eligible.push(snap);
  }
  eligible.sort((a: Record<string, Object>, b: Record<string, Object>): number => comparePracticeSnapshots(a, b));
  const safeLimit = Math.max(0, Math.floor(limit));
  for (let i = 0; i < eligible.length; i++) {
    const snap = eligible[i];
    if (i < safeLimit) {
      const normalized = snap['isCurrent'] === false ? snap : shallowCopyRecord(snap);
      normalized['isCurrent'] = false;
      result.saved.push(normalized);
    } else {
      result.evicted.push(snap);
      result.evictedIds.push(snapshotSessionId(snap));
    }
  }
  return result;
}

export class AccountPracticeSelection {
  current: Record<string, Object> | null = null;
  saved: Record<string, Object>[] = [];
  evicted: Record<string, Object>[] = [];
  evictedIds: string[] = [];
  unqualified: Record<string, Object>[] = [];
  unqualifiedIds: string[] = [];
  demotedIds: string[] = [];
}

/**
 * 全账号练习选择（用于云端合并）：
 * 1. 从所有有效未完成练习中，在 isCurrent === true 的候选中选最新的一场作为账号当前练习。
 * 2. 若无 isCurrent === true 候选，则保持无当前练习（不自动提升历史练习）。
 * 3. 其余候选（含落选的 isCurrent 候选）按有效提交资格和最近活动时间保留最多 limit 场。
 * 4. 记录需要从云端将 isCurrent 改为 false 的落选保留会话（保证云端当前练习候选唯一）。
 */
export function selectAccountPractices(
  allSnapshots: Record<string, Object>[],
  completedIds: string[],
  limit: number = MAX_SAVED_PRACTICES,
  validBankIds: Set<string> | null = null
): AccountPracticeSelection {
  const result = new AccountPracticeSelection();
  const completed = new Set<string>(completedIds);
  const byId = new Map<string, Record<string, Object>>();
  for (let i = 0; i < allSnapshots.length; i++) {
    const snap = allSnapshots[i];
    if (!isValidPracticeSnapshot(snap, validBankIds)) {
      continue;
    }
    const sid = snapshotSessionId(snap);
    if (completed.has(sid)) {
      continue;
    }
    const existing = byId.get(sid);
    if (existing === undefined || snapshotLastActiveAt(snap) > snapshotLastActiveAt(existing)) {
      byId.set(sid, snap);
    }
  }
  const currentCandidates: Record<string, Object>[] = [];
  const allUnique: Record<string, Object>[] = [];
  for (const snap of byId.values()) {
    allUnique.push(snap);
    if (snap['isCurrent'] === true) {
      currentCandidates.push(snap);
    }
  }
  let currentId = '';
  if (currentCandidates.length > 0) {
    currentCandidates.sort((a: Record<string, Object>, b: Record<string, Object>): number => comparePracticeSnapshots(a, b));
    const winner = currentCandidates[0];
    result.current = winner;
    currentId = snapshotSessionId(winner);
  }
  const retention = computeSavedRetention(allUnique, currentId, completedIds, limit, validBankIds);
  result.saved = retention.saved;
  result.evicted = retention.evicted;
  result.evictedIds = retention.evictedIds;
  result.unqualified = retention.unqualified;
  result.unqualifiedIds = retention.unqualifiedIds;
  for (let i = 0; i < result.saved.length; i++) {
    const sid = snapshotSessionId(result.saved[i]);
    const original = byId.get(sid);
    if (original !== undefined && original['isCurrent'] !== false) {
      result.demotedIds.push(sid);
    }
  }
  return result;
}
