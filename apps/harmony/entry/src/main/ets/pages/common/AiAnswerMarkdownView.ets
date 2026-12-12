import { AiMarkdownBlock, AiMarkdownCell, AiMarkdownRow, AiMarkdownRun } from '../../ai/AiAnswerMarkdown';
import { MisakaColors } from './QuizWidgets';

@Component
export struct AiAnswerMarkdownView {
  @Prop blocks: AiMarkdownBlock[] = [];
  @StorageProp('quizThemeMode') themeMode: string = 'light';
  @State viewportWidth: number = 0;

  private themeColors(): MisakaColors {
    return MisakaColors.forMode(this.themeMode);
  }

  @Builder
  private runsText(runs: AiMarkdownRun[], bold: boolean) {
    Text() {
      ForEach(runs, (run: AiMarkdownRun) => {
        Span(run.text)
          .fontWeight(run.bold || bold ? FontWeight.Bold : FontWeight.Normal)
      }, (run: AiMarkdownRun): string => run.id.toString())
    }
    .fontSize(14)
    .lineHeight(22)
    .fontColor(bold ? this.themeColors().TEXT : this.themeColors().TEXT_SUB)
  }

  @Builder
  private table(rows: AiMarkdownRow[]) {
    Scroll() {
      Column() {
        ForEach(rows, (row: AiMarkdownRow) => {
          Row() {
            ForEach(row.cells, (cell: AiMarkdownCell) => {
              Column() {
                this.runsText(cell.runs, row.id === 0)
              }
              .alignItems(HorizontalAlign.Start)
              .layoutWeight(1)
              .padding({ left: 8, right: 8, top: 5, bottom: 5 })
            }, (cell: AiMarkdownCell): string => cell.id.toString())
          }
          .alignItems(VerticalAlign.Top)
          .width('100%')
          .backgroundColor(row.id === 0 ? this.themeColors().PRIMARY_SOFT : this.themeColors().CARD)
          .border({ width: { bottom: 1 }, color: this.themeColors().BORDER })
        }, (row: AiMarkdownRow): string => row.id.toString())
      }
      .width(Math.max(this.viewportWidth, rows[0].cells.length * 112))
    }
    .width('100%')
    .align(Alignment.TopStart)
    .scrollable(ScrollDirection.Horizontal)
    .scrollBar(BarState.Auto)
  }

  build() {
    Column({ space: 8 }) {
      ForEach(this.blocks, (block: AiMarkdownBlock) => {
        if (block.rows.length > 0) {
          this.table(block.rows)
        } else if (block.marker.length > 0) {
          Row({ space: 8 }) {
            Text(block.marker)
              .fontSize(14)
              .lineHeight(22)
              .fontColor(this.themeColors().TEXT_SUB)
            Column() {
              this.runsText(block.runs, false)
            }
            .alignItems(HorizontalAlign.Start)
            .layoutWeight(1)
          }
          .alignItems(VerticalAlign.Top)
          .width('100%')
        } else {
          this.runsText(block.runs, block.heading)
        }
      }, (block: AiMarkdownBlock): string => block.id.toString())
    }
    .alignItems(HorizontalAlign.Start)
    .width('100%')
    .onAreaChange((_previous: Area, current: Area): void => {
      this.viewportWidth = Number(current.width);
    })
  }
}
