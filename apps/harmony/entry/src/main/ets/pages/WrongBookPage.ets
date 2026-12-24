/**
 * 错题本 — 题库范围、掌握状态与题型筛选、手动复习排序、今日到期复习。
 */
import { BankGroup, bankGroups } from '../state/BankGroups';
import { ReviewListSource } from './common/ReviewListSource';
import { QuizListSearch, SearchPracticeHeader } from './common/QuizListSearch';
import { matchesListQuestion, searchTokens } from '../state/QuestionSearch';
import { router } from '@kit.ArkUI';
import { common } from '@kit.AbilityKit';
import { QuizRepository, WrongBookSmartReviewSummary } from '../state/QuizRepository';
import {
  WrongQuestionEntry, WrongStatus, Question, QuestionType, QuizBank
} from '../domain/Models';
import {
  filterWrongEntries, sortWrongEntries,
  WRONG_FILTER_NOT_MASTERED, WRONG_FILTER_MASTERED, WRONG_FILTER_ALL,
  WRONG_SORT_RECENT, WRONG_SORT_COUNT, WRONG_SORT_MASTERY, WRONG_SORT_RANDOM,
  WRONG_BOOK_SCOPE_CURRENT_BANK, WRONG_BOOK_SCOPE_ALL_BANKS, WRONG_BOOK_SCOPE_GROUP, WRONG_BOOK_SCOPE_BANK
} from '../state/WrongBookOps';
import { hasStructuredAnswers, expectedAnswerText } from '../importer/model/MultiBlankSupport';
import { formatLatexDisplay } from '../state/LatexDisplayFormatter';
import { AiSingleQuestionCache } from '../ai/AiSingleQuestionCache';
import { AiQuestionCacheSheet, aiCacheSummaryLabel } from './common/AiQuestionCacheView';
import {
  MisakaColors, PillButton, SmallChip, StatusChip, TypeBadge, InfoNotice, SettingToggleRow,
  TYPE_COMPACT_LABELS, formatShortTimestamp
} from './common/QuizWidgets';

const WRONG_BOOK_QUESTION_TYPES: string[] = ['', QuestionType.SINGLE, QuestionType.MULTIPLE, QuestionType.JUDGE];

@Entry
@Component
struct WrongBookPage {

  @StorageProp('quizThemeMode') themeMode: string = 'light';

  private themeColors(): MisakaColors {
    return MisakaColors.forMode(this.themeMode);
  }
  private repo: QuizRepository = QuizRepository.getInstance();
  private rows: ReviewListSource<WrongQuestionEntry> = new ReviewListSource<WrongQuestionEntry>();
  private practiceEntries: WrongQuestionEntry[] = [];
  private listScroller: Scroller = new Scroller();
  private tokens: string[] = [];
  @State searchCount: number = -1;
  private revision: number = 0;
  private launchingPractice: boolean = false;
  @State filteredCount: number = 0;
  @State sheetTick: number = 0;
  @State filter: string = WRONG_FILTER_NOT_MASTERED;
  @State questionType: string = '';
  @State sort: string = WRONG_SORT_RECENT;
  @State reciteMode: boolean = this.repo.settings.practiceReciteModeEnabled;
  @State showScopeSheet: boolean = false;
  @State expandedScopeGroups: string[] = [];
  @State showAiSheet: boolean = false;
  @State aiSheetEntry: WrongQuestionEntry | null = null;
  @State aiSheetTick: number = 0;

  onPageShow(): void {
    this.launchingPractice = false;
    // 从练习返回时，同一题的作答或题干可能已经改变。
    this.revision++;
    this.refresh();
  }

  @State scopeLabel: string = '';
  @State scopeCount: number = 0;
  @State notMastered: number = 0;
  @State reviewCount: number = 0;
  @State smartEnabled: boolean = false;
  @State today: WrongBookSmartReviewSummary = new WrongBookSmartReviewSummary(0, 0, 0);

  private refresh(edited?: WrongQuestionEntry): void {
    const scoped = this.repo.wrongBookEntriesForScope();
    const filtered = sortWrongEntries(filterWrongEntries(scoped, this.filter, this.questionType), this.sort);
    this.scopeLabel = this.repo.currentWrongBookScopeLabel();
    this.scopeCount = scoped.length;
    this.notMastered = scoped.filter((entry: WrongQuestionEntry): boolean => entry.status !== WrongStatus.MASTERED).length;
    this.filteredCount = filtered.length;
    this.reviewCount = this.repo.wrongBookPracticeEntries(filtered, this.reciteMode).length;
    this.refreshToday();
    this.practiceEntries = filtered;
    this.updateList(edited);
  }

  private updateList(edited?: WrongQuestionEntry): void {
    const visible = this.tokens.length ? sortWrongEntries(this.repo.wrongBook.filter((entry: WrongQuestionEntry): boolean =>
      matchesListQuestion(entry.question, this.tokens)), this.sort) : this.practiceEntries;
    this.searchCount = this.tokens.length ? visible.length : -1;
    this.rows.update(visible, edited);
  }

  private toggleRecite(): void {
    this.reciteMode = !this.reciteMode;
    this.reviewCount = this.repo.wrongBookPracticeEntries(this.practiceEntries, this.reciteMode).length;
  }

  private refreshToday(): void {
    this.smartEnabled = this.repo.settings.wrongBookSmartReviewEnabled;
    if (this.smartEnabled) {
      this.today = this.repo.todaySmartReviewSummary();
    }
  }

  private bankCounts: Map<string, number> = new Map<string, number>();

  private scopeGroups(): BankGroup[] {
    this.bankCounts.clear();
    for (const entry of this.repo.wrongBook) {
      this.bankCounts.set(entry.bankId, (this.bankCounts.get(entry.bankId) ?? 0) + 1);
    }
    return bankGroups(this.repo.banks, this.bankCounts);
  }

  private correctAnswerText(question: Question): string {
    if (hasStructuredAnswers(question)) {
      return `正确答案：\n${expectedAnswerText(question.blankAnswers)}`;
    }
    const text = question.answer.join(' / ');
    return `正确答案：${text.length > 0 ? text : '未识别答案'}`;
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

  private startFilteredPractice(): void {
    if (this.launchingPractice) { return; }
    if (this.repo.startWrongBookPractice(this.practiceEntries, this.reciteMode, '错题本',
      this.sort === WRONG_SORT_RANDOM, this.reciteMode)) {
      this.launchingPractice = true;
      router.pushUrl({ url: 'pages/PracticePage' }).catch((): void => { this.launchingPractice = false; });
    }
  }

  private startTodayReview(): void {
    if (this.launchingPractice) { return; }
    if (this.repo.startTodayWrongBookReview()) {
      this.launchingPractice = true;
      router.pushUrl({ url: 'pages/PracticePage' }).catch((): void => { this.launchingPractice = false; });
    }
  }

  private confirmClear(): void {
    const mode = this.repo.settings.wrongBookScopeMode;
    const name = this.repo.currentWrongBookScopeLabel();
    const label = mode === WRONG_BOOK_SCOPE_GROUP ? `分组「${name}」` :
      (mode === WRONG_BOOK_SCOPE_BANK ? `题库「${name}」` :
      (mode === WRONG_BOOK_SCOPE_CURRENT_BANK ? `当前题库「${this.repo.activeBank()?.name ?? ''}」` : '全部题库'));
    this.getUIContext().showAlertDialog({
      message: `确认清空${label}的 ${this.repo.wrongBookEntriesForScope().length} 条错题？复习统计也会移除，无法撤销。`,
      primaryButton: {
        value: mode === WRONG_BOOK_SCOPE_ALL_BANKS ? '清空全部' : '确认清空',
        action: (): void => {
          this.repo.clearWrongBookForScope();
          this.refresh();
        }
      },
      secondaryButton: { value: '取消', action: (): void => {} }
    });
  }

  private confirmRemove(entry: WrongQuestionEntry): void {
    this.getUIContext().showAlertDialog({
      message: '确认移出这道错题？将清除本题的错题复习状态，原题库中的题目不会被删除。',
      primaryButton: {
        value: '确认移出',
        action: (): void => {
          this.repo.removeWrongQuestion(entry.bankId, entry.question.id);
          this.refresh(entry);
        }
      },
      secondaryButton: { value: '取消', action: (): void => {} }
    });
  }

  private isGroupExpanded(group: string): boolean {
    return this.expandedScopeGroups.includes(group);
  }

  private toggleGroupExpanded(group: string): void {
    this.expandedScopeGroups = this.isGroupExpanded(group)
      ? this.expandedScopeGroups.filter((name): boolean => name !== group)
      : this.expandedScopeGroups.concat([group]);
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
        Text('错题本')
          .fontSize(20)
          .fontWeight(FontWeight.Bold)
        Blank()
        Text(this.searchCount >= 0 ? '全部错题' : this.scopeLabel)
          .fontSize(13)
          .fontColor(this.themeColors().TEXT_SUB)
          .maxLines(1).constraintSize({ maxWidth: '50%' }).textOverflow({ overflow: TextOverflow.Ellipsis })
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
        LazyForEach(this.rows, (entry: WrongQuestionEntry) => {
          ListItem() {
            this.wrongCard(entry)
          }
          .width('100%')
        }, (entry: WrongQuestionEntry): string =>
          JSON.stringify([entry.bankId, entry.question.id, entry.status, String(this.revision)]))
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
    .bindSheet($$this.showScopeSheet, this.scopeSheet(), {
      backgroundColor: this.themeColors().PAPER_SURFACE,
      height: SheetSize.FIT_CONTENT,
      dragBar: true
    })
  }

  @Builder
  listHeader() {
    Column({ space: 14 }) {
      if (this.searchCount >= 0) {
        SearchPracticeHeader({ practiceCount: this.reviewCount, empty: this.searchCount === 0,
          reciteMode: this.reciteMode, onToggle: (): void => this.toggleRecite(),
          onPractice: (): void => this.startFilteredPractice() })
      } else if (this.scopeCount === 0) {
        Column({ space: 12 }) {
          Text(this.repo.wrongBook.length === 0 ? '错题本还是空的' : '当前范围没有错题')
            .fontSize(16)
            .fontWeight(FontWeight.Medium)
          PillButton({ label: '切换范围', primary: false, onTap: (): void => {
            this.showScopeSheet = true;
          } })
        }
        .padding(24)
        .backgroundColor(this.themeColors().CARD)
        .borderRadius(14)
        .width('100%')
      } else {
        this.summaryCard()
        if (this.filteredCount === 0) {
          InfoNotice({ text: '当前筛选下没有错题。' })
        }
      }
    }
    .width('100%')
  }

  @Builder
  summaryCard() {
    Column({ space: 12 }) {
      Row({ space: 10 }) {
        Column({ space: 5 }) {
          Row({ space: 8 }) {
            Text(`错题 ${this.scopeCount} 条`)
              .fontSize(17)
              .fontWeight(FontWeight.Bold)
          }
          Text(`未掌握 ${this.notMastered} · 已掌握 ${this.scopeCount - this.notMastered}`)
            .fontSize(13)
            .fontColor(this.themeColors().TEXT_SUB)
        }
        .alignItems(HorizontalAlign.Start)
        .layoutWeight(1)
      }
      .width('100%')

      Row({ space: 8 }) {
        Row() {
          PillButton({ label: `范围：${this.scopeLabel}`, primary: false, isEnabled: true, grow: false, onTap: (): void => {
            this.showScopeSheet = true;
          } })
        }
        .layoutWeight(1)
        Row() {
          PillButton({ label: '清空', primary: false, isEnabled: true, grow: false, onTap: (): void => {
            this.confirmClear();
          } })
        }
      }
      .width('100%')

      this.smartReviewSection()

      Text('掌握筛选')
        .fontSize(14)
        .fontWeight(FontWeight.Medium)
      Flex({ wrap: FlexWrap.Wrap }) {
        SmallChip({ label: '未掌握', active: this.filter === WRONG_FILTER_NOT_MASTERED, onTap: (): void => {
          this.filter = WRONG_FILTER_NOT_MASTERED;
          this.refresh();
        } })
        SmallChip({ label: '已掌握', active: this.filter === WRONG_FILTER_MASTERED, onTap: (): void => {
          this.filter = WRONG_FILTER_MASTERED;
          this.refresh();
        } })
        SmallChip({ label: '全部', active: this.filter === WRONG_FILTER_ALL, onTap: (): void => {
          this.filter = WRONG_FILTER_ALL;
          this.refresh();
        } })
      }
      .width('100%')

      Text('题型')
        .fontSize(14)
        .fontWeight(FontWeight.Medium)
      Flex({ wrap: FlexWrap.Wrap }) {
        ForEach(WRONG_BOOK_QUESTION_TYPES, (type: string) => {
          SmallChip({ label: type === '' ? '全部题型' : TYPE_COMPACT_LABELS[type], active: this.questionType === type,
            onTap: (): void => {
              this.questionType = type;
              this.refresh();
            } })
        }, (type: string): string => `wrong-type-${type}`)
      }
      .width('100%')

      Text('复习排序')
        .fontSize(14)
        .fontWeight(FontWeight.Medium)
      Flex({ wrap: FlexWrap.Wrap }) {
        SmallChip({ label: '最近错', active: this.sort === WRONG_SORT_RECENT, onTap: (): void => {
          this.sort = WRONG_SORT_RECENT;
          this.refresh();
        } })
        SmallChip({ label: '错误次数', active: this.sort === WRONG_SORT_COUNT, onTap: (): void => {
          this.sort = WRONG_SORT_COUNT;
          this.refresh();
        } })
        SmallChip({ label: '掌握程度', active: this.sort === WRONG_SORT_MASTERY, onTap: (): void => {
          this.sort = WRONG_SORT_MASTERY;
          this.refresh();
        } })
        SmallChip({ label: '随机', active: this.sort === WRONG_SORT_RANDOM, onTap: (): void => {
          this.sort = WRONG_SORT_RANDOM;
          this.refresh();
        } })
      }
      .width('100%')

      SettingToggleRow({ title: '背题模式', subtitle: '直接看答案和解析', value: this.reciteMode, onToggle: (): void => {
        this.toggleRecite();
      } })
      Row({ space: 10 }) {
        PillButton({ label: this.reviewCount > 0 ? `${this.reciteMode ? '背' : '刷'}当前筛选（${this.reviewCount} 题）`
          : `当前筛选无可${this.reciteMode ? '背' : '刷'}题`,
          primary: true, isEnabled: this.reviewCount > 0, grow: true, onTap: (): void => {
            this.startFilteredPractice();
          } })
        PillButton({ label: '返回', primary: false, isEnabled: true, grow: true, onTap: (): void => {
          router.back();
        } })
      }
      .width('100%')

      if (this.reviewCount === 0 && !this.reciteMode) {
        InfoNotice({ text: this.filter === WRONG_FILTER_MASTERED
          ? '已掌握题不会进入刷错题。需要复习时可先标为未掌握。' : '当前筛选下没有需要复习的错题。' })
      }
    }
    .alignItems(HorizontalAlign.Start)
    .padding(16)
    .backgroundColor(this.themeColors().CARD)
    .borderRadius(14)
    .width('100%')
  }

  @Builder
  smartReviewSection() {
    Column({ space: 10 }) {
      SettingToggleRow({ title: '智能复习', subtitle: '按 1/3/7/15/30 天排期，到期题进入今日复习',
        value: this.smartEnabled, onToggle: (): void => {
          this.repo.setWrongBookSmartReviewEnabled(!this.smartEnabled);
          this.refreshToday();
        } })
      if (this.smartEnabled) {
        Divider().color(this.themeColors().BORDER)
        Text('今日复习')
          .fontSize(14)
          .fontWeight(FontWeight.Medium)
        Text(`未掌握 ${this.today.notMastered} · 已掌握回顾 ${this.today.masteredReview}`)
          .fontSize(13)
          .fontColor(this.themeColors().TEXT_SUB)
        Row() {
          PillButton({ label: this.today.total > 0
            ? `开始今日复习（${this.today.total} 题）` : '今日暂无到期',
            primary: this.today.total > 0,
            isEnabled: this.today.total > 0, grow: false, onTap: (): void => {
              this.startTodayReview();
            } })
        }
        .width('100%')
      }
    }
    .width('100%')
  }

  @Builder
  wrongCard(entry: WrongQuestionEntry) {
    Column({ space: 10 }) {
      Row({ space: 6 }) {
        StatusChip({ label: entry.status === WrongStatus.MASTERED ? '已掌握' : '未掌握',
          tone: entry.status === WrongStatus.MASTERED ? 'green' : 'red' })
        TypeBadge({ type: entry.question.type })
        StatusChip({ label: entry.bankName })
      }
      Text(`${entry.question.number}. ${formatLatexDisplay(entry.question.question)}`)
        .fontSize(15)
        .fontWeight(FontWeight.Medium)
        .maxLines(4)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
        .width('100%')
      Text(formatLatexDisplay(this.correctAnswerText(entry.question)))
        .fontSize(13)
        .fontColor(this.themeColors().TEXT_SUB)
        .width('100%')
      if (!entry.lastWrongJudgeRepaired) {
        Text(`上次答案：${entry.lastAnswer.length > 0 ? formatLatexDisplay(entry.lastAnswer.join(' / ')) : '未作答'}`)
          .fontSize(13)
          .fontColor(this.themeColors().TEXT_SUB)
          .width('100%')
      }
      Text(`错 ${entry.wrongCount} 次，对 ${entry.rightCount} 次` +
        (entry.lastWrongJudgeRepaired ? '' : `，最近错误 ${formatShortTimestamp(entry.lastWrongAt)}`))
        .fontSize(12)
        .fontColor(this.themeColors().TEXT_SUB)
      Row({ space: 10 }) {
        PillButton({ label: entry.status === WrongStatus.MASTERED ? '重新复习' : '标记掌握',
          primary: entry.status !== WrongStatus.MASTERED, isEnabled: true, grow: true, onTap: (): void => {
            this.repo.markWrongQuestionMastered(entry.bankId, entry.question.id,
              entry.status !== WrongStatus.MASTERED);
            this.refresh(entry);
          } })
        PillButton({ label: '移出', primary: false, isEnabled: true, grow: true, onTap: (): void => {
          this.confirmRemove(entry);
        } })
      }
      .width('100%')
      Row({ space: 10 }) {
        PillButton({ label: '打开本题', primary: false, isEnabled: true, grow: false, onTap: (): void => {
          if (this.launchingPractice) { return; }
          if (this.repo.openWrongQuestion(entry, this.reciteMode)) {
            this.launchingPractice = true;
            router.pushUrl({ url: 'pages/PracticePage' }).catch((): void => { this.launchingPractice = false; });
          }
        } })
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
          .layoutWeight(1)
        }
      }
      .width('100%')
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
  scopeSheet() {
    Column({ space: 8 }) {
      Text('错题范围')
        .fontSize(16)
        .fontWeight(FontWeight.Medium)
        .padding({ top: 8 })
      Scroll() {
        Column({ space: 4 }) {
          if (this.sheetTick % 2 === 0) {
            this.scopeSheetBody()
          } else {
            this.scopeSheetBody()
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
          this.showScopeSheet = false;
        } })
      }
      .width('100%')
      .padding({ top: 4 })
    }
    .padding(20)
    .width('100%')
  }

  @Builder
  scopeSheetBody() {
    Column({ space: 4 }) {
      if (this.repo.activeBank() !== null) {
        this.scopeRow('当前题库', (this.repo.activeBank() as QuizBank).name,
          this.repo.settings.wrongBookScopeMode === WRONG_BOOK_SCOPE_CURRENT_BANK, (): void => {
            this.repo.setWrongBookScopeMode(WRONG_BOOK_SCOPE_CURRENT_BANK, '');
            this.showScopeSheet = false;
            this.refresh();
          })
      }
      this.scopeRow('全部题库', `${this.repo.wrongBook.length} 题`,
        this.repo.settings.wrongBookScopeMode === WRONG_BOOK_SCOPE_ALL_BANKS, (): void => {
          this.repo.setWrongBookScopeMode(WRONG_BOOK_SCOPE_ALL_BANKS, '');
          this.showScopeSheet = false;
          this.refresh();
        })
      ForEach(this.scopeGroups(), (group: BankGroup) => {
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
            this.scopeRow(group.name, `${group.total} 题`,
              this.repo.settings.wrongBookScopeMode === WRONG_BOOK_SCOPE_GROUP &&
              this.repo.settings.wrongBookScopeGroupName === group.name, (): void => {
                this.repo.setWrongBookScopeMode(WRONG_BOOK_SCOPE_GROUP, group.name);
                this.showScopeSheet = false;
                this.refresh();
              })
          }
          .width('100%')
          if (this.isGroupExpanded(group.name)) {
            ForEach(group.banks, (bank: QuizBank) => {
              Row() {
                this.scopeRow(bank.name, `${this.bankCounts.get(bank.id) ?? 0} 题`,
                  this.repo.settings.wrongBookScopeMode === WRONG_BOOK_SCOPE_BANK &&
                  this.repo.settings.wrongBookScopeBankId === bank.id, (): void => {
                    this.repo.setWrongBookScopeMode(WRONG_BOOK_SCOPE_BANK, bank.id);
                    this.showScopeSheet = false;
                    this.refresh();
                  })
              }
              .padding({ left: 34 })
              .width('100%')
            }, (bank: QuizBank): string => bank.id)
          }
        }
        .width('100%')
      }, (group: BankGroup): string => `scope-${group.name}`)
    }
    .width('100%')
  }

  @Builder
  scopeRow(title: string, sub: string, selected: boolean, onTap: () => void) {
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
