import { InfoNotice, MisakaColors, PillButton, SmallChip } from './QuizWidgets';

@Component
export struct SearchPracticeHeader {
  @Prop practiceCount: number;
  @Prop reciteMode: boolean;
  @Prop empty: boolean;
  onToggle: () => void = (): void => {};
  onPractice: () => void = (): void => {};

  build() {
    Column({ space: 12 }) {
      Row({ space: 8 }) {
        SmallChip({ label: '背题模式', active: this.reciteMode, onTap: this.onToggle })
        PillButton({ label: `按原筛选${this.reciteMode ? '背题' : '练习'}（${this.practiceCount} 题）`,
          primary: true, grow: true, isEnabled: this.practiceCount > 0, onTap: this.onPractice })
      }.width('100%')
      if (this.empty) {
        InfoNotice({ text: '没有找到相关题目' })
      }
    }.width('100%')
  }
}

/** 输入独立于列表刷新。清空和键盘提交立即生效。 */
@Component
export struct QuizListSearch {
  @StorageProp('quizThemeMode') themeMode: string = 'light';
  @State draft: string = '';
  @Prop banks: boolean = false;
  @Prop resultCount: number = -1;
  onQuery: (query: string) => void = (): void => {};
  private timer: number = -1;
  private applied: string = '';

  aboutToDisappear(): void {
    clearTimeout(this.timer);
  }

  private change(text: string, submit: boolean): void {
    clearTimeout(this.timer);
    this.draft = text;
    const query = text.trim();
    if (query === this.applied) { return; }
    if (!query || submit) {
      this.applied = query;
      this.onQuery(query);
    } else {
      this.timer = setTimeout((): void => {
        this.applied = query;
        this.onQuery(query);
      }, 150);
    }
  }

  build() {
    Row({ space: 10 }) {
      Search({ value: this.draft, placeholder: this.banks ? '搜题库名或分组' : '搜题号、题干、选项、答案或解析' })
        .textFont({ size: 14 }).placeholderFont({ size: 14 })
        .fontColor(MisakaColors.forMode(this.themeMode).TEXT)
        .placeholderColor(MisakaColors.forMode(this.themeMode).TEXT_SUB)
        .backgroundColor(MisakaColors.forMode(this.themeMode).CARD)
        .height(40).borderRadius(12).layoutWeight(1)
        .onChange((text: string): void => this.change(text, false))
        .onSubmit((text: string): void => this.change(text, true))
      if (this.resultCount >= 0) {
        Text(this.banks ? `${this.resultCount} 个题库` : `${this.resultCount} 题`)
          .fontSize(14).fontColor(MisakaColors.forMode(this.themeMode).TEXT_SUB)
      }
    }.width('100%').margin({ bottom: 12 })
  }
}
