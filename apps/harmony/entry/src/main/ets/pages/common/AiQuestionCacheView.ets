/**
 * 单题 AI 参考分析与「问 AI」历史问答共享视图（供练习页与收藏夹/错题本翻看弹层共用）。
 */
import { Option, Question, QuestionImage, QuestionType } from '../../domain/Models';
import { formatJudgeAnswer, resolveJudgeOption } from '../../importer/model/JudgeAnswer';
import { expectedAnswerText, hasStructuredAnswers } from '../../importer/model/MultiBlankSupport';
import { formatLatexDisplay } from '../../state/LatexDisplayFormatter';
import { PracticeDisplayOption, practiceDisplayOptions } from '../../state/OptionShuffle';
import { parseAiAnalysisMarkdown, parseAiAnswerMarkdown } from '../../ai/AiAnswerMarkdown';
import { AiSingleQuestionCache } from '../../ai/AiSingleQuestionCache';
import {
  AiQuestionTurn, SingleQuestionAiLoadResult, SingleQuestionAiSummary,
  formatDisplayOrderDiffNote, formatFallbackAnalysisNote
} from '../../ai/AiSingleQuestionCacheCodec';
import { aiConfidenceLabel } from '../../ai/AiSuggestions';
import { AiOptionAnalysis, optionAnalysisForKey } from '../../ai/AiTypes';
import { AiAnswerMarkdownView } from './AiAnswerMarkdownView';
import {
  InfoNotice, MisakaColors, OptionAnalysisText, PillButton, StatusChip, TypeBadge
} from './QuizWidgets';

export function aiCacheSummaryLabel(summary: SingleQuestionAiSummary): string {
  if (summary.hasAnalysis && summary.askCount > 0) {
    return `AI 记录（解析 + ${summary.askCount} 问）`;
  }
  if (summary.hasAnalysis) {
    return '查看 AI 解析';
  }
  if (summary.askCount > 0) {
    return `查看问 AI（${summary.askCount}）`;
  }
  return '';
}

@Component
export struct AiSingleAnalysisCard {
  @StorageProp('quizThemeMode') themeMode: string = 'light';
  @Prop suggestedAnswer: string = '';
  @Prop hasLocalMatch: boolean = false;
  @Prop matchesLocal: boolean = false;
  @Prop analysisText: string = '';
  @Prop confidence: string = 'MEDIUM';
  @Prop needsReview: boolean = false;
  @Prop warning: string = '';
  @Prop sourceModel: string = '';
  @Prop cacheNote: string = '';
  @Prop optionAnalyses: AiOptionAnalysis[] = [];
  @Prop displayOptions: PracticeDisplayOption[] = [];

  private themeColors(): MisakaColors {
    return MisakaColors.forMode(this.themeMode);
  }

  build() {
    Column({ space: 8 }) {
      Row({ space: 10 }) {
        Text('AI 参考分析')
          .fontSize(15)
          .fontWeight(FontWeight.Medium)
          .fontColor(this.themeColors().TEXT)
        Blank()
        StatusChip({ label: aiConfidenceLabel(this.confidence), tone: 'primary' })
      }
      .width('100%')

      if (this.sourceModel.length > 0) {
        Text(this.sourceModel)
          .fontSize(12)
          .fontColor(this.themeColors().TEXT_SUB)
      }
      if (this.cacheNote.length > 0) {
        Text(this.cacheNote)
          .fontSize(12)
          .fontColor(this.themeColors().PRIMARY)
          .backgroundColor(this.themeColors().PRIMARY_SOFT)
          .borderRadius(8)
          .padding({ left: 10, right: 10, top: 6, bottom: 6 })
          .width('100%')
      }
      Text(`参考答案：${formatLatexDisplay(this.suggestedAnswer)}`)
        .fontSize(14)
        .fontColor(this.themeColors().TEXT)
        .width('100%')
      if (this.hasLocalMatch) {
        Text(this.matchesLocal ? '与题库答案：一致' : '与题库答案：可能不一致，建议人工确认')
          .fontSize(12)
          .fontColor(this.matchesLocal ? this.themeColors().PRIMARY : this.themeColors().RED)
          .width('100%')
      }
      if (this.needsReview) {
        Text('需要人工确认')
          .fontSize(12)
          .fontWeight(FontWeight.Medium)
          .fontColor(this.themeColors().RED)
          .width('100%')
      }
      ForEach(this.displayOptions, (option: PracticeDisplayOption) => {
        if (optionAnalysisForKey(this.optionAnalyses, option.displayKey).length > 0) {
          Column({ space: 3 }) {
            Text(`${option.displayKey}. ${formatLatexDisplay(option.text)}`)
              .fontSize(14)
              .fontColor(this.themeColors().TEXT)
              .width('100%')
            OptionAnalysisText({ reason: optionAnalysisForKey(this.optionAnalyses, option.displayKey) })
          }
          .width('100%')
        }
      }, (option: PracticeDisplayOption): string => option.displayKey)
      if (this.analysisText.trim().length > 0) {
        Divider().color(this.themeColors().BORDER).strokeWidth(1).margin({ top: 8 })
        Text('总解析')
          .fontSize(15)
          .fontWeight(600)
          .fontColor(this.themeColors().PRIMARY)
        AiAnswerMarkdownView({
          blocks: parseAiAnalysisMarkdown(this.analysisText),
          bodyTone: 'text',
          blockSpace: 10
        })
      }
      if (this.warning.length > 0) {
        Text(`提示：${formatLatexDisplay(this.warning)}`)
          .fontSize(12)
          .fontColor(this.themeColors().RED)
          .width('100%')
      }
      Text('AI 结果仅供参考，不会自动修改题库答案或解析。')
        .fontSize(12)
        .fontColor(this.themeColors().TEXT_TERTIARY)
        .margin({ top: 6 })
        .width('100%')
    }
    .padding(14)
    .borderRadius(14)
    .backgroundColor(this.themeColors().CARD)
    .width('100%')
    .alignItems(HorizontalAlign.Start)
  }
}

@Component
export struct AiTurnCard {
  @StorageProp('quizThemeMode') themeMode: string = 'light';
  @Prop prompt: string = '';
  @Prop reply: string = '';
  @Prop sourceModel: string = '';
  @Prop orderNote: string = '';
  @Prop pendingHint: boolean = true;
  @Prop pendingHintText: string = '暂无完整回答记录，可在练习页继续追问。';

  private themeColors(): MisakaColors {
    return MisakaColors.forMode(this.themeMode);
  }

  build() {
    Column({ space: 6 }) {
      Text(formatLatexDisplay(this.prompt))
        .fontSize(14)
        .fontWeight(FontWeight.Medium)
        .fontColor(this.themeColors().TEXT)
        .width('100%')
      if (this.orderNote.length > 0) {
        Text(this.orderNote)
          .fontSize(11)
          .fontColor(this.themeColors().TEXT_TERTIARY)
          .width('100%')
      }
      if (this.reply.length > 0) {
        if (this.sourceModel.length > 0) {
          Text(this.sourceModel)
            .fontSize(12)
            .fontColor(this.themeColors().TEXT_SUB)
        }
        AiAnswerMarkdownView({ blocks: parseAiAnswerMarkdown(this.reply) })
      } else if (this.pendingHint) {
        Text(this.pendingHintText)
          .fontSize(12)
          .fontColor(this.themeColors().TEXT_TERTIARY)
          .width('100%')
      }
    }
    .padding(14)
    .borderRadius(14)
    .backgroundColor(this.themeColors().CARD)
    .width('100%')
    .alignItems(HorizontalAlign.Start)
  }
}

@Component
export struct AiQuestionCacheSheet {
  @StorageProp('quizThemeMode') themeMode: string = 'light';
  @Prop filesDir: string = '';
  @Prop bankId: string = '';
  @Prop bankName: string = '';
  @Prop question: Question = new Question('', QuestionType.SINGLE, '');
  @Prop @Watch('reloadCache') sheetTick: number = 0;
  onClose: () => void = (): void => {};

  @State private displayOptions: PracticeDisplayOption[] = [];
  @State private analysisResult: SingleQuestionAiLoadResult | null = null;
  @State private cacheNote: string = '';
  @State private turns: AiQuestionTurn[] = [];

  private themeColors(): MisakaColors {
    return MisakaColors.forMode(this.themeMode);
  }

  aboutToAppear(): void {
    this.reloadCache();
  }

  private reloadCache(): void {
    if (this.question.id.length === 0 || this.bankId.length === 0) {
      this.displayOptions = [];
      this.analysisResult = null;
      this.cacheNote = '';
      this.turns = [];
      return;
    }
    const display = practiceDisplayOptions(this.question, false, 0, '');
    const loaded = AiSingleQuestionCache.loadWithFallback(
      this.filesDir, this.bankId, this.question, display, []
    );
    this.displayOptions = display;
    this.analysisResult = loaded;
    this.cacheNote = loaded !== null
      ? formatFallbackAnalysisNote(this.question, display, loaded, [], true)
      : '';
    this.turns = AiSingleQuestionCache.historyForQuestion(this.filesDir, this.bankId, this.question);
  }

  private correctAnswerText(): string {
    if (this.question.type === QuestionType.JUDGE) {
      return formatJudgeAnswer(this.question.answer, this.question.options) || '未识别答案';
    }
    if (hasStructuredAnswers(this.question)) {
      return expectedAnswerText(this.question.blankAnswers);
    }
    const text = this.question.answer.join(' / ');
    return text.length > 0 ? text : '未识别答案';
  }

  private isOptionCorrect(option: PracticeDisplayOption): boolean {
    if (this.question.type === QuestionType.JUDGE) {
      return resolveJudgeOption(this.question.answer, this.question.options)?.key === option.originalKey;
    }
    return this.question.answer.some((value: string): boolean =>
      value.trim().toUpperCase() === option.originalKey.trim().toUpperCase());
  }

  build() {
    Column({ space: 12 }) {
      Row({ space: 8 }) {
        Text('AI 解析与问 AI 记录')
          .fontSize(17)
          .fontWeight(FontWeight.Bold)
          .fontColor(this.themeColors().TEXT)
      }
      .width('100%')
      .padding({ top: 4, right: 44 })

      Scroll() {
        Column({ space: 12 }) {
          Column({ space: 8 }) {
            Row({ space: 6 }) {
              TypeBadge({ type: this.question.type })
              if (this.bankName.length > 0) {
                StatusChip({ label: this.bankName })
              }
              if (this.question.number.trim().length > 0) {
                StatusChip({ label: `第 ${this.question.number.trim()} 题` })
              }
            }
            .width('100%')

            Text(this.question.question.trim().length > 0 ? formatLatexDisplay(this.question.question) : '（无题干）')
              .fontSize(15)
              .lineHeight(22)
              .fontWeight(FontWeight.Medium)
              .fontColor(this.themeColors().TEXT)
              .width('100%')

            ForEach(this.question.images, (image: QuestionImage) => {
              Image('file://' + image.localPath)
                .width('100%')
                .height(180)
                .objectFit(ImageFit.Contain)
                .borderRadius(10)
                .backgroundColor(this.themeColors().MUTED)
            }, (image: QuestionImage): string => image.id)

            ForEach(this.displayOptions, (option: PracticeDisplayOption) => {
              Text(`${option.displayKey}. ${formatLatexDisplay(option.text)}`)
                .fontSize(13)
                .lineHeight(20)
                .fontColor(this.isOptionCorrect(option) ? this.themeColors().GREEN : this.themeColors().TEXT_SUB)
                .fontWeight(this.isOptionCorrect(option) ? FontWeight.Medium : FontWeight.Normal)
                .width('100%')
            }, (option: PracticeDisplayOption): string => `preview-${option.displayKey}-${option.originalKey}`)

            Text(`正确答案：${formatLatexDisplay(this.correctAnswerText())}`)
              .fontSize(13)
              .fontWeight(FontWeight.Medium)
              .fontColor(this.themeColors().PRIMARY)
              .width('100%')
          }
          .padding(14)
          .borderRadius(14)
          .backgroundColor(this.themeColors().CARD)
          .width('100%')
          .alignItems(HorizontalAlign.Start)

          if (this.analysisResult !== null) {
            AiSingleAnalysisCard({
              suggestedAnswer: this.analysisResult.analysis.suggestedAnswer,
              hasLocalMatch: this.analysisResult.analysis.matchesLocalAnswer !== null,
              matchesLocal: this.analysisResult.analysis.matchesLocalAnswer === true,
              analysisText: this.analysisResult.analysis.analysis,
              confidence: this.analysisResult.analysis.confidence,
              needsReview: this.analysisResult.analysis.needsReview,
              warning: this.analysisResult.analysis.warning,
              sourceModel: this.analysisResult.analysis.sourceModel,
              cacheNote: this.cacheNote,
              optionAnalyses: this.analysisResult.analysis.optionAnalyses,
              displayOptions: this.displayOptions
            })
          }

          if (this.turns.length > 0) {
            Column({ space: 8 }) {
              Text(`问 AI 记录（${this.turns.length}）`)
                .fontSize(15)
                .fontWeight(FontWeight.Medium)
                .fontColor(this.themeColors().TEXT)
                .width('100%')
              ForEach(this.turns, (turn: AiQuestionTurn) => {
                AiTurnCard({
                  prompt: turn.prompt,
                  reply: turn.reply,
                  sourceModel: turn.sourceModel,
                  orderNote: formatDisplayOrderDiffNote(turn.displayOrder, this.displayOptions),
                  pendingHint: true
                })
              }, (turn: AiQuestionTurn): string => `sheet-${turn.id}-${turn.reply.length}`)
            }
            .width('100%')
            .alignItems(HorizontalAlign.Start)
          }

          if (this.analysisResult === null && this.turns.length === 0) {
            InfoNotice({ text: '本题暂无已保存的 AI 解析或问 AI 记录。', warning: false })
          }
        }
        .constraintSize({ maxWidth: 680 })
        .width('100%')
        .padding({ bottom: 8 })
      }
      .layoutWeight(1)
      .scrollBar(BarState.Off)
      .width('100%')

      Row() {
        PillButton({ label: '关闭', primary: false, grow: true, isEnabled: true, onTap: (): void => {
          this.onClose();
        } })
      }
      .constraintSize({ maxWidth: 680 })
      .width('100%')
    }
    .padding(16)
    .width('100%')
    .height('100%')
  }
}
