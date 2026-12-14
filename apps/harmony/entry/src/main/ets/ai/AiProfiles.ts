// 只有 AiProfile 进入配置文件。AiConnection 是单次请求或整批任务的快照。
export class AiProfile {
  id: string = '';
  name: string = '';
  provider: string = 'DeepSeek';
  baseUrl: string = '';
  model: string = '';
  thinking: string = 'default';
  keyRef: string = '';
}

export class AiConnection {
  provider: string;
  baseUrl: string;
  model: string;
  thinking: string;
  key: string;

  constructor(profile: AiProfile, key: string) {
    this.provider = profile.provider;
    this.baseUrl = profile.baseUrl.trim();
    this.model = profile.model.trim();
    this.thinking = profile.thinking;
    this.key = key.trim();
  }
}

export function aiOrigin(address: string): string {
  const match = /^https:\/\/([^\s/?#@\\]+)(?:\/[^\s?#\\]*)?$/i.exec(address.trim());
  return match === null ? '' : match[1].toLowerCase();
}

export class AiProfileData {
  activeId: string = '';
  profiles: AiProfile[] = [];
  retired: string[] = [];
}

export interface AiProfileStorage {
  write: (data: string) => boolean;
  add: (key: string) => string;
  read: (ref: string) => string;
  remove: (ref: string) => void;
  id: () => string;
}

export class AiProfileBook {
  data: AiProfileData = new AiProfileData();
  connection: AiConnection = new AiConnection(new AiProfile(), '');
  warning: string = '';
  private io: AiProfileStorage;
  private blocked = false;

  constructor(io: AiProfileStorage) {
    this.io = io;
  }

  current(): AiProfile {
    return this.data.profiles.find((p: AiProfile): boolean => p.id === this.data.activeId) ?? new AiProfile();
  }

  // 文件损坏时拒绝用空配置覆盖。迁移失败时旧设置仍可用，下次启动重试。
  load(raw: string | null, legacy: AiProfile, key: string): boolean {
    if (raw === null) {
      if (!legacy.baseUrl && !legacy.model && !key) { return false; }
      try {
        this.save(legacy, key);
        return true;
      } catch (_) {
        this.data.profiles = [legacy];
        this.connection = new AiConnection(legacy, key);
        this.warning = '旧配置迁移失败，已保留原设置。请重启后重试。';
        this.blocked = true;
        return false;
      }
    }
    try {
      const parsed = JSON.parse(raw) as AiProfileData;
      if (!Array.isArray(parsed.profiles) || !Array.isArray(parsed.retired) ||
        parsed.retired.some((ref: string): boolean => typeof ref !== 'string' || !ref) ||
        typeof parsed.activeId !== 'string' || parsed.profiles.some((p: AiProfile): boolean =>
          !p || !p.id || [p.id, p.name, p.provider, p.model, p.baseUrl, p.thinking, p.keyRef]
            .some((s: string): boolean => typeof s !== 'string')) ||
        (parsed.profiles.length > 0 && !parsed.profiles.some((p: AiProfile): boolean => p.id === parsed.activeId))) {
        throw new Error();
      }
      this.data = parsed;
    } catch (_) {
      this.blocked = true;
      this.warning = '无法读取 AI 配置，已停止写入。';
      return false;
    }
    this.cleanup();
    const p = this.current();
    try {
      this.connection = this.resolve(p);
    } catch (_) {
      this.connection = new AiConnection(p, '');
      this.warning = '无法读取当前密钥，请重新填写。';
      return false;
    }
    return true;
  }

  private resolve(p: AiProfile): AiConnection {
    return new AiConnection(p, p.keyRef ? this.io.read(p.keyRef) : '');
  }

  private cleanup(): void {
    if (!this.data.retired.length) { return; }
    this.data.retired = this.data.retired.filter((ref: string): boolean => {
      if (this.data.profiles.some((p: AiProfile): boolean => p.keyRef === ref)) { return false; }
      try { this.io.remove(ref); return false; } catch (_) { return true; }
    });
    if (this.data.retired.length) { this.warning = '部分旧密钥暂未移除，下次启动会重试。'; }
    // 旧引用已随主文件落盘，清理结果未能回写时下次重复移除即可。
    try { this.io.write(JSON.stringify(this.data)); } catch (_) {}
  }

  private commit(profiles: AiProfile[], activeId: string, conn: AiConnection): void {
    if (this.blocked) { throw new Error(this.warning); }
    const next = new AiProfileData();
    next.profiles = profiles;
    next.activeId = activeId;
    next.retired = this.data.retired.slice();
    for (const prev of this.data.profiles) {
      if (prev.keyRef && !profiles.some((p: AiProfile): boolean => p.keyRef === prev.keyRef)) {
        next.retired.push(prev.keyRef);
      }
    }
    if (!this.io.write(JSON.stringify(next))) { throw new Error('配置保存失败，原配置未变。'); }
    this.data = next;
    this.connection = conn;
    this.warning = '';
    this.cleanup();
  }

  save(draft: AiProfile, key: string): void {
    if (this.blocked) { throw new Error(this.warning); }
    const p = new AiProfile();
    // 仅复制配置元数据，避免将请求密钥写入配置文件。
    p.id = draft.id || this.io.id();
    p.name = draft.name.trim() || draft.model.trim() || draft.provider;
    p.provider = draft.provider;
    p.baseUrl = draft.baseUrl.trim();
    p.model = draft.model.trim();
    p.thinking = draft.thinking;
    const profiles = this.data.profiles.slice();
    const index = profiles.findIndex((v: AiProfile): boolean => v.id === p.id);
    if (index < 0) { profiles.push(p); } else { profiles[index] = p; }
    const conn = new AiConnection(p, key);
    const reuse = index >= 0 && p.id === this.data.activeId && conn.key === this.connection.key &&
      p.provider === this.connection.provider && aiOrigin(p.baseUrl) === aiOrigin(this.connection.baseUrl);
    try {
      if (reuse && conn.key) {
        p.keyRef = this.current().keyRef;
      } else if (conn.key) {
        p.keyRef = this.io.add(conn.key);
        if (this.io.read(p.keyRef) !== conn.key) { throw new Error('密钥保存校验失败。'); }
      }
      this.commit(profiles, p.id, conn);
    } catch (err) {
      if (!reuse && p.keyRef) { this.io.remove(p.keyRef); }
      throw err as Error;
    }
  }

  select(id: string): void {
    const p = this.data.profiles.find((v: AiProfile): boolean => v.id === id);
    if (!p) { throw new Error('找不到所选配置。'); }
    this.commit(this.data.profiles, id, this.resolve(p));
  }

  remove(id: string, all: boolean = false): void {
    const next: AiProfile[] = all ? [] : this.data.profiles.filter((p: AiProfile): boolean => p.id !== id);
    const active = next.find((p: AiProfile): boolean => p.id === this.data.activeId) ?? next[0] ?? new AiProfile();
    this.commit(next, active.id, active.id === this.data.activeId ? this.connection : this.resolve(active));
  }
}
