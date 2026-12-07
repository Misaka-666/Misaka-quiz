const SHARED_QUESTION_SUFFIXES: Record<string, string> = {
  'org.openxmlformats.wordprocessingml.document': '.docx',
  'org.openxmlformats.spreadsheetml.sheet': '.xlsx',
  'general.plain-text': '.txt'
};

export function sharedQuestionFileName(fileName: string, title: string, utd: string): string {
  const suffix = /\.[^.]+$/.exec(fileName)?.[0] ?? '';
  if (suffix.length > 0) {
    return Object.values(SHARED_QUESTION_SUFFIXES).includes(suffix.toLowerCase()) ? fileName : '';
  }
  const titleSuffix = /\.[^.]+$/.exec(title)?.[0]?.toLowerCase() ?? '';
  if (Object.values(SHARED_QUESTION_SUFFIXES).includes(titleSuffix)) {
    return title;
  }
  const typeSuffix = Object.keys(SHARED_QUESTION_SUFFIXES).includes(utd) ? SHARED_QUESTION_SUFFIXES[utd] : '';
  return typeSuffix.length > 0 ? `题目文件${typeSuffix}` : '';
}
