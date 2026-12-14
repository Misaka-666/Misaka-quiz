export const SHEET_MIN_WIDTH = 160;
export const SHEET_DEFAULT_WIDTH = 300;
export const CLOSED_HANDLE_X = 24;

// 左栏最多占一半，考试底栏的三个按钮至少留 352vp。
export function dragSheetWidth(total: number, requested: number): number {
  return Math.max(0, Math.min(requested, total / 2, total - 352));
}

export function settleSheetWidth(total: number, requested: number): number {
  return requested < SHEET_MIN_WIDTH / 2 ? 0 : dragSheetWidth(total, Math.max(SHEET_MIN_WIDTH, requested));
}

export function restoreSheetWidth(total: number, ratio: number): number {
  if (ratio === 0) {
    return 0;
  }
  // 大屏保存的非零比例在小窗口仍显示答题卡。
  const requested = ratio > 0 && ratio <= 0.5 ? total * ratio : SHEET_DEFAULT_WIDTH;
  return dragSheetWidth(total, Math.max(SHEET_MIN_WIDTH, requested));
}

export function sheetColumnCount(sheetWidth: number): number {
  // 左右各留 12vp，列间距 8vp，每格至少 39vp。300vp 时仍为六列。
  return Math.floor((Math.max(sheetWidth, SHEET_MIN_WIDTH) - 24 + 8) / (39 + 8));
}

// 题号高 40vp，行距 8vp。按拖动起点计算，避免连续换列时累积取整误差。
export function sheetScrollOffset(startY: number, gridTop: number, from: number, to: number): number {
  const row = Math.max(0, Math.floor((startY - gridTop) / 48));
  return startY + (Math.floor(row * from / to) - row) * 48;
}
