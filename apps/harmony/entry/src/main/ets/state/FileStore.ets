import { fileIo } from '@kit.CoreFileKit';
import { util } from '@kit.ArkTS';

/**
 * JSON 文件状态仓 — 替代 Android 的 SharedPreferences 大 JSON 方案。
 * 题库等大对象存 filesDir/misaka/state.json，临时文件 + rename 原子写防半写损坏。
 */
export class StoreResult {
  result: string = '完成';
}

export class FileStore {
  static readText(filesDir: string, relPath: string, status: StoreResult = new StoreResult()): string | null {
    const path = `${filesDir}/${relPath}`;
    try {
      if (!fileIo.accessSync(path)) {
        status.result = '无存档';
        return null;
      }
      const file = fileIo.openSync(path, fileIo.OpenMode.READ_ONLY);
      try {
        const stat = fileIo.statSync(path);
        const buf = new ArrayBuffer(stat.size);
        if (fileIo.readSync(file.fd, buf) !== stat.size) { status.result = '读取失败'; }
        // 必须 UTF-8 解码：逐字节 fromCharCode 会把中文读成乱码，
        // 且 spread 传参在大文件上有调用栈溢出风险
        return util.TextDecoder.create('utf-8').decodeWithStream(new Uint8Array(buf));
      } finally {
        fileIo.closeSync(file);
      }
    } catch (e) {
      status.result = '读取失败';
      return null;
    }
  }

  static writeTextAtomic(filesDir: string, relPath: string, text: string, status: StoreResult = new StoreResult()): boolean {
    const path = `${filesDir}/${relPath}`;
    status.result = '建目录失败';
    const tmpPath = `${path}.tmp`;
    try {
      const dir = path.substring(0, path.lastIndexOf('/'));
      if (!fileIo.accessSync(dir)) {
        fileIo.mkdirSync(dir, true);
      }
      status.result = '打开失败';
      const file = fileIo.openSync(tmpPath, fileIo.OpenMode.READ_WRITE | fileIo.OpenMode.CREATE | fileIo.OpenMode.TRUNC);
      try {
        status.result = '写入失败';
        const bytes = new util.TextEncoder().encodeInto(text);
        const buffer = bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength ? bytes.buffer : bytes.slice().buffer;
        if (fileIo.writeSync(file.fd, buffer) !== bytes.byteLength) { status.result = '写入不足'; return false; }
      } finally {
        fileIo.closeSync(file);
      }
      status.result = '替换失败';
      fileIo.renameSync(tmpPath, path);
      status.result = '完成';
      return true;
    } catch (e) {
      return false;
    }
  }

  static readJson(filesDir: string, relPath: string, status: StoreResult = new StoreResult()): Record<string, Object> | null {
    const text = FileStore.readText(filesDir, relPath, status);
    if (text === null) { return null; }
    if (text.trim().length === 0) {
      status.result = '空文件';
      return null;
    }
    try {
      const parsed: object = JSON.parse(text);
      if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) { status.result = '存档校验失败'; }
      return parsed as Record<string, Object>;
    } catch (e) {
      status.result = '解析失败';
      return null;
    }
  }
}
