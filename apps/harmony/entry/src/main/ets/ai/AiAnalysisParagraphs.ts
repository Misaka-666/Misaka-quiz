/** 只为练习页排版分段，缓存和题库仍保存原文。 */
export function aiAnalysisParagraphs(analysis: string): string[] {
  const paragraphs: string[] = [];
  let depth = 0;
  let math = '';
  for (const line of analysis.trim().split(/\r\n?|\n/)) {
    if (line.trim().length === 0) { continue; }
    let start = 0;
    // 跨行保留括号和公式状态。英文句点也用于小数、缩写和编号，不在这里断句。
    const tokens = /\\\$|\$\$?|[（(【\[「『“{]|[）)】\]」』”}]|[。！？]+/g;
    let match = tokens.exec(line);
    while (match !== null) {
      const token = match[0];
      if (token === '$' || token === '$$') {
        if (math === '') { math = token; }
        else if (math === token) { math = ''; }
      } else if (!math) {
        if ('（(【[「『“{'.includes(token)) {
          depth++;
        } else if ('）)】]」』”}'.includes(token)) {
          depth = Math.max(0, depth - 1);
        } else if (token !== '\\$' && depth === 0 && line.length > 100 && tokens.lastIndex - start >= 24) {
          // 相邻的短句合并，避免一两句话占满一屏。
          paragraphs.push(line.slice(start, tokens.lastIndex));
          start = tokens.lastIndex;
        }
      }
      match = tokens.exec(line);
    }
    if (start < line.length) { paragraphs.push(line.slice(start)); }
  }
  return paragraphs;
}
