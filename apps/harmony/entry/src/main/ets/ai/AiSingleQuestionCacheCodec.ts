/**
 * 练习页单题 AI 解析本地缓存编解码与匹配规则（纯 TS，ArkTS/Node 双端可测）。
 *
 * 匹配维度：
 * 1. 来源题库 ID（bankId）与题目 ID（question.id）
 * 2. 题目内容指纹（题型、题干、选项文本/键/原解析、标准答案、多空答案、原总解析）
 * 3. 当前展示选项映射（displayKey + originalKey + text）
 * 4. 规范化本次作答（选择题按展示选项组合去重排序；多空填空保留空位顺序；单空/简答保留文本顺序）
 */
import { Option, Question, QuestionType } from '../domain/Models';
import { hasStructuredAnswers, padUserAnswers } from '../importer/model/MultiBlankSupport';
import { PracticeDisplayOption } from '../state/OptionShuffle';
import { AiOptionAnalysis, AiSingleQuestionAnalysis } from './AiTypes';

export const SINGLE_QUESTION_AI_CACHE_FILE = 'misaka/single_question_ai_cache.json';
const CACHE_SCHEMA_VERSION = 1;

function isJsonRecord(value: Object | null | undefined): boolean {
  return value !== null && value !== undefined && typeof value === 'object' && !Array.isArray(value);
}

function asJsonRecord(value: Object | null | undefined): Record<string, Object> | null {
  return isJsonRecord(value) ? value as Record<string, Object> : null;
}

function asJsonArray(value: Object | null | undefined): Object[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const out: Object[] = [];
  for (let i = 0; i < value.length; i++) {
    out.push(value[i] as Object);
  }
  return out;
}

export function isCompleteSingleQuestionAnalysis(analysis: AiSingleQuestionAnalysis): boolean {
  const text = typeof analysis.analysis === 'string' ? analysis.analysis.trim() : '';
  const hasBody = text.length > 0 && text !== 'AI 未返回有效解析。';
  const hasOptions = Array.isArray(analysis.optionAnalyses) &&
    analysis.optionAnalyses.some((entry: AiOptionAnalysis): boolean =>
      typeof entry.analysis === 'string' && entry.analysis.trim().length > 0);
  return hasBody || hasOptions;
}

export function cloneSingleQuestionAnalysis(analysis: AiSingleQuestionAnalysis): AiSingleQuestionAnalysis {
  const options: AiOptionAnalysis[] = [];
  if (Array.isArray(analysis.optionAnalyses)) {
    for (const entry of analysis.optionAnalyses) {
      options.push(new AiOptionAnalysis(entry.key, entry.analysis));
    }
  }
  const copy = new AiSingleQuestionAnalysis(
    analysis.questionId,
    analysis.suggestedAnswer,
    analysis.matchesLocalAnswer,
    analysis.analysis,
    analysis.confidence,
    analysis.needsReview,
    analysis.warning,
    options
  );
  copy.sourceModel = analysis.sourceModel;
  return copy;
}

export function normalizeUserAnswerForAiCache(
  question: Question,
  displayOptions: PracticeDisplayOption[],
  userAnswer: string[]
): string[] {
  const type = question.type.trim().toUpperCase();
  if (type === QuestionType.SINGLE || type === QuestionType.MULTIPLE || type === QuestionType.JUDGE) {
    const originalToDisplay = new Map<string, string>();
    for (const option of displayOptions) {
      const orig = option.originalKey.trim().toUpperCase();
      const disp = option.displayKey.trim().toUpperCase();
      if (orig.length > 0 && disp.length > 0) {
        originalToDisplay.set(orig, disp);
      }
    }
    const seen = new Set<string>();
    const mapped: string[] = [];
    for (const raw of userAnswer) {
      const key = raw.trim().toUpperCase();
      if (key.length === 0) {
        continue;
      }
      const displayKey = originalToDisplay.get(key) ?? key;
      if (!seen.has(displayKey)) {
        seen.add(displayKey);
        mapped.push(displayKey);
      }
    }
    mapped.sort();
    return mapped;
  }
  if (hasStructuredAnswers(question)) {
    return padUserAnswers(userAnswer, question.blankAnswers.length);
  }
  const out: string[] = [];
  for (const raw of userAnswer) {
    const text = raw.trim();
    if (text.length > 0) {
      out.push(text);
    }
  }
  return out;
}

export function singleQuestionAiCacheKey(
  bankId: string,
  question: Question,
  displayOptions: PracticeDisplayOption[],
  userAnswer: string[]
): string {
  const optionsSignature: string[][] = question.options.map((option: Option): string[] => [
    option.key.trim().toUpperCase(),
    option.text,
    option.analysis
  ]);
  const blankAnswersSignature: string[][] = question.blankAnswers.map((group: string[]): string[] => group.slice());
  const questionSignature: Object[] = [
    question.type.trim().toUpperCase(),
    question.question,
    optionsSignature,
    question.answer.slice(),
    blankAnswersSignature,
    question.analysis
  ];
  const displaySignature: string[][] = displayOptions.map((option: PracticeDisplayOption): string[] => [
    option.displayKey.trim().toUpperCase(),
    option.originalKey.trim().toUpperCase(),
    option.text
  ]);
  const answerSignature = normalizeUserAnswerForAiCache(question, displayOptions, userAnswer);
  return JSON.stringify([
    bankId.trim(),
    question.id.trim(),
    questionSignature,
    displaySignature,
    answerSignature
  ]);
}

export function serializeSingleQuestionAnalysis(analysis: AiSingleQuestionAnalysis): Record<string, Object> {
  const optionAnalyses: Object[] = [];
  if (Array.isArray(analysis.optionAnalyses)) {
    for (const entry of analysis.optionAnalyses) {
      const item: Record<string, Object> = {};
      item['key'] = entry.key;
      item['analysis'] = entry.analysis;
      optionAnalyses.push(item);
    }
  }
  const out: Record<string, Object> = {};
  out['questionId'] = analysis.questionId;
  if (analysis.sourceModel) { out['sourceModel'] = analysis.sourceModel; }
  out['suggestedAnswer'] = analysis.suggestedAnswer;
  if (analysis.matchesLocalAnswer !== null) {
    out['matchesLocalAnswer'] = analysis.matchesLocalAnswer;
  }
  out['analysis'] = analysis.analysis;
  out['confidence'] = analysis.confidence;
  out['needsReview'] = analysis.needsReview;
  out['warning'] = analysis.warning;
  out['optionAnalyses'] = optionAnalyses;
  return out;
}

export function parseCachedSingleQuestionAnalysis(raw: Object | undefined): AiSingleQuestionAnalysis | null {
  const record = asJsonRecord(raw);
  if (record === null) {
    return null;
  }
  const questionId = typeof record['questionId'] === 'string' ? record['questionId'] as string : '';
  const suggestedAnswer = typeof record['suggestedAnswer'] === 'string' ? record['suggestedAnswer'] as string : '';
  let matchesLocalAnswer: boolean | null = null;
  if (typeof record['matchesLocalAnswer'] === 'boolean') {
    matchesLocalAnswer = record['matchesLocalAnswer'] as boolean;
  }
  const analysis = typeof record['analysis'] === 'string' ? record['analysis'] as string : '';
  const confidence = typeof record['confidence'] === 'string' ? record['confidence'] as string : 'MEDIUM';
  const needsReview = typeof record['needsReview'] === 'boolean' ? record['needsReview'] as boolean : false;
  const warning = typeof record['warning'] === 'string' ? record['warning'] as string : '';
  const optionAnalyses: AiOptionAnalysis[] = [];
  for (const itemRaw of asJsonArray(record['optionAnalyses'])) {
    const item = asJsonRecord(itemRaw);
    if (item === null) {
      continue;
    }
    const key = typeof item['key'] === 'string' ? item['key'] as string : '';
    const reason = typeof item['analysis'] === 'string' ? item['analysis'] as string : '';
    if (key.trim().length > 0 && reason.trim().length > 0) {
      optionAnalyses.push(new AiOptionAnalysis(key.trim().toUpperCase(), reason));
    }
  }
  const parsed = new AiSingleQuestionAnalysis(
    questionId,
    suggestedAnswer.trim().length > 0 ? suggestedAnswer : '无法判断',
    matchesLocalAnswer,
    analysis,
    confidence.trim().length > 0 ? confidence : 'MEDIUM',
    needsReview,
    warning,
    optionAnalyses
  );
  if (typeof record['sourceModel'] === 'string') { parsed.sourceModel = record['sourceModel'] as string; }
  return isCompleteSingleQuestionAnalysis(parsed) ? parsed : null;
}

export class SingleQuestionAiCacheEntry {
  bankId: string;
  questionId: string;
  updatedAt: number;
  analysis: AiSingleQuestionAnalysis;
  constructor(bankId: string, questionId: string, updatedAt: number, analysis: AiSingleQuestionAnalysis) {
    this.bankId = bankId;
    this.questionId = questionId;
    this.updatedAt = updatedAt;
    this.analysis = analysis;
  }
}

export class SingleQuestionAiCacheStorage {
  readJson: (scope: string) => Record<string, Object> | null;
  writeText: (scope: string, text: string) => boolean;
  constructor(
    readJson: (scope: string) => Record<string, Object> | null,
    writeText: (scope: string, text: string) => boolean
  ) {
    this.readJson = readJson;
    this.writeText = writeText;
  }
}

export class AiQuestionTurn {
  id: string;
  prompt: string;
  reply: string;
  sourceModel: string;
  constructor(id: string, prompt: string, reply: string = '', sourceModel: string = '') {
    this.sourceModel = sourceModel;
    this.id = id;
    this.prompt = prompt;
    this.reply = reply;
  }
}

export class SingleQuestionAiCacheStore {
  private storage: SingleQuestionAiCacheStorage;
  private loadedScope: string | null = null;
  private entries: Map<string, SingleQuestionAiCacheEntry> = new Map<string, SingleQuestionAiCacheEntry>();
  private conversations: Map<string, AiQuestionTurn[]> = new Map<string, AiQuestionTurn[]>();
  private requestSeq: number = 0;
  private latestTokenByKey: Map<string, number> = new Map<string, number>();

  constructor(storage: SingleQuestionAiCacheStorage) {
    this.storage = storage;
  }

  private ensureLoaded(scope: string): void {
    if (this.loadedScope === scope) {
      return;
    }
    this.loadedScope = scope;
    this.entries.clear();
    this.conversations.clear();
    if (scope.length === 0) {
      return;
    }
    const root = this.storage.readJson(scope);
    if (root === null || root['version'] !== CACHE_SCHEMA_VERSION) {
      return;
    }
    const histories = asJsonRecord(root['conversations']);
    if (histories !== null) {
      for (const key of Object.keys(histories)) {
        const turns: AiQuestionTurn[] = [];
        for (const raw of asJsonArray(histories[key])) {
          const item = asJsonRecord(raw);
          if (item !== null && typeof item['id'] === 'string' && typeof item['prompt'] === 'string' &&
            typeof item['reply'] === 'string') {
            turns.push(new AiQuestionTurn(item['id'] as string, item['prompt'] as string, item['reply'] as string,
              typeof item['sourceModel'] === 'string' ? item['sourceModel'] as string : ''));
          }
        }
        this.conversations.set(key, turns);
      }
    }
    const rawEntries = asJsonRecord(root['entries']);
    if (rawEntries === null) {
      return;
    }
    for (const key of Object.keys(rawEntries)) {
      const item = asJsonRecord(rawEntries[key]);
      if (item === null) {
        continue;
      }
      const bankId = typeof item['bankId'] === 'string' ? item['bankId'] as string : '';
      const questionId = typeof item['questionId'] === 'string' ? item['questionId'] as string : '';
      const updatedAt = typeof item['updatedAt'] === 'number' ? item['updatedAt'] as number : 0;
      const analysis = parseCachedSingleQuestionAnalysis(item['analysis']);
      if (analysis !== null) {
        this.entries.set(key, new SingleQuestionAiCacheEntry(bankId, questionId, updatedAt, analysis));
      }
    }
  }

  private persist(scope: string): boolean {
    if (scope.length === 0) {
      return false;
    }
    const entriesObj: Record<string, Object> = {};
    this.entries.forEach((entry: SingleQuestionAiCacheEntry, key: string): void => {
      const item: Record<string, Object> = {};
      item['bankId'] = entry.bankId;
      item['questionId'] = entry.questionId;
      item['updatedAt'] = entry.updatedAt;
      item['analysis'] = serializeSingleQuestionAnalysis(entry.analysis);
      entriesObj[key] = item;
    });
    const root: Record<string, Object> = {};
    root['version'] = CACHE_SCHEMA_VERSION;
    root['entries'] = entriesObj;
    const histories: Record<string, Object> = {};
    this.conversations.forEach((turns: AiQuestionTurn[], key: string): void => { histories[key] = turns; });
    root['conversations'] = histories;
    return this.storage.writeText(scope, JSON.stringify(root));
  }

  history(scope: string, key: string): AiQuestionTurn[] {
    this.ensureLoaded(scope);
    return (this.conversations.get(key) ?? []).slice();
  }

  saveTurn(scope: string, key: string, turn: AiQuestionTurn): boolean {
    const previous = this.history(scope, key);
    const index = previous.findIndex((item: AiQuestionTurn): boolean => item.id === turn.id);
    const next = previous.slice();
    if (turn.reply.length === 0 && index < 0) {
      next.push(turn);
    } else if (turn.reply.trim().length > 0 && index >= 0) {
      next[index] = turn;
    } else {
      return false;
    }
    this.conversations.set(key, next);
    if (this.persist(scope)) { return true; }
    if (previous.length > 0) { this.conversations.set(key, previous); } else { this.conversations.delete(key); }
    return false;
  }

  beginRequest(
    bankId: string,
    question: Question,
    displayOptions: PracticeDisplayOption[],
    userAnswer: string[]
  ): number {
    const key = singleQuestionAiCacheKey(bankId, question, displayOptions, userAnswer);
    this.requestSeq += 1;
    this.latestTokenByKey.set(key, this.requestSeq);
    return this.requestSeq;
  }

  load(
    scope: string,
    bankId: string,
    question: Question,
    displayOptions: PracticeDisplayOption[],
    userAnswer: string[]
  ): AiSingleQuestionAnalysis | null {
    this.ensureLoaded(scope);
    const key = singleQuestionAiCacheKey(bankId, question, displayOptions, userAnswer);
    const entry = this.entries.get(key);
    return entry !== undefined ? cloneSingleQuestionAnalysis(entry.analysis) : null;
  }

  save(
    scope: string,
    bankId: string,
    question: Question,
    displayOptions: PracticeDisplayOption[],
    userAnswer: string[],
    analysis: AiSingleQuestionAnalysis,
    requestToken: number | null = null,
    now: number = Date.now()
  ): boolean {
    if (!isCompleteSingleQuestionAnalysis(analysis)) {
      return false;
    }
    this.ensureLoaded(scope);
    const key = singleQuestionAiCacheKey(bankId, question, displayOptions, userAnswer);
    if (requestToken !== null && this.latestTokenByKey.get(key) !== requestToken) {
      return false;
    }
    this.entries.set(
      key,
      new SingleQuestionAiCacheEntry(bankId.trim(), question.id.trim(), now, cloneSingleQuestionAnalysis(analysis))
    );
    return this.persist(scope);
  }

  clearBank(scope: string, bankId: string): boolean {
    this.ensureLoaded(scope);
    const cleanBankId = bankId.trim();
    const toDelete: string[] = [];
    this.entries.forEach((entry: SingleQuestionAiCacheEntry, key: string): void => {
      if (entry.bankId === cleanBankId) {
        toDelete.push(key);
      }
    });
    const prefix = JSON.stringify([cleanBankId]).slice(0, -1) + ',';
    let removedHistory = false;
    this.conversations.forEach((_turns: AiQuestionTurn[], key: string): void => {
      if (key.startsWith(prefix)) {
        this.conversations.delete(key);
        removedHistory = true;
      }
    });
    if (toDelete.length === 0 && !removedHistory) {
      return false;
    }
    for (const key of toDelete) {
      this.entries.delete(key);
      this.latestTokenByKey.delete(key);
    }
    return this.persist(scope);
  }

  clearAll(scope: string): boolean {
    this.ensureLoaded(scope);
    const hadEntries = this.entries.size > 0 || this.conversations.size > 0;
    this.entries.clear();
    this.conversations.clear();
    this.latestTokenByKey.clear();
    if (!hadEntries) {
      return true;
    }
    return this.persist(scope);
  }

  resetMemoryCache(): void {
    this.loadedScope = null;
    this.entries.clear();
    this.conversations.clear();
    this.latestTokenByKey.clear();
  }

  entryCount(scope: string): number {
    this.ensureLoaded(scope);
    return this.entries.size;
  }
}
