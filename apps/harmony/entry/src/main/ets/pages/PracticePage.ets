/**
 * M4 练习页 — 会话态全屏页（自 Index「练习」tab 开始后 push 进入）。
 * 行为对齐 Android PracticeScreen：即时反馈/批量做题/背题/斩题/收藏/快速编辑/
 * 字号档位/滑动切题/未提交补答/顺序进度保存退出。宽屏横向双栏：左答题卡+右题目。
 * 共享组件用 @Component（@Prop 状态可响应；全局 @Builder 按值传参不刷新，勿回退）。
 */
import { router, mediaquery } from '@kit.ArkUI';
import { common } from '@kit.AbilityKit';
import { util } from '@kit.ArkTS';
import { QuizRepository } from '../state/QuizRepository';
import { Question, QuestionType, Option, QuestionImage } from '../domain/Models';
import { hasStructuredAnswers, cloneQuestion } from '../importer/model/MultiBlankSupport';
import { PracticeSessionCore, PRACTICE_MODE_BATCH, PRACTICE_MODE_INSTANT } from '../state/PracticeSessionCore';
import { parseQuickEditAnswer } from '../state/AnswerJudge';
import { formatJudgeAnswer, resolveJudgeOption } from '../importer/model/JudgeAnswer';
import { practiceDisplayOptions, PracticeDisplayOption, practiceAnswersForDisplay } from '../state/OptionShuffle';
import { AiProfile } from '../ai/AiProfiles';
import { AiProfileList } from './common/AiProfileList';
import { MisakaAiClient } from '../ai/MisakaAiClient';
import { formatLatexDisplay } from '../state/LatexDisplayFormatter';
import { AiSingleQuestionAnalysis, AiStreamCallback } from '../ai/AiTypes';
import { aiDisplayQuestionWithAnswer } from '../ai/AiSuggestions';
import { appendAiReasoningPreview } from '../ai/AiSse';
import { AiSingleQuestionCache } from '../ai/AiSingleQuestionCache';
import {
  AiQuestionTurn, displayOptionOrderCode, formatDisplayOrderDiffNote, formatFallbackAnalysisNote,
  isCompleteSingleQuestionAnalysis, singleQuestionAiQuestionKey
} from '../ai/AiSingleQuestionCacheCodec';
import { handleQuestionPageKey } from './common/QuestionPageKeys';
import { QuestionSplit } from './common/QuestionSplit';
import { AiSingleAnalysisCard, AiTurnCard } from './common/AiQuestionCacheView';
import {
  MisakaColors, TypeBadge, PillButton, ChoiceCard, AnswerResultBlock, InfoNotice, AiReasoningLine,
  QUESTION_TWO_PANE_QUERY
} from './common/QuizWidgets';

@Entry
@Component
struct PracticePage {

  @StorageProp('quizThemeMode') themeMode: string = 'light';

  private themeColors(): MisakaColors {
    return MisakaColors.forMode(this.themeMode);
  }
  private repo: QuizRepository = QuizRepository.getInstance();
  private session: PracticeSessionCore = QuizRepository.getInstance().practice;
  @State tick: number = 0;
  @State textAnswer: string = '';
  @State blankAnswers: string[] = [];
  @State showSheet: boolean = false;
  @State showQuickEdit: boolean = false;
  @State editStem: string = '';
  @State editAnswer: string = '';
  @State editAnalysis: string = '';
  @State editOptions: Option[] = [];
  @State completed: boolean = false;
  @State completedTotal: number = 0;
  @State completedCorrect: number = 0;
  @State isWide: boolean = false;
  @State wideColumns: number = 6;
  // M8 AI 单题分析 + 问 AI（随题目切换重置）
  @State aiQuestionAnalysis: AiSingleQuestionAnalysis | null = null;
  @State aiAnalysisCacheNote: string = '';
  @State aiQuestionError: string = '';
  @State aiSelectedProfile: AiProfile = new AiProfile();
  @State showAiProfiles: boolean = false;
  @State aiQuestionLoading: boolean = false;
  @State aiQuestionReasoning: string = '';
  @State freeAskHistoryCollapsed: boolean = false;
  @State freeAskComposerOpen: boolean = false;
  @State freeAskInput: string = '';
  @State freeAskHistory: AiQuestionTurn[] = [];
  @State freeAskError: string = '';
  @State freeAskLoading: boolean = false;
  @State freeAskStream: string = '';
  private aiStateKey: string = '';
  private aiRequestGeneration: number = 0;
  @State noteTick: number = 0;
  @State headerVp: number = 360;
  private autoNextTimer: number = -1;
  private pageVisible: boolean = false;
  private finishDialogOpen: boolean = false;
  // 阔折叠双栏断点监听（对齐 Index wideListener 模式）：答题中折叠/展开需实时切换单双栏，
  // aboutToAppear 一次性读 display 宽度会在折叠切换后留下陈旧布局（题列被挤成一条）。
  private wideListener: mediaquery.MediaQueryListener | null = null;

  private bump(): void {
    this.tick += 1;
  }

  /** 换题后清空 AI 单题分析/问 AI 状态（对齐 Android remember(currentSessionKey)） */
  private resetAiIfQuestionChanged(force: boolean = false): void {
    if (force || this.aiStateKey !== this.sessionKey()) {
      this.aiStateKey = this.sessionKey();
      this.aiRequestGeneration += 1;
      this.aiQuestionAnalysis = null;
      this.aiAnalysisCacheNote = '';
      this.aiQuestionError = '';
      this.aiQuestionLoading = false;
      this.aiQuestionReasoning = '';
      this.freeAskHistoryCollapsed = false;
      this.freeAskComposerOpen = false;
      this.freeAskInput = '';
      this.freeAskHistory = [];
      this.freeAskError = '';
      this.freeAskLoading = false;
      this.freeAskStream = '';
      this.restoreCachedAiForCurrent();
    }
  }

  private canShowAiPanels(): boolean {
    return this.repo.settings.aiSingleQuestionAnalysisEnabled && (this.isRecite() || this.isSubmittedNow());
  }

  private hasRevealedPracticeResult(): boolean {
    return this.session.lastResult !== null && (this.session.mode !== PRACTICE_MODE_BATCH || this.session.batchSubmitted);
  }

  private runSingleQuestionAiAnalysis(): void {
    if (!this.repo.isAiConfigured()) {
      this.aiQuestionError = '请先在 我的 → AI 设置 中填写 API 地址、API Key 和模型名称。';
      return;
    }
    if (this.aiQuestionLoading) {
      return;
    }
    const question = this.session.currentQuestion();
    if (question === null) {
      return;
    }
    this.aiQuestionLoading = true;
    this.aiQuestionError = '';
    this.aiQuestionReasoning = '';
    const userAnswer = this.session.lastResult !== null
      ? this.session.lastResult.userAnswer.slice() : this.session.selectedAnswer.slice();
    const requestKey = this.sessionKey();
    const requestGeneration = this.aiRequestGeneration;
    const bankId = this.session.bankIdAt(this.session.index);
    const displayOptions = this.currentDisplayOptions();
    const questionSnapshot = cloneQuestion(question);
    const cacheFilesDir = this.cacheFilesDir();
    const requestToken = AiSingleQuestionCache.beginRequest(bankId, questionSnapshot, displayOptions, userAnswer);
    const view = aiDisplayQuestionWithAnswer(question, displayOptions, userAnswer);
    MisakaAiClient.analyzeSingleQuestion(this.repo.aiProfiles.connection, view.question, view.userAnswer, (chunk: string): void => {
        if (requestKey !== this.sessionKey() || requestGeneration !== this.aiRequestGeneration) { return; }
        this.aiQuestionReasoning = appendAiReasoningPreview(this.aiQuestionReasoning, chunk);
      }, this.repo.settings.aiTimeoutSeconds, bankId, this.session.currentSourceBank()?.name ?? '原题库')
      .then((analysis: AiSingleQuestionAnalysis): void => {
        const valid = isCompleteSingleQuestionAnalysis(analysis);
        if (valid) {
          AiSingleQuestionCache.save(cacheFilesDir, bankId, questionSnapshot, displayOptions, userAnswer,
            analysis, requestToken);
        }
        if (requestKey !== this.sessionKey() || requestGeneration !== this.aiRequestGeneration) { return; }
        if (valid) {
          this.aiQuestionAnalysis = analysis;
          this.aiAnalysisCacheNote = '';
          this.aiQuestionError = '';
        } else {
          this.aiQuestionError = 'AI 未返回有效解析。';
        }
        this.aiQuestionLoading = false;
        this.aiQuestionReasoning = '';
      })
      .catch((err: Error): void => {
        if (requestKey !== this.sessionKey() || requestGeneration !== this.aiRequestGeneration) { return; }
        this.aiQuestionError = err.message.length > 0 ? err.message : 'AI 分析失败，请检查接口配置或网络。';
        this.aiQuestionLoading = false;
        this.aiQuestionReasoning = '';
      });
  }

  private runFreeAsk(): void {
    const text = this.freeAskInput.trim();
    if (!this.repo.isAiConfigured()) {
      this.freeAskError = '请先在 我的 → AI 设置 中配置 AI 接口。';
      return;
    }
    if (text.length === 0) {
      this.freeAskError = '请输入问题。';
      return;
    }
    if (this.freeAskLoading) {
      return;
    }
    const question = this.session.currentQuestion();
    if (question === null) {
      return;
    }
    const bankId = this.session.bankIdAt(this.session.index);
    const questionSnapshot = cloneQuestion(question);
    const display = this.currentDisplayOptions();
    const displayOrder = displayOptionOrderCode(display);
    const key = singleQuestionAiQuestionKey(bankId, questionSnapshot);
    const filesDir = this.cacheFilesDir();
    const config = this.repo.aiProfiles.connection;
    const id = util.generateRandomUUID(true);
    if (!AiSingleQuestionCache.saveTurn(filesDir, key, new AiQuestionTurn(id, text, '', config.model, displayOrder))) {
      this.freeAskError = '问题未能保存，请重试。';
      return;
    }
    this.freeAskHistoryCollapsed = false;
    this.freeAskLoading = true;
    this.freeAskError = '';
    this.freeAskStream = '';
    this.freeAskInput = '';
    const requestKey = this.sessionKey();
    const requestGeneration = this.aiRequestGeneration;
    const view = aiDisplayQuestionWithAnswer(question, display, []);
    MisakaAiClient.freeAskStreaming(config, view.question, text,
      new AiStreamCallback((): void => {
      }, (cumulative: string): void => {
        if (requestKey !== this.sessionKey() || requestGeneration !== this.aiRequestGeneration) { return; }
        this.freeAskStream = cumulative;
      }, (_full: string): void => {
      }), this.repo.settings.aiTimeoutSeconds, bankId,
      this.session.currentSourceBank()?.name ?? '原题库')
      .then((full: string): void => {
        const turn = new AiQuestionTurn(id, text, full, config.model, displayOrder);
        const hasReply = full.trim().length > 0;
        const saved = hasReply && AiSingleQuestionCache.saveTurn(filesDir, key, turn);
        if (requestKey !== this.sessionKey() || requestGeneration !== this.aiRequestGeneration) { return; }
        if (!hasReply) {
          this.freeAskError = 'AI 未返回有效回答。';
        } else if (!saved) {
          this.freeAskHistory = this.freeAskHistory.map((item: AiQuestionTurn): AiQuestionTurn => item.id === id ? turn : item);
          this.freeAskError = '回答未能保存。';
        }
        this.freeAskStream = '';
        this.freeAskLoading = false;
      })
      .catch((err: Error): void => {
        if (requestKey !== this.sessionKey() || requestGeneration !== this.aiRequestGeneration) { return; }
        this.freeAskError = err.message.length > 0 ? err.message : '提问失败，请检查接口配置或网络。';
        this.freeAskStream = '';
        this.freeAskLoading = false;
        });
  }

  private sessionKey(): string {
    const key = this.session.currentSessionKey();
    return key !== null ? key : '';
  }

  private cacheFilesDir(): string {
    const fromRepo = this.repo.filesDir();
    if (fromRepo.length > 0) {
      return fromRepo;
    }
    const host = this.getUIContext().getHostContext() as common.UIAbilityContext | undefined;
    return host !== undefined ? host.filesDir : '';
  }

  private currentAiUserAnswer(): string[] {
    return this.session.lastResult !== null
      ? this.session.lastResult.userAnswer.slice() : this.session.selectedAnswer.slice();
  }

  private restoreAskHistory(changedKey: string = ''): void {
    const question = this.session.currentQuestion();
    if (question === null || !this.canShowAiPanels()) {
      if (changedKey.length === 0) {
        this.freeAskHistory = [];
      }
      return;
    }
    const key = singleQuestionAiQuestionKey(this.session.bankIdAt(this.session.index), question);
    if (changedKey.length === 0 || changedKey === key) {
      this.freeAskHistory = AiSingleQuestionCache.history(this.cacheFilesDir(), key);
    }
  }

  private restoreCachedAiForCurrent(): void {
    if (!this.canShowAiPanels()) {
      this.aiQuestionAnalysis = null;
      this.aiAnalysisCacheNote = '';
      this.freeAskHistory = [];
      return;
    }
    const question = this.session.currentQuestion();
    if (question === null) {
      this.aiQuestionAnalysis = null;
      this.aiAnalysisCacheNote = '';
      this.freeAskHistory = [];
      return;
    }
    const displayOptions = this.currentDisplayOptions();
    const userAnswer = this.currentAiUserAnswer();
    const loaded = AiSingleQuestionCache.loadWithFallback(
      this.cacheFilesDir(),
      this.session.bankIdAt(this.session.index),
      question,
      displayOptions,
      userAnswer
    );
    if (loaded !== null) {
      this.aiQuestionAnalysis = loaded.analysis;
      this.aiAnalysisCacheNote = formatFallbackAnalysisNote(question, displayOptions, loaded, userAnswer);
    } else {
      this.aiQuestionAnalysis = null;
      this.aiAnalysisCacheNote = '';
    }
    this.restoreAskHistory();
  }

  private isSubmittedNow(): boolean {
    if (this.session.lastResult !== null) {
      return true;
    }
    if (this.session.mode === PRACTICE_MODE_BATCH && this.session.batchSubmitted) {
      const key = this.session.currentSessionKey();
      return key !== null && this.session.answerResults.has(key);
    }
    return false;
  }

  private currentDisplayOptions(): PracticeDisplayOption[] {
    const question = this.session.currentQuestion();
    if (question === null) {
      return [];
    }
    return practiceDisplayOptions(question, (this.session.shuffleEnabled ?? this.repo.settings.practiceOptionShuffleEnabled),
      this.session.optionShuffleSeed, this.sessionKey());
  }

  private isSelectedKey(option: PracticeDisplayOption): boolean {
    const question = this.session.currentQuestion();
    if (question !== null && question.type === QuestionType.JUDGE) {
      return resolveJudgeOption(this.session.selectedAnswer, question.options)?.key === option.originalKey;
    }
    return this.session.selectedAnswer.some((value): boolean => value.trim().toUpperCase() === option.originalKey.trim().toUpperCase());
  }

  private optionState(option: PracticeDisplayOption, question: Question, reveal: boolean): string {
    if (!reveal) {
      return 'idle';
    }
    const isCorrectKey = question.type === QuestionType.JUDGE
      ? resolveJudgeOption(question.answer, question.options)?.key === option.originalKey
      : question.answer.some((value): boolean => value.trim().toUpperCase() === option.originalKey.trim().toUpperCase());
    if (isCorrectKey) {
      return 'correct';
    }
    return this.isSelectedKey(option) ? 'wrong' : 'idle';
  }

  private syncTextMirrors(): void {
    const question = this.session.currentQuestion();
    const answer = this.session.selectedAnswer;
    if (question !== null && hasStructuredAnswers(question)) {
      const next: string[] = [];
      for (let i = 0; i < question.blankAnswers.length; i++) {
        next.push(i < answer.length ? answer[i] : '');
      }
      this.blankAnswers = next;
      this.textAnswer = '';
    } else {
      this.textAnswer = answer.length > 0 ? answer[0] : '';
      this.blankAnswers = [];
    }
  }

  private isRecite(): boolean {
    return this.session.reciteMode ?? this.repo.settings.practiceReciteModeEnabled;
  }

  private cancelAutoNext(): void {
    if (this.autoNextTimer >= 0) {
      clearTimeout(this.autoNextTimer);
      this.autoNextTimer = -1;
    }
  }

  private goNext(): void {
    this.cancelAutoNext();
    this.session.nextQuestion();
    this.syncTextMirrors();
    this.resetAiIfQuestionChanged();
    this.bump();
  }

  private goPrev(): void {
    this.cancelAutoNext();
    this.session.previousQuestion();
    this.syncTextMirrors();
    this.resetAiIfQuestionChanged();
    this.bump();
  }

  private showEditError(message: string): void {
    if (message.length === 0) { return; }
    try {
      this.getUIContext().getPromptAction().showToast({ message });
    } catch (_err) {
      // 页面已退出时无法显示提示，原提交仍然有效。
    }
  }

  private toggleAnswerEdit(): void {
    this.cancelAutoNext();
    if (this.session.isEditingAnswer()) {
      this.session.cancelAnswerEdit();
    } else {
      const error = this.session.beginAnswerEdit();
      if (error.length > 0) {
        this.showEditError(error);
        return;
      }
    }
    this.syncTextMirrors();
    this.resetAiIfQuestionChanged(true);
    this.bump();
  }

  private submitCurrent(allowAutoNext: boolean = true): void {
    this.cancelAutoNext();
    if (this.isSubmittedNow()) {
      return;
    }
    const result = this.session.submitQuestion();
    if (result === null) {
      this.showEditError(this.session.answerEditError());
      this.bump();
      return;
    }
    this.restoreCachedAiForCurrent();
    this.bump();
    if (allowAutoNext && result.correct && this.repo.settings.practiceAutoNextEnabled) {
      const submittedKey = this.session.currentSessionKey();
      this.autoNextTimer = setTimeout((): void => {
        this.autoNextTimer = -1;
        if (this.session.currentSessionKey() === submittedKey) {
          this.goNext();
        }
      }, 500);
    }
  }

  private onOptionTap(option: PracticeDisplayOption): void {
    const question = this.session.currentQuestion();
    if (question === null) {
      return;
    }
    if (this.isSubmittedNow() || this.isRecite()) {
      return;
    }
    const multiple = question.type === QuestionType.MULTIPLE;
    const instantAuto = question.type === QuestionType.SINGLE || question.type === QuestionType.JUDGE;
    this.session.toggleAnswer(option.originalKey, multiple);
    if (!instantAuto) {
      this.bump();
      return;
    }
    const inBatch = this.session.mode === PRACTICE_MODE_BATCH && !this.session.batchSubmitted;
    if (inBatch) {
      this.bump();
      if (this.repo.settings.practiceBatchAutoNextEnabled) {
        this.autoNextTimer = setTimeout((): void => {
          this.autoNextTimer = -1;
          if (this.session.mode === PRACTICE_MODE_BATCH && !this.session.batchSubmitted) {
            this.goNext();
          }
        }, 250);
      }
      return;
    }
    if (this.repo.settings.practiceAutoSubmitEnabled) {
      this.submitCurrent();
    } else {
      this.bump();
    }
  }

  private unsubmittedCount(): number {
    return this.session.unsubmittedQuestionIndexes().length;
  }

  private tryExit(): void {
    if (this.repo.leavePracticePage()) { router.back(); }
  }

  onBackPress(): boolean {
    this.tryExit();
    return true;
  }

  onPageShow(): void {
    this.pageVisible = true;
    this.repo.setPracticePageActive(true);
    if (!this.aiQuestionLoading && this.aiQuestionAnalysis === null && this.aiQuestionError.length === 0) {
      this.restoreCachedAiForCurrent();
    } else if (!this.freeAskLoading && this.freeAskHistory.length === 0) {
      this.restoreAskHistory();
    }
  }

  onPageHide(): void {
    this.pageVisible = false;
    this.repo.persist();
  }

  private finishPractice(): void {
    if (this.unsubmittedCount() === 0 || this.isRecite()) {
      this.completePractice(false);
      return;
    }
    this.getUIContext().showAlertDialog({
      message: '结束本次练习？未提交的题不会计分。',
      onWillAppear: (): void => { this.finishDialogOpen = true; },
      onDidDisappear: (): void => { this.finishDialogOpen = false; },
      primaryButton: { value: '结束练习', action: (): void => { this.completePractice(false); } },
      secondaryButton: { value: '继续答题', action: (): void => {} }
    });
  }

  private completePractice(submitBlanksFirst: boolean): void {
    if (submitBlanksFirst) {
      this.session.submitUnansweredAsBlank();
    }
    this.completedTotal = this.session.answerResults.size;
    let correct = 0;
    for (const result of this.session.answerResults.values()) {
      if (result.autoScored && result.correct) {
        correct += 1;
      }
    }
    this.completedCorrect = correct;
    this.session.completeSession();
    this.completed = true;
    this.bump();
  }

  private sheetStateAt(index: number): string {
    const sessionKey = this.session.sessionKeyAt(index);
    if (sessionKey === null) {
      return '';
    }
    const result = this.session.answerResults.get(sessionKey);
    if (result !== undefined) {
      if (!result.autoScored) {
        return 'subjective';
      }
      return result.correct ? 'correct' : 'wrong';
    }
    return this.session.isDraftAnswered(index) ? 'draft' : '';
  }

  private sheetGridColor(index: number): ResourceColor {
    const state = this.sheetStateAt(index);
    if (state === 'correct') {
      return this.themeColors().GREEN;
    }
    if (state === 'wrong') {
      return this.themeColors().RED;
    }
    if (state === 'subjective') {
      return this.themeColors().AMBER;
    }
    if (state === 'draft') {
      return this.themeColors().PRIMARY;
    }
    return this.themeColors().TEXT;
  }

  private sheetGridBg(index: number): ResourceColor {
    const state = this.sheetStateAt(index);
    if (state === 'correct') {
      return this.themeColors().GREEN_SOFT;
    }
    if (state === 'wrong') {
      return this.themeColors().RED_SOFT;
    }
    if (state === 'subjective') {
      return this.themeColors().AMBER_SOFT;
    }
    if (state === 'draft') {
      return this.themeColors().PRIMARY_SOFT;
    }
    return this.themeColors().CARD;
  }

  private saveQuickEdit(): void {
    const question = this.session.currentQuestion();
    if (question === null) {
      return;
    }
    const updated = new Question(question.id, question.type, this.editStem.trim());
    updated.number = question.number;
    updated.category = question.category;
    updated.images = question.images;
    updated.score = question.score;
    updated.analysis = this.editAnalysis;
    updated.options = this.editOptions.slice();
    updated.blankAnswers = question.blankAnswers.map((blanks): string[] => blanks.slice());
    const rawAnswer = this.editAnswer.trim();
    if (rawAnswer.length === 0) {
      updated.answer = [];
    } else if (question.type === QuestionType.SINGLE || question.type === QuestionType.MULTIPLE ||
      question.type === QuestionType.JUDGE) {
      updated.answer = parseQuickEditAnswer(rawAnswer, question.type, question.options);
    } else {
      updated.answer = [rawAnswer];
    }
    if (this.session.updateCurrentQuestion(updated)) {
      this.syncTextMirrors();
      this.resetAiIfQuestionChanged(true);
    }
    this.showQuickEdit = false;
    this.bump();
  }

  private reciteAnswerText(question: Question): string {
    if (question.type === QuestionType.JUDGE) {
      return formatJudgeAnswer(question.answer, question.options) || '未识别答案';
    }
    if (hasStructuredAnswers(question)) {
      const expected = question.blankAnswers.map((blanks): string => blanks[0]).join(' / ');
      return expected.length > 0 ? expected : '（无参考答案）';
    }
    return question.answer.join(' / ').length > 0 ? question.answer.join(' / ') : '（无参考答案）';
  }

  private resultAnswerText(question: Question, displayOptions: PracticeDisplayOption[]): string {
    if (question.type === QuestionType.SINGLE || question.type === QuestionType.MULTIPLE) {
      const answer = practiceAnswersForDisplay(question.answer, displayOptions).join(' / ');
      return answer.length > 0 ? answer : '（无参考答案）';
    }
    return question.type !== QuestionType.JUDGE && this.session.lastResult !== null
      ? this.session.lastResult.answerText : this.reciteAnswerText(question);
  }

  private resultUserAnswerText(question: Question, displayOptions: PracticeDisplayOption[]): string {
    const answers = this.session.lastResult !== null ? this.session.lastResult.userAnswer : [];
    if (question.type === QuestionType.JUDGE) {
      const answer = formatJudgeAnswer(answers, question.options) || answers.join('、');
      return answer.length > 0 ? `你的答案：${answer}` : '未作答';
    }
    const displayed = question.type === QuestionType.SINGLE || question.type === QuestionType.MULTIPLE
      ? practiceAnswersForDisplay(answers, displayOptions) : answers;
    return displayed.length > 0 ? `你的答案：${displayed.join('、')}` : '未作答';
  }

  private nextButtonLabel(): string {
    const maxIndex = this.session.mode === PRACTICE_MODE_BATCH ? this.session.batchEndIndex() : this.session.questions.length - 1;
    return this.session.index >= maxIndex ? '已是最后一题' : '下一题';
  }

  private canGoNext(): boolean {
    const maxIndex = this.session.mode === PRACTICE_MODE_BATCH ? this.session.batchEndIndex() : this.session.questions.length - 1;
    return this.session.index < maxIndex;
  }

  private canGoPrev(): boolean {
    const minIndex = this.session.mode === PRACTICE_MODE_BATCH ? this.session.batchStartIndex() : 0;
    return this.session.index > minIndex;
  }

  private onPageKey(event: KeyEvent): boolean {
    if (!this.pageVisible || this.completed || this.session.questions.length === 0 ||
      this.showSheet || this.showQuickEdit || this.finishDialogOpen) {
      return false;
    }
    return handleQuestionPageKey(event, (forward: boolean): void => {
      if (forward && this.canGoNext()) {
        this.goNext();
      } else if (!forward && this.canGoPrev()) {
        this.goPrev();
      }
    }, (forward: boolean): void => {
      if (forward ? this.canGoNext() : this.canGoPrev()) {
        this.cancelAutoNext();
      }
    });
  }

  aboutToAppear(): void {
    if (this.session.questions.length === 0) {
      router.back();
      return;
    }
    if (!this.repo.preparePracticeView()) { router.back(); return; }
    this.repo.setPracticePageActive(true);
    this.aiSelectedProfile = this.repo.aiProfiles.current();
    AiSingleQuestionCache.onHistoryChanged = (key: string): void => { this.restoreAskHistory(key); };
    this.repo.onNotesReloaded = (): void => { this.noteTick++; };
    this.aiStateKey = this.sessionKey();
    this.syncTextMirrors();
    this.restoreCachedAiForCurrent();
    this.wideListener = this.getUIContext().getMediaQuery().matchMediaSync(QUESTION_TWO_PANE_QUERY);
    this.isWide = this.wideListener.matches;
    this.wideListener.on('change', (result: mediaquery.MediaQueryResult): void => {
      this.isWide = result.matches;
      if (this.isWide) { this.showSheet = false; }
      this.bump();
    });
  }

  aboutToDisappear(): void {
    this.repo.setPracticePageActive(false);
    AiSingleQuestionCache.onHistoryChanged = (_key: string): void => {};
    this.repo.onNotesReloaded = (): void => {};
    this.aiRequestGeneration += 1;
    if (this.autoNextTimer >= 0) {
      clearTimeout(this.autoNextTimer);
      this.autoNextTimer = -1;
    }
    if (this.wideListener !== null) {
      this.wideListener.off('change');
      this.wideListener = null;
    }
  }

  build() {
    Column() {
      Column() {
        if (this.completed) {
          this.completedView();
        } else {
          this.liveBody();
        }
      }
      .width('100%')
      .height('100%')
      // ponytail: 同一节点链两个 bindSheet 时第一个打不开（同 BankListPage 回归），拆到内层节点挂
      .bindSheet($$this.showSheet, this.sheetBuilder(), {
        backgroundColor: this.themeColors().PAPER_SURFACE,
        height: SheetSize.MEDIUM,
        dragBar: true,
        onDisappear: (): void => {
          this.showSheet = false;
        }
      })
    }
    .width('100%')
    .height('100%')
    .backgroundColor(this.themeColors().BG)
    .focusable(true)
    .defaultFocus(true)
    .onKeyPreIme((event: KeyEvent): boolean => this.onPageKey(event))
    .bindSheet($$this.showQuickEdit, this.quickEditBuilder(), {
      backgroundColor: this.themeColors().PAPER_SURFACE,
      height: SheetSize.LARGE,
      dragBar: true
    })
  }

  @Builder
  liveBody() {
    Row({ space: 12 }) {
      Text('‹ 退出')
        .fontSize(16)
        .fontColor(this.themeColors().TEXT)
        .onClick((): void => {
          this.tryExit();
        })
      Column({ space: 2 }) {
        Row({ space: 8 }) {
          Text(this.tick >= 0 ? `${this.session.index + 1} / ${this.session.questions.length}` : '')
            .fontSize(16)
            .fontWeight(FontWeight.Medium)
          if (this.tick >= 0 && this.session.mode === PRACTICE_MODE_BATCH) {
            Text(this.tick >= 0 ? `第 ${this.session.batchGroupNumber()}/${this.session.batchGroupCount()} 组` : '')
              .fontSize(13)
              .fontColor(this.themeColors().TEXT_SUB)
          }
        }
        Progress({
          value: this.tick >= 0 ? this.session.index + 1 : 0,
          total: this.tick >= 0 ? Math.max(1, this.session.questions.length) : 1,
          type: ProgressType.Linear
        })
          .color(this.themeColors().PRIMARY)
          .height(4)
      }
      .layoutWeight(1)
      Text('结束练习')
        .fontSize(14)
        .fontColor(this.themeColors().PRIMARY)
        .onClick((): void => { this.finishPractice(); })
      Text(this.tick >= 0 ? `正确率 ${this.session.autoScoredAccuracyPercent()}%` : '')
        .fontSize(13)
        .fontColor(this.themeColors().GREEN)
      if (!this.isWide) {
        Text('答题卡')
          .fontSize(14)
          .fontColor(this.themeColors().PRIMARY)
          .onClick((): void => {
            this.showSheet = true;
          })
      }
    }
    .width('100%')
    .padding({ left: 16, right: 16, top: 10, bottom: 6 })

    if (this.isWide) {
      QuestionSplit({
        columnCount: $wideColumns,
        sheetContent: () => { this.wideSheet() },
        questionContent: () => { this.liveQuestionBody() }
      })
      .layoutWeight(1)
    } else {
      Column() {
        this.liveQuestionBody()
      }
      .layoutWeight(1)
    }
  }

  // 同一题复用 Scroll，换题后从题首开始。
  @Builder
  liveQuestionBody() {
    ForEach(this.tick >= 0 ? [this.sessionKey()] : [], (_key: string) => {
      this.questionPane()
    }, (key: string): string => key)
    if (this.tick % 2 === 0) {
      this.bottomActions()
    } else {
      this.bottomActions()
    }
  }

  @Builder
  completedView() {
    Column({ space: 14 }) {
      Text('练习完成')
        .fontSize(24)
        .fontWeight(FontWeight.Bold)
      Text(`共作答 ${this.completedTotal} 题 · 答对 ${this.completedCorrect} 题`)
        .fontSize(16)
        .fontColor(this.themeColors().TEXT_SUB)
      if (this.completedTotal > 0) {
        Text(`正确率 ${Math.round(this.completedCorrect * 100 / this.completedTotal)}%`)
          .fontSize(28)
          .fontWeight(FontWeight.Bold)
          .fontColor(this.themeColors().PRIMARY)
      }
      Row() {
        PillButton({
          label: '返回', primary: true, isEnabled: true,
          onTap: (): void => {
            router.back();
          }, grow: true })
      }
      .width('100%')
    }
    .justifyContent(FlexAlign.Center)
    .width('100%')
    .height('100%')
  }

  @Builder
  questionFields() {
    this.questionHeader()
    this.questionContent(this.currentDisplayOptions())
  }

  @Builder
  questionPane() {
    if (this.session.questions.length === 0) {
      Column({ space: 12 }) {
        Text('题目已全部斩完')
          .fontSize(16)
          .fontColor(this.themeColors().TEXT_SUB)
      }
      .justifyContent(FlexAlign.Center)
      .layoutWeight(1)
    } else {
      Scroll() {
        Column({ space: 12 }) {
          if (this.tick % 2 === 0) {
            this.questionFields()
          } else {
            this.questionFields()
          }
        }
        .alignItems(HorizontalAlign.Start)
        .width('100%')
        .padding(16)
      }
      .scrollBar(BarState.Off)
      .edgeEffect(EdgeEffect.Spring)
      .width('100%')
      .layoutWeight(1)
      .gesture(PanGesture({ fingers: 1, direction: PanDirection.Horizontal })
        .onActionEnd((event: GestureEvent): void => {
          if (!this.repo.settings.swipeNavigationEnabled) {
            return;
          }
          const dx = event.offsetX;
          if (Math.abs(dx) < 60) {
            return;
          }
          if (dx < 0) {
            this.goNext();
          } else {
            this.goPrev();
          }
        }))
    }
  }

  private currentNote(): boolean {
    const q = this.session.currentQuestion();
    return this.noteTick >= 0 && q !== null && this.repo.hasPendingNote(this.session.bankIdAt(this.session.index), q.id);
  }

  @Builder
  noteAndFavorite() {
    // 符号和中文使用不同字体，分开排版可避免符号改变中文基线。
    Row({ space: 4 }) {
      Text(this.currentNote() ? '✓' : '✐')
        .fontSize(15)
        // 15 fp 下勾号偏下、铅笔偏上。只对齐图标的视觉中心。
        .offset({ y: this.currentNote() ? -1.75 : 1.75 })
        .fontColor(this.currentNote() ? this.themeColors().PRIMARY : this.themeColors().TEXT_SUB)
      Text(this.currentNote() ? '已加入' : '笔记')
        .fontSize(15)
        .fontColor(this.currentNote() ? this.themeColors().PRIMARY : this.themeColors().TEXT_SUB)
    }
      .alignItems(VerticalAlign.Center)
      .height(36)
      .padding({ left: 6, right: 6 })
      .accessibilityGroup(true)
      .accessibilityText(this.currentNote() ? '移出待做笔记' : '加入待做笔记')
      .onClick((): void => {
        const q = this.session.currentQuestion();
        if (q && this.repo.setPendingNote(this.session.bankIdAt(this.session.index), q.id, !this.currentNote())) {
          this.noteTick++;
        }
      })
    Row({ space: 4 }) {
      Text(this.session.isCurrentFavorited() ? '★' : '☆')
        .fontSize(15)
        .fontColor(this.session.isCurrentFavorited() ? this.themeColors().AMBER : this.themeColors().TEXT_SUB)
      Text(this.session.isCurrentFavorited() ? '已收藏' : '收藏')
        .fontSize(15)
        .fontColor(this.session.isCurrentFavorited() ? this.themeColors().AMBER : this.themeColors().TEXT_SUB)
    }
      .alignItems(VerticalAlign.Center)
      .height(36)
      .padding({ left: 6, right: 6 })
      .accessibilityGroup(true)
      .accessibilityText(this.session.isCurrentFavorited() ? '取消收藏当前题目' : '收藏当前题目')
      .onClick((): void => {
        this.session.toggleCurrentFavorite();
        this.bump();
      })
  }

  @Builder
  extraActions() {
    if (this.repo.settings.practiceSlashEnabled && this.session.canSlashCurrent(true)) {
      Text('✂ 斩题')
        .fontSize(13)
        .fontColor(this.themeColors().RED)
        .onClick((): void => {
          this.session.slashCurrent();
          this.syncTextMirrors();
          this.resetAiIfQuestionChanged(true);
          this.bump();
        })
    }
    if (this.repo.settings.practiceQuickEditEnabled) {
      Text('✎ 编辑')
        .fontSize(13)
        .fontColor(this.themeColors().PRIMARY)
        .onClick((): void => {
          const question = this.session.currentQuestion();
          if (question === null) {
            return;
          }
          this.editStem = question.question;
          this.editAnswer = question.answer.join('');
          this.editAnalysis = question.analysis;
          this.editOptions = question.options.map((option: Option): Option =>
            new Option(option.key, option.text, option.analysis));
          this.showQuickEdit = true;
        })
    }
  }

  @Builder
  questionHeader() {
    Column({ space: 2 }) {
      Row({ space: 6 }) {
        TypeBadge({ type: this.currentQuestionType() })
        Text(`第 ${this.session.index + 1}/${this.session.questions.length} 题`)
          .fontSize(14)
          .fontColor(this.themeColors().TEXT_SUB)
        Blank()
        if (this.headerVp >= 326) {
          this.noteAndFavorite()
        }
        if (this.headerVp >= 456) {
          this.extraActions()
        }
      }.width('100%')
      if (this.headerVp < 326) {
        Row({ space: 6 }) {
          this.noteAndFavorite()
        }.width('100%').justifyContent(FlexAlign.End)
      }
      if (this.headerVp < 456 && (this.repo.settings.practiceQuickEditEnabled ||
        (this.repo.settings.practiceSlashEnabled && this.session.canSlashCurrent(true)))) {
        Row({ space: 12 }) {
          this.extraActions()
        }.width('100%').justifyContent(FlexAlign.End).padding({ top: 4, bottom: 4, right: 6 })
      }
    }
    .width('100%')
    .onAreaChange((_before: Area, area: Area): void => {
      this.headerVp = Number(area.width);
    })
  }

  private currentQuestionType(): string {
    const question = this.session.currentQuestion();
    return question !== null ? question.type : QuestionType.SINGLE;
  }

  @Builder
  questionContent(displayOptions: PracticeDisplayOption[]) {
    if (this.session.questions.length > 0) {
      ForEach(this.session.questions, (question: Question, index: number) => {
        if (index === this.session.index) {
          Column({ space: 14 }) {
            this.stemBlock(question);
            this.answerArea(question, displayOptions);
            this.resultBlock(question, displayOptions);
            this.aiPanel(displayOptions);
          }
          .width('100%')
          .padding(this.themeColors().PAPER_SURFACE === undefined ? 0 : 14)
          .backgroundColor(this.themeColors().PAPER_SURFACE ?? Color.Transparent)
          .borderRadius(14)
        }
      }, (question: Question, index: number): string => this.session.sessionKeyAt(index) !== null
        ? this.session.sessionKeyAt(index) as string : question.id)
    }
  }

  @Builder
  aiProfileSheet() {
    AiProfileList({ profiles: this.repo.aiProfiles.data.profiles, activeId: this.aiSelectedProfile.id,
      onSelect: (id: string): void => {
        try {
          this.repo.aiProfiles.select(id);
          this.aiSelectedProfile = this.repo.aiProfiles.current();
        } catch (err) {
          this.getUIContext().getPromptAction().showToast({ message: (err as Error).message });
        }
        this.showAiProfiles = false;
      } }).padding(16)
  }

  /** M8：单题 AI 分析 + 问 AI（对齐 Android SingleQuestionAiAnalysisPanel/FreeAskPanel） */
  @Builder
  aiPanel(displayOptions: PracticeDisplayOption[]) {
    if (this.canShowAiPanels()) {
      Column({ space: 10 }) {
        if (this.aiSelectedProfile.id.length > 0) {
          Row({ space: 8 }) {
            Text(this.aiSelectedProfile.name).fontSize(14).fontColor(this.themeColors().PRIMARY)
              .fontWeight(FontWeight.Medium).layoutWeight(1).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
            Text(this.aiSelectedProfile.provider).fontSize(12).fontColor(this.themeColors().TEXT_SUB)
            Text('⌄').fontSize(16).fontColor(this.themeColors().PRIMARY)
          }.width('100%').height(42).padding({ left: 14, right: 14 }).borderRadius(12)
          .backgroundColor(this.themeColors().PRIMARY_SOFT)
          .onClick((): void => { this.showAiProfiles = true; })
          .bindSheet($$this.showAiProfiles, this.aiProfileSheet, { height: SheetSize.MEDIUM,
            title: { title: '切换 AI 配置' }, backgroundColor: this.themeColors().BG })
        }
        Row() {
          PillButton({
            label: this.aiQuestionLoading ? 'AI 分析中'
              : (this.aiQuestionAnalysis !== null ? '重新分析本题' : 'AI 分析本题'),
            primary: false, grow: true, isEnabled: !this.aiQuestionLoading,
            onTap: (): void => {
              this.runSingleQuestionAiAnalysis();
            }
          })
        }
        .width('100%')
        if (this.aiQuestionLoading) {
          AiReasoningLine({ reasoning: this.aiQuestionReasoning, waitingText: 'AI 正在分析当前题目…' })
        }
        if (this.aiQuestionError.length > 0) {
          InfoNotice({ text: `AI 分析失败：${this.aiQuestionError}`, warning: true })
        }
        if (this.aiQuestionAnalysis !== null) {
          AiSingleAnalysisCard({
            suggestedAnswer: this.aiQuestionAnalysis.suggestedAnswer,
            hasLocalMatch: this.aiQuestionAnalysis.matchesLocalAnswer !== null,
            matchesLocal: this.aiQuestionAnalysis.matchesLocalAnswer === true,
            analysisText: this.aiQuestionAnalysis.analysis,
            confidence: this.aiQuestionAnalysis.confidence,
            needsReview: this.aiQuestionAnalysis.needsReview,
            warning: this.aiQuestionAnalysis.warning,
            sourceModel: this.aiQuestionAnalysis.sourceModel,
            cacheNote: this.aiAnalysisCacheNote,
            optionAnalyses: this.aiQuestionAnalysis.optionAnalyses,
            displayOptions: displayOptions
          })
        }

        if (this.freeAskHistory.length > 0) {
          Column({ space: 8 }) {
            Row({ space: 8 }) {
              Text(`问 AI 记录（${this.freeAskHistory.length}）`)
                .fontSize(15)
                .fontWeight(FontWeight.Medium)
                .fontColor(this.themeColors().TEXT)
              Blank()
              Text(this.freeAskHistoryCollapsed ? '展开' : '收起')
                .fontSize(13)
                .fontColor(this.themeColors().PRIMARY)
                .padding({ left: 8, top: 4, bottom: 4 })
                .onClick((): void => {
                  this.freeAskHistoryCollapsed = !this.freeAskHistoryCollapsed;
                })
            }
            .width('100%')
            if (!this.freeAskHistoryCollapsed) {
              ForEach(this.freeAskHistory, (turn: AiQuestionTurn) => {
                AiTurnCard({
                  prompt: turn.prompt,
                  reply: turn.reply,
                  sourceModel: turn.sourceModel,
                  orderNote: formatDisplayOrderDiffNote(turn.displayOrder, displayOptions),
                  pendingHint: !this.freeAskLoading
                })
              }, (turn: AiQuestionTurn): string =>
                `${turn.id}-${turn.reply.length}-${turn.displayOrder}`)
            }
          }
          .width('100%')
          .alignItems(HorizontalAlign.Start)
        }
        if (this.freeAskLoading) {
          if (this.freeAskStream.length > 0) {
            Text(formatLatexDisplay(this.freeAskStream).slice(-400))
              .fontSize(12)
              .fontColor(this.themeColors().TEXT_SUB)
              .backgroundColor(this.themeColors().PRIMARY_SOFT)
              .borderRadius(10)
              .padding(12)
              .maxLines(8)
              .textOverflow({ overflow: TextOverflow.Ellipsis })
              .width('100%')
          } else {
            InfoNotice({ text: 'AI 正在思考中，请稍候。', warning: false })
          }
        }
        if (this.freeAskError.length > 0) {
          InfoNotice({ text: `提问失败：${this.freeAskError}`, warning: true })
        }
        if (!this.freeAskComposerOpen) {
          Row() {
            PillButton({
              label: this.freeAskHistory.length > 0 ? '继续追问' : '问 AI',
              primary: false,
              grow: true,
              onTap: (): void => {
                this.freeAskComposerOpen = true;
              }
            })
          }
          .width('100%')
        } else {
          Row({ space: 8 }) {
            TextInput({ text: this.freeAskInput, placeholder: '追问当前题目…' })
              .fontSize(14)
              .layoutWeight(1)
              .enabled(!this.freeAskLoading)
              .onChange((value: string): void => {
                this.freeAskInput = value;
              })
            PillButton({
              label: this.freeAskLoading ? '…' : '发送',
              primary: true,
              isEnabled: !this.freeAskLoading && this.freeAskInput.trim().length > 0,
              onTap: (): void => {
                this.runFreeAsk();
              }
            })
          }
          .width('100%')
          Row() {
            Text('收起输入')
              .fontSize(12)
              .fontColor(this.themeColors().TEXT_SUB)
              .padding({ top: 2, bottom: 2, right: 8 })
              .onClick((): void => {
                this.freeAskComposerOpen = false;
              })
          }
          .width('100%')
        }
      }
      .width('100%')
    }
  }

  @Builder
  stemBlock(question: Question) {
    Column({ space: 10 }) {
      // Android 答题主视图不展示题库题号（question.number），只保留题型/进度 chip
      Text(question.question.length > 0 ? formatLatexDisplay(question.question) : '（无题干）')
        .fontSize(this.repo.settings.questionFontSizeSp())
        .lineHeight(this.repo.settings.questionLineHeightSp())
        .fontColor(this.themeColors().TEXT)
        .width('100%')
      ForEach(question.images, (image: QuestionImage) => {
        Image('file://' + image.localPath)
          .width('100%')
          .height(220)
          .objectFit(ImageFit.Contain)
          .borderRadius(10)
          .backgroundColor(this.themeColors().MUTED)
      }, (image: QuestionImage): string => image.id)
    }
    .width('100%')
  }

  @Builder
  answerArea(question: Question, displayOptions: PracticeDisplayOption[]) {
    Column({ space: 10 }) {
      if (question.type === QuestionType.SINGLE || question.type === QuestionType.MULTIPLE ||
        question.type === QuestionType.JUDGE) {
        this.choiceOptions(question, displayOptions);
      } else if (this.isRecite()) {
        InfoNotice({ text: '背题模式下直接查看参考答案和解析。', warning: false })
      } else if (question.type === QuestionType.BLANK && hasStructuredAnswers(question)) {
        ForEach(question.blankAnswers, (_blanks: string[], blankIndex: number) => {
          Row({ space: 10 }) {
            Text(`第 ${blankIndex + 1} 空`)
              .fontSize(14)
              .fontColor(this.themeColors().TEXT_SUB)
              .width(56)
            TextInput({
              text: blankIndex < this.blankAnswers.length ? this.blankAnswers[blankIndex] : '',
              placeholder: '输入答案'
            })
              .fontSize(15)
              .layoutWeight(1)
              .enabled(!this.isSubmittedNow())
              .onChange((value: string): void => {
                this.session.updateBlankAnswer(blankIndex, value);
              })
          }
          .width('100%')
        }, (_blanks: string[], blankIndex: number): string => `blank-${blankIndex}`)
      } else {
        if (this.isSubmittedNow()) {
          Text(this.textAnswer.length > 0 ? this.textAnswer : '（未作答）')
            .fontSize(15)
            .fontColor(this.themeColors().TEXT)
            .padding(12)
            .backgroundColor(this.themeColors().MUTED)
            .borderRadius(10)
            .width('100%')
        } else {
          TextArea({ text: this.textAnswer, placeholder: question.type === QuestionType.BLANK ? '输入答案' : '输入你的回答' })
            .fontSize(15)
            .height(96)
            .width('100%')
            .onChange((value: string): void => {
              this.textAnswer = value;
              this.session.updateTextAnswer(value);
            })
        }
      }
    }
    .width('100%')
  }

  @Builder
  choiceOptions(question: Question, displayOptions: PracticeDisplayOption[]) {
    Column({ space: this.repo.settings.compactOptionsEnabled ? 8 : 10 }) {
      ForEach(displayOptions, (option: PracticeDisplayOption) => {
        ChoiceCard({
          label: option.displayKey,
          text: option.text,
          selected: this.isSelectedKey(option),
          state: this.optionState(option, question, this.isSubmittedNow() || this.isRecite()),
          fontSize: this.repo.settings.optionFontSizeSp(),
          lineHeight: this.repo.settings.optionLineHeightSp(),
          optionAnalysis: this.isRecite() || this.hasRevealedPracticeResult() ? option.analysis : '',
          onTap: (): void => {
            this.onOptionTap(option);
          }
        })
      }, (option: PracticeDisplayOption): string => option.displayKey + option.originalKey)
    }
    .width('100%')
  }

  @Builder
  resultBlock(question: Question, displayOptions: PracticeDisplayOption[]) {
    if (this.isRecite()) {
      AnswerResultBlock({ showVerdict: false, title: '参考答案', body: this.resultAnswerText(question, displayOptions) })
      if (question.analysis.length > 0) {
        AnswerResultBlock({ showVerdict: false, title: '总解析', body: question.analysis })
      }
    } else if (this.session.lastResult !== null && this.hasRevealedPracticeResult()) {
      AnswerResultBlock({
        correct: this.session.lastResult.correct,
        showVerdict: this.session.lastResult.autoScored,
        title: `正确答案：${this.resultAnswerText(question, displayOptions)}`,
        body: this.resultUserAnswerText(question, displayOptions)
      })
      if (question.analysis.length > 0) {
        AnswerResultBlock({ showVerdict: false, title: '总解析', body: question.analysis })
      }
    }
  }

  @Builder
  wideSheet() {
    this.sheetGrid()
    Text(this.tick >= 0 ? `已答 ${this.session.answeredCount()}　正确 ${this.session.autoScoredCorrectCount()}` : '')
      .fontSize(12)
      .fontColor(this.themeColors().TEXT_SUB)
  }

  @Builder
  sheetGrid() {
    Grid() {
      ForEach(this.tick >= 0 ? this.session.questions : [], (_question: Question, index: number) => {
        GridItem() {
          Text(`${index + 1}`)
            .fontSize(15)
            .fontColor(this.tick >= 0 ? this.sheetGridColor(index) : this.themeColors().TEXT)
            .backgroundColor(this.tick >= 0 ? this.sheetGridBg(index) : this.themeColors().CARD)
            .borderRadius(10)
            .width('100%')
            .constraintSize({ maxWidth: 40 })
            .height(40)
            .textAlign(TextAlign.Center)
            .border({
              width: this.tick >= 0 && index === this.session.index ? 2 : 1,
              color: this.tick >= 0 && index === this.session.index ? this.themeColors().PRIMARY : this.themeColors().BORDER
            })
            .onClick((): void => {
              this.session.goToQuestion(index);
              this.syncTextMirrors();
              this.resetAiIfQuestionChanged();
              this.showSheet = false;
              this.bump();
            })
        }
      }, (_question: Question, index: number): string => `sheet-${index}`)
    }
    .columnsTemplate('1fr '.repeat(this.isWide ? this.wideColumns : 6).trim())
    .columnsGap(8)
    .rowsGap(8)
    .scrollBar(this.isWide ? BarState.Off : BarState.Auto)
    .width('100%')
  }

  @Builder
  bottomActions() {
    Column({ space: 10 }) {
      if (this.session.mode === PRACTICE_MODE_BATCH && !this.session.batchSubmitted && !this.isRecite()) {
        Row() {
          PillButton({
            label: `提交本组（已答 ${this.session.draftAnsweredCount()}/${this.session.batchIndexes().length}）`,
            primary: true, emphasize: true, isEnabled: true,
            onTap: (): void => {
              this.session.submitBatch();
              this.syncTextMirrors();
              this.resetAiIfQuestionChanged(true);
              this.bump();
            }, grow: true })
        }
        .width('100%')
      } else if (!this.isRecite() &&
        !(this.session.mode === PRACTICE_MODE_BATCH && this.session.batchSubmitted)) {
        Row({ space: 10 }) {
          if (this.session.isEditingAnswer()) {
            PillButton({
              label: '取消修改', primary: false, isEnabled: true,
              onTap: (): void => { this.toggleAnswerEdit(); }, grow: true })
          } else {
            PillButton({
              label: '查看解析', primary: false, isEnabled: true,
              onTap: (): void => {
                this.submitCurrent(false);
              }, grow: true })
          }
          PillButton({
            label: this.isSubmittedNow() ? '修改答案' : '提交答案',
            primary: !this.isSubmittedNow(), emphasize: true, isEnabled: true,
            onTap: (): void => {
              if (this.isSubmittedNow()) {
                this.toggleAnswerEdit();
              } else {
                this.submitCurrent();
              }
            }, grow: true })
        }
        .width('100%')
      }
      Row({ space: 10 }) {
        PillButton({
          label: '上一题', primary: false,
          isEnabled: this.canGoPrev(),
          onTap: (): void => {
            this.goPrev();
          }, grow: true })
        PillButton({
          label: this.nextButtonLabel(), primary: false, isEnabled: this.canGoNext(),
          onTap: (): void => {
            this.goNext();
          }, grow: true })
      }
      .width('100%')
      if (this.session.mode === PRACTICE_MODE_BATCH && this.session.batchSubmitted) {
        Row() {
          PillButton({
            label: this.session.canStartNextBatchGroup()
            ? `进入下一组（第 ${this.session.batchGroupNumber() + 1}/${this.session.batchGroupCount()} 组）`
            : '完成练习',
          primary: true, isEnabled: true,
          onTap: (): void => {
            if (this.session.canStartNextBatchGroup()) {
              this.session.startNextBatchGroup();
              this.syncTextMirrors();
              this.resetAiIfQuestionChanged(true);
              this.bump();
            } else {
              this.completePractice(false);
            }
          }, grow: true })
        }
        .width('100%')
      }
      if (!this.isRecite() && this.session.mode === PRACTICE_MODE_INSTANT && this.unsubmittedCount() > 0 &&
        this.session.index >= this.session.questions.length - 1) {
        Row() {
          PillButton({
            label: `补答未提交（${this.unsubmittedCount()}）`, primary: true, isEnabled: true,
            onTap: (): void => {
              const next = this.session.unsubmittedQuestionIndexes()[0];
              if (next !== undefined) {
                this.session.goToQuestion(next);
                this.syncTextMirrors();
                this.resetAiIfQuestionChanged();
                this.bump();
              }
            }, grow: true })
        }
        .width('100%')
      }
    }
    .width('100%')
    .padding({ left: 16, right: 16, top: 8, bottom: 8 })
  }

  @Builder
  sheetBuilder() {
    Column({ space: 12 }) {
      Text('答题卡')
        .fontSize(16)
        .fontWeight(FontWeight.Medium)
      Row({ space: 12 }) {
        Text('■ 正确').fontSize(12).fontColor(this.themeColors().GREEN)
        Text('■ 错误').fontSize(12).fontColor(this.themeColors().RED)
        Text('■ 已答未交').fontSize(12).fontColor(this.themeColors().PRIMARY)
        Text('■ 主观题').fontSize(12).fontColor(this.themeColors().AMBER)
      }
      Scroll() {
        this.sheetGrid()
      }
      .layoutWeight(1)
      Column() {
        PillButton({
          label: '收起', primary: false, isEnabled: true,
          onTap: (): void => {
            this.showSheet = false;
          }
        })
      }
      .margin({ bottom: 16 })
    }
    .padding(16)
    .width('100%')
    .height('100%')
  }

  @Builder
  quickEditBuilder() {
    Scroll() {
      Column({ space: 12 }) {
        Text('快速编辑本题')
          .fontSize(16)
          .fontWeight(FontWeight.Medium)
        Text('题干')
          .fontSize(13)
          .fontColor(this.themeColors().TEXT_SUB)
        TextArea({ text: this.editStem, placeholder: '题干' })
          .height(96)
          .onChange((value: string): void => {
            this.editStem = value;
          })
        Text('答案（选择题填字母，多选用空格或逗号分隔）')
          .fontSize(13)
          .fontColor(this.themeColors().TEXT_SUB)
        TextInput({ text: this.editAnswer, placeholder: '答案' })
          .onChange((value: string): void => {
            this.editAnswer = value;
          })
        if (this.currentQuestionType() === QuestionType.SINGLE || this.currentQuestionType() === QuestionType.MULTIPLE) {
          ForEach(this.editOptions, (option: Option, index: number) => {
            Column({ space: 4 }) {
              Text(`${option.key}. ${option.text}`)
                .fontSize(13)
                .fontColor(this.themeColors().TEXT_SUB)
                .width('100%')
              TextArea({ text: option.analysis, placeholder: `${option.key} 项解析` })
                .height(64)
                .onChange((value: string): void => {
                  this.editOptions[index] = new Option(option.key, option.text, value);
                })
            }
            .width('100%')
          }, (option: Option): string => option.key)
        }
        Text('总解析')
          .fontSize(13)
          .fontColor(this.themeColors().TEXT_SUB)
        TextArea({ text: this.editAnalysis, placeholder: '总解析' })
          .height(80)
          .onChange((value: string): void => {
            this.editAnalysis = value;
          })
        Row({ space: 10 }) {
          PillButton({
            label: '取消', primary: false, isEnabled: true,
            onTap: (): void => {
              this.showQuickEdit = false;
            }, grow: true })
          PillButton({
            label: '保存', primary: true, isEnabled: true,
            onTap: (): void => {
              this.saveQuickEdit();
            }, grow: true })
        }
        .width('100%')
      }
      .padding(16)
      .width('100%')
    }
    .width('100%')
    .height('100%')
  }
}
