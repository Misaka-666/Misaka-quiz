import { AiProfile } from '../../ai/AiProfiles';
import { MisakaColors } from './QuizWidgets';

@Component
export struct AiProfileList {
  @StorageProp('quizThemeMode') themeMode: string = 'light';
  @Prop profiles: AiProfile[] = [];
  @Prop activeId: string = '';
  onSelect: (id: string) => void = (_id: string): void => {};

  private colors(): MisakaColors {
    return MisakaColors.forMode(this.themeMode);
  }

  build() {
    Column({ space: 6 }) {
      ForEach(this.profiles, (p: AiProfile) => {
        Row({ space: 10 }) {
          Column({ space: 3 }) {
            Text(p.name).fontSize(15).fontWeight(FontWeight.Medium).fontColor(this.colors().TEXT)
              .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
            Text(p.name === p.model ? p.provider : p.provider + '  /  ' + p.model)
              .fontSize(12).fontColor(this.colors().TEXT_SUB).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
          }.alignItems(HorizontalAlign.Start).layoutWeight(1)
          if (p.id === this.activeId) {
            Text('使用中').fontSize(12).fontColor(this.colors().PRIMARY)
          }
        }.width('100%').padding(12).borderRadius(10)
        .backgroundColor(p.id === this.activeId ? this.colors().PRIMARY_SOFT : this.colors().MUTED)
        .onClick((): void => { this.onSelect(p.id); })
      }, (p: AiProfile): string => p.id + p.name + p.provider + p.model)
    }.width('100%')
  }
}
