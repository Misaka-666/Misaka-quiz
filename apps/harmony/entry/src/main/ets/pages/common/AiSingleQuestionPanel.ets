/**
 * 交互式单题 AI 解析与「问 AI」多轮追问面板（供笔记本详情等非会话内页面使用）。
 * 与 PracticePage 共用同一本机缓存（single_question_ai_cache.json）与 AI 多配置/用量统计。
 */
import { common } from '@kit.AbilityKit';
import { util } from '@kit.ArkTS';
import { Question, QuestionType } from '../../domain/Models';
import { cloneQuestion } from '../../importer/model/MultiBlankSupport';
import { PracticeDisplayOption, practiceDisplayOptions } from '../../state/OptionShuffle';
import { QuizRepository } from '../../state/QuizRepository';
import { formatLatexDisplay } from '../../state/LatexDisplayFormatter';
import { AiProfile } from '../../ai/AiProfiles';
import { MisakaAiClient } from '../../ai/MisakaAiClient';
import { AiSingleQuestionAnalysis, AiStreamCallback } from '../../ai/AiTypes';
import { aiDisplayQuestionWithAnswer } from '../../ai/AiSuggestions';
import { appendAiReasoningPreview } from '../../ai/AiSse';
import { AiSingleQuestionCache } from '../../ai/AiSingleQuestionCache';
import {
  AiQuestionTurn, displayOptionOrderCode, formatDisplayOrderDiffNote, formatFallbackAnalysisNote,
  isCompleteSingleQuestionAnalysis, singleQuestionAiQuestionKey
} from '../../ai/AiSingleQuestionCacheCodec';
import { AiProfileList } from './AiProfileList';
import { AiSingleAnalysisCard, AiTurnCard } from './AiQuestionCacheView';
import { AiReasoningLine, InfoNotice, MisakaColors, PillButton } from './QuizWidgets';

@Component
export struct AiSingleQuestionPanel {
  @StorageProp('quizThemeMode') themeMode: string = 'light';
  @Prop bankId: string = '';
  @Prop bankName: string = '';
  @Prop question: Question = new Question('', QuestionType.SINGLE, '');
  @Prop allowInteractive: boolean = true;
  @Prop @Watch('onContextChanged') panelTick: number = 0;

  @State private displayOptions: PracticeDisplayOption[] = [];
  @State private aiQuestionAnalysis: AiSingleQuestionAnalysis | null = null;
  @State private aiAnalysisCacheNote: string = '';
  @State private aiQuestionError: string = '';
  @State private aiSelectedProfile: AiProfile = new AiProfile();
  @State private showAiProfiles: boolean = false;
  @State private aiQuestionLoading: boolean = false;
  @State private aiQuestionReasoning: string = '';
  @State private freeAskHistoryCollapsed: boolean = false;
  @State private freeAskComposerOpen: boolean = false;
  @State private freeAskInput: string = '';
  @State private freeAskHistory: AiQuestionTurn[] = [];
  @State private freeAskError: string = '';
  @State private freeAskLoading: boolean = false;
  @State private freeAskStream: string = '';

  private repo: QuizRepository = QuizRepository.getInstance();
  private active: boolean = false;
  private aiStateKey: string = '';
  private aiRequestGeneration: number = 0;
  private removeHistoryListener: () => void = (): void => {};

  private themeColors(): MisakaColors {
    return MisakaColors.forMode(this.themeMode);
  }

  private questionKey(): string {
    if (this.bankId.length === 0 || this.question.id.length === 0) {
      return '';
    }
    return singleQuestionAiQuestionKey(this.bankId, this.question);
  }

  private cacheFilesDir(): string {
    const fromRepo = this.repo.filesDir();
    if (fromRepo.length > 0) {
      return fromRepo;
    }
    const host = this.getUIContext().getHostContext() as common.UIAbilityContext | undefined;
    return host !== undefined ? host.filesDir : '';
  }

  aboutToAppear(): void {
    this.active = true;
    this.aiSelectedProfile = this.repo.aiProfiles.current();
    this.removeHistoryListener = AiSingleQuestionCache.addHistoryListener((changedKey: string): void => {
      if (this.active) {
        this.restoreAskHistory(changedKey);
      }
    });
    this.resetForCurrentQuestion(true);
  }

  aboutToDisappear(): void {
    this.active = false;
    this.aiRequestGeneration += 1;
    this.removeHistoryListener();
    this.removeHistoryListener = (): void => {};
  }

  private onContextChanged(): void {
    if (!this.active) {
      return;
    }
    this.aiSelectedProfile = this.repo.aiProfiles.current();
    const nextKey = this.questionKey();
    if (nextKey !== this.aiStateKey) {
      this.resetForCurrentQuestion(true);
    } else if (!this.aiQuestionLoading && !this.freeAskLoading) {
      this.restoreCachedAi();
    }
  }

  private resetForCurrentQuestion(force: boolean): void {
    const nextKey = this.questionKey();
    if (!force && this.aiStateKey === nextKey) {
      return;
    }
    this.aiStateKey = nextKey;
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
    this.restoreCachedAi();
  }

  private restoreAskHistory(changedKey: string = ''): void {
    const key = this.questionKey();
    if (key.length === 0) {
      if (changedKey.length === 0) {
        this.freeAskHistory = [];
      }
      return;
    }
    if (changedKey.length === 0 || changedKey === key) {
      this.freeAskHistory = AiSingleQuestionCache.history(this.cacheFilesDir(), key);
    }
  }

  private restoreCachedAi(): void {
    if (this.bankId.length === 0 || this.question.id.length === 0) {
      this.displayOptions = [];
      this.aiQuestionAnalysis = null;
      this.aiAnalysisCacheNote = '';
      this.freeAskHistory = [];
      return;
    }
    const display = practiceDisplayOptions(this.question, false, 0, '');
    this.displayOptions = display;
    const loaded = AiSingleQuestionCache.loadWithFallback(
      this.cacheFilesDir(),
      this.bankId,
      this.question,
      display,
      []
    );
    if (loaded !== null) {
      this.aiQuestionAnalysis = loaded.analysis;
      this.aiAnalysisCacheNote = formatFallbackAnalysisNote(this.question, display, loaded, [], true);
    } else {
      this.aiQuestionAnalysis = null;
      this.aiAnalysisCacheNote = '';
    }
    this.restoreAskHistory();
  }

  private runSingleQuestionAiAnalysis(): void {
    if (!this.repo.isAiConfigured()) {
      this.aiQuestionError = '请先在 我的 → AI 设置 中填写 API 地址、API Key 和模型名称。';
      return;
    }
    if (this.aiQuestionLoading || this.bankId.length === 0 || this.question.id.length === 0) {
      return;
    }
    this.aiQuestionLoading = true;
    this.aiQuestionError = '';
    this.aiQuestionReasoning = '';
    const userAnswer: string[] = [];
    const requestKey = this.questionKey();
    const requestGeneration = this.aiRequestGeneration;
    const bankId = this.bankId;
    const bankLabel = this.bankName.length > 0 ? this.bankName : '原题库';
    const displayOptions = this.displayOptions.length > 0
      ? this.displayOptions.slice()
      : practiceDisplayOptions(this.question, false, 0, '');
    const questionSnapshot = cloneQuestion(this.question);
    const cacheFilesDir = this.cacheFilesDir();
    const requestToken = AiSingleQuestionCache.beginRequest(bankId, questionSnapshot, displayOptions, userAnswer);
    const view = aiDisplayQuestionWithAnswer(questionSnapshot, displayOptions, userAnswer);
    MisakaAiClient.analyzeSingleQuestion(this.repo.aiProfiles.connection, view.question, view.userAnswer,
      (chunk: string): void => {
        if (!this.active || requestKey !== this.questionKey() || requestGeneration !== this.aiRequestGeneration) {
          return;
        }
        this.aiQuestionReasoning = appendAiReasoningPreview(this.aiQuestionReasoning, chunk);
      }, this.repo.settings.aiTimeoutSeconds, bankId, bankLabel)
      .then((analysis: AiSingleQuestionAnalysis): void => {
        const valid = isCompleteSingleQuestionAnalysis(analysis);
        if (valid) {
          AiSingleQuestionCache.save(cacheFilesDir, bankId, questionSnapshot, displayOptions, userAnswer,
            analysis, requestToken);
        }
        if (!this.active || requestKey !== this.questionKey() || requestGeneration !== this.aiRequestGeneration) {
          return;
        }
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
        if (!this.active || requestKey !== this.questionKey() || requestGeneration !== this.aiRequestGeneration) {
          return;
        }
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
    if (this.freeAskLoading || this.bankId.length === 0 || this.question.id.length === 0) {
      return;
    }
    const bankId = this.bankId;
    const bankLabel = this.bankName.length > 0 ? this.bankName : '原题库';
    const questionSnapshot = cloneQuestion(this.question);
    const display = this.displayOptions.length > 0
      ? this.displayOptions.slice()
      : practiceDisplayOptions(this.question, false, 0, '');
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
    const requestKey = this.questionKey();
    const requestGeneration = this.aiRequestGeneration;
    const view = aiDisplayQuestionWithAnswer(questionSnapshot, display, []);
    MisakaAiClient.freeAskStreaming(config, view.question, text,
      new AiStreamCallback((): void => {
      }, (cumulative: string): void => {
        if (!this.active || requestKey !== this.questionKey() || requestGeneration !== this.aiRequestGeneration) {
          return;
        }
        this.freeAskStream = cumulative;
      }, (_full: string): void => {
      }), this.repo.settings.aiTimeoutSeconds, bankId, bankLabel)
      .then((full: string): void => {
        const turn = new AiQuestionTurn(id, text, full, config.model, displayOrder);
        const hasReply = full.trim().length > 0;
        const saved = hasReply && AiSingleQuestionCache.saveTurn(filesDir, key, turn);
        if (!this.active || requestKey !== this.questionKey() || requestGeneration !== this.aiRequestGeneration) {
          return;
        }
        if (!hasReply) {
          this.freeAskError = 'AI 未返回有效回答。';
        } else if (!saved) {
          this.freeAskHistory = this.freeAskHistory.map((item: AiQuestionTurn): AiQuestionTurn =>
            item.id === id ? turn : item);
          this.freeAskError = '回答未能保存。';
        }
        this.freeAskStream = '';
        this.freeAskLoading = false;
      })
      .catch((err: Error): void => {
        if (!this.active || requestKey !== this.questionKey() || requestGeneration !== this.aiRequestGeneration) {
          return;
        }
        this.freeAskError = err.message.length > 0 ? err.message : '提问失败，请检查接口配置或网络。';
        this.freeAskStream = '';
        this.freeAskLoading = false;
      });
  }

  private hasContent(): boolean {
    return this.allowInteractive || this.aiQuestionAnalysis !== null || this.freeAskHistory.length > 0 ||
      this.aiQuestionLoading || this.freeAskLoading || this.aiQuestionError.length > 0 || this.freeAskError.length > 0;
  }

  @Builder
  aiProfileSheet() {
    AiProfileList({
      profiles: this.repo.aiProfiles.data.profiles,
      activeId: this.aiSelectedProfile.id,
      onSelect: (id: string): void => {
        try {
          this.repo.aiProfiles.select(id);
          this.aiSelectedProfile = this.repo.aiProfiles.current();
        } catch (err) {
          this.getUIContext().getPromptAction().showToast({ message: (err as Error).message });
        }
        this.showAiProfiles = false;
      }
    }).padding(16)
  }

  build() {
    if (this.hasContent()) {
      Column({ space: 10 }) {
        if (this.allowInteractive && this.aiSelectedProfile.id.length > 0) {
          Row({ space: 8 }) {
            Text(this.aiSelectedProfile.name).fontSize(14).fontColor(this.themeColors().PRIMARY)
              .fontWeight(FontWeight.Medium).layoutWeight(1).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
            Text(this.aiSelectedProfile.provider).fontSize(12).fontColor(this.themeColors().TEXT_SUB)
            Text('⌄').fontSize(16).fontColor(this.themeColors().PRIMARY)
          }.width('100%').height(42).padding({ left: 14, right: 14 }).borderRadius(12)
          .backgroundColor(this.themeColors().PRIMARY_SOFT)
          .onClick((): void => {
            this.getUIContext().getFocusController().clearFocus();
            this.showAiProfiles = true;
          })
          .bindSheet($$this.showAiProfiles, this.aiProfileSheet, {
            height: SheetSize.MEDIUM,
            title: { title: '切换 AI 配置' },
            backgroundColor: this.themeColors().BG,
            onDisappear: (): void => {
              this.showAiProfiles = false;
            }
          })
        }

        if (this.allowInteractive) {
          Row() {
            PillButton({
              label: this.aiQuestionLoading ? 'AI 分析中'
                : (this.aiQuestionAnalysis !== null ? '重新分析本题' : 'AI 分析本题'),
              primary: false,
              grow: true,
              isEnabled: !this.aiQuestionLoading,
              onTap: (): void => {
                this.runSingleQuestionAiAnalysis();
              }
            })
          }
          .width('100%')
        }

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
            displayOptions: this.displayOptions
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
                  orderNote: formatDisplayOrderDiffNote(turn.displayOrder, this.displayOptions),
                  pendingHint: true,
                  pendingHintText: this.allowInteractive ? '暂无完整回答记录，可继续追问。' : '暂无完整回答记录。'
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

        if (this.allowInteractive) {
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
                  this.getUIContext().getFocusController().clearFocus();
                  this.freeAskComposerOpen = false;
                })
            }
            .width('100%')
          }
        }
      }
      .width('100%')
    }
  }
}
