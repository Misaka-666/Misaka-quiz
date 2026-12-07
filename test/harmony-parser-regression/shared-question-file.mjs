import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sharedQuestionFileName } from '../../apps/harmony/entry/src/main/ets/importer/SharedQuestionFile.ts';

const manifest = readFileSync(new URL('../../apps/harmony/entry/src/main/module.json5', import.meta.url), 'utf8');
assert.match(manifest, /ohos\.want\.action\.sendData/);
const types = [...manifest.matchAll(/"scheme": "file", "utd": "([^"]+)", "maxFileSupported": 1/g)]
  .map((match) => match[1]);
assert.deepEqual(types.map((type) => sharedQuestionFileName('opaque-id', '', type)),
  ['题目文件.docx', '题目文件.xlsx', '题目文件.txt']);
assert.equal(sharedQuestionFileName('题目.DOCX', '', ''), '题目.DOCX');
assert.equal(sharedQuestionFileName('opaque-id', '题目.XLSX', ''), '题目.XLSX');
assert.equal(sharedQuestionFileName('备份.zip', '题目.txt', types[2]), '');
assert.equal(sharedQuestionFileName('题目.doc', '', types[0]), '');
assert.equal(sharedQuestionFileName('opaque-id', '', 'general.object'), '');
assert.equal(sharedQuestionFileName('opaque-id', '', 'constructor'), '');
console.log('系统分享题目文件：注册类型、文件名和格式检查通过');
