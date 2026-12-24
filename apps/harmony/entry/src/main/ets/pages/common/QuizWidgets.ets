/**
 * M4 共享 UI 组件 — @Component + @Prop（状态可响应；全局 @Builder 按值传参不会随状态刷新，
 * 故所有含动态文案/配色的组件一律用组件形式）。
 */

import { EyeCareColors, ThemeMode } from '../../state/QuizTheme';
import { formatLatexDisplay } from '../../state/LatexDisplayFormatter';

// 深浅色使用原资源。护眼色跟随 AppStorage，浅色与护眼互切时也会刷新。
export class MisakaColors {
  private static system: MisakaColors = new MisakaColors(false);
  private static eyeCare: MisakaColors = new MisakaColors(true);

  private paper: boolean;

  private constructor(paper: boolean) {
    this.paper = paper;
  }

  static forMode(mode: string): MisakaColors {
    return mode === ThemeMode.EyeCare ? MisakaColors.eyeCare : MisakaColors.system;
  }

  get PRIMARY(): ResourceColor { return this.paper ? EyeCareColors.PRIMARY : $r('app.color.misaka_primary'); }
  get PRIMARY_SOFT(): ResourceColor { return this.paper ? EyeCareColors.PRIMARY_SOFT : $r('app.color.misaka_primary_soft'); }
  get ON_BRAND(): ResourceColor { return this.paper ? EyeCareColors.ON_BRAND : $r('app.color.misaka_on_brand'); }
  get ON_BRAND_SUB(): ResourceColor { return this.paper ? EyeCareColors.ON_BRAND_SUB : $r('app.color.misaka_on_brand_sub'); }
  get BG(): ResourceColor { return this.paper ? EyeCareColors.BG : $r('app.color.misaka_bg'); }
  get CARD(): ResourceColor { return this.paper ? EyeCareColors.CARD : $r('app.color.misaka_card'); }
  get TEXT(): ResourceColor { return this.paper ? EyeCareColors.TEXT : $r('app.color.misaka_text'); }
  get TEXT_SUB(): ResourceColor { return this.paper ? EyeCareColors.TEXT_SUB : $r('app.color.misaka_text_sub'); }
  get TEXT_TERTIARY(): ResourceColor { return this.paper ? EyeCareColors.TEXT_TERTIARY : $r('app.color.misaka_text_tertiary'); }
  get TEXT_DISABLED(): ResourceColor { return this.paper ? EyeCareColors.TEXT_DISABLED : $r('app.color.misaka_text_disabled'); }
  get MUTED(): ResourceColor { return this.paper ? EyeCareColors.MUTED : $r('app.color.misaka_muted'); }
  get BORDER(): ResourceColor { return this.paper ? EyeCareColors.BORDER : $r('app.color.misaka_border'); }
  get GREEN(): ResourceColor { return this.paper ? EyeCareColors.GREEN : $r('app.color.misaka_green'); }
  get GREEN_SOFT(): ResourceColor { return this.paper ? EyeCareColors.GREEN_SOFT : $r('app.color.misaka_green_soft'); }
  get RED(): ResourceColor { return this.paper ? EyeCareColors.RED : $r('app.color.misaka_red'); }
  get RED_SOFT(): ResourceColor { return this.paper ? EyeCareColors.RED_SOFT : $r('app.color.misaka_red_soft'); }
  get AMBER(): ResourceColor { return this.paper ? EyeCareColors.AMBER : $r('app.color.misaka_amber'); }
  get AMBER_SOFT(): ResourceColor { return this.paper ? EyeCareColors.AMBER_SOFT : $r('app.color.misaka_amber_soft'); }
  get WARN(): ResourceColor { return this.paper ? EyeCareColors.WARN : $r('app.color.misaka_warn'); }
  get ACCENT_PURPLE(): ResourceColor { return this.paper ? EyeCareColors.ACCENT_PURPLE : $r('app.color.misaka_accent_purple'); }
  get ACTION(): ResourceColor { return this.paper ? EyeCareColors.ACTION : this.PRIMARY; }
  get OPTION(): ResourceColor { return this.paper ? EyeCareColors.MUTED : this.CARD; }
  get PAPER_SURFACE(): ResourceColor | undefined { return this.paper ? EyeCareColors.CARD : undefined; }
}

export const TYPE_LABELS: Record<string, string> = {
  'SINGLE': '单选题', 'MULTIPLE': '多选题', 'JUDGE': '判断题', 'BLANK': '填空题', 'SHORT': '简答题'
};

/** 应用版本标签（与 AppScope/app.json5 versionName 同步 bump） */
export const APP_VERSION_LABEL = 'v0.9.62-harmony';

// 练习和考试在展开竖屏时也用单栏，给题目留出整行宽度。
export const QUESTION_TWO_PANE_QUERY = '(min-width: 540vp) and (orientation: landscape)';

export const TYPE_COMPACT_LABELS: Record<string, string> = {
  'SINGLE': '单选', 'MULTIPLE': '多选', 'JUDGE': '判断', 'BLANK': '填空', 'SHORT': '简答'
};

export function typeLabel(type: string): string {
  return TYPE_LABELS[type] !== undefined ? TYPE_LABELS[type] : '题目';
}

export function formatClockSeconds(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  return `${minutes < 10 ? '0' : ''}${minutes}:${seconds < 10 ? '0' : ''}${seconds}`;
}

function pad2(value: number): string {
  return value < 10 ? `0${value}` : `${value}`;
}

/** MM-dd HH:mm（对齐 Android RecordsScreen.formatRecordTime） */
export function formatShortTimestamp(timestamp: number): string {
  const d = new Date(timestamp);
  return `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** 得分 4 → "4"、4.5 → "4.5"（对齐 Android Double.trimScore） */
export function formatScoreValue(value: number): string {
  return value % 1.0 === 0.0 ? `${value}` : value.toFixed(1);
}

@Component
export struct TypeBadge {

  @StorageProp('quizThemeMode') themeMode: string = 'light';

  private themeColors(): MisakaColors {
    return MisakaColors.forMode(this.themeMode);
  }
  @Prop type: string;
  build() {
    Text(typeLabel(this.type))
      .fontSize(11)
      .fontColor(this.themeColors().PRIMARY)
      .backgroundColor(this.themeColors().PRIMARY_SOFT)
      .borderRadius(6)
      .padding({ left: 8, right: 8, top: 3, bottom: 3 })
  }
}

@Component
export struct PillButton {

  @StorageProp('quizThemeMode') themeMode: string = 'light';

  private themeColors(): MisakaColors {
    return MisakaColors.forMode(this.themeMode);
  }
  @Prop label: string;
  @Prop primary: boolean;
  @Prop emphasize: boolean = false;
  @Prop isEnabled: boolean = true;
  @Prop grow: boolean = false;
  @Prop fixedWidth: number = 0;
  onTap: () => void = (): void => {};
  private primaryTone(): ResourceColor {
    return this.emphasize ? this.themeColors().ACTION : this.themeColors().PRIMARY;
  }

  build() {
    Text(this.label)
      .fontSize(15)
      .fontWeight(this.primary ? FontWeight.Medium : FontWeight.Normal)
      .fontColor(!this.isEnabled ? this.themeColors().TEXT_DISABLED : (this.primary ? this.themeColors().ON_BRAND : this.themeColors().TEXT))
      .backgroundColor(!this.isEnabled ? this.themeColors().MUTED : (this.primary ? this.primaryTone() : this.themeColors().CARD))
      .borderRadius(22)
      .border({
        width: 1,
        color: !this.isEnabled ? this.themeColors().BORDER : (this.primary ? this.primaryTone() : this.themeColors().BORDER)
      })
      .height(44)
      .padding({ left: 16, right: 16 })
      .constraintSize({ minWidth: 72 })
      .textAlign(TextAlign.Center)
      .maxLines(1)
      .textOverflow({ overflow: TextOverflow.Ellipsis })
      .width(this.fixedWidth > 0 ? this.fixedWidth : 'auto')
      .layoutWeight(this.grow ? 1 : 0)
      .onClick((): void => {
        if (this.isEnabled) {
          this.onTap();
        }
      })
  }
}

@Component
export struct SmallChip {

  @StorageProp('quizThemeMode') themeMode: string = 'light';

  private themeColors(): MisakaColors {
    return MisakaColors.forMode(this.themeMode);
  }
  @Prop label: string;
  @Prop active: boolean;
  onTap: () => void = (): void => {};
  build() {
    Text(this.label)
      .fontSize(13)
      .fontColor(this.active ? this.themeColors().PRIMARY : this.themeColors().TEXT)
      .backgroundColor(this.active ? this.themeColors().PRIMARY_SOFT : this.themeColors().CARD)
      .borderRadius(18)
      .border({ width: 1, color: this.active ? this.themeColors().PRIMARY : this.themeColors().BORDER })
      .padding({ left: 14, right: 14, top: 8, bottom: 8 })
      .maxLines(1)
      .margin(4)
      .onClick((): void => {
        this.onTap();
      })
  }
}

/** 只读状态标签（对齐 Android StatusChip） */
@Component
export struct StatusChip {

  @StorageProp('quizThemeMode') themeMode: string = 'light';

  private themeColors(): MisakaColors {
    return MisakaColors.forMode(this.themeMode);
  }
  @Prop label: string;
  @Prop tone: string = 'neutral'; // neutral / primary / green / red
  build() {
    Text(this.label)
      .fontSize(11)
      .fontColor(this.toneColor())
      .backgroundColor(this.toneBg())
      .borderRadius(6)
      .padding({ left: 8, right: 8, top: 3, bottom: 3 })
      .maxLines(1)
  }

  private toneColor(): ResourceColor {
    if (this.tone === 'primary') {
      return this.themeColors().PRIMARY;
    }
    if (this.tone === 'green') {
      return this.themeColors().GREEN;
    }
    if (this.tone === 'red') {
      return this.themeColors().RED;
    }
    return this.themeColors().TEXT_SUB;
  }

  private toneBg(): ResourceColor {
    if (this.tone === 'primary') {
      return this.themeColors().PRIMARY_SOFT;
    }
    if (this.tone === 'green') {
      return this.themeColors().GREEN_SOFT;
    }
    if (this.tone === 'red') {
      return this.themeColors().RED_SOFT;
    }
    return this.themeColors().MUTED;
  }
}

@Component
export struct ChoiceCard {

  @StorageProp('quizThemeMode') themeMode: string = 'light';

  private themeColors(): MisakaColors {
    return MisakaColors.forMode(this.themeMode);
  }
  @Prop label: string;
  @Prop text: string;
  @Prop selected: boolean;
  @Prop state: string;
  @Prop fontSize: number;
  @Prop lineHeight: number;
  @Prop optionAnalysis: string = '';
  onTap: () => void = (): void => {};

  private bgTone(): ResourceColor {
    if (this.state === 'correct') {
      return this.themeColors().GREEN_SOFT;
    }
    if (this.state === 'wrong') {
      return this.themeColors().RED_SOFT;
    }
    if (this.state === 'missed') {
      return this.themeColors().AMBER_SOFT;
    }
    if (this.selected) {
      return this.themeColors().PRIMARY_SOFT;
    }
    return this.themeColors().OPTION;
  }

  private borderTone(): ResourceColor {
    if (this.state === 'correct') {
      return this.themeColors().GREEN;
    }
    if (this.state === 'wrong') {
      return this.themeColors().RED;
    }
    if (this.state === 'missed') {
      return this.themeColors().AMBER;
    }
    if (this.selected) {
      return this.themeColors().PRIMARY;
    }
    return this.themeColors().BORDER;
  }

  private labelBgTone(): ResourceColor {
    if (this.state === 'correct') {
      return this.themeColors().GREEN;
    }
    if (this.state === 'wrong') {
      return this.themeColors().RED;
    }
    if (this.state === 'missed') {
      return this.themeColors().AMBER;
    }
    if (this.selected) {
      return this.themeColors().PRIMARY;
    }
    return this.themeColors().MUTED;
  }

  private labelFgTone(): ResourceColor {
    if (this.state === 'correct' || this.state === 'wrong' || this.state === 'missed' || this.selected) {
      return this.themeColors().ON_BRAND;
    }
    return this.themeColors().TEXT;
  }

  build() {
    Row({ space: 10 }) {
      Text(this.label)
        .fontSize(15)
        .fontWeight(FontWeight.Medium)
        .fontColor(this.labelFgTone())
        .backgroundColor(this.labelBgTone())
        .borderRadius(16)
        .width(32)
        .height(32)
        .textAlign(TextAlign.Center)
      Column({ space: 5 }) {
        Text(this.text.length > 0 ? formatLatexDisplay(this.text) : '（空）')
          .fontSize(this.fontSize)
          .lineHeight(this.lineHeight)
          .fontColor(this.themeColors().TEXT)
          .width('100%')
        OptionAnalysisText({ reason: this.optionAnalysis })
      }
      .layoutWeight(1)
    }
    .alignItems(VerticalAlign.Top)
    .padding(12)
    .backgroundColor(this.bgTone())
    .borderRadius(14)
    .border({ width: 1.5, color: this.borderTone() })
    .onClick((): void => {
      this.onTap();
    })
  }
}

@Component
export struct OptionAnalysisText {

  @StorageProp('quizThemeMode') themeMode: string = 'light';

  private themeColors(): MisakaColors {
    return MisakaColors.forMode(this.themeMode);
  }
  @Prop reason: string = '';

  build() {
    if (this.reason.trim().length > 0) {
      Text(formatLatexDisplay(this.reason))
        .fontSize(13)
        .lineHeight(20)
        .fontColor(this.themeColors().TEXT_SUB)
        .width('100%')
    }
  }
}

@Component
export struct SettingToggleRow {

  @StorageProp('quizThemeMode') themeMode: string = 'light';

  private themeColors(): MisakaColors {
    return MisakaColors.forMode(this.themeMode);
  }
  @Prop title: string;
  @Prop subtitle: string;
  @Prop value: boolean;
  onToggle: () => void = (): void => {};
  build() {
    Row({ space: 12 }) {
      Column({ space: 2 }) {
        Text(this.title)
          .fontSize(15)
          .fontWeight(FontWeight.Medium)
          .fontColor(this.themeColors().TEXT)
        Text(this.subtitle)
          .fontSize(12)
          .fontColor(this.themeColors().TEXT_SUB)
          .maxLines(2)
      }
      .alignItems(HorizontalAlign.Start)
      .layoutWeight(1)
      Text(this.value ? '已开启' : '已关闭')
        .fontSize(13)
        .fontColor(this.value ? this.themeColors().PRIMARY : this.themeColors().TEXT_SUB)
        .backgroundColor(this.value ? this.themeColors().PRIMARY_SOFT : this.themeColors().MUTED)
        .borderRadius(16)
        .padding({ left: 14, right: 14, top: 7, bottom: 7 })
        .onClick((): void => {
          this.onToggle();
        })
    }
    .padding({ top: 8, bottom: 8 })
  }
}

@Component
export struct AnswerResultBlock {

  @StorageProp('quizThemeMode') themeMode: string = 'light';

  private themeColors(): MisakaColors {
    return MisakaColors.forMode(this.themeMode);
  }
  @Prop correct: boolean = false;
  @Prop showVerdict: boolean = true;
  @Prop title: string;
  @Prop body: string;
  build() {
    Column({ space: 8 }) {
      if (this.showVerdict) {
      Text(this.correct ? '回答正确' : '回答错误')
        .fontSize(14)
        .fontWeight(FontWeight.Bold)
        .fontColor(this.correct ? this.themeColors().GREEN : this.themeColors().RED)
        .backgroundColor(this.correct ? this.themeColors().GREEN_SOFT : this.themeColors().RED_SOFT)
        .borderRadius(14)
        .padding({ left: 14, right: 14, top: 6, bottom: 6 })
        .alignSelf(ItemAlign.Start)
      }
      if (this.title.length > 0) {
        Text(formatLatexDisplay(this.title))
          .fontSize(14)
          .fontWeight(FontWeight.Medium)
          .fontColor(this.themeColors().TEXT)
      }
      if (this.body.length > 0) {
        Text(formatLatexDisplay(this.body))
          .fontSize(14)
          .lineHeight(22)
          .fontColor(this.themeColors().TEXT)
          .width('100%')
          .textAlign(TextAlign.Start)
      }
    }
    .width('100%')
  }
}

@Component
export struct InfoNotice {

  @StorageProp('quizThemeMode') themeMode: string = 'light';

  private themeColors(): MisakaColors {
    return MisakaColors.forMode(this.themeMode);
  }
  @Prop text: string;
  @Prop warning: boolean;
  build() {
    Text(this.text)
      .fontSize(13)
      .fontColor(this.warning ? this.themeColors().AMBER : this.themeColors().TEXT_SUB)
      .backgroundColor(this.warning ? this.themeColors().AMBER_SOFT : this.themeColors().MUTED)
      .borderRadius(10)
      .padding(12)
      .width('100%')
  }
}

@Component
export struct AiReasoningLine {

  @StorageProp('quizThemeMode') themeMode: string = 'light';

  private themeColors(): MisakaColors {
    return MisakaColors.forMode(this.themeMode);
  }
  @Prop reasoning: string;
  @Prop waitingText: string;

  build() {
    Text(this.reasoning.trimEnd() || this.waitingText)
      .fontSize(13)
      .fontColor(this.themeColors().TEXT_SUB)
      .backgroundColor(this.themeColors().MUTED)
      .borderRadius(10)
      .padding(12)
      .maxLines(1)
      .textOverflow({ overflow: TextOverflow.Ellipsis })
      .ellipsisMode(this.reasoning.trimEnd().length > 0 ? EllipsisMode.START : EllipsisMode.END)
      .width('100%')
  }
}
