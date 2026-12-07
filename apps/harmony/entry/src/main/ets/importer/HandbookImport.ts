import {
  Question, QuestionType, QuizBank, StudyQuestionResult, StudyRecord, WrongQuestionEntry,
  parseWrongEntry, wrongEntryToJson
} from '../domain/Models';
import { applyWrongAnswer, applyWrongRight } from '../state/WrongBookOps';
import type { HandbookQuestion } from './HandbookIndex';
import { handbookFingerprint } from './HandbookIndex';

export const HANDBOOK_TITLE = '预防医学题库重排精练手册';
export const HANDBOOK_SOURCE = '预防医学手册';
export const HANDBOOK_INDEX_FILE = 'preventive-medicine-handbook-v1.json';
export const MAX_HANDBOOK_BYTES = 20 * 1024 * 1024;

interface HandbookAttempt {
  questionId: number;
  key: string;
  timestamp: number;
  chosen: string;
  correct: boolean;
}

export class HandbookArchive {
  attempts: HandbookAttempt[] = [];
  missing: number = 0;
}

interface MatchedAttempt {
  attempt: HandbookAttempt;
  question: Question;
  answer: string[];
}

export class HandbookImportPreview {
  added: MatchedAttempt[] = [];
  unmatched: number[] = [];
  ambiguous: number[] = [];
  duplicates: number = 0;
  missing: number = 0;
  wrong: number = 0;
}

export class HandbookImportMerge {
  records: StudyRecord[] = [];
  wrongBook: WrongQuestionEntry[] = [];
  importedKeys: string[] = [];
}

function archiveObject(value: Object | undefined): Record<string, Object> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, Object> : null;
}

// 手册存的是导出设备的本地时间，字符串中没有时区。
function archiveTimestamp(text: string): number {
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(text)) { return NaN; }
  const date = new Date(text.replace(' ', 'T'));
  const day = Number(text.slice(8, 10));
  return date.getDate() === day && date.getHours() === Number(text.slice(11, 13)) ? date.getTime() : NaN;
}

export function parseHandbookArchive(text: string): HandbookArchive {
  let parsed: Object;
  try {
    parsed = JSON.parse(text.replace(/^\uFEFF/, '')) as Object;
  } catch (_error) {
    throw new Error('文件内容不是有效的 JSON。请重新导出完整存档。');
  }
  const root = archiveObject(parsed);
  const state = archiveObject(root?.['quizState']);
  if (root === null || root['app'] !== HANDBOOK_TITLE || root['version'] !== 1 || state === null) {
    throw new Error('请选择预防医学手册导出的 v1 完整 JSON 存档。');
  }
  const archive = new HandbookArchive();
  for (const id of Object.keys(state)) {
    const entry = archiveObject(state[id]);
    if (!/^[1-9]\d{0,8}$/.test(id) || entry === null) { continue; }
    let history = Array.isArray(entry['history']) ? entry['history'] as Object[] : [];
    const count = entry['attempts'];
    const declared = typeof count === 'number' && Number.isSafeInteger(count) && count >= 0 ? count : 0;
    if (history.length === 0 && entry['submitted'] === true && declared <= 1) {
      const chosen = Array.isArray(entry['chosen']) ? (entry['chosen'] as Object[]).join('') : '';
      const lastAt = entry['lastAt'];
      const attempt: Record<string, Object> = {
        'chosen': entry['revealed'] === true ? `查看答案(${chosen})` : chosen,
        'ok': entry['ok'],
        'at': typeof lastAt === 'string' && lastAt.length > 0 ? lastAt : entry['firstAt'] ?? ''
      };
      history = [attempt];
    }
    const occurrences = new Map<string, number>();
    let accepted = 0;
    for (const item of history) {
      const row = archiveObject(item);
      const rawChoice = row?.['chosen'];
      const correct = row?.['ok'];
      const at = row?.['at'];
      if (typeof rawChoice !== 'string' || typeof correct !== 'boolean' || typeof at !== 'string') { continue; }
      const chosen = rawChoice.trim();
      if (chosen.length === 0 || chosen.length > 32) { continue; }
      // 旧存档可能没有作答时间，用导出时间展示；去重仍使用原始时间字段。
      const displayAt = at.length > 0 ? at : root['exportedAt'];
      const timestamp = typeof displayAt === 'string' ? archiveTimestamp(displayAt) : NaN;
      if (!Number.isFinite(timestamp)) { continue; }
      const identity = JSON.stringify([id, at, chosen, correct]);
      const occurrence = (occurrences.get(identity) ?? 0) + 1;
      occurrences.set(identity, occurrence);
      archive.attempts.push({
        questionId: Number(id), key: `${identity}#${occurrence}`, timestamp, chosen, correct
      });
      accepted += 1;
    }
    archive.missing += Math.max(declared, history.length) - accepted;
  }
  return archive;
}

function choiceQuestion(type: string): boolean {
  return type === QuestionType.SINGLE || type === QuestionType.MULTIPLE;
}

function questionSignature(type: string, stem: string, options: string[]): string {
  return `${type}|${stem}|${options.sort().join('|')}`;
}

function answerForAttempt(attempt: HandbookAttempt, original: HandbookQuestion, target: Question): string[] | null {
  const reveal = /^查看答案\((.*)\)$/.exec(attempt.chosen);
  const choice = reveal === null ? attempt.chosen : reveal[1];
  let answer: string[];
  if (choiceQuestion(original.type)) {
    if (!/^[A-Z]+$/.test(choice)) { return null; }
    answer = [];
    for (const key of choice.split('')) {
      const matches = target.options.filter((option): boolean =>
        handbookFingerprint(option.text) === original.options[key]);
      if (matches.length !== 1) { return null; }
      answer.push(matches[0].key);
    }
  } else if (original.type === QuestionType.JUDGE) {
    if (choice !== '正确' && choice !== '错误') { return null; }
    const matches = target.options.filter((option): boolean => option.text.trim() === choice);
    answer = [matches.length === 1 ? matches[0].key : (choice === '正确' ? 'A' : 'B')];
  } else {
    if (choice !== '掌握' && choice !== '需巩固') { return null; }
    answer = [choice];
  }
  return reveal === null ? answer : [`查看答案(${answer.join('')})`];
}

export function previewHandbookImport(archive: HandbookArchive, index: Record<string, HandbookQuestion>,
  bank: QuizBank, importedKeys: string[]): HandbookImportPreview {
  const questions = new Map<string, Question[]>();
  for (const question of bank.questions) {
    const options = choiceQuestion(question.type)
      ? question.options.map((option): string => handbookFingerprint(option.text)) : [];
    const signature = questionSignature(question.type, handbookFingerprint(question.question), options);
    const previous = questions.get(signature) ?? [];
    previous.push(question);
    questions.set(signature, previous);
  }
  const imported = new Set<string>(importedKeys);
  const unmatched = new Set<number>();
  const ambiguous = new Set<number>();
  const result = new HandbookImportPreview();
  result.missing = archive.missing;
  for (const attempt of archive.attempts) {
    if (imported.has(attempt.key)) {
      result.duplicates += 1;
      continue;
    }
    const original = index[attempt.questionId.toString()];
    const matches = original === undefined ? [] : questions.get(
      questionSignature(original.type, original.stem, Object.values(original.options))) ?? [];
    if (matches.length !== 1) {
      (matches.length === 0 ? unmatched : ambiguous).add(attempt.questionId);
      continue;
    }
    const target = matches[0];
    const answer = answerForAttempt(attempt, original, target);
    if (answer === null) {
      result.missing += 1;
      ambiguous.add(attempt.questionId);
      continue;
    }
    result.added.push({ attempt, question: target, answer });
    if (!attempt.correct) { result.wrong += 1; }
  }
  result.unmatched = Array.from(unmatched).sort((a, b): number => a - b);
  result.ambiguous = Array.from(ambiguous).sort((a, b): number => a - b);
  return result;
}

export function mergeHandbookAttempts(preview: HandbookImportPreview, bank: QuizBank,
  wrongBook: WrongQuestionEntry[], newId: () => string): HandbookImportMerge {
  const result = new HandbookImportMerge();
  result.wrongBook = wrongBook.slice();
  const attempts = preview.added.slice().sort((a, b): number => a.attempt.timestamp - b.attempt.timestamp);
  for (const matched of attempts) {
    const attempt = matched.attempt;
    const question = matched.question;
    const answer = matched.answer;
    const studyResult = new StudyQuestionResult(question, answer, attempt.correct, question.answer.join(' / '));
    studyResult.autoScored = question.type !== QuestionType.SHORT;
    studyResult.sourceBankId = bank.id;
    studyResult.sourceBankName = bank.name;
    const record = new StudyRecord(newId(), bank.name, HANDBOOK_SOURCE, `手册 #${attempt.questionId}`,
      1, attempt.correct ? 1 : 0, attempt.timestamp);
    record.bankId = bank.id;
    record.questionResults = [studyResult];
    result.records.push(record);
    result.importedKeys.push(attempt.key);

    const position = result.wrongBook.findIndex((entry): boolean =>
      entry.bankId === bank.id && entry.question.id === question.id);
    const current = result.wrongBook[position];
    const latest = current === undefined ? 0 : Math.max(current.timestamp, current.lastWrongAt,
      current.lastCorrectAt ?? 0, current.lastReviewedAt ?? 0);
    if (current !== undefined && (attempt.timestamp < latest ||
      (attempt.timestamp === latest && current.source !== HANDBOOK_SOURCE))) {
      // 补历史计数时不能撤销更新的本机复习结果或手动掌握。
      const updated = parseWrongEntry(wrongEntryToJson(current));
      if (updated !== null) {
        updated.question = current.question;
        if (attempt.correct) {
          updated.rightCount += 1;
          updated.lastCorrectAt = Math.max(updated.lastCorrectAt ?? 0, attempt.timestamp);
        } else {
          updated.wrongCount += 1;
        }
        result.wrongBook[position] = updated;
      }
    } else if (attempt.correct) {
      applyWrongRight(result.wrongBook, bank, question, attempt.timestamp);
    } else {
      applyWrongAnswer(result.wrongBook, bank, question, answer, HANDBOOK_SOURCE, attempt.timestamp);
    }
  }
  return result;
}
