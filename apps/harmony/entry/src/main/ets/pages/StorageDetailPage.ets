/**
 * 存储管理二级详情页：
 * - view=banks：题库汇总、各题库占用与单库清理 AI 缓存、只读学习数据明细
 * - view=cache：AI 单题缓存、无主题图、临时文件、系统缓存单项清理与全部清理
 */
import { common } from '@kit.AbilityKit';
import { AiSingleQuestionCache } from '../ai/AiSingleQuestionCache';
import { QuizRepository } from '../state/QuizRepository';
import {
  BankStorageItem,
  StorageReport,
  clearOrphanImages,
  clearSingleQuestionAiCache,
  clearSystemCaches,
  clearTempTargets,
  collectStorageReport
} from '../state/StorageFiles';
import { formatBytes } from '../state/StorageUsage';
import { InfoNotice, MisakaColors, PillButton } from './common/QuizWidgets';

@Entry
@Component
struct StorageDetailPage {
  @StorageProp('quizThemeMode') themeMode: string = 'light';

  private themeColors(): MisakaColors {
    return MisakaColors.forMode(this.themeMode);
  }

  private repo: QuizRepository = QuizRepository.getInstance();
  @State viewMode: string = 'banks';
  @State tick: number = 0;
  @State busy: boolean = false;
  @State loading: boolean = false;
  @State report: StorageReport | null = null;
  @State statusText: string = '';
  @State statusWarning: boolean = false;
  private loadSeq: number = 0;

  private context(): common.UIAbilityContext {
    return this.getUIContext().getHostContext() as common.UIAbilityContext;
  }

  aboutToAppear(): void {
    const params = this.getUIContext().getRouter().getParams() as Record<string, string> | undefined;
    this.viewMode = params !== undefined && params['view'] === 'cache' ? 'cache' : 'banks';
  }

  onPageShow(): void {
    void this.refreshReport();
  }

  private setStatus(text: string, warning: boolean): void {
    this.statusText = text;
    this.statusWarning = warning;
    this.tick += 1;
  }

  private async refreshReport(): Promise<void> {
    const seq = ++this.loadSeq;
    this.loading = true;
    this.tick += 1;
    try {
      const next = await collectStorageReport(this.context(), this.repo);
      if (seq === this.loadSeq) {
        this.report = next;
      }
    } catch (_err) {
      if (seq === this.loadSeq && this.report === null) {
        this.report = new StorageReport();
      }
    } finally {
      if (seq === this.loadSeq) {
        this.loading = false;
        this.tick += 1;
      }
    }
  }

  private headerSubtitle(): string {
    if (this.report === null) {
      return '统计中…';
    }
    if (this.viewMode === 'cache') {
      return formatBytes(this.report.cacheSectionBytes);
    }
    return `${this.report.bankItems.length} 个题库 · ${formatBytes(this.report.banksSectionBytes)}`;
  }

  private hasBankAiCache(item: BankStorageItem): boolean {
    return item.aiUsage.analyses > 0 || item.aiUsage.turns > 0 || item.aiUsage.bytes > 0;
  }

  private hasAnyClearableCache(r: StorageReport | null): boolean {
    if (r === null) {
      return false;
    }
    return r.aiCacheBytes > 0 ||
      (!r.orphanUnavailable && r.orphanImageCount > 0) ||
      r.tempFileCount > 0 ||
      (r.bundleStatsAvailable && r.systemCacheBytes > 0);
  }

  private confirmClearBankAi(item: BankStorageItem): void {
    if (this.busy || !this.hasBankAiCache(item)) {
      return;
    }
    this.getUIContext().showAlertDialog({
      message: `确认清理「${item.bankName}」的 AI 缓存？将删除 ${item.aiUsage.analyses} 条单题解析与 ${item.aiUsage.turns} 轮问答（约 ${formatBytes(item.aiUsage.bytes)}）。题目、笔记与学习记录保留。`,
      primaryButton: {
        value: '确认清理',
        action: (): void => {
          void this.executeBankAiClear(item);
        }
      },
      secondaryButton: { value: '取消', action: (): void => {} }
    });
  }

  private async executeBankAiClear(item: BankStorageItem): Promise<void> {
    if (this.busy) {
      return;
    }
    this.busy = true;
    this.setStatus(`正在清理「${item.bankName}」的 AI 缓存…`, false);
    try {
      AiSingleQuestionCache.clearBank(this.context().filesDir, item.bankId);
      await this.refreshReport();
      this.setStatus(`已清理「${item.bankName}」的 AI 缓存（原约 ${formatBytes(item.aiUsage.bytes)}）。`, false);
    } catch (_err) {
      this.setStatus(`清理「${item.bankName}」的 AI 缓存失败，请重试。`, true);
    } finally {
      this.busy = false;
      this.tick += 1;
    }
  }

  private confirmClearCacheKind(kind: string): void {
    const r = this.report;
    if (this.busy || r === null) {
      return;
    }
    let message = '';
    if (kind === 'ai') {
      if (r.aiCacheBytes <= 0) { return; }
      message = `确认清理全部 AI 单题解析与问 AI 缓存（${formatBytes(r.aiCacheBytes)}）？`;
    } else if (kind === 'orphan') {
      if (r.orphanUnavailable || r.orphanImageCount <= 0) { return; }
      message = `确认清理 ${r.orphanImageCount} 个无主题图（${formatBytes(r.orphanImageBytes)}）？操作不可恢复。`;
    } else if (kind === 'temp') {
      if (r.tempFileCount <= 0) { return; }
      message = `确认清理 ${r.tempFileCount} 个临时文件（${formatBytes(r.tempBytes)}）？`;
    } else if (kind === 'system') {
      if (!r.bundleStatsAvailable || r.systemCacheBytes <= 0) { return; }
      message = `确认清理系统缓存（${formatBytes(r.systemCacheBytes)}）？`;
    } else {
      return;
    }
    this.getUIContext().showAlertDialog({
      message: message,
      primaryButton: {
        value: '确认清理',
        action: (): void => {
          void this.executeCacheClear([kind]);
        }
      },
      secondaryButton: { value: '取消', action: (): void => {} }
    });
  }

  private confirmClearAllCache(): void {
    const r = this.report;
    if (this.busy || !this.hasAnyClearableCache(r) || r === null) {
      return;
    }
    const lines: string[] = [];
    const kinds: string[] = [];
    if (r.aiCacheBytes > 0) {
      kinds.push('ai');
      lines.push(`· AI 单题解析与问 AI：${formatBytes(r.aiCacheBytes)}`);
    }
    if (!r.orphanUnavailable && r.orphanImageCount > 0) {
      kinds.push('orphan');
      lines.push(`· 无主题图：${formatBytes(r.orphanImageBytes)}（${r.orphanImageCount} 个文件）`);
    }
    if (r.tempFileCount > 0) {
      kinds.push('temp');
      lines.push(`· 临时文件：${formatBytes(r.tempBytes)}（${r.tempFileCount} 个文件）`);
    }
    if (r.bundleStatsAvailable && r.systemCacheBytes > 0) {
      kinds.push('system');
      lines.push(`· 系统缓存：${formatBytes(r.systemCacheBytes)}`);
    }
    const summary = `将清理以下缓存：\n${lines.join('\n')}\n共约 ${formatBytes(r.clearableCacheBytes())}。题库、错题、收藏、笔记与学习记录不会受影响。`;
    this.getUIContext().showAlertDialog({
      message: summary,
      primaryButton: {
        value: '确认清理',
        action: (): void => {
          void this.executeCacheClear(kinds);
        }
      },
      secondaryButton: { value: '取消', action: (): void => {} }
    });
  }

  private async executeCacheClear(kinds: string[]): Promise<void> {
    const before = this.report;
    if (this.busy || before === null || kinds.length === 0) {
      return;
    }
    this.busy = true;
    this.setStatus('正在清理缓存…', false);
    const context = this.context();
    const filesDir = context.filesDir;
    let failures = 0;
    let knownBefore = 0;
    let knownAfter = 0;
    try {
      if (kinds.includes('ai')) {
        knownBefore += before.aiCacheBytes;
        failures += await clearSingleQuestionAiCache(filesDir);
      }
      if (kinds.includes('orphan') && !before.orphanUnavailable) {
        knownBefore += before.orphanImageBytes;
        failures += await clearOrphanImages(filesDir, before.orphanPaths);
      }
      if (kinds.includes('temp')) {
        knownBefore += before.tempBytes;
        failures += await clearTempTargets(before.tempFilePaths, before.tempDirPaths);
      }
      if (kinds.includes('system') && before.bundleStatsAvailable) {
        knownBefore += before.systemCacheBytes;
        failures += await clearSystemCaches(context);
      }
      await this.refreshReport();
      const after = this.report;
      if (after !== null) {
        if (kinds.includes('ai')) { knownAfter += after.aiCacheBytes; }
        if (kinds.includes('orphan') && !after.orphanUnavailable) { knownAfter += after.orphanImageBytes; }
        if (kinds.includes('temp')) { knownAfter += after.tempBytes; }
        if (kinds.includes('system') && after.bundleStatsAvailable) { knownAfter += after.systemCacheBytes; }
      }
      const freed = Math.max(0, knownBefore - knownAfter);
      if (failures > 0) {
        this.setStatus(`部分文件清理失败（共 ${failures} 项未能删除），其余已更新。`, true);
      } else if (freed > 0) {
        this.setStatus(`清理完成，已释放 ${formatBytes(freed)}。`, false);
      } else {
        this.setStatus('已完成清理，当前统计已更新。', false);
      }
    } catch (_err) {
      this.setStatus('清理过程中出现异常，请重试。', true);
    } finally {
      this.busy = false;
      this.tick += 1;
    }
  }

  build() {
    Column() {
      Row({ space: 12 }) {
        Text('‹ 返回')
          .fontSize(16)
          .fontColor(this.themeColors().TEXT)
          .onClick((): void => {
            this.getUIContext().getRouter().back();
          })
        Text(this.viewMode === 'cache' ? '缓存管理' : '题库存储')
          .fontSize(20)
          .fontWeight(FontWeight.Bold)
          .fontColor(this.themeColors().TEXT)
        Blank()
        Text(this.tick >= 0 ? this.headerSubtitle() : '')
          .fontSize(13)
          .fontColor(this.themeColors().TEXT_SUB)
      }
      .width('100%')
      .padding(16)

      Scroll() {
        Column() {
          if (this.tick % 2 === 0) {
            this.pageBody()
          } else {
            this.pageBody()
          }
        }
        .width('100%')
        .alignItems(HorizontalAlign.Center)
        .padding({ left: 16, right: 16, bottom: 24 })
      }
      .layoutWeight(1)
      .scrollBar(BarState.Off)
      .width('100%')
    }
    .width('100%')
    .height('100%')
    .backgroundColor(this.themeColors().BG)
  }

  @Builder
  pageBody() {
    Column({ space: 14 }) {
      if (this.statusText.length > 0) {
        Column() {
          InfoNotice({ text: this.statusText, warning: this.statusWarning })
        }
        .constraintSize({ maxWidth: 760 })
        .width('100%')
      }

      if (this.report === null) {
        Column({ space: 8 }) {
          Text('正在统计存储占用…')
            .fontSize(15)
            .fontColor(this.themeColors().TEXT_SUB)
        }
        .constraintSize({ maxWidth: 760 })
        .backgroundColor(this.themeColors().CARD)
        .borderRadius(12)
        .padding(20)
        .width('100%')
      } else if (this.viewMode === 'cache') {
        this.cacheView(this.report)
      } else {
        this.banksView(this.report)
      }

      PillButton({
        label: '返回',
        primary: false,
        isEnabled: true,
        onTap: (): void => {
          this.getUIContext().getRouter().back();
        }
      })
    }
    .width('100%')
    .alignItems(HorizontalAlign.Center)
  }

  @Builder
  banksView(r: StorageReport) {
    Column({ space: 14 }) {
      // 顶部汇总卡
      Column({ space: 10 }) {
        Row({ space: 8 }) {
          Text('题库存储汇总')
            .fontSize(16)
            .fontWeight(FontWeight.Medium)
            .fontColor(this.themeColors().TEXT)
          Blank()
          Text(formatBytes(r.banksSectionBytes))
            .fontSize(15)
            .fontWeight(FontWeight.Medium)
            .fontColor(this.themeColors().PRIMARY)
        }
        .width('100%')

        this.kvRow('题目内容', formatBytes(r.totalBankContentBytes))
        this.kvRow(`题图资源（${r.totalBankImageCount} 张）`, formatBytes(r.totalBankImageBytes))
        this.kvRow('学习数据', formatBytes(r.studyDataTotalBytes))

        Text('各题库「清理 AI 缓存」仅删除该题库的单题 AI 解析与问 AI 记录（该部分大小归入「缓存」分类）。如需删除题库请前往「题库管理」。')
          .fontSize(12)
          .fontColor(this.themeColors().TEXT_SUB)
          .width('100%')
      }
      .constraintSize({ maxWidth: 760 })
      .backgroundColor(this.themeColors().CARD)
      .borderRadius(12)
      .padding(14)
      .width('100%')

      if (r.bankItems.length === 0) {
        Column() {
          InfoNotice({ text: '当前没有本地题库。', warning: false })
        }
        .constraintSize({ maxWidth: 760 })
        .width('100%')
      } else {
        Column({ space: 10 }) {
          ForEach(r.bankItems, (item: BankStorageItem) => {
            Column({ space: 8 }) {
              Row({ space: 10 }) {
                Column({ space: 2 }) {
                  Text(item.bankName)
                    .fontSize(15)
                    .fontWeight(FontWeight.Medium)
                    .fontColor(this.themeColors().TEXT)
                    .maxLines(1)
                    .textOverflow({ overflow: TextOverflow.Ellipsis })
                  Text(`${item.groupName} · ${item.questionCount} 题`)
                    .fontSize(12)
                    .fontColor(this.themeColors().TEXT_SUB)
                }
                .alignItems(HorizontalAlign.Start)
                .layoutWeight(1)

                Text(formatBytes(item.totalBytes))
                  .fontSize(15)
                  .fontWeight(FontWeight.Medium)
                  .fontColor(this.themeColors().PRIMARY)
              }
              .width('100%')

              Text(`题目 ${formatBytes(item.contentBytes)} · 题图 ${item.imageCount} 张 ${formatBytes(item.imageBytes)} · AI 缓存 ${formatBytes(item.aiUsage.bytes)}（${item.aiUsage.analyses} 解析 / ${item.aiUsage.turns} 问答）`)
                .fontSize(12)
                .fontColor(this.themeColors().TEXT_SUB)
                .width('100%')

              Row() {
                Blank()
                this.actionButton(
                  '清理 AI 缓存',
                  !this.busy && this.hasBankAiCache(item),
                  false,
                  (): void => {
                    this.confirmClearBankAi(item);
                  }
                )
              }
              .width('100%')
            }
            .backgroundColor(this.themeColors().CARD)
            .borderRadius(12)
            .padding(14)
            .width('100%')
          }, (item: BankStorageItem): string => item.bankId)
        }
        .constraintSize({ maxWidth: 760 })
        .width('100%')
      }

      // 学习数据（只读）
      Column({ space: 8 }) {
        Row({ space: 8 }) {
          Text('学习数据（只读）')
            .fontSize(16)
            .fontWeight(FontWeight.Medium)
            .fontColor(this.themeColors().TEXT)
          Blank()
          Text(formatBytes(r.studyDataTotalBytes))
            .fontSize(14)
            .fontColor(this.themeColors().TEXT_SUB)
        }
        .width('100%')

        this.kvRow(`错题本（${this.repo.wrongBook.length} 条）`, formatBytes(r.wrongBookBytes))
        this.kvRow(`收藏夹（${this.repo.favoriteQuestions.length} 条）`, formatBytes(r.favoritesBytes))
        this.kvRow(`斩题记录（${this.repo.slashedQuestions.length} 条）`, formatBytes(r.slashedBytes))
        this.kvRow(`待做笔记（${this.repo.pendingNotes.length} 条）`, formatBytes(r.pendingNotesBytes))
        this.kvRow(`学习记录（${this.repo.studyRecords.length} 条）`, formatBytes(r.studyRecordsBytes))
        this.kvRow(`练习存档（${r.practiceSnapshotCount} 场）`, formatBytes(r.practiceSavedBytes))
        if (r.studyExtraImageBytes > 0 || r.studyExtraImageCount > 0) {
          this.kvRow(`学习数据独享题图（${r.studyExtraImageCount} 张）`, formatBytes(r.studyExtraImageBytes))
        }
      }
      .constraintSize({ maxWidth: 760 })
      .backgroundColor(this.themeColors().CARD)
      .borderRadius(12)
      .padding(14)
      .width('100%')
    }
    .width('100%')
    .alignItems(HorizontalAlign.Center)
  }

  @Builder
  cacheView(r: StorageReport) {
    Column({ space: 14 }) {
      Column({ space: 6 }) {
        Row({ space: 8 }) {
          Text('可清理缓存')
            .fontSize(16)
            .fontWeight(FontWeight.Medium)
            .fontColor(this.themeColors().TEXT)
          Blank()
          Text(formatBytes(r.cacheSectionBytes))
            .fontSize(16)
            .fontWeight(FontWeight.Medium)
            .fontColor(this.themeColors().PRIMARY)
        }
        .width('100%')

        Text('清理后不影响本地题库、错题本、收藏夹、笔记本和学习记录。')
          .fontSize(12)
          .fontColor(this.themeColors().TEXT_SUB)
          .width('100%')
      }
      .constraintSize({ maxWidth: 760 })
      .backgroundColor(this.themeColors().CARD)
      .borderRadius(12)
      .padding(14)
      .width('100%')

      Column({ space: 10 }) {
        this.cacheItemRow(
          'AI 单题解析与问 AI',
          '单题 AI 解析与多轮追问缓存（含已删题库遗留）',
          r.aiCacheAnalysisCount + r.aiCacheTurnCount > 0
            ? `${formatBytes(r.aiCacheBytes)} · ${r.aiCacheAnalysisCount} 解析 / ${r.aiCacheTurnCount} 问答`
            : formatBytes(r.aiCacheBytes),
          !this.busy && r.aiCacheBytes > 0,
          (): void => {
            this.confirmClearCacheKind('ai');
          }
        )
        this.cacheItemRow(
          '无主题图',
          '题库与学习数据均未引用的图片（跳过 1 小时内文件）',
          r.orphanUnavailable
            ? '无法统计（存档异常）'
            : `${formatBytes(r.orphanImageBytes)} · ${r.orphanImageCount} 个文件`,
          !this.busy && !r.orphanUnavailable && r.orphanImageCount > 0,
          (): void => {
            this.confirmClearCacheKind('orphan');
          }
        )
        this.cacheItemRow(
          '临时文件',
          '导入/导出残留包、未完成临时写入与 temp 旧文件（跳过 1 小时内文件）',
          `${formatBytes(r.tempBytes)} · ${r.tempFileCount} 个文件`,
          !this.busy && r.tempFileCount > 0,
          (): void => {
            this.confirmClearCacheKind('temp');
          }
        )
        this.cacheItemRow(
          '系统缓存',
          '应用 cache 目录中的系统与图片解码缓存',
          r.bundleStatsAvailable ? formatBytes(r.systemCacheBytes) : '无法统计',
          !this.busy && r.bundleStatsAvailable && r.systemCacheBytes > 0,
          (): void => {
            this.confirmClearCacheKind('system');
          }
        )
      }
      .constraintSize({ maxWidth: 760 })
      .backgroundColor(this.themeColors().CARD)
      .borderRadius(12)
      .padding(14)
      .width('100%')

      Column() {
        PillButton({
          label: this.busy ? '正在清理…' : '全部清理',
          primary: true,
          emphasize: true,
          isEnabled: !this.busy && this.hasAnyClearableCache(r),
          onTap: (): void => {
            this.confirmClearAllCache();
          }
        })
      }
      .constraintSize({ maxWidth: 760 })
      .width('100%')
      .alignItems(HorizontalAlign.Center)

      Column() {
        InfoNotice({
          text: 'AI 题库分析、Token 用量与云同步合并前备份不属于可清理缓存，已计入「其他」以防误删。',
          warning: false
        })
      }
      .constraintSize({ maxWidth: 760 })
      .width('100%')
    }
    .width('100%')
    .alignItems(HorizontalAlign.Center)
  }

  @Builder
  kvRow(label: string, value: string) {
    Row({ space: 8 }) {
      Text(label)
        .fontSize(13)
        .fontColor(this.themeColors().TEXT_SUB)
        .layoutWeight(1)
      Text(value)
        .fontSize(13)
        .fontColor(this.themeColors().TEXT)
    }
    .width('100%')
  }

  @Builder
  cacheItemRow(title: string, desc: string, sizeText: string, enabled: boolean, onTap: () => void) {
    Row({ space: 10 }) {
      Column({ space: 3 }) {
        Text(title)
          .fontSize(15)
          .fontWeight(FontWeight.Medium)
          .fontColor(this.themeColors().TEXT)
        Text(desc)
          .fontSize(12)
          .fontColor(this.themeColors().TEXT_SUB)
        Text(sizeText)
          .fontSize(13)
          .fontColor(enabled ? this.themeColors().PRIMARY : this.themeColors().TEXT_SUB)
      }
      .alignItems(HorizontalAlign.Start)
      .layoutWeight(1)

      this.actionButton('清理', enabled, true, onTap)
    }
    .width('100%')
    .padding(12)
    .borderRadius(10)
    .backgroundColor(this.themeColors().MUTED)
  }

  @Builder
  actionButton(label: string, enabled: boolean, emphasize: boolean, onTap: () => void) {
    Text(label)
      .fontSize(13)
      .fontWeight(FontWeight.Medium)
      .fontColor(!enabled
        ? this.themeColors().TEXT_DISABLED
        : (emphasize ? this.themeColors().PRIMARY : this.themeColors().AMBER))
      .backgroundColor(!enabled
        ? this.themeColors().BG
        : (emphasize ? this.themeColors().PRIMARY_SOFT : this.themeColors().AMBER_SOFT))
      .border({
        width: 1,
        color: !enabled
          ? this.themeColors().BORDER
          : (emphasize ? this.themeColors().PRIMARY : this.themeColors().AMBER)
      })
      .borderRadius(16)
      .padding({ left: 14, right: 14, top: 7, bottom: 7 })
      .opacity(enabled ? 1 : 0.75)
      .onClick((): void => {
        if (enabled) {
          onTap();
        }
      })
  }
}
