import { fileIo } from '@kit.CoreFileKit';
import { LogDisk } from './Diagnostics';

export class LogFiles implements LogDisk {
  private root: string;

  constructor(filesDir: string) {
    this.root = filesDir + '/misaka/diagnostics';
  }

  private path(slot: number): string { return this.root + '/' + slot + '.jsonl'; }

  async read(slot: number): Promise<string> {
    const path = this.path(slot);
    if (!await fileIo.access(path)) { return ''; }
    return fileIo.readText(path);
  }

  private async write(path: string, body: string, append: boolean): Promise<void> {
    if (!await fileIo.access(this.root)) { await fileIo.mkdir(this.root, true); }
    const file = await fileIo.open(path, fileIo.OpenMode.CREATE | fileIo.OpenMode.WRITE_ONLY |
      (append ? fileIo.OpenMode.APPEND : fileIo.OpenMode.TRUNC));
    try {
      if (await fileIo.write(file.fd, body) !== body.length) { throw new Error('日志未写完整'); }
    } finally { await fileIo.close(file); }
  }

  async replace(slot: number, body: string): Promise<void> {
    const path = this.path(slot);
    if (!body) {
      if (await fileIo.access(path)) { await fileIo.unlink(path); }
      if (await fileIo.access(path + '.tmp')) { await fileIo.unlink(path + '.tmp'); }
      return;
    }
    await this.write(path + '.tmp', body, false);
    await fileIo.rename(path + '.tmp', path);
  }

  async append(body: string): Promise<void> { await this.write(this.path(0), body, true); }

  async rotate(): Promise<void> { await fileIo.rename(this.path(0), this.path(1)); }
}
