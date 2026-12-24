// Phase 9 回归（对应鸿蒙 0.9.57~0.9.59）：离线 LaTeX 格式化、扩展 Markdown 8 种块与 XSS 防护、跨页单题 AI 缓存共享与乱序重映射、O(1) summary 与缓存监听
// 运行：node test/web-regression/phase9-latex-markdown-ai-sharing.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
globalThis.MisakaCore = require('../../apps/web/js/harmony-core.js');
globalThis.MisakaWebStorage = require('../../apps/web/js/web-storage.js');
globalThis.MisakaStateAdapter = require('../../apps/web/js/web-state-adapter.js');
globalThis.MisakaWebAI = require('../../apps/web/js/web-ai-suite-p5.js');

const Core = globalThis.MisakaCore;
const WebAI = globalThis.MisakaWebAI;
const OptionShuffle = Core.load('state/OptionShuffle');
const Models = Core.load('domain/Models');

function makeStreamFetch(chunks) {
  const enc = new TextEncoder();
  return async () => ({
    ok: true,
    status: 200,
    body: {
      getReader() {
        let i = 0;
        return {
          async read() {
            if (i >= chunks.length) return { done: true, value: undefined };
            return { done: false, value: enc.encode(chunks[i++]) };
          }
        };
      }
    }
  });
}

// ---------- 1. 离线 LaTeX 展示格式化（0.9.57）：希腊字母/分式/根式/上下标/cases + 货币/代码/snake_case 保护 ----------
{
  const s1 = WebAI.formatDisplayText('显著性水平 $\\alpha = 0.05$，统计量 $\\chi^2 = \\frac{(O-E)^2}{E}$，$\\sqrt{n}$，样本均值 $\\bar{x}$');
  assert.ok(s1.includes('α'), '应渲染希腊字母 α');
  assert.ok(s1.includes('χ²'), '应渲染 χ²');
  assert.ok(s1.includes('√'), '应渲染根号');
  assert.ok(!s1.includes('\\alpha') && !s1.includes('\\frac'), '不应残留原始 LaTeX 命令');

  const currency = WebAI.formatDisplayText('价格区间为 $50-$100，变量名 `my_var_name` 与 snake_case_id 保持原样');
  assert.ok(currency.includes('$50-$100'), '货币金额绝不可误判为公式');
  assert.ok(currency.includes('snake_case_id'), 'snake_case 标识符不可误判为下标');
  assert.ok(currency.includes('my_var_name'), '行内代码内容必须保持原样');

  const casesStr = WebAI.formatDisplayText('$f(x) = \\begin{cases} 1 & x > 0 \\\\ 0 & x \\le 0 \\end{cases}$');
  assert.ok(casesStr.includes('≤') && !casesStr.includes('\\begin{cases}'), 'cases 环境应格式化为可读文本');

  // 确认 app.js 已停用遗留 MathJax 404 外部加载器
  const appJs = fs.readFileSync(path.resolve('apps/web/app.js'), 'utf8');
  assert.ok(!appJs.includes('./libs/mathjax/tex-mml-chtml.js'), 'app.js 不得再请求不存在的 ./libs/mathjax/tex-mml-chtml.js');
  console.log('[PASS] 1. 离线 LaTeX 格式化与货币/代码/snake_case 保护 + 停用 MathJax 404 加载器');
}

// ---------- 2. 扩展 Markdown 8 种块 + 行内修饰 + 含竖线表格 + XSS 零泄露（0.9.57） ----------
{
  const md = [
    '# 一级标题',
    '',
    '普通段落包含 **粗体**、*斜体*、~~删除线~~、`inline_code` 与公式 $\\rho \\le 0.05$ 和 <img src=x onerror=alert(1)>',
    '',
    '---',
    '',
    '> 引用说明：*注意* `raw_val`',
    '',
    '```js',
    'const x = a_b + "<script>evil()</script>";',
    '```',
    '',
    '$$\\sum_{i=1}^{n} x_i$$',
    '',
    '| 公式 | 含义 |',
    '| --- | --- |',
    '| $|x| \\ge 0$ | 非负<br>绝对值 |'
  ].join('\n');

  const html = WebAI.renderAiMarkdownHtml(md);
  assert.ok(html.includes('<h4 class="ai-md-h"'), '应渲染标题块');
  assert.ok(html.includes('<strong>粗体</strong>'), '应渲染粗体');
  assert.ok(html.includes('<em>斜体</em>'), '应渲染斜体');
  assert.ok(html.includes('<del>删除线</del>'), '应渲染删除线');
  assert.ok(html.includes('<code class="ai-md-inline-code">inline_code</code>'), '应渲染行内代码');
  assert.ok(html.includes('<hr class="ai-md-hr" />'), '应渲染分隔线');
  assert.ok(html.includes('<blockquote class="ai-md-quote">'), '应渲染引用块');
  assert.ok(html.includes('<pre class="ai-md-code" data-lang="js">'), '应渲染围栏代码块');
  assert.ok(html.includes('<div class="ai-md-math">'), '应渲染块级公式');
  assert.ok(html.includes('<table>') && html.includes('≥ 0') && html.includes('<br>'), '表格公式内竖线保护与 <br> 换行应生效');
  assert.ok(!html.includes('<img') && !html.includes('<script>'), 'XSS 标签必须完全转义');

  // 单题总解析使用 parseAiAnalysisMarkdown 兼顾超 100 字智能分段与 Markdown
  const longAnalysis = '这是一段超过一百字的详细医学解析说明，用来验证系统在单题解析长文本场景下能够自动按句号切分为多段以提升阅读体验。第二句话继续补充发病机制与鉴别要点，同时包含公式 $\\alpha = 0.05$ 并且绝不会拆断公式本身。第三句话给出临床首选药物与禁忌证总结。';
  const anaHtml = WebAI.renderAiMarkdownHtml(longAnalysis, { asAnalysis: true });
  assert.ok((anaHtml.match(/<p class="ai-md-p">/g) || []).length >= 2, '超 100 字总解析应智能分段');
  assert.ok(anaHtml.includes('α = 0.05'), '总解析内公式应同步格式化');
  console.log('[PASS] 2. 扩展 Markdown 8 种块、行内修饰、表格公式保护、超长分段与 XSS 防护');
}

// ---------- 3. 跨页单题 AI 缓存共享、乱序重映射回退、问 AI 顺序提示、O(1) summary 与监听（0.9.58 & 0.9.59） ----------
{
  WebAI.resetMemoryForTests();
  const q = {
    id: 'q_share_1',
    type: 'single',
    question: '某检验显著性水平 $\\alpha=0.05$，以下哪项正确？',
    options: [
      { key: 'A', text: '选项甲（正确）', analysis: '' },
      { key: 'B', text: '选项乙（干扰）', analysis: '' },
      { key: 'C', text: '选项丙（干扰）', analysis: '' }
    ],
    answer: ['A'],
    analysis: '原解析'
  };
  const conn = { provider: 'DeepSeek', baseUrl: 'https://api.deepseek.com', key: 'sk-test', model: 'deepseek-chat', thinking: 'default' };
  const hq = globalThis.MisakaStateAdapter.webQuestionToHarmony(q);
  const origOpts = OptionShuffle.practiceDisplayOptions(hq, false, 0, '');
  // 构造乱序展示（显示 A=原B，显示 B=原A，显示 C=原C）
  const shuffledOpts = [
    new OptionShuffle.PracticeDisplayOption('A', 'B', '选项乙（干扰）'),
    new OptionShuffle.PracticeDisplayOption('B', 'A', '选项甲（正确）'),
    new OptionShuffle.PracticeDisplayOption('C', 'C', '选项丙（干扰）')
  ];

  let listenerHits = 0;
  const unsub = WebAI.addCacheListener(() => { listenerHits += 1; });

  // 1) 在练习乱序下答错（选了原B，即当时展示A）发起单题 AI 分析 + 问 AI
  const payload = JSON.stringify({
    suggestedAnswer: 'B',
    matchesLocalAnswer: true,
    analysis: '乱序下正确项展示为 B。',
    confidence: 'HIGH',
    needsReview: false,
    warning: '',
    optionAnalyses: [
      { key: 'A', analysis: '干扰项乙解析' },
      { key: 'B', analysis: '正确项甲解析' }
    ]
  });
  await WebAI.runSingleQuestionAnalysis({
    bankId: 'bank_ai_1', bankName: '流统库', webQ: q, displayOpts: shuffledOpts, userAnswer: ['B'],
    connection: conn,
    fetchImpl: makeStreamFetch([
      `data: ${JSON.stringify({ choices: [{ delta: { content: payload } }] })}\n`,
      'data: [DONE]\n'
    ])
  });

  await WebAI.runSingleQuestionFollowUp({
    bankId: 'bank_ai_1', bankName: '流统库', webQ: q, displayOpts: shuffledOpts, userAnswer: ['B'],
    prompt: '为什么 B 是对的？',
    connection: conn,
    fetchImpl: makeStreamFetch([
      `data: ${JSON.stringify({ choices: [{ delta: { content: '因为 **B** 对应正确项甲。' } }] })}\n`,
      'data: [DONE]\n'
    ])
  });

  assert.ok(listenerHits >= 3, '保存分析与追问应触发缓存监听同步多页');
  unsub();

  // 2) 在笔记本详情/错题本/收藏夹（原题序、空作答）读取：必须回退命中并自动重映射 B -> A！
  const notebookLoaded = WebAI.loadSingleQuestionCache('bank_ai_1', q, origOpts, [], true);
  assert.ok(notebookLoaded.analysis, '原题序应回退命中本题最新 AI 解析');
  assert.equal(notebookLoaded.exactMatch, false);
  assert.equal(notebookLoaded.optionsRemapped, true, '应标记选项字母已重映射');
  assert.equal(notebookLoaded.analysis.suggestedAnswer, 'A', '乱序 suggestedAnswer B 应自动重映射为原序 A');
  const optA = notebookLoaded.analysis.optionAnalyses.find(o => o.key === 'A');
  assert.equal(optA && optA.analysis, '正确项甲解析', '逐项解析键应同步重映射回原序 A');
  assert.ok(notebookLoaded.fallbackNote.includes('选项字母已按当前顺序对应'), '应生成回退重映射提示');

  // 3) 问 AI 历史跨场景完全共享，并带有乱序顺序差异提示
  assert.equal(notebookLoaded.history.length, 1, '笔记本/错题/收藏应直接共享练习页的问 AI 历史');
  const diffNote = WebAI.AiSingleCache.formatDisplayOrderDiffNote(notebookLoaded.history[0].displayOrder, origOpts);
  assert.ok(diffNote.includes('提问时选项曾打乱'), `应提示提问时乱序顺序，实际：${diffNote}`);

  // 4) O(1) summary 供列表卡渲染「AI 记录」入口
  const sum = WebAI.getSingleQuestionAiSummary('bank_ai_1', q);
  assert.equal(sum.hasAnalysis, true);
  assert.equal(sum.askCount, 1);
  assert.equal(sum.label, 'AI 解析 · 1 问');

  // 5) 按题库单独清理单题 AI 缓存（为 Phase 10 存储管理铺路）
  assert.equal(WebAI.clearSingleCacheForBank('bank_ai_1'), true);
  const sumAfter = WebAI.getSingleQuestionAiSummary('bank_ai_1', q);
  assert.equal(sumAfter.hasAnalysis, false);
  assert.equal(sumAfter.askCount, 0);
  console.log('[PASS] 3. 跨页单题 AI 缓存共享、乱序重映射、问 AI 顺序提示、O(1) summary 与单库清理');
}

console.log('\n=== Phase 9 全部自动化回归通过 ===');
