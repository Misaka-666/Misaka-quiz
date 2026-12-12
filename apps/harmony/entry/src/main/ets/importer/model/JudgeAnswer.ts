import { Option } from '../../domain/Models';

export function judgeAnswerPolarity(raw: string): boolean | null {
  const answer = raw.normalize('NFKC').trim().toUpperCase();
  if (/^(正确|对|是|√|TRUE|T)$/.test(answer)) {
    return true;
  }
  if (/^(错误|错|否|×|X|FALSE|F)$/.test(answer)) {
    return false;
  }
  return null;
}

export function judgeOptions(options: Option[]): Option[] {
  return options.length > 0 ? options : [new Option('A', '正确'), new Option('B', '错误')];
}

export function resolveJudgeOption(answers: string[], options: Option[]): Option | null {
  if (answers.length !== 1) {
    return null;
  }
  const answer = answers[0].normalize('NFKC').trim().toUpperCase();
  if (answer.length === 0) {
    return null;
  }
  const choices = judgeOptions(options);
  const keyMatches = choices.filter((option: Option): boolean =>
    option.key.normalize('NFKC').trim().toUpperCase() === answer);
  if (keyMatches.length > 0) {
    return keyMatches.length === 1 ? keyMatches[0] : null;
  }
  const meaning = judgeAnswerPolarity(answer);
  if (meaning === null) {
    return null;
  }
  const matches = choices.filter((option: Option): boolean => judgeAnswerPolarity(option.text) === meaning);
  return matches.length === 1 && matches[0].key.trim().length > 0 ? matches[0] : null;
}

export function formatJudgeAnswer(answers: string[], options: Option[]): string {
  const option = resolveJudgeOption(answers, options);
  if (option === null) {
    return '';
  }
  return `${option.key} ${option.text}`.trim();
}
