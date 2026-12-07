// 预防医学手册 v1 的题目索引仅保存指纹及选项键。
export interface HandbookQuestion {
  type: string;
  stem: string;
  options: Record<string, string>;
}

export function handbookFingerprint(text: string): string {
  const normalized = text.normalize('NFKC').replace(/、/g, ',').replace(/\s+/g, '')
    .replace(/^共用题干\(\d+[-–—~]\d+题\):/, '')
    .replace(/;$/, '');
  // 两个 32 位散列同时匹配，避免随包分发手册全文。
  let first = 2166136261;
  let second = 5381;
  for (let i = 0; i < normalized.length; i++) {
    const code = normalized.charCodeAt(i);
    first = Math.imul(first ^ code, 16777619);
    second = Math.imul(second, 33) ^ code;
  }
  return `${(first >>> 0).toString(36)}.${(second >>> 0).toString(36)}`;
}
