export const MAX_ASSET_BYTES = 20 * 1024 * 1024;

export function newPracticeId(): string {
  return `practice_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}_${Math.random().toString(36).slice(2)}`;
}

export function jsonRecord(value: Object | undefined): Record<string, Object> {
  if (value === null || value === undefined || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('数据格式不正确');
  }
  return value as Record<string, Object>;
}

export function jsonArray(value: Object | undefined): Object[] {
  if (!Array.isArray(value)) { throw new Error('列表格式不正确'); }
  return value as Object[];
}

export function copyJson(value: Record<string, Object>): Record<string, Object> {
  return JSON.parse(JSON.stringify(value)) as Record<string, Object>;
}

/** 只替换图片路径。其余文本（包括题干中出现的路径）原样保留。 */
export function mapImagePaths(value: Object, map: (path: string) => string, depth: number = 0): Object {
  if (depth > 40) { throw new Error('数据层级过深'); }
  if (value === null || typeof value !== 'object') { return value; }
  if (Array.isArray(value)) {
    return (value as Object[]).map((item: Object): Object => mapImagePaths(item, map, depth + 1));
  }
  const input = value as Record<string, Object>;
  const result: Record<string, Object> = {};
  for (const key of Object.keys(input)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
      throw new Error('字段不合法');
    }
    result[key] = key === 'localPath' && typeof input[key] === 'string' && (input[key] as string).length > 0
      ? map(input[key] as string) : mapImagePaths(input[key], map, depth + 1);
  }
  return result;
}
