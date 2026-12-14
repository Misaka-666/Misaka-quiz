/** 错题和收藏保留完整筛选结果，题卡由 List 按需创建。 */
export class ReviewListSource<T> implements IDataSource {
  private listeners: DataChangeListener[] = [];
  entries: T[] = [];

  totalCount(): number { return this.entries.length; }
  getData(index: number): T { return this.entries[index]; }

  registerDataChangeListener(listener: DataChangeListener): void {
    if (!this.listeners.includes(listener)) { this.listeners.push(listener); }
  }

  unregisterDataChangeListener(listener: DataChangeListener): void {
    this.listeners = this.listeners.filter((item: DataChangeListener): boolean => item !== listener);
  }

  update(next: T[], edited?: T): void {
    const previous = this.entries;
    this.entries = next;
    const index = edited === undefined ? -1 : previous.indexOf(edited);
    const removed = index >= 0 && previous.length === next.length + 1 &&
      next.every((entry: T, i: number): boolean => entry === previous[i < index ? i : i + 1]);
    const replaced = index >= 0 && previous.length === next.length &&
      next.every((entry: T, i: number): boolean => i === index || entry === previous[i]);
    for (const listener of this.listeners) {
      if (removed) {
        listener.onDataDelete(index);
      } else if (replaced) {
        listener.onDataChange(index);
      } else {
        // 掌握状态改变可能同时改变排序。按题目键复用未变的卡片。
        listener.onDataReloaded();
      }
    }
  }
}
