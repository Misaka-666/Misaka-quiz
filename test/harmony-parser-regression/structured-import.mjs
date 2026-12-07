// node --import ./test/harmony-parser-regression/ts-node.mjs test/harmony-parser-regression/structured-import.mjs
import assert from 'node:assert/strict';
import { parseStandardText } from '../../apps/harmony/entry/src/main/ets/importer/parser/QuizImportParser.ts';
import { extractSpreadsheetRows, extractTextFromWordXml } from '../../apps/harmony/entry/src/main/ets/importer/parser/XmlDecoders.ts';
import { attachImages, ExtractedImportImage } from '../../apps/harmony/entry/src/main/ets/importer/assets/QuestionImageBinder.ts';
import { QuestionImage } from '../../apps/harmony/entry/src/main/ets/domain/Models.ts';

const template = `
一、单选题
1. 一个三角形有几条边？
A. 2 条
B. 3 条
C. 4 条
D. 5 条
答案：B
B项解析：三角形由三条边围成。
从一个顶点出发可以依次经过三条边。
a项解析：两条边围不出一个三角形。
C项解析：
E项解析：错误标号测试。
总解析：正确答案可根据三角形的定义得到。

A3 型题（第 2–2 题，共 1 题）
共用题干（2–2 题）：盒里有 2 张红卡片和 1 张蓝卡片。
2. 盒里一共有几张卡片？
A. 2 张
B. 3 张
答案：B
A项解析：两张只是红卡片的数量。
B项解析：红卡片加蓝卡片一共三张。
总解析：把两种卡片的数量相加。

B1 型题（第 3–4 题，共 2 题）
问题（3–4 题）
A. 米
B. 厘米
3. 门的高度约为 2（ ）。
答案：A
A项解析：门高约两米。
B项解析：两厘米明显偏小。
总解析：门高通常用米计量。
4. 这张橡皮的宽度约为 2（ ）。
答案：B
A项解析：两米明显偏大。
B项解析：两厘米和橡皮宽度接近。
总解析：橡皮宽度通常用厘米计量。

二、简答题
5. 怎样用直尺测量线段？
参考答案：从零刻度开始总能直接读出长度。
总解析：读取两端的刻度差。
`.trim();

const xml = `<w:document><w:body>${template.split('\n')
  .map((line) => `<w:p><w:r><w:t>${line}</w:t></w:r></w:p>`).join('')}</w:body></w:document>`;
const withoutIds = ({ questions }) => questions.map(({ id, ...rest }) => rest);
const parsed = parseStandardText(template);
assert.equal(parsed.questions.length, 5);
assert.equal(parsed.diagnostics.answeredCount, 5);
assert.deepEqual(withoutIds(parsed), withoutIds(parseStandardText(extractTextFromWordXml(xml))));
assert.deepEqual(parsed.questions[0].answer, ['B']);
assert.deepEqual(parsed.questions[0].options.map(({ key, text, analysis }) => [key, text, analysis]), [
  ['A', '2 条', '两条边围不出一个三角形。'],
  ['B', '3 条', '三角形由三条边围成。\n从一个顶点出发可以依次经过三条边。'],
  ['C', '4 条', ''],
  ['D', '5 条', '']
]);
assert.equal(parsed.questions[0].analysis, '正确答案可根据三角形的定义得到。');
assert.equal(parsed.warnings.length, 1);
assert.match(parsed.warnings[0].message, /无法匹配E项解析/);
assert.ok(parsed.questions[1].question.includes('盒里有 2 张红卡片和 1 张蓝卡片'));
assert.equal(parsed.questions[1].options[1].analysis, '红卡片加蓝卡片一共三张。');
assert.deepEqual(parsed.questions.slice(2, 4).map(({ options }) => options[0].analysis), [
  '门高约两米。', '两米明显偏大。'
]);
assert.equal(parsed.questions[4].analysis, '读取两端的刻度差。');

const table = [
  ['A项解析', '题号', '题干', 'A项', 'B项', '答案', 'B项解析', '总解析'],
  ['除以 2 余 1', '1', '哪个数是偶数？', '3', '4', 'B', '可以被 2 整除', '看能否被 2 整除'],
  ['', '2', '哪个数是正数？', '-3', '4', 'B', '4 大于 0', '和 0 比较'],
];
const sheetXml = `<worksheet><sheetData>${table.map((row, rowIndex) => `<row>${row.map((cell, index) =>
  cell ? `<c r="${'ABCDEFGH'[index]}${rowIndex + 1}" t="inlineStr"><is><t>${cell}</t></is></c>` : ''
).join('')}</row>`).join('')}</sheetData></worksheet>`;
const excel = parseStandardText(extractSpreadsheetRows(sheetXml, []));
assert.equal(excel.questions.length, 2);
assert.deepEqual(excel.questions[0].options.map(({ analysis }) => analysis), ['除以 2 余 1', '可以被 2 整除']);
assert.equal(excel.questions[0].analysis, '看能否被 2 整除');
assert.deepEqual(excel.questions[1].options.map(({ text, analysis }) => [text, analysis]), [['-3', ''], ['4', '4 大于 0']]);
assert.deepEqual(excel.questions[1].answer, ['B']);
assert.equal(excel.questions[1].analysis, '和 0 比较');

const json = parseStandardText(JSON.stringify({ name: '含逐项解析的题库', questions: [{
  type: 'single',
  question: '哪个数是偶数？',
  answer: ['B'],
  options: [{ key: 'B', text: '4', analysis: '能被 2 整除。' }, { key: 'A', text: '3' }],
  analysis: '比较余数，结果为 0 时是偶数。'
}] }));
assert.equal(json.bankName, '含逐项解析的题库');
assert.ok(json.questions[0].id);
assert.equal(json.questions[0].options[0].analysis, '能被 2 整除。');
assert.equal(json.questions[0].options[1].analysis, '');
assert.equal(json.questions[0].analysis, '比较余数，结果为 0 时是偶数。');

const imageMarker = '[[MISAKA_IMAGE:img_0001]]';
const image = new QuestionImage('img_0001', 'test.png');
const withImage = parseStandardText(template.replace('两条边围不出一个三角形。', `两条边围不出一个三角形。${imageMarker}`));
const attached = attachImages(withImage, [new ExtractedImportImage(imageMarker, image)]).questions[0];
assert.deepEqual(attached.images, [image]);
assert.equal(attached.options[0].analysis, '两条边围不出一个三角形。');
assert.equal(attached.options[1].analysis, parsed.questions[0].options[1].analysis);

console.log('STRUCTURED_IMPORT_PASS');
