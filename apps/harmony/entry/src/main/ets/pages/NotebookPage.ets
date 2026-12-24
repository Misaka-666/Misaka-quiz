import { Option, Question, QuestionImage, QuestionType } from '../domain/Models';
import { formatJudgeAnswer } from '../importer/model/JudgeAnswer';
import { expectedAnswerText, hasStructuredAnswers } from '../importer/model/MultiBlankSupport';
import { noteKey, noteRows, NoteRow } from '../state/PendingNotes';
import { QuizRepository } from '../state/QuizRepository';
import { matchesListQuestion, searchTokens } from '../state/QuestionSearch';
import { formatLatexDisplay } from '../state/LatexDisplayFormatter';
import { QuizListSearch } from './common/QuizListSearch';
import { ReviewListSource } from './common/ReviewListSource';
import { AiSingleQuestionPanel } from './common/AiSingleQuestionPanel';
import { MisakaColors, OptionAnalysisText, PillButton, typeLabel } from './common/QuizWidgets';

@Entry
@Component
struct NotebookPage {
  @StorageProp('quizThemeMode') themeMode: string = 'light';
  private rows: NoteRow[] = [];
  private visibleRows: ReviewListSource<NoteRow> = new ReviewListSource<NoteRow>();
  private listScroller: Scroller = new Scroller();
  private tokens: string[] = [];
  @State searchCount: number = -1;
  @State total: number = 0;
  @State selectedKey: string = '';
  @State revision: number = 0;
  private repo: QuizRepository = QuizRepository.getInstance();

  private colors(): MisakaColors {
    return MisakaColors.forMode(this.themeMode);
  }

  private refresh(): void {
    this.rows = noteRows(this.repo.pendingNotes, this.repo.banks);
    this.total = this.rows.length;
    this.filterNotes();
  }

  private filterNotes(): void {
    const visible = this.tokens.length ? this.rows.filter((row: NoteRow): boolean =>
      matchesListQuestion(row.question, this.tokens, row.bankPosition)) : this.rows;
    this.searchCount = this.tokens.length ? visible.length : -1;
    this.visibleRows.update(visible);
    if (this.selectedKey && !visible.some((row: NoteRow): boolean => noteKey(row.entry) === this.selectedKey)) {
      this.selectedKey = '';
    }
  }

  aboutToAppear(): void {
    this.refresh();
    this.repo.onNotesReloaded = (): void => {
      this.revision++;
      this.refresh();
    };
  }

  aboutToDisappear(): void {
    this.repo.onNotesReloaded = (): void => {};
  }

  onBackPress(): boolean {
    if (!this.selectedKey) { return false; }
    this.getUIContext().getFocusController().clearFocus();
    this.selectedKey = '';
    return true;
  }

  private answer(q: Question): string {
    if (q.type === QuestionType.JUDGE) { return formatJudgeAnswer(q.answer, q.options) || '未识别答案'; }
    if (hasStructuredAnswers(q)) { return expectedAnswerText(q.blankAnswers); }
    return q.answer.join(' / ') || '未识别答案';
  }

  @Builder
  source(row: NoteRow) {
    Row({ space: 10 }) {
      Text(typeLabel(row.question.type)).fontSize(13).fontColor(this.colors().PRIMARY)
        .padding({ left: 8, right: 8, top: 3, bottom: 3 }).backgroundColor(this.colors().PRIMARY_SOFT).borderRadius(6)
      Text(row.bankName).fontSize(13).fontColor(this.colors().TEXT_SUB)
        .layoutWeight(1).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
    }.width('100%')
  }

  @Builder
  details(row: NoteRow) {
    Column({ space: 12 }) {
      Scroll() {
        Column({ space: 12 }) {
          Column({ space: 14 }) {
            this.source(row)
            Text(formatLatexDisplay(row.title())).fontSize(16).lineHeight(25)
              .fontWeight(FontWeight.Medium).fontColor(this.colors().TEXT).width('100%')
            ForEach(row.question.images, (picture: QuestionImage) => {
              Image('file://' + picture.localPath).width('100%').height(220).objectFit(ImageFit.Contain)
                .backgroundColor(this.colors().MUTED).borderRadius(10)
            }, (picture: QuestionImage): string => picture.id)
            ForEach(row.question.options, (option: Option) => {
              Column({ space: 4 }) {
                Text(`${option.key}. ${formatLatexDisplay(option.text)}`).fontSize(16).lineHeight(24).width('100%').fontColor(this.colors().TEXT)
                OptionAnalysisText({ reason: option.analysis })
              }.width('100%')
            }, (option: Option): string => option.key)
            Text('正确答案：' + formatLatexDisplay(this.answer(row.question))).width('100%').fontSize(16)
              .fontColor(this.colors().PRIMARY).fontWeight(FontWeight.Medium)
            if (row.question.analysis.trim()) {
              Text('总解析：' + formatLatexDisplay(row.question.analysis)).width('100%').fontSize(16).lineHeight(25).fontColor(this.colors().TEXT)
            }
          }.width('100%').padding(16).backgroundColor(this.colors().CARD).borderRadius(14)
          AiSingleQuestionPanel({
            bankId: row.entry.bankId,
            bankName: row.bankName,
            question: row.question,
            allowInteractive: this.repo.settings.aiSingleQuestionAnalysisEnabled,
            panelTick: this.revision
          })
        }.width('100%')
      }.width('100%').layoutWeight(1).align(Alignment.Top)
      Row() {
        PillButton({ label: '完成笔记', primary: true, grow: true, onTap: (): void => {
          this.getUIContext().getFocusController().clearFocus();
          if (this.repo.setPendingNote(row.entry.bankId, row.entry.questionId, false)) {
            this.selectedKey = '';
            this.refresh();
          }
        } })
      }.width('100%')
    }.width('100%').height('100%').backgroundColor(this.colors().BG)
  }

  build() {
    Column() {
      Row({ space: 12 }) {
        Text('‹ 返回').fontSize(16).fontColor(this.colors().PRIMARY)
          .onClick((): void => {
            if (!this.onBackPress()) { this.getUIContext().getRouter().back(); }
          })
        Text('笔记本').fontSize(20).fontWeight(FontWeight.Bold).fontColor(this.colors().TEXT)
        Blank()
        Text(`待做 ${this.total} 题`).fontSize(13).fontColor(this.colors().TEXT_SUB)
      }.width('100%').padding({ top: 16, bottom: 16 })
      QuizListSearch({ resultCount: this.searchCount, onQuery: (query: string): void => {
        this.tokens = searchTokens(query);
        this.filterNotes();
        if (this.total > 0 && this.searchCount !== 0) { this.listScroller.scrollEdge(Edge.Top); }
      } }).visibility(this.selectedKey ? Visibility.None : Visibility.Visible)
      Stack({ alignContent: Alignment.Top }) {
        if (this.searchCount === 0) {
          Text('没有找到相关题目').fontSize(16).fontColor(this.colors().TEXT_SUB).margin({ top: 40 })
        } else if (this.total === 0) {
          Text('暂无待做笔记').fontSize(16).fontColor(this.colors().TEXT_SUB).margin({ top: 40 })
        } else {
          // 隐藏列表时保留滚动位置，详情独立滚动，不切换练习。
          List({ space: 12, scroller: this.listScroller }) {
            LazyForEach(this.visibleRows, (item: NoteRow) => {
              ListItem() {
                Column({ space: 10 }) {
                  this.source(item)
                  Text(formatLatexDisplay(item.title())).fontSize(16).lineHeight(24).fontColor(this.colors().TEXT)
                    .maxLines(3).textOverflow({ overflow: TextOverflow.Ellipsis }).width('100%')
                }.width('100%').padding(14).backgroundColor(this.colors().CARD).borderRadius(14)
                .onClick((): void => {
                  this.getUIContext().getFocusController().clearFocus();
                  this.selectedKey = noteKey(item.entry);
                })
              }
            }, (item: NoteRow): string => this.revision + '/' + noteKey(item.entry))
          }.width('100%').height('100%').visibility(this.selectedKey ? Visibility.Hidden : Visibility.Visible)
          if (this.selectedKey) {
            ForEach(this.visibleRows.entries.filter((row: NoteRow): boolean => noteKey(row.entry) === this.selectedKey),
              (detail: NoteRow) => {
                this.details(detail)
              }, (detail: NoteRow): string => this.revision + '/' + noteKey(detail.entry))
          }
        }
      }.width('100%').layoutWeight(1)
    }.width('100%').height('100%').padding({ left: 16, right: 16, bottom: 16 }).backgroundColor(this.colors().BG)
  }
}
