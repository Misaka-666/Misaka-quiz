import { AppSettings, KEY_QUESTION_SHEET_RATIO } from '../../state/AppSettings';
import { QuizRepository } from '../../state/QuizRepository';
import { MisakaColors } from './QuizWidgets';
import {
  CLOSED_HANDLE_X, dragSheetWidth, restoreSheetWidth, settleSheetWidth, sheetColumnCount, sheetScrollOffset,
  SHEET_DEFAULT_WIDTH, SHEET_MIN_WIDTH
} from './QuestionSplitLayout';

@Component
export struct QuestionSplit {
  @BuilderParam sheetContent: () => void;
  @BuilderParam questionContent: () => void;
  @Link columnCount: number;
  private settings: AppSettings = QuizRepository.getInstance().settings;
  @StorageProp('quizThemeMode') themeMode: string = 'light';
  @State private sheetWidth: number = SHEET_DEFAULT_WIDTH;
  @State private dragging: boolean = false;
  private totalWidth: number = 0;
  private startWidth: number = 0;
  private sheetScroller: Scroller = new Scroller();
  private gridTop: number = 0;
  private startY: number = 0;
  private pendingY: number = -1;

  private resize(next: number): void {
    this.sheetWidth = next;
    const columns = sheetColumnCount(next);
    if (columns !== this.columnCount) {
      if (this.startY > this.gridTop) {
        this.pendingY = sheetScrollOffset(this.startY, this.gridTop, sheetColumnCount(this.startWidth), columns);
      }
      this.columnCount = columns;
    }
  }

  private restore(): void {
    this.dragging = false;
    this.startY = 0;
    this.pendingY = -1;
    this.resize(restoreSheetWidth(this.totalWidth, this.settings.questionSheetRatio));
  }

  private finish(dx: number): void {
    if (!this.dragging) {
      return;
    }
    this.dragging = false;
    this.resize(settleSheetWidth(this.totalWidth, Math.max(CLOSED_HANDLE_X, this.startWidth) + dx));
    if (this.sheetWidth === this.startWidth) {
      return;
    }
    const ratio = this.sheetWidth / this.totalWidth;
    this.settings.questionSheetRatio = ratio;
    this.settings.putNumber(KEY_QUESTION_SHEET_RATIO, ratio).catch((): void => {
      console.warn('答题卡宽度未能保存');
    });
  }

  build() {
    Stack({ alignContent: Alignment.Start }) {
      Row() {
        // 收起时只裁剪外框，避免题号挤成一列或滚动容器被销毁。
        Stack({ alignContent: Alignment.Start }) {
          Scroll(this.sheetScroller) {
            Column({ space: 10 }) {
              Text('答题卡')
                .fontSize(14)
                .fontWeight(FontWeight.Medium)
                .onAreaChange((_before: Area, title: Area): void => {
                  this.gridTop = 12 + Number(title.height) + 10;
                })
              this.sheetContent()
            }
            .width('100%')
            .padding(12)
            .onAreaChange((): void => {
              if (this.pendingY >= 0) {
                this.sheetScroller.scrollTo({ xOffset: 0, yOffset: this.pendingY, animation: false });
                this.pendingY = -1;
              }
            })
          }
          .scrollBar(BarState.Off)
          .width(Math.max(SHEET_MIN_WIDTH, this.sheetWidth))
          .height('100%')
        }
        .width(Math.max(CLOSED_HANDLE_X, this.sheetWidth))
        .height('100%')
        .clip(true)
        .visibility(this.sheetWidth === 0 ? Visibility.Hidden : Visibility.Visible)
        Divider()
          .vertical(true)
          .strokeWidth(1)
          .color(MisakaColors.forMode(this.themeMode).BORDER)
          .visibility(this.sheetWidth === 0 ? Visibility.Hidden : Visibility.Visible)
        Column() {
          this.questionContent()
        }
        .layoutWeight(1)
        .height('100%')
      }
      .width('100%')
      .height('100%')

      Stack() {
        Stack() {
          Column()
            .width(2)
            .height(24)
            .borderRadius(1)
            .backgroundColor(Color.White)
        }
        .width(12)
        .height(48)
        .borderRadius(6)
        .backgroundColor(this.dragging ? MisakaColors.forMode(this.themeMode).PRIMARY :
          MisakaColors.forMode(this.themeMode).BORDER)
      }
      .width(40)
      .height(64)
      .offset({ x: Math.max(CLOSED_HANDLE_X, this.sheetWidth) - 20 })
      .accessibilityText(this.sheetWidth === 0 ? '向右拖动展开答题卡' : '左右拖动调整答题卡宽度')
      .gesture(PanGesture({ direction: PanDirection.Horizontal, fingers: 1 })
        .onActionStart((): void => {
          this.startWidth = this.sheetWidth;
          this.startY = this.sheetScroller.currentOffset().yOffset;
          this.dragging = this.totalWidth > 0;
        })
        .onActionUpdate((event: GestureEvent): void => {
          if (this.dragging) {
            this.resize(dragSheetWidth(this.totalWidth, Math.max(CLOSED_HANDLE_X, this.startWidth) + event.offsetX));
          }
        })
        .onActionEnd((event: GestureEvent): void => this.finish(event.offsetX))
        .onActionCancel((): void => this.restore()))
    }
    .width('100%')
    .height('100%')
    .onAreaChange((_before: Area, area: Area): void => {
      const current = Number(area.width);
      if (current > 0 && current !== this.totalWidth) {
        this.totalWidth = current;
        this.restore();
      }
    })
  }
}
