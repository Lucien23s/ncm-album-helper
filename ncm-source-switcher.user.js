// ==UserScript==
// @name         网易云音乐自动换源与百科批量修改助手 (NCM Source Switcher)
// @namespace    https://github.com/Lucien23s/ncm-album-upload-helper
// @version      1.2.2
// @description  在网易云专辑资料修改页提供一站式自动换源与批量修改工作台：多平台参考资料检索、本地无损音频智能匹配、官方222语种/26曲风、①②③④格式规范化与标点检测、1:1封面处理、专辑与单曲自动跨页逐首换源填表
// @author       Lucien23s
// @match        https://music.163.com/wiki/album*
// @match        https://music.163.com/#/wiki/album*
// @match        https://music.163.com/wiki/song*
// @match        https://music.163.com/#/wiki/song*
// @match        https://www.discogs.com/*release/*
// @match        https://www.discogs.com/*master/*
// @match        https://discogs.com/*release/*
// @match        https://discogs.com/*master/*
// @match        https://rateyourmusic.com/release/*
// @match        https://*.bandcamp.com/album/*
// @match        https://*.bandcamp.com/track/*
// @match        https://open.spotify.com/*
// @match        https://www.albumoftheyear.org/album/*
// @match        https://albumoftheyear.org/album/*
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
// @require      https://raw.githubusercontent.com/Lucien23s/ncm-album-helper/main/lib/ncm-resource-core.js?v=1.2.1
// @require      https://raw.githubusercontent.com/Lucien23s/ncm-album-helper/main/lib/ncm-source-engines.js?v=1.1.1
// @updateURL    https://raw.githubusercontent.com/Lucien23s/ncm-album-helper/main/ncm-source-switcher.user.js
// @downloadURL  https://raw.githubusercontent.com/Lucien23s/ncm-album-helper/main/ncm-source-switcher.user.js
// ==/UserScript==

(function () {
  "use strict";

  const SCRIPT_VERSION =
    typeof GM_info !== "undefined" && GM_info && GM_info.script && GM_info.script.version
      ? String(GM_info.script.version).trim()
      : "1.2.2";

  // On external music catalog sites (Discogs / RYM / Bandcamp / Spotify / AOTY),
  // stay 100% silent on Cloudflare/security-challenge pages, and on genuine album pages
  // announce presence via dataset (no unsafeWindow mutation!) for NCM Resource Checker.
  if (typeof location !== "undefined" && !String(location.hostname || "").toLowerCase().endsWith("music.163.com")) {
    try {
      const host = String(location.hostname || "").toLowerCase();
      const hasRealContent =
        (host.endsWith("discogs.com") && !!document.querySelector('h1 a[href*="/artist/"], #release-tracklist, [class*="tracklist"], script[type="application/ld+json"]')) ||
        (host.endsWith("rateyourmusic.com") && !!document.querySelector(".album_title")) ||
        (host.endsWith("bandcamp.com") && !!document.querySelector("#name-section, .trackTitle")) ||
        ((host === "www.albumoftheyear.org" || host === "albumoftheyear.org") && !!document.querySelector(".albumTitle, .albumHeadline"));
      const title = String(document.title || "");
      const isChallenge =
        !hasRealContent &&
        (/just\s+a\s+moment|attention\s+required|verify\s+you\s+are\s+human|checking\s+your\s+browser|security\s+(?:check|verification)|captcha|cloudflare|请稍候|人机验证|安全验证/i.test(
          title
        ) ||
          !!document.querySelector(
            '#challenge-form, #challenge-running, #challenge-stage, #challenge-error-text, .cf-browser-verification, #cf-wrapper, #turnstile-wrapper, iframe[src*="challenges.cloudflare.com"]'
          ) ||
          (host.endsWith("rateyourmusic.com") && !document.querySelector(".album_title")));
      if (isChallenge) return;
      if (document.documentElement && document.documentElement.dataset) {
        document.documentElement.dataset.ncmSourceSwitcher = SCRIPT_VERSION;
      }
      document.dispatchEvent(new CustomEvent("ncm-source-switcher:present", { detail: { version: SCRIPT_VERSION } }));
    } catch (_) {}
    return;
  }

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

  // Run ONLY inside the actual /wiki/album or /wiki/song frame (not the outer #/ shell)
  const pathname = String((typeof location !== "undefined" && location.pathname) || "");
  const isAlbumWikiPage = /^\/wiki\/album(?:\/|$)/.test(pathname);
  const isSongWikiPage = /^\/wiki\/song(?:\/|$)/.test(pathname);
  if (!isAlbumWikiPage && !isSongWikiPage) return;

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
        defaultAutoSubmit: !!obj.defaultAutoSubmit,
        openInForeground: obj.openInForeground !== undefined ? !!obj.openInForeground : true,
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
        defaultAutoSubmit: false,
        openInForeground: true,
        sourcePriority: Eng.DEFAULT_PLATFORM_PRIORITY.slice(),
      };
    }
  }

  function saveSettings(next) {
    const merged = { ...loadSettings(), ...(next || {}) };
    merged.sourcePriority = normalizePriorityList(merged.sourcePriority);
    merged.disabledBuiltinUpperWords = Eng.normalizeDisabledBuiltinUpperWords(merged.disabledBuiltinUpperWords);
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

  function safeDismissDropdown() {
    try { document.body.click(); } catch (_) {}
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

  function findOpenDropdownForSelect(selBox) {
    const inp = selBox && selBox.querySelector("input");
    try {
      const ctrlId = inp && (inp.getAttribute("aria-controls") || inp.getAttribute("aria-owns"));
      if (ctrlId) {
        const ctrlEl = document.getElementById(ctrlId);
        const dd = ctrlEl && (ctrlEl.closest(".ant-select-dropdown") || ctrlEl);
        if (dd && !dd.classList.contains("ant-select-dropdown-hidden") && isElVisible(dd)) return dd;
      }
    } catch (_) {}
    const dds = Array.from(document.querySelectorAll(".ant-select-dropdown")).filter(
      (d) => !d.classList.contains("ant-select-dropdown-hidden") && !d.classList.contains("ant-slide-up-leave") && isElVisible(d)
    );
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
    const trigger = selBox.querySelector(".ant-select-selector") || selBox;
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
    const trigger = selBox.querySelector(".ant-select-selector") || selBox;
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
          curDd.querySelectorAll('.ant-select-tree-node-content-wrapper, .ant-select-item-option, .ant-select-dropdown-menu-item, [role="option"]')
        ).filter(isElVisible);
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
    const trigger = selBox.querySelector(".ant-select-selector") || selBox;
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
            const rows = Array.from(dd.querySelectorAll('.ant-select-item-option, [role="option"]')).filter(isElVisible);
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
    fileInput.dispatchEvent(new Event("change", { bubbles: true }));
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
  // 5. SONG WORKER MODE (/wiki/song?songId=...)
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

    const shouldRunWorker =
      !!matchedTask &&
      (job.status === "running" || job.status === "paused") &&
      matchedTask.status !== "submitted" &&
      matchedTask.status !== "skipped" &&
      (!urlJobId || urlJobId === job.jobId) &&
      (!!urlJobId || (job.status === "running" && matchedTask.status === "active"));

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
            matchedTask.status === "submitted"
              ? "✅完成"
              : matchedTask.status === "skipped"
              ? "⏭已跳过"
              : matchedTask.status === "error"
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
    let paused = initialJob.status === "paused";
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
    tabTitle.set(`⏳[${qTag}] ${trackTag} ${shortSongName}`);
    shadow.innerHTML = `
      <style>
        :host { all: initial; }
        .sw-shield {
          position: fixed; inset: 0; z-index: 2147482990;
          background: rgba(15, 23, 42, 0.08);
          box-shadow: inset 0 0 0 3px rgba(230, 0, 38, 0.45);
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
        .hud {
          position: fixed; bottom: 24px; right: 24px; width: 390px; max-width: calc(100vw - 32px);
          background: #ffffff; border: 1px solid #e2e8f0; border-radius: 14px;
          box-shadow: 0 14px 36px rgba(15, 23, 42, 0.22); z-index: 2147483640;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
          color: #0f172a; overflow: hidden;
        }
        .hud-head {
          display: flex; align-items: center; justify-content: space-between; gap: 8px;
          padding: 11px 14px; background: #0f172a; color: #fff; font-size: 13px; font-weight: 600;
        }
        .hud-head.ok { background: #15803d; }
        .hud-head.warn { background: #b45309; }
        .hud-head.err { background: #b91c1c; }
        .hud-body { padding: 12px 14px; font-size: 12.5px; line-height: 1.5; }
        .hud-song { font-weight: 700; color: #0f172a; margin-bottom: 4px; word-break: break-word; }
        .hud-sub { color: #475569; margin-bottom: 8px; }
        .bar-wrap { height: 6px; background: #e2e8f0; border-radius: 99px; overflow: hidden; margin-bottom: 10px; }
        .bar-fill { height: 100%; width: 8%; background: #e60026; transition: width 0.25s; }
        .bar-fill.ok { background: #16a34a; }
        .hud-log {
          max-height: 145px; overflow-y: auto; background: #f8fafc; border: 1px solid #e2e8f0;
          border-radius: 8px; padding: 7px 9px; font-size: 11.5px; color: #334155;
          font-family: ui-monospace, Consolas, monospace; white-space: pre-wrap; margin-bottom: 10px;
        }
        .hud-actions { display: flex; flex-wrap: wrap; gap: 6px; justify-content: flex-end; }
        .btn {
          border: 1px solid #cbd5e1; background: #fff; color: #0f172a; border-radius: 8px;
          padding: 5px 10px; font-size: 12px; font-weight: 600; cursor: pointer; font-family: inherit;
        }
        .btn:hover { background: #f1f5f9; }
        .btn.primary { background: #e60026; border-color: #e60026; color: #fff; }
        .btn.green { background: #16a34a; border-color: #16a34a; color: #fff; }
      </style>
      <div class="sw-shield hidden" id="workerShield">
        <div class="sw-shield-pill">🔒 正在自动换源填表，页面已锁定防误触（如需中断请点右下角停止）</div>
      </div>
      <div class="hud" id="ncm-sw-hud-box">
        <div class="hud-head" id="hudHead">
          <span id="hudTitle">🔄 自动换源执行中 (${taskIdx + 1}/${total})</span>
          <span style="font-size:11px;opacity:.85;">${initialJob.autoSubmit ? "全自动" : "半自动"}</span>
        </div>
        <div class="hud-body">
          <div class="hud-song">${escapeHtml(task.origName || `单曲 ${task.songId}`)}</div>
          <div class="hud-sub" id="hudSub">正在等待页面表单加载完成...</div>
          <div class="bar-wrap"><div class="bar-fill" id="hudBar"></div></div>
          <div class="hud-log" id="hudLog"></div>
          <div class="hud-actions" id="hudActions">
            <button type="button" class="btn" id="btnNextSkip">⏭ 跳过并继续下一首</button>
            <button type="button" class="btn" id="btnStopJob">⏹ 停止队列</button>
          </div>
        </div>
      </div>
    `;

    const shield = createInputShield(uiDoc, uiWin, () => shadow.getElementById("workerShield"));
    const hudHead = shadow.getElementById("hudHead");
    const hudTitle = shadow.getElementById("hudTitle");
    const hudSub = shadow.getElementById("hudSub");
    const hudBar = shadow.getElementById("hudBar");
    const hudLog = shadow.getElementById("hudLog");
    const hudActions = shadow.getElementById("hudActions");

    const ipc = createIpcChannel((msg) => {
      if (!msg || msg.jobId !== initialJob.jobId) return;
      if (msg.type === "job_stop") {
        aborted = true;
        shield.setActive(false);
        setWorkerTabState("⏹已停止");
        updateHud("⏹ 批量队列已停止", "任务已终止，当前页面保持不动。", "warn");
      } else if (msg.type === "job_pause") {
        paused = true;
        setWorkerTabState("⏸已暂停");
        updateHud("⏸ 批量队列已暂停", "可点击继续或手动操作当前页面。", "warn");
      } else if (msg.type === "job_resume") {
        paused = false;
        tabTitle.set(`⚙️[${qTag}] ${trackTag} ${shortSongName}`);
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
      if (tone === "ok") {
        hudBar.style.width = "100%";
        hudBar.classList.add("ok");
      }
    }

    function reportTaskResult(status, message, closeAfter = false) {
      shield.setActive(false);
      const cur = loadActiveJob();
      if (cur && cur.jobId === initialJob.jobId && cur.tasks[taskIdx]) {
        cur.tasks[taskIdx].status = status;
        cur.tasks[taskIdx].message = message || "";
        saveActiveJob(cur);
      }
      ipc.postMessage({
        type: "worker_done",
        jobId: initialJob.jobId,
        taskIdx,
        songId: task.songId,
        status,
        message: message || "",
      });
      if (closeAfter) {
        setTimeout(() => {
          try { window.top.close(); } catch (_) {}
          try { window.close(); } catch (_) {}
        }, 900);
      }
    }

    shadow.getElementById("btnStopJob").addEventListener("click", () => {
      aborted = true;
      shield.setActive(false);
      setWorkerTabState("⏹已停止");
      const cur = loadActiveJob();
      if (cur && cur.jobId === initialJob.jobId) {
        cur.status = "stopped";
        saveActiveJob(cur);
      }
      ipc.postMessage({ type: "job_stop", jobId: initialJob.jobId });
      updateHud("⏹ 队列已手动停止", "不会再继续打开后续单曲页。", "warn");
    });

    shadow.getElementById("btnNextSkip").addEventListener("click", () => {
      aborted = true;
      setWorkerTabState("⏭已跳过");
      reportTaskResult("skipped", "用户手动跳过", false);
      updateHud("⏭ 已跳过本首", "正在通知主控页打开下一首...", "warn");
    });

    window.addEventListener("pagehide", () => {
      shield.setActive(false);
      tabTitle.destroy();
      try { host.remove(); } catch (_) {}
      try { ipc.close(); } catch (_) {}
    });

    async function resolveTaskAudioFile(localFileId) {
      const key = `${initialJob.jobId}::${localFileId}`;
      const stored = await batchDbGet("files", key);
      if (stored) {
        if (stored instanceof Blob) return stored;
        if (stored.file instanceof Blob) return stored.file;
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
    ipc.postMessage({ type: "worker_started", jobId: initialJob.jobId, taskIdx, songId: task.songId });

    try {
      appendLog("等待网易云单曲修改页表单加载...", 10);
      const ready = await waitForCondition(() => {
        const nameBox = getFieldContainerByIdOrLabel("f-songName", "歌曲名");
        const inp = nameBox && nameBox.querySelector("input");
        return inp && String(inp.value || "").trim().length > 0;
      }, 15000, 200);
      if (!ready) {
        const bodyTxt = String((document.body && document.body.innerText) || "");
        if (/暂无权限|不能修改|无法修改|报错|不存在/.test(bodyTxt)) {
          setWorkerTabState("❌无权限");
          updateHud("⚠️ 本首无修改权限", "网易云提示当前单曲不可修改，请检查页面提示。", "err");
          reportTaskResult("error", "页面提示无修改权限或不可编辑");
          return;
        }
        appendLog("表单等待较久，继续尝试读取控件...", 14);
      }
      await sleep(700);
      if (aborted) return;

      while (paused && !aborted) {
        setWorkerTabState("⏸已暂停");
        await sleep(300);
      }
      if (aborted) return;

      shield.setActive(true);
      tabTitle.set(`⚙️[${qTag}] ${trackTag} ${shortSongName}`);
      const ch = task.changes || {};
      let appliedCount = 0;
      const warnings = [];

      if (ch.songName) {
        appendLog(`填写歌曲名：${ch.songName}`, 20);
        const r = await fillWikiTextField("f-songName", "歌曲名", ch.songName);
        if (r.ok) appliedCount++;
        else warnings.push("歌曲名字段已锁定/不可改");
      }
      if (aborted) return;

      if (ch.songSubTitle) {
        appendLog(`填写副标题：${ch.songSubTitle}`, 26);
        const r = await fillWikiTagsField("f-songSubTitle", "副标题", ch.songSubTitle);
        if (r.ok) appliedCount++;
        else warnings.push("副标题字段已锁定");
      }
      if (ch.transName) {
        appendLog(`填写翻译名：${ch.transName}`, 32);
        const r = await fillWikiTextField("f-transName", "翻译名", ch.transName);
        if (r.ok) appliedCount++;
        else warnings.push("翻译名字段已锁定");
      }
      if (ch.publishTime) {
        appendLog(`填写发行时间：${ch.publishTime}`, 38);
        const r = await fillWikiDateField("f-publishTime", ch.publishTime);
        if (r.ok) appliedCount++;
        else warnings.push("发行时间字段已锁定");
      }
      if (Array.isArray(ch.languages) && ch.languages.length) {
        appendLog(`设置语种：${ch.languages.join(" / ")}`, 44);
        const r = await selectWikiDropdownOptions("f-language", "语种", ch.languages, { multi: true, strictExact: true });
        if (r.ok) appliedCount++;
        else warnings.push("语种字段已锁定或未匹配");
      }
      if (ch.originalCover && Number(ch.originalCover) > 0) {
        const labelMap = { 1: "原唱", 2: "翻唱", 3: "其他" };
        const txt = labelMap[Number(ch.originalCover)];
        if (txt) {
          appendLog(`设置原/翻唱：${txt}`, 48);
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
        appendLog(`修改单曲艺人（${ch.artists.length} 位）...`, 54);
        const r = await fillWikiArtistSelect("f-artistSimpleVos", "艺人", ch.artists, appendLog);
        if (r.ok) appliedCount++;
        else warnings.push("单曲艺人字段已锁定");
      }
      if (Array.isArray(ch.lyricArtists) && ch.lyricArtists.length) {
        appendLog("修改作词...", 58);
        const r = await fillWikiArtistSelect("f-lyricArtists", "作词", ch.lyricArtists, appendLog);
        if (r.ok) appliedCount++;
      }
      if (Array.isArray(ch.composeArtists) && ch.composeArtists.length) {
        appendLog("修改作曲...", 60);
        const r = await fillWikiArtistSelect("f-composeArtists", "作曲", ch.composeArtists, appendLog);
        if (r.ok) appliedCount++;
      }
      if (Array.isArray(ch.arrangeArtists) && ch.arrangeArtists.length) {
        appendLog("修改编曲...", 62);
        const r = await fillWikiArtistSelect("f-arrangeArtists", "编曲", ch.arrangeArtists, appendLog);
        if (r.ok) appliedCount++;
      }
      if (aborted) return;

      if (ch.audio && ch.audio.localFileId) {
        appendLog(`准备更换音源：${ch.audio.fileName || "本地音频"}`, 66);
        const audioBox = document.getElementById("audio") || getFieldContainerByIdOrLabel("f-audio", "音频");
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
              await sleep(280);
            }
            const errOpt =
              Eng.AUDIO_ERROR_OPTIONS.find((o) => o.value === Number(ch.audio.errorType)) ||
              Eng.AUDIO_ERROR_OPTIONS[1];
            const errSel = audioBox.querySelector(".ant-select");
            if (!errSel || errSel.classList.contains("ant-select-disabled")) {
              warnings.push("音频错误原因下拉框处于锁定状态（可能已有审核中记录或无换源权限）");
            } else {
              const trigger = errSel.querySelector(".ant-select-selector") || errSel;
              clickAntTrigger(trigger);
              const dd = await waitForCondition(() => findOpenDropdownForSelect(errSel), 2500, 90);
              if (dd) {
                const optEl = Array.from(dd.querySelectorAll('.ant-select-item-option, [role="option"]')).find(
                  (el) => isElVisible(el) && String(el.innerText || "").trim() === errOpt.label
                );
                if (optEl) {
                  optEl.click();
                  await sleep(260);
                  appendLog(`已选择音频问题类型：${errOpt.label}`, 70);
                }
              }
              safeDismissDropdown();

              const uploadBtn = Array.from(audioBox.querySelectorAll("button")).find((b) =>
                /提交正确音频|重新上传|%/.test(b.innerText || "")
              );
              const fileInput = audioBox.querySelector('input[type="file"]');
              if (!fileInput || (uploadBtn && uploadBtn.disabled)) {
                warnings.push("音频上传按钮已禁用（该单曲可能禁止换源或正在审核中）");
              } else {
                appendLog("正在读取本地无损音频文件...", 73);
                const audioFile = await resolveTaskAudioFile(ch.audio.localFileId);
                if (!audioFile) {
                  warnings.push("未能读取到本地音频文件，请重新从专辑页导入后重试");
                } else {
                  const errsBefore = new Set(getVisibleAntErrors());
                  injectFileToInput(fileInput, audioFile);
                  setWorkerTabState("⬆️0%");
                  appendLog(`开始上传音频：${audioFile.name} (${Eng.formatBytes(audioFile.size)})`, 76, { uploadPct: 0 });

                  const uploadDeadline = Date.now() + 10 * 60 * 1000;
                  let lastPctText = "";
                  let uploadedOk = false;
                  let uploadErrMsg = "";
                  while (Date.now() < uploadDeadline) {
                    if (aborted) break;
                    const btnTxt = uploadBtn ? String(uploadBtn.innerText || "").trim() : "";
                    if (/重新上传/.test(btnTxt)) {
                      uploadedOk = true;
                      break;
                    }
                    const pm = btnTxt.match(/^(\d{1,3})%$/);
                    if (pm && btnTxt !== lastPctText) {
                      lastPctText = btnTxt;
                      const pctNum = parseInt(pm[1], 10) || 0;
                      setWorkerTabState(`⬆️${pctNum}%`);
                      appendLog(`正在上传音频：${btnTxt}`, 76 + Math.round((pctNum / 100) * 16), { uploadPct: pctNum });
                    }
                    const freshErr = getVisibleAntErrors().find((e) => !errsBefore.has(e));
                    if (freshErr && /失败|小于500M|不支持/.test(freshErr)) {
                      uploadErrMsg = freshErr;
                      break;
                    }
                    await sleep(350);
                  }
                  batchDbDelete("temp_blobs", `${initialJob.jobId}::${taskIdx}`);

                  if (uploadedOk) {
                    appliedCount++;
                    setWorkerTabState("⬆️100%");
                    appendLog("✅ 新音频上传完成！", 92, { uploadPct: 100 });
                  } else if (!aborted) {
                    warnings.push(`音频上传未完成：${uploadErrMsg || "等待超时"}`);
                  }
                }
              }
            }
          }
        }
      }
      if (aborted) return;

      if (initialJob.source) await fillWikiTextField("", "资料来源", initialJob.source);
      if (initialJob.notes) await fillWikiTextField("", "补充备注", initialJob.notes);
      await checkAgreementCheckbox();
      shield.setActive(false);

      if (appliedCount === 0 && warnings.length) {
        const msg = warnings.join("；");
        setWorkerTabState("❌异常");
        updateHud("⚠️ 本首无可填项 / 遇到锁定", msg, "err");
        appendLog(`跳过或需人工查看：${msg}`, 100);
        playDoneBeep();
        reportTaskResult("error", msg, false);
        return;
      }

      if (warnings.length) appendLog(`提示：${warnings.join("；")}`, 96);

      const submitBtn = findSubmitReviewButton();
      if (submitBtn) submitBtn.scrollIntoView({ block: "center" });

      if (initialJob.autoSubmit && warnings.length === 0 && submitBtn && !submitBtn.disabled) {
        setWorkerTabState("🚀提交中");
        appendLog("全自动模式：正在点击「提交审核」...", 97);
        const errsBeforeSubmit = new Set(getVisibleAntErrors());
        submitBtn.click();

        const submitResult = await waitForCondition(() => {
          if (isSubmitSuccessModalVisible()) return { ok: true };
          const err = getVisibleAntErrors().find((e) => !errsBeforeSubmit.has(e));
          if (err) return { ok: false, err };
          return false;
        }, 18000, 250);

        if (submitResult && submitResult.ok) {
          setWorkerTabState("✅完成");
          updateHud(`✅ 已提交成功 (${taskIdx + 1}/${total})`, "即将自动关闭此页并继续下一首...", "ok");
          appendLog("已检测到「提交成功」弹窗，正在切向下一首...", 100);
          reportTaskResult("submitted", "已自动提交审核", true);
          return;
        }
        const errTxt = (submitResult && submitResult.err) || "点击提交后未检测到成功弹窗，请手动核对";
        setWorkerTabState("❌异常");
        updateHud("⚠️ 自动提交遇到提示，已暂停", errTxt, "err");
        appendLog(`自动提交暂停：${errTxt}`, 98);
        playDoneBeep();
        reportTaskResult("error", errTxt, false);
        return;
      }

      playDoneBeep();
      setWorkerTabState(warnings.length ? "🟠需核对" : "🟡待提交");
      updateHud(
        `✅ 已填表完成 (${taskIdx + 1}/${total})`,
        warnings.length
          ? `存在提示：${warnings.join("；")}。核对后点击页面「提交审核」，成功后会自动继续下一首。`
          : "请核对信息无误后点击下方「提交审核」，提交成功后将自动打开下一首！",
        warnings.length ? "warn" : "ok"
      );
      ipc.postMessage({ type: "worker_awaiting_confirm", jobId: initialJob.jobId, taskIdx, songId: task.songId });

      hudActions.innerHTML = `
        <button type="button" class="btn green" id="btnManualDoneNext">✅ 已处理，继续下一首</button>
        <button type="button" class="btn" id="btnNextSkip2">⏭ 跳过本首</button>
        <button type="button" class="btn" id="btnStopJob2">⏹ 停止队列</button>
      `;
      let finishedManual = false;
      shadow.getElementById("btnManualDoneNext").addEventListener("click", () => {
        if (finishedManual) return;
        finishedManual = true;
        setWorkerTabState("✅完成");
        reportTaskResult("submitted", "用户确认继续下一首", false);
        updateHud("✅ 已切换下一首", "可关闭此页或等待下一首打开。", "ok");
      });
      shadow.getElementById("btnNextSkip2").addEventListener("click", () => {
        if (finishedManual) return;
        finishedManual = true;
        setWorkerTabState("⏭已跳过");
        reportTaskResult("skipped", "用户手动跳过", false);
        updateHud("⏭ 已跳过本首", "正在通知主控页打开下一首...", "warn");
      });
      shadow.getElementById("btnStopJob2").addEventListener("click", () => {
        finishedManual = true;
        setWorkerTabState("⏹已停止");
        const cur = loadActiveJob();
        if (cur && cur.jobId === initialJob.jobId) {
          cur.status = "stopped";
          saveActiveJob(cur);
        }
        ipc.postMessage({ type: "job_stop", jobId: initialJob.jobId });
        updateHud("⏹ 队列已停止", "不会再继续打开后续单曲页。", "warn");
      });

      const watchTimer = setInterval(() => {
        if (finishedManual || aborted) {
          clearInterval(watchTimer);
          return;
        }
        if (isSubmitSuccessModalVisible()) {
          finishedManual = true;
          clearInterval(watchTimer);
          setWorkerTabState("✅完成");
          updateHud(`🎉 提交成功 (${taskIdx + 1}/${total})`, "已自动通知主控页继续打开下一首！", "ok");
          reportTaskResult("submitted", "用户已提交审核", false);
        }
      }, 450);
    } catch (err) {
      shield.setActive(false);
      setWorkerTabState("❌异常");
      const msg = (err && err.message) || "执行异常";
      updateHud("❌ 本首执行出错", msg, "err");
      appendLog(`异常：${msg}`);
      reportTaskResult("error", msg, false);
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

    .cand-list { display: flex; flex-direction: column; gap: 8px; margin-top: 10px; }
    .cand-card {
      border: 1px solid #e2e8f0; border-radius: 9px; padding: 10px 12px;
      display: flex; gap: 12px; align-items: flex-start; background: #fcfcfd;
    }
    .cand-card:hover { border-color: #cbd5e1; background: #fff; }
    .cand-thumb {
      width: 60px; height: 60px; border-radius: 8px; object-fit: cover; background: #e2e8f0;
      flex-shrink: 0; border: 1px solid #e2e8f0;
    }
    .cand-info { flex: 1; min-width: 0; }
    .cand-title { font-size: 13px; font-weight: 700; color: #0f172a; display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    .cand-meta { font-size: 12px; color: #475569; margin-top: 3px; }
    .cand-acts { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 7px; }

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

    /* Song Table (Front Single Artist Column + Pixel-Aligned Expanded Drawer) */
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
      padding: 8px 8px; border-bottom: 1px solid #eef2f6; vertical-align: middle; word-break: break-word;
    }
    table.song-tbl tr.row-checked > td { background: #fff8f8; }
    table.song-tbl tr.row-sub > td { background: #f8fafc; padding: 12px 14px; border-bottom: 1px solid #dbe2ea; }
    .song-name-inp { height: 34px !important; padding: 5px 8px !important; font-size: 12.5px !important; }
    .song-file-sel { height: 34px !important; padding: 4px 7px !important; font-size: 12px !important; }
    .song-err-sel { width: auto !important; height: 26px !important; padding: 2px 6px !important; font-size: 11px !important; }
    .track-artist-front { display: flex; flex-direction: column; gap: 5px; }
    .track-artist-chips { display: flex; flex-wrap: wrap; gap: 4px; align-items: center; }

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

    /* Execution Mode & Console */
    .exec-mode-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
    .exec-mode-card {
      border: 2px solid #e2e8f0; border-radius: 10px; padding: 10px 14px; cursor: pointer; background: #fff;
      transition: border-color 0.14s, background 0.14s;
    }
    .exec-mode-card:hover { border-color: #cbd5e1; }
    .exec-mode-card.active { border-color: #e60026; background: #fff7f7; }
    .exec-mode-title { font-size: 13px; font-weight: 700; margin-bottom: 3px; color: #0f172a; }
    .exec-mode-desc { font-size: 12px; color: #475569; line-height: 1.45; }
    .batch-console {
      background: #0f172a; color: #e2e8f0; border-radius: 10px; padding: 12px 14px; margin-top: 12px;
    }
    .batch-log {
      max-height: 170px; overflow-y: auto; font-family: ui-monospace, Consolas, monospace;
      font-size: 12px; line-height: 1.5; white-space: pre-wrap; margin-top: 8px; color: #cbd5e1;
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

            <div class="wb-body" id="swBody">
              <!-- Section 1: Reference Search & Local Audio Import -->
              <section class="card">
                <div class="card-header">
                  <h2>① 多平台查资料 & 本地无损音频导入 <span class="pill" id="refCountPill">未搜索</span></h2>
                  <button type="button" class="btn btn-secondary btn-sm" id="btnToggleRefCard">收起</button>
                </div>

                <div id="preImportBar" class="pre-import-bar" title="点击选择或直接将本地专辑文件夹拖拽至工作台导入">
                  <input type="file" id="fallbackDirInput" webkitdirectory multiple class="hidden" />
                  <input type="file" id="fallbackFilesInput" accept=".flac,.wav,.ape,.mp3,.m4a,.jpg,.jpeg,.png" multiple class="hidden" />
                  <button type="button" class="btn btn-primary btn-sm" id="btnPickAudioDir">📁 导入本地音频文件夹</button>
                  <button type="button" class="btn btn-secondary btn-sm" id="btnPickAudioFiles">🎵 单独选音频文件</button>
                  <span id="localImportHint" class="pre-import-hint">导入本地音频文件夹（支持直接拖拽至此窗口）后，将自动智能匹配当前专辑各首单曲的换源文件</span>
                  <button type="button" class="btn btn-ghost btn-xs hidden" id="btnClearLocalAudio">✕ 清空本地音频</button>
                </div>
                <div class="row" id="diagSummaryBar" style="margin-bottom:10px;gap:6px;">
                  <span class="pill">正在读取网易云曲库音质...</span>
                </div>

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
                  <div class="status-strip" id="refStatusStrip"></div>
                  <div class="cand-list" id="refCandList"></div>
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

              <!-- Section 3: Per-Song Batch Source Replacement & Edit Table (Single Artist RIGHT IN FRONT!) -->
              <section class="card">
                <div class="card-header">
                  <h2>③ 单曲批量换源与信息修改 <span class="pill red" id="songQueueCountPill">待执行 0 首</span></h2>
                  <div class="row">
                    <button type="button" class="btn btn-secondary btn-xs" id="btnSelNeedUpgrade">仅勾无音源/非无损</button>
                    <button type="button" class="btn btn-secondary btn-xs" id="btnSelMatchedAudio">全勾已匹配音频</button>
                    <button type="button" class="btn btn-secondary btn-xs" id="btnSelAllSongs">全选</button>
                    <button type="button" class="btn btn-secondary btn-xs" id="btnSelNoneSongs">取消全选</button>
                  </div>
                </div>

                <div class="batch-preset-bar">
                  <span style="font-size:12px;font-weight:700;color:#334155;">批量预设（作用于已勾选单曲）：</span>
                  <label class="row" style="gap:4px;font-size:12px;">
                    <span>换源原因</span>
                    <select id="globalAudioErrSel">
                      ${Eng.AUDIO_ERROR_OPTIONS.map((o) => `<option value="${o.value}">${o.label}</option>`).join("")}
                    </select>
                  </label>
                  <button type="button" class="btn btn-secondary btn-xs" id="btnBatchLang">🌐 批量设语种</button>
                  <button type="button" class="btn btn-secondary btn-xs" id="btnBatchSyncDate">📅 同步专辑发行时间</button>
                  <select id="batchOrigCoverSel">
                    <option value="">批量设原/翻唱...</option>
                    <option value="1">全部设为：原唱</option>
                    <option value="2">全部设为：翻唱</option>
                    <option value="3">全部设为：其他</option>
                    <option value="0">清除原/翻唱改动</option>
                  </select>
                </div>

                <div class="song-table-wrap">
                  <table class="song-tbl">
                    <colgroup>
                      <col style="width:36px;" />
                      <col style="width:74px;" />
                      <col style="width:22%;" />
                      <col style="width:21%;" />
                      <col style="width:136px;" />
                      <col style="width:22%;" />
                      <col style="width:116px;" />
                    </colgroup>
                    <thead>
                      <tr>
                        <th style="text-align:center;">选</th>
                        <th>曲序</th>
                        <th>单曲名（可直接修改）</th>
                        <th>单曲艺人</th>
                        <th>当前曲库状态</th>
                        <th>更换本地音频（换源）</th>
                        <th>改动与操作</th>
                      </tr>
                    </thead>
                    <tbody id="songTableBody">
                      <tr><td colspan="7" style="text-align:center;color:#64748b;padding:24px;">正在加载专辑曲目列表...</td></tr>
                    </tbody>
                  </table>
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

              <!-- Section 6: Revision Log & Execution Console (Fixed Fig 2 horizontal alignment!) -->
              <section class="card">
                <div class="card-header">
                  <h2>⑥ 修订日志与自动执行控制台</h2>
                </div>
                <div class="grid-2">
                  <div class="field">
                    <div class="label-row">
                      <label for="edSourceLinks">资料来源（修改歌名/专辑名等资料时网易云要求必填）</label>
                    </div>
                    <textarea id="edSourceLinks" rows="3" placeholder="例如 Discogs / Bandcamp / Spotify / Apple Music 链接（每行一条）"></textarea>
                  </div>
                  <div class="field">
                    <div class="label-row">
                      <label for="edRevisionNotes">补充备注（供审核员查看）</label>
                      <div class="row" style="gap:4px;">
                        <button type="button" class="btn btn-secondary btn-xs" data-note-tpl="替换无损 FLAC 音源">无损模板</button>
                        <button type="button" class="btn btn-secondary btn-xs" data-note-tpl="修正错误音源为官方对应版本">错源模板</button>
                        <button type="button" class="btn btn-secondary btn-xs" data-note-tpl="根据官方发行资料修正专辑与曲目信息">资料模板</button>
                      </div>
                    </div>
                    <textarea id="edRevisionNotes" rows="3" placeholder="例如：替换无损 FLAC 音源，音质升级"></textarea>
                  </div>
                </div>

                <div class="field" style="margin-top:12px;">
                  <div class="label-row"><label>单曲批量执行模式</label></div>
                  <div class="exec-mode-grid">
                    <div class="exec-mode-card active" id="modeSemiCard">
                      <div class="exec-mode-title">🛡️ 半自动安全模式（推荐）</div>
                      <div class="exec-mode-desc">自动逐首打开单曲修改页、填完改动并上传完无损音频后停在「提交审核」前；你核对点击提交成功后，自动打开下一首。</div>
                    </div>
                    <div class="exec-mode-card" id="modeAutoCard">
                      <div class="exec-mode-title">🚀 全自动连续提交模式</div>
                      <div class="exec-mode-desc">自动填表并上传完音频后直接点击「提交审核」，出现提交成功弹窗后自动关页并切下一首；如遇报错或锁定会自动暂停保现场。</div>
                    </div>
                  </div>
                </div>

                <div class="row" style="margin-top:14px;justify-content:space-between;">
                  <label class="row" style="font-size:12.5px;gap:6px;cursor:pointer;">
                    <input type="checkbox" id="chkOpenForeground" checked /> 打开单曲页时切到前台显示
                  </label>
                  <div class="row">
                    <button type="button" class="btn btn-dark" id="btnFillAlbumNow">📝 填入当前专辑页修改</button>
                    <button type="button" class="btn btn-primary" id="btnStartBatchSongs">🚀 启动单曲批量换源/修改 (0 首)</button>
                    <button type="button" class="btn btn-success hidden" id="btnResumeJob">▶ 继续未完成队列</button>
                  </div>
                </div>

                <div class="batch-console hidden" id="batchConsole">
                  <div class="row" style="justify-content:space-between;">
                    <div style="font-size:13px;font-weight:700;" id="batchConsoleTitle">批量任务监控台</div>
                    <div class="row" style="gap:6px;">
                      <button type="button" class="btn btn-secondary btn-xs" id="btnBatchPause">⏸ 暂停</button>
                      <button type="button" class="btn btn-secondary btn-xs" id="btnBatchRetryCur">🔁 重试当前首</button>
                      <button type="button" class="btn btn-secondary btn-xs" id="btnBatchSkipCur">⏭ 跳过当前首</button>
                      <button type="button" class="btn btn-danger-soft btn-xs" id="btnBatchStop">⏹ 停止队列</button>
                    </div>
                  </div>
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
      songs: [],
      songDrafts: new Map(),
      localFiles: [],
      localFileMap: new Map(),
      coverPool: [],
      selectedCoverId: "",
      coverMode: "auto",
      candidates: [],
      artistPickerTarget: null,
      langPickerTarget: null,
      langPickerDraft: [],
      langPickerTab: "all",
      langPickerWarnMsg: "",
      subtitlePresetKind: null,
      settingsPriorityDraft: [],
      settingsDisabledBuiltinDraft: [],
      autoSubmit: false,
      activeWorkerTab: null,
      batchOpeningTimer: null,
    };
    state.autoSubmit = !!state.settings.defaultAutoSubmit;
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
        songs: (apiAlbum && apiAlbum.songs) || [],
      };

      state.origAlbum = merged;
      state.songs = merged.songs;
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
        state.songDrafts.set(s.songId, {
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
          batchStatus: "",
          batchMsg: "",
        });
      }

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

      renderAll();
      checkExistingUnfinishedJob();
      const curJob = loadActiveJob();
      const isActiveHere = curJob && String(curJob.albumId) === String(albumId) && curJob.status === "running";
      if (!isActiveHere) setAlbumTabState("📋换源");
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

    function updateAlbumDiffBadges() {
      const diff = Eng.computeAlbumEditDiff(state.origAlbum, state.albumDraft, state.lockedMap);
      const pill = $("albumDiffPill");
      if (diff.hasChanges) {
        pill.textContent = `已改 ${diff.changedLabels.length} 项：${diff.changedLabels.join("、")}`;
        pill.className = "pill blue";
      } else {
        pill.textContent = "未改动";
        pill.className = "pill";
      }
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
    // 6E. Diagnosis Bar & Song Table (Single Artist RIGHT IN FRONT!)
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
        <span class="pill purple">社区来源 ${community} / 版权库 ${total - community}</span>
        ${state.localFiles.length ? `<span class="pill blue">已导入本地音频 ${state.localFiles.length} 个 · 已匹配 ${bound} 首</span>` : ""}
      `;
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

    function updateQueueButtons() {
      const n = countQueuedSongs();
      $("songQueueCountPill").textContent = `待执行 ${n} 首`;
      $("btnStartBatchSongs").textContent = `🚀 启动单曲批量换源/修改 (${n} 首)`;
      $("btnStartBatchSongs").disabled = n === 0;
    }

    function renderSongTable() {
      const tbody = $("songTableBody");
      if (!state.songs.length) {
        tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;color:#64748b;padding:20px;">未读取到该专辑的单曲列表</td></tr>`;
        updateQueueButtons();
        refreshFormatNormCard();
        return;
      }

      const fileOptionsHtml = (selectedId) => {
        const base = `<option value="">-- 不更换音频 --</option>`;
        return (
          base +
          state.localFiles
            .map((f) => {
              const sel = f.id === selectedId ? " selected" : "";
              const tag = `${f.format} ${Eng.fmtDuration(f.durationSec)} ${Eng.formatBytes(f.size)}${f.oversized ? " [超500M]" : ""}`;
              return `<option value="${escapeHtml(f.id)}"${sel}>${escapeHtml(f.name)} (${tag})</option>`;
            })
            .join("")
        );
      };

      const rowsHtml = [];
      for (const s of state.songs) {
        const d = state.songDrafts.get(s.songId);
        const boundFile = d.localFileId ? state.localFileMap.get(d.localFileId) : null;
        const diff = Eng.computeSongEditDiff(s, { ...d, localFileName: boundFile ? boundFile.name : "" });
        const st = s.status;
        const qPillClass = !st.playable ? "red" : st.needsUpgrade ? "amber" : "green";
        const durDiff = boundFile && s.durationSec > 0 && boundFile.durationSec > 0 ? Math.abs(s.durationSec - boundFile.durationSec) : null;
        const durBadge =
          durDiff === null
            ? ""
            : durDiff <= 4
            ? `<span class="pill green" style="font-size:10.5px;">时长 Δ${durDiff}s</span>`
            : durDiff <= 10
            ? `<span class="pill amber" style="font-size:10.5px;">时长差 ${durDiff}s</span>`
            : `<span class="pill red" style="font-size:10.5px;">⚠️ 时长差 ${durDiff}s</span>`;

        const statusBadge =
          d.batchStatus === "submitted"
            ? `<span class="pill green">✅ 已完成</span>`
            : d.batchStatus === "active"
            ? `<span class="pill blue">⏳ 执行中</span>`
            : d.batchStatus === "awaiting_confirm"
            ? `<span class="pill amber">🔔 待确认提交</span>`
            : d.batchStatus === "error"
            ? `<span class="pill red" title="${escapeHtml(d.batchMsg)}">⚠️ 需核对</span>`
            : d.batchStatus === "skipped"
            ? `<span class="pill">已跳过</span>`
            : "";

        const songArtistChipsHtml = (d.artists || [])
          .map((a, ai) => {
            const linked = !!a.ncm_id && !a.unlinked;
            const label = a.ncm_name || a.name;
            return `<span class="artist-chip${linked ? "" : " unlinked"}" title="${linked ? `已关联 ID: ${escapeHtml(a.ncm_id)}` : "未关联艺人链接"}">
              <span>${escapeHtml(label)}</span>
              <button type="button" class="front-edit-art" data-idx="${ai}" title="重新检索关联">🔍</button>
              <button type="button" class="front-rm-art" data-idx="${ai}" title="移除">✕</button>
            </span>`;
          })
          .join("");

        rowsHtml.push(`
          <tr class="${d.checked ? "row-checked" : ""}" data-song-id="${escapeHtml(s.songId)}">
            <td style="text-align:center;"><input type="checkbox" class="song-chk" ${d.checked ? "checked" : ""} /></td>
            <td>
              <div style="font-weight:700;color:#0f172a;">${String(s.disc).padStart(2, "0")}-${String(s.trackNo).padStart(2, "0")}</div>
              <div style="font-size:11px;color:#64748b;">${Eng.fmtDuration(s.durationSec)}</div>
              <a href="https://music.163.com/#/wiki/song?songId=${escapeHtml(s.songId)}" target="_blank" style="font-size:10.5px;color:#94a3b8;text-decoration:none;">#${escapeHtml(s.songId)}</a>
            </td>
            <td>
              <input type="text" class="song-name-inp" value="${escapeHtml(d.name)}" />
              ${d.name !== s.name ? `<div class="orig-hint"><span class="diff-tag">原：${escapeHtml(s.name)}</span></div>` : ""}
            </td>
            <td>
              <div class="track-artist-front">
                <div class="track-artist-chips">
                  ${songArtistChipsHtml}
                  <button type="button" class="btn btn-secondary btn-xs front-add-art">＋ 艺人</button>
                </div>
                ${diff.changes.artists ? `<span class="diff-tag" style="align-self:flex-start;">艺人已改</span>` : ""}
              </div>
            </td>
            <td>
              <div class="row" style="gap:4px;">
                <span class="pill ${qPillClass}">${escapeHtml(st.qualityLabel)}</span>
                <span class="pill ${st.isOfficialCopyright ? "blue" : "purple"}">${escapeHtml(st.sourceLabel)}</span>
              </div>
              ${statusBadge ? `<div style="margin-top:4px;">${statusBadge}</div>` : ""}
            </td>
            <td>
              <select class="song-file-sel">${fileOptionsHtml(d.localFileId)}</select>
              ${
                boundFile
                  ? `<div class="row" style="margin-top:5px;gap:5px;">
                      <select class="song-err-sel">
                        ${Eng.AUDIO_ERROR_OPTIONS.map((o) => `<option value="${o.value}"${o.value === Number(d.audioErrorType) ? " selected" : ""}>${o.label}</option>`).join("")}
                      </select>
                      ${durBadge}
                      ${boundFile.oversized ? `<span class="pill red">超500M</span>` : ""}
                    </div>`
                  : ""
              }
            </td>
            <td>
              <div style="font-size:11px;color:${diff.hasChanges ? "#1d4ed8" : "#94a3b8"};margin-bottom:5px;line-height:1.35;">
                ${diff.hasChanges ? diff.changedLabels.join(" · ") : "未改动"}
              </div>
              <div class="row" style="gap:4px;">
                <button type="button" class="btn btn-secondary btn-xs song-expand-btn">${d.expanded ? "收起详情" : "更多字段"}</button>
                ${diff.hasChanges ? `<button type="button" class="btn btn-primary btn-xs song-run-one-btn" title="仅对这一首打开单曲修改页填表">单首运行</button>` : ""}
              </div>
            </td>
          </tr>
        `);

        if (d.expanded) {
          const langChipsHtml = d.languages.length
            ? d.languages
                .map((l) => {
                  const isEx = Eng.NCM_EXCLUSIVE_LANGUAGES.has(l);
                  return `<span class="lang-chip${isEx ? " exclusive" : ""}">${escapeHtml(l)}</span>`;
                })
                .join("")
            : `<span class="picker-placeholder">不修改（点击选择官方 222 语种）</span>`;

          rowsHtml.push(`
            <tr class="row-sub" data-song-sub="${escapeHtml(s.songId)}">
              <td colspan="7">
                <div class="grid-3">
                  <div class="field">
                    <div class="label-row"><label>副标题（多个用 ; 分隔）</label></div>
                    <input type="text" class="sub-inp-subtitle" value="${escapeHtml(d.subTitle)}" placeholder="留空不改" />
                  </div>
                  <div class="field">
                    <div class="label-row"><label>翻译名</label></div>
                    <input type="text" class="sub-inp-trans" value="${escapeHtml(d.transName)}" placeholder="留空不改" />
                  </div>
                  <div class="field">
                    <div class="label-row"><label>发行时间 (YYYY-MM-DD)</label></div>
                    <input type="text" class="sub-inp-date" value="${escapeHtml(d.publishTime)}" placeholder="留空不改" />
                  </div>
                </div>
                <div class="grid-2" style="margin-top:10px;">
                  <div class="field">
                    <div class="label-row"><label>语种（可多选，纯音乐/未知/其他仅可单选）</label></div>
                    <div class="picker-display sub-btn-lang" tabindex="0">
                      <span class="picker-tags">${langChipsHtml}</span>
                      <span class="picker-caret">▾</span>
                    </div>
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
              </td>
            </tr>
          `);
        }
      }

      tbody.innerHTML = rowsHtml.join("");

      tbody.querySelectorAll("tr[data-song-id]").forEach((tr) => {
        const sid = tr.dataset.songId;
        const d = state.songDrafts.get(sid);
        const origS = state.songs.find((x) => x.songId === sid);
        if (!d || !origS) return;

        tr.querySelector(".song-chk").addEventListener("change", (ev) => {
          d.checked = ev.target.checked;
          tr.classList.toggle("row-checked", d.checked);
          updateQueueButtons();
        });
        tr.querySelector(".song-name-inp").addEventListener("input", (ev) => {
          d.name = ev.target.value;
          d._orig_title = d.name;
          d._format_source_title = null;
          resetFmtDone("tracks");
          if (d.name.trim() !== origS.name) d.checked = true;
          updateQueueButtons();
          refreshFormatNormCard();
        });
        tr.querySelector(".song-name-inp").addEventListener("blur", () => renderSongTable());

        tr.querySelector(".front-add-art").addEventListener("click", () => {
          openArtistModal({ scope: "song", songId: sid, field: "artists" }, "");
        });
        tr.querySelectorAll(".front-edit-art").forEach((btn) => {
          btn.addEventListener("click", () => {
            const idx = Number(btn.dataset.idx);
            openArtistModal({ scope: "song-edit", songId: sid, field: "artists", index: idx }, (d.artists[idx] && d.artists[idx].name) || "");
          });
        });
        tr.querySelectorAll(".front-rm-art").forEach((btn) => {
          btn.addEventListener("click", () => {
            d.artists.splice(Number(btn.dataset.idx), 1);
            d.checked = true;
            renderSongTable();
          });
        });

        tr.querySelector(".song-file-sel").addEventListener("change", (ev) => {
          const fid = ev.target.value;
          d.localFileId = fid;
          d.replaceAudio = !!fid;
          if (fid) d.checked = true;
          renderDiagBar();
          renderSongTable();
        });
        const errSel = tr.querySelector(".song-err-sel");
        if (errSel) {
          errSel.addEventListener("change", (ev) => {
            d.audioErrorType = Number(ev.target.value) || 2;
          });
        }
        tr.querySelector(".song-expand-btn").addEventListener("click", () => {
          d.expanded = !d.expanded;
          renderSongTable();
        });
        const runOne = tr.querySelector(".song-run-one-btn");
        if (runOne) runOne.addEventListener("click", () => startBatchForSongs([sid]));
      });

      tbody.querySelectorAll("tr[data-song-sub]").forEach((tr) => {
        const sid = tr.dataset.songSub;
        const d = state.songDrafts.get(sid);
        if (!d) return;
        tr.querySelector(".sub-inp-subtitle").addEventListener("input", (ev) => {
          d.subTitle = ev.target.value;
          if (d.subTitle.trim()) d.checked = true;
          updateQueueButtons();
        });
        tr.querySelector(".sub-inp-trans").addEventListener("input", (ev) => {
          d.transName = ev.target.value;
          if (d.transName.trim()) d.checked = true;
          updateQueueButtons();
        });
        tr.querySelector(".sub-inp-date").addEventListener("input", (ev) => {
          d.publishTime = ev.target.value;
          if (d.publishTime.trim()) d.checked = true;
          updateQueueButtons();
        });
        tr.querySelector(".sub-sel-origcover").addEventListener("change", (ev) => {
          d.originalCover = Number(ev.target.value) || 0;
          if (d.originalCover > 0) d.checked = true;
          renderSongTable();
        });
        tr.querySelector(".sub-btn-lang").addEventListener("click", () => {
          openLangModal({ scope: "song", songId: sid }, d.languages.slice());
        });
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
            renderSongTable();
          });
        });
      });

      updateQueueButtons();
      refreshFormatNormCard();
    }

    function renderCandidates() {
      const list = $("refCandList");
      $("refCountPill").textContent = state.candidates.length ? `找到 ${state.candidates.length} 条参考` : "暂无结果";
      renderAlbumDescQuoteMenu();
      if (!state.candidates.length) {
        list.innerHTML = "";
        return;
      }
      list.innerHTML = state.candidates
        .map((c, idx) => {
          const pct = Math.round((c.matchScore || 0.7) * 100);
          return `<div class="cand-card">
            ${c.coverUrl ? `<img class="cand-thumb" src="${escapeHtml(c.coverUrl)}" referrerpolicy="no-referrer" alt="" />` : `<div class="cand-thumb"></div>`}
            <div class="cand-info">
              <div class="cand-title">
                <span class="pill blue">${escapeHtml(c.platform)}</span>
                <span>${escapeHtml(c.title)}</span>
                <span class="pill green">${pct}%</span>
              </div>
              <div class="cand-meta">
                艺人：${escapeHtml((c.artists || []).join(" / ") || "-")} · 发行：${escapeHtml(c.releaseDate || "-")} · 厂牌：${escapeHtml(c.company || "-")} · 曲目：${(c.tracks || []).length} 首
                ${c.editionNote ? ` · ${escapeHtml(c.editionNote)}` : ""}
              </div>
              <div class="cand-acts">
                <button type="button" class="btn btn-primary btn-xs" data-apply-all="${idx}">✨ 应用专辑+曲目名+来源</button>
                <button type="button" class="btn btn-secondary btn-xs" data-apply-tracks="${idx}">仅同步曲目名</button>
                <button type="button" class="btn btn-secondary btn-xs" data-apply-album="${idx}">仅应用专辑基础信息</button>
                ${c.coverUrl ? `<button type="button" class="btn btn-secondary btn-xs" data-apply-cover="${idx}">选用此封面</button>` : ""}
                ${c.url ? `<button type="button" class="btn btn-secondary btn-xs" data-apply-url="${idx}">仅添资料来源</button><a class="btn btn-ghost btn-xs" href="${escapeHtml(c.url)}" target="_blank" rel="noopener noreferrer">原页 ↗</a>` : ""}
              </div>
            </div>
          </div>`;
        })
        .join("");

      list.querySelectorAll("button[data-apply-all]").forEach((b) =>
        b.addEventListener("click", () => applyCandidate(Number(b.dataset.applyAll), { album: true, tracks: true, cover: true, url: true }))
      );
      list.querySelectorAll("button[data-apply-tracks]").forEach((b) =>
        b.addEventListener("click", () => applyCandidate(Number(b.dataset.applyTracks), { tracks: true, url: true }))
      );
      list.querySelectorAll("button[data-apply-album]").forEach((b) =>
        b.addEventListener("click", () => applyCandidate(Number(b.dataset.applyAlbum), { album: true, url: true }))
      );
      list.querySelectorAll("button[data-apply-cover]").forEach((b) =>
        b.addEventListener("click", () => applyCandidate(Number(b.dataset.applyCover), { cover: true }))
      );
      list.querySelectorAll("button[data-apply-url]").forEach((b) =>
        b.addEventListener("click", () => applyCandidate(Number(b.dataset.applyUrl), { url: true }))
      );
    }

    function appendSourceUrl(url) {
      if (!url) return;
      const cur = String($("edSourceLinks").value || "").trim();
      const lines = cur ? cur.split(/\r?\n/).map((l) => l.trim()).filter(Boolean) : [];
      if (!lines.includes(url)) lines.push(url);
      $("edSourceLinks").value = lines.join("\n");
    }

    function applyCandidate(idx, scope = {}) {
      const c = state.candidates[idx];
      if (!c) return;
      if (scope.url && c.url) appendSourceUrl(c.url);
      if (scope.album) {
        if (c.title && !state.lockedMap.albumName) {
          state.albumDraft.name = c.title;
          state.origAlbumTitleForFmt = c.title;
          state.formatSourceAlbumTitle = null;
          resetFmtDone("album");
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
          }
        }
        resetFmtDone("tracks");
        renderSongTable();
        logBatch(`已从 ${c.platform} 对齐并同步 ${aligned.size} 首曲目名（其中 ${changed} 首与当前网易云不同，已自动勾选）。`);
      }
    }

    function renderAll() {
      renderDiagBar();
      renderCoverPool();
      renderAlbumForm();
      renderSongTable();
    }

    // =========================================================================
    // 6F. Local Audio Folder / File Import & Drag-and-Drop
    // =========================================================================
    async function ingestLocalEntries(rawEntries, folderLabel = "") {
      const audioEntries = [];
      const imageEntries = [];
      for (const item of rawEntries) {
        const name = String((item.file && item.file.name) || "");
        if (Eng.ALLOWED_AUDIO_EXT_RE.test(name)) audioEntries.push(item);
        else if (Eng.ALLOWED_IMAGE_EXT_RE.test(name) && /(cover|folder|front|artwork|album|booklet|scan)/i.test(name)) {
          imageEntries.push(item);
        }
      }

      $("localImportHint").textContent = `正在解析 ${audioEntries.length} 个本地音频文件头信息...`;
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

      const { bindings, unmatchedFiles } = Eng.matchLocalFilesToNcmSongs(state.songs, state.localFiles);
      let matchedCount = 0;
      let autoCheckedUpgrade = 0;
      for (const s of state.songs) {
        const d = state.songDrafts.get(s.songId);
        const b = bindings.get(s.songId);
        if (d && b && b.file) {
          d.localFileId = b.file.id;
          d.replaceAudio = true;
          d.matchInfo = b;
          matchedCount++;
          if (s.status.needsUpgrade && !b.file.oversized) {
            d.checked = true;
            autoCheckedUpgrade++;
          }
        }
      }
      if (matchedCount > 0 && autoCheckedUpgrade === 0) {
        for (const s of state.songs) {
          const d = state.songDrafts.get(s.songId);
          if (d && d.localFileId && !state.localFileMap.get(d.localFileId)?.oversized) d.checked = true;
        }
      }

      $("preImportBar").classList.toggle("active", state.localFiles.length > 0);
      $("btnClearLocalAudio").classList.toggle("hidden", state.localFiles.length === 0);
      $("localImportHint").textContent =
        `${folderLabel ? `已导入「${folderLabel}」：` : "已导入本地文件："}${parsed.length} 个音频，智能匹配 ${matchedCount}/${state.songs.length} 首` +
        (unmatchedFiles.length ? `（另有 ${unmatchedFiles.length} 个未匹配文件，可在单曲行手动指定）` : "");
      if (!$("edRevisionNotes").value.trim() && matchedCount > 0) {
        $("edRevisionNotes").value = "替换无损 FLAC 音源";
      }

      renderDiagBar();
      renderSongTable();
    }

    async function collectDirHandleEntries(dirHandle, prefix = "", depth = 0) {
      if (depth > 3) return [];
      const out = [];
      for await (const [name, handle] of dirHandle.entries()) {
        const rel = prefix ? `${prefix}/${name}` : name;
        if (handle.kind === "file") {
          if (Eng.ALLOWED_AUDIO_EXT_RE.test(name) || Eng.ALLOWED_IMAGE_EXT_RE.test(name)) {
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
    // 6G. Album Page Autofill & Cross-Tab Batch Orchestrator
    // =========================================================================
    async function runAlbumPageAutofill() {
      if (!validateAlbumDateUi()) {
        $("edAlbumDate").scrollIntoView({ block: "center" });
        return;
      }
      const diff = Eng.computeAlbumEditDiff(state.origAlbum, state.albumDraft, state.lockedMap);
      if (!diff.hasChanges) {
        logBatch("当前专辑信息未检测到任何修改项，无需在专辑页填表。");
        return;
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

        const srcVal = String($("edSourceLinks").value || "").trim();
        const notesVal = String($("edRevisionNotes").value || "").trim();
        if (srcVal) await fillWikiTextField("", "资料来源", srcVal);
        if (notesVal) await fillWikiTextField("", "补充备注", notesVal);
        await checkAgreementCheckbox();

        const submitBtn = findSubmitReviewButton();
        if (submitBtn) submitBtn.scrollIntoView({ block: "center" });
        setAlbumTabState("🟡专辑待提交");
        logBatch("✅ 当前专辑页已填表完成！已停在【提交审核】前，请核对后手动提交。");
        playDoneBeep();
      } catch (e) {
        setAlbumTabState("❌专辑异常");
        logBatch(`❌ 专辑页填表异常：${e.message}`);
      } finally {
        shield.setActive(false);
        activeLogFn = null;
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
          draft.batchStatus = "active";
          draft.batchMsg = "正在执行";
          renderSongTable();
        }
        const tTag = task ? formatTrackTag(task.disc, task.trackNo, msg.taskIdx) : `#${msg.taskIdx + 1}`;
        const sName = truncateTabText((task && task.origName) || "", 18);
        setAlbumTabState(`🔄${msg.taskIdx + 1}/${job.tasks.length}`, `${tTag} ${sName}`);
        updateFabBadge(`进行中 ${msg.taskIdx + 1}/${job.tasks.length}`);
        logBatch(`[${msg.taskIdx + 1}/${job.tasks.length}] 已打开单曲页：${task.origName}`);
      } else if (msg.type === "worker_progress") {
        $("batchConsoleTitle").textContent = `执行中 [${msg.taskIdx + 1}/${job.tasks.length}] ${task ? task.origName : ""} — ${msg.message || ""}`;
        if (typeof msg.uploadPct === "number" && Number.isFinite(msg.uploadPct)) {
          const tTag = task ? formatTrackTag(task.disc, task.trackNo, msg.taskIdx) : `#${msg.taskIdx + 1}`;
          const sName = truncateTabText((task && task.origName) || "", 16);
          setAlbumTabState(`⬆️${msg.uploadPct}% (${msg.taskIdx + 1}/${job.tasks.length})`, `${tTag} ${sName}`);
        }
      } else if (msg.type === "worker_awaiting_confirm") {
        if (draft) {
          draft.batchStatus = "awaiting_confirm";
          renderSongTable();
        }
        const tTag = task ? formatTrackTag(task.disc, task.trackNo, msg.taskIdx) : `#${msg.taskIdx + 1}`;
        const sName = truncateTabText((task && task.origName) || "", 16);
        setAlbumTabState(`🟡待提交(${msg.taskIdx + 1}/${job.tasks.length})`, `${tTag} ${sName}`);
        logBatch(`[${msg.taskIdx + 1}/${job.tasks.length}] ${task.origName} 已填完并上传，等待你在单曲页点击「提交审核」...`);
      } else if (msg.type === "worker_done") {
        if (draft) {
          draft.batchStatus = msg.status;
          draft.batchMsg = msg.message || "";
          renderSongTable();
        }
        const icon = msg.status === "submitted" ? "✅" : msg.status === "skipped" ? "⏭" : "⚠️";
        logBatch(`[${msg.taskIdx + 1}/${job.tasks.length}] ${icon} ${task.origName}：${msg.message || msg.status}`);

        if (job.autoSubmit && msg.status === "submitted" && state.activeWorkerTab) {
          try { state.activeWorkerTab.close(); } catch (_) {}
          state.activeWorkerTab = null;
        }

        if (msg.status === "error" && job.autoSubmit) {
          job.status = "paused";
          saveActiveJob(job);
          const tTag = task ? formatTrackTag(task.disc, task.trackNo, msg.taskIdx) : `#${msg.taskIdx + 1}`;
          const sName = truncateTabText((task && task.origName) || "", 16);
          setAlbumTabState(`❌异常暂停(${msg.taskIdx + 1}/${job.tasks.length})`, `${tTag} ${sName}`);
          updateFabBadge("已暂停");
          $("batchConsoleTitle").textContent = `⏸ 队列因错误已暂停（第 ${msg.taskIdx + 1}/${job.tasks.length} 首）`;
          logBatch("⚠️ 全自动模式遇到错误或字段锁定，已自动暂停并保留该单曲页供你查看。处理后可点「跳过当前首」或「重试当前首」。");
          return;
        }

        if (job.status !== "running") return;
        const nextIdx = job.tasks.findIndex((t, idx) => idx > msg.taskIdx && t.status === "pending");
        if (nextIdx >= 0) {
          job.currentIdx = nextIdx;
          saveActiveJob(job);
          clearTimeout(state.batchOpeningTimer);
          state.batchOpeningTimer = setTimeout(() => openNextWorkerTask(job, nextIdx), 1300);
        } else {
          job.status = "completed";
          saveActiveJob(job);
          const okCnt = job.tasks.filter((t) => t.status === "submitted").length;
          setAlbumTabState(okCnt === job.tasks.length ? `✅换源完成(${job.tasks.length}首)` : `✅完成(${okCnt}/${job.tasks.length})`);
          updateFabBadge("");
          $("batchConsoleTitle").textContent = `🎉 批量任务全部完成（共 ${job.tasks.length} 首）`;
          logBatch("🎉 全部选中单曲已处理完成！");
          playDoneBeep();
          batchDbClearAll();
        }
      } else if (msg.type === "job_stop") {
        clearTimeout(state.batchOpeningTimer);
        const doneCnt = job.tasks.filter((t) => t.status === "submitted" || t.status === "skipped").length;
        setAlbumTabState(`⏹已停止(${doneCnt}/${job.tasks.length})`);
        updateFabBadge("");
        $("batchConsoleTitle").textContent = "⏹ 队列已停止";
        logBatch("⏹ 批量队列已停止。");
      }
    });

    function openNextWorkerTask(job, idx) {
      const fresh = loadActiveJob();
      if (!fresh || fresh.jobId !== job.jobId || fresh.status !== "running") return;
      const t = fresh.tasks[idx];
      if (!t) return;
      t.status = "active";
      fresh.currentIdx = idx;
      saveActiveJob(fresh);

      const url = `https://music.163.com/#/wiki/song?songId=${encodeURIComponent(t.songId)}&ncmSwJob=${encodeURIComponent(fresh.jobId)}`;
      const tTag = formatTrackTag(t.disc, t.trackNo, idx);
      setAlbumTabState(`🔄${idx + 1}/${fresh.tasks.length}`, `${tTag} ${truncateTabText(t.origName, 18)}`);
      logBatch(`正在打开第 ${idx + 1}/${fresh.tasks.length} 首单曲页：${t.origName} (#${t.songId})...`);
      $("batchConsoleTitle").textContent = `正在处理 [${idx + 1}/${fresh.tasks.length}] ${t.origName}`;
      updateFabBadge(`${idx + 1}/${fresh.tasks.length}`);

      if (typeof GM_openInTab === "function") {
        state.activeWorkerTab = GM_openInTab(url, { active: !!fresh.openInForeground, insert: true, setParent: true });
      } else {
        window.open(url, "_blank");
      }
    }

    async function startBatchForSongs(onlySongIds = null) {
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
        if (boundFile && boundFile.oversized) {
          logBatch(`⚠️ 已跳过「${s.name}」：绑定的音频超过网易云 500MB 上限 (${Eng.formatBytes(boundFile.size)})`);
          continue;
        }
        const diff = Eng.computeSongEditDiff(s, { ...d, localFileName: boundFile ? boundFile.name : "" });
        if (!diff.hasChanges) continue;
        tasks.push({
          songId: s.songId,
          disc: s.disc,
          trackNo: s.trackNo,
          origName: s.name,
          changes: diff.changes,
          changedLabels: diff.changedLabels,
          status: "pending",
          message: "",
        });
      }

      if (!tasks.length) {
        logBatch("没有可执行的单曲修改任务（请先勾选单曲并绑定本地音频或修改字段）。");
        return;
      }

      const jobId = `job_${albumId}_${Date.now()}`;
      $("batchConsole").classList.remove("hidden");
      logBatch(`正在准备批量队列（共 ${tasks.length} 首，${state.autoSubmit ? "全自动连续提交" : "半自动安全模式"}）...`);

      for (const t of tasks) {
        if (t.changes.audio && t.changes.audio.localFileId) {
          const lf = state.localFileMap.get(t.changes.audio.localFileId);
          if (lf && lf.fileHandle) {
            try {
              await batchDbPut("files", `${jobId}::${lf.id}`, { handle: lf.fileHandle, name: lf.name });
            } catch (_) {}
          }
        }
        const draft = state.songDrafts.get(t.songId);
        if (draft) {
          draft.batchStatus = "pending";
          draft.batchMsg = "";
        }
      }

      const job = {
        jobId,
        albumId,
        albumName: (state.origAlbum && state.origAlbum.name) || "",
        createdAt: Date.now(),
        status: "running",
        autoSubmit: !!state.autoSubmit,
        openInForeground: !!$("chkOpenForeground").checked,
        source: String($("edSourceLinks").value || "").trim(),
        notes: String($("edRevisionNotes").value || "").trim(),
        currentIdx: 0,
        tasks,
      };
      saveActiveJob(job);
      renderSongTable();
      openNextWorkerTask(job, 0);
    }

    function checkExistingUnfinishedJob() {
      const job = loadActiveJob();
      const hasPending =
        job &&
        String(job.albumId) === String(albumId) &&
        (job.status === "paused" || job.status === "running") &&
        job.tasks.some((t) => t.status === "pending" || t.status === "active");
      $("btnResumeJob").classList.toggle("hidden", !hasPending);
      if (hasPending) {
        const done = job.tasks.filter((t) => t.status === "submitted" || t.status === "skipped").length;
        $("btnResumeJob").textContent = `▶ 继续未完成队列 (${done}/${job.tasks.length})`;
      }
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
        const d = state.songDrafts.get(t.songId);
        if (d) {
          const arr = d[t.field] || (d[t.field] = []);
          if (t.scope === "song-edit") {
            if (!isDup(arr, t.index)) arr[t.index] = binding;
          } else if (!isDup(arr)) {
            arr.push(binding);
          }
          d.checked = true;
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

    async function openSettingsModal() {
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
    $("btnOpenSettings").addEventListener("click", openSettingsModal);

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

    const doRefSearch = async () => {
      const album = String($("refSearchAlbum").value || "").trim();
      const artist = String($("refSearchArtist").value || "").trim();
      if (!album) return;
      const btn = $("btnRunRefSearch");
      btn.disabled = true;
      btn.textContent = "检索中...";
      $("refStatusStrip").innerHTML = `<span class="pill blue">正在并发检索 7 个音乐资料库...</span>`;
      const liveStatuses = new Map();
      try {
        const res = await metaClient.searchAllPlatforms(album, artist, state.settings, (st) => {
          liveStatuses.set(st.platform, st);
          $("refStatusStrip").innerHTML = Array.from(liveStatuses.values())
            .map((x) => {
              const cls = x.status === "ok" ? "green" : x.status === "error" ? "red" : x.status === "skipped" ? "amber" : "";
              const txt = x.status === "ok" ? `${x.platform} (${x.count})` : `${x.platform}${x.note ? `·${x.note}` : ""}`;
              return `<span class="pill ${cls}">${escapeHtml(txt)}</span>`;
            })
            .join("");
        });
        state.candidates = res.candidates;
        res.candidates.forEach((c) => {
          if (c.coverUrl) {
            addCoverToPool({ id: `cov_${c.platform}_${c.id}`, label: c.platform, url: c.coverUrl, width: c.coverWidth, height: c.coverHeight });
          }
        });
        renderCandidates();
      } finally {
        btn.disabled = false;
        btn.textContent = "🔍 检索参考资料";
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
      try {
        const item = await metaClient.parseDirectReferenceUrl(url, state.settings);
        item.matchScore = 1;
        state.candidates = [item, ...state.candidates.filter((c) => c.url !== item.url)];
        if (item.coverUrl) {
          addCoverToPool({ id: `cov_url_${Date.now()}`, label: `${item.platform} (直链)`, url: item.coverUrl, width: item.coverWidth, height: item.coverHeight });
        }
        appendSourceUrl(item.url || url);
        renderCandidates();
        $("refStatusStrip").innerHTML = `<span class="pill green">✅ 直链解析成功：${escapeHtml(item.platform)} · ${escapeHtml(item.title)} (${(item.tracks || []).length} 首)</span>`;
      } catch (e) {
        $("refStatusStrip").innerHTML = `<span class="pill red">❌ ${escapeHtml(e.message)}</span>`;
      } finally {
        btn.disabled = false;
        btn.textContent = "🔗 解析专辑直链";
      }
    };
    $("btnParseRefUrl").addEventListener("click", doParseRefUrl);
    $("refDirectUrl").addEventListener("keydown", (e) => { if (e.key === "Enter") doParseRefUrl(); });

    // Local audio pickers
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
    $("btnPickAudioFiles").addEventListener("click", () => {
      $("fallbackFilesInput").value = "";
      $("fallbackFilesInput").click();
    });
    $("fallbackFilesInput").addEventListener("change", async (ev) => {
      const files = Array.from(ev.target.files || []);
      if (!files.length) return;
      await ingestLocalEntries(files.map((f) => ({ file: f, relativePath: f.name })));
    });
    $("btnClearLocalAudio").addEventListener("click", () => {
      state.localFiles = [];
      state.localFileMap.clear();
      state.songDrafts.forEach((d) => {
        d.localFileId = "";
        d.replaceAudio = false;
        d.matchInfo = null;
      });
      $("preImportBar").classList.remove("active");
      $("btnClearLocalAudio").classList.add("hidden");
      $("localImportHint").textContent = "导入本地音频文件夹（支持直接拖拽至此窗口）后，将自动智能匹配当前专辑各首单曲的换源文件";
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

    // Song batch selection & presets
    $("btnSelNeedUpgrade").addEventListener("click", () => {
      for (const s of state.songs) {
        const d = state.songDrafts.get(s.songId);
        if (d) d.checked = !!(s.status.needsUpgrade && d.localFileId);
      }
      renderSongTable();
    });
    $("btnSelMatchedAudio").addEventListener("click", () => {
      for (const s of state.songs) {
        const d = state.songDrafts.get(s.songId);
        if (d) d.checked = !!d.localFileId;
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
    $("btnBatchSyncDate").addEventListener("click", () => {
      const dt = Eng.normalizeDateStr(state.albumDraft.publishTime || (state.origAlbum && state.origAlbum.publishTime) || "");
      if (!dt) return;
      state.songDrafts.forEach((d) => {
        if (d.checked) d.publishTime = dt;
      });
      renderSongTable();
    });
    $("batchOrigCoverSel").addEventListener("change", (ev) => {
      if (ev.target.value === "") return;
      const val = Number(ev.target.value) || 0;
      state.songDrafts.forEach((d) => {
        if (d.checked) d.originalCover = val;
      });
      ev.target.value = "";
      renderSongTable();
    });

    // Note template buttons & execution mode
    shadow.querySelectorAll("button[data-note-tpl]").forEach((b) => {
      b.addEventListener("click", () => { $("edRevisionNotes").value = b.dataset.noteTpl; });
    });
    const syncExecModeCards = () => {
      $("modeSemiCard").classList.toggle("active", !state.autoSubmit);
      $("modeAutoCard").classList.toggle("active", !!state.autoSubmit);
    };
    syncExecModeCards();
    $("modeSemiCard").addEventListener("click", () => { state.autoSubmit = false; syncExecModeCards(); });
    $("modeAutoCard").addEventListener("click", () => { state.autoSubmit = true; syncExecModeCards(); });
    $("chkOpenForeground").checked = state.settings.openInForeground !== false;

    $("btnFillAlbumNow").addEventListener("click", runAlbumPageAutofill);
    $("btnStartBatchSongs").addEventListener("click", () => startBatchForSongs(null));
    $("btnResumeJob").addEventListener("click", () => {
      const job = loadActiveJob();
      if (!job) return;
      job.status = "running";
      const nextIdx = job.tasks.findIndex((t) => t.status === "pending" || t.status === "active" || t.status === "error");
      if (nextIdx < 0) return;
      job.tasks[nextIdx].status = "pending";
      saveActiveJob(job);
      $("batchConsole").classList.remove("hidden");
      openNextWorkerTask(job, nextIdx);
    });

    // Batch console controls
    $("btnBatchPause").addEventListener("click", () => {
      const job = loadActiveJob();
      if (!job) return;
      if (job.status === "paused") {
        job.status = "running";
        saveActiveJob(job);
        $("btnBatchPause").textContent = "⏸ 暂停";
        const curTask = job.tasks[job.currentIdx || 0];
        const tTag = curTask ? formatTrackTag(curTask.disc, curTask.trackNo, job.currentIdx || 0) : "";
        setAlbumTabState(`🔄${(job.currentIdx || 0) + 1}/${job.tasks.length}`, curTask ? `${tTag} ${truncateTabText(curTask.origName, 16)}` : "");
        ipc.postMessage({ type: "job_resume", jobId: job.jobId });
        logBatch("▶ 队列已继续。");
      } else {
        job.status = "paused";
        saveActiveJob(job);
        const doneCnt = job.tasks.filter((t) => t.status === "submitted" || t.status === "skipped").length;
        setAlbumTabState(`⏸暂停(${doneCnt}/${job.tasks.length})`);
        $("btnBatchPause").textContent = "▶ 继续";
        ipc.postMessage({ type: "job_pause", jobId: job.jobId });
        logBatch("⏸ 队列已暂停。");
      }
    });
    $("btnBatchRetryCur").addEventListener("click", () => {
      const job = loadActiveJob();
      if (!job) return;
      const idx = job.currentIdx || 0;
      if (!job.tasks[idx]) return;
      job.status = "running";
      job.tasks[idx].status = "pending";
      saveActiveJob(job);
      openNextWorkerTask(job, idx);
    });
    $("btnBatchSkipCur").addEventListener("click", () => {
      const job = loadActiveJob();
      if (!job) return;
      const cur = job.currentIdx || 0;
      if (job.tasks[cur]) job.tasks[cur].status = "skipped";
      const nextIdx = job.tasks.findIndex((t, i) => i > cur && t.status === "pending");
      job.status = nextIdx >= 0 ? "running" : "completed";
      saveActiveJob(job);
      if (nextIdx >= 0) openNextWorkerTask(job, nextIdx);
      else {
        const okCnt = job.tasks.filter((t) => t.status === "submitted").length;
        setAlbumTabState(`✅完成(${okCnt}/${job.tasks.length})`);
        updateFabBadge("");
        logBatch("队列已全部结束。");
      }
    });
    $("btnBatchStop").addEventListener("click", () => {
      clearTimeout(state.batchOpeningTimer);
      const job = loadActiveJob();
      if (job) {
        job.status = "stopped";
        saveActiveJob(job);
        const doneCnt = job.tasks.filter((t) => t.status === "submitted" || t.status === "skipped").length;
        setAlbumTabState(`⏹已停止(${doneCnt}/${job.tasks.length})`);
        ipc.postMessage({ type: "job_stop", jobId: job.jobId });
      }
      updateFabBadge("");
      logBatch("⏹ 批量队列已终止。");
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
          state.songDrafts.forEach((d) => {
            if (d.checked) d.languages = picked.slice();
          });
        } else if (t.scope === "song") {
          const d = state.songDrafts.get(t.songId);
          if (d) {
            d.languages = picked.slice();
            if (d.languages.length) d.checked = true;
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
      });
      $("trackTitleFormatSelect").value = state.settings.defaultTitleFormat;
      showSettingsFeedback("✅ 设置已保存！");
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
      for (const id of ["subtitlePresetModal", "artistModal", "langModal", "settingsModal"]) {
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
      clearTimeout(state.batchOpeningTimer);
      try { ipc.close(); } catch (_) {}
      try { host.remove(); } catch (_) {}
      try { if (uiWin !== window) uiWin.removeEventListener("keydown", onKeyDown); } catch (_) {}
    };
    window.addEventListener("pagehide", cleanup);
    window.addEventListener("beforeunload", cleanup);
  }

  mountAlbumCoordinator();
})();
