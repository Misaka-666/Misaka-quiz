import { QuizRepository } from '../state/QuizRepository';
import { QuizBank } from '../domain/Models';
import { AiUsageStore } from '../ai/AiUsageStore';
import { UsageGroup, UsageReport, UsageRow, UsageTokens, usageDay, shiftUsageDay, usageReport } from '../ai/AiUsage';
import { MisakaColors } from './common/QuizWidgets';

const RANGES: string[] = ['今日', '近7天', '近30天', '本月', '全部', '自定义'];
const DIMENSIONS: string[] = ['题库', '模型', '服务商', '功能'];
const METRICS: string[] = ['总量', '思考', '缓存', '请求'];

function digits(n: number): string {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function detail(n: number, count: number, reported: number): string {
  if (!count) { return '—'; }
  return digits(n) + (count < reported ? ' *' : '');
}

function metricValue(t: UsageTokens, metric: number): number {
  if (metric === 1) { return t.thought; }
  if (metric === 2) { return t.cached; }
  return metric === 3 ? t.calls : t.total;
}

// 长日期范围只创建当前可见的柱子。
class UsageDaySource implements IDataSource {
  private days: UsageGroup[] = [];
  private listeners: DataChangeListener[] = [];

  totalCount(): number { return this.days.length; }
  getData(index: number): UsageGroup { return this.days[index]; }
  registerDataChangeListener(listener: DataChangeListener): void {
    if (!this.listeners.includes(listener)) { this.listeners.push(listener); }
  }
  unregisterDataChangeListener(listener: DataChangeListener): void {
    this.listeners = this.listeners.filter((l: DataChangeListener): boolean => l !== listener);
  }
  update(days: UsageGroup[]): void {
    this.days = days;
    for (const listener of this.listeners) { listener.onDataReloaded(); }
  }
}

@Entry
@Component
struct AiUsagePage {
  @StorageProp('quizThemeMode') themeMode: string = 'light';
  @State wide: boolean = false;
  @State period: number = 1;
  @State dimension: number = 0;
  @State metric: number = 0;
  @State startDay: string = '';
  @State endDay: string = '';
  @State filters: string[] = ['', '', '', ''];
  @State labels: string[] = ['', '', '', ''];
  @State report: UsageReport = new UsageReport();
  @State selection: string = '';
  @State warning: boolean = false;
  @State revision: number = 0;
  @State limit: number = 20;
  private rows: UsageRow[] = [];
  private bankNames: Map<string, string> = new Map<string, string>();
  private peak: number = 1;
  private chart: Scroller = new Scroller();
  private days: UsageDaySource = new UsageDaySource();

  private colors(): MisakaColors {
    return MisakaColors.forMode(this.themeMode);
  }

  aboutToAppear(): void {
    const banks = QuizRepository.getInstance().banks;
    const names = new Set<string>();
    const duplicate = new Set<string>();
    for (const b of banks) {
      if (names.has(b.name)) { duplicate.add(b.name); }
      names.add(b.name);
    }
    banks.forEach((b: QuizBank): void => {
      this.bankNames.set(b.id, duplicate.has(b.name) ? b.name + '（' + (b.groupName || '未分组') + '）' : b.name);
    });
    AiUsageStore.onChange = (): void => { this.loadRange(this.period); };
  }

  onPageShow(): void {
    this.loadRange(this.period);
  }

  aboutToDisappear(): void {
    AiUsageStore.onChange = (): void => {};
  }

  private loadRange(index: number): void {
    const today = usageDay(new Date());
    if (index !== 5) {
      this.endDay = today;
      this.startDay = index === 4 ? '' : index === 3 ? today.slice(0, 8) + '01' :
        shiftUsageDay(today, index === 2 ? -29 : index === 1 ? -6 : 0);
    } else if (!this.startDay) {
      this.startDay = this.report.days[0]?.key ?? today;
    }
    this.period = index;
    this.rows = AiUsageStore.range(this.startDay, this.endDay);
    this.warning = AiUsageStore.warning;
    this.refresh();
  }

  private pick(first: boolean): void {
    this.getUIContext().showDatePickerDialog({
      selected: new Date((first ? this.startDay : this.endDay) + 'T12:00:00'),
      start: new Date(2000, 0, 1),
      end: new Date(),
      onDateAccept: (date: Date): void => {
        const day = usageDay(date);
        if (first) {
          this.startDay = day;
          if (this.endDay < day) { this.endDay = day; }
        } else {
          this.endDay = day;
          if (this.startDay > day) { this.startDay = day; }
        }
        this.loadRange(5);
      }
    });
  }

  private refresh(): void {
    this.report = usageReport(this.rows, this.startDay, this.endDay, this.filters, this.dimension, this.bankNames);
    this.limit = 20;
    this.selection = '';
    this.scaleChart();
  }

  private scaleChart(): void {
    this.peak = 1;
    for (const d of this.report.days) { this.peak = Math.max(this.peak, metricValue(d, this.metric)); }
    this.revision++;
    this.days.update(this.report.days);
  }

  private choose(kind: number, i: number): void {
    if (kind === 0) { this.loadRange(i); }
    if (kind === 1) { this.metric = i; this.scaleChart(); }
    if (kind === 2) { this.dimension = i; this.refresh(); }
  }

  private filter(i: number, key: string, label: string): void {
    const clear = this.filters[i] === key;
    this.filters[i] = clear ? '' : key;
    this.labels[i] = clear ? '' : label;
    this.refresh();
  }

  private coverage(t: UsageTokens): string {
    if (!t.reported) { return ''; }
    const parts: string[] = [];
    if (t.inputs && t.inputs < t.reported) { parts.push('输入 ' + t.inputs); }
    if (t.outputs && t.outputs < t.reported) { parts.push('输出 ' + t.outputs); }
    if (t.thoughts && t.thoughts < t.reported) { parts.push('思考 ' + t.thoughts); }
    if (t.caches && t.caches < t.reported) { parts.push('缓存 ' + t.caches); }
    return parts.length ? '* 已上报次数  ' + parts.join('，') + ' / ' + t.reported : '';
  }

  private selectedText(): string {
    const d = this.report.days.find((day: UsageGroup): boolean => day.key === this.selection);
    if (!d) { return ''; }
    return d.key + '   ' + (d.reported ? digits(d.total) + ' Tokens' : d.calls ? '未上报' : '无请求') +
      '   ' + d.calls + ' 次\n输入 ' + detail(d.input, d.inputs, d.reported) + '    输出 ' +
      detail(d.output, d.outputs, d.reported) + '    思考 ' + detail(d.thought, d.thoughts, d.reported) +
      '    缓存 ' + detail(d.cached, d.caches, d.reported) + (this.coverage(d) ? '\n' + this.coverage(d) : '');
  }

  private activeTab(kind: number): number {
    return kind === 0 ? this.period : kind === 1 ? this.metric : this.dimension;
  }

  @Builder
  tabs(items: string[], kind: number) {
    Row({ space: 2 }) {
      ForEach(items, (label: string, i: number) => {
        Text(label).fontSize(13).fontWeight(i === this.activeTab(kind) ? FontWeight.Bold : FontWeight.Regular)
          .fontColor(i === this.activeTab(kind) ? this.colors().PRIMARY : this.colors().TEXT_SUB)
          .backgroundColor(i === this.activeTab(kind) ? this.colors().CARD : Color.Transparent)
          .layoutWeight(label.length > 3 ? 1.28 : 1).height(34).textAlign(TextAlign.Center).borderRadius(9)
          .onClick((): void => { this.choose(kind, i); })
      }, (label: string): string => label)
    }.padding(3).width('100%').backgroundColor(this.colors().MUTED).borderRadius(12)
  }

  @Builder
  controls() {
    this.tabs(RANGES, 0)
    if (this.period === 5) {
      Row({ space: 12 }) {
        Text(this.startDay).fontSize(15).fontColor(this.colors().PRIMARY).padding(8)
          .accessibilityText('开始日期 ' + this.startDay).onClick((): void => { this.pick(true); })
        Text('至').fontSize(13).fontColor(this.colors().TEXT_SUB)
        Text(this.endDay).fontSize(15).fontColor(this.colors().PRIMARY).padding(8)
          .accessibilityText('结束日期 ' + this.endDay).onClick((): void => { this.pick(false); })
      }
    }
    if (this.filters.join('').length > 0) {
      Flex({ wrap: FlexWrap.Wrap, alignItems: ItemAlign.Center }) {
        ForEach(this.labels, (label: string, i: number) => {
          if (label) {
            Text(label + '  ×').fontSize(13).fontColor(this.colors().PRIMARY)
              .padding({ left: 10, right: 10, top: 7, bottom: 7 }).margin(3).borderRadius(10)
              .constraintSize({ maxWidth: '90%' }).backgroundColor(this.colors().PRIMARY_SOFT)
              .accessibilityText('移除' + DIMENSIONS[i] + '筛选 ' + label)
              .onClick((): void => { this.filter(i, '', ''); })
          }
        }, (label: string, i: number): string => i + ':' + label)
        Text('清除筛选').fontSize(13).fontColor(this.colors().TEXT_SUB).padding(8)
          .onClick((): void => {
            this.labels = ['', '', '', ''];
            this.filters = ['', '', '', ''];
            this.refresh();
          })
      }.width('100%')
    }
    if (this.warning) {
      Text('部分统计读写失败，用量可能不完整。').fontSize(13).fontColor(this.colors().WARN)
    }
  }

  @Builder
  stat(label: string, numberText: string) {
    Column({ space: 4 }) {
      Text(label).fontSize(13).fontColor(this.colors().TEXT_SUB)
      Text(numberText).fontSize(15).fontColor(this.colors().TEXT).fontWeight(FontWeight.Medium)
    }.alignItems(HorizontalAlign.Start).layoutWeight(1)
  }

  @Builder
  summary() {
    // 普通 Builder 参数按值传递。筛选变化后重新创建概览，避免数字仍属于上一次选择。
    if (this.revision % 2 === 0) {
      this.summaryCard(this.report.summary)
    } else {
      this.summaryCard(this.report.summary)
    }
  }

  @Builder
  summaryCard(t: UsageTokens) {
    Column({ space: 14 }) {
      Row({ space: 8 }) {
        Text('总用量').fontSize(15).fontWeight(FontWeight.Medium).fontColor(this.colors().TEXT)
        Blank()
        Text(this.startDay === this.endDay ? this.endDay : this.startDay ? this.startDay.slice(5) + ' 至 ' + this.endDay.slice(5) : '全部')
          .fontSize(13).fontColor(this.colors().TEXT_SUB)
      }.width('100%')
      Text(t.reported ? digits(t.total) : '—').fontSize(30).fontWeight(FontWeight.Bold).fontColor(this.colors().PRIMARY)
        .maxLines(1).minFontSize(18).maxFontSize(30).width('100%')
      Row({ space: 12 }) {
        this.stat('输入', detail(t.input, t.inputs, t.reported))
        this.stat('输出', detail(t.output, t.outputs, t.reported))
      }.width('100%')
      Row({ space: 12 }) {
        this.stat('其中缓存命中', detail(t.cached, t.caches, t.reported))
        this.stat('其中思考', detail(t.thought, t.thoughts, t.reported))
      }.width('100%')
      if (this.coverage(t)) {
        Text(this.coverage(t)).fontSize(13).fontColor(this.colors().TEXT_SUB)
      }
      Divider().color(this.colors().BORDER)
      Row({ space: 12 }) {
        this.stat('请求次数', digits(t.calls))
        this.stat('未上报', digits(t.calls - t.reported))
        this.stat('平均每次', t.reported ? digits(Math.round(t.total / t.reported)) : '—')
        this.stat('命中率', t.cacheBase ? (100 * t.cached / t.cacheBase).toFixed(1) + '%' : '—')
      }.width('100%')
    }.width('100%').alignItems(HorizontalAlign.Start).padding(16).backgroundColor(this.colors().CARD).borderRadius(16)
  }

  private barLabel(d: UsageGroup): string {
    if (!d.calls) { return '0'; }
    if ((this.metric === 0 && !d.reported) || (this.metric === 1 && !d.thoughts) ||
      (this.metric === 2 && !d.caches)) { return '—'; }
    const n = metricValue(d, this.metric);
    if (n >= 1000000) { return (n / 1000000).toFixed(1) + 'M'; }
    return n >= 1000 ? (n / 1000).toFixed(1) + 'k' : String(n);
  }

  @Builder
  dayBar(day: UsageGroup) {
    Column({ space: 5 }) {
      Text(this.barLabel(day)).fontSize(13).fontColor(this.colors().TEXT_SUB).maxLines(1)
      Column() {
        if (this.metric === 0) {
          Row().width(20).height(100 * (day.total - day.input - day.output) / this.peak)
            .backgroundColor(this.colors().TEXT_TERTIARY)
          Row().width(20).height(100 * day.output / this.peak).backgroundColor(this.colors().ACCENT_PURPLE)
          Row().width(20).height(100 * day.input / this.peak).backgroundColor(this.colors().PRIMARY)
        } else {
          Row().width(20).height(100 * metricValue(day, this.metric) / this.peak).backgroundColor(this.colors().PRIMARY)
        }
      }.height(100).justifyContent(FlexAlign.End)
      Text(day.label).fontSize(13).fontColor(this.selection === day.key ? this.colors().PRIMARY : this.colors().TEXT_SUB)
    }.width('100%').padding({ top: 6, bottom: 6 }).borderRadius(8)
      .backgroundColor(this.selection === day.key ? this.colors().PRIMARY_SOFT : Color.Transparent)
      .accessibilityGroup(true).accessibilityText(day.key + ' ' + METRICS[this.metric] + ' ' +
        (this.barLabel(day) === '—' ? '未上报' : digits(metricValue(day, this.metric))))
      .onClick((): void => { this.selection = this.selection === day.key ? '' : day.key; })
  }

  @Builder
  trend() {
    Column({ space: 12 }) {
      Text('每日用量').fontSize(15).fontWeight(FontWeight.Bold).fontColor(this.colors().TEXT)
      this.tabs(METRICS, 1)
      if (this.metric === 0) {
        Row({ space: 6 }) {
          Circle().width(8).height(8).fill(this.colors().PRIMARY)
          Text('输入').fontSize(13).fontColor(this.colors().TEXT_SUB).margin({ right: 8 })
          Circle().width(8).height(8).fill(this.colors().ACCENT_PURPLE)
          Text('输出').fontSize(13).fontColor(this.colors().TEXT_SUB).margin({ right: 8 })
          if (this.report.summary.total > this.report.summary.input + this.report.summary.output) {
            Circle().width(8).height(8).fill(this.colors().TEXT_TERTIARY)
            Text('未细分').fontSize(13).fontColor(this.colors().TEXT_SUB)
          }
        }
      }
      List({ scroller: this.chart, initialIndex: Math.max(0, this.report.days.length - 1) }) {
        LazyForEach(this.days, (day: UsageGroup) => {
          ListItem() {
            this.dayBar(day)
          }.width(this.report.days.length <= 7 ? '14.28%' : 50)
        }, (day: UsageGroup): string => day.key + ':' + this.revision)
      }.width('100%').height(165).listDirection(Axis.Horizontal).scrollBar(BarState.Off)
      if (this.selection) {
        Text(this.selectedText()).fontSize(13).fontColor(this.colors().TEXT).lineHeight(21)
      }
    }.width('100%').alignItems(HorizontalAlign.Start).padding(16).backgroundColor(this.colors().CARD).borderRadius(16)
  }

  @Builder
  ranking() {
    Column({ space: 10 }) {
      Text('用量排行').fontSize(15).fontWeight(FontWeight.Bold).fontColor(this.colors().TEXT)
      this.tabs(DIMENSIONS, 2)
      ForEach(this.report.ranks.slice(0, this.limit), (r: UsageGroup) => {
        Column({ space: 7 }) {
          Row({ space: 10 }) {
            Text(r.label).layoutWeight(1).fontSize(15).fontColor(this.colors().TEXT)
              .maxLines(2).textOverflow({ overflow: TextOverflow.Ellipsis })
            Text(r.reported ? digits(r.total) : '—').fontSize(15).fontWeight(FontWeight.Medium)
              .fontColor(this.colors().TEXT)
          }.width('100%')
          Row({ space: 10 }) {
            Progress({ value: r.total, total: Math.max(1, this.report.summary.total), type: ProgressType.Linear })
              .layoutWeight(1).color(this.colors().PRIMARY).backgroundColor(this.colors().MUTED).style({ strokeWidth: 6 })
            Text(digits(r.calls) + ' 次').fontSize(13).fontColor(this.colors().TEXT_SUB)
            Text(this.report.summary.total && r.reported ? (100 * r.total / this.report.summary.total).toFixed(1) + '%' : '—')
              .fontSize(13).width(53).textAlign(TextAlign.End).fontColor(this.colors().TEXT_SUB)
          }.width('100%')
        }.padding({ top: 8, bottom: 8 }).width('100%')
          .onClick((): void => { this.filter(this.dimension, r.key, r.label); })
      }, (r: UsageGroup): string => this.revision + ':' + r.key)
      if (this.limit < this.report.ranks.length) {
        Text('显示更多').fontSize(15).fontColor(this.colors().PRIMARY).padding(8)
          .onClick((): void => { this.limit += 20; })
      }
    }.width('100%').alignItems(HorizontalAlign.Start).padding(16).backgroundColor(this.colors().CARD).borderRadius(16)
  }

  build() {
    Column() {
      Row({ space: 14 }) {
        Text('‹ 返回').fontSize(15).fontColor(this.colors().PRIMARY).height(44)
          .onClick((): void => { this.getUIContext().getRouter().back(); })
        Text('Token 用量').fontSize(19).fontWeight(FontWeight.Bold).fontColor(this.colors().TEXT)
      }.padding({ left: 16, right: 16, top: 6, bottom: 6 }).width('100%')
      Scroll() {
        Column({ space: 12 }) {
          this.controls()
          if (!this.report.summary.calls) {
            Text('暂无用量记录').fontSize(15).fontColor(this.colors().TEXT_SUB).padding(40)
          } else if (this.wide) {
            Row({ space: 12 }) {
              Column({ space: 12 }) {
                this.summary()
                this.trend()
              }.layoutWeight(1)
              Column() { this.ranking() }.layoutWeight(1)
            }.width('100%').alignItems(VerticalAlign.Top)
          } else {
            this.summary()
            this.trend()
            this.ranking()
          }
        }.padding({ left: 14, right: 14, bottom: 28 }).width('100%')
      }.layoutWeight(1).width('100%').align(Alignment.Top).scrollBar(BarState.Off)
    }.width('100%').height('100%').backgroundColor(this.colors().BG)
      .onAreaChange((_old: Area, area: Area): void => { this.wide = Number(area.width) >= 650; })
  }
}
