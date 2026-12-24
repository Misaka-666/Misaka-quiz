import { AiMarkdownBlock, AiMarkdownCell, AiMarkdownRow, AiMarkdownRun } from '../../ai/AiAnswerMarkdown';
import { MisakaColors } from './QuizWidgets';

@Component
export struct AiAnswerMarkdownView {
  @Prop blocks: AiMarkdownBlock[] = [];
  @Prop bodyTone: string = 'sub';
  @Prop blockSpace: number = 8;
  @StorageProp('quizThemeMode') themeMode: string = 'light';
  @State viewportWidth: number = 0;

  private themeColors(): MisakaColors {
    return MisakaColors.forMode(this.themeMode);
  }

  private bodyColor(): ResourceColor {
    return this.bodyTone === 'text' ? this.themeColors().TEXT : this.themeColors().TEXT_SUB;
  }

  private bodyLineHeight(): number {
    return this.bodyTone === 'text' ? 24 : 22;
  }

  private headingFontSize(level: number): number {
    if (level === 1 || level === 2) {
      return 16;
    }
    if (level === 3) {
      return 15;
    }
    return 14;
  }

  private runKey(run: AiMarkdownRun): string {
    return `${run.id}-${run.bold ? 'b' : ''}${run.italic ? 'i' : ''}${run.strike ? 's' : ''}${run.code ? 'c' : ''}-${run.text.length}`;
  }

  @Builder
  private runsText(runs: AiMarkdownRun[], forceBold: boolean, fontSize: number, textColor: ResourceColor) {
    Text() {
      ForEach(runs, (run: AiMarkdownRun) => {
        Span(run.text)
          .fontWeight(run.bold || forceBold ? FontWeight.Bold : FontWeight.Normal)
          .fontStyle(run.italic ? FontStyle.Italic : FontStyle.Normal)
          .decoration({
            type: run.strike ? TextDecorationType.LineThrough : TextDecorationType.None,
            color: textColor
          })
          .fontFamily(run.code ? 'monospace' : 'HarmonyOS Sans')
          .textBackgroundStyle({
            color: run.code ? this.themeColors().MUTED : Color.Transparent,
            radius: run.code ? 4 : 0
          })
      }, (run: AiMarkdownRun): string => this.runKey(run))
    }
    .fontSize(fontSize)
    .lineHeight(this.bodyLineHeight())
    .fontColor(textColor)
    .width('100%')
  }

  @Builder
  private table(rows: AiMarkdownRow[]) {
    Scroll() {
      Column() {
        ForEach(rows, (row: AiMarkdownRow) => {
          Row() {
            ForEach(row.cells, (cell: AiMarkdownCell) => {
              Column() {
                this.runsText(cell.runs, row.id === 0, 14, row.id === 0 ? this.themeColors().TEXT : this.bodyColor())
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

  @Builder
  private codeBlock(block: AiMarkdownBlock) {
    Column({ space: 4 }) {
      if (block.codeLang.length > 0) {
        Text(block.codeLang)
          .fontSize(11)
          .fontColor(this.themeColors().TEXT_TERTIARY)
          .width('100%')
      }
      Scroll() {
        Text(block.runs.length > 0 ? block.runs[0].text : '')
          .fontSize(13)
          .lineHeight(20)
          .fontFamily('monospace')
          .fontColor(this.themeColors().TEXT)
      }
      .width('100%')
      .align(Alignment.TopStart)
      .scrollable(ScrollDirection.Horizontal)
      .scrollBar(BarState.Auto)
    }
    .alignItems(HorizontalAlign.Start)
    .width('100%')
    .padding(10)
    .borderRadius(10)
    .backgroundColor(this.themeColors().MUTED)
  }

  @Builder
  private mathBlock(block: AiMarkdownBlock) {
    Scroll() {
      Text(block.runs.length > 0 ? block.runs[0].text : '')
        .fontSize(14)
        .lineHeight(22)
        .fontColor(this.themeColors().TEXT)
    }
    .width('100%')
    .align(Alignment.TopStart)
    .scrollable(ScrollDirection.Horizontal)
    .scrollBar(BarState.Auto)
    .padding({ left: 12, right: 12, top: 10, bottom: 10 })
    .borderRadius(10)
    .backgroundColor(this.themeColors().MUTED)
  }

  build() {
    Column({ space: this.blockSpace }) {
      ForEach(this.blocks, (block: AiMarkdownBlock) => {
        if (block.kind === 'divider') {
          Divider()
            .color(this.themeColors().BORDER)
            .strokeWidth(1)
            .margin({ top: 2, bottom: 2 })
            .width('100%')
        } else if (block.kind === 'table' && block.rows.length > 0) {
          this.table(block.rows)
        } else if (block.kind === 'code') {
          this.codeBlock(block)
        } else if (block.kind === 'math') {
          this.mathBlock(block)
        } else if (block.kind === 'blockquote') {
          Column() {
            this.runsText(block.runs, false, 14, this.themeColors().TEXT_SUB)
          }
          .alignItems(HorizontalAlign.Start)
          .width('100%')
          .padding({ left: 10, top: 4, bottom: 4, right: 6 })
          .border({ width: { left: 3 }, color: this.themeColors().PRIMARY })
        } else if (block.kind === 'list') {
          Row({ space: 8 }) {
            Text(block.marker)
              .fontSize(14)
              .lineHeight(this.bodyLineHeight())
              .fontColor(this.bodyColor())
            Column() {
              this.runsText(block.runs, false, 14, this.bodyColor())
            }
            .alignItems(HorizontalAlign.Start)
            .layoutWeight(1)
          }
          .alignItems(VerticalAlign.Top)
          .padding({ left: block.indent * 14 })
          .width('100%')
        } else if (block.kind === 'heading') {
          this.runsText(block.runs, true, this.headingFontSize(block.headingLevel), this.themeColors().TEXT)
        } else {
          this.runsText(block.runs, false, 14, this.bodyColor())
        }
      }, (block: AiMarkdownBlock): string => block.key)
    }
    .alignItems(HorizontalAlign.Start)
    .width('100%')
    .onAreaChange((_previous: Area, current: Area): void => {
      this.viewportWidth = Number(current.width);
    })
  }
}
