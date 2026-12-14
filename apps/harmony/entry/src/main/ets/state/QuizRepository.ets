import {
  ContinuationPayload, jsonRecord, jsonArray, mapImagePaths, mergeContinuationBanks,
  retainLocalPractices, newPracticeId
} from './ContinuationCodec';
import { ContinuationFiles, ReceivedContinuation } from './ContinuationFiles';
import type { HandbookQuestion } from '../importer/HandbookIndex';
import {
  HandbookArchive, HandbookImportPreview, previewHandbookImport, mergeHandbookAttempts
} from '../importer/HandbookImport';
import { promptAction } from '@kit.ArkUI';
import { common } from '@kit.AbilityKit';
import { util } from '@kit.ArkTS';
import { AiUsageStore } from '../ai/AiUsageStore';
import { fileIo } from '@kit.CoreFileKit';
import { FileStore } from './FileStore';
import { PendingNoteEntry, readPendingNotes } from './PendingNotes';
import { CloudSync } from './CloudSync';
import { AppSettings } from './AppSettings';
import {
  QuizBank, Question, QuestionType, Option, WrongQuestionEntry, SlashedQuestionEntry,
  FavoriteQuestionEntry, StudyRecord, WrongStatus, DEFAULT_BANK_GROUP_NAME, normalizeBankGroupName,
  uniqueBankNameAmong, bankToJson, parseBank, parseWebQuestionBank, wrongEntryToJson, parseWrongEntry, slashedEntryToJson,
  parseSlashedEntry, favoriteEntryToJson, parseFavoriteEntry, studyRecordToJson,
  parseStudyRecord
} from '../domain/Models';
import {
  BACKUP_KIND_FULL, BACKUP_KIND_SELECTED, importBackupText
} from './BackupCodec';
import { BackupBuildRequest, buildBackupZipBytes, openBackupZip } from './BackupFiles';
import {
  PracticeSessionCore, PracticeHost, PracticeQuestionSource, bankPoolSources,
  PRACTICE_MODE_INSTANT, ALL_QUESTION_TYPES
} from './PracticeSessionCore';
import { bankGroups, groupNameError, movedBanks, updatedGroupProgress } from './BankGroups';
import { ExamSessionCore } from './ExamSessionCore';
import { repairJudgeRecord, repairJudgeSnapshot, repairJudgeWrongEntry } from './JudgeResultRepair';
import {
  questionKeyOf, filterWrongEntriesByScope, wrongBookScopeLabel, isWrongEntryDueForSmartReview,
  sortTodaySmartReviewEntries, applyManualMastered, WRONG_BOOK_SCOPE_ALL_BANKS,
  WRONG_BOOK_SCOPE_BANK, WRONG_BOOK_SCOPE_GROUP
} from './WrongBookOps';
import { createProfileBook, loadProfileBook } from '../ai/AiProfileStore';
import {
  KEY_WRONG_BOOK_SMART_REVIEW_ENABLED, KEY_WRONG_BOOK_SCOPE_MODE,
  KEY_WRONG_BOOK_SCOPE_GROUP_NAME, KEY_WRONG_BOOK_SCOPE_BANK_ID,
  KEY_AI_REFACTOR_ENABLED, KEY_AI_REVIEW_ENABLED, KEY_AI_ANALYSIS_ENABLED,
  KEY_AI_SINGLE_QUESTION_ANALYSIS_ENABLED, KEY_AI_ONLY_ANOMALY, KEY_AI_REQUIRE_CONFIRM,
  KEY_AI_MAX_QUESTIONS, KEY_AI_TIMEOUT_SECONDS, KEY_AI_REFACTOR_MAX_CHARS
} from './AppSettings';

export class WrongBookSmartReviewSummary {
  total: number;
  notMastered: number;
  masteredReview: number;
  constructor(total: number, notMastered: number, masteredReview: number) {
    this.total = total;
    this.notMastered = notMastered;
    this.masteredReview = masteredReview;
  }
}

const STATE_DIR = 'misaka';
const STATE_FILE = `${STATE_DIR}/state.json`;

// Array.isArray 在 ArkTS 中收窄为 any[]，统一经此转为 Object[] 再逐项判型
function toJsonArray(value: Object | undefined): Object[] {
  if (value === undefined || value === null || !Array.isArray(value)) {
    return [];
  }
  const arr: Object[] = [];
  for (let i = 0; i < value.length; i++) {
    arr.push(value[i] as Object);
  }
  return arr;
}

function isJsonObject(value: Object | undefined): boolean {
  return value !== undefined && value !== null && typeof value === 'object' && !Array.isArray(value);
}

function writeBytesToFile(path: string, data: Uint8Array): void {
  const file: fileIo.File = fileIo.openSync(path, fileIo.OpenMode.READ_WRITE | fileIo.OpenMode.CREATE | fileIo.OpenMode.TRUNC);
  try {
    // Uint8Array 可能是底层 buffer 的子视图，直接写 data.buffer 会落盘整段底层数据；
    // 未对齐时用 slice() 复制出恰好等于视图内容的独立 buffer
    const bytes: ArrayBuffer = data.byteOffset === 0 && data.byteLength === data.buffer.byteLength
      ? data.buffer as ArrayBuffer
      : data.slice().buffer as ArrayBuffer;
    fileIo.writeSync(file.fd, bytes);
  } finally {
    fileIo.closeSync(file);
  }
}

/**
 * 全局状态仓 — 移植自 Android QuizRepository（M1 骨架：加载/持久化/题库 CRUD）。
 * 练习考试会话、错题逻辑、收藏交互等随 M4/M5 移植补充。
 * Android 端用 SharedPreferences 存大 JSON；鸿蒙端为规避 preferences 单值容量限制，
 * 状态整体存 filesDir/misaka/state.json（字段结构与 Android 各 key 的 JSON 完全一致）。
 */
export class QuizRepository {
  cloud: CloudSync = new CloudSync();
  private static instance: QuizRepository | null = null;

  private context: common.UIAbilityContext | null = null;
  private practiceSaveTimer: number = -1;
  private saveFailed: boolean = false;
  private persistenceRevision: number = 0;
  banks: QuizBank[] = [];
  activeBankId: string = '';
  // 空值表示跟随当前题库。练习页也可以单独选库，不改变考试或错题本的当前库。
  practiceScopeType: string = 'BANK';
  practiceScopeValue: string = '';
  openPracticeTab: boolean = false;
  wrongBook: WrongQuestionEntry[] = [];
  slashedQuestions: SlashedQuestionEntry[] = [];
  favoriteQuestions: FavoriteQuestionEntry[] = [];
  pendingNotes: PendingNoteEntry[] = [];
  onNotesReloaded: () => void = (): void => {};
  studyRecords: StudyRecord[] = [];
  private handbookImportedKeys: Record<string, string[]> = {};
  practiceSequentialProgress: Record<string, number> = {};
  savedPractices: Record<string, Object>[] = [];
  completedPracticeIds: string[] = [];
  beforeContinuation: () => void = (): void => {};
  continuationBusy: boolean = false;
  aiProfiles = createProfileBook('');
  settings: AppSettings = new AppSettings();
  practice: PracticeSessionCore = new PracticeSessionCore(new PracticeHost());
  exam: ExamSessionCore = new ExamSessionCore(new PracticeHost());

  static getInstance(): QuizRepository {
    if (QuizRepository.instance === null) {
      QuizRepository.instance = new QuizRepository();
    }
    return QuizRepository.instance;
  }

  filesDir(): string {
    return this.context !== null ? this.context.filesDir : '';
  }

  init(context: common.UIAbilityContext): void {
    this.context = context;
    AiUsageStore.init(context.filesDir);
    const state = FileStore.readJson(context.filesDir, STATE_FILE);
    let repaired = false;
    if (state !== null) {
      this.loadFromState(state);
    }
    this.settings = AppSettings.load();
    const host = this.buildHost();
    this.practice = new PracticeSessionCore(host);
    if (state !== null && isJsonObject(state['practiceSession'])) {
      const snapshot = state['practiceSession'] as Record<string, Object>;
      if (this.practice.restoreSnapshot(snapshot) && repairJudgeSnapshot(snapshot)) {
        this.practice.restoreSnapshot(snapshot);
        repaired = true;
      }
    }
    if (state !== null) {
      this.savedPractices = toJsonArray(state['savedPractices']).filter((v: Object): boolean => isJsonObject(v))
        .map((v: Object): Record<string, Object> => v as Record<string, Object>);
      this.completedPracticeIds = toJsonArray(state['completedPracticeIds']).filter((v: Object): boolean => typeof v === 'string')
        .map((v: Object): string => v as string);
      for (const snapshot of this.savedPractices) {
        if (repairJudgeSnapshot(snapshot)) { repaired = true; }
      }
      for (const record of this.studyRecords) {
        if (repairJudgeRecord(record)) { repaired = true; }
      }
      this.wrongBook = this.wrongBook.filter((entry: WrongQuestionEntry): boolean => {
        const count = entry.wrongCount;
        const remove = repairJudgeWrongEntry(entry);
        if (entry.wrongCount !== count) { repaired = true; }
        return !remove;
      });
    }
    this.exam = new ExamSessionCore(host);
    this.exam.examOptionShufflePrefEnabled = this.settings.examOptionShuffleEnabled;
    this.cloud.saveLocal = (): boolean => this.persist();
    this.cloud.saveState = (data: Record<string, Object>, apply: boolean): boolean => {
      if (apply) { this.validateCloud(data); }
      if (!FileStore.writeTextAtomic(context.filesDir, STATE_FILE, JSON.stringify(data))) { return false; }
      if (apply) {
        this.persistenceRevision++;
        this.loadFromState(data);
        this.onNotesReloaded();
        this.savedPractices = data['savedPractices'] as Record<string, Object>[];
        this.completedPracticeIds = data['completedPracticeIds'] as string[];
        const current = jsonRecord(data['practiceSession']);
        if (this.practice.questions.length && current['sessionId']) {
          this.practice.sessionId = current['sessionId'] as string;
        } else if (this.practice.questions.length) {
          this.practice.resetState();
        }
      }
      return true;
    };
    this.cloud.init(context.filesDir, state);
    if (repaired) { this.persist(); }
  }

  private validateCloud(state: Record<string, Object>): void {
    const banks = jsonArray(state['banks']).map((row: Object): QuizBank => parseBank(row));
    if (banks.some((bank: QuizBank): boolean => !bank.id || !bank.name || bank.questions.some((q: Question): boolean => !q.id))) {
      throw new Error('云端题库格式错误');
    }
    const host = new PracticeHost();
    host.banks = (): QuizBank[] => banks;
    const active = jsonRecord(state['practiceSession']);
    const snapshots = jsonArray(state['savedPractices']).slice();
    if (active['sessionId']) { snapshots.push(active); }
    for (const raw of snapshots) {
      if (!new PracticeSessionCore(host).restoreSnapshot(jsonRecord(raw))) { throw new Error('练习缺少题库或作答'); }
    }
    if (jsonArray(state['wrongBook']).some((v: Object): boolean => parseWrongEntry(v) === null) ||
      jsonArray(state['favoriteQuestions']).some((v: Object): boolean => parseFavoriteEntry(v) === null) ||
      jsonArray(state['studyRecords']).some((v: Object): boolean => parseStudyRecord(v) === null)) {
      throw new Error('学习记录不完整');
    }
  }

  /** preferences 就绪后重读设置（EntryAbility 回调） */
  loadSettings(): void {
    this.settings = AppSettings.load();
    this.aiProfiles = loadProfileBook(this.filesDir(), this.settings);
    this.exam.examOptionShufflePrefEnabled = this.settings.examOptionShuffleEnabled;
  }

  /** 会话核心的仓库侧钩子：题库/错题本/收藏/记录/顺序进度/持久化 */
  private buildHost(): PracticeHost {
    const repo = this;
    const host = new PracticeHost();
    host.banks = (): QuizBank[] => repo.banks;
    host.activeBankId = (): string => repo.activeBankId;
    host.wrongBook = (): WrongQuestionEntry[] => repo.wrongBook;
    host.slashedQuestions = (): SlashedQuestionEntry[] => repo.slashedQuestions;
    host.favoriteQuestions = (): FavoriteQuestionEntry[] => repo.favoriteQuestions;
    host.isSlashed = (bankId: string, question: Question): boolean => repo.isQuestionSlashed(bankId, question);
    host.addRecord = (record: StudyRecord): void => {
      if (repo.completedPracticeIds.includes(record.id)) { return; }
      repo.completedPracticeIds.push(record.id);
      repo.studyRecords.unshift(record);
    };
    host.sequentialProgress = (key: string): number | null => {
      const value = repo.practiceSequentialProgress[key];
      return value !== undefined ? value : null;
    };
    host.setSequentialProgress = (key: string, value: number): void => {
      repo.practiceSequentialProgress[key] = value;
    };
    host.now = (): number => Date.now();
    host.checkpoint = (draft: boolean = false): void => {
      if (repo.cloud.enabled() && draft) { repo.cloud.checkpoint(true); }
      else { repo.schedulePracticeSave(); }
    };
    host.moved = (): void => {
      if (repo.cloud.enabled()) { repo.cloud.checkpoint(false); }
      else { repo.schedulePracticeSave(); }
    };
    host.persist = (): void => {
      repo.persist();
    };
    return host;
  }

  // ---------- 练习/考试入口（M4） ----------

  isQuestionSlashed(bankId: string, question: Question): boolean {
    const key = questionKeyOf(question);
    return this.slashedQuestions.some((entry): boolean => entry.bankId === bankId && entry.questionKey === key);
  }

  restoreSlashed(bankId: string, question: Question): boolean {
    const key = questionKeyOf(question);
    const before = this.slashedQuestions.length;
    this.slashedQuestions = this.slashedQuestions.filter((entry): boolean => !(entry.bankId === bankId && entry.questionKey === key));
    if (this.slashedQuestions.length !== before) {
      this.persist();
      return true;
    }
    return false;
  }

  practiceBanks(): QuizBank[] {
    if (this.practiceScopeType === 'GROUP') {
      return this.banks.filter((bank: QuizBank): boolean => bank.groupName === this.practiceScopeValue);
    }
    const bank = this.banks.find((item: QuizBank): boolean => item.id === this.practiceScopeValue) ?? this.activeBank();
    return bank === null ? [] : [bank];
  }

  practiceLabel(): string {
    return this.practiceScopeType === 'GROUP' ? this.practiceScopeValue : (this.practiceBanks()[0]?.name ?? '无题库');
  }

  setPracticeScope(kind: string, nameOrId: string): boolean {
    if (!this.banks.some((b: QuizBank): boolean => kind === 'GROUP' ? b.groupName === nameOrId : b.id === nameOrId)) {
      return false;
    }
    const oldKind = this.practiceScopeType;
    const oldValue = this.practiceScopeValue;
    this.practiceScopeType = kind;
    this.practiceScopeValue = nameOrId;
    if (this.persist()) { return true; }
    this.practiceScopeType = oldKind;
    this.practiceScopeValue = oldValue;
    return false;
  }

  private followActiveBank(): void {
    this.practiceScopeType = 'BANK';
    this.practiceScopeValue = '';
  }

  private validatePracticeScope(): void {
    if (!this.banks.some((b: QuizBank): boolean => this.practiceScopeType === 'GROUP'
      ? b.groupName === this.practiceScopeValue : b.id === this.practiceScopeValue)) {
      this.followActiveBank();
    }
  }

  poolSources(): PracticeQuestionSource[] {
    const pool: PracticeQuestionSource[] = [];
    const excluded = new Set<string>();
    for (const entry of this.slashedQuestions) { excluded.add(entry.bankId + '#' + entry.questionKey); }
    for (const bank of this.practiceBanks()) {
      for (const item of bankPoolSources(bank, (id: string, q: Question): boolean =>
        excluded.size > 0 && excluded.has(id + '#' + questionKeyOf(q)))) {
        pool.push(item);
      }
    }
    return pool;
  }

  sequentialProgressKey(): string {
    return this.practiceScopeType === 'GROUP' ? 'GROUP:' + this.practiceScopeValue :
      'BANK:' + (this.practiceBanks()[0]?.id ?? '');
  }

  sequentialProgressValue(): number {
    const value = this.practiceSequentialProgress[this.sequentialProgressKey()];
    return value !== undefined ? value : 0;
  }

  resetSequentialProgress(): void {
    this.practiceSequentialProgress[this.sequentialProgressKey()] = 0;
    this.persist();
  }

  // ---------- 错题本 / 收藏夹 / 学习记录（M5） ----------

  wrongBookEntriesForScope(): WrongQuestionEntry[] {
    const active = this.activeBank();
    return filterWrongEntriesByScope(this.wrongBook, this.banks, active !== null ? active.id : null,
      this.settings.wrongBookScopeMode, this.settings.wrongBookScopeGroupName, this.settings.wrongBookScopeBankId);
  }

  currentWrongBookScopeLabel(): string {
    const active = this.activeBank();
    return wrongBookScopeLabel(this.banks, active !== null ? active.name : null,
      this.settings.wrongBookScopeMode, this.settings.wrongBookScopeGroupName, this.settings.wrongBookScopeBankId);
  }

  setWrongBookScopeMode(mode: string, groupName: string): void {
    const s = this.settings;
    s.wrongBookScopeMode = mode;
    if (mode === WRONG_BOOK_SCOPE_GROUP) {
      s.wrongBookScopeGroupName = groupName;
    } else if (mode === WRONG_BOOK_SCOPE_BANK) {
      s.wrongBookScopeBankId = groupName;
    }
    s.putString(KEY_WRONG_BOOK_SCOPE_MODE, mode);
    s.putString(KEY_WRONG_BOOK_SCOPE_GROUP_NAME, s.wrongBookScopeGroupName);
    s.putString(KEY_WRONG_BOOK_SCOPE_BANK_ID, s.wrongBookScopeBankId);
  }

  setWrongBookSmartReviewEnabled(enabled: boolean): void {
    this.settings.wrongBookSmartReviewEnabled = enabled;
    this.settings.putBool(KEY_WRONG_BOOK_SMART_REVIEW_ENABLED, enabled);
  }

  // ---------- AI 设置（M8，对齐 Android setAi*/clearAiConfig/isAiConfigured） ----------

  isAiConfigured(): boolean {
    const c = this.aiProfiles.connection;
    return c.baseUrl.length > 0 && c.key.length > 0 && c.model.length > 0;
  }

  setAiFeatureEnabled(feature: 'refactor' | 'review' | 'analysis' | 'single' | 'onlyAnomaly' | 'requireConfirm',
    enabled: boolean): void {
    const s = this.settings;
    if (feature === 'refactor') {
      s.aiRefactorEnabled = enabled;
      s.putBool(KEY_AI_REFACTOR_ENABLED, enabled);
    } else if (feature === 'review') {
      s.aiReviewEnabled = enabled;
      s.putBool(KEY_AI_REVIEW_ENABLED, enabled);
    } else if (feature === 'analysis') {
      s.aiAnalysisEnabled = enabled;
      s.putBool(KEY_AI_ANALYSIS_ENABLED, enabled);
    } else if (feature === 'single') {
      s.aiSingleQuestionAnalysisEnabled = enabled;
      s.putBool(KEY_AI_SINGLE_QUESTION_ANALYSIS_ENABLED, enabled);
    } else if (feature === 'onlyAnomaly') {
      s.aiOnlyAnomaly = enabled;
      s.putBool(KEY_AI_ONLY_ANOMALY, enabled);
    } else {
      s.aiRequireConfirm = enabled;
      s.putBool(KEY_AI_REQUIRE_CONFIRM, enabled);
    }
  }

  setAiProcessingLimits(maxQuestions: number, timeoutSeconds: number, refactorMaxChars: number): void {
    const s = this.settings;
    s.aiMaxQuestions = Math.min(Math.max(maxQuestions, 5), 100);
    s.aiTimeoutSeconds = Math.min(Math.max(timeoutSeconds, 15), 180);
    s.aiRefactorMaxChars = Math.min(Math.max(refactorMaxChars, 5000), 80000);
    s.putNumber(KEY_AI_MAX_QUESTIONS, s.aiMaxQuestions);
    s.putNumber(KEY_AI_TIMEOUT_SECONDS, s.aiTimeoutSeconds);
    s.putNumber(KEY_AI_REFACTOR_MAX_CHARS, s.aiRefactorMaxChars);
  }

  removeAiProfile(id: string, all: boolean): void {
    this.aiProfiles.remove(id, all);
    if (this.aiProfiles.data.profiles.length > 0) { return; }
    const s = this.settings;
    s.aiRefactorEnabled = false;
    s.aiReviewEnabled = false;
    s.aiAnalysisEnabled = false;
    s.aiSingleQuestionAnalysisEnabled = false;
    s.putBool(KEY_AI_REFACTOR_ENABLED, false);
    s.putBool(KEY_AI_REVIEW_ENABLED, false);
    s.putBool(KEY_AI_ANALYSIS_ENABLED, false);
    s.putBool(KEY_AI_SINGLE_QUESTION_ANALYSIS_ENABLED, false);
  }

  /** 待复习（未掌握 + 未斩题） */
  reviewDueWrongEntries(): WrongQuestionEntry[] {
    return this.wrongBookEntriesForScope()
      .filter((entry): boolean => entry.status !== WrongStatus.MASTERED)
      .filter((entry): boolean => !this.isQuestionSlashed(entry.bankId, entry.question));
  }

  todaySmartReviewEntries(): WrongQuestionEntry[] {
    if (!this.settings.wrongBookSmartReviewEnabled) {
      return [];
    }
    const now = Date.now();
    const due = this.wrongBookEntriesForScope()
      .filter((entry): boolean => !this.isQuestionSlashed(entry.bankId, entry.question))
      .filter((entry): boolean => isWrongEntryDueForSmartReview(entry, now));
    return sortTodaySmartReviewEntries(due);
  }

  todaySmartReviewSummary(): WrongBookSmartReviewSummary {
    const entries = this.todaySmartReviewEntries();
    let notMastered = 0;
    for (const entry of entries) {
      if (entry.status !== WrongStatus.MASTERED) {
        notMastered += 1;
      }
    }
    return new WrongBookSmartReviewSummary(entries.length, notMastered, entries.length - notMastered);
  }

  removeWrongQuestion(bankId: string, questionId: string): boolean {
    const before = this.wrongBook.length;
    this.wrongBook = this.wrongBook.filter((entry): boolean => !(entry.bankId === bankId && entry.question.id === questionId));
    if (this.wrongBook.length !== before) {
      this.persist();
      return true;
    }
    return false;
  }

  markWrongQuestionMastered(bankId: string, questionId: string, mastered: boolean): boolean {
    const changed = applyManualMastered(this.wrongBook, bankId, questionId, mastered, Date.now());
    if (changed) {
      this.persist();
    }
    return changed;
  }

  clearWrongBookForScope(): void {
    const selected = new Set<WrongQuestionEntry>(this.wrongBookEntriesForScope());
    if (selected.size === 0) { return; }
    const remaining = this.wrongBook.filter((entry: WrongQuestionEntry): boolean => !selected.has(entry));
    if (this.persist(remaining)) { this.wrongBook = remaining; }
  }

  wrongBookPracticeEntries(entries: WrongQuestionEntry[], includeMastered: boolean): WrongQuestionEntry[] {
    return entries.filter((entry): boolean => (includeMastered || entry.status !== WrongStatus.MASTERED) &&
      !this.isQuestionSlashed(entry.bankId, entry.question));
  }

  /** 错题练习（默认刷当前筛选）；sourceLabel 决定记录来源（错题本/今日复习） */
  startWrongBookPractice(entries: WrongQuestionEntry[], includeMastered: boolean, sourceLabel: string,
    randomize: boolean = false, reciteMode: boolean | null = null): boolean {
    const selected = this.wrongBookPracticeEntries(entries, includeMastered);
    return this.startSourceEntryPractice(selected.map((entry): PracticeQuestionSource =>
      new PracticeQuestionSource(entry.bankId, entry.bankName, this.groupNameOfBank(entry.bankId), entry.question)
    ), sourceLabel, randomize, reciteMode);
  }

  startTodayWrongBookReview(): boolean {
    return this.startWrongBookPractice(this.todaySmartReviewEntries(), true, '今日复习');
  }

  /** 打开单道错题。 */
  openWrongQuestion(entry: WrongQuestionEntry, reciteMode: boolean | null = null): boolean {
    const bank = this.banks.find((item): boolean => item.id === entry.bankId);
    if (bank === undefined) {
      return false;
    }
    const question = bank.questions.find((item): boolean => item.id === entry.question.id);
    if (question === undefined) {
      return false;
    }
    return this.startSourceEntryPractice(
      [new PracticeQuestionSource(bank.id, bank.name, bank.groupName, question)], '错题本', false, reciteMode);
  }

  removeFavoriteQuestion(bankId: string, questionId: string): boolean {
    const before = this.favoriteQuestions.length;
    this.favoriteQuestions = this.favoriteQuestions.filter((entry): boolean =>
      !(entry.bankId === bankId && entry.question.id === questionId));
    if (this.favoriteQuestions.length !== before) {
      this.persist();
      return true;
    }
    return false;
  }

  startFavoritePractice(entries: FavoriteQuestionEntry[], randomize: boolean = false,
    reciteMode: boolean | null = null): boolean {
    return this.startSourceEntryPractice(entries.map((entry): PracticeQuestionSource =>
      new PracticeQuestionSource(entry.bankId, entry.bankName, this.groupNameOfBank(entry.bankId), entry.question)
    ), '收藏夹', randomize, reciteMode);
  }

  findStudyRecord(recordId: string): StudyRecord | null {
    if (recordId.length === 0) {
      return null;
    }
    const found = this.studyRecords.find((record): boolean => record.id === recordId);
    return found !== undefined ? found : null;
  }

  deleteStudyRecord(recordId: string): boolean {
    const before = this.studyRecords.length;
    this.studyRecords = this.studyRecords.filter((record): boolean => record.id !== recordId);
    if (this.studyRecords.length !== before) {
      this.persist();
      return true;
    }
    return false;
  }

  private groupNameOfBank(bankId: string): string {
    const bank = this.banks.find((item): boolean => item.id === bankId);
    return bank !== undefined ? bank.groupName : DEFAULT_BANK_GROUP_NAME;
  }

  /** 收藏/错题会话启动公共路径：全部题型、即时判题、记录来源由 sourceLabel 决定 */
  private startSourceEntryPractice(items: PracticeQuestionSource[], sourceLabel: string,
    randomize: boolean, reciteMode: boolean | null): boolean {
    const seen = new Set<string>();
    const distinct: PracticeQuestionSource[] = [];
    for (const item of items) {
      const key = `${item.bankId}#${item.question.id}`;
      if (!seen.has(key)) {
        seen.add(key);
        distinct.push(item);
      }
    }
    if (distinct.length === 0) {
      return false;
    }
    return this.practice.start(distinct, ALL_QUESTION_TYPES.slice(), randomize, PRACTICE_MODE_INSTANT,
      this.settings.resolvePreferredBatchGroupSize(), null, sourceLabel, reciteMode);
  }

  importWebBankJson(rawText: string, fallbackName: string): QuizBank | null {
    try {
      const parsed: Object | null = JSON.parse(rawText) as Object;
      const bank = parseWebQuestionBank(parsed);
      if (bank === null) {
        return null;
      }
      bank.id = util.generateRandomUUID(true);
      if (bank.name.trim().length === 0) {
        bank.name = fallbackName;
      }
      return this.importBank(bank.name, DEFAULT_BANK_GROUP_NAME, bank.questions);
    } catch (_err) {
      return null;
    }
  }

  hasPendingNote(bankId: string, questionId: string): boolean {
    return this.pendingNotes.some((n: PendingNoteEntry): boolean => n.bankId === bankId && n.questionId === questionId);
  }

  setPendingNote(bankId: string, questionId: string, add: boolean): boolean {
    if (this.hasPendingNote(bankId, questionId) === add) { return true; }
    const previous = this.pendingNotes;
    if (add) {
      const bank = this.banks.find((b: QuizBank): boolean => b.id === bankId);
      if (!bank?.questions.some((q: Question): boolean => q.id === questionId)) {
        promptAction.showToast({ message: '找不到原题，无法加入笔记本' });
        return false;
      }
      const last = previous.length ? previous[previous.length - 1].addedAt : 0;
      this.pendingNotes = previous.concat([new PendingNoteEntry(bankId, questionId, Math.max(Date.now(), last + 1))]);
    } else {
      this.pendingNotes = previous.filter((n: PendingNoteEntry): boolean => n.bankId !== bankId || n.questionId !== questionId);
    }
    if (this.persist()) { return true; }
    this.pendingNotes = previous;
    return false;
  }

  private loadFromState(state: Record<string, Object>): void {
    // init 可能在 ability 重建（进程未死、单例仍在）时二次触发，先复位再装载，避免往已有数组 push 导致数据翻倍
    this.banks = [];
    this.activeBankId = '';
    this.wrongBook = [];
    this.slashedQuestions = [];
    this.favoriteQuestions = [];
    this.studyRecords = [];
    this.handbookImportedKeys = {};
    this.practiceSequentialProgress = {};
    this.savedPractices = [];
    this.completedPracticeIds = [];
    for (const raw of toJsonArray(state['banks'])) {
      if (isJsonObject(raw)) {
        this.banks.push(parseBank(raw));
      }
    }
    this.pendingNotes = readPendingNotes(toJsonArray(state['pendingNotes']), this.banks);
    this.activeBankId = typeof state['activeBankId'] === 'string' ? state['activeBankId'] as string : '';
    this.practiceScopeType = state['practiceScopeType'] === 'GROUP' ? 'GROUP' : 'BANK';
    this.practiceScopeValue = typeof state['practiceScopeValue'] === 'string' ? state['practiceScopeValue'] as string : '';
    this.validatePracticeScope();
    for (const raw of toJsonArray(state['wrongBook'])) {
      if (isJsonObject(raw)) {
        const entry = parseWrongEntry(raw);
        if (entry !== null) {
          this.wrongBook.push(entry);
        }
      }
    }
    for (const raw of toJsonArray(state['slashedQuestions'])) {
      if (isJsonObject(raw)) {
        this.slashedQuestions.push(parseSlashedEntry(raw));
      }
    }
    for (const raw of toJsonArray(state['favoriteQuestions'])) {
      if (isJsonObject(raw)) {
        const entry = parseFavoriteEntry(raw);
        if (entry !== null) {
          this.favoriteQuestions.push(entry);
        }
      }
    }
    for (const raw of toJsonArray(state['studyRecords'])) {
      if (isJsonObject(raw)) {
        const record = parseStudyRecord(raw);
        if (record !== null) {
          this.studyRecords.push(record);
        }
      }
    }
    const receipts = state['handbookImportedKeys'];
    if (isJsonObject(receipts)) {
      const byBank = receipts as Record<string, Object>;
      for (const bank of this.banks) {
        const keys = toJsonArray(byBank[bank.id]).filter((item: Object): boolean => typeof item === 'string');
        if (keys.length > 0) {
          this.handbookImportedKeys[bank.id] = keys as string[];
        }
      }
    }
    const rawProgress = state['practiceSequentialProgress'];
    if (isJsonObject(rawProgress)) {
      const pm = rawProgress as Record<string, Object>;
      for (const key of Object.keys(pm)) {
        const value = pm[key];
        if (typeof value === 'number' && value >= 0) {
          this.practiceSequentialProgress[key] = value;
        }
      }
    }
    if (this.activeBankId.length === 0 && this.banks.length > 0) {
      this.activeBankId = this.banks[0].id;
    }
  }

  private schedulePracticeSave(): void {
    // ponytail: 复用原子状态文件，最多每 250ms 写一次；大题库若出现卡顿再拆分会话存储。
    if (this.practiceSaveTimer >= 0) { return; }
    this.practiceSaveTimer = setTimeout((): void => { this.persist(); }, 250);
  }

  persist(nextWrongBook: WrongQuestionEntry[] = this.wrongBook, nextRecords: StudyRecord[] = this.studyRecords,
    nextHandbookKeys: Record<string, string[]> = this.handbookImportedKeys): boolean {
    this.persistenceRevision += 1;
    if (this.practiceSaveTimer >= 0) {
      clearTimeout(this.practiceSaveTimer);
      this.practiceSaveTimer = -1;
    }
    const context = this.context;
    if (context === null) {
      return false;
    }
    const banks: Object[] = [];
    for (const bank of this.banks) {
      banks.push(bankToJson(bank));
    }
    const wrongBook: Object[] = [];
    for (const entry of nextWrongBook) {
      wrongBook.push(wrongEntryToJson(entry));
    }
    const slashed: Object[] = [];
    for (const entry of this.slashedQuestions) {
      slashed.push(slashedEntryToJson(entry));
    }
    const favorites: Object[] = [];
    for (const entry of this.favoriteQuestions) {
      favorites.push(favoriteEntryToJson(entry));
    }
    const records: Object[] = [];
    for (const record of nextRecords) {
      records.push(studyRecordToJson(record));
    }
    const progress: Record<string, Object> = {};
    for (const key of Object.keys(this.practiceSequentialProgress)) {
      const value = this.practiceSequentialProgress[key];
      if (key.length > 0 && value >= 0) {
        progress[key] = value;
      }
    }
    const state: Record<string, Object> = {
      'banks': banks,
      'activeBankId': this.activeBankId,
      'practiceScopeType': this.practiceScopeType,
      'practiceScopeValue': this.practiceScopeValue,
      'wrongBook': wrongBook,
      'slashedQuestions': slashed,
      'favoriteQuestions': favorites,
      'pendingNotes': this.pendingNotes,
      'studyRecords': records,
      'handbookImportedKeys': nextHandbookKeys,
      'practiceSequentialProgress': progress,
      'practiceSession': this.practice.snapshot(),
      'savedPractices': this.savedPractices, 'completedPracticeIds': this.completedPracticeIds
    };
    const saved = this.cloud.capture(state);
    if (!saved && !this.saveFailed) {
      promptAction.showToast({ message: '保存失败，请检查存储空间，暂时不要关闭应用。' });
    }
    this.saveFailed = !saved;
    return saved;
  }

  previewHandbookRecords(bankId: string, archive: HandbookArchive,
    index: Record<string, HandbookQuestion>): HandbookImportPreview {
    const bank = this.banks.find((item: QuizBank): boolean => item.id === bankId);
    if (bank === undefined) { throw new Error('目标题库已不存在。'); }
    return previewHandbookImport(archive, index, bank, this.handbookImportedKeys[bankId] ?? []);
  }

  importHandbookRecords(bankId: string, archive: HandbookArchive,
    index: Record<string, HandbookQuestion>): HandbookImportPreview {
    const preview = this.previewHandbookRecords(bankId, archive, index);
    if (preview.added.length === 0) { return preview; }
    const bank = this.banks.find((item: QuizBank): boolean => item.id === bankId) as QuizBank;
    const merged = mergeHandbookAttempts(preview, bank, this.wrongBook, (): string => util.generateRandomUUID(true));
    const records = merged.records.concat(this.studyRecords)
      .sort((a: StudyRecord, b: StudyRecord): number => b.timestamp - a.timestamp);
    const keys: Record<string, string[]> = {};
    for (const id of Object.keys(this.handbookImportedKeys)) {
      keys[id] = this.handbookImportedKeys[id];
    }
    keys[bankId] = (keys[bankId] ?? []).concat(merged.importedKeys);
    if (!this.persist(merged.wrongBook, records, keys)) {
      throw new Error('保存做题记录失败，已保留原数据。');
    }
    this.wrongBook = merged.wrongBook;
    this.studyRecords = records;
    this.handbookImportedKeys = keys;
    return preview;
  }

  /** 将影响判题展示的偏好固定到当前练习，不修改本机默认设置。 */
  preparePracticeView(): boolean {
    const previous = this.practice.snapshot();
    if (this.practice.transferred) {
      this.practice.sessionId = newPracticeId();
      this.practice.revision = newPracticeId();
      this.practice.transferred = false;
    }
    if (this.practice.reciteMode === null) { this.practice.reciteMode = this.settings.practiceReciteModeEnabled; }
    if (this.practice.shuffleEnabled === null) { this.practice.shuffleEnabled = this.settings.practiceOptionShuffleEnabled; }
    if (this.persist()) { return true; }
    this.practice.restoreSnapshot(previous);
    return false;
  }

  switchSavedPractice(index: number): boolean {
    if (this.continuationBusy || index < 0 || index >= this.savedPractices.length) { return false; }
    const previous = this.practice.snapshot();
    const saved = this.savedPractices.slice();
    const target = this.savedPractices[index];
    if (!this.practice.restoreSnapshot(target)) { return false; }
    this.savedPractices = saved.filter((_v: Record<string, Object>, i: number): boolean => i !== index);
    if (Object.keys(previous).length > 0) { this.savedPractices.push(previous); }
    if (this.persist()) { return true; }
    this.savedPractices = saved;
    if (Object.keys(previous).length > 0) { this.practice.restoreSnapshot(previous); } else { this.practice.resetState(); }
    return false;
  }

  continuationPayload(): ContinuationPayload {
    if (this.practice.questions.length === 0 || this.practice.transferred) { throw new Error('请先打开要接续的练习'); }
    this.beforeContinuation();
    if (!this.persist()) { throw new Error('练习保存失败，暂时无法接续'); }
    const payload = new ContinuationPayload();
    payload.snapshot = this.practice.snapshot();
    const refs = jsonRecord(payload.snapshot['banks']);
    const ids = new Set<string>();
    for (const key of Object.keys(refs)) { ids.add(refs[key] as string); }
    payload.banks = this.banks.filter((bank: QuizBank): boolean => ids.has(bank.id))
      .map((bank: QuizBank): Record<string, Object> => bankToJson(bank));
    // 只带当前练习涉及题目的错题状态，不发送无关历史。
    const keys = new Set<string>();
    const questions = jsonArray(payload.snapshot['questions']);
    const sessionKeys = jsonArray(payload.snapshot['keys']);
    for (let i = 0; i < questions.length; i++) {
      const bankId = refs[sessionKeys[i] as string] as string;
      keys.add(`${bankId}|${questionKeyOf(this.practice.questions[i])}`);
    }
    payload.wrongBook = this.wrongBook.filter((entry: WrongQuestionEntry): boolean => keys.has(`${entry.bankId}|${questionKeyOf(entry.question)}`))
      .map((entry: WrongQuestionEntry): Record<string, Object> => wrongEntryToJson(entry));
    return payload;
  }

  async acceptContinuation(received: ReceivedContinuation, files: ContinuationFiles, isCurrent: () => boolean): Promise<void> {
    const id = received.payload.snapshot['sessionId'] as string;
    if (this.completedPracticeIds.includes(id) || this.studyRecords.some((r: StudyRecord): boolean => r.id === id)) {
      throw new Error('这场练习已在本机完成，不能重复接收');
    }
    const originalBanks = this.banks;
    const persistenceRevision = this.persistenceRevision;
    const local = await files.portableBanks(originalBanks.map((b: QuizBank): Record<string, Object> => bankToJson(b)),
      received.payload, received.paths);
    if (!isCurrent()) { throw new Error('接续已取消'); }
    if (this.persistenceRevision !== persistenceRevision) { throw new Error('本机数据已改变，请重新接收'); }
    const merged = mergeContinuationBanks(local, received.payload);
    const toLocal = (path: string): string => received.paths.get(path) ?? path;
    const banks = merged.banks.map((bank: Record<string, Object>): QuizBank => parseBank(mapImagePaths(bank, toLocal)));
    const snapshot = mapImagePaths(merged.snapshot, toLocal) as Record<string, Object>;
    snapshot['transferred'] = false;
    repairJudgeSnapshot(snapshot);
    const probeHost = new PracticeHost();
    probeHost.banks = (): QuizBank[] => banks;
    if (!new PracticeSessionCore(probeHost).restoreSnapshot(snapshot)) { throw new Error('练习存档不完整，原进度已保留'); }
    const previous = this.practice.snapshot();
    const previousSaved = this.savedPractices;
    const previousWrong = this.wrongBook;
    const wrong = previousWrong.map((e: WrongQuestionEntry): WrongQuestionEntry => parseWrongEntry(wrongEntryToJson(e)) as WrongQuestionEntry);
    for (const raw of merged.wrongBook) {
      const incoming = parseWrongEntry(mapImagePaths(raw, toLocal) as Record<string, Object>);
      if (incoming === null) { throw new Error('接续错题记录损坏'); }
      if (repairJudgeWrongEntry(incoming)) { continue; }
      const existing = wrong.find((e: WrongQuestionEntry): boolean => e.bankId === incoming.bankId && questionKeyOf(e.question) === questionKeyOf(incoming.question));
      if (existing === undefined) { wrong.push(incoming); }
      else {
        // ponytail: 不做历史同步。累计次数取最大值；任一端仍未掌握时保留复习需求。
        existing.wrongCount = Math.max(existing.wrongCount, incoming.wrongCount);
        existing.rightCount = Math.max(existing.rightCount, incoming.rightCount);
        if (incoming.status !== WrongStatus.MASTERED) {
          existing.status = incoming.status === WrongStatus.NOT_MASTERED ? WrongStatus.NOT_MASTERED :
            (existing.status === WrongStatus.NOT_MASTERED ? WrongStatus.NOT_MASTERED : WrongStatus.REVIEWING);
          existing.streakCorrectCount = Math.min(existing.streakCorrectCount, incoming.streakCorrectCount);
          existing.reviewRightCount = Math.min(existing.reviewRightCount, incoming.reviewRightCount);
          existing.reviewLevel = Math.min(existing.reviewLevel, incoming.reviewLevel);
          existing.nextReviewAt = Math.min(existing.nextReviewAt ?? 0, incoming.nextReviewAt ?? 0);
        }
      }
    }
    this.banks = banks;
    this.wrongBook = wrong;
    this.savedPractices = retainLocalPractices(previousSaved.concat([previous]), snapshot);
    this.practice.restoreSnapshot(snapshot);
    if (this.persist()) { return; }
    this.banks = originalBanks;
    this.wrongBook = previousWrong;
    this.savedPractices = previousSaved;
    if (Object.keys(previous).length > 0) { this.practice.restoreSnapshot(previous); } else { this.practice.resetState(); }
    throw new Error('接续保存失败，原数据已保留');
  }

  markPracticeTransferred(id: string, revision: string): boolean {
    if (this.practice.sessionId !== id || this.practice.revision !== revision) { return false; }
    const previous = this.practice.snapshot();
    const saved = this.savedPractices;
    const transferred = this.practice.snapshot();
    transferred['transferred'] = true;
    this.savedPractices = saved.filter((item: Record<string, Object>): boolean =>
      item['sessionId'] !== id || item['revision'] !== revision).concat([transferred]);
    // 不结算已接走的练习。源端可从暂存列表另开分支继续。
    this.practice.resetState();
    if (this.persist()) { return true; }
    this.savedPractices = saved;
    this.practice.restoreSnapshot(previous);
    return false;
  }

  // ---------- 备份导入/导出（M6，协议对齐 Android backup.json v3 + web_backup） ----------

  private looksLikeZipBytes(view: Uint8Array): boolean {
    return view.length >= 4 && view[0] === 0x50 && view[1] === 0x4B && view[2] === 0x03 && view[3] === 0x04;
  }

  async exportFullBackupZip(): Promise<ArrayBuffer | null> {
    return this.exportBackupZip(null, true, true, true);
  }

  async exportBanksBackupZip(bankIds: Set<string>): Promise<ArrayBuffer | null> {
    return this.exportBackupZip(bankIds, false, false, false);
  }

  private async exportBackupZip(bankIds: Set<string> | null,
    includeWrongBook: boolean, includeFavorites: boolean, includeRecords: boolean): Promise<ArrayBuffer | null> {
    if (this.context === null) {
      return null;
    }
    const req = new BackupBuildRequest();
    req.kind = bankIds === null ? BACKUP_KIND_FULL : BACKUP_KIND_SELECTED;
    req.banks = bankIds === null ? this.banks
      : this.banks.filter((bank: QuizBank): boolean => bankIds.has(bank.id));
    req.activeBankId = this.activeBankId;
    if (bankIds === null) {
      req.progress = this.practiceSequentialProgress;
      req.pendingNotes = this.pendingNotes;
    }
    req.wrongBook = this.wrongBook;
    req.favorites = this.favoriteQuestions;
    req.records = this.studyRecords;
    req.includeWrongBook = includeWrongBook;
    req.includeFavorites = includeFavorites;
    req.includeStudyRecords = includeRecords;
    return buildBackupZipBytes(this.context, req);
  }

  /** ZIP（PK 魔数/后缀）或 JSON 文本 → 返回用户可读结果消息 */
  async importBackupBytes(fileName: string, bytes: ArrayBuffer): Promise<string> {
    if (bytes.byteLength === 0) {
      return '导入失败：文件内容为空。';
    }
    const view = new Uint8Array(bytes);
    if (fileName.toLowerCase().endsWith('.zip') || this.looksLikeZipBytes(view)) {
      if (this.context === null) {
        return '导入失败：内部状态未初始化。';
      }
      const content = await openBackupZip(this.context, bytes);
      if (content === null) {
        return '导入失败：ZIP 备份无法读取。';
      }
      return this.applyBackupImport(content.jsonText, content.assets);
    }
    return this.applyBackupImport(util.TextDecoder.create('utf-8').decodeWithStream(view), new Map<string, Uint8Array>());
  }

  private applyBackupImport(jsonText: string, zipAssets: Map<string, Uint8Array>): string {
    const context = this.context;
    if (context === null) {
      return '导入失败：内部状态未初始化。';
    }
    // 图片资产统一落到独立会话目录，避免与旧引用冲突（对齐 Android question_assets/backup_<ts>）
    const assetDir = `${context.filesDir}/question_assets/backup_${Date.now()}`;
    try {
      fileIo.mkdirSync(assetDir, true);
    } catch (_err) {
      return '导入失败：无法创建资产目录。';
    }
    const writeAsset = (fileName: string, data: Uint8Array): string | null => {
      const safeName = (fileName.split('/').pop() ?? fileName).replace(/[^A-Za-z0-9_.-]/g, '_');
      if (safeName.length === 0 || safeName === '.' || safeName === '..') {
        return null;
      }
      try {
        writeBytesToFile(`${assetDir}/${safeName}`, data);
        return `${assetDir}/${safeName}`;
      } catch (_err) {
        return null;
      }
    };
    const outcome = importBackupText(jsonText, this.banks, zipAssets, writeAsset,
      (): string => util.generateRandomUUID(true), Date.now());
    if (!outcome.ok) {
      return outcome.message;
    }
    this.banks = this.banks.concat(outcome.banks);
    for (const key of Object.keys(outcome.progress)) {
      this.practiceSequentialProgress[key] = outcome.progress[key];
    }
    this.wrongBook = outcome.wrongBook.concat(this.wrongBook);
    this.favoriteQuestions = outcome.favorites.concat(this.favoriteQuestions);
    this.pendingNotes = readPendingNotes(this.pendingNotes.concat(outcome.pendingNotes), this.banks);
    this.studyRecords = outcome.records.concat(this.studyRecords);
    if (outcome.activeBankId.length > 0) {
      this.activeBankId = outcome.activeBankId;
    } else if (this.activeBankId.length === 0 && outcome.banks.length > 0) {
      this.activeBankId = outcome.banks[0].id;
    }
    this.followActiveBank();
    this.practice.resetState();
    this.exam.reset();
    this.persist();
    return outcome.message;
  }

  /** 清除本地全部数据（设置项保留，对齐 Android clearAllLocalData） */
  clearAllLocalData(): void {
    this.cloud.clearLocal();
    this.pendingNotes = [];
    this.banks = [];
    this.wrongBook = [];
    this.slashedQuestions = [];
    this.favoriteQuestions = [];
    this.studyRecords = [];
    this.handbookImportedKeys = {};
    this.practiceSequentialProgress = {};
    this.savedPractices = [];
    this.completedPracticeIds = [];
    this.activeBankId = '';
    this.followActiveBank();
    this.practice.resetState();
    this.exam.reset();
    if (!this.persist()) { throw new Error('本机清除失败，请重试'); }
  }

  // ---------- 题库 CRUD ----------

  importBank(name: string, groupName: string, questions: Question[]): QuizBank {
    const cleanName = this.uniqueBankNameInGroup(name, groupName);
    const bank = new QuizBank(util.generateRandomUUID(true), cleanName, normalizeBankGroupName(groupName));
    bank.questions = questions;
    this.banks.push(bank);
    this.activeBankId = bank.id;
    this.followActiveBank();
    this.persist();
    return bank;
  }

  // 关联清理对齐 Android deleteBank：错题/斩题/收藏/随库记录 + 两级顺序进度键 + 会话复位
  deleteBank(bankId: string): void {
    const index = this.banks.findIndex((bank: QuizBank): boolean => bank.id === bankId);
    if (index < 0) {
      return;
    }
    this.banks.splice(index, 1);
    this.pendingNotes = this.pendingNotes.filter((n: PendingNoteEntry): boolean => n.bankId !== bankId);
    this.wrongBook = this.wrongBook.filter((entry: WrongQuestionEntry): boolean => entry.bankId !== bankId);
    this.slashedQuestions = this.slashedQuestions.filter((entry: SlashedQuestionEntry): boolean => entry.bankId !== bankId);
    this.favoriteQuestions = this.favoriteQuestions.filter((entry: FavoriteQuestionEntry): boolean => entry.bankId !== bankId);
    this.studyRecords = this.studyRecords.filter((record: StudyRecord): boolean => record.bankId !== bankId);
    const keys: Record<string, string[]> = {};
    for (const id of Object.keys(this.handbookImportedKeys)) {
      if (id !== bankId) { keys[id] = this.handbookImportedKeys[id]; }
    }
    this.handbookImportedKeys = keys;
    // ArkTS 禁 delete 操作符，重建 Record 回收两级进度键（裸 id + BANK: 前缀，与 Android 一致）
    const progress: Record<string, number> = {};
    for (const key of Object.keys(this.practiceSequentialProgress)) {
      if (key !== bankId && key !== `BANK:${bankId}`) {
        progress[key] = this.practiceSequentialProgress[key];
      }
    }
    this.practiceSequentialProgress = updatedGroupProgress(progress, bankGroups(this.banks), '', '');
    this.validatePracticeScope();
    this.validateWrongScope('', '');
    if (this.activeBankId === bankId) {
      this.activeBankId = this.banks.length > 0 ? this.banks[0].id : '';
    }
    this.savedPractices = this.savedPractices.filter((saved: Record<string, Object>): boolean => {
      const refs = saved['banks'] as Record<string, Object>;
      return refs !== undefined && !Object.keys(refs).some((key: string): boolean => refs[key] === bankId);
    });
    this.practice.resetState();
    this.exam.reset();
    this.persist();
  }

  private validateWrongScope(renamed: string, target: string): void {
    const s = this.settings;
    if (s.wrongBookScopeMode === WRONG_BOOK_SCOPE_GROUP) {
      if (renamed.length > 0 && s.wrongBookScopeGroupName === renamed) {
        this.setWrongBookScopeMode(WRONG_BOOK_SCOPE_GROUP, target);
      } else if (!this.banks.some((b: QuizBank): boolean => b.groupName === s.wrongBookScopeGroupName)) {
        this.setWrongBookScopeMode(WRONG_BOOK_SCOPE_ALL_BANKS, '');
      }
    } else if (s.wrongBookScopeMode === WRONG_BOOK_SCOPE_BANK &&
      !this.banks.some((b: QuizBank): boolean => b.id === s.wrongBookScopeBankId)) {
      this.setWrongBookScopeMode(WRONG_BOOK_SCOPE_ALL_BANKS, '');
    }
  }

  moveBanks(ids: string[], raw: string, renamed: string = ''): boolean {
    const target = raw.trim();
    if (target.length === 0 || ids.length === 0) { return false; }
    if (renamed.length > 0 && (renamed === DEFAULT_BANK_GROUP_NAME || groupNameError(this.banks, target) !== '' ||
      this.banks.some((b: QuizBank): boolean => (b.groupName === renamed) !== ids.includes(b.id)))) { return false; }
    const previous = this.banks;
    const previousKind = this.practiceScopeType;
    const previousValue = this.practiceScopeValue;
    const previousProgress = this.practiceSequentialProgress;
    const oldKey = this.practice.sequentialKey();
    const savedKeys = this.savedPractices.map((saved: Record<string, Object>): string =>
      typeof saved['sequentialBankId'] === 'string' ? saved['sequentialBankId'] as string : '');
    this.banks = movedBanks(previous, ids, target);
    const groups = bankGroups(this.banks);
    const remap = (key: string): string => {
      if (!key.startsWith('GROUP:')) { return key; }
      if (renamed.length > 0 && key === 'GROUP:' + renamed) { return 'GROUP:' + target; }
      return groups.some((group): boolean => key === 'GROUP:' + group.name) ? key : '';
    };
    if (oldKey !== null) { this.practice.setSequentialKey(remap(oldKey) || null); }
    for (let i = 0; i < savedKeys.length; i++) {
      if (savedKeys[i].length > 0) { this.savedPractices[i]['sequentialBankId'] = remap(savedKeys[i]); }
    }
    this.practiceSequentialProgress = updatedGroupProgress(previousProgress, groups, renamed, target);
    if (previousKind === 'GROUP' && renamed.length > 0 && previousValue === renamed) {
      this.practiceScopeValue = target;
    }
    this.validatePracticeScope();
    for (let i = 0; i < previous.length; i++) {
      if (this.banks[i].name !== previous[i].name) { this.syncBankName(previous[i].id, this.banks[i].name); }
    }
    if (this.persist()) {
      this.validateWrongScope(renamed, target);
      return true;
    }
    for (let i = 0; i < previous.length; i++) {
      if (this.banks[i].name !== previous[i].name) { this.syncBankName(previous[i].id, previous[i].name); }
    }
    this.banks = previous;
    this.practiceScopeType = previousKind;
    this.practiceScopeValue = previousValue;
    this.practiceSequentialProgress = previousProgress;
    this.practice.setSequentialKey(oldKey);
    for (let i = 0; i < savedKeys.length; i++) {
      if (savedKeys[i].length > 0) { this.savedPractices[i]['sequentialBankId'] = savedKeys[i]; }
    }
    return false;
  }

  renameBank(bankId: string, newName: string): boolean {
    const bank = this.banks.find((b: QuizBank): boolean => b.id === bankId);
    if (bank === undefined) {
      return false;
    }
    const cleanName = uniqueBankNameAmong(this.banks, newName, bank.groupName, bankId, '未命名题库');
    const oldName = bank.name;
    bank.name = cleanName;
    this.syncBankName(bankId, cleanName);
    if (this.persist()) { return true; }
    bank.name = oldName;
    this.syncBankName(bankId, oldName);
    return false;
  }

  private syncBankName(bankId: string, cleanName: string): void {
    // 错题/收藏/记录内嵌的库名快照同步（对齐 Android updateBankInfo）
    for (const entry of this.wrongBook) {
      if (entry.bankId === bankId) {
        entry.bankName = cleanName;
      }
    }
    for (const entry of this.favoriteQuestions) {
      if (entry.bankId === bankId) {
        entry.bankName = cleanName;
      }
    }
    for (const record of this.studyRecords) {
      if (record.bankId === bankId) {
        record.bankName = cleanName;
      }
      for (const result of record.questionResults) {
        if (result.sourceBankId === bankId) {
          result.sourceBankName = cleanName;
        }
      }
    }
  }

  setActiveBank(bankId: string): void {
    this.activeBankId = bankId;
    this.followActiveBank();
    this.persist();
  }

  activeBank(): QuizBank | null {
    const found = this.banks.find((bank: QuizBank): boolean => bank.id === this.activeBankId);
    return found !== undefined ? found : (this.banks.length > 0 ? this.banks[0] : null);
  }

  totalQuestionCount(): number {
    let total = 0;
    for (const bank of this.banks) {
      total += bank.questions.length;
    }
    return total;
  }

  // 组内重名时追加 " 2/3/..."（实现在 Models.uniqueBankNameAmong，Node 可测）
  private uniqueBankNameInGroup(rawName: string, groupName: string): string {
    return uniqueBankNameAmong(this.banks, rawName, groupName, null, '导入题库');
  }

  // 供 M1 设备自检：生成两道示例题并入库
  createDemoBank(): void {
    const q1 = new Question(util.generateRandomUUID(true), QuestionType.SINGLE, 'HarmonyOS 的应用开发语言是？');
    q1.options = [new Option('A', 'ArkTS'), new Option('B', 'Java')];
    q1.answer = ['A'];
    q1.analysis = 'ArkTS 是 HarmonyOS 主推的应用开发语言。';
    const q2 = new Question(util.generateRandomUUID(true), QuestionType.JUDGE, 'Misaka Quiz 已在鸿蒙端跑通领域层持久化。');
    q2.options = [new Option('A', '正确'), new Option('B', '错误')];
    q2.answer = ['A'];
    this.importBank('M1 自检题库', DEFAULT_BANK_GROUP_NAME, [q1, q2]);
  }
}
