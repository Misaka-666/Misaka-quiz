import { StoreResult } from '../state/FileStore';
import { diagnostics, LogView, logLine, logError, logReport, logFormat, LogOperation } from '../state/Diagnostics';
import { util } from '@kit.ArkTS';
/**
 * M6 数据管理 — 导入备份（ZIP/JSON）、多选题库导出、完整备份导出、清除数据。
 * 1:1 对齐 Android DataManagementScreen（MeScreen.kt）；ZIP 经系统 picker 保存。
 */
import { router } from '@kit.ArkUI';
import { picker } from '@kit.CoreFileKit';
import { fileIo } from '@kit.CoreFileKit';
import { common } from '@kit.AbilityKit';
import { QuizRepository } from '../state/QuizRepository';
import { AiSingleQuestionCache } from '../ai/AiSingleQuestionCache';
import { AiUsageStore } from '../ai/AiUsageStore';
import { StorageReport, collectStorageReport } from '../state/StorageFiles';
import { formatBytes } from '../state/StorageUsage';
import { QuizBank } from '../domain/Models';
import { readUriBytes, baseNameOf } from '../importer/ImportDecoder';
import { MisakaColors, PillButton, InfoNotice } from './common/QuizWidgets';

function backupTimeStamp(): string {
  const now = new Date();
  const p = (v: number): string => v.toString().padStart(2, '0');
  return `${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}_${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}`;
}

function writeBytesToUri(uri: string, bytes: ArrayBuffer): boolean {
  try {
    const file: fileIo.File = fileIo.openSync(uri, fileIo.OpenMode.READ_WRITE | fileIo.OpenMode.CREATE | fileIo.OpenMode.TRUNC);
    try {
      if (fileIo.writeSync(file.fd, bytes) !== bytes.byteLength) { return false; }
    } finally {
      fileIo.closeSync(file);
    }
    return true;
  } catch (_err) {
    return false;
  }
}

@Entry
@Component
struct DataManagerPage {

  @StorageProp('quizThemeMode') themeMode: string = 'light';

  private themeColors(): MisakaColors {
    return MisakaColors.forMode(this.themeMode);
  }
  private repo: QuizRepository = QuizRepository.getInstance();
  @State tick: number = 0;
  @State busy: boolean = false;
  @State statusText: string = '';
  @State statusWarning: boolean = false;
  @State showLogs: boolean = false;
  @State logAll: boolean = false;
  @State logPage: number = 0;
  @State logFocus: number = -1;
  @State logNotice: string = '';
  @State logBytes: number = 0;
  private logRows: number[][] = [];
  private logErrors: number[][] = [];
  @State showBankSheet: boolean = false;
  @State showClearDialog: boolean = false;
  @State selectedBanks: Record<string, boolean> = {};
  @State storageReport: StorageReport | null = null;
  @State storageLoading: boolean = false;
  private storageLoadSeq: number = 0;

  onPageShow(): void {
    this.tick += 1;
    void this.refreshStorage();
  }

  private async refreshStorage(): Promise<void> {
    const seq = ++this.storageLoadSeq;
    this.storageLoading = true;
    this.tick += 1;
    try {
      const report = await collectStorageReport(this.context(), this.repo);
      if (seq === this.storageLoadSeq) {
        this.storageReport = report;
      }
    } catch (_err) {
      if (seq === this.storageLoadSeq) {
        this.storageReport = new StorageReport();
      }
    } finally {
      if (seq === this.storageLoadSeq) {
        this.storageLoading = false;
        this.tick += 1;
      }
    }
  }

  private storageSummaryLabel(): string {
    if (this.storageReport === null) {
      return '统计中…';
    }
    if (!this.storageReport.bundleStatsAvailable) {
      return '系统统计不可用';
    }
    if (!this.storageReport.hasReliableDataStats()) {
      return `应用本体 ${formatBytes(this.storageReport.appBytes)}`;
    }
    return `共 ${formatBytes(this.storageReport.totalAppBytes)}`;
  }

  private openStorageDetail(view: string): void {
    this.getUIContext().getRouter().pushUrl({
      url: 'pages/StorageDetailPage',
      params: { view: view }
    });
  }

  private context(): common.UIAbilityContext {
    return this.getUIContext().getHostContext() as common.UIAbilityContext;
  }

  private allBankIdsSelected(): boolean {
    for (const bank of this.repo.banks) {
      if (!this.selectedBanks[bank.id]) {
        return false;
      }
    }
    return this.repo.banks.length > 0;
  }

  private selectedBankIdSet(): Set<string> {
    const ids = new Set<string>();
    for (const bank of this.repo.banks) {
      if (this.selectedBanks[bank.id]) {
        ids.add(bank.id);
      }
    }
    return ids;
  }

  private report(message: string, warning: boolean): void {
    this.statusText = message;
    this.statusWarning = warning;
    this.tick += 1;
  }

  private async saveZipBytes(bytes: ArrayBuffer | null, fileName: string, op: LogOperation): Promise<void> {
    if (bytes === null) {
      diagnostics.end(op, '失败');
      this.report('导出失败：备份构建失败。', true);
      return;
    }
    try {
      const savePicker = new picker.DocumentViewPicker(this.context());
      const options = new picker.DocumentSaveOptions();
      options.newFileNames = [fileName];
      // 打开 picker 前清状态：picker 是模态的；且系统 picker 被返回键取消时
      // save() 的 promise 可能不落地，不能把 busy/提示押在它身上
      this.statusText = '';
      this.tick += 1;
      const uris: string[] = await savePicker.save(options);
      if (uris.length === 0) {
        diagnostics.end(op, '取消');
        // 取消保存不是失败，对齐 Android：picker 取消不提示
        return;
      }
      const ok = writeBytesToUri(uris[0], bytes);
      diagnostics.end(op, ok ? '完成' : '写入失败');
      this.report(ok ? `已导出 ZIP 备份：${fileName}` : '导出失败：无法写入文件。', !ok);
    } catch (_err) {
      diagnostics.end(op, '写入失败');
      this.report('导出失败：无法写入文件。', true);
    }
  }

  private async exportFull(): Promise<void> {
    if (this.busy) {
      return;
    }
    this.busy = true;
    this.report('正在构建完整备份…', false);
    const op = diagnostics.begin('导出备份', this.repo.banks.length);
    const bytes = await this.repo.exportFullBackupZip();
    this.busy = false;
    await this.saveZipBytes(bytes, `misaka_full_backup_${backupTimeStamp()}.zip`, op);
  }

  private async exportSelected(): Promise<void> {
    const ids = this.selectedBankIdSet();
    if (ids.size === 0) {
      this.report('请至少选择一个题库。', true);
      return;
    }
    this.showBankSheet = false;
    this.busy = true;
    this.report('正在构建题库备份…', false);
    const op = diagnostics.begin('导出备份', ids.size);
    const bytes = await this.repo.exportBanksBackupZip(ids);
    this.busy = false;
    await this.saveZipBytes(bytes, `misaka_selected_banks_${backupTimeStamp()}.zip`, op);
  }

  private async importBackup(): Promise<void> {
    if (this.busy) {
      return;
    }
    this.busy = true;
    try {
      const docPicker = new picker.DocumentViewPicker(this.context());
      const options: picker.DocumentSelectOptions = {
        fileSuffixFilters: ['.zip', '.json'],
        maxSelectNumber: 1
      };
      this.busy = false;
      const uris: string[] = await docPicker.select(options);
      if (uris.length === 0) {
        return;
      }
      this.busy = true;
      const bytes = readUriBytes(uris[0]);
      if (bytes === null || bytes.byteLength === 0) {
        this.busy = false;
        diagnostics.record('恢复备份', '读取失败');
        this.report('导入失败：没有读取到有效内容。', true);
        return;
      }
      const fileName = baseNameOf(uris[0]);
      const op = diagnostics.begin('恢复备份', logFormat(fileName));
      const before = this.repo.banks.length;
      let message = '';
      const status = new StoreResult();
      try { message = await this.repo.importBackupBytes(fileName, bytes, status); }
      finally {
        diagnostics.end(op, status.result,
          logFormat(fileName), Math.max(0, this.repo.banks.length - before));
      }
      this.report(message, message.indexOf('失败') >= 0);
      void this.refreshStorage();
    } catch (_err) {
      this.report('导入失败：选择文件取消或读取失败。', true);
    }
    this.busy = false;
  }

  private confirmClear(): void {
    this.getUIContext().showAlertDialog({
      message: '确认清除本地全部数据？题库、错题本、笔记本、学习记录、当前状态、诊断日志和 Token 用量都会删除。Token 用量不包含在备份中。' +
        (this.repo.cloud.enabled() ? '请先导出备份。本机将退出登录，未上传的更改会丢失。服务器上的数据保留。' : '') + '操作不可撤销。',
      primaryButton: {
        value: '确认清除',
        action: (): void => {
          try {
            this.repo.clearAllLocalData();
          } catch (err) {
            this.report((err as Error).message, true);
            return;
          }
          void diagnostics.clear().catch((): void => { this.report('诊断日志未清除，请重试。', true); });
          this.setLogView(new LogView());
          AiSingleQuestionCache.clearAll(this.context().filesDir);
          this.selectedBanks = {};
          const cleared = AiUsageStore.clear();
          try {
            const images = this.context().filesDir + '/question_assets';
            if (fileIo.accessSync(images)) { fileIo.rmdirSync(images); }
          } catch (_) {
            this.report('本机图片清理失败，请重试。', true);
            return;
          }
          this.report(cleared ? '已清除本地全部数据。' : '其他数据已清除，Token 用量未能完全清除。', cleared);
          void this.refreshStorage();
        }
      },
      secondaryButton: { value: '取消', action: (): void => {} }
    });
  }

  private setLogView(view: LogView): void {
    this.logRows = view.rows.slice().reverse();
    this.logErrors = this.logRows.filter(logError);
    this.logBytes = view.bytes;
    this.logPage = 0;
    this.logFocus = -1;
    this.logNotice = view.damaged ? '已跳过损坏记录 ' + view.damaged + ' 条' : '';
  }

  private async openLogs(): Promise<void> {
    try {
      this.setLogView(await diagnostics.view());
      this.logAll = false;
      this.showLogs = true;
    } catch (_) { this.report('日志读取失败，请检查存储空间。', true); }
  }

  private async exportLogs(): Promise<void> {
    this.logNotice = '';
    try {
      const options = new picker.DocumentSaveOptions();
      options.newFileNames = ['Misaka_' + backupTimeStamp() + '.txt'];
      const uris = await new picker.DocumentViewPicker(this.context()).save(options);
      if (!uris.length) { return; }
      const text = logReport(await diagnostics.view());
      const bytes = new util.TextEncoder().encodeInto(text);
      const ok = writeBytesToUri(uris[0], bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
      this.logNotice = ok ? '日志已导出' : '日志写入失败';
    } catch (_) { this.logNotice = '日志导出失败'; }
  }

  private confirmLogClear(): void {
    this.getUIContext().showAlertDialog({
      message: '清空本机诊断日志？已导出的文件会保留。',
      primaryButton: { value: '清空', action: (): void => {
        diagnostics.clear().then((): void => { this.setLogView(new LogView()); })
          .catch((): void => { this.logNotice = '清空失败，请重试'; });
      } },
      secondaryButton: { value: '取消', action: (): void => {} }
    });
  }

  private visibleLogs(): number[][] {
    const rows = this.logAll ? this.logRows : this.logErrors;
    return rows.slice(this.logPage * 30, this.logPage * 30 + 30);
  }

  private logContext(row: number[]): string {
    const index = this.logRows.indexOf(row);
    return this.logRows.filter((other: number[], i: number): boolean =>
      other[2] === row[2] && (other[4] === row[4] || Math.abs(i - index) <= 3))
      .reverse().map(logLine).join('\n');
  }

  @Builder
  logSheet() {
    Column({ space: 12 }) {
      Row() {
        Text('诊断日志').fontSize(16).fontWeight(FontWeight.Medium).fontColor(this.themeColors().TEXT)
        Text(formatBytes(this.logBytes)).margin({ left: 12 }).fontSize(13).fontColor(this.themeColors().TEXT_SUB)
      }.width('100%')
      Row({ space: 12 }) {
        Text(this.logAll ? '全部记录' : '最近异常').fontSize(15).fontColor(this.themeColors().TEXT)
        Blank()
        Text(this.logAll ? '只看异常' : '查看全部').fontSize(15).fontColor(this.themeColors().PRIMARY)
          .padding(8).onClick((): void => { this.logAll = !this.logAll; this.logPage = 0; this.logFocus = -1; })
      }.width('100%')
      Scroll() {
        Column({ space: 8 }) {
          if (this.logBytes === 0 || this.visibleLogs().length === 0) {
            Text(this.logAll ? '暂无记录' : '暂无异常').fontSize(15).fontColor(this.themeColors().TEXT_SUB).padding(24)
          }
          ForEach(this.logBytes > 0 ? this.visibleLogs() : [], (row: number[]) => {
            Column({ space: 8 }) {
              Text(logLine(row)).fontSize(13).width('100%')
                .fontColor(logError(row) ? this.themeColors().WARN : this.themeColors().TEXT)
              if (this.logFocus === this.logRows.indexOf(row)) {
                Text(this.logContext(row)).fontSize(13).width('100%').fontColor(this.themeColors().TEXT_SUB)
              }
            }.width('100%').padding(12).borderRadius(10).backgroundColor(this.themeColors().MUTED)
            .onClick((): void => {
              const index = this.logRows.indexOf(row);
              this.logFocus = this.logFocus === index ? -1 : index;
            })
          }, (row: number[]): string => row[2] + '/' + row[3])
        }.width('100%')
      }.layoutWeight(1).align(Alignment.Top)
      if (this.logBytes > 0 && (this.logAll ? this.logRows.length : this.logErrors.length) > 30) {
        Row({ space: 12 }) {
          PillButton({ label: '上一页', primary: false, isEnabled: this.logPage > 0,
            onTap: (): void => { this.logPage--; this.logFocus = -1; } })
          Text(String(this.logPage + 1)).fontSize(13).fontColor(this.themeColors().TEXT)
          PillButton({ label: '下一页', primary: false,
            isEnabled: (this.logPage + 1) * 30 < (this.logAll ? this.logRows.length : this.logErrors.length),
            onTap: (): void => { this.logPage++; this.logFocus = -1; } })
        }
      }
      if (this.logNotice) { Text(this.logNotice).fontSize(13).fontColor(this.themeColors().TEXT_SUB) }
      Row({ space: 12 }) {
        PillButton({ label: '清空日志', primary: false, isEnabled: this.logBytes > 0,
          onTap: (): void => { this.confirmLogClear(); } })
        PillButton({ label: '导出日志', primary: true, isEnabled: this.logBytes > 0,
          onTap: (): void => { void this.exportLogs(); } })
      }
    }.width('100%').height('100%').padding(16)
  }

  build() {
    Column() {
      Row({ space: 12 }) {
        Text('‹ 返回')
          .fontSize(16)
          .onClick((): void => {
            router.back();
          })
        Text('数据管理')
          .fontSize(20)
          .fontWeight(FontWeight.Bold)
        Blank()
        Text(this.tick >= 0 ? `${this.repo.banks.length} 个题库 · ${this.repo.totalQuestionCount()} 题` : '')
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
    .bindSheet($$this.showBankSheet, this.bankSheet(), {
      backgroundColor: this.themeColors().PAPER_SURFACE,
      height: SheetSize.FIT_CONTENT,
      dragBar: true
    })
  }

  @Builder
  pageBody() {
    Column({ space: 14 }) {
      Column({ space: 12 }) {
        Text('题库与备份')
          .fontSize(16)
          .fontWeight(FontWeight.Medium)
          .width('100%')
        Row({ space: 10 }) {
          this.actionTile('导入题库', '导入 ZIP / JSON', (): void => {
            this.importBackup();
          })
          this.actionTile('导出题库', '多选导出', (): void => {
            const initial: Record<string, boolean> = {};
            for (const bank of this.repo.banks) {
              initial[bank.id] = true;
            }
            this.selectedBanks = initial;
            this.showBankSheet = true;
          })
        }
        .width('100%')
        Row({ space: 10 }) {
          this.actionTile('导出全部', '完整备份', (): void => {
            this.exportFull();
          }, !this.busy && this.repo.banks.length > 0)
          this.actionTile('清除数据', '需二次确认', (): void => {
            this.confirmClear();
          }, !this.busy && this.repo.banks.length + this.repo.wrongBook.length > 0, true)
        }
        .width('100%')
        if (this.statusText.length > 0) {
          InfoNotice({ text: this.statusText, warning: this.statusWarning })
        }
      }
      .constraintSize({ maxWidth: 760 })
      .backgroundColor(this.themeColors().CARD)
      .borderRadius(12)
      .padding(14)
      .width('100%')

      Column() {
        this.storageRow('诊断日志', '仅保存在本机', '查看', true, (): void => { void this.openLogs(); })
      }
      .width('100%')
      .constraintSize({ maxWidth: 760 })
      .bindSheet($$this.showLogs, this.logSheet(), {
        backgroundColor: this.themeColors().PAPER_SURFACE, height: SheetSize.LARGE, dragBar: true
      })

      this.storageCard()

      InfoNotice({
        text: '完整备份含题库、错题本、收藏夹、待做笔记和学习记录（含图片），不含偏好设置。待做笔记仅在新版鸿蒙端恢复。',
        warning: false
      })

      PillButton({
        label: '返回', primary: false, isEnabled: true, onTap: (): void => {
          router.back();
        }
      })
    }
    .width('100%')
  }

  @Builder
  storageCard() {
    Column({ space: 10 }) {
      Row({ space: 8 }) {
        Text('存储空间')
          .fontSize(16)
          .fontWeight(FontWeight.Medium)
          .fontColor(this.themeColors().TEXT)
        Blank()
        Text(this.storageSummaryLabel())
          .fontSize(13)
          .fontColor(this.themeColors().TEXT_SUB)
      }
      .width('100%')

      if (this.storageReport !== null) {
        Text(!this.storageReport.bundleStatsAvailable
          ? '无法读取系统统计，以下为本机文件估算'
          : (this.storageReport.hasReliableDataStats()
            ? `应用本体 ${formatBytes(this.storageReport.appBytes)} · 数据 ${formatBytes(this.storageReport.dataBytes)}`
            : `应用本体 ${formatBytes(this.storageReport.appBytes)} · 系统未返回数据配额，以下为本机扫描与缓存统计`))
          .fontSize(12)
          .fontColor(this.themeColors().TEXT_SUB)
          .width('100%')
      }

      Column({ space: 6 }) {
        this.storageRow(
          '题库',
          '题库内容、题图与学习数据',
          this.storageReport === null ? '统计中…' : formatBytes(this.storageReport.banksSectionBytes),
          true,
          (): void => {
            this.openStorageDetail('banks');
          }
        )
        this.storageRow(
          '缓存',
          'AI 单题缓存、无主题图、临时文件与系统缓存',
          this.storageReport === null ? '统计中…' : formatBytes(this.storageReport.cacheSectionBytes),
          true,
          (): void => {
            this.openStorageDetail('cache');
          }
        )
        this.storageRow(
          '其他',
          '设置、Token 用量、AI 题库分析等',
          this.storageReport === null
            ? '统计中…'
            : (this.storageReport.hasReliableDataStats() ? formatBytes(this.storageReport.otherBytes) : '无法统计'),
          false,
          (): void => {}
        )
      }
      .width('100%')
    }
    .constraintSize({ maxWidth: 760 })
    .backgroundColor(this.themeColors().CARD)
    .borderRadius(12)
    .padding(14)
    .width('100%')
  }

  @Builder
  storageRow(title: string, desc: string, sizeLabel: string, clickable: boolean, onTap: () => void) {
    Row({ space: 10 }) {
      Column({ space: 2 }) {
        Text(title)
          .fontSize(15)
          .fontWeight(FontWeight.Medium)
          .fontColor(this.themeColors().TEXT)
        Text(desc)
          .fontSize(12)
          .fontColor(this.themeColors().TEXT_SUB)
      }
      .alignItems(HorizontalAlign.Start)
      .layoutWeight(1)

      Text(sizeLabel)
        .fontSize(14)
        .fontColor(clickable ? this.themeColors().PRIMARY : this.themeColors().TEXT_SUB)

      if (clickable) {
        Text('›')
          .fontSize(18)
          .fontColor(this.themeColors().TEXT_SUB)
      }
    }
    .width('100%')
    .padding({ left: 12, right: 12, top: 10, bottom: 10 })
    .borderRadius(10)
    .backgroundColor(this.themeColors().MUTED)
    .onClick((): void => {
      if (clickable) {
        onTap();
      }
    })
  }

  @Builder
  actionTile(title: string, desc: string, onTap: () => void, enabled: boolean = !this.busy, warning: boolean = false) {
    Column({ space: 6 }) {
      Text(title)
        .fontSize(16)
        .fontWeight(FontWeight.Medium)
        .fontColor(warning ? this.themeColors().WARN : this.themeColors().TEXT)
      Text(desc)
        .fontSize(12)
        .fontColor(this.themeColors().TEXT_SUB)
    }
    .layoutWeight(1)
    .padding({ top: 16, bottom: 16 })
    .borderRadius(10)
    .backgroundColor(warning ? this.themeColors().AMBER_SOFT : this.themeColors().MUTED)
    .opacity(enabled ? 1 : 0.45)
    .onClick((): void => {
      if (enabled) {
        onTap();
      }
    })
  }

  @Builder
  bankSheet() {
    Column({ space: 12 }) {
      Text('选择要导出的题库')
        .fontSize(17)
        .fontWeight(FontWeight.Medium)
        .width('100%')
      if (this.repo.banks.length === 0) {
        Text('当前没有可导出的题库。')
          .fontSize(14)
          .fontColor(this.themeColors().TEXT_SUB)
          .padding(12)
      } else {
        Row({ space: 10 }) {
          Text(this.allBankIdsSelected() ? '取消全选' : '全选')
            .fontSize(14)
            .fontColor(this.themeColors().PRIMARY)
            .onClick((): void => {
              const next: Record<string, boolean> = {};
              const selectAll = !this.allBankIdsSelected();
              for (const bank of this.repo.banks) {
                next[bank.id] = selectAll;
              }
              this.selectedBanks = next;
              this.tick += 1;
            })
          Blank()
          Text(`已选 ${this.selectedBankIdSet().size} 个`)
            .fontSize(13)
            .fontColor(this.themeColors().TEXT_SUB)
        }
        .width('100%')
        Scroll() {
          Column({ space: 8 }) {
            ForEach(this.repo.banks, (bank: QuizBank) => {
              Row({ space: 10 }) {
                Checkbox()
                  .select(this.selectedBanks[bank.id] ?? false)
                  .selectedColor(this.themeColors().PRIMARY)
                  .onChange((checked: boolean): void => {
                    this.selectedBanks[bank.id] = checked;
                    this.tick += 1;
                  })
                Column({ space: 2 }) {
                  Text(bank.name)
                    .fontSize(15)
                    .fontWeight(FontWeight.Medium)
                    .maxLines(1)
                    .textOverflow({ overflow: TextOverflow.Ellipsis })
                  Text(`${bank.groupName} · ${bank.questions.length} 题`)
                    .fontSize(12)
                    .fontColor(this.themeColors().TEXT_SUB)
                }
                .layoutWeight(1)
                .alignItems(HorizontalAlign.Start)
              }
              .width('100%')
              .padding({ top: 8, bottom: 8 })
            }, (bank: QuizBank): string => bank.id)
          }
          .width('100%')
        }
        .layoutWeight(1)
        .constraintSize({ maxHeight: 420 })
        .scrollBar(BarState.Off)
      }
      PillButton({
        label: '导出选中', primary: true, isEnabled: this.selectedBankIdSet().size > 0, onTap: (): void => {
          this.exportSelected();
        }
      })
    }
    .width('100%')
    .padding(16)
    .backgroundColor(this.themeColors().BG)
  }
}
