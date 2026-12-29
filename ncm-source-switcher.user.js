// ==UserScript==
// @name         网易云音乐自动换源与百科批量修改助手 (NCM Source Switcher)
// @namespace    https://github.com/Lucien23s/ncm-album-upload-helper
// @version      1.4.6
// @description  在网易云专辑资料修改页提供一站式自动换源与批量修改工作台：完整多平台参考对比表（绿/黄差异高亮）、本地无损音频智能匹配与多余音频询问、拖拽调曲序与悬停分碟、单曲三源对比与二级展开独立修订、可自定义拼贴模板、并行打开单曲页自动填表、重复专辑自动检测与报重填表
// @author       Lucien23s
// @match        https://music.163.com/wiki/album*
// @match        https://music.163.com/#/wiki/album*
// @match        https://music.163.com/wiki/album-repeat-error*
// @match        https://music.163.com/#/wiki/album-repeat-error*
// @match        https://music.163.com/wiki/song*
// @match        https://music.163.com/#/wiki/song*
// @run-at       document-idle
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_openInTab
// @grant        window.close
// @grant        unsafeWindow
// @connect      discogs.com
// @connect      api.discogs.com
// @connect      bandcamp.com
// @connect      bcbits.com
// @connect      itunes.apple.com
// @connect      music.apple.com
// @connect      mzstatic.com
// @connect      api.deezer.com
// @connect      dzcdn.net
// @connect      musicbrainz.org
// @connect      coverartarchive.org
// @connect      archive.org
// @connect      spotify.com
// @connect      api.spotify.com
// @connect      accounts.spotify.com
// @connect      scdn.co
// @connect      spotifycdn.com
// @connect      music.youtube.com
// @connect      googleusercontent.com
// @connect      ytimg.com
// @connect      music.163.com
// @connect      music.126.net
// @connect      raw.githubusercontent.com
// @require      https://raw.githubusercontent.com/Lucien23s/ncm-album-helper/main/lib/ncm-resource-core.js?v=1.2.2
// @require      https://raw.githubusercontent.com/Lucien23s/ncm-album-helper/main/lib/ncm-source-engines.js?v=1.3.2
// @updateURL    https://raw.githubusercontent.com/Lucien23s/ncm-album-helper/main/ncm-source-switcher.user.js
// @downloadURL  https://raw.githubusercontent.com/Lucien23s/ncm-album-helper/main/ncm-source-switcher.user.js
// ==/UserScript==

(function () {
  "use strict";

  const SCRIPT_VERSION =
    typeof GM_info !== "undefined" && GM_info && GM_info.script && GM_info.script.version
      ? String(GM_info.script.version).trim()
      : "1.4.6";

  // Record a lightweight music.163.com cookie beacon so NCM Resource Checker can detect
  // installation without this script ever injecting into external sites like RYM / Discogs.
  try {
    if (typeof location !== "undefined" && String(location.hostname || "").toLowerCase().endsWith("music.163.com")) {
      document.cookie = "ncm_ah_switcher=1; path=/; max-age=31536000; SameSite=Lax";
    }
  } catch (_) {}

  const UPDATE_URL = "https://raw.githubusercontent.com/Lucien23s/ncm-album-helper/main/ncm-source-switcher.user.js";
  const SETTINGS_KEY = "ncm_source_switcher_settings_v1";
  const ARTIST_CACHE_KEY = "ncm_source_switcher_artist_cache_v1";
  const UPDATE_CACHE_KEY = "ncm_source_switcher_update_cache_v1";
  const ACTIVE_JOB_KEY = "ncm_source_switcher_active_job_v1";
  const IPC_CHANNEL_NAME = "ncm_source_switcher_ipc_v1";
  const SHARED_DIR_DB = "ncm_helper_fs_v1"; // Shared default audio folder with Upload Helper
  const BATCH_DB_NAME = "ncm_source_switcher_batch_v1";
  const BG_UPDATE_COOLDOWN_MS = 10 * 60 * 1000;
  const VA_NCM_ID = "104700";

  const WELL_KNOWN_AUDIO_DIR_LABELS = {
    music: "系统「音乐」文件夹",
    downloads: "系统「下载」文件夹",
    desktop: "系统「桌面」",
    documents: "系统「文档」文件夹",
  };

  // Run ONLY inside the actual /wiki/album, /wiki/album-repeat-error, or /wiki/song frame (not outer #/ shell)
  const pathname = String((typeof location !== "undefined" && location.pathname) || "");
  const isAlbumWikiPage = /^\/wiki\/album(?:\/|$)/.test(pathname);
  const isRepeatErrorWikiPage = /^\/wiki\/album-repeat-error(?:\/|$)/.test(pathname);
  const isSongWikiPage = /^\/wiki\/song(?:\/|$)/.test(pathname);
  if (!isAlbumWikiPage && !isRepeatErrorWikiPage && !isSongWikiPage) return;

  const Eng =
    (typeof globalThis !== "undefined" && globalThis.NcmSourceEngines) ||
    (typeof window !== "undefined" && window.NcmSourceEngines);
  if (!Eng) {
    console.error("[NCM Source Switcher] 未能加载核心引擎 NcmSourceEngines");
    return;
  }

  const sleep = Eng.sleep;

  // =========================================================================
  // 1. Cross-Frame Context, Settings, Update Checker & Local Storage Helpers
  // =========================================================================
  function getUiContext() {
    try {
      if (window.top && window.top !== window && window.top.document && window.top.document.body) {
        return { uiDoc: window.top.document, uiWin: window.top, inTopFrame: true };
      }
    } catch (_) {}
    return { uiDoc: document, uiWin: window, inTopFrame: false };
  }

  function getPageWindow() {
    try {
      if (typeof unsafeWindow !== "undefined" && unsafeWindow) return unsafeWindow;
    } catch (_) {}
    return window;
  }

  function getUrlParam(key) {
    try {
      const sp = new URLSearchParams(location.search || "");
      const v = sp.get(key);
      if (v) return v.trim();
    } catch (_) {}
    try {
      const hash = String((window.top && window.top.location && window.top.location.hash) || location.hash || "");
      const qIdx = hash.indexOf("?");
      if (qIdx >= 0) {
        const sp = new URLSearchParams(hash.slice(qIdx + 1));
        const v = sp.get(key);
        if (v) return v.trim();
      }
    } catch (_) {}
    return "";
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function truncateTabText(str, maxLen = 22) {
    const s = String(str || "").replace(/\s+/g, " ").trim();
    if (!s) return "";
    return s.length > maxLen ? `${s.slice(0, Math.max(1, maxLen - 1))}…` : s;
  }

  function formatTrackTag(disc, trackNo, fallbackIdx = 0) {
    const no = Number(trackNo) > 0 ? Number(trackNo) : Number(fallbackIdx) + 1;
    const pad = String(no).padStart(2, "0");
    return Number(disc) > 1 ? `D${Number(disc)}-${pad}` : `#${pad}`;
  }

  function createTabTitleController(uiDoc) {
    const targetDoc = uiDoc || document;
    let desiredTitle = "";
    let applying = false;
    let observer = null;
    let guardTimer = null;

    function ensureTitleEl() {
      let el = targetDoc.querySelector("title");
      if (!el && targetDoc.head) {
        el = targetDoc.createElement("title");
        targetDoc.head.appendChild(el);
      }
      return el;
    }

    function applyNow() {
      if (!desiredTitle) return;
      if (targetDoc.title === desiredTitle) return;
      applying = true;
      try {
        targetDoc.title = desiredTitle;
      } catch (_) {}
      applying = false;
    }

    function attachGuards() {
      if (!observer) {
        try {
          const titleEl = ensureTitleEl();
          if (titleEl && typeof MutationObserver === "function") {
            observer = new MutationObserver(() => {
              if (!applying && desiredTitle && targetDoc.title !== desiredTitle) applyNow();
            });
            observer.observe(titleEl, { childList: true, characterData: true, subtree: true });
          }
        } catch (_) {}
      }
      if (!guardTimer) {
        guardTimer = setInterval(() => {
          if (desiredTitle && targetDoc.title !== desiredTitle) applyNow();
        }, 1200);
      }
    }

    return {
      set(title) {
        const clean = String(title || "").replace(/\s+/g, " ").trim();
        if (!clean) return;
        desiredTitle = clean;
        attachGuards();
        applyNow();
      },
      get() {
        return desiredTitle;
      },
      destroy() {
        desiredTitle = "";
        if (observer) {
          try { observer.disconnect(); } catch (_) {}
          observer = null;
        }
        if (guardTimer) {
          clearInterval(guardTimer);
          guardTimer = null;
        }
      },
    };
  }

  function compareSemver(a, b) {
    const pa = String(a || "0").split(".").map((n) => parseInt(n, 10) || 0);
    const pb = String(b || "0").split(".").map((n) => parseInt(n, 10) || 0);
    const len = Math.max(pa.length, pb.length);
    for (let i = 0; i < len; i++) {
      const da = pa[i] || 0;
      const db = pb[i] || 0;
      if (da !== db) return da > db ? 1 : -1;
    }
    return 0;
  }

  function playDoneBeep() {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      [523.25, 659.25, 783.99].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.value = freq;
        gain.gain.value = 0.08;
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + idx * 0.14);
        osc.stop(ctx.currentTime + idx * 0.14 + 0.12);
      });
      setTimeout(() => {
        try {
          if (typeof ctx.close === "function") ctx.close();
        } catch (_) {}
      }, 1000);
    } catch (_) {}
  }

  function gmRequest(url, opts = {}) {
    return new Promise((resolve, reject) => {
      if (typeof GM_xmlhttpRequest !== "function") {
        reject(new Error("请在篡改猴 (Tampermonkey) 中运行本脚本"));
        return;
      }
      GM_xmlhttpRequest({
        method: opts.method || "GET",
        url,
        headers: opts.headers || {},
        data: opts.data,
        responseType: opts.responseType || undefined,
        anonymous: opts.anonymous !== undefined ? opts.anonymous : false,
        timeout: opts.timeout || 15000,
        onload(resp) {
          resolve({
            status: resp.status,
            text: opts.responseType === "blob" || opts.responseType === "arraybuffer" ? "" : resp.responseText || "",
            response: resp.response,
            buffer: opts.responseType === "arraybuffer" ? resp.response : null,
            headers: resp.responseHeaders || "",
            finalUrl: resp.finalUrl || url,
          });
        },
        onerror() {
          reject(new Error("网络请求失败"));
        },
        ontimeout() {
          reject(new Error("请求超时"));
        },
      });
    });
  }

  function normalizePriorityList(raw) {
    const valid = new Set(Eng.DEFAULT_PLATFORM_PRIORITY);
    const out = [];
    if (Array.isArray(raw)) {
      for (const p of raw) {
        if (valid.has(p) && !out.includes(p)) out.push(p);
      }
    }
    for (const p of Eng.DEFAULT_PLATFORM_PRIORITY) {
      if (!out.includes(p)) out.push(p);
    }
    return out;
  }

  function loadSettings() {
    try {
      const raw = typeof GM_getValue === "function" ? GM_getValue(SETTINGS_KEY, "") : "";
      const obj = raw ? (typeof raw === "string" ? JSON.parse(raw) : raw) : {};
      const thr = parseFloat(obj.coverStretchThreshold);
      return {
        discogsToken: String(obj.discogsToken || "").trim(),
        spotifyClientId: String(obj.spotifyClientId || "").trim(),
        spotifyClientSecret: String(obj.spotifyClientSecret || "").trim(),
        defaultTitleFormat: ["title_all", "title_rym", "lower", "upper"].includes(obj.defaultTitleFormat)
          ? obj.defaultTitleFormat
          : "title_all",
        customUpperWords: String(obj.customUpperWords || "").trim(),
        disabledBuiltinUpperWords: Eng.normalizeDisabledBuiltinUpperWords(obj.disabledBuiltinUpperWords || []),
        coverStretchThreshold: Number.isFinite(thr) && thr >= 1.0 && thr <= 2.0 ? thr : 1.2,
        defaultAudioStartIn: ["", "music", "downloads", "desktop", "documents"].includes(obj.defaultAudioStartIn)
          ? obj.defaultAudioStartIn
          : "",
        defaultAudioDirName: String(obj.defaultAudioDirName || "").trim(),
        defaultAudioErrorType: Number(obj.defaultAudioErrorType) || 2,
        openFirstForeground: obj.openFirstForeground !== undefined ? !!obj.openFirstForeground : false,
        revisionTemplates: Eng.normalizeRevisionTemplates(obj.revisionTemplates),
        sourcePriority: normalizePriorityList(obj.sourcePriority),
      };
    } catch (_) {
      return {
        discogsToken: "",
        spotifyClientId: "",
        spotifyClientSecret: "",
        defaultTitleFormat: "title_all",
        customUpperWords: "",
        disabledBuiltinUpperWords: [],
        coverStretchThreshold: 1.2,
        defaultAudioStartIn: "",
        defaultAudioDirName: "",
        defaultAudioErrorType: 2,
        openFirstForeground: false,
        revisionTemplates: Eng.normalizeRevisionTemplates(null),
        sourcePriority: Eng.DEFAULT_PLATFORM_PRIORITY.slice(),
      };
    }
  }

  function saveSettings(next) {
    const merged = { ...loadSettings(), ...(next || {}) };
    merged.sourcePriority = normalizePriorityList(merged.sourcePriority);
    merged.disabledBuiltinUpperWords = Eng.normalizeDisabledBuiltinUpperWords(merged.disabledBuiltinUpperWords);
    merged.revisionTemplates = Eng.normalizeRevisionTemplates(merged.revisionTemplates);
    const thr = parseFloat(merged.coverStretchThreshold);
    merged.coverStretchThreshold = Number.isFinite(thr) && thr >= 1.0 && thr <= 2.0 ? thr : 1.2;
    try {
      if (typeof GM_setValue === "function") {
        GM_setValue(SETTINGS_KEY, JSON.stringify(merged));
      }
    } catch (_) {}
    return merged;
  }

  function loadArtistCache() {
    try {
      const raw = typeof GM_getValue === "function" ? GM_getValue(ARTIST_CACHE_KEY, "") : "";
      const obj = raw ? (typeof raw === "string" ? JSON.parse(raw) : raw) : {};
      return obj && typeof obj === "object" ? obj : {};
    } catch (_) {
      return {};
    }
  }

  function saveArtistCache(cacheObj) {
    try {
      if (typeof GM_setValue === "function") {
        GM_setValue(ARTIST_CACHE_KEY, JSON.stringify(cacheObj || {}));
      }
    } catch (_) {}
  }

  function rememberArtist(aliasName, ncmId, ncmName) {
    const key = String(aliasName || "").trim().toLowerCase();
    if (!key || !ncmId) return loadArtistCache();
    const cache = loadArtistCache();
    cache[key] = {
      ncm_id: String(ncmId),
      ncm_name: String(ncmName || aliasName).trim(),
      alias: Eng.formatTrackTitle(String(aliasName).trim(), "title_all", Eng.buildUpperWordOpts(loadSettings())),
      updated_at: Date.now(),
    };
    saveArtistCache(cache);
    return cache;
  }

  function serializeCompatibleBackup() {
    const s = loadSettings();
    const cache = loadArtistCache();
    const sortedEntries = Object.entries(cache)
      .filter(([k, v]) => k && v && String(v.ncm_id || "").trim())
      .sort(([ka, va], [kb, vb]) =>
        String(va.alias || ka).localeCompare(String(vb.alias || kb), "zh-CN", { sensitivity: "base", numeric: true })
      );
    const artists = {};
    for (const [k, v] of sortedEntries) {
      artists[k] = {
        alias: v.alias || k,
        ncm_id: String(v.ncm_id).trim(),
        ncm_name: String(v.ncm_name || v.alias || k).trim(),
        ...(Number(v.updated_at) > 0 ? { updated_at: Number(v.updated_at) } : {}),
      };
    }
    return JSON.stringify(
      {
        schema: "ncm-album-helper-backup",
        version: 2,
        exported_at: new Date().toISOString(),
        settings: {
          discogs_token: s.discogsToken,
          spotify_client_id: s.spotifyClientId,
          spotify_client_secret: s.spotifyClientSecret,
          source_priority: s.sourcePriority,
          cover_stretch_threshold: s.coverStretchThreshold,
          default_title_format: s.defaultTitleFormat,
          custom_uppercase_words: s.customUpperWords,
          disabled_builtin_uppercase_words: s.disabledBuiltinUpperWords,
          default_audio_start_in: s.defaultAudioStartIn,
          default_audio_dir_name: s.defaultAudioDirName,
          revision_templates: s.revisionTemplates,
        },
        artist_cache_count: sortedEntries.length,
        artists,
      },
      null,
      2
    );
  }

  function importCompatibleBackupJson(rawText) {
    const parsed = Eng.safeJsonParse(rawText);
    if (!parsed || typeof parsed !== "object") {
      return { ok: false, error: "JSON 格式无效" };
    }
    const patch = {};
    const s = parsed.settings && typeof parsed.settings === "object" ? parsed.settings : parsed;
    if (s.discogs_token || s.discogsToken) patch.discogsToken = String(s.discogs_token || s.discogsToken).trim();
    if (s.spotify_client_id || s.spotifyClientId) patch.spotifyClientId = String(s.spotify_client_id || s.spotifyClientId).trim();
    if (s.spotify_client_secret || s.spotifyClientSecret) patch.spotifyClientSecret = String(s.spotify_client_secret || s.spotifyClientSecret).trim();
    if (s.custom_uppercase_words !== undefined || s.customUpperWords !== undefined) {
      patch.customUpperWords = String(s.custom_uppercase_words ?? s.customUpperWords ?? "").trim();
    }
    if (Array.isArray(s.disabled_builtin_uppercase_words || s.disabledBuiltinUpperWords)) {
      patch.disabledBuiltinUpperWords = Eng.normalizeDisabledBuiltinUpperWords(
        s.disabled_builtin_uppercase_words || s.disabledBuiltinUpperWords
      );
    }
    if (s.default_title_format || s.defaultTitleFormat) {
      const tf = String(s.default_title_format || s.defaultTitleFormat);
      if (["title_all", "title_rym", "lower", "upper"].includes(tf)) patch.defaultTitleFormat = tf;
    }
    if (s.cover_stretch_threshold || s.coverStretchThreshold) {
      const thr = parseFloat(s.cover_stretch_threshold || s.coverStretchThreshold);
      if (Number.isFinite(thr) && thr >= 1.0 && thr <= 2.0) patch.coverStretchThreshold = thr;
    }
    if (s.default_audio_start_in !== undefined || s.defaultAudioStartIn !== undefined) {
      patch.defaultAudioStartIn = String(s.default_audio_start_in ?? s.defaultAudioStartIn ?? "");
    }
    if (s.default_audio_dir_name || s.defaultAudioDirName) {
      patch.defaultAudioDirName = String(s.default_audio_dir_name || s.defaultAudioDirName).trim();
    }
    if (Array.isArray(s.source_priority || s.sourcePriority)) {
      patch.sourcePriority = normalizePriorityList(s.source_priority || s.sourcePriority);
    }
    if (s.revision_templates || s.revisionTemplates) {
      patch.revisionTemplates = Eng.normalizeRevisionTemplates(s.revision_templates || s.revisionTemplates);
    }
    if (Object.keys(patch).length) saveSettings(patch);

    let artistCount = 0;
    const entries = parsed.artist_cache || parsed.artists || parsed.entries || null;
    if (entries && typeof entries === "object") {
      const cur = loadArtistCache();
      const list = Array.isArray(entries) ? entries : Object.entries(entries).map(([k, v]) => ({ alias: k, ...v }));
      for (const item of list) {
        if (!item) continue;
        const id = String(item.ncm_id || item.id || "").trim();
        const nm = String(item.ncm_name || item.name || "").trim();
        const al = String(item.alias || nm || "").trim().toLowerCase();
        if (id && al) {
          cur[al] = { ncm_id: id, ncm_name: nm || al, alias: item.alias || nm, updated_at: Number(item.updated_at) || Date.now() };
          artistCount += 1;
        }
      }
      saveArtistCache(cur);
    }
    return {
      ok: true,
      hasToken: !!patch.discogsToken,
      hasSpotify: !!(patch.spotifyClientId && patch.spotifyClientSecret),
      artistCount,
    };
  }

  // --- Shared Default Audio Directory Handle (shared with Upload Helper) ---
  function getPickerWindow() {
    try {
      if (window.top && typeof window.top.showDirectoryPicker === "function") return window.top;
    } catch (_) {}
    return typeof window.showDirectoryPicker === "function" ? window : null;
  }

  function openSharedDirDb() {
    const win = getPickerWindow() || window;
    const idb = (win && win.indexedDB) || indexedDB;
    return new Promise((resolve, reject) => {
      try {
        const req = idb.open(SHARED_DIR_DB, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains("handles")) db.createObjectStore("handles");
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error || new Error("无法打开本地目录缓存"));
      } catch (e) {
        reject(e);
      }
    });
  }

  async function loadDefaultAudioDirHandle() {
    try {
      const db = await openSharedDirDb();
      return await new Promise((resolve) => {
        const tx = db.transaction("handles", "readonly");
        const req = tx.objectStore("handles").get("default_audio_dir");
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      });
    } catch (_) {
      return null;
    }
  }

  async function saveDefaultAudioDirHandle(handle) {
    try {
      const db = await openSharedDirDb();
      return await new Promise((resolve) => {
        const tx = db.transaction("handles", "readwrite");
        if (handle) tx.objectStore("handles").put(handle, "default_audio_dir");
        else tx.objectStore("handles").delete("default_audio_dir");
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      });
    } catch (_) {
      return false;
    }
  }

  // --- Cross-Tab Batch Storage ---
  function openBatchDb() {
    return new Promise((resolve, reject) => {
      try {
        const req = indexedDB.open(BATCH_DB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains("files")) db.createObjectStore("files");
          if (!db.objectStoreNames.contains("temp_blobs")) db.createObjectStore("temp_blobs");
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error || new Error("批量队列存储初始化失败"));
      } catch (e) {
        reject(e);
      }
    });
  }

  async function batchDbPut(storeName, key, value) {
    const db = await openBatchDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readwrite");
      tx.objectStore(storeName).put(value, key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error || new Error("写入失败"));
    });
  }

  async function batchDbGet(storeName, key) {
    const db = await openBatchDb();
    return new Promise((resolve) => {
      const tx = db.transaction(storeName, "readonly");
      const req = tx.objectStore(storeName).get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
  }

  async function batchDbDelete(storeName, key) {
    try {
      const db = await openBatchDb();
      return await new Promise((resolve) => {
        const tx = db.transaction(storeName, "readwrite");
        tx.objectStore(storeName).delete(key);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      });
    } catch (_) {
      return false;
    }
  }

  async function batchDbClearAll() {
    try {
      const db = await openBatchDb();
      await new Promise((resolve) => {
        const tx = db.transaction(["files", "temp_blobs"], "readwrite");
        tx.objectStore("files").clear();
        tx.objectStore("temp_blobs").clear();
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      });
    } catch (_) {}
  }

  function loadActiveJob() {
    try {
      const raw = localStorage.getItem(ACTIVE_JOB_KEY);
      if (!raw) return null;
      const obj = JSON.parse(raw);
      return obj && obj.jobId && Array.isArray(obj.tasks) ? obj : null;
    } catch (_) {
      return null;
    }
  }

  function saveActiveJob(job) {
    try {
      if (!job) localStorage.removeItem(ACTIVE_JOB_KEY);
      else localStorage.setItem(ACTIVE_JOB_KEY, JSON.stringify(job));
    } catch (_) {}
  }

  function getTaskStateKey(jobId, songId) {
    return `ncm_sw_ts_${jobId}_${songId}`;
  }

  function loadTaskState(jobId, songId) {
    try {
      const raw = localStorage.getItem(getTaskStateKey(jobId, songId));
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  }

  function saveTaskState(jobId, songId, patch) {
    try {
      const cur = loadTaskState(jobId, songId) || {};
      localStorage.setItem(getTaskStateKey(jobId, songId), JSON.stringify({ ...cur, ...(patch || {}), updatedAt: Date.now() }));
    } catch (_) {}
  }

  function cleanupOldTaskStates(keepJobId = "") {
    try {
      const prefix = "ncm_sw_ts_";
      const toRemove = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith(prefix) && (!keepJobId || !k.startsWith(`${prefix}${keepJobId}_`))) {
          toRemove.push(k);
        }
      }
      toRemove.forEach((k) => localStorage.removeItem(k));
    } catch (_) {}
  }

  function getRepeatJobKey(albumId) {
    return `ncm_sw_repeat_job_${String(albumId || "").trim()}`;
  }

  function saveRepeatErrorJob(albumId, job) {
    try {
      const key = getRepeatJobKey(albumId);
      if (!job) localStorage.removeItem(key);
      else localStorage.setItem(key, JSON.stringify({ ...job, albumId: String(albumId), createdAt: Date.now() }));
    } catch (_) {}
  }

  function loadRepeatErrorJob(albumId) {
    try {
      const raw = localStorage.getItem(getRepeatJobKey(albumId));
      if (!raw) return null;
      const obj = JSON.parse(raw);
      if (!obj || !Array.isArray(obj.links) || !obj.links.length) return null;
      if (Date.now() - Number(obj.createdAt || 0) > 20 * 60 * 1000) return null;
      return obj;
    } catch (_) {
      return null;
    }
  }

  function clearRepeatErrorJob(albumId) {
    try {
      localStorage.removeItem(getRepeatJobKey(albumId));
    } catch (_) {}
  }

  function createIpcChannel(onMessage) {
    try {
      if (typeof BroadcastChannel === "function") {
        const ch = new BroadcastChannel(IPC_CHANNEL_NAME);
        if (typeof onMessage === "function") {
          ch.onmessage = (ev) => {
            try { onMessage(ev.data || {}); } catch (_) {}
          };
        }
        return ch;
      }
    } catch (_) {}
    return { postMessage() {}, close() {} };
  }

  // --- Self Update Check ---
  let sessionUpdateChecked = false;
  let latestUpdateInfo = null;

  function loadUpdateCache() {
    try {
      const raw = typeof GM_getValue === "function" ? GM_getValue(UPDATE_CACHE_KEY, "") : "";
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  }

  async function checkScriptUpdate(force = false) {
    const cached = loadUpdateCache();
    if (!force && cached && Date.now() - Number(cached.checkedAt || 0) < BG_UPDATE_COOLDOWN_MS) {
      const remoteVer = String(cached.remoteVersion || "").trim();
      const info = {
        remoteVersion: remoteVer,
        hasUpdate: !!(remoteVer && compareSemver(remoteVer, SCRIPT_VERSION) > 0),
        checkedAt: Number(cached.checkedAt || 0),
      };
      latestUpdateInfo = info;
      if (cached.hasUpdate !== info.hasUpdate) {
        try {
          if (typeof GM_setValue === "function") GM_setValue(UPDATE_CACHE_KEY, JSON.stringify(info));
        } catch (_) {}
      }
      return info;
    }
    try {
      const r = await gmRequest(`${UPDATE_URL}?t=${Date.now()}`, { anonymous: true, timeout: 8000 });
      if (r.status === 200 && r.text) {
        const m = r.text.slice(0, 4096).match(/@version\s+([^\s]+)/);
        const remoteVer = m ? m[1].trim() : "";
        if (remoteVer) {
          const info = {
            remoteVersion: remoteVer,
            hasUpdate: compareSemver(remoteVer, SCRIPT_VERSION) > 0,
            checkedAt: Date.now(),
          };
          latestUpdateInfo = info;
          try {
            if (typeof GM_setValue === "function") GM_setValue(UPDATE_CACHE_KEY, JSON.stringify(info));
          } catch (_) {}
          return info;
        }
      }
    } catch (_) {}
    return latestUpdateInfo;
  }

  // =========================================================================
  // 2. Anti-Stall Upload & Crop Hooks + Shared Native Form Helpers
  // =========================================================================
  let activeLogFn = null;
  let nosRetryCount = 0;

  function isElVisible(el) {
    if (!el) return false;
    try {
      const s = window.getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return s.display !== "none" && s.visibility !== "hidden" && parseFloat(s.opacity || "1") > 0 && r.width > 2 && r.height > 2;
    } catch (_) {
      return false;
    }
  }

  function isNcmNosChunkUrl(url) {
    const s = String(url || "");
    return /[?&]offset=\d+/.test(s) && /[?&]version=1\.0(?:&|$)/.test(s);
  }

  function installNcmAntiStallHooks() {
    const pw = getPageWindow();
    try {
      const proto = pw && pw.XMLHttpRequest && pw.XMLHttpRequest.prototype;
      if (proto && !proto.__ncmSwitcherNosHooked) {
        proto.__ncmSwitcherNosHooked = true;
        const origOpen = proto.open;
        const origSend = proto.send;
        proto.open = function (method, url, ...rest) {
          this.__ncmSwNos = String(method || "").toUpperCase() === "POST" && isNcmNosChunkUrl(url);
          return origOpen.call(this, method, url, ...rest);
        };
        proto.send = function (body) {
          if (this.__ncmSwNos && !this.timeout) {
            const bytes = Number((body && (body.size || body.byteLength)) || 0);
            this.timeout = Math.max(20000, Math.round(bytes / 32));
            this.addEventListener(
              "timeout",
              () => {
                nosRetryCount += 1;
                if (typeof activeLogFn === "function") {
                  activeLogFn(`网络上传较慢，正在自动重传当前分片（第 ${nosRetryCount} 次）...`);
                }
                try {
                  const Ev = (pw && (pw.ProgressEvent || pw.Event)) || Event;
                  this.dispatchEvent(new Ev("error"));
                } catch (_) {}
              },
              { once: true }
            );
          }
          return origSend.call(this, body);
        };
      }
    } catch (_) {}

    // Redirect untyped cover cropper canvas.toBlob(cb) to JPEG 0.95 to avoid huge PNG re-upload stalls
    try {
      const cProto = pw && pw.HTMLCanvasElement && pw.HTMLCanvasElement.prototype;
      if (cProto && typeof cProto.toBlob === "function" && !cProto.__ncmSwitcherCropHooked) {
        cProto.__ncmSwitcherCropHooked = true;
        const origToBlob = cProto.toBlob;
        cProto.toBlob = function (cb, type, quality) {
          const inCrop =
            type === undefined &&
            typeof cb === "function" &&
            Array.from(document.querySelectorAll(".ant-modal, [role='dialog']")).some(
              (m) => isElVisible(m) && !!m.querySelector(".cropper-container")
            );
          if (inCrop) return origToBlob.call(this, cb, "image/jpeg", 0.95);
          return origToBlob.call(this, cb, type, quality);
        };
      }
    } catch (_) {}
  }

  async function waitForCondition(predicate, timeoutMs = 8000, intervalMs = 140) {
    const deadline = Date.now() + Math.max(0, timeoutMs);
    while (Date.now() < deadline) {
      try {
        const res = predicate();
        if (res) return res;
      } catch (_) {}
      await sleep(intervalMs);
    }
    return false;
  }

  function getVisibleAntErrors() {
    try {
      return Array.from(document.querySelectorAll(".ant-message-error, .ant-message-warning"))
        .filter(isElVisible)
        .map((el) => String(el.innerText || el.textContent || "").trim())
        .filter(Boolean);
    } catch (_) {
      return [];
    }
  }

  function setReactInputValue(el, value) {
    if (!el) return false;
    const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
    el.focus();
    if (setter) setter.call(el, value);
    else el.value = value;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  }

  function clickAntTrigger(trigger) {
    if (!trigger) return;
    trigger.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
    trigger.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, cancelable: true }));
    trigger.click();
  }

  const ANT_OPTION_SELECTOR =
    '.ant-select-item-option, .ant-select-dropdown-menu-item, li[role="option"], [role="option"], [role="menuitem"]';

  function getAntSelectTrigger(selBox) {
    return (selBox && (selBox.querySelector(".ant-select-selector, .ant-select-selection") || selBox)) || null;
  }

  function getAntSelectDisplayText(selBox) {
    if (!selBox) return "";
    const single = selBox.querySelector(".ant-select-selection-item, .ant-select-selection-selected-value");
    return single ? String(single.innerText || single.textContent || "").trim() : "";
  }

  function invokeReactSelectOnChange(selBox, value, expectedPlaceholder = "") {
    if (!selBox) return false;
    try {
      const fiberKey = Object.keys(selBox).find(
        (k) => k.startsWith("__reactInternalInstance$") || k.startsWith("__reactFiber$")
      );
      let fiber = fiberKey ? selBox[fiberKey] : null;
      for (let depth = 0; depth < 14 && fiber; depth++, fiber = fiber.return) {
        const props = fiber.memoizedProps || fiber.pendingProps;
        if (!props || typeof props.onChange !== "function") continue;
        if (expectedPlaceholder && props.placeholder !== expectedPlaceholder) continue;
        if (!expectedPlaceholder && !Object.prototype.hasOwnProperty.call(props, "value")) continue;
        props.onChange(value);
        return true;
      }
    } catch (_) {}
    return false;
  }

  function safeDismissDropdown() {
    try {
      const active = document.activeElement;
      if (active && typeof active.dispatchEvent === "function") {
        active.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", keyCode: 27, which: 27, bubbles: true }));
      }
      document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
      document.body.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, cancelable: true }));
      document.body.click();
    } catch (_) {}
  }

  function getFieldContainerByIdOrLabel(fId, labelText) {
    if (fId) {
      const lbl = document.getElementById(fId);
      if (lbl) {
        const item = lbl.closest('[class*="item___"]') || lbl.parentElement;
        if (item) return item;
      }
    }
    if (labelText) {
      const norm = (el) => String(el.innerText || el.textContent || "").replace(/[*：:\s]/g, "");
      const cands = Array.from(document.querySelectorAll('[class*="label___"], .ant-form-item-label, label'));
      const hit = cands.find((el) => norm(el) === labelText) || cands.find((el) => norm(el).includes(labelText));
      if (hit) return hit.closest('[class*="item___"], .ant-form-item') || hit.parentElement;
    }
    return null;
  }

  function isFieldContainerLocked(item, kind = "input") {
    if (!item) return true;
    if (kind === "img") {
      const btn = Array.from(item.querySelectorAll("button")).find((b) => /修改图片|上传/.test(b.textContent || ""));
      return !btn || btn.disabled;
    }
    if (kind === "select") {
      const sel = item.querySelector(".ant-select");
      return !sel || sel.classList.contains("ant-select-disabled");
    }
    if (kind === "date") {
      const pk = item.querySelector(".ant-picker");
      const inp = item.querySelector("input");
      return (!pk && !inp) || (pk && pk.classList.contains("ant-picker-disabled")) || (inp && inp.disabled);
    }
    if (kind === "radio") {
      const radios = Array.from(item.querySelectorAll('input[type="radio"]'));
      return !radios.length || radios.every((r) => r.disabled);
    }
    const inp = item.querySelector("input:not([type='hidden']):not([type='file']), textarea");
    return !inp || inp.disabled;
  }

  function getAntSelectTagItems(selBox) {
    if (!selBox) return [];
    return Array.from(selBox.querySelectorAll(".ant-select-selection-item, .ant-select-selection__choice")).map((el) => {
      const content = el.querySelector(".ant-select-selection-item-content, .ant-select-selection__choice__content");
      const text = content
        ? String(content.innerText || content.textContent || "").trim()
        : String(el.innerText || el.textContent || "").replace(/[×✕]\s*$/g, "").trim();
      const rmBtn = el.querySelector(".ant-select-selection-item-remove, .ant-select-selection__choice__remove");
      return { el, text, rmBtn };
    });
  }

  async function clearAntSelectTagsAsync(selBox) {
    if (!selBox) return true;
    if (!getAntSelectTagItems(selBox).length) return true;
    const clearIcon = selBox.querySelector(".ant-select-clear");
    if (clearIcon) {
      clickAntTrigger(clearIcon);
      await sleep(160);
      if (!getAntSelectTagItems(selBox).length) return true;
    }
    for (let i = 0; i < 16; i++) {
      const tags = getAntSelectTagItems(selBox);
      if (!tags.length) return true;
      const last = tags[tags.length - 1];
      if (last && last.rmBtn) {
        clickAntTrigger(last.rmBtn);
        await sleep(130);
      } else {
        const inp = selBox.querySelector("input");
        if (!inp) break;
        inp.focus();
        inp.dispatchEvent(new KeyboardEvent("keydown", { key: "Backspace", code: "Backspace", keyCode: 8, bubbles: true }));
        await sleep(130);
      }
      if (getAntSelectTagItems(selBox).length >= tags.length) break;
    }
    return getAntSelectTagItems(selBox).length === 0;
  }

  function findOpenDropdownForSelect(selBox, opts = {}) {
    const allowBg = !!(opts.allowHiddenInBg || document.hidden);
    const ddReady = (dd) =>
      dd &&
      !dd.classList.contains("ant-select-dropdown-hidden") &&
      !dd.classList.contains("ant-slide-up-leave") &&
      (isElVisible(dd) || allowBg);
    const inp = selBox && selBox.querySelector("input");
    try {
      const ctrlId = inp && (inp.getAttribute("aria-controls") || inp.getAttribute("aria-owns"));
      if (ctrlId) {
        const ctrlEl = document.getElementById(ctrlId);
        const dd = ctrlEl && (ctrlEl.closest(".ant-select-dropdown") || ctrlEl);
        if (ddReady(dd)) return dd;
      }
    } catch (_) {}
    const dds = Array.from(document.querySelectorAll(".ant-select-dropdown")).filter(ddReady);
    return dds[dds.length - 1] || null;
  }

  function isOptionElAlreadySelected(el) {
    if (!el) return false;
    if (el.getAttribute("aria-selected") === "true" || el.getAttribute("aria-checked") === "true") return true;
    if (
      el.classList.contains("ant-select-item-option-selected") ||
      el.classList.contains("ant-select-dropdown-menu-item-selected") ||
      el.classList.contains("ant-select-tree-node-selected")
    ) {
      return true;
    }
    return false;
  }

  async function fillWikiTextField(fId, labelText, value) {
    const item = getFieldContainerByIdOrLabel(fId, labelText);
    if (!item || isFieldContainerLocked(item, "input")) return { ok: false, reason: "locked" };
    const inp = item.querySelector("input:not([type='hidden']):not([type='file']), textarea");
    if (!inp) return { ok: false, reason: "missing" };
    if (String(inp.value || "").trim() === String(value || "").trim()) return { ok: true, skipped: true };
    inp.scrollIntoView({ block: "center" });
    await sleep(100);
    setReactInputValue(inp, String(value || ""));
    inp.blur();
    await sleep(120);
    return { ok: true };
  }

  async function fillWikiTagsField(fId, labelText, rawSemicolonValue) {
    const item = getFieldContainerByIdOrLabel(fId, labelText);
    if (!item || isFieldContainerLocked(item, "select")) return { ok: false, reason: "locked" };
    const selBox = item.querySelector(".ant-select");
    const trigger = getAntSelectTrigger(selBox);
    const inp = selBox.querySelector("input");
    if (!inp) return { ok: false, reason: "missing" };

    const tags = String(rawSemicolonValue || "")
      .split(/[;；\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    trigger.scrollIntoView({ block: "center" });
    await sleep(100);
    await clearAntSelectTagsAsync(selBox);
    await sleep(140);
    for (const t of tags) {
      clickAntTrigger(trigger);
      await sleep(120);
      setReactInputValue(inp, t);
      await sleep(120);
      inp.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true }));
      inp.dispatchEvent(new KeyboardEvent("keyup", { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true }));
      await sleep(180);
    }
    safeDismissDropdown();
    return { ok: true };
  }

  async function fillWikiDateField(fId, rawDate) {
    const dateStr = Eng.normalizeDateStr(rawDate);
    if (!dateStr) return { ok: false, reason: "empty" };
    const item = getFieldContainerByIdOrLabel(fId, "发行时间");
    if (!item || isFieldContainerLocked(item, "date")) return { ok: false, reason: "locked" };
    const inp = item.querySelector("input");
    if (!inp) return { ok: false, reason: "missing" };
    if (String(inp.value || "").trim() === dateStr) return { ok: true, skipped: true };

    inp.scrollIntoView({ block: "center" });
    await sleep(100);
    clickAntTrigger(inp.closest(".ant-picker") || inp);
    inp.click();
    await sleep(220);
    setReactInputValue(inp, dateStr);
    await sleep(320);

    const dd = Array.from(document.querySelectorAll(".ant-picker-dropdown")).find(isElVisible);
    if (dd) {
      const cell = dd.querySelector(`td[title="${dateStr}"] .ant-picker-cell-inner`) || dd.querySelector(`td[title="${dateStr}"]`);
      if (cell) {
        cell.click();
        await sleep(260);
        return { ok: true };
      }
    }
    inp.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, bubbles: true }));
    await sleep(220);
    return { ok: true };
  }

  async function selectWikiDropdownOptions(fId, labelText, optionTexts, opts = {}) {
    const item = getFieldContainerByIdOrLabel(fId, labelText);
    if (!item || isFieldContainerLocked(item, "select")) return { ok: false, reason: "locked" };
    const selBox = item.querySelector(".ant-select");
    const trigger = getAntSelectTrigger(selBox);
    const isMulti = !!(opts.multi || selBox.classList.contains("ant-select-multiple"));
    const isLang = fId === "f-language" || labelText === "语种";
    const targets = Array.isArray(optionTexts) ? optionTexts.filter(Boolean) : [optionTexts].filter(Boolean);
    if (!targets.length) return { ok: true, skipped: true };

    if (isMulti && opts.clearFirst !== false) {
      await clearAntSelectTagsAsync(selBox);
      await sleep(140);
    }

    const getScroller = (ddEl) =>
      ddEl &&
      (ddEl.querySelector(".ant-select-tree-list-holder") ||
        ddEl.querySelector(".rc-virtual-list-holder") ||
        ddEl.querySelector(".ant-select-dropdown-menu"));

    let okCount = 0;
    for (const optText of targets) {
      if (isMulti && getAntSelectTagItems(selBox).some((t) => t.text === optText)) {
        okCount += 1;
        continue;
      }

      trigger.scrollIntoView({ block: "center" });
      await sleep(100);
      let dd = selBox.classList.contains("ant-select-open") ? findOpenDropdownForSelect(selBox) : null;
      if (!dd) {
        clickAntTrigger(trigger);
        dd = await waitForCondition(() => findOpenDropdownForSelect(selBox), 2000, 90);
      }
      if (!dd) continue;

      const searchInp = selBox.querySelector('input[type="search"], input');
      let usedSearch = false;
      if ((opts.searchable || isLang) && searchInp && !searchInp.readOnly && !searchInp.disabled) {
        setReactInputValue(searchInp, optText);
        usedSearch = true;
        await sleep(340);
      }

      const activeDd = findOpenDropdownForSelect(selBox) || dd;
      if (isLang && Eng.NCM_CHINESE_SUB_SET.has(optText)) {
        const closedSw = Array.from(activeDd.querySelectorAll(".ant-select-tree-switcher_close")).filter(isElVisible);
        if (closedSw.length) {
          closedSw.forEach((sw) => sw.click());
          await sleep(260);
        }
      }

      const initScroller = getScroller(activeDd);
      if (initScroller && initScroller.scrollTop > 0) {
        initScroller.scrollTop = 0;
        try { initScroller.dispatchEvent(new Event("scroll")); } catch (_) {}
        await sleep(150);
      }

      const maxSteps = isLang ? 95 : 45;
      let hit = null;
      for (let step = 0; step < maxSteps; step++) {
        const curDd = findOpenDropdownForSelect(selBox) || activeDd;
        const rows = Array.from(
          curDd.querySelectorAll(`.ant-select-tree-node-content-wrapper, ${ANT_OPTION_SELECTOR}`)
        ).filter((el) => isElVisible(el) || document.hidden);
        hit =
          rows.find((r) => String(r.innerText || "").trim() === optText) ||
          (!opts.strictExact && rows.find((r) => String(r.innerText || "").trim().startsWith(optText + " "))) ||
          (!opts.strictExact && rows.find((r) => String(r.innerText || "").trim().includes(optText)));
        if (hit) break;
        const sc = getScroller(curDd);
        if (sc && sc.scrollTop + sc.clientHeight < sc.scrollHeight - 4) {
          const prev = sc.scrollTop;
          sc.scrollTop += Math.max(120, Math.floor(sc.clientHeight * 0.65));
          try { sc.dispatchEvent(new Event("scroll")); } catch (_) {}
          await sleep(130);
          if (sc.scrollTop === prev) break;
        } else {
          break;
        }
      }

      if (hit) {
        if (!isOptionElAlreadySelected(hit)) {
          hit.scrollIntoView({ block: "nearest" });
          hit.click();
        }
        okCount += 1;
        await sleep(220);
      }
      if (usedSearch && searchInp) {
        try { setReactInputValue(searchInp, ""); } catch (_) {}
        await sleep(120);
      }
    }
    safeDismissDropdown();
    await sleep(160);
    return { ok: okCount > 0, matched: okCount, total: targets.length };
  }

  async function fillWikiArtistSelect(fId, labelText, artists, logFn = () => {}) {
    const item = getFieldContainerByIdOrLabel(fId, labelText);
    if (!item || isFieldContainerLocked(item, "select")) return { ok: false, reason: "locked" };
    const selBox = item.querySelector(".ant-select");
    const trigger = getAntSelectTrigger(selBox);
    const inp = selBox.querySelector("input");
    if (!inp) return { ok: false, reason: "missing" };

    await clearAntSelectTagsAsync(selBox);
    await sleep(160);

    let okCount = 0;
    for (const art of artists || []) {
      const isLinked = !!(art && art.ncm_id && !art.unlinked);
      const idStr = isLinked ? String(art.ncm_id).trim() : "";
      const displayName = String((art && (art.ncm_name || art.name)) || idStr || "").trim();
      if (!idStr && !displayName) continue;

      const keywords = isLinked ? [idStr, displayName].filter(Boolean) : [displayName];
      let picked = false;
      for (const kw of keywords) {
        trigger.scrollIntoView({ block: "center" });
        await sleep(100);
        if (!selBox.classList.contains("ant-select-open")) {
          clickAntTrigger(trigger);
          await sleep(180);
        }
        setReactInputValue(inp, kw);
        await sleep(340);

        if (isLinked) {
          const hit = await waitForCondition(() => {
            const dd = findOpenDropdownForSelect(selBox);
            if (!dd) return false;
            const rows = Array.from(dd.querySelectorAll(ANT_OPTION_SELECTOR)).filter((el) => isElVisible(el) || document.hidden);
            const valid = rows.filter((r) => {
              const t = String(r.innerText || "").trim();
              if (!t || /(?:点击直接添加|加载中|暂无数据)/.test(t)) return false;
              if (t === idStr && !r.querySelector("img")) return false;
              return true;
            });
            return (
              valid.find((r) => String(r.innerText || "").toLowerCase().includes(displayName.toLowerCase())) ||
              (kw === idStr ? valid.find((r) => !!r.querySelector("img")) : null) ||
              false
            );
          }, 4500, 150);

          if (hit) {
            hit.click();
            await sleep(260);
            picked = true;
            okCount += 1;
            break;
          }
          setReactInputValue(inp, "");
          await sleep(150);
        } else {
          const directAdd = await waitForCondition(() => {
            const dd = findOpenDropdownForSelect(selBox);
            if (!dd) return false;
            return Array.from(dd.querySelectorAll("a, button, span, div")).find(
              (el) => isElVisible(el) && el.children.length === 0 && (el.innerText || "").includes("点击直接添加")
            ) || false;
          }, 1500, 150);
          if (directAdd) {
            directAdd.click();
            picked = true;
            okCount += 1;
            await sleep(260);
            break;
          }
          inp.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, bubbles: true }));
          picked = true;
          okCount += 1;
          await sleep(260);
          break;
        }
      }
      if (!picked) {
        logFn(`  [提示] ${labelText}「${displayName}」未能匹配下拉项，已跳过，请提交前手动补选`);
      }
    }
    safeDismissDropdown();
    return { ok: okCount > 0 };
  }

  function toPageFile(file) {
    if (!file) return null;
    const pw = getPageWindow();
    const FileCtor = (pw && pw.File) || File;
    const ext = (String(file.name || "").match(/\.([^.]+)$/) || ["", ""])[1].toLowerCase();
    const mimeMap = {
      flac: "audio/flac",
      wav: "audio/wav",
      ape: "audio/ape",
      mp3: "audio/mpeg",
      m4a: "audio/m4a",
      jpg: "image/jpeg",
      jpeg: "image/jpeg",
      png: "image/png",
    };
    const mime = file.type || mimeMap[ext] || "application/octet-stream";
    try {
      if (file instanceof FileCtor && file.type === mime) return file;
      return new FileCtor([file], file.name || "audio.flac", {
        type: mime,
        lastModified: file.lastModified || Date.now(),
      });
    } catch (_) {
      return new File([file], file.name || "audio.flac", { type: mime, lastModified: Date.now() });
    }
  }

  function injectFileToInput(fileInput, file) {
    const pw = getPageWindow();
    const pageFile = toPageFile(file);
    try { fileInput.value = ""; } catch (_) {}
    const DtCtor = (pw && pw.DataTransfer) || DataTransfer;
    const dt = new DtCtor();
    dt.items.add(pageFile);
    fileInput.files = dt.files;
    const EvCtor = (pw && pw.Event) || Event;
    fileInput.dispatchEvent(new EvCtor("change", { bubbles: true }));
  }

  async function uploadWikiAlbumCover(coverFile, logFn = () => {}) {
    if (!coverFile) return { ok: false, reason: "empty" };
    installNcmAntiStallHooks();
    const item = getFieldContainerByIdOrLabel("f-img", "专辑图片");
    if (!item || isFieldContainerLocked(item, "img")) return { ok: false, reason: "locked" };
    const inp = item.querySelector('input[type="file"][accept*=".jpg"], input[type="file"]');
    if (!inp) return { ok: false, reason: "missing" };

    const errorsBefore = new Set(getVisibleAntErrors());
    injectFileToInput(inp, coverFile);
    logFn("正在上传新封面并等待裁剪弹窗...");

    const modal = await waitForCondition(() => {
      const m = Array.from(document.querySelectorAll(".ant-modal, [role='dialog']")).find(isElVisible);
      if (!m) return false;
      const img = m.querySelector(".cropper-canvas img, .cropper-container img");
      return m.querySelector(".cropper-container") && img && img.complete && img.naturalWidth > 0 ? m : false;
    }, 60000, 300);

    if (!modal) {
      const freshErr = getVisibleAntErrors().find((e) => !errorsBefore.has(e));
      return { ok: false, reason: freshErr || "裁剪弹窗等待超时" };
    }
    await sleep(400);
    const confirmBtn =
      modal.querySelector(".ant-modal-footer .ant-btn-primary") ||
      Array.from(modal.querySelectorAll("button")).find((b) => isElVisible(b) && /^\s*确\s*定\s*$/.test(b.innerText || ""));
    if (confirmBtn && !confirmBtn.disabled) confirmBtn.click();

    const closed = await waitForCondition(() => !modal.isConnected || !isElVisible(modal), 60000, 300);
    return { ok: !!closed, reason: closed ? "" : "确认裁剪等待超时" };
  }

  async function checkAgreementCheckbox() {
    const label = Array.from(document.querySelectorAll("label.ant-checkbox-wrapper")).find(
      (el) => /内容发布需知|同意/.test(el.innerText || "")
    );
    if (!label) return false;
    const inp = label.querySelector('input[type="checkbox"]');
    if (inp && inp.checked) return true;
    label.scrollIntoView({ block: "center" });
    await sleep(100);
    label.click();
    await sleep(180);
    return true;
  }

  function findSubmitReviewButton() {
    return Array.from(document.querySelectorAll("button")).find(
      (b) => isElVisible(b) && /^\s*提\s*交\s*审\s*核\s*$/.test(String(b.innerText || "").trim())
    );
  }

  function scrollToSubmitReviewButton(btn = null, uiWin = null, uiDoc = null) {
    const target = btn || findSubmitReviewButton();
    if (!target) return false;
    try {
      target.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" });
    } catch (_) {
      try { target.scrollIntoView(false); } catch (__) {}
    }
    // Also ensure any inner scrollable container and top wrapper frame show the submit button clearly
    try {
      let parent = target.parentElement;
      while (parent && parent !== document.body && parent !== document.documentElement) {
        const style = window.getComputedStyle(parent);
        if (/(auto|scroll)/.test(style.overflowY || "") && parent.scrollHeight > parent.clientHeight + 20) {
          const pRect = parent.getBoundingClientRect();
          const tRect = target.getBoundingClientRect();
          const delta = tRect.bottom - pRect.bottom + 120;
          if (delta > 0) parent.scrollTop += delta;
        }
        parent = parent.parentElement;
      }
    } catch (_) {}
    try {
      const docEl = document.scrollingElement || document.documentElement || document.body;
      if (docEl && docEl.scrollHeight > docEl.clientHeight + 20) {
        const rect = target.getBoundingClientRect();
        const vh = window.innerHeight || docEl.clientHeight || 720;
        if (rect.bottom > vh - 40 || rect.top < 0) {
          window.scrollTo({ top: Math.max(0, docEl.scrollTop + rect.top - Math.round(vh * 0.65)), behavior: "smooth" });
        }
      }
    } catch (_) {}
    try {
      if (uiWin && uiWin !== window && uiDoc) {
        const topEl = uiDoc.scrollingElement || uiDoc.documentElement || uiDoc.body;
        if (topEl && topEl.scrollHeight > topEl.clientHeight + 40) {
          uiWin.scrollTo({ top: topEl.scrollHeight, behavior: "smooth" });
        }
      }
    } catch (_) {}
    return true;
  }

  function isSubmitSuccessModalVisible() {
    return Array.from(document.querySelectorAll(".ant-modal, [role='dialog']")).some((m) => {
      if (!isElVisible(m)) return false;
      const title = String((m.querySelector(".ant-modal-title") && m.querySelector(".ant-modal-title").innerText) || "");
      return title.includes("提交成功");
    });
  }

  // =========================================================================
  // 3. Input Shield (Blocks human mouse & keyboard, never synthetic autofill events!)
  // =========================================================================
  function createInputShield(uiDoc, uiWin, shieldElGetter = null) {
    let active = false;
    const kbEvents = ["keydown", "keypress", "keyup", "beforeinput", "compositionstart", "paste", "cut"];
    const ptrEvents = ["wheel", "mousedown", "mouseup", "pointerdown", "pointerup", "click", "dblclick", "contextmenu"];

    const kbGuard = (ev) => {
      if (!active || !ev || !ev.isTrusted) return;
      ev.preventDefault();
      ev.stopImmediatePropagation();
    };
    const ptrGuard = (ev) => {
      if (!active || !ev || !ev.isTrusted) return;
      try {
        const path = typeof ev.composedPath === "function" ? ev.composedPath() : [];
        if (path.some((n) => n && n.id && (String(n.id).startsWith("ncm-sw-hud") || String(n.id) === "swMiniProgress"))) {
          return;
        }
      } catch (_) {}
      ev.preventDefault();
      ev.stopImmediatePropagation();
    };

    const getTargets = () => {
      const set = new Set();
      [window, document, uiWin, uiDoc, getPageWindow()].forEach((t) => {
        if (t && typeof t.addEventListener === "function") set.add(t);
      });
      return Array.from(set);
    };

    return {
      setActive(flag) {
        if (flag === active) return;
        active = !!flag;
        try {
          const el = typeof shieldElGetter === "function" ? shieldElGetter() : null;
          if (el) el.classList.toggle("hidden", !active);
        } catch (_) {}
        if (active) {
          try {
            if (uiDoc && uiDoc.activeElement && typeof uiDoc.activeElement.blur === "function") uiDoc.activeElement.blur();
            if (document && document.activeElement && typeof document.activeElement.blur === "function") document.activeElement.blur();
          } catch (_) {}
        }
        for (const t of getTargets()) {
          for (const ev of kbEvents) {
            try {
              if (active) t.addEventListener(ev, kbGuard, true);
              else t.removeEventListener(ev, kbGuard, true);
            } catch (_) {}
          }
          for (const ev of ptrEvents) {
            try {
              if (active) t.addEventListener(ev, ptrGuard, true);
              else t.removeEventListener(ev, ptrGuard, true);
            } catch (_) {}
          }
        }
      },
    };
  }

  // =========================================================================
  // 4. Pure-JS 1:1 Cover Processor (Aligned 1:1 with Upload Helper's 7 Modes)
  // =========================================================================
  function evaluateCoverResolution(w, h) {
    if (!w || !h) {
      return { allowed: true, level: "ok", maxSide: 0, targetSide: 600, message: null };
    }
    const maxSide = Math.max(w, h);
    if (maxSide <= 300) {
      return {
        allowed: false,
        level: "blocked",
        maxSide,
        targetSide: 600,
        message: `分辨率 ${w}×${h} 低于 300×300，不允许使用`,
      };
    }
    if (maxSide < 600) {
      return {
        allowed: true,
        level: "warn",
        maxSide,
        targetSide: 600,
        message: `分辨率 ${w}×${h} 低于 600×600 基准，建议换用高清封面`,
      };
    }
    return { allowed: true, level: "ok", maxSide, targetSide: maxSide, message: null };
  }

  function loadImageFromBlob(blob) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => resolve({ img, url });
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error("图片解码失败"));
      };
      img.src = url;
    });
  }

  function detectBorderPadMode(img) {
    const c = document.createElement("canvas");
    const sampleW = Math.min(img.naturalWidth, 160);
    const sampleH = Math.min(img.naturalHeight, 160);
    c.width = sampleW;
    c.height = sampleH;
    const ctx = c.getContext("2d");
    ctx.drawImage(img, 0, 0, sampleW, sampleH);
    const data = ctx.getImageData(0, 0, sampleW, sampleH).data;
    let lumaSum = 0;
    let count = 0;
    const samplePx = (x, y) => {
      const idx = (y * sampleW + x) * 4;
      lumaSum += 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
      count++;
    };
    for (let x = 0; x < sampleW; x += 2) {
      samplePx(x, 0);
      samplePx(x, sampleH - 1);
    }
    for (let y = 0; y < sampleH; y += 2) {
      samplePx(0, y);
      samplePx(sampleW - 1, y);
    }
    return (count ? lumaSum / count : 0) >= 150 ? "pad_white" : "pad_black";
  }

  function sampleCoverEdgeColor(img) {
    const c = document.createElement("canvas");
    c.width = 32;
    c.height = 32;
    const ctx = c.getContext("2d");
    ctx.drawImage(img, 0, 0, 32, 32);
    const data = ctx.getImageData(0, 0, 32, 32).data;
    let r = 0, g = 0, b = 0, n = 0;
    for (let y = 0; y < 32; y++) {
      for (let x = 0; x < 32; x++) {
        if (x >= 2 && x < 30 && y >= 2 && y < 30) continue;
        const idx = (y * 32 + x) * 4;
        r += data[idx] || 0;
        g += data[idx + 1] || 0;
        b += data[idx + 2] || 0;
        n++;
      }
    }
    return n ? `rgb(${Math.round(r / n)}, ${Math.round(g / n)}, ${Math.round(b / n)})` : "rgb(0, 0, 0)";
  }

  async function processCoverToSquare(blob, mode = "auto", threshold = 1.2) {
    const { img, url } = await loadImageFromBlob(blob);
    const ow = img.naturalWidth || img.width;
    const oh = img.naturalHeight || img.height;
    const resEval = evaluateCoverResolution(ow, oh);
    if (!resEval.allowed) {
      URL.revokeObjectURL(url);
      throw new Error(resEval.message);
    }
    const minSize = 600;
    const ratio = Math.max(ow, oh) / Math.max(1, Math.min(ow, oh));
    const recommendedMode = ratio <= (threshold || 1.2) ? "stretch" : detectBorderPadMode(img);
    const appliedMode = mode === "auto" ? recommendedMode : mode;
    const minOrigSide = Math.min(ow, oh);
    if (appliedMode === "crop" && minOrigSide < 300) {
      URL.revokeObjectURL(url);
      throw new Error(`分辨率 ${ow}×${oh} 最短边低于 300px，无法使用强行裁剪`);
    }
    const targetSide = Math.min(2400, appliedMode === "crop" ? Math.max(minOrigSide, minSize) : Math.max(ow, oh, minSize));

    const canvas = document.createElement("canvas");
    canvas.width = targetSide;
    canvas.height = targetSide;
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";

    if (appliedMode === "crop") {
      const sx = Math.floor((ow - minOrigSide) / 2);
      const sy = Math.floor((oh - minOrigSide) / 2);
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, targetSide, targetSide);
      ctx.drawImage(img, sx, sy, minOrigSide, minOrigSide, 0, 0, targetSide, targetSide);
    } else if (appliedMode === "stretch") {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, targetSide, targetSide);
      ctx.drawImage(img, 0, 0, targetSide, targetSide);
    } else {
      if (appliedMode === "pad_blur") {
        ctx.fillStyle = sampleCoverEdgeColor(img);
        ctx.fillRect(0, 0, targetSide, targetSide);
        const bgScale = Math.max(targetSide / ow, targetSide / oh);
        const bgW = Math.max(targetSide, Math.round(ow * bgScale));
        const bgH = Math.max(targetSide, Math.round(oh * bgScale));
        const blurPx = Math.max(12, Math.round(targetSide / 22));
        ctx.save();
        try {
          if ("filter" in ctx) ctx.filter = `blur(${blurPx}px)`;
        } catch (_) {}
        ctx.drawImage(img, Math.round((targetSide - bgW) / 2), Math.round((targetSide - bgH) / 2), bgW, bgH);
        ctx.restore();
        ctx.fillStyle = "rgba(0, 0, 0, 0.18)";
        ctx.fillRect(0, 0, targetSide, targetSide);
      } else if (appliedMode === "pad_edge") {
        ctx.fillStyle = sampleCoverEdgeColor(img);
        ctx.fillRect(0, 0, targetSide, targetSide);
      } else {
        ctx.fillStyle = appliedMode === "pad_white" ? "#ffffff" : "#000000";
        ctx.fillRect(0, 0, targetSide, targetSide);
      }
      const scale = targetSide / Math.max(ow, oh);
      const nw = Math.max(1, Math.round(ow * scale));
      const nh = Math.max(1, Math.round(oh * scale));
      ctx.drawImage(img, Math.floor((targetSide - nw) / 2), Math.floor((targetSide - nh) / 2), nw, nh);
    }
    URL.revokeObjectURL(url);

    const outBlob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.92));
    const file = new File([outBlob], "album_cover_1x1.jpg", { type: "image/jpeg" });
    return {
      file,
      previewUrl: URL.createObjectURL(outBlob),
      origWidth: ow,
      origHeight: oh,
      width: targetSide,
      height: targetSide,
      appliedMode,
      recommendedMode,
    };
  }

  // =========================================================================
  // 4B. /wiki/album Live Tracklist Disc Splitting & Drag-Sort Automation
  // =========================================================================
  function getWikiSongsContainer() {
    return document.getElementById("songs") || getFieldContainerByIdOrLabel("f-songs", "歌曲列表");
  }

  function getWikiDiscBlocks() {
    const container = getWikiSongsContainer();
    if (!container) return [];
    const blocks = [];
    for (const child of Array.from(container.children)) {
      const txt = String(child.innerText || "");
      const m = txt.match(/Disc\s*0*(\d+)/i);
      const table = child.querySelector("table");
      if (m && table) {
        blocks.push({
          discNo: parseInt(m[1], 10) || blocks.length + 1,
          discLabel: `Disc ${String(parseInt(m[1], 10) || blocks.length + 1).padStart(2, "0")}`,
          el: child,
          table,
        });
      }
    }
    return blocks;
  }

  function readWikiDiscRows(discBlock) {
    if (!discBlock || !discBlock.table) return [];
    const tbody = discBlock.table.querySelector("tbody");
    if (!tbody) return [];
    const out = [];
    const allTrs = Array.from(tbody.children).filter((el) => el.tagName === "TR");
    for (let domIdx = 0; domIdx < allTrs.length; domIdx++) {
      const tr = allTrs[domIdx];
      if (tr.classList.contains("ant-table-measure-row") || tr.classList.contains("ant-table-placeholder")) continue;
      const link = tr.querySelector('a[href*="song?id="], a[href*="songId="]');
      let songId = "";
      if (link) {
        const href = String(link.getAttribute("href") || "");
        const sm = href.match(/[?&](?:id|songId)=(\d+)/i);
        if (sm) songId = sm[1];
      }
      const tds = Array.from(tr.querySelectorAll("td"));
      const no = parseInt(String((tds[0] && tds[0].innerText) || "").trim(), 10) || out.length + 1;
      const songName = String((tds[1] && tds[1].innerText) || "").trim();
      out.push({ tr, domIdx, listIdx: out.length, songId, no, songName });
    }
    return out;
  }

  function findWikiSongControlButton(scopeEl, labelRe) {
    if (!scopeEl) return null;
    return Array.from(scopeEl.querySelectorAll("button")).find(
      (b) => isElVisible(b) && !b.disabled && labelRe.test(String(b.innerText || "").replace(/\s+/g, ""))
    ) || null;
  }

  async function dragWikiDiscRow(discBlock, fromListIdx, toListIdx) {
    const rows = readWikiDiscRows(discBlock);
    const fromItem = rows[fromListIdx];
    const toItem = rows[toListIdx];
    if (!fromItem || !toItem || fromListIdx === toListIdx) return false;
    const handle = fromItem.tr.querySelector(".anticon") || fromItem.tr.querySelector("svg")?.closest("span");
    if (!handle) return false;

    const beforeIds = rows.map((r) => r.songId || r.songName).join("|");
    fromItem.tr.scrollIntoView({ block: "center" });
    await sleep(60);

    // Drive react-drag-listview (86Tm): mousedown on .anticon -> dragstart -> dragenter -> dragend
    let dt = null;
    try {
      dt = new DataTransfer();
    } catch (_) {
      dt = { setData() {}, getData() { return ""; }, effectAllowed: "move", dropEffect: "move" };
    }
    const dispatchDrag = (target, type) => {
      let ev;
      try {
        ev = new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt });
      } catch (_) {
        ev = new Event(type, { bubbles: true, cancelable: true });
        try { Object.defineProperty(ev, "dataTransfer", { value: dt }); } catch (__) {}
      }
      target.dispatchEvent(ev);
    };

    handle.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 }));
    await sleep(45);
    dispatchDrag(fromItem.tr, "dragstart");
    await sleep(60);
    dispatchDrag(toItem.tr, "dragenter");
    await sleep(60);
    dispatchDrag(toItem.tr, "dragover");
    await sleep(30);
    dispatchDrag(fromItem.tr, "dragend");
    await sleep(180);

    const afterIds = readWikiDiscRows(discBlock).map((r) => r.songId || r.songName).join("|");
    return afterIds !== beforeIds;
  }

  async function moveWikiSongsAcrossDiscs(originDiscBlock, songIdSet, targetDiscNo, logFn = () => {}) {
    const btn = findWikiSongControlButton(originDiscBlock.el, /调整歌曲盘符/);
    if (!btn) {
      logFn(`  [提示] Disc ${String(originDiscBlock.discNo).padStart(2, "0")} 未找到「调整歌曲盘符」按钮（可能无权限或单碟锁定）`);
      return false;
    }
    btn.scrollIntoView({ block: "center" });
    await sleep(80);
    btn.click();

    const modal = await waitForCondition(() => {
      return Array.from(document.querySelectorAll(".ant-modal")).find(
        (m) => isElVisible(m) && String((m.querySelector(".ant-modal-title") && m.querySelector(".ant-modal-title").innerText) || "").includes("调整歌曲盘符")
      ) || false;
    }, 5000, 120);
    if (!modal) return false;
    await sleep(220);

    // Map live origin disc rows (no -> songId) so we match exact modal checkboxes
    const originRows = readWikiDiscRows(originDiscBlock);
    const targetNos = new Set();
    for (const r of originRows) {
      if (r.songId && songIdSet.has(String(r.songId))) targetNos.add(String(r.no));
    }

    const modalTrs = Array.from(modal.querySelectorAll("tbody tr")).filter(
      (tr) => !tr.classList.contains("ant-table-measure-row") && !tr.classList.contains("ant-table-placeholder")
    );
    let ticked = 0;
    for (const tr of modalTrs) {
      const rowKey = String(tr.getAttribute("data-row-key") || "").trim();
      const tds = Array.from(tr.querySelectorAll("td"));
      const noTxt = rowKey || String((tds[1] && tds[1].innerText) || "").trim();
      if (targetNos.has(noTxt)) {
        const cb = tr.querySelector('input[type="checkbox"]');
        if (cb && !cb.checked) {
          cb.click();
          ticked += 1;
          await sleep(60);
        }
      }
    }
    if (!ticked) {
      const cancelBtn = Array.from(modal.querySelectorAll("button")).find((b) => /取消/.test(b.innerText || ""));
      if (cancelBtn) cancelBtn.click();
      await sleep(200);
      return false;
    }

    // Select target disc in the modal's "移动到光盘" AntD Select
    const targetLabel = `Disc ${String(targetDiscNo).padStart(2, "0")}`;
    const selBox = modal.querySelector(".ant-select");
    if (!selBox) return false;
    const trigger = getAntSelectTrigger(selBox);
    clickAntTrigger(trigger);
    await sleep(220);

    const opt = await waitForCondition(() => {
      const dd = findOpenDropdownForSelect(selBox);
      if (!dd) return false;
      const items = Array.from(dd.querySelectorAll(ANT_OPTION_SELECTOR)).filter((el) => isElVisible(el) || document.hidden);
      return items.find((el) => String(el.innerText || "").trim() === targetLabel) ||
        items.find((el) => String(el.innerText || "").includes(targetLabel)) ||
        false;
    }, 3000, 120);
    if (!opt) {
      safeDismissDropdown();
      return false;
    }
    opt.click();
    await sleep(200);

    const okBtn = modal.querySelector(".ant-modal-footer .ant-btn-primary") ||
      Array.from(modal.querySelectorAll("button")).find((b) => /^\s*确\s*定\s*$/.test(String(b.innerText || "").trim()));
    if (!okBtn) return false;
    okBtn.click();
    await waitForCondition(() => !modal.isConnected || !isElVisible(modal), 5000, 140);
    await sleep(280);
    return true;
  }

  async function applyWikiAlbumDiscAndTrackOrder(trackOrderDiff, logFn = () => {}) {
    if (!trackOrderDiff || !trackOrderDiff.changed || !Array.isArray(trackOrderDiff.targetOrder) || !trackOrderDiff.targetOrder.length) {
      return { ok: true, reason: "no_change" };
    }
    const container = getWikiSongsContainer();
    if (!container) return { ok: false, reason: "未找到歌曲列表区域" };

    const targetOrder = trackOrderDiff.targetOrder;
    const targetDiscCount = targetOrder.reduce((m, x) => Math.max(m, Number(x.disc || 1)), 1);
    const targetDiscBySongId = new Map(targetOrder.map((x) => [String(x.songId), Number(x.disc || 1)]));

    // Step 1: Add discs until we have at least targetDiscCount discs
    let blocks = getWikiDiscBlocks();
    let addGuard = 0;
    while (blocks.length < targetDiscCount && addGuard < 12) {
      addGuard += 1;
      const addBtn = findWikiSongControlButton(container, /添加光盘/);
      if (!addBtn) {
        logFn("  [提示] 当前专辑页未提供「添加光盘」按钮（可能已锁定分碟权限），跳过分碟操作");
        break;
      }
      const prevLen = blocks.length;
      addBtn.scrollIntoView({ block: "center" });
      await sleep(80);
      addBtn.click();
      await waitForCondition(() => getWikiDiscBlocks().length > prevLen, 3000, 120);
      await sleep(180);
      blocks = getWikiDiscBlocks();
    }

    // Step 2: Move songs that belong to a different disc using "调整歌曲盘符"
    if (blocks.length >= 2) {
      for (let pass = 0; pass < 16; pass++) {
        blocks = getWikiDiscBlocks();
        let movedAny = false;
        for (const blk of blocks) {
          const rows = readWikiDiscRows(blk);
          const byTargetDisc = new Map();
          for (const r of rows) {
            if (!r.songId) continue;
            const wantDisc = targetDiscBySongId.get(String(r.songId));
            if (wantDisc && wantDisc !== blk.discNo && wantDisc <= blocks.length) {
              if (!byTargetDisc.has(wantDisc)) byTargetDisc.set(wantDisc, new Set());
              byTargetDisc.get(wantDisc).add(String(r.songId));
            }
          }
          for (const [wantDisc, idSet] of byTargetDisc.entries()) {
            logFn(`  移动 ${idSet.size} 首歌曲：Disc ${String(blk.discNo).padStart(2, "0")} → Disc ${String(wantDisc).padStart(2, "0")}`);
            const ok = await moveWikiSongsAcrossDiscs(blk, idSet, wantDisc, logFn);
            if (ok) {
              movedAny = true;
              break;
            }
          }
          if (movedAny) break;
        }
        if (!movedAny) break;
      }
    }

    // Step 3: Delete trailing empty discs if merged down to fewer discs
    blocks = getWikiDiscBlocks();
    for (let i = blocks.length - 1; i >= targetDiscCount; i--) {
      const blk = blocks[i];
      if (!blk || readWikiDiscRows(blk).length > 0) continue;
      const delBtn = findWikiSongControlButton(blk.el, /删除光盘/);
      if (!delBtn) continue;
      delBtn.scrollIntoView({ block: "center" });
      await sleep(80);
      delBtn.click();
      const confirmBtn = await waitForCondition(() => {
        const pops = Array.from(document.querySelectorAll(".ant-popover, .ant-popconfirm")).filter(isElVisible);
        for (const p of pops) {
          const ok = p.querySelector(".ant-btn-primary") || Array.from(p.querySelectorAll("button")).find((b) => /确定/.test(b.innerText || ""));
          if (ok) return ok;
        }
        return false;
      }, 2500, 100);
      if (confirmBtn) {
        confirmBtn.click();
        await sleep(260);
      }
    }

    // Step 4: Sort tracks within each disc to match exact target order
    blocks = getWikiDiscBlocks();
    let totalMoves = 0;
    let sortBlocked = false;
    for (const blk of blocks) {
      const wantIds = targetOrder.filter((x) => Number(x.disc || 1) === blk.discNo).map((x) => String(x.songId));
      if (wantIds.length <= 1) continue;
      for (let targetIdx = 0; targetIdx < wantIds.length; targetIdx++) {
        const liveRows = readWikiDiscRows(blk);
        const wantId = wantIds[targetIdx];
        const curIdx = liveRows.findIndex((r) => String(r.songId) === wantId);
        if (curIdx < 0 || curIdx === targetIdx) continue;
        const ok = await dragWikiDiscRow(blk, curIdx, targetIdx);
        if (!ok) {
          sortBlocked = true;
          logFn(`  [提示] Disc ${String(blk.discNo).padStart(2, "0")} 拖拽排序未生效（可能已锁定排序权限），请提交前手动核对曲序`);
          break;
        }
        totalMoves += 1;
      }
    }

    return { ok: !sortBlocked, moves: totalMoves, reason: sortBlocked ? "部分曲序未完成拖拽" : "" };
  }

  // =========================================================================
  // 4C. REPEAT-ERROR WORKER & HELPER MODE (/wiki/album-repeat-error?albumId=...)
  // =========================================================================
  if (isRepeatErrorWikiPage) {
    installNcmAntiStallHooks();
    const repAlbumId = getUrlParam("albumId");
    if (repAlbumId) {
      mountRepeatErrorAssistant(repAlbumId);
    }
    return;
  }

  async function fillRepeatErrorFormOnPage(linksRaw, notesText, shield, logFn = () => {}) {
    const links = [...new Set(
      (Array.isArray(linksRaw) ? linksRaw : [])
        .map((x) => {
          const id = Eng.extractNcmAlbumIdFromInput(x);
          return id ? Eng.buildDuplicateAlbumUrl(id) : String(x || "").trim();
        })
        .filter((u) => /^https:\/\/music\.163\.com\//i.test(u) && u.includes("id="))
    )];
    if (!links.length) return { ok: false, reason: "没有有效的冲突专辑链接" };

    const ready = await waitForCondition(() => {
      const box = getFieldContainerByIdOrLabel("f-link", "冲突专辑页面链接");
      return !!(box && box.querySelector("input"));
    }, 10000, 180);
    if (!ready) return { ok: false, reason: "未检测到冲突专辑输入框" };

    const linkBox = getFieldContainerByIdOrLabel("f-link", "冲突专辑页面链接");
    if (isFieldContainerLocked(linkBox, "input")) {
      return { ok: false, reason: "当前专辑的重复专辑报错字段已被锁定" };
    }

    // Add extra link inputs if reporting more than 1 conflicting album
    const getLinkInputs = () =>
      Array.from(linkBox.querySelectorAll("input:not([type='hidden']):not([type='checkbox'])")).filter(isElVisible);

    let addGuard = 0;
    while (getLinkInputs().length < links.length && addGuard < 15) {
      addGuard += 1;
      const addBtn = Array.from(linkBox.querySelectorAll("button")).find(
        (b) => isElVisible(b) && !b.disabled && /新增冲突专辑/.test(String(b.innerText || ""))
      );
      if (!addBtn) break;
      const prevCount = getLinkInputs().length;
      addBtn.scrollIntoView({ block: "center" });
      await sleep(80);
      addBtn.click();
      await waitForCondition(() => getLinkInputs().length > prevCount, 2500, 100);
      await sleep(120);
    }

    const inputs = getLinkInputs();
    let filledCount = 0;
    for (let i = 0; i < links.length && i < inputs.length; i++) {
      const inp = inputs[i];
      inp.scrollIntoView({ block: "center" });
      await sleep(60);
      inp.focus();
      setReactInputValue(inp, links[i]);
      inp.dispatchEvent(new Event("blur", { bubbles: true }));
      filledCount += 1;
      logFn(`已填入冲突专辑 ${i + 1}：${links[i]}`);
      await sleep(120);
    }

    if (String(notesText || "").trim()) {
      const noteRes = await fillWikiTextField("", "补充备注", String(notesText).trim());
      logFn(`补充备注：${noteRes.ok ? "OK" : "已跳过"}`);
    }
    await checkAgreementCheckbox();
    return { ok: filledCount > 0, filledCount, total: links.length };
  }

  function mountRepeatErrorAssistant(repAlbumId) {
    const { uiDoc, uiWin } = getUiContext();
    const tabTitle = createTabTitleController(uiDoc);
    tabTitle.set(`🔁重复专辑报错 #${repAlbumId}`);

    const hostId = "ncm-sw-repeat-host";
    const old = uiDoc.getElementById(hostId);
    if (old) old.remove();
    const host = uiDoc.createElement("div");
    host.id = hostId;
    uiDoc.body.appendChild(host);
    const shadow = host.attachShadow({ mode: "open" });

    shadow.innerHTML = `
      <style>
        :host { all: initial; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif; }
        * { box-sizing: border-box; }
        .hidden { display: none !important; }
        .rep-shield {
          position: fixed; inset: 0; z-index: 2147482990;
          background: rgba(15, 23, 42, 0.08); box-shadow: inset 0 0 0 3px rgba(230, 0, 38, 0.45);
          cursor: not-allowed; pointer-events: auto; user-select: none;
        }
        .rep-shield-pill {
          position: fixed; top: 14px; left: 50%; transform: translateX(-50%);
          padding: 7px 16px; border-radius: 999px; background: rgba(15, 23, 42, 0.92);
          color: #f8fafc; font-size: 12.5px; font-weight: 600; pointer-events: none;
        }
        .rep-fab {
          position: fixed; right: 24px; bottom: 72px; z-index: 2147483000;
          display: inline-flex; align-items: center; gap: 7px; padding: 10px 16px;
          border-radius: 999px; border: none; background: linear-gradient(135deg, #e60026, #ff3b5c);
          color: #fff; font-size: 13.5px; font-weight: 700; cursor: pointer; font-family: inherit;
          box-shadow: 0 8px 24px rgba(230, 0, 38, 0.35);
        }
        .rep-fab:hover { transform: translateY(-2px); }
        .rep-hud {
          position: fixed; top: 16px; right: 16px; width: 340px; max-width: calc(100vw - 28px);
          background: #fff; border: 1px solid #e2e8f0; border-radius: 12px;
          box-shadow: 0 12px 32px rgba(15, 23, 42, 0.2); z-index: 2147483640; overflow: hidden; color: #0f172a;
        }
        .rep-hud-head {
          display: flex; align-items: center; justify-content: space-between; padding: 9px 12px;
          background: #0f172a; color: #fff; font-size: 12.5px; font-weight: 700;
        }
        .rep-hud-head.ok { background: #15803d; }
        .rep-hud-head.warn { background: #b45309; }
        .rep-hud-head.err { background: #b91c1c; }
        .rep-hud-body { padding: 10px 12px; font-size: 12px; line-height: 1.5; }
        .rep-modal {
          position: fixed; inset: 0; z-index: 2147483120; background: rgba(15, 23, 42, 0.58);
          display: flex; align-items: center; justify-content: center; padding: 24px;
        }
        .rep-card {
          background: #fff; border-radius: 12px; width: 100%; max-width: 680px; max-height: 85vh;
          overflow-y: auto; padding: 18px 20px; box-shadow: 0 20px 50px rgba(15, 23, 42, 0.35);
        }
        .rep-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
        .rep-list { display: flex; flex-direction: column; gap: 8px; margin: 12px 0; max-height: 360px; overflow-y: auto; }
        .rep-item {
          display: flex; align-items: flex-start; gap: 10px; padding: 9px 11px;
          border: 1px solid #e2e8f0; border-radius: 8px; background: #f8fafc;
        }
        .rep-item.high { border-color: #fbbf24; background: #fffbeb; }
        .rep-item img { width: 46px; height: 46px; border-radius: 6px; object-fit: cover; background: #e2e8f0; flex-shrink: 0; }
        .rep-pill { display: inline-block; padding: 1px 7px; border-radius: 999px; font-size: 11px; font-weight: 600; background: #e2e8f0; color: #334155; }
        .rep-pill.amber { background: #fef3c7; color: #92400e; }
        .rep-pill.green { background: #dcfce7; color: #166534; }
        .rep-pill.blue { background: #dbeafe; color: #1d4ed8; }
        .rep-pill.purple { background: #f3e8ff; color: #6b21a8; }
        .rep-btn {
          border: none; border-radius: 7px; padding: 7px 14px; font-size: 12.5px; font-weight: 600;
          cursor: pointer; font-family: inherit;
        }
        .rep-btn-primary { background: #e60026; color: #fff; }
        .rep-btn-primary:hover { background: #c40020; }
        .rep-btn-sec { background: #fff; color: #334155; border: 1px solid #cbd5e1; }
        textarea, input[type="text"] {
          width: 100%; border: 1px solid #cbd5e1; border-radius: 7px; padding: 7px 10px;
          font-size: 12.5px; font-family: inherit; outline: none;
        }
        textarea:focus, input[type="text"]:focus { border-color: #e60026; }
      </style>
      <div id="repShield" class="rep-shield hidden">
        <div class="rep-shield-pill">🔒 正在自动填入重复专辑报错表单，请勿操作鼠标和键盘</div>
      </div>
      <button type="button" class="rep-fab" id="btnRepDetectFab">🔁 自动检测重复专辑并填表</button>
      <div class="rep-hud hidden" id="repHud">
        <div class="rep-hud-head" id="repHudHead">
          <span id="repHudTitle">⏳ 重复专辑报错自动填表</span>
          <button type="button" class="rep-btn rep-btn-sec" id="btnCloseRepHud" style="padding:2px 8px;font-size:11px;">关闭</button>
        </div>
        <div class="rep-hud-body" id="repHudBody">准备中...</div>
      </div>
      <div class="rep-modal hidden" id="repModal">
        <div class="rep-card">
          <div class="rep-row" style="margin-bottom:8px;">
            <strong style="font-size:16px;">🔁 自动检测网易云重复专辑</strong>
            <button type="button" class="rep-btn rep-btn-sec" id="btnCloseRepModal" style="padding:4px 10px;">关闭</button>
          </div>
          <div id="repModalStatus" style="font-size:12.5px;color:#475569;">正在检索站内疑似重复专辑...</div>
          <div id="repModalList" class="rep-list"></div>
          <div style="margin-top:8px;">
            <label style="display:block;font-size:12px;font-weight:600;color:#475569;margin-bottom:4px;">补充备注（可选）</label>
            <textarea id="repModalNotes" rows="2">站内存在重复专辑，请核实合并</textarea>
          </div>
          <div class="rep-row" style="margin-top:12px;">
            <button type="button" class="rep-btn rep-btn-sec" id="btnRepRescan">🔄 重新检测</button>
            <button type="button" class="rep-btn rep-btn-primary" id="btnRepFillNow" disabled>📝 自动填入当前报重表单</button>
          </div>
        </div>
      </div>
    `;

    const r$ = (id) => shadow.getElementById(id);
    const shield = createInputShield(uiDoc, uiWin, () => r$("repShield"));
    let submittedDone = false;
    let submitTimer = null;

    const watchSubmit = () => {
      if (submitTimer) clearInterval(submitTimer);
      submitTimer = setInterval(() => {
        if (submittedDone) { clearInterval(submitTimer); return; }
        if (isSubmitSuccessModalVisible()) {
          submittedDone = true;
          clearInterval(submitTimer);
          tabTitle.set(`✅已提交 重复专辑报错 #${repAlbumId}`);
          r$("repHud").classList.remove("hidden");
          r$("repHudHead").className = "rep-hud-head ok";
          r$("repHudTitle").textContent = "✅ 重复专辑报错已提交";
          r$("repHudBody").textContent = "已提交审核！现在可安全关闭此标签页。";
        }
      }, 450);
    };

    const runFill = async (links, notes) => {
      r$("repHud").classList.remove("hidden");
      r$("repHudHead").className = "rep-hud-head";
      r$("repHudTitle").textContent = "⚙️ 正在自动填表...";
      r$("repHudBody").textContent = `准备填入 ${links.length} 条冲突专辑链接...`;
      tabTitle.set(`⚙️填报重 #${repAlbumId}`);
      shield.setActive(true);
      const logs = [];
      try {
        const res = await fillRepeatErrorFormOnPage(links, notes, shield, (m) => {
          logs.push(m);
          r$("repHudBody").textContent = logs.join("\n");
        });
        shield.setActive(false);
        if (res.ok) {
          scrollToSubmitReviewButton(null, uiWin, uiDoc);
          setTimeout(() => scrollToSubmitReviewButton(null, uiWin, uiDoc), 420);
          tabTitle.set(`🟡待提交 重复专辑报错 #${repAlbumId}`);
          r$("repHudHead").className = "rep-hud-head warn";
          r$("repHudTitle").textContent = `🟡 报重表单已填好 (${res.filledCount} 条)`;
          r$("repHudBody").textContent = `已自动填入 ${res.filledCount} 条冲突专辑链接并定位到「提交审核」按钮前，请核对后手动提交。`;
          playDoneBeep();
          watchSubmit();
        } else {
          tabTitle.set(`❌报重异常 #${repAlbumId}`);
          r$("repHudHead").className = "rep-hud-head err";
          r$("repHudTitle").textContent = "❌ 自动填表未完成";
          r$("repHudBody").textContent = res.reason || "请检查页面状态后手动填写";
        }
      } catch (e) {
        shield.setActive(false);
        tabTitle.set(`❌报重异常 #${repAlbumId}`);
        r$("repHudHead").className = "rep-hud-head err";
        r$("repHudTitle").textContent = "❌ 填表出错";
        r$("repHudBody").textContent = (e && e.message) || "执行异常";
      }
    };

    // Standalone scan on /wiki/album-repeat-error page
    let detectedDups = [];
    const runStandaloneScan = async () => {
      r$("repModal").classList.remove("hidden");
      r$("repModalStatus").textContent = "正在读取当前专辑并全库检索疑似重复专辑...";
      r$("repModalList").innerHTML = "";
      r$("btnRepFillNow").disabled = true;
      try {
        const resp = await fetch(`/api/v1/album/${encodeURIComponent(repAlbumId)}`, { credentials: "same-origin" });
        const data = await resp.json();
        if (!data || data.code !== 200) throw new Error("未能读取当前专辑信息");
        const curAlbum = Eng.normalizeNcmAlbumResponse(data);
        const res = await Eng.detectDuplicateNcmAlbums(curAlbum, { requestFn: gmRequest });
        detectedDups = res.duplicates || [];
        if (!detectedDups.length) {
          r$("repModalStatus").textContent = `已扫描 ${res.scannedCount} 张候选专辑，暂未发现明显重复专辑。`;
          return;
        }
        r$("repModalStatus").textContent = `已检测到 ${detectedDups.length} 张疑似重复专辑（已默认勾选高置信度项），请勾选确认后自动填入：`;
        r$("repModalList").innerHTML = detectedDups
          .map((d, i) => `
            <label class="rep-item${d.confidence === "high" ? " high" : ""}" style="cursor:pointer;">
              <input type="checkbox" class="rep-dup-chk" data-idx="${i}" ${d.confidence === "high" ? "checked" : ""} style="margin-top:4px;accent-color:#e60026;" />
              ${d.picUrl ? `<img src="${escapeHtml(d.picUrl)}?param=90y90" referrerpolicy="no-referrer" alt="" />` : ""}
              <div style="flex:1;min-width:0;">
                <div style="font-weight:700;font-size:13px;">
                  <a href="${escapeHtml(d.url)}" target="_blank" rel="noopener" style="color:#0f172a;text-decoration:none;">${escapeHtml(d.name)}</a>
                  <span style="font-size:11px;color:#64748b;font-weight:400;">#${escapeHtml(d.albumId)}</span>
                </div>
                <div style="font-size:12px;color:#475569;margin-top:2px;">${escapeHtml(d.artistText || "-")} · ${escapeHtml(d.publishTime || "日期未知")} · ${d.trackCount} 首</div>
                <div style="margin-top:4px;display:flex;flex-wrap:wrap;gap:4px;">
                  <span class="rep-pill ${d.confidence === "high" ? "amber" : ""}">${d.confidence === "high" ? "高度疑似重复" : "可能重复"}</span>
                  <span class="rep-pill ${d.isOfficial ? "blue" : "purple"}">${escapeHtml(d.sourceLabel)}</span>
                  <span class="rep-pill ${d.losslessCount > 0 ? "green" : ""}">无损 ${d.losslessCount}/${d.trackCount}</span>
                  ${d.reasons.map((rs) => `<span class="rep-pill">${escapeHtml(rs)}</span>`).join("")}
                </div>
              </div>
            </label>
          `)
          .join("");
        const syncBtn = () => {
          const cnt = r$("repModalList").querySelectorAll(".rep-dup-chk:checked").length;
          r$("btnRepFillNow").disabled = cnt === 0;
          r$("btnRepFillNow").textContent = `📝 自动填入当前报重表单 (${cnt} 张)`;
        };
        r$("repModalList").querySelectorAll(".rep-dup-chk").forEach((cb) => cb.addEventListener("change", syncBtn));
        syncBtn();
      } catch (e) {
        r$("repModalStatus").textContent = `检测失败：${(e && e.message) || "网络异常"}`;
      }
    };

    r$("btnRepDetectFab").addEventListener("click", runStandaloneScan);
    r$("btnRepRescan").addEventListener("click", runStandaloneScan);
    r$("btnCloseRepModal").addEventListener("click", () => r$("repModal").classList.add("hidden"));
    r$("btnCloseRepHud").addEventListener("click", () => r$("repHud").classList.add("hidden"));
    r$("btnRepFillNow").addEventListener("click", () => {
      const links = Array.from(r$("repModalList").querySelectorAll(".rep-dup-chk:checked"))
        .map((cb) => detectedDups[Number(cb.dataset.idx)])
        .filter(Boolean)
        .map((d) => d.url);
      if (!links.length) return;
      const notes = String(r$("repModalNotes").value || "").trim();
      r$("repModal").classList.add("hidden");
      runFill(links, notes);
    });

    // Check if opened from Source Switcher workbench with a pending repeat-error job!
    const pendingJob = loadRepeatErrorJob(repAlbumId);
    if (pendingJob && pendingJob.links && pendingJob.links.length) {
      clearRepeatErrorJob(repAlbumId);
      setTimeout(() => runFill(pendingJob.links, pendingJob.notes || ""), 350);
    }

    const cleanup = () => {
      shield.setActive(false);
      tabTitle.destroy();
      if (submitTimer) clearInterval(submitTimer);
      try { host.remove(); } catch (_) {}
    };
    window.addEventListener("pagehide", cleanup);
    window.addEventListener("beforeunload", cleanup);
  }

  // =========================================================================
  // 5. SONG WORKER MODE (/wiki/song?songId=...) — Parallel Non-Blocking Autofill
  // =========================================================================
  if (isSongWikiPage) {
    installNcmAntiStallHooks();
    const songId = getUrlParam("songId");
    const urlJobId = getUrlParam("ncmSwJob");
    const job = loadActiveJob();
    const isFreshJob = job && Date.now() - Number(job.createdAt || 0) < 6 * 3600 * 1000;
    const matchedTaskIdx =
      songId && isFreshJob ? job.tasks.findIndex((t) => String(t.songId) === String(songId)) : -1;
    const matchedTask = matchedTaskIdx >= 0 ? job.tasks[matchedTaskIdx] : null;
    const savedState = matchedTask && job ? loadTaskState(job.jobId, matchedTask.songId) : null;
    const effectiveStatus = (savedState && savedState.status) || (matchedTask && matchedTask.status) || "";

    const shouldRunWorker =
      !!matchedTask &&
      !!urlJobId &&
      urlJobId === job.jobId &&
      job.status !== "stopped" &&
      effectiveStatus !== "submitted" &&
      effectiveStatus !== "skipped";

    if (shouldRunWorker) {
      runSongWorkerMode(job, matchedTaskIdx);
      return;
    }

    // Even when a /wiki/song tab is opened manually or refreshed after completion,
    // reflect track number & song name in the browser tab title instead of generic "网易云音乐".
    if (songId) {
      const { uiDoc } = getUiContext();
      const passiveTitle = createTabTitleController(uiDoc);
      window.addEventListener("pagehide", () => passiveTitle.destroy());
      window.addEventListener("beforeunload", () => passiveTitle.destroy());
      (async () => {
        if (matchedTask) {
          const tTag = formatTrackTag(matchedTask.disc, matchedTask.trackNo, matchedTaskIdx);
          const sName = truncateTabText(matchedTask.origName || `单曲${songId}`, 22);
          const qTag = `${matchedTaskIdx + 1}/${job.tasks.length}`;
          const prefix =
            effectiveStatus === "submitted"
              ? "✅已提交"
              : effectiveStatus === "skipped"
              ? "⏭已跳过"
              : effectiveStatus === "error"
              ? "❌异常"
              : "🎵单曲";
          passiveTitle.set(`${prefix} ${tTag} ${sName} (${qTag})`);
          return;
        }
        const ok = await waitForCondition(() => {
          const box = getFieldContainerByIdOrLabel("f-songName", "歌曲名");
          const inp = box && box.querySelector("input");
          return inp && String(inp.value || "").trim().length > 0;
        }, 8000, 250);
        if (ok) {
          const box = getFieldContainerByIdOrLabel("f-songName", "歌曲名");
          const inp = box && box.querySelector("input");
          const songName = truncateTabText(inp ? inp.value : "", 24);
          if (songName) passiveTitle.set(`🎵单曲 · ${songName}`);
        }
      })();
    }
    return;
  }

  async function runSongWorkerMode(initialJob, taskIdx) {
    const { uiDoc, uiWin } = getUiContext();
    const tabTitle = createTabTitleController(uiDoc);
    let aborted = false;
    let submittedDone = false;
    const blobWaiters = new Map();

    const hostId = "ncm-sw-song-hud-host";
    const old = uiDoc.getElementById(hostId);
    if (old) old.remove();
    const host = uiDoc.createElement("div");
    host.id = hostId;
    uiDoc.body.appendChild(host);
    const shadow = host.attachShadow({ mode: "open" });

    const task = initialJob.tasks[taskIdx];
    const total = initialJob.tasks.length;
    const trackTag = formatTrackTag(task.disc, task.trackNo, taskIdx);
    const qTag = `${taskIdx + 1}/${total}`;
    const shortSongName = truncateTabText(task.origName || `单曲${task.songId}`, 22);
    const setWorkerTabState = (prefix) => {
      tabTitle.set(`${prefix} ${trackTag} ${shortSongName} (${qTag})`);
    };
    setWorkerTabState("⏳加载中");

    shadow.innerHTML = `
      <style>
        :host { all: initial; }
        .sw-shield {
          position: fixed; inset: 0; z-index: 2147482990;
          background: rgba(15, 23, 42, 0.06);
          box-shadow: inset 0 0 0 3px rgba(230, 0, 38, 0.42);
          cursor: not-allowed; pointer-events: auto; user-select: none;
        }
        .sw-shield.hidden { display: none !important; }
        .sw-shield-pill {
          position: fixed; top: 14px; left: 50%; transform: translateX(-50%);
          display: inline-flex; align-items: center; gap: 8px;
          padding: 7px 16px; border-radius: 999px;
          background: rgba(15, 23, 42, 0.92); color: #f8fafc;
          border: 1px solid rgba(255, 255, 255, 0.16);
          box-shadow: 0 10px 28px rgba(15, 23, 42, 0.32);
          font-size: 12.5px; font-weight: 600; pointer-events: none;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
        }
        /* Docked at top-right so it NEVER covers the bottom "提交审核" button */
        .hud {
          position: fixed; top: 16px; right: 16px; width: 356px; max-width: calc(100vw - 28px);
          background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px;
          box-shadow: 0 12px 32px rgba(15, 23, 42, 0.2); z-index: 2147483640;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
          color: #0f172a; overflow: hidden;
        }
        .hud.collapsed .hud-body { display: none; }
        .hud-head {
          display: flex; align-items: center; justify-content: space-between; gap: 8px;
          padding: 9px 12px; background: #0f172a; color: #fff; font-size: 12.5px; font-weight: 700;
        }
        .hud-head.ok { background: #15803d; }
        .hud-head.warn { background: #b45309; }
        .hud-head.err { background: #b91c1c; }
        .hud-head-btn {
          border: 1px solid rgba(255,255,255,0.28); background: rgba(255,255,255,0.12); color: #fff;
          border-radius: 6px; padding: 2px 7px; font-size: 11px; font-weight: 600; cursor: pointer; font-family: inherit;
        }
        .hud-head-btn:hover { background: rgba(255,255,255,0.24); }
        .hud-body { padding: 10px 12px; font-size: 12px; line-height: 1.5; }
        .hud-song { font-weight: 700; color: #0f172a; margin-bottom: 3px; word-break: break-word; }
        .hud-sub { color: #475569; margin-bottom: 7px; }
        .bar-wrap { height: 6px; background: #e2e8f0; border-radius: 99px; overflow: hidden; margin-bottom: 8px; }
        .bar-fill { height: 100%; width: 10%; background: #e60026; transition: width 0.25s; }
        .bar-fill.ok { background: #16a34a; }
        .bar-fill.uploading { background: #2563eb; }
        .hud-log {
          max-height: 115px; overflow-y: auto; background: #f8fafc; border: 1px solid #e2e8f0;
          border-radius: 7px; padding: 6px 8px; font-size: 11px; color: #334155;
          font-family: ui-monospace, Consolas, monospace; white-space: pre-wrap; margin-bottom: 8px;
        }
        .hud-actions { display: flex; flex-wrap: wrap; gap: 6px; justify-content: flex-end; }
        .btn {
          border: 1px solid #cbd5e1; background: #fff; color: #0f172a; border-radius: 7px;
          padding: 4px 9px; font-size: 11.5px; font-weight: 600; cursor: pointer; font-family: inherit;
        }
        .btn:hover { background: #f1f5f9; }
        .btn.primary { background: #e60026; border-color: #e60026; color: #fff; }
        .btn.green { background: #16a34a; border-color: #16a34a; color: #fff; }
      </style>
      <div class="sw-shield hidden" id="workerShield">
        <div class="sw-shield-pill">🔒 正在自动填入本首单曲信息（约 2~4 秒后自动解锁并定位到提交按钮）</div>
      </div>
      <div class="hud" id="ncm-sw-hud-box">
        <div class="hud-head" id="hudHead">
          <span id="hudTitle">⏳ 自动填表准备中 (${qTag})</span>
          <button type="button" class="hud-head-btn" id="btnToggleHud">收起</button>
        </div>
        <div class="hud-body">
          <div class="hud-song">${escapeHtml(`${trackTag} ${task.origName || `单曲 ${task.songId}`}`)}</div>
          <div class="hud-sub" id="hudSub">正在等待单曲修改页表单加载...</div>
          <div class="bar-wrap"><div class="bar-fill" id="hudBar"></div></div>
          <div class="hud-log" id="hudLog"></div>
          <div class="hud-actions" id="hudActions">
            <button type="button" class="btn" id="btnScrollSubmit">⬇ 定位提交按钮</button>
            <button type="button" class="btn" id="btnAbortThis">⏹ 停止本页</button>
          </div>
        </div>
      </div>
    `;

    const shield = createInputShield(uiDoc, uiWin, () => shadow.getElementById("workerShield"));
    const hudBox = shadow.getElementById("ncm-sw-hud-box");
    const hudHead = shadow.getElementById("hudHead");
    const hudTitle = shadow.getElementById("hudTitle");
    const hudSub = shadow.getElementById("hudSub");
    const hudBar = shadow.getElementById("hudBar");
    const hudLog = shadow.getElementById("hudLog");
    const hudActions = shadow.getElementById("hudActions");

    shadow.getElementById("btnToggleHud").addEventListener("click", (ev) => {
      const collapsed = hudBox.classList.toggle("collapsed");
      ev.target.textContent = collapsed ? "展开" : "收起";
    });
    shadow.getElementById("btnScrollSubmit").addEventListener("click", () => {
      scrollToSubmitReviewButton(null, uiWin, uiDoc);
    });

    let uploadWatchTimer = null;
    let submitWatchTimer = null;

    const ipc = createIpcChannel((msg) => {
      if (!msg || msg.jobId !== initialJob.jobId) return;
      if (msg.type === "job_stop") {
        aborted = true;
        shield.setActive(false);
        if (!submittedDone) {
          setWorkerTabState("⏹已停止");
          updateHud("⏹ 批量任务已停止", "已停止自动操作，当前页面保持不动。", "warn");
        }
      } else if (msg.type === "file_blob_ready" && msg.reqId && blobWaiters.has(msg.reqId)) {
        const resolve = blobWaiters.get(msg.reqId);
        blobWaiters.delete(msg.reqId);
        resolve(true);
      }
    });

    function appendLog(line, pct = null, extra = null) {
      const ts = new Date().toTimeString().slice(0, 8);
      hudLog.textContent += `[${ts}] ${line}\n`;
      hudLog.scrollTop = hudLog.scrollHeight;
      hudSub.textContent = line;
      if (pct !== null) hudBar.style.width = `${Math.max(4, Math.min(100, pct))}%`;
      ipc.postMessage({
        type: "worker_progress",
        jobId: initialJob.jobId,
        taskIdx,
        songId: task.songId,
        message: line,
        ...(extra || {}),
      });
    }

    function updateHud(title, sub, tone = "") {
      hudTitle.textContent = title;
      hudSub.textContent = sub;
      hudHead.className = `hud-head ${tone}`.trim();
      hudBar.classList.remove("ok", "uploading");
      if (tone === "ok") {
        hudBar.style.width = "100%";
        hudBar.classList.add("ok");
      }
    }

    function reportTaskStatus(status, message, extra = null) {
      saveTaskState(initialJob.jobId, task.songId, { status, message: message || "" });
      ipc.postMessage({
        type: status === "submitted" || status === "skipped" || status === "error" ? "worker_done" : "worker_status",
        jobId: initialJob.jobId,
        taskIdx,
        songId: task.songId,
        status,
        message: message || "",
        ...(extra || {}),
      });
    }

    shadow.getElementById("btnAbortThis").addEventListener("click", () => {
      aborted = true;
      shield.setActive(false);
      clearInterval(uploadWatchTimer);
      setWorkerTabState("⏹已停止");
      reportTaskStatus("skipped", "用户手动停止本页");
      updateHud("⏹ 已停止本页自动填表", "可自行手动修改或关闭此标签页。", "warn");
    });

    window.addEventListener("pagehide", () => {
      shield.setActive(false);
      clearInterval(uploadWatchTimer);
      clearInterval(submitWatchTimer);
      tabTitle.destroy();
      try { host.remove(); } catch (_) {}
      try { ipc.close(); } catch (_) {}
    });

    async function resolveTaskAudioFile(localFileId) {
      const key = `${initialJob.jobId}::${localFileId}`;
      const stored = await batchDbGet("files", key);
      if (stored) {
        if (stored instanceof Blob) return stored;
        if (stored.file instanceof Blob) {
          return new File([stored.file], stored.name || "audio.flac", { type: stored.type || stored.file.type || "" });
        }
        if (stored.handle && typeof stored.handle.getFile === "function") {
          try {
            return await stored.handle.getFile();
          } catch (_) {}
        }
      }
      const reqId = `req_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const waitP = new Promise((resolve) => {
        blobWaiters.set(reqId, resolve);
        setTimeout(() => {
          if (blobWaiters.has(reqId)) {
            blobWaiters.delete(reqId);
            resolve(false);
          }
        }, 12000);
      });
      ipc.postMessage({ type: "request_file_blob", jobId: initialJob.jobId, taskIdx, localFileId, reqId });
      await waitP;
      const tmp = await batchDbGet("temp_blobs", `${initialJob.jobId}::${taskIdx}`);
      if (tmp && tmp.file instanceof Blob) {
        return new File([tmp.file], tmp.name || "audio.flac", { type: tmp.type || "" });
      }
      return null;
    }

    activeLogFn = appendLog;
    saveTaskState(initialJob.jobId, task.songId, { status: "filling", message: "正在填表" });
    ipc.postMessage({ type: "worker_started", jobId: initialJob.jobId, taskIdx, songId: task.songId });

    try {
      appendLog("等待网易云单曲修改页表单加载...", 12);
      const ready = await waitForCondition(() => {
        const nameBox = getFieldContainerByIdOrLabel("f-songName", "歌曲名");
        const inp = nameBox && nameBox.querySelector("input");
        return inp && String(inp.value || "").trim().length > 0;
      }, 20000, 220);
      if (!ready) {
        const bodyTxt = String((document.body && document.body.innerText) || "");
        if (/暂无权限|不能修改|无法修改|报错|不存在/.test(bodyTxt)) {
          setWorkerTabState("❌无权限");
          updateHud("⚠️ 本首无修改权限", "网易云提示当前单曲不可修改，请检查页面提示。", "err");
          reportTaskStatus("error", "页面提示无修改权限或不可编辑");
          return;
        }
        appendLog("表单等待较久，继续尝试读取控件...", 16);
      }
      await sleep(600);
      if (aborted) return;

      // Short lock ONLY while mutating DOM inputs (released BEFORE audio upload completes!)
      shield.setActive(true);
      setWorkerTabState("⚙️填表中");
      const ch = task.changes || {};
      let appliedCount = 0;
      const warnings = [];

      if (ch.songName) {
        appendLog(`填写歌曲名：${ch.songName}`, 22);
        const r = await fillWikiTextField("f-songName", "歌曲名", ch.songName);
        if (r.ok) appliedCount++;
        else warnings.push("歌曲名字段已锁定/不可改");
      }
      if (aborted) return;

      if (ch.songSubTitle) {
        appendLog(`填写副标题：${ch.songSubTitle}`, 28);
        const r = await fillWikiTagsField("f-songSubTitle", "副标题", ch.songSubTitle);
        if (r.ok) appliedCount++;
        else warnings.push("副标题字段已锁定");
      }
      if (ch.transName) {
        appendLog(`填写翻译名：${ch.transName}`, 34);
        const r = await fillWikiTextField("f-transName", "翻译名", ch.transName);
        if (r.ok) appliedCount++;
        else warnings.push("翻译名字段已锁定");
      }
      if (ch.publishTime) {
        appendLog(`填写发行时间：${ch.publishTime}`, 40);
        const r = await fillWikiDateField("f-publishTime", ch.publishTime);
        if (r.ok) appliedCount++;
        else warnings.push("发行时间字段已锁定");
      }
      if (Array.isArray(ch.languages) && ch.languages.length) {
        appendLog(`设置语种：${ch.languages.join(" / ")}`, 46);
        const r = await selectWikiDropdownOptions("f-language", "语种", ch.languages, { multi: true, strictExact: true });
        if (r.ok) appliedCount++;
        else warnings.push("语种字段已锁定或未匹配");
      }
      if (ch.originalCover && Number(ch.originalCover) > 0) {
        const labelMap = { 1: "原唱", 2: "翻唱", 3: "其他" };
        const txt = labelMap[Number(ch.originalCover)];
        if (txt) {
          appendLog(`设置原/翻唱：${txt}`, 50);
          const box = getFieldContainerByIdOrLabel("f-originalCover", "原/翻唱");
          if (box && !isFieldContainerLocked(box, "radio")) {
            const rad = Array.from(box.querySelectorAll("label.ant-radio-wrapper")).find(
              (l) => String(l.innerText || "").trim() === txt
            );
            if (rad) {
              rad.click();
              appliedCount++;
              await sleep(160);
            }
          } else {
            warnings.push("原/翻唱字段已锁定");
          }
        }
      }
      if (aborted) return;

      if (Array.isArray(ch.artists) && ch.artists.length) {
        appendLog(`修改单曲艺人（${ch.artists.length} 位）...`, 56);
        const r = await fillWikiArtistSelect("f-artistSimpleVos", "艺人", ch.artists, appendLog);
        if (r.ok) appliedCount++;
        else warnings.push("单曲艺人字段已锁定");
      }
      if (Array.isArray(ch.lyricArtists) && ch.lyricArtists.length) {
        appendLog("修改作词...", 60);
        const r = await fillWikiArtistSelect("f-lyricArtists", "作词", ch.lyricArtists, appendLog);
        if (r.ok) appliedCount++;
      }
      if (Array.isArray(ch.composeArtists) && ch.composeArtists.length) {
        appendLog("修改作曲...", 62);
        const r = await fillWikiArtistSelect("f-composeArtists", "作曲", ch.composeArtists, appendLog);
        if (r.ok) appliedCount++;
      }
      if (Array.isArray(ch.arrangeArtists) && ch.arrangeArtists.length) {
        appendLog("修改编曲...", 64);
        const r = await fillWikiArtistSelect("f-arrangeArtists", "编曲", ch.arrangeArtists, appendLog);
        if (r.ok) appliedCount++;
      }
      if (aborted) return;

      // Per-song independent 资料来源 & 补充备注
      const songSource = String(task.source !== undefined ? task.source : initialJob.source || "").trim();
      const songNotes = String(task.notes !== undefined ? task.notes : initialJob.notes || "").trim();
      if (songSource) {
        appendLog("填写本首资料来源...", 68);
        await fillWikiTextField("", "资料来源", songSource);
      }
      if (songNotes) {
        appendLog("填写本首补充备注...", 72);
        await fillWikiTextField("", "补充备注", songNotes);
      }
      await checkAgreementCheckbox();

      // Trigger audio upload LAST so it runs asynchronously in background while user already sees the submit button!
      installNcmAntiStallHooks();
      let uploadBtnRef = null;
      let audioBoxRef = null;
      let uploadTriggered = false;
      let errsBeforeUpload = new Set();
      if (ch.audio && ch.audio.localFileId) {
        appendLog(`准备触发换源上传：${ch.audio.fileName || "本地音频"}`, 76);
        const audioBox = document.getElementById("audio") || getFieldContainerByIdOrLabel("f-audio", "音频");
        audioBoxRef = audioBox;
        const getAudioUploadBtn = () =>
          audioBox
            ? Array.from(audioBox.querySelectorAll("button")).find((b) =>
                /提交正确音频|重新上传|%/.test(String(b.innerText || b.textContent || ""))
              ) || null
            : null;
        if (!audioBox) {
          warnings.push("未找到页面音频更换区域");
        } else {
          const errRadio = Array.from(audioBox.querySelectorAll("label.ant-radio-wrapper")).find(
            (l) => /音频错误/.test(l.innerText || "")
          );
          const errRadioInp = errRadio && errRadio.querySelector('input[type="radio"]');
          if (!errRadio) {
            warnings.push("未找到「音频错误」选项");
          } else {
            errRadio.scrollIntoView({ block: "center" });
            await sleep(140);
            if (!errRadioInp || !errRadioInp.checked) {
              errRadio.click();
              await waitForCondition(() => {
                const s = audioBox.querySelector(".ant-select");
                return s && !s.classList.contains("ant-select-disabled");
              }, 2600, 80);
              await sleep(140);
            }
            const errOpt =
              Eng.AUDIO_ERROR_OPTIONS.find((o) => o.value === Number(ch.audio.errorType)) ||
              Eng.AUDIO_ERROR_OPTIONS[1];
            const errSel = audioBox.querySelector(".ant-select");
            if (!errSel || errSel.classList.contains("ant-select-disabled")) {
              warnings.push("音频错误原因下拉框处于锁定状态（可能已有审核中记录或无换源权限）");
            } else {
              const isAudioErrSelected = () => {
                const curBtn = getAudioUploadBtn();
                if (curBtn && !curBtn.disabled) return true;
                return getAntSelectDisplayText(errSel) === errOpt.label;
              };
              const findAudioErrOption = () => {
                const owned = findOpenDropdownForSelect(errSel, { allowHiddenInBg: true });
                const allOpen = Array.from(document.querySelectorAll(".ant-select-dropdown")).filter(
                  (d) => !d.classList.contains("ant-select-dropdown-hidden") && !d.classList.contains("ant-slide-up-leave")
                );
                const pool = owned ? [owned, ...allOpen.filter((d) => d !== owned)] : allOpen;
                for (const dd of pool) {
                  const opts = Array.from(dd.querySelectorAll(ANT_OPTION_SELECTOR));
                  const hit =
                    opts.find((el) => isElVisible(el) && String(el.innerText || el.textContent || "").trim() === errOpt.label) ||
                    opts.find((el) => String(el.innerText || el.textContent || "").trim() === errOpt.label);
                  if (hit) return hit;
                }
                return null;
              };

              if (!isAudioErrSelected()) {
                const trigger = getAntSelectTrigger(errSel);
                clickAntTrigger(trigger);
                const optEl = await waitForCondition(findAudioErrOption, 2600, 90);
                if (optEl) {
                  clickAntTrigger(optEl);
                  await waitForCondition(isAudioErrSelected, 1600, 80);
                }
              }

              // Bulletproof fallback for throttled background tabs where AntD dropdown portal / rAF stalls
              if (!isAudioErrSelected()) {
                if (invokeReactSelectOnChange(errSel, errOpt.value, "请选择")) {
                  await waitForCondition(isAudioErrSelected, 1600, 80);
                }
              }

              safeDismissDropdown();
              try {
                const selInp = errSel.querySelector("input");
                if (selInp) selInp.blur();
              } catch (_) {}
              await sleep(160);

              if (isAudioErrSelected()) {
                appendLog(`已选择音频问题类型：${errOpt.label}`, 80);
              } else {
                warnings.push(`未能选中音频问题类型「${errOpt.label}」`);
              }

              uploadBtnRef = getAudioUploadBtn();
              const fileInput = audioBox.querySelector('input[type="file"]');
              if (!fileInput || (uploadBtnRef && uploadBtnRef.disabled)) {
                warnings.push("音频上传按钮已禁用（该单曲可能禁止换源、未选中错误原因或正在审核中）");
              } else {
                appendLog("正在读取本地无损音频文件并开始上传...", 84);
                const audioFile = await resolveTaskAudioFile(ch.audio.localFileId);
                if (!audioFile) {
                  warnings.push("未能读取到本地音频文件，请重新从专辑页导入后重试");
                } else if (audioFile.size > Eng.MAX_NCM_AUDIO_BYTES) {
                  warnings.push(`单音频超过网易云 500MB 硬性上限（${Eng.formatBytes(audioFile.size)} > 500 MB），已拦截上传，请先剪切或压缩音频`);
                } else if (!Eng.ALLOWED_AUDIO_EXT_RE.test(String(audioFile.name || ""))) {
                  warnings.push(`不支持的音频格式（${audioFile.name}），网易云仅支持 FLAC / WAV / APE / MP3 / M4A`);
                } else {
                  errsBeforeUpload = new Set(getVisibleAntErrors());
                  injectFileToInput(fileInput, audioFile);
                  uploadTriggered = true;
                  appliedCount++;
                  await sleep(350);
                  appendLog(`已触发后台上传：${audioFile.name} (${Eng.formatBytes(audioFile.size)})`, 86, { uploadPct: 0 });
                }
              }
            }
          }
        }
      }

      // Immediately release lock & scroll straight to「提交审核」— NEVER wait for upload to finish before unlocking!
      shield.setActive(false);
      if (aborted) return;

      const submitBtn = findSubmitReviewButton();
      scrollToSubmitReviewButton(submitBtn, uiWin, uiDoc);
      setTimeout(() => scrollToSubmitReviewButton(null, uiWin, uiDoc), 480);

      if (appliedCount === 0 && warnings.length) {
        const msg = warnings.join("；");
        setWorkerTabState("❌异常");
        updateHud("⚠️ 本首无可填项 / 遇到锁定", msg, "err");
        appendLog(`需人工查看：${msg}`, 100);
        reportTaskStatus("error", msg);
        return;
      }

      if (warnings.length) appendLog(`提示：${warnings.join("；")}`, 92);

      // Update HUD actions for ready/uploading state
      hudActions.innerHTML = `
        <button type="button" class="btn primary" id="btnScrollSubmit2">⬇ 定位提交审核按钮</button>
        <button type="button" class="btn" id="btnCloseTabLater">关闭本页</button>
      `;
      shadow.getElementById("btnScrollSubmit2").addEventListener("click", () => {
        scrollToSubmitReviewButton(null, uiWin, uiDoc);
      });
      shadow.getElementById("btnCloseTabLater").addEventListener("click", () => {
        try { window.top.close(); } catch (_) {}
        try { window.close(); } catch (_) {}
      });

      const enterReadyState = () => {
        if (submittedDone || aborted) return;
        setWorkerTabState(warnings.length ? "🟠需核对" : "🟡待提交");
        updateHud(
          warnings.length ? `🟠 已填完，请核对提示 (${qTag})` : `🟡 待你确认提交 (${qTag})`,
          warnings.length
            ? `提示：${warnings.join("；")}。已定位到「提交审核」处，核对无误后请手动点击提交。`
            : "信息与音频均已就绪，已定位到「提交审核」按钮，请核对后手动点击提交！",
          warnings.length ? "warn" : "ok"
        );
        reportTaskStatus("awaiting_confirm", warnings.length ? warnings.join("；") : "已就绪，待人工提交");
      };

      if (uploadTriggered && uploadBtnRef) {
        setWorkerTabState("⬆️0%");
        hudBar.classList.add("uploading");
        updateHud(
          `⬆️ 后台上传音频中 (${qTag})`,
          "表单已填完并已定位到「提交审核」，音频正在后台上传，待显示 100% / 🟡待提交 后即可点击提交。",
          ""
        );
        reportTaskStatus("uploading", "正在后台上传音频", { uploadPct: 0 });

        let lastPct = -1;
        const uploadDeadline = Date.now() + 12 * 60 * 1000;
        uploadWatchTimer = setInterval(() => {
          if (aborted || submittedDone) {
            clearInterval(uploadWatchTimer);
            return;
          }
          if ((!uploadBtnRef || !uploadBtnRef.isConnected) && audioBoxRef) {
            uploadBtnRef =
              Array.from(audioBoxRef.querySelectorAll("button")).find((b) =>
                /提交正确音频|重新上传|%/.test(String(b.innerText || b.textContent || ""))
              ) || uploadBtnRef;
          }
          const btnTxt = String((uploadBtnRef && uploadBtnRef.innerText) || "").trim();
          if (/重新上传/.test(btnTxt)) {
            clearInterval(uploadWatchTimer);
            batchDbDelete("temp_blobs", `${initialJob.jobId}::${taskIdx}`);
            appendLog("✅ 新音频后台上传完成 (100%)！", 100, { uploadPct: 100 });
            enterReadyState();
            return;
          }
          const pm = btnTxt.match(/^(\d{1,3})%$/);
          if (pm) {
            const pctNum = parseInt(pm[1], 10) || 0;
            if (pctNum !== lastPct) {
              lastPct = pctNum;
              setWorkerTabState(`⬆️${pctNum}%`);
              hudTitle.textContent = `⬆️ 音频上传中 ${pctNum}% (${qTag})`;
              hudBar.style.width = `${Math.max(10, Math.min(99, pctNum))}%`;
              ipc.postMessage({
                type: "worker_progress",
                jobId: initialJob.jobId,
                taskIdx,
                songId: task.songId,
                message: `上传中 ${pctNum}%`,
                uploadPct: pctNum,
              });
            }
          }
          const freshErr = getVisibleAntErrors().find((e) => !errsBeforeUpload.has(e));
          if (freshErr && /失败|小于500M|不支持/.test(freshErr)) {
            clearInterval(uploadWatchTimer);
            setWorkerTabState("❌上传失败");
            updateHud("❌ 音频上传失败", freshErr, "err");
            appendLog(`上传报错：${freshErr}`);
            reportTaskStatus("error", freshErr);
            return;
          }
          if (Date.now() > uploadDeadline) {
            clearInterval(uploadWatchTimer);
            setWorkerTabState("🟠上传超时");
            updateHud("⚠️ 上传等待超时", "请检查页面音频上传状态或重新上传。", "warn");
            reportTaskStatus("error", "音频上传超时");
          }
        }, 500);
      } else {
        enterReadyState();
      }

      // Always monitor for manual user submission -> turn tab green & notify workbench
      submitWatchTimer = setInterval(() => {
        if (submittedDone || aborted) {
          clearInterval(submitWatchTimer);
          return;
        }
        if (isSubmitSuccessModalVisible()) {
          submittedDone = true;
          clearInterval(uploadWatchTimer);
          clearInterval(submitWatchTimer);
          setWorkerTabState("✅已提交");
          updateHud(`✅ 已提交审核 (${qTag})`, "提交成功！现在可安全关闭此标签页。", "ok");
          reportTaskStatus("submitted", "用户已提交审核");
        }
      }, 450);
    } catch (err) {
      shield.setActive(false);
      setWorkerTabState("❌异常");
      const msg = (err && err.message) || "执行异常";
      updateHud("❌ 本首执行出错", msg, "err");
      appendLog(`异常：${msg}`);
      reportTaskStatus("error", msg);
    } finally {
      activeLogFn = null;
    }
  }

  // =========================================================================
  // 6. ALBUM COORDINATOR MODE (/wiki/album?albumId=...)
  //    Aligned 1:1 with NCM Album Upload Helper's visual design & UX
  // =========================================================================
  installNcmAntiStallHooks();
  const albumId = getUrlParam("albumId");
  if (!albumId) return;

  const metaClient = Eng.createSourceMetadataClient({ requestFn: gmRequest });

  const WORKBENCH_CSS = `
    :host { all: initial; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif; }
    * { box-sizing: border-box; }
    .hidden { display: none !important; }

    /* Bottom-right FAB button — identical placement & style to Upload Helper */
    .fab-btn {
      position: fixed; right: 24px; bottom: 72px; z-index: 2147483000;
      display: inline-flex; align-items: center; gap: 8px;
      padding: 11px 18px; border-radius: 999px; border: none;
      background: linear-gradient(135deg, #e60026, #ff3b5c); color: #fff;
      font-size: 14px; font-weight: 700; cursor: pointer; font-family: inherit;
      box-shadow: 0 8px 24px rgba(230, 0, 38, 0.35);
      transition: transform 0.15s, box-shadow 0.15s;
    }
    .fab-btn:hover { transform: translateY(-2px); box-shadow: 0 12px 28px rgba(230, 0, 38, 0.45); }
    .fab-badge {
      background: #fef08a; color: #854d0e; font-size: 11px; font-weight: 700;
      padding: 1px 7px; border-radius: 999px;
    }

    .autofill-shield {
      position: fixed; inset: 0; z-index: 2147482990;
      background: rgba(15, 23, 42, 0.08);
      box-shadow: inset 0 0 0 3px rgba(230, 0, 38, 0.45);
      cursor: not-allowed; pointer-events: auto; user-select: none;
    }
    .autofill-shield-pill {
      position: fixed; top: 14px; left: 50%; transform: translateX(-50%);
      display: inline-flex; align-items: center; gap: 8px;
      padding: 7px 16px; border-radius: 999px;
      background: rgba(15, 23, 42, 0.92); color: #f8fafc;
      border: 1px solid rgba(255, 255, 255, 0.16);
      box-shadow: 0 10px 28px rgba(15, 23, 42, 0.32);
      font-size: 12.5px; font-weight: 600; pointer-events: none;
    }

    /* Main Workbench Shell — identical to Upload Helper */
    .wb-overlay {
      position: fixed; inset: 0; z-index: 2147483060;
      background: rgba(15, 23, 42, 0.58);
      display: flex; align-items: center; justify-content: center;
      padding: 18px 68px;
    }
    @media (max-width: 960px) { .wb-overlay { padding: 18px 16px; } }
    .wb-shell {
      position: relative; width: 100%; max-width: 1280px; height: 92vh;
      display: flex; flex-direction: column;
    }
    .wb-window {
      width: 100%; height: 100%; background: #f5f7fb; color: #1f2430;
      border-radius: 14px; overflow: hidden; display: flex; flex-direction: column;
      box-shadow: 0 24px 60px rgba(15, 23, 42, 0.35);
      font-size: 13.5px; line-height: 1.5; position: relative;
    }
    .wb-drop-overlay {
      position: absolute; inset: 10px; z-index: 60; pointer-events: none;
      border: 2.5px dashed #2563eb; border-radius: 12px;
      background: rgba(239, 246, 255, 0.88);
      display: flex; align-items: center; justify-content: center;
    }
    .wb-drop-badge {
      padding: 14px 24px; border-radius: 12px; background: #fff; color: #1d4ed8;
      border: 1px solid #93c5fd; font-size: 15px; font-weight: 700;
      box-shadow: 0 10px 28px rgba(37, 99, 235, 0.18);
    }
    .modal-close-outer {
      position: absolute; top: -12px; right: -42px; z-index: 10;
      border: 2px solid rgba(255,255,255,0.85); background: rgba(15, 23, 42, 0.88); color: #fff;
      width: 34px; height: 34px; border-radius: 50%; cursor: pointer; font-size: 16px; font-weight: 700;
      display: flex; align-items: center; justify-content: center; box-shadow: 0 4px 12px rgba(0,0,0,0.35);
      font-family: inherit;
    }
    .modal-close-outer:hover { background: #e60026; transform: scale(1.06); }
    .wb-close-outer {
      width: auto; min-width: 52px; height: 32px; padding: 0 12px;
      border-radius: 999px; top: -8px; right: -60px;
      font-size: 12.5px; font-weight: 700; white-space: nowrap; letter-spacing: 0.5px;
    }
    @media (max-width: 960px) { .wb-close-outer { top: 8px; right: 8px; } }

    .topbar {
      background: #fff; border-bottom: 1px solid #e5e8f0; padding: 12px 20px;
      display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-shrink: 0;
    }
    .brand { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; min-width: 0; }
    .brand .dot { width: 11px; height: 11px; border-radius: 50%; background: #e60026; flex-shrink: 0; }
    .brand h1 { margin: 0; font-size: 16px; font-weight: 700; color: #0f172a; }
    .version-badge {
      display: inline-flex; align-items: center; gap: 4px; padding: 2px 8px; border-radius: 999px;
      background: #fef2f2; color: #e60026; border: 1px solid #fecaca;
      font-size: 11.5px; font-weight: 700; cursor: pointer; font-family: inherit;
    }
    .version-badge:hover { background: #fee2e2; }
    .version-badge.has-update { background: #e60026; color: #fff; border-color: #e60026; }
    .album-chip {
      font-size: 12px; color: #475569; background: #f8fafc; border: 1px solid #e2e8f0;
      padding: 2px 9px; border-radius: 999px; max-width: 380px;
      overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    }
    .topbar-actions { display: flex; gap: 8px; align-items: center; flex-shrink: 0; }
    .wb-update-banner {
      display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap;
      padding: 8px 20px; background: #fff7ed; border-bottom: 1px solid #fed7aa;
      color: #9a3412; font-size: 12.5px; font-weight: 600; flex-shrink: 0;
    }

    .wb-body {
      flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 16px 20px 36px;
      display: flex; flex-direction: column; gap: 16px;
    }
    .wb-body > * { flex-shrink: 0; }
    .card {
      background: #fff; border: 1px solid #e5e8f0; border-radius: 10px;
      padding: 16px 18px; box-shadow: 0 1px 3px rgba(15, 23, 42, 0.04); flex-shrink: 0;
    }
    .card-header {
      display: flex; align-items: center; justify-content: space-between;
      margin-bottom: 12px; gap: 10px; flex-wrap: wrap;
    }
    .card-header h2 { margin: 0; font-size: 15px; font-weight: 700; color: #0f172a; display: inline-flex; align-items: center; gap: 8px; }
    .sub-hint { font-size: 12px; color: #667085; line-height: 1.5; }
    .divider { height: 1px; background: #e5e8f0; margin: 14px 0; }

    /* Uniform Buttons */
    .btn {
      display: inline-flex; align-items: center; justify-content: center; gap: 5px;
      padding: 7px 13px; border-radius: 7px; border: 1px solid transparent;
      font-size: 13px; font-weight: 600; cursor: pointer; text-decoration: none; white-space: nowrap; font-family: inherit;
      transition: background 0.12s, border-color 0.12s, color 0.12s;
    }
    .btn-primary { background: #e60026; color: #fff; }
    .btn-primary:hover:not(:disabled) { background: #c50021; }
    .btn-success { background: #16a34a; color: #fff; }
    .btn-success:hover:not(:disabled) { background: #15803d; }
    .btn-dark { background: #0f172a; color: #fff; }
    .btn-dark:hover:not(:disabled) { background: #1e293b; }
    .btn-secondary { background: #f8fafc; color: #1f2430; border-color: #d0d5dd; }
    .btn-secondary:hover:not(:disabled) { background: #eef2f6; border-color: #94a3b8; }
    .btn-ghost { background: transparent; color: #2563eb; border-color: #bfdbfe; }
    .btn-ghost:hover:not(:disabled) { background: #eff6ff; }
    .btn-danger-soft { background: #fef2f2; color: #dc2626; border-color: #fecaca; }
    .btn-danger-soft:hover:not(:disabled) { background: #fee2e2; }
    .btn-sm { padding: 5px 10px; font-size: 12px; }
    .btn-xs { padding: 2px 7px; font-size: 11.5px; line-height: 1.4; }
    .btn-active { background: #1f2430 !important; color: #fff !important; border-color: #1f2430 !important; }
    .btn-fmt-done { background: #ecfdf3 !important; border-color: #86efac !important; color: #15803d !important; font-weight: 600 !important; }
    .btn:disabled { opacity: 0.48; cursor: not-allowed; }

    /* Uniform Inputs, Selects & Field Grids — Pixel-Aligned */
    input[type="text"], input[type="password"], input[type="number"], input[type="search"], select, textarea {
      width: 100%; padding: 7px 10px; border: 1px solid #d0d5dd; border-radius: 7px;
      font-size: 13px; font-family: inherit; background: #fff; color: #1f2430; outline: none;
    }
    input[type="text"], input[type="password"], input[type="number"], input[type="search"], select { height: 36px; }
    input:focus, select:focus, textarea:focus { border-color: #e60026; box-shadow: 0 0 0 3px rgba(230, 0, 38, 0.08); }
    input:disabled, select:disabled, textarea:disabled { background: #f1f5f9; color: #64748b; cursor: not-allowed; }
    textarea { min-height: 76px; resize: vertical; line-height: 1.45; }
    .auto-wrap-input { min-height: 36px; height: auto; resize: none; overflow: hidden; line-height: 1.4; }
    .input-invalid { border-color: #ef4444 !important; background: #fef2f2 !important; }
    .field-err-hint { margin-top: 4px; font-size: 11.5px; color: #dc2626; font-weight: 600; }

    .row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
    .grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; align-items: start; }
    .grid-3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; align-items: start; }
    .form-grid-row1 {
      display: grid;
      grid-template-columns: minmax(200px, 1.3fr) minmax(112px, 0.55fr) minmax(220px, 1.25fr) minmax(150px, 0.85fr);
      gap: 12px; align-items: start;
    }
    @media (max-width: 960px) {
      .form-grid-row1, .grid-3 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    }
    @media (max-width: 680px) {
      .form-grid-row1, .grid-2, .grid-3 { grid-template-columns: 1fr; }
    }

    /* Fixed-height label rows guarantee aligned input baselines across every column (fixes Fig 2 & Fig 3!) */
    .field { display: flex; flex-direction: column; min-width: 0; }
    .label-row {
      position: relative; display: flex; align-items: center; justify-content: space-between;
      gap: 6px; min-height: 26px; height: 26px; margin-bottom: 5px;
    }
    .label-row-left { display: inline-flex; align-items: center; gap: 6px; min-width: 0; }
    .label-row label, .field > label {
      font-size: 12px; font-weight: 600; color: #475467; white-space: nowrap; margin: 0;
    }
    .field > label { display: flex; align-items: center; height: 26px; margin-bottom: 5px; }
    .field-span-all { grid-column: 1 / -1; }

    .pill {
      display: inline-flex; align-items: center; gap: 4px; font-size: 11.5px; font-weight: 600;
      padding: 2px 8px; border-radius: 999px; background: #f1f5f9; color: #475569; border: 1px solid #e2e8f0;
      white-space: nowrap;
    }
    .pill.red { background: #fef2f2; color: #dc2626; border-color: #fecaca; }
    .pill.amber { background: #fffbeb; color: #b45309; border-color: #fde68a; }
    .pill.green { background: #ecfdf3; color: #15803d; border-color: #86efac; }
    .pill.blue { background: #eff6ff; color: #1d4ed8; border-color: #bfdbfe; }
    .pill.purple { background: #faf5ff; color: #7e22ce; border-color: #e9d5ff; }
    .diff-tag { font-size: 11px; color: #1d4ed8; background: #eff6ff; border: 1px solid #bfdbfe; padding: 0 6px; border-radius: 5px; font-weight: 600; white-space: nowrap; }
    .lock-tag { font-size: 11px; color: #94a3b8; background: #f1f5f9; border: 1px solid #e2e8f0; padding: 0 6px; border-radius: 5px; white-space: nowrap; }
    .orig-hint { font-size: 11.5px; color: #64748b; margin-top: 4px; word-break: break-word; line-height: 1.4; }

    /* Local Audio Pre-Import Bar */
    .pre-import-bar {
      margin-bottom: 12px; padding: 9px 12px; border-radius: 8px; border: 1px dashed #cbd5e1;
      background: #f8fafc; display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
      transition: border-color 0.15s, background 0.15s;
    }
    .pre-import-bar.active { border-style: solid; border-color: #86efac; background: #f0fdf4; }
    .pre-import-hint { font-size: 12px; color: #64748b; flex: 1; min-width: 220px; line-height: 1.45; }
    .pre-import-bar.active .pre-import-hint { color: #166534; font-weight: 500; }

    /* Search Inputs */
    .search-bar-labeled { display: flex; gap: 10px; flex-wrap: wrap; align-items: flex-end; }
    .search-field { flex: 1; min-width: 200px; display: flex; flex-direction: column; }
    .search-field label { font-size: 12px; font-weight: 600; color: #344054; margin-bottom: 4px; }
    .direct-url-bar { display: flex; gap: 8px; margin-top: 8px; align-items: center; flex-wrap: wrap; }
    .direct-url-bar input { flex: 1; min-width: 240px; }
    .status-strip { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
    .search-status-msg {
      margin-top: 8px; font-size: 12px; color: #475569; line-height: 1.45; min-height: 0;
    }
    .search-status-msg:empty { margin-top: 0; display: none; }
    .search-progress-wrap {
      margin-top: 6px; display: flex; align-items: center; gap: 10px;
    }
    .search-progress-track {
      flex: 1; height: 7px; border-radius: 999px; background: #e2e8f0; overflow: hidden; position: relative;
    }
    .search-progress-bar {
      height: 100%; width: 0%; border-radius: 999px;
      background: linear-gradient(90deg, #2563eb, #38bdf8, #2563eb);
      background-size: 200% 100%;
      transition: width 0.28s ease;
    }
    .search-progress-bar.running { animation: swSearchShimmer 1.4s linear infinite; }
    .search-progress-bar.done { background: #16a34a; animation: none; }
    @keyframes swSearchShimmer { 0% { background-position: 200% 0; } 100% { background-position: 0% 0; } }
    .search-progress-pct {
      font-size: 11.5px; font-weight: 700; color: #2563eb; min-width: 38px; text-align: right; white-space: nowrap;
    }
    .search-progress-pct.done { color: #15803d; }

    /* Reference Source Full Comparison Table (Upload Helper Style + Green/Yellow Diff) */
    .table-wrap { margin-top: 10px; overflow-x: auto; border: 1px solid #e5e8f0; border-radius: 8px; background: #fff; }
    .data-table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
    .data-table th, .data-table td {
      padding: 8px 9px; border-bottom: 1px solid #e5e8f0; border-right: 1px solid #edf0f5;
      text-align: left; vertical-align: middle; word-break: break-word; line-height: 1.45;
    }
    .data-table th:last-child, .data-table td:last-child { border-right: none; }
    .data-table th { background: #f8fafc; color: #475467; font-weight: 600; white-space: nowrap; text-align: center; font-size: 12px; }
    .data-table tr.selected-row > td:first-child { box-shadow: inset 3px 0 0 #e60026; }
    .data-table tr.baseline-row > td { background: #f0f9ff !important; color: #0c4a6e; font-weight: 600; }
    .cmp-same { background: #dcfce7 !important; }
    .cmp-diff { background: #fef9c3 !important; }
    .cmp-warn { background: #fee2e2 !important; }
    .cmp-legend {
      display: flex; align-items: center; gap: 12px; flex-wrap: wrap;
      margin-top: 8px; font-size: 12px; color: #475569;
    }
    .legend-swatch {
      display: inline-block; width: 13px; height: 13px; border-radius: 3px; vertical-align: -2px; margin-right: 4px;
      border: 1px solid rgba(15, 23, 42, 0.14);
    }
    .legend-swatch.same { background: #dcfce7; }
    .legend-swatch.diff { background: #fef9c3; }
    .cand-cell { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
    .cand-cell.nowrap { white-space: nowrap; }
    .cand-cell-val { flex: 1; min-width: 0; }
    .cand-nowrap { white-space: nowrap !important; }
    .cand-center-cell { text-align: center !important; }
    .cand-plat-head { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    .cand-cover-badge {
      display: inline-flex; align-items: center; padding: 1px 6px; border-radius: 999px;
      background: #eff6ff; border: 1px solid #bfdbfe; color: #1d4ed8; font-size: 10.5px; font-weight: 600;
      cursor: zoom-in; white-space: nowrap;
    }
    .cand-cover-badge:hover { background: #2563eb; color: #fff; border-color: #2563eb; }
    .cand-link-stack { display: flex; flex-direction: column; align-items: center; gap: 4px; }
    .cand-link-stack a { color: #2563eb; text-decoration: none; font-size: 12px; font-weight: 600; }
    .cand-link-stack a:hover { text-decoration: underline; }
    .field-use-btn {
      display: inline-flex; align-items: center; justify-content: center; box-sizing: border-box;
      flex-shrink: 0; height: 22px; padding: 0 6px; font-size: 11px; line-height: 1;
      border-radius: 4px; border: 1px solid #cbd5e1; background: rgba(255,255,255,0.88); color: #334155;
      cursor: pointer; font-weight: 600; font-family: inherit; white-space: nowrap;
    }
    .field-use-btn:hover { background: #eff6ff; border-color: #60a5fa; color: #1d4ed8; }
    .field-use-btn.applied { background: #16a34a; border-color: #16a34a; color: #fff; }
    .field-use-btn.applied:hover { background: #15803d; border-color: #15803d; color: #fff; }
    .field-use-btn.active { background: #eff6ff; border-color: #60a5fa; color: #1d4ed8; }
    .cand-tracks-actions {
      display: flex; flex-direction: column; align-items: stretch; gap: 4px; width: 94px; flex-shrink: 0;
    }
    .cand-tracks-actions-top {
      display: flex; align-items: center; justify-content: space-between; gap: 4px;
    }
    .field-use-btn.field-pick-btn { width: 26px; padding: 0; }
    .field-use-btn.field-toggle-btn { width: 52px; padding: 0; }
    .cand-tracks-actions .field-use-btn.field-toggle-btn { width: 100%; }
    .field-use-btn.field-source-btn { width: 64px; padding: 0; }
    .field-use-btn.field-ref-btn { width: 64px; padding: 0; }
    .cand-tracks-row td { background: #f8fafc !important; padding: 10px 12px !important; border-bottom: 1px solid #dbe2ea; }
    .cand-tracks-box { border: 1px solid #dbe2ea; border-radius: 8px; background: #fff; overflow: hidden; }
    .cand-tracks-head {
      display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;
      padding: 7px 10px; background: #f1f5f9; border-bottom: 1px solid #e2e8f0; font-size: 12px; color: #334155; font-weight: 600;
    }
    .cand-tracks-scroll { overflow-x: auto; }
    .cand-tracks-table { width: 100%; border-collapse: collapse; font-size: 12px; }
    .cand-tracks-table th, .cand-tracks-table td {
      padding: 5px 8px; border-bottom: 1px solid #f1f5f9; border-right: 1px solid #f1f5f9; text-align: left; vertical-align: middle;
    }
    .cand-tracks-table th { background: #f8fafc; color: #475467; font-weight: 600; position: sticky; top: 0; z-index: 1; white-space: nowrap; }

    /* Local Audio Smart Alert & Swap Banners */
    .local-alert-box {
      margin-bottom: 10px; padding: 10px 12px; border-radius: 8px;
      background: #fffbeb; border: 1px solid #fcd34d; color: #92400e;
      font-size: 12.5px; line-height: 1.5; display: flex; flex-direction: column; gap: 7px;
    }
    .local-alert-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
    .swap-suggest-box {
      margin-bottom: 10px; padding: 10px 12px; border-radius: 8px;
      background: #eff6ff; border: 1px solid #93c5fd; color: #1e3a8a;
      font-size: 12.5px; line-height: 1.5; display: flex; flex-direction: column; gap: 6px;
    }
    .seg-switch { display: inline-flex; border: 1px solid #cbd5e1; border-radius: 6px; overflow: hidden; background: #fff; }
    .seg-btn {
      border: none; background: transparent; color: #475569; padding: 3px 9px; font-size: 11.5px;
      font-weight: 600; cursor: pointer; font-family: inherit;
    }
    .seg-btn.active { background: #2563eb; color: #fff; }
    .seg-btn.active.seg-neutral { background: #475569; color: #fff; }

    /* Official Genre & Language Pickers (Upload Helper 1:1) */
    .picker-wrap { position: relative; }
    .picker-display {
      min-height: 36px; padding: 4px 10px; border: 1px solid #d0d5dd; border-radius: 7px;
      background: #fff; display: flex; align-items: center; justify-content: space-between; gap: 6px;
      cursor: pointer; user-select: none; font-size: 13px;
    }
    .picker-display:hover { border-color: #94a3b8; }
    .picker-display.disabled { background: #f1f5f9; color: #64748b; cursor: not-allowed; }
    .picker-tags { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; flex: 1; min-width: 0; }
    .picker-placeholder { color: #94a3b8; font-size: 12.5px; }
    .picker-caret { color: #64748b; font-size: 11px; flex-shrink: 0; }
    .genre-tag {
      display: inline-flex; align-items: center; gap: 4px; padding: 1px 8px; border-radius: 999px;
      background: #fef2f2; color: #b91c1c; border: 1px solid #fecaca; font-size: 12px; font-weight: 600;
    }
    .genre-tag button { border: none; background: transparent; color: #b91c1c; cursor: pointer; padding: 0 2px; font-size: 11px; }
    .genre-dropdown {
      position: absolute; top: calc(100% + 4px); left: 0; right: 0; min-width: 340px; z-index: 45;
      background: #fff; border: 1px solid #e5e8f0; border-radius: 8px;
      box-shadow: 0 10px 26px rgba(15, 23, 42, 0.16);
      padding: 10px; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px;
      max-height: 260px; overflow-y: auto;
    }
    .genre-limit-bar {
      grid-column: 1 / -1; display: flex; align-items: center; justify-content: space-between;
      font-size: 11.5px; color: #64748b; padding-bottom: 5px; margin-bottom: 2px; border-bottom: 1px solid #f1f5f9;
    }
    .genre-limit-bar.full { color: #b91c1c; font-weight: 600; }
    .genre-opt {
      padding: 6px 6px; border: 1px solid #e5e8f0; border-radius: 6px; background: #f8fafc;
      color: #1f2430; font-size: 12px; cursor: pointer; text-align: center; font-family: inherit;
    }
    .genre-opt:hover:not(:disabled) { border-color: #fca5a5; background: #fff5f5; }
    .genre-opt.selected { background: #e60026; color: #fff; border-color: #e60026; font-weight: 600; }
    .genre-opt:disabled, .genre-opt.exclusive-locked {
      opacity: 0.42; cursor: not-allowed; background: #f1f5f9 !important; color: #94a3b8 !important; border-color: #e2e8f0 !important;
    }
    .lang-chip {
      display: inline-flex; align-items: center; gap: 4px; padding: 1px 8px; border-radius: 999px;
      background: #eff6ff; color: #1d4ed8; border: 1px solid #bfdbfe; font-size: 12px; font-weight: 600;
    }
    .lang-chip.exclusive { background: #fef2f2; color: #b91c1c; border-color: #fecaca; }
    .lang-chip button { border: none; background: transparent; color: inherit; cursor: pointer; padding: 0 2px; font-size: 11px; }

    /* Subtitle Preset & Album Description Quote Dropdowns */
    .ext-menu-wrap { position: relative; display: inline-flex; align-items: center; }
    .pop-menu {
      position: absolute; top: calc(100% + 4px); right: 0; z-index: 48;
      min-width: 240px; max-width: 440px; max-height: 320px; overflow-y: auto;
      background: #fff; border: 1px solid #e5e8f0; border-radius: 8px;
      box-shadow: 0 10px 26px rgba(15, 23, 42, 0.16); padding: 6px;
      display: flex; flex-direction: column; gap: 4px;
    }
    .pop-menu-opt {
      text-align: left; padding: 7px 10px; border: 1px solid transparent; border-radius: 6px;
      background: transparent; color: #1f2430; font-size: 12px; cursor: pointer; font-family: inherit;
    }
    .pop-menu-opt:hover { background: #eff6ff; border-color: #bfdbfe; color: #1d4ed8; }

    /* Bordered Chip Box (fixes ragged inline artist/credit buttons in Fig 3!) */
    .chip-input-box {
      min-height: 36px; padding: 4px 8px; border: 1px solid #d0d5dd; border-radius: 7px;
      background: #fff; display: flex; flex-wrap: wrap; align-items: center; gap: 5px;
    }
    .chip-input-box.disabled { background: #f1f5f9; }
    .artist-chip {
      display: inline-flex; align-items: center; gap: 4px; padding: 2px 8px; border-radius: 999px;
      font-size: 11.5px; font-weight: 600; border: 1px solid #86efac; background: #ecfdf3; color: #166534;
      max-width: 100%;
    }
    .artist-chip.unlinked { background: #fff7ed; border-color: #fed7aa; color: #c2410c; }
    .artist-chip button {
      border: none; background: transparent; color: inherit; cursor: pointer;
      padding: 0 2px; font-size: 11px; line-height: 1; opacity: 0.8;
    }
    .artist-chip button:hover { opacity: 1; }

    /* Compact Read-Only Song Table + 2-Level Expand + 3-Way Comparison + Per-Track Templates */
    .batch-preset-bar {
      display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
      padding: 9px 12px; background: #f8fafc; border: 1px solid #e5e8f0; border-radius: 8px;
    }
    .batch-preset-bar select { width: auto; height: 30px; padding: 3px 8px; font-size: 12px; }
    .song-table-wrap { overflow-x: auto; border: 1px solid #e5e8f0; border-radius: 8px; margin-top: 10px; }
    table.song-tbl { width: 100%; border-collapse: collapse; font-size: 12.5px; background: #fff; table-layout: fixed; }
    table.song-tbl th {
      background: #f8fafc; color: #475467; font-weight: 600; text-align: left;
      padding: 9px 8px; border-bottom: 1px solid #e5e8f0; white-space: nowrap; font-size: 12px;
    }
    table.song-tbl td {
      padding: 9px 8px; border-bottom: 1px solid #eef2f6; vertical-align: middle; word-break: break-word;
    }
    table.song-tbl tr.row-checked > td { background: #fff8f8; }
    table.song-tbl tr.row-expanded > td { border-bottom-color: #cbd5e1; }
    table.song-tbl tr.row-sub > td { background: #f8fafc; padding: 14px 16px; border-bottom: 2px solid #cbd5e1; }
    .song-ro-title { font-weight: 700; color: #0f172a; line-height: 1.4; }
    .song-ro-artist { color: #334155; line-height: 1.45; display: flex; flex-wrap: wrap; gap: 4px; align-items: center; }
    .ro-art-tag {
      display: inline-flex; align-items: center; padding: 1px 7px; border-radius: 999px;
      font-size: 11.5px; font-weight: 600; background: #f1f5f9; color: #334155; border: 1px solid #e2e8f0;
    }
    .ro-art-tag.linked { background: #ecfdf3; color: #166534; border-color: #bbf7d0; }
    .ro-art-tag.unlinked { background: #fff7ed; color: #c2410c; border-color: #fed7aa; }
    .song-sub-card { display: flex; flex-direction: column; gap: 12px; }
    .song-sub-section {
      background: #fff; border: 1px solid #e2e8f0; border-radius: 9px; padding: 11px 13px;
    }
    .song-sub-title {
      font-size: 12.5px; font-weight: 700; color: #0f172a; margin-bottom: 8px;
      display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;
    }
    table.tri-cmp-tbl { width: 100%; border-collapse: collapse; font-size: 12px; border: 1px solid #e2e8f0; border-radius: 7px; overflow: hidden; }
    table.tri-cmp-tbl th {
      background: #f1f5f9; color: #475467; font-weight: 600; padding: 6px 8px; border-bottom: 1px solid #e2e8f0;
      border-right: 1px solid #e2e8f0; text-align: left; font-size: 11.5px;
    }
    table.tri-cmp-tbl td {
      padding: 7px 8px; border-bottom: 1px solid #eef2f6; border-right: 1px solid #eef2f6; vertical-align: middle;
    }
    table.tri-cmp-tbl tr:last-child td { border-bottom: none; }
    table.tri-cmp-tbl th:last-child, table.tri-cmp-tbl td:last-child { border-right: none; }
    .tri-pick-cell { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
    .tri-pick-val { flex: 1; min-width: 0; line-height: 1.4; word-break: break-word; }
    .tri-pick-sub { font-size: 10.5px; color: #64748b; margin-top: 2px; }
    .tri-pick-btn {
      flex-shrink: 0; padding: 2px 7px; font-size: 11px; border-radius: 5px; font-weight: 600;
      border: 1px solid #cbd5e1; background: rgba(255,255,255,0.9); color: #334155; cursor: pointer; font-family: inherit;
    }
    .tri-pick-btn:hover { background: #eff6ff; border-color: #60a5fa; color: #1d4ed8; }
    .tri-pick-btn.active { background: #16a34a; border-color: #16a34a; color: #fff; }
    .mini-fmt-bar { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; margin-top: 6px; }
    .tpl-box {
      background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 9px 11px;
      display: flex; flex-direction: column; gap: 8px;
    }
    .tpl-toggles { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .tpl-chk-pill {
      display: inline-flex; align-items: center; gap: 4px; padding: 3px 9px; border-radius: 999px;
      border: 1px solid #cbd5e1; background: #fff; font-size: 12px; font-weight: 600; color: #334155; cursor: pointer; user-select: none;
    }
    .tpl-chk-pill.checked { background: #eff6ff; border-color: #60a5fa; color: #1d4ed8; }
    .tpl-chk-pill input { margin: 0; }
    .tpl-items-bar {
      display: flex; align-items: center; gap: 5px; flex-wrap: wrap;
      padding: 6px 8px; border-radius: 6px; background: #fff; border: 1px dashed #cbd5e1;
    }
    .tpl-item-chip {
      padding: 2px 8px; border-radius: 999px; border: 1px solid #cbd5e1; background: #f8fafc;
      color: #475569; font-size: 11px; font-weight: 600; cursor: pointer; font-family: inherit;
    }
    .tpl-item-chip:hover { border-color: #93c5fd; color: #1d4ed8; }
    .tpl-item-chip.active { background: #2563eb; border-color: #2563eb; color: #fff; }
    .sub-sec2-toggle {
      display: inline-flex; align-items: center; gap: 5px; padding: 5px 10px; border-radius: 7px;
      border: 1px dashed #cbd5e1; background: #fff; color: #475569; font-size: 12px; font-weight: 600;
      cursor: pointer; font-family: inherit; align-self: flex-start;
    }
    .sub-sec2-toggle:hover { border-color: #94a3b8; color: #0f172a; background: #f8fafc; }
    .sub-sec2-body {
      margin-top: 8px; padding: 10px 12px; border-radius: 8px; background: #fff; border: 1px solid #e2e8f0;
    }

    /* Format Normalization Card (Upload Helper 1:1) */
    .date-info-icon {
      display: inline-flex; align-items: center; justify-content: center;
      width: 18px; height: 18px; border-radius: 50%;
      background: #dbeafe; color: #1d4ed8; border: 1px solid #93c5fd;
      font-size: 11px; font-weight: 800; line-height: 1; cursor: help; flex-shrink: 0; user-select: none;
    }
    .date-info-icon:hover { background: #2563eb; color: #fff; border-color: #2563eb; }
    .format-card-controls {
      display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
      padding: 10px 12px; background: #f8fafc; border: 1px solid #e5e8f0; border-radius: 9px;
    }
    .title-format-label { font-size: 12px; font-weight: 600; color: #475467; white-space: nowrap; }
    .format-card-controls select { width: auto; min-width: 365px; max-width: 100%; height: 34px; padding: 5px 10px; font-size: 12.5px; }
    .format-card-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    .format-restore-row {
      display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
      margin-top: 8px; padding-top: 8px; border-top: 1px dashed #e2e8f0; font-size: 12px; color: #64748b;
    }
    .punct-alert-box {
      margin-top: 10px; padding: 10px 12px; border-radius: 9px;
      background: #fffbeb; border: 1px solid #fcd34d; color: #92400e;
      font-size: 12.5px; line-height: 1.5; display: flex; flex-direction: column; gap: 8px;
    }
    .punct-alert-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
    .punct-alert-text { flex: 1; min-width: 220px; }
    .punct-example-chip {
      display: inline-block; margin-left: 6px; padding: 1px 6px; border-radius: 5px;
      background: rgba(255, 255, 255, 0.8); border: 1px solid #fde68a;
      color: #78350f; font-size: 11.5px; font-family: ui-monospace, Consolas, monospace;
    }

    /* Cover Pool & 1:1 Preview (Upload Helper 1:1) */
    .cover-layout { display: grid; grid-template-columns: 1.35fr 1fr; gap: 18px; align-items: stretch; }
    @media (max-width: 900px) { .cover-layout { grid-template-columns: 1fr; } }
    .cover-pool-col { display: flex; flex-direction: column; min-width: 0; }
    .cover-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(138px, 1fr)); gap: 10px; align-content: start; }
    .cover-item {
      border: 2px solid #c7d2fe; border-radius: 8px; overflow: hidden; background: #fff;
      cursor: pointer; transition: border-color 0.15s, box-shadow 0.15s;
    }
    .cover-item.is-highest-res { border-color: #f59e0b; background: #fffbeb; box-shadow: 0 0 0 2px rgba(245, 158, 11, 0.22); }
    .cover-item.active { border-color: #e60026; box-shadow: 0 0 0 3px rgba(230, 0, 38, 0.16); }
    .cover-item.disallowed { border-color: #fecaca; background: #fef2f2; opacity: 0.72; cursor: not-allowed; }
    .cover-thumb-wrap {
      position: relative; aspect-ratio: 1/1; background: #e0e7ff; border-bottom: 1px solid #c7d2fe;
      display: flex; align-items: center; justify-content: center; overflow: hidden;
    }
    .cover-thumb-wrap img { max-width: 100%; max-height: 100%; object-fit: contain; }
    .cover-best-res-badge {
      position: absolute; top: 4px; left: 4px; z-index: 2; padding: 1px 6px; border-radius: 4px;
      background: linear-gradient(135deg, #f59e0b, #d97706); color: #fff;
      font-size: 10px; font-weight: 700; pointer-events: none;
    }
    .cover-hover-pill {
      position: absolute; top: 4px; right: 4px; z-index: 2; padding: 1px 5px; border-radius: 4px;
      background: rgba(15, 23, 42, 0.7); color: #f8fafc; font-size: 10px; font-weight: 600; cursor: zoom-in;
    }
    .cover-hover-pill:hover { background: #2563eb; }
    .cover-info { padding: 6px 8px; font-size: 11px; }
    .cover-source { font-weight: 700; color: #0f172a; }
    .cover-dims { color: #667085; margin-top: 2px; }
    .cover-item.is-highest-res .cover-dims { color: #b45309; font-weight: 700; }
    .cover-warn-amber { color: #d97706; font-weight: 600; margin-top: 2px; }
    .cover-warn-red { color: #dc2626; font-weight: 600; margin-top: 2px; }
    .cover-preview-col { display: flex; flex-direction: column; align-items: stretch; min-width: 0; }
    .processed-box {
      width: 100%; max-width: 260px; aspect-ratio: 1/1; margin: 0 auto;
      border: 3px solid #3b82f6; border-radius: 10px; background: #dbeafe;
      display: flex; align-items: center; justify-content: center; overflow: hidden;
      font-size: 12.5px; color: #475569; text-align: center; padding: 10px;
    }
    .processed-box img { width: 100%; height: 100%; object-fit: contain; }
    .mode-btns {
      display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px; margin-top: 10px; width: 100%;
    }
    .mode-btns .btn { width: 100%; padding: 5px 4px; font-size: 11.5px; }
    .cover-meta-info { margin-top: 8px; font-size: 12px; color: #475467; }

    /* Parallel Execution Banner & Console */
    .exec-safe-banner {
      padding: 10px 13px; border-radius: 9px; background: #f0fdf4; border: 1px solid #86efac;
      color: #166534; font-size: 12.5px; line-height: 1.55;
    }
    .batch-console {
      background: #0f172a; color: #e2e8f0; border-radius: 10px; padding: 12px 14px; margin-top: 12px;
    }
    .batch-stat-pills { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
    .batch-stat-pill {
      display: inline-flex; align-items: center; gap: 4px; padding: 2px 9px; border-radius: 999px;
      font-size: 11.5px; font-weight: 700; background: rgba(255,255,255,0.1); color: #f8fafc;
    }
    .batch-log {
      max-height: 170px; overflow-y: auto; font-family: ui-monospace, Consolas, monospace;
      font-size: 12px; line-height: 1.5; white-space: pre-wrap; margin-top: 8px; color: #cbd5e1;
    }
    /* Extra Audio Inquiry Modal */
    .extra-audio-list { display: flex; flex-direction: column; gap: 8px; max-height: 390px; overflow-y: auto; margin-top: 8px; }
    .extra-audio-item {
      border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px 12px; background: #f8fafc;
      display: flex; flex-direction: column; gap: 6px;
    }
    .extra-audio-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
    .tpl-preview-box {
      margin-top: 8px; padding: 8px 10px; border-radius: 7px; background: #fff;
      border: 1px solid #cbd5e1; font-size: 12.5px; color: #0f172a; line-height: 1.45;
    }

    /* Inner Modals (Upload Helper Style) */
    .modal {
      position: fixed; inset: 0; z-index: 2147483120; background: rgba(15, 23, 42, 0.62);
      display: flex; align-items: center; justify-content: center; padding: 28px 48px;
    }
    .modal-shell { position: relative; width: 100%; max-width: 700px; display: flex; flex-direction: column; }
    .modal-content {
      background: #fff; border-radius: 12px; padding: 18px 20px; width: 100%; max-height: 86vh;
      overflow-y: auto; box-shadow: 0 20px 50px rgba(15, 23, 42, 0.35); color: #1f2430;
    }
    .modal-header {
      display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap;
      margin-bottom: 12px;
    }
    .modal-header h3 { margin: 0; font-size: 16px; color: #0f172a; }
    .settings-sticky-head {
      position: sticky; top: -18px; z-index: 6; background: #fff;
      margin: -18px -20px 14px; padding: 14px 20px 12px; border-bottom: 1px solid #e5e8f0;
    }
    .settings-cred-box {
      margin-bottom: 14px; padding: 12px 14px; border-radius: 10px; background: #f8fafc; border: 1px solid #e2e8f0;
    }
    .cache-feedback {
      margin-bottom: 10px; padding: 7px 10px; border-radius: 6px; font-size: 12px;
      border: 1px solid #bbf7d0; background: #f0fdf4; color: #166534; font-weight: 600;
    }
    .cache-feedback.error { border-color: #fecaca; background: #fef2f2; color: #991b1b; }
    .lang-modal-selected {
      display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-bottom: 8px; min-height: 30px;
      padding: 5px 8px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 7px; font-size: 12px;
    }
    .lang-rule-hint {
      font-size: 12px; line-height: 1.45; padding: 6px 8px; margin-bottom: 8px;
      border-radius: 6px; background: #f8fafc; border: 1px solid #e2e8f0; color: #475569;
    }
    .lang-rule-hint.warn { background: #fef2f2; color: #b91c1c; border-color: #fecaca; font-weight: 600; }
    .lang-modal-tabs { display: flex; flex-wrap: wrap; gap: 6px; margin: 8px 0 10px; }
    .lang-modal-grid {
      display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px;
      max-height: 300px; overflow-y: auto; padding-right: 2px;
    }
    .artist-results { display: flex; flex-direction: column; gap: 8px; max-height: 360px; overflow-y: auto; }
    .artist-result-row {
      display: flex; align-items: center; gap: 12px; padding: 8px 10px;
      border: 1px solid #e5e8f0; border-radius: 8px; flex-shrink: 0;
    }
    .artist-result-row:hover { border-color: #fca5a5; background: #fff9f9; }
    .artist-result-row img { width: 44px; height: 44px; border-radius: 6px; object-fit: cover; background: #f1f5f9; flex-shrink: 0; }
    .artist-result-info { flex: 1; min-width: 0; }
    .artist-result-name { font-weight: 700; font-size: 13px; display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    .artist-result-sub { font-size: 12px; color: #667085; }
    .artist-result-sub a { color: #2563eb; text-decoration: none; }
    .artist-result-sub a:hover { text-decoration: underline; }
    .unlinked-footer {
      margin-top: 12px; padding: 10px 12px; border-top: 1px solid #e5e8f0; background: #f8fafc;
      border-radius: 8px; font-size: 12.5px; color: #475467; display: flex; align-items: center; justify-content: space-between; gap: 10px;
    }

    .priority-list { display: flex; flex-direction: column; gap: 6px; }
    .priority-row {
      display: flex; align-items: center; justify-content: space-between; gap: 10px;
      padding: 7px 10px; border: 1px solid #e2e8f0; border-radius: 8px; background: #f8fafc;
      font-size: 12.5px; cursor: grab; user-select: none;
    }
    .priority-rank {
      display: inline-flex; align-items: center; justify-content: center;
      width: 22px; height: 22px; border-radius: 6px; background: #e60026; color: #fff;
      font-size: 11px; font-weight: 700; flex-shrink: 0;
    }
    .builtin-upper-box {
      margin-top: 8px; padding: 10px 12px; border-radius: 8px; background: #f8fafc; border: 1px solid #e2e8f0; font-size: 12px;
    }
    .builtin-upper-tags { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 6px; }
    .builtin-upper-tag {
      position: relative; display: inline-flex; align-items: center; padding: 2px 10px 2px 8px;
      border-radius: 5px; background: #fff; border: 1px solid #cbd5e1; color: #1e293b;
      font-size: 11.5px; font-weight: 600; font-family: Consolas, monospace;
    }
    .builtin-upper-tag-remove {
      position: absolute; top: -6px; right: -6px; width: 14px; height: 14px; padding: 0;
      border-radius: 50%; border: 1px solid #cbd5e1; background: #fff; color: #64748b;
      font-size: 10px; line-height: 1; cursor: pointer; display: inline-flex; align-items: center; justify-content: center;
    }
    .builtin-upper-tag-remove:hover { background: #e60026; border-color: #e60026; color: #fff; }
    .cache-list { display: flex; flex-direction: column; gap: 6px; max-height: 200px; overflow-y: auto; }
    .cache-row {
      display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-shrink: 0;
      padding: 6px 10px; background: #f8fafc; border-radius: 6px; font-size: 12px;
    }

    /* Floating Tooltip & Hover Cover Preview */
    .floating-tip {
      position: fixed; z-index: 2147483200; max-width: 420px; padding: 10px 12px;
      border-radius: 8px; background: rgba(15, 23, 42, 0.96); color: #f8fafc;
      font-size: 12px; line-height: 1.55; box-shadow: 0 12px 28px rgba(15, 23, 42, 0.35);
      pointer-events: none;
    }
    .cover-float-preview {
      position: fixed; left: 50%; top: 50%; transform: translate(-50%, -50%); z-index: 2147483210;
      background: #0f172a; padding: 10px; border-radius: 12px; box-shadow: 0 20px 55px rgba(0, 0, 0, 0.45);
      pointer-events: none; max-width: min(560px, 86vw);
    }
    .cover-float-preview img { max-width: 520px; max-height: 68vh; display: block; border-radius: 6px; object-fit: contain; }
    .cover-float-cap { color: #e2e8f0; font-size: 12px; text-align: center; margin-top: 6px; font-weight: 600; }
    .preset-preview-box {
      margin-top: 8px; padding: 8px 10px; border-radius: 7px;
      background: #f8fafc; border: 1px solid #e2e8f0; font-size: 13px; color: #0f172a;
    }

    /* Drag Reorder & Hover Disc Split (Aligned with Upload Helper) */
    .song-table-wrap { position: relative; }
    .drag-handle-cell { text-align: center; width: 28px; padding: 6px 2px !important; }
    .drag-handle {
      display: inline-flex; align-items: center; justify-content: center;
      width: 22px; height: 26px; border-radius: 5px; color: #94a3b8;
      font-size: 13px; letter-spacing: -1px; cursor: grab; user-select: none;
    }
    .drag-handle:hover { background: #e2e8f0; color: #334155; }
    .song-tbl tr.dragging { opacity: 0.42; background: #eff6ff !important; }
    .song-tbl tr.drag-over-top td { box-shadow: inset 0 2.5px 0 0 #2563eb; }
    .song-tbl tr.drag-over-bottom td { box-shadow: inset 0 -2.5px 0 0 #2563eb; }
    .song-tbl tr.disc-boundary-row td { border-top: 2px solid #93c5fd !important; }
    .disc-num-badge {
      display: inline-flex; align-items: center; justify-content: center;
      min-width: 22px; height: 20px; padding: 0 5px; border-radius: 5px;
      font-size: 11px; font-weight: 700;
    }
    .disc-c-0 { background: #dbeafe; color: #1d4ed8; }
    .disc-c-1 { background: #dcfce7; color: #15803d; }
    .disc-c-2 { background: #fef3c7; color: #b45309; }
    .disc-c-3 { background: #f3e8ff; color: #7e22ce; }
    .track-split-overlay {
      position: absolute; left: 0; right: 0; height: 0; z-index: 12; pointer-events: none;
    }
    .track-split-line {
      position: absolute; left: 0; right: 0; top: -1px; height: 2px;
      background: #3b82f6; box-shadow: 0 0 0 1px rgba(59, 130, 246, 0.25);
    }
    .track-split-pill {
      position: absolute; left: 108px; top: -12px; pointer-events: auto;
      border: 1px solid #2563eb; background: #eff6ff; color: #1d4ed8;
      border-radius: 999px; padding: 2px 10px; font-size: 11px; font-weight: 700;
      cursor: pointer; font-family: inherit; box-shadow: 0 3px 10px rgba(37, 99, 235, 0.22);
    }
    .track-split-pill:hover { background: #2563eb; color: #fff; }
    .track-split-pill.is-merge { border-color: #d97706; background: #fffbeb; color: #b45309; }
    .track-split-pill.is-merge:hover { background: #d97706; color: #fff; }
    .tracks-split-tip {
      font-size: 11.5px; color: #64748b; margin-top: 6px;
      display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;
    }
    .song-table-footer-bar {
      display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px;
      margin-top: 10px; padding: 8px 10px; border-radius: 8px; background: #f8fafc; border: 1px solid #e2e8f0;
    }
    .cmp-same-check {
      display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0;
      width: 20px; height: 20px; border-radius: 999px;
      background: #dcfce7; color: #15803d; border: 1px solid #86efac;
      font-size: 11.5px; font-weight: 800; line-height: 1; user-select: none;
    }
    .dur-tri-row {
      display: flex; flex-wrap: wrap; gap: 3px; margin-top: 4px;
    }
    .dur-tri-chip {
      display: inline-flex; align-items: center; gap: 2px;
      padding: 1px 5px; border-radius: 4px; font-size: 10.5px; line-height: 1.35;
      background: #f1f5f9; color: #475569; border: 1px solid #e2e8f0; white-space: nowrap;
    }
    .dur-tri-chip.orig { background: #eff6ff; color: #1d4ed8; border-color: #bfdbfe; }
    .dur-tri-chip.same { background: #f0fdf4; color: #166534; border-color: #bbf7d0; }
    .dur-tri-chip.diff { background: #fef9c3; color: #854d0e; border-color: #fde047; font-weight: 600; }
    .dur-tri-chip.warn { background: #fee2e2; color: #b91c1c; border-color: #fca5a5; font-weight: 700; }

    /* Song Row Inline Comparison Tags (Ref Title / Embedded Title / Artist Diffs) */
    .song-cmp-meta {
      display: flex; flex-direction: column; gap: 3px; margin-top: 4px;
    }
    .song-cmp-tag {
      display: inline-flex; align-items: baseline; gap: 3px; max-width: 100%;
      padding: 1px 6px; border-radius: 4px; font-size: 11px; line-height: 1.4;
      word-break: break-word;
    }
    .song-cmp-tag.orig { background: #eff6ff; color: #1d4ed8; border: 1px solid #bfdbfe; }
    .song-cmp-tag.same { background: #f0fdf4; color: #166534; border: 1px solid #bbf7d0; }
    .song-cmp-tag.diff { background: #fef9c3; color: #854d0e; border: 1px solid #fde047; font-weight: 600; }
    .song-cmp-lbl { font-weight: 700; flex-shrink: 0; }

    /* Duplicate Album Alert Banner & Modal */
    .dup-alert-banner {
      display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap;
      padding: 8px 18px; background: #fff7ed; border-bottom: 1px solid #fed7aa;
      color: #9a3412; font-size: 12.5px; font-weight: 600; flex-shrink: 0;
    }
    .dup-cur-box {
      padding: 10px 12px; border-radius: 8px; background: #f0f9ff; border: 1px solid #bae6fd;
      font-size: 12.5px; color: #0c4a6e; margin-bottom: 10px;
    }
    .dup-list { display: flex; flex-direction: column; gap: 8px; max-height: 340px; overflow-y: auto; margin: 10px 0; }
    .dup-item {
      display: flex; align-items: flex-start; gap: 10px; padding: 10px 12px;
      border: 1px solid #e2e8f0; border-radius: 9px; background: #f8fafc; cursor: pointer;
    }
    .dup-item:hover { border-color: #93c5fd; }
    .dup-item.high { border-color: #fbbf24; background: #fffbeb; }
    .dup-item img { width: 48px; height: 48px; border-radius: 6px; object-fit: cover; background: #e2e8f0; flex-shrink: 0; }
    .dup-item-body { flex: 1; min-width: 0; }
    .dup-manual-bar {
      display: flex; gap: 8px; align-items: center; margin-top: 8px;
    }
    .dup-manual-bar input { flex: 1; }
  `;

  function mountAlbumCoordinator() {
    const { uiDoc, uiWin } = getUiContext();
    const albumTabTitle = createTabTitleController(uiDoc);

    const hostId = "ncm-sw-album-host";
    const old = uiDoc.getElementById(hostId);
    if (old) old.remove();

    const host = uiDoc.createElement("div");
    host.id = hostId;
    uiDoc.body.appendChild(host);
    const shadow = host.attachShadow({ mode: "open" });

    const styleEl = uiDoc.createElement("style");
    styleEl.textContent = WORKBENCH_CSS;
    shadow.appendChild(styleEl);

    const root = uiDoc.createElement("div");
    root.innerHTML = `
      <div id="wbFloatingTip" class="floating-tip hidden"></div>
      <div id="wbCoverFloatPreview" class="cover-float-preview hidden"></div>
      <div id="autofillShield" class="autofill-shield hidden">
        <div class="autofill-shield-pill">🔒 正在自动填入当前专辑页，页面已锁定防误触，请勿操作鼠标和键盘</div>
      </div>

      <button type="button" class="fab-btn" id="swOpenBtn" title="打开网易云自动换源与批量修改工作台">
        <span>🔄 自动换源助手</span>
        <span class="fab-badge hidden" id="swFabBadge"></span>
      </button>

      <div class="wb-overlay hidden" id="swOverlay">
        <div class="wb-shell">
          <button type="button" class="modal-close-outer wb-close-outer" id="btnClosePanel" title="收起工作台">收起</button>
          <div class="wb-window" id="wbWindow">
            <div id="wbDropOverlay" class="wb-drop-overlay hidden">
              <div class="wb-drop-badge">📂 松开鼠标，导入本地音频文件夹</div>
            </div>

            <header class="topbar">
              <div class="brand">
                <span class="dot"></span>
                <h1>网易云音乐自动换源与批量修改助手</h1>
                <button type="button" class="version-badge" id="swVerBtn" title="点击检查脚本更新">版本号：${SCRIPT_VERSION}</button>
                <span class="album-chip" id="swAlbumChip">正在读取当前专辑...</span>
              </div>
              <div class="topbar-actions">
                <button type="button" class="btn btn-secondary btn-sm" id="btnOpenDupModal" title="自动检测网易云是否存在重复专辑并一键自动填写报重表">🔁 重复专辑报重</button>
                <button type="button" class="btn btn-secondary btn-sm" id="btnReloadAlbum">🔄 重新读取当前页</button>
                <button type="button" class="btn btn-secondary btn-sm" id="btnOpenSettings">⚙️ 设置与记忆库</button>
              </div>
            </header>
            <div id="wbUpdateBanner" class="wb-update-banner hidden">
              <span id="wbUpdateBannerText">🎉 发现新版本</span>
              <div class="row" style="gap:6px;">
                <button type="button" class="btn btn-success btn-xs hidden" id="btnBannerRefreshPage">🔄 刷新当前页面</button>
                <button type="button" class="btn btn-primary btn-xs" id="btnBannerUpdateNow">⬆️ 立即更新</button>
                <button type="button" class="btn btn-secondary btn-xs" id="btnBannerDismissUpdate">收起</button>
              </div>
            </div>
            <div id="dupAlertBanner" class="dup-alert-banner hidden">
              <span id="dupAlertBannerText">⚠️ 检测到站内疑似重复专辑</span>
              <div class="row" style="gap:6px;">
                <button type="button" class="btn btn-primary btn-xs" id="btnBannerOpenDupModal">🔁 查看重复专辑并报重填表</button>
                <button type="button" class="btn btn-secondary btn-xs" id="btnBannerDismissDup">忽略提示</button>
              </div>
            </div>

            <div class="wb-body" id="swBody">
              <!-- Section 1: Reference Search & Full Comparison Table + Local Audio Import -->
              <section class="card">
                <div class="card-header">
                  <h2>① 多平台查资料 & 候选对比 · 本地无损导入 <span class="pill" id="refCountPill">未搜索</span></h2>
                  <button type="button" class="btn btn-secondary btn-sm" id="btnToggleRefCard">收起</button>
                </div>

                <div id="preImportBar" class="pre-import-bar" title="点击选择或直接将本地专辑文件夹拖拽至工作台导入">
                  <input type="file" id="fallbackDirInput" webkitdirectory multiple class="hidden" />
                  <button type="button" class="btn btn-primary btn-sm" id="btnPickAudioDir">📁 导入本地音频文件夹</button>
                  <span id="localImportHint" class="pre-import-hint">导入本地音频文件夹（支持直接拖拽至此窗口）后，将自动智能匹配当前专辑各首单曲，并对多余音频智能检测询问</span>
                  <button type="button" class="btn btn-ghost btn-xs hidden" id="btnClearLocalAudio">✕ 清空本地音频</button>
                </div>
                <div class="row" id="diagSummaryBar" style="margin-bottom:10px;gap:6px;">
                  <span class="pill">正在读取网易云曲库音质...</span>
                </div>
                <div id="localAudioAlertBanner" class="local-alert-box hidden"></div>
                <div id="swapSuggestBanner" class="swap-suggest-box hidden"></div>

                <div id="refCardBody">
                  <div class="search-bar-labeled">
                    <div class="search-field">
                      <label for="refSearchAlbum">专辑名称</label>
                      <input type="text" id="refSearchAlbum" placeholder="必填" />
                    </div>
                    <div class="search-field">
                      <label for="refSearchArtist">艺人名称</label>
                      <input type="text" id="refSearchArtist" placeholder="可选，填了更精准" />
                    </div>
                    <button type="button" class="btn btn-primary" id="btnRunRefSearch" style="height:36px;">🔍 检索参考资料</button>
                  </div>
                  <div class="direct-url-bar">
                    <input type="text" id="refDirectUrl" placeholder="（可选）直接粘贴 Discogs / Bandcamp / Spotify / Apple Music / Deezer / YouTube Music / MusicBrainz 专辑页链接" />
                    <button type="button" class="btn btn-secondary btn-sm" id="btnParseRefUrl" style="height:36px;">🔗 解析专辑直链</button>
                  </div>
                  <div id="refSearchStatus" class="search-status-msg"></div>
                  <div id="refSearchProgressWrap" class="search-progress-wrap hidden">
                    <div class="search-progress-track"><div id="refSearchProgressBar" class="search-progress-bar"></div></div>
                    <span id="refSearchProgressPct" class="search-progress-pct">0%</span>
                  </div>
                  <div class="status-strip" id="refStatusStrip"></div>
                  <div id="refCandLegend" class="cmp-legend hidden">
                    <span><span class="legend-swatch same"></span>绿色「✓」= 与网易云当前资料一致（或仅大小写/格式差异）</span>
                    <span><span class="legend-swatch diff"></span>黄色 = 与网易云当前资料存在差异（点「选」单独采纳）</span>
                    <span style="color:#64748b;">「仅作对比」可切换下方单曲三源对比的参考源</span>
                  </div>
                  <div id="refCandTableWrap" class="table-wrap hidden">
                    <table class="data-table">
                      <thead>
                        <tr>
                          <th style="min-width:155px;">平台 / 版本</th>
                          <th style="min-width:145px;">专辑名</th>
                          <th style="min-width:110px;">艺人</th>
                          <th class="cand-nowrap">发行日期</th>
                          <th style="min-width:115px;">发行公司</th>
                          <th style="width:92px;">类型</th>
                          <th class="cand-nowrap">曲目列表</th>
                          <th class="cand-nowrap">链接</th>
                        </tr>
                      </thead>
                      <tbody id="refCandBody"></tbody>
                    </table>
                  </div>
                </div>
              </section>

              <!-- Section 2: Album-Level Edit Card (Current /wiki/album page) -->
              <section class="card">
                <div class="card-header">
                  <h2>② 专辑信息修改（当前专辑页，仅改动项会填表） <span class="pill" id="albumDiffPill">未改动</span></h2>
                  <div class="row">
                    <button type="button" class="btn btn-secondary btn-xs" id="btnResetAlbumDraft">↺ 还原当前页原值</button>
                    <button type="button" class="btn btn-secondary btn-sm" id="btnToggleAlbumCard">收起</button>
                  </div>
                </div>

                <div id="albumEditBody">
                  <div class="form-grid-row1">
                    <div class="field">
                      <div class="label-row">
                        <span class="label-row-left"><label for="edAlbumName">专辑名</label><span id="diffAlbumName"></span></span>
                      </div>
                      <input type="text" id="edAlbumName" placeholder="专辑名称" />
                      <div class="orig-hint" id="origAlbumName"></div>
                    </div>
                    <div class="field">
                      <div class="label-row">
                        <span class="label-row-left"><label for="edAlbumType">类型</label><span id="diffAlbumType"></span></span>
                      </div>
                      <select id="edAlbumType">
                        ${Eng.ALBUM_TYPE_OPTIONS.map((t) => `<option value="${t}">${t}</option>`).join("")}
                      </select>
                    </div>
                    <div class="field">
                      <div class="label-row">
                        <span class="label-row-left"><label for="edAlbumCompany">发行公司</label><span id="diffAlbumCompany"></span></span>
                        <button type="button" class="btn btn-ghost btn-xs" id="btnSetNoLabel">无厂牌填入 No Label</button>
                      </div>
                      <input type="text" id="edAlbumCompany" placeholder="厂牌 / 发行公司" />
                    </div>
                    <div class="field">
                      <div class="label-row">
                        <span class="label-row-left"><label for="edAlbumDate">发行时间 (YYYY-MM-DD)</label><span id="diffAlbumDate"></span></span>
                      </div>
                      <input type="text" id="edAlbumDate" placeholder="例如 1992-11-09" />
                      <div id="edAlbumDateErr" class="field-err-hint hidden"></div>
                    </div>
                  </div>

                  <div class="grid-3" style="margin-top:12px;">
                    <div class="field">
                      <div class="label-row">
                        <span class="label-row-left"><label for="edAlbumSub">副标题（多个用 ; 分隔）</label><span id="diffAlbumSub"></span></span>
                        <div class="ext-menu-wrap">
                          <button type="button" class="btn btn-ghost btn-xs" id="btnSubtitlePresetMenu">✨ 指定格式 ▾</button>
                          <div id="subtitlePresetMenu" class="pop-menu hidden">
                            <button type="button" class="pop-menu-opt" data-preset="game">🎮 游戏《XXX》原声带</button>
                            <button type="button" class="pop-menu-opt" data-preset="movie">🎬 电影《XXX》原声带</button>
                          </div>
                        </div>
                      </div>
                      <input type="text" id="edAlbumSub" placeholder="留空表示不修改" />
                    </div>
                    <div class="field">
                      <div class="label-row">
                        <span class="label-row-left"><label for="edAlbumTrans">翻译名</label><span id="diffAlbumTrans"></span></span>
                      </div>
                      <input type="text" id="edAlbumTrans" placeholder="留空表示不修改" />
                    </div>
                    <div class="field">
                      <div class="label-row">
                        <span class="label-row-left"><label id="albumGenreLabel">曲风（最多选 3 个）</label><span id="diffAlbumGenres"></span></span>
                      </div>
                      <div class="picker-wrap" id="albumGenrePicker">
                        <div class="picker-display" id="albumGenreDisplay" tabindex="0"></div>
                        <div class="genre-dropdown hidden" id="albumGenreDropdown"></div>
                      </div>
                    </div>
                  </div>

                  <div class="field" style="margin-top:12px;">
                    <div class="label-row">
                      <span class="label-row-left"><label>专辑艺人</label><span id="diffAlbumArtists"></span></span>
                      <div class="row" style="gap:6px;">
                        <button type="button" class="btn btn-secondary btn-xs" id="btnSetAlbumVA" title="设为网易云标准 Various Artists (ID: 104700)">设为 Various Artists</button>
                        <button type="button" class="btn btn-secondary btn-xs" id="btnAddAlbumArtist">🔍 搜索并添加艺人</button>
                      </div>
                    </div>
                    <div class="chip-input-box" id="edAlbumArtistsList"></div>
                  </div>

                  <div class="field" style="margin-top:12px;">
                    <div class="label-row">
                      <span class="label-row-left"><label for="edAlbumDesc">专辑介绍</label><span id="diffAlbumDesc"></span></span>
                      <div class="ext-menu-wrap hidden" id="albumDescWrap">
                        <button type="button" class="btn btn-ghost btn-xs" id="btnAlbumDescMenu">📝 引用专辑介绍 ▾</button>
                        <div id="albumDescMenu" class="pop-menu hidden"></div>
                      </div>
                    </div>
                    <textarea id="edAlbumDesc" rows="3" placeholder="留空表示不修改"></textarea>
                  </div>
                </div>
              </section>

              <!-- Section 3: Compact Song List + Drag Reorder / Disc Split + Level-1/Level-2 Expand + 3-Way Comparison -->
              <section class="card">
                <div class="card-header">
                  <div class="row" style="gap:8px;">
                    <h2>③ 单曲列表与逐首独立更正 <span class="pill red" id="songQueueCountPill">待执行 0 首</span></h2>
                    <span class="pill blue hidden" id="trackOrderChangedPill">曲序/分碟已改</span>
                  </div>
                </div>

                <div class="batch-preset-bar">
                  <label class="row" style="gap:5px;font-size:12px;font-weight:600;color:#334155;">
                    <span>三源对比参考源：</span>
                    <select id="activeRefSourceSel" style="max-width:260px;">
                      <option value="-1">-- 尚未检索参考源 --</option>
                    </select>
                  </label>
                  <label class="row" style="gap:4px;font-size:12px;">
                    <span>批量换源原因</span>
                    <select id="globalAudioErrSel">
                      ${Eng.AUDIO_ERROR_OPTIONS.map((o) => `<option value="${o.value}">${o.label}</option>`).join("")}
                    </select>
                  </label>
                  <button type="button" class="btn btn-secondary btn-xs" id="btnBatchLang">🌐 批量设语种</button>
                </div>

                <div class="song-table-wrap" id="songTableWrap">
                  <div id="trackSplitOverlay" class="track-split-overlay hidden" data-split-idx="">
                    <div class="track-split-line"></div>
                    <button type="button" id="btnTrackSplitToggle" class="track-split-pill">✂ 在此分碟</button>
                  </div>
                  <table class="song-tbl">
                    <colgroup>
                      <col style="width:28px;" />
                      <col style="width:34px;" />
                      <col style="width:82px;" />
                      <col style="width:25%;" />
                      <col style="width:18%;" />
                      <col style="width:132px;" />
                      <col style="width:21%;" />
                      <col style="width:106px;" />
                    </colgroup>
                    <thead>
                      <tr>
                        <th style="text-align:center;" title="拖动调整曲序"></th>
                        <th style="text-align:center;">选</th>
                        <th title="拖动左侧 ⋮⋮ 调整曲序；鼠标悬停在两行之间横线可分碟/取消分碟">碟 / 曲序</th>
                        <th>单曲名（含参考 / 内嵌对比）</th>
                        <th>单曲艺人</th>
                        <th>音质 / 状态</th>
                        <th>三源时长与音频配对</th>
                        <th>改动与操作</th>
                      </tr>
                    </thead>
                    <tbody id="songTableBody">
                      <tr><td colspan="8" style="text-align:center;color:#64748b;padding:24px;">正在加载专辑曲目列表...</td></tr>
                    </tbody>
                  </table>
                </div>
                <div class="tracks-split-tip">
                  <span>💡 提示：拖动每行左侧 <strong>⋮⋮</strong> 可调整曲序，将鼠标移至两首曲目之间的横线上可点击「✂ 在此分碟 / 取消分碟」（点击⑥中「一键批量自动填表」时自动同步到网易云）</span>
                </div>
                <div class="song-table-footer-bar">
                  <div class="row" style="gap:6px;">
                    <button type="button" class="btn btn-secondary btn-xs" id="btnAlignOrderFromRef" title="按当前选中的参考资料自动调整单曲顺序与分碟（填入专辑页时生效）">💿 按参考源对齐曲序/分碟</button>
                    <button type="button" class="btn btn-ghost btn-xs hidden" id="btnResetTrackOrder">↩ 还原原曲序/分碟</button>
                    <button type="button" class="btn btn-ghost btn-xs" id="btnRefreshAllTrackTpls" title="根据每首单曲当前的实际改动重新生成其修订说明模板">✨ 按各单曲改动重生成全部单曲说明</button>
                  </div>
                  <div class="row" style="gap:6px;">
                    <button type="button" class="btn btn-secondary btn-xs" id="btnExpandAllSongs">全部展开</button>
                    <button type="button" class="btn btn-secondary btn-xs" id="btnCollapseAllSongs">全部收起</button>
                    <button type="button" class="btn btn-secondary btn-xs" id="btnSelNeedUpgrade">仅勾无音源/非无损</button>
                    <button type="button" class="btn btn-secondary btn-xs" id="btnSelMatchedAudio">全勾已匹配音频</button>
                    <button type="button" class="btn btn-secondary btn-xs" id="btnSelAllSongs">全选</button>
                    <button type="button" class="btn btn-secondary btn-xs" id="btnSelNoneSongs">取消全选</button>
                  </div>
                </div>
              </section>

              <!-- Section 4: Format Normalization (Aligned 1:1 with Upload Helper's ③ 格式规范化!) -->
              <section class="card" id="formatNormCard">
                <div class="card-header" style="margin-bottom:10px;justify-content:flex-start;gap:6px;">
                  <h2>④ 格式规范化</h2>
                  <span id="formatHelpInfoBtn" class="date-info-icon" tabindex="0" aria-label="格式规范化规则说明">i</span>
                </div>
                <div class="format-card-controls">
                  <span class="title-format-label">规范规则：</span>
                  <select id="trackTitleFormatSelect">
                    <option value="title_all">① 所有单词首字母大写+保留部分全大写规则（Discogs规范）</option>
                    <option value="title_rym">② 部分单词首字母大写+保留部分全大写规则（RYM规范）</option>
                    <option value="lower">③ 全部小写</option>
                    <option value="upper">④ 全部大写</option>
                  </select>
                  <div class="format-card-actions">
                    <button type="button" class="btn btn-secondary btn-sm" id="btnFormatAlbumTitle">规范专辑名</button>
                    <button type="button" class="btn btn-secondary btn-sm" id="btnApplyTitleFormat">规范曲目列表</button>
                    <button type="button" class="btn btn-secondary btn-sm hidden" id="btnFormatUnlinkedArtists">规范未关联艺人</button>
                    <button type="button" class="btn btn-primary btn-sm" id="btnFormatAllTitles">✨ 一键全部规范</button>
                  </div>
                </div>
                <div id="formatRestoreRow" class="format-restore-row hidden">
                  <span>撤销修改：</span>
                  <button type="button" class="btn btn-ghost btn-xs hidden" id="btnRestoreOrigAlbumTitle">↩ 恢复原始专辑名</button>
                  <button type="button" class="btn btn-ghost btn-xs hidden" id="btnRestoreOrigTitles">↩ 恢复原始曲目名</button>
                  <button type="button" class="btn btn-ghost btn-xs hidden" id="btnRestoreOrigUnlinkedArtists">↩ 恢复未关联艺人名</button>
                </div>
                <div id="punctDetectBox" class="punct-alert-box hidden"></div>
              </section>

              <!-- Section 5: Cover Pool & 1:1 Normalization (Aligned 1:1 with Upload Helper's ④ 封面挑选) -->
              <section class="card">
                <div class="card-header" style="margin-bottom:10px;">
                  <h2>⑤ 封面挑选 & 1:1 规范化 <span id="lockCoverTag"></span></h2>
                  <label class="row" style="gap:6px;font-size:12.5px;font-weight:600;cursor:pointer;">
                    <input type="checkbox" id="chkReplaceCover" /> 启用封面替换（填入专辑页时替换封面）
                  </label>
                </div>
                <div class="cover-layout">
                  <div class="cover-pool-col">
                    <div class="sub-hint" style="margin-bottom:8px;">封面基准尺寸为 600×600，低于 300×300 不允许使用；点选任意参考封面后将自动启用封面替换，悬浮右上角可查看大图</div>
                    <div id="coverPool" class="cover-grid"></div>
                  </div>
                  <div class="cover-preview-col">
                    <div class="sub-hint" style="margin-bottom:8px;">1:1 上传成品预览（比例非 1:1 时可切换处理策略，可在设置中调整自动拉伸阈值）</div>
                    <div id="processedCoverBox" class="processed-box"><span>如需替换封面，请在左侧点选一张参考封面</span></div>
                    <div id="coverModeBtns" class="mode-btns hidden">
                      <button type="button" data-mode="auto" class="btn btn-sm btn-secondary">✨ 自动推荐</button>
                      <button type="button" data-mode="stretch" class="btn btn-sm btn-secondary">↔️ 拉伸 1:1</button>
                      <button type="button" data-mode="crop" class="btn btn-sm btn-secondary" title="以较短边居中裁剪为 1:1（最短边低于 300px 不可用）">✂️ 强行裁剪</button>
                      <button type="button" data-mode="pad_blur" class="btn btn-sm btn-secondary">🌫 模糊背景</button>
                      <button type="button" data-mode="pad_edge" class="btn btn-sm btn-secondary">🎨 边缘吸色</button>
                      <button type="button" data-mode="pad_black" class="btn btn-sm btn-secondary">⬛ 黑底填充</button>
                      <button type="button" data-mode="pad_white" class="btn btn-sm btn-secondary">⬜ 白底填充</button>
                    </div>
                    <div id="coverMetaInfo" class="cover-meta-info"></div>
                  </div>
                </div>
              </section>

              <!-- Section 6: Global Reference Link, Album Revision Templates & Safe Parallel Batch Console -->
              <section class="card">
                <div class="card-header">
                  <h2>⑥ 修订说明模板与并行自动执行控制台</h2>
                  <button type="button" class="btn btn-secondary btn-xs" id="btnOpenTemplateSettings">📝 编辑修订模板</button>
                </div>

                <div class="field" style="margin-bottom:12px;">
                  <div class="label-row">
                    <label for="edGlobalSourceLinks">默认参考资料链接（选用①中某参考源时自动设为该源单条链接，自动继承到下方专辑及各首单曲）</label>
                    <button type="button" class="btn btn-ghost btn-xs" id="btnPropagateGlobalLinks">同步到全部未自定义单曲</button>
                  </div>
                  <textarea id="edGlobalSourceLinks" rows="2" placeholder="在 ① 中点击「设为来源」后将自动填入对应参考链接"></textarea>
                </div>

                <div class="tpl-box" id="albumRevisionBox" style="margin-bottom:12px;">
                  <div class="row" style="justify-content:space-between;">
                    <strong style="font-size:12.5px;color:#0f172a;">📝 专辑页修订说明（仅用于当前专辑页填表；各单曲展开后独立编辑）</strong>
                    <div class="row" style="gap:6px;">
                      <span class="sub-hint" id="albumTplTargetHint"></span>
                      <button type="button" class="btn btn-ghost btn-xs" id="btnSyncAlbumTplAuto">↺ 按专辑改动自动生成</button>
                    </div>
                  </div>
                  <div class="tpl-toggles" id="albumTplToggles"></div>
                  <div class="tpl-items-bar hidden" id="albumTplItemsBar"></div>
                  <div class="grid-2">
                    <div class="field">
                      <div class="label-row"><label for="edAlbumSource">专辑资料来源</label></div>
                      <textarea id="edAlbumSource" rows="2" placeholder="自动引用默认参考链接；若设置写入资料来源后方，模板将追加在此处"></textarea>
                    </div>
                    <div class="field">
                      <div class="label-row"><label for="edAlbumNotes">专辑补充备注</label></div>
                      <textarea id="edAlbumNotes" rows="2" placeholder="供审核员查看的专辑修改说明"></textarea>
                    </div>
                  </div>
                </div>

                <div class="exec-safe-banner">
                  <strong>🛡️ 并行安全填表（绝不自动提交审核）：</strong>
                  点击下方按钮后，若专辑有改动会先填入当前专辑页（无改动则跳过专辑页），随后自动并行打开所有选中单曲的修改页，填入对应信息与修订说明并触发后台音频上传；填表完成后自动滚动定位到「提交审核」按钮前并解锁操作。浏览器标签页标题会实时显示 <strong>⬆️上传进度 → 🟡待提交 → ✅已提交</strong>，你只需逐页核对后点击提交审核即可。
                </div>

                <div class="row" style="margin-top:14px;justify-content:space-between;">
                  <label class="row" style="font-size:12.5px;gap:6px;cursor:pointer;">
                    <input type="checkbox" id="chkOpenFirstForeground" /> 启动时将首张单曲页切到前台（其余在后台并行填表）
                  </label>
                  <div class="row">
                    <button type="button" class="btn btn-primary" id="btnStartUnifiedBatch" disabled>🚀 一键批量自动填表（暂无改动）</button>
                  </div>
                </div>

                <div class="batch-console hidden" id="batchConsole">
                  <div class="row" style="justify-content:space-between;">
                    <div style="font-size:13px;font-weight:700;" id="batchConsoleTitle">并行任务监控台</div>
                    <div class="row" style="gap:6px;">
                      <button type="button" class="btn btn-danger-soft btn-xs" id="btnBatchStop">⏹ 停止继续打开剩余标签</button>
                    </div>
                  </div>
                  <div class="batch-stat-pills" id="batchStatPills"></div>
                  <div class="batch-log" id="batchConsoleLog"></div>
                </div>
              </section>
            </div>
          </div>
        </div>
      </div>

      <!-- Official 222-Language Picker Modal (Aligned 1:1 with Upload Helper) -->
      <div class="modal hidden" id="langModal">
        <div class="modal-shell" style="max-width:650px;">
          <button type="button" class="modal-close-outer" id="closeLangModal">✕</button>
          <div class="modal-content">
            <div class="modal-header"><h3 id="langModalTitle">选择网易云官方语种 / 方言（222 项）</h3></div>
            <div id="langModalSelectedBar" class="lang-modal-selected"></div>
            <div id="langModalRuleHint" class="lang-rule-hint">支持多选；「纯音乐 / 未知 / 其他」只能单独存在，不可与其他语种同时勾选。</div>
            <input type="search" id="langModalSearch" placeholder="🔍 搜索网易云全部 222 个官方语种或华语方言（如：国语、粤语、冰岛语、阿拉伯语）" />
            <div class="lang-modal-tabs" id="langModalTabs">
              <button type="button" class="btn btn-secondary btn-xs btn-active" data-lang-tab="all">全部 (222)</button>
              <button type="button" class="btn btn-secondary btn-xs" data-lang-tab="common">常用 (15)</button>
              <button type="button" class="btn btn-secondary btn-xs" data-lang-tab="chinese">华语二级方言 (23)</button>
              <button type="button" class="btn btn-secondary btn-xs" data-lang-tab="other">其他小语种 (184)</button>
            </div>
            <div class="lang-modal-grid" id="langModalGrid"></div>
            <div class="row" style="margin-top:14px;justify-content:space-between;">
              <button type="button" class="btn btn-secondary btn-sm" id="btnClearLangModal">清空（不修改）</button>
              <div class="row">
                <button type="button" class="btn btn-secondary btn-sm" id="btnCancelLangModal">取消</button>
                <button type="button" class="btn btn-primary btn-sm" id="btnConfirmLangModal">确定</button>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- Subtitle Preset Modal (Aligned with Upload Helper) -->
      <div class="modal hidden" id="subtitlePresetModal">
        <div class="modal-shell" style="max-width:460px;">
          <button type="button" class="modal-close-outer" id="closeSubtitlePresetModal">✕</button>
          <div class="modal-content">
            <div class="modal-header"><h3 id="subtitlePresetTitle">填入作品名称</h3></div>
            <div class="field">
              <label id="subtitlePresetLabel">请输入名称</label>
              <input type="text" id="subtitlePresetInput" placeholder="例如：穿越火线" />
            </div>
            <div id="subtitlePresetPreview" class="preset-preview-box">预览：-</div>
            <div class="row" style="margin-top:14px;justify-content:flex-end;">
              <button type="button" class="btn btn-secondary btn-sm" id="btnCancelSubtitlePreset">取消</button>
              <button type="button" class="btn btn-primary btn-sm" id="btnConfirmSubtitlePreset">确认填入</button>
            </div>
          </div>
        </div>
      </div>

      <!-- NCM Artist Search Modal -->
      <div class="modal hidden" id="artistModal">
        <div class="modal-shell" style="max-width:640px;">
          <button type="button" class="modal-close-outer" id="closeArtistModal">✕</button>
          <div class="modal-content">
            <div class="modal-header"><h3 id="artistModalTitle">检索并关联网易云艺人</h3></div>
            <div class="row" style="margin-bottom:10px;flex-wrap:nowrap;">
              <input type="text" id="artistSearchInp" placeholder="输入艺人名或纯数字网易云艺人 ID" style="flex:1;" />
              <button type="button" class="btn btn-primary" id="btnRunArtistSearch" style="height:36px;">搜索</button>
            </div>
            <div id="artistSearchResults" class="artist-results"></div>
            <div class="unlinked-footer">
              <span>搜不到目标艺人？也可直接以「未关联艺人链接」添加</span>
              <button type="button" class="btn btn-secondary btn-xs" id="btnAddUnlinkedArtist">＋ 添加未关联艺人名</button>
            </div>
          </div>
        </div>
      </div>

      <!-- Extra Local Audio Smart Detection & Inquiry Modal -->
      <div class="modal hidden" id="extraAudioModal">
        <div class="modal-shell" style="max-width:740px;">
          <button type="button" class="modal-close-outer" id="closeExtraAudioModal">✕</button>
          <div class="modal-content">
            <div class="modal-header">
              <h3 id="extraAudioModalTitle">⚠️ 检测到多出的本地音频文件，请确认处理方式</h3>
            </div>
            <div id="extraAudioModalDesc" class="sub-hint" style="margin-bottom:8px;"></div>
            <div id="extraAudioList" class="extra-audio-list"></div>
            <div class="sub-hint" style="margin-top:10px;">
              提示：单曲换源仅能替换网易云专辑中已存在的曲目；若多出的音频是网易云缺失的 Bonus Track，可选择「忽略此多余文件」或在网易云专辑页单独报错补充。
            </div>
            <div class="row" style="margin-top:14px;justify-content:space-between;">
              <div class="row" style="gap:6px;">
                <button type="button" class="btn btn-secondary btn-sm" id="btnIgnoreAllExtraAudio">🚫 忽略全部多余文件</button>
                <button type="button" class="btn btn-secondary btn-sm" id="btnRematchExtraAudio">⚡ 重新智能自动配对</button>
              </div>
              <div class="row">
                <button type="button" class="btn btn-secondary btn-sm" id="btnKeepAllExtraAudio">保留在候选池中（稍后处理）</button>
                <button type="button" class="btn btn-primary btn-sm" id="btnApplyExtraAudioModal">✅ 应用所选配对 / 忽略设置</button>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- Hard Validation Block Modal (>500MB / Unsupported Audio) -->
      <div class="modal hidden" id="audioBlockModal">
        <div class="modal-shell" style="max-width:620px;">
          <button type="button" class="modal-close-outer" id="closeAudioBlockModal">✕</button>
          <div class="modal-content">
            <div class="modal-header">
              <h3 style="color:#dc2626;">⛔ 无法开始批量换源：存在超 500MB 或不支持的音频</h3>
            </div>
            <div id="audioBlockList" style="display:flex;flex-direction:column;gap:8px;max-height:52vh;overflow-y:auto;"></div>
            <div class="sub-hint" style="margin-top:10px;">
              网易云音乐对单首音频有 500MB 硬性上限（且仅支持 FLAC / WAV / APE / MP3 / M4A）。请先剪切或压缩超限音频后重新导入，或取消超限单曲的音频绑定后再执行批量操作。
            </div>
            <div class="row" style="margin-top:14px;justify-content:flex-end;gap:8px;">
              <button type="button" class="btn btn-secondary btn-sm" id="btnUnbindBlockedAudio">🧹 一键取消超限单曲的换源绑定</button>
              <button type="button" class="btn btn-primary btn-sm" id="btnCloseAudioBlockModal">我知道了（返回处理）</button>
            </div>
          </div>
        </div>
      </div>

      <!-- Duplicate Album Auto-Detection & Repeat-Error Autofill Modal -->
      <div class="modal hidden" id="dupAlbumModal">
        <div class="modal-shell" style="max-width:740px;">
          <button type="button" class="modal-close-outer" id="closeDupAlbumModal">✕</button>
          <div class="modal-content">
            <div class="modal-header">
              <h3>🔁 重复专辑自动检测与报重填表</h3>
              <button type="button" class="btn btn-secondary btn-xs" id="btnDupRescan">🔄 重新全库检测</button>
            </div>
            <div id="dupCurAlbumBox" class="dup-cur-box">正在读取当前专辑...</div>
            <div id="dupModalStatus" class="sub-hint">准备检测网易云站内是否存在其他重复专辑...</div>
            <div id="dupAlbumList" class="dup-list"></div>
            <div class="dup-manual-bar">
              <input type="text" id="dupManualLinkInput" placeholder="（可选）手动添加其他冲突专辑链接或纯数字专辑 ID，如 https://music.163.com/#/album?id=..." />
              <button type="button" class="btn btn-secondary btn-sm" id="btnDupAddManual" style="height:36px;">＋ 添加冲突专辑</button>
            </div>
            <div class="field" style="margin-top:10px;">
              <div class="label-row"><label for="dupModalNotes">报重补充备注（供审核员查看，可留空）</label></div>
              <textarea id="dupModalNotes" rows="2">站内存在重复专辑，请核实合并</textarea>
            </div>
            <div class="row" style="margin-top:14px;justify-content:space-between;">
              <span class="sub-hint">点击后将打开「重复专辑报错」页并自动填入所选冲突链接与备注，停在「提交审核」前供确认</span>
              <button type="button" class="btn btn-primary" id="btnDupLaunchRepeatError" disabled>🚀 前往重复专辑报错并自动填表 (0 张)</button>
            </div>
          </div>
        </div>
      </div>

      <!-- Settings & Memory Bank Modal (Aligned with Upload Helper) -->
      <div class="modal hidden" id="settingsModal">
        <div class="modal-shell">
          <button type="button" class="modal-close-outer" id="closeSettingsModal">✕</button>
          <div class="modal-content">
            <div class="modal-header settings-sticky-head">
              <h3>设置与记忆库</h3>
              <div class="row" style="gap:6px;">
                <button type="button" class="btn btn-primary btn-sm" id="btnSaveSettings">💾 保存设置</button>
                <button type="button" class="btn btn-secondary btn-sm" id="btnExportBackup">📤 导出备份</button>
                <button type="button" class="btn btn-secondary btn-sm" id="btnImportHelperBackup">📥 导入备份 / 同步上传助手</button>
                <input type="file" id="importBackupInput" accept=".json,application/json" class="hidden" />
              </div>
            </div>
            <div id="settingsFeedback" class="cache-feedback hidden"></div>

            <div class="settings-cred-box">
              <div class="row" style="justify-content:space-between;margin-bottom:10px;">
                <strong style="font-size:13.5px;color:#334155;">资料访问凭据配置</strong>
                <div class="row" style="gap:12px;font-size:12px;">
                  <a href="https://www.discogs.com/settings/developers" target="_blank" rel="noopener" style="color:#2563eb;text-decoration:none;">获取 Discogs Token ↗</a>
                  <a href="https://developer.spotify.com/dashboard" target="_blank" rel="noopener" style="color:#2563eb;text-decoration:none;">获取 Spotify 凭据 ↗</a>
                </div>
              </div>
              <div class="grid-2">
                <div class="field field-span-all">
                  <label for="setDiscogsToken">Discogs Personal Access Token</label>
                  <div class="row" style="flex-wrap:nowrap;">
                    <input type="password" id="setDiscogsToken" autocomplete="new-password" spellcheck="false" placeholder="粘贴 Discogs Token（可选）" style="flex:1;" />
                    <button type="button" class="btn btn-secondary btn-xs" id="btnToggleDiscogsToken" style="height:36px;padding:0 10px;">👁</button>
                  </div>
                </div>
                <div class="field">
                  <label for="setSpotifyCid">Spotify Client ID</label>
                  <input type="text" id="setSpotifyCid" autocomplete="off" spellcheck="false" placeholder="可选" />
                </div>
                <div class="field">
                  <label for="setSpotifyCsec">Spotify Client Secret</label>
                  <div class="row" style="flex-wrap:nowrap;">
                    <input type="password" id="setSpotifyCsec" autocomplete="new-password" spellcheck="false" placeholder="可选" style="flex:1;" />
                    <button type="button" class="btn btn-secondary btn-xs" id="btnToggleSpotifySecret" style="height:36px;padding:0 10px;">👁</button>
                  </div>
                </div>
              </div>
            </div>

            <div class="grid-2">
              <div class="field">
                <label for="setDefaultTitleFormat">默认格式规范化规则</label>
                <select id="setDefaultTitleFormat">
                  <option value="title_all">① 所有单词首字母大写+保留部分全大写规则（Discogs规范）</option>
                  <option value="title_rym">② 部分单词首字母大写+保留部分全大写规则（RYM规范）</option>
                  <option value="lower">③ 全部小写</option>
                  <option value="upper">④ 全部大写</option>
                </select>
              </div>
              <div class="field">
                <label for="setCoverThreshold">自动推荐封面拉伸比例阈值（默认 1.2）</label>
                <input type="number" id="setCoverThreshold" step="0.01" min="1.0" max="2.0" />
              </div>
              <div class="field field-span-all">
                <label>默认音频导入文件夹（与专辑上传助手共享）</label>
                <div class="row">
                  <select id="setDefaultAudioStartIn" style="flex:1;min-width:190px;">
                    <option value="">不指定（使用浏览器默认位置）</option>
                    <option value="music">系统「音乐」文件夹</option>
                    <option value="downloads">系统「下载」文件夹</option>
                    <option value="desktop">系统「桌面」</option>
                    <option value="documents">系统「文档」文件夹</option>
                  </select>
                  <button type="button" class="btn btn-secondary btn-sm" id="btnSetDefaultDir">📂 绑定自定义文件夹</button>
                  <button type="button" class="btn btn-ghost btn-sm hidden" id="btnClearDefaultDir">清除绑定</button>
                </div>
                <div id="setDefaultDirStatus" class="sub-hint" style="margin-top:5px;"></div>
              </div>
            </div>

            <div class="divider"></div>
            <div class="settings-cred-box" id="settingsTplBox">
              <div class="row" style="justify-content:space-between;margin-bottom:8px;">
                <strong style="font-size:13.5px;color:#334155;">📝 修订模板配置（支持多模板拼贴）</strong>
                <button type="button" class="btn btn-ghost btn-xs" id="btnResetTemplates">↺ 恢复默认模板</button>
              </div>
              <div class="grid-2">
                <div class="field field-span-all">
                  <label for="setTplTarget">模板内容写入位置</label>
                  <select id="setTplTarget">
                    <option value="notes">写入「补充备注」</option>
                    <option value="source_after_link">换行追加在「资料来源」链接后面</option>
                  </select>
                </div>
                <div class="field">
                  <label for="setTplReplaceAudio">换源模板（单曲）</label>
                  <input type="text" id="setTplReplaceAudio" placeholder="例如：更换为无损音质" />
                </div>
                <div class="field">
                  <label for="setTplLinkArtist">艺人关联模板（专辑/单曲）</label>
                  <input type="text" id="setTplLinkArtist" placeholder="例如：正确关联艺人" />
                </div>
                <div class="field">
                  <label for="setTplReplaceCover">封面模板（专辑）</label>
                  <input type="text" id="setTplReplaceCover" placeholder="例如：更换为高清封面" />
                </div>
                <div class="field">
                  <label for="setTplFixTrackOrder">曲序模板（专辑）</label>
                  <input type="text" id="setTplFixTrackOrder" placeholder="例如：更正为正确曲序" />
                </div>
                <div class="field field-span-all">
                  <label for="setTplCorrectInfo">更正信息模板（使用 {items} 自动拼贴多个更正条目，用「、」连接）</label>
                  <input type="text" id="setTplCorrectInfo" placeholder="例如：更正为正确{items}" />
                </div>
              </div>
              <div class="tpl-preview-box" id="setTplPreview"></div>
            </div>

            <div class="divider"></div>
            <div class="row" style="justify-content:space-between;margin-bottom:6px;">
              <strong style="font-size:13.5px;color:#334155;">资料源优先级排序（可上下调整，越靠前越优先）</strong>
              <button type="button" class="btn btn-ghost btn-xs" id="btnResetPriority">↺ 恢复默认</button>
            </div>
            <div id="sourcePriorityList" class="priority-list"></div>

            <div class="divider"></div>
            <div class="row" style="justify-content:space-between;margin-bottom:4px;">
              <div class="row" style="gap:6px;">
                <strong style="font-size:13.5px;color:#334155;">格式规范化 · 自定义全大写词表</strong>
                <span class="pill" id="customUpperWordsCount">0 个词</span>
              </div>
              <div class="row" style="gap:6px;">
                <button type="button" class="btn btn-ghost btn-xs hidden" id="btnResetBuiltinUpper">↺ 恢复默认内置词</button>
                <button type="button" class="btn btn-ghost btn-xs" id="btnToggleBuiltinUpper">查看内置默认词表 ▾</button>
              </div>
            </div>
            <div class="sub-hint" style="margin-bottom:6px;">逗号 / 空格 / 换行分隔，在使用 Discogs / RYM 规范化时强制保持全大写，可与上传助手备份互通</div>
            <textarea id="setCustomUpper" rows="2" placeholder="例如：ABBA YMO DEVO"></textarea>
            <div id="builtinUpperBox" class="builtin-upper-box hidden"></div>

            <div class="divider"></div>
            <div class="row" style="justify-content:space-between;margin-bottom:6px;">
              <strong style="font-size:13.5px;color:#334155;">已记忆的艺人映射 <span class="pill" id="artistCacheCount">0 条</span></strong>
            </div>
            <input type="search" id="artistCacheSearch" placeholder="🔍 搜索已记忆的艺人别名、网易云艺人名或 ID" style="margin-bottom:8px;" />
            <div id="artistCacheList" class="cache-list"></div>
          </div>
        </div>
      </div>
    `;
    shadow.appendChild(root);

    const $ = (id) => shadow.getElementById(id);
    const shield = createInputShield(uiDoc, uiWin, () => $("autofillShield"));

    const state = {
      settings: loadSettings(),
      artistCache: loadArtistCache(),
      defaultAudioDirHandle: null,
      origAlbum: null,
      albumLoadPromise: null,
      lockedMap: {},
      albumDraft: {
        replaceCover: false,
        coverFile: null,
        name: "",
        subTitle: "",
        type: "专辑",
        transName: "",
        company: "",
        publishTime: "",
        description: "",
        artists: [],
        genres: [],
      },
      origAlbumTitleForFmt: null,
      formatSourceAlbumTitle: null,
      fmtDone: { album: false, tracks: false, unlinked: false, all: false },
      origSongs: [],
      songs: [],
      songDrafts: new Map(),
      draggingSongIdx: -1,
      localFiles: [],
      localFileMap: new Map(),
      ignoredExtraFileIds: new Set(),
      localCueDetected: false,
      appliedSwapRecords: [],
      coverPool: [],
      selectedCoverId: "",
      coverMode: "auto",
      candidates: [],
      selectedRefIdx: -1,
      expandedCandTracks: new Set(),
      ncmBaselineTracksExpanded: false,
      globalSourceLinks: "",
      albumRev: {
        autoSync: true,
        tpl: { replaceAudio: false, replaceCover: false, fixTrackOrder: false, linkArtist: false, correctInfo: false, correctItems: [] },
        customSource: false,
        customNotes: "",
        sourceText: "",
        notesText: "",
      },
      dupScanResult: null,
      dupScanning: false,
      dupManualLinks: [],
      dupBannerDismissed: false,
      artistPickerTarget: null,
      langPickerTarget: null,
      langPickerDraft: [],
      langPickerTab: "all",
      langPickerWarnMsg: "",
      subtitlePresetKind: null,
      settingsPriorityDraft: [],
      settingsDisabledBuiltinDraft: [],
      batchOpeningTimers: [],
      activeJobId: "",
    };
    $("trackTitleFormatSelect").value = state.settings.defaultTitleFormat || "title_all";

    loadDefaultAudioDirHandle()
      .then((h) => {
        if (h) {
          state.defaultAudioDirHandle = h;
          if (h.name && state.settings.defaultAudioDirName !== h.name) {
            state.settings = saveSettings({ defaultAudioDirName: h.name });
          }
        }
      })
      .catch(() => {});

    // --- Floating Tip & Hover Cover Preview ---
    function hideFloatingTip() {
      const tip = $("wbFloatingTip");
      if (tip) tip.classList.add("hidden");
    }
    function showFloatingTipFor(anchorEl, htmlContent) {
      const tip = $("wbFloatingTip");
      if (!tip || !anchorEl || !htmlContent) return;
      tip.innerHTML = htmlContent;
      tip.classList.remove("hidden");
      const rect = anchorEl.getBoundingClientRect();
      const tipRect = tip.getBoundingClientRect();
      const vw = uiWin.innerWidth || window.innerWidth || 1280;
      const vh = uiWin.innerHeight || window.innerHeight || 800;
      let left = Math.max(10, Math.min(rect.left, vw - tipRect.width - 10));
      let top = rect.bottom + 8;
      if (top + tipRect.height > vh - 10) top = Math.max(10, rect.top - tipRect.height - 8);
      tip.style.left = `${Math.round(left)}px`;
      tip.style.top = `${Math.round(top)}px`;
    }
    function hideCoverFloatPreview() {
      const box = $("wbCoverFloatPreview");
      if (box) {
        box.classList.add("hidden");
        box.innerHTML = "";
      }
    }
    function showCoverFloatPreview(src, label) {
      const box = $("wbCoverFloatPreview");
      if (!box || !src) return;
      box.innerHTML = `<img src="${escapeHtml(src)}" referrerpolicy="no-referrer" alt="" /><div class="cover-float-cap">${escapeHtml(label || "专辑封面")}</div>`;
      box.classList.remove("hidden");
    }

    function logBatch(line) {
      const box = $("batchConsole");
      const logEl = $("batchConsoleLog");
      if (box) box.classList.remove("hidden");
      if (logEl) {
        const ts = new Date().toTimeString().slice(0, 8);
        logEl.textContent += `[${ts}] ${line}\n`;
        logEl.scrollTop = logEl.scrollHeight;
      }
    }

    function getShortAlbumLabel() {
      const n = (state.origAlbum && state.origAlbum.name) || "";
      if (n) return truncateTabText(n, 20);
      const box = getFieldContainerByIdOrLabel("f-albumName", "专辑名");
      const inp = box && box.querySelector("input");
      const domName = inp ? String(inp.value || "").trim() : "";
      return truncateTabText(domName || `专辑#${albumId}`, 20);
    }

    function setAlbumTabState(prefix, detail = "") {
      const alb = getShortAlbumLabel();
      albumTabTitle.set(detail ? `${prefix} ${detail} · ${alb}` : `${prefix} · ${alb}`);
    }

    // Immediately identify this album workbench tab even before the user opens the modal
    waitForCondition(() => {
      const box = getFieldContainerByIdOrLabel("f-albumName", "专辑名");
      const inp = box && box.querySelector("input");
      return inp && String(inp.value || "").trim().length > 0;
    }, 6000, 220).then(() => {
      if (!albumTabTitle.get()) setAlbumTabState("📋换源");
    });

    function updateFabBadge(text = "") {
      const b = $("swFabBadge");
      if (!b) return;
      if (text) {
        b.textContent = text;
        b.classList.remove("hidden");
      } else {
        b.classList.add("hidden");
      }
    }

    function applyUpdateUi(info, manual = false) {
      const btn = $("swVerBtn");
      const banner = $("wbUpdateBanner");
      const bannerTxt = $("wbUpdateBannerText");
      if (!btn || !info) return;
      const hasNewer = !!(
        info.hasUpdate &&
        info.remoteVersion &&
        compareSemver(info.remoteVersion, SCRIPT_VERSION) > 0
      );
      if (hasNewer) {
        btn.textContent = `版本号：${SCRIPT_VERSION} · 有新版`;
        btn.classList.add("has-update");
        btn.title = `发现新版本 v${info.remoteVersion}，点击更新`;
        if (!$("swFabBadge").textContent) updateFabBadge("有新版");
        if (banner && bannerTxt) {
          bannerTxt.textContent = `🎉 发现新版本 v${info.remoteVersion}（当前 v${SCRIPT_VERSION}），更新后需刷新页面生效`;
          banner.classList.remove("hidden");
        }
      } else {
        btn.textContent = manual ? `版本号：${SCRIPT_VERSION} · 已最新` : `版本号：${SCRIPT_VERSION}`;
        btn.classList.remove("has-update");
        btn.title = "点击检查脚本更新";
        if (banner) banner.classList.add("hidden");
        if ($("swFabBadge") && $("swFabBadge").textContent === "有新版") updateFabBadge("");
        if (manual) {
          setTimeout(() => {
            if (!latestUpdateInfo || !latestUpdateInfo.hasUpdate) btn.textContent = `版本号：${SCRIPT_VERSION}`;
          }, 2200);
        }
      }
    }

    setTimeout(() => {
      checkScriptUpdate(false).then((info) => {
        if (info && info.hasUpdate) applyUpdateUi(info, false);
      });
    }, 2000);

    // =========================================================================
    // 6A. Read Live /wiki/album DOM + /api/v1/album/{albumId}
    // =========================================================================
    function readLiveAlbumDomSnapshot() {
      const getVal = (fId, lbl) => {
        const item = getFieldContainerByIdOrLabel(fId, lbl);
        const inp = item && item.querySelector("input:not([type='hidden']):not([type='file']), textarea");
        return inp ? String(inp.value || "").trim() : "";
      };
      const getSelectTexts = (fId, lbl) => {
        const item = getFieldContainerByIdOrLabel(fId, lbl);
        const sel = item && item.querySelector(".ant-select");
        if (!sel) return [];
        const tags = getAntSelectTagItems(sel).map((t) => t.text).filter(Boolean);
        if (tags.length) return tags;
        const single = sel.querySelector(".ant-select-selection-item");
        return single ? [String(single.innerText || "").trim()].filter(Boolean) : [];
      };

      const songsBox = getWikiSongsContainer();
      const hasSortIcon = !!(songsBox && songsBox.querySelector("tbody .anticon"));
      const hasAddDiscBtn = !!(songsBox && findWikiSongControlButton(songsBox, /添加光盘/));
      const lockedMap = {
        img: isFieldContainerLocked(getFieldContainerByIdOrLabel("f-img", "专辑图片"), "img"),
        albumName: isFieldContainerLocked(getFieldContainerByIdOrLabel("f-albumName", "专辑名"), "input"),
        albumSubTitle: isFieldContainerLocked(getFieldContainerByIdOrLabel("f-albumSubTitle", "副标题"), "select"),
        type: isFieldContainerLocked(getFieldContainerByIdOrLabel("f-type", "类型"), "select"),
        transName: isFieldContainerLocked(getFieldContainerByIdOrLabel("f-transName", "翻译名"), "input"),
        artistIds: isFieldContainerLocked(getFieldContainerByIdOrLabel("f-artistIds", "专辑艺人"), "select"),
        company: isFieldContainerLocked(getFieldContainerByIdOrLabel("f-company", "发行公司"), "input"),
        publishTime: isFieldContainerLocked(getFieldContainerByIdOrLabel("f-publishTime", "发行时间"), "date"),
        songTags: isFieldContainerLocked(getFieldContainerByIdOrLabel("f-genre", "曲风"), "select"),
        production: isFieldContainerLocked(getFieldContainerByIdOrLabel("f-production", "专辑介绍"), "input"),
        sort: !!(songsBox && !hasSortIcon),
        addDisc: !!(songsBox && !hasAddDiscBtn),
        adjustDisc: false,
      };

      return {
        lockedMap,
        name: getVal("f-albumName", "专辑名"),
        subTitle: getSelectTexts("f-albumSubTitle", "副标题").join("; "),
        type: getSelectTexts("f-type", "类型")[0] || "",
        transName: getVal("f-transName", "翻译名"),
        company: getVal("f-company", "发行公司"),
        publishTime: getVal("f-publishTime", "发行时间"),
        genres: getSelectTexts("f-genre", "曲风"),
        description: getVal("f-production", "专辑介绍"),
      };
    }

    async function loadCurrentAlbumData() {
      const task = (async () => {
        $("swAlbumChip").textContent = `正在读取专辑 #${albumId}...`;
        await waitForCondition(() => {
          const box = getFieldContainerByIdOrLabel("f-albumName", "专辑名");
          const inp = box && box.querySelector("input");
          return inp && String(inp.value || "").trim().length > 0;
        }, 6000, 180);

        let apiAlbum = null;
        try {
          const resp = await fetch(`/api/v1/album/${encodeURIComponent(albumId)}`, { credentials: "same-origin" });
          const data = await resp.json();
          if (data && data.code === 200) apiAlbum = Eng.normalizeNcmAlbumResponse(data);
        } catch (_) {}

        const domSnap = readLiveAlbumDomSnapshot();
        state.lockedMap = domSnap.lockedMap;

        const normSongs = Eng.normalizeContiguousDiscs((apiAlbum && apiAlbum.songs) || []);
        const merged = {
          albumId,
          name: domSnap.name || (apiAlbum && apiAlbum.name) || "",
          subTitle: domSnap.subTitle || (apiAlbum && apiAlbum.subTitle) || "",
          type: domSnap.type || (apiAlbum && apiAlbum.type) || "专辑",
          transName: domSnap.transName || (apiAlbum && apiAlbum.transName) || "",
          company: domSnap.company || (apiAlbum && apiAlbum.company) || "",
          publishTime: domSnap.publishTime || (apiAlbum && apiAlbum.publishTime) || "",
          genres: (domSnap.genres || []).filter((g) => Eng.NCM_GENRES.includes(g)).slice(0, Eng.MAX_NCM_GENRES),
          description: domSnap.description || (apiAlbum && apiAlbum.description) || "",
          picUrl: (apiAlbum && apiAlbum.picUrl) || "",
          artists: (apiAlbum && apiAlbum.artists) || [],
          songs: normSongs,
        };

        state.origAlbum = merged;
        state.origSongs = normSongs.map((s) => ({ ...s }));
        state.songs = normSongs.map((s) => ({ ...s }));
        state.origAlbumTitleForFmt = null;
        state.formatSourceAlbumTitle = null;
        state.fmtDone = { album: false, tracks: false, unlinked: false, all: false };

        state.albumDraft = {
          replaceCover: false,
          coverFile: null,
          name: merged.name,
          subTitle: merged.subTitle,
          type: merged.type,
          transName: merged.transName,
          company: merged.company,
          publishTime: merged.publishTime,
          description: merged.description,
          artists: merged.artists.map((a) => ({ ...a })),
          genres: merged.genres.slice(),
        };

        state.songDrafts.clear();
        const defaultErr = state.settings.defaultAudioErrorType || 2;
        for (const s of state.songs) {
          state.songDrafts.set(String(s.songId), {
            checked: false,
            replaceAudio: false,
            localFileId: "",
            matchInfo: null,
            audioErrorType: s.status && !s.status.playable ? 1 : defaultErr,
            name: s.name,
            _orig_title: null,
            _format_source_title: null,
            subTitle: s.subTitle || "",
            transName: s.transName || "",
            publishTime: "",
            languages: [],
            originalCover: 0,
            artists: s.artists.map((a) => ({ ...a })),
            lyricArtists: [],
            composeArtists: [],
            arrangeArtists: [],
            expanded: false,
            expandedMore: false,
            revAutoSync: true,
            tpl: { replaceAudio: false, replaceCover: false, fixTrackOrder: false, linkArtist: false, correctInfo: false, correctItems: [] },
            customSourceOverride: false,
            customNotesOverride: false,
            sourceText: state.globalSourceLinks || "",
            notesText: "",
            batchStatus: "",
            batchMsg: "",
            uploadPct: null,
          });
        }

        state.albumRev = {
          autoSync: true,
          tpl: { replaceAudio: false, replaceCover: false, fixTrackOrder: false, linkArtist: false, correctInfo: false, correctItems: [] },
          customSource: false,
          customNotes: "",
          sourceText: state.globalSourceLinks || "",
          notesText: "",
        };
        state.ignoredExtraFileIds = new Set();
        state.appliedSwapRecords = [];
        state.localCueDetected = false;

        state.coverPool = [];
        state.selectedCoverId = "";
        $("processedCoverBox").innerHTML = `<span>如需替换封面，请在左侧点选一张参考封面</span>`;
        $("coverModeBtns").classList.add("hidden");
        $("coverMetaInfo").textContent = "";
        if (merged.picUrl) {
          addCoverToPool({ id: "orig_ncm", label: "网易云当前封面", url: merged.picUrl, isOrig: true });
        }

        $("swAlbumChip").textContent = `${merged.name || "未知专辑"} · ${merged.artists.map((a) => a.name).join(" / ") || "未知艺人"} (${state.songs.length} 首)`;
        $("refSearchAlbum").value = merged.name;
        $("refSearchArtist").value = merged.artists[0] ? merged.artists[0].name : "";

        // If user already imported local audio before load/reload completed, auto-match them immediately!
        if (state.localFiles.length > 0 && state.songs.length > 0) {
          autoMatchLocalFilesToSongs({ openModalIfExtra: false });
        }

        renderAll();
        const curJob = loadActiveJob();
        const isActiveHere = curJob && String(curJob.albumId) === String(albumId) && curJob.status === "running";
        if (!isActiveHere) setAlbumTabState("📋换源");

        // Trigger background duplicate album check (non-blocking)
        runDuplicateAlbumScan({ openModal: false, force: false }).catch(() => {});
      })();
      state.albumLoadPromise = task;
      try {
        await task;
      } finally {
        if (state.albumLoadPromise === task) state.albumLoadPromise = null;
      }
    }

    // =========================================================================
    // 6B. Cover Pool & 1:1 Processor (Aligned 1:1 with Upload Helper)
    // =========================================================================
    function addCoverToPool(item) {
      if (!item || (!item.url && !item.file)) return;
      if (item.url && state.coverPool.some((c) => c.url === item.url)) return;
      const cov = {
        id: item.id || `cov_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        label: item.label || "参考封面",
        url: item.url || "",
        file: item.file || null,
        blob: item.blob || item.file || null,
        previewUrl: item.previewUrl || (item.file ? URL.createObjectURL(item.file) : item.url || ""),
        width: Number(item.width || 0),
        height: Number(item.height || 0),
        isOrig: !!item.isOrig,
      };
      state.coverPool.push(cov);
      const probeImg = new Image();
      probeImg.referrerPolicy = "no-referrer";
      probeImg.onload = () => {
        cov.width = probeImg.naturalWidth || cov.width;
        cov.height = probeImg.naturalHeight || cov.height;
        renderCoverPool();
      };
      probeImg.src = cov.previewUrl;
      renderCoverPool();
    }

    async function selectCoverItem(covId, mode = state.coverMode) {
      const cov = state.coverPool.find((c) => c.id === covId);
      if (!cov) return;
      if (cov.width && cov.height && !evaluateCoverResolution(cov.width, cov.height).allowed) return;
      state.selectedCoverId = cov.id;
      state.coverMode = mode;
      refreshCandidatePickStates();

      if (cov.isOrig) {
        state.albumDraft.replaceCover = false;
        state.albumDraft.coverFile = null;
        $("chkReplaceCover").checked = false;
        $("processedCoverBox").innerHTML = `<img src="${escapeHtml(cov.previewUrl)}" referrerpolicy="no-referrer" alt="" />`;
        $("coverModeBtns").classList.add("hidden");
        $("coverMetaInfo").textContent = "已选回网易云当前封面（不会触发封面替换）。";
        renderCoverPool();
        updateAlbumDiffBadges();
        return;
      }

      renderCoverPool();
      $("processedCoverBox").innerHTML = `<span>正在生成 1:1 成品预览...</span>`;
      try {
        let blob = cov.blob;
        if (!blob && cov.url) {
          const r = await gmRequest(cov.url, { responseType: "blob", anonymous: true, timeout: 18000 });
          if (r.status === 200 && r.response) {
            blob = r.response;
            cov.blob = blob;
          }
        }
        if (!blob) throw new Error("封面图片下载失败");
        const processed = await processCoverToSquare(blob, mode, state.settings.coverStretchThreshold || 1.2);
        cov.width = processed.origWidth;
        cov.height = processed.origHeight;
        state.albumDraft.coverFile = processed.file;
        state.albumDraft.replaceCover = !state.lockedMap.img;
        $("chkReplaceCover").checked = state.albumDraft.replaceCover;
        $("processedCoverBox").innerHTML = `<img src="${processed.previewUrl}" alt="1:1 成品" />`;
        $("coverModeBtns").classList.remove("hidden");

        const minOrigSide = Math.min(processed.origWidth, processed.origHeight);
        const canCrop = minOrigSide >= 300;
        $("coverModeBtns").querySelectorAll("button").forEach((b) => {
          b.classList.toggle("btn-active", b.dataset.mode === mode);
          if (b.dataset.mode === "crop") {
            b.disabled = !canCrop;
            b.title = canCrop
              ? "以较短边居中裁剪为 1:1（例：1600×1300 → 1300×1300）"
              : `原图最短边（${minOrigSide}px）低于 300px，无法使用强行裁剪`;
          }
        });

        const modeLabel =
          {
            stretch: "拉伸 1:1",
            crop: "强行裁剪",
            pad_blur: "模糊背景",
            pad_edge: "边缘吸色",
            pad_black: "黑底填充",
            pad_white: "白底填充",
          }[processed.appliedMode] || processed.appliedMode;
        const origRatio = Math.max(processed.origWidth, processed.origHeight) / Math.max(1, minOrigSide);
        const ratioTxt = processed.origWidth !== processed.origHeight ? `（长宽比 ${origRatio.toFixed(2)}）` : "";
        $("coverMetaInfo").innerHTML = `原图：${processed.origWidth}×${processed.origHeight}${ratioTxt} → 输出：<strong>${processed.width}×${processed.height}</strong>（${modeLabel}）`;
      } catch (e) {
        $("processedCoverBox").innerHTML = `<span class="cover-warn-red">处理失败：${escapeHtml(e.message)}</span>`;
      }
      renderCoverPool();
      updateAlbumDiffBadges();
    }

    function renderCoverPool() {
      const box = $("coverPool");
      if (!box) return;
      if (!state.coverPool.length) {
        box.innerHTML = `<div class="sub-hint" style="grid-column:1/-1;padding:16px 0;">暂无封面候选，搜索参考资料或导入本地音频文件夹后将自动收集</div>`;
        return;
      }
      let maxAllowedArea = 0;
      state.coverPool.forEach((c) => {
        if (!c.width || !c.height) return;
        if (!evaluateCoverResolution(c.width, c.height).allowed) return;
        const area = c.width * c.height;
        if (area > maxAllowedArea) maxAllowedArea = area;
      });
      const canBest = state.coverPool.length >= 2 && maxAllowedArea > 0;

      box.innerHTML = state.coverPool
        .map((c) => {
          const ev = evaluateCoverResolution(c.width, c.height);
          const disallowed = !ev.allowed;
          const isBest = canBest && !disallowed && c.width > 0 && c.height > 0 && c.width * c.height === maxAllowedArea;
          const isSel = !disallowed && c.id === state.selectedCoverId;
          const dimTxt = c.width && c.height ? `${c.width}×${c.height}` : "加载尺寸中...";
          const warnHtml = ev.message
            ? `<div class="${ev.level === "blocked" ? "cover-warn-red" : "cover-warn-amber"}">${escapeHtml(ev.message)}</div>`
            : "";
          return `<div class="cover-item${isSel ? " active" : ""}${isBest ? " is-highest-res" : ""}${disallowed ? " disallowed" : ""}" data-cov-id="${escapeHtml(c.id)}">
            <div class="cover-thumb-wrap">
              ${isBest ? `<span class="cover-best-res-badge">★ 最高分辨率</span>` : ""}
              <img src="${escapeHtml(c.previewUrl)}" referrerpolicy="no-referrer" alt="" />
              <span class="cover-hover-pill" data-zoom-src="${escapeHtml(c.previewUrl)}" data-zoom-cap="${escapeHtml(c.label + (c.width ? ` · ${c.width}×${c.height}` : ""))}">查看大图</span>
            </div>
            <div class="cover-info">
              <div class="cover-source">${escapeHtml(c.label)}</div>
              <div class="cover-dims">${escapeHtml(dimTxt)}</div>
              ${warnHtml}
            </div>
          </div>`;
        })
        .join("");

      box.querySelectorAll(".cover-item").forEach((el) => {
        el.addEventListener("click", () => {
          hideCoverFloatPreview();
          selectCoverItem(el.dataset.covId, state.coverMode);
        });
      });
      box.querySelectorAll(".cover-hover-pill").forEach((pill) => {
        pill.addEventListener("mouseenter", () => showCoverFloatPreview(pill.dataset.zoomSrc, pill.dataset.zoomCap));
        pill.addEventListener("mouseleave", hideCoverFloatPreview);
        pill.addEventListener("click", (e) => e.stopPropagation());
      });
    }

    // =========================================================================
    // 6C. Album Form, Official 26-Genre Dropdown & Description Quote Menu
    // =========================================================================
    function renderAlbumGenrePicker() {
      const disp = $("albumGenreDisplay");
      const dd = $("albumGenreDropdown");
      const lbl = $("albumGenreLabel");
      const lk = !!state.lockedMap.songTags;
      const list = (state.albumDraft.genres || []).slice(0, Eng.MAX_NCM_GENRES);
      state.albumDraft.genres = list;
      const count = list.length;
      const isFull = count >= Eng.MAX_NCM_GENRES;
      if (lbl) lbl.textContent = `曲风（最多选 ${Eng.MAX_NCM_GENRES} 个 · 已选 ${count}/${Eng.MAX_NCM_GENRES}）`;

      disp.classList.toggle("disabled", lk);
      if (!count) {
        disp.innerHTML = `<span class="picker-placeholder">${lk ? "当前页已锁定" : `点击选择曲风（最多选 ${Eng.MAX_NCM_GENRES} 个）...`}</span><span class="picker-caret">▾</span>`;
      } else {
        disp.innerHTML =
          `<span class="picker-tags">` +
          list
            .map((g) => `<span class="genre-tag">${escapeHtml(g)}${lk ? "" : `<button type="button" data-rm-genre="${escapeHtml(g)}">✕</button>`}</span>`)
            .join("") +
          `</span><span class="picker-caret">▾</span>`;
        disp.querySelectorAll("button[data-rm-genre]").forEach((btn) => {
          btn.addEventListener("click", (e) => {
            e.stopPropagation();
            state.albumDraft.genres = state.albumDraft.genres.filter((x) => x !== btn.dataset.rmGenre);
            renderAlbumGenrePicker();
            updateAlbumDiffBadges();
          });
        });
      }

      const barHtml = `<div class="genre-limit-bar${isFull ? " full" : ""}"><span>${
        isFull
          ? `已达网易云上限 ${count}/${Eng.MAX_NCM_GENRES}，请先取消已选项`
          : `已选 ${count}/${Eng.MAX_NCM_GENRES}（还可再选 ${Eng.MAX_NCM_GENRES - count} 个）`
      }</span></div>`;
      dd.innerHTML =
        barHtml +
        Eng.NCM_GENRES.map((g) => {
          const sel = list.includes(g);
          const dis = lk || (!sel && isFull);
          return `<button type="button" class="genre-opt${sel ? " selected" : ""}" data-g="${escapeHtml(g)}" ${
            dis ? `disabled title="网易云最多只支持 ${Eng.MAX_NCM_GENRES} 个曲风，请先取消已选项"` : ""
          }>${escapeHtml(g)}</button>`;
        }).join("");
      dd.querySelectorAll("button[data-g]").forEach((btn) => {
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          if (lk) return;
          const res = Eng.toggleGenreSelection(state.albumDraft.genres, btn.dataset.g, Eng.MAX_NCM_GENRES);
          if (res.blocked) return;
          state.albumDraft.genres = res.list;
          renderAlbumGenrePicker();
          updateAlbumDiffBadges();
        });
      });
    }

    function renderAlbumDescQuoteMenu() {
      const wrap = $("albumDescWrap");
      const menu = $("albumDescMenu");
      if (!wrap || !menu) return;
      const items = state.candidates.filter((c) => c && c.description && String(c.description).trim());
      if (!items.length) {
        wrap.classList.add("hidden");
        menu.innerHTML = "";
        return;
      }
      wrap.classList.remove("hidden");
      menu.innerHTML = items
        .map(
          (c, idx) => `<button type="button" class="pop-menu-opt" data-quote-idx="${idx}">
            <div style="font-weight:700;margin-bottom:2px;">[${escapeHtml(c.platform)}] ${escapeHtml(c.title)}</div>
            <div style="font-size:11px;color:#64748b;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;">${escapeHtml(c.description.slice(0, 200))}</div>
          </button>`
        )
        .join("");
      menu.querySelectorAll("button[data-quote-idx]").forEach((b) => {
        b.addEventListener("click", () => {
          const c = items[Number(b.dataset.quoteIdx)];
          if (c && !state.lockedMap.production) {
            state.albumDraft.description = c.description;
            $("edAlbumDesc").value = c.description;
            updateAlbumDiffBadges();
          }
          menu.classList.add("hidden");
        });
      });
    }

    function validateAlbumDateUi() {
      const inp = $("edAlbumDate");
      const errEl = $("edAlbumDateErr");
      if (!inp || !errEl) return true;
      const raw = String(inp.value || "").trim();
      if (!raw) {
        inp.classList.remove("input-invalid");
        errEl.classList.add("hidden");
        return true;
      }
      const res = Eng.validateReleaseDateStrict(raw);
      inp.classList.toggle("input-invalid", !res.valid);
      errEl.classList.toggle("hidden", res.valid);
      if (!res.valid) errEl.textContent = res.error;
      return res.valid;
    }

    function renderAlbumForm() {
      const d = state.albumDraft;
      const o = state.origAlbum || {};
      const lk = state.lockedMap || {};

      $("edAlbumName").value = d.name;
      $("edAlbumName").disabled = !!lk.albumName;
      $("origAlbumName").textContent = o.name && d.name !== o.name ? `原值：${o.name}` : "";

      $("edAlbumSub").value = d.subTitle;
      $("edAlbumSub").disabled = !!lk.albumSubTitle;
      $("btnSubtitlePresetMenu").disabled = !!lk.albumSubTitle;

      $("edAlbumType").value = Eng.ALBUM_TYPE_OPTIONS.includes(d.type) ? d.type : "专辑";
      $("edAlbumType").disabled = !!lk.type;

      $("edAlbumTrans").value = d.transName;
      $("edAlbumTrans").disabled = !!lk.transName;

      $("edAlbumCompany").value = d.company;
      $("edAlbumCompany").disabled = !!lk.company;
      $("btnSetNoLabel").disabled = !!lk.company;

      $("edAlbumDate").value = d.publishTime;
      $("edAlbumDate").disabled = !!lk.publishTime;
      validateAlbumDateUi();

      $("edAlbumDesc").value = d.description;
      $("edAlbumDesc").disabled = !!lk.production;

      $("chkReplaceCover").checked = !!d.replaceCover;
      $("chkReplaceCover").disabled = !!lk.img;
      $("lockCoverTag").innerHTML = lk.img ? `<span class="lock-tag">🔒 当前页已锁定</span>` : "";

      const artBox = $("edAlbumArtistsList");
      artBox.classList.toggle("disabled", !!lk.artistIds);
      if (!d.artists || !d.artists.length) {
        artBox.innerHTML = `<span class="picker-placeholder">暂无专辑艺人</span>`;
      } else {
        artBox.innerHTML = d.artists
          .map((a, idx) => {
            const linked = !!a.ncm_id && !a.unlinked;
            const label = a.ncm_name && a.ncm_name !== a.name ? `${a.name} → ${a.ncm_name}` : a.ncm_name || a.name;
            return `<span class="artist-chip${linked ? "" : " unlinked"}">
              <span>${escapeHtml(label)}${linked ? ` (${escapeHtml(a.ncm_id)})` : " (未关联)"}</span>
              ${lk.artistIds ? "" : `<button type="button" data-edit-alb-art="${idx}" title="重新检索关联">🔍</button><button type="button" data-rm-alb-art="${idx}" title="移除">✕</button>`}
            </span>`;
          })
          .join("");
        artBox.querySelectorAll("button[data-edit-alb-art]").forEach((btn) => {
          btn.addEventListener("click", () => {
            const idx = Number(btn.dataset.editAlbArt);
            openArtistModal({ scope: "album-edit", index: idx }, (d.artists[idx] && d.artists[idx].name) || "");
          });
        });
        artBox.querySelectorAll("button[data-rm-alb-art]").forEach((btn) => {
          btn.addEventListener("click", () => {
            state.albumDraft.artists.splice(Number(btn.dataset.rmAlbArt), 1);
            renderAlbumForm();
          });
        });
      }
      $("btnAddAlbumArtist").disabled = !!lk.artistIds;
      $("btnSetAlbumVA").disabled = !!lk.artistIds;

      renderAlbumGenrePicker();
      renderAlbumDescQuoteMenu();
      updateAlbumDiffBadges();
      refreshFormatNormCard();
    }

    function getTrackOrderDiff() {
      return Eng.buildTrackOrderDiff(state.origSongs, state.songs);
    }

    function updateAlbumDiffBadges() {
      const orderDiff = getTrackOrderDiff();
      const diff = Eng.computeAlbumEditDiff(state.origAlbum, state.albumDraft, state.lockedMap, orderDiff);
      const pill = $("albumDiffPill");
      if (diff.hasChanges) {
        pill.textContent = `已改 ${diff.changedLabels.length} 项：${diff.changedLabels.join("、")}`;
        pill.className = "pill blue";
      } else {
        pill.textContent = "未改动";
        pill.className = "pill";
      }
      const orderPill = $("trackOrderChangedPill");
      const resetOrderBtn = $("btnResetTrackOrder");
      if (orderPill) {
        orderPill.classList.toggle("hidden", !orderDiff.changed);
        if (orderDiff.changed) {
          orderPill.textContent = `${orderDiff.summary || "曲序/分碟已改"}（填入专辑页同步）`;
        }
      }
      if (resetOrderBtn) resetOrderBtn.classList.toggle("hidden", !orderDiff.changed);

      const mark = (id, lockKey, changed) => {
        const el = $(id);
        if (!el) return;
        if (state.lockedMap[lockKey]) el.innerHTML = `<span class="lock-tag">🔒 已锁定</span>`;
        else if (changed) el.innerHTML = `<span class="diff-tag">已改</span>`;
        else el.innerHTML = "";
      };
      mark("diffAlbumName", "albumName", !!diff.changes.name);
      mark("diffAlbumSub", "albumSubTitle", !!diff.changes.subTitle);
      mark("diffAlbumType", "type", !!diff.changes.type);
      mark("diffAlbumTrans", "transName", !!diff.changes.transName);
      mark("diffAlbumCompany", "company", !!diff.changes.company);
      mark("diffAlbumDate", "publishTime", !!diff.changes.publishTime);
      mark("diffAlbumArtists", "artistIds", !!diff.changes.artists);
      mark("diffAlbumGenres", "songTags", !!diff.changes.genres);
      mark("diffAlbumDesc", "production", !!diff.changes.description);
      syncAlbumRevisionFromDiff(diff, false);
      refreshCandidatePickStates();
      updateQueueButtons();
    }

    function getAlbumCleanContext() {
      const orig = state.origAlbum || {};
      return {
        albumTitle: state.albumDraft.name || orig.name || "",
        albumArtists: (state.albumDraft.artists || orig.artists || []).map((a) => a.ncm_name || a.name).filter(Boolean),
        formatMode: ($("trackTitleFormatSelect") && $("trackTitleFormatSelect").value) || state.settings.defaultTitleFormat || "title_all",
        customUpperWords: Eng.buildUpperWordOpts(state.settings),
      };
    }

    function resolveArtistNamesToBindings(names, fallbackOrigArtists = []) {
      const list = Eng.splitRawArtistNames(names);
      const knownPool = [
        ...(Array.isArray(fallbackOrigArtists) ? fallbackOrigArtists : []),
        ...((state.origAlbum && state.origAlbum.artists) || []),
        ...(state.albumDraft.artists || []),
      ];
      const out = [];
      const seen = new Set();
      for (const rawName of list) {
        const key = String(rawName || "").trim().toLowerCase();
        if (!key || seen.has(key)) continue;
        seen.add(key);
        const fromOrig = knownPool.find(
          (a) =>
            a &&
            a.ncm_id &&
            !a.unlinked &&
            (String(a.name || "").trim().toLowerCase() === key || String(a.ncm_name || "").trim().toLowerCase() === key)
        );
        if (fromOrig) {
          out.push({ name: fromOrig.ncm_name || rawName, ncm_id: String(fromOrig.ncm_id), ncm_name: fromOrig.ncm_name || fromOrig.name, unlinked: false });
          continue;
        }
        const cached = state.artistCache && state.artistCache[key];
        if (cached && cached.ncm_id) {
          out.push({ name: rawName, ncm_id: String(cached.ncm_id), ncm_name: cached.ncm_name || rawName, unlinked: false });
          continue;
        }
        out.push({ name: rawName, ncm_id: "", ncm_name: "", unlinked: true });
      }
      return out;
    }

    function syncAlbumRevisionFromDiff(diffOpt = null, forceAuto = false) {
      const diff = diffOpt || Eng.computeAlbumEditDiff(state.origAlbum, state.albumDraft, state.lockedMap, getTrackOrderDiff());
      const rev = state.albumRev;
      const tplCfg = Eng.normalizeRevisionTemplates(state.settings.revisionTemplates);
      if (forceAuto) {
        rev.autoSync = true;
        rev.customSource = false;
        rev.customNotes = "";
      }
      if (rev.autoSync) {
        rev.tpl = Eng.inferAlbumTemplateSelection(state.origAlbum, state.albumDraft, diff);
      }
      const composed = Eng.composeRevisionTemplateText(tplCfg, rev.tpl);
      const baseLinks = state.globalSourceLinks || "";
      const applied = Eng.applyComposedTemplateToFields({
        baseLinks,
        customNotes: rev.customNotes || "",
        composedText: composed,
        target: tplCfg.target,
      });
      if (!rev.customSource) rev.sourceText = applied.source;
      if (rev.autoSync || !rev.customNotes) rev.notesText = applied.notes;
      renderAlbumRevisionBox();
    }

    function renderAlbumRevisionBox() {
      const rev = state.albumRev;
      const tplCfg = Eng.normalizeRevisionTemplates(state.settings.revisionTemplates);
      const hintEl = $("albumTplTargetHint");
      if (hintEl) {
        hintEl.textContent =
          tplCfg.target === "source_after_link"
            ? "模板位置：追加在资料来源链接后（可在⚙️设置修改）"
            : "模板位置：写入补充备注（可在⚙️设置修改）";
      }
      const togBox = $("albumTplToggles");
      if (togBox) {
        togBox.innerHTML = `
          <label class="tpl-chk-pill${rev.tpl.replaceCover ? " checked" : ""}">
            <input type="checkbox" data-alb-tpl="replaceCover" ${rev.tpl.replaceCover ? "checked" : ""} /> 封面模板
          </label>
          <label class="tpl-chk-pill${rev.tpl.fixTrackOrder ? " checked" : ""}">
            <input type="checkbox" data-alb-tpl="fixTrackOrder" ${rev.tpl.fixTrackOrder ? "checked" : ""} /> 曲序模板
          </label>
          <label class="tpl-chk-pill${rev.tpl.linkArtist ? " checked" : ""}">
            <input type="checkbox" data-alb-tpl="linkArtist" ${rev.tpl.linkArtist ? "checked" : ""} /> 艺人关联模板
          </label>
          <label class="tpl-chk-pill${rev.tpl.correctInfo ? " checked" : ""}">
            <input type="checkbox" data-alb-tpl="correctInfo" ${rev.tpl.correctInfo ? "checked" : ""} /> 更正信息模板
          </label>
          <span class="sub-hint">拼贴预览：<strong>${escapeHtml(Eng.composeRevisionTemplateText(tplCfg, rev.tpl) || "（未勾选模板）")}</strong></span>
        `;
        togBox.querySelectorAll("input[data-alb-tpl]").forEach((cb) => {
          cb.addEventListener("change", () => {
            rev.autoSync = false;
            rev.customSource = false;
            rev.customNotes = "";
            rev.tpl[cb.dataset.albTpl] = cb.checked;
            if (cb.dataset.albTpl === "correctInfo" && cb.checked && !rev.tpl.correctItems.length) {
              rev.tpl.correctItems = ["专辑名称"];
            }
            syncAlbumRevisionFromDiff(null, false);
          });
        });
      }
      const itemsBar = $("albumTplItemsBar");
      if (itemsBar) {
        itemsBar.classList.toggle("hidden", !rev.tpl.correctInfo);
        if (rev.tpl.correctInfo) {
          itemsBar.innerHTML =
            `<span style="font-size:11px;color:#475569;font-weight:600;">更正条目（可多选拼贴）：</span>` +
            Eng.ALBUM_CORRECTION_ITEMS.map((item) => {
              const on = rev.tpl.correctItems.includes(item);
              return `<button type="button" class="tpl-item-chip${on ? " active" : ""}" data-alb-item="${escapeHtml(item)}">${escapeHtml(item)}</button>`;
            }).join("");
          itemsBar.querySelectorAll("button[data-alb-item]").forEach((btn) => {
            btn.addEventListener("click", () => {
              rev.autoSync = false;
              rev.customSource = false;
              rev.customNotes = "";
              const it = btn.dataset.albItem;
              if (rev.tpl.correctItems.includes(it)) rev.tpl.correctItems = rev.tpl.correctItems.filter((x) => x !== it);
              else rev.tpl.correctItems.push(it);
              syncAlbumRevisionFromDiff(null, false);
            });
          });
        }
      }
      const srcEl = $("edAlbumSource");
      const notesEl = $("edAlbumNotes");
      if (srcEl && srcEl.value !== rev.sourceText) srcEl.value = rev.sourceText;
      if (notesEl && notesEl.value !== rev.notesText) notesEl.value = rev.notesText;
    }

    function syncTrackRevision(origSong, d, forceAuto = false) {
      if (!origSong || !d) return;
      const boundFile = d.localFileId ? state.localFileMap.get(d.localFileId) : null;
      const diff = Eng.computeSongEditDiff(origSong, { ...d, localFileName: boundFile ? boundFile.name : "" });
      const tplCfg = Eng.normalizeRevisionTemplates(state.settings.revisionTemplates);
      if (forceAuto) {
        d.revAutoSync = true;
        d.customSourceOverride = false;
        d.customNotesOverride = false;
      }
      if (d.revAutoSync) {
        d.tpl = Eng.inferTrackTemplateSelection(origSong, d, diff);
      }
      const composed = Eng.composeRevisionTemplateText(tplCfg, d.tpl);
      const applied = Eng.applyComposedTemplateToFields({
        baseLinks: state.globalSourceLinks || "",
        customNotes: "",
        composedText: composed,
        target: tplCfg.target,
      });
      if (!d.customSourceOverride) d.sourceText = applied.source;
      if (!d.customNotesOverride) d.notesText = applied.notes;
    }

    function getActiveRefCandidate() {
      if (state.selectedRefIdx >= 0 && state.candidates[state.selectedRefIdx]) {
        return state.candidates[state.selectedRefIdx];
      }
      return state.candidates[0] || null;
    }

    function getActiveRefAlignedMap() {
      const refCand = getActiveRefCandidate();
      if (!refCand || !Array.isArray(refCand.tracks) || !refCand.tracks.length) return new Map();
      return Eng.alignReferenceTracksToNcmSongs(state.songs, refCand.tracks);
    }

    function syncActiveRefSourceSelector() {
      const sel = $("activeRefSourceSel");
      if (!sel) return;
      if (!state.candidates.length) {
        sel.innerHTML = `<option value="-1">-- 尚未检索参考源 --</option>`;
        return;
      }
      if (state.selectedRefIdx < 0 || state.selectedRefIdx >= state.candidates.length) {
        state.selectedRefIdx = 0;
      }
      sel.innerHTML = state.candidates
        .map((c, idx) => {
          const note = c.editionNote ? ` · ${c.editionNote}` : "";
          return `<option value="${idx}"${idx === state.selectedRefIdx ? " selected" : ""}>[${escapeHtml(c.platform)}] ${escapeHtml(c.title)} (${(c.tracks || []).length} 首${escapeHtml(note)})</option>`;
        })
        .join("");
    }

    // =========================================================================
    // 6D. Unified Format Normalization & Context-Aware Punctuation Card
    //     (Aligned 1:1 with Upload Helper's ③ 格式规范化!)
    // =========================================================================
    function isUnlinkedArtistObj(a) {
      if (!a || !String(a.name || "").trim()) return false;
      if (String(a.ncm_id || "") === VA_NCM_ID) return false;
      return !a.ncm_id || !!a.unlinked;
    }

    function collectUnlinkedArtistRefs() {
      const refs = [];
      (state.albumDraft.artists || []).forEach((a) => {
        if (isUnlinkedArtistObj(a)) refs.push({ obj: a, scope: "album" });
      });
      state.songDrafts.forEach((d, sid) => {
        (d.artists || []).forEach((a) => {
          if (isUnlinkedArtistObj(a)) refs.push({ obj: a, scope: "song", songId: sid });
        });
      });
      return refs;
    }

    function resetFmtDone(scope = "all") {
      if (scope === "all") {
        state.fmtDone = { album: false, tracks: false, unlinked: false, all: false };
      } else {
        state.fmtDone[scope] = false;
        state.fmtDone.all = false;
      }
    }

    function syncFormatRestoreRow() {
      const row = $("formatRestoreRow");
      if (!row) return;
      const bAlb = $("btnRestoreOrigAlbumTitle");
      const bTrk = $("btnRestoreOrigTitles");
      const bArt = $("btnRestoreOrigUnlinkedArtists");
      const any =
        (bAlb && !bAlb.classList.contains("hidden")) ||
        (bTrk && !bTrk.classList.contains("hidden")) ||
        (bArt && !bArt.classList.contains("hidden"));
      row.classList.toggle("hidden", !any);
    }

    function formatScopePhrase(info) {
      const parts = [];
      if (info.albumAffected) parts.push("专辑名");
      if (info.trackCount > 0) parts.push(`${info.trackCount} 首曲目`);
      if (info.artistCount > 0) parts.push(`${info.artistCount} 位未关联艺人`);
      return parts.join("、");
    }

    function refreshFormatNormCard() {
      const btnAlb = $("btnFormatAlbumTitle");
      const btnTrk = $("btnApplyTitleFormat");
      const btnArt = $("btnFormatUnlinkedArtists");
      const btnAll = $("btnFormatAllTitles");
      const btnRestoreArt = $("btnRestoreOrigUnlinkedArtists");
      const unlinkedRefs = collectUnlinkedArtistRefs();
      const hasAlb = !state.lockedMap.albumName && !!String(state.albumDraft.name || "").trim();
      const hasTrk = state.songs.length > 0;
      const hasArt = unlinkedRefs.length > 0;

      if (!hasAlb) state.fmtDone.album = false;
      if (!hasTrk) state.fmtDone.tracks = false;
      if (!hasArt) state.fmtDone.unlinked = false;

      if (btnAlb) {
        btnAlb.disabled = !!state.lockedMap.albumName;
        btnAlb.textContent = state.fmtDone.album ? "√ 已规范专辑名" : "规范专辑名";
        btnAlb.classList.toggle("btn-fmt-done", !!state.fmtDone.album);
      }
      if (btnTrk) {
        btnTrk.textContent = state.fmtDone.tracks ? "√ 已规范曲目列表" : "规范曲目列表";
        btnTrk.classList.toggle("btn-fmt-done", !!state.fmtDone.tracks);
      }
      if (btnArt) {
        if (hasArt) {
          const uniqCnt = new Set(unlinkedRefs.map((r) => String(r.obj.name || "").trim().toLowerCase())).size;
          btnArt.textContent = state.fmtDone.unlinked ? `√ 已规范未关联艺人 (${uniqCnt})` : `规范未关联艺人 (${uniqCnt})`;
          btnArt.classList.toggle("btn-fmt-done", !!state.fmtDone.unlinked);
          btnArt.classList.remove("hidden");
        } else {
          btnArt.classList.remove("btn-fmt-done");
          btnArt.classList.add("hidden");
        }
      }
      if (btnAll) {
        const anyTarget = hasAlb || hasTrk || hasArt;
        const done =
          anyTarget &&
          (state.fmtDone.all || ((!hasAlb || state.fmtDone.album) && (!hasTrk || state.fmtDone.tracks) && (!hasArt || state.fmtDone.unlinked)));
        btnAll.textContent = done ? "√ 已全部规范" : "✨ 一键全部规范";
        btnAll.classList.toggle("btn-fmt-done", done);
      }
      if (btnRestoreArt) {
        const hasMod = unlinkedRefs.some(({ obj }) => typeof obj._orig_name === "string" && obj._orig_name !== obj.name);
        btnRestoreArt.classList.toggle("hidden", !hasMod);
      }
      syncFormatRestoreRow();

      const box = $("punctDetectBox");
      if (!box) return;
      const trackTitles = state.songs.map((s) => ({ title: (state.songDrafts.get(s.songId) || {}).name || s.name }));
      const analysis = Eng.analyzePunctuationIssues({
        albumTitle: state.lockedMap.albumName ? "" : state.albumDraft.name,
        tracks: trackTitles,
        unlinkedArtists: unlinkedRefs.map((r) => r.obj),
      });
      if (!analysis.hasAny) {
        box.classList.add("hidden");
        box.innerHTML = "";
        return;
      }

      const rows = [];
      if (analysis.westernFullwidth.count > 0) {
        const w = analysis.westernFullwidth;
        const ex = w.example ? `<span class="punct-example-chip">${escapeHtml(w.example.before)} → ${escapeHtml(w.example.after)}</span>` : "";
        rows.push(`
          <div class="punct-alert-row">
            <div class="punct-alert-text">💡 检测到西文含全角或异形标点（${escapeHtml(formatScopePhrase(w))}）${ex}</div>
            <button type="button" class="btn btn-secondary btn-xs" data-punct-fix="to_half">一键转为标准半角</button>
          </div>`);
      }
      if (analysis.cjkHalfwidth.count > 0) {
        const c = analysis.cjkHalfwidth;
        const ex = c.example ? `<span class="punct-example-chip">${escapeHtml(c.example.before)} → ${escapeHtml(c.example.after)}</span>` : "";
        rows.push(`
          <div class="punct-alert-row">
            <div class="punct-alert-text">💡 检测到中日文含半角标点（${escapeHtml(formatScopePhrase(c))}）${ex}</div>
            <button type="button" class="btn btn-secondary btn-xs" data-punct-fix="to_full">一键转为全角</button>
          </div>`);
      }
      if (analysis.westernFullwidth.count > 0 && analysis.cjkHalfwidth.count > 0) {
        rows.push(`
          <div class="punct-alert-row" style="justify-content:flex-end;padding-top:4px;border-top:1px dashed #fcd34d;">
            <button type="button" class="btn btn-primary btn-xs" data-punct-fix="both">✨ 一键按语境全部转换</button>
          </div>`);
      }
      box.innerHTML = rows.join("");
      box.classList.remove("hidden");
      box.querySelectorAll("button[data-punct-fix]").forEach((btn) => {
        btn.addEventListener("click", () => applyPunctuationFix(btn.dataset.punctFix));
      });
    }

    function applyPunctuationFix(direction) {
      const fixFn = (raw) => {
        let s = String(raw || "");
        if (direction === "to_half" || direction === "both") s = Eng.convertWesternFullwidthPunctuation(s);
        if (direction === "to_full" || direction === "both") s = Eng.convertCjkHalfwidthPunctuation(s);
        return s;
      };
      let albChanged = false;
      let trkChanged = false;
      let artChanged = false;

      if (!state.lockedMap.albumName && state.albumDraft.name.trim()) {
        const nextAlb = fixFn(state.albumDraft.name);
        if (nextAlb !== state.albumDraft.name) {
          if (state.origAlbumTitleForFmt === null) state.origAlbumTitleForFmt = state.albumDraft.name;
          const prevSrc = state.formatSourceAlbumTitle !== null ? state.formatSourceAlbumTitle : state.origAlbumTitleForFmt;
          state.formatSourceAlbumTitle = fixFn(prevSrc);
          state.albumDraft.name = nextAlb;
          $("btnRestoreOrigAlbumTitle").classList.remove("hidden");
          albChanged = true;
        }
      }

      for (const s of state.songs) {
        const d = state.songDrafts.get(s.songId);
        if (!d || !String(d.name || "").trim()) continue;
        const nextT = fixFn(d.name);
        if (nextT !== d.name) {
          if (typeof d._orig_title !== "string") d._orig_title = d.name;
          const prevSrc = typeof d._format_source_title === "string" ? d._format_source_title : d._orig_title;
          d._format_source_title = fixFn(prevSrc);
          d.name = nextT;
          if (d.name.trim() !== s.name.trim()) d.checked = true;
          trkChanged = true;
        }
      }

      collectUnlinkedArtistRefs().forEach(({ obj, scope, songId }) => {
        const curName = String(obj.name || "");
        const nextName = fixFn(curName);
        if (nextName !== curName) {
          if (typeof obj._orig_name !== "string") obj._orig_name = curName;
          const prevSrc = typeof obj._format_source_name === "string" ? obj._format_source_name : obj._orig_name;
          obj._format_source_name = fixFn(prevSrc);
          obj.name = nextName;
          if (scope === "song" && songId) {
            const d = state.songDrafts.get(songId);
            if (d) d.checked = true;
          }
          artChanged = true;
        }
      });

      if (trkChanged) $("btnRestoreOrigTitles").classList.remove("hidden");
      if (artChanged) $("btnRestoreOrigUnlinkedArtists").classList.remove("hidden");
      if (albChanged || artChanged) renderAlbumForm();
      if (trkChanged || artChanged) renderSongTable();
      else refreshFormatNormCard();
    }

    function formatAlbumTitleNow(mode) {
      if (state.lockedMap.albumName) return false;
      const cur = String(state.albumDraft.name || "").trim();
      if (!cur) return false;
      if (state.origAlbumTitleForFmt === null) state.origAlbumTitleForFmt = cur;
      const base = state.formatSourceAlbumTitle !== null ? state.formatSourceAlbumTitle : state.origAlbumTitleForFmt;
      state.albumDraft.name = Eng.formatTrackTitle(base, mode, Eng.buildUpperWordOpts(state.settings));
      state.fmtDone.album = true;
      $("btnRestoreOrigAlbumTitle").classList.remove("hidden");
      renderAlbumForm();
      return true;
    }

    function formatTracksNow(mode) {
      if (!state.songs.length) return false;
      const upperOpts = Eng.buildUpperWordOpts(state.settings);
      for (const s of state.songs) {
        const d = state.songDrafts.get(s.songId);
        if (!d) continue;
        if (typeof d._orig_title !== "string") d._orig_title = d.name || "";
        const base = typeof d._format_source_title === "string" ? d._format_source_title : d._orig_title;
        d.name = Eng.formatTrackTitle(base, mode, upperOpts);
        if (d.name.trim() !== s.name.trim()) d.checked = true;
      }
      state.fmtDone.tracks = true;
      $("btnRestoreOrigTitles").classList.remove("hidden");
      return true;
    }

    function formatUnlinkedArtistsNow(mode) {
      const refs = collectUnlinkedArtistRefs();
      if (!refs.length) return false;
      const upperOpts = Eng.buildUpperWordOpts(state.settings);
      refs.forEach(({ obj, scope, songId }) => {
        if (typeof obj._orig_name !== "string") obj._orig_name = obj.name || "";
        const base = typeof obj._format_source_name === "string" ? obj._format_source_name : obj._orig_name;
        obj.name = Eng.formatTrackTitle(base, mode, upperOpts);
        if (scope === "song" && songId) {
          const d = state.songDrafts.get(songId);
          if (d) d.checked = true;
        }
      });
      state.fmtDone.unlinked = true;
      $("btnRestoreOrigUnlinkedArtists").classList.remove("hidden");
      return true;
    }

    // =========================================================================
    // 6E. Diagnosis Bar, Local Audio Alerts & Compact Song Table (2-Level Expand + 3-Way Diff)
    // =========================================================================
    function renderDiagBar() {
      const total = state.songs.length;
      const grey = state.songs.filter((s) => !s.status.playable).length;
      const lowQ = state.songs.filter((s) => s.status.playable && s.status.needsUpgrade).length;
      const lossless = state.songs.filter((s) => s.status.playable && !s.status.needsUpgrade).length;
      const community = state.songs.filter((s) => !s.status.isOfficialCopyright).length;
      let bound = 0;
      state.songDrafts.forEach((d) => { if (d.localFileId) bound++; });

      $("diagSummaryBar").innerHTML = `
        <span class="pill">共 ${total} 首</span>
        ${grey ? `<span class="pill red">无音源(灰) ${grey} 首</span>` : ""}
        ${lowQ ? `<span class="pill amber">有损/非无损 ${lowQ} 首</span>` : ""}
        <span class="pill green">已无损 ${lossless} 首</span>
        <span class="pill purple">用户上传 ${community} / 版权库 ${total - community}</span>
        ${state.localFiles.length ? `<span class="pill blue">已导入本地音频 ${state.localFiles.length} 个 · 已匹配 ${bound} 首</span>` : ""}
      `;
      renderLocalAudioDiagnostics();
    }

    function renderLocalAudioDiagnostics() {
      const alertBox = $("localAudioAlertBanner");
      const swapBox = $("swapSuggestBanner");
      if (!alertBox || !swapBox) return;

      if (!state.localFiles.length) {
        alertBox.classList.add("hidden");
        alertBox.innerHTML = "";
        swapBox.classList.add("hidden");
        swapBox.innerHTML = "";
        return;
      }

      const diag = Eng.analyzeExtraLocalAudioFiles(state.songs, state.localFiles, state.songDrafts, {
        ignoredIds: state.ignoredExtraFileIds,
        albumContext: getAlbumCleanContext(),
      });
      const rows = [];
      if (diag.unsupportedFiles.length) {
        const exts = [...new Set(diag.unsupportedFiles.map((f) => `.${f.ext}`))].join(" / ");
        rows.push(`<div class="local-alert-row"><span>⛔ 检测到 ${diag.unsupportedFiles.length} 个网易云不支持的音频格式（${escapeHtml(exts)}），仅支持 FLAC / WAV / APE / MP3 / M4A，请先转码。</span></div>`);
      }
      if (diag.oversizedFiles.length) {
        const desc = diag.oversizedFiles.map((f) => `${f.name} (${Eng.formatBytes(f.size)})`).join("、");
        rows.push(`<div class="local-alert-row"><span>⛔ 检测到 ${diag.oversizedFiles.length} 个单音频超过网易云 500MB 硬性上限：${escapeHtml(desc)}，请先剪切或压缩音频后再换源（未处理前禁止上传）。</span></div>`);
      }
      if (state.localCueDetected) {
        rows.push(`<div class="local-alert-row"><span>⚠️ 目录中检测到 .cue 文件且音频数量很少，疑似未分轨的整轨镜像，请先分轨再换源。</span></div>`);
      }
      if (diag.onlyLossy) {
        rows.push(`<div class="local-alert-row"><span>⚠️ 导入的本地文件均为有损格式（如 MP3），建议优先换用无损 FLAC / WAV。</span></div>`);
      } else if (diag.mixedLossyFiles.length) {
        rows.push(`<div class="local-alert-row"><span>💡 目录中混有 ${diag.mixedLossyFiles.length} 个有损文件，已自动优先使用无损文件进行配对。</span></div>`);
      }
      if (diag.missingSongs.length && state.localFiles.length) {
        rows.push(`<div class="local-alert-row"><span>⚠️ 有 ${diag.missingSongs.length} 首网易云单曲尚未匹配到本地音频，可在单曲展开里手动指定。</span></div>`);
      }
      if (diag.unmatchedActive.length > 0) {
        rows.push(`
          <div class="local-alert-row">
            <span>⚠️ 检测到 <strong>${diag.unmatchedActive.length}</strong> 个多出的本地音频未匹配到当前专辑曲目（可能是 Bonus Track / 异版加曲 / 重复文件）。</span>
            <div class="row" style="gap:6px;">
              ${diag.missingSongs.length > 0 ? `<button type="button" class="btn btn-secondary btn-xs" id="btnQuickRematchAudio">⚡ 重新智能配对</button>` : ""}
              <button type="button" class="btn btn-primary btn-xs" id="btnOpenExtraAudioDialog">🔍 查看并处理多出的 ${diag.unmatchedActive.length} 个音频</button>
            </div>
          </div>
        `);
      } else if (diag.ignoredCount > 0) {
        rows.push(`
          <div class="local-alert-row">
            <span>ℹ️ 已忽略 ${diag.ignoredCount} 个多出的本地音频文件。</span>
            <button type="button" class="btn btn-secondary btn-xs" id="btnRestoreIgnoredExtras">↺ 恢复查看被忽略的多余音频</button>
          </div>
        `);
      }

      if (rows.length) {
        alertBox.innerHTML = rows.join("");
        alertBox.classList.remove("hidden");
        const quickRematchBtn = alertBox.querySelector("#btnQuickRematchAudio");
        if (quickRematchBtn) {
          quickRematchBtn.addEventListener("click", () => {
            autoMatchLocalFilesToSongs({ openModalIfExtra: false });
            renderDiagBar();
            renderSongTable();
          });
        }
        const openBtn = alertBox.querySelector("#btnOpenExtraAudioDialog");
        if (openBtn) openBtn.addEventListener("click", () => openExtraAudioModal());
        const restoreBtn = alertBox.querySelector("#btnRestoreIgnoredExtras");
        if (restoreBtn) {
          restoreBtn.addEventListener("click", () => {
            state.ignoredExtraFileIds.clear();
            renderDiagBar();
            openExtraAudioModal();
          });
        }
      } else {
        alertBox.classList.add("hidden");
        alertBox.innerHTML = "";
      }

      // Detect suspected swapped audio pairs (aligned with Upload Helper)
      const detectedSwaps = Eng.detectSwappedLocalAudioPairs(state.songs, state.songDrafts, state.localFileMap);
      const validApplied = (state.appliedSwapRecords || []).filter((rec) => {
        const dA = state.songDrafts.get(rec.songIdA);
        const dB = state.songDrafts.get(rec.songIdB);
        return dA && dB && dA.localFileId === rec.swappedFileIdA && dB.localFileId === rec.swappedFileIdB;
      });
      state.appliedSwapRecords = validApplied;

      const swapRows = [];
      const seenSwap = new Set();
      validApplied.forEach((r) => {
        seenSwap.add(r.key);
        swapRows.push({ ...r, applied: true });
      });
      detectedSwaps.forEach((p) => {
        const key = `${p.songIdA}-${p.songIdB}:${p.fileIdA}:${p.fileIdB}`;
        if (seenSwap.has(key)) return;
        seenSwap.add(key);
        swapRows.push({
          key,
          ...p,
          origFileIdA: p.fileIdA,
          origFileIdB: p.fileIdB,
          swappedFileIdA: p.fileIdB,
          swappedFileIdB: p.fileIdA,
          applied: false,
        });
      });

      if (!swapRows.length) {
        swapBox.classList.add("hidden");
        swapBox.innerHTML = "";
        return;
      }

      swapBox.innerHTML =
        `<div style="font-weight:700;">🔀 检测到疑似本地音频命名/曲序互换（偏差较大且互换后与网易云时长几乎完全一致）：</div>` +
        swapRows
          .map((item) => {
            const detail = item.applied
              ? `已互换音频（互换后时长差 ${item.swapDiffA}s / ${item.swapDiffB}s）`
              : `当前时长差 ${item.curDiffA}s / ${item.curDiffB}s，互换后时长差仅 ${item.swapDiffA}s / ${item.swapDiffB}s`;
            return `<div class="local-alert-row">
              <span>• ${escapeHtml(item.labelA)} ↔ ${escapeHtml(item.labelB)}（${detail}）</span>
              <span class="seg-switch">
                <button type="button" class="seg-btn${item.applied ? " active" : ""}" data-swp-act="apply" data-swp-key="${escapeHtml(item.key)}">互换</button>
                <button type="button" class="seg-btn${!item.applied ? " active seg-neutral" : ""}" data-swp-act="revert" data-swp-key="${escapeHtml(item.key)}">不更改</button>
              </span>
            </div>`;
          })
          .join("");
      swapBox.classList.remove("hidden");
      swapBox.querySelectorAll("button[data-swp-act]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const item = swapRows.find((x) => x.key === btn.dataset.swpKey);
          if (!item) return;
          const dA = state.songDrafts.get(item.songIdA);
          const dB = state.songDrafts.get(item.songIdB);
          if (!dA || !dB) return;
          if (btn.dataset.swpAct === "apply" && !item.applied) {
            dA.localFileId = item.swappedFileIdA;
            dB.localFileId = item.swappedFileIdB;
            dA.replaceAudio = !!dA.localFileId;
            dB.replaceAudio = !!dB.localFileId;
            state.appliedSwapRecords.push({ ...item, applied: true });
            renderDiagBar();
            renderSongTable();
          } else if (btn.dataset.swpAct === "revert" && item.applied) {
            dA.localFileId = item.origFileIdA;
            dB.localFileId = item.origFileIdB;
            dA.replaceAudio = !!dA.localFileId;
            dB.replaceAudio = !!dB.localFileId;
            state.appliedSwapRecords = state.appliedSwapRecords.filter((r) => r.key !== item.key);
            renderDiagBar();
            renderSongTable();
          }
        });
      });
    }

    function openExtraAudioModal() {
      const diag = Eng.analyzeExtraLocalAudioFiles(state.songs, state.localFiles, state.songDrafts, {
        ignoredIds: state.ignoredExtraFileIds,
        albumContext: getAlbumCleanContext(),
      });
      if (!diag.unmatchedActive.length) return;

      $("extraAudioModalTitle").textContent = `⚠️ 检测到 ${diag.unmatchedActive.length} 个多出的本地音频，请确认处理方式`;
      $("extraAudioModalDesc").textContent =
        `当前网易云专辑共 ${state.songs.length} 首曲目，已导入 ${state.localFiles.length} 个本地音频` +
        (diag.missingSongs.length ? `（其中尚有 ${diag.missingSongs.length} 首网易云曲目未配对本地音频）` : "（当前专辑所有曲目均已配对本地音频）") +
        "。你可以逐个指定配对给某首单曲、标记忽略，或暂留候选池中。";

      const songOptionsHtml = (suggestedSongId) => {
        const opts = [
          `<option value="">-- 暂保留在候选池（不配对） --</option>`,
          `<option value="__IGNORE__">🚫 忽略此多余音频</option>`,
        ];
        state.songs.forEach((s) => {
          const d = state.songDrafts.get(s.songId);
          const hasBound = !!(d && d.localFileId);
          const sel = suggestedSongId && String(s.songId) === String(suggestedSongId) ? " selected" : "";
          const prefix = `${String(s.disc).padStart(2, "0")}-${String(s.trackNo).padStart(2, "0")}`;
          const tag = hasBound ? " [已有音频，将替换]" : " [未配对]";
          opts.push(`<option value="${escapeHtml(s.songId)}"${sel}>${prefix} ${escapeHtml(s.name)} (${Eng.fmtDuration(s.durationSec)})${tag}</option>`);
        });
        return opts.join("");
      };

      $("extraAudioList").innerHTML = diag.unmatchedActive
        .map((item) => {
          const f = item.file;
          const badgeCls = item.diagnosisKind === "possible_missing_match" ? "blue" : item.diagnosisKind === "possible_duplicate" ? "amber" : "purple";
          return `<div class="extra-audio-item" data-extra-fid="${escapeHtml(f.id)}">
            <div class="extra-audio-head">
              <div>
                <strong>${escapeHtml(f.name)}</strong>
                <span class="pill" style="margin-left:4px;">${escapeHtml(f.format)} · ${Eng.fmtDuration(f.durationSec)} · ${Eng.formatBytes(f.size)}</span>
              </div>
              <span class="pill ${badgeCls}">${escapeHtml(item.diagnosisText)}</span>
            </div>
            ${
              item.cleanTitle || item.cleanArtists.length
                ? `<div class="sub-hint">清洗后内嵌信息：${escapeHtml(item.cleanTitle || "-")}${item.cleanArtists.length ? ` · 艺人：${escapeHtml(item.cleanArtists.join(" / "))}` : ""}</div>`
                : ""
            }
            <div class="row" style="justify-content:space-between;">
              <span style="font-size:12px;font-weight:600;color:#475569;">处理方式：</span>
              <select class="extra-action-sel" style="flex:1;max-width:480px;height:32px;font-size:12px;">
                ${songOptionsHtml(item.suggestedSongId)}
              </select>
            </div>
          </div>`;
        })
        .join("");

      $("extraAudioModal").classList.remove("hidden");
    }

    function countQueuedSongs() {
      let n = 0;
      for (const s of state.songs) {
        const d = state.songDrafts.get(s.songId);
        if (!d || !d.checked) continue;
        const diff = Eng.computeSongEditDiff(s, { ...d, localFileName: (state.localFileMap.get(d.localFileId) || {}).name || "" });
        if (diff.hasChanges) n++;
      }
      return n;
    }

    function hasPendingAlbumChanges() {
      if (!state.origAlbum) return false;
      const orderDiff = getTrackOrderDiff();
      const diff = Eng.computeAlbumEditDiff(state.origAlbum, state.albumDraft, state.lockedMap, orderDiff);
      return !!diff.hasChanges;
    }

    function updateQueueButtons() {
      const n = countQueuedSongs();
      const hasAlb = hasPendingAlbumChanges();
      $("songQueueCountPill").textContent = `待执行 ${n} 首`;
      const btn = $("btnStartUnifiedBatch");
      if (!btn) return;
      if (hasAlb && n > 0) {
        btn.textContent = `🚀 一键批量自动填表（专辑改动 + ${n} 首单曲）`;
        btn.disabled = false;
      } else if (hasAlb) {
        btn.textContent = "🚀 一键自动填表（仅当前专辑页）";
        btn.disabled = false;
      } else if (n > 0) {
        btn.textContent = `🚀 一键批量自动填表（${n} 首单曲）`;
        btn.disabled = false;
      } else {
        btn.textContent = "🚀 一键批量自动填表（暂无改动）";
        btn.disabled = true;
      }
    }

    function hideTrackSplitOverlay() {
      const ov = $("trackSplitOverlay");
      if (!ov) return;
      ov.classList.add("hidden");
      ov.dataset.splitIdx = "";
    }

    function renderSongTable() {
      const tbody = $("songTableBody");
      hideTrackSplitOverlay();
      if (!state.songs.length) {
        tbody.innerHTML = `<tr><td colspan="8" style="text-align:center;color:#64748b;padding:20px;">未读取到该专辑的单曲列表</td></tr>`;
        updateQueueButtons();
        refreshFormatNormCard();
        return;
      }

      const refCand = getActiveRefCandidate();
      const refAlignedMap = getActiveRefAlignedMap();
      const cleanCtx = getAlbumCleanContext();
      const tplCfg = Eng.normalizeRevisionTemplates(state.settings.revisionTemplates);

      const availableFiles = state.localFiles.filter((f) => f.isNcmSupported && !state.ignoredExtraFileIds.has(f.id));
      const fileOptionsHtml = (selectedId) => {
        const base = `<option value="">-- 不更换音频 --</option>`;
        const list = availableFiles.slice();
        if (selectedId && !list.some((x) => x.id === selectedId) && state.localFileMap.has(selectedId)) {
          list.unshift(state.localFileMap.get(selectedId));
        }
        return (
          base +
          list
            .map((f) => {
              const sel = f.id === selectedId ? " selected" : "";
              const tag = `${f.format} ${Eng.fmtDuration(f.durationSec)} ${Eng.formatBytes(f.size)}${f.oversized ? " [超500M]" : ""}`;
              return `<option value="${escapeHtml(f.id)}"${sel}>${escapeHtml(f.name)} (${tag})</option>`;
            })
            .join("")
        );
      };

      const rowsHtml = [];
      for (let songIdx = 0; songIdx < state.songs.length; songIdx++) {
        const s = state.songs[songIdx];
        const prevSong = songIdx > 0 ? state.songs[songIdx - 1] : null;
        const isDiscBoundary = !!(prevSong && Number(s.disc || 1) > Number(prevSong.disc || 1));
        const d = state.songDrafts.get(String(s.songId));
        const boundFile = d.localFileId ? state.localFileMap.get(d.localFileId) : null;
        syncTrackRevision(s, d, false);
        const diff = Eng.computeSongEditDiff(s, { ...d, localFileName: boundFile ? boundFile.name : "" });
        const st = s.status;
        const qPillClass = !st.playable ? "red" : st.needsUpgrade ? "amber" : "green";

        const statusBadge =
          d.batchStatus === "submitted"
            ? `<span class="pill green">✅ 已提交</span>`
            : d.batchStatus === "uploading"
            ? `<span class="pill blue">⬆️ 上传 ${d.uploadPct != null ? `${d.uploadPct}%` : "中"}</span>`
            : d.batchStatus === "active" || d.batchStatus === "filling"
            ? `<span class="pill blue">⚙️ 填表中</span>`
            : d.batchStatus === "awaiting_confirm"
            ? `<span class="pill amber">🟡 待提交</span>`
            : d.batchStatus === "error"
            ? `<span class="pill red" title="${escapeHtml(d.batchMsg)}">❌ 需核对</span>`
            : d.batchStatus === "skipped"
            ? `<span class="pill">已停止</span>`
            : "";

        // Compute 3-way comparison data up front so BOTH collapsed row and expanded panel highlight diffs clearly!
        const refT = refAlignedMap.get(String(s.songId)) || null;
        const refTitle = refT && refT.title ? refT.title : "";
        const refArtistsArr =
          refT && Array.isArray(refT.artists) && refT.artists.length
            ? refT.artists
            : refCand && Array.isArray(refCand.artists)
            ? refCand.artists
            : [];
        const refDurSec = refT ? Number(refT.durationSec || 0) : 0;

        const localClean = boundFile ? Eng.cleanLocalAudioMetadata(boundFile, cleanCtx) : null;
        const locTitle = (localClean && localClean.cleanTitle) || "";
        const locArtistsArr = (localClean && localClean.cleanArtists) || [];
        const locDurSec = boundFile ? Number(boundFile.durationSec || 0) : 0;

        const refTitleVsCur = refTitle ? Eng.compareFieldValue(d.name, refTitle, "text") : "empty";
        const locTitleVsCur = locTitle ? Eng.compareFieldValue(d.name, locTitle, "text") : "empty";
        const refArtVsCur = refArtistsArr.length ? Eng.compareFieldValue(d.artists, refArtistsArr, "artists") : "empty";
        const locArtVsCur = locArtistsArr.length ? Eng.compareFieldValue(d.artists, locArtistsArr, "artists") : "empty";

        const origArtistsText = (s.artists || []).map((a) => a.name).join(" / ");
        const refArtistsText = refArtistsArr.join(" / ");
        const locArtistsText = locArtistsArr.join(" / ");

        const titleMetaTags = [];
        if (d.name.trim() !== s.name.trim()) {
          titleMetaTags.push(`<div class="song-cmp-tag orig"><span class="song-cmp-lbl">网易云原名：</span><span>${escapeHtml(s.name)}</span></div>`);
        }
        if (refTitle && refTitleVsCur === "diff") {
          titleMetaTags.push(
            `<div class="song-cmp-tag diff"><span class="song-cmp-lbl">参考单曲名：</span><span>${escapeHtml(refTitle)}</span></div>`
          );
        }
        if (locTitle && locTitleVsCur === "diff") {
          titleMetaTags.push(
            `<div class="song-cmp-tag diff"><span class="song-cmp-lbl">内嵌单曲名：</span><span>${escapeHtml(locTitle)}</span></div>`
          );
        }

        const artistMetaTags = [];
        if (diff.changes.artists && origArtistsText) {
          artistMetaTags.push(`<div class="song-cmp-tag orig"><span class="song-cmp-lbl">网易云原艺人：</span><span>${escapeHtml(origArtistsText)}</span></div>`);
        }
        if (refArtVsCur === "diff" && refArtistsText) {
          artistMetaTags.push(`<div class="song-cmp-tag diff"><span class="song-cmp-lbl">参考艺人：</span><span>${escapeHtml(refArtistsText)}</span></div>`);
        }
        if (locArtVsCur === "diff" && locArtistsText) {
          artistMetaTags.push(`<div class="song-cmp-tag diff"><span class="song-cmp-lbl">内嵌艺人：</span><span>${escapeHtml(locArtistsText)}</span></div>`);
        }

        // Collapsed Row: strictly clean read-only summary (NO inline edit boxes!)
        const roArtistHtml = (d.artists || []).length
          ? d.artists
              .map((a) => {
                const linked = !!a.ncm_id && !a.unlinked;
                return `<span class="ro-art-tag ${linked ? "linked" : "unlinked"}" title="${linked ? `ID: ${escapeHtml(a.ncm_id)}` : "未关联"}">${escapeHtml(a.ncm_name || a.name)}</span>`;
              })
              .join("")
          : `<span style="color:#94a3b8;">-</span>`;

        const refDurDiff = s.durationSec > 0 && refDurSec > 0 ? Math.abs(s.durationSec - refDurSec) : null;
        const locDurDiff = boundFile && s.durationSec > 0 && locDurSec > 0 ? Math.abs(s.durationSec - locDurSec) : null;
        const refDurStatus = !refDurSec
          ? "empty"
          : refDurDiff !== null && refDurDiff > 10
          ? "warn"
          : Eng.compareFieldValue(s.durationSec, refDurSec, "duration");
        const locDurStatus = !boundFile || !locDurSec
          ? "empty"
          : locDurDiff !== null && locDurDiff > 10
          ? "warn"
          : Eng.compareFieldValue(s.durationSec, locDurSec, "duration");
        const refDeltaTxt = refDurDiff !== null ? ` Δ${refDurDiff}s` : "";
        const locDeltaTxt = locDurDiff !== null ? ` Δ${locDurDiff}s` : "";
        const triDurHtml = `
          <div class="dur-tri-row" title="三源时长对比（参考与本地的 Δ 均为与网易云当前时长的差值）">
            <span class="dur-tri-chip orig">网易云 ${Eng.fmtDuration(s.durationSec)}</span>
            <span class="dur-tri-chip ${refDurStatus === "same" ? "same" : refDurStatus === "diff" ? "diff" : refDurStatus === "warn" ? "warn" : ""}">参考 ${refDurSec ? `${Eng.fmtDuration(refDurSec)}${refDeltaTxt}` : "-"}</span>
            <span class="dur-tri-chip ${locDurStatus === "same" ? "same" : locDurStatus === "diff" ? "diff" : locDurStatus === "warn" ? "warn" : ""}">本地 ${boundFile ? `${Eng.fmtDuration(locDurSec)}${locDeltaTxt}` : "未配对"}</span>
          </div>
        `;
        const audioSummaryHtml = boundFile
          ? `<div class="row" style="gap:4px;flex-wrap:nowrap;">
               <div style="font-size:11.5px;color:#334155;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1;min-width:0;" title="${escapeHtml(boundFile.name)}">${escapeHtml(boundFile.name)}</div>
               ${boundFile.oversized ? `<span class="pill red" style="font-size:10px;flex-shrink:0;" title="单音频超过网易云 500MB 硬性上限，请先剪切或压缩后再换源">超500M · ${Eng.formatBytes(boundFile.size)}</span>` : ""}
               ${!boundFile.isNcmSupported ? `<span class="pill red" style="font-size:10px;flex-shrink:0;" title="网易云仅支持 FLAC / WAV / APE / MP3 / M4A">不支持格式</span>` : ""}
             </div>
             ${triDurHtml}`
          : `<div style="font-size:11.5px;color:#94a3b8;">未配对本地音频</div>
             ${triDurHtml}`;

        const curDisc = Math.max(1, parseInt(s.disc || 1, 10) || 1);
        rowsHtml.push(`
          <tr class="${d.checked ? "row-checked" : ""}${d.expanded ? " row-expanded" : ""}${isDiscBoundary ? " disc-boundary-row" : ""}" data-song-id="${escapeHtml(s.songId)}" data-song-idx="${songIdx}">
            <td class="drag-handle-cell"><span class="drag-handle" title="按住拖动调整曲目顺序">⋮⋮</span></td>
            <td style="text-align:center;"><input type="checkbox" class="song-chk" ${d.checked ? "checked" : ""} /></td>
            <td>
              <div class="row" style="gap:4px;flex-wrap:nowrap;">
                <span class="disc-num-badge disc-c-${(curDisc - 1) % 4}" title="碟号：鼠标悬停两行之间横线可分碟/取消分碟">D${curDisc}</span>
                <span style="font-weight:700;color:#0f172a;">${String(s.trackNo).padStart(2, "0")}</span>
              </div>
              <div style="font-size:11px;color:#64748b;margin-top:2px;">${Eng.fmtDuration(s.durationSec)}</div>
              <a href="https://music.163.com/#/wiki/song?songId=${escapeHtml(s.songId)}" target="_blank" style="font-size:10.5px;color:#94a3b8;text-decoration:none;">#${escapeHtml(s.songId)}</a>
            </td>
            <td>
              <div class="song-ro-title">${escapeHtml(d.name)}</div>
              ${titleMetaTags.length ? `<div class="song-cmp-meta">${titleMetaTags.join("")}</div>` : ""}
            </td>
            <td>
              <div class="song-ro-artist">${roArtistHtml}</div>
              ${artistMetaTags.length ? `<div class="song-cmp-meta">${artistMetaTags.join("")}</div>` : ""}
            </td>
            <td>
              <div class="row" style="gap:4px;">
                <span class="pill ${qPillClass}">${escapeHtml(st.qualityLabel)}</span>
                <span class="pill ${st.isOfficialCopyright ? "blue" : "purple"}">${escapeHtml(st.sourceLabel)}</span>
              </div>
              ${statusBadge ? `<div style="margin-top:4px;">${statusBadge}</div>` : ""}
            </td>
            <td>${audioSummaryHtml}</td>
            <td>
              <div style="font-size:11px;color:${diff.hasChanges ? "#1d4ed8" : "#94a3b8"};margin-bottom:5px;line-height:1.35;">
                ${diff.hasChanges ? diff.changedLabels.join(" · ") : "未改动"}
              </div>
              <div class="row" style="gap:4px;">
                <button type="button" class="btn btn-secondary btn-xs song-expand-btn">${d.expanded ? "收起 ▴" : "展开编辑 ▾"}</button>
              </div>
            </td>
          </tr>
        `);

        if (d.expanded) {
          const cmpCls = (status) => (status === "same" ? "cmp-same" : status === "diff" ? "cmp-diff" : "");
          const refTitleCmp = refTitle ? Eng.compareFieldValue(s.name, refTitle, "text") : "empty";
          const locTitleCmp = locTitle ? Eng.compareFieldValue(s.name, locTitle, "text") : "empty";
          const refArtCmp = refArtistsArr.length ? Eng.compareFieldValue(s.artists, refArtistsArr, "artists") : "empty";
          const locArtCmp = locArtistsArr.length ? Eng.compareFieldValue(s.artists, locArtistsArr, "artists") : "empty";
          const refDurCmp = refDurSec ? Eng.compareFieldValue(s.durationSec, refDurSec, "duration") : "empty";
          const locDurCmp = !locDurSec
            ? "empty"
            : s.durationSec > 0 && Math.abs(s.durationSec - locDurSec) > 10
            ? "warn"
            : Eng.compareFieldValue(s.durationSec, locDurSec, "duration");
          const locDurCls = locDurCmp === "warn" ? "cmp-warn" : cmpCls(locDurCmp);

          const curArtistsText = (d.artists || []).map((a) => a.ncm_name || a.name).join(" / ");

          const songArtistChipsHtml = (d.artists || [])
            .map((a, ai) => {
              const linked = !!a.ncm_id && !a.unlinked;
              const label = a.ncm_name || a.name;
              return `<span class="artist-chip${linked ? "" : " unlinked"}" title="${linked ? `已关联 ID: ${escapeHtml(a.ncm_id)}` : "未关联艺人链接"}">
                <span>${escapeHtml(label)}${linked ? ` (${escapeHtml(a.ncm_id)})` : ""}</span>
                <button type="button" class="sub-edit-main-art" data-idx="${ai}" title="重新检索关联">🔍</button>
                <button type="button" class="sub-rm-main-art" data-idx="${ai}" title="移除">✕</button>
              </span>`;
            })
            .join("");

          const langChipsHtml = d.languages.length
            ? d.languages
                .map((l) => {
                  const isEx = Eng.NCM_EXCLUSIVE_LANGUAGES.has(l);
                  return `<span class="lang-chip${isEx ? " exclusive" : ""}">${escapeHtml(l)}</span>`;
                })
                .join("")
            : `<span class="picker-placeholder">不修改（点击选择官方 222 语种）</span>`;

          const composedTrackTpl = Eng.composeRevisionTemplateText(tplCfg, d.tpl);
          const lowFreqCount =
            (d.publishTime ? 1 : 0) +
            (Number(d.originalCover) > 0 ? 1 : 0) +
            ((d.lyricArtists || []).length ? 1 : 0) +
            ((d.composeArtists || []).length ? 1 : 0) +
            ((d.arrangeArtists || []).length ? 1 : 0);

          rowsHtml.push(`
            <tr class="row-sub" data-song-sub="${escapeHtml(s.songId)}">
              <td colspan="8">
                <div class="song-sub-card">
                  <!-- Level-1 Block A: 3-Way Comparison Table -->
                  <div class="song-sub-section">
                    <div class="song-sub-title">
                      <span>🔍 三源信息对比与选用（点击「选用」快速采纳；🟢 绿 = 一致或仅大小写格式差异，🟡 黄 = 存在差异）</span>
                      <span class="sub-hint">当前参考源：${refCand ? `[${escapeHtml(refCand.platform)}] ${escapeHtml(refCand.title)}` : "尚未检索"}</span>
                    </div>
                    <table class="tri-cmp-tbl">
                      <thead>
                        <tr>
                          <th style="width:92px;">对比字段</th>
                          <th style="width:30%;">网易云原内容</th>
                          <th style="width:30%;">选用参考资料内容</th>
                          <th style="width:30%;">本地音频内嵌（已格式清洗）</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr>
                          <td><strong>单曲名</strong></td>
                          <td>
                            <div class="tri-pick-cell">
                              <div class="tri-pick-val">${escapeHtml(s.name)}</div>
                              <button type="button" class="tri-pick-btn${d.name === s.name ? " active" : ""}" data-pick-title="ncm">${d.name === s.name ? "✓ 当前" : "选用"}</button>
                            </div>
                          </td>
                          <td class="${cmpCls(refTitleCmp)}">
                            ${
                              refTitle
                                ? `<div class="tri-pick-cell">
                                     <div class="tri-pick-val">${escapeHtml(refTitle)}</div>
                                     <button type="button" class="tri-pick-btn${d.name === refTitle ? " active" : ""}" data-pick-title="ref">${d.name === refTitle ? "✓ 当前" : "选用"}</button>
                                   </div>`
                                : `<span style="color:#94a3b8;">无对应参考曲目</span>`
                            }
                          </td>
                          <td class="${cmpCls(locTitleCmp)}">
                            ${
                              locTitle
                                ? `<div class="tri-pick-cell">
                                     <div class="tri-pick-val">${escapeHtml(locTitle)}<div class="tri-pick-sub">来源：${escapeHtml(localClean.titleSource)}</div></div>
                                     <button type="button" class="tri-pick-btn${d.name === locTitle ? " active" : ""}" data-pick-title="local">${d.name === locTitle ? "✓ 当前" : "选用"}</button>
                                   </div>`
                                : `<span style="color:#94a3b8;">未配对本地音频</span>`
                            }
                          </td>
                        </tr>
                        <tr>
                          <td><strong>单曲艺人</strong></td>
                          <td>
                            <div class="tri-pick-cell">
                              <div class="tri-pick-val">${escapeHtml(origArtistsText || "-")}</div>
                              <button type="button" class="tri-pick-btn${curArtistsText === origArtistsText ? " active" : ""}" data-pick-art="ncm">${curArtistsText === origArtistsText ? "✓ 当前" : "选用"}</button>
                            </div>
                          </td>
                          <td class="${cmpCls(refArtCmp)}">
                            ${
                              refArtistsArr.length
                                ? `<div class="tri-pick-cell">
                                     <div class="tri-pick-val">${escapeHtml(refArtistsText)}</div>
                                     <button type="button" class="tri-pick-btn" data-pick-art="ref">选用</button>
                                   </div>`
                                : `<span style="color:#94a3b8;">无参考艺人信息</span>`
                            }
                          </td>
                          <td class="${cmpCls(locArtCmp)}">
                            ${
                              locArtistsArr.length
                                ? `<div class="tri-pick-cell">
                                     <div class="tri-pick-val">${escapeHtml(locArtistsText)}<div class="tri-pick-sub">来源：${escapeHtml(localClean.artistSource)}</div></div>
                                     <button type="button" class="tri-pick-btn" data-pick-art="local">选用</button>
                                   </div>`
                                : `<span style="color:#94a3b8;">无本地内嵌艺人</span>`
                            }
                          </td>
                        </tr>
                        <tr>
                          <td><strong>时长</strong><div class="tri-pick-sub">只读不可编辑</div></td>
                          <td><strong>${Eng.fmtDuration(s.durationSec)}</strong></td>
                          <td class="${cmpCls(refDurCmp)}">
                            ${refDurSec ? `<strong>${Eng.fmtDuration(refDurSec)}</strong>${s.durationSec > 0 ? ` <span class="tri-pick-sub">(Δ${Math.abs(s.durationSec - refDurSec)}s)</span>` : ""}` : `<span style="color:#94a3b8;">-</span>`}
                          </td>
                          <td class="${locDurCls}">
                            ${
                              boundFile
                                ? `<strong>${Eng.fmtDuration(locDurSec)}</strong>${s.durationSec > 0 && locDurSec > 0 ? ` <span class="tri-pick-sub">(Δ${Math.abs(s.durationSec - locDurSec)}s · ${escapeHtml(boundFile.format)}${boundFile.sampleRate ? ` ${(boundFile.sampleRate / 1000).toFixed(1)}kHz` : ""})</span>` : ""}`
                                : `<span style="color:#94a3b8;">未配对本地音频</span>`
                            }
                          </td>
                        </tr>
                      </tbody>
                    </table>

                    <div class="grid-2" style="margin-top:10px;">
                      <div class="field">
                        <div class="label-row">
                          <label>最终单曲名（可直接微调或点击下方格式化）</label>
                          ${d.name !== s.name ? `<button type="button" class="btn btn-ghost btn-xs sub-reset-title">↺ 还原网易云原名</button>` : ""}
                        </div>
                        <input type="text" class="sub-inp-name" value="${escapeHtml(d.name)}" />
                        <div class="mini-fmt-bar">
                          <span style="font-size:11px;color:#64748b;">单曲格式化：</span>
                          <button type="button" class="btn btn-secondary btn-xs sub-fmt-btn" data-fmt="title_all">① Discogs</button>
                          <button type="button" class="btn btn-secondary btn-xs sub-fmt-btn" data-fmt="title_rym">② RYM</button>
                          <button type="button" class="btn btn-secondary btn-xs sub-fmt-btn" data-fmt="lower">③ 全小写</button>
                          <button type="button" class="btn btn-secondary btn-xs sub-fmt-btn" data-fmt="upper">④ 全大写</button>
                          <button type="button" class="btn btn-secondary btn-xs sub-fmt-btn" data-fmt="punct">标点修整</button>
                        </div>
                      </div>
                      <div class="field">
                        <div class="label-row">
                          <label>最终单曲艺人</label>
                          <button type="button" class="btn btn-secondary btn-xs sub-add-main-art">🔍 搜索并添加艺人</button>
                        </div>
                        <div class="chip-input-box">
                          ${songArtistChipsHtml || `<span class="picker-placeholder">暂无艺人</span>`}
                        </div>
                      </div>
                    </div>
                  </div>

                  <!-- Level-1 Block B: Local Audio & High-Frequency Fields (语种 / 副标题 / 翻译名) -->
                  <div class="song-sub-section">
                    <div class="grid-2">
                      <div class="field">
                        <div class="label-row"><label>更换本地音频（换源）</label></div>
                        <select class="sub-sel-file">${fileOptionsHtml(d.localFileId)}</select>
                        ${boundFile && boundFile.oversized ? `<div style="margin-top:5px;font-size:11.5px;color:#dc2626;font-weight:600;">⛔ 该音频大小 ${Eng.formatBytes(boundFile.size)} 超过网易云 500MB 硬性上限，请先剪切/压缩音频或改为「-- 不更换音频 --」</div>` : ""}
                        ${boundFile && !boundFile.isNcmSupported ? `<div style="margin-top:5px;font-size:11.5px;color:#dc2626;font-weight:600;">⛔ 网易云不支持 .${escapeHtml(boundFile.ext || "")} 格式，仅支持 FLAC / WAV / APE / MP3 / M4A</div>` : ""}
                      </div>
                      <div class="field">
                        <div class="label-row"><label>音频问题类型（换源原因）</label></div>
                        <select class="sub-sel-err">
                          ${Eng.AUDIO_ERROR_OPTIONS.map((o) => `<option value="${o.value}"${o.value === Number(d.audioErrorType) ? " selected" : ""}>${o.label}</option>`).join("")}
                        </select>
                      </div>
                    </div>
                    <div class="grid-3" style="margin-top:10px;">
                      <div class="field">
                        <div class="label-row"><label>语种（官方 222 项，可多选）</label></div>
                        <div class="picker-display sub-btn-lang" tabindex="0">
                          <span class="picker-tags">${langChipsHtml}</span>
                          <span class="picker-caret">▾</span>
                        </div>
                      </div>
                      <div class="field">
                        <div class="label-row"><label>副标题（多个用 ; 分隔）</label></div>
                        <input type="text" class="sub-inp-subtitle" value="${escapeHtml(d.subTitle)}" placeholder="留空不改" />
                      </div>
                      <div class="field">
                        <div class="label-row"><label>翻译名</label></div>
                        <input type="text" class="sub-inp-trans" value="${escapeHtml(d.transName)}" placeholder="留空不改" />
                      </div>
                    </div>
                  </div>

                  <!-- Level-1 Block C: Per-Track Independent Revision Templates + Source & Notes -->
                  <div class="tpl-box">
                    <div class="row" style="justify-content:space-between;">
                      <strong style="font-size:12px;color:#0f172a;">📝 本首单曲独立修订说明（${tplCfg.target === "source_after_link" ? "模板追加在资料来源链接后" : "模板写入补充备注"}）</strong>
                      <div class="row" style="gap:6px;">
                        <span class="sub-hint">${d.revAutoSync ? "自动同步本首改动" : "已手动调整"}</span>
                        <button type="button" class="btn btn-ghost btn-xs sub-tpl-auto-btn">↺ 按改动自动生成</button>
                      </div>
                    </div>
                    <div class="tpl-toggles">
                      <label class="tpl-chk-pill${d.tpl.replaceAudio ? " checked" : ""}">
                        <input type="checkbox" class="sub-tpl-chk" data-tpl-key="replaceAudio" ${d.tpl.replaceAudio ? "checked" : ""} /> 换源模板
                      </label>
                      <label class="tpl-chk-pill${d.tpl.linkArtist ? " checked" : ""}">
                        <input type="checkbox" class="sub-tpl-chk" data-tpl-key="linkArtist" ${d.tpl.linkArtist ? "checked" : ""} /> 艺人关联模板
                      </label>
                      <label class="tpl-chk-pill${d.tpl.correctInfo ? " checked" : ""}">
                        <input type="checkbox" class="sub-tpl-chk" data-tpl-key="correctInfo" ${d.tpl.correctInfo ? "checked" : ""} /> 更正信息模板
                      </label>
                      <span class="sub-hint">拼贴预览：<strong>${escapeHtml(composedTrackTpl || "（未勾选模板）")}</strong></span>
                    </div>
                    ${
                      d.tpl.correctInfo
                        ? `<div class="tpl-items-bar">
                             <span style="font-size:11px;color:#475569;font-weight:600;">更正条目（可多选拼贴）：</span>
                             ${Eng.TRACK_CORRECTION_ITEMS.map((item) => {
                               const on = (d.tpl.correctItems || []).includes(item);
                               return `<button type="button" class="tpl-item-chip${on ? " active" : ""}" data-sub-tpl-item="${escapeHtml(item)}">${escapeHtml(item)}</button>`;
                             }).join("")}
                           </div>`
                        : ""
                    }
                    <div class="grid-2">
                      <div class="field">
                        <div class="label-row"><label>本首资料来源</label></div>
                        <textarea class="sub-inp-source" rows="2" placeholder="自动继承默认参考链接，可针对本首独立编辑">${escapeHtml(d.sourceText || "")}</textarea>
                      </div>
                      <div class="field">
                        <div class="label-row"><label>本首补充备注</label></div>
                        <textarea class="sub-inp-notes" rows="2" placeholder="本首单曲的独立审核备注">${escapeHtml(d.notesText || "")}</textarea>
                      </div>
                    </div>
                  </div>

                  <!-- Level-2 Collapsible Low-Frequency Fields -->
                  <div>
                    <button type="button" class="sub-sec2-toggle">
                      ${d.expandedMore ? "▾ 收起更多低频字段" : "▸ 展开更多低频字段"}（发行时间 / 原翻唱 / 作词 / 作曲 / 编曲${lowFreqCount ? ` · 已改 ${lowFreqCount} 项` : ""}）
                    </button>
                    ${
                      d.expandedMore
                        ? `<div class="sub-sec2-body">
                             <div class="grid-2">
                               <div class="field">
                                 <div class="label-row"><label>发行时间 (YYYY-MM-DD)</label></div>
                                 <input type="text" class="sub-inp-date" value="${escapeHtml(d.publishTime)}" placeholder="留空不改" />
                               </div>
                               <div class="field">
                                 <div class="label-row"><label>原/翻唱</label></div>
                                 <select class="sub-sel-origcover">
                                   ${Eng.ORIGINAL_COVER_OPTIONS.map((o) => `<option value="${o.value}"${o.value === Number(d.originalCover) ? " selected" : ""}>${o.label}</option>`).join("")}
                                 </select>
                               </div>
                             </div>
                             <div class="grid-3" style="margin-top:10px;">
                               ${[
                                 ["lyricArtists", "作词"],
                                 ["composeArtists", "作曲"],
                                 ["arrangeArtists", "编曲"],
                               ]
                                 .map(([fKey, fLabel]) => {
                                   const arr = d[fKey] || [];
                                   return `<div class="field">
                                     <div class="label-row">
                                       <label>${fLabel}（留空不改）</label>
                                       <button type="button" class="btn btn-ghost btn-xs sub-add-art" data-field="${fKey}">＋ 添加${fLabel}</button>
                                     </div>
                                     <div class="chip-input-box">
                                       ${
                                         arr.length
                                           ? arr
                                               .map(
                                                 (a, i) => `<span class="artist-chip${a.unlinked ? " unlinked" : ""}">${escapeHtml(a.ncm_name || a.name)}<button type="button" class="sub-rm-art" data-field="${fKey}" data-idx="${i}">✕</button></span>`
                                               )
                                               .join("")
                                           : `<span class="picker-placeholder">留空不改</span>`
                                       }
                                     </div>
                                   </div>`;
                                 })
                                 .join("")}
                             </div>
                           </div>`
                        : ""
                    }
                  </div>
                </div>
              </td>
            </tr>
          `);
        }
      }

      tbody.innerHTML = rowsHtml.join("");

      // Wire main read-only summary rows + Drag-and-Drop Reorder (Aligned with Upload Helper)
      const clearDragIndicators = () => {
        tbody.querySelectorAll("tr").forEach((r) => r.classList.remove("dragging", "drag-over-top", "drag-over-bottom"));
      };
      let dragFromIdx = -1;

      tbody.querySelectorAll("tr[data-song-id]").forEach((tr) => {
        const sid = tr.dataset.songId;
        const rowIdx = parseInt(tr.dataset.songIdx, 10);
        const d = state.songDrafts.get(sid);
        if (!d) return;
        tr.querySelector(".song-chk").addEventListener("change", (ev) => {
          d.checked = ev.target.checked;
          tr.classList.toggle("row-checked", d.checked);
          updateQueueButtons();
        });
        tr.querySelector(".song-expand-btn").addEventListener("click", () => {
          d.expanded = !d.expanded;
          renderSongTable();
        });

        const handleEl = tr.querySelector(".drag-handle");
        if (handleEl) {
          const enableDrag = () => { tr.draggable = true; };
          const disableDrag = () => { if (dragFromIdx < 0) tr.draggable = false; };
          handleEl.addEventListener("pointerdown", enableDrag);
          handleEl.addEventListener("mousedown", enableDrag);
          handleEl.addEventListener("pointerup", disableDrag);
        }
        tr.addEventListener("dragstart", (e) => {
          dragFromIdx = rowIdx;
          state.draggingSongIdx = rowIdx;
          hideTrackSplitOverlay();
          tr.classList.add("dragging");
          if (e.dataTransfer) {
            e.dataTransfer.effectAllowed = "move";
            try { e.dataTransfer.setData("text/plain", String(rowIdx)); } catch (_) {}
          }
        });
        tr.addEventListener("dragover", (e) => {
          if (dragFromIdx < 0 || dragFromIdx === rowIdx) return;
          e.preventDefault();
          if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
          const rect = tr.getBoundingClientRect();
          const placeAfter = e.clientY > rect.top + rect.height / 2;
          tbody.querySelectorAll("tr[data-song-id]").forEach((r) => {
            if (r !== tr) r.classList.remove("drag-over-top", "drag-over-bottom");
          });
          tr.classList.toggle("drag-over-top", !placeAfter);
          tr.classList.toggle("drag-over-bottom", placeAfter);
        });
        tr.addEventListener("dragleave", () => {
          tr.classList.remove("drag-over-top", "drag-over-bottom");
        });
        tr.addEventListener("drop", (e) => {
          e.preventDefault();
          const fromIdx = dragFromIdx;
          dragFromIdx = -1;
          state.draggingSongIdx = -1;
          tr.draggable = false;
          clearDragIndicators();
          if (fromIdx < 0 || fromIdx === rowIdx) return;
          const rect = tr.getBoundingClientRect();
          const placeAfter = e.clientY > rect.top + rect.height / 2;
          const insertIdx = Eng.computeDropInsertIndex(fromIdx, rowIdx, placeAfter);
          if (insertIdx === fromIdx) return;
          const targetDisc = parseInt((state.songs[rowIdx] && state.songs[rowIdx].disc) || 1, 10) || 1;
          state.songs = Eng.reorderSongList(state.songs, fromIdx, insertIdx, targetDisc);
          updateAlbumDiffBadges();
          renderSongTable();
        });
        tr.addEventListener("dragend", () => {
          dragFromIdx = -1;
          state.draggingSongIdx = -1;
          tr.draggable = false;
          clearDragIndicators();
        });
      });

      // Wire Level-1 & Level-2 expanded drawers
      tbody.querySelectorAll("tr[data-song-sub]").forEach((tr) => {
        const sid = tr.dataset.songSub;
        const d = state.songDrafts.get(sid);
        const origS = state.songs.find((x) => x.songId === sid);
        if (!d || !origS) return;
        const refT = refAlignedMap.get(String(sid)) || null;
        const boundFile = d.localFileId ? state.localFileMap.get(d.localFileId) : null;
        const localClean = boundFile ? Eng.cleanLocalAudioMetadata(boundFile, cleanCtx) : null;

        // 3-Way Title Pick Buttons
        tr.querySelectorAll("button[data-pick-title]").forEach((btn) => {
          btn.addEventListener("click", () => {
            const src = btn.dataset.pickTitle;
            if (src === "ncm") d.name = origS.name;
            else if (src === "ref" && refT && refT.title) d.name = refT.title;
            else if (src === "local" && localClean && localClean.cleanTitle) d.name = localClean.cleanTitle;
            d._orig_title = d.name;
            d._format_source_title = null;
            if (d.name.trim() !== origS.name.trim()) d.checked = true;
            syncTrackRevision(origS, d, false);
            renderSongTable();
          });
        });

        // 3-Way Artist Pick Buttons
        tr.querySelectorAll("button[data-pick-art]").forEach((btn) => {
          btn.addEventListener("click", () => {
            const src = btn.dataset.pickArt;
            if (src === "ncm") {
              d.artists = origS.artists.map((a) => ({ ...a }));
            } else if (src === "ref") {
              const arr =
                refT && Array.isArray(refT.artists) && refT.artists.length
                  ? refT.artists
                  : refCand && Array.isArray(refCand.artists)
                  ? refCand.artists
                  : [];
              if (arr.length) d.artists = resolveArtistNamesToBindings(arr, origS.artists);
            } else if (src === "local" && localClean && localClean.cleanArtists.length) {
              d.artists = resolveArtistNamesToBindings(localClean.cleanArtists, origS.artists);
            }
            d.checked = true;
            syncTrackRevision(origS, d, false);
            renderSongTable();
          });
        });

        // Editable Track Title + Inline Format Buttons
        const nameInp = tr.querySelector(".sub-inp-name");
        nameInp.addEventListener("input", (ev) => {
          d.name = ev.target.value;
          d._orig_title = d.name;
          d._format_source_title = null;
          resetFmtDone("tracks");
          if (d.name.trim() !== origS.name.trim()) d.checked = true;
          syncTrackRevision(origS, d, false);
          updateQueueButtons();
          refreshFormatNormCard();
          refreshCandidatePickStates();
        });
        nameInp.addEventListener("blur", () => renderSongTable());

        const resetTitleBtn = tr.querySelector(".sub-reset-title");
        if (resetTitleBtn) {
          resetTitleBtn.addEventListener("click", () => {
            d.name = origS.name;
            d._orig_title = origS.name;
            d._format_source_title = null;
            syncTrackRevision(origS, d, false);
            renderSongTable();
          });
        }
        tr.querySelectorAll(".sub-fmt-btn").forEach((btn) => {
          btn.addEventListener("click", () => {
            const mode = btn.dataset.fmt;
            const upperOpts = Eng.buildUpperWordOpts(state.settings);
            if (mode === "punct") {
              d.name = Eng.convertCjkHalfwidthPunctuation(Eng.convertWesternFullwidthPunctuation(d.name));
            } else {
              if (typeof d._orig_title !== "string") d._orig_title = d.name;
              const base = typeof d._format_source_title === "string" ? d._format_source_title : d._orig_title;
              d.name = Eng.formatTrackTitle(base, mode, upperOpts);
            }
            if (d.name.trim() !== origS.name.trim()) d.checked = true;
            syncTrackRevision(origS, d, false);
            renderSongTable();
          });
        });

        // Main Track Artists
        tr.querySelector(".sub-add-main-art").addEventListener("click", () => {
          openArtistModal({ scope: "song", songId: sid, field: "artists" }, "");
        });
        tr.querySelectorAll(".sub-edit-main-art").forEach((btn) => {
          btn.addEventListener("click", () => {
            const idx = Number(btn.dataset.idx);
            openArtistModal({ scope: "song-edit", songId: sid, field: "artists", index: idx }, (d.artists[idx] && d.artists[idx].name) || "");
          });
        });
        tr.querySelectorAll(".sub-rm-main-art").forEach((btn) => {
          btn.addEventListener("click", () => {
            d.artists.splice(Number(btn.dataset.idx), 1);
            d.checked = true;
            syncTrackRevision(origS, d, false);
            renderSongTable();
          });
        });

        // Local Audio & Error Reason
        tr.querySelector(".sub-sel-file").addEventListener("change", (ev) => {
          const fid = ev.target.value;
          const lf = fid ? state.localFileMap.get(fid) : null;
          d.localFileId = fid;
          d.replaceAudio = !!fid;
          if (fid && lf && !lf.oversized && lf.isNcmSupported) d.checked = true;
          syncTrackRevision(origS, d, false);
          renderDiagBar();
          renderSongTable();
        });
        tr.querySelector(".sub-sel-err").addEventListener("change", (ev) => {
          d.audioErrorType = Number(ev.target.value) || 2;
        });

        // Level-1 High-Frequency Fields
        tr.querySelector(".sub-btn-lang").addEventListener("click", () => {
          openLangModal({ scope: "song", songId: sid }, d.languages.slice());
        });
        tr.querySelector(".sub-inp-subtitle").addEventListener("input", (ev) => {
          d.subTitle = ev.target.value;
          if (d.subTitle.trim()) d.checked = true;
          syncTrackRevision(origS, d, false);
          updateQueueButtons();
        });
        tr.querySelector(".sub-inp-subtitle").addEventListener("blur", () => renderSongTable());
        tr.querySelector(".sub-inp-trans").addEventListener("input", (ev) => {
          d.transName = ev.target.value;
          if (d.transName.trim()) d.checked = true;
          syncTrackRevision(origS, d, false);
          updateQueueButtons();
        });
        tr.querySelector(".sub-inp-trans").addEventListener("blur", () => renderSongTable());

        // Per-Track Revision Templates + Independent Source / Notes
        tr.querySelector(".sub-tpl-auto-btn").addEventListener("click", () => {
          syncTrackRevision(origS, d, true);
          renderSongTable();
        });
        tr.querySelectorAll(".sub-tpl-chk").forEach((cb) => {
          cb.addEventListener("change", () => {
            d.revAutoSync = false;
            d.customSourceOverride = false;
            d.customNotesOverride = false;
            d.tpl[cb.dataset.tplKey] = cb.checked;
            if (cb.dataset.tplKey === "correctInfo" && cb.checked && (!d.tpl.correctItems || !d.tpl.correctItems.length)) {
              d.tpl.correctItems = ["曲目名称"];
            }
            syncTrackRevision(origS, d, false);
            renderSongTable();
          });
        });
        tr.querySelectorAll("button[data-sub-tpl-item]").forEach((btn) => {
          btn.addEventListener("click", () => {
            d.revAutoSync = false;
            d.customSourceOverride = false;
            d.customNotesOverride = false;
            const it = btn.dataset.subTplItem;
            const list = d.tpl.correctItems || (d.tpl.correctItems = []);
            if (list.includes(it)) d.tpl.correctItems = list.filter((x) => x !== it);
            else list.push(it);
            syncTrackRevision(origS, d, false);
            renderSongTable();
          });
        });
        tr.querySelector(".sub-inp-source").addEventListener("input", (ev) => {
          d.customSourceOverride = true;
          d.sourceText = ev.target.value;
        });
        tr.querySelector(".sub-inp-notes").addEventListener("input", (ev) => {
          d.customNotesOverride = true;
          d.notesText = ev.target.value;
        });

        // Level-2 Low-Frequency Toggle & Fields
        tr.querySelector(".sub-sec2-toggle").addEventListener("click", () => {
          d.expandedMore = !d.expandedMore;
          renderSongTable();
        });
        const dateInp = tr.querySelector(".sub-inp-date");
        if (dateInp) {
          dateInp.addEventListener("input", (ev) => {
            d.publishTime = ev.target.value;
            if (d.publishTime.trim()) d.checked = true;
            syncTrackRevision(origS, d, false);
            updateQueueButtons();
          });
          dateInp.addEventListener("blur", () => renderSongTable());
        }
        const origCovSel = tr.querySelector(".sub-sel-origcover");
        if (origCovSel) {
          origCovSel.addEventListener("change", (ev) => {
            d.originalCover = Number(ev.target.value) || 0;
            if (d.originalCover > 0) d.checked = true;
            syncTrackRevision(origS, d, false);
            renderSongTable();
          });
        }
        tr.querySelectorAll(".sub-add-art").forEach((btn) => {
          btn.addEventListener("click", () => {
            openArtistModal({ scope: "song", songId: sid, field: btn.dataset.field }, "");
          });
        });
        tr.querySelectorAll(".sub-rm-art").forEach((btn) => {
          btn.addEventListener("click", () => {
            const fKey = btn.dataset.field;
            const idx = Number(btn.dataset.idx);
            if (Array.isArray(d[fKey])) d[fKey].splice(idx, 1);
            d.checked = true;
            syncTrackRevision(origS, d, false);
            renderSongTable();
          });
        });
      });

      updateQueueButtons();
      refreshFormatNormCard();
      refreshCandidatePickStates();
    }

    function computeCandidateAppliedState(c) {
      if (!c) {
        return { title: false, artists: false, release_date: false, company: false, type: false, tracks: false, url: false };
      }
      const d = state.albumDraft;
      const normType = Eng.normalizeAlbumType(c.albumType || "专辑");

      const titleApplied = !!c.title && String(d.name || "").trim() === String(c.title).trim();

      const candArts = Eng.splitRawArtistNames(c.artists || []);
      const draftArts = Array.isArray(d.artists) ? d.artists : [];
      const artistsApplied =
        candArts.length > 0 &&
        draftArts.length === candArts.length &&
        candArts.every((cn, i) => {
          const da = draftArts[i];
          if (!da) return false;
          const cLow = cn.trim().toLowerCase();
          return (
            String(da.name || "").trim().toLowerCase() === cLow ||
            String(da.ncm_name || "").trim().toLowerCase() === cLow
          );
        });

      const dateApplied =
        !!c.releaseDate &&
        String(d.publishTime || "").trim() !== "" &&
        Eng.normalizeDateStr(d.publishTime) === Eng.normalizeDateStr(c.releaseDate);

      const companyApplied = !!c.company && String(d.company || "").trim() === String(c.company).trim();

      const typeApplied = !!c.albumType && String(d.type || "").trim() === normType;

      let tracksApplied = false;
      const baseSongs = state.origSongs.length ? state.origSongs : state.songs;
      if (Array.isArray(c.tracks) && c.tracks.length && state.songs.length) {
        const origTrkCmp = Eng.compareCandidateTracksWithNcm(baseSongs, c.tracks);
        const aligned = Eng.alignReferenceTracksToNcmSongs(state.songs, c.tracks);
        let checkedPairs = 0;
        let allTitlesMatched = true;
        for (const s of state.songs) {
          const refT = aligned.get(String(s.songId));
          if (!refT || !refT.title) continue;
          checkedPairs++;
          const sd = state.songDrafts.get(String(s.songId));
          if (!sd || String(sd.name || "").trim() !== String(refT.title).trim()) {
            allTitlesMatched = false;
            break;
          }
        }
        if (origTrkCmp.diffCount === 0 && origTrkCmp.orderDiffCount > 0) {
          const curTrkCmp = Eng.compareCandidateTracksWithNcm(state.songs, c.tracks);
          tracksApplied = checkedPairs > 0 && allTitlesMatched && curTrkCmp.orderDiffCount === 0;
        } else {
          tracksApplied = checkedPairs > 0 && allTitlesMatched;
        }
      }

      const curLinks = String(state.globalSourceLinks || "")
        .split(/\r?\n/)
        .map((x) => x.trim())
        .filter(Boolean);
      const urlApplied = !!(c.url && curLinks.includes(String(c.url).trim()));

      return {
        title: titleApplied,
        artists: artistsApplied,
        release_date: dateApplied,
        company: companyApplied,
        type: typeApplied,
        tracks: tracksApplied,
        url: urlApplied,
      };
    }

    function refreshCandidatePickStates() {
      const body = $("refCandBody");
      if (!body || !state.candidates.length) return;
      body.querySelectorAll("tr[data-cand-idx]").forEach((tr) => {
        const idx = Number(tr.dataset.candIdx);
        const c = state.candidates[idx];
        if (!c) return;
        const applied = computeCandidateAppliedState(c);
        tr.querySelectorAll("button[data-use]").forEach((btn) => {
          const field = btn.dataset.use;
          const isOn = !!applied[field];
          btn.classList.toggle("applied", isOn);
          if (field === "url") {
            btn.textContent = isOn ? "✓ 已设" : "设为来源";
            btn.title = isOn ? "已设为默认参考资料链接（更改链接或改选其他源后自动取消）" : "设为默认参考资料链接（单条替换）";
          } else {
            btn.textContent = isOn ? "✓" : "选";
            btn.title = isOn ? "已选用此项（修改表单或改选其他源后自动取消）" : btn.dataset.origTitle || "仅选用此字段";
          }
        });
        const btnRef = tr.querySelector("button[data-set-ref]");
        if (btnRef) {
          const isSel = idx === state.selectedRefIdx;
          btnRef.classList.toggle("active", isSel);
          btnRef.textContent = isSel ? "✓ 对比中" : "仅作对比";
          btnRef.title = isSel
            ? "当前已作为下方单曲三源对比的参考源（仅展示对比，不覆盖表单）"
            : "不覆盖表单，仅切换为下方单曲三源对比的参考源";
        }
      });
    }

    function renderCandidates() {
      const wrap = $("refCandTableWrap");
      const legend = $("refCandLegend");
      const body = $("refCandBody");
      $("refCountPill").textContent = state.candidates.length ? `找到 ${state.candidates.length} 条参考` : "暂无结果";
      renderAlbumDescQuoteMenu();
      syncActiveRefSourceSelector();

      if (!state.candidates.length) {
        if (wrap) wrap.classList.add("hidden");
        if (legend) legend.classList.add("hidden");
        if (body) body.innerHTML = "";
        return;
      }

      wrap.classList.remove("hidden");
      legend.classList.remove("hidden");
      const orig = state.origAlbum || { name: "", artists: [], publishTime: "", company: "", type: "专辑", songs: [] };
      const origArtText = (orig.artists || []).map((a) => a.name).join(" / ");
      const cmpCls = (st) => (st === "same" ? "cmp-same" : st === "diff" ? "cmp-diff" : "");
      const cellWithUse = (valHtml, field, cmpStatus, isApplied = false, enabled = true, title = "仅选用此字段", nowrap = false) => {
        const rightHtml =
          cmpStatus === "same"
            ? `<span class="cmp-same-check" title="与网易云当前内容一致">✓</span>`
            : enabled
            ? `<button type="button" class="field-use-btn field-pick-btn${isApplied ? " applied" : ""}" data-use="${field}" data-orig-title="${escapeHtml(title)}" title="${escapeHtml(isApplied ? "已选用此项（修改表单或改选其他源后自动取消）" : title)}">${isApplied ? "✓" : "选"}</button>`
            : "";
        return `<div class="cand-cell${nowrap ? " nowrap" : ""}"><div class="cand-cell-val${nowrap ? " cand-nowrap" : ""}">${valHtml}</div>${rightHtml}</div>`;
      };

      const rows = [];
      // Pinned baseline row showing current NetEase album with expandable tracklist!
      const baseSongs = state.origSongs.length ? state.origSongs : state.songs;
      const baseExpanded = !!state.ncmBaselineTracksExpanded;
      const baseTracksCell = baseSongs.length
        ? `<div class="cand-cell nowrap">
             <span class="cand-cell-val cand-nowrap">${baseSongs.length} 首</span>
             <button type="button" class="field-use-btn field-toggle-btn${baseExpanded ? " active" : ""}" data-toggle-ncm-tracks="1">${baseExpanded ? "收起 ▴" : "展开 ▾"}</button>
           </div>`
        : `<span style="color:#94a3b8;">0 首</span>`;
      rows.push(`
        <tr class="baseline-row">
          <td><strong>🎵 网易云当前页</strong><div style="font-size:11px;font-weight:500;color:#0369a1;">对照基准</div></td>
          <td>${escapeHtml(orig.name || "-")}</td>
          <td>${escapeHtml(origArtText || "-")}</td>
          <td class="cand-nowrap">${escapeHtml(orig.publishTime || "-")}</td>
          <td>${escapeHtml(orig.company || "-")}</td>
          <td class="cand-nowrap">${escapeHtml(orig.type || "-")}</td>
          <td class="cand-nowrap">${baseTracksCell}</td>
          <td class="cand-center-cell"><a href="https://music.163.com/#/album?id=${escapeHtml(albumId)}" target="_blank" rel="noopener">查看 ↗</a></td>
        </tr>
      `);
      if (baseExpanded && baseSongs.length > 0) {
        const baseSubRows = baseSongs
          .map((s) => {
            const st = s.status || {};
            const qCls = !st.playable ? "red" : st.needsUpgrade ? "amber" : "green";
            const artTxt = (s.artists || []).map((a) => a.name).join(" / ") || "-";
            return `<tr>
              <td class="cand-nowrap">${s.disc || 1}-${String(s.trackNo || 1).padStart(2, "0")}</td>
              <td>${escapeHtml(artTxt)}</td>
              <td>${escapeHtml(s.name || "-")}</td>
              <td class="cand-nowrap"><span class="pill ${qCls}" style="font-size:10.5px;">${escapeHtml(st.qualityLabel || "-")}</span> <span class="pill ${st.isOfficialCopyright ? "blue" : "purple"}" style="font-size:10.5px;">${escapeHtml(st.sourceLabel || "-")}</span></td>
              <td class="cand-nowrap">${Eng.fmtDuration(s.durationSec)}</td>
            </tr>`;
          })
          .join("");
        rows.push(`
          <tr class="cand-tracks-row">
            <td colspan="8">
              <div class="cand-tracks-box">
                <div class="cand-tracks-head">
                  <span>🎵 网易云当前页曲目明细（共 ${baseSongs.length} 首）</span>
                </div>
                <div class="cand-tracks-scroll">
                  <table class="cand-tracks-table">
                    <thead><tr><th style="width:68px;">曲序</th><th style="width:24%;">单曲艺人</th><th>单曲名称</th><th style="width:140px;">音质 / 状态</th><th style="width:70px;">时长</th></tr></thead>
                    <tbody>${baseSubRows}</tbody>
                  </table>
                </div>
              </div>
            </td>
          </tr>
        `);
      }

      state.candidates.forEach((c, idx) => {
        const trackCount = (c.tracks || []).length;
        const isExpanded = state.expandedCandTracks.has(idx);
        const isSelected = idx === state.selectedRefIdx;
        const normType = Eng.normalizeAlbumType(c.albumType || "专辑");

        const titleCmp = Eng.compareFieldValue(orig.name, c.title, "text");
        const artCmp = Eng.compareFieldValue(orig.artists, c.artists, "artists");
        const dateCmp = Eng.compareFieldValue(orig.publishTime, c.releaseDate, "date");
        const compCmp = Eng.compareFieldValue(orig.company, c.company, "text");
        const typeCmp = Eng.compareFieldValue(orig.type, normType, "type");
        const trkCmpInfo = Eng.compareCandidateTracksWithNcm(baseSongs, c.tracks || []);
        const applied = computeCandidateAppliedState(c);

        const covBadge = c.coverUrl
          ? `<span class="cand-cover-badge" data-cover-url="${escapeHtml(c.coverUrl)}" data-cover-label="${escapeHtml(c.platform + (c.editionNote ? ` · ${c.editionNote}` : ""))}" title="悬浮查看高清封面">查看封面</span>`
          : "";
        const tracksUseTitle =
          trkCmpInfo.diffCount === 0 && trkCmpInfo.orderDiffCount > 0
            ? "按此参考源对齐曲序与分碟，并设为三源对比参考源"
            : "将此参考源曲目名覆写到下方单曲草稿，并设为三源对比参考源";
        const tracksUseOrCheck =
          trkCmpInfo.status === "same"
            ? `<span style="display:inline-flex;width:26px;justify-content:center;"><span class="cmp-same-check" title="曲目名称与曲序均与网易云一致">✓</span></span>`
            : `<button type="button" class="field-use-btn field-pick-btn${applied.tracks ? " applied" : ""}" data-use="tracks" data-orig-title="${escapeHtml(tracksUseTitle)}" title="${escapeHtml(applied.tracks ? "已选用此项（修改单曲或改选其他源后自动取消）" : tracksUseTitle)}">${applied.tracks ? "✓" : "选"}</button>`;
        const tracksCellHtml = trackCount
          ? `<div class="cand-cell nowrap">
               <span class="cand-cell-val cand-nowrap">${trackCount} 首${trkCmpInfo.diffCount > 0 ? `<div style="font-size:10.5px;color:#b45309;">${trkCmpInfo.diffCount} 首名异</div>` : ""}${trkCmpInfo.orderDiffCount > 0 ? `<div style="font-size:10.5px;color:#1d4ed8;">曲序/分碟不同</div>` : ""}</span>
               <div class="cand-tracks-actions">
                 <div class="cand-tracks-actions-top">
                   <button type="button" class="field-use-btn field-ref-btn${isSelected ? " active" : ""}" data-set-ref="${idx}" title="${isSelected ? "当前已作为下方单曲三源对比的参考源（仅展示对比，不覆盖表单）" : "不覆盖表单，仅切换为下方单曲三源对比的参考源"}">${isSelected ? "✓ 对比中" : "仅作对比"}</button>
                   ${tracksUseOrCheck}
                 </div>
                 <button type="button" class="field-use-btn field-toggle-btn${isExpanded ? " active" : ""}" data-toggle-tracks="${idx}">${isExpanded ? "收起 ▴" : "展开 ▾"}</button>
               </div>
             </div>`
          : `<span style="color:#94a3b8;">0 首</span>`;
        const linkCellHtml = c.url
          ? `<div class="cand-link-stack"><a href="${escapeHtml(c.url)}" target="_blank" rel="noopener">查看 ↗</a><button type="button" class="field-use-btn field-source-btn${applied.url ? " applied" : ""}" data-use="url" title="${applied.url ? "已设为默认参考资料链接（更改链接或改选其他源后自动取消）" : "设为默认参考资料链接（单条替换）"}">${applied.url ? "✓ 已设" : "设为来源"}</button></div>`
          : `<span style="color:#94a3b8;">-</span>`;

        rows.push(`
          <tr class="${isSelected ? "selected-row" : ""}" data-cand-idx="${idx}">
            <td>
              <div class="cand-plat-head"><strong>${escapeHtml(c.platform)}</strong>${covBadge}${isSelected ? `<span class="pill blue" style="font-size:10px;padding:0 6px;">当前对比源</span>` : ""}</div>
              <div style="font-size:11px;color:#64748b;margin-top:2px;">${escapeHtml(c.editionNote || "")}</div>
            </td>
            <td class="${cmpCls(titleCmp)}">${cellWithUse(escapeHtml(c.title || "-"), "title", titleCmp, applied.title, !!c.title)}</td>
            <td class="${cmpCls(artCmp)}">${cellWithUse(escapeHtml((c.artists || []).join(" / ") || "-"), "artists", artCmp, applied.artists, !!(c.artists && c.artists.length))}</td>
            <td class="cand-nowrap ${cmpCls(dateCmp)}">${cellWithUse(escapeHtml(c.releaseDate || "-"), "release_date", dateCmp, applied.release_date, !!c.releaseDate, "仅选用此发行日期", true)}</td>
            <td class="${cmpCls(compCmp)}">${cellWithUse(escapeHtml(c.company || "-"), "company", compCmp, applied.company, !!c.company)}</td>
            <td class="cand-nowrap ${cmpCls(typeCmp)}">${cellWithUse(escapeHtml(normType), "type", typeCmp, applied.type, !!c.albumType, "仅选用此专辑类型", true)}</td>
            <td class="cand-nowrap ${cmpCls(trkCmpInfo.status)}">${tracksCellHtml}</td>
            <td class="cand-nowrap cand-center-cell">${linkCellHtml}</td>
          </tr>
        `);

        if (isExpanded && trackCount > 0) {
          const fallbackArt = (c.artists || []).join(" / ") || "-";
          const subRows = (c.tracks || [])
            .map((t, ti) => {
              const matchedSong = state.songs.find((s) => trkCmpInfo.alignedMap.get(String(s.songId)) === t) || state.songs[ti] || null;
              const tArt = t.artists && t.artists.length ? t.artists.join(" / ") : fallbackArt;
              const nCmp = matchedSong ? Eng.compareFieldValue(matchedSong.name, t.title, "text") : "diff";
              const aCmp = matchedSong ? Eng.compareFieldValue(matchedSong.artists, t.artists && t.artists.length ? t.artists : c.artists, "artists") : "empty";
              const dCmp = matchedSong ? Eng.compareFieldValue(matchedSong.durationSec, t.durationSec, "duration") : "empty";
              return `<tr>
                <td class="cand-nowrap">${t.disc || 1}-${String(t.trackNo || ti + 1).padStart(2, "0")}</td>
                <td class="${cmpCls(aCmp)}">${escapeHtml(tArt)}</td>
                <td class="${cmpCls(nCmp)}">${escapeHtml(t.title || "-")}${matchedSong && nCmp === "diff" ? `<div style="font-size:10.5px;color:#92400e;">网易云：${escapeHtml(matchedSong.name)}</div>` : ""}</td>
                <td class="cand-nowrap ${cmpCls(dCmp)}">${Eng.fmtDuration(t.durationSec)}</td>
              </tr>`;
            })
            .join("");
          rows.push(`
            <tr class="cand-tracks-row">
              <td colspan="8">
                <div class="cand-tracks-box">
                  <div class="cand-tracks-head">
                    <span>🎵 ${escapeHtml(c.platform)} 曲目明细对比（共 ${trackCount} 首 · 与网易云一致 ${trkCmpInfo.sameCount} 首 · 存在差异 ${trkCmpInfo.diffCount} 首）</span>
                  </div>
                  <div class="cand-tracks-scroll">
                    <table class="cand-tracks-table">
                      <thead><tr><th style="width:68px;">曲序</th><th style="width:26%;">单曲艺人</th><th>单曲名称（绿=一致，黄=差异）</th><th style="width:74px;">时长</th></tr></thead>
                      <tbody>${subRows}</tbody>
                    </table>
                  </div>
                </div>
              </td>
            </tr>
          `);
        }
      });

      body.innerHTML = rows.join("");

      body.querySelectorAll(".cand-cover-badge").forEach((pill) => {
        pill.addEventListener("mouseenter", () => showCoverFloatPreview(pill.dataset.coverUrl, pill.dataset.coverLabel));
        pill.addEventListener("mouseleave", hideCoverFloatPreview);
      });
      body.querySelectorAll("tr[data-cand-idx]").forEach((tr) => {
        const idx = Number(tr.dataset.candIdx);
        tr.querySelectorAll("button[data-use]").forEach((btn) => {
          btn.addEventListener("click", () => applyCandidateField(idx, btn.dataset.use));
        });
      });
      body.querySelectorAll("button[data-toggle-ncm-tracks]").forEach((btn) => {
        btn.addEventListener("click", () => {
          state.ncmBaselineTracksExpanded = !state.ncmBaselineTracksExpanded;
          renderCandidates();
        });
      });
      body.querySelectorAll("button[data-toggle-tracks]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const idx = Number(btn.dataset.toggleTracks);
          if (state.expandedCandTracks.has(idx)) state.expandedCandTracks.delete(idx);
          else state.expandedCandTracks.add(idx);
          renderCandidates();
        });
      });
      body.querySelectorAll("button[data-set-ref]").forEach((btn) => {
        btn.addEventListener("click", () => {
          state.selectedRefIdx = Number(btn.dataset.setRef);
          renderCandidates();
          renderSongTable();
        });
      });
    }

    function setPrimarySourceUrl(url) {
      const cleanUrl = String(url || "").trim();
      if (!cleanUrl) return;
      state.globalSourceLinks = cleanUrl;
      if ($("edGlobalSourceLinks")) $("edGlobalSourceLinks").value = state.globalSourceLinks;
      state.albumRev.customSource = false;
      syncAlbumRevisionFromDiff(null, false);
      state.songs.forEach((s) => {
        const d = state.songDrafts.get(String(s.songId));
        if (d && !d.customSourceOverride) syncTrackRevision(s, d, false);
      });
      refreshCandidatePickStates();
    }

    function applyCandidateField(idx, field) {
      const c = state.candidates[idx];
      if (!c) return;
      if (field === "title" && c.title && !state.lockedMap.albumName) {
        state.albumDraft.name = c.title;
        state.origAlbumTitleForFmt = c.title;
        state.formatSourceAlbumTitle = null;
        resetFmtDone("album");
        renderAlbumForm();
      } else if (field === "artists" && c.artists && c.artists.length && !state.lockedMap.artistIds) {
        state.albumDraft.artists = resolveArtistNamesToBindings(c.artists, (state.origAlbum && state.origAlbum.artists) || []);
        renderAlbumForm();
      } else if (field === "release_date" && c.releaseDate && !state.lockedMap.publishTime) {
        state.albumDraft.publishTime = c.releaseDate;
        renderAlbumForm();
      } else if (field === "company" && c.company && !state.lockedMap.company) {
        state.albumDraft.company = c.company;
        renderAlbumForm();
      } else if (field === "type" && c.albumType && !state.lockedMap.type) {
        state.albumDraft.type = Eng.normalizeAlbumType(c.albumType);
        renderAlbumForm();
      } else if (field === "tracks") {
        state.selectedRefIdx = idx;
        applyCandidate(idx, { tracks: true, url: !state.globalSourceLinks });
        renderCandidates();
      } else if (field === "url" && c.url) {
        setPrimarySourceUrl(c.url);
        renderSongTable();
      }
      refreshCandidatePickStates();
    }

    function applyCandidate(idx, scope = {}) {
      const c = state.candidates[idx];
      if (!c) return;
      state.selectedRefIdx = idx;
      if (scope.url && c.url) setPrimarySourceUrl(c.url);
      if (scope.album) {
        if (c.title && !state.lockedMap.albumName) {
          state.albumDraft.name = c.title;
          state.origAlbumTitleForFmt = c.title;
          state.formatSourceAlbumTitle = null;
          resetFmtDone("album");
        }
        if (scope.artists && c.artists && c.artists.length && !state.lockedMap.artistIds) {
          state.albumDraft.artists = resolveArtistNamesToBindings(c.artists, (state.origAlbum && state.origAlbum.artists) || []);
        }
        if (c.company && !state.lockedMap.company) state.albumDraft.company = c.company;
        if (c.releaseDate && !state.lockedMap.publishTime) state.albumDraft.publishTime = c.releaseDate;
        if (c.albumType && !state.lockedMap.type) state.albumDraft.type = Eng.normalizeAlbumType(c.albumType);
        renderAlbumForm();
      }
      if (scope.cover && c.coverUrl) {
        const existing = state.coverPool.find((x) => x.url === c.coverUrl);
        if (existing) selectCoverItem(existing.id, state.coverMode);
        else {
          const cid = `cov_${c.platform}_${Date.now()}`;
          addCoverToPool({ id: cid, label: `${c.platform} 封面`, url: c.coverUrl, width: c.coverWidth, height: c.coverHeight });
          selectCoverItem(cid, state.coverMode);
        }
      }
      if (scope.tracks && Array.isArray(c.tracks) && c.tracks.length) {
        const baseSongs = state.origSongs.length ? state.origSongs : state.songs;
        const origTrkCmp = Eng.compareCandidateTracksWithNcm(baseSongs, c.tracks);
        if (origTrkCmp.diffCount === 0 && origTrkCmp.orderDiffCount > 0) {
          state.songs = Eng.reorderSongsByReferenceTracks(state.songs, c.tracks);
          updateAlbumDiffBadges();
        }
        const aligned = Eng.alignReferenceTracksToNcmSongs(state.songs, c.tracks);
        let changed = 0;
        for (const s of state.songs) {
          const refT = aligned.get(s.songId);
          const d = state.songDrafts.get(s.songId);
          if (refT && refT.title && d) {
            d.name = refT.title;
            d._orig_title = refT.title;
            d._format_source_title = null;
            if (d.name.trim() !== s.name.trim()) {
              d.checked = true;
              changed++;
            }
            syncTrackRevision(s, d, false);
          }
        }
        resetFmtDone("tracks");
        renderSongTable();
        logBatch(
          origTrkCmp.diffCount === 0 && origTrkCmp.orderDiffCount > 0
            ? `已按 ${c.platform} 对齐曲序/分碟并同步 ${aligned.size} 首曲目。`
            : `已从 ${c.platform} 对齐并同步 ${aligned.size} 首曲目名（其中 ${changed} 首与当前网易云不同，已自动勾选）。`
        );
      }
    }

    function renderAll() {
      renderDiagBar();
      renderCoverPool();
      renderAlbumForm();
      renderCandidates();
      renderSongTable();
    }

    // =========================================================================
    // 6F. Local Audio Folder / File Import, Drag-and-Drop & Extra-File Inquiry
    // =========================================================================
    function autoMatchLocalFilesToSongs({ openModalIfExtra = false } = {}) {
      if (!state.songs.length || !state.localFiles.length) return { matchedCount: 0, unmatchedActiveCount: 0 };
      const supportedLossless = state.localFiles.filter((f) => f.isLossless && f.isNcmSupported && !state.ignoredExtraFileIds.has(f.id));
      const supportedAny = state.localFiles.filter((f) => f.isNcmSupported && !state.ignoredExtraFileIds.has(f.id));
      const matchPool = supportedLossless.length ? supportedLossless : supportedAny;

      const { bindings } = Eng.matchLocalFilesToNcmSongs(state.songs, matchPool, {
        albumContext: getAlbumCleanContext(),
      });
      let matchedCount = 0;
      let autoCheckedUpgrade = 0;
      for (const s of state.songs) {
        const sid = String(s.songId);
        const d = state.songDrafts.get(sid);
        const b = bindings.get(sid);
        if (d && b && b.file) {
          d.localFileId = b.file.id;
          d.replaceAudio = true;
          d.matchInfo = b;
          matchedCount++;
          if (s.status && s.status.needsUpgrade && !b.file.oversized) {
            d.checked = true;
            autoCheckedUpgrade++;
          }
          syncTrackRevision(s, d, false);
        }
      }
      if (matchedCount > 0 && autoCheckedUpgrade === 0) {
        for (const s of state.songs) {
          const d = state.songDrafts.get(String(s.songId));
          if (d && d.localFileId && !(state.localFileMap.get(d.localFileId) && state.localFileMap.get(d.localFileId).oversized)) {
            d.checked = true;
          }
        }
      }
      const diag = Eng.analyzeExtraLocalAudioFiles(state.songs, state.localFiles, state.songDrafts, {
        ignoredIds: state.ignoredExtraFileIds,
        albumContext: getAlbumCleanContext(),
      });
      if (openModalIfExtra && diag.unmatchedActive.length > 0) {
        openExtraAudioModal();
      }
      return { matchedCount, unmatchedActiveCount: diag.unmatchedActive.length };
    }

    async function ingestLocalEntries(rawEntries, folderLabel = "") {
      // Ensure album tracklist has finished loading before matching (prevents 0-match race!)
      if (!state.origAlbum) {
        if (state.albumLoadPromise) {
          $("localImportHint").textContent = "等待当前专辑曲目加载完成后自动配对...";
          try { await state.albumLoadPromise; } catch (_) {}
        } else {
          await loadCurrentAlbumData();
        }
      }

      const audioEntries = [];
      const imageEntries = [];
      let cueCount = 0;
      for (const item of rawEntries) {
        const name = String((item.file && item.file.name) || "");
        if (Eng.ALL_AUDIO_EXT_RE.test(name)) audioEntries.push(item);
        else if (/\.cue$/i.test(name)) cueCount += 1;
        else if (Eng.ALLOWED_IMAGE_EXT_RE.test(name) && /(cover|folder|front|artwork|album|booklet|scan)/i.test(name)) {
          imageEntries.push(item);
        }
      }

      if (!audioEntries.length) {
        $("localImportHint").textContent = "未在所选内容中检测到音频文件（FLAC / WAV / APE / MP3 / M4A 等）。";
        return;
      }

      $("localImportHint").textContent = `正在解析 ${audioEntries.length} 个本地音频文件头信息与内嵌标签...`;
      const parsed = [];
      for (const item of audioEntries) {
        const meta = await Eng.parseLocalAudioFile(item.file, {
          relativePath: item.relativePath || item.file.webkitRelativePath || item.file.name,
          fileHandle: item.handle || null,
        });
        parsed.push(meta);
      }

      for (const im of imageEntries.slice(0, 4)) {
        addCoverToPool({
          id: `local_cov_${im.file.name}_${im.file.size}`,
          label: `本地：${im.file.name}`,
          file: im.file,
          blob: im.file,
        });
      }

      for (const pf of parsed) {
        const dup = state.localFiles.find((x) => x.name === pf.name && x.size === pf.size);
        if (!dup) {
          state.localFiles.push(pf);
          state.localFileMap.set(pf.id, pf);
        }
      }
      state.localFiles.sort((a, b) => a.disc - b.disc || a.trackNo - b.trackNo || a.name.localeCompare(b.name));
      state.localCueDetected = cueCount > 0 && state.localFiles.filter((f) => f.isLossless).length <= cueCount;

      const { matchedCount, unmatchedActiveCount } = autoMatchLocalFilesToSongs({ openModalIfExtra: false });

      const oversizedImportCount = parsed.filter((f) => f.oversized).length;
      $("preImportBar").classList.toggle("active", state.localFiles.length > 0);
      $("btnClearLocalAudio").classList.toggle("hidden", state.localFiles.length === 0);
      $("localImportHint").textContent =
        `${folderLabel ? `已导入「${folderLabel}」：` : "已导入本地文件："}${parsed.length} 个音频，智能匹配 ${matchedCount}/${state.songs.length} 首` +
        (oversizedImportCount ? `（⛔ 其中 ${oversizedImportCount} 个超过 500MB 上限）` : "") +
        (unmatchedActiveCount ? `（检测到 ${unmatchedActiveCount} 个多出音频，请在弹窗确认处理方式）` : "");

      renderDiagBar();
      renderSongTable();

      // Only open extra-audio inquiry modal when genuine extra unmatched audio exists after matching
      if (state.songs.length > 0 && unmatchedActiveCount > 0) {
        openExtraAudioModal();
      }
    }

    async function collectDirHandleEntries(dirHandle, prefix = "", depth = 0) {
      if (depth > 3) return [];
      const out = [];
      for await (const [name, handle] of dirHandle.entries()) {
        const rel = prefix ? `${prefix}/${name}` : name;
        if (handle.kind === "file") {
          if (Eng.ALL_AUDIO_EXT_RE.test(name) || Eng.ALLOWED_IMAGE_EXT_RE.test(name) || /\.cue$/i.test(name)) {
            const file = await handle.getFile();
            out.push({ file, handle, relativePath: rel });
          }
        } else if (handle.kind === "directory") {
          const sub = await collectDirHandleEntries(handle, rel, depth + 1);
          out.push(...sub);
        }
      }
      return out;
    }

    async function collectWebkitDropEntries(entry, prefix = "", depth = 0) {
      if (!entry || depth > 3) return [];
      if (entry.isFile) {
        return new Promise((resolve) => {
          entry.file(
            (file) => resolve([{ file, relativePath: prefix ? `${prefix}/${file.name}` : file.name }]),
            () => resolve([])
          );
        });
      }
      if (entry.isDirectory) {
        const reader = entry.createReader();
        const readAll = async () => {
          const items = [];
          for (;;) {
            const batch = await new Promise((resolve) => reader.readEntries(resolve, () => resolve([])));
            if (!batch || !batch.length) break;
            items.push(...batch);
          }
          return items;
        };
        const children = await readAll();
        const out = [];
        for (const ch of children) {
          const sub = await collectWebkitDropEntries(ch, prefix ? `${prefix}/${entry.name}` : entry.name, depth + 1);
          out.push(...sub);
        }
        return out;
      }
      return [];
    }

    // =========================================================================
    // 6G. Album Page Autofill & Parallel Non-Blocking Cross-Tab Launcher
    // =========================================================================
    async function runAlbumPageAutofill(opts = {}) {
      if (!validateAlbumDateUi()) {
        $("edAlbumDate").scrollIntoView({ block: "center" });
        return false;
      }
      const orderDiff = getTrackOrderDiff();
      const diff = Eng.computeAlbumEditDiff(state.origAlbum, state.albumDraft, state.lockedMap, orderDiff);
      if (!diff.hasChanges) {
        logBatch("当前专辑信息未检测到任何修改项，无需在专辑页填表。");
        return true;
      }
      const ch = diff.changes;
      $("swOverlay").classList.add("hidden");
      shield.setActive(true);
      activeLogFn = logBatch;
      setAlbumTabState("⚙️填专辑");
      logBatch(`开始填入当前专辑页修改（共 ${diff.changedLabels.length} 项：${diff.changedLabels.join("、")}）...`);

      try {
        if (ch.coverFile) {
          const r = await uploadWikiAlbumCover(ch.coverFile, logBatch);
          logBatch(`专辑封面：${r.ok ? "OK" : `需核对 (${r.reason})`}`);
        }
        if (ch.name) {
          const r = await fillWikiTextField("f-albumName", "专辑名", ch.name);
          logBatch(`专辑名：${ch.name} (${r.ok ? "OK" : "已跳过"})`);
        }
        if (ch.subTitle) {
          const r = await fillWikiTagsField("f-albumSubTitle", "副标题", ch.subTitle);
          logBatch(`副标题：${ch.subTitle} (${r.ok ? "OK" : "已跳过"})`);
        }
        if (ch.type) {
          const r = await selectWikiDropdownOptions("f-type", "类型", [ch.type], { multi: false });
          logBatch(`类型：${ch.type} (${r.ok ? "OK" : "已跳过"})`);
        }
        if (ch.transName) {
          const r = await fillWikiTextField("f-transName", "翻译名", ch.transName);
          logBatch(`翻译名：${ch.transName} (${r.ok ? "OK" : "已跳过"})`);
        }
        if (ch.artists) {
          const r = await fillWikiArtistSelect("f-artistIds", "专辑艺人", ch.artists, logBatch);
          logBatch(`专辑艺人：${ch.artists.map((a) => a.ncm_name || a.name).join(" / ")} (${r.ok ? "OK" : "需核对"})`);
        }
        if (ch.company) {
          const r = await fillWikiTextField("f-company", "发行公司", ch.company);
          logBatch(`发行公司：${ch.company} (${r.ok ? "OK" : "已跳过"})`);
        }
        if (ch.publishTime) {
          const r = await fillWikiDateField("f-publishTime", ch.publishTime);
          logBatch(`发行时间：${ch.publishTime} (${r.ok ? "OK" : "已跳过"})`);
        }
        if (ch.genres) {
          const r = await selectWikiDropdownOptions("f-genre", "曲风", ch.genres, { multi: true, searchable: true });
          logBatch(`曲风：${ch.genres.join(" / ")} (${r.ok ? "OK" : "需核对"})`);
        }
        if (ch.description) {
          const r = await fillWikiTextField("f-production", "专辑介绍", ch.description);
          logBatch(`专辑介绍：${r.ok ? "OK" : "已跳过"}`);
        }
        if (ch.trackOrder && ch.trackOrder.changed) {
          logBatch(`开始同步${ch.trackOrder.summary || "曲序与分碟"}...`);
          const r = await applyWikiAlbumDiscAndTrackOrder(ch.trackOrder, logBatch);
          logBatch(`曲序/分碟：${r.ok ? `OK (调整 ${r.moves || 0} 次)` : `需核对 (${r.reason})`}`);
        }

        const srcVal = String($("edAlbumSource").value || state.albumRev.sourceText || "").trim();
        const notesVal = String($("edAlbumNotes").value || state.albumRev.notesText || "").trim();
        if (srcVal) await fillWikiTextField("", "资料来源", srcVal);
        if (notesVal) await fillWikiTextField("", "补充备注", notesVal);
        await checkAgreementCheckbox();

        scrollToSubmitReviewButton(null, uiWin, uiDoc);
        setTimeout(() => scrollToSubmitReviewButton(null, uiWin, uiDoc), 400);
        setAlbumTabState("🟡专辑待提交");
        logBatch("✅ 当前专辑页已填表完成！已滚动定位到【提交审核】前，请核对后手动提交。");
        if (!opts.quietBeep) playDoneBeep();
        return true;
      } catch (e) {
        setAlbumTabState("❌专辑异常");
        logBatch(`❌ 专辑页填表异常：${e.message}`);
        return false;
      } finally {
        shield.setActive(false);
        activeLogFn = null;
      }
    }

    let lastBlockedAudioItems = [];

    function collectBlockedQueuedAudioSongs(onlySongIds = null) {
      const targetSongs = onlySongIds
        ? state.songs.filter((s) => onlySongIds.includes(s.songId))
        : state.songs.filter((s) => {
            const d = state.songDrafts.get(s.songId);
            return d && d.checked;
          });
      const blocked = [];
      for (const s of targetSongs) {
        const d = state.songDrafts.get(s.songId);
        if (!d || !d.replaceAudio || !d.localFileId) continue;
        const lf = state.localFileMap.get(d.localFileId);
        if (!lf) continue;
        if (lf.oversized || !lf.isNcmSupported) {
          blocked.push({
            songId: s.songId,
            disc: s.disc || 1,
            trackNo: s.trackNo || 0,
            name: s.name,
            fileName: lf.name,
            size: lf.size,
            oversized: !!lf.oversized,
            unsupported: !lf.isNcmSupported,
            ext: lf.ext || "",
          });
        }
      }
      return blocked;
    }

    function showAudioBlockModal(blockedItems) {
      lastBlockedAudioItems = blockedItems.slice();
      const box = $("audioBlockList");
      if (box) {
        const oversizedItems = blockedItems.filter((x) => x.oversized);
        const unsupportedItems = blockedItems.filter((x) => x.unsupported);
        const parts = [];
        if (oversizedItems.length) {
          parts.push(
            `<div style="padding:10px 12px;border-radius:10px;background:#fef2f2;border:1px solid #fecaca;">` +
              `<div style="font-weight:700;color:#b91c1c;margin-bottom:6px;">📦 单音频超过 500MB 硬性上限（${oversizedItems.length} 首）</div>` +
              oversizedItems
                .map(
                  (x) =>
                    `<div style="font-size:12.5px;color:#7f1d1d;margin-top:3px;">• <strong>D${x.disc} #${String(x.trackNo).padStart(2, "0")}《${escapeHtml(x.name)}》</strong>：${escapeHtml(x.fileName)}（<strong>${Eng.formatBytes(x.size)}</strong> &gt; 500 MB，请先剪切或压缩音频）</div>`
                )
                .join("") +
              `</div>`
          );
        }
        if (unsupportedItems.length) {
          parts.push(
            `<div style="padding:10px 12px;border-radius:10px;background:#fff7ed;border:1px solid #fed7aa;">` +
              `<div style="font-weight:700;color:#c2410c;margin-bottom:6px;">🎵 网易云不支持的音频格式（${unsupportedItems.length} 首）</div>` +
              unsupportedItems
                .map(
                  (x) =>
                    `<div style="font-size:12.5px;color:#9a3412;margin-top:3px;">• <strong>D${x.disc} #${String(x.trackNo).padStart(2, "0")}《${escapeHtml(x.name)}》</strong>：${escapeHtml(x.fileName)}（不支持 .${escapeHtml(x.ext)}）</div>`
                )
                .join("") +
              `</div>`
          );
        }
        box.innerHTML = parts.join("");
      }
      logBatch(`⛔ 已拦截批量换源：${blockedItems.length} 首已勾选单曲绑定了超 500MB 或不支持格式的音频，请先处理。`);
      $("audioBlockModal").classList.remove("hidden");
    }

    async function runUnifiedBatchAutofill() {
      const hasAlb = hasPendingAlbumChanges();
      const songCount = countQueuedSongs();
      if (!hasAlb && songCount === 0) {
        logBatch("当前专辑与单曲均无待执行的修改项。");
        return;
      }
      const blockedAudio = collectBlockedQueuedAudioSongs(null);
      if (blockedAudio.length) {
        showAudioBlockModal(blockedAudio);
        return;
      }
      if (hasAlb) {
        const ok = await runAlbumPageAutofill({ quietBeep: songCount > 0 });
        if (!ok) return;
      }
      if (songCount > 0) {
        await startBatchForSongs(null);
      }
    }

    function updateParallelBatchSummary(job) {
      if (!job || !Array.isArray(job.tasks)) return;
      let filling = 0;
      let uploading = 0;
      let ready = 0;
      let submitted = 0;
      let errCnt = 0;
      let pending = 0;
      for (const t of job.tasks) {
        const d = state.songDrafts.get(String(t.songId));
        const st = (d && d.batchStatus) || t.status || "pending";
        if (st === "submitted") submitted++;
        else if (st === "awaiting_confirm") ready++;
        else if (st === "uploading") uploading++;
        else if (st === "filling" || st === "active") filling++;
        else if (st === "error") errCnt++;
        else if (st === "pending") pending++;
      }
      const total = job.tasks.length;
      const pillsEl = $("batchStatPills");
      if (pillsEl) {
        pillsEl.innerHTML = [
          `<span class="batch-stat-pill">共 ${total} 首</span>`,
          pending ? `<span class="batch-stat-pill">⏳ 待打开 ${pending}</span>` : "",
          filling ? `<span class="batch-stat-pill">⚙️ 填表中 ${filling}</span>` : "",
          uploading ? `<span class="batch-stat-pill">⬆️ 上传中 ${uploading}</span>` : "",
          ready ? `<span class="batch-stat-pill" style="background:rgba(245,158,11,0.28);color:#fde68a;">🟡 待提交 ${ready}</span>` : "",
          submitted ? `<span class="batch-stat-pill" style="background:rgba(22,163,74,0.3);color:#bbf7d0;">✅ 已提交 ${submitted}</span>` : "",
          errCnt ? `<span class="batch-stat-pill" style="background:rgba(220,38,38,0.32);color:#fecaca;">❌ 需核对 ${errCnt}</span>` : "",
        ]
          .filter(Boolean)
          .join("");
      }

      if (submitted === total && total > 0) {
        $("batchConsoleTitle").textContent = `🎉 全部 ${total} 首单曲均已提交审核！`;
        setAlbumTabState(`✅全部已提交(${total}首)`);
        updateFabBadge("");
        batchDbClearAll();
      } else if (pending === 0 && filling === 0 && uploading === 0 && ready > 0) {
        $("batchConsoleTitle").textContent = `🟡 已全部填完/传完：${ready} 首待你确认提交 · ${submitted} 首已提交`;
        setAlbumTabState(`🟡待提交${ready} · ✅${submitted}/${total}`);
        updateFabBadge(`待提交 ${ready}`);
      } else {
        const parts = [];
        if (uploading) parts.push(`⬆️${uploading}`);
        if (ready) parts.push(`🟡${ready}`);
        if (submitted) parts.push(`✅${submitted}/${total}`);
        $("batchConsoleTitle").textContent = `并行处理中（总 ${total} 首：上传 ${uploading} · 待提交 ${ready} · 已提交 ${submitted}）`;
        setAlbumTabState(parts.length ? parts.join(" ") : `🔄打开中(${total}首)`);
        updateFabBadge(`${submitted + ready}/${total}`);
      }
    }

    const ipc = createIpcChannel(async (msg) => {
      if (!msg || !msg.jobId) return;
      const job = loadActiveJob();
      if (!job || job.jobId !== msg.jobId) return;

      if (msg.type === "request_file_blob") {
        const lf = state.localFileMap.get(msg.localFileId);
        if (lf && lf.file) {
          try {
            await batchDbPut("temp_blobs", `${msg.jobId}::${msg.taskIdx}`, {
              file: lf.file,
              name: lf.name,
              type: lf.file.type || "",
            });
          } catch (_) {}
        }
        ipc.postMessage({ type: "file_blob_ready", jobId: msg.jobId, reqId: msg.reqId });
        return;
      }

      const task = job.tasks[msg.taskIdx];
      const draft = task ? state.songDrafts.get(String(task.songId)) : null;

      if (msg.type === "worker_started") {
        if (draft) {
          draft.batchStatus = "filling";
          draft.batchMsg = "正在填表";
          renderSongTable();
        }
        logBatch(`[${msg.taskIdx + 1}/${job.tasks.length}] ⚙️ 已启动单曲页填表：${task.origName}`);
        updateParallelBatchSummary(job);
      } else if (msg.type === "worker_progress") {
        if (draft && typeof msg.uploadPct === "number" && Number.isFinite(msg.uploadPct)) {
          draft.batchStatus = "uploading";
          draft.uploadPct = msg.uploadPct;
          renderSongTable();
        }
        updateParallelBatchSummary(job);
      } else if (msg.type === "worker_status") {
        if (draft) {
          draft.batchStatus = msg.status;
          draft.batchMsg = msg.message || "";
          if (typeof msg.uploadPct === "number") draft.uploadPct = msg.uploadPct;
          renderSongTable();
        }
        if (msg.status === "awaiting_confirm") {
          logBatch(`[${msg.taskIdx + 1}/${job.tasks.length}] 🟡 就绪待提交：${task.origName}（${msg.message || "已定位到提交按钮"}）`);
          const allReadyNow = job.tasks.every((t) => {
            const d = state.songDrafts.get(String(t.songId));
            const st = d && d.batchStatus;
            return st === "awaiting_confirm" || st === "submitted" || st === "error" || st === "skipped";
          });
          if (allReadyNow) playDoneBeep();
        }
        updateParallelBatchSummary(job);
      } else if (msg.type === "worker_done") {
        if (draft) {
          draft.batchStatus = msg.status;
          draft.batchMsg = msg.message || "";
          renderSongTable();
        }
        const icon = msg.status === "submitted" ? "✅" : msg.status === "skipped" ? "⏹" : "❌";
        logBatch(`[${msg.taskIdx + 1}/${job.tasks.length}] ${icon} ${task.origName}：${msg.message || msg.status}`);
        updateParallelBatchSummary(job);
      }
    });

    function clearPendingOpenTimers() {
      (state.batchOpeningTimers || []).forEach((tid) => clearTimeout(tid));
      state.batchOpeningTimers = [];
    }

    async function startBatchForSongs(onlySongIds = null) {
      const blockedAudio = collectBlockedQueuedAudioSongs(onlySongIds);
      if (blockedAudio.length) {
        showAudioBlockModal(blockedAudio);
        return;
      }

      const targetSongs = onlySongIds
        ? state.songs.filter((s) => onlySongIds.includes(s.songId))
        : state.songs.filter((s) => {
            const d = state.songDrafts.get(s.songId);
            return d && d.checked;
          });

      const tasks = [];
      for (const s of targetSongs) {
        const d = state.songDrafts.get(s.songId);
        if (!d) continue;
        const boundFile = d.localFileId ? state.localFileMap.get(d.localFileId) : null;
        if (d.replaceAudio && boundFile && (boundFile.oversized || !boundFile.isNcmSupported)) {
          logBatch(`⛔ 已拦截「${s.name}」：绑定的音频超过 500MB 上限或格式不支持 (${Eng.formatBytes(boundFile.size)})`);
          continue;
        }
        syncTrackRevision(s, d, false);
        const diff = Eng.computeSongEditDiff(s, { ...d, localFileName: boundFile ? boundFile.name : "" });
        if (!diff.hasChanges) continue;
        tasks.push({
          songId: s.songId,
          disc: s.disc,
          trackNo: s.trackNo,
          origName: s.name,
          changes: diff.changes,
          changedLabels: diff.changedLabels,
          source: String(d.sourceText || "").trim(),
          notes: String(d.notesText || "").trim(),
          status: "pending",
          message: "",
        });
      }

      if (!tasks.length) {
        logBatch("没有可执行的单曲修改任务（请先勾选单曲并绑定本地音频或修改字段）。");
        return;
      }

      clearPendingOpenTimers();
      const jobId = `job_${albumId}_${Date.now()}`;
      state.activeJobId = jobId;
      cleanupOldTaskStates(jobId);
      $("batchConsole").classList.remove("hidden");
      logBatch(`正在缓存本地音频并准备并行打开 ${tasks.length} 个单曲修改页（绝不自动提交）...`);

      // Persist BOTH File Blob and fileHandle into IndexedDB upfront so all concurrent tabs read locally without waiting
      const savedFileIds = new Set();
      for (const t of tasks) {
        if (t.changes.audio && t.changes.audio.localFileId) {
          const fid = t.changes.audio.localFileId;
          const lf = state.localFileMap.get(fid);
          if (lf && !savedFileIds.has(fid)) {
            savedFileIds.add(fid);
            try {
              await batchDbPut("files", `${jobId}::${lf.id}`, {
                file: lf.file || null,
                handle: lf.fileHandle || null,
                name: lf.name,
                type: (lf.file && lf.file.type) || "",
              });
            } catch (_) {
              try {
                await batchDbPut("files", `${jobId}::${lf.id}`, {
                  file: lf.file || null,
                  name: lf.name,
                  type: (lf.file && lf.file.type) || "",
                });
              } catch (__) {}
            }
          }
        }
        const draft = state.songDrafts.get(t.songId);
        if (draft) {
          draft.batchStatus = "pending";
          draft.batchMsg = "";
          draft.uploadPct = null;
        }
      }

      const openFirstFg = !!$("chkOpenFirstForeground").checked;
      const job = {
        jobId,
        albumId,
        albumName: (state.origAlbum && state.origAlbum.name) || "",
        createdAt: Date.now(),
        status: "running",
        openFirstForeground: openFirstFg,
        tasks,
      };
      saveActiveJob(job);
      renderSongTable();
      updateParallelBatchSummary(job);

      // Open ALL selected song tabs with a smooth 450ms stagger (no waiting for audio uploads to finish!)
      const staggerMs = 450;
      tasks.forEach((t, idx) => {
        const tid = setTimeout(() => {
          const fresh = loadActiveJob();
          if (!fresh || fresh.jobId !== jobId || fresh.status === "stopped") return;
          const url = `https://music.163.com/#/wiki/song?songId=${encodeURIComponent(t.songId)}&ncmSwJob=${encodeURIComponent(jobId)}`;
          const d = state.songDrafts.get(String(t.songId));
          if (d && d.batchStatus === "pending") {
            d.batchStatus = "active";
            renderSongTable();
          }
          logBatch(`打开第 ${idx + 1}/${tasks.length} 个标签页：${t.origName} (#${t.songId})`);
          if (typeof GM_openInTab === "function") {
            GM_openInTab(url, { active: idx === 0 && openFirstFg, insert: true, setParent: true });
          } else {
            window.open(url, "_blank");
          }
          updateParallelBatchSummary(fresh);
        }, idx * staggerMs);
        state.batchOpeningTimers.push(tid);
      });
    }

    // =========================================================================
    // 6H. Modals: Official 222 Languages, Subtitle Preset, Artist Search, Settings
    // =========================================================================
    function openLangModal(target, initialLangs = []) {
      state.langPickerTarget = target;
      state.langPickerDraft = Eng.normalizeLanguageList(initialLangs, []);
      state.langPickerTab = "all";
      state.langPickerWarnMsg = "";
      $("langModalTitle").textContent =
        target.scope === "batch"
          ? "批量设置已勾选单曲语种（网易云官方 222 项）"
          : "选择单曲语种（网易云官方 222 项，支持多选）";
      $("langModalSearch").value = "";
      renderLangModalGrid();
      $("langModal").classList.remove("hidden");
      setTimeout(() => $("langModalSearch").focus(), 40);
    }

    function renderLangModalGrid() {
      const q = String($("langModalSearch").value || "").trim();
      const tab = q ? "all" : state.langPickerTab;
      $("langModalTabs")
        .querySelectorAll("button[data-lang-tab]")
        .forEach((btn) => btn.classList.toggle("btn-active", btn.dataset.langTab === tab));

      const cur = state.langPickerDraft;
      const activeEx = cur.find((x) => Eng.NCM_EXCLUSIVE_LANGUAGES.has(x));

      const selBar = $("langModalSelectedBar");
      if (!cur.length) {
        selBar.innerHTML = `<span style="color:#94a3b8;">尚未选择语种（留空表示不修改当前语种）</span>`;
      } else {
        selBar.innerHTML =
          `<span style="color:#64748b;font-weight:600;">已选：</span>` +
          cur
            .map((l) => {
              const isEx = Eng.NCM_EXCLUSIVE_LANGUAGES.has(l);
              return `<span class="lang-chip${isEx ? " exclusive" : ""}">${escapeHtml(l)}<button type="button" data-rm-ml="${escapeHtml(l)}">✕</button></span>`;
            })
            .join("");
        selBar.querySelectorAll("button[data-rm-ml]").forEach((btn) => {
          btn.addEventListener("click", () => {
            state.langPickerDraft = state.langPickerDraft.filter((x) => x !== btn.dataset.rmMl);
            state.langPickerWarnMsg = "";
            renderLangModalGrid();
          });
        });
      }

      const ruleEl = $("langModalRuleHint");
      ruleEl.classList.toggle("warn", !!state.langPickerWarnMsg);
      if (state.langPickerWarnMsg) {
        ruleEl.textContent = `⚠️ ${state.langPickerWarnMsg}`;
      } else if (activeEx) {
        ruleEl.textContent = `当前已选「${activeEx}」（只能单独存在，其余语种已置灰；先取消「${activeEx}」后可多选其他语种）。`;
      } else if (cur.length) {
        ruleEl.textContent = "可继续多选其他语种；「纯音乐 / 未知 / 其他」已置灰（不可与其他语种同时勾选）。";
      } else {
        ruleEl.textContent = "支持多选；「纯音乐 / 未知 / 其他」只能单独存在，不可与其他语种同时勾选。";
      }

      const items = Eng.filterNcmLanguages(q, tab);
      const grid = $("langModalGrid");
      if (!items.length) {
        grid.innerHTML = `<div class="sub-hint" style="grid-column:1/-1;text-align:center;padding:18px;">未在网易云官方 222 项语种库中找到匹配 “${escapeHtml(q)}” 的语种</div>`;
        return;
      }
      grid.innerHTML = items
        .map((l) => {
          const sel = cur.includes(l);
          const locked = Eng.isLanguageLockedByExclusive(cur, l);
          const title = locked
            ? "纯音乐 / 未知 / 其他只能单独存在，不可与其他语种同时勾选"
            : Eng.NCM_CHINESE_SUB_SET.has(l)
            ? "华语二级方言"
            : "";
          return `<button type="button" class="genre-opt${sel ? " selected" : ""}${locked ? " exclusive-locked" : ""}" data-pick-lang="${escapeHtml(l)}"${title ? ` title="${escapeHtml(title)}"` : ""}>${escapeHtml(l)}</button>`;
        })
        .join("");
      grid.querySelectorAll("button[data-pick-lang]").forEach((b) => {
        b.addEventListener("click", () => {
          const res = Eng.toggleLanguageSelection(state.langPickerDraft, b.dataset.pickLang);
          if (res.blocked) {
            state.langPickerWarnMsg = res.reason;
            renderLangModalGrid();
            return;
          }
          state.langPickerDraft = res.list;
          state.langPickerWarnMsg = "";
          renderLangModalGrid();
        });
      });
    }

    function openSubtitlePresetModal(kind) {
      state.subtitlePresetKind = kind;
      const isGame = kind === "game";
      $("subtitlePresetTitle").textContent = isGame ? "🎮 填入游戏名称" : "🎬 填入电影名称";
      $("subtitlePresetLabel").textContent = isGame ? "请输入游戏名称" : "请输入电影名称";
      $("subtitlePresetInput").value = "";
      $("subtitlePresetInput").placeholder = isGame ? "例如：艾尔登法环" : "例如：星际穿越";
      $("subtitlePresetPreview").textContent = `预览：${isGame ? "游戏《XXX》原声带" : "电影《XXX》原声带"}`;
      $("subtitlePresetModal").classList.remove("hidden");
      setTimeout(() => $("subtitlePresetInput").focus(), 40);
    }

    function openArtistModal(target, initialQuery = "") {
      state.artistPickerTarget = target;
      $("artistModalTitle").textContent =
        target.scope === "album" || target.scope === "album-edit"
          ? "检索并关联专辑艺人（网易云 ID）"
          : "检索并关联单曲艺人 / 创作者（网易云 ID）";
      $("artistSearchInp").value = initialQuery || "";
      $("artistSearchResults").innerHTML = `<div class="sub-hint" style="text-align:center;padding:18px;">输入艺人名或纯数字网易云艺人 ID 后点击搜索</div>`;
      $("artistModal").classList.remove("hidden");
      setTimeout(() => $("artistSearchInp").focus(), 40);
      if (initialQuery) runArtistSearch();
    }

    async function runArtistSearch() {
      const q = String($("artistSearchInp").value || "").trim();
      if (!q) return;
      const box = $("artistSearchResults");
      box.innerHTML = `<div class="sub-hint" style="text-align:center;padding:18px;">搜索网易云艺人中...</div>`;
      try {
        const items = [];
        if (/^\d+$/.test(q)) {
          const r = await fetch(`/api/v1/artist/${q}`, { credentials: "same-origin" });
          const d = await r.json();
          if (d && d.artist && d.artist.id) {
            items.push({
              id: String(d.artist.id),
              name: d.artist.name,
              picUrl: d.artist.picUrl || "",
              albumSize: d.artist.albumSize || 0,
              musicSize: d.artist.musicSize || 0,
              alias: (d.artist.alias || []).join(" / "),
              isExactId: true,
            });
          }
        }
        const sr = await fetch(`/api/cloudsearch/get/web?s=${encodeURIComponent(q)}&type=100&limit=20`, { credentials: "same-origin" });
        const sd = await sr.json();
        const artists = (sd && sd.result && sd.result.artists) || [];
        for (const a of artists) {
          if (!items.some((x) => x.id === String(a.id))) {
            items.push({
              id: String(a.id),
              name: a.name,
              picUrl: a.picUrl || a.img1v1Url || "",
              albumSize: a.albumSize || 0,
              musicSize: a.musicSize || 0,
              alias: (a.alias || []).join(" / "),
            });
          }
        }
        if (!items.length) {
          box.innerHTML = `<div class="sub-hint" style="text-align:center;padding:18px;">未找到匹配的网易云艺人，可点击下方以「未关联艺人链接」添加</div>`;
          return;
        }
        box.innerHTML = items
          .map(
            (a) => `<div class="artist-result-row" data-aid="${escapeHtml(a.id)}" data-aname="${escapeHtml(a.name)}">
              <img src="${escapeHtml(a.picUrl ? a.picUrl + "?param=80y80" : "")}" alt="" />
              <div class="artist-result-info">
                <div class="artist-result-name">
                  <span>${escapeHtml(a.name)}</span>
                  ${a.isExactId ? `<span class="pill green">ID 精准匹配</span>` : ""}
                  <span style="font-size:12px;font-weight:400;color:#64748b;">ID: ${escapeHtml(a.id)}</span>
                </div>
                <div class="artist-result-sub">${a.albumSize} 专辑 · ${a.musicSize} 单曲${a.alias ? ` · ${escapeHtml(a.alias)}` : ""}</div>
                <div class="artist-result-sub"><a href="https://music.163.com/#/artist?id=${escapeHtml(a.id)}" target="_blank" rel="noopener">打开网易云艺人主页核实 ↗</a></div>
              </div>
              <button type="button" class="btn btn-primary btn-sm pick-art-btn">选择并关联</button>
            </div>`
          )
          .join("");
        box.querySelectorAll(".artist-result-row").forEach((row) => {
          row.querySelector(".pick-art-btn").addEventListener("click", () => {
            commitPickedArtist({
              name: row.dataset.aname,
              ncm_id: row.dataset.aid,
              ncm_name: row.dataset.aname,
              unlinked: false,
            });
            state.artistCache = rememberArtist(q && !/^\d+$/.test(q) ? q : row.dataset.aname, row.dataset.aid, row.dataset.aname);
          });
        });
      } catch (e) {
        box.innerHTML = `<div class="cover-warn-red" style="padding:12px;">搜索失败：${escapeHtml(e.message)}</div>`;
      }
    }

    function commitPickedArtist(binding) {
      const t = state.artistPickerTarget;
      if (!t || !binding) return;
      const isDup = (arr, skipIdx = -1) =>
        arr.some((x, idx) => {
          if (idx === skipIdx) return false;
          return binding.ncm_id && x.ncm_id
            ? String(x.ncm_id) === String(binding.ncm_id)
            : !binding.ncm_id && !x.ncm_id && String(x.name || "").toLowerCase() === String(binding.name || "").toLowerCase();
        });

      if (t.scope === "album") {
        if (!isDup(state.albumDraft.artists)) state.albumDraft.artists.push(binding);
        renderAlbumForm();
      } else if (t.scope === "album-edit") {
        if (!isDup(state.albumDraft.artists, t.index)) state.albumDraft.artists[t.index] = binding;
        renderAlbumForm();
      } else if (t.scope === "song" || t.scope === "song-edit") {
        const origS = state.songs.find((x) => x.songId === t.songId);
        const d = state.songDrafts.get(t.songId);
        if (d) {
          const arr = d[t.field] || (d[t.field] = []);
          if (t.scope === "song-edit") {
            if (!isDup(arr, t.index)) arr[t.index] = binding;
          } else if (!isDup(arr)) {
            arr.push(binding);
          }
          d.checked = true;
          if (origS) syncTrackRevision(origS, d, false);
          renderSongTable();
        }
      }
      $("artistModal").classList.add("hidden");
    }

    // --- Settings Modal Helpers ---
    function showSettingsFeedback(msg, isErr = false) {
      const el = $("settingsFeedback");
      if (!el) return;
      if (!msg) {
        el.classList.add("hidden");
        return;
      }
      el.textContent = msg;
      el.classList.toggle("error", !!isErr);
      el.classList.remove("hidden");
    }

    function renderDefaultAudioDirStatus() {
      const statusEl = $("setDefaultDirStatus");
      const pickBtn = $("btnSetDefaultDir");
      const clearBtn = $("btnClearDefaultDir");
      const supported = !!getPickerWindow();
      const handle = state.defaultAudioDirHandle;
      const preset = ($("setDefaultAudioStartIn") && $("setDefaultAudioStartIn").value) || state.settings.defaultAudioStartIn || "";
      if (pickBtn) {
        pickBtn.disabled = !supported;
        pickBtn.textContent = handle ? "📂 更换绑定文件夹" : "📂 绑定自定义文件夹";
      }
      if (clearBtn) clearBtn.classList.toggle("hidden", !handle);
      if (!statusEl) return;
      if (!supported) {
        statusEl.textContent = "当前浏览器不支持记住自定义文件夹，建议使用桌面版 Edge / Chrome。";
      } else if (handle) {
        statusEl.textContent = `✅ 已绑定自定义默认目录：「${handle.name}」（与专辑上传助手共享，每次导入音频自动定位到此目录）`;
        statusEl.style.color = "#15803d";
      } else if (preset && WELL_KNOWN_AUDIO_DIR_LABELS[preset]) {
        statusEl.textContent = `当前将从 ${WELL_KNOWN_AUDIO_DIR_LABELS[preset]} 打开；也可点击右侧「绑定自定义文件夹」记住任意磁盘目录。`;
        statusEl.style.color = "#1d4ed8";
      } else {
        statusEl.textContent = "点击「绑定自定义文件夹」选一次父目录后即可持久化记住（与专辑上传助手互通）。";
        statusEl.style.color = "#64748b";
      }
    }

    function renderSourcePriorityList() {
      const box = $("sourcePriorityList");
      if (!box) return;
      box.innerHTML = state.settingsPriorityDraft
        .map(
          (p, i) => `<div class="priority-row" data-p-idx="${i}">
            <div class="row" style="gap:8px;">
              <span class="priority-rank">${i + 1}</span>
              <strong>${escapeHtml(p)}</strong>
            </div>
            <div class="row" style="gap:4px;">
              <button type="button" class="btn btn-secondary btn-xs" data-move-up="${i}" ${i === 0 ? "disabled" : ""}>↑</button>
              <button type="button" class="btn btn-secondary btn-xs" data-move-dn="${i}" ${i === state.settingsPriorityDraft.length - 1 ? "disabled" : ""}>↓</button>
            </div>
          </div>`
        )
        .join("");
      box.querySelectorAll("button[data-move-up]").forEach((b) =>
        b.addEventListener("click", () => {
          const i = Number(b.dataset.moveUp);
          if (i > 0) {
            [state.settingsPriorityDraft[i - 1], state.settingsPriorityDraft[i]] = [
              state.settingsPriorityDraft[i],
              state.settingsPriorityDraft[i - 1],
            ];
            renderSourcePriorityList();
          }
        })
      );
      box.querySelectorAll("button[data-move-dn]").forEach((b) =>
        b.addEventListener("click", () => {
          const i = Number(b.dataset.moveDn);
          if (i < state.settingsPriorityDraft.length - 1) {
            [state.settingsPriorityDraft[i + 1], state.settingsPriorityDraft[i]] = [
              state.settingsPriorityDraft[i],
              state.settingsPriorityDraft[i + 1],
            ];
            renderSourcePriorityList();
          }
        })
      );
    }

    function updateCustomUpperCount() {
      const words = String($("setCustomUpper").value || "")
        .split(/[\s,，;；、\n]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      $("customUpperWordsCount").textContent = `${new Set(words.map((w) => w.toUpperCase())).size} 个词`;
    }

    function renderBuiltinUpperBox() {
      const box = $("builtinUpperBox");
      const resetBtn = $("btnResetBuiltinUpper");
      const disabledSet = new Set(state.settingsDisabledBuiltinDraft);
      if (resetBtn) resetBtn.classList.toggle("hidden", disabledSet.size === 0);
      if (!box) return;
      box.innerHTML =
        `<div class="sub-hint" style="margin-bottom:8px;">内置常见全大写缩写（点右上角 × 可移除不想强制大写的词）：</div>` +
        Eng.KNOWN_UPPERCASE_GROUPS.map((g) => {
          const active = g.words.filter((w) => !disabledSet.has(w));
          return `<div style="margin-top:8px;">
            <div style="font-size:11.5px;font-weight:700;color:#475569;">${escapeHtml(g.label)}</div>
            <div class="builtin-upper-tags">
              ${
                active.length
                  ? active
                      .map(
                        (w) => `<span class="builtin-upper-tag">${escapeHtml(w)}<button type="button" class="builtin-upper-tag-remove" data-rm-builtin="${escapeHtml(w)}" title="移除 ${escapeHtml(w)}">×</button></span>`
                      )
                      .join("")
                  : `<span class="sub-hint">（该组已全部移除）</span>`
              }
            </div>
          </div>`;
        }).join("");
      box.querySelectorAll("button[data-rm-builtin]").forEach((b) => {
        b.addEventListener("click", () => {
          const w = b.dataset.rmBuiltin;
          if (w && !state.settingsDisabledBuiltinDraft.includes(w)) {
            state.settingsDisabledBuiltinDraft.push(w);
            renderBuiltinUpperBox();
          }
        });
      });
    }

    function renderArtistCacheList() {
      const q = String($("artistCacheSearch").value || "").trim().toLowerCase();
      const entries = Object.entries(state.artistCache || {})
        .filter(([k, v]) => k && v && String(v.ncm_id || "").trim())
        .filter(([k, v]) => !q || k.includes(q) || String(v.alias || "").toLowerCase().includes(q) || String(v.ncm_name || "").toLowerCase().includes(q) || String(v.ncm_id || "").includes(q))
        .sort(([ka, va], [kb, vb]) => String(va.alias || ka).localeCompare(String(vb.alias || kb), "zh-CN", { sensitivity: "base" }));
      $("artistCacheCount").textContent = `${Object.keys(state.artistCache || {}).length} 条`;
      const list = $("artistCacheList");
      if (!entries.length) {
        list.innerHTML = `<div class="sub-hint" style="text-align:center;padding:10px;">暂无匹配的艺人映射记录</div>`;
        return;
      }
      list.innerHTML = entries
        .slice(0, 120)
        .map(
          ([k, v]) => `<div class="cache-row">
            <span><strong>${escapeHtml(v.alias || k)}</strong> → ${escapeHtml(v.ncm_name || v.alias || k)} <small style="color:#64748b;">(ID: ${escapeHtml(v.ncm_id)})</small></span>
            <button type="button" class="btn btn-secondary btn-xs" data-del-cache="${escapeHtml(k)}">删除</button>
          </div>`
        )
        .join("");
      list.querySelectorAll("button[data-del-cache]").forEach((b) => {
        b.addEventListener("click", () => {
          delete state.artistCache[b.dataset.delCache];
          saveArtistCache(state.artistCache);
          renderArtistCacheList();
        });
      });
    }

    function renderSettingsTplPreview() {
      const box = $("setTplPreview");
      if (!box) return;
      const draftTpl = Eng.normalizeRevisionTemplates({
        target: $("setTplTarget").value,
        replaceAudio: $("setTplReplaceAudio").value,
        replaceCover: $("setTplReplaceCover").value,
        fixTrackOrder: $("setTplFixTrackOrder").value,
        linkArtist: $("setTplLinkArtist").value,
        correctInfo: $("setTplCorrectInfo").value,
      });
      const songSample = Eng.composeRevisionTemplateText(draftTpl, {
        replaceAudio: true,
        linkArtist: true,
        correctInfo: true,
        correctItems: ["曲目名称", "艺人名称"],
      });
      const albumSample = Eng.composeRevisionTemplateText(draftTpl, {
        replaceCover: true,
        fixTrackOrder: true,
        linkArtist: true,
        correctInfo: true,
        correctItems: ["专辑名称", "专辑类型"],
      });
      const applied = Eng.applyComposedTemplateToFields({
        baseLinks: "https://www.discogs.com/release/123456",
        composedText: songSample,
        target: draftTpl.target,
      });
      box.innerHTML =
        `<div><strong>单曲拼贴示例：</strong>${escapeHtml(songSample || "（空）")}</div>` +
        `<div style="margin-top:3px;"><strong>专辑拼贴示例：</strong>${escapeHtml(albumSample || "（空）")}</div>` +
        `<div class="sub-hint" style="margin-top:4px;">实际写入效果：${
          draftTpl.target === "source_after_link"
            ? `资料来源 = <code style="white-space:pre-wrap;display:inline-block;vertical-align:top;">${escapeHtml(applied.source)}</code>`
            : `补充备注 = <code>${escapeHtml(applied.notes)}</code>`
        }</div>`;
    }

    async function openSettingsModal(focusTpl = false) {
      const s = loadSettings();
      state.settings = s;
      state.artistCache = loadArtistCache();
      $("setDiscogsToken").type = "password";
      $("setDiscogsToken").value = s.discogsToken;
      $("setSpotifyCid").value = s.spotifyClientId;
      $("setSpotifyCsec").type = "password";
      $("setSpotifyCsec").value = s.spotifyClientSecret;
      $("setDefaultTitleFormat").value = s.defaultTitleFormat || "title_all";
      $("setCoverThreshold").value = s.coverStretchThreshold || 1.2;
      $("setDefaultAudioStartIn").value = s.defaultAudioStartIn || "";
      $("setCustomUpper").value = s.customUpperWords;
      const tpl = Eng.normalizeRevisionTemplates(s.revisionTemplates);
      $("setTplTarget").value = tpl.target;
      $("setTplReplaceAudio").value = tpl.replaceAudio;
      $("setTplReplaceCover").value = tpl.replaceCover;
      $("setTplFixTrackOrder").value = tpl.fixTrackOrder;
      $("setTplLinkArtist").value = tpl.linkArtist;
      $("setTplCorrectInfo").value = tpl.correctInfo;
      renderSettingsTplPreview();
      state.settingsPriorityDraft = s.sourcePriority.slice();
      state.settingsDisabledBuiltinDraft = s.disabledBuiltinUpperWords.slice();
      state.defaultAudioDirHandle = await loadDefaultAudioDirHandle();
      showSettingsFeedback("");
      updateCustomUpperCount();
      renderDefaultAudioDirStatus();
      renderSourcePriorityList();
      renderBuiltinUpperBox();
      $("artistCacheSearch").value = "";
      renderArtistCacheList();
      $("settingsModal").classList.remove("hidden");
      if (focusTpl === true) {
        setTimeout(() => {
          const el = $("settingsTplBox");
          if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
        }, 60);
      }
    }

    // =========================================================================
    // 6H-2. Duplicate Album Auto-Detection & Repeat-Error Modal
    // =========================================================================
    function updateDupLaunchButton() {
      const btn = $("btnDupLaunchRepeatError");
      if (!btn) return;
      const cnt = $("dupAlbumList").querySelectorAll(".dup-item-chk:checked").length;
      btn.disabled = cnt === 0;
      btn.textContent = `🚀 前往重复专辑报错并自动填表 (${cnt} 张)`;
    }

    function renderDupAlbumModal() {
      const orig = state.origAlbum;
      const curBox = $("dupCurAlbumBox");
      if (orig && curBox) {
        const curArt = (orig.artists || []).map((a) => a.ncm_name || a.name).join(" / ") || "未知艺人";
        const curLossless = (state.origSongs || []).filter((s) => s.status && s.status.playable && !s.status.needsUpgrade).length;
        const curOfficial = (state.origSongs || []).some((s) => s.status && s.status.isOfficialCopyright);
        curBox.innerHTML =
          `<strong>当前编辑专辑：</strong>${escapeHtml(orig.name)} <span style="color:#64748b;">(#${escapeHtml(orig.albumId)})</span> · ${escapeHtml(curArt)} · ` +
          `${escapeHtml(orig.publishTime || "日期未知")} · ${(state.origSongs || []).length} 首 · ` +
          `<span class="pill ${curOfficial ? "blue" : "purple"}">${curOfficial ? "版权库" : "用户上传"}</span> ` +
          `<span class="pill ${curLossless > 0 ? "green" : "amber"}">无损 ${curLossless}/${(state.origSongs || []).length}</span>`;
      }

      const listEl = $("dupAlbumList");
      const statusEl = $("dupModalStatus");
      if (state.dupScanning) {
        statusEl.textContent = "正在检索该艺人专辑目录与网易云站内搜索，自动比对疑似重复专辑...";
        listEl.innerHTML = `<div class="sub-hint" style="text-align:center;padding:18px;">🔍 检测中，请稍候...</div>`;
        updateDupLaunchButton();
        return;
      }

      const res = state.dupScanResult;
      const autoList = (res && Array.isArray(res.duplicates)) ? res.duplicates : [];
      const merged = [
        ...autoList.map((d) => ({ ...d, isManual: false })),
        ...(state.dupManualLinks || []).filter((m) => !autoList.some((a) => String(a.albumId) === String(m.albumId))),
      ];

      if (!merged.length) {
        statusEl.textContent = res
          ? `已扫描 ${res.scannedCount} 张站内候选专辑，未检测到明显重复专辑；如已知重复专辑链接或 ID，可在下方手动添加。`
          : "尚未执行检测，请点击右上角「重新全库检测」。";
        listEl.innerHTML = `<div class="sub-hint" style="text-align:center;padding:16px;">未发现疑似重复专辑</div>`;
        updateDupLaunchButton();
        return;
      }

      statusEl.textContent = `已扫描 ${res ? res.scannedCount : merged.length} 张站内专辑，找到 ${merged.length} 张候选重复专辑（高置信度项已默认勾选）：`;
      listEl.innerHTML = merged
        .map((d, idx) => {
          const checked = d.isManual || d.confidence === "high";
          return `
            <label class="dup-item${d.confidence === "high" ? " high" : ""}">
              <input type="checkbox" class="dup-item-chk" data-dup-url="${escapeHtml(d.url)}" ${checked ? "checked" : ""} style="margin-top:4px;accent-color:#e60026;" />
              ${d.picUrl ? `<img src="${escapeHtml(d.picUrl)}?param=96y96" referrerpolicy="no-referrer" alt="" />` : ""}
              <div class="dup-item-body">
                <div class="row" style="justify-content:space-between;gap:6px;">
                  <div>
                    <a href="${escapeHtml(d.url)}" target="_blank" rel="noopener" style="font-weight:700;font-size:13px;color:#0f172a;text-decoration:none;">${escapeHtml(d.name || `专辑 #${d.albumId}`)} ↗</a>
                    <span style="font-size:11px;color:#64748b;margin-left:4px;">#${escapeHtml(d.albumId)}</span>
                  </div>
                  ${d.isManual ? `<button type="button" class="btn btn-ghost btn-xs dup-rm-manual" data-manual-id="${escapeHtml(d.albumId)}">移除</button>` : ""}
                </div>
                <div style="font-size:12px;color:#475569;margin-top:2px;">
                  ${escapeHtml(d.artistText || "-")}${d.publishTime ? ` · ${escapeHtml(d.publishTime)}` : ""}${d.trackCount ? ` · ${d.trackCount} 首` : ""}
                </div>
                <div class="row" style="gap:4px;margin-top:4px;">
                  ${
                    d.isManual
                      ? `<span class="pill blue">手动添加</span>`
                      : `<span class="pill ${d.confidence === "high" ? "amber" : ""}">${d.confidence === "high" ? "高度疑似重复" : "可能重复"}</span>`
                  }
                  ${d.sourceLabel ? `<span class="pill ${d.isOfficial ? "blue" : "purple"}">${escapeHtml(d.sourceLabel)}</span>` : ""}
                  ${d.trackCount ? `<span class="pill ${d.losslessCount > 0 ? "green" : ""}">无损 ${d.losslessCount}/${d.trackCount}</span>` : ""}
                  ${(d.reasons || []).map((rs) => `<span class="pill">${escapeHtml(rs)}</span>`).join("")}
                </div>
                <div style="font-size:11px;color:#64748b;margin-top:3px;font-family:Consolas,monospace;">${escapeHtml(d.url)}</div>
              </div>
            </label>
          `;
        })
        .join("");

      listEl.querySelectorAll(".dup-item-chk").forEach((cb) => cb.addEventListener("change", updateDupLaunchButton));
      listEl.querySelectorAll(".dup-rm-manual").forEach((btn) => {
        btn.addEventListener("click", (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          const rmId = btn.dataset.manualId;
          state.dupManualLinks = (state.dupManualLinks || []).filter((x) => String(x.albumId) !== String(rmId));
          renderDupAlbumModal();
        });
      });
      updateDupLaunchButton();
    }

    function updateDupHeaderAndBanner() {
      const btn = $("btnOpenDupModal");
      const banner = $("dupAlertBanner");
      const bannerText = $("dupAlertBannerText");
      const dups = (state.dupScanResult && state.dupScanResult.duplicates) || [];
      const highCnt = dups.filter((d) => d.confidence === "high").length;
      if (btn) {
        if (state.dupScanning) {
          btn.textContent = "🔁 检测重复中...";
        } else if (dups.length > 0) {
          btn.textContent = `🔁 发现 ${dups.length} 张重复专辑`;
          btn.classList.add("btn-primary");
          btn.classList.remove("btn-secondary");
        } else {
          btn.textContent = "🔁 重复专辑报重";
          btn.classList.remove("btn-primary");
          btn.classList.add("btn-secondary");
        }
      }
      if (banner && bannerText) {
        if (dups.length > 0 && !state.dupBannerDismissed) {
          const first = dups[0];
          bannerText.textContent =
            `⚠️ 检测到网易云站内有 ${dups.length} 张疑似重复专辑` +
            (highCnt ? `（其中 ${highCnt} 张高度疑似，如「${first.name}」#${first.albumId} · ${first.sourceLabel}）` : "") +
            `，可一键打开报重页自动填表`;
          banner.classList.remove("hidden");
        } else {
          banner.classList.add("hidden");
        }
      }
    }

    async function runDuplicateAlbumScan({ openModal = false, force = false } = {}) {
      if (!state.origAlbum) return;
      if (openModal) {
        $("dupAlbumModal").classList.remove("hidden");
      }
      if (state.dupScanning) {
        if (openModal) renderDupAlbumModal();
        return;
      }
      if (!force && state.dupScanResult) {
        updateDupHeaderAndBanner();
        if (openModal) renderDupAlbumModal();
        return;
      }
      state.dupScanning = true;
      updateDupHeaderAndBanner();
      if (openModal) renderDupAlbumModal();
      try {
        const res = await Eng.detectDuplicateNcmAlbums(state.origAlbum, { requestFn: gmRequest });
        state.dupScanResult = res;
      } catch (_) {
        state.dupScanResult = { duplicates: [], scannedCount: 0, queries: [] };
      } finally {
        state.dupScanning = false;
        updateDupHeaderAndBanner();
        if (!$("dupAlbumModal").classList.contains("hidden")) {
          renderDupAlbumModal();
        }
      }
    }

    // =========================================================================
    // 6I. Wire All UI Events
    // =========================================================================
    $("swOpenBtn").addEventListener("click", () => {
      $("swOverlay").classList.remove("hidden");
      if (!state.origAlbum) loadCurrentAlbumData();
      if (!sessionUpdateChecked) {
        sessionUpdateChecked = true;
        checkScriptUpdate(false).then((info) => {
          if (info && info.hasUpdate) applyUpdateUi(info, false);
        });
      }
    });
    $("btnClosePanel").addEventListener("click", () => {
      hideFloatingTip();
      hideCoverFloatPreview();
      $("swOverlay").classList.add("hidden");
    });
    $("btnReloadAlbum").addEventListener("click", () => loadCurrentAlbumData());
    $("btnOpenSettings").addEventListener("click", () => openSettingsModal(false));

    $("swVerBtn").addEventListener("click", async () => {
      if (
        latestUpdateInfo &&
        latestUpdateInfo.hasUpdate &&
        latestUpdateInfo.remoteVersion &&
        compareSemver(latestUpdateInfo.remoteVersion, SCRIPT_VERSION) > 0
      ) {
        window.open(UPDATE_URL, "_blank", "noopener");
        $("btnBannerRefreshPage").classList.remove("hidden");
        return;
      }
      $("swVerBtn").textContent = "检查中...";
      const info = await checkScriptUpdate(true);
      if (info) applyUpdateUi(info, true);
      else $("swVerBtn").textContent = `版本号：${SCRIPT_VERSION}`;
    });
    $("btnBannerUpdateNow").addEventListener("click", () => {
      window.open(UPDATE_URL, "_blank", "noopener");
      $("btnBannerRefreshPage").classList.remove("hidden");
    });
    $("btnBannerRefreshPage").addEventListener("click", () => (uiWin || window).location.reload());
    $("btnBannerDismissUpdate").addEventListener("click", () => $("wbUpdateBanner").classList.add("hidden"));

    // Drag & Drop local folder onto workbench window
    const wbWinEl = $("wbWindow");
    let dragDepth = 0;
    wbWinEl.addEventListener("dragenter", (e) => {
      if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes("Files")) {
        e.preventDefault();
        dragDepth += 1;
        $("wbDropOverlay").classList.remove("hidden");
      }
    });
    wbWinEl.addEventListener("dragover", (e) => {
      if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes("Files")) {
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
      }
    });
    wbWinEl.addEventListener("dragleave", () => {
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) $("wbDropOverlay").classList.add("hidden");
    });
    wbWinEl.addEventListener("drop", async (e) => {
      e.preventDefault();
      dragDepth = 0;
      $("wbDropOverlay").classList.add("hidden");
      const items = Array.from((e.dataTransfer && e.dataTransfer.items) || []);
      const entries = [];
      let label = "拖拽文件夹";
      for (const it of items) {
        const we = typeof it.webkitGetAsEntry === "function" ? it.webkitGetAsEntry() : null;
        if (we) {
          if (we.isDirectory) label = we.name;
          const sub = await collectWebkitDropEntries(we);
          entries.push(...sub);
        } else if (it.kind === "file") {
          const f = it.getAsFile();
          if (f) entries.push({ file: f, relativePath: f.name });
        }
      }
      if (entries.length) await ingestLocalEntries(entries, label);
    });

    // Reference search & direct URL
    $("btnToggleRefCard").addEventListener("click", () => {
      const hidden = $("refCardBody").classList.toggle("hidden");
      $("btnToggleRefCard").textContent = hidden ? "展开" : "收起";
    });
    $("btnToggleAlbumCard").addEventListener("click", () => {
      const hidden = $("albumEditBody").classList.toggle("hidden");
      $("btnToggleAlbumCard").textContent = hidden ? "展开" : "收起";
    });

    function setRefSearchProgress(pct, phase = "running") {
      const wrap = $("refSearchProgressWrap");
      const bar = $("refSearchProgressBar");
      const pctEl = $("refSearchProgressPct");
      if (!wrap || !bar || !pctEl) return;
      const clamped = Math.max(0, Math.min(100, Math.round(Number(pct) || 0)));
      wrap.classList.remove("hidden");
      bar.style.width = `${clamped}%`;
      bar.classList.toggle("running", phase === "running");
      bar.classList.toggle("done", phase === "done");
      pctEl.classList.toggle("done", phase === "done");
      pctEl.textContent = `${clamped}%`;
    }

    function hideRefSearchProgress() {
      const wrap = $("refSearchProgressWrap");
      const bar = $("refSearchProgressBar");
      const pctEl = $("refSearchProgressPct");
      if (wrap) wrap.classList.add("hidden");
      if (bar) {
        bar.style.width = "0%";
        bar.classList.remove("running", "done");
      }
      if (pctEl) {
        pctEl.textContent = "0%";
        pctEl.classList.remove("done");
      }
    }

    const ALL_REF_PLATFORMS = ["Discogs", "Bandcamp", "Apple Music", "Deezer", "Spotify", "YouTube Music", "MusicBrainz"];
    let refSearchSeq = 0;

    const renderRefStatusPills = (liveStatuses) => {
      $("refStatusStrip").innerHTML = ALL_REF_PLATFORMS.map((plat) => {
        const x = liveStatuses.get(plat) || { platform: plat, status: "loading", count: 0, note: "" };
        if (x.status === "loading") {
          return `<span class="pill blue">${escapeHtml(x.platform)} · 检索中</span>`;
        }
        const cls = x.status === "ok" ? "green" : x.status === "error" ? "red" : x.status === "skipped" ? "amber" : "";
        const txt = x.status === "ok" ? `${x.platform} (${x.count})` : `${x.platform}${x.note ? `·${x.note}` : ""}`;
        return `<span class="pill ${cls}">${escapeHtml(txt)}</span>`;
      }).join("");
    };

    const doRefSearch = async () => {
      const album = String($("refSearchAlbum").value || "").trim();
      const artist = String($("refSearchArtist").value || "").trim();
      if (!album) return;
      const seq = ++refSearchSeq;
      const startedAt = Date.now();
      const btn = $("btnRunRefSearch");
      btn.disabled = true;
      btn.textContent = "检索中...";

      const totalPlatforms = ALL_REF_PLATFORMS.length;
      const liveStatuses = new Map(ALL_REF_PLATFORMS.map((p) => [p, { platform: p, status: "loading", count: 0, note: "" }]));
      const runningItems = [];
      let doneCount = 0;

      const prio = Array.isArray(state.settings.sourcePriority) && state.settings.sourcePriority.length
        ? state.settings.sourcePriority
        : Eng.DEFAULT_PLATFORM_PRIORITY;
      const prioRank = (p) => {
        const idx = prio.indexOf(p);
        return idx >= 0 ? idx : 99;
      };
      const sortCandidates = (list) =>
        list.slice().sort((a, b) => {
          const diff = (b.matchScore || 0) - (a.matchScore || 0);
          if (Math.abs(diff) > 0.08) return diff;
          return prioRank(a.platform) - prioRank(b.platform);
        });

      $("refSearchStatus").textContent = "正在并发检索 Discogs、Bandcamp、Apple Music、Deezer、Spotify、YouTube Music、MusicBrainz...";
      setRefSearchProgress(8, "running");
      renderRefStatusPills(liveStatuses);

      try {
        const res = await metaClient.searchAllPlatforms(album, artist, state.settings, (st, items) => {
          if (seq !== refSearchSeq) return;
          liveStatuses.set(st.platform, st);
          doneCount += 1;
          if (Array.isArray(items) && items.length) {
            runningItems.push(...items);
            const prevRef = state.candidates[state.selectedRefIdx] || null;
            state.candidates = sortCandidates(runningItems);
            if (prevRef) {
              const keptIdx = state.candidates.findIndex((c) => c.url && prevRef.url && c.url === prevRef.url && c.platform === prevRef.platform);
              state.selectedRefIdx = keptIdx >= 0 ? keptIdx : 0;
            } else {
              state.selectedRefIdx = state.candidates.length ? 0 : -1;
            }
            items.forEach((c) => {
              if (c.coverUrl) {
                addCoverToPool({ id: `cov_${c.platform}_${c.id}`, label: c.platform, url: c.coverUrl, width: c.coverWidth, height: c.coverHeight });
              }
            });
            renderCandidates();
            renderSongTable();
          }
          renderRefStatusPills(liveStatuses);
          const pct = Math.min(95, Math.round(10 + (doneCount / totalPlatforms) * 85));
          setRefSearchProgress(pct, "running");
          const pending = ALL_REF_PLATFORMS.filter((p) => (liveStatuses.get(p) || {}).status === "loading");
          $("refSearchStatus").textContent = pending.length
            ? `已完成 ${doneCount}/${totalPlatforms} 个平台（已找到 ${runningItems.length} 条候选），正在等待 ${pending.join("、")}...`
            : `正在整理合并全平台检索结果（共 ${runningItems.length} 条候选）...`;
        });
        if (seq !== refSearchSeq) return;

        const prevRef = state.candidates[state.selectedRefIdx] || null;
        state.candidates = res.candidates;
        if (prevRef) {
          const keptIdx = state.candidates.findIndex((c) => c.url && prevRef.url && c.url === prevRef.url && c.platform === prevRef.platform);
          state.selectedRefIdx = keptIdx >= 0 ? keptIdx : res.candidates.length ? 0 : -1;
        } else {
          state.selectedRefIdx = res.candidates.length ? 0 : -1;
        }
        state.expandedCandTracks.clear();
        res.candidates.forEach((c) => {
          if (c.coverUrl) {
            addCoverToPool({ id: `cov_${c.platform}_${c.id}`, label: c.platform, url: c.coverUrl, width: c.coverWidth, height: c.coverHeight });
          }
        });
        setRefSearchProgress(100, "done");
        const elapsedTxt = `（用时 ${((Date.now() - startedAt) / 1000).toFixed(1)}s）`;
        $("refSearchStatus").textContent = state.candidates.length
          ? `全平台检索完成，共找到 ${state.candidates.length} 个候选版本${elapsedTxt}。`
          : `未检索到候选版本${elapsedTxt}，可调整关键词或直接粘贴专辑直链解析。`;
        renderCandidates();
        renderSongTable();
      } catch (e) {
        if (seq !== refSearchSeq) return;
        hideRefSearchProgress();
        $("refSearchStatus").textContent = `检索失败：${(e && e.message) || "未知错误"}`;
      } finally {
        if (seq === refSearchSeq) {
          btn.disabled = false;
          btn.textContent = "🔍 检索参考资料";
        }
      }
    };
    $("btnRunRefSearch").addEventListener("click", doRefSearch);
    $("refSearchAlbum").addEventListener("keydown", (e) => { if (e.key === "Enter") doRefSearch(); });
    $("refSearchArtist").addEventListener("keydown", (e) => { if (e.key === "Enter") doRefSearch(); });

    const doParseRefUrl = async () => {
      const url = String($("refDirectUrl").value || "").trim();
      if (!url) return;
      const btn = $("btnParseRefUrl");
      btn.disabled = true;
      btn.textContent = "解析中...";
      $("refSearchStatus").textContent = "正在解析专辑直链...";
      setRefSearchProgress(35, "running");
      try {
        const item = await metaClient.parseDirectReferenceUrl(url, state.settings);
        item.matchScore = 1;
        state.candidates = [item, ...state.candidates.filter((c) => c.url !== item.url)];
        state.selectedRefIdx = 0;
        if (item.coverUrl) {
          addCoverToPool({ id: `cov_url_${Date.now()}`, label: `${item.platform} (直链)`, url: item.coverUrl, width: item.coverWidth, height: item.coverHeight });
        }
        setPrimarySourceUrl(item.url || url);
        renderCandidates();
        renderSongTable();
        setRefSearchProgress(100, "done");
        $("refSearchStatus").textContent = `已成功解析 ${item.platform} 专辑《${item.title}》（${(item.tracks || []).length} 首）并加入候选列表。`;
        $("refStatusStrip").innerHTML = `<span class="pill green">✅ 直链解析成功：${escapeHtml(item.platform)} · ${escapeHtml(item.title)} (${(item.tracks || []).length} 首)</span>`;
      } catch (e) {
        hideRefSearchProgress();
        $("refSearchStatus").textContent = `直链解析失败：${(e && e.message) || "未知错误"}`;
        $("refStatusStrip").innerHTML = `<span class="pill red">❌ ${escapeHtml(e.message)}</span>`;
      } finally {
        btn.disabled = false;
        btn.textContent = "🔗 解析专辑直链";
      }
    };
    $("btnParseRefUrl").addEventListener("click", doParseRefUrl);
    $("refDirectUrl").addEventListener("keydown", (e) => { if (e.key === "Enter") doParseRefUrl(); });

    // Local audio folder picker
    $("btnPickAudioDir").addEventListener("click", async () => {
      const pickerWin = getPickerWindow();
      if (pickerWin && typeof pickerWin.showDirectoryPicker === "function") {
        try {
          const opts = { mode: "read" };
          if (state.defaultAudioDirHandle) opts.startIn = state.defaultAudioDirHandle;
          else if (state.settings.defaultAudioStartIn) opts.startIn = state.settings.defaultAudioStartIn;
          const dirHandle = await pickerWin.showDirectoryPicker(opts);
          const entries = await collectDirHandleEntries(dirHandle);
          await ingestLocalEntries(entries, dirHandle.name);
          return;
        } catch (err) {
          if (err && err.name === "AbortError") return;
        }
      }
      $("fallbackDirInput").value = "";
      $("fallbackDirInput").click();
    });
    $("fallbackDirInput").addEventListener("change", async (ev) => {
      const files = Array.from(ev.target.files || []);
      if (!files.length) return;
      await ingestLocalEntries(files.map((f) => ({ file: f, relativePath: f.webkitRelativePath || f.name })), "本地目录");
    });
    $("btnClearLocalAudio").addEventListener("click", () => {
      state.localFiles = [];
      state.localFileMap.clear();
      state.ignoredExtraFileIds.clear();
      state.appliedSwapRecords = [];
      state.localCueDetected = false;
      state.songs.forEach((s) => {
        const d = state.songDrafts.get(s.songId);
        if (!d) return;
        d.localFileId = "";
        d.replaceAudio = false;
        d.matchInfo = null;
        syncTrackRevision(s, d, false);
      });
      $("preImportBar").classList.remove("active");
      $("btnClearLocalAudio").classList.add("hidden");
      $("localImportHint").textContent = "导入本地音频文件夹（支持直接拖拽至此窗口）后，将自动智能匹配当前专辑各首单曲，并对多余音频智能检测询问";
      renderDiagBar();
      renderSongTable();
    });

    // Album fields, Genre dropdown, Subtitle presets, Album Desc Quote
    $("albumGenreDisplay").addEventListener("click", (e) => {
      e.stopPropagation();
      if (state.lockedMap.songTags) return;
      $("subtitlePresetMenu").classList.add("hidden");
      $("albumDescMenu").classList.add("hidden");
      $("albumGenreDropdown").classList.toggle("hidden");
    });
    $("btnSubtitlePresetMenu").addEventListener("click", (e) => {
      e.stopPropagation();
      $("albumGenreDropdown").classList.add("hidden");
      $("albumDescMenu").classList.add("hidden");
      $("subtitlePresetMenu").classList.toggle("hidden");
    });
    $("subtitlePresetMenu").querySelectorAll("button[data-preset]").forEach((b) => {
      b.addEventListener("click", () => {
        $("subtitlePresetMenu").classList.add("hidden");
        openSubtitlePresetModal(b.dataset.preset);
      });
    });
    $("btnAlbumDescMenu").addEventListener("click", (e) => {
      e.stopPropagation();
      $("albumGenreDropdown").classList.add("hidden");
      $("subtitlePresetMenu").classList.add("hidden");
      $("albumDescMenu").classList.toggle("hidden");
    });
    shadow.addEventListener("click", () => {
      $("albumGenreDropdown").classList.add("hidden");
      $("subtitlePresetMenu").classList.add("hidden");
      $("albumDescMenu").classList.add("hidden");
    });

    const bindAlbInput = (elId, key, extraFn = null) => {
      $(elId).addEventListener("input", (ev) => {
        state.albumDraft[key] = ev.target.value;
        if (typeof extraFn === "function") extraFn(ev.target.value);
        updateAlbumDiffBadges();
      });
    };
    bindAlbInput("edAlbumName", "name", (val) => {
      state.origAlbumTitleForFmt = val;
      state.formatSourceAlbumTitle = null;
      resetFmtDone("album");
      $("btnRestoreOrigAlbumTitle").classList.add("hidden");
      refreshFormatNormCard();
    });
    bindAlbInput("edAlbumSub", "subTitle");
    bindAlbInput("edAlbumTrans", "transName");
    bindAlbInput("edAlbumCompany", "company");
    bindAlbInput("edAlbumDate", "publishTime", () => validateAlbumDateUi());
    bindAlbInput("edAlbumDesc", "description");
    $("edAlbumType").addEventListener("change", (ev) => {
      state.albumDraft.type = ev.target.value;
      updateAlbumDiffBadges();
    });
    $("btnSetNoLabel").addEventListener("click", () => {
      if (state.lockedMap.company) return;
      state.albumDraft.company = "No Label";
      $("edAlbumCompany").value = "No Label";
      updateAlbumDiffBadges();
    });
    $("btnAddAlbumArtist").addEventListener("click", () => openArtistModal({ scope: "album" }, ""));
    $("btnSetAlbumVA").addEventListener("click", () => {
      if (state.lockedMap.artistIds) return;
      state.albumDraft.artists = [{ name: "Various Artists", ncm_id: VA_NCM_ID, ncm_name: "Various Artists", unlinked: false }];
      renderAlbumForm();
    });

    // Album Revision Source/Notes & Template Auto-Sync
    $("btnSyncAlbumTplAuto").addEventListener("click", () => syncAlbumRevisionFromDiff(null, true));
    $("edAlbumSource").addEventListener("input", (ev) => {
      state.albumRev.customSource = true;
      state.albumRev.sourceText = ev.target.value;
    });
    $("edAlbumNotes").addEventListener("input", (ev) => {
      state.albumRev.autoSync = false;
      state.albumRev.customNotes = ev.target.value;
      state.albumRev.notesText = ev.target.value;
    });
    $("btnResetAlbumDraft").addEventListener("click", () => {
      if (!state.origAlbum) return;
      const o = state.origAlbum;
      state.albumDraft = {
        replaceCover: false,
        coverFile: null,
        name: o.name,
        subTitle: o.subTitle,
        type: o.type,
        transName: o.transName,
        company: o.company,
        publishTime: o.publishTime,
        description: o.description,
        artists: o.artists.map((a) => ({ ...a })),
        genres: o.genres.slice(),
      };
      state.origAlbumTitleForFmt = null;
      state.formatSourceAlbumTitle = null;
      resetFmtDone("album");
      $("btnRestoreOrigAlbumTitle").classList.add("hidden");
      $("coverModeBtns").classList.add("hidden");
      $("coverMetaInfo").textContent = "";
      renderAlbumForm();
    });

    // Format Normalization Card Wiring (100% Upload Helper)
    const FORMAT_HELP_TIP_HTML = [
      `<div style="font-weight:700;font-size:12.5px;margin-bottom:6px;color:#fff;">✨ 格式规范化说明</div>`,
      `<div style="margin-bottom:4px;"><strong>① Discogs 规范：</strong>所有英文单词首字母大写，同时按规则与词表保留全大写缩写。</div>`,
      `<div style="margin-bottom:4px;"><strong>② RYM 规范：</strong>句首、句尾及实词首字母大写，常见冠词/短介词/连词（如 the、of、in、and）保持小写，同时保留全大写缩写。</div>`,
      `<div style="margin-bottom:4px;"><strong>③ 全部小写 / ④ 全部大写：</strong>整段统一转为全小写或全大写。</div>`,
      `<div style="margin-bottom:4px;"><strong>自定义全大写词表：</strong>可在右上角「⚙️ 设置与记忆库」中维护词表（含内置默认词表，如 EP、OST）。</div>`,
      `<div><strong>全/半角标点检测：</strong>自动检测西文含全角/弯引号及中日文含半角标点（放行 Live / Remix / Feat. 等英文后缀），检出时提供一键转换。</div>`,
    ].join("");
    const fmtHelpEl = $("formatHelpInfoBtn");
    fmtHelpEl.addEventListener("mouseenter", () => showFloatingTipFor(fmtHelpEl, FORMAT_HELP_TIP_HTML));
    fmtHelpEl.addEventListener("mouseleave", hideFloatingTip);
    fmtHelpEl.addEventListener("focus", () => showFloatingTipFor(fmtHelpEl, FORMAT_HELP_TIP_HTML));
    fmtHelpEl.addEventListener("blur", hideFloatingTip);

    $("trackTitleFormatSelect").addEventListener("change", () => {
      resetFmtDone("all");
      refreshFormatNormCard();
    });
    $("btnFormatAlbumTitle").addEventListener("click", () => {
      formatAlbumTitleNow($("trackTitleFormatSelect").value || "title_all");
    });
    $("btnApplyTitleFormat").addEventListener("click", () => {
      if (formatTracksNow($("trackTitleFormatSelect").value || "title_all")) renderSongTable();
    });
    $("btnFormatUnlinkedArtists").addEventListener("click", () => {
      if (formatUnlinkedArtistsNow($("trackTitleFormatSelect").value || "title_all")) {
        renderAlbumForm();
        renderSongTable();
      }
    });
    $("btnFormatAllTitles").addEventListener("click", () => {
      const mode = $("trackTitleFormatSelect").value || "title_all";
      const didAlb = formatAlbumTitleNow(mode);
      const didTrk = formatTracksNow(mode);
      const didArt = formatUnlinkedArtistsNow(mode);
      if (didAlb || didTrk || didArt) {
        state.fmtDone.all = true;
        if (didAlb || didArt) renderAlbumForm();
        if (didTrk || didArt) renderSongTable();
        else refreshFormatNormCard();
      }
    });
    $("btnRestoreOrigAlbumTitle").addEventListener("click", () => {
      if (typeof state.origAlbumTitleForFmt === "string") state.albumDraft.name = state.origAlbumTitleForFmt;
      state.formatSourceAlbumTitle = null;
      resetFmtDone("album");
      $("btnRestoreOrigAlbumTitle").classList.add("hidden");
      renderAlbumForm();
    });
    $("btnRestoreOrigTitles").addEventListener("click", () => {
      state.songDrafts.forEach((d) => {
        if (typeof d._orig_title === "string") d.name = d._orig_title;
        d._format_source_title = null;
      });
      resetFmtDone("tracks");
      $("btnRestoreOrigTitles").classList.add("hidden");
      renderSongTable();
    });
    $("btnRestoreOrigUnlinkedArtists").addEventListener("click", () => {
      collectUnlinkedArtistRefs().forEach(({ obj }) => {
        if (typeof obj._orig_name === "string") obj.name = obj._orig_name;
        delete obj._format_source_name;
      });
      resetFmtDone("unlinked");
      $("btnRestoreOrigUnlinkedArtists").classList.add("hidden");
      renderAlbumForm();
      renderSongTable();
    });

    // Cover mode buttons & toggle
    $("chkReplaceCover").addEventListener("change", (ev) => {
      state.albumDraft.replaceCover = ev.target.checked && !!state.albumDraft.coverFile;
      updateAlbumDiffBadges();
    });
    $("coverModeBtns").querySelectorAll("button[data-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (state.selectedCoverId) selectCoverItem(state.selectedCoverId, btn.dataset.mode);
      });
    });

    // Song batch selection, expand/collapse, disc-split & reorder controls
    $("btnAlignOrderFromRef").addEventListener("click", () => {
      const refCand = getActiveRefCandidate();
      if (!refCand || !Array.isArray(refCand.tracks) || !refCand.tracks.length) {
        logBatch("请先在 ① 中检索并选中一个包含曲目列表的参考资料。");
        return;
      }
      state.songs = Eng.reorderSongsByReferenceTracks(state.songs, refCand.tracks);
      updateAlbumDiffBadges();
      renderSongTable();
      const od = getTrackOrderDiff();
      logBatch(od.changed ? `已按 [${refCand.platform}] 对齐曲序/分碟（${od.summary}），点击⑥「填入当前专辑页修改」时将自动同步。` : `当前曲序与分碟已和 [${refCand.platform}] 一致。`);
    });
    $("btnResetTrackOrder").addEventListener("click", () => {
      if (!state.origSongs.length) return;
      state.songs = Eng.normalizeContiguousDiscs(state.origSongs.map((s) => ({ ...s })));
      updateAlbumDiffBadges();
      renderSongTable();
    });

    // Hover-between-rows Disc Split Overlay (Aligned 1:1 with Upload Helper)
    const songTableWrapEl = $("songTableWrap");
    const splitOvEl = $("trackSplitOverlay");
    const splitToggleBtn = $("btnTrackSplitToggle");
    if (songTableWrapEl && splitOvEl && splitToggleBtn) {
      songTableWrapEl.addEventListener("mousemove", (e) => {
        if (state.draggingSongIdx >= 0 || state.songs.length < 2) {
          hideTrackSplitOverlay();
          return;
        }
        if (splitOvEl.contains(e.target)) return;
        const rows = Array.from($("songTableBody").querySelectorAll("tr[data-song-id]"));
        if (rows.length < 2) {
          hideTrackSplitOverlay();
          return;
        }
        const wrapRect = songTableWrapEl.getBoundingClientRect();
        let bestIdx = -1;
        let bestDist = 999;
        let bestY = 0;
        for (let i = 1; i < rows.length; i++) {
          const r = rows[i].getBoundingClientRect();
          const dist = Math.abs(e.clientY - r.top);
          if (dist <= 11 && dist < bestDist) {
            bestDist = dist;
            bestIdx = i;
            bestY = r.top - wrapRect.top + songTableWrapEl.scrollTop;
          }
        }
        if (bestIdx >= 1 && bestIdx < state.songs.length) {
          const isAlreadySplit = Number(state.songs[bestIdx].disc || 1) > Number(state.songs[bestIdx - 1].disc || 1);
          splitOvEl.dataset.splitIdx = String(bestIdx);
          splitOvEl.style.top = `${Math.round(bestY)}px`;
          splitToggleBtn.textContent = isAlreadySplit ? "✕ 取消分碟" : "✂ 在此分碟";
          splitToggleBtn.classList.toggle("is-merge", isAlreadySplit);
          splitOvEl.classList.remove("hidden");
        } else {
          hideTrackSplitOverlay();
        }
      });
      songTableWrapEl.addEventListener("mouseleave", hideTrackSplitOverlay);
      splitToggleBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        const splitIdx = parseInt(splitOvEl.dataset.splitIdx || "", 10);
        if (!Number.isInteger(splitIdx) || splitIdx < 1 || splitIdx >= state.songs.length) return;
        state.songs = Eng.toggleDiscSplitAt(state.songs, splitIdx);
        hideTrackSplitOverlay();
        updateAlbumDiffBadges();
        renderSongTable();
      });
    }

    $("btnExpandAllSongs").addEventListener("click", () => {
      state.songDrafts.forEach((d) => { d.expanded = true; });
      renderSongTable();
    });
    $("btnCollapseAllSongs").addEventListener("click", () => {
      state.songDrafts.forEach((d) => { d.expanded = false; d.expandedMore = false; });
      renderSongTable();
    });
    $("activeRefSourceSel").addEventListener("change", (ev) => {
      const idx = parseInt(ev.target.value, 10);
      if (Number.isFinite(idx) && idx >= 0 && state.candidates[idx]) {
        state.selectedRefIdx = idx;
        renderCandidates();
        renderSongTable();
      }
    });
    $("btnRefreshAllTrackTpls").addEventListener("click", () => {
      state.songs.forEach((s) => {
        const d = state.songDrafts.get(s.songId);
        if (d) syncTrackRevision(s, d, true);
      });
      renderSongTable();
    });
    $("btnSelNeedUpgrade").addEventListener("click", () => {
      for (const s of state.songs) {
        const d = state.songDrafts.get(s.songId);
        if (!d) continue;
        const lf = d.localFileId ? state.localFileMap.get(d.localFileId) : null;
        d.checked = !!(s.status.needsUpgrade && lf && !lf.oversized && lf.isNcmSupported);
      }
      renderSongTable();
    });
    $("btnSelMatchedAudio").addEventListener("click", () => {
      for (const s of state.songs) {
        const d = state.songDrafts.get(s.songId);
        if (!d) continue;
        const lf = d.localFileId ? state.localFileMap.get(d.localFileId) : null;
        d.checked = !!(lf && !lf.oversized && lf.isNcmSupported);
      }
      renderSongTable();
    });
    $("btnSelAllSongs").addEventListener("click", () => {
      state.songDrafts.forEach((d) => { d.checked = true; });
      renderSongTable();
    });
    $("btnSelNoneSongs").addEventListener("click", () => {
      state.songDrafts.forEach((d) => { d.checked = false; });
      renderSongTable();
    });
    $("globalAudioErrSel").value = String(state.settings.defaultAudioErrorType || 2);
    $("globalAudioErrSel").addEventListener("change", (ev) => {
      const val = Number(ev.target.value) || 2;
      state.songDrafts.forEach((d) => { d.audioErrorType = val; });
      renderSongTable();
    });
    $("btnBatchLang").addEventListener("click", () => openLangModal({ scope: "batch" }, []));

    // Global source link pool & safe parallel execution console
    $("btnOpenTemplateSettings").addEventListener("click", () => openSettingsModal(true));
    $("edGlobalSourceLinks").addEventListener("input", (ev) => {
      state.globalSourceLinks = ev.target.value.trim();
      syncAlbumRevisionFromDiff(null, false);
      refreshCandidatePickStates();
    });
    $("btnPropagateGlobalLinks").addEventListener("click", () => {
      state.globalSourceLinks = String($("edGlobalSourceLinks").value || "").trim();
      syncAlbumRevisionFromDiff(null, false);
      state.songs.forEach((s) => {
        const d = state.songDrafts.get(s.songId);
        if (d) {
          d.customSourceOverride = false;
          syncTrackRevision(s, d, false);
        }
      });
      renderSongTable();
      refreshCandidatePickStates();
      logBatch("已将默认参考资料链接同步到专辑及全部未自定义单曲。");
    });

    $("chkOpenFirstForeground").checked = !!state.settings.openFirstForeground;
    $("chkOpenFirstForeground").addEventListener("change", (ev) => {
      state.settings = saveSettings({ openFirstForeground: !!ev.target.checked });
    });

    $("btnStartUnifiedBatch").addEventListener("click", runUnifiedBatchAutofill);
    $("btnBatchStop").addEventListener("click", () => {
      clearPendingOpenTimers();
      const job = loadActiveJob();
      if (job) {
        job.status = "stopped";
        saveActiveJob(job);
        ipc.postMessage({ type: "job_stop", jobId: job.jobId });
        updateParallelBatchSummary(job);
      }
      setAlbumTabState("⏹已停止打开");
      updateFabBadge("");
      logBatch("⏹ 已停止继续打开剩余单曲标签页（已打开且填完的页面可继续手动核对提交）。");
    });

    // Duplicate Album Detection & Repeat-Error Modal Wiring
    $("btnOpenDupModal").addEventListener("click", () => runDuplicateAlbumScan({ openModal: true, force: !state.dupScanResult }));
    $("btnBannerOpenDupModal").addEventListener("click", () => runDuplicateAlbumScan({ openModal: true, force: false }));
    $("btnBannerDismissDup").addEventListener("click", () => {
      state.dupBannerDismissed = true;
      $("dupAlertBanner").classList.add("hidden");
    });
    $("closeDupAlbumModal").addEventListener("click", () => $("dupAlbumModal").classList.add("hidden"));
    $("btnDupRescan").addEventListener("click", () => runDuplicateAlbumScan({ openModal: true, force: true }));
    const addManualDup = async () => {
      const raw = String($("dupManualLinkInput").value || "").trim();
      const dupId = Eng.extractNcmAlbumIdFromInput(raw);
      if (!dupId || dupId === String(albumId)) {
        $("dupModalStatus").textContent = dupId === String(albumId)
          ? "不能填写当前正在编辑的专辑自身 ID，请输入其他重复专辑链接或 ID。"
          : "未能识别有效的网易云专辑链接或 ID（示例：https://music.163.com/#/album?id=123456）。";
        return;
      }
      const url = Eng.buildDuplicateAlbumUrl(dupId);
      if (!(state.dupManualLinks || []).some((x) => String(x.albumId) === dupId)) {
        let info = { albumId: dupId, url, name: `专辑 #${dupId}`, artistText: "", publishTime: "", picUrl: "", trackCount: 0, losslessCount: 0, isOfficial: false, sourceLabel: "", confidence: "high", reasons: ["手动添加"], isManual: true };
        try {
          const resp = await fetch(`/api/v1/album/${encodeURIComponent(dupId)}`, { credentials: "same-origin" });
          const data = await resp.json();
          if (data && data.code === 200) {
            const det = Eng.normalizeNcmAlbumResponse(data);
            const losslessCnt = det.songs.filter((s) => s.status && s.status.playable && !s.status.needsUpgrade).length;
            const offCnt = det.songs.filter((s) => s.status && s.status.isOfficialCopyright).length;
            const isOff = offCnt > 0 && offCnt >= det.songs.length / 2;
            info = {
              ...info,
              name: det.name || info.name,
              artistText: det.artists.map((a) => a.ncm_name || a.name).join(" / "),
              publishTime: det.publishTime || "",
              picUrl: det.picUrl || "",
              trackCount: det.songs.length,
              losslessCount: losslessCnt,
              isOfficial: isOff,
              sourceLabel: isOff ? "版权库" : "用户上传",
            };
          }
        } catch (_) {}
        state.dupManualLinks.push(info);
      }
      $("dupManualLinkInput").value = "";
      renderDupAlbumModal();
    };
    $("btnDupAddManual").addEventListener("click", addManualDup);
    $("dupManualLinkInput").addEventListener("keydown", (e) => { if (e.key === "Enter") addManualDup(); });
    $("btnDupLaunchRepeatError").addEventListener("click", () => {
      const links = Array.from($("dupAlbumList").querySelectorAll(".dup-item-chk:checked"))
        .map((cb) => cb.dataset.dupUrl)
        .filter(Boolean);
      if (!links.length) return;
      const notes = String($("dupModalNotes").value || "").trim();
      saveRepeatErrorJob(albumId, { links, notes });
      const targetUrl = `https://music.163.com/#/wiki/album-repeat-error?albumId=${encodeURIComponent(albumId)}`;
      $("dupAlbumModal").classList.add("hidden");
      if (typeof GM_openInTab === "function") {
        GM_openInTab(targetUrl, { active: true, insert: true, setParent: true });
      } else {
        window.open(targetUrl, "_blank");
      }
      logBatch(`已打开重复专辑报错页，将自动填入 ${links.length} 条冲突专辑链接与备注。`);
    });

    // Audio Hard Validation Block Modal Wiring
    const closeAudioBlockModal = () => $("audioBlockModal").classList.add("hidden");
    $("closeAudioBlockModal").addEventListener("click", closeAudioBlockModal);
    $("btnCloseAudioBlockModal").addEventListener("click", closeAudioBlockModal);
    $("btnUnbindBlockedAudio").addEventListener("click", () => {
      let cleared = 0;
      for (const item of lastBlockedAudioItems) {
        const s = state.songs.find((x) => String(x.songId) === String(item.songId));
        const d = s && state.songDrafts.get(s.songId);
        if (!d) continue;
        d.localFileId = "";
        d.replaceAudio = false;
        syncTrackRevision(s, d, false);
        const diff = Eng.computeSongEditDiff(s, { ...d, localFileName: "" });
        if (!diff.hasChanges) d.checked = false;
        cleared++;
      }
      lastBlockedAudioItems = [];
      closeAudioBlockModal();
      renderDiagBar();
      renderSongTable();
      if (cleared) logBatch(`🧹 已取消 ${cleared} 首超限/不支持音频单曲的换源绑定。`);
    });

    // Extra Local Audio Inquiry Modal Wiring
    const closeExtraModal = () => $("extraAudioModal").classList.add("hidden");
    $("closeExtraAudioModal").addEventListener("click", closeExtraModal);
    $("btnKeepAllExtraAudio").addEventListener("click", closeExtraModal);
    $("btnRematchExtraAudio").addEventListener("click", () => {
      state.ignoredExtraFileIds.clear();
      const { matchedCount, unmatchedActiveCount } = autoMatchLocalFilesToSongs({ openModalIfExtra: false });
      closeExtraModal();
      renderDiagBar();
      renderSongTable();
      logBatch(`已重新智能配对本地音频：匹配 ${matchedCount}/${state.songs.length} 首${unmatchedActiveCount ? `（仍余 ${unmatchedActiveCount} 个多出音频）` : ""}。`);
    });
    $("btnIgnoreAllExtraAudio").addEventListener("click", () => {
      $("extraAudioList")
        .querySelectorAll(".extra-audio-item[data-extra-fid]")
        .forEach((el) => state.ignoredExtraFileIds.add(el.dataset.extraFid));
      closeExtraModal();
      renderDiagBar();
      renderSongTable();
    });
    $("btnApplyExtraAudioModal").addEventListener("click", () => {
      let assigned = 0;
      let ignored = 0;
      $("extraAudioList")
        .querySelectorAll(".extra-audio-item[data-extra-fid]")
        .forEach((el) => {
          const fid = el.dataset.extraFid;
          const sel = el.querySelector(".extra-action-sel");
          const choice = sel ? sel.value : "";
          if (choice === "__IGNORE__") {
            state.ignoredExtraFileIds.add(fid);
            ignored++;
          } else if (choice) {
            const targetSong = state.songs.find((s) => String(s.songId) === String(choice));
            const targetDraft = targetSong && state.songDrafts.get(targetSong.songId);
            if (targetDraft) {
              const assignedFile = state.localFileMap.get(fid);
              targetDraft.localFileId = fid;
              targetDraft.replaceAudio = true;
              if (assignedFile && !assignedFile.oversized && assignedFile.isNcmSupported) {
                targetDraft.checked = true;
              }
              state.ignoredExtraFileIds.delete(fid);
              syncTrackRevision(targetSong, targetDraft, false);
              assigned++;
            }
          }
        });
      closeExtraModal();
      renderDiagBar();
      renderSongTable();
      if (assigned || ignored) {
        logBatch(`多余本地音频处理完成：手动配对 ${assigned} 个，忽略 ${ignored} 个。`);
      }
    });

    // 222-Language Modal Wiring
    $("closeLangModal").addEventListener("click", () => $("langModal").classList.add("hidden"));
    $("btnCancelLangModal").addEventListener("click", () => $("langModal").classList.add("hidden"));
    $("langModalSearch").addEventListener("input", renderLangModalGrid);
    $("langModalTabs").querySelectorAll("button[data-lang-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.langPickerTab = btn.dataset.langTab || "all";
        if ($("langModalSearch").value.trim()) $("langModalSearch").value = "";
        renderLangModalGrid();
      });
    });
    $("btnClearLangModal").addEventListener("click", () => {
      state.langPickerDraft = [];
      state.langPickerWarnMsg = "";
      renderLangModalGrid();
    });
    $("btnConfirmLangModal").addEventListener("click", () => {
      const t = state.langPickerTarget;
      const picked = Eng.normalizeLanguageList(state.langPickerDraft, []);
      if (t) {
        if (t.scope === "batch") {
          state.songs.forEach((s) => {
            const d = state.songDrafts.get(s.songId);
            if (d && d.checked) {
              d.languages = picked.slice();
              syncTrackRevision(s, d, false);
            }
          });
        } else if (t.scope === "song") {
          const origS = state.songs.find((x) => x.songId === t.songId);
          const d = state.songDrafts.get(t.songId);
          if (d) {
            d.languages = picked.slice();
            if (d.languages.length) d.checked = true;
            if (origS) syncTrackRevision(origS, d, false);
          }
        }
        renderSongTable();
      }
      $("langModal").classList.add("hidden");
    });

    // Subtitle Preset Modal Wiring
    const closeSubPreset = () => $("subtitlePresetModal").classList.add("hidden");
    $("closeSubtitlePresetModal").addEventListener("click", closeSubPreset);
    $("btnCancelSubtitlePreset").addEventListener("click", closeSubPreset);
    $("subtitlePresetInput").addEventListener("input", () => {
      const formatted = Eng.formatSubtitlePreset(state.subtitlePresetKind, $("subtitlePresetInput").value);
      $("subtitlePresetPreview").textContent = `预览：${formatted || "-"}`;
    });
    const commitSubPreset = () => {
      const formatted = Eng.formatSubtitlePreset(state.subtitlePresetKind, $("subtitlePresetInput").value);
      if (formatted && !state.lockedMap.albumSubTitle) {
        state.albumDraft.subTitle = formatted;
        $("edAlbumSub").value = formatted;
        updateAlbumDiffBadges();
      }
      closeSubPreset();
    };
    $("btnConfirmSubtitlePreset").addEventListener("click", commitSubPreset);
    $("subtitlePresetInput").addEventListener("keydown", (e) => { if (e.key === "Enter") commitSubPreset(); });

    // Artist Modal Wiring
    $("closeArtistModal").addEventListener("click", () => $("artistModal").classList.add("hidden"));
    $("btnRunArtistSearch").addEventListener("click", runArtistSearch);
    $("artistSearchInp").addEventListener("keydown", (ev) => { if (ev.key === "Enter") runArtistSearch(); });
    $("btnAddUnlinkedArtist").addEventListener("click", () => {
      const name = String($("artistSearchInp").value || "").trim();
      if (!name) return;
      commitPickedArtist({ name, ncm_id: "", ncm_name: "", unlinked: true });
    });

    // Settings Modal Wiring
    $("closeSettingsModal").addEventListener("click", () => $("settingsModal").classList.add("hidden"));
    $("btnToggleDiscogsToken").addEventListener("click", () => {
      $("setDiscogsToken").type = $("setDiscogsToken").type === "password" ? "text" : "password";
    });
    $("btnToggleSpotifySecret").addEventListener("click", () => {
      $("setSpotifyCsec").type = $("setSpotifyCsec").type === "password" ? "text" : "password";
    });
    $("setDefaultAudioStartIn").addEventListener("change", renderDefaultAudioDirStatus);
    $("setCustomUpper").addEventListener("input", updateCustomUpperCount);
    $("btnToggleBuiltinUpper").addEventListener("click", () => {
      const hidden = $("builtinUpperBox").classList.toggle("hidden");
      $("btnToggleBuiltinUpper").textContent = hidden ? "查看内置默认词表 ▾" : "收起内置默认词表 ▴";
    });
    $("btnResetBuiltinUpper").addEventListener("click", () => {
      state.settingsDisabledBuiltinDraft = [];
      renderBuiltinUpperBox();
    });
    $("btnResetPriority").addEventListener("click", () => {
      state.settingsPriorityDraft = Eng.DEFAULT_PLATFORM_PRIORITY.slice();
      renderSourcePriorityList();
    });
    ["setTplTarget", "setTplReplaceAudio", "setTplReplaceCover", "setTplFixTrackOrder", "setTplLinkArtist", "setTplCorrectInfo"].forEach((id) => {
      $(id).addEventListener("input", renderSettingsTplPreview);
      $(id).addEventListener("change", renderSettingsTplPreview);
    });
    $("btnResetTemplates").addEventListener("click", () => {
      const def = Eng.DEFAULT_REVISION_TEMPLATES;
      $("setTplTarget").value = def.target;
      $("setTplReplaceAudio").value = def.replaceAudio;
      $("setTplReplaceCover").value = def.replaceCover;
      $("setTplFixTrackOrder").value = def.fixTrackOrder;
      $("setTplLinkArtist").value = def.linkArtist;
      $("setTplCorrectInfo").value = def.correctInfo;
      renderSettingsTplPreview();
    });
    $("artistCacheSearch").addEventListener("input", renderArtistCacheList);

    $("btnSaveSettings").addEventListener("click", () => {
      state.settings = saveSettings({
        discogsToken: $("setDiscogsToken").value.trim(),
        spotifyClientId: $("setSpotifyCid").value.trim(),
        spotifyClientSecret: $("setSpotifyCsec").value.trim(),
        defaultTitleFormat: $("setDefaultTitleFormat").value || "title_all",
        coverStretchThreshold: parseFloat($("setCoverThreshold").value) || 1.2,
        defaultAudioStartIn: $("setDefaultAudioStartIn").value || "",
        defaultAudioDirName: (state.defaultAudioDirHandle && state.defaultAudioDirHandle.name) || state.settings.defaultAudioDirName || "",
        customUpperWords: $("setCustomUpper").value.trim(),
        disabledBuiltinUpperWords: state.settingsDisabledBuiltinDraft.slice(),
        sourcePriority: state.settingsPriorityDraft.slice(),
        revisionTemplates: Eng.normalizeRevisionTemplates({
          target: $("setTplTarget").value,
          replaceAudio: $("setTplReplaceAudio").value,
          replaceCover: $("setTplReplaceCover").value,
          fixTrackOrder: $("setTplFixTrackOrder").value,
          linkArtist: $("setTplLinkArtist").value,
          correctInfo: $("setTplCorrectInfo").value,
        }),
      });
      $("trackTitleFormatSelect").value = state.settings.defaultTitleFormat;
      syncAlbumRevisionFromDiff(null, false);
      state.songs.forEach((s) => {
        const d = state.songDrafts.get(s.songId);
        if (d) syncTrackRevision(s, d, false);
      });
      renderSongTable();
      showSettingsFeedback("✅ 设置已保存（修订模板已实时应用到当前专辑与各单曲）！");
      setTimeout(() => $("settingsModal").classList.add("hidden"), 450);
    });

    $("btnExportBackup").addEventListener("click", () => {
      const json = serializeCompatibleBackup();
      const blob = new Blob([json], { type: "application/json;charset=utf-8" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `ncm-helper-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1500);
      showSettingsFeedback("✅ 已导出设置与艺人记忆库备份（可与专辑上传助手互通导入）");
    });

    $("btnImportHelperBackup").addEventListener("click", () => {
      $("importBackupInput").value = "";
      $("importBackupInput").click();
    });
    $("importBackupInput").addEventListener("change", async (ev) => {
      const f = ev.target.files && ev.target.files[0];
      if (!f) return;
      const res = importCompatibleBackupJson(await f.text());
      if (!res.ok) {
        showSettingsFeedback(`❌ 导入失败：${res.error}`, true);
      } else {
        await openSettingsModal();
        showSettingsFeedback(`✅ 导入成功：Discogs Token ${res.hasToken ? "已同步" : "无"} · Spotify ${res.hasSpotify ? "已同步" : "无"} · 艺人记忆 ${res.artistCount} 条`);
      }
    });

    $("btnSetDefaultDir").addEventListener("click", async () => {
      const pw = getPickerWindow();
      if (!pw || typeof pw.showDirectoryPicker !== "function") return;
      try {
        const h = await pw.showDirectoryPicker({ mode: "read" });
        await saveDefaultAudioDirHandle(h);
        state.defaultAudioDirHandle = h;
        state.settings = saveSettings({ defaultAudioDirName: h.name || "" });
        renderDefaultAudioDirStatus();
      } catch (_) {}
    });
    $("btnClearDefaultDir").addEventListener("click", async () => {
      await saveDefaultAudioDirHandle(null);
      state.defaultAudioDirHandle = null;
      state.settings = saveSettings({ defaultAudioDirName: "" });
      renderDefaultAudioDirStatus();
    });

    // ESC closes modals cleanly
    const onKeyDown = (ev) => {
      if (ev.key !== "Escape") return;
      for (const id of ["audioBlockModal", "dupAlbumModal", "extraAudioModal", "subtitlePresetModal", "artistModal", "langModal", "settingsModal"]) {
        if (!$(id).classList.contains("hidden")) {
          $(id).classList.add("hidden");
          return;
        }
      }
      if (!$("swOverlay").classList.contains("hidden")) {
        hideFloatingTip();
        hideCoverFloatPreview();
        $("swOverlay").classList.add("hidden");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    if (uiWin !== window) uiWin.addEventListener("keydown", onKeyDown);

    const cleanup = () => {
      shield.setActive(false);
      albumTabTitle.destroy();
      clearPendingOpenTimers();
      try { ipc.close(); } catch (_) {}
      try { host.remove(); } catch (_) {}
      try { if (uiWin !== window) uiWin.removeEventListener("keydown", onKeyDown); } catch (_) {}
    };
    window.addEventListener("pagehide", cleanup);
    window.addEventListener("beforeunload", cleanup);
  }

  mountAlbumCoordinator();
})();
