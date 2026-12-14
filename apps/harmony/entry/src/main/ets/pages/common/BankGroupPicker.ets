import { DEFAULT_BANK_GROUP_NAME } from '../../domain/Models';
import { BankGroup, bankGroups, groupNameError } from '../../state/BankGroups';
import { QuizRepository } from '../../state/QuizRepository';
import { MisakaColors, PillButton } from './QuizWidgets';

@Component
export struct BankGroupPicker {
  @StorageProp('quizThemeMode') themeMode: string = 'light';
  @Prop initialGroup: string = DEFAULT_BANK_GROUP_NAME;
  @Prop caption: string = '选择分组';
  @Prop rename: boolean = false;
  @State chosen: string = '';
  @State draft: string = '';
  @State errorText: string = '';
  onDone: (name: string) => void = (_name: string): void => {};
  private repo: QuizRepository = QuizRepository.getInstance();

  aboutToAppear(): void {
    this.chosen = this.rename ? '' : this.initialGroup;
    this.draft = this.rename ? this.initialGroup : '';
  }

  private names(): string[] {
    const names = bankGroups(this.repo.banks).map((group: BankGroup): string => group.name);
    if (!names.includes(DEFAULT_BANK_GROUP_NAME)) { names.push(DEFAULT_BANK_GROUP_NAME); }
    if (!this.rename && !names.includes(this.initialGroup)) { names.unshift(this.initialGroup); }
    return names;
  }

  private save(): void {
    if (this.chosen.length > 0) {
      this.onDone(this.chosen);
      return;
    }
    this.errorText = groupNameError(this.repo.banks, this.draft);
    if (this.errorText.length === 0) { this.onDone(this.draft.trim()); }
  }

  build() {
    Column({ space: 12 }) {
      Text(this.caption).fontSize(16).fontWeight(FontWeight.Medium)
        .fontColor(MisakaColors.forMode(this.themeMode).TEXT)
      if (!this.rename) {
        Scroll() {
          Column({ space: 4 }) {
            ForEach(this.names(), (name: string) => {
              Row({ space: 10 }) {
                Text(name).fontSize(15).layoutWeight(1).maxLines(2)
                  .textOverflow({ overflow: TextOverflow.Ellipsis })
                  .fontColor(MisakaColors.forMode(this.themeMode).TEXT)
                if (this.chosen === name) {
                  Text('✓').fontSize(15).fontColor(MisakaColors.forMode(this.themeMode).PRIMARY)
                }
              }
              .width('100%').padding(12).borderRadius(12)
              .backgroundColor(this.chosen === name ? MisakaColors.forMode(this.themeMode).PRIMARY_SOFT : Color.Transparent)
              .onClick((): void => {
                this.chosen = name;
                this.draft = '';
                this.errorText = '';
              })
            }, (name: string): string => name)
          }.width('100%')
        }.constraintSize({ maxHeight: 260 }).width('100%')
      }
      TextInput({ text: this.draft, placeholder: this.rename ? '分组名称' : '新建分组，输入名称' })
        .onChange((name: string): void => {
          this.draft = name;
          this.chosen = '';
          this.errorText = '';
        })
      if (this.errorText.length > 0) {
        Text(this.errorText).fontSize(13).fontColor(MisakaColors.forMode(this.themeMode).TEXT)
      }
      Row() {
        PillButton({ label: this.rename ? '保存' : '确定', primary: true, grow: true,
          isEnabled: this.chosen.length > 0 || this.draft.trim().length > 0,
          onTap: (): void => this.save() })
      }.width('100%')
    }.padding(20).width('100%').constraintSize({ maxWidth: 600 })
  }
}
