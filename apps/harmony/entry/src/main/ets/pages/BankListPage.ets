/**
 * M4 题库列表 — 按分组展示，设为当前/改名/删除/进详情。
 * M8：题库 AI 分析（多库勾选 → 顺序流式分析 → 结构化结果 + ai_cache.json 缓存）。
 */
import { router } from '@kit.ArkUI';
import { common } from '@kit.AbilityKit';
import { QuizRepository } from '../state/QuizRepository';
import { BankGroup, bankGroups } from '../state/BankGroups';
import { matchingBanks } from '../state/QuestionSearch';
import { QuizListSearch } from './common/QuizListSearch';
import { BankGroupPicker } from './common/BankGroupPicker';
import { QuizBank, DEFAULT_BANK_GROUP_NAME } from '../domain/Models';
import { AiConnection } from '../ai/AiProfiles';
import { MisakaAiClient } from '../ai/MisakaAiClient';
import {
  AiBankAnalysis, AiBankCluster, AiConfusingPair, AiProgression, AiEntityKnowledge,
  AiEntityAppearance, AiStreamCallback
} from '../ai/AiTypes';
import { AiBankAnalysisCache } from '../ai/AiBankAnalysisCache';
import { AiSingleQuestionCache } from '../ai/AiSingleQuestionCache';
import { parseBankAnalysis, AI_BANK_ANALYSIS_MAX_QUESTIONS } from '../ai/AiCodec';
import { appendAiReasoningPreview } from '../ai/AiSse';
import { formatLatexDisplay } from '../state/LatexDisplayFormatter';
import { MisakaColors, SmallChip, PillButton, StatusChip, InfoNotice, AiReasoningLine } from './common/QuizWidgets';

/** 单个题库的分析面板状态（done 时 result 非空；fromCache 表示读缓存未重跑） */
class BankAiPanel {
  bankId: string;
  bankName: string;
  status: string; // analyzing / done / error
  error: string = '';
  result: AiBankAnalysis | null = null;
  fromCache: boolean = false;
  sentCount: number = 0;
  constructor(bankId: string, bankName: string) {
    this.bankId = bankId;
    this.bankName = bankName;
    this.status = 'done';
  }
}

@Entry
@Component
struct BankListPage {

  @StorageProp('quizThemeMode') themeMode: string = 'light';

  private themeColors(): MisakaColors {
    return MisakaColors.forMode(this.themeMode);
  }
  private repo: QuizRepository = QuizRepository.getInstance();
  @State tick: number = 0;
  @State searchCount: number = -1;
  private searchText: string = '';
  private visibleBanks: QuizBank[] = [];
  private listScroller: Scroller = new Scroller();
  @State renamingBankId: string = '';
  @State renameText: string = '';
  @State showRename: boolean = false;
  @State selecting: boolean = false;
  @State selectedIds: string[] = [];
  @State collapsed: string[] = [];
  @State showGroupPicker: boolean = false;
  @State renameGroup: string = '';
  @State initialGroup: string = '';
  // M8 题库 AI 分析
  @State showAiSheet: boolean = false;
  @State aiSelected: Record<string, boolean> = {};
  @State aiPanels: BankAiPanel[] = [];
  @State aiQueueRunning: boolean = false;
  @State aiStreamBankId: string = '';
  @State aiReasoningPreview: string = '';
  @State aiErrorText: string = '';

  private refreshBanks(query: string = this.searchText): void {
    if (this.searchText !== query) { this.listScroller.scrollEdge(Edge.Top); }
    this.searchText = query;
    this.visibleBanks = matchingBanks(this.repo.banks, query);
    this.searchCount = query ? this.visibleBanks.length : -1;
    this.tick += 1;
  }

  onPageShow(): void {
    this.refreshBanks();
  }

  private context(): common.UIAbilityContext {
    return this.getUIContext().getHostContext() as common.UIAbilityContext;
  }

  private toggleSelected(id: string): void {
    this.selectedIds = this.selectedIds.includes(id) ?
      this.selectedIds.filter((item: string): boolean => item !== id) : this.selectedIds.concat([id]);
  }

  private moveSelected(initial: string, rename: string = ''): void {
    this.initialGroup = initial;
    this.renameGroup = rename;
    this.showGroupPicker = true;
  }

  private finishMove(target: string): void {
    if (!this.repo.moveBanks(this.selectedIds, target, this.renameGroup)) { return; }
    this.showGroupPicker = false;
    this.selecting = false;
    this.selectedIds = [];
    this.collapsed = this.collapsed.filter((name: string): boolean => name !== target && name !== this.renameGroup);
    this.refreshBanks();
  }

  private dissolve(group: BankGroup): void {
    this.getUIContext().showAlertDialog({
      message: `解散「${group.name}」？${group.banks.length} 个题库将移回未分组，保留所有题目和学习记录。`,
      primaryButton: { value: '解散分组', action: (): void => {
        this.selectedIds = group.banks.map((bank: QuizBank): string => bank.id);
        this.renameGroup = '';
        this.finishMove(DEFAULT_BANK_GROUP_NAME);
      } },
      secondaryButton: { value: '取消', action: (): void => {} }
    });
  }

  @Builder
  groupPicker() {
    BankGroupPicker({
      caption: this.renameGroup.length > 0 ? '重命名分组' : `移动 ${this.selectedIds.length} 个题库`,
      rename: this.renameGroup.length > 0, initialGroup: this.initialGroup,
      onDone: (name: string): void => this.finishMove(name)
    })
  }

  private questionCount(bank: QuizBank): number {
    return bank.questions.length;
  }

  private openAiSheet(): void {
    if (this.aiQueueRunning) {
      this.showAiSheet = true;
      return;
    }
    const selected: Record<string, boolean> = {};
    for (const bank of this.repo.banks) {
      selected[bank.id] = true;
    }
    this.aiSelected = selected;
    // 预载缓存（有缓存的库直接显示结果）
    const panels: BankAiPanel[] = [];
    for (const bank of this.repo.banks) {
      const panel = new BankAiPanel(bank.id, bank.name);
      const cached = AiBankAnalysisCache.loadBankAnalysis(this.context(), bank.id);
      if (cached !== null) {
        panel.result = cached;
        panel.fromCache = true;
      }
      panels.push(panel);
    }
    this.aiPanels = panels;
    this.aiQueueRunning = false;
    this.aiStreamBankId = '';
    this.aiReasoningPreview = '';
    this.aiErrorText = '';
    this.showAiSheet = true;
    this.tick += 1;
  }

  private toggleAiBank(bankId: string): void {
    const next: Record<string, boolean> = {};
    for (const key of Object.keys(this.aiSelected)) {
      next[key] = this.aiSelected[key];
    }
    next[bankId] = !next[bankId];
    this.aiSelected = next;
  }

  private selectedAiBankCount(): number {
    let count = 0;
    for (const bank of this.repo.banks) {
      if (this.aiSelected[bank.id] === true) {
        count += 1;
      }
    }
    return count;
  }

  private rebuildPanels(): void {
    this.aiPanels = this.aiPanels.slice();
    this.tick += 1;
  }

  private startAiAnalysis(): void {
    if (this.aiQueueRunning) {
      return;
    }
    if (!this.repo.isAiConfigured()) {
      this.aiErrorText = '请先在「我的 → AI 设置」中配置 AI 接口。';
      this.tick += 1;
      return;
    }
    const targets = this.repo.banks.filter((bank: QuizBank): boolean => this.aiSelected[bank.id] === true);
    if (targets.length === 0) {
      this.aiErrorText = '请先勾选要分析的题库。';
      this.tick += 1;
      return;
    }
    // 重建面板：只留选中的库（保留已有缓存结果）
    const byId = new Map<string, BankAiPanel>();
    for (const panel of this.aiPanels) {
      byId.set(panel.bankId, panel);
    }
    const panels: BankAiPanel[] = [];
    for (const bank of targets) {
      const existing = byId.get(bank.id);
      const panel = new BankAiPanel(bank.id, bank.name);
      if (existing !== undefined && existing.result !== null) {
        panel.result = existing.result;
        panel.fromCache = existing.fromCache;
      }
      panels.push(panel);
    }
    this.aiPanels = panels;
    this.aiErrorText = '';
    this.aiQueueRunning = true;
    this.runAiAt(0, this.repo.aiProfiles.connection);
  }

  /** 顺序逐库流式分析（对齐 Android BatchAiAnalysisDialog 的逐库串行体验） */
  private runAiAt(index: number, config: AiConnection): void {
    if (index >= this.aiPanels.length) {
      this.aiQueueRunning = false;
      this.aiStreamBankId = '';
      this.aiReasoningPreview = '';
      this.rebuildPanels();
      return;
    }
    const panel = this.aiPanels[index];
    const bank = this.repo.banks.find((item: QuizBank): boolean => item.id === panel.bankId);
    if (bank === undefined || bank.questions.length === 0) {
      panel.status = 'error';
      panel.error = '题库为空，无法分析。';
      this.rebuildPanels();
      this.runAiAt(index + 1, config);
      return;
    }
    panel.status = 'analyzing';
    panel.fromCache = false;
    panel.error = '';
    panel.sentCount = Math.min(bank.questions.length, AI_BANK_ANALYSIS_MAX_QUESTIONS);
    this.aiStreamBankId = panel.bankId;
    this.aiReasoningPreview = '';
    this.rebuildPanels();
    MisakaAiClient.analyzeBankStreaming(config,
      bank.questions, bank.name,
      new AiStreamCallback((chunk: string): void => {
        this.aiReasoningPreview = appendAiReasoningPreview(this.aiReasoningPreview, chunk);
      }, (): void => {}, (): void => {}), 120, bank.id)
      .then((full: string): void => {
        const cached = AiBankAnalysisCache.saveBankAnalysis(this.context(), panel.bankId, full);
        panel.result = cached !== null ? cached : parseBankAnalysis(full);
        panel.status = 'done';
        this.rebuildPanels();
        this.runAiAt(index + 1, config);
      })
      .catch((err: Error): void => {
        panel.status = 'error';
        panel.error = err.message.length > 0 ? err.message : 'AI 分析失败';
        this.rebuildPanels();
        this.runAiAt(index + 1, config);
      });
  }

  /** 重新分析单个库 */
  private reanalyzeOne(bankId: string): void {
    if (this.aiQueueRunning) {
      return;
    }
    const index = this.aiPanels.findIndex((panel: BankAiPanel): boolean => panel.bankId === bankId);
    if (index < 0) {
      return;
    }
    this.aiQueueRunning = true;
    this.runAiAt(index, this.repo.aiProfiles.connection);
  }

  build() {
    Column() {
      Row({ space: 12 }) {
        Text('‹ 返回')
          .fontSize(16)
          .onClick((): void => {
            router.back();
          })
        Text('题库管理')
          .fontSize(20)
          .fontWeight(FontWeight.Bold)
        Blank()
        Text('搜题')
          .fontSize(14)
          .fontColor(this.themeColors().PRIMARY)
          .padding({ left: 10, right: 10, top: 4, bottom: 4 })
          .onClick((): void => {
            router.pushUrl({ url: 'pages/QuestionSearchPage' });
          })
        Text('AI 分析')
          .fontSize(14)
          .fontColor(this.themeColors().ACCENT_PURPLE)
          .padding({ left: 10, right: 10, top: 4, bottom: 4 })
          .onClick((): void => {
            this.openAiSheet();
          })
      }
      .width('100%')
      .padding(16)
      // ponytail: 同一节点链两个 bindSheet 时第一个（改名）打不开（v0.9.0 加 AI sheet 后回归），
      // 拆到不同节点各挂一个；升级路径 = 官方多 sheet 支持明确后合并回去
      .bindSheet($$this.showRename, this.renameSheet(), {
        backgroundColor: this.themeColors().PAPER_SURFACE,
        height: SheetSize.FIT_CONTENT,
        dragBar: true
      })

      QuizListSearch({ banks: true, resultCount: this.searchCount, onQuery: (query: string): void => {
        this.refreshBanks(query);
      } }).padding({ left: 16, right: 16 })
      if (this.repo.banks.length > 0 && this.tick >= 0) {
        Row({ space: 10 }) {
          Text(this.selecting ? `已选 ${this.selectedIds.length} 库` : (this.tick >= 0 ? `共 ${this.repo.banks.length} 库` : ''))
            .fontSize(13).fontColor(this.themeColors().TEXT_SUB).layoutWeight(1)
          if (this.selecting) {
            PillButton({ label: '移动到分组', primary: true, isEnabled: this.selectedIds.length > 0,
              onTap: (): void => this.moveSelected(DEFAULT_BANK_GROUP_NAME) })
          }
          Text(this.selecting ? '取消' : '批量分组').fontSize(15)
            .fontColor(this.themeColors().PRIMARY).padding(10)
            .onClick((): void => {
              this.selecting = !this.selecting;
              this.selectedIds = [];
            })
        }.width('100%').padding({ left: 16, right: 16, bottom: 6 })
      }
      Scroll(this.listScroller) {
        Column({ space: 14 }) {
          if (this.tick % 2 === 0) {
            this.listBody()
          } else {
            this.listBody()
          }
        }
        .padding({ left: 16, right: 16, bottom: 24 })
        .width('100%')
      }
      .layoutWeight(1)
      .width('100%')
      .align(Alignment.Top)
      .bindSheet($$this.showGroupPicker, this.groupPicker(), {
        backgroundColor: this.themeColors().PAPER_SURFACE, height: SheetSize.FIT_CONTENT, dragBar: true
      })
    }
    .width('100%')
    .height('100%')
    .backgroundColor(this.themeColors().BG)
    .bindSheet($$this.showAiSheet, this.aiSheet(), {
      backgroundColor: this.themeColors().PAPER_SURFACE,
      height: SheetSize.LARGE,
      dragBar: true
    })
  }

  @Builder
  listBody() {
    if (this.searchCount === 0) {
      Text('没有找到相关题库').fontSize(14).fontColor(this.themeColors().TEXT_SUB).padding(20)
    } else if (this.repo.banks.length === 0) {
      Text('还没有题库，去「导入」页导入或添加内置题库。')
        .fontSize(14)
        .fontColor(this.themeColors().TEXT_SUB)
        .padding(20)
    }
    ForEach(bankGroups(this.visibleBanks), (group: BankGroup) => {
      Column({ space: 8 }) {
        Row({ space: 8 }) {
          Row({ space: 8 }) {
            if (this.searchCount < 0) {
              Text(this.collapsed.includes(group.name) ? '▸' : '▾')
                .fontSize(16).fontColor(this.themeColors().TEXT_SUB)
            }
            Column({ space: 4 }) {
              Text(group.name)
                .fontSize(16).fontWeight(FontWeight.Medium).fontColor(this.themeColors().TEXT)
                .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
              Text(`${group.banks.length} 个题库  ${group.total} 题`).fontSize(13).fontColor(this.themeColors().TEXT_SUB)
            }.alignItems(HorizontalAlign.Start).layoutWeight(1)
          }.layoutWeight(1).padding({ top: 6, bottom: 6 })
          .onClick((): void => {
            if (this.searchCount >= 0) { return; }
            this.collapsed = this.collapsed.includes(group.name) ?
              this.collapsed.filter((name: string): boolean => name !== group.name) : this.collapsed.concat([group.name]);
          })
          if (!this.selecting && this.searchCount < 0) {
            Text('整组练习').fontSize(15).fontColor(this.themeColors().PRIMARY).padding(8)
              .onClick((): void => {
                if (this.repo.setPracticeScope('GROUP', group.name)) {
                  this.repo.openPracticeTab = true;
                  this.getUIContext().getRouter().back();
                }
              })
            if (group.name !== DEFAULT_BANK_GROUP_NAME) {
              Text('更多').fontSize(15).fontColor(this.themeColors().TEXT_SUB).padding(8)
                .bindMenu([
                  { value: '重命名分组', action: (): void => {
                    this.selectedIds = group.banks.map((item: QuizBank): string => item.id);
                    this.moveSelected(group.name, group.name);
                  } },
                  { value: '解散分组', action: (): void => this.dissolve(group) }
                ])
            }
          }
        }.width('100%')
        if (this.searchCount >= 0 || !this.collapsed.includes(group.name)) {
          ForEach(group.banks, (bank: QuizBank) => {
            this.bankCard(bank)
          }, (bank: QuizBank): string => bank.id)
        }
      }.width('100%')
    }, (group: BankGroup): string => group.name)
  }

  @Builder
  bankCard(bank: QuizBank) {
    Column({ space: 10 }) {
      Row({ space: 8 }) {
        if (this.selecting) {
          Checkbox().select(this.selectedIds.includes(bank.id))
            .selectedColor(this.themeColors().PRIMARY)
            .onChange((checked: boolean): void => {
              if (checked !== this.selectedIds.includes(bank.id)) { this.toggleSelected(bank.id); }
            })
        }
        Column({ space: 3 }) {
          Row({ space: 8 }) {
            Text(bank.name)
              .fontSize(16).maxLines(2).textOverflow({ overflow: TextOverflow.Ellipsis }).flexShrink(1)
              .fontWeight(FontWeight.Medium)
            if (bank.id === this.repo.activeBankId) {
              Text('当前')
                .flexShrink(0).fontSize(12)
                .fontColor(this.themeColors().ON_BRAND)
                .backgroundColor(this.themeColors().PRIMARY)
                .borderRadius(6)
                .padding({ left: 6, right: 6, top: 2, bottom: 2 })
            }
          }
          Text(`${this.questionCount(bank)} 题`)
            .fontSize(13)
            .fontColor(this.themeColors().TEXT_SUB)
        }
        .alignItems(HorizontalAlign.Start)
        .layoutWeight(1)
      }
      .width('100%')
      .onClick((): void => {
        if (this.selecting) { this.toggleSelected(bank.id); return; }
        router.pushUrl({ url: 'pages/BankDetailPage', params: { bankId: bank.id } });
      })
      if (!this.selecting) {
        Flex({ wrap: FlexWrap.Wrap, justifyContent: FlexAlign.Center }) {
          if (bank.id !== this.repo.activeBankId) {
            SmallChip({ label: '设为当前', active: false, onTap: (): void => {
              this.repo.setActiveBank(bank.id);
              this.tick += 1;
            } })
          }
          SmallChip({ label: '移组', active: false, onTap: (): void => {
            this.selectedIds = [bank.id];
            this.moveSelected(bank.groupName);
          } })
          SmallChip({ label: '改名', active: false, onTap: (): void => {
            this.renamingBankId = bank.id;
            this.renameText = bank.name;
            this.showRename = true;
          } })
          SmallChip({ label: '删除', active: false, onTap: (): void => {
            this.getUIContext().showAlertDialog({
              message: `删除题库「${bank.name}」（${this.questionCount(bank)} 题）？关联的待做笔记也会删除。不可恢复。`,
              primaryButton: {
                value: '删除',
                action: (): void => {
                  this.repo.deleteBank(bank.id);
                  AiSingleQuestionCache.clearBank(this.context().filesDir, bank.id);
                  this.refreshBanks();
                }
              },
              secondaryButton: { value: '取消', action: (): void => {} }
            });
          } })
        }.width('100%')
      }
    }
    .padding(12)
    .backgroundColor(this.themeColors().CARD)
    .borderRadius(14)
    .width('100%')
  }

  @Builder
  renameSheet() {
    Column({ space: 14 }) {
      Text('重命名题库')
        .fontSize(16)
        .fontWeight(FontWeight.Medium)
      TextInput({ text: this.renameText, placeholder: '题库名称' })
        .onChange((value: string) => {
          this.renameText = value;
        })
      Row({ space: 10 }) {
        PillButton({ label: '取消', primary: false, isEnabled: true, onTap: (): void => {
          this.showRename = false;
        } })
        PillButton({ label: '保存', primary: true, isEnabled: true, onTap: (): void => {
          if (this.renameText.trim().length > 0) {
            this.repo.renameBank(this.renamingBankId, this.renameText.trim());
          }
          this.showRename = false;
          this.refreshBanks();
        } })
      }
    }
    .padding(20)
    .width('100%')
  }

  @Builder
  aiBankPickRow(bank: QuizBank) {
    Row({ space: 10 }) {
      Checkbox()
        .select(this.aiSelected[bank.id] === true)
        .onChange((_value: boolean): void => {
          this.toggleAiBank(bank.id);
        })
      Column({ space: 2 }) {
        Text(bank.name)
          .fontSize(14)
          .fontWeight(FontWeight.Medium)
          .fontColor(this.themeColors().TEXT)
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
        Text(bank.questions.length > AI_BANK_ANALYSIS_MAX_QUESTIONS
          ? `${bank.questions.length} 题（分析取前 ${AI_BANK_ANALYSIS_MAX_QUESTIONS} 题）`
          : `${bank.questions.length} 题`)
          .fontSize(12)
          .fontColor(this.themeColors().TEXT_SUB)
      }
      .alignItems(HorizontalAlign.Start)
      .layoutWeight(1)
    }
    .width('100%')
    .padding({ top: 6, bottom: 6 })
  }

  @Builder
  aiBankResultBody(panel: BankAiPanel) {
    if (panel.result !== null) {
      Column({ space: 10 }) {
        Text('概述')
          .fontSize(13)
          .fontWeight(FontWeight.Medium)
          .fontColor(this.themeColors().PRIMARY)
        Text(formatLatexDisplay(panel.result.overview))
          .fontSize(13)
          .lineHeight(20)
          .fontColor(this.themeColors().TEXT)
          .width('100%')

        if (panel.result.clusters.length > 0) {
          Text('知识点聚类')
            .fontSize(13)
            .fontWeight(FontWeight.Medium)
            .fontColor(this.themeColors().PRIMARY)
          ForEach(panel.result.clusters, (cluster: AiBankCluster, index?: number) => {
            Column({ space: 3 }) {
              Text(`${(index ?? 0) + 1}. ${formatLatexDisplay(cluster.topic)}（${cluster.questionNumbers.join('、')}）`)
                .fontSize(13)
                .fontColor(this.themeColors().TEXT)
              if (cluster.reason.length > 0) {
                Text(formatLatexDisplay(cluster.reason))
                  .fontSize(12)
                  .fontColor(this.themeColors().TEXT_SUB)
              }
            }
            .width('100%')
            .alignItems(HorizontalAlign.Start)
          }, (cluster: AiBankCluster): string => `${panel.bankId}-c-${cluster.topic}`)
        }

        if (panel.result.confusingPairs.length > 0) {
          Text('易混淆题对')
            .fontSize(13)
            .fontWeight(FontWeight.Medium)
            .fontColor(this.themeColors().PRIMARY)
          ForEach(panel.result.confusingPairs, (pair: AiConfusingPair) => {
            Text(`题 ${pair.questionA} ↔ 题 ${pair.questionB}${pair.reason.length > 0 ? `：${formatLatexDisplay(pair.reason)}` : ''}`)
              .fontSize(12)
              .lineHeight(19)
              .fontColor(this.themeColors().TEXT_SUB)
              .width('100%')
          }, (pair: AiConfusingPair): string => `${panel.bankId}-p-${pair.questionA}-${pair.questionB}`)
        }

        if (panel.result.progressions.length > 0) {
          Text('知识递进链')
            .fontSize(13)
            .fontWeight(FontWeight.Medium)
            .fontColor(this.themeColors().PRIMARY)
          ForEach(panel.result.progressions, (prog: AiProgression) => {
            Text(`${prog.chain.join(' → ')}${prog.description.length > 0 ? `：${formatLatexDisplay(prog.description)}` : ''}`)
              .fontSize(12)
              .lineHeight(19)
              .fontColor(this.themeColors().TEXT_SUB)
              .width('100%')
          }, (prog: AiProgression): string => `${panel.bankId}-g-${prog.chain.join('-')}`)
        }

        if (panel.result.memoryTips.length > 0) {
          Text('记忆技巧')
            .fontSize(13)
            .fontWeight(FontWeight.Medium)
            .fontColor(this.themeColors().PRIMARY)
          ForEach(panel.result.memoryTips, (tip: string, tipIndex?: number) => {
            Text(`${(tipIndex ?? 0) + 1}. ${formatLatexDisplay(tip)}`)
              .fontSize(12)
              .lineHeight(19)
              .fontColor(this.themeColors().TEXT_SUB)
              .width('100%')
          }, (_tip: string, tipIndex?: number): string => `${panel.bankId}-t-${tipIndex ?? 0}`)
        }

        if (panel.result.reviewStrategy.length > 0) {
          Text('复习策略')
            .fontSize(13)
            .fontWeight(FontWeight.Medium)
            .fontColor(this.themeColors().PRIMARY)
          Text(formatLatexDisplay(panel.result.reviewStrategy))
            .fontSize(12)
            .lineHeight(19)
            .fontColor(this.themeColors().TEXT_SUB)
            .width('100%')
        }

        if (panel.result.entityKnowledgeMap.length > 0) {
          Text('知识点关联图谱')
            .fontSize(13)
            .fontWeight(FontWeight.Medium)
            .fontColor(this.themeColors().PRIMARY)
          ForEach(panel.result.entityKnowledgeMap, (entity: AiEntityKnowledge) => {
            Column({ space: 3 }) {
              Row({ space: 6 }) {
                Text(formatLatexDisplay(entity.entity))
                  .fontSize(13)
                  .fontWeight(FontWeight.Medium)
                  .fontColor(this.themeColors().TEXT)
                if (entity.category.length > 0) {
                  StatusChip({ label: entity.category, tone: 'primary' })
                }
              }
              ForEach(entity.appearances, (app: AiEntityAppearance) => {
                Text(`题 ${app.questionNumber}${app.knowledgePoint.length > 0 ? `：${formatLatexDisplay(app.knowledgePoint)}` : ''}`)
                  .fontSize(12)
                  .fontColor(this.themeColors().TEXT_SUB)
                  .width('100%')
              }, (app: AiEntityAppearance): string => `${panel.bankId}-e-${entity.entity}-${app.questionNumber}`)
            }
            .width('100%')
            .alignItems(HorizontalAlign.Start)
          }, (entity: AiEntityKnowledge): string => `${panel.bankId}-ent-${entity.entity}`)
        }
      }
      .width('100%')
      .alignItems(HorizontalAlign.Start)
    }
  }

  @Builder
  aiBankPanel(panel: BankAiPanel) {
    Column({ space: 10 }) {
      Row({ space: 8 }) {
        Text(panel.bankName)
          .fontSize(15)
          .fontWeight(FontWeight.Bold)
          .fontColor(this.themeColors().PRIMARY)
          .layoutWeight(1)
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
        if (panel.status === 'done' && panel.result !== null && !this.aiQueueRunning) {
          Text(panel.fromCache ? '缓存' : '已完成')
            .fontSize(11)
            .fontColor(this.themeColors().TEXT_SUB)
          Text('重新分析')
            .fontSize(12)
            .fontColor(this.themeColors().ACCENT_PURPLE)
            .onClick((): void => {
              this.reanalyzeOne(panel.bankId);
            })
        }
      }
      .width('100%')

      if (panel.status === 'analyzing') {
        AiReasoningLine({
          reasoning: this.aiStreamBankId === panel.bankId ? this.aiReasoningPreview : '',
          waitingText: `AI 正在分析 ${panel.sentCount} 题…`
        })
      }
      if (panel.status === 'error') {
        InfoNotice({ text: `AI 分析失败：${panel.error}`, warning: true })
      }
      if (panel.status === 'done' && panel.result === null) {
        InfoNotice({ text: '还没有分析结果，勾选后点「开始 AI 分析」。', warning: false })
      }
      this.aiBankResultBody(panel)
    }
    .padding(12)
    .borderRadius(12)
    .backgroundColor(this.themeColors().CARD)
    .width('100%')
    .alignItems(HorizontalAlign.Start)
  }

  @Builder
  aiSheet() {
    Column() {
      Text('AI 题库分析')
        .fontSize(17)
        .fontWeight(FontWeight.Bold)
        .fontColor(this.themeColors().TEXT)
        .padding({ top: 6, bottom: 10 })
      Scroll() {
        Column({ space: 12 }) {
          Column({ space: 4 }) {
            ForEach(this.repo.banks, (bank: QuizBank) => {
              this.aiBankPickRow(bank)
            }, (bank: QuizBank): string => `pick-${bank.id}`)
          }
          .width('100%')
          if (this.aiErrorText.length > 0) {
            InfoNotice({ text: this.aiErrorText, warning: true })
          }
          Row({ space: 10 }) {
            PillButton({
              label: this.aiQueueRunning ? 'AI 分析中…' : `开始 AI 分析（${this.selectedAiBankCount()}）`,
              primary: true, grow: true, isEnabled: !this.aiQueueRunning && this.selectedAiBankCount() > 0,
              onTap: (): void => {
                this.startAiAnalysis();
              }
            })
            PillButton({ label: '关闭', primary: false, isEnabled: !this.aiQueueRunning, onTap: (): void => {
              this.showAiSheet = false;
            } })
          }
          .width('100%')
          InfoNotice({
            text: '从记忆和学习角度通览题库：知识点聚类、易混淆题对、递进链、记忆技巧、复习策略与知识点关联图谱。结果缓存在本地，重新分析会覆盖。',
            warning: false
          })
          ForEach(this.aiPanels, (panel: BankAiPanel) => {
            this.aiBankPanel(panel)
          }, (panel: BankAiPanel): string => `${panel.bankId}-${panel.status}-${panel.result !== null ? 'r' : 'n'}`)
        }
        .padding({ left: 16, right: 16, bottom: 24 })
        .width('100%')
      }
      .layoutWeight(1)
      .scrollBar(BarState.Off)
      .width('100%')
    }
    .width('100%')
    .height('100%')
    .backgroundColor(this.themeColors().BG)
  }
}
