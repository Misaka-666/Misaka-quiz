import { KeyCode } from '@kit.InputKit';

// M-Pen 空鼠翻页由 UiTest 模拟为方向键。也接收标准翻页键。
export function handleQuestionPageKey(event: KeyEvent, turn: (forward: boolean) => void,
  onPress?: (forward: boolean) => void): boolean {
  const forward = event.keyCode === KeyCode.KEYCODE_DPAD_DOWN || event.keyCode === KeyCode.KEYCODE_PAGE_DOWN;
  const backward = event.keyCode === KeyCode.KEYCODE_DPAD_UP || event.keyCode === KeyCode.KEYCODE_PAGE_UP;
  if (!forward && !backward) {
    return false;
  }
  // 长按产生重复的按下事件。只在松键时翻一次。
  if (event.type === KeyType.Up) {
    turn(forward);
  } else if (event.type === KeyType.Down) {
    onPress?.(forward);
  }
  return true;
}
