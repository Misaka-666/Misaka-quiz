/**
 * 收藏夹：按分组、题库和题型筛选，可按列表顺序或随机练习。
 */
import { BankGroup, bankGroups } from '../state/BankGroups';
import { ReviewListSource } from './common/ReviewListSource';
import { QuizListSearch, SearchPracticeHeader } from './common/QuizListSearch';
import { matchesListQuestion, searchTokens } from '../state/QuestionSearch';
import { router } from '@kit.ArkUI';
import { common } from '@kit.AbilityKit';
import { QuizRepository } from '../state/QuizRepository';
import { ALL_QUESTION_TYPES } from '../state/PracticeSessionCore';
import { FavoriteQuestionEntry, Option, Question, QuizBank, DEFAULT_BANK_GROUP_NAME } from '../domain/Models';
import { hasStructuredAnswers, expectedAnswerText } from '../importer/model/MultiBlankSupport';
import { formatLatexDisplay } from '../state/LatexDisplayFormatter';
import { AiSingleQuestionCache } from '../ai/AiSingleQuestionCache';
import { AiQuestionCacheSheet, aiCacheSummaryLabel } from './common/AiQuestionCacheView';
import {
  MisakaColors, PillButton, SettingToggleRow, SmallChip, StatusChip, TypeBadge, TYPE_COMPACT_LABELS, formatShortTimestamp,
  OptionAnalysisText
} from './common/QuizWidgets';

const FAVORITE_QUESTION_TYPES: string[] = [''].concat(ALL_QUESTION_TYPES);

@Entry
@Component
struct FavoritePage {

  @StorageProp('quizThemeMode') themeMode: string = 'light';

  private themeColors(): MisakaColors {
    return MisakaColors.forMode(this.themeMode);
  }
  private repo: QuizRepository = QuizRepository.getInstance();
  private rows: ReviewListSource<FavoriteQuestionEntry> = new ReviewListSource<FavoriteQuestionEntry>();
  private practiceEntries: FavoriteQuestionEntry[] = [];
  private listScroller: Scroller = new Scroller();
  private tokens: string[] = [];
  @State searchCount: number = -1;
  private revision: number = 0;
  private launchingPractice: boolean = false;
  @State filteredCount: number = 0;
  @State sheetTick: number = 0;
  @State favGroupFilter: string | null = null;
  @State favBankFilter: string | null = null;
  @State questionType: string = '';
  @State randomize: boolean = false;
  @State reciteMode: boolean = this.repo.settings.practiceReciteModeEnabled;
  @State showGroupSheet: boolean = false;
  @State expandedGroups: string[] = [];
  @State showAiSheet: boolean = false;
  @State aiSheetEntry: FavoriteQuestionEntry | null = null;
  @State aiSheetTick: number = 0;

  onPageShow(): void {
    this.launchingPractice = false;
    // 从练习返回时，同一题的作答或题干可能已经改变。
    this.revision++;
    this.refresh();
  }

  @State favoriteCount: number = 0;

  private refresh(edited?: FavoriteQuestionEntry): void {
    const filtered = this.filtered();
    this.favoriteCount = this.favorites().length;
    this.filteredCount = filtered.length;
    this.practiceEntries = filtered;
    this.updateList(edited);
  }

  private updateList(edited?: FavoriteQuestionEntry): void {
    const visible = this.tokens.length ? this.favorites().filter((entry: FavoriteQuestionEntry): boolean =>
      matchesListQuestion(entry.question, this.tokens)) : this.practiceEntries;
    this.searchCount = this.tokens.length ? visible.length : -1;
    this.rows.update(visible, edited);
  }

  private favorites(): FavoriteQuestionEntry[] {
    return this.repo.favoriteQuestions;
  }

  private groupNameOf(entry: FavoriteQuestionEntry): string {
    const bank = this.repo.banks.find((item): boolean => item.id === entry.bankId);
    if (bank !== undefined && bank.groupName.trim().length > 0) {
      return bank.groupName;
    }
    return DEFAULT_BANK_GROUP_NAME;
  }

  private filtered(): FavoriteQuestionEntry[] {
    return this.favorites().filter((entry: FavoriteQuestionEntry): boolean => {
      if (this.questionType !== '' && entry.question.type !== this.questionType) {
        return false;
      }
      if (this.favBankFilter !== null) {
        return entry.bankId === this.favBankFilter;
      }
      return this.favGroupFilter === null || this.groupNameOf(entry) === this.favGroupFilter;
    });
  }

  private filterLabel(): string {
    if (this.favBankFilter !== null) {
      const bank = this.repo.banks.find((item): boolean => item.id === this.favBankFilter);
      return bank !== undefined ? bank.name : '题库';
    }
    if (this.favGroupFilter !== null) {
      return this.favGroupFilter as string;
    }
    return '按分组';
  }

  private bankCounts: Map<string, number> = new Map<string, number>();

  private favGroups(): BankGroup[] {
    this.bankCounts.clear();
    for (const entry of this.favorites()) {
      this.bankCounts.set(entry.bankId, (this.bankCounts.get(entry.bankId) ?? 0) + 1);
    }
    return bankGroups(this.repo.banks, this.bankCounts);
  }

  private correctAnswerText(question: Question): string {
    if (hasStructuredAnswers(question)) {
      return expectedAnswerText(question.blankAnswers);
    }
    const text = question.answer.join(' / ');
    return text.length > 0 ? text : '未识别答案';
  }

  private cacheFilesDir(): string {
    const fromRepo = this.repo.filesDir();
    if (fromRepo.length > 0) {
      return fromRepo;
    }
    const host = this.getUIContext().getHostContext() as common.UIAbilityContext | undefined;
    return host !== undefined ? host.filesDir : '';
  }

  private aiSummaryLabel(bankId: string, question: Question): string {
    return aiCacheSummaryLabel(AiSingleQuestionCache.summary(this.cacheFilesDir(), bankId, question));
  }

  private startPractice(): void {
    if (this.launchingPractice) { return; }
    if (this.repo.startFavoritePractice(this.practiceEntries, this.randomize, this.reciteMode)) {
      this.launchingPractice = true;
      router.pushUrl({ url: 'pages/PracticePage' }).catch((): void => { this.launchingPractice = false; });
    }
  }

  private isGroupExpanded(group: string): boolean {
    return this.expandedGroups.includes(group);
  }

  private toggleGroupExpanded(group: string): void {
    this.expandedGroups = this.isGroupExpanded(group)
      ? this.expandedGroups.filter((name): boolean => name !== group)
      : this.expandedGroups.concat([group]);
    this.sheetTick += 1;
  }

  build() {
    Column() {
      Row({ space: 12 }) {
        Text('‹ 返回')
          .fontSize(16)
          .onClick((): void => {
            router.back();
          })
        Text('收藏夹')
          .fontSize(20)
          .fontWeight(FontWeight.Bold)
        Blank()
        Text(`共 ${this.favoriteCount} 题`)
          .fontSize(13)
          .fontColor(this.themeColors().TEXT_SUB)
      }
      .width('100%')
      .padding(16)
      // ponytail: 同一节点链两个 bindSheet 时第一个打不开，拆到标题栏稳定节点挂 AI 记录弹层
      .bindSheet($$this.showAiSheet, this.aiCacheSheet(), {
        backgroundColor: this.themeColors().BG,
        height: SheetSize.LARGE,
        dragBar: true,
        onDisappear: (): void => {
          this.showAiSheet = false;
        }
      })

      QuizListSearch({ resultCount: this.searchCount, onQuery: (query: string): void => {
        this.tokens = searchTokens(query);
        this.updateList();
        this.listScroller.scrollEdge(Edge.Top);
      } }).padding({ left: 16, right: 16 }).constraintSize({ maxWidth: 792 }).width('100%')
      List({ space: 14, scroller: this.listScroller }) {
        ListItem() {
          this.listHeader()
        }
        LazyForEach(this.rows, (entry: FavoriteQuestionEntry) => {
          ListItem() {
            this.favCard(entry)
          }
          .width('100%')
        }, (entry: FavoriteQuestionEntry): string =>
          JSON.stringify([entry.bankId, entry.question.id, String(this.revision)]))
      }
      .layoutWeight(1)
      .cachedCount(2)
      .scrollBar(BarState.Off)
      .padding({ left: 16, right: 16, bottom: 24 })
      .constraintSize({ maxWidth: 792 })
      .width('100%')
    }
    .width('100%')
    .height('100%')
    .backgroundColor(this.themeColors().BG)
    .bindSheet($$this.showGroupSheet, this.groupSheet(), {
      backgroundColor: this.themeColors().PAPER_SURFACE,
      height: SheetSize.FIT_CONTENT,
      dragBar: true
    })
  }

  @Builder
  listHeader() {
    Column({ space: 14 }) {
      if (this.searchCount >= 0) {
        SearchPracticeHeader({ practiceCount: this.filteredCount, empty: this.searchCount === 0,
          reciteMode: this.reciteMode, onToggle: (): void => { this.reciteMode = !this.reciteMode; },
          onPractice: (): void => this.startPractice() })
      } else if (this.favoriteCount === 0) {
        Column({ space: 12 }) {
          Text('收藏夹还是空的')
            .fontSize(16)
            .fontWeight(FontWeight.Medium)
          Text('练习时点击题目右上角星标即可收藏。')
            .fontSize(13)
            .fontColor(this.themeColors().TEXT_SUB)
          Row() {
            PillButton({ label: '返回首页', primary: false, isEnabled: true, grow: false, onTap: (): void => {
              router.back();
            } })
          }
          .width('100%')
        }
        .padding(24)
        .backgroundColor(this.themeColors().CARD)
        .borderRadius(14)
        .width('100%')
      } else {
        Column({ space: 12 }) {
          Row({ space: 10 }) {
            Text(`收藏 ${this.filteredCount} 题`)
              .fontSize(17)
              .fontWeight(FontWeight.Bold)
              .layoutWeight(1)
            Row() {
              PillButton({ label: this.filterLabel(), primary: this.favGroupFilter !== null || this.favBankFilter !== null,
                isEnabled: true, grow: false, onTap: (): void => {
                  this.showGroupSheet = true;
                } })
            }.constraintSize({ maxWidth: '58%' })
          }
          .width('100%')
          Flex({ wrap: FlexWrap.Wrap }) {
            ForEach(FAVORITE_QUESTION_TYPES, (type: string) => {
              SmallChip({ label: type === '' ? '全部题型' : TYPE_COMPACT_LABELS[type],
                active: this.questionType === type, onTap: (): void => {
                  this.questionType = type;
                  this.refresh();
                } })
            }, (type: string): string => type)
          }
          .width('100%')
          Flex({ wrap: FlexWrap.Wrap }) {
            SmallChip({ label: '按列表顺序', active: !this.randomize, onTap: (): void => {
              this.randomize = false;
            } })
            SmallChip({ label: '随机', active: this.randomize, onTap: (): void => {
              this.randomize = true;
            } })
          }
          .width('100%')
          SettingToggleRow({ title: '背题模式', subtitle: '直接看答案和解析', value: this.reciteMode, onToggle: (): void => {
            this.reciteMode = !this.reciteMode;
          } })
          Row({ space: 10 }) {
            PillButton({ label: this.reciteMode ? '背收藏题' : '练习收藏题', primary: true,
              isEnabled: this.filteredCount > 0, grow: true, onTap: (): void => {
              this.startPractice();
            } })
            PillButton({ label: '返回', primary: false, isEnabled: true, grow: true, onTap: (): void => {
              router.back();
            } })
          }
          .width('100%')
        }
        .padding(16)
        .backgroundColor(this.themeColors().CARD)
        .borderRadius(14)
        .width('100%')

        if (this.filteredCount === 0) {
          Text('没有符合筛选的收藏题')
            .fontSize(13)
            .fontColor(this.themeColors().TEXT_SUB)
            .padding(12)
        }
      }
    }
    .width('100%')
  }

  @Builder
  favCard(entry: FavoriteQuestionEntry) {
    Column({ space: 10 }) {
      Row({ space: 6 }) {
        Row({ space: 6 }) {
          TypeBadge({ type: entry.question.type })
          StatusChip({ label: entry.bankName })
          StatusChip({ label: `收藏 ${formatShortTimestamp(entry.favoritedAt)}` })
        }
        .layoutWeight(1)
        Text('★')
          .fontSize(18)
          .fontColor(this.themeColors().PRIMARY)
          .onClick((): void => {
            if (this.repo.removeFavoriteQuestion(entry.bankId, entry.question.id)) {
              this.refresh(entry);
            }
          })
      }
      .width('100%')
      Text(`${entry.question.number}. ${formatLatexDisplay(entry.question.question)}`)
        .fontSize(15)
        .fontWeight(FontWeight.Medium)
        .maxLines(4)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
        .width('100%')
      Text(`正确答案：${formatLatexDisplay(this.correctAnswerText(entry.question))}`)
        .fontSize(13)
        .fontColor(this.themeColors().TEXT_SUB)
        .width('100%')
      if (entry.question.options.some((option: Option): boolean => option.analysis.trim().length > 0)) {
        ForEach(entry.question.options, (option: Option) => {
          Column({ space: 3 }) {
            Text(`${option.key}. ${formatLatexDisplay(option.text)}`)
              .fontSize(13)
              .fontColor(this.themeColors().TEXT)
              .width('100%')
            OptionAnalysisText({ reason: option.analysis })
          }
          .width('100%')
        }, (option: Option): string => option.key)
      }
      if (entry.question.analysis.trim().length > 0) {
        Text(`总解析：${formatLatexDisplay(entry.question.analysis)}`)
          .fontSize(12)
          .fontColor(this.themeColors().TEXT_SUB)
          .width('100%')
      }
      if (this.aiSummaryLabel(entry.bankId, entry.question).length > 0) {
        Row() {
          PillButton({
            label: this.aiSummaryLabel(entry.bankId, entry.question),
            primary: false,
            isEnabled: true,
            grow: false,
            onTap: (): void => {
              this.getUIContext().getFocusController().clearFocus();
              this.aiSheetEntry = entry;
              this.aiSheetTick += 1;
              this.showAiSheet = true;
            }
          })
        }
        .width('100%')
      }
    }
    .padding(12)
    .backgroundColor(this.themeColors().CARD)
    .borderRadius(14)
    .width('100%')
  }

  @Builder
  aiCacheSheet() {
    if (this.aiSheetEntry !== null) {
      AiQuestionCacheSheet({
        filesDir: this.cacheFilesDir(),
        bankId: this.aiSheetEntry.bankId,
        bankName: this.aiSheetEntry.bankName,
        question: this.aiSheetEntry.question,
        sheetTick: this.aiSheetTick,
        onClose: (): void => {
          this.showAiSheet = false;
        }
      })
    }
  }

  @Builder
  groupSheet() {
    Column({ space: 8 }) {
      Text('选择分组')
        .fontSize(16)
        .fontWeight(FontWeight.Medium)
        .padding({ top: 8 })
      Scroll() {
        Column({ space: 4 }) {
          if (this.sheetTick % 2 === 0) {
            this.groupSheetBody()
          } else {
            this.groupSheetBody()
          }
        }
        .constraintSize({ maxWidth: 640 })
        .width('100%')
      }
      .constraintSize({ maxHeight: 460 })
      .scrollBar(BarState.Auto)
      .width('100%')
      Row({ space: 10 }) {
        PillButton({ label: '取消', primary: false, isEnabled: true, grow: true, onTap: (): void => {
          this.showGroupSheet = false;
        } })
      }
      .width('100%')
      .padding({ top: 4 })
    }
    .padding(20)
    .width('100%')
  }

  @Builder
  groupSheetBody() {
    Column({ space: 4 }) {
      this.groupRow('全部', `${this.favorites().length} 题`,
        this.favGroupFilter === null && this.favBankFilter === null, (): void => {
          this.favGroupFilter = null;
          this.favBankFilter = null;
          this.showGroupSheet = false;
          this.refresh();
        })
      ForEach(this.favGroups(), (group: BankGroup) => {
        Column({ space: 4 }) {
          Row({ space: 6 }) {
            Text(this.isGroupExpanded(group.name) ? '▾' : '▸')
              .fontSize(14)
              .fontColor(this.themeColors().TEXT_SUB)
              .width(28)
              .height(28)
              .textAlign(TextAlign.Center)
              .onClick((): void => {
                this.toggleGroupExpanded(group.name);
              })
            this.groupRow(group.name, `${group.total} 题`,
              this.favGroupFilter === group.name && this.favBankFilter === null, (): void => {
                this.favGroupFilter = group.name;
                this.favBankFilter = null;
                this.showGroupSheet = false;
                this.refresh();
              })
          }
          .width('100%')
          if (this.isGroupExpanded(group.name)) {
            ForEach(group.banks, (bank: QuizBank) => {
              Row() {
                this.groupRow(bank.name, `${this.bankCounts.get(bank.id) ?? 0} 题`,
                  this.favBankFilter === bank.id, (): void => {
                    this.favGroupFilter = null;
                    this.favBankFilter = bank.id;
                    this.showGroupSheet = false;
                    this.refresh();
                  })
              }
              .padding({ left: 34 })
              .width('100%')
            }, (bank: QuizBank): string => bank.id)
          }
        }
        .width('100%')
      }, (group: BankGroup): string => `fav-${group.name}`)
    }
    .width('100%')
  }

  @Builder
  groupRow(title: string, sub: string, selected: boolean, onTap: () => void) {
    Row({ space: 10 }) {
      Column({ space: 2 }) {
        Text(title)
          .fontSize(15)
          .fontWeight(selected ? FontWeight.Medium : FontWeight.Normal)
          .fontColor(this.themeColors().TEXT)
          .maxLines(1)
        Text(sub)
          .fontSize(12)
          .fontColor(this.themeColors().TEXT_SUB)
          .maxLines(1)
      }
      .alignItems(HorizontalAlign.Start)
      .layoutWeight(1)
      if (selected) {
        Text('✓')
          .fontSize(14)
          .fontColor(this.themeColors().PRIMARY)
      }
    }
    .padding(12)
    .borderRadius(12)
    .backgroundColor(selected ? this.themeColors().PRIMARY_SOFT : Color.Transparent)
    .width('100%')
    .onClick((): void => {
      onTap();
    })
  }
}
