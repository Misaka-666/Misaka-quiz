import assert from 'node:assert/strict';
import { parseAiAnswerMarkdown } from '../../apps/harmony/entry/src/main/ets/ai/AiAnswerMarkdown.ts';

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
const table = blocks[1].rows.map(row => row.cells.map(cell => cell.runs.map(run => run.text).join('')));
assert.equal(table.length, 6);
assert.deepEqual(table[0], ['', '人工主动免疫', '人工被动免疫']);
assert.deepEqual(table[1], ['输入物', '抗原（疫苗、类毒素）', '抗体（抗毒素、丙种球蛋白）']);
assert.deepEqual(table[5], ['用途', '预防', '紧急预防/治疗']);
assert.equal(blocks[2].runs[1].text, '抗原');
assert.equal(blocks[2].runs[1].bold, true);

const [heading, bullet, ordered, plain] = parseAiAnswerMarkdown(
  '## 小结\n- **要点**\n2. __第二项__\n\n普通文字 | 保留\n未闭合 **加粗');
assert.equal(heading.heading, true);
assert.equal(bullet.marker, '•');
assert.equal(bullet.runs[0].bold, true);
assert.equal(ordered.marker, '2.');
assert.equal(ordered.runs[0].text, '第二项');
assert.deepEqual(plain.runs, [{ id: 0, text: '普通文字 | 保留\n未闭合 **加粗', bold: false }]);

const [escapedTable, after] = parseAiAnswerMarkdown('| 左 | 右 |\n|---|---|\n| A\\|B | **C** |\n结论');
assert.equal(escapedTable.rows[1].cells[0].runs[0].text, 'A|B');
assert.equal(escapedTable.rows[1].cells[1].runs[0].bold, true);
assert.equal(after.runs[0].text, '结论');
assert.equal(parseAiAnswerMarkdown('\\*\\*原样\\*\\*')[0].runs[0].text, '**原样**');
assert.equal(parseAiAnswerMarkdown('~~~text\n**原样**\n~~~')[0].runs[0].bold, false);
console.log('AI Markdown answer regression passed');
