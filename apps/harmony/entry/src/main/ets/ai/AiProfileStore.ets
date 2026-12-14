import { asset } from '@kit.AssetStoreKit';
import { util } from '@kit.ArkTS';
import { fileIo } from '@kit.CoreFileKit';
import { BusinessError } from '@kit.BasicServicesKit';
import { AppSettings, KEY_AI_API_KEY, KEY_AI_API_BASE_URL, KEY_AI_MODEL_NAME, KEY_AI_PROVIDER,
  KEY_AI_THINKING_LEVEL } from '../state/AppSettings';
import { SettingsStore } from '../state/SettingsStore';
import { FileStore } from '../state/FileStore';
import { AiProfile, AiProfileBook, AiProfileStorage } from './AiProfiles';

const PROFILE_FILE = 'misaka/ai_profiles.json';

function assetQuery(ref: string): asset.AssetMap {
  const query: asset.AssetMap = new Map<asset.Tag, asset.Value>();
  query.set(asset.Tag.ALIAS, new util.TextEncoder().encodeInto('misaka.ai.' + ref));
  return query;
}

export function createProfileBook(dir: string): AiProfileBook {
  const io: AiProfileStorage = {
    id: (): string => util.generateRandomUUID(true),
    write: (data: string): boolean => dir.length > 0 && FileStore.writeTextAtomic(dir, PROFILE_FILE, data),
    add: (key: string): string => {
      const ref = util.generateRandomUUID(true);
      const attrs = assetQuery(ref);
      attrs.set(asset.Tag.SECRET, new util.TextEncoder().encodeInto(key));
      attrs.set(asset.Tag.SYNC_TYPE, asset.SyncType.NEVER);
      try { asset.addSync(attrs); } catch (_) { throw new Error('系统未能安全保存密钥，请重试。'); }
      return ref;
    },
    read: (ref: string): string => {
      try {
        const query = assetQuery(ref);
        query.set(asset.Tag.RETURN_TYPE, asset.ReturnType.ALL);
        const bytes = asset.querySync(query)[0].get(asset.Tag.SECRET) as Uint8Array;
        if (bytes.length > 0) { return util.TextDecoder.create('utf-8').decodeToString(bytes); }
      } catch (_) {}
      throw new Error('无法读取密钥，请在 AI 设置中重新填写。');
    },
    remove: (ref: string): void => {
      try { asset.removeSync(assetQuery(ref)); } catch (err) {
        if ((err as BusinessError).code !== asset.ErrorCode.NOT_FOUND) { throw new Error('移除密钥失败。'); }
      }
    }
  };
  return new AiProfileBook(io);
}

export function loadProfileBook(dir: string, s: AppSettings): AiProfileBook {
  const book = createProfileBook(dir);
  const legacy = new AiProfile();
  legacy.provider = s.aiProvider;
  legacy.baseUrl = s.aiApiBaseUrl;
  legacy.model = s.aiModelName;
  legacy.thinking = s.aiThinkingLevel;
  let raw: string | null = '';
  try {
    raw = fileIo.accessSync(dir + '/' + PROFILE_FILE) ? (FileStore.readText(dir, PROFILE_FILE) ?? '') : null;
  } catch (_) {
    // 读取失败与从未保存分开处理。
  }
  const migrated = book.load(raw, legacy, s.aiApiKey);
  if (migrated && (s.aiApiKey || legacy.baseUrl || legacy.model)) {
    clearLegacy().catch((): void => { book.warning = '旧配置清理失败，下次启动将重试。'; });
  }
  s.aiApiKey = '';
  return book;
}

async function clearLegacy(): Promise<void> {
  for (const key of [KEY_AI_API_KEY, KEY_AI_API_BASE_URL, KEY_AI_MODEL_NAME, KEY_AI_PROVIDER, KEY_AI_THINKING_LEVEL]) {
    await SettingsStore.put(key, '');
  }
}
