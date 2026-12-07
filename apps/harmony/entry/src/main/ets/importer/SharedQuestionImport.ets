import { Want } from '@kit.AbilityKit';
import { fileIo } from '@kit.CoreFileKit';
import { UIContext } from '@kit.ArkUI';
import { systemShare } from '@kit.ShareKit';
import { sharedQuestionFileName } from './SharedQuestionFile';

export const SHARE_FILE_ACTION = 'ohos.want.action.sendData';
export const SHARED_IMPORT_PAGE = 'pages/SharedImportPage';
const MAX_SHARED_FILE_BYTES = 50 * 1024 * 1024;

export class SharedQuestionImport {
  fileName: string;
  bytes: ArrayBuffer | null;
  error: string;

  constructor(fileName: string, bytes: ArrayBuffer | null, error: string = '') {
    this.fileName = fileName;
    this.bytes = bytes;
    this.error = error;
  }
}

let routedImport: SharedQuestionImport | null = null;
let sharePageReadyListener: ((context: UIContext) => void) | undefined;

export function setSharePageReadyListener(listener?: (context: UIContext) => void): void {
  sharePageReadyListener = listener;
}

export function notifySharePageReady(context: UIContext): void {
  sharePageReadyListener?.(context);
}

export function stageSharedQuestionImport(request: SharedQuestionImport | null): void {
  routedImport = request;
}

export function takeSharedQuestionImport(): SharedQuestionImport | null {
  const request = routedImport;
  routedImport = null;
  return request;
}

export async function readSharedQuestionImport(want: Want): Promise<SharedQuestionImport> {
  let uri = '';
  let title = '';
  let utd = '';
  try {
    const records = (await systemShare.getSharedData(want)).getRecords();
    const files = records.filter((record: systemShare.SharedRecord): boolean => !!record.uri);
    if (files.length !== 1) {
      return new SharedQuestionImport('', null, '请分享一个 DOCX、XLSX 或 TXT 题目文件。');
    }
    uri = files[0].uri ?? '';
    title = files[0].title ?? '';
    utd = files[0].utd;
  } catch (_err) {
    // 部分发送应用通过 Want 直接传单个文件 URI。
    uri = want.uri ?? '';
  }
  if (!uri.startsWith('file://')) {
    return new SharedQuestionImport('', null, '无法读取分享的文件。请从文件所在的应用重新分享。');
  }

  try {
    const file = await fileIo.open(uri, fileIo.OpenMode.READ_ONLY);
    try {
      const fileName = sharedQuestionFileName(file.name, title, utd);
      if (fileName.length === 0) {
        return new SharedQuestionImport('', null, '请选择 DOCX、XLSX 或 TXT 题目文件。');
      }
      const stat = await fileIo.stat(file.fd);
      if (!stat.isFile()) {
        return new SharedQuestionImport('', null, '无法读取分享的文件。请重新分享。');
      }
      if (stat.size === 0) {
        return new SharedQuestionImport(fileName, null, '文件是空的。');
      }
      if (stat.size > MAX_SHARED_FILE_BYTES) {
        return new SharedQuestionImport(fileName, null, '文件超过 50 MB，请拆成较小的文件再分享。');
      }
      const bytes = new ArrayBuffer(stat.size);
      if (await fileIo.read(file.fd, bytes) === bytes.byteLength) {
        return new SharedQuestionImport(fileName, bytes);
      }
    } finally {
      await fileIo.close(file);
    }
  } catch (_err) {
    // 文件权限可能已失效。页面会提示重新分享。
  }
  return new SharedQuestionImport('', null, '无法读取分享的文件。请从文件所在的应用重新分享。');
}
