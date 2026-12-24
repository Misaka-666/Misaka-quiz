import { newPracticeId } from './PracticeData';
import { snapshotLastActiveAt } from './PracticeRetention';
/**
 * 练习会话状态机 — 1:1 移植自 Android QuizRepository 的练习段
 * （startPracticeSession / startSequentialPracticeSession / submit* / batch / slash /
 *  favorite / 顺序进度存取 / finishPracticeSessionIfNeeded）。
 * 仓库侧（题库/错题本/收藏/记录/持久化）经 PracticeHost 钩子注入，Node 可测。
 */
import {
  Question, QuestionType, QuizBank, StudyQuestionResult, StudyRecord,
  WrongQuestionEntry, SlashedQuestionEntry, FavoriteQuestionEntry,
  questionToJson, parseQuestion, studyRecordToJson, parseStudyRecord, wrongEntryToJson, parseWrongEntry,
  DEFAULT_BANK_GROUP_NAME, normalizeBankGroupName
} from '../domain/Models';
import { hasStructuredAnswers, padUserAnswers, expectedAnswerText, isUserAnswerComplete, sanitizeQuestion } from '../importer/model/MultiBlankSupport';
import { QuestionCheckResult, evaluateQuestion, isAutoScoredQuestionType, resultToStudyQuestionResult } from './AnswerJudge';
import { applyWrongAnswer, applyWrongRight, questionKeyOf } from './WrongBookOps';

export const PRACTICE_MODE_INSTANT = 'instant_feedback';
export const PRACTICE_MODE_BATCH = 'batch_review';
export const PRACTICE_ORDER_RANDOM = 'random';
export const PRACTICE_ORDER_SEQUENTIAL = 'ordered';
export const SEQUENTIAL_START_LAST = 'last';
export const SEQUENTIAL_START_FIRST = 'first';
export const SEQUENTIAL_START_CUSTOM = 'custom';

export const OBJECTIVE_QUESTION_TYPES: string[] = [
  QuestionType.SINGLE, QuestionType.MULTIPLE, QuestionType.JUDGE
];
export const ALL_QUESTION_TYPES: string[] = [
  QuestionType.SINGLE, QuestionType.MULTIPLE, QuestionType.JUDGE, QuestionType.BLANK, QuestionType.SHORT
];

export class PracticeQuestionSource {
  bankId: string;
  bankName: string;
  groupName: string;
  question: Question;
  constructor(bankId: string, bankName: string, groupName: string, question: Question) {
    this.bankId = bankId;
    this.bankName = bankName;
    this.groupName = groupName;
    this.question = question;
  }
}

// 只随练习单题快照保存，不写入结算记录。空数组表示正在修改且已清空答案。
class PracticeAnswerEdit {
  before: WrongQuestionEntry | null;
  submittedAt: number;
  draft: string[] | null = null;

  constructor(before: WrongQuestionEntry | null, submittedAt: number) {
    this.before = before;
    this.submittedAt = submittedAt;
  }

  snapshot(): Record<string, Object> {
    const data: Record<string, Object> = {
      'before': this.before === null ? false : wrongEntryToJson(this.before),
      'submittedAt': this.submittedAt
    };
    if (this.draft !== null) { data['draft'] = this.draft.slice(); }
    return data;
  }

  static restore(raw: Object, result: StudyQuestionResult): PracticeAnswerEdit | null {
    try {
      const data = snapshotRecord(raw);
      let before: WrongQuestionEntry | null = null;
      if (data['before'] !== false) {
        const row = snapshotRecord(data['before']);
        before = parseWrongEntry(row);
        if (before === null || before.bankId !== result.sourceBankId || before.question.id !== result.question.id) {
          return null;
        }
        // 旧错题解析器会补默认值，这里缺少统计字段时不能据此回滚。
        const normalized = wrongEntryToJson(before);
        for (const field of Object.keys(normalized)) {
          if (field !== 'question' && JSON.stringify(row[field]) !== JSON.stringify(normalized[field])) { return null; }
        }
      }
      const edit = new PracticeAnswerEdit(before, snapshotNumber(data, 'submittedAt'));
      if (data['draft'] !== undefined) { edit.draft = snapshotStrings(data['draft']); }
      return edit;
    } catch (_err) {
      // 可选的改答数据损坏时仍保留原成绩，但不能撤销。
      return null;
    }
  }
}

/** 仓库侧宿主钩子；默认实现全部无操作，测试按需覆盖 */
export class PracticeHost {
  banks: () => QuizBank[] = (): QuizBank[] => [];
  activeBankId: () => string = (): string => '';
  wrongBook: () => WrongQuestionEntry[] = (): WrongQuestionEntry[] => [];
  slashedQuestions: () => SlashedQuestionEntry[] = (): SlashedQuestionEntry[] => [];
  favoriteQuestions: () => FavoriteQuestionEntry[] = (): FavoriteQuestionEntry[] => [];
  isSlashed: (bankId: string, question: Question) => boolean =
    (_bankId: string, _question: Question): boolean => false;
  addRecord: (record: StudyRecord) => void = (_record: StudyRecord): void => {};
  sequentialProgress: (key: string) => number | null = (_key: string): number | null => null;
  setSequentialProgress: (key: string, value: number) => void = (_key: string, _value: number): void => {};
  now: () => number = (): number => Date.now();
  checkpoint: (draft?: boolean) => void = (): void => {};
  moved: () => void = (): void => this.checkpoint();
  persist: (event?: string) => void = (): void => {};
}

function shuffled<T>(items: T[]): T[] {
  const copy = items.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

function coerceIn(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function normalizePracticeMode(mode: string): string {
  return mode === PRACTICE_MODE_BATCH ? PRACTICE_MODE_BATCH : PRACTICE_MODE_INSTANT;
}

export function resolveSequentialStartIndex(
  progressValue: number | null,
  sourceSize: number,
  startMode: string,
  customStartNumber: number
): number {
  if (sourceSize <= 0) {
    return 0;
  }
  if (startMode === SEQUENTIAL_START_FIRST) {
    return 0;
  }
  if (startMode === SEQUENTIAL_START_CUSTOM) {
    return coerceIn(customStartNumber - 1, 0, sourceSize - 1);
  }
  return coerceIn(progressValue !== null ? progressValue : 0, 0, sourceSize - 1);
}

export class PracticeSessionCore {
  sessionId: string = newPracticeId();
  revision: string = newPracticeId();
  transferred: boolean = false;
  reciteMode: boolean | null = null;
  shuffleEnabled: boolean | null = null;
  lastActiveAt: number = 0;
  isCurrent: boolean = true;
  private minActiveAt: number = 0;
  private transactionDepth: number = 0;
  private host: PracticeHost;

  beginTransaction(): void {
    this.transactionDepth += 1;
  }

  endTransaction(): void {
    if (this.transactionDepth > 0) {
      this.transactionDepth -= 1;
    }
  }

  observeActiveAt(timestamp: number): void {
    if (typeof timestamp === 'number' && Number.isFinite(timestamp) && timestamp > this.minActiveAt) {
      this.minActiveAt = Math.floor(timestamp);
    }
  }

  resetObservedActiveAt(): void {
    this.minActiveAt = 0;
  }

  private touchActiveAt(): number {
    const now = this.host.now();
    const next = Math.max(now, this.lastActiveAt + 1, this.minActiveAt + 1);
    this.lastActiveAt = next;
    if (next > this.minActiveAt) {
      this.minActiveAt = next;
    }
    return next;
  }

  markResumed(): void {
    this.isCurrent = true;
    this.touchActiveAt();
    this.revision = newPracticeId();
  }

  private checkpoint(draft: boolean = false): void {
    this.revision = newPracticeId();
    if (this.transactionDepth > 0) {
      return;
    }
    this.host.checkpoint(draft);
  }
  private moved(): void {
    this.revision = newPracticeId();
    if (this.transactionDepth > 0) {
      return;
    }
    this.host.moved();
  }
  private persist(event: string = ''): void {
    this.revision = newPracticeId();
    if (this.transactionDepth > 0) {
      return;
    }
    this.host.persist(event);
  }
  questions: Question[] = [];
  private questionSessionKeys: string[] = [];
  sourceLabel = '当前题库';
  index = 0;
  selectedAnswer: string[] = [];
  lastResult: QuestionCheckResult | null = null;
  mode: string = PRACTICE_MODE_INSTANT;
  batchSubmitted = false;
  batchGroupSize = 10;
  batchGroupStartIndex = 0;
  sessionResults: Map<string, boolean> = new Map<string, boolean>();
  answerResults: Map<string, StudyQuestionResult> = new Map<string, StudyQuestionResult>();
  private answerEdits: Map<string, PracticeAnswerEdit> = new Map<string, PracticeAnswerEdit>();
  draftAnswers: Map<string, string[]> = new Map<string, string[]>();
  private questionBankIds: Map<string, string> = new Map<string, string>();
  optionShuffleSeed = 0;
  private startedAt: number | null = null;
  sessionScopeType: string | null = null;
  sessionScopeName: string | null = null;
  private sequentialBankId: string | null = null;
  private sequentialStartIndex: number | null = null;
  private sequentialNextIndexAfterComplete: number | null = null;

  constructor(host: PracticeHost) {
    this.host = host;
  }

  /** 只保存练习现场，不写入学习记录。复用题目和判题结果的已有编解码。 */
  snapshot(): Record<string, Object> {
    if (this.questions.length === 0) { return {}; }
    const record = new StudyRecord('draft', '', '', '', 0, 0, 0);
    const resultKeys: string[] = [];
    for (const key of this.answerResults.keys()) {
      resultKeys.push(key);
      record.questionResults.push(this.answerResults.get(key) as StudyQuestionResult);
    }
    const results = studyRecordToJson(record);
    const rows = results['questionResults'] as Record<string, Object>[];
    for (let i = 0; i < resultKeys.length; i++) {
      const edit = this.answerEdits.get(resultKeys[i]);
      if (edit !== undefined) { rows[i]['practiceEdit'] = edit.snapshot(); }
    }
    const drafts: Record<string, Object> = {};
    const banks: Record<string, Object> = {};
    for (const key of this.questionSessionKeys) {
      const draft = this.draftAnswers.get(key);
      if (draft !== undefined) { drafts[key] = draft.slice(); }
      const bankId = this.questionBankIds.get(key);
      if (bankId !== undefined) { banks[key] = bankId; }
    }
    return {
      'sessionId': this.sessionId, 'revision': this.revision, 'transferred': this.transferred,
      'reciteMode': this.reciteMode, 'shuffleEnabled': this.shuffleEnabled,
      'lastActiveAt': this.lastActiveAt, 'isCurrent': this.isCurrent,
      'version': 1, 'questions': this.questions.map((q): Object => questionToJson(q)),
      'keys': this.questionSessionKeys.slice(), 'banks': banks, 'drafts': drafts,
      'results': results, 'resultKeys': resultKeys,
      'index': this.index, 'mode': this.mode, 'batchSubmitted': this.batchSubmitted,
      'batchGroupSize': this.batchGroupSize, 'batchGroupStartIndex': this.batchGroupStartIndex,
      'optionShuffleSeed': this.optionShuffleSeed, 'startedAt': this.startedAt ?? 0,
      'elapsedMs': Math.max(0, this.host.now() - (this.startedAt ?? this.host.now())),
      'sourceLabel': this.sourceLabel, 'scopeType': this.sessionScopeType ?? '',
      'scopeName': this.sessionScopeName ?? '', 'sequentialBankId': this.sequentialBankId ?? '',
      'sequentialStartIndex': this.sequentialStartIndex ?? -1,
      'sequentialNextIndex': this.sequentialNextIndexAfterComplete ?? -1
    };
  }

  restoreSnapshot(raw: Record<string, Object>): boolean {
    // 先完整校验，再替换会话；坏存档不得覆盖当前现场。
    try {
      if (raw['version'] !== 1) { return false; }
      const items = raw['questions'];
      const keys = snapshotStrings(raw['keys']);
      if (!Array.isArray(items) || items.length === 0 || items.length !== keys.length ||
        new Set(keys).size !== keys.length || keys.some((key): boolean => key.length === 0)) { return false; }
      const questions: Question[] = [];
      for (let i = 0; i < items.length; i++) {
        const item = snapshotRecord(items[i] as Object);
        if (typeof item['id'] !== 'string' || (item['id'] as string).length === 0) { return false; }
        questions.push(parseQuestion(item));
      }
      const index = snapshotNumber(raw, 'index');
      const size = snapshotNumber(raw, 'batchGroupSize');
      const groupStart = snapshotNumber(raw, 'batchGroupStartIndex');
      if (index < 0 || index >= keys.length || size < 1 || groupStart < 0 || groupStart >= keys.length) { return false; }
      if (raw['mode'] !== PRACTICE_MODE_INSTANT && raw['mode'] !== PRACTICE_MODE_BATCH) { return false; }
      if (raw['mode'] === PRACTICE_MODE_BATCH &&
        (index < groupStart || index >= Math.min(keys.length, groupStart + size))) { return false; }
      const banks = snapshotRecord(raw['banks']);
      const drafts = snapshotRecord(raw['drafts']);
      const resultKeys = snapshotStrings(raw['resultKeys']);
      const results = snapshotRecord(raw['results']);
      const record = parseStudyRecord(results);
      if (record === null || record.questionResults.length !== resultKeys.length ||
        new Set(resultKeys).size !== resultKeys.length || resultKeys.some((key): boolean => !keys.includes(key))) { return false; }
      const bankMap = new Map<string, string>();
      const draftMap = new Map<string, string[]>();
      for (const key of keys) {
        if (typeof banks[key] === 'string') {
          if (!this.host.banks().some((bank): boolean => bank.id === banks[key])) { return false; }
          bankMap.set(key, banks[key] as string);
        }
        if (drafts[key] !== undefined) { draftMap.set(key, snapshotStrings(drafts[key])); }
      }
      const seed = snapshotNumber(raw, 'optionShuffleSeed');
      const restoredLastActiveAt = snapshotLastActiveAt(raw);
      const restoredIsCurrent = raw['isCurrent'] === false ? false : true;
      const started = this.host.now() - Math.max(0, snapshotNumber(raw, 'elapsedMs'));
      const seqStart = snapshotNumber(raw, 'sequentialStartIndex');
      const seqNext = snapshotNumber(raw, 'sequentialNextIndex');
      this.sessionId = typeof raw['sessionId'] === 'string' ? raw['sessionId'] as string : newPracticeId();
      this.revision = typeof raw['revision'] === 'string' ? raw['revision'] as string : newPracticeId();
      this.transferred = raw['transferred'] === true;
      this.reciteMode = typeof raw['reciteMode'] === 'boolean' ? raw['reciteMode'] as boolean : null;
      this.shuffleEnabled = typeof raw['shuffleEnabled'] === 'boolean' ? raw['shuffleEnabled'] as boolean : null;
      this.lastActiveAt = restoredLastActiveAt;
      this.isCurrent = restoredIsCurrent;
      this.observeActiveAt(restoredLastActiveAt);
      this.questions = questions;
      this.questionSessionKeys = keys;
      this.questionBankIds = bankMap;
      this.draftAnswers = draftMap;
      this.answerResults.clear();
      this.answerEdits.clear();
      this.sessionResults.clear();
      const rows = results['questionResults'] as Record<string, Object>[];
      for (let i = 0; i < resultKeys.length; i++) {
        if (raw['mode'] === PRACTICE_MODE_INSTANT && rows[i]['practiceEdit'] !== undefined) {
          const edit = PracticeAnswerEdit.restore(rows[i]['practiceEdit'], record.questionResults[i]);
          if (edit !== null) { this.answerEdits.set(resultKeys[i], edit); }
        }
        this.answerResults.set(resultKeys[i], record.questionResults[i]);
        this.sessionResults.set(resultKeys[i], record.questionResults[i].correct);
      }
      this.index = index;
      this.mode = raw['mode'] as string;
      this.batchSubmitted = raw['batchSubmitted'] === true;
      this.batchGroupSize = size;
      this.batchGroupStartIndex = groupStart;
      this.optionShuffleSeed = seed;
      this.startedAt = started;
      this.sourceLabel = typeof raw['sourceLabel'] === 'string' ? raw['sourceLabel'] as string : '练习';
      this.sessionScopeType = snapshotOptionalString(raw['scopeType']);
      this.sessionScopeName = snapshotOptionalString(raw['scopeName']);
      this.sequentialBankId = snapshotOptionalString(raw['sequentialBankId']);
      this.sequentialStartIndex = seqStart >= 0 ? seqStart : null;
      this.sequentialNextIndexAfterComplete = seqNext >= 0 ? seqNext : null;
      this.restoreSelectionForCurrent();
      return true;
    } catch (_err) { return false; }
  }

  private activeBank(): QuizBank | null {
    const banks = this.host.banks();
    const activeId = this.host.activeBankId();
    for (const bank of banks) {
      if (bank.id === activeId) {
        return bank;
      }
    }
    return banks.length > 0 ? banks[0] : null;
  }

  // ---------- 会话启动 ----------

  start(
    sourceItems: PracticeQuestionSource[],
    allowedTypes: string[],
    randomize: boolean,
    practiceMode: string,
    batchGroupSize: number,
    sessionScopeType: string | null,
    sessionScopeName: string | null,
    reciteMode: boolean | null = null
  ): boolean {
    const selectedTypes = allowedTypes.length > 0 ? allowedTypes : OBJECTIVE_QUESTION_TYPES;
    const filteredItems: PracticeQuestionSource[] = [];
    for (const item of sourceItems) {
      if (selectedTypes.includes(item.question.type)) {
        filteredItems.push(item);
      }
    }
    if (filteredItems.length === 0) {
      return false;
    }
    const count = filteredItems.length; // 调用方已按题量截断（Android 由 questionCount 参数控制）
    const selectedItems = randomize ? shuffled(filteredItems).slice(0, count) : filteredItems.slice(0, count);
    this.sessionId = newPracticeId();
    this.transferred = false;
    this.reciteMode = reciteMode;
    this.shuffleEnabled = null;
    this.questions = selectedItems.map((item): Question => item.question);
    this.questionSessionKeys = buildSessionKeys(selectedItems);
    this.index = 0;
    this.selectedAnswer = [];
    this.lastResult = null;
    this.mode = normalizePracticeMode(practiceMode);
    this.batchSubmitted = false;
    this.batchGroupSize = coerceIn(batchGroupSize, 1, Math.max(1, count));
    this.batchGroupStartIndex = 0;
    this.sessionResults.clear();
    this.answerResults.clear();
    this.answerEdits.clear();
    this.draftAnswers.clear();
    this.questionBankIds.clear();
    this.optionShuffleSeed = this.host.now();
    for (let i = 0; i < selectedItems.length; i++) {
      const sessionKey = this.questionSessionKeys[i];
      if (selectedItems[i].bankId.length > 0) {
        this.questionBankIds.set(sessionKey, selectedItems[i].bankId);
      }
    }
    this.sessionScopeType = sessionScopeType !== null && sessionScopeType.length > 0 ? sessionScopeType : null;
    this.sessionScopeName = sessionScopeName !== null && sessionScopeName.length > 0 ? sessionScopeName : null;
    // Android practiceSourceLabel：特殊会话（错题本/今日复习/收藏夹）决定记录 source，其余为范围名
    this.sourceLabel = this.sessionScopeName !== null ? this.sessionScopeName : '当前题库';
    this.startedAt = this.host.now();
    this.isCurrent = true;
    this.touchActiveAt();
    this.sequentialBankId = null;
    this.sequentialStartIndex = null;
    this.sequentialNextIndexAfterComplete = null;
    this.checkpoint();
    return true;
  }

  /** 顺序练习：从池中按进度起点截取（等价 Android startSequentialPracticeSession） */
  startSequential(
    sourceItems: PracticeQuestionSource[],
    allowedTypes: string[],
    questionCount: number,
    startMode: string,
    customStartNumber: number,
    progressKey: string,
    progressValue: number | null,
    practiceMode: string,
    batchGroupSize: number,
    scopeLabel: string,
    scopeType: string | null = null
  ): boolean {
    const selectedTypes = allowedTypes.length > 0 ? allowedTypes : OBJECTIVE_QUESTION_TYPES;
    const source: PracticeQuestionSource[] = [];
    for (const item of sourceItems) {
      if (selectedTypes.includes(item.question.type)) {
        source.push(item);
      }
    }
    if (source.length === 0) {
      return false;
    }
    const startIndex = resolveSequentialStartIndex(progressValue, source.length, startMode, customStartNumber);
    const count = coerceIn(questionCount, 1, source.length);
    const selectedSources = source.slice(startIndex, startIndex + count);
    if (selectedSources.length === 0) {
      return false;
    }
    const started = this.start(selectedSources, selectedTypes, false, practiceMode, batchGroupSize, scopeType, scopeLabel);
    if (started) {
      const nextIndex = startIndex + selectedSources.length;
      this.sequentialBankId = progressKey;
      this.sequentialStartIndex = startIndex;
      this.sequentialNextIndexAfterComplete = nextIndex >= source.length ? 0 : nextIndex;
    }
    if (started) { this.checkpoint(); }
    return started;
  }

  // 只调整后续进度的写入位置，保留本轮题目、答案和开练时的名称。
  sequentialKey(): string | null { return this.sequentialBankId; }

  setSequentialKey(key: string | null): void { this.sequentialBankId = key; }

  sessionKeyAt(index: number): string | null {
    return index >= 0 && index < this.questionSessionKeys.length ? this.questionSessionKeys[index] : null;
  }

  currentSessionKey(): string | null {
    return this.sessionKeyAt(this.index);
  }

  bankForIndex(index: number): QuizBank | null {
    const sessionKey = this.sessionKeyAt(index);
    const mappedBankId = sessionKey !== null ? this.questionBankIds.get(sessionKey) : undefined;
    if (mappedBankId !== undefined) {
      for (const bank of this.host.banks()) {
        if (bank.id === mappedBankId) {
          return bank;
        }
      }
    }
    return this.activeBank();
  }

  currentSourceBank(): QuizBank | null {
    return this.bankForIndex(this.index);
  }

  bankIdAt(index: number): string {
    const sessionKey = this.sessionKeyAt(index);
    const mappedBankId = sessionKey !== null ? this.questionBankIds.get(sessionKey) : undefined;
    if (mappedBankId !== undefined && mappedBankId.length > 0) {
      return mappedBankId;
    }
    const bank = this.bankForIndex(index);
    return bank !== null ? bank.id : '';
  }

  currentQuestion(): Question | null {
    if (this.questions.length === 0) {
      return null;
    }
    const minIndex = this.mode === PRACTICE_MODE_BATCH ? this.batchStartIndex() : 0;
    const maxIndex = this.mode === PRACTICE_MODE_BATCH ? this.batchEndIndex() : this.questions.length - 1;
    this.index = coerceIn(this.index, minIndex, maxIndex);
    return this.questions[this.index];
  }

  // ---------- 翻题 ----------

  nextQuestion(): void {
    if (this.questions.length === 0) {
      return;
    }
    const prev = this.index;
    const maxIndex = this.mode === PRACTICE_MODE_BATCH ? this.batchEndIndex() : this.questions.length - 1;
    this.index = Math.min(this.index + 1, maxIndex);
    this.restoreSelectionForCurrent();
    if (this.index !== prev) {
      this.touchActiveAt();
    }
    this.moved();
  }

  previousQuestion(): void {
    if (this.questions.length === 0) {
      return;
    }
    const prev = this.index;
    const minIndex = this.mode === PRACTICE_MODE_BATCH ? this.batchStartIndex() : 0;
    this.index = Math.max(this.index - 1, minIndex);
    this.restoreSelectionForCurrent();
    if (this.index !== prev) {
      this.touchActiveAt();
    }
    this.moved();
  }

  goToQuestion(index: number): void {
    if (this.questions.length === 0) {
      return;
    }
    const prev = this.index;
    const minIndex = this.mode === PRACTICE_MODE_BATCH ? this.batchStartIndex() : 0;
    const maxIndex = this.mode === PRACTICE_MODE_BATCH ? this.batchEndIndex() : this.questions.length - 1;
    this.index = coerceIn(index, minIndex, maxIndex);
    this.restoreSelectionForCurrent();
    if (this.index !== prev) {
      this.touchActiveAt();
    }
    this.moved();
  }

  // ---------- 作答 ----------

  toggleAnswer(key: string, multiple: boolean): void {
    let nextAnswer: string[] = [];
    if (multiple) {
      nextAnswer = this.selectedAnswer.includes(key)
        ? this.selectedAnswer.filter((item): boolean => item !== key)
        : this.selectedAnswer.concat([key]);
    } else {
      nextAnswer = [key];
    }
    this.updateCurrentAnswer(nextAnswer);
  }

  updateTextAnswer(text: string): void {
    this.updateCurrentAnswer([text]);
  }

  updateBlankAnswer(index: number, text: string): void {
    const question = this.currentQuestion();
    if (question === null || !hasStructuredAnswers(question)) {
      return;
    }
    const count = question.blankAnswers.length;
    if (index < 0 || index >= count) {
      return;
    }
    const next = padUserAnswers(this.selectedAnswer, count).slice();
    next[index] = text;
    this.updateCurrentAnswer(next);
  }

  private updateCurrentAnswer(answer: string[]): void {
    const question = this.currentQuestion();
    let normalizedAnswer: string[];
    if (question !== null && hasStructuredAnswers(question)) {
      normalizedAnswer = padUserAnswers(answer, question.blankAnswers.length);
    } else {
      normalizedAnswer = [];
      for (const value of answer) {
        if (value.trim().length > 0) {
          normalizedAnswer.push(value.trim());
        }
      }
    }
    const changed = !sameStringArray(this.selectedAnswer, normalizedAnswer);
    this.selectedAnswer = normalizedAnswer;
    const sessionKey = this.currentSessionKey();
    const edit = this.answerEdits.get(sessionKey ?? '');
    if (edit !== undefined && edit.draft !== null) {
      edit.draft = normalizedAnswer.slice();
    } else if (!this.answerResults.has(sessionKey ?? '')) {
      if (question !== null && sessionKey !== null) {
        if (!normalizedAnswer.some((value): boolean => value.trim().length > 0)) {
          this.draftAnswers.delete(sessionKey);
        } else {
          this.draftAnswers.set(sessionKey, normalizedAnswer);
        }
      }
    }
    if (changed) {
      this.touchActiveAt();
    }
    this.checkpoint(true);
  }

  // ---------- 判题/提交 ----------

  private currentWrongSource(): string {
    if (this.sessionScopeType === 'GROUP' || this.sessionScopeType === 'BANK') { return '练习'; }
    if (this.sourceLabel === '错题本') {
      return '错题练习';
    }
    if (this.sourceLabel === '今日复习') {
      return '今日复习';
    }
    if (this.sourceLabel === '收藏夹') {
      return '收藏练习';
    }
    return '练习';
  }

  private applyResultEffects(bank: QuizBank | null, question: Question, result: QuestionCheckResult, now: number,
    book: WrongQuestionEntry[] = this.host.wrongBook()): void {
    if (result.autoScored && result.correct) {
      applyWrongRight(book, bank, question, now);
    } else if (result.autoScored) {
      applyWrongAnswer(book, bank, question, result.userAnswer, this.currentWrongSource(), now);
    }
  }

  isEditingAnswer(): boolean {
    const edit = this.answerEdits.get(this.currentSessionKey() ?? '');
    return edit !== undefined && edit.draft !== null;
  }

  private wrongIndex(bank: QuizBank, question: Question): number {
    return this.host.wrongBook().findIndex((entry: WrongQuestionEntry): boolean =>
      entry.bankId === bank.id && entry.question.id === question.id);
  }

  // 在单题副本上重放判题，既能核对上次结果，也能从首次提交前的状态重算。
  private replayWrong(edit: PracticeAnswerEdit, bank: QuizBank, result: QuestionCheckResult,
    now: number): WrongQuestionEntry | null {
    const book: WrongQuestionEntry[] = edit.before === null ? [] : [edit.before];
    this.applyResultEffects(bank, result.question, result, now, book);
    return book[0] ?? null;
  }

  answerEditError(): string {
    const key = this.currentSessionKey() ?? '';
    const edit = this.answerEdits.get(key);
    const saved = this.answerResults.get(key);
    const bank = this.currentSourceBank();
    const question = this.currentQuestion();
    if (this.mode !== PRACTICE_MODE_INSTANT || this.reciteMode === true || saved === undefined ||
      edit === undefined || bank === null || question === null || saved.sourceBankId !== bank.id ||
      saved.question.id !== question.id || saved.autoScored !== isAutoScoredQuestionType(question.type)) {
      return '旧版练习缺少判题记录，无法修改答案';
    }
    if (!saved.autoScored) { return ''; }
    const previous = new QuestionCheckResult(question, saved.userAnswer, saved.correct, saved.answerText, true);
    const expected = this.replayWrong(edit, bank, previous, edit.submittedAt);
    const actual = this.host.wrongBook()[this.wrongIndex(bank, question)] ?? null;
    if (expected === null ? actual !== null : actual === null ||
      JSON.stringify(wrongEntryToJson(expected)) !== JSON.stringify(wrongEntryToJson(actual))) {
      return '该题的错题记录已更新，无法修改答案';
    }
    return '';
  }

  beginAnswerEdit(): string {
    const error = this.answerEditError();
    if (error.length > 0) { return error; }
    const edit = this.answerEdits.get(this.currentSessionKey() ?? '');
    if (edit !== undefined && edit.draft === null && this.lastResult !== null) {
      edit.draft = this.lastResult.userAnswer.slice();
      this.restoreSelectionForCurrent();
      this.touchActiveAt();
      this.persist('修改答案');
    }
    return '';
  }

  cancelAnswerEdit(): void {
    const edit = this.answerEdits.get(this.currentSessionKey() ?? '');
    if (edit === undefined || edit.draft === null) { return; }
    edit.draft = null;
    this.restoreSelectionForCurrent();
    this.touchActiveAt();
    this.persist('取消修改');
  }

  private scoreInstant(key: string, bank: QuizBank | null, result: QuestionCheckResult, now: number): void {
    if (bank === null) { return; }
    const book = this.host.wrongBook();
    const index = result.autoScored ? this.wrongIndex(bank, result.question) : -1;
    let edit = this.answerEdits.get(key);
    if (edit === undefined) {
      const before = index < 0 ? null : parseWrongEntry(wrongEntryToJson(book[index]));
      edit = new PracticeAnswerEdit(before, now);
      this.answerEdits.set(key, edit);
    }
    if (result.autoScored) {
      const next = this.replayWrong(edit, bank, result, now);
      if (next === null) {
        if (index >= 0) { book.splice(index, 1); }
      } else if (index < 0) {
        book.unshift(next);
      } else {
        book[index] = next;
      }
    }
    edit.submittedAt = now;
    edit.draft = null;
  }

  submitQuestion(): QuestionCheckResult | null {
    if (this.mode === PRACTICE_MODE_BATCH && !this.batchSubmitted) {
      return null;
    }
    const question = this.currentQuestion();
    if (question === null) {
      return null;
    }
    const sessionKey = this.currentSessionKey();
    if (sessionKey === null || (this.answerResults.has(sessionKey) &&
      (!this.isEditingAnswer() || this.answerEditError().length > 0))) {
      return null;
    }
    const now = this.host.now();
    const result = evaluateQuestion(question, this.selectedAnswer);
    const bank = this.bankForIndex(this.index);
    this.lastResult = result;
    this.sessionResults.set(sessionKey, result.correct);
    this.answerResults.set(sessionKey,
      resultToStudyQuestionResult(result, bank !== null ? bank.id : null, bank !== null ? bank.name : null));
    if (this.mode === PRACTICE_MODE_INSTANT) {
      this.scoreInstant(sessionKey, bank, result, now);
      this.draftAnswers.delete(sessionKey);
    } else {
      this.applyResultEffects(bank, question, result, now);
    }
    this.touchActiveAt();
    this.persist('提交答案');
    return result;
  }

  submitBatch(): boolean {
    if (this.mode !== PRACTICE_MODE_BATCH || this.questions.length === 0 || this.batchSubmitted) {
      return false;
    }
    const now = this.host.now();
    for (const index of this.batchIndexes()) {
      if (index < 0 || index >= this.questions.length) {
        continue;
      }
      const question = this.questions[index];
      const sessionKey = this.sessionKeyAt(index);
      if (sessionKey === null) {
        continue;
      }
      const userAnswer = this.draftAnswers.get(sessionKey) !== undefined ? this.draftAnswers.get(sessionKey) as string[] : [];
      const result = evaluateQuestion(question, userAnswer);
      const bank = this.bankForIndex(index);
      this.sessionResults.set(sessionKey, result.correct);
      this.answerResults.set(sessionKey,
        resultToStudyQuestionResult(result, bank !== null ? bank.id : null, bank !== null ? bank.name : null));
      this.applyResultEffects(bank, question, result, now);
    }
    this.batchSubmitted = true;
    this.index = this.batchStartIndex();
    this.restoreSelectionForCurrent();
    this.touchActiveAt();
    this.checkpoint();
    this.persist('批量提交');
    return true;
  }

  isDraftAnswered(index: number): boolean {
    if (index < 0 || index >= this.questions.length) {
      return false;
    }
    const sessionKey = this.sessionKeyAt(index);
    if (sessionKey === null) {
      return false;
    }
    const draft = this.draftAnswers.get(sessionKey);
    return isUserAnswerComplete(this.questions[index],
      draft !== undefined ? draft : []);
  }

  resultCorrectAt(index: number): boolean | null {
    const sessionKey = this.sessionKeyAt(index);
    if (sessionKey === null) {
      return null;
    }
    const result = this.answerResults.get(sessionKey);
    return result !== undefined ? result.correct : null;
  }

  draftAnsweredCount(): number {
    const indexes = this.mode === PRACTICE_MODE_BATCH ? this.batchIndexes() : allIndexes(this.questions.length);
    let count = 0;
    for (const index of indexes) {
      if (this.isDraftAnswered(index)) {
        count += 1;
      }
    }
    return count;
  }

  answeredCount(): number {
    return this.sessionResults.size;
  }

  autoScoredCorrectCount(): number {
    let count = 0;
    for (const result of this.answerResults.values()) {
      if (result.autoScored && result.correct) {
        count += 1;
      }
    }
    return count;
  }

  autoScoredAccuracyPercent(): number {
    let scored = 0;
    let correct = 0;
    for (const result of this.answerResults.values()) {
      if (result.autoScored) {
        scored += 1;
        if (result.correct) {
          correct += 1;
        }
      }
    }
    return scored === 0 ? 0 : Math.floor(correct * 100 / scored);
  }

  unsubmittedQuestionIndexes(): number[] {
    if (this.mode === PRACTICE_MODE_BATCH) {
      return [];
    }
    const out: number[] = [];
    for (let index = 0; index < this.questions.length; index++) {
      const sessionKey = this.sessionKeyAt(index);
      if (sessionKey === null || !this.answerResults.has(sessionKey)) {
        out.push(index);
      }
    }
    return out;
  }

  submitUnansweredAsBlank(): number {
    if (this.mode === PRACTICE_MODE_BATCH || this.questions.length === 0) {
      return 0;
    }
    const unsubmitted = this.unsubmittedQuestionIndexes();
    if (unsubmitted.length === 0) {
      return 0;
    }
    const now = this.host.now();
    for (const index of unsubmitted) {
      const question = this.questions[index];
      const sessionKey = this.sessionKeyAt(index);
      if (sessionKey === null) {
        continue;
      }
      const result = evaluateQuestion(question, []);
      const bank = this.bankForIndex(index);
      this.sessionResults.set(sessionKey, result.correct);
      this.answerResults.set(sessionKey,
        resultToStudyQuestionResult(result, bank !== null ? bank.id : null, bank !== null ? bank.name : null));
      this.scoreInstant(sessionKey, bank, result, now);
      this.draftAnswers.delete(sessionKey);
    }
    this.restoreSelectionForCurrent();
    this.checkpoint();
    this.persist();
    return unsubmitted.length;
  }

  // ---------- 批量分组 ----------

  batchStartIndex(): number {
    if (this.questions.length === 0) {
      return 0;
    }
    return coerceIn(this.batchGroupStartIndex, 0, this.questions.length - 1);
  }

  batchEndIndex(): number {
    if (this.questions.length === 0) {
      return 0;
    }
    return Math.min(this.batchStartIndex() + this.batchGroupSize - 1, this.questions.length - 1);
  }

  batchIndexes(): number[] {
    const out: number[] = [];
    if (this.questions.length === 0) {
      return out;
    }
    for (let i = this.batchStartIndex(); i <= this.batchEndIndex(); i++) {
      out.push(i);
    }
    return out;
  }

  batchGroupNumber(): number {
    if (this.questions.length === 0) {
      return 0;
    }
    return Math.floor(this.batchStartIndex() / this.batchGroupSize) + 1;
  }

  batchGroupCount(): number {
    if (this.questions.length === 0) {
      return 0;
    }
    return Math.ceil(this.questions.length / this.batchGroupSize);
  }

  canStartNextBatchGroup(): boolean {
    return this.mode === PRACTICE_MODE_BATCH && this.batchSubmitted && this.batchEndIndex() < this.questions.length - 1;
  }

  startNextBatchGroup(): boolean {
    if (!this.canStartNextBatchGroup()) {
      return false;
    }
    this.batchGroupStartIndex = this.batchEndIndex() + 1;
    this.index = this.batchGroupStartIndex;
    this.selectedAnswer = [];
    this.lastResult = null;
    this.batchSubmitted = false;
    this.restoreSelectionForCurrent();
    this.touchActiveAt();
    this.checkpoint();
    return true;
  }

  isAllBatchGroupsSubmitted(): boolean {
    if (this.mode !== PRACTICE_MODE_BATCH || !this.batchSubmitted) {
      return false;
    }
    if (this.batchEndIndex() < this.questions.length - 1) {
      return false;
    }
    for (let index = 0; index < this.questions.length; index++) {
      const sessionKey = this.sessionKeyAt(index);
      if (sessionKey !== null && !this.answerResults.has(sessionKey)) {
        return false;
      }
    }
    return true;
  }

  // ---------- 斩题 / 收藏 ----------

  canSlashCurrent(slashEnabled: boolean): boolean {
    if (!slashEnabled || this.currentQuestion() === null) {
      return false;
    }
    return this.currentWrongSource() === '练习';
  }

  slashCurrent(): boolean {
    const question = this.currentQuestion();
    if (question === null) {
      return false;
    }
    const bank = this.bankForIndex(this.index);
    if (bank === null) {
      return false;
    }
    const key = questionKeyOf(question);
    const now = this.host.now();
    const slashed = this.host.slashedQuestions();
    if (!slashed.some((entry): boolean => entry.bankId === bank.id && entry.questionKey === key)) {
      slashed.unshift(new SlashedQuestionEntry(bank.id, key, now));
    }
    const currentIndex = this.index;
    const currentSessionKey = this.sessionKeyAt(currentIndex);
    this.questions.splice(currentIndex, 1);
    this.questionSessionKeys.splice(currentIndex, 1);
    if (currentSessionKey !== null) {
      this.sessionResults.delete(currentSessionKey);
      this.answerResults.delete(currentSessionKey);
      this.answerEdits.delete(currentSessionKey);
      this.draftAnswers.delete(currentSessionKey);
      this.questionBankIds.delete(currentSessionKey);
    }
    this.lastResult = null;
    this.selectedAnswer = [];
    if (this.questions.length === 0) {
      this.index = 0;
      this.batchSubmitted = false;
      this.batchGroupStartIndex = 0;
    } else {
      this.index = Math.min(currentIndex, this.questions.length - 1);
      if (this.mode === PRACTICE_MODE_BATCH) {
        this.batchGroupStartIndex = Math.min(this.batchGroupStartIndex, this.questions.length - 1);
        if (this.index < this.batchStartIndex()) {
          this.index = this.batchStartIndex();
        }
        if (this.index > this.batchEndIndex()) {
          this.index = this.batchEndIndex();
        }
      }
      this.restoreSelectionForCurrent();
      this.touchActiveAt();
      this.checkpoint();
    }
    this.persist();
    return true;
  }

  bankForQuestion(question: Question): QuizBank | null {
    let index = -1;
    for (let i = 0; i < this.questions.length; i++) {
      if (this.questions[i] === question) {
        index = i;
        break;
      }
    }
    if (index < 0) {
      index = this.questions.findIndex((item): boolean => questionEquals(item, question));
    }
    return index >= 0 ? this.bankForIndex(index) : this.activeBank();
  }

  isCurrentFavorited(): boolean {
    const question = this.currentQuestion();
    if (question === null) {
      return false;
    }
    const bank = this.bankForQuestion(question);
    if (bank === null) {
      return false;
    }
    return this.host.favoriteQuestions().some((entry): boolean => entry.bankId === bank.id && entry.question.id === question.id);
  }

  toggleCurrentFavorite(): boolean {
    const question = this.currentQuestion();
    if (question === null) {
      return false;
    }
    const bank = this.bankForQuestion(question);
    if (bank === null) {
      return false;
    }
    const favorites = this.host.favoriteQuestions();
    const index = favorites.findIndex((entry): boolean => entry.bankId === bank.id && entry.question.id === question.id);
    if (index >= 0) {
      favorites.splice(index, 1);
    } else {
      favorites.unshift(new FavoriteQuestionEntry(bank.id, bank.name, question, this.host.now()));
    }
    this.persist();
    return true;
  }

  // ---------- 快速编辑 ----------

  updateCurrentQuestion(updated: Question): boolean {
    const current = this.currentQuestion();
    if (current === null) {
      return false;
    }
    const targetBank = this.bankForQuestion(current);
    if (targetBank === null) {
      return false;
    }
    const questionIndex = targetBank.questions.findIndex((item): boolean => item.id === current.id);
    if (questionIndex < 0) {
      return false;
    }
    updated.id = current.id;
    updated.number = current.number;
    updated.type = current.type;
    updated.category = current.category;
    updated.images = current.images;
    updated.score = current.score;
    const sanitizedUpdated = sanitizeQuestion(updated);
    targetBank.questions[questionIndex] = sanitizedUpdated;
    const currentIndex = coerceIn(this.index, 0, this.questions.length - 1);
    this.questions[currentIndex] = sanitizedUpdated;
    const currentSessionKey = this.sessionKeyAt(currentIndex);
    const mappedBankId = currentSessionKey !== null && this.questionBankIds.get(currentSessionKey) !== undefined
      ? this.questionBankIds.get(currentSessionKey) as string
      : targetBank.id;
    const wrongBook = this.host.wrongBook();
    for (let i = 0; i < wrongBook.length; i++) {
      const entry = wrongBook[i];
      if (entry.bankId === mappedBankId && entry.question.id === current.id) {
        entry.bankName = targetBank.name;
        entry.question = sanitizedUpdated;
      }
    }
    const favorites = this.host.favoriteQuestions();
    for (let i = 0; i < favorites.length; i++) {
      const entry = favorites[i];
      if (entry.bankId === mappedBankId && entry.question.id === current.id) {
        entry.bankName = targetBank.name;
        entry.question = sanitizedUpdated;
      }
    }
    if (currentSessionKey !== null) {
      this.sessionResults.delete(currentSessionKey);
      this.answerResults.delete(currentSessionKey);
      this.answerEdits.delete(currentSessionKey);
      this.draftAnswers.delete(currentSessionKey);
    }
    if (this.lastResult !== null && this.lastResult.question.id === current.id) {
      this.lastResult = null;
    }
    this.selectedAnswer = [];
    this.touchActiveAt();
    this.persist();
    return true;
  }

  // ---------- 会话收尾 ----------

  completeSession(): void {
    this.finishSessionIfNeeded(true);
    this.resetState();
    this.persist('练习结算');
  }

  endSession(): void {
    this.finishSessionIfNeeded(false);
    this.resetState();
    this.persist('练习结算');
  }

  canSaveSequentialProgressOnExit(reciteEnabled: boolean): boolean {
    return this.questions.length > 0 && this.sequentialBankId !== null && this.sequentialStartIndex !== null && !reciteEnabled;
  }

  endSessionSavingSequentialProgress(reciteEnabled: boolean): void {
    this.saveSequentialProgressForExit(reciteEnabled);
    this.finishSessionIfNeeded(false);
    this.resetState();
    this.persist('练习结算');
  }

  private saveSequentialProgressForExit(reciteEnabled: boolean): boolean {
    const bankId = this.sequentialBankId;
    const startIndex = this.sequentialStartIndex;
    if (bankId === null || startIndex === null || reciteEnabled || this.questions.length === 0) {
      return false;
    }
    let targetInCurrentSession: number;
    if (this.mode === PRACTICE_MODE_BATCH) {
      if (this.batchSubmitted) {
        targetInCurrentSession = Math.min(this.batchEndIndex() + 1, this.questions.length);
      } else {
        targetInCurrentSession = this.batchStartIndex();
      }
    } else {
      const currentIndex = coerceIn(this.index, 0, this.questions.length - 1);
      const sessionKey = this.sessionKeyAt(currentIndex);
      const currentSubmitted = sessionKey !== null && this.answerResults.has(sessionKey);
      targetInCurrentSession = currentSubmitted ? Math.min(currentIndex + 1, this.questions.length) : currentIndex;
    }
    let nextProgressIndex: number;
    if (targetInCurrentSession >= this.questions.length) {
      nextProgressIndex = this.sequentialNextIndexAfterComplete !== null
        ? this.sequentialNextIndexAfterComplete
        : startIndex + this.questions.length;
    } else {
      nextProgressIndex = startIndex + targetInCurrentSession;
    }
    this.host.setSequentialProgress(bankId, Math.max(0, nextProgressIndex));
    return true;
  }

  private finishSessionIfNeeded(advanceSequentialProgress: boolean): void {
    if (this.questions.length === 0 || this.answerResults.size === 0) {
      return;
    }
    const now = this.host.now();
    const startedAt = this.startedAt !== null ? this.startedAt : now;
    const orderedResults: StudyQuestionResult[] = [];
    for (let index = 0; index < this.questions.length; index++) {
      const sessionKey = this.sessionKeyAt(index);
      const result = sessionKey !== null ? this.answerResults.get(sessionKey) : undefined;
      if (result !== undefined) {
        orderedResults.push(result);
      }
    }
    if (orderedResults.length === 0) {
      return;
    }
    let correctCount = 0;
    for (const result of orderedResults) {
      if (result.autoScored && result.correct) {
        correctCount += 1;
      }
    }
    const involvedBankIds: string[] = [];
    for (const key of this.questionSessionKeys) {
      const bankId = this.questionBankIds.get(key);
      if (bankId !== undefined && !involvedBankIds.includes(bankId)) {
        involvedBankIds.push(bankId);
      }
    }
    let recordBank: QuizBank | null = null;
    if (this.sessionScopeType !== 'GROUP' && involvedBankIds.length === 1) {
      for (const bank of this.host.banks()) {
        if (bank.id === involvedBankIds[0]) {
          recordBank = bank;
          break;
        }
      }
    }
    const recordSource = this.currentWrongSource();
    const record = new StudyRecord(this.sessionId,
      recordBank !== null ? recordBank.name : (this.sessionScopeName !== null ? this.sessionScopeName : (this.sourceLabel.length > 0 ? this.sourceLabel : '未命名题库')),
      recordSource,
      this.sessionScopeType === 'GROUP' ? this.sourceLabel + ' 分组练习' : (this.sourceLabel.length > 0 ? this.sourceLabel : '练习记录'),
      orderedResults.length, correctCount, now);
    record.bankId = recordBank !== null ? recordBank.id : null;
    record.durationSeconds = Math.max(0, Math.floor((now - startedAt) / 1000));
    record.startedAt = startedAt;
    record.questionResults = orderedResults;
    record.scopeType = this.sessionScopeType;
    record.scopeName = this.sessionScopeName;
    this.host.addRecord(record);
    if (advanceSequentialProgress) {
      this.advanceSequentialProgressAfterComplete();
    }
  }

  private advanceSequentialProgressAfterComplete(): void {
    if (this.sequentialBankId === null || this.sequentialNextIndexAfterComplete === null) {
      return;
    }
    this.host.setSequentialProgress(this.sequentialBankId, Math.max(0, this.sequentialNextIndexAfterComplete));
  }

  resetState(): void {
    this.questions = [];
    this.sourceLabel = '当前题库';
    this.index = 0;
    this.selectedAnswer = [];
    this.lastResult = null;
    this.mode = PRACTICE_MODE_INSTANT;
    this.batchSubmitted = false;
    this.batchGroupSize = 10;
    this.batchGroupStartIndex = 0;
    this.sessionResults.clear();
    this.answerResults.clear();
    this.answerEdits.clear();
    this.draftAnswers.clear();
    this.questionBankIds.clear();
    this.questionSessionKeys = [];
    this.optionShuffleSeed = this.host.now();
    this.startedAt = null;
    this.lastActiveAt = 0;
    this.isCurrent = true;
    this.sessionScopeType = null;
    this.sessionScopeName = null;
    this.sequentialBankId = null;
    this.sequentialStartIndex = null;
    this.sequentialNextIndexAfterComplete = null;
    this.checkpoint();
  }

  private restoreSelectionForCurrent(): void {
    const question = this.currentQuestion();
    if (question === null) {
      this.selectedAnswer = [];
      this.lastResult = null;
      return;
    }
    const sessionKey = this.currentSessionKey();
    if (this.mode === PRACTICE_MODE_BATCH && !this.batchSubmitted) {
      const draft = sessionKey !== null ? this.draftAnswers.get(sessionKey) : undefined;
      this.selectedAnswer = draft !== undefined ? draft : [];
      this.lastResult = null;
      return;
    }
    const edit = this.answerEdits.get(sessionKey ?? '');
    if (edit !== undefined && edit.draft !== null) {
      this.selectedAnswer = edit.draft.slice();
      this.lastResult = null;
      return;
    }
    const result = sessionKey !== null ? this.answerResults.get(sessionKey) : undefined;
    this.selectedAnswer = result !== undefined ? result.userAnswer : (sessionKey !== null ? this.draftAnswers.get(sessionKey) ?? [] : []);
    if (result !== undefined) {
      this.lastResult = new QuestionCheckResult(question, result.userAnswer, result.correct, result.answerText, result.autoScored);
      this.lastResult.userBlankAnswers = result.userBlankAnswers.slice();
    } else {
      this.lastResult = null;
    }
  }
}

function buildSessionKeys(items: PracticeQuestionSource[]): string[] {
  const occurrences = new Map<string, number>();
  const keys: string[] = [];
  for (const item of items) {
    const base = `${item.bankId}#${item.question.id}`;
    const occurrence = occurrences.get(base) !== undefined ? occurrences.get(base) as number : 0;
    occurrences.set(base, occurrence + 1);
    keys.push(occurrence === 0 ? base : `${base}#${occurrence}`);
  }
  return keys;
}

function allIndexes(count: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    out.push(i);
  }
  return out;
}

function questionEquals(a: Question, b: Question): boolean {
  return a.id === b.id && a.type === b.type && a.question === b.question;
}

/** 题池源（不含已斩题），等价 Android activePracticePoolSources（单库作用域版本） */
export function bankPoolSources(bank: QuizBank, isSlashed: (bankId: string, question: Question) => boolean): PracticeQuestionSource[] {
  const out: PracticeQuestionSource[] = [];
  for (const question of bank.questions) {
    if (!isSlashed(bank.id, question)) {
      out.push(new PracticeQuestionSource(bank.id, bank.name, normalizeBankGroupName(bank.groupName), question));
    }
  }
  return out;
}

export { DEFAULT_BANK_GROUP_NAME };

function snapshotRecord(value: Object | undefined): Record<string, Object> {
  if (value === null || value === undefined || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Invalid practice snapshot');
  }
  return value as Record<string, Object>;
}

function snapshotStrings(value: Object | undefined): string[] {
  if (!Array.isArray(value)) { throw new Error('Invalid practice answers'); }
  const result: string[] = [];
  for (let i = 0; i < value.length; i++) {
    if (typeof value[i] !== 'string') { throw new Error('Invalid practice answer'); }
    result.push(value[i] as string);
  }
  return result;
}

function snapshotNumber(raw: Record<string, Object>, key: string): number {
  const value = raw[key];
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) { throw new Error('Invalid practice number'); }
  return value;
}

function sameStringArray(a: string[], b: string[]): boolean {
  if (a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) {
      return false;
    }
  }
  return true;
}

function snapshotOptionalString(value: Object | undefined): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}
