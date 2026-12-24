(function(globalObj) {
  "use strict";

  const DB_NAME = 'misaka_quiz_web_db';
  const DB_VERSION = 1;
  const STORE_KV = 'kv';
  const STORE_ASSETS = 'assets';
  const KEY_MAIN_STATE = 'main_state';
  const KEY_DIAG_SLOT_0 = 'diag_log_slot_0';
  const KEY_DIAG_SLOT_1 = 'diag_log_slot_1';
  let storageTelemetryHook = null;
  let changeCounter = 0;
  let pendingChangeStart = 0;
  let pendingChangeEnd = 0;

  function setStorageTelemetryHook(fn) {
    storageTelemetryHook = typeof fn === 'function' ? fn : null;
  }

  function emitStorageTelemetry(event, result, a = 0, b = 0) {
    if (!storageTelemetryHook) return;
    try { storageTelemetryHook(event, result, a, b); } catch (_) {}
  }

  const LS_PRIMARY_KEY = 'misaka_quiz_state_v28_4_c1';
  const LS_LEGACY_KEYS = ['shiroha_quiz_state_v28_4_c1'];
  const LS_MIGRATED_KEY = 'misaka_quiz_idb_migrated_v1';
  const LS_CLEAR_KEYS = [
    LS_PRIMARY_KEY,
    'shiroha_quiz_state_v28_4_c1',
    LS_MIGRATED_KEY,
    'shiroha_quiz_state',
    'misaka_quiz_state',
    'uquiz_state_v8_c1'
  ];

  const ZIP_MAX_ENTRIES = 1200;
  const ZIP_MAX_ENTRY_BYTES = 80 * 1024 * 1024;
  const ZIP_MAX_TOTAL_BYTES = 160 * 1024 * 1024;

  const textEncoder = new TextEncoder();
  const textDecoder = new TextDecoder('utf-8');

  let db = null;
  let ready = false;
  let fallbackMode = false;
  let saveTimer = null;
  let pendingStateRef = null;
  let listenersBound = false;
  let writeChain = Promise.resolve();

  const memKv = new Map();
  const memAssets = new Map(); // id -> record
  const shaIndex = new Map();  // sha256 -> id

  const CRC32_TABLE = (function buildCrc32Table() {
    const table = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let j = 0; j < 8; j++) {
        c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      }
      table[i] = c >>> 0;
    }
    return table;
  })();

  function crc32(bytes) {
    let crc = 0xFFFFFFFF;
    for (let i = 0; i < bytes.length; i++) {
      crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
    }
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }

  function safeClone(value) {
    if (value === undefined) return null;
    return JSON.parse(JSON.stringify(value));
  }

  function toAlignedUint8(bytes) {
    if (!bytes) return new Uint8Array(0);
    if (bytes instanceof Uint8Array) {
      return (bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength)
        ? bytes
        : bytes.slice();
    }
    if (bytes instanceof ArrayBuffer) {
      return new Uint8Array(bytes.slice(0));
    }
    if (ArrayBuffer.isView(bytes)) {
      return new Uint8Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
    }
    return new Uint8Array(bytes);
  }

  function uint8ToBase64(u8) {
    const bytes = toAlignedUint8(u8);
    if (typeof Buffer !== 'undefined' && typeof Buffer.from === 'function') {
      return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
    }
    let bin = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
  }

  async function computeSha256Hex(u8) {
    const aligned = toAlignedUint8(u8);
    if (globalObj.crypto && globalObj.crypto.subtle) {
      const digest = await globalObj.crypto.subtle.digest('SHA-256', aligned);
      const out = new Uint8Array(digest);
      let hex = '';
      for (let i = 0; i < out.length; i++) {
        hex += out[i].toString(16).padStart(2, '0');
      }
      return hex;
    }
    if (typeof require === 'function') {
      const nodeCrypto = require('node:crypto');
      return nodeCrypto.createHash('sha256').update(aligned).digest('hex');
    }
    throw new Error('当前运行环境不支持 SHA-256 摘要计算');
  }

  function hasLocalStorage() {
    try {
      return typeof globalObj.localStorage !== 'undefined' && globalObj.localStorage !== null;
    } catch (_) {
      return false;
    }
  }

  function openIdb() {
    return new Promise((resolve, reject) => {
      if (typeof globalObj.indexedDB === 'undefined' || !globalObj.indexedDB) {
        reject(new Error('IndexedDB unavailable'));
        return;
      }
      let req;
      try {
        req = globalObj.indexedDB.open(DB_NAME, DB_VERSION);
      } catch (err) {
        reject(err);
        return;
      }
      req.onupgradeneeded = () => {
        const database = req.result;
        if (!database.objectStoreNames.contains(STORE_KV)) {
          database.createObjectStore(STORE_KV);
        }
        if (!database.objectStoreNames.contains(STORE_ASSETS)) {
          const assetStore = database.createObjectStore(STORE_ASSETS, { keyPath: 'id' });
          assetStore.createIndex('sha256', 'sha256', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
      req.onblocked = () => reject(new Error('IndexedDB blocked'));
    });
  }

  function idbTx(storeName, mode, runner) {
    return new Promise((resolve, reject) => {
      if (!db) {
        reject(new Error('DB not open'));
        return;
      }
      try {
        const tx = db.transaction(storeName, mode);
        const store = tx.objectStore(storeName);
        const req = runner(store);
        let settled = false;
        tx.oncomplete = () => {
          if (!settled) {
            settled = true;
            resolve(req ? req.result : undefined);
          }
        };
        tx.onerror = () => {
          if (!settled) {
            settled = true;
            reject(tx.error || new Error('IndexedDB transaction failed'));
          }
        };
        tx.onabort = () => {
          if (!settled) {
            settled = true;
            reject(tx.error || new Error('IndexedDB transaction aborted'));
          }
        };
      } catch (err) {
        reject(err);
      }
    });
  }

  function writeMainState(snapshot, changeFrom = 0, changeTo = 0) {
    memKv.set(KEY_MAIN_STATE, snapshot);
    if (fallbackMode || !db) {
      if (hasLocalStorage()) {
        try {
          globalObj.localStorage.setItem(LS_PRIMARY_KEY, JSON.stringify(snapshot));
          emitStorageTelemetry('本机保存', '完成', changeFrom, changeTo);
        } catch (_) {
          emitStorageTelemetry('本机保存', '写入失败', changeFrom, changeTo);
        }
      } else {
        emitStorageTelemetry('本机保存', '完成', changeFrom, changeTo);
      }
      return Promise.resolve();
    }
    writeChain = writeChain.then(async () => {
      await idbTx(STORE_KV, 'readwrite', store => store.put(snapshot, KEY_MAIN_STATE));
      emitStorageTelemetry('本机保存', '完成', changeFrom, changeTo);
    }).catch(() => {
      emitStorageTelemetry('本机保存', '写入失败', changeFrom, changeTo);
      if (hasLocalStorage()) {
        try {
          globalObj.localStorage.setItem(LS_PRIMARY_KEY, JSON.stringify(snapshot));
        } catch (_) {}
      }
    });
    return writeChain;
  }

  function flushSave() {
    if (saveTimer !== null) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    if (!pendingStateRef) return writeChain;
    const ref = pendingStateRef;
    const from = pendingChangeStart;
    const to = pendingChangeEnd;
    pendingStateRef = null;
    pendingChangeStart = 0;
    pendingChangeEnd = 0;
    return writeMainState(safeClone(ref), from, to);
  }

  function bindLifecycleFlush() {
    if (listenersBound) return;
    listenersBound = true;
    if (typeof globalObj.addEventListener === 'function') {
      globalObj.addEventListener('pagehide', () => { flushSave(); });
    }
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') {
          flushSave();
        }
      });
    }
  }

  async function boot(targetStateObj, onReadyCallback) {
    try {
      db = await openIdb();
      fallbackMode = false;
    } catch (_) {
      db = null;
      fallbackMode = true;
    }

    let savedMain = null;
    let readFailed = false;
    if (!fallbackMode && db) {
      try {
        savedMain = await idbTx(STORE_KV, 'readonly', store => store.get(KEY_MAIN_STATE));
      } catch (_) {
        savedMain = null;
        readFailed = true;
      }
    }

    if (savedMain && typeof savedMain === 'object' && !Array.isArray(savedMain)) {
      emitStorageTelemetry('读取存档', '完成');
      memKv.set(KEY_MAIN_STATE, savedMain);
      if (targetStateObj && typeof targetStateObj === 'object') {
        for (const k of Object.keys(targetStateObj)) {
          delete targetStateObj[k];
        }
        Object.assign(targetStateObj, savedMain);
      }
    } else if (targetStateObj && typeof targetStateObj === 'object') {
      let hasLegacyLs = false;
      if (hasLocalStorage()) {
        hasLegacyLs = !!(globalObj.localStorage.getItem(LS_PRIMARY_KEY) ||
          LS_LEGACY_KEYS.some(k => !!globalObj.localStorage.getItem(k)));
      }
      if (hasLegacyLs) {
        const snapshot = safeClone(targetStateObj);
        await writeMainState(snapshot);
        if (hasLocalStorage()) {
          try { globalObj.localStorage.setItem(LS_MIGRATED_KEY, '1'); } catch (_) {}
        }
        emitStorageTelemetry('读取存档', '完成');
      } else {
        emitStorageTelemetry('读取存档', readFailed ? '读取失败' : '无存档');
      }
    }

    if (!fallbackMode && db) {
      try {
        const allAssets = await idbTx(STORE_ASSETS, 'readonly', store => store.getAll());
        if (Array.isArray(allAssets)) {
          memAssets.clear();
          shaIndex.clear();
          for (const item of allAssets) {
            if (item && item.id) {
              memAssets.set(item.id, item);
              if (item.sha256) shaIndex.set(item.sha256, item.id);
            }
          }
        }
      } catch (_) {}
    }

    ready = true;
    bindLifecycleFlush();
    if (typeof onReadyCallback === 'function') {
      onReadyCallback();
    }
    return targetStateObj;
  }

  function isReady() {
    return ready;
  }

  function scheduleSave(stateObj, immediate = false) {
    pendingStateRef = stateObj;
    const nextId = ++changeCounter;
    if (!pendingChangeStart) pendingChangeStart = nextId;
    pendingChangeEnd = nextId;
    if (saveTimer !== null) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    if (immediate) {
      return flushSave();
    }
    saveTimer = setTimeout(() => {
      saveTimer = null;
      flushSave();
    }, 250);
    return writeChain;
  }

  async function getKv(key, fallback = null) {
    const k = String(key);
    if (!fallbackMode && db) {
      try {
        const val = await idbTx(STORE_KV, 'readonly', store => store.get(k));
        if (val !== undefined) {
          memKv.set(k, val);
          return val;
        }
        return fallback;
      } catch (_) {}
    }
    return memKv.has(k) ? memKv.get(k) : fallback;
  }

  async function setKv(key, value) {
    const k = String(key);
    const cloned = safeClone(value);
    memKv.set(k, cloned);
    if (!fallbackMode && db) {
      try {
        await idbTx(STORE_KV, 'readwrite', store => store.put(cloned, k));
      } catch (_) {}
    }
    return cloned;
  }

  async function deleteKv(key) {
    const k = String(key);
    memKv.delete(k);
    if (!fallbackMode && db) {
      try {
        await idbTx(STORE_KV, 'readwrite', store => store.delete(k));
      } catch (_) {}
    }
  }

  async function listAllKvEntries() {
    if (!fallbackMode && db) {
      try {
        return await new Promise((resolve, reject) => {
          const tx = db.transaction(STORE_KV, 'readonly');
          const store = tx.objectStore(STORE_KV);
          const out = [];
          const req = store.openCursor();
          req.onsuccess = () => {
            const cursor = req.result;
            if (!cursor) { resolve(out); return; }
            const k = String(cursor.key);
            memKv.set(k, cursor.value);
            out.push({ key: k, value: cursor.value });
            cursor.continue();
          };
          req.onerror = () => reject(req.error || new Error('KV cursor failed'));
        });
      } catch (_) {}
    }
    const out = [];
    for (const [key, value] of memKv.entries()) {
      out.push({ key, value });
    }
    return out;
  }

  async function listAllAssets() {
    if (!fallbackMode && db) {
      try {
        const all = await idbTx(STORE_ASSETS, 'readonly', store => store.getAll());
        if (Array.isArray(all)) {
          memAssets.clear();
          shaIndex.clear();
          for (const rec of all) {
            if (rec && rec.id) {
              memAssets.set(rec.id, rec);
              if (rec.sha256) shaIndex.set(rec.sha256, rec.id);
            }
          }
        }
      } catch (_) {}
    }
    const out = [];
    for (const rec of memAssets.values()) {
      if (!rec || !rec.id) continue;
      const bytes = rec.bytes ? toAlignedUint8(rec.bytes) : new Uint8Array(0);
      out.push({
        id: String(rec.id),
        sha256: String(rec.sha256 || ''),
        mime: String(rec.mime || 'image/png'),
        byteLength: bytes.byteLength,
        sourceName: String(rec.sourceName || rec.id),
        updatedAt: Number(rec.updatedAt || 0)
      });
    }
    return out;
  }

  async function deleteAssetById(id) {
    const cleanId = String(id || '').trim();
    if (!cleanId) return false;
    const prev = memAssets.get(cleanId);
    memAssets.delete(cleanId);
    if (prev && prev.sha256 && shaIndex.get(prev.sha256) === cleanId) {
      shaIndex.delete(prev.sha256);
    }
    if (!fallbackMode && db) {
      try {
        await idbTx(STORE_ASSETS, 'readwrite', store => store.delete(cleanId));
      } catch (_) {}
    }
    return true;
  }

  async function getBrowserStorageEstimate() {
    try {
      if (globalObj.navigator && globalObj.navigator.storage && typeof globalObj.navigator.storage.estimate === 'function') {
        const est = await globalObj.navigator.storage.estimate();
        if (est && typeof est === 'object') {
          return {
            usage: Number.isFinite(Number(est.usage)) ? Number(est.usage) : 0,
            quota: Number.isFinite(Number(est.quota)) ? Number(est.quota) : 0
          };
        }
      }
    } catch (_) {}
    return null;
  }

  function createDiagnosticsLogDisk() {
    const slotKey = (slot) => (slot === 1 ? KEY_DIAG_SLOT_1 : KEY_DIAG_SLOT_0);
    return {
      async read(slot) {
        const v = await getKv(slotKey(slot), '');
        return typeof v === 'string' ? v : '';
      },
      async replace(slot, body) {
        const text = String(body || '');
        if (!text) {
          await deleteKv(slotKey(slot));
        } else {
          await setKv(slotKey(slot), text);
        }
      },
      async append(body) {
        const prev = await getKv(KEY_DIAG_SLOT_0, '');
        const next = (typeof prev === 'string' ? prev : '') + String(body || '');
        await setKv(KEY_DIAG_SLOT_0, next);
      },
      async rotate() {
        const cur = await getKv(KEY_DIAG_SLOT_0, '');
        const text = typeof cur === 'string' ? cur : '';
        if (text) await setKv(KEY_DIAG_SLOT_1, text);
        else await deleteKv(KEY_DIAG_SLOT_1);
        await deleteKv(KEY_DIAG_SLOT_0);
      }
    };
  }

  async function clearAll() {
    if (saveTimer !== null) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    pendingStateRef = null;
    memKv.clear();
    memAssets.clear();
    shaIndex.clear();
    if (!fallbackMode && db) {
      try {
        await idbTx(STORE_KV, 'readwrite', store => store.clear());
        await idbTx(STORE_ASSETS, 'readwrite', store => store.clear());
      } catch (_) {}
    }
    if (hasLocalStorage()) {
      for (const k of LS_CLEAR_KEYS) {
        try { globalObj.localStorage.removeItem(k); } catch (_) {}
      }
    }
  }

  async function putAssetBytes(bytes, mime = 'image/png', sourceName = 'image.png') {
    const u8 = toAlignedUint8(bytes);
    const cleanMime = String(mime || 'image/png').trim() || 'image/png';
    const sha256 = await computeSha256Hex(u8);
    const existingId = shaIndex.get(sha256);
    const id = existingId || ('asset_' + sha256.slice(0, 24));
    const record = {
      id,
      sha256,
      mime: cleanMime,
      bytes: u8,
      sourceName: String(sourceName || id).trim() || id,
      updatedAt: Date.now()
    };
    memAssets.set(id, record);
    shaIndex.set(sha256, id);
    if (!fallbackMode && db) {
      try {
        await idbTx(STORE_ASSETS, 'readwrite', store => store.put(record));
      } catch (_) {}
    }
    return {
      id,
      sha256,
      mime: cleanMime,
      bytes: u8,
      dataUrl: `data:${cleanMime};base64,${uint8ToBase64(u8)}`
    };
  }

  async function getAssetBytesBySha256(sha256) {
    const key = String(sha256 || '').trim().toLowerCase();
    if (!key) return null;
    const id = shaIndex.get(key);
    if (id && memAssets.has(id)) {
      const rec = memAssets.get(id);
      return rec && rec.bytes ? toAlignedUint8(rec.bytes) : null;
    }
    if (!fallbackMode && db) {
      try {
        const rec = await idbTx(STORE_ASSETS, 'readonly', store => store.index('sha256').get(key));
        if (rec && rec.bytes) {
          memAssets.set(rec.id, rec);
          shaIndex.set(key, rec.id);
          return toAlignedUint8(rec.bytes);
        }
      } catch (_) {}
    }
    return null;
  }

  function toDosTimeDate(dateObj) {
    const d = dateObj || new Date();
    const year = Math.max(1980, d.getFullYear());
    const dosTime = ((d.getHours() & 0x1F) << 11) | ((d.getMinutes() & 0x3F) << 5) | ((d.getSeconds() >> 1) & 0x1F);
    const dosDate = (((year - 1980) & 0x7F) << 9) | (((d.getMonth() + 1) & 0x0F) << 5) | (d.getDate() & 0x1F);
    return { dosTime, dosDate };
  }

  function buildZipBytes(entries) {
    const items = Array.isArray(entries) ? entries : [];
    if (items.length > 0xFFFF) {
      throw new Error('ZIP 条目数超出标准限制');
    }
    const { dosTime, dosDate } = toDosTimeDate(new Date());
    const localParts = [];
    const cdParts = [];
    let offset = 0;
    let cdSize = 0;

    for (const entry of items) {
      const nameStr = String(entry && entry.name || '').replace(/\\/g, '/').replace(/^\/+/, '');
      if (!nameStr) continue;
      const nameBytes = textEncoder.encode(nameStr);
      const rawBytes = typeof entry.bytes === 'string'
        ? textEncoder.encode(entry.bytes)
        : toAlignedUint8(entry.bytes);
      const crc = crc32(rawBytes);
      const size = rawBytes.length;

      // Local file header (30 bytes + name)
      const lfh = new Uint8Array(30 + nameBytes.length);
      const lv = new DataView(lfh.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);       // version needed
      lv.setUint16(6, 0x0800, true);   // UTF-8 filename flag (bit 11)
      lv.setUint16(8, 0, true);        // compression method 0 = STORE
      lv.setUint16(10, dosTime, true);
      lv.setUint16(12, dosDate, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, size, true);
      lv.setUint32(22, size, true);
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);
      lfh.set(nameBytes, 30);

      localParts.push(lfh, rawBytes);

      // Central directory header (46 bytes + name)
      const cdh = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(cdh.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);       // version made by
      cv.setUint16(6, 20, true);       // version needed
      cv.setUint16(8, 0x0800, true);   // UTF-8 filename flag
      cv.setUint16(10, 0, true);       // method STORE
      cv.setUint16(12, dosTime, true);
      cv.setUint16(14, dosDate, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, size, true);
      cv.setUint32(24, size, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);       // extra len
      cv.setUint16(32, 0, true);       // comment len
      cv.setUint16(34, 0, true);       // disk number
      cv.setUint16(36, 0, true);       // internal attrs
      cv.setUint32(38, 0, true);       // external attrs
      cv.setUint32(42, offset, true);  // local header offset
      cdh.set(nameBytes, 46);

      cdParts.push(cdh);
      offset += lfh.length + rawBytes.length;
      cdSize += cdh.length;
    }

    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, cdParts.length, true);
    ev.setUint16(10, cdParts.length, true);
    ev.setUint32(12, cdSize, true);
    ev.setUint32(16, offset, true);
    ev.setUint16(20, 0, true);

    const out = new Uint8Array(offset + cdSize + 22);
    let cursor = 0;
    for (const part of localParts) {
      out.set(part, cursor);
      cursor += part.length;
    }
    for (const part of cdParts) {
      out.set(part, cursor);
      cursor += part.length;
    }
    out.set(eocd, cursor);
    return out;
  }

  function isSafeZipPath(name) {
    if (!name || typeof name !== 'string') return false;
    const norm = name.replace(/\\/g, '/');
    if (norm.startsWith('/') || norm.includes('\0') || /^[A-Za-z]:/.test(norm)) return false;
    const parts = norm.split('/');
    return !parts.some(p => p === '..');
  }

  function decodeEntryName(nameBytes, flags) {
    const utf8 = textDecoder.decode(nameBytes).replace(/\\/g, '/').trim();
    if ((flags & 0x0800) !== 0 || (!utf8.includes('\uFFFD') && utf8)) {
      return utf8;
    }
    try {
      const gbk = new TextDecoder('gbk').decode(nameBytes).replace(/\\/g, '/').trim();
      if (gbk && !gbk.includes('\uFFFD')) return gbk;
    } catch (_) {}
    return utf8;
  }

  async function inflateRawBytes(compBytes) {
    if (typeof globalObj.DecompressionStream === 'function' && typeof Blob === 'function' && typeof Response === 'function') {
      try {
        const stream = new Blob([compBytes]).stream().pipeThrough(new globalObj.DecompressionStream('deflate-raw'));
        const ab = await new Response(stream).arrayBuffer();
        return new Uint8Array(ab);
      } catch (_) {}
    }
    if (typeof require === 'function') {
      const zlib = require('node:zlib');
      const inflated = zlib.inflateRawSync(compBytes);
      return new Uint8Array(inflated.buffer, inflated.byteOffset, inflated.byteLength);
    }
    throw new Error('当前环境不支持解压 DEFLATE ZIP 条目');
  }

  async function readZipArchive(arrayBuffer) {
    const bytes = toAlignedUint8(arrayBuffer);
    if (bytes.length < 22) {
      throw new Error('ZIP 文件过小或已损坏');
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let eocd = -1;
    for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 66000); i--) {
      if (view.getUint32(i, true) === 0x06054b50) {
        eocd = i;
        break;
      }
    }
    if (eocd < 0) {
      throw new Error('未找到 ZIP 目录结束标识');
    }
    const total = view.getUint16(eocd + 10, true);
    if (total > ZIP_MAX_ENTRIES) {
      throw new Error('ZIP 条目数量超过限制');
    }
    const cdOffset = view.getUint32(eocd + 16, true);
    let off = cdOffset;
    const entries = new Map();
    let totalUncompressed = 0;

    for (let i = 0; i < total; i++) {
      if (off < 0 || off + 46 > bytes.length) {
        throw new Error('ZIP 中央目录截断');
      }
      if (view.getUint32(off, true) !== 0x02014b50) {
        break;
      }
      const flags = view.getUint16(off + 8, true);
      const method = view.getUint16(off + 10, true);
      const compSize = view.getUint32(off + 20, true);
      const uncompSize = view.getUint32(off + 24, true);
      const nameLen = view.getUint16(off + 28, true);
      const extraLen = view.getUint16(off + 30, true);
      const commentLen = view.getUint16(off + 32, true);
      const localOffset = view.getUint32(off + 42, true);
      if (off + 46 + nameLen + extraLen + commentLen > bytes.length) {
        throw new Error('ZIP 中央目录条目越界');
      }
      const name = decodeEntryName(bytes.subarray(off + 46, off + 46 + nameLen), flags);
      off += 46 + nameLen + extraLen + commentLen;
      if (!name || name.endsWith('/')) continue;
      if (!isSafeZipPath(name)) {
        throw new Error('ZIP 包含不安全路径：' + name.slice(0, 80));
      }
      if (compSize > ZIP_MAX_ENTRY_BYTES || uncompSize > ZIP_MAX_ENTRY_BYTES) {
        throw new Error('ZIP 单条目体积超出限制');
      }
      totalUncompressed += uncompSize;
      if (totalUncompressed > ZIP_MAX_TOTAL_BYTES) {
        throw new Error('ZIP 总解压体积超出限制');
      }
      if (localOffset < 0 || localOffset + 30 > bytes.length || view.getUint32(localOffset, true) !== 0x04034b50) {
        throw new Error('ZIP 本地文件头损坏');
      }
      const lNameLen = view.getUint16(localOffset + 26, true);
      const lExtraLen = view.getUint16(localOffset + 28, true);
      const dataStart = localOffset + 30 + lNameLen + lExtraLen;
      if (dataStart + compSize > bytes.length) {
        throw new Error('ZIP 条目数据截断');
      }
      const compSlice = bytes.slice(dataStart, dataStart + compSize);
      let plain;
      if (method === 0) {
        plain = compSlice;
      } else if (method === 8) {
        plain = await inflateRawBytes(compSlice);
        if (plain.length > ZIP_MAX_ENTRY_BYTES) {
          throw new Error('ZIP 解压条目超出限制');
        }
      } else {
        throw new Error('不支持的 ZIP 压缩方式：' + method);
      }
      entries.set(name, plain);
    }
    return entries;
  }

  const MisakaWebStorage = {
    DB_NAME,
    DB_VERSION,
    KEY_MAIN_STATE,
    KEY_DIAG_SLOT_0,
    KEY_DIAG_SLOT_1,
    boot,
    isReady,
    scheduleSave,
    flushSave,
    setStorageTelemetryHook,
    getKv,
    setKv,
    deleteKv,
    listAllKvEntries,
    listAllAssets,
    deleteAssetById,
    getBrowserStorageEstimate,
    createDiagnosticsLogDisk,
    clearAll,
    putAssetBytes,
    getAssetBytesBySha256,
    buildZipBytes,
    readZipArchive,
    computeSha256Hex
  };

  globalObj.MisakaWebStorage = MisakaWebStorage;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = MisakaWebStorage;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
