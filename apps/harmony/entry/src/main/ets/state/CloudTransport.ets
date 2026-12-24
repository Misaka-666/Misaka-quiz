import { diagnostics } from './Diagnostics';
import { asset } from '@kit.AssetStoreKit';
import { util } from '@kit.ArkTS';
import { http } from '@kit.NetworkKit';
import { fileIo } from '@kit.CoreFileKit';
import { readBytes, digest, writeBytes } from './ImageFiles';
import { MAX_ASSET_BYTES, mapImagePaths, jsonRecord } from './PracticeData';
import { CloudAuthError, Journal, Batch, Page, Change } from './CloudCodec';

function credential(url: string, device: string): asset.AssetMap {
  const attrs: asset.AssetMap = new Map<asset.Tag, asset.Value>();
  attrs.set(asset.Tag.ALIAS, new util.TextEncoder().encodeInto('misaka.sync.' + url + '/' + device));
  return attrs;
}

function loadToken(url: string, device: string): string {
  try {
    const attrs = credential(url, device);
    attrs.set(asset.Tag.RETURN_TYPE, asset.ReturnType.ALL);
    const bytes = asset.querySync(attrs)[0].get(asset.Tag.SECRET) as Uint8Array;
    return util.TextDecoder.create('utf-8').decodeToString(bytes);
  } catch (_) { throw new CloudAuthError(); }
}

const SHA = /^[a-f0-9]{64}$/;

export class CloudTransport {
  private url: string;
  private device: string;
  private root: string;
  private cache: Map<string, string> = new Map<string, string>();
  private active: boolean = true;
  constructor(dir: string, j: Journal) {
    this.url = j.url;
    this.device = j.device;
    this.root = dir + '/question_assets/';
  }

  stop(remove: boolean): void {
    this.active = false;
    if (remove && this.device) {
      try { asset.removeSync(credential(this.url, this.device)); } catch (_) {}
    }
  }

  private async request(method: http.RequestMethod, path: string, body?: string | ArrayBuffer, session?: string, hasNotes: boolean = false): Promise<http.HttpResponse> {
    if (!this.active || !/^https:\/\/[a-zA-Z0-9.-]+(:[0-9]{1,5})?$/.test(this.url) || this.url.length > 160) {
      throw new Error('请输入 HTTPS 域名');
    }
    const header: Record<string, string> = {};
    const binary = path.startsWith('images/');
    if (path !== 'login') { header['Authorization'] = 'Bearer ' + (session ?? loadToken(this.url, this.device)); }
    header['Content-Type'] = binary ? 'application/octet-stream' : 'application/json';
    const client = http.createHttp();
    try {
      const opts: http.HttpRequestOptions = {
        method: method, header: header, usingCache: false, maxRedirects: 0,
        maxLimit: 64 * 1024 * 1024, connectTimeout: 10000, readTimeout: 60000,
        expectDataType: binary ? http.HttpDataType.ARRAY_BUFFER : http.HttpDataType.STRING
      };
      if (body !== undefined) { opts.extraData = body; }
      let response: http.HttpResponse;
      try { response = await client.request(this.url + '/v1/' + path, opts); }
      catch (_) {
        if (path === 'commit' || path.startsWith('pull?')) {
          diagnostics.record(path === 'commit' ? '推送' : '拉取', '网络异常');
        }
        throw new Error('无法连接服务器');
      }
      const code = response.responseCode;
      if ((path === 'commit' || path.startsWith('pull?')) && code >= 300) {
        diagnostics.record(path === 'commit' ? '推送' : '拉取',
          code === 409 && path === 'commit' ? '等待' : 'HTTP 异常', code);
      }
      if (code === 401) {
        if (path === 'login') { throw new Error('账号或密码错误'); }
        throw new CloudAuthError();
      }
      if (code === 429) { throw new Error('尝试过于频繁，请 60 秒后重试'); }
      if (code === 400 && hasNotes) { throw new Error('服务器拒绝笔记同步，请升级同步服务后重试'); }
      if (code === 413) { throw new Error('单次同步数据过大'); }
      if (code === 409 && path !== 'commit') { throw new Error('服务器版本回退，请检查备份'); }
      if (code === 409 && path === 'commit' || code === 404 && method === http.RequestMethod.HEAD) { return response; }
      if (code < 200 || code >= 300) { throw new Error('服务器错误 ' + code); }
      return response;
    } finally { client.destroy(); }
  }

  async login(j: Journal, username: string, password: string): Promise<boolean> {
    const response = await this.request(http.RequestMethod.POST, 'login',
      JSON.stringify({ 'Username': username, 'Password': password }));
    const data = jsonRecord(JSON.parse(response.result as string) as Object);
    const token = String(data['Token']);
    const id = String(data['Device']);
    const user = String(data['UserID']);
    if (!SHA.test(token) || !/^[a-f0-9]{16}$/.test(id) || !/^[a-f0-9]{32}$/.test(user) ||
      data['Username'] !== username) { throw new Error('登录响应无效'); }
    const attrs = credential(this.url, id);
    attrs.set(asset.Tag.SECRET, new util.TextEncoder().encodeInto(token));
    attrs.set(asset.Tag.SYNC_TYPE, asset.SyncType.NEVER);
    try { asset.addSync(attrs); } catch (_) {
      this.request(http.RequestMethod.POST, 'logout', undefined, token).catch((): void => {});
      throw new Error('无法安全保存设备凭证');
    }
    this.device = id;
    j.device = id;
    j.username = username;
    j.userId = user;
    return data['LegacyOwner'] === true;
  }

  async logout(): Promise<boolean> {
    try {
      const token = loadToken(this.url, this.device);
      const pending = this.request(http.RequestMethod.POST, 'logout', undefined, token);
      this.stop(true);
      await pending;
      return true;
    } catch (err) {
      return err instanceof CloudAuthError;
    } finally { if (this.active) { this.stop(true); } }
  }

  private async upload(path: string): Promise<string> {
    if (!path.startsWith(this.root) || path.includes('\\') || path.split('/').some((p: string): boolean => p === '.' || p === '..')) {
      throw new Error('题图路径无效');
    }
    const cached = this.cache.get(path);
    if (cached) { return cached; }
    const bytes = await readBytes(path, MAX_ASSET_BYTES);
    const name = await digest(bytes);
    const target = 'images/' + name;
    const check = await this.request(http.RequestMethod.HEAD, target);
    if (check.responseCode === 404) { await this.request(http.RequestMethod.PUT, target, bytes.slice().buffer as ArrayBuffer); }
    this.cache.set(path, name);
    return name;
  }

  private async download(name: string): Promise<string> {
    if (!SHA.test(name)) { throw new Error('题图编号无效'); }
    const dir = this.root + 'cloud';
    const path = dir + '/' + name;
    if (fileIo.accessSync(path)) {
      try { if (await digest(await readBytes(path, MAX_ASSET_BYTES)) === name) { return path; } } catch (_) {}
    }
    const response = await this.request(http.RequestMethod.GET, 'images/' + name);
    if (!this.active) { throw new Error('同步已停止'); }
    const bytes = new Uint8Array(response.result as ArrayBuffer);
    if (bytes.length === 0 || bytes.length > MAX_ASSET_BYTES || await digest(bytes) !== name) { throw new Error('题图校验失败'); }
    if (!fileIo.accessSync(dir)) { await fileIo.mkdir(dir, true); }
    const file = await fileIo.open(path + '.tmp', fileIo.OpenMode.CREATE | fileIo.OpenMode.READ_WRITE | fileIo.OpenMode.TRUNC);
    try { await writeBytes(file.fd, bytes); } finally { await fileIo.close(file); }
    await fileIo.rename(path + '.tmp', path);
    this.cache.set(path, name);
    return path;
  }

  private async images(rows: Change[], send: boolean): Promise<Change[]> {
    const paths = new Set<string>();
    mapImagePaths(rows, (p: string): string => { paths.add(p); return p; });
    const mapped = new Map<string, string>();
    for (const p of paths) { mapped.set(p, send ? await this.upload(p) : await this.download(p)); }
    return mapImagePaths(rows, (p: string): string => mapped.get(p) as string) as Change[];
  }

  async push(batch: Batch): Promise<number> {
    const out = new Batch();
    out.ID = batch.ID;
    out.Base = batch.Base;
    out.Changes = await this.images(batch.Changes, true);
    const hasNotes = batch.Changes.some((change: Change): boolean => change.Key.startsWith('note:'));
    const res = await this.request(http.RequestMethod.POST, 'commit', JSON.stringify(out), undefined, hasNotes);
    if (res.responseCode === 409) { return -1; }
    const data = jsonRecord(JSON.parse(res.result as string) as Object);
    if (data['ID'] !== batch.ID) { diagnostics.record('推送', '回执不符'); throw new Error('同步回执不匹配'); }
    return Number(data['Version']);
  }

  async pull(cursor: number): Promise<Page> {
    const res = await this.request(http.RequestMethod.GET, 'pull?since=' + cursor);
    const page = JSON.parse(res.result as string) as Page;
    page.Changes = await this.images(page.Changes, false);
    return page;
  }
}
