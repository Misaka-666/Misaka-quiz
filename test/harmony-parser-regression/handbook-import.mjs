import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  Option, Question, QuestionType, QuizBank, WrongStatus, parseStudyRecord, studyRecordToJson
} from '../../apps/harmony/entry/src/main/ets/domain/Models.ts';
import { handbookFingerprint } from '../../apps/harmony/entry/src/main/ets/importer/HandbookIndex.ts';
import {
  HANDBOOK_TITLE, parseHandbookArchive, previewHandbookImport, mergeHandbookAttempts
} from '../../apps/harmony/entry/src/main/ets/importer/HandbookImport.ts';
import { applyManualMastered, applyWrongAnswer } from '../../apps/harmony/entry/src/main/ets/state/WrongBookOps.ts';

const index = JSON.parse(readFileSync(new URL(
  '../../apps/harmony/entry/src/main/resources/rawfile/preventive-medicine-handbook-v1.json', import.meta.url
), 'utf8'));
assert.equal(Object.keys(index).length, 769);
assert.equal(handbookFingerprint('共用题干（12–13 题）：材料， 子题'), handbookFingerprint('材料,子题'));
assert.equal(handbookFingerprint('选项；'), handbookFingerprint('选项'));

const bank = new QuizBank('pm-bank', '预防医学');
const choice = new Question('local-choice', QuestionType.SINGLE, '土壤污染的方式有');
choice.number = '200';
choice.options = [
  new Option('A', '水型污染'), new Option('B', '以上都是'), new Option('C', '固体废弃物型污染'),
  new Option('D', '气型污染'), new Option('E', '以上都不是')
];
choice.answer = ['B'];
const short = new Question('local-short', QuestionType.SHORT, '原生环境');
const judge = new Question('local-judge', QuestionType.JUDGE, '降水水质较好,但容易受到大气污染的影响');
judge.options = [new Option('A', '正确'), new Option('B', '错误')];
bank.questions = [short, judge, choice];

const firstAt = '2026-12-06 12:00:00';
const nextAt = '2026-12-06 12:00:01';
const at = text => new Date(text.replace(' ', 'T')).getTime();
const history = (chosen, ok, time = firstAt) => ({ chosen, ok, at: time });
const read = quizState => parseHandbookArchive(JSON.stringify({
  app: HANDBOOK_TITLE, version: 1, exportedAt: nextAt, quizState
}));
const wrong = history('A', false);
const first = {
  1: { attempts: 2, submitted: false, history: [wrong, wrong] },
  55: { attempts: 1, history: [history('查看答案(正确)', false)] },
  505: { submitted: true, chosen: ['掌握'], ok: true },
  506: { chosen: ['草稿'], submitted: false },
  507: { attempts: 3, history: [] }
};
assert.throws(() => parseHandbookArchive('{"version":1,"quizState":{}}'));
assert.throws(() => parseHandbookArchive('{'));
assert.throws(() => parseHandbookArchive(JSON.stringify({ app: HANDBOOK_TITLE, version: 2, quizState: {} })));
const archive = read(first);
assert.equal(archive.missing, 3);
assert.deepEqual(previewHandbookImport(archive, index, new QuizBank('other', '其他题库'), []).unmatched, [1, 55, 505]);
const duplicateTarget = new QuizBank('duplicate', '重复题库');
duplicateTarget.questions = [choice, { ...choice, id: 'choice-2' }];
assert.deepEqual(previewHandbookImport(archive, index, duplicateTarget, []).ambiguous, [1]);

const preview = previewHandbookImport(archive, index, bank, []);
assert.equal(preview.added.length, 4);
assert.equal(preview.wrong, 3);
assert.equal(preview.missing, 3);
let sequence = 0;
const newId = () => `test-${++sequence}`;
const existing = [];
applyWrongAnswer(existing, bank, choice, ['C'], '本机练习', at(nextAt) + 1000);
applyManualMastered(existing, bank.id, choice.id, true, at(nextAt) + 2000);
assert.equal(existing[0].status, WrongStatus.MASTERED);
const otherBank = new QuizBank('other', '其他题库');
applyWrongAnswer(existing, otherBank, choice, ['C'], '本机练习', at(nextAt));
const localEntry = existing.find(row => row.bankId === bank.id);
const before = { ...localEntry };
const merged = mergeHandbookAttempts(preview, bank, existing, newId);
const after = merged.wrongBook.find(row => row.question.id === choice.id && row.bankId === bank.id);
assert.equal(after.wrongCount, 3);
assert.deepEqual({ ...after, wrongCount: before.wrongCount }, before);
assert.deepEqual({ ...localEntry }, before);
assert.equal(merged.wrongBook.find(row => row.bankId === otherBank.id), existing[0]);
assert.deepEqual(merged.records.map(record => record.questionResults[0].userAnswer), [
  ['D'], ['D'], ['查看答案(A)'], ['掌握']
]);
assert.deepEqual(merged.records.map(record => [record.bankId, record.timestamp, record.correct]), [
  [bank.id, at(firstAt), 0], [bank.id, at(firstAt), 0], [bank.id, at(firstAt), 0], [bank.id, at(nextAt), 1]
]);
assert.equal(merged.records.at(-1).questionResults[0].autoScored, false);
assert.equal(parseStudyRecord(studyRecordToJson(merged.records[0])).questionResults[0].question.id, choice.id);
assert.equal(new Set(merged.importedKeys).size, 4);

const persistedKeys = JSON.parse(JSON.stringify(merged.importedKeys));
const duplicate = previewHandbookImport(archive, index, bank, persistedKeys);
assert.equal(duplicate.added.length, 0);
assert.equal(duplicate.duplicates, 4);
const laterAt = '2026-12-06 12:01:00';
const later = read({
  ...first,
  1: { attempts: 3, history: [wrong, wrong, history('D', true, laterAt)] },
  55: { attempts: 2, history: [history('查看答案(正确)', false), history('正确', true, laterAt)] }
});
const update = previewHandbookImport(later, index, bank, persistedKeys);
assert.equal(update.added.length, 2);
assert.equal(update.duplicates, 4);
const updated = mergeHandbookAttempts(update, bank, merged.wrongBook, newId);
assert.deepEqual(updated.records.map(record => record.questionResults[0].userAnswer), [['B'], ['A']]);
assert.ok(updated.wrongBook.some(row => row.question.id === judge.id && row.rightCount === 1));
assert.equal(previewHandbookImport(archive, index, bank, persistedKeys.concat(updated.importedKeys)).added.length, 0);
console.log('Handbook import: matching, merge, repeat, incremental and historical wrong-book checks passed.');
