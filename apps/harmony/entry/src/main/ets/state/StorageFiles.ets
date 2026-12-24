/**
 * 存储统计与清理平台壳：调用系统 storageStatistics、扫描应用沙箱目录、安全删除可清理缓存。
 */
import { common } from '@kit.AbilityKit';
import { fileIo, storageStatistics } from '@kit.CoreFileKit';
import {
  FavoriteQuestionEntry,
  Question,
  QuizBank,
  SlashedQuestionEntry,
  StudyRecord,
  WrongQuestionEntry,
  bankToJson,
  favoriteEntryToJson,
  normalizeBankGroupName,
  slashedEntryToJson,
  studyRecordToJson,
  wrongEntryToJson
} from '../domain/Models';
import { AiSingleQuestionCache } from '../ai/AiSingleQuestionCache';
import { SINGLE_QUESTION_AI_CACHE_FILE } from '../ai/AiSingleQuestionCacheCodec';
import { FileStore } from './FileStore';
import { snapshotSessionId } from './PracticeRetention';
import { QuizRepository } from './QuizRepository';
import {
  BankAiUsage,
  ORPHAN_GRACE_MS,
  StorageFile,
  aiCacheUsageByBank,
  collectImagePaths,
  isTempName,
  normalizePath,
  pickOrphans,
  sumSizes,
  utf8Bytes
} from './StorageUsage';

const STATE_JSON_REL = 'misaka/state.json';
const PRE_CLOUD_JSON_REL = 'misaka/pre-cloud.json';

export class BankStorageItem {
  bankId: string;
  bankName: string;
  groupName: string;
  questionCount: number;
  contentBytes: number;
  imageBytes: number;
  imageCount: number;
  totalBytes: number;
  aiUsage: BankAiUsage;

  constructor(
    bankId: string,
    bankName: string,
    groupName: string,
    questionCount: number,
    contentBytes: number,
    imageBytes: number,
    imageCount: number,
    aiUsage: BankAiUsage
  ) {
    this.bankId = bankId;
    this.bankName = bankName;
    this.groupName = groupName;
    this.questionCount = questionCount;
    this.contentBytes = contentBytes;
    this.imageBytes = imageBytes;
    this.imageCount = imageCount;
    this.totalBytes = contentBytes + imageBytes;
    this.aiUsage = aiUsage;
  }
}

export class StorageReport {
  bundleStatsAvailable: boolean = false;
  appBytes: number = 0;
  dataBytes: number = 0;
  totalAppBytes: number = 0;
  systemCacheBytes: number = 0;

  bankItems: BankStorageItem[] = [];
  totalBankContentBytes: number = 0;
  totalBankImageBytes: number = 0;
  totalBankImageCount: number = 0;

  wrongBookBytes: number = 0;
  favoritesBytes: number = 0;
  slashedBytes: number = 0;
  pendingNotesBytes: number = 0;
  studyRecordsBytes: number = 0;
  practiceSavedBytes: number = 0;
  practiceSnapshotCount: number = 0;
  studyExtraImageBytes: number = 0;
  studyExtraImageCount: number = 0;
  studyDataTotalBytes: number = 0;
  banksSectionBytes: number = 0;

  aiCacheBytes: number = 0;
  aiCacheAnalysisCount: number = 0;
  aiCacheTurnCount: number = 0;
  orphanImageBytes: number = 0;
  orphanImageCount: number = 0;
  orphanPaths: string[] = [];
  orphanUnavailable: boolean = false;
  tempBytes: number = 0;
  tempFileCount: number = 0;
  tempFilePaths: string[] = [];
  tempDirPaths: string[] = [];
  cacheSectionBytes: number = 0;
  otherBytes: number = 0;

  clearableCacheBytes(): number {
    return this.aiCacheBytes +
      (this.orphanUnavailable ? 0 : this.orphanImageBytes) +
      this.tempBytes +
      (this.bundleStatsAvailable ? this.systemCacheBytes : 0);
  }

  hasReliableDataStats(): boolean {
    return this.bundleStatsAvailable &&
      (this.dataBytes > 0 || (this.banksSectionBytes === 0 && this.cacheSectionBytes === 0));
  }
}

async function safeAccess(path: string): Promise<boolean> {
  try {
    return await fileIo.access(path);
  } catch (_err) {
    return false;
  }
}

async function safeStat(path: string): Promise<fileIo.Stat | null> {
  try {
    return await fileIo.stat(path);
  } catch (_err) {
    return null;
  }
}

export async function scanFiles(root: string): Promise<StorageFile[]> {
  const rootClean = normalizePath(root);
  if (rootClean.length === 0 || !(await safeAccess(rootClean))) {
    return [];
  }
  const rootStat = await safeStat(rootClean);
  if (rootStat === null || !rootStat.isDirectory()) {
    return [];
  }
  let rels: string[] = [];
  try {
    rels = await fileIo.listFile(rootClean, { recursion: true });
  } catch (_err) {
    return [];
  }
  const out: StorageFile[] = [];
  for (const rel of rels) {
    const full = normalizePath(rel.startsWith('/') ? `${rootClean}${rel}` : `${rootClean}/${rel}`);
    const st = await safeStat(full);
    if (st !== null && st.isFile()) {
      out.push(new StorageFile(full, st.size, st.mtime * 1000));
    }
  }
  return out;
}

function uniqueDirs(dirs: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const dir of dirs) {
    const clean = normalizePath(dir);
    if (clean.length > 0 && !seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  }
  return out;
}

class TempScanResult {
  files: StorageFile[] = [];
  dirPaths: string[] = [];
}

async function scanTempTargets(
  context: common.UIAbilityContext,
  assetFiles: StorageFile[],
  now: number
): Promise<TempScanResult> {
  const result = new TempScanResult();
  const seenFiles = new Set<string>();
  const addTempFile = (file: StorageFile): void => {
    const norm = normalizePath(file.path);
    if (norm.length > 0 && !seenFiles.has(norm) && now - file.mtime >= ORPHAN_GRACE_MS) {
      seenFiles.add(norm);
      result.files.push(new StorageFile(norm, file.size, file.mtime));
    }
  };

  const misakaDir = normalizePath(`${context.filesDir}/misaka`);
  if (await safeAccess(misakaDir)) {
    try {
      const entries = await fileIo.listFile(misakaDir);
      for (const name of entries) {
        const full = normalizePath(`${misakaDir}/${name}`);
        const st = await safeStat(full);
        if (st === null) {
          continue;
        }
        if (isTempName(name)) {
          if (st.isFile()) {
            addTempFile(new StorageFile(full, st.size, st.mtime * 1000));
          } else if (st.isDirectory()) {
            const nested = await scanFiles(full);
            let newest = st.mtime * 1000;
            for (const f of nested) {
              if (f.mtime > newest) {
                newest = f.mtime;
              }
            }
            if (now - newest >= ORPHAN_GRACE_MS) {
              for (const f of nested) {
                const norm = normalizePath(f.path);
                if (!seenFiles.has(norm)) {
                  seenFiles.add(norm);
                  result.files.push(new StorageFile(norm, f.size, f.mtime));
                }
              }
              result.dirPaths.push(full);
            }
          }
        } else if (st.isDirectory()) {
          const nested = await scanFiles(full);
          for (const f of nested) {
            if (isTempName(f.path)) {
              addTempFile(f);
            }
          }
        }
      }
    } catch (_err) {
      // ignore scan error on misakaDir
    }
  }

  for (const f of assetFiles) {
    if (isTempName(f.path)) {
      addTempFile(f);
    }
  }

  const appTemp = context.getApplicationContext().tempDir;
  for (const dir of uniqueDirs([context.tempDir, appTemp])) {
    const files = await scanFiles(dir);
    for (const f of files) {
      addTempFile(f);
    }
  }

  return result;
}

function serializedBankBytes(bank: QuizBank): number {
  return utf8Bytes(JSON.stringify(bankToJson(bank)));
}

export async function collectStorageReport(
  context: common.UIAbilityContext,
  repo: QuizRepository
): Promise<StorageReport> {
  const report = new StorageReport();
  const filesDir = context.filesDir;
  const now = Date.now();

  try {
    const stats = await storageStatistics.getCurrentBundleStats();
    report.bundleStatsAvailable = true;
    report.appBytes = stats.appSize;
    report.dataBytes = stats.dataSize;
    report.totalAppBytes = stats.appSize + stats.dataSize;
    report.systemCacheBytes = stats.cacheSize;
  } catch (_err) {
    report.bundleStatsAvailable = false;
  }

  const assetsRoot = normalizePath(`${filesDir}/question_assets`);
  const allAssetFiles = await scanFiles(assetsRoot);
  const nonTempAssetFiles: StorageFile[] = [];
  const assetSizeByPath = new Map<string, number>();
  for (const f of allAssetFiles) {
    if (!isTempName(f.path)) {
      nonTempAssetFiles.push(f);
      assetSizeByPath.set(normalizePath(f.path), f.size);
    }
  }

  const resolveImageSize = async (normPath: string): Promise<number | null> => {
    const known = assetSizeByPath.get(normPath);
    if (known !== undefined) {
      return known;
    }
    const st = await safeStat(normPath);
    if (st !== null && st.isFile()) {
      assetSizeByPath.set(normPath, st.size);
      return st.size;
    }
    return null;
  };

  // AI 单题缓存（按库统计 + 磁盘总大小）
  const aiCachePath = normalizePath(`${filesDir}/${SINGLE_QUESTION_AI_CACHE_FILE}`);
  const aiCacheJson = FileStore.readJson(filesDir, SINGLE_QUESTION_AI_CACHE_FILE);
  const aiByBank = aiCacheUsageByBank(aiCacheJson);
  aiByBank.forEach((usage: BankAiUsage): void => {
    report.aiCacheAnalysisCount += usage.analyses;
    report.aiCacheTurnCount += usage.turns;
  });
  const aiCacheStat = await safeStat(aiCachePath);
  if (aiCacheStat !== null && aiCacheStat.isFile()) {
    const emptyValidShell = aiCacheJson !== null &&
      report.aiCacheAnalysisCount === 0 &&
      report.aiCacheTurnCount === 0;
    report.aiCacheBytes = emptyValidShell ? 0 : aiCacheStat.size;
  }

  // 题库明细
  const allBankImagePaths = new Map<string, number>();
  const bankItems: BankStorageItem[] = [];
  for (const bank of repo.banks) {
    const contentBytes = serializedBankBytes(bank);
    report.totalBankContentBytes += contentBytes;
    const bankSeenImages = new Set<string>();
    let bankImageBytes = 0;
    let bankImageCount = 0;
    for (const q of bank.questions as Question[]) {
      for (const img of q.images) {
        const norm = normalizePath(img.localPath);
        if (norm.length === 0 || bankSeenImages.has(norm)) {
          continue;
        }
        bankSeenImages.add(norm);
        const size = await resolveImageSize(norm);
        if (size !== null) {
          bankImageBytes += size;
          bankImageCount += 1;
          allBankImagePaths.set(norm, size);
        }
      }
    }
    const aiUsage = aiByBank.get(bank.id) ?? new BankAiUsage();
    bankItems.push(new BankStorageItem(
      bank.id,
      bank.name,
      normalizeBankGroupName(bank.groupName),
      bank.questions.length,
      contentBytes,
      bankImageBytes,
      bankImageCount,
      aiUsage
    ));
  }
  bankItems.sort((a: BankStorageItem, b: BankStorageItem): number =>
    (b.totalBytes - a.totalBytes) || (b.aiUsage.bytes - a.aiUsage.bytes) || a.bankName.localeCompare(b.bankName));
  report.bankItems = bankItems;
  allBankImagePaths.forEach((size: number): void => {
    report.totalBankImageBytes += size;
    report.totalBankImageCount += 1;
  });

  // 学习数据 JSON（口径同 QuizRepository.persist）
  report.wrongBookBytes = utf8Bytes(JSON.stringify(
    repo.wrongBook.map((e: WrongQuestionEntry): Object => wrongEntryToJson(e))
  ));
  report.favoritesBytes = utf8Bytes(JSON.stringify(
    repo.favoriteQuestions.map((e: FavoriteQuestionEntry): Object => favoriteEntryToJson(e))
  ));
  report.slashedBytes = utf8Bytes(JSON.stringify(
    repo.slashedQuestions.map((e: SlashedQuestionEntry): Object => slashedEntryToJson(e))
  ));
  report.pendingNotesBytes = utf8Bytes(JSON.stringify(repo.pendingNotes));
  report.studyRecordsBytes = utf8Bytes(JSON.stringify(
    repo.studyRecords.map((r: StudyRecord): Object => studyRecordToJson(r))
  ));
  const activeSnapshot = repo.practice.snapshot();
  report.practiceSavedBytes = utf8Bytes(JSON.stringify(activeSnapshot)) +
    utf8Bytes(JSON.stringify(repo.savedPractices)) +
    utf8Bytes(JSON.stringify(repo.deferredPracticeSession)) +
    utf8Bytes(JSON.stringify(repo.completedPracticeIds)) +
    utf8Bytes(JSON.stringify(repo.practiceSequentialProgress));
  report.practiceSnapshotCount = (repo.practice.questions.length > 0 ? 1 : 0) +
    (snapshotSessionId(repo.deferredPracticeSession).length > 0 ? 1 : 0) +
    repo.savedPractices.length;

  // 引用集合（磁盘 state.json + pre-cloud.json + 内存全量，任一存档存在却读失败则禁用无主清理）
  const statePath = normalizePath(`${filesDir}/${STATE_JSON_REL}`);
  const preCloudPath = normalizePath(`${filesDir}/${PRE_CLOUD_JSON_REL}`);
  let diskState: Record<string, Object> | null = null;
  let diskPreCloud: Record<string, Object> | null = null;
  if (await safeAccess(statePath)) {
    diskState = FileStore.readJson(filesDir, STATE_JSON_REL);
    if (diskState === null) {
      report.orphanUnavailable = true;
    }
  }
  if (await safeAccess(preCloudPath)) {
    diskPreCloud = FileStore.readJson(filesDir, PRE_CLOUD_JSON_REL);
    if (diskPreCloud === null) {
      report.orphanUnavailable = true;
    }
  }

  let referenced = new Set<string>();
  try {
    const sources: Object[] = [
      repo.banks,
      repo.wrongBook,
      repo.favoriteQuestions,
      repo.studyRecords,
      repo.savedPractices,
      repo.deferredPracticeSession,
      activeSnapshot
    ];
    if (diskState !== null) {
      sources.push(diskState);
    }
    if (diskPreCloud !== null) {
      sources.push(diskPreCloud);
    }
    referenced = collectImagePaths(sources);
  } catch (_err) {
    report.orphanUnavailable = true;
  }

  if (!report.orphanUnavailable) {
    referenced.forEach((normPath: string): void => {
      if (!allBankImagePaths.has(normPath)) {
        const size = assetSizeByPath.get(normPath);
        if (size !== undefined) {
          report.studyExtraImageBytes += size;
          report.studyExtraImageCount += 1;
        }
      }
    });
    const orphans = pickOrphans(nonTempAssetFiles, referenced, now, ORPHAN_GRACE_MS);
    report.orphanImageBytes = sumSizes(orphans);
    report.orphanImageCount = orphans.length;
    report.orphanPaths = orphans.map((f: StorageFile): string => f.path);
  }

  report.studyDataTotalBytes = report.wrongBookBytes +
    report.favoritesBytes +
    report.slashedBytes +
    report.pendingNotesBytes +
    report.studyRecordsBytes +
    report.practiceSavedBytes +
    report.studyExtraImageBytes;
  report.banksSectionBytes = report.totalBankContentBytes +
    report.totalBankImageBytes +
    report.studyDataTotalBytes;

  const tempScan = await scanTempTargets(context, allAssetFiles, now);
  report.tempBytes = sumSizes(tempScan.files);
  report.tempFileCount = tempScan.files.length;
  report.tempFilePaths = tempScan.files.map((f: StorageFile): string => f.path);
  report.tempDirPaths = tempScan.dirPaths;

  report.cacheSectionBytes = report.clearableCacheBytes();
  report.otherBytes = report.bundleStatsAvailable
    ? Math.max(0, report.dataBytes - report.banksSectionBytes - report.cacheSectionBytes)
    : 0;

  return report;
}

export async function removeFiles(paths: string[]): Promise<number> {
  let failures = 0;
  for (const path of paths) {
    try {
      if (!(await safeAccess(path))) {
        continue;
      }
      const st = await safeStat(path);
      if (st === null) {
        continue;
      }
      if (st.isDirectory()) {
        await fileIo.rmdir(path);
      } else {
        await fileIo.unlink(path);
      }
    } catch (_err) {
      failures += 1;
    }
  }
  return failures;
}

async function pruneEmptySubdirs(root: string, now: number, graceMs: number): Promise<void> {
  const cleanRoot = normalizePath(root);
  if (!(await safeAccess(cleanRoot))) {
    return;
  }
  let entries: string[] = [];
  try {
    entries = await fileIo.listFile(cleanRoot);
  } catch (_err) {
    return;
  }
  for (const name of entries) {
    const sub = `${cleanRoot}/${name}`;
    const st = await safeStat(sub);
    if (st === null || !st.isDirectory()) {
      continue;
    }
    await pruneEmptySubdirs(sub, now, graceMs);
    try {
      const remaining = await fileIo.listFile(sub);
      if (remaining.length === 0 && now - st.mtime * 1000 >= graceMs) {
        await fileIo.rmdir(sub);
      }
    } catch (_err) {
      // best-effort
    }
  }
}

export async function clearDirContents(dir: string): Promise<number> {
  const clean = normalizePath(dir);
  if (clean.length === 0 || !(await safeAccess(clean))) {
    return 0;
  }
  let entries: string[] = [];
  try {
    entries = await fileIo.listFile(clean);
  } catch (_err) {
    return 1;
  }
  let failures = 0;
  for (const name of entries) {
    const child = `${clean}/${name}`;
    try {
      const st = await safeStat(child);
      if (st === null) {
        continue;
      }
      if (st.isDirectory()) {
        await fileIo.rmdir(child);
      } else {
        await fileIo.unlink(child);
      }
    } catch (_err) {
      failures += 1;
    }
  }
  return failures;
}

export async function clearSingleQuestionAiCache(filesDir: string): Promise<number> {
  AiSingleQuestionCache.clearAll(filesDir);
  const path = normalizePath(`${filesDir}/${SINGLE_QUESTION_AI_CACHE_FILE}`);
  return await removeFiles([path]);
}

export async function clearOrphanImages(filesDir: string, orphanPaths: string[]): Promise<number> {
  const failures = await removeFiles(orphanPaths);
  await pruneEmptySubdirs(`${filesDir}/question_assets`, Date.now(), ORPHAN_GRACE_MS);
  return failures;
}

export async function clearTempTargets(filePaths: string[], dirPaths: string[]): Promise<number> {
  let failures = await removeFiles(filePaths);
  for (const dir of dirPaths) {
    try {
      if (await safeAccess(dir)) {
        await fileIo.rmdir(dir);
      }
    } catch (_err) {
      failures += 1;
    }
  }
  return failures;
}

export async function clearSystemCaches(context: common.UIAbilityContext): Promise<number> {
  const dirs = uniqueDirs([context.cacheDir, context.getApplicationContext().cacheDir]);
  let failures = 0;
  for (const dir of dirs) {
    failures += await clearDirContents(dir);
  }
  return failures;
}
