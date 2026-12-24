import { Question, QuestionType, StudyQuestionResult, StudyRecord, WrongQuestionEntry,
  parseStudyRecord } from '../domain/Models';
import { evaluateQuestion } from './AnswerJudge';

function isLocalGradingSource(source: string): boolean {
  return source === '练习' || source === '考试' || source === '错题练习' ||
    source === '收藏练习' || source === '今日复习';
}

function isLegacyJudgeMisgrade(question: Question, answer: string[]): boolean {
  return question.type === QuestionType.JUDGE && question.answer.length === 1 && answer.length === 1 &&
    question.answer[0] !== answer[0].trim() && evaluateQuestion(question, answer).correct;
}

function repairResult(result: StudyQuestionResult): boolean {
  if (result.correct || !result.autoScored ||
    (result.answerText.length > 0 && result.answerText !== result.question.answer.join(' / ')) ||
    !isLegacyJudgeMisgrade(result.question, result.userAnswer)) {
    return false;
  }
  result.correct = true;
  return true;
}

export function repairJudgeRecord(record: StudyRecord): boolean {
  if (!isLocalGradingSource(record.source)) {
    return false;
  }
  let repaired = 0;
  let scoreDelta = 0;
  for (const result of record.questionResults) {
    if (!repairResult(result)) {
      continue;
    }
    repaired += 1;
    if (result.maxScore !== null) {
      scoreDelta += result.maxScore - (result.earnedScore ?? 0);
      result.earnedScore = result.maxScore;
    }
  }
  if (repaired === 0) {
    return false;
  }
  record.correct = Math.min(record.total, record.correct + repaired);
  if (record.earnedScore !== null) {
    record.earnedScore += scoreDelta;
  }
  return true;
}

export function repairJudgeSnapshot(snapshot: Record<string, Object>): boolean {
  const data = snapshot['results'];
  if (snapshot['version'] !== 1 || typeof data !== 'object' || data === null || Array.isArray(data)) {
    return false;
  }
  const record = parseStudyRecord(data);
  if (record === null) {
    return false;
  }
  const rows = (data as Record<string, Object>)['questionResults'] as Record<string, Object>[];
  if (!Array.isArray(rows) || rows.length !== record.questionResults.length) { return false; }
  let repaired = false;
  for (let i = 0; i < rows.length; i++) {
    if (repairResult(record.questionResults[i])) {
      // 不重新编码整场记录，保留练习专用的改答草稿和判题前状态。
      rows[i]['correct'] = true;
      repaired = true;
    }
  }
  return repaired;
}

/** 返回 true 表示该条目修正后已无错答。 */
export function repairJudgeWrongEntry(entry: WrongQuestionEntry): boolean {
  if (entry.lastWrongJudgeRepaired || !isLocalGradingSource(entry.source) ||
    !Number.isInteger(entry.wrongCount) || entry.wrongCount < 1 ||
    (entry.rightCount > 0 && (entry.lastCorrectAt === null || entry.lastCorrectAt >= entry.lastWrongAt)) ||
    !isLegacyJudgeMisgrade(entry.question, entry.lastAnswer)) {
    return false;
  }
  // ponytail: 旧错题本只有最近一次错答。学习记录无法确认此前错答是否仍计入此条目。
  entry.wrongCount -= 1;
  entry.lastWrongJudgeRepaired = true;
  return entry.wrongCount === 0;
}
