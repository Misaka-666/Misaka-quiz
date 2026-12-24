/**
 * 练习页及复习列表单题 AI 解析与「问 AI」本地缓存编解码与匹配规则（纯 TS，ArkTS/Node 双端可测）。
 *
 * 分层匹配维度：
 * 1. 题目级键（singleQuestionAiQuestionKey）：来源题库 ID（bankId）、题目 ID（question.id）、
 *    题目内容指纹（题型、题干、选项文本/键/原解析、标准答案、多空答案、原总解析）。
 *    → 「问 AI」对话按题目级键完全共享（跨做题/背题/选项乱序/收藏夹/错题本互通）。
 * 2. 精确键（singleQuestionAiCacheKey）：在题目级键基础上附加展示选项顺序与规范化作答。
 *    → 单题 AI 解析优先精确匹配；未命中时自动回退显示本题最近一次缓存并按当前选项顺序重映射。
 */
import { Option, Question, QuestionType } from '../domain/Models';
import { formatJudgeAnswer } from '../importer/model/JudgeAnswer';
import { hasStructuredAnswers, padUserAnswers } from '../importer/model/MultiBlankSupport';
import { PracticeDisplayOption, practiceDisplayOptions } from '../state/OptionShuffle';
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

function buildQuestionSignature(question: Question): Object[] {
  const optionsSignature: string[][] = question.options.map((option: Option): string[] => [
    option.key.trim().toUpperCase(),
    option.text,
    option.analysis
  ]);
  const blankAnswersSignature: string[][] = question.blankAnswers.map((group: string[]): string[] => group.slice());
  return [
    question.type.trim().toUpperCase(),
    question.question,
    optionsSignature,
    question.answer.slice(),
    blankAnswersSignature,
    question.analysis
  ];
}

export function singleQuestionAiQuestionKey(bankId: string, question: Question): string {
  return JSON.stringify([
    bankId.trim(),
    question.id.trim(),
    buildQuestionSignature(question)
  ]);
}

export function singleQuestionAiCacheKey(
  bankId: string,
  question: Question,
  displayOptions: PracticeDisplayOption[],
  userAnswer: string[]
): string {
  const displaySignature: string[][] = displayOptions.map((option: PracticeDisplayOption): string[] => [
    option.displayKey.trim().toUpperCase(),
    option.originalKey.trim().toUpperCase(),
    option.text
  ]);
  const answerSignature = normalizeUserAnswerForAiCache(question, displayOptions, userAnswer);
  return JSON.stringify([
    bankId.trim(),
    question.id.trim(),
    buildQuestionSignature(question),
    displaySignature,
    answerSignature
  ]);
}

export function extractQuestionKeyFromCacheKey(rawKey: string): string {
  try {
    const parsed = JSON.parse(rawKey) as Object;
    if (Array.isArray(parsed) && parsed.length >= 3 &&
      typeof parsed[0] === 'string' && typeof parsed[1] === 'string') {
      return JSON.stringify([(parsed[0] as string).trim(), (parsed[1] as string).trim(), parsed[2]]);
    }
  } catch (_err) {
    // 非 JSON 键按原值保留
  }
  return rawKey;
}

class ParsedExactCacheKey {
  questionKey: string;
  displayOptions: PracticeDisplayOption[];
  userAnswer: string[];
  constructor(questionKey: string, displayOptions: PracticeDisplayOption[], userAnswer: string[]) {
    this.questionKey = questionKey;
    this.displayOptions = displayOptions;
    this.userAnswer = userAnswer;
  }
}

function parseExactCacheKey(rawKey: string): ParsedExactCacheKey | null {
  try {
    const parsed = JSON.parse(rawKey) as Object;
    if (!Array.isArray(parsed) || parsed.length < 3 ||
      typeof parsed[0] !== 'string' || typeof parsed[1] !== 'string') {
      return null;
    }
    const qKey = JSON.stringify([(parsed[0] as string).trim(), (parsed[1] as string).trim(), parsed[2]]);
    const displayOptions: PracticeDisplayOption[] = [];
    if (parsed.length >= 4 && Array.isArray(parsed[3])) {
      for (const rawOpt of asJsonArray(parsed[3] as Object)) {
        if (Array.isArray(rawOpt) && rawOpt.length >= 2) {
          const disp = typeof rawOpt[0] === 'string' ? (rawOpt[0] as string).trim().toUpperCase() : '';
          const orig = typeof rawOpt[1] === 'string' ? (rawOpt[1] as string).trim().toUpperCase() : '';
          const text = rawOpt.length >= 3 && typeof rawOpt[2] === 'string' ? rawOpt[2] as string : '';
          if (disp.length > 0 && orig.length > 0) {
            displayOptions.push(new PracticeDisplayOption(disp, orig, text));
          }
        }
      }
    }
    const userAnswer: string[] = [];
    if (parsed.length >= 5 && Array.isArray(parsed[4])) {
      for (const rawAns of asJsonArray(parsed[4] as Object)) {
        if (typeof rawAns === 'string') {
          userAnswer.push(rawAns as string);
        }
      }
    }
    return new ParsedExactCacheKey(qKey, displayOptions, userAnswer);
  } catch (_err) {
    return null;
  }
}

class OrderPair {
  displayKey: string;
  originalKey: string;
  constructor(displayKey: string, originalKey: string) {
    this.displayKey = displayKey;
    this.originalKey = originalKey;
  }
}

export function displayOptionOrderCode(displayOptions: PracticeDisplayOption[]): string {
  if (displayOptions.length === 0) {
    return '';
  }
  const reordered = displayOptions.some((option: PracticeDisplayOption): boolean =>
    option.displayKey.trim().toUpperCase() !== option.originalKey.trim().toUpperCase());
  if (!reordered) {
    return '';
  }
  return displayOptions.map((option: PracticeDisplayOption): string =>
    `${option.displayKey.trim().toUpperCase()}:${option.originalKey.trim().toUpperCase()}`).join('|');
}

function parseOrderPairs(code: string): OrderPair[] {
  const out: OrderPair[] = [];
  if (code.trim().length === 0) {
    return out;
  }
  for (const segment of code.split('|')) {
    const colon = segment.indexOf(':');
    if (colon <= 0 || colon >= segment.length - 1) {
      continue;
    }
    const disp = segment.substring(0, colon).trim().toUpperCase();
    const orig = segment.substring(colon + 1).trim().toUpperCase();
    if (disp.length > 0 && orig.length > 0) {
      out.push(new OrderPair(disp, orig));
    }
  }
  return out;
}

export function formatDisplayOrderDiffNote(
  savedOrderCode: string,
  currentDisplayOptions: PracticeDisplayOption[]
): string {
  const cleanSaved = savedOrderCode.trim();
  const currentCode = displayOptionOrderCode(currentDisplayOptions);
  if (cleanSaved === currentCode) {
    return '';
  }
  if (cleanSaved.length === 0) {
    return '提问时为原题顺序（与当前乱序选项字母不同）';
  }
  const savedPairs = parseOrderPairs(cleanSaved);
  if (savedPairs.length === 0) {
    return '';
  }
  if (currentCode.length === 0) {
    const mapped = savedPairs.map((pair: OrderPair): string => `${pair.displayKey}=原${pair.originalKey}`).join('、');
    return `提问时选项曾打乱（${mapped}）`;
  }
  const origToCurrent = new Map<string, string>();
  for (const opt of currentDisplayOptions) {
    const orig = opt.originalKey.trim().toUpperCase();
    const disp = opt.displayKey.trim().toUpperCase();
    if (orig.length > 0 && disp.length > 0) {
      origToCurrent.set(orig, disp);
    }
  }
  const mapped = savedPairs.map((pair: OrderPair): string => {
    const currentKey = origToCurrent.get(pair.originalKey);
    return currentKey !== undefined
      ? `${pair.displayKey}=现${currentKey}(原${pair.originalKey})`
      : `${pair.displayKey}=原${pair.originalKey}`;
  }).join('、');
  return `提问时选项顺序不同（当时 ${mapped}）`;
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

export class SingleQuestionAiLoadResult {
  analysis: AiSingleQuestionAnalysis;
  exactMatch: boolean;
  updatedAt: number;
  cachedUserAnswerDisplay: string[];
  optionsRemapped: boolean;
  constructor(
    analysis: AiSingleQuestionAnalysis,
    exactMatch: boolean,
    updatedAt: number,
    cachedUserAnswerDisplay: string[],
    optionsRemapped: boolean
  ) {
    this.analysis = analysis;
    this.exactMatch = exactMatch;
    this.updatedAt = updatedAt;
    this.cachedUserAnswerDisplay = cachedUserAnswerDisplay;
    this.optionsRemapped = optionsRemapped;
  }
}

export class SingleQuestionAiSummary {
  hasAnalysis: boolean;
  askCount: number;
  constructor(hasAnalysis: boolean, askCount: number) {
    this.hasAnalysis = hasAnalysis;
    this.askCount = askCount;
  }
}

function compareDisplayKeys(left: string, right: string): number {
  const leftKey = left.trim().toUpperCase();
  const rightKey = right.trim().toUpperCase();
  return leftKey.length - rightKey.length || leftKey.localeCompare(rightKey);
}

function effectiveDisplayOptions(question: Question, displayOptions: PracticeDisplayOption[]): PracticeDisplayOption[] {
  if (displayOptions.length > 0) {
    return displayOptions;
  }
  return practiceDisplayOptions(question, false, 0, '');
}

function remapSuggestedAnswerText(
  suggestedAnswer: string,
  questionType: string,
  knownKeys: Set<string>,
  remapKey: (key: string) => string
): string {
  if (questionType !== QuestionType.SINGLE && questionType !== QuestionType.MULTIPLE) {
    return suggestedAnswer;
  }
  const raw = suggestedAnswer.trim();
  if (raw.length === 0 || knownKeys.size === 0) {
    return suggestedAnswer;
  }
  const parts = raw.split(/[\s,，、/]+/).filter((part: string): boolean => part.length > 0);
  if (parts.length === 0) {
    return suggestedAnswer;
  }
  let keysToMap: string[] = [];
  if (parts.length === 1 && /^[A-Za-z]{2,}$/.test(parts[0])) {
    for (let i = 0; i < parts[0].length; i++) {
      keysToMap.push(parts[0][i].toUpperCase());
    }
  } else {
    keysToMap = parts.map((part: string): string => part.trim().toUpperCase());
  }
  if (!keysToMap.every((key: string): boolean => knownKeys.has(key))) {
    return suggestedAnswer;
  }
  const seen = new Set<string>();
  const remapped: string[] = [];
  for (const key of keysToMap) {
    const next = remapKey(key);
    if (!seen.has(next)) {
      seen.add(next);
      remapped.push(next);
    }
  }
  remapped.sort(compareDisplayKeys);
  if (parts.length > 1 && raw.includes('/')) {
    return remapped.join(' / ');
  }
  if (parts.length > 1 && raw.includes('、')) {
    return remapped.join('、');
  }
  return remapped.join('');
}

function remapAnalysisForDisplay(
  question: Question,
  savedAnalysis: AiSingleQuestionAnalysis,
  savedDisplay: PracticeDisplayOption[],
  savedAnswer: string[],
  currentDisplay: PracticeDisplayOption[],
  updatedAt: number
): SingleQuestionAiLoadResult {
  const type = question.type.trim().toUpperCase();
  if (type !== QuestionType.SINGLE && type !== QuestionType.MULTIPLE && type !== QuestionType.JUDGE) {
    return new SingleQuestionAiLoadResult(
      cloneSingleQuestionAnalysis(savedAnalysis),
      false,
      updatedAt,
      savedAnswer.slice(),
      false
    );
  }
  const current = effectiveDisplayOptions(question, currentDisplay);
  const savedDispToOrig = new Map<string, string>();
  const knownKeys = new Set<string>();
  for (const opt of savedDisplay) {
    const disp = opt.displayKey.trim().toUpperCase();
    const orig = opt.originalKey.trim().toUpperCase();
    if (disp.length > 0 && orig.length > 0) {
      savedDispToOrig.set(disp, orig);
      knownKeys.add(disp);
    }
  }
  const origToCurrentDisp = new Map<string, string>();
  for (const opt of current) {
    const disp = opt.displayKey.trim().toUpperCase();
    const orig = opt.originalKey.trim().toUpperCase();
    if (disp.length > 0 && orig.length > 0) {
      origToCurrentDisp.set(orig, disp);
      knownKeys.add(disp);
    }
  }
  let optionsRemapped = false;
  if (savedDisplay.length > 0 && current.length > 0) {
    for (const opt of savedDisplay) {
      const savedDisp = opt.displayKey.trim().toUpperCase();
      const savedOrig = opt.originalKey.trim().toUpperCase();
      const currDisp = origToCurrentDisp.get(savedOrig);
      if (currDisp !== undefined && currDisp !== savedDisp) {
        optionsRemapped = true;
        break;
      }
    }
  }
  const remapKey = (savedDispKey: string): string => {
    const upper = savedDispKey.trim().toUpperCase();
    const orig = savedDispToOrig.get(upper) ?? upper;
    return origToCurrentDisp.get(orig) ?? upper;
  };
  const copy = cloneSingleQuestionAnalysis(savedAnalysis);
  if (optionsRemapped) {
    copy.optionAnalyses = copy.optionAnalyses.map((entry: AiOptionAnalysis): AiOptionAnalysis =>
      new AiOptionAnalysis(remapKey(entry.key), entry.analysis));
    copy.suggestedAnswer = remapSuggestedAnswerText(copy.suggestedAnswer, type, knownKeys, remapKey);
  }
  const seenAns = new Set<string>();
  const remappedAnswer: string[] = [];
  for (const item of savedAnswer) {
    const mapped = optionsRemapped ? remapKey(item) : item.trim().toUpperCase();
    if (mapped.length > 0 && !seenAns.has(mapped)) {
      seenAns.add(mapped);
      remappedAnswer.push(mapped);
    }
  }
  remappedAnswer.sort(compareDisplayKeys);
  return new SingleQuestionAiLoadResult(copy, false, updatedAt, remappedAnswer, optionsRemapped);
}

export function formatFallbackAnalysisNote(
  question: Question,
  displayOptions: PracticeDisplayOption[],
  result: SingleQuestionAiLoadResult,
  currentUserAnswer: string[],
  preferCompactContext: boolean = false
): string {
  if (result.exactMatch) {
    return '';
  }
  const type = question.type.trim().toUpperCase();
  const formatAnswerText = (values: string[]): string => {
    if (values.length === 0 || values.every((item: string): boolean => item.trim().length === 0)) {
      return '';
    }
    if (type === QuestionType.JUDGE) {
      const displayOpts = displayOptions.map((o: PracticeDisplayOption): Option =>
        new Option(o.displayKey, o.text, o.analysis));
      const label = formatJudgeAnswer(values, displayOpts.length > 0 ? displayOpts : question.options);
      if (label.length > 0) {
        return label;
      }
    }
    if (type === QuestionType.SINGLE || type === QuestionType.MULTIPLE) {
      return values.join('');
    }
    if (hasStructuredAnswers(question)) {
      return values.map((v: string): string => v.trim().length > 0 ? v.trim() : '未填').join(' / ');
    }
    return values.join(' / ');
  };
  const savedText = formatAnswerText(result.cachedUserAnswerDisplay);
  const currentNorm = normalizeUserAnswerForAiCache(question, displayOptions, currentUserAnswer);
  const currentText = formatAnswerText(currentNorm);
  const baseDesc = savedText.length > 0 ? `当时作答：${savedText}` : '背题或未作答时生成';
  const suffix = result.optionsRemapped ? '，选项字母已按当前顺序对应' : '';
  if (preferCompactContext || currentText.length === 0) {
    return `历史缓存（${baseDesc}${suffix}）`;
  }
  return `当前作答（${currentText}）暂无独立分析，暂显示历史缓存（${baseDesc}${suffix}）`;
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
  displayOrder: string;
  constructor(
    id: string,
    prompt: string,
    reply: string = '',
    sourceModel: string = '',
    displayOrder: string = ''
  ) {
    this.sourceModel = sourceModel;
    this.id = id;
    this.prompt = prompt;
    this.reply = reply;
    this.displayOrder = displayOrder;
  }
}

export class SingleQuestionAiCacheStore {
  private storage: SingleQuestionAiCacheStorage;
  private loadedScope: string | null = null;
  private entries: Map<string, SingleQuestionAiCacheEntry> = new Map<string, SingleQuestionAiCacheEntry>();
  private latestEntryKeyByQuestionKey: Map<string, string> = new Map<string, string>();
  private conversations: Map<string, AiQuestionTurn[]> = new Map<string, AiQuestionTurn[]>();
  private requestSeq: number = 0;
  private latestTokenByKey: Map<string, number> = new Map<string, number>();

  constructor(storage: SingleQuestionAiCacheStorage) {
    this.storage = storage;
  }

  private indexLatestEntry(exactKey: string, entry: SingleQuestionAiCacheEntry): void {
    const qKey = extractQuestionKeyFromCacheKey(exactKey);
    const prevKey = this.latestEntryKeyByQuestionKey.get(qKey);
    if (prevKey === undefined) {
      this.latestEntryKeyByQuestionKey.set(qKey, exactKey);
      return;
    }
    const prevEntry = this.entries.get(prevKey);
    if (prevEntry === undefined || entry.updatedAt >= prevEntry.updatedAt) {
      this.latestEntryKeyByQuestionKey.set(qKey, exactKey);
    }
  }

  private ensureLoaded(scope: string): void {
    if (this.loadedScope === scope) {
      return;
    }
    this.loadedScope = scope;
    this.entries.clear();
    this.latestEntryKeyByQuestionKey.clear();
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
      for (const rawKey of Object.keys(histories)) {
        const qKey = extractQuestionKeyFromCacheKey(rawKey);
        const parsedKey = parseExactCacheKey(rawKey);
        const inferredOrder = parsedKey !== null ? displayOptionOrderCode(parsedKey.displayOptions) : '';
        const merged = this.conversations.get(qKey) ?? [];
        for (const raw of asJsonArray(histories[rawKey])) {
          const item = asJsonRecord(raw);
          if (item === null || typeof item['id'] !== 'string' || typeof item['prompt'] !== 'string' ||
            typeof item['reply'] !== 'string') {
            continue;
          }
          const turnOrder = typeof item['displayOrder'] === 'string' ? item['displayOrder'] as string : inferredOrder;
          const turn = new AiQuestionTurn(
            item['id'] as string,
            item['prompt'] as string,
            item['reply'] as string,
            typeof item['sourceModel'] === 'string' ? item['sourceModel'] as string : '',
            turnOrder
          );
          const existingIndex = merged.findIndex((candidate: AiQuestionTurn): boolean => candidate.id === turn.id);
          if (existingIndex < 0) {
            merged.push(turn);
          } else if (turn.reply.trim().length > 0 && merged[existingIndex].reply.trim().length === 0) {
            merged[existingIndex] = turn;
          }
        }
        if (merged.length > 0) {
          this.conversations.set(qKey, merged);
        }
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
        const entry = new SingleQuestionAiCacheEntry(bankId, questionId, updatedAt, analysis);
        this.entries.set(key, entry);
        this.indexLatestEntry(key, entry);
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
    const qKey = extractQuestionKeyFromCacheKey(key);
    return (this.conversations.get(qKey) ?? []).slice();
  }

  historyForQuestion(scope: string, bankId: string, question: Question): AiQuestionTurn[] {
    return this.history(scope, singleQuestionAiQuestionKey(bankId, question));
  }

  saveTurn(scope: string, key: string, turn: AiQuestionTurn): boolean {
    const qKey = extractQuestionKeyFromCacheKey(key);
    const previous = this.history(scope, qKey);
    const index = previous.findIndex((item: AiQuestionTurn): boolean => item.id === turn.id);
    const next = previous.slice();
    if (turn.reply.length === 0 && index < 0) {
      next.push(turn);
    } else if (turn.reply.trim().length > 0 && index >= 0) {
      const order = turn.displayOrder.length > 0 ? turn.displayOrder : previous[index].displayOrder;
      next[index] = new AiQuestionTurn(turn.id, turn.prompt, turn.reply, turn.sourceModel, order);
    } else {
      return false;
    }
    this.conversations.set(qKey, next);
    if (this.persist(scope)) { return true; }
    if (previous.length > 0) { this.conversations.set(qKey, previous); } else { this.conversations.delete(qKey); }
    return false;
  }

  saveTurnForQuestion(scope: string, bankId: string, question: Question, turn: AiQuestionTurn): boolean {
    return this.saveTurn(scope, singleQuestionAiQuestionKey(bankId, question), turn);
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

  loadWithFallback(
    scope: string,
    bankId: string,
    question: Question,
    displayOptions: PracticeDisplayOption[],
    userAnswer: string[]
  ): SingleQuestionAiLoadResult | null {
    this.ensureLoaded(scope);
    const exactKey = singleQuestionAiCacheKey(bankId, question, displayOptions, userAnswer);
    const exactEntry = this.entries.get(exactKey);
    if (exactEntry !== undefined) {
      return new SingleQuestionAiLoadResult(
        cloneSingleQuestionAnalysis(exactEntry.analysis),
        true,
        exactEntry.updatedAt,
        normalizeUserAnswerForAiCache(question, displayOptions, userAnswer),
        false
      );
    }
    const qKey = singleQuestionAiQuestionKey(bankId, question);
    const fallbackKey = this.latestEntryKeyByQuestionKey.get(qKey);
    if (fallbackKey === undefined) {
      return null;
    }
    const fallbackEntry = this.entries.get(fallbackKey);
    if (fallbackEntry === undefined) {
      return null;
    }
    const parsedFallback = parseExactCacheKey(fallbackKey);
    const savedDisplay = parsedFallback !== null ? parsedFallback.displayOptions : [];
    const savedAnswer = parsedFallback !== null ? parsedFallback.userAnswer : [];
    return remapAnalysisForDisplay(
      question,
      fallbackEntry.analysis,
      savedDisplay,
      savedAnswer,
      displayOptions,
      fallbackEntry.updatedAt
    );
  }

  summary(scope: string, bankId: string, question: Question): SingleQuestionAiSummary {
    this.ensureLoaded(scope);
    if (this.latestEntryKeyByQuestionKey.size === 0 && this.conversations.size === 0) {
      return new SingleQuestionAiSummary(false, 0);
    }
    const qKey = singleQuestionAiQuestionKey(bankId, question);
    const hasAnalysis = this.latestEntryKeyByQuestionKey.has(qKey);
    const turns = this.conversations.get(qKey);
    const askCount = turns !== undefined ? turns.length : 0;
    return new SingleQuestionAiSummary(hasAnalysis, askCount);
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
    const entry = new SingleQuestionAiCacheEntry(bankId.trim(), question.id.trim(), now,
      cloneSingleQuestionAnalysis(analysis));
    this.entries.set(key, entry);
    this.latestEntryKeyByQuestionKey.set(extractQuestionKeyFromCacheKey(key), key);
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
      this.latestEntryKeyByQuestionKey.delete(extractQuestionKeyFromCacheKey(key));
    }
    return this.persist(scope);
  }

  clearAll(scope: string): boolean {
    this.ensureLoaded(scope);
    const hadEntries = this.entries.size > 0 || this.conversations.size > 0;
    this.entries.clear();
    this.latestEntryKeyByQuestionKey.clear();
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
    this.latestEntryKeyByQuestionKey.clear();
    this.conversations.clear();
    this.latestTokenByKey.clear();
  }

  entryCount(scope: string): number {
    this.ensureLoaded(scope);
    return this.entries.size;
  }
}
