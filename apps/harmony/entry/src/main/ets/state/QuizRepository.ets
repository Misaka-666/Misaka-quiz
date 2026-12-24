import { diagnostics, revisionTag, LogOperation } from './Diagnostics';
import { jsonRecord, jsonArray, newPracticeId } from './PracticeData';
import {
  MAX_SAVED_PRACTICES, hasSubmittedAnswer, snapshotLastActiveAt, snapshotSessionId,
  snapshotUsesBank, snapshotBanksExist, computeSavedRetention, shallowCopyRecord
} from './PracticeRetention';
import type { HandbookQuestion } from '../importer/HandbookIndex';
import {
  HandbookArchive, HandbookImportPreview, previewHandbookImport, mergeHandbookAttempts
} from '../importer/HandbookImport';
import { promptAction } from '@kit.ArkUI';
import { common } from '@kit.AbilityKit';
import { util } from '@kit.ArkTS';
import { AiUsageStore } from '../ai/AiUsageStore';
import { fileIo } from '@kit.CoreFileKit';
import { FileStore, StoreResult } from './FileStore';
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
  private switchingPractice: boolean = false;
  private practicePageActive: boolean = false;
  deferredPracticeSession: Record<string, Object> = {};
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
    this.pendingChange = 0;
    AiUsageStore.init(context.filesDir);
    const read = diagnostics.begin('读取存档');
    const status = new StoreResult();
    const state = FileStore.readJson(context.filesDir, STATE_FILE, status);
    diagnostics.end(read, status.result);
    let repaired = false;
    if (state !== null) {
      this.loadFromState(state);
    }
    this.settings = AppSettings.load();
    const host = this.buildHost();
    this.practice = new PracticeSessionCore(host);
    if (state !== null && isJsonObject(state['practiceSession'])) {
      const snapshot = state['practiceSession'] as Record<string, Object>;
      const restored = this.practice.restoreSnapshot(snapshot);
      if (restored && repairJudgeSnapshot(snapshot)) {
        this.practice.restoreSnapshot(snapshot);
        repaired = true;
      }
      if (Object.keys(snapshot).length > 0) {
        this.logPractice(this.practice.isEditingAnswer() ? '恢复草稿' : '恢复练习', restored ? '完成' : '失败');
      }
    }
    this.deferredPracticeSession = {};
    let overflowEvicts: Record<string, Object>[] = [];
    if (state !== null) {
      if (isJsonObject(state['deferredPracticeSession'])) {
        const deferred = state['deferredPracticeSession'] as Record<string, Object>;
        if (snapshotSessionId(deferred).length > 0) {
          if (repairJudgeSnapshot(deferred)) { repaired = true; }
          this.deferredPracticeSession = deferred;
        }
      }
      const rawSaved = toJsonArray(state['savedPractices']).filter((v: Object): boolean => isJsonObject(v))
        .map((v: Object): Record<string, Object> => v as Record<string, Object>);
      this.completedPracticeIds = toJsonArray(state['completedPracticeIds']).filter((v: Object): boolean => typeof v === 'string')
        .map((v: Object): string => v as string);
      for (const snapshot of rawSaved) {
        if (repairJudgeSnapshot(snapshot)) { repaired = true; }
      }
      const activeId = this.practice.questions.length > 0 ? this.practice.sessionId : '';
      const retention = computeSavedRetention(rawSaved, activeId, this.completedPracticeIds, MAX_SAVED_PRACTICES, this.validBankIds());
      this.savedPractices = retention.saved;
      overflowEvicts = retention.evicted.concat(retention.unqualified);
      if (retention.evicted.length) { diagnostics.record('超限淘汰', '完成', retention.evicted.length); }
      if (retention.unqualified.length) { diagnostics.record('不符合暂存条件', '完成', retention.unqualified.length); }
      if (!state['cloud'] && rawSaved.length > MAX_SAVED_PRACTICES) {
        repaired = true;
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
    this.observeAllPracticeTimes();
    this.exam = new ExamSessionCore(host);
    this.exam.examOptionShufflePrefEnabled = this.settings.examOptionShuffleEnabled;
    this.cloud.saveLocal = (): boolean => this.persist();
    this.cloud.protectActive = (): boolean => this.practicePageActive;
    this.cloud.saveState = (data: Record<string, Object>, apply: boolean): boolean => {
      const local = this.localWrite !== null;
      const op = this.localWrite ?? diagnostics.begin('同步落盘');
      const write = new StoreResult();
      let saved = false;
      try {
        write.result = '存档校验失败';
        if (apply) { this.validateCloud(data); }
        write.result = '序列化失败';
        const text = JSON.stringify(data);
        write.result = '写入失败';
        saved = FileStore.writeTextAtomic(context.filesDir, STATE_FILE, text, write);
      } finally {
        const rev = jsonRecord(data['practiceSession'])['revision'];
        diagnostics.end(op, saved ? '完成' : write.result, local ? this.pendingChange : 0,
          local && this.pendingChange ? this.changeNumber : 0, typeof rev === 'string' ? revisionTag(rev) : 0);
        if (local) { this.localWrite = null; }
      }
      if (!saved) { return false; }
      if (apply) {
        this.loadFromState(data);
        this.onNotesReloaded();
        this.savedPractices = data['savedPractices'] as Record<string, Object>[];
        this.completedPracticeIds = data['completedPracticeIds'] as string[];
        this.deferredPracticeSession = isJsonObject(data['deferredPracticeSession']) &&
          snapshotSessionId(data['deferredPracticeSession'] as Record<string, Object>).length > 0
          ? data['deferredPracticeSession'] as Record<string, Object> : {};
        const current = jsonRecord(data['practiceSession']);
        diagnostics.record(this.practicePageActive ? '保护答题现场' : '应用云端进度', '完成', 0, 0, null,
          revisionTag(String(current['revision'] ?? '')));
        if (this.practicePageActive) {
          // 正在答题页查看时不强制替换题目和作答；仅当同步为同一现场分叉出相同修订的 parked 副本时对齐编号。
          if (this.practice.questions.length > 0 && snapshotSessionId(current).length > 0 &&
            this.practice.revision === String(current['revision'] ?? '')) {
            this.practice.sessionId = snapshotSessionId(current);
          }
        } else {
          this.practice.beginTransaction();
          try {
            if (snapshotSessionId(current).length > 0) {
              this.practice.restoreSnapshot(current);
            } else if (this.practice.questions.length > 0) {
              this.practice.resetState();
            }
          } finally {
            this.practice.endTransaction();
          }
        }
        this.observeAllPracticeTimes();
      }
      return true;
    };
    this.cloud.init(context.filesDir, state);
    if (this.cloud.enabled() && overflowEvicts.length > 0) {
      this.cloud.stageEvictCandidates(overflowEvicts);
    }
    // 冷启动时不在答题页：若上次异常退出留下了未修改的 parked 现场与待切换账号当前练习，直接恢复账号当前练习。
    if (snapshotSessionId(this.deferredPracticeSession).length > 0 &&
      this.practice.questions.length > 0 && this.cloud.isParked(this.practice.sessionId, this.practice.revision)) {
      this.practice.beginTransaction();
      try {
        if (!this.practice.restoreSnapshot(this.deferredPracticeSession)) {
          this.practice.resetState();
        }
      } finally {
        this.practice.endTransaction();
      }
      this.deferredPracticeSession = {};
      this.observeAllPracticeTimes();
      repaired = true;
    }
    if (repaired) { this.persist(); }
  }

  private validBankIds(): Set<string> {
    const ids = new Set<string>();
    for (const bank of this.banks) {
      ids.add(bank.id);
    }
    return ids;
  }

  private observeAllPracticeTimes(): void {
    if (this.practice.questions.length > 0) {
      this.practice.observeActiveAt(this.practice.lastActiveAt);
    }
    if (snapshotSessionId(this.deferredPracticeSession).length > 0) {
      this.practice.observeActiveAt(snapshotLastActiveAt(this.deferredPracticeSession));
    }
    for (const saved of this.savedPractices) {
      this.practice.observeActiveAt(snapshotLastActiveAt(saved));
    }
  }

  setPracticePageActive(active: boolean): void {
    this.practicePageActive = active;
  }

  leavePracticePage(): boolean {
    this.practicePageActive = false;
    if (this.practice.questions.length > 0 && this.cloud.isParked(this.practice.sessionId, this.practice.revision)) {
      this.practice.beginTransaction();
      try {
        if (snapshotSessionId(this.deferredPracticeSession).length > 0 &&
          this.practice.restoreSnapshot(this.deferredPracticeSession)) {
          this.logPractice('应用暂缓进度');
          this.deferredPracticeSession = {};
        } else {
          this.deferredPracticeSession = {};
          this.practice.resetState();
        }
      } finally {
        this.practice.endTransaction();
      }
      this.observeAllPracticeTimes();
    }
    return this.persist();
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
    if (isJsonObject(state['deferredPracticeSession'])) {
      const deferred = state['deferredPracticeSession'] as Record<string, Object>;
      if (deferred['sessionId']) { snapshots.push(deferred); }
    }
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
      if (draft) { repo.logPractice('保存草稿', '已排队', true); }
      if (repo.cloud.enabled() && draft) { repo.cloud.checkpoint(true); }
      else { repo.schedulePracticeSave(); }
    };
    host.moved = (): void => {
      if (repo.cloud.enabled()) { repo.cloud.checkpoint(false); }
      else { repo.schedulePracticeSave(); }
    };
    host.persist = (event: string = ''): void => {
      if (event === '交卷') {
        const exam = diagnostics.begin('交卷', repo.exam.questions.length);
        const ok = repo.persist();
        diagnostics.end(exam, ok ? '完成' : '写入失败');
        return;
      }
      if (event) { repo.logPractice(event, '已排队', true); }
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
    return this.runPracticeTransaction((): boolean =>
      this.practice.start(distinct, ALL_QUESTION_TYPES.slice(), randomize, PRACTICE_MODE_INSTANT,
        this.settings.resolvePreferredBatchGroupSize(), null, sourceLabel, reciteMode)
    );
  }

  /** 普通随机/自定义练习统一启动事务：自动保留有效旧练习并原子落盘，失败回滚。 */
  startPractice(
    items: PracticeQuestionSource[],
    allowedTypes: string[],
    randomize: boolean,
    practiceMode: string,
    batchGroupSize: number,
    sessionScopeType: string | null,
    sessionScopeName: string | null,
    reciteMode: boolean | null = null
  ): boolean {
    return this.runPracticeTransaction((): boolean =>
      this.practice.start(items, allowedTypes, randomize, practiceMode, batchGroupSize,
        sessionScopeType, sessionScopeName, reciteMode)
    );
  }

  /** 顺序刷题统一启动事务：合并中间检查点，自动保留有效旧练习，失败回滚。 */
  startSequentialPractice(
    items: PracticeQuestionSource[],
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
    return this.runPracticeTransaction((): boolean =>
      this.practice.startSequential(items, allowedTypes, questionCount, startMode, customStartNumber,
        progressKey, progressValue, practiceMode, batchGroupSize, scopeLabel, scopeType)
    );
  }

  private cancelPendingSaveTimer(): void {
    if (this.practiceSaveTimer >= 0) {
      clearTimeout(this.practiceSaveTimer);
      this.practiceSaveTimer = -1;
    }
  }

  private restorePracticeTransaction(
    previousSnapshot: Record<string, Object>,
    previousSaved: Record<string, Object>[],
    previousDeferred: Record<string, Object>
  ): void {
    this.cancelPendingSaveTimer();
    this.practice.beginTransaction();
    try {
      this.savedPractices = previousSaved;
      this.deferredPracticeSession = previousDeferred;
      if (Object.keys(previousSnapshot).length > 0) {
        this.practice.restoreSnapshot(previousSnapshot);
      } else {
        this.practice.resetState();
      }
    } finally {
      this.practice.endTransaction();
    }
  }

  private runPracticeTransaction(starter: () => boolean): boolean {
    if (this.switchingPractice) {
      return false;
    }
    this.switchingPractice = true;
    try {
      this.cancelPendingSaveTimer();
      const previousSnapshot = this.practice.snapshot();
      const previousSaved = this.savedPractices.slice();
      const previousDeferred = this.deferredPracticeSession;
      this.practice.beginTransaction();
      let started = false;
      try {
        started = starter();
        if (!started) {
          return false;
        }
        const candidates: Record<string, Object>[] = previousSaved.slice();
        if (snapshotSessionId(previousDeferred).length > 0 && hasSubmittedAnswer(previousDeferred)) {
          const demotedDeferred = shallowCopyRecord(previousDeferred);
          demotedDeferred['isCurrent'] = false;
          candidates.push(demotedDeferred);
        }
        if (Object.keys(previousSnapshot).length > 0 && hasSubmittedAnswer(previousSnapshot)) {
          const demoted = shallowCopyRecord(previousSnapshot);
          demoted['isCurrent'] = false;
          candidates.push(demoted);
        }
        const retention = computeSavedRetention(candidates, this.practice.sessionId,
          this.completedPracticeIds, MAX_SAVED_PRACTICES);
        if (retention.evicted.length) { diagnostics.record('超限淘汰', '已排队', retention.evicted.length); }
        if (retention.unqualified.length) { diagnostics.record('不符合暂存条件', '完成', retention.unqualified.length); }
        diagnostics.record('暂存练习', '已排队', retention.saved.length);
        this.savedPractices = retention.saved;
        this.deferredPracticeSession = {};
      } catch (_err) {
        this.restorePracticeTransaction(previousSnapshot, previousSaved, previousDeferred);
        return false;
      } finally {
        this.practice.endTransaction();
      }
      this.logPractice('开始练习', '已排队');
      if (!this.persist()) {
        diagnostics.record('切换练习', '失败');
        this.restorePracticeTransaction(previousSnapshot, previousSaved, previousDeferred);
        return false;
      }
      return true;
    } finally {
      this.switchingPractice = false;
    }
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

  private changeNumber: number = 0;
  private pendingChange: number = 0;
  private localWrite: LogOperation | null = null;

  private logPractice(event: string, result: string = '完成', change: boolean = false): void {
    if (change) {
      this.changeNumber++;
      if (!this.pendingChange) { this.pendingChange = this.changeNumber; }
    }
    diagnostics.record(event, result, this.practice.questions.length ? this.practice.index + 1 : 0,
      this.practice.answerResults.size, null, revisionTag(this.practice.revision), change ? this.changeNumber : 0);
  }

  private schedulePracticeSave(): void {
    // ponytail: 复用原子状态文件，最多每 250ms 写一次；大题库若出现卡顿再拆分会话存储。
    if (this.practiceSaveTimer >= 0) { return; }
    this.practiceSaveTimer = setTimeout((): void => { this.persist(); }, 250);
  }

  persist(nextWrongBook: WrongQuestionEntry[] = this.wrongBook, nextRecords: StudyRecord[] = this.studyRecords,
    nextHandbookKeys: Record<string, string[]> = this.handbookImportedKeys): boolean {
    this.cancelPendingSaveTimer();
    const context = this.context;
    if (context === null) {
      return false;
    }
    // 若用户对被保护的本机现场做了实际作答（已不再处于 parked），立即晋升为当前练习并将待切换练习降级到暂存。
    if (snapshotSessionId(this.deferredPracticeSession).length > 0 && this.practice.questions.length > 0 &&
      !this.cloud.isParked(this.practice.sessionId, this.practice.revision)) {
      this.practice.isCurrent = true;
      const candidates = this.savedPractices.slice();
      if (hasSubmittedAnswer(this.deferredPracticeSession)) {
        const demoted = shallowCopyRecord(this.deferredPracticeSession);
        demoted['isCurrent'] = false;
        candidates.push(demoted);
      }
      this.savedPractices = computeSavedRetention(candidates, this.practice.sessionId,
        this.completedPracticeIds, MAX_SAVED_PRACTICES).saved;
      this.deferredPracticeSession = {};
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
    if (snapshotSessionId(this.deferredPracticeSession).length > 0) {
      state['deferredPracticeSession'] = this.deferredPracticeSession;
    }
    this.localWrite = diagnostics.begin('本机保存');
    let saved = false;
    try {
      saved = this.cloud.capture(state);
    } finally {
      if (this.localWrite !== null) {
        diagnostics.end(this.localWrite, saved ? '无需更新' : '失败', this.pendingChange, this.pendingChange ? this.changeNumber : 0);
        this.localWrite = null;
      }
      if (saved) { this.pendingChange = 0; }
    }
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
    // 旧版已转出的练习重新打开时另存，避免覆盖另一台设备上的进度。
    if (this.practice.transferred) {
      this.practice.sessionId = newPracticeId();
      this.practice.revision = newPracticeId();
      this.practice.transferred = false;
    }
    if (this.practice.reciteMode === null) { this.practice.reciteMode = this.settings.practiceReciteModeEnabled; }
    if (this.practice.shuffleEnabled === null) { this.practice.shuffleEnabled = this.settings.practiceOptionShuffleEnabled; }
    if (this.persist()) { return true; }
    this.practice.beginTransaction();
    try {
      this.practice.restoreSnapshot(previous);
    } finally {
      this.practice.endTransaction();
    }
    return false;
  }

  hasSavedPractice(sessionId: string): boolean {
    return sessionId.length > 0 &&
      this.savedPractices.some((s: Record<string, Object>): boolean => snapshotSessionId(s) === sessionId);
  }

  /** 按会话编号恢复历史暂存练习：先移出目标再计算保留范围，保存失败完整回滚。 */
  resumeSavedPractice(sessionId: string): boolean {
    if (this.switchingPractice || sessionId.length === 0) {
      return false;
    }
    const targetIndex = this.savedPractices.findIndex(
      (s: Record<string, Object>): boolean => snapshotSessionId(s) === sessionId
    );
    if (targetIndex < 0) {
      return false;
    }
    this.switchingPractice = true;
    try {
      this.cancelPendingSaveTimer();
      const previousSnapshot = this.practice.snapshot();
      const previousSaved = this.savedPractices.slice();
      const previousDeferred = this.deferredPracticeSession;
      const target = previousSaved[targetIndex];
      this.practice.beginTransaction();
      let restored = false;
      try {
        restored = this.practice.restoreSnapshot(target);
        if (!restored) {
          return false;
        }
        this.practice.markResumed();
        const candidates = previousSaved.filter((_v: Record<string, Object>, i: number): boolean => i !== targetIndex);
        if (snapshotSessionId(previousDeferred).length > 0 &&
          snapshotSessionId(previousDeferred) !== sessionId && hasSubmittedAnswer(previousDeferred)) {
          const demotedDeferred = shallowCopyRecord(previousDeferred);
          demotedDeferred['isCurrent'] = false;
          candidates.push(demotedDeferred);
        }
        if (Object.keys(previousSnapshot).length > 0 && hasSubmittedAnswer(previousSnapshot)) {
          const demoted = shallowCopyRecord(previousSnapshot);
          demoted['isCurrent'] = false;
          candidates.push(demoted);
        }
        const retention = computeSavedRetention(candidates, this.practice.sessionId,
          this.completedPracticeIds, MAX_SAVED_PRACTICES);
        if (retention.evicted.length) { diagnostics.record('超限淘汰', '已排队', retention.evicted.length); }
        if (retention.unqualified.length) { diagnostics.record('不符合暂存条件', '完成', retention.unqualified.length); }
        diagnostics.record('暂存练习', '已排队', retention.saved.length);
        this.savedPractices = retention.saved;
        this.deferredPracticeSession = {};
      } catch (_err) {
        this.restorePracticeTransaction(previousSnapshot, previousSaved, previousDeferred);
        return false;
      } finally {
        this.practice.endTransaction();
      }
      this.logPractice('恢复暂存', '已排队');
      if (!this.persist()) {
        diagnostics.record('切换练习', '失败');
        this.restorePracticeTransaction(previousSnapshot, previousSaved, previousDeferred);
        return false;
      }
      return true;
    } finally {
      this.switchingPractice = false;
    }
  }

  switchSavedPractice(index: number): boolean {
    if (index < 0 || index >= this.savedPractices.length) { return false; }
    const sid = snapshotSessionId(this.savedPractices[index]);
    return sid.length > 0 ? this.resumeSavedPractice(sid) : false;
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
  async importBackupBytes(fileName: string, bytes: ArrayBuffer, status: StoreResult = new StoreResult()): Promise<string> {
    status.result = '读取失败';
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
      return this.applyBackupImport(content.jsonText, content.assets, status);
    }
    return this.applyBackupImport(util.TextDecoder.create('utf-8').decodeWithStream(view), new Map<string, Uint8Array>(), status);
  }

  private applyBackupImport(jsonText: string, zipAssets: Map<string, Uint8Array>, status: StoreResult): string {
    const context = this.context;
    if (context === null) {
      return '导入失败：内部状态未初始化。';
    }
    // 图片资产统一落到独立会话目录，避免与旧引用冲突（对齐 Android question_assets/backup_<ts>）
    status.result = '建目录失败';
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
    status.result = '解析失败';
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
    // 合并导入仅追加新题库，尽量保留仍有效的当前练习和暂存练习。
    const validIds = this.validBankIds();
    this.savedPractices = this.savedPractices.filter((s: Record<string, Object>): boolean => snapshotBanksExist(s, validIds));
    if (this.practice.questions.length > 0 && !snapshotBanksExist(this.practice.snapshot(), validIds)) {
      this.practice.beginTransaction();
      try { this.practice.resetState(); } finally { this.practice.endTransaction(); }
    }
    this.exam.reset();
    status.result = this.persist() ? '完成' : '写入失败';
    return outcome.message;
  }

  /** 清除本地全部数据（设置项保留，对齐 Android clearAllLocalData） */
  clearAllLocalData(): void {
    this.cancelPendingSaveTimer();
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
    this.deferredPracticeSession = {};
    this.activeBankId = '';
    this.followActiveBank();
    this.practice.beginTransaction();
    try {
      this.practice.resetObservedActiveAt();
      this.practice.resetState();
    } finally {
      this.practice.endTransaction();
    }
    this.exam.reset();
    if (!this.persist()) { throw new Error('本机清除失败，请重试'); }
    this.pendingChange = 0;
  }

  // ---------- 题库 CRUD ----------

  importBank(name: string, groupName: string, questions: Question[]): QuizBank {
    const cleanName = this.uniqueBankNameInGroup(name, groupName);
    const bank = new QuizBank(util.generateRandomUUID(true), cleanName, normalizeBankGroupName(groupName));
    bank.questions = questions;
    this.banks.push(bank);
    this.activeBankId = bank.id;
    this.followActiveBank();
    const saved = this.persist();
    diagnostics.record('导入入库', saved ? '完成' : '写入失败', questions.length);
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
    this.savedPractices = this.savedPractices.filter((saved: Record<string, Object>): boolean =>
      !snapshotUsesBank(saved, bankId));
    if (snapshotSessionId(this.deferredPracticeSession).length > 0 &&
      snapshotUsesBank(this.deferredPracticeSession, bankId)) {
      this.deferredPracticeSession = {};
    }
    if (this.practice.questions.length > 0 && snapshotUsesBank(this.practice.snapshot(), bankId)) {
      this.practice.beginTransaction();
      try { this.practice.resetState(); } finally { this.practice.endTransaction(); }
    }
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
