// 运行：node test/web-regression/phase5-ai-suite.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../..');

require(path.join(repoRoot, 'apps/web/js/harmony-core.js'));
require(path.join(repoRoot, 'apps/web/js/web-storage.js'));
require(path.join(repoRoot, 'apps/web/js/web-state-adapter.js'));
require(path.join(repoRoot, 'apps/web/js/web-practice-exam-p3.js'));
const WebAI = require(path.join(repoRoot, 'apps/web/js/web-ai-suite-p5.js'));
const Adapter = globalThis.MisakaStateAdapter;
const OptionShuffle = globalThis.MisakaCore.load('state/OptionShuffle');

function makeSseResponse(chunks, contentType = 'text/event-stream') {
  const encoder = new TextEncoder();
  let idx = 0;
  return {
    ok: true,
    status: 200,
    headers: { get: (k) => (String(k).toLowerCase() === 'content-type' ? contentType : '') },
    body: {
      getReader() {
        return {
          async read() {
            if (idx >= chunks.length) return { done: true, value: undefined };
            const chunk = chunks[idx++];
            if (typeof chunk === 'function') {
              const val = await chunk();
              return { done: false, value: encoder.encode(val) };
            }
            return { done: false, value: encoder.encode(chunk) };
          }
        };
      }
    },
    async text() {
      return chunks.map(c => (typeof c === 'string' ? c : '')).join('');
    }
  };
}

// =========================================================================
// 1. 旧单配置 aiConfig 自动无损迁移 + 多配置增删切换 + 请求快照隔离
// =========================================================================
{
  WebAI.resetMemoryForTests();
  const st = {
    banks: [],
    settings: {
      aiConfig: {
        apiBaseUrl: 'https://api.deepseek.com',
        apiKey: 'sk-legacy-secret-123',
        modelName: 'deepseek-reasoner'
      }
    }
  };
  Adapter.ensureExtendedState(st);

  const { ok, book } = WebAI.loadAndMigrateProfiles(st, null, {});
  assert.equal(ok, true, '旧配置应自动无损迁移');
  assert.equal(book.data.profiles.length, 1);
  assert.equal(book.current().provider, 'DeepSeek');
  assert.equal(book.current().model, 'deepseek-reasoner');
  assert.equal(book.connection.key, 'sk-legacy-secret-123');
  assert.equal(st.settings.aiConfig.apiKey, '', '迁移后应清理 state.settings.aiConfig 中的明文密钥');

  // 新增 Gemini 配置并切换，验证请求快照隔离
  const snapBefore = WebAI.getActiveConnection();
  const gemDraft = new WebAI.AiProfiles.AiProfile();
  gemDraft.name = '主力 Gemini';
  gemDraft.provider = 'Gemini';
  gemDraft.baseUrl = WebAI.Gemini.GEMINI_BASE;
  gemDraft.model = 'gemini-2.5-flash';
  gemDraft.thinking = 'low';
  book.save(gemDraft, 'AIza-test-key-999');

  assert.equal(book.data.profiles.length, 2);
  assert.equal(book.current().provider, 'Gemini');
  assert.equal(book.connection.key, 'AIza-test-key-999');
  assert.equal(snapBefore.provider, 'DeepSeek', '切换配置不得污染旧请求快照');
  assert.equal(snapBefore.key, 'sk-legacy-secret-123');

  // 切回第一套并删除 Gemini 配置
  const firstId = book.data.profiles[0].id;
  const secondId = book.data.profiles[1].id;
  book.select(firstId);
  assert.equal(book.current().id, firstId);
  book.remove(secondId, false);
  assert.equal(book.data.profiles.length, 1);
  console.log('[PASS] 1. 旧单配置迁移 + 多配置增删切换 + 快照隔离');
}

// =========================================================================
// 2. Gemini aiThinkingOptions 档位识别 + 换模型自动恢复 default + geminiBody 输出
// =========================================================================
{
  const G = WebAI.Gemini;
  assert.deepEqual(G.aiThinkingOptions('Gemini', 'gemini-2.5-flash'), ['default', 'none', 'low', 'medium', 'high']);
  assert.deepEqual(G.aiThinkingOptions('Gemini', 'gemini-2.5-pro'), ['default', 'low', 'medium', 'high']);
  assert.deepEqual(G.aiThinkingOptions('Gemini', 'gemini-3-flash-preview'), ['default', 'minimal', 'low', 'medium', 'high']);
  assert.deepEqual(G.aiThinkingOptions('Gemini', 'gemini-3-pro'), ['default', 'low', 'high']);
  assert.deepEqual(G.aiThinkingOptions('Gemini', 'gemini-flash-latest'), ['default', 'low', 'medium', 'high']);
  assert.deepEqual(G.aiThinkingOptions('Gemini', 'gemini-pro-latest'), ['default', 'low', 'medium', 'high']);
  assert.deepEqual(G.aiThinkingOptions('Gemini', 'gemini-4-hydrogen'), ['default', 'low', 'medium', 'high', 'xhigh']);
  assert.deepEqual(G.aiThinkingOptions('Gemini', 'gemini-unknown-tts'), ['default'], '未知模型必须回退 default');

  // 切换不支持原档位的模型自动恢复 default
  assert.equal(WebAI.normalizeThinkingForModel('Gemini', 'gemini-2.5-pro', 'none'), 'default');
  assert.equal(WebAI.normalizeThinkingForModel('Gemini', 'gemini-3-pro', 'minimal'), 'default');
  assert.equal(WebAI.normalizeThinkingForModel('Gemini', 'gemini-2.5-flash', 'none'), 'none');

  // geminiBody 输出 thinkingBudget（2.5）与 thinkingLevel（3+）
  const p25 = Object.assign(new WebAI.AiProfiles.AiProfile(), {
    provider: 'Gemini', baseUrl: G.GEMINI_BASE, model: 'gemini-2.5-flash', thinking: 'none'
  });
  const body25None = JSON.parse(G.geminiBody(new WebAI.AiProfiles.AiConnection(p25, 'k'), 'sys', 'usr', true));
  assert.equal(body25None.generationConfig.thinkingConfig.thinkingBudget, 0, '2.5 Flash none 必须输出 thinkingBudget=0');
  assert.equal(body25None.generationConfig.thinkingConfig.includeThoughts, undefined, 'none 不应开启 includeThoughts');

  p25.thinking = 'medium';
  const body25Med = JSON.parse(G.geminiBody(new WebAI.AiProfiles.AiConnection(p25, 'k'), 'sys', 'usr', true));
  assert.equal(body25Med.generationConfig.thinkingConfig.thinkingBudget, 8192);
  assert.equal(body25Med.generationConfig.thinkingConfig.includeThoughts, true);

  const p3 = Object.assign(new WebAI.AiProfiles.AiProfile(), {
    provider: 'Gemini', baseUrl: G.GEMINI_BASE, model: 'gemini-3-flash', thinking: 'minimal'
  });
  const body3 = JSON.parse(G.geminiBody(new WebAI.AiProfiles.AiConnection(p3, 'k'), 'sys', 'usr', true));
  assert.equal(body3.generationConfig.thinkingConfig.thinkingLevel, 'MINIMAL');
  assert.equal(body3.generationConfig.thinkingConfig.thinkingBudget, undefined);
  console.log('[PASS] 2. Gemini 思考强度档位、回退 default 与 geminiBody 协议');
}

// =========================================================================
// 3. AiSse 跨块半行切分、[DONE] 终止、坏行容错与单行思考预览截取
// =========================================================================
{
  const reasoningChunks = [];
  const contents = [];
  const acc = new WebAI.AiSse.AiSseAccumulator({
    onReasoning: (r) => reasoningChunks.push(r),
    onContent: (c) => contents.push(c)
  }, false);

  acc.push('data: {"choices":[{"delta":{"reasoning_content":"第一行思考\\n第二行正在分析"}}]}\n');
  acc.push('data: {broken json line}\n'); // 坏行静默跳过
  acc.push('data: {"choices":[{"delta":{"con'); // 跨块半行切分
  acc.push('tent":"你好"}}]}\n');
  acc.push('data: {"choices":[{"delta":{"content":"世界"}}],"usage":{"prompt_tokens":100,"completion_tokens":50,"total_tokens":150}}\n');
  acc.push('data: [DONE]\n');
  acc.push('data: {"choices":[{"delta":{"content":"不应被追加"}}]}\n'); // [DONE] 后忽略

  const finalText = acc.finish();
  assert.equal(finalText, '你好世界');
  assert.equal(reasoningChunks.length, 1);
  assert.equal(acc.usage.total, 150);

  // 单行思考预览截取：保留最新非空行且超长保留尾部 160 字符
  let preview = '';
  preview = WebAI.AiSse.appendAiReasoningPreview(preview, '第一行\n第二行关键结论');
  assert.equal(preview.trim(), '第二行关键结论');
  preview = WebAI.AiSse.appendAiReasoningPreview(preview, '\n\n');
  assert.equal(preview.trim(), '第二行关键结论', '空行应保留上一非空行');
  const longText = 'X'.repeat(200) + 'TAIL_END';
  const trimmed = WebAI.AiSse.appendAiReasoningPreview('', longText).trim();
  assert.equal(trimmed.length, 160);
  assert.ok(trimmed.endsWith('TAIL_END'), '超长单行必须保留尾部');
  console.log('[PASS] 3. AiSse 跨块半行/[DONE]/坏行容错/单行思考预览');
}

// =========================================================================
// 4. 单题 AI 缓存键隔离、切题写回、并发追问乱序按 ID 回填、重分析失败保旧、删库清缓存
// =========================================================================
{
  WebAI.resetMemoryForTests();
  const baseQ = {
    id: 'q_ai_1',
    number: '1',
    type: 'single',
    question: '青霉素最常见的不良反应是？',
    options: [
      { key: 'A', text: '过敏反应', analysis: '' },
      { key: 'B', text: '耳毒性', analysis: '' },
      { key: 'C', text: '肾毒性', analysis: '' },
      { key: 'D', text: '骨髓抑制', analysis: '' }
    ],
    answer: ['A'],
    analysis: '青霉素易引起过敏性休克。'
  };
  const hBaseQ = Adapter.webQuestionToHarmony(baseQ);
  const dispNormal = OptionShuffle.practiceDisplayOptions(hBaseQ, false, 100, 'b1#q_ai_1');
  const dispShuffled = OptionShuffle.practiceDisplayOptions(hBaseQ, true, 12345, 'b1#q_ai_1');

  const k1 = WebAI.buildSingleQuestionSnapshot('b1', baseQ, dispNormal, ['B']).cacheKey;
  const k2 = WebAI.buildSingleQuestionSnapshot('b1', baseQ, dispShuffled, ['B']).cacheKey;
  const k3 = WebAI.buildSingleQuestionSnapshot('b1', baseQ, dispNormal, ['C']).cacheKey;
  const editedQ = { ...baseQ, question: '青霉素最严重的不良反应是？' };
  const k4 = WebAI.buildSingleQuestionSnapshot('b1', editedQ, dispNormal, ['B']).cacheKey;

  assert.notEqual(k1, k2, '不同乱序映射缓存键必须严格隔离');
  assert.notEqual(k1, k3, '不同作答缓存键必须严格隔离');
  assert.notEqual(k1, k4, '题目编辑后缓存键必须严格隔离');

  const conn = new WebAI.AiProfiles.AiConnection(
    Object.assign(new WebAI.AiProfiles.AiProfile(), {
      provider: 'DeepSeek', baseUrl: 'https://api.deepseek.com', model: 'deepseek-chat', thinking: 'default'
    }),
    'sk-test'
  );

  // 发起单题分析（模拟后台流完成并写入原题 cacheKey）
  const okJson = JSON.stringify({
    questionId: 'q_ai_1',
    suggestedAnswer: 'A',
    matchesLocalAnswer: true,
    analysis: '你选了 B（耳毒性），那是氨基糖苷类典型不良反应；青霉素最常见且最危险的是过敏反应，故应选 A。',
    confidence: 'HIGH',
    needsReview: false,
    warning: '',
    optionAnalyses: [{ key: 'A', analysis: '青霉素最常见不良反应' }]
  });
  const res1 = await WebAI.runSingleQuestionAnalysis({
    bankId: 'b1',
    bankName: '药理库',
    webQ: baseQ,
    displayOpts: dispNormal,
    userAnswer: ['B'],
    connection: conn,
    fetchImpl: async () => makeSseResponse([
      `data: ${JSON.stringify({ choices: [{ delta: { content: okJson } }], usage: { prompt_tokens: 80, completion_tokens: 40, total_tokens: 120 } })}\n`,
      'data: [DONE]\n'
    ])
  });
  assert.equal(res1.saved, true);
  const cached1 = WebAI.loadSingleQuestionCache('b1', baseQ, dispNormal, ['B']);
  assert.ok(cached1.analysis);
  assert.equal(cached1.analysis.sourceModel, 'deepseek-chat');

  // 重分析失败时必须保留旧缓存
  let failedErr = null;
  try {
    await WebAI.runSingleQuestionAnalysis({
      bankId: 'b1',
      bankName: '药理库',
      webQ: baseQ,
      displayOpts: dispNormal,
      userAnswer: ['B'],
      connection: conn,
      fetchImpl: async () => { throw new Error('模拟网络中断'); }
    });
  } catch (e) { failedErr = e; }
  assert.ok(failedErr, '重分析失败应抛错');
  const stillCached = WebAI.loadSingleQuestionCache('b1', baseQ, dispNormal, ['B']);
  assert.equal(stillCached.analysis.analysis, cached1.analysis.analysis, '重分析失败必须保留旧缓存');

  // 连续两次追问乱序返回（第 2 个比第 1 个先完成），必须按 qaId 准确回填各自位置
  let resolveFirst;
  const firstGate = new Promise(r => { resolveFirst = r; });
  const pAsk1 = WebAI.runSingleQuestionFollowUp({
    bankId: 'b1', bankName: '药理库', webQ: baseQ, displayOpts: dispNormal, userAnswer: ['B'],
    prompt: '问题一：为什么不是耳毒性？',
    connection: conn,
    fetchImpl: async () => makeSseResponse([
      async () => { await firstGate; return `data: ${JSON.stringify({ choices: [{ delta: { content: '回答一：**氨基糖苷类**致耳毒性。' } }] })}\n`; },
      'data: [DONE]\n'
    ])
  });
  const pAsk2 = WebAI.runSingleQuestionFollowUp({
    bankId: 'b1', bankName: '药理库', webQ: baseQ, displayOpts: dispNormal, userAnswer: ['B'],
    prompt: '问题二：休克首选抢救药？',
    connection: conn,
    fetchImpl: async () => makeSseResponse([
      `data: ${JSON.stringify({ choices: [{ delta: { content: '回答二：首选**肾上腺素**。' } }] })}\n`,
      'data: [DONE]\n'
    ])
  });
  const ans2 = await pAsk2;
  resolveFirst();
  const ans1 = await pAsk1;
  assert.notEqual(ans1.qaId, ans2.qaId);

  const hist = WebAI.loadSingleQuestionCache('b1', baseQ, dispNormal, ['B']).history;
  assert.equal(hist.length, 2);
  assert.equal(hist[0].prompt, '问题一：为什么不是耳毒性？');
  assert.ok(hist[0].reply.includes('氨基糖苷类'), '第 1 次追问必须按原 ID 准确回填');
  assert.equal(hist[1].prompt, '问题二：休克首选抢救药？');
  assert.ok(hist[1].reply.includes('肾上腺素'), '第 2 次追问必须按原 ID 准确回填');

  // 题库缓存保存 + 删库同步清理单题与题库 AI 缓存
  WebAI.saveBankAnalysisCache('b1', { overview: '测试概览' }, { sourceModel: 'deepseek-chat', sentCount: 1, truncated: false });
  assert.ok(WebAI.loadBankAnalysisCache('b1'));
  WebAI.clearCachesForBanks(['b1']);
  assert.equal(WebAI.loadBankAnalysisCache('b1'), null, '删库必须同步清理题库 AI 缓存');
  const afterDel = WebAI.loadSingleQuestionCache('b1', baseQ, dispNormal, ['B']);
  assert.equal(afterDel.analysis, null, '删库必须同步清理单题 AI 缓存');
  assert.equal(afterDel.history.length, 0, '删库必须同步清理单题追问历史');
  console.log('[PASS] 4. 单题缓存隔离/重分析保旧/并发追问乱序按ID回填/删库清缓存');
}

// =========================================================================
// 5. 原生 Markdown 安全渲染（无 XSS）+ aiAnalysisParagraphs 智能分段不拆公式
// =========================================================================
{
  const mdSource = [
    '## 核心结论',
    '这是**粗体重点**以及危险标签 <img src=x onerror=alert(1)> 测试。',
    '',
    '- 列表第一项：**青霉素**',
    '- 列表第二项：头孢菌素',
    '',
    '| 药物 | 机制 | 备注 |',
    '| --- | --- | --- |',
    '| 青霉素 | 抑制细胞壁 | <script>alert(1)</script> |',
    '| 红霉素 | 抑制蛋白合成 | **大环内酯** |'
  ].join('\n');

  const html = WebAI.renderAiMarkdownHtml(mdSource);
  assert.ok(html.includes('<h4 class="ai-md-h">核心结论</h4>'));
  assert.ok(html.includes('<strong>粗体重点</strong>'));
  assert.ok(html.includes('ai-md-li'));
  assert.ok(html.includes('<div class="ai-md-table-scroll"><table>'));
  assert.ok(!html.includes('<img '), '恶意 img 标签必须完全转义');
  assert.ok(!html.includes('<script>'), '恶意 script 标签必须完全转义');
  assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'));
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));

  // aiAnalysisParagraphs 超 100 字长文分段且不拆断 $a+b$ 公式
  const longText = '这道题考查热力学第一定律与状态函数的核心定义，公式 $a+b=c。d+e=f$ 在推导过程中保持完整绝不被标点拆断。其次我们需要结合等容过程和等压过程的区别来判断系统对外做功的正负号，从而排除明显的干扰选项。最后回顾标准摩尔生成焓的定义即可锁定唯一正确答案。';
  assert.ok(longText.length > 100);
  const paras = WebAI.AiAnalysisParagraphs.aiAnalysisParagraphs(longText);
  assert.ok(paras.length >= 2, '超 100 字长文应按句分段');
  assert.ok(paras.some(p => p.includes('$a+b=c。d+e=f$')), '公式内部句号绝不能被拆断');
  console.log('[PASS] 5. Markdown 原生渲染防 XSS + aiAnalysisParagraphs 智能分段不拆公式');
}

// =========================================================================
// 6. AiUsage.parseUsage（OpenAI/DeepSeek & Gemini 实报）+ 四维合并与交叉筛选
// =========================================================================
{
  WebAI.resetMemoryForTests();
  const U = WebAI.AiUsage;

  // OpenAI / DeepSeek 实报（含思考 & 缓存命中）
  const uOpen = U.parseUsage({
    prompt_tokens: 1000,
    completion_tokens: 500,
    total_tokens: 1500,
    prompt_tokens_details: { cached_tokens: 400 },
    completion_tokens_details: { reasoning_tokens: 200 }
  }, false);
  assert.equal(uOpen.total, 1500);
  assert.equal(uOpen.input, 1000);
  assert.equal(uOpen.output, 500);
  assert.equal(uOpen.thought, 200);
  assert.equal(uOpen.cached, 400);
  assert.equal(uOpen.cacheBase, 1000);
  assert.equal(uOpen.thoughts, 1);

  // 未提供思考与缓存字段时，thoughts/caches 覆盖次数必须为 0（不误计实报 0）
  const uMinimal = U.parseUsage({ prompt_tokens: 200, completion_tokens: 100, total_tokens: 300 }, false);
  assert.equal(uMinimal.thoughts, 0);
  assert.equal(uMinimal.caches, 0);

  // Gemini 实报（output = candidates + thoughts）
  const uGem = U.parseUsage({
    promptTokenCount: 600,
    candidatesTokenCount: 250,
    thoughtsTokenCount: 150,
    cachedContentTokenCount: 100,
    totalTokenCount: 1000
  }, true);
  assert.equal(uGem.input, 600);
  assert.equal(uGem.thought, 150);
  assert.equal(uGem.output, 400, 'Gemini 输出应包含思考 Token（250+150）');
  assert.equal(uGem.total, 1000);
  assert.equal(uGem.cached, 100);

  // 记录合并与四维交叉筛选
  const d1 = new Date('2026-12-10T10:00:00');
  const d2 = new Date('2026-12-11T10:00:00');
  const connDs = new WebAI.AiProfiles.AiConnection(
    Object.assign(new WebAI.AiProfiles.AiProfile(), { provider: 'DeepSeek', baseUrl: 'https://api.deepseek.com', model: 'deepseek-chat' }), 'k'
  );
  const connGem = new WebAI.AiProfiles.AiConnection(
    Object.assign(new WebAI.AiProfiles.AiProfile(), { provider: 'Gemini', baseUrl: WebAI.Gemini.GEMINI_BASE, model: 'gemini-2.5-flash' }), 'k'
  );
  WebAI.recordAiTokenUsage(connDs, '单题分析', 'b1', '药理库', uOpen, d1);
  WebAI.recordAiTokenUsage(connGem, '导入AI核对', '', '', uGem, d2);

  const mockState = { banks: [{ id: 'b1', name: '药理库（新名）' }] };
  // 按服务商维度（dimension = 2）
  const repHost = WebAI.getUsageReport('2026-12', ['', '', '', ''], 2, mockState);
  assert.equal(repHost.summary.total, 2500);
  assert.equal(repHost.summary.reported, 2);
  assert.equal(repHost.days.length, 31, '按月报表应补齐整月 31 天日期轴');
  assert.equal(repHost.days.filter(d => d.total > 0).length, 2, '当月有实报消耗的天数应为 2 天');
  assert.ok(repHost.ranks.some(r => r.label === 'DeepSeek' && r.total === 1500));
  assert.ok(repHost.ranks.some(r => r.label === 'Gemini' && r.total === 1000));

  // 按题库维度（dimension = 0）：导入阶段单独归为 '导入阶段'，已有题库映射最新名称
  const repBank = WebAI.getUsageReport('2026-12', ['', '', '', ''], 0, mockState);
  assert.ok(repBank.ranks.some(r => r.key === 'bank:b1' && r.label === '药理库（新名）' && r.total === 1500));
  assert.ok(repBank.ranks.some(r => r.key === 'import' && r.label === '导入阶段' && r.total === 1000));

  // 交叉筛选：仅服务商 api.deepseek.com
  const repCross = WebAI.getUsageReport('2026-12', ['', '', 'api.deepseek.com', ''], 3, mockState);
  assert.equal(repCross.summary.total, 1500);
  assert.equal(repCross.ranks.length, 1);
  assert.equal(repCross.ranks[0].key, '单题分析');
  console.log('[PASS] 6. AiUsage OpenAI/Gemini 实报解析 + 按日/题库/主机名/模型/功能四维交叉统计');
}

// =========================================================================
// 7. 版本同步、CSS 零硬编码白底、HTML 挂载与鸿蒙目录零改动红线
// =========================================================================
{
  const html = fs.readFileSync(path.join(repoRoot, 'apps/web/index.html'), 'utf8');
  const appJs = fs.readFileSync(path.join(repoRoot, 'apps/web/app.js'), 'utf8');
  const cssText = fs.readFileSync(path.join(repoRoot, 'apps/web/css/misaka-v2.css'), 'utf8');

  const verMatch = appJs.match(/const APP_VERSION\s*=\s*'([^']+)'/);
  assert.ok(verMatch);
  const verTag = (verMatch[1].match(/v\d+\.\d+\.\d+-web/) || [])[0];
  assert.ok(verTag);
  assert.ok(html.includes(`<title>Misaka Quiz - ${verTag}`));
  assert.ok(html.includes(`id="home-version-label">${verTag}`));
  assert.ok(html.includes('./js/web-ai-suite-p5.js'));
  assert.ok(!/#fff(?:fff)?\b/i.test(cssText), 'misaka-v2.css 严禁硬编码 #fff 白底');

  if (process.env.SKIP_HARMONY_GIT_CLEAN !== '1') {
    const harmonyDiff = execSync('git status --porcelain apps/harmony test/harmony-parser-regression', { cwd: repoRoot, encoding: 'utf8' }).trim();
    assert.equal(harmonyDiff, '', `严禁改动鸿蒙端目录，检测到改动：\n${harmonyDiff}`);
  }
  console.log('[PASS] 7. 版本同步/CSS变量约束/HTML挂载/鸿蒙零改动');
}

console.log('ALL PHASE 5 TESTS PASSED!');
