// 运行：node --import ./test/harmony-parser-regression/ts-node.mjs test/harmony-parser-regression/grouped-questions.mjs
import assert from 'node:assert/strict';

import { parseStandardText } from '../../apps/harmony/entry/src/main/ets/importer/parser/QuizImportParser.ts';
import { extractTextFromWordXml } from '../../apps/harmony/entry/src/main/ets/importer/parser/XmlDecoders.ts';

const keys = ['A', 'B', 'C', 'D', 'E'];
const lengths = ['1 米', '2 米', '3 米', '4 米', '5 米'];
const tapeLengths = ['2 米', '3 米', '4 米', '5 米'];
const colors = ['红色', '橙色', '黄色', '绿色', '蓝色'];
const shapes = ['正方形', '长方形', '三角形', '圆形', '菱形'];
const materials = ['木材', '玻璃', '石材', '纸张', '塑料'];
const optionLines = (options) => options.map((text, index) => `${keys[index]}. ${text}`).join('\n');

const paragraphs = `
分卷一：图形练习
A3 型题（第 69–72 题，共 4 题）
共用题干（69~70 题）：桌上放着一块蓝色木板。
69. 木板的长是多少？
${optionLines(lengths)}
70. 木板的宽是多少？
${optionLines(lengths)}
71. 木板的颜色是（ ）
${optionLines(colors)}
共同题干（72－72）：墙上挂着一块红色纸板。
72. 纸板是什么形状？
${optionLines(shapes)}
B1 型题（第 82–87 题，共 6 题）
（ 82-82 题）
${optionLines(colors)}
82. 红苹果的颜色是（ ）
共用备选答案
${optionLines(shapes)}
83. 车轮的外形是（ ）
问题（84-84）
${optionLines(materials)}
84. 窗户的透明部分通常用什么制作？
85. 课本的书页通常用什么制作？
86. 对于铅笔来说，外壳通常用什么制作？
87. 砖石墙用什么制作？
分卷二：测量练习
A3 型题（第 85–85 题，共 1 题）
共同题干（85～85）：教室角落放着一把卷尺。
85. 这把卷尺有多长？
${optionLines(tapeLengths)}
`.trim().split('\n');

const xml = `<w:document><w:body>${paragraphs.map(
  (line) => `<w:p><w:r><w:t>${line}</w:t></w:r></w:p>`
).join('')}</w:body></w:document>`;
const { questions, warnings, diagnostics } = parseStandardText(extractTextFromWordXml(xml));

const expected = [
  ['69', '桌上放着一块蓝色木板。', '木板的长是多少？', lengths],
  ['70', '桌上放着一块蓝色木板。', '木板的宽是多少？', lengths],
  ['71', '桌上放着一块蓝色木板。', '木板的颜色是（ ）', colors],
  ['72', '墙上挂着一块红色纸板。', '纸板是什么形状？', shapes],
  ['82', '', '红苹果的颜色是（ ）', colors],
  ['83', '', '车轮的外形是（ ）', shapes],
  ['84', '', '窗户的透明部分通常用什么制作？', materials],
  ['85', '', '课本的书页通常用什么制作？', materials],
  ['86', '', '对于铅笔来说，外壳通常用什么制作？', materials],
  ['87', '', '砖石墙用什么制作？', materials],
  ['85', '教室角落放着一把卷尺。', '这把卷尺有多长？', tapeLengths],
];
const normalize = (text) => text.normalize('NFKC').replace(/\s/g, '');

assert.deepEqual(questions.map((question) => question.number), expected.map(([number]) => number));
assert.equal(new Set(questions.map((question) => question.id)).size, questions.length);
assert.equal(diagnostics.answeredCount, 0);
assert.deepEqual(warnings.filter((warning) => warning.level === 'ERROR'), []);
assert.equal(warnings.filter((warning) => warning.message === '单选题未识别到答案').length, expected.length);
for (const [index, question] of questions.entries()) {
  const [number, material, stem, options] = expected[index];
  assert.equal(question.type, 'SINGLE', `第 ${number} 题的题型`);
  assert.equal(normalize(question.question), normalize(material + stem), `第 ${number} 题的题干`);
  assert.deepEqual(question.options.map(({ key, text }) => [key, text]),
    options.map((text, optionIndex) => [keys[optionIndex], text]), `第 ${number} 题的选项`);
  assert.deepEqual(question.answer, [], `第 ${number} 题的答案`);
  assert.equal(question.analysis, '', `第 ${number} 题的解析`);
}

const withAnswerSection = parseStandardText(`
B1 型题（第 1–2 题，共 2 题）
共用备选答案
${optionLines(shapes)}
1. 车轮的外形是（ ）
2. 有四条等长边和四个直角的图形是（ ）
参考答案
1.D 2.A
`);
assert.deepEqual(withAnswerSection.questions.map((question) =>
  [question.number, question.type, question.answer]), [
  ['1', 'SINGLE', ['D']],
  ['2', 'SINGLE', ['A']],
]);

console.log('GROUPED_QUESTIONS_PASS');
