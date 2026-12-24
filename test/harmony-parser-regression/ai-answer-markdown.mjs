import assert from 'node:assert/strict';
import {
  parseAiAnalysisMarkdown,
  parseAiAnswerMarkdown
} from '../../apps/harmony/entry/src/main/ets/ai/AiAnswerMarkdown.ts';

const runText = (runs) => runs.map(run => run.text).join('');

// 1. 保留原有核心表格/列表/转义断言
const answer = [
  '**人工被动免疫**的核心是：把**现成的抗体或免疫效应物质**直接输入机体。',
  '',
  '| | 人工主动免疫 | 人工被动免疫 |',
  '|---|---|---|',
  '| 输入物 | 抗原（疫苗、类毒素） | 抗体（抗毒素、丙种球蛋白） |',
  '| 机体反应 | 主动产生抗体 | 不产生，直接获得保护 |',
  '| 出现时间 | 慢（1~4周） | 快（立即） |',
  '| 维持时间 | 长（数月至数年） | 短（2~3周） |',
  '| 用途 | 预防 | 紧急预防/治疗 |',
  '',
  '所以类毒素是**抗原**。'
].join('\r\n');
const blocks = parseAiAnswerMarkdown(answer);
assert.equal(blocks.length, 3);
assert.deepEqual(blocks[0].runs.filter(run => run.bold).map(run => run.text),
  ['人工被动免疫', '现成的抗体或免疫效应物质']);
const table = blocks[1].rows.map(row => row.cells.map(cell => runText(cell.runs)));
assert.equal(table.length, 6);
assert.deepEqual(table[0], ['', '人工主动免疫', '人工被动免疫']);
assert.deepEqual(table[1], ['输入物', '抗原（疫苗、类毒素）', '抗体（抗毒素、丙种球蛋白）']);
assert.deepEqual(table[5], ['用途', '预防', '紧急预防/治疗']);
assert.equal(blocks[2].runs[1].text, '抗原');
assert.equal(blocks[2].runs[1].bold, true);

const [heading, bullet, ordered, plain] = parseAiAnswerMarkdown(
  '## 小结\n- **要点**\n2. __第二项__\n\n普通文字 | 保留\n未闭合 **加粗');
assert.equal(heading.heading, true);
assert.equal(heading.headingLevel, 2);
assert.equal(bullet.marker, '•');
assert.equal(bullet.runs[0].bold, true);
assert.equal(ordered.marker, '2.');
assert.equal(ordered.runs[0].text, '第二项');
assert.deepEqual(plain.runs, [{
  id: 0, text: '普通文字 | 保留\n未闭合 **加粗', bold: false, italic: false, strike: false, code: false
}]);

const [escapedTable, after] = parseAiAnswerMarkdown('| 左 | 右 |\n|---|---|\n| A\\|B | **C** |\n结论');
assert.equal(escapedTable.rows[1].cells[0].runs[0].text, 'A|B');
assert.equal(escapedTable.rows[1].cells[1].runs[0].bold, true);
assert.equal(after.runs[0].text, '结论');
assert.equal(parseAiAnswerMarkdown('\\*\\*原样\\*\\*')[0].runs[0].text, '**原样**');
assert.equal(parseAiAnswerMarkdown('~~~text\n**原样**\n~~~')[0].runs[0].bold, false);

// 2. 真实截图场景：分隔线 --- 与所有 LaTeX 公式（不允许残留 $ 或 \rho/\nu/\chi/\alpha）
const shot1 = [
  '**不能盲目直接选！** 虽然本题选 **t检验**，但刷题时只靠“皮尔逊（Pearson）”三个字秒选容易踩坑，建议先看清两个关键点：',
  '',
  '1. **看清是哪种“皮尔逊”**',
  '- **Pearson积矩相关系数（$r$）**：问它的显著性假设检验（检验总体相关系数 $\\rho=0$ 是否成立），用 **t检验（自由度 $\\nu=n-2$）** 或 **查 $r$ 界值表**。',
  '- **Pearson卡方检验**：统计学里还有著名的“皮尔逊 $\\chi^2$ 检验”（用于计数/分类资料），这就和 t检验毫无关系了。',
  '',
  '2. **看清检验的具体目的**',
  '- **单样本 $r$ 与 0 比较**（如本题）：用 **t检验**。',
  '- **两个相关系数比较**（或检验 $r$ 是否等于某个非零值）：通常需要先做 Fisher Z 变换，改用 **u检验（Z检验）**，而不是直接用 t检验。',
  '',
  '---'
].join('\n');
const shot1Blocks = parseAiAnswerMarkdown(shot1);
assert.equal(shot1Blocks[shot1Blocks.length - 1].kind, 'divider');
const shot1FullText = shot1Blocks.map(b => runText(b.runs)).join('\n');
assert.ok(!shot1FullText.includes('$'), '不允许残留未渲染的 $ 定界符');
assert.ok(!shot1FullText.includes('\\rho') && !shot1FullText.includes('\\nu') && !shot1FullText.includes('\\chi'));
assert.ok(shot1FullText.includes('ρ=0'));
assert.ok(shot1FullText.includes('ν=n-2'));
assert.ok(shot1FullText.includes('χ²'));

const shot2 = [
  '你问的 A 应该是指题干里的 **$\\alpha$（阿尔法）**。在统计学里，$P$ 和 $\\alpha$ 是用来判断“这个结果是不是纯属巧合”的一对搭档：',
  '- **$\\alpha$（检验水准，好比“怀疑底线”）**：$\\alpha=0.05$ 意味着最多只允许 5% 的误判可能。',
  '- **$P$（P值）**：假设身高和体重没有关系，算出 $r=0.39$ 的概率。本题 $P<0.01$。',
  '**刷题判断口诀：拿 $P$ 和 $\\alpha$ 比大小**',
  '1. **$P < \\alpha$（如本题 $0.01 < 0.05$）**：真实存在。',
  '2. **$P > \\alpha$**：不敢下结论。'
].join('\n');
const shot2FullText = parseAiAnswerMarkdown(shot2).map(b => runText(b.runs)).join('\n');
assert.ok(!shot2FullText.includes('$') && !shot2FullText.includes('\\alpha'));
assert.ok(shot2FullText.includes('α（阿尔法）') && shot2FullText.includes('P < α（如本题 0.01 < 0.05）'));

// 3. 扩展 Markdown 语法与公式交互防护
const richMd = [
  '***重点粗斜*** 与 *斜体* 与 ~~废弃~~ 与 `const user_name = "$alpha"` 保留。',
  '**$P^* < 0.05$** 不能被星号打断。',
  '',
  '> 引用：公式 $\\bar{x} \\pm s$ 正常渲染',
  '> - 引用内列表项',
  '',
  '- 一级列表',
  '  - 二级列表',
  '',
  '```python',
  'print("$x_1 + \\alpha$")',
  '```',
  '',
  '$$',
  '\\chi^2 = \\sum \\frac{(O - E)^2}{E}',
  '$$',
  '',
  '| 指标 | 公式 | 结论 |',
  '| --- | --- | --- |',
  '| 条件概率 | $P(A|B)$<br>第二行 | **显著** |'
].join('\n');
const richBlocks = parseAiAnswerMarkdown(richMd);
assert.equal(richBlocks[0].runs[0].bold, true);
assert.equal(richBlocks[0].runs[0].italic, true);
assert.ok(richBlocks[0].runs.some(r => r.strike && r.text === '废弃'));
assert.ok(richBlocks[0].runs.some(r => r.code && r.text === 'const user_name = "$alpha"'));
assert.ok(richBlocks[0].runs.some(r => r.bold && r.text === 'P^(*) < 0.05'));

const quoteBlock = richBlocks.find(b => b.kind === 'blockquote');
assert.ok(quoteBlock);
assert.ok(runText(quoteBlock.runs).includes('x̄ ± s'));
assert.ok(runText(quoteBlock.runs).includes('• 引用内列表项'));

const nestedList = richBlocks.filter(b => b.kind === 'list');
assert.equal(nestedList[0].indent, 0);
assert.equal(nestedList[1].indent, 1);
assert.equal(nestedList[1].marker, '◦');

const codeBlock = richBlocks.find(b => b.kind === 'code');
assert.equal(codeBlock.codeLang, 'python');
assert.equal(codeBlock.runs[0].text, 'print("$x_1 + \\alpha$")');

const mathBlock = richBlocks.find(b => b.kind === 'math');
assert.ok(mathBlock);
assert.equal(mathBlock.runs[0].text, 'χ² = ∑ (O - E)²/E');

const tableBlock = richBlocks.find(b => b.kind === 'table');
assert.equal(tableBlock.rows[1].cells.length, 3);
assert.equal(runText(tableBlock.rows[1].cells[1].runs), 'P(A|B)\n第二行');

// 4. 链接、单行 ```code```、货币与裸 snake_case 防护
const [miscBlock] = parseAiAnswerMarkdown('参考 [说明](https://example.com/a_(1)) ，花费 $50 到 $100，代码 `a_b` 和 ```inline``` 及 user_id。');
const miscText = runText(miscBlock.runs);
assert.ok(miscText.includes('说明') && !miscText.includes('https://example.com'));
assert.ok(miscText.includes('$50 到 $100'));
assert.ok(miscText.includes('user_id'));

// 5. parseAiAnalysisMarkdown 保留超 100 字智能分段并支持公式与加粗
const longPlain = '前'.repeat(55) + '**$\\alpha=0.05$**。' + '后'.repeat(55) + '$P<0.01$。';
const splitBlocks = parseAiAnalysisMarkdown(longPlain);
assert.equal(splitBlocks.length, 2);
assert.ok(runText(splitBlocks[0].runs).includes('α=0.05'));
assert.ok(splitBlocks[0].runs.some(r => r.bold));
assert.ok(runText(splitBlocks[1].runs).includes('P<0.01'));

// 6. 同位置内容变化后 block.key 必须变化（保证 ArkUI 原地刷新）
const a1 = parseAiAnswerMarkdown('结论：$\\alpha=0.05$');
const a2 = parseAiAnswerMarkdown('结论：$\\alpha=0.01$');
assert.notEqual(a1[0].key, a2[0].key);

console.log('AI Markdown answer regression passed');
