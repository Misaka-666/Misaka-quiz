import { fileIo } from '@kit.CoreFileKit';
import { cryptoFramework } from '@kit.CryptoArchitectureKit';

export async function readBytes(path: string, limit: number): Promise<Uint8Array> {
  const stat = await fileIo.stat(path);
  if (!stat.isFile() || stat.size <= 0 || stat.size > limit) { throw new Error('题图不存在或过大'); }
  const file = await fileIo.open(path, fileIo.OpenMode.READ_ONLY);
  try {
    const buffer = new ArrayBuffer(stat.size);
    if (await fileIo.read(file.fd, buffer) !== stat.size) { throw new Error('题图读取不完整'); }
    return new Uint8Array(buffer);
  } finally { await fileIo.close(file); }
}

export async function digest(bytes: Uint8Array): Promise<string> {
  const md = cryptoFramework.createMd('SHA256');
  await md.update({ data: bytes });
  const result = await md.digest();
  return Array.from(result.data).map((b: number): string => b.toString(16).padStart(2, '0')).join('');
}

export async function writeBytes(fd: number, bytes: Uint8Array): Promise<void> {
  const buffer = bytes.slice().buffer as ArrayBuffer;
  if (await fileIo.write(fd, buffer) !== bytes.byteLength) { throw new Error('存储空间不足，题图未写完整'); }
}
