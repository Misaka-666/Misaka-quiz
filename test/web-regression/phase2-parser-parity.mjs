// 运行：node test/web-regression/phase2-parser-parity.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../..');
const nativeRoot = path.join(repoRoot, 'test/native-parser-regression');

// 顺序加载 Web 运行时模块（无打包器 IIFE 模式）
require(path.join(repoRoot, 'apps/web/js/harmony-core.js'));
require(path.join(repoRoot, 'apps/web/js/web-storage.js'));
require(path.join(repoRoot, 'apps/web/js/web-state-adapter.js'));
const WebImporter = require(path.join(repoRoot, 'apps/web/js/web-importer-p2.js'));
const Storage = globalThis.MisakaWebStorage;

function readText(relPath) {
  return fs.readFileSync(path.join(repoRoot, relPath), 'utf8');
}

function resolveUnderNative(relPath) {
  const full = path.resolve(nativeRoot, relPath);
  if (!full.startsWith(nativeRoot)) throw new Error(`非法路径：${relPath}`);
  return full;
}

function canonicalJson(v) {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(',')}]`;
  if (v && typeof v === 'object') {
    const keys = Object.keys(v).sort();
    return `{${keys.map(k => `${JSON.stringify(k)}:${canonicalJson(v[k])}`).join(',')}}`;
  }
  return JSON.stringify(v);
}

// =========================================================================
// 1. 39 个基准解析样本全量对齐验证
// =========================================================================
{
  const manifest = JSON.parse(fs.readFileSync(path.join(nativeRoot, 'manifest.json'), 'utf8'));
  assert.equal(manifest.cases.length, 39, 'native-parser-regression 应有 39 个基准用例');

  for (const tc of manifest.cases) {
    const expectedDoc = JSON.parse(fs.readFileSync(resolveUnderNative(tc.expected), 'utf8'));
    const expected = expectedDoc.expected ?? expectedDoc;
    const res = tc.mode === 'dual'
      ? WebImporter.parseDualText(
          fs.readFileSync(resolveUnderNative(tc.questionSample), 'utf8'),
          fs.readFileSync(resolveUnderNative(tc.answerSample), 'utf8'),
          'auto'
        )
      : WebImporter.parseSingleText(
          fs.readFileSync(resolveUnderNative(tc.sample), 'utf8'),
          'auto'
        );

    const qs = res.questions;
    const warnings = res.warnings;
    const answeredCount = qs.filter(q => (q.answer || []).length > 0).length;

    assert.equal(qs.length, expected.questionCount, `[${tc.id}] 题目数量`);
    assert.equal(answeredCount, expected.answeredCount, `[${tc.id}] 已识别答案数量`);

    if ('typeCounts' in expected) {
      const actualTypeCounts = {};
      for (const q of qs) {
        const up = String(q.type || '').toUpperCase();
        actualTypeCounts[up] = (actualTypeCounts[up] || 0) + 1;
      }
      assert.equal(canonicalJson(actualTypeCounts), canonicalJson(expected.typeCounts), `[${tc.id}] 题型分布`);
    }
    if ('warningsMax' in expected) {
      assert.ok(warnings.length <= expected.warningsMax, `[${tc.id}] 警告数 ${warnings.length} > ${expected.warningsMax}`);
    }
    if ('strategyNameContains' in expected) {
      assert.ok(res.report.includes(expected.strategyNameContains), `[${tc.id}] 策略名缺少 ${expected.strategyNameContains}`);
    }
    if ('candidateCountMin' in expected) {
      assert.ok(res.diagnostics.candidateCount >= expected.candidateCountMin, `[${tc.id}] candidateCount`);
    }
    if ('errorCountMax' in expected) {
      const errCount = warnings.filter(w => w.level === 'ERROR').length;
      assert.ok(errCount <= expected.errorCountMax, `[${tc.id}] errorCount`);
    }

    const warningText = warnings.map(w => w.message).join('\n');
    for (const s of expected.warningContains || []) {
      assert.ok(warningText.includes(s), `[${tc.id}] 警告缺少: ${s}`);
    }
    for (const s of expected.warningNotContains || []) {
      assert.ok(!warningText.includes(s), `[${tc.id}] 警告不应包含: ${s}`);
    }
    for (const s of expected.mustNotCreateQuestionFrom || []) {
      assert.ok(!qs.some(q => q.question.includes(s)), `[${tc.id}] 不应把 "${s}" 解析成题干`);
    }
    for (const s of expected.stemMustNotContain || []) {
      assert.ok(!qs.some(q => q.question.includes(s)), `[${tc.id}] 题干不应包含 "${s}"`);
    }
    for (const s of expected.optionMustNotContain || []) {
      assert.ok(!qs.some(q => (q.options || []).some(o => o.text.includes(s))), `[${tc.id}] 选项不应包含 "${s}"`);
    }
    for (const s of expected.analysisMustNotContain || []) {
      assert.ok(!qs.some(q => (q.analysis || '').includes(s)), `[${tc.id}] 解析不应包含 "${s}"`);
    }

    for (const eq of expected.questions || []) {
      const actualQ = qs.find(q => String(q.number) === String(eq.number));
      assert.ok(actualQ, `[${tc.id}] 缺少第 ${eq.number} 题`);
      if ('type' in eq) assert.equal(actualQ.type, eq.type.toLowerCase(), `[${tc.id}] #${eq.number} type`);
      if ('optionCount' in eq) assert.equal(actualQ.options.length, eq.optionCount, `[${tc.id}] #${eq.number} optionCount`);
      if ('mustNotType' in eq) assert.notEqual(actualQ.type, eq.mustNotType.toLowerCase(), `[${tc.id}] #${eq.number} mustNotType`);
      if ('answer' in eq) assert.deepEqual(actualQ.answer, eq.answer, `[${tc.id}] #${eq.number} answer`);
      if ('blankAnswers' in eq) assert.deepEqual(actualQ.blankAnswers || [], eq.blankAnswers, `[${tc.id}] #${eq.number} blankAnswers`);
      if ('stemContains' in eq) assert.ok(actualQ.question.includes(eq.stemContains), `[${tc.id}] #${eq.number} stemContains`);
      for (const s of eq.stemNotContains || []) {
        assert.ok(!actualQ.question.includes(s), `[${tc.id}] #${eq.number} stemNotContains ${s}`);
      }
      if ('analysisContains' in eq) assert.ok(actualQ.analysis.includes(eq.analysisContains), `[${tc.id}] #${eq.number} analysisContains`);
      if ('answerTextContains' in eq) {
        assert.ok(actualQ.answer.join('\n').includes(eq.answerTextContains), `[${tc.id}] #${eq.number} answerTextContains`);
      }
      for (const f of eq.mustNotAnswer || []) {
        assert.ok(!actualQ.answer.includes(f), `[${tc.id}] #${eq.number} mustNotAnswer ${f}`);
      }
      for (const [k, v] of Object.entries(eq.options || {})) {
        const opt = actualQ.options.find(o => o.key === k);
        assert.equal(opt ? opt.text : undefined, v, `[${tc.id}] #${eq.number} option ${k}`);
      }
    }
  }
  console.log('[PASS] 39 个基准回归样本通过 Web 桥接层 100% 匹配');
}

// =========================================================================
// 2. A3/B1 分卷跨卷同号题组 & B1 独立 Option[] 引用隔离 + 双文件合并
// =========================================================================
{
  const keys = ['A', 'B', 'C', 'D', 'E'];
  const lengths = ['1 米', '2 米', '3 米', '4 米', '5 米'];
  const tapeLengths = ['2 米', '3 米', '4 米', '5 米'];
  const colors = ['红色', '橙色', '黄色', '绿色', '蓝色'];
  const shapes = ['正方形', '长方形', '三角形', '圆形', '菱形'];
  const materials = ['木材', '玻璃', '石材', '纸张', '塑料'];
  const optLines = (arr) => arr.map((t, idx) => `${keys[idx]}. ${t}`).join('\n');

  const lines = `
分卷一：图形练习
A3 型题（第 69–72 题，共 4 题）
共用题干（69~70 题）：桌上放着一块蓝色木板。
69. 木板的长是多少？
${optLines(lengths)}
70. 木板的宽是多少？
${optLines(lengths)}
71. 木板的颜色是（ ）
${optLines(colors)}
共同题干（72－72）：墙上挂着一块红色纸板。
72. 纸板是什么形状？
${optLines(shapes)}
B1 型题（第 82–87 题，共 6 题）
（ 82-82 题）
${optLines(colors)}
82. 红苹果的颜色是（ ）
共用备选答案
${optLines(shapes)}
83. 车轮的外形是（ ）
问题（84-84）
${optLines(materials)}
84. 窗户的透明部分通常用什么制作？
85. 课本的书页通常用什么制作？
86. 对于铅笔来说，外壳通常用什么制作？
87. 砖石墙用什么制作？
分卷二：测量练习
A3 型题（第 85–85 题，共 1 题）
共同题干（85～85）：教室角落放着一把卷尺。
85. 这把卷尺有多长？
${optLines(tapeLengths)}
`.trim().split('\n');

  const docXml = `<w:document><w:body>${lines.map(l => `<w:p><w:r><w:t>${l}</w:t></w:r></w:p>`).join('')}</w:body></w:document>`;
  const fakeDocxBytes = Storage.buildZipBytes([
    { name: 'word/document.xml', bytes: docXml }
  ]);
  const decodedDocx = await WebImporter.decodeDocxArrayBuffer(fakeDocxBytes);
  const parsed = WebImporter.parseSingleText(decodedDocx.text, 'auto');

  assert.equal(parsed.questions.length, 11);
  assert.deepEqual(
    parsed.questions.map(q => q.number),
    ['69', '70', '71', '72', '82', '83', '84', '85', '86', '87', '85'],
    '跨卷同号（85 与 85）应完整保留原字符串题号'
  );
  assert.ok(parsed.questions.every(q => q.type === 'single'), '11 题均应为 single');
  assert.equal(new Set(parsed.questions.map(q => q.id)).size, 11, '所有小题 id 必须唯一');
  assert.ok(parsed.questions[0].question.includes('桌上放着一块蓝色木板'), 'A3 #69 应拼接共用题干');
  assert.ok(parsed.questions[10].question.includes('教室角落放着一把卷尺'), '分卷二 A3 #85 应拼接各自共用题干');

  // B1 选项数组独立克隆检查（第 84 题 index=6，第 85 题 index=7，第 86 题 index=8）
  assert.notStrictEqual(parsed.questions[6].options, parsed.questions[7].options);
  assert.notStrictEqual(parsed.questions[6].options[0], parsed.questions[7].options[0]);
  parsed.questions[6].options[0].analysis = '测试第84题选项A独立修改';
  assert.equal(parsed.questions[7].options[0].analysis, '', '修改第84题选项 A 解析不得污染第85题');
  assert.equal(parsed.questions[8].options[0].analysis, '', '修改第84题选项 A 解析不得污染第86题');

  // 双文件 A3/B1 合并验证
  const dualA3B1 = WebImporter.parseDualText(
    `B1 型题（第 1–2 题，共 2 题）\n共用备选答案\n${optLines(shapes)}\n1. 车轮的外形是（ ）\n2. 有四条等长边和四个直角的图形是（ ）`,
    `1. D\n2. A`,
    'auto'
  );
  assert.equal(dualA3B1.questions.length, 2);
  assert.deepEqual(dualA3B1.questions.map(q => [q.number, q.type, q.answer]), [
    ['1', 'single', ['D']],
    ['2', 'single', ['A']]
  ]);

  console.log('[PASS] A3/B1 分卷跨卷同号 + options 引用隔离 + 双文件展开合并');
}

// =========================================================================
// 3. 标准题库格式示例.docx 真文件解码 + 10 题示例文本对齐
// =========================================================================
{
  const docxPath = path.join(repoRoot, 'docs/标准题库格式示例/标准题库格式示例.docx');
  const docxBuf = fs.readFileSync(docxPath);
  const decoded = await WebImporter.decodeDocxArrayBuffer(docxBuf);
  const fromDocx = WebImporter.parseSingleText(decoded.text, 'auto');
  const fromSampleText = WebImporter.parseSingleText(WebImporter.getStandard10SampleText(), 'auto');

  for (const [label, res] of [['DOCX', fromDocx], ['Sample10Text', fromSampleText]]) {
    assert.equal(res.questions.length, 10, `${label}: 应识别 10 题`);
    assert.equal(res.questions.filter(q => q.answer.length > 0).length, 10, `${label}: 应识别 10 个答案`);
    assert.equal(res.warnings.length, 0, `${label}: 应为 0 条警告，实际: ${JSON.stringify(res.warnings)}`);

    const qs = res.questions;
    assert.deepEqual(qs.map(q => q.type), [
      'single', 'multiple', 'judge', 'blank', 'blank', 'short', 'single', 'single', 'single', 'single'
    ], `${label}: 题型序列`);
    assert.deepEqual(qs.map(q => q.number), ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'], `${label}: 原题号`);
    assert.deepEqual(qs[0].answer, ['B']);
    assert.ok(qs[0].options[1].analysis.includes('三条边围成'), `${label}: Q1 B项解析`);
    assert.ok(qs[0].analysis.includes('三角形的边数'), `${label}: Q1 总解析`);
    assert.deepEqual(qs[1].answer, ['A', 'C']);
    assert.deepEqual(qs[4].blankAnswers, [['22'], ['24']], `${label}: Q5 多空答案`);
    assert.ok(qs[6].question.includes('3 张红色卡片'), `${label}: A3 Q7 共用题干`);
    assert.ok(qs[7].options[0].analysis.includes('红色有 3 张'), `${label}: A3 Q8 逐项解析`);
    assert.notEqual(qs[8].options[1].analysis, qs[9].options[1].analysis, `${label}: B1 Q9 与 Q10 同选项不同逐项解析`);
    assert.ok(qs[8].options[4].analysis.includes('三个棱长相乘'), `${label}: B1 Q9 E项解析`);
    assert.ok(qs[9].options[1].analysis.includes('教室黑板的宽度'), `${label}: B1 Q10 B项解析`);
  }

  // DOC 与示例正文核心字段逐题完全对齐
  assert.deepEqual(
    fromDocx.questions.map(q => ({
      number: q.number,
      type: q.type,
      question: q.question,
      options: q.options,
      answer: q.answer,
      blankAnswers: q.blankAnswers,
      analysis: q.analysis
    })),
    fromSampleText.questions.map(q => ({
      number: q.number,
      type: q.type,
      question: q.question,
      options: q.options,
      answer: q.answer,
      blankAnswers: q.blankAnswers,
      analysis: q.analysis
    })),
    '标准题库格式示例.docx 与 getStandard10SampleText() 解析结果应逐字段一致'
  );
  console.log('[PASS] 标准题库格式示例.docx 真文件解码 & 10题示例文本 10题/10答案/0警告 + 逐项解析');
}

// =========================================================================
// 4. XLSX 表格（含 A项解析 / B项解析 / 总解析）真字节解码与解析
// =========================================================================
{
  const sheetXml = `<worksheet><sheetData>
    <row>
      <c r="A1" t="inlineStr"><is><t>题号</t></is></c>
      <c r="B1" t="inlineStr"><is><t>题干</t></is></c>
      <c r="C1" t="inlineStr"><is><t>A项</t></is></c>
      <c r="D1" t="inlineStr"><is><t>B项</t></is></c>
      <c r="E1" t="inlineStr"><is><t>答案</t></is></c>
      <c r="F1" t="inlineStr"><is><t>A项解析</t></is></c>
      <c r="G1" t="inlineStr"><is><t>B项解析</t></is></c>
      <c r="H1" t="inlineStr"><is><t>总解析</t></is></c>
    </row>
    <row>
      <c r="A2" t="inlineStr"><is><t>101</t></is></c>
      <c r="B2" t="inlineStr"><is><t>下列哪个是偶数？</t></is></c>
      <c r="C2" t="inlineStr"><is><t>3</t></is></c>
      <c r="D2" t="inlineStr"><is><t>4</t></is></c>
      <c r="E2" t="inlineStr"><is><t>B</t></is></c>
      <c r="F2" t="inlineStr"><is><t>3 是奇数</t></is></c>
      <c r="G2" t="inlineStr"><is><t>4 能被 2 整除</t></is></c>
      <c r="H2" t="inlineStr"><is><t>看能否被 2 整除</t></is></c>
    </row>
  </sheetData></worksheet>`;
  const xlsxBuf = Storage.buildZipBytes([
    { name: 'xl/worksheets/sheet1.xml', bytes: sheetXml }
  ]);
  const decodedXlsx = await WebImporter.decodeXlsxArrayBuffer(xlsxBuf);
  const res = WebImporter.parseExcelTableText(decodedXlsx.text, '数学表格');
  assert.equal(res.questions.length, 1);
  assert.equal(res.questions[0].number, '101');
  assert.deepEqual(res.questions[0].options.map(o => o.analysis), ['3 是奇数', '4 能被 2 整除']);
  assert.equal(res.questions[0].analysis, '看能否被 2 整除');

  // 同步验证 parseTableSheets（app.js 上传 .xlsx / .csv 走此通路）
  const sheetRes = WebImporter.parseTableSheets([
    {
      sheetName: '表格测试',
      rows: [
        ['题号', '题干', 'A项', 'B项', '答案', 'A项解析', 'B项解析', '总解析'],
        ['202', '水的化学式下标写法？', 'H2O', 'CO2', 'A', '正确', '这是二氧化碳', '常识判断']
      ]
    }
  ], 'test.csv');
  assert.equal(sheetRes.questions.length, 1);
  assert.deepEqual(sheetRes.questions[0].options.map(o => o.analysis), ['正确', '这是二氧化碳']);
  console.log('[PASS] XLSX/CSV 表格逐项解析列识别');
}

// =========================================================================
// 5. CodeLikeTextGuard 代码表达式防误判校验
// =========================================================================
{
  const codeText = [
    '1. 下面代码输出什么？（ ）',
    'int a = foo(1, 2);',
    'A. 10',
    'B. 20',
    'C. 编译错误',
    '答案：A',
    '',
    '2. 下列方法签名合法的是？',
    'A. void run(int x)',
    'B. int B.calc()',
    '答案：A'
  ].join('\n');
  const parsed = WebImporter.parseSingleText(codeText, 'auto');
  assert.equal(parsed.questions.length, 2);
  assert.ok(parsed.questions[0].question.includes('foo(1, 2)'), '代码中的 () 不应被清空或当作空括号');
  assert.equal(parsed.questions[1].options.length, 2, 'B.calc() 不应在选项 B 内部再次被拆出假选项');
  console.log('[PASS] CodeLikeTextGuard 代码表达式不被误拆为选项或空括号');
}

// =========================================================================
// 6. UI 接线、版本号一致 & 只读红线校验
// =========================================================================
{
  const html = readText('apps/web/index.html');
  const appJs = readText('apps/web/app.js');

  const verMatch = appJs.match(/const APP_VERSION\s*=\s*'([^']+)'/);
  assert.ok(verMatch, 'app.js 必须定义 APP_VERSION');
  const verTag = (verMatch[1].match(/v\d+\.\d+\.\d+-web/) || [])[0];
  assert.ok(verTag, `APP_VERSION 应包含 vX.Y.Z-web 版本号，实际：${verMatch[1]}`);
  assert.ok(html.includes(`<title>Misaka Quiz - ${verTag}`), 'index.html <title> 需与 APP_VERSION 同步');
  assert.ok(html.includes(`id="home-version-label">${verTag}`), 'index.html #home-version-label 需与 APP_VERSION 同步');
  assert.ok(html.includes('id="edit-option-analyses-wrap"'), 'index.html 需包含 #edit-option-analyses-wrap');
  assert.ok(html.includes('id="edit-option-analyses-list"'), 'index.html 需包含 #edit-option-analyses-list');
  assert.ok(html.includes('<label>总解析<textarea id="edit-analysis"'), 'index.html 需将 #edit-analysis 标签明确为总解析');
  assert.ok(html.includes('./js/web-importer-p2.js'), 'index.html 需加载 web-importer-p2.js');

  assert.ok(appJs.includes('MisakaWebImporter.getStandard10SampleText'), 'loadSample 需调用 getStandard10SampleText');
  assert.ok(appJs.includes('MisakaWebImporter.parseSingleText'), 'parseImport 需委托 parseSingleText');
  assert.ok(appJs.includes('MisakaWebImporter.parseDualText'), 'parseDualImport 需委托 parseDualText');
  assert.ok(appJs.includes('data-opt-analysis-key'), 'edit modal 需渲染和读取逐项解析输入框');
  assert.ok(appJs.includes('MisakaWebImporter.bindImportDragAndDrop'), 'init 需绑定拖拽导入');
  assert.ok(appJs.includes('o.analysis=\'\''), 'stripImportAnalysis 需同步清空逐项解析');

  console.log('[PASS] UI 钩子与版本一致性校验');
}

console.log('phase2-parser-parity ALL PASS');
