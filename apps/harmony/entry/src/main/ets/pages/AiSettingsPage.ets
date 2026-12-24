// 编辑草稿和已启用配置分开。测试连接、获取模型均使用草稿。
import { router } from '@kit.ArkUI';
import { QuizRepository } from '../state/QuizRepository';
import { MisakaAiClient } from '../ai/MisakaAiClient';
import { MisakaColors, PillButton, SmallChip, SettingToggleRow, InfoNotice } from './common/QuizWidgets';

import { AiProfile, AiConnection, aiOrigin } from '../ai/AiProfiles';
import { validateAiConfig } from '../ai/AiCodec';
import { aiThinkingOptions, GEMINI_BASE, geminiEndpoint, geminiModel } from '../ai/Gemini';
import { AiProfileList } from './common/AiProfileList';

const THINKING_LABELS: Record<string, string> = {
  'default': '默认', 'none': '关闭', 'minimal': '最低', 'low': '低', 'medium': '中', 'high': '高',
  'max': '最高', 'xhigh': '最高'
};

function digitsOnly(value: string, maxLen: number): string {
  let out = '';
  for (const ch of value) {
    if (ch >= '0' && ch <= '9' && out.length < maxLen) {
      out += ch;
    }
  }
  return out;
}

@Entry
@Component
struct AiSettingsPage {

  @StorageProp('quizThemeMode') themeMode: string = 'light';

  private themeColors(): MisakaColors {
    return MisakaColors.forMode(this.themeMode);
  }
  private repo: QuizRepository = QuizRepository.getInstance();
  @State tick: number = 0;
  @State provider: string = 'DeepSeek';
  @State apiBaseUrl: string = '';
  @State apiKey: string = '';
  @State modelName: string = '';
  @State thinkingLevel: string = 'default';
  @State maxQuestionsText: string = '';
  @State timeoutText: string = '';
  @State refactorMaxCharsText: string = '';
  @State statusText: string = '';
  @State statusWarn: boolean = false;
  @State limitStatusText: string = '';
  @State testing: boolean = false;

  @State profileName: string = '';
  @State editingId: string = '';
  @State reuseKey: boolean = false;
  @State models: string[] = [];
  @State showModels: boolean = false;
  @State fetching: boolean = false;
  private revision: number = 0;

  private bump(): void {
    this.tick += 1;
  }

  private invalidate(): void {
    this.revision += 1;
    this.fetching = false;
    this.testing = false;
    this.statusText = '';
    this.statusWarn = false;
  }

  private applyDraft(p: AiProfile): void {
    this.invalidate();
    this.editingId = p.id;
    this.profileName = p.name;
    this.provider = p.provider || 'DeepSeek';
    this.apiBaseUrl = p.baseUrl || this.officialUrl();
    this.modelName = p.id ? p.model : 'deepseek-chat';
    this.thinkingLevel = aiThinkingOptions(this.provider, this.modelName).includes(p.thinking) ? p.thinking : 'default';
    this.apiKey = '';
    this.reuseKey = !!p.id && !!this.repo.aiProfiles.connection.key;
    this.models = [];
    this.bump();
  }

  aboutToAppear(): void {
    const s = this.repo.settings;
    this.applyDraft(this.repo.aiProfiles.current());
    this.maxQuestionsText = String(s.aiMaxQuestions);
    this.timeoutText = String(s.aiTimeoutSeconds);
    this.refactorMaxCharsText = String(s.aiRefactorMaxChars);
  }

  private officialUrl(): string {
    return this.provider === 'Gemini' ? GEMINI_BASE : this.provider === 'DeepSeek' ? 'https://api.deepseek.com' :
      this.provider === 'OpenAI 兼容' ? 'https://api.openai.com/v1' : '';
  }

  private changeAddress(v: string): void {
    this.invalidate();
    if (!aiOrigin(v) || aiOrigin(this.apiBaseUrl) !== aiOrigin(v)) {
      this.apiKey = '';
      this.reuseKey = false;
    }
    this.apiBaseUrl = v;
  }

  private chooseProvider(next: string): void {
    if (next === this.provider) { return; }
    this.invalidate();
    this.provider = next;
    this.apiKey = '';
    this.reuseKey = false;
    this.models = [];
    this.apiBaseUrl = this.officialUrl();
    this.modelName = next === 'DeepSeek' ? 'deepseek-chat' : next === 'OpenAI 兼容' ? 'gpt-4o-mini' : '';
    this.thinkingLevel = 'default';
  }

  private changeModel(name: string): void {
    this.invalidate();
    this.modelName = name;
    if (!aiThinkingOptions(this.provider, name).includes(this.thinkingLevel)) { this.thinkingLevel = 'default'; }
  }

  private draft(): AiProfile {
    const p = new AiProfile();
    p.id = this.editingId;
    p.name = this.profileName.trim();
    p.provider = this.provider;
    p.model = p.provider === 'Gemini' ? geminiModel(this.modelName) : this.modelName.trim();
    p.baseUrl = this.apiBaseUrl.trim();
    p.thinking = this.thinkingLevel;
    return p;
  }

  private connection(list: boolean = false): AiConnection {
    const p = this.draft();
    const active = this.repo.aiProfiles.connection;
    const origin = aiOrigin(p.baseUrl);
    if (!origin) { throw new Error('请填写有效的 HTTPS 接口地址。'); }
    const reuse = this.reuseKey && active.provider === p.provider && origin === aiOrigin(active.baseUrl);
    const c = new AiConnection(p, reuse ? active.key : this.apiKey);
    validateAiConfig(c.baseUrl, c.key, list ? 'list' : c.model);
    if (!list && c.provider === 'Gemini') { geminiEndpoint(c, false); }
    return c;
  }

  private reportError(err: Error): void {
    this.statusWarn = true;
    this.statusText = err.message || '操作失败，请重试。';
  }

  private switchTo(id: string): void {
    try {
      if (id) { this.repo.aiProfiles.select(id); }
      this.applyDraft(id ? this.repo.aiProfiles.current() : new AiProfile());
    } catch (err) { this.reportError(err as Error); }
  }

  private saveConfig(copy: boolean): void {
    try {
      const c = this.connection();
      const p = this.draft();
      if (copy) {
        p.id = '';
        if (p.name === this.repo.aiProfiles.current().name) { p.name = p.name + ' 副本'; }
      }
      this.repo.aiProfiles.save(p, c.key);
      this.applyDraft(this.repo.aiProfiles.current());
      this.statusText = '已保存并切换到当前配置。';
    } catch (err) { this.reportError(err as Error); }
  }

  private async checkDraft(list: boolean): Promise<void> {
    this.invalidate();
    const revision = this.revision;
    const seconds = parseInt(this.timeoutText, 10);
    const timeout = Number.isNaN(seconds) ? this.repo.settings.aiTimeoutSeconds : seconds;
    try {
      const config = this.connection(list);
      if (list) {
        this.fetching = true;
        const models = await MisakaAiClient.listGeminiModels(config, timeout);
        if (revision !== this.revision) { return; }
        this.models = models;
        this.showModels = true;
      } else {
        this.testing = true;
        await MisakaAiClient.testConnection(config, timeout);
        if (revision === this.revision) { this.statusText = '连接成功。'; }
      }
    } catch (err) {
      if (revision === this.revision) { this.reportError(err as Error); }
    } finally {
      if (revision === this.revision) { this.testing = false; this.fetching = false; }
    }
  }

  private confirmRemove(all: boolean): void {
    this.getUIContext().showAlertDialog({
      message: all ? '清除全部 AI 配置和密钥，并关闭 AI 功能？' :
        '删除「' + this.repo.aiProfiles.current().name + '」及其密钥？' +
        (this.repo.aiProfiles.data.profiles.length === 1 ? '删除后将关闭 AI 功能。' : '删除后将使用列表中的第一套配置。'),
      primaryButton: {
        value: all ? '全部清除' : '删除', fontColor: this.themeColors().RED,
        action: (): void => {
          try {
            this.repo.removeAiProfile(this.editingId, all);
            this.applyDraft(this.repo.aiProfiles.current());
          } catch (err) { this.reportError(err as Error); }
        }
      },
      secondaryButton: { value: '取消', action: (): void => {} }
    });
  }

  private saveLimits(): void {
    const maxQ = parseInt(this.maxQuestionsText, 10);
    const timeout = parseInt(this.timeoutText, 10);
    const maxChars = parseInt(this.refactorMaxCharsText, 10);
    this.repo.setAiProcessingLimits(
      Number.isNaN(maxQ) ? this.repo.settings.aiMaxQuestions : maxQ,
      Number.isNaN(timeout) ? this.repo.settings.aiTimeoutSeconds : timeout,
      Number.isNaN(maxChars) ? this.repo.settings.aiRefactorMaxChars : maxChars);
    const s = this.repo.settings;
    this.maxQuestionsText = String(s.aiMaxQuestions);
    this.timeoutText = String(s.aiTimeoutSeconds);
    this.refactorMaxCharsText = String(s.aiRefactorMaxChars);
    this.limitStatusText = `处理限制已保存：单次 ${s.aiMaxQuestions} 题，超时 ${s.aiTimeoutSeconds} 秒，AI重构原文上限 ${s.aiRefactorMaxChars} 字。`;
    this.bump();
  }

  @Builder
  modelList() {
    Column({ space: 6 }) {
      ForEach(this.models, (name: string) => {
        Text(name).fontSize(15).fontColor(name === this.modelName ? this.themeColors().PRIMARY : this.themeColors().TEXT)
          .width('100%').padding(14).borderRadius(10).backgroundColor(this.themeColors().CARD)
          .onClick((): void => { this.changeModel(name); this.showModels = false; })
      }, (name: string): string => name)
    }.width('100%').padding(16)
  }

  @Builder
  pageBody() {
    Column({ space: 14 }) {
      Column({ space: 12 }) {
        Row() {
          Text('我的配置').fontSize(16).fontWeight(FontWeight.Medium)
          Blank()
          if (this.repo.aiProfiles.data.profiles.length > 0) {
            SmallChip({ label: '新增', active: !this.editingId, onTap: (): void => { this.switchTo(''); } })
          }
        }.width('100%')
        if (this.repo.aiProfiles.warning) {
          InfoNotice({ text: this.repo.aiProfiles.warning, warning: true })
        }
        if (this.repo.aiProfiles.data.profiles.length > 0) {
          AiProfileList({ profiles: this.repo.aiProfiles.data.profiles, activeId: this.repo.aiProfiles.data.activeId,
            onSelect: (id: string): void => { this.switchTo(id); } })
        }
        TextInput({ text: this.profileName, placeholder: '配置名称（默认使用模型名）' })
          .fontSize(14).onChange((v: string): void => { this.profileName = v; })
        Flex({ wrap: FlexWrap.Wrap }) {
          ForEach(['DeepSeek', 'Gemini', 'OpenAI 兼容', '自定义接口'], (provider: string) => {
            SmallChip({ label: provider, active: this.provider === provider,
              onTap: (): void => { this.chooseProvider(provider); } })
          }, (provider: string): string => provider)
        }.width('100%')
        Row() {
          Text('API 地址').fontSize(14)
          Blank()
          if (this.officialUrl() && this.apiBaseUrl !== this.officialUrl()) {
            Text('恢复官方地址').fontSize(14).fontColor(this.themeColors().PRIMARY)
              .onClick((): void => { this.changeAddress(this.officialUrl()); })
          }
        }.width('100%')
        TextInput({ text: this.apiBaseUrl, placeholder: 'HTTPS 接口地址' }).fontSize(14)
          .onChange((v: string): void => { this.changeAddress(v); })
        TextInput({ text: this.apiKey, placeholder: this.reuseKey ? '已保存密钥，输入新密钥可替换' : 'API Key' })
          .fontSize(14).type(InputType.Password)
          .onChange((v: string): void => { this.invalidate(); this.reuseKey = false; this.apiKey = v; })
        Row({ space: 8 }) {
          TextInput({ text: this.modelName, placeholder: '模型名称' }).fontSize(14).layoutWeight(1)
            .onChange((v: string): void => { this.changeModel(v); })
          if (this.provider === 'Gemini') {
            PillButton({ label: this.fetching ? '获取中…' : '获取模型', primary: false, isEnabled: !this.fetching,
              onTap: (): void => { this.checkDraft(true); } })
          }
        }.width('100%')
        .bindSheet($$this.showModels, this.modelList, { height: SheetSize.MEDIUM, title: { title: '选择模型' },
          backgroundColor: this.themeColors().BG })
        Text('思考强度').fontSize(14)
        if (aiThinkingOptions(this.provider, this.modelName).length > 1) {
          Flex({ wrap: FlexWrap.Wrap }) {
            ForEach(aiThinkingOptions(this.provider, this.modelName), (level: string) => {
              SmallChip({ label: THINKING_LABELS[level], active: this.thinkingLevel === level,
                onTap: (): void => { this.invalidate(); this.thinkingLevel = level; } })
            }, (level: string): string => level)
          }.width('100%')
        } else {
          Text(this.modelName.trim() ? '模型默认' : '请先选择或填写模型').fontSize(14).fontColor(this.themeColors().TEXT_SUB)
        }
        Row({ space: 10 }) {
          PillButton({ label: '保存配置', primary: true, grow: true, onTap: (): void => { this.saveConfig(false); } })
          PillButton({ label: this.testing ? '测试中…' : '测试连接', primary: false, grow: true,
            isEnabled: !this.testing, onTap: (): void => { this.checkDraft(false); } })
        }.width('100%')
        if (this.statusText.length > 0) {
          Text(this.statusText).fontSize(12).fontColor(this.statusWarn ? this.themeColors().RED : this.themeColors().PRIMARY)
            .width('100%')
        }
        if (this.editingId) {
          Row({ space: 18 }) {
            Text('另存为').fontSize(14).fontColor(this.themeColors().PRIMARY)
              .onClick((): void => { this.saveConfig(true); })
            Blank()
            Text('删除当前').fontSize(14).fontColor(this.themeColors().RED)
              .onClick((): void => { this.confirmRemove(false); })
            if (this.repo.aiProfiles.data.profiles.length > 1) {
              Text('清除全部').fontSize(14).fontColor(this.themeColors().RED)
                .onClick((): void => { this.confirmRemove(true); })
            }
          }.width('100%').height(40)
        }
      }
      .padding(16)
      .borderRadius(14)
      .backgroundColor(this.themeColors().CARD)
      .width('100%')
      .alignItems(HorizontalAlign.Start)

      Column({ space: 12 }) {
        Text('AI 辅助策略')
          .fontSize(16)
          .fontWeight(FontWeight.Medium)
          .width('100%')
        SettingToggleRow({ title: '启用 AI 重构', subtitle: '题量异常、切题混乱时，根据原文重整待核对结果。',
          value: this.repo.settings.aiRefactorEnabled, onToggle: (): void => {
            this.repo.setAiFeatureEnabled('refactor', !this.repo.settings.aiRefactorEnabled);
            this.bump();
          } })
        SettingToggleRow({ title: '启用 AI 核对', subtitle: '检查题型、答案、选项和解析异常。',
          value: this.repo.settings.aiReviewEnabled, onToggle: (): void => {
            this.repo.setAiFeatureEnabled('review', !this.repo.settings.aiReviewEnabled);
            this.bump();
          } })
        SettingToggleRow({ title: '启用导入页 AI 解析', subtitle: '导入核对阶段，优先为缺少解析或解析过短的题目生成建议。',
          value: this.repo.settings.aiAnalysisEnabled, onToggle: (): void => {
            this.repo.setAiFeatureEnabled('analysis', !this.repo.settings.aiAnalysisEnabled);
            this.bump();
          } })
        SettingToggleRow({ title: '启用题目页 AI 分析', subtitle: '练习提交后与笔记本详情显示单题 AI 解析和问 AI 入口，AI 只给参考答案和解析，不自动修改题库。',
          value: this.repo.settings.aiSingleQuestionAnalysisEnabled, onToggle: (): void => {
            this.repo.setAiFeatureEnabled('single', !this.repo.settings.aiSingleQuestionAnalysisEnabled);
            this.bump();
          } })
        SettingToggleRow({ title: '仅处理异常题', subtitle: '减少请求数量，优先处理导入异常和疑似错误。',
          value: this.repo.settings.aiOnlyAnomaly, onToggle: (): void => {
            this.repo.setAiFeatureEnabled('onlyAnomaly', !this.repo.settings.aiOnlyAnomaly);
            this.bump();
          } })
        SettingToggleRow({ title: '结果需人工确认', subtitle: 'AI 结果只作为建议，不直接写入题库。',
          value: this.repo.settings.aiRequireConfirm, onToggle: (): void => {
            this.repo.setAiFeatureEnabled('requireConfirm', !this.repo.settings.aiRequireConfirm);
            this.bump();
          } })
      }
      .padding(16)
      .borderRadius(14)
      .backgroundColor(this.themeColors().CARD)
      .width('100%')
      .alignItems(HorizontalAlign.Start)

      Column({ space: 12 }) {
        Text('成本与安全')
          .fontSize(16)
          .fontWeight(FontWeight.Medium)
          .width('100%')
        Row({ space: 10 }) {
          Column({ space: 4 }) {
            Text('单次题数')
              .fontSize(12)
              .fontColor(this.themeColors().TEXT_SUB)
            TextInput({ text: this.maxQuestionsText, placeholder: '20' })
              .fontSize(14)
              .type(InputType.Number)
              .onChange((value: string): void => {
                this.maxQuestionsText = digitsOnly(value, 3);
              })
          }
          .layoutWeight(1)
          Column({ space: 4 }) {
            Text('超时秒数')
              .fontSize(12)
              .fontColor(this.themeColors().TEXT_SUB)
            TextInput({ text: this.timeoutText, placeholder: '60' })
              .fontSize(14)
              .type(InputType.Number)
              .onChange((value: string): void => {
                this.timeoutText = digitsOnly(value, 3);
              })
          }
          .layoutWeight(1)
        }
        .width('100%')
        .alignItems(VerticalAlign.Top)
        Column({ space: 4 }) {
          Text('AI 重构原文上限')
            .fontSize(12)
            .fontColor(this.themeColors().TEXT_SUB)
          TextInput({ text: this.refactorMaxCharsText, placeholder: '30000' })
            .fontSize(14)
            .type(InputType.Number)
            .onChange((value: string): void => {
              this.refactorMaxCharsText = digitsOnly(value, 5);
            })
        }
        .width('100%')
        .alignItems(HorizontalAlign.Start)
        Text('保存范围：单次题数 5–100，超时 15–180 秒，AI重构原文上限 5000–80000 字；超出范围会自动修正。')
          .fontSize(12)
          .fontColor(this.themeColors().TEXT_SUB)
          .width('100%')
        Row() {
          PillButton({ label: '保存处理限制', primary: false, grow: true, onTap: (): void => {
            this.saveLimits();
          } })
        }
        .width('100%')
        if (this.limitStatusText.length > 0) {
          Text(this.limitStatusText)
            .fontSize(12)
            .fontColor(this.themeColors().PRIMARY)
            .width('100%')
        }
      }
      .padding(16)
      .borderRadius(14)
      .backgroundColor(this.themeColors().CARD)
      .width('100%')
      .alignItems(HorizontalAlign.Start)

      InfoNotice({
        text: 'AI 功能会消耗接口额度。AI 重构会优先清洗原文并重新本地解析，必要时才使用 AI 直接重构题目；原文不足上限时会全部发送。AI 核对只生成核对提示；AI 解析会写入待核对解析，最终仍需手动保存题库。',
        warning: false
      })
    }
    .width('100%')
  }

  build() {
    Column() {
      Row({ space: 12 }) {
        Text('‹ 返回')
          .fontSize(16)
          .onClick((): void => {
            router.back();
          })
        Text('AI 设置')
          .fontSize(20)
          .fontWeight(FontWeight.Bold)
      }
      .width('100%')
      .padding(16)

      Scroll() {
        Column() {
          if (this.tick % 2 === 0) {
            this.pageBody();
          } else {
            this.pageBody();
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
}
