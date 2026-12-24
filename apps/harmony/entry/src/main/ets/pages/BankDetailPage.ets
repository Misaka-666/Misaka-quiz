/**
 * M4 题库详情 — 题目浏览（点击看全题）/斩题恢复/设为当前。
 */
import { router } from '@kit.ArkUI';
import { common } from '@kit.AbilityKit';
import { picker } from '@kit.CoreFileKit';
import { util } from '@kit.ArkTS';
import { QuizRepository } from '../state/QuizRepository';
import { matchesListQuestion, searchTokens } from '../state/QuestionSearch';
import { questionKeyOf } from '../state/WrongBookOps';
import { QuizListSearch } from './common/QuizListSearch';
import { ReviewListSource } from './common/ReviewListSource';
import { Question, QuizBank, QuestionType, QuestionImage, Option } from '../domain/Models';
import { resolveJudgeOption } from '../importer/model/JudgeAnswer';
import type { HandbookQuestion } from '../importer/HandbookIndex';
import {
  HandbookArchive, HandbookImportPreview, HANDBOOK_INDEX_FILE, MAX_HANDBOOK_BYTES, parseHandbookArchive
} from '../importer/HandbookImport';
import { readUriBytes } from '../importer/ImportDecoder';
import { hasStructuredAnswers } from '../importer/model/MultiBlankSupport';
import { formatLatexDisplay } from '../state/LatexDisplayFormatter';
import { MisakaColors, TypeBadge, PillButton, InfoNotice, OptionAnalysisText } from './common/QuizWidgets';

@Entry
@Component
struct BankDetailPage {

  @StorageProp('quizThemeMode') themeMode: string = 'light';

  private themeColors(): MisakaColors {
    return MisakaColors.forMode(this.themeMode);
  }
  private repo: QuizRepository = QuizRepository.getInstance();
  private handbookArchive: HandbookArchive | null = null;
  private handbookIndex: Record<string, HandbookQuestion> = {};
  private pickerRequest: number = 0;
  @State tick: number = 0;
  @State bankId: string = '';
  @State previewIndex: number = -1;
  @State showPreview: boolean = false;
  private indices: ReviewListSource<number> = new ReviewListSource<number>();
  private listScroller: Scroller = new Scroller();
  private tokens: string[] = [];
  @State searchCount: number = -1;
  @State slashed: Question[] = [];
  @State showHandbookPreview: boolean = false;
  @State handbookSummary: string = '';
  @State canMergeHandbook: boolean = false;
  @State handbookStatus: string = '';
  @State handbookWarning: boolean = false;

  private bank(): QuizBank | null {
    return this.repo.banks.find((item): boolean => item.id === this.bankId) ?? null;
  }

  private refreshQuestions(): void {
    const bank = this.bank();
    if (!bank) { return; }
    const indices: number[] = [];
    const slashed: Question[] = [];
    const slashedKeys = new Set<string>();
    for (const entry of this.repo.slashedQuestions) {
      if (entry.bankId === bank.id) { slashedKeys.add(entry.questionKey); }
    }
    for (let i = 0; i < bank.questions.length; i++) {
      const question = bank.questions[i];
      if (!matchesListQuestion(question, this.tokens, i + 1)) { continue; }
      indices.push(i);
      if (slashedKeys.size > 0 && slashedKeys.has(questionKeyOf(question))) { slashed.push(question); }
    }
    this.searchCount = this.tokens.length ? indices.length : -1;
    this.indices.update(indices);
    this.slashed = slashed;
  }

  aboutToAppear(): void {
    const params = router.getParams() as Record<string, string>;
    if (params !== null && params !== undefined && typeof params['bankId'] === 'string') {
      this.bankId = params['bankId'];
    }
    this.refreshQuestions();
  }

  aboutToDisappear(): void {
    this.pickerRequest += 1;
    this.handbookArchive = null;
  }

  private describeHandbook(preview: HandbookImportPreview): string {
    const lines = [
      `可新增 ${preview.added.length} 次作答，其中 ${preview.wrong} 次答错。重复 ${preview.duplicates} 次。`
    ];
    if (preview.unmatched.length > 0) {
      lines.push(`未在此题库匹配到的手册题号（${preview.unmatched.length} 题）\n${preview.unmatched.join('、')}`);
    }
    if (preview.ambiguous.length > 0) {
      lines.push(`题目或选项匹配有歧义的手册题号（${preview.ambiguous.length} 题）\n${preview.ambiguous.join('、')}`);
    }
    if (preview.missing > 0) {
      lines.push(`缺少有效明细，跳过 ${preview.missing} 次作答。`);
    }
    if (preview.added.length === 0 && preview.duplicates === 0 &&
      preview.unmatched.length === 0 && preview.ambiguous.length === 0 && preview.missing === 0) {
      lines.push('存档中没有已提交的作答。');
    }
    return lines.join('\n\n');
  }

  private async pickHandbookArchive(): Promise<void> {
    const request = ++this.pickerRequest;
    this.handbookStatus = '';
    try {
      const context = this.getUIContext().getHostContext() as common.UIAbilityContext;
      const filePicker = new picker.DocumentViewPicker(context);
      const options: picker.DocumentSelectOptions = { fileSuffixFilters: ['.json'], maxSelectNumber: 1 };
      const uris = await filePicker.select(options);
      if (request !== this.pickerRequest || uris.length === 0) { return; }
      const bytes = readUriBytes(uris[0], MAX_HANDBOOK_BYTES);
      if (bytes === null || bytes.byteLength === 0) {
        throw new Error('无法读取存档。请选择不超过 20 MB 的完整 JSON 文件。');
      }
      const archive = parseHandbookArchive(util.TextDecoder.create('utf-8').decodeToString(new Uint8Array(bytes)));
      const indexBytes = context.resourceManager.getRawFileContentSync(HANDBOOK_INDEX_FILE);
      const index = JSON.parse(util.TextDecoder.create('utf-8').decodeToString(indexBytes)) as
        Record<string, HandbookQuestion>;
      const preview = this.repo.previewHandbookRecords(this.bankId, archive, index);
      this.handbookArchive = archive;
      this.handbookIndex = index;
      this.canMergeHandbook = preview.added.length > 0;
      this.handbookSummary = this.describeHandbook(preview);
      this.showHandbookPreview = true;
    } catch (err) {
      if (request !== this.pickerRequest) { return; }
      this.handbookStatus = err instanceof Error ? err.message : '读取手册存档失败。';
      this.handbookWarning = true;
    }
  }

  private mergeHandbookArchive(): void {
    const archive = this.handbookArchive;
    if (archive === null) { return; }
    this.showHandbookPreview = false;
    this.handbookArchive = null;
    try {
      const result = this.repo.importHandbookRecords(this.bankId, archive, this.handbookIndex);
      this.handbookStatus = `已新增 ${result.added.length} 次作答，错题本计入 ${result.wrong} 次错答。跳过 ${result.duplicates} 次重复作答。`;
      this.handbookWarning = false;
    } catch (err) {
      this.handbookStatus = err instanceof Error ? err.message : '合并手册做题记录失败。';
      this.handbookWarning = true;
    }
  }

  private referenceAnswer(question: Question): string {
    if (hasStructuredAnswers(question)) {
      return question.blankAnswers.map((blanks: string[]): string => blanks[0]).join(' / ');
    }
    return question.answer.join(' / ');
  }

  build() {
    Column() {
      Row({ space: 12 }) {
        Text('‹ 返回')
          .fontSize(16)
          .onClick((): void => {
            router.back();
          })
        Text(this.bank()?.name ?? '题库详情')
          .fontSize(18)
          .fontWeight(FontWeight.Bold)
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
          .layoutWeight(1)
        if (this.tick >= 0 && this.bank() !== null && this.bankId !== this.repo.activeBankId) {
          Text('设为当前')
            .fontSize(14)
            .fontColor(this.themeColors().PRIMARY)
            .onClick((): void => {
              this.repo.setActiveBank(this.bankId);
              this.tick += 1;
            })
        }
      }
      .width('100%')
      .padding(16)

      QuizListSearch({ resultCount: this.searchCount, onQuery: (query: string): void => {
        this.tokens = searchTokens(query);
        this.refreshQuestions();
        this.listScroller.scrollEdge(Edge.Top);
      } }).padding({ left: 16, right: 16 })
      List({ space: 10, scroller: this.listScroller }) {
        if (this.bank() !== null && this.searchCount < 0) {
          ListItem() {
            Row() {
              PillButton({ label: '合并手册做题记录', primary: false, onTap: (): void => {
                this.pickHandbookArchive();
              } })
            }
            .width('100%')
            .bindSheet($$this.showHandbookPreview, this.handbookPreviewSheet(), {
              backgroundColor: this.themeColors().PAPER_SURFACE,
              height: SheetSize.LARGE, dragBar: true
            })
          }
          if (this.handbookStatus.length > 0) {
            ListItem() { InfoNotice({ text: this.handbookStatus, warning: this.handbookWarning }) }
          }
          ListItem() {
            InfoNotice({ text: `${this.bank()?.questions.length ?? 0} 题  分组「${this.bank()?.groupName ?? ''}」` +
              (this.slashed.length > 0 ? `  已斩 ${this.slashed.length} 题` : ''), warning: false })
          }
        } else if (this.searchCount === 0) {
          ListItem() { InfoNotice({ text: '没有找到相关题目' }) }
        }
        LazyForEach(this.indices, (original: number) => {
          ListItem() {
            this.questionRow((this.bank() as QuizBank).questions[original], original)
          }
        }, (original: number): string => (this.bank() as QuizBank).questions[original].id)
        if (this.slashed.length > 0) {
          ListItem() {
            Text('已斩题目（可恢复）').fontSize(14).fontWeight(FontWeight.Medium).margin({ top: 8 })
          }
          ForEach(this.slashed, (question: Question) => {
            ListItem() { this.slashedRow(question) }
          }, (question: Question): string => `slashed-${question.id}`)
        }
      }
      .padding({ left: 16, right: 16, bottom: 24 })
      .width('100%')
      .layoutWeight(1)
    }
    .width('100%')
    .height('100%')
    .backgroundColor(this.themeColors().BG)
    .bindSheet($$this.showPreview, this.previewSheet(), {
      backgroundColor: this.themeColors().PAPER_SURFACE,
      height: SheetSize.LARGE,
      dragBar: true
    })
  }

  @Builder
  handbookPreviewSheet() {
    Column({ space: 16 }) {
      Text('合并预防医学手册记录')
        .fontSize(20)
        .fontWeight(FontWeight.Bold)
        .width('100%')
      Text(`目标题库 · ${this.bank()?.name ?? ''}`)
        .fontSize(14)
        .fontColor(this.themeColors().TEXT_SUB)
        .width('100%')
      Scroll() {
        Text(this.handbookSummary)
          .fontSize(15)
          .width('100%')
      }
      .align(Alignment.TopStart)
      .layoutWeight(1)
      .width('100%')
      Row({ space: 10 }) {
        PillButton({ label: this.canMergeHandbook ? '取消' : '关闭', primary: false, onTap: (): void => {
          this.showHandbookPreview = false;
          this.handbookArchive = null;
        } })
        if (this.canMergeHandbook) {
          PillButton({ label: '确认合并', primary: true, onTap: (): void => { this.mergeHandbookArchive(); } })
        }
      }
      .width('100%')
      .justifyContent(FlexAlign.End)
    }
    .padding(20)
    .width('100%')
    .height('100%')
    .backgroundColor(this.themeColors().BG)
  }

  @Builder
  questionRow(question: Question, index: number) {
    Row({ space: 10 }) {
      Text(question.number.trim() || String(index + 1))
        .fontSize(13)
        .fontColor(this.themeColors().TEXT_SUB)
        .width(32)
      TypeBadge({ type: question.type })
      Text(formatLatexDisplay(question.question))
        .fontSize(14)
        .fontColor(this.themeColors().TEXT)
        .maxLines(2)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
        .layoutWeight(1)
      Text('›')
        .fontSize(16)
        .fontColor(this.themeColors().TEXT_SUB)
    }
    .padding(12)
    .backgroundColor(this.themeColors().CARD)
    .borderRadius(12)
    .width('100%')
    .onClick((): void => {
      this.getUIContext().getFocusController().clearFocus();
      this.previewIndex = index;
      this.showPreview = true;
    })
  }

  @Builder
  slashedRow(question: Question) {
    Row({ space: 10 }) {
      Text(formatLatexDisplay(question.question))
        .fontSize(13)
        .fontColor(this.themeColors().TEXT_SUB)
        .maxLines(1)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
        .layoutWeight(1)
      PillButton({ label: '恢复', primary: false, isEnabled: true, onTap: (): void => {
        const bank = this.bank();
        if (bank !== null) {
          this.repo.restoreSlashed(bank.id, question);
          this.refreshQuestions();
        }
      } })
    }
    .padding(10)
    .backgroundColor(this.themeColors().MUTED)
    .borderRadius(10)
    .width('100%')
  }

  @Builder
  previewSheet() {
    Scroll() {
      Column({ space: 12 }) {
        if (this.bank() !== null && this.previewIndex >= 0 && this.previewIndex < (this.bank() as QuizBank).questions.length) {
          this.previewDetail((this.bank() as QuizBank).questions[this.previewIndex])
        }
      }
      .padding(16)
      .width('100%')
    }
    .width('100%')
    .height('100%')
  }

  @Builder
  previewDetail(question: Question) {
    Column({ space: 12 }) {
      Row({ space: 8 }) {
        TypeBadge({ type: question.type })
        if (question.number.length > 0) {
          Text(question.number)
            .fontSize(12)
            .fontColor(this.themeColors().TEXT_SUB)
        }
      }
      Text(formatLatexDisplay(question.question))
        .fontSize(18)
        .lineHeight(26)
        .width('100%')
      ForEach(question.images, (image: QuestionImage) => {
        Image('file://' + image.localPath)
          .width('100%')
          .height(240)
          .objectFit(ImageFit.Contain)
          .borderRadius(10)
          .backgroundColor(this.themeColors().MUTED)
      }, (image: QuestionImage): string => image.id)
      ForEach(question.options, (option: Option) => {
        Row({ space: 8 }) {
          Text(option.key)
            .fontSize(14)
            .fontWeight(FontWeight.Medium)
            .fontColor((question.type === QuestionType.JUDGE
              ? resolveJudgeOption(question.answer, question.options)?.key === option.key
              : question.answer.some((value): boolean => value.toUpperCase() === option.key.toUpperCase()))
              ? this.themeColors().GREEN : this.themeColors().TEXT)
          Column({ space: 4 }) {
            Text(formatLatexDisplay(option.text))
              .fontSize(15)
              .width('100%')
            OptionAnalysisText({ reason: option.analysis })
          }
          .layoutWeight(1)
        }
        .alignItems(VerticalAlign.Top)
        .width('100%')
      }, (option: Option): string => `${question.id}-${option.key}`)
      Text(`答案：${formatLatexDisplay(this.referenceAnswer(question))}`)
        .fontSize(15)
        .fontColor(this.themeColors().GREEN)
        .width('100%')
      if (question.analysis.trim().length > 0) {
        Text('总解析')
          .fontSize(14)
          .fontWeight(FontWeight.Medium)
        Text(formatLatexDisplay(question.analysis))
          .fontSize(14)
          .lineHeight(22)
          .width('100%')
      }
    }
    .width('100%')
  }
}
