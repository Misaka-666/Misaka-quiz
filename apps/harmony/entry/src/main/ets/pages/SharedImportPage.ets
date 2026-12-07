import { ImportPage } from './ImportPage';

@Entry
@Component
struct SharedImportPage {
  build() {
    Column() {
      ImportPage({ sharedMode: true })
    }
    .width('100%')
    .height('100%')
  }
}
