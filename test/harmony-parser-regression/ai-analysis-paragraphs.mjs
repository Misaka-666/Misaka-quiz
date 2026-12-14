import assert from 'node:assert/strict';
import { aiAnalysisParagraphs as split } from '../../apps/harmony/entry/src/main/ets/ai/AiAnalysisParagraphs.ts';

const sample = [
  '本题考察影响膳食钙吸收的因素，题干询问“不是抑制因素”的选项。',
  '植物性食物中的植酸盐、草酸盐，以及过量的膳食纤维和脂肪酸都会与钙形成难以吸收的复合物或沉淀，从而抑制钙吸收；而乳糖（以及维生素D、部分氨基酸等）能够促进钙的溶解与吸收。',
  '你本次错选了“膳食纤维”，可能是忽略了其过量时会结合钙离子并减少钙在肠道停留时间的作用，作答时需注意区分“促进”与“抑制”两类常见营养素，本题应选C（乳糖）。'
];
assert.deepEqual(split(sample.join('')), sample);
assert.deepEqual(split(' \r\n  '), []);
assert.deepEqual(split('短句。一行。'), ['短句。一行。']);
assert.deepEqual(split('第一段\r\n第二段\n\n第二段'), ['第一段', '第二段', '第二段']);
const sentence = '甲'.repeat(49) + '。';
assert.deepEqual(split(sentence.repeat(2)), [sentence.repeat(2)]);
assert.deepEqual(split(sentence.repeat(3)), [sentence, sentence, sentence]);
assert.deepEqual(split('甲'.repeat(120)), ['甲'.repeat(120)]);
for (const part of ['3.14、0.02', '（含(嵌套。)和标点！）', '“引用。仍在引号内”',
  '$x=0.5。y=2$', '$$x=1！$$', '\\(a。b\\)', '\\[a。b\\]']) {
  const first = '前'.repeat(56) + part + '结束。';
  assert.deepEqual(split(first + sentence), [first, sentence]);
}
const first = '首行（';
const second = '甲'.repeat(56) + '。结束）后。';
assert.deepEqual(split(first + '\n' + second + sentence), [first, second, sentence]);
console.log('AI 总解析分段通过');
