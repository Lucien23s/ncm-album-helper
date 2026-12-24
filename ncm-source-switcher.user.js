// ==UserScript==
// @name         网易云音乐自动换源与百科批量修改助手 (NCM Source Switcher)
// @namespace    https://github.com/Lucien23s/ncm-album-upload-helper
// @version      1.0.2
// @description  在网易云专辑资料修改页提供一站式自动换源与批量修改工作台：多平台参考资料检索、本地无损音频智能匹配、封面1:1处理、专辑与单曲自动跨页逐首换源填表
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
// @require      https://raw.githubusercontent.com/Lucien23s/ncm-album-upload-helper/main/lib/ncm-resource-core.js?v=1.1.0
// @require      https://raw.githubusercontent.com/Lucien23s/ncm-album-upload-helper/main/lib/ncm-source-engines.js?v=1.0.0
// @updateURL    https://raw.githubusercontent.com/Lucien23s/ncm-album-upload-helper/main/ncm-source-switcher.user.js
// @downloadURL  https://raw.githubusercontent.com/Lucien23s/ncm-album-upload-helper/main/ncm-source-switcher.user.js
// ==/UserScript==

(function () {
  "use strict";

  const SCRIPT_VERSION = "1.0.2";

  // On external music catalog sites (Discogs / RYM / Bandcamp / Spotify / AOTY),
  // ONLY announce presence for NCM Resource Checker and exit immediately (<0.1ms).
  if (typeof location !== "undefined" && !String(location.hostname || "").toLowerCase().endsWith("music.163.com")) {
    try {
      const targetWin = typeof unsafeWindow !== "undefined" && unsafeWindow ? unsafeWindow : window;
      const info = { version: SCRIPT_VERSION };
      targetWin.__NCM_SOURCE_SWITCHER_INSTALLED__ = info;
      window.dispatchEvent(new CustomEvent("ncm-source-switcher:present", { detail: info }));
    } catch (_) {}
    return;
  }
  const UPDATE_URL = "https://raw.githubusercontent.com/Lucien23s/ncm-album-upload-helper/main/ncm-source-switcher.user.js";
  const SETTINGS_KEY = "ncm_source_switcher_settings_v1";
  const ARTIST_CACHE_KEY = "ncm_source_switcher_artist_cache_v1";
  const UPDATE_CACHE_KEY = "ncm_source_switcher_update_cache_v1";
  const ACTIVE_JOB_KEY = "ncm_source_switcher_active_job_v1";
  const IPC_CHANNEL_NAME = "ncm_source_switcher_ipc_v1";
  const SHARED_DIR_DB = "ncm_helper_fs_v1"; // Shared default audio folder with Upload Helper
  const BATCH_DB_NAME = "ncm_source_switcher_batch_v1";
  const BG_UPDATE_COOLDOWN_MS = 10 * 60 * 1000;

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
  // 1. Cross-Frame Context, Settings, Update Checker & IndexedDB Helpers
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
      const notes = [587.33, 880.0];
      notes.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.value = freq;
        const t0 = ctx.currentTime + i * 0.13;
        gain.gain.setValueAtTime(0.001, t0);
        gain.gain.exponentialRampToValueAtTime(0.09, t0 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.24);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t0);
        osc.stop(t0 + 0.26);
      });
      setTimeout(() => { try { ctx.close(); } catch (_) {} }, 900);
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
        timeout: opts.timeout || 10000,
        onload(resp) {
          resolve({
            status: resp.status,
            text: opts.responseType === "blob" ? "" : resp.responseText || "",
            response: resp.response,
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

  function loadSettings() {
    try {
      const raw = typeof GM_getValue === "function" ? GM_getValue(SETTINGS_KEY, "") : "";
      const obj = raw ? (typeof raw === "string" ? JSON.parse(raw) : raw) : {};
      return {
        discogsToken: String(obj.discogsToken || "").trim(),
        spotifyClientId: String(obj.spotifyClientId || "").trim(),
        spotifyClientSecret: String(obj.spotifyClientSecret || "").trim(),
        customUpperWords: String(obj.customUpperWords || "").trim(),
        defaultAudioErrorType: Number(obj.defaultAudioErrorType) || 2,
        defaultAutoSubmit: !!obj.defaultAutoSubmit,
        openInForeground: obj.openInForeground !== undefined ? !!obj.openInForeground : true,
        sourcePriority: Array.isArray(obj.sourcePriority) && obj.sourcePriority.length
          ? obj.sourcePriority
          : Eng.DEFAULT_PLATFORM_PRIORITY.slice(),
      };
    } catch (_) {
      return {
        discogsToken: "",
        spotifyClientId: "",
        spotifyClientSecret: "",
        customUpperWords: "",
        defaultAudioErrorType: 2,
        defaultAutoSubmit: false,
        openInForeground: true,
        sourcePriority: Eng.DEFAULT_PLATFORM_PRIORITY.slice(),
      };
    }
  }

  function saveSettings(next) {
    const merged = { ...loadSettings(), ...(next || {}) };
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
    if (!key || !ncmId) return;
    const cache = loadArtistCache();
    cache[key] = {
      ncm_id: String(ncmId),
      ncm_name: String(ncmName || aliasName).trim(),
      alias: String(aliasName).trim(),
      updated_at: Date.now(),
    };
    saveArtistCache(cache);
  }

  // Import full backup JSON exported by Upload Helper (ncm-album-upload-helper) or Switcher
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
    if (s.custom_uppercase_words || s.customUpperWords) patch.customUpperWords = String(s.custom_uppercase_words || s.customUpperWords).trim();
    if (Array.isArray(s.source_priority || s.sourcePriority)) {
      patch.sourcePriority = (s.source_priority || s.sourcePriority).slice();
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
          cur[al] = { ncm_id: id, ncm_name: nm || al, alias: item.alias || nm, updated_at: Date.now() };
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

  // --- Shared Default Audio Directory Handle (IndexedDB: ncm_helper_fs_v1) ---
  function getPickerWindow() {
    try {
      if (window.top && typeof window.top.showDirectoryPicker === "function") return window.top;
    } catch (_) {}
    return window;
  }

  function openSharedDirDb() {
    const win = getPickerWindow();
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

  // --- Cross-Tab Batch Storage (IndexedDB: ncm_source_switcher_batch_v1) ---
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

  // --- Self Update Check (Same pattern as Upload Helper & Resource Checker) ---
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
      latestUpdateInfo = cached;
      return cached;
    }
    try {
      const r = await gmRequest(`${UPDATE_URL}?t=${Date.now()}`, { anonymous: true, timeout: 8000 });
      if (r.status === 200 && r.text) {
        const m = r.text.match(/@version\s+([^\s]+)/);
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
  // 2. Anti-Stall Upload & Crop Hooks + Shared Native Ant Design Form Helpers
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
    const targets = Array.isArray(optionTexts) ? optionTexts.filter(Boolean) : [optionTexts].filter(Boolean);
    if (!targets.length) return { ok: true, skipped: true };

    if (isMulti && opts.clearFirst !== false) {
      await clearAntSelectTagsAsync(selBox);
      await sleep(140);
    }

    let okCount = 0;
    for (const optText of targets) {
      trigger.scrollIntoView({ block: "center" });
      await sleep(100);
      let dd = selBox.classList.contains("ant-select-open") ? findOpenDropdownForSelect(selBox) : null;
      if (!dd) {
        clickAntTrigger(trigger);
        dd = await waitForCondition(() => findOpenDropdownForSelect(selBox), 2000, 90);
      }
      if (!dd) continue;

      // If searchable (e.g. songTags), try typing search text first
      const searchInp = selBox.querySelector('input[type="search"], input');
      if (opts.searchable && searchInp && !searchInp.readOnly && !searchInp.disabled) {
        setReactInputValue(searchInp, optText);
        await sleep(360);
      }

      const scroller = dd.querySelector(".rc-virtual-list-holder, .ant-select-dropdown-menu");
      if (scroller) {
        scroller.scrollTop = 0;
        scroller.dispatchEvent(new Event("scroll"));
        await sleep(140);
      }

      let hit = null;
      for (let step = 0; step < 50; step++) {
        const curDd = findOpenDropdownForSelect(selBox) || dd;
        const rows = Array.from(curDd.querySelectorAll('.ant-select-item-option, [role="option"]')).filter(isElVisible);
        hit =
          rows.find((r) => String(r.innerText || "").trim() === optText) ||
          rows.find((r) => String(r.innerText || "").trim().startsWith(optText + " ")) ||
          (!opts.strictExact && rows.find((r) => String(r.innerText || "").trim().includes(optText)));
        if (hit) break;
        const sc = curDd.querySelector(".rc-virtual-list-holder, .ant-select-dropdown-menu");
        if (sc && sc.scrollTop + sc.clientHeight < sc.scrollHeight - 4) {
          const prev = sc.scrollTop;
          sc.scrollTop += Math.max(120, Math.floor(sc.clientHeight * 0.7));
          sc.dispatchEvent(new Event("scroll"));
          await sleep(130);
          if (sc.scrollTop === prev) break;
        } else {
          break;
        }
      }

      if (hit) {
        hit.scrollIntoView({ block: "nearest" });
        hit.click();
        okCount += 1;
        await sleep(220);
      }
      if (opts.searchable && searchInp) {
        try { setReactInputValue(searchInp, ""); } catch (_) {}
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
  // 3. Input Shield Overlay (Blocks accidental mouse/keyboard during autofill)
  // =========================================================================
  function createInputShield(uiDoc, uiWin) {
    let active = false;
    const guardHandler = (ev) => {
      if (!active) return;
      // Allow clicking our own shadow host controls
      const path = typeof ev.composedPath === "function" ? ev.composedPath() : [];
      if (path.some((n) => n && n.id && String(n.id).startsWith("ncm-sw-"))) return;
      ev.preventDefault();
      ev.stopImmediatePropagation();
    };
    const evTypes = ["keydown", "keyup", "keypress", "mousedown", "mouseup", "click", "wheel"];
    return {
      setActive(flag) {
        if (flag === active) return;
        active = !!flag;
        const targets = [window];
        if (uiWin && uiWin !== window) targets.push(uiWin);
        targets.forEach((w) => {
          evTypes.forEach((t) => {
            try {
              if (active) w.addEventListener(t, guardHandler, true);
              else w.removeEventListener(t, guardHandler, true);
            } catch (_) {}
          });
        });
      },
    };
  }

  // =========================================================================
  // 4. Pure-JS 1:1 Cover Processor (Supports auto/white/blur/stretch/crop)
  // =========================================================================
  function loadImageFromBlob(blob) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error("图片解码失败"));
      };
      img.src = url;
    });
  }

  async function processCover1to1(blob, mode = "auto") {
    const img = await loadImageFromBlob(blob);
    const ow = img.naturalWidth || img.width;
    const oh = img.naturalHeight || img.height;
    const isSquare = Math.abs(ow - oh) <= 2;

    if (mode === "crop" && Math.min(ow, oh) < 300) {
      throw new Error("图片最短边小于 300px，无法使用强行裁剪");
    }

    let size;
    if (mode === "crop") {
      size = Math.max(600, Math.min(ow, oh));
    } else {
      size = Math.max(600, Math.max(ow, oh));
    }
    if (size > 2400) size = 2400;

    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");

    if (isSquare && (mode === "auto" || mode === "white" || mode === "blur")) {
      ctx.drawImage(img, 0, 0, size, size);
    } else if (mode === "crop") {
      const side = Math.min(ow, oh);
      const sx = Math.round((ow - side) / 2);
      const sy = Math.round((oh - side) / 2);
      ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
    } else if (mode === "stretch") {
      ctx.drawImage(img, 0, 0, size, size);
    } else if (mode === "blur") {
      ctx.save();
      ctx.filter = "blur(24px)";
      const coverScale = Math.max(size / ow, size / oh) * 1.15;
      const bw = ow * coverScale;
      const bh = oh * coverScale;
      ctx.drawImage(img, (size - bw) / 2, (size - bh) / 2, bw, bh);
      ctx.restore();
      const fit = Math.min(size / ow, size / oh);
      const fw = ow * fit;
      const fh = oh * fit;
      ctx.drawImage(img, (size - fw) / 2, (size - fh) / 2, fw, fh);
    } else {
      // white pad (default for non-square)
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, size, size);
      const fit = Math.min(size / ow, size / oh);
      const fw = ow * fit;
      const fh = oh * fit;
      ctx.drawImage(img, (size - fw) / 2, (size - fh) / 2, fw, fh);
    }

    const outBlob = await new Promise((resolve) => canvas.toBlob((b) => resolve(b), "image/jpeg", 0.94));
    const file = new File([outBlob], "cover_1x1.jpg", { type: "image/jpeg" });
    return { file, width: size, height: size, origWidth: ow, origHeight: oh, previewUrl: URL.createObjectURL(outBlob) };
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
    if (!songId || !isFreshJob || (job.status !== "running" && job.status !== "paused")) {
      // Manual /wiki/song visit: stay completely quiet (anti-stall hook still active)
      return;
    }
    const taskIdx = job.tasks.findIndex((t) => String(t.songId) === String(songId));
    if (taskIdx < 0) return;
    const task = job.tasks[taskIdx];
    if (task.status === "submitted" || task.status === "skipped") return;
    // Require either explicit ncmSwJob URL param or active task in a running job to never hijack manual visits
    if (urlJobId && urlJobId !== job.jobId) return;
    if (!urlJobId && (job.status !== "running" || task.status !== "active")) return;

    runSongWorkerMode(job, taskIdx);
    return;
  }

  async function runSongWorkerMode(initialJob, taskIdx) {
    const { uiDoc, uiWin } = getUiContext();
    const shield = createInputShield(uiDoc, uiWin);
    let aborted = false;
    let paused = initialJob.status === "paused";
    let blobWaiters = new Map();

    const ipc = createIpcChannel((msg) => {
      if (!msg || msg.jobId !== initialJob.jobId) return;
      if (msg.type === "job_stop") {
        aborted = true;
        shield.setActive(false);
        updateHud("⏹ 批量队列已停止", "任务已终止，当前页面保持不动。", "warn");
      } else if (msg.type === "job_pause") {
        paused = true;
        updateHud("⏸ 批量队列已暂停", "可点击继续或手动操作当前页面。", "warn");
      } else if (msg.type === "job_resume") {
        paused = false;
      } else if (msg.type === "file_blob_ready" && msg.reqId && blobWaiters.has(msg.reqId)) {
        const resolve = blobWaiters.get(msg.reqId);
        blobWaiters.delete(msg.reqId);
        resolve(true);
      }
    });

    // Mount sleek floating HUD on top viewport
    const hostId = "ncm-sw-song-hud-host";
    const old = uiDoc.getElementById(hostId);
    if (old) old.remove();
    const host = uiDoc.createElement("div");
    host.id = hostId;
    uiDoc.body.appendChild(host);
    const shadow = host.attachShadow({ mode: "open" });

    const task = initialJob.tasks[taskIdx];
    const total = initialJob.tasks.length;
    shadow.innerHTML = `
      <style>
        :host { all: initial; }
        .hud {
          position: fixed; top: 16px; right: 18px; width: 390px; max-width: calc(100vw - 32px);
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
          padding: 5px 10px; font-size: 12px; font-weight: 600; cursor: pointer;
        }
        .btn:hover { background: #f1f5f9; }
        .btn.primary { background: #e60026; border-color: #e60026; color: #fff; }
        .btn.primary:hover { background: #c50021; }
        .btn.green { background: #16a34a; border-color: #16a34a; color: #fff; }
        .btn.green:hover { background: #15803d; }
      </style>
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

    const hudHead = shadow.getElementById("hudHead");
    const hudTitle = shadow.getElementById("hudTitle");
    const hudSub = shadow.getElementById("hudSub");
    const hudBar = shadow.getElementById("hudBar");
    const hudLog = shadow.getElementById("hudLog");
    const hudActions = shadow.getElementById("hudActions");

    function appendLog(line, pct = null) {
      const ts = new Date().toTimeString().slice(0, 8);
      hudLog.textContent += `[${ts}] ${line}\n`;
      hudLog.scrollTop = hudLog.scrollHeight;
      hudSub.textContent = line;
      if (pct !== null) hudBar.style.width = `${Math.max(4, Math.min(100, pct))}%`;
      ipc.postMessage({ type: "worker_progress", jobId: initialJob.jobId, taskIdx, songId: task.songId, message: line });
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
      reportTaskResult("skipped", "用户手动跳过", false);
      updateHud("⏭ 已跳过本首", "正在通知主控页打开下一首...", "warn");
    });

    window.addEventListener("pagehide", () => {
      shield.setActive(false);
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
          } catch (_) {
            // Fall through to coordinator IPC transfer
          }
        }
      }
      // Fallback: request coordinator tab to write this single file's Blob into temp_blobs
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
      const tmpKey = `${initialJob.jobId}::${taskIdx}`;
      const tmp = await batchDbGet("temp_blobs", tmpKey);
      if (tmp && tmp.file instanceof Blob) {
        return new File([tmp.file], tmp.name || "audio.flac", { type: tmp.type || "" });
      }
      return null;
    }

    activeLogFn = appendLog;
    ipc.postMessage({ type: "worker_started", jobId: initialJob.jobId, taskIdx, songId: task.songId });

    try {
      // 1. Wait for NetEase's /wiki/song React form to finish loading
      appendLog("等待网易云单曲修改页表单加载...", 10);
      const ready = await waitForCondition(() => {
        const nameBox = getFieldContainerByIdOrLabel("f-songName", "歌曲名");
        const inp = nameBox && nameBox.querySelector("input");
        return inp && String(inp.value || "").trim().length > 0;
      }, 15000, 200);
      if (!ready) {
        // Check if redirected to error page (e.g. no permission / song locked)
        const bodyTxt = String(document.body && document.body.innerText || "");
        if (/暂无权限|不能修改|无法修改|报错|不存在/.test(bodyTxt)) {
          updateHud("⚠️ 本首无修改权限", "网易云提示当前单曲不可修改，请检查页面提示。", "err");
          reportTaskResult("error", "页面提示无修改权限或不可编辑");
          return;
        }
        appendLog("表单等待较久，继续尝试读取控件...", 14);
      }
      await sleep(700); // Allow privilege API (/api/rep/ugc/user/res/privilege) to settle disabled states
      if (aborted) return;

      while (paused && !aborted) {
        await sleep(300);
      }
      if (aborted) return;

      shield.setActive(true);
      const ch = task.changes || {};
      let appliedCount = 0;
      const warnings = [];

      // 2. Song metadata changes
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
        appendLog(`修改艺人（${ch.artists.length} 位）...`, 54);
        const r = await fillWikiArtistSelect("f-artistSimpleVos", "艺人", ch.artists, appendLog);
        if (r.ok) appliedCount++;
        else warnings.push("艺人字段已锁定");
      }
      if (Array.isArray(ch.lyricArtists) && ch.lyricArtists.length) {
        appendLog(`修改作词...`, 58);
        const r = await fillWikiArtistSelect("f-lyricArtists", "作词", ch.lyricArtists, appendLog);
        if (r.ok) appliedCount++;
      }
      if (Array.isArray(ch.composeArtists) && ch.composeArtists.length) {
        appendLog(`修改作曲...`, 60);
        const r = await fillWikiArtistSelect("f-composeArtists", "作曲", ch.composeArtists, appendLog);
        if (r.ok) appliedCount++;
      }
      if (Array.isArray(ch.arrangeArtists) && ch.arrangeArtists.length) {
        appendLog(`修改编曲...`, 62);
        const r = await fillWikiArtistSelect("f-arrangeArtists", "编曲", ch.arrangeArtists, appendLog);
        if (r.ok) appliedCount++;
      }
      if (aborted) return;

      // 3. Audio Replacement (#audio)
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

            // Select error reason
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

              // Check upload button enabled (if NetEase disabled audio editing, button stays disabled)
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
                  appendLog(`开始上传音频：${audioFile.name} (${Eng.formatBytes(audioFile.size)})`, 76);

                  // Wait for upload completion: button becomes "重新上传" (from "提交正确音频" -> "xx%" -> "重新上传")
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
                      appendLog(`正在上传音频：${btnTxt}`, 76 + Math.round((pctNum / 100) * 16));
                    }
                    const freshErr = getVisibleAntErrors().find((e) => !errsBefore.has(e));
                    if (freshErr && /失败|小于500M|不支持/.test(freshErr)) {
                      uploadErrMsg = freshErr;
                      break;
                    }
                    await sleep(350);
                  }
                  // Clean up temp_blobs entry immediately
                  batchDbDelete("temp_blobs", `${initialJob.jobId}::${taskIdx}`);

                  if (uploadedOk) {
                    appliedCount++;
                    appendLog("✅ 新音频上传完成！", 92);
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

      // 4. Revision Log (source + notes) & Agreement checkbox
      if (initialJob.source) {
        await fillWikiTextField("", "资料来源", initialJob.source);
      }
      if (initialJob.notes) {
        await fillWikiTextField("", "补充备注", initialJob.notes);
      }
      await checkAgreementCheckbox();
      shield.setActive(false);

      if (appliedCount === 0 && warnings.length) {
        const msg = warnings.join("；");
        updateHud("⚠️ 本首无可填项 / 遇到锁定", msg, "err");
        appendLog(`跳过或需人工查看：${msg}`, 100);
        playDoneBeep();
        reportTaskResult("error", msg, false);
        return;
      }

      if (warnings.length) {
        appendLog(`提示：${warnings.join("；")}`, 96);
      }

      const submitBtn = findSubmitReviewButton();
      if (submitBtn) submitBtn.scrollIntoView({ block: "center" });

      // 5. Full-Auto vs Semi-Auto completion
      if (initialJob.autoSubmit && warnings.length === 0 && submitBtn && !submitBtn.disabled) {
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
          updateHud(`✅ 已提交成功 (${taskIdx + 1}/${total})`, "即将自动关闭此页并继续下一首...", "ok");
          appendLog("已检测到「提交成功」弹窗，正在切向下一首...", 100);
          reportTaskResult("submitted", "已自动提交审核", true);
          return;
        }
        const errTxt = (submitResult && submitResult.err) || "点击提交后未检测到成功弹窗，请手动核对";
        updateHud("⚠️ 自动提交遇到提示，已暂停", errTxt, "err");
        appendLog(`自动提交暂停：${errTxt}`, 98);
        playDoneBeep();
        reportTaskResult("error", errTxt, false);
        return;
      }

      // Semi-Auto mode (or full-auto downgraded due to warning)
      playDoneBeep();
      updateHud(
        `✅ 已填表完成 (${taskIdx + 1}/${total})`,
        warnings.length
          ? `存在提示：${warnings.join("；")}。核对后点击页面「提交审核」，成功后会自动继续下一首。`
          : "请核对信息无误后点击下方「提交审核」，提交成功后将自动打开下一首！",
        warnings.length ? "warn" : "ok"
      );
      ipc.postMessage({
        type: "worker_awaiting_confirm",
        jobId: initialJob.jobId,
        taskIdx,
        songId: task.songId,
      });

      // Add manual "Proceed to Next" button on HUD
      hudActions.innerHTML = `
        <button type="button" class="btn green" id="btnManualDoneNext">✅ 已处理，继续下一首</button>
        <button type="button" class="btn" id="btnNextSkip2">⏭ 跳过本首</button>
        <button type="button" class="btn" id="btnStopJob2">⏹ 停止队列</button>
      `;
      let finishedManual = false;
      shadow.getElementById("btnManualDoneNext").addEventListener("click", () => {
        if (finishedManual) return;
        finishedManual = true;
        reportTaskResult("submitted", "用户确认继续下一首", false);
        updateHud("✅ 已切换下一首", "可关闭此页或等待下一首打开。", "ok");
      });
      shadow.getElementById("btnNextSkip2").addEventListener("click", () => {
        if (finishedManual) return;
        finishedManual = true;
        reportTaskResult("skipped", "用户手动跳过", false);
        updateHud("⏭ 已跳过本首", "正在通知主控页打开下一首...", "warn");
      });
      shadow.getElementById("btnStopJob2").addEventListener("click", () => {
        finishedManual = true;
        const cur = loadActiveJob();
        if (cur && cur.jobId === initialJob.jobId) {
          cur.status = "stopped";
          saveActiveJob(cur);
        }
        ipc.postMessage({ type: "job_stop", jobId: initialJob.jobId });
        updateHud("⏹ 队列已停止", "不会再继续打开后续单曲页。", "warn");
      });

      // Watch passively for user clicking "提交审核" -> "提交成功" modal
      const watchTimer = setInterval(() => {
        if (finishedManual || aborted) {
          clearInterval(watchTimer);
          return;
        }
        if (isSubmitSuccessModalVisible()) {
          finishedManual = true;
          clearInterval(watchTimer);
          updateHud(`🎉 提交成功 (${taskIdx + 1}/${total})`, "已自动通知主控页继续打开下一首！", "ok");
          reportTaskResult("submitted", "用户已提交审核", false);
        }
      }, 450);
    } catch (err) {
      shield.setActive(false);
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
  // =========================================================================
  installNcmAntiStallHooks();
  const albumId = getUrlParam("albumId");
  if (!albumId) return;

  const metaClient = Eng.createSourceMetadataClient({ requestFn: gmRequest });

  const WORKBENCH_CSS = `
    :host { all: initial; }
    * { box-sizing: border-box; }
    .sw-fab {
      position: fixed; top: 76px; right: 22px; z-index: 2147483630;
      display: inline-flex; align-items: center; gap: 7px;
      background: linear-gradient(135deg, #e60026, #c21833); color: #fff;
      border: none; border-radius: 999px; padding: 9px 16px;
      font-size: 13px; font-weight: 600; cursor: pointer;
      box-shadow: 0 8px 22px rgba(230, 0, 38, 0.34);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
      transition: transform 0.15s, box-shadow 0.15s;
    }
    .sw-fab:hover { transform: translateY(-1px); box-shadow: 0 10px 26px rgba(230, 0, 38, 0.42); }
    .sw-fab-badge {
      background: #fef08a; color: #854d0e; font-size: 11px; font-weight: 700;
      padding: 1px 7px; border-radius: 999px;
    }
    .sw-overlay {
      position: fixed; inset: 0; z-index: 2147483635;
      background: rgba(15, 23, 42, 0.56); backdrop-filter: blur(2px);
      display: flex; align-items: center; justify-content: center; padding: 18px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
      color: #0f172a;
    }
    .sw-overlay.hidden, .hidden { display: none !important; }
    .sw-panel {
      width: min(1180px, 96vw); height: min(90vh, 920px);
      background: #f8fafc; border-radius: 16px; overflow: hidden;
      display: flex; flex-direction: column;
      box-shadow: 0 24px 64px rgba(15, 23, 42, 0.35);
      border: 1px solid #cbd5e1;
    }
    .sw-header {
      background: #ffffff; border-bottom: 1px solid #e2e8f0; padding: 13px 18px;
      display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-shrink: 0;
    }
    .sw-title-row { display: flex; align-items: center; gap: 10px; min-width: 0; }
    .sw-dot { width: 10px; height: 10px; border-radius: 50%; background: #e60026; flex-shrink: 0; }
    .sw-title { font-size: 15.5px; font-weight: 700; color: #0f172a; white-space: nowrap; }
    .sw-ver {
      font-size: 11.5px; padding: 2px 8px; border-radius: 999px;
      background: #f1f5f9; color: #475569; border: 1px solid #e2e8f0; cursor: pointer;
    }
    .sw-ver.has-update { background: #fef3c7; color: #b45309; border-color: #fcd34d; font-weight: 600; }
    .sw-album-chip {
      font-size: 12px; color: #475569; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
      max-width: 360px;
    }
    .sw-head-btns { display: flex; align-items: center; gap: 8px; flex-shrink: 0; }
    .sw-body {
      flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 16px 18px 24px; display: flex; flex-direction: column; gap: 14px;
    }
    .sw-body > * { flex-shrink: 0; }
    .card {
      background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 14px 16px; flex-shrink: 0;
    }
    .card-head {
      display: flex; align-items: center; justify-content: space-between; gap: 10px;
      margin-bottom: 12px; flex-wrap: wrap;
    }
    .card-title { font-size: 14px; font-weight: 700; color: #0f172a; display: flex; align-items: center; gap: 8px; }
    .pill {
      display: inline-flex; align-items: center; gap: 4px; font-size: 11.5px; font-weight: 600;
      padding: 2px 8px; border-radius: 999px; background: #f1f5f9; color: #475569; border: 1px solid #e2e8f0;
    }
    .pill.red { background: #fef2f2; color: #dc2626; border-color: #fecaca; }
    .pill.amber { background: #fffbeb; color: #b45309; border-color: #fde68a; }
    .pill.green { background: #f0fdf4; color: #15803d; border-color: #bbf7d0; }
    .pill.blue { background: #eff6ff; color: #1d4ed8; border-color: #bfdbfe; }
    .pill.purple { background: #faf5ff; color: #7e22ce; border-color: #e9d5ff; }
    .btn {
      display: inline-flex; align-items: center; justify-content: center; gap: 5px;
      border: 1px solid #cbd5e1; background: #fff; color: #1e293b; border-radius: 8px;
      padding: 6px 12px; font-size: 12.5px; font-weight: 600; cursor: pointer; white-space: nowrap;
      transition: background 0.12s, border-color 0.12s;
    }
    .btn:hover:not(:disabled) { background: #f1f5f9; border-color: #94a3b8; }
    .btn:disabled { opacity: 0.48; cursor: not-allowed; }
    .btn.sm { padding: 4px 9px; font-size: 12px; }
    .btn.xs { padding: 2px 7px; font-size: 11.5px; border-radius: 6px; }
    .btn.primary { background: #e60026; border-color: #e60026; color: #fff; }
    .btn.primary:hover:not(:disabled) { background: #c50021; }
    .btn.dark { background: #0f172a; border-color: #0f172a; color: #fff; }
    .btn.dark:hover:not(:disabled) { background: #1e293b; }
    .btn.green { background: #16a34a; border-color: #16a34a; color: #fff; }
    .btn.green:hover:not(:disabled) { background: #15803d; }
    .btn.soft-red { background: #fef2f2; border-color: #fecaca; color: #dc2626; }
    .inp, .sel, .ta {
      width: 100%; border: 1px solid #cbd5e1; border-radius: 8px; padding: 7px 10px;
      font-size: 12.5px; color: #0f172a; background: #fff; outline: none; font-family: inherit;
    }
    .inp:focus, .sel:focus, .ta:focus { border-color: #e60026; box-shadow: 0 0 0 2px rgba(230, 0, 38, 0.12); }
    .inp:disabled, .sel:disabled, .ta:disabled { background: #f1f5f9; color: #64748b; cursor: not-allowed; }
    .ta { min-height: 62px; resize: vertical; line-height: 1.45; }
    .row { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
    .grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
    .grid-3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
    .field-lbl {
      display: flex; align-items: center; justify-content: space-between; gap: 6px;
      font-size: 12px; font-weight: 600; color: #334155; margin-bottom: 4px;
    }
    .diff-tag { font-size: 11px; color: #1d4ed8; background: #eff6ff; padding: 1px 6px; border-radius: 5px; font-weight: 600; }
    .lock-tag { font-size: 11px; color: #94a3b8; background: #f1f5f9; padding: 1px 6px; border-radius: 5px; }
    .orig-hint { font-size: 11px; color: #64748b; margin-top: 3px; word-break: break-word; }
    .status-strip { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
    .cand-list { display: flex; flex-direction: column; gap: 8px; margin-top: 10px; }
    .cand-card {
      border: 1px solid #e2e8f0; border-radius: 10px; padding: 10px 12px;
      display: flex; gap: 12px; align-items: flex-start; background: #fcfcfd;
    }
    .cand-card:hover { border-color: #cbd5e1; background: #fff; }
    .cand-thumb {
      width: 58px; height: 58px; border-radius: 8px; object-fit: cover; background: #e2e8f0;
      flex-shrink: 0; border: 1px solid #e2e8f0;
    }
    .cand-info { flex: 1; min-width: 0; }
    .cand-title { font-size: 13px; font-weight: 700; color: #0f172a; display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    .cand-meta { font-size: 11.5px; color: #475569; margin-top: 3px; }
    .cand-acts { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 7px; }
    .cover-pool { display: flex; gap: 10px; flex-wrap: wrap; align-items: flex-start; margin-top: 8px; }
    .cover-item {
      width: 104px; border: 2px solid #e2e8f0; border-radius: 9px; padding: 5px;
      background: #fff; cursor: pointer; text-align: center; position: relative;
      transition: border-color 0.14s, transform 0.14s;
    }
    .cover-item:hover { border-color: #94a3b8; }
    .cover-item.selected { border-color: #e60026; box-shadow: 0 0 0 2px rgba(230, 0, 38, 0.16); }
    .cover-item.best-res { border-color: #eab308; background: #fefce8; }
    .cover-item.best-res.selected { border-color: #e60026; }
    .cover-item img { width: 90px; height: 90px; object-fit: cover; border-radius: 6px; display: block; margin: 0 auto 4px; background: #f1f5f9; }
    .cover-cap { font-size: 10.5px; color: #334155; line-height: 1.3; word-break: break-word; }
    .best-badge {
      position: absolute; top: -7px; left: 50%; transform: translateX(-50%);
      background: #eab308; color: #fff; font-size: 10px; font-weight: 700;
      padding: 1px 6px; border-radius: 999px; white-space: nowrap;
    }
    .mode-grid { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 6px; margin-top: 8px; }
    .mode-btn {
      border: 1px solid #cbd5e1; background: #fff; border-radius: 7px; padding: 5px 6px;
      font-size: 11.5px; font-weight: 600; cursor: pointer; text-align: center;
    }
    .mode-btn.active { background: #e60026; border-color: #e60026; color: #fff; }
    .mode-btn:disabled { opacity: 0.42; cursor: not-allowed; }
    .song-table-wrap { overflow-x: auto; border: 1px solid #e2e8f0; border-radius: 10px; margin-top: 10px; }
    table.song-tbl { width: 100%; border-collapse: collapse; font-size: 12px; background: #fff; }
    table.song-tbl th {
      background: #f8fafc; color: #475569; font-weight: 700; text-align: left;
      padding: 8px 8px; border-bottom: 1px solid #e2e8f0; white-space: nowrap;
    }
    table.song-tbl td {
      padding: 7px 8px; border-bottom: 1px solid #f1f5f9; vertical-align: top;
    }
    table.song-tbl tr.row-checked td { background: #fffbfb; }
    table.song-tbl tr.row-sub td { background: #f8fafc; padding: 10px 14px; }
    .artist-chips { display: flex; flex-wrap: wrap; gap: 5px; align-items: center; }
    .artist-chip {
      display: inline-flex; align-items: center; gap: 4px; font-size: 11.5px;
      padding: 2px 7px; border-radius: 6px; background: #eff6ff; color: #1e40af; border: 1px solid #bfdbfe;
    }
    .artist-chip.unlinked { background: #fff7ed; color: #c2410c; border-color: #fed7aa; }
    .artist-chip button {
      border: none; background: transparent; color: inherit; cursor: pointer; font-weight: 700; padding: 0 2px;
    }
    .batch-console {
      background: #0f172a; color: #e2e8f0; border-radius: 10px; padding: 12px 14px; margin-top: 10px;
    }
    .batch-log {
      max-height: 150px; overflow-y: auto; font-family: ui-monospace, Consolas, monospace;
      font-size: 11.5px; line-height: 1.5; white-space: pre-wrap; margin-top: 8px; color: #cbd5e1;
    }
    .sub-modal-bg {
      position: fixed; inset: 0; z-index: 2147483645; background: rgba(15, 23, 42, 0.55);
      display: flex; align-items: center; justify-content: center; padding: 16px;
    }
    .sub-modal {
      width: min(560px, 94vw); max-height: 84vh; background: #fff; border-radius: 14px;
      overflow: hidden; display: flex; flex-direction: column; box-shadow: 0 20px 50px rgba(0,0,0,0.32);
    }
    .sub-modal-head {
      padding: 12px 16px; border-bottom: 1px solid #e2e8f0; display: flex; justify-content: space-between; align-items: center;
      font-size: 14px; font-weight: 700; flex-shrink: 0;
    }
    .sub-modal-body { padding: 14px 16px; flex: 1 1 auto; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 11px; font-size: 12.5px; }
    .sub-modal-body > * { flex-shrink: 0; }
    .sub-modal-foot { padding: 10px 16px; border-top: 1px solid #e2e8f0; display: flex; justify-content: flex-end; gap: 8px; flex-shrink: 0; }
    .artist-res-row {
      display: flex; align-items: center; gap: 10px; padding: 7px 9px; border: 1px solid #e2e8f0;
      border-radius: 8px; cursor: pointer; flex-shrink: 0;
    }
    .artist-res-row:hover { border-color: #e60026; background: #fff5f5; }
    .artist-res-row img { width: 38px; height: 38px; border-radius: 50%; object-fit: cover; background: #e2e8f0; }
    .lang-grid { display: flex; flex-wrap: wrap; gap: 6px; }
    .lang-chip {
      padding: 4px 10px; border-radius: 999px; border: 1px solid #cbd5e1; background: #fff;
      font-size: 12px; cursor: pointer;
    }
    .lang-chip.active { background: #e60026; border-color: #e60026; color: #fff; font-weight: 600; }
    .exec-mode-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
    .exec-mode-card {
      border: 2px solid #e2e8f0; border-radius: 10px; padding: 10px 12px; cursor: pointer; background: #fff;
    }
    .exec-mode-card.active { border-color: #e60026; background: #fff7f7; }
    .exec-mode-title { font-size: 13px; font-weight: 700; margin-bottom: 3px; }
    .exec-mode-desc { font-size: 11.5px; color: #475569; line-height: 1.45; }
  `;

  function mountAlbumCoordinator() {
    const { uiDoc, uiWin } = getUiContext();
    const shield = createInputShield(uiDoc, uiWin);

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
      <button type="button" class="sw-fab" id="swOpenBtn" title="打开网易云自动换源与百科批量修改工作台">
        <span>🔄 自动换源 / 批量修改</span>
        <span class="sw-fab-badge hidden" id="swFabBadge"></span>
      </button>

      <div class="sw-overlay hidden" id="swOverlay">
        <div class="sw-panel">
          <div class="sw-header">
            <div class="sw-title-row">
              <span class="sw-dot"></span>
              <span class="sw-title">网易云自动换源与批量修改工作台</span>
              <button type="button" class="sw-ver" id="swVerBtn" title="点击检查更新">v${SCRIPT_VERSION}</button>
              <span class="sw-album-chip" id="swAlbumChip">正在读取当前专辑...</span>
            </div>
            <div class="sw-head-btns">
              <button type="button" class="btn sm" id="btnReloadAlbum">🔄 重新读取当前页</button>
              <button type="button" class="btn sm" id="btnOpenSettings">⚙️ 设置</button>
              <button type="button" class="btn sm" id="btnClosePanel">✕ 关闭</button>
            </div>
          </div>

          <div class="sw-body" id="swBody">
            <!-- Section 1: Multi-Platform Reference Search -->
            <div class="card">
              <div class="card-head">
                <div class="card-title">① 搜索参考资料 / 直链解析 <span class="pill" id="refCountPill">未搜索</span></div>
                <div class="row">
                  <button type="button" class="btn sm" id="btnToggleRefCard">收起</button>
                </div>
              </div>
              <div id="refCardBody">
                <div class="row" style="margin-bottom:8px;">
                  <input class="inp" id="refSearchAlbum" placeholder="专辑名" style="flex:1.4;min-width:180px;" />
                  <input class="inp" id="refSearchArtist" placeholder="艺人名" style="flex:1;min-width:140px;" />
                  <button type="button" class="btn primary" id="btnRunRefSearch">🔍 多平台搜索</button>
                </div>
                <div class="row">
                  <input class="inp" id="refDirectUrl" placeholder="或直接粘贴 Discogs / Bandcamp / Spotify / Apple Music / Deezer / YouTube Music / MusicBrainz 专辑链接" style="flex:1;min-width:240px;" />
                  <button type="button" class="btn" id="btnParseRefUrl">🔗 解析直链</button>
                </div>
                <div class="status-strip" id="refStatusStrip"></div>
                <div class="cand-list" id="refCandList"></div>
              </div>
            </div>

            <!-- Section 2: Local Audio Folder Import & Quality Diagnosis -->
            <div class="card">
              <div class="card-head">
                <div class="card-title">② 本地无损音频导入与曲库诊断</div>
                <div class="row">
                  <button type="button" class="btn primary sm" id="btnPickAudioDir">📁 选择本地音频文件夹</button>
                  <button type="button" class="btn sm" id="btnPickAudioFiles">🎵 单独选音频文件</button>
                  <button type="button" class="btn sm hidden" id="btnClearLocalAudio">清空本地音频</button>
                </div>
              </div>
              <input type="file" id="fallbackDirInput" webkitdirectory multiple class="hidden" />
              <input type="file" id="fallbackFilesInput" accept=".flac,.wav,.ape,.mp3,.m4a,.jpg,.jpeg,.png" multiple class="hidden" />
              <div class="row" id="diagSummaryBar" style="gap:8px;">
                <span class="pill">正在读取网易云曲目音质...</span>
              </div>
              <div id="localImportHint" class="orig-hint"></div>
            </div>

            <!-- Section 3: Album-Level Edit Card (Current /wiki/album page) -->
            <div class="card">
              <div class="card-head">
                <div class="card-title">③ 专辑信息修改（当前专辑页，仅改动项会填表） <span class="pill blue" id="albumDiffPill">未改动</span></div>
                <div class="row">
                  <button type="button" class="btn xs" id="btnNormAlbumDiscogs">Discogs规范</button>
                  <button type="button" class="btn xs" id="btnNormAlbumRym">RYM规范</button>
                  <button type="button" class="btn xs" id="btnNormAlbumPunct">标点修正</button>
                  <button type="button" class="btn xs" id="btnResetAlbumDraft">还原当前页原值</button>
                  <button type="button" class="btn sm" id="btnToggleAlbumCard">展开/收起</button>
                </div>
              </div>
              <div id="albumEditBody">
                <div style="margin-bottom:12px;">
                  <div class="field-lbl">
                    <span>专辑封面 <span id="lockCoverTag"></span></span>
                    <label style="font-weight:600;cursor:pointer;display:inline-flex;align-items:center;gap:5px;">
                      <input type="checkbox" id="chkReplaceCover" /> 启用封面替换
                    </label>
                  </div>
                  <div class="cover-pool" id="coverPool"></div>
                  <div id="coverProcessorWrap" class="hidden" style="margin-top:8px;padding:10px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:9px;">
                    <div class="row" style="align-items:center;">
                      <img id="coverPreviewImg" style="width:74px;height:74px;border-radius:8px;object-fit:cover;border:1px solid #cbd5e1;" />
                      <div style="flex:1;min-width:220px;">
                        <div style="font-size:12px;font-weight:700;" id="coverPreviewMeta">已选择封面</div>
                        <div class="mode-grid" id="coverModeGrid">
                          <button type="button" class="mode-btn active" data-mode="auto">自动</button>
                          <button type="button" class="mode-btn" data-mode="white">⬜ 居中白边</button>
                          <button type="button" class="mode-btn" data-mode="blur">🌫️ 模糊背景</button>
                          <button type="button" class="mode-btn" data-mode="stretch">↔️ 强行拉伸</button>
                          <button type="button" class="mode-btn" data-mode="crop">✂️ 强行裁剪</button>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                <div class="grid-2">
                  <div>
                    <div class="field-lbl"><span>专辑名</span><span id="diffAlbumName"></span></div>
                    <input class="inp" id="edAlbumName" />
                    <div class="orig-hint" id="origAlbumName"></div>
                  </div>
                  <div>
                    <div class="field-lbl"><span>副标题（多个用 ; 分隔）</span><span id="diffAlbumSub"></span></div>
                    <input class="inp" id="edAlbumSub" placeholder="留空表示不修改" />
                  </div>
                  <div>
                    <div class="field-lbl"><span>类型</span><span id="diffAlbumType"></span></div>
                    <select class="sel" id="edAlbumType">
                      ${Eng.ALBUM_TYPE_OPTIONS.map((t) => `<option value="${t}">${t}</option>`).join("")}
                    </select>
                  </div>
                  <div>
                    <div class="field-lbl"><span>翻译名</span><span id="diffAlbumTrans"></span></div>
                    <input class="inp" id="edAlbumTrans" placeholder="留空表示不修改" />
                  </div>
                  <div>
                    <div class="field-lbl"><span>发行公司</span><span id="diffAlbumCompany"></span></div>
                    <input class="inp" id="edAlbumCompany" />
                  </div>
                  <div>
                    <div class="field-lbl"><span>发行时间 (YYYY-MM-DD)</span><span id="diffAlbumDate"></span></div>
                    <input class="inp" id="edAlbumDate" placeholder="例如 2024-08-28" />
                  </div>
                </div>

                <div style="margin-top:10px;">
                  <div class="field-lbl"><span>专辑艺人</span><span id="diffAlbumArtists"></span></div>
                  <div class="row">
                    <div class="artist-chips" id="edAlbumArtistsList"></div>
                    <button type="button" class="btn xs" id="btnAddAlbumArtist">＋ 搜索/添加艺人</button>
                  </div>
                </div>

                <div style="margin-top:10px;">
                  <div class="field-lbl"><span>曲风（最多 3 个）</span><span id="diffAlbumGenres"></span></div>
                  <div class="lang-grid" id="edAlbumGenresGrid"></div>
                </div>

                <div style="margin-top:10px;">
                  <div class="field-lbl"><span>专辑介绍</span><span id="diffAlbumDesc"></span></div>
                  <textarea class="ta" id="edAlbumDesc" placeholder="留空表示不修改"></textarea>
                </div>
              </div>
            </div>

            <!-- Section 4: Per-Song Batch Source Replacement & Edit Table -->
            <div class="card">
              <div class="card-head">
                <div class="card-title">④ 单曲批量换源与信息修改 <span class="pill red" id="songQueueCountPill">已勾选 0 首</span></div>
                <div class="row">
                  <button type="button" class="btn xs" id="btnSelNeedUpgrade">仅勾无音源/非无损</button>
                  <button type="button" class="btn xs" id="btnSelMatchedAudio">全勾已匹配音频</button>
                  <button type="button" class="btn xs" id="btnSelAllSongs">全选</button>
                  <button type="button" class="btn xs" id="btnSelNoneSongs">取消全选</button>
                </div>
              </div>

              <div class="row" style="padding:9px 11px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:9px;gap:8px;">
                <span style="font-size:12px;font-weight:700;color:#334155;">批量预设：</span>
                <label class="row" style="gap:4px;font-size:12px;">
                  <span>换源原因</span>
                  <select class="sel" id="globalAudioErrSel" style="width:auto;padding:4px 8px;">
                    ${Eng.AUDIO_ERROR_OPTIONS.map((o) => `<option value="${o.value}">${o.label}</option>`).join("")}
                  </select>
                </label>
                <button type="button" class="btn xs" id="btnBatchLang">批量设语种</button>
                <button type="button" class="btn xs" id="btnBatchSyncDate">批量同步专辑发行时间</button>
                <select class="sel" id="batchOrigCoverSel" style="width:auto;padding:4px 8px;font-size:12px;">
                  <option value="">批量设原/翻唱...</option>
                  <option value="1">全部设为：原唱</option>
                  <option value="2">全部设为：翻唱</option>
                  <option value="3">全部设为：其他</option>
                  <option value="0">清除原/翻唱改动</option>
                </select>
                <button type="button" class="btn xs" id="btnBatchNormDiscogs">曲名 Discogs规范</button>
                <button type="button" class="btn xs" id="btnBatchNormRym">曲名 RYM规范</button>
                <button type="button" class="btn xs" id="btnBatchNormPunct">曲名标点修正</button>
              </div>

              <div class="song-table-wrap">
                <table class="song-tbl">
                  <thead>
                    <tr>
                      <th style="width:30px;">选</th>
                      <th style="width:52px;">曲序</th>
                      <th style="min-width:190px;">单曲名（可直接修改）</th>
                      <th style="min-width:140px;">当前曲库状态</th>
                      <th style="min-width:250px;">更换本地音频（换源）</th>
                      <th style="width:140px;">改动与操作</th>
                    </tr>
                  </thead>
                  <tbody id="songTableBody">
                    <tr><td colspan="6" style="text-align:center;color:#64748b;padding:24px;">正在加载专辑曲目列表...</td></tr>
                  </tbody>
                </table>
              </div>
            </div>

            <!-- Section 5: Revision Log & Execution Console -->
            <div class="card">
              <div class="card-head">
                <div class="card-title">⑤ 修订日志与自动执行控制台</div>
              </div>
              <div class="grid-2">
                <div>
                  <div class="field-lbl"><span>资料来源（修改歌名/专辑名等资料时网易云要求必填）</span></div>
                  <textarea class="ta" id="edSourceLinks" placeholder="例如 Discogs / Bandcamp / Spotify / Apple Music 链接"></textarea>
                </div>
                <div>
                  <div class="field-lbl">
                    <span>补充备注（供审核员查看）</span>
                    <span class="row" style="gap:4px;">
                      <button type="button" class="btn xs" data-note-tpl="替换无损 FLAC 音源">无损模板</button>
                      <button type="button" class="btn xs" data-note-tpl="修正错误音源为官方对应版本">错源模板</button>
                      <button type="button" class="btn xs" data-note-tpl="根据官方发行资料修正专辑与曲目信息">资料模板</button>
                    </span>
                  </div>
                  <textarea class="ta" id="edRevisionNotes" placeholder="例如：替换无损 FLAC 音源，音质升级"></textarea>
                </div>
              </div>

              <div style="margin-top:12px;">
                <div class="field-lbl"><span>单曲批量执行模式</span></div>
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
                <label style="font-size:12.5px;display:inline-flex;align-items:center;gap:6px;cursor:pointer;">
                  <input type="checkbox" id="chkOpenForeground" checked /> 打开单曲页时切到前台显示
                </label>
                <div class="row">
                  <button type="button" class="btn dark" id="btnFillAlbumNow">📝 填入当前专辑页修改</button>
                  <button type="button" class="btn primary" id="btnStartBatchSongs">🚀 启动单曲批量换源/修改 (0 首)</button>
                  <button type="button" class="btn green hidden" id="btnResumeJob">▶ 继续未完成队列</button>
                </div>
              </div>

              <div class="batch-console hidden" id="batchConsole">
                <div class="row" style="justify-content:space-between;">
                  <div style="font-size:13px;font-weight:700;" id="batchConsoleTitle">批量任务监控台</div>
                  <div class="row">
                    <button type="button" class="btn xs" id="btnBatchPause">⏸ 暂停</button>
                    <button type="button" class="btn xs" id="btnBatchRetryCur">🔁 重试当前首</button>
                    <button type="button" class="btn xs" id="btnBatchSkipCur">⏭ 跳过当前首</button>
                    <button type="button" class="btn xs soft-red" id="btnBatchStop">⏹ 停止队列</button>
                  </div>
                </div>
                <div class="batch-log" id="batchConsoleLog"></div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- Settings Modal -->
      <div class="sub-modal-bg hidden" id="settingsModal">
        <div class="sub-modal">
          <div class="sub-modal-head">
            <span>⚙️ 自动换源助手设置</span>
            <button type="button" class="btn xs" id="closeSettingsModal">✕</button>
          </div>
          <div class="sub-modal-body">
            <div style="padding:9px 11px;background:#eff6ff;border:1px solid #bfdbfe;border-radius:8px;font-size:12px;color:#1e3a8a;">
              💡 已使用过「专辑上传助手」？可直接导入其导出的备份 JSON，一键同步 Discogs Token、Spotify 凭证与艺人记忆库。
              <div style="margin-top:6px;">
                <button type="button" class="btn sm primary" id="btnImportHelperBackup">📥 导入上传助手备份 (.json)</button>
                <input type="file" id="importBackupInput" accept=".json,application/json" class="hidden" />
              </div>
              <div id="importBackupMsg" style="margin-top:5px;font-weight:600;"></div>
            </div>
            <div>
              <div class="field-lbl"><span>Discogs Personal Access Token</span></div>
              <input class="inp" id="setDiscogsToken" placeholder="选填，用于 Discogs 检索与直链解析" />
            </div>
            <div class="grid-2">
              <div>
                <div class="field-lbl"><span>Spotify Client ID</span></div>
                <input class="inp" id="setSpotifyCid" placeholder="选填" />
              </div>
              <div>
                <div class="field-lbl"><span>Spotify Client Secret</span></div>
                <input class="inp" id="setSpotifyCsec" type="password" placeholder="选填" />
              </div>
            </div>
            <div>
              <div class="field-lbl"><span>自定义保留全大写词（空格或逗号分隔）</span></div>
              <input class="inp" id="setCustomUpper" placeholder="例如：IDM, UKG, B2B" />
            </div>
            <div>
              <div class="field-lbl"><span>默认音频导入文件夹（与专辑上传助手共用）</span></div>
              <div class="row">
                <span class="pill" id="setDefaultDirStatus">未设置</span>
                <button type="button" class="btn xs" id="btnSetDefaultDir">📁 选择默认文件夹</button>
                <button type="button" class="btn xs" id="btnClearDefaultDir">清除</button>
              </div>
            </div>
          </div>
          <div class="sub-modal-foot">
            <button type="button" class="btn" id="btnCancelSettings">取消</button>
            <button type="button" class="btn primary" id="btnSaveSettings">保存设置</button>
          </div>
        </div>
      </div>

      <!-- NCM Artist Search Modal -->
      <div class="sub-modal-bg hidden" id="artistModal">
        <div class="sub-modal">
          <div class="sub-modal-head">
            <span id="artistModalTitle">搜索并关联网易云艺人</span>
            <button type="button" class="btn xs" id="closeArtistModal">✕</button>
          </div>
          <div class="sub-modal-body">
            <div class="row">
              <input class="inp" id="artistSearchInp" placeholder="输入艺人名或纯数字网易云艺人 ID" style="flex:1;" />
              <button type="button" class="btn primary sm" id="btnRunArtistSearch">搜索</button>
            </div>
            <div id="artistSearchResults" style="display:flex;flex-direction:column;gap:6px;max-height:360px;overflow-y:auto;"></div>
            <div class="row" style="justify-content:space-between;padding-top:6px;border-top:1px solid #f1f5f9;">
              <span style="font-size:11.5px;color:#64748b;">搜不到？也可直接以未关联纯文本名添加</span>
              <button type="button" class="btn xs" id="btnAddUnlinkedArtist">＋ 添加未关联艺人名</button>
            </div>
          </div>
        </div>
      </div>

      <!-- Language Picker Modal -->
      <div class="sub-modal-bg hidden" id="langModal">
        <div class="sub-modal">
          <div class="sub-modal-head">
            <span id="langModalTitle">选择语种</span>
            <button type="button" class="btn xs" id="closeLangModal">✕</button>
          </div>
          <div class="sub-modal-body">
            <div class="lang-grid" id="langModalGrid"></div>
          </div>
          <div class="sub-modal-foot">
            <button type="button" class="btn" id="btnClearLangModal">清空（不修改）</button>
            <button type="button" class="btn primary" id="btnConfirmLangModal">确认</button>
          </div>
        </div>
      </div>
    `;
    shadow.appendChild(root);

    const $ = (id) => shadow.getElementById(id);

    const state = {
      settings: loadSettings(),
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
      songs: [], // normalized NCM songs
      songDrafts: new Map(), // songId -> { checked, replaceAudio, localFileId, audioErrorType, name, subTitle, transName, publishTime, languages, originalCover, artists, lyricArtists, composeArtists, arrangeArtists, expanded, batchStatus, batchMsg }
      localFiles: [], // parsed local audio files
      localFileMap: new Map(), // fileId -> localFileObj
      coverPool: [], // { id, label, url, blob, file, width, height, isOrig }
      selectedCoverId: "",
      coverMode: "auto",
      candidates: [],
      artistPickerTarget: null, // { scope: 'album' | 'song', songId, field }
      langPickerTarget: null, // { scope: 'batch' | 'song', songId }
      langPickerDraft: [],
      autoSubmit: false,
      activeWorkerTab: null,
      batchOpeningTimer: null,
    };
    state.autoSubmit = !!state.settings.defaultAutoSubmit;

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

    function applyUpdateUi(info) {
      const btn = $("swVerBtn");
      if (!btn || !info) return;
      if (info.hasUpdate) {
        btn.textContent = `v${SCRIPT_VERSION} → v${info.remoteVersion} · 有新版`;
        btn.classList.add("has-update");
        if (!$("swFabBadge").textContent) updateFabBadge("有新版");
      } else {
        btn.textContent = `v${SCRIPT_VERSION} · 已最新`;
        btn.classList.remove("has-update");
      }
    }

    // Background update check (2s after load)
    setTimeout(() => {
      checkScriptUpdate(false).then((info) => {
        if (info && info.hasUpdate) applyUpdateUi(info);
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
      // Wait briefly for /wiki/album React form to populate its fields
      await waitForCondition(() => {
        const box = getFieldContainerByIdOrLabel("f-albumName", "专辑名");
        const inp = box && box.querySelector("input");
        return inp && String(inp.value || "").trim().length > 0;
      }, 6000, 180);

      let apiAlbum = null;
      try {
        const resp = await fetch(`/api/v1/album/${encodeURIComponent(albumId)}`, { credentials: "same-origin" });
        const data = await resp.json();
        if (data && data.code === 200) {
          apiAlbum = Eng.normalizeNcmAlbumResponse(data);
        }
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
        genres: domSnap.genres || [],
        description: domSnap.description || (apiAlbum && apiAlbum.description) || "",
        picUrl: (apiAlbum && apiAlbum.picUrl) || "",
        artists: (apiAlbum && apiAlbum.artists) || [],
        songs: (apiAlbum && apiAlbum.songs) || [],
      };

      state.origAlbum = merged;
      state.songs = merged.songs;

      // Reset album draft from current album values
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

      // Initialize per-song drafts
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

      // Initialize cover pool with current NetEase album cover
      state.coverPool = [];
      if (merged.picUrl) {
        addCoverToPool({
          id: "orig_ncm",
          label: "网易云当前封面",
          url: merged.picUrl,
          isOrig: true,
        });
      }

      $("swAlbumChip").textContent = `${merged.name || "未知专辑"} · ${merged.artists.map((a) => a.name).join(" / ") || "未知艺人"} (${state.songs.length} 首)`;
      $("refSearchAlbum").value = merged.name;
      $("refSearchArtist").value = merged.artists[0] ? merged.artists[0].name : "";

      renderAll();
      checkExistingUnfinishedJob();
    }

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
      // Probe natural dimensions asynchronously (no-referrer avoids hotlink 403)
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
      state.selectedCoverId = cov.id;
      state.coverMode = mode;

      if (cov.isOrig) {
        state.albumDraft.replaceCover = false;
        state.albumDraft.coverFile = null;
        $("chkReplaceCover").checked = false;
        $("coverProcessorWrap").classList.add("hidden");
        renderCoverPool();
        updateAlbumDiffBadges();
        return;
      }

      try {
        let blob = cov.blob;
        if (!blob && cov.url) {
          const r = await gmRequest(cov.url, { responseType: "blob", anonymous: true, timeout: 15000 });
          if (r.status === 200 && r.response) {
            blob = r.response;
            cov.blob = blob;
          }
        }
        if (!blob) throw new Error("封面图片下载失败");
        const img = await loadImageFromBlob(blob);
        cov.width = img.naturalWidth;
        cov.height = img.naturalHeight;
        const minSide = Math.min(cov.width, cov.height);
        const cropBtn = shadow.querySelector('#coverModeGrid button[data-mode="crop"]');
        if (cropBtn) {
          cropBtn.disabled = minSide < 300;
          cropBtn.title = minSide < 300 ? "图片最短边低于 300px，不可使用强行裁剪" : "居中裁剪为正方形";
        }
        const safeMode = mode === "crop" && minSide < 300 ? "auto" : mode;
        state.coverMode = safeMode;

        const processed = await processCover1to1(blob, safeMode);
        state.albumDraft.coverFile = processed.file;
        state.albumDraft.replaceCover = true;
        $("chkReplaceCover").checked = true;
        $("coverProcessorWrap").classList.remove("hidden");
        $("coverPreviewImg").src = processed.previewUrl;
        $("coverPreviewMeta").textContent = `${cov.label} · 原图 ${processed.origWidth}×${processed.origHeight} → 输出 ${processed.width}×${processed.height}`;
        shadow.querySelectorAll("#coverModeGrid .mode-btn").forEach((b) => {
          b.classList.toggle("active", b.dataset.mode === safeMode);
        });
      } catch (e) {
        $("coverPreviewMeta").textContent = `封面处理失败：${e.message}`;
      }
      renderCoverPool();
      updateAlbumDiffBadges();
    }

    function renderCoverPool() {
      const box = $("coverPool");
      if (!box) return;
      if (!state.coverPool.length) {
        box.innerHTML = `<span style="font-size:12px;color:#64748b;">暂无封面，搜索参考资料或导入本地文件夹后自动收集</span>`;
        return;
      }
      let maxArea = 0;
      state.coverPool.forEach((c) => {
        const area = (c.width || 0) * (c.height || 0);
        if (area > maxArea) maxArea = area;
      });
      box.innerHTML = state.coverPool
        .map((c) => {
          const area = (c.width || 0) * (c.height || 0);
          const isBest = maxArea > 0 && area === maxArea && state.coverPool.length > 1;
          const isSel = c.id === state.selectedCoverId;
          const dimTxt = c.width && c.height ? `${c.width}×${c.height}` : "加载中...";
          return `<div class="cover-item${isSel ? " selected" : ""}${isBest ? " best-res" : ""}" data-cov-id="${escapeHtml(c.id)}">
            ${isBest ? `<span class="best-badge">🏆 最高清</span>` : ""}
            <img src="${escapeHtml(c.previewUrl)}" referrerpolicy="no-referrer" alt="" />
            <div class="cover-cap">${escapeHtml(c.label)}<br/><strong>${escapeHtml(dimTxt)}</strong></div>
          </div>`;
        })
        .join("");
      box.querySelectorAll(".cover-item").forEach((el) => {
        el.addEventListener("click", () => selectCoverItem(el.dataset.covId, state.coverMode));
      });
    }

    // =========================================================================
    // 6B. Render Album Draft, Diagnosis Bar, Candidates & Song Table
    // =========================================================================
    function renderAlbumForm() {
      const d = state.albumDraft;
      const o = state.origAlbum || {};
      const lk = state.lockedMap || {};

      $("edAlbumName").value = d.name;
      $("edAlbumName").disabled = !!lk.albumName;
      $("origAlbumName").textContent = o.name && d.name !== o.name ? `原值：${o.name}` : "";

      $("edAlbumSub").value = d.subTitle;
      $("edAlbumSub").disabled = !!lk.albumSubTitle;

      $("edAlbumType").value = Eng.ALBUM_TYPE_OPTIONS.includes(d.type) ? d.type : "专辑";
      $("edAlbumType").disabled = !!lk.type;

      $("edAlbumTrans").value = d.transName;
      $("edAlbumTrans").disabled = !!lk.transName;

      $("edAlbumCompany").value = d.company;
      $("edAlbumCompany").disabled = !!lk.company;

      $("edAlbumDate").value = d.publishTime;
      $("edAlbumDate").disabled = !!lk.publishTime;

      $("edAlbumDesc").value = d.description;
      $("edAlbumDesc").disabled = !!lk.production;

      $("chkReplaceCover").checked = !!d.replaceCover;
      $("chkReplaceCover").disabled = !!lk.img;
      $("lockCoverTag").innerHTML = lk.img ? `<span class="lock-tag">🔒 当前页已锁定</span>` : "";

      // Album artists
      $("edAlbumArtistsList").innerHTML = (d.artists || [])
        .map(
          (a, idx) => `<span class="artist-chip${a.unlinked ? " unlinked" : ""}">
            ${escapeHtml(a.ncm_name || a.name)}${a.ncm_id ? ` <small>(${escapeHtml(a.ncm_id)})</small>` : " <small>(未关联)</small>"}
            ${lk.artistIds ? "" : `<button type="button" data-rm-alb-art="${idx}">×</button>`}
          </span>`
        )
        .join("");
      $("btnAddAlbumArtist").disabled = !!lk.artistIds;
      $("edAlbumArtistsList").querySelectorAll("button[data-rm-alb-art]").forEach((btn) => {
        btn.addEventListener("click", () => {
          state.albumDraft.artists.splice(Number(btn.dataset.rmAlbArt), 1);
          renderAlbumForm();
        });
      });

      // Album genres
      $("edAlbumGenresGrid").innerHTML = Eng.NCM_GENRES.map((g) => {
        const active = d.genres.includes(g);
        return `<button type="button" class="lang-chip${active ? " active" : ""}" data-alb-genre="${escapeHtml(g)}" ${lk.songTags ? "disabled" : ""}>${escapeHtml(g)}</button>`;
      }).join("");
      $("edAlbumGenresGrid").querySelectorAll("button[data-alb-genre]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const g = btn.dataset.albGenre;
          const idx = state.albumDraft.genres.indexOf(g);
          if (idx >= 0) state.albumDraft.genres.splice(idx, 1);
          else if (state.albumDraft.genres.length < 3) state.albumDraft.genres.push(g);
          renderAlbumForm();
        });
      });

      updateAlbumDiffBadges();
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
        tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:#64748b;padding:20px;">未读取到该专辑的单曲列表</td></tr>`;
        updateQueueButtons();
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

        rowsHtml.push(`
          <tr class="${d.checked ? "row-checked" : ""}" data-song-id="${escapeHtml(s.songId)}">
            <td><input type="checkbox" class="song-chk" ${d.checked ? "checked" : ""} /></td>
            <td>
              <div style="font-weight:700;">${String(s.disc).padStart(2, "0")}-${String(s.trackNo).padStart(2, "0")}</div>
              <a href="https://music.163.com/#/wiki/song?songId=${escapeHtml(s.songId)}" target="_blank" style="font-size:10.5px;color:#64748b;text-decoration:none;">#${escapeHtml(s.songId)}</a>
            </td>
            <td>
              <input class="inp song-name-inp" value="${escapeHtml(d.name)}" style="padding:5px 8px;font-size:12px;" />
              <div class="orig-hint">
                ${d.name !== s.name ? `<span class="diff-tag">原：${escapeHtml(s.name)}</span> ` : ""}
                <span>${escapeHtml(s.artists.map((a) => a.name).join(" / "))} · ${Eng.fmtDuration(s.durationSec)}</span>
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
              <select class="sel song-file-sel" style="padding:4px 7px;font-size:11.5px;">${fileOptionsHtml(d.localFileId)}</select>
              ${
                boundFile
                  ? `<div class="row" style="margin-top:4px;gap:5px;align-items:center;">
                      <select class="sel song-err-sel" style="width:auto;padding:2px 6px;font-size:11px;">
                        ${Eng.AUDIO_ERROR_OPTIONS.map((o) => `<option value="${o.value}"${o.value === Number(d.audioErrorType) ? " selected" : ""}>${o.label}</option>`).join("")}
                      </select>
                      ${durBadge}
                      ${boundFile.oversized ? `<span class="pill red">超500M</span>` : ""}
                    </div>`
                  : ""
              }
            </td>
            <td>
              <div style="font-size:11px;color:${diff.hasChanges ? "#1d4ed8" : "#94a3b8"};margin-bottom:5px;">
                ${diff.hasChanges ? diff.changedLabels.join(" · ") : "未改动"}
              </div>
              <div class="row" style="gap:4px;">
                <button type="button" class="btn xs song-expand-btn">${d.expanded ? "收起详情" : "更多字段"}</button>
                ${diff.hasChanges ? `<button type="button" class="btn xs primary song-run-one-btn" title="仅对这一首打开单曲修改页填表">单首运行</button>` : ""}
              </div>
            </td>
          </tr>
        `);

        if (d.expanded) {
          rowsHtml.push(`
            <tr class="row-sub" data-song-sub="${escapeHtml(s.songId)}">
              <td colspan="6">
                <div class="grid-3">
                  <div>
                    <div class="field-lbl"><span>副标题（; 分隔）</span></div>
                    <input class="inp sub-inp-subtitle" value="${escapeHtml(d.subTitle)}" placeholder="留空不改" />
                  </div>
                  <div>
                    <div class="field-lbl"><span>翻译名</span></div>
                    <input class="inp sub-inp-trans" value="${escapeHtml(d.transName)}" placeholder="留空不改" />
                  </div>
                  <div>
                    <div class="field-lbl"><span>发行时间 (YYYY-MM-DD)</span></div>
                    <input class="inp sub-inp-date" value="${escapeHtml(d.publishTime)}" placeholder="留空不改" />
                  </div>
                  <div>
                    <div class="field-lbl"><span>语种</span></div>
                    <div class="row">
                      <span class="pill">${d.languages.length ? escapeHtml(d.languages.join(" / ")) : "不修改"}</span>
                      <button type="button" class="btn xs sub-btn-lang">选择语种</button>
                    </div>
                  </div>
                  <div>
                    <div class="field-lbl"><span>原/翻唱</span></div>
                    <select class="sel sub-sel-origcover">
                      ${Eng.ORIGINAL_COVER_OPTIONS.map((o) => `<option value="${o.value}"${o.value === Number(d.originalCover) ? " selected" : ""}>${o.label}</option>`).join("")}
                    </select>
                  </div>
                  <div>
                    <div class="field-lbl"><span>单曲艺人</span></div>
                    <div class="row">
                      <div class="artist-chips">
                        ${d.artists
                          .map(
                            (a, i) => `<span class="artist-chip${a.unlinked ? " unlinked" : ""}">${escapeHtml(a.ncm_name || a.name)}<button type="button" class="sub-rm-art" data-field="artists" data-idx="${i}">×</button></span>`
                          )
                          .join("")}
                      </div>
                      <button type="button" class="btn xs sub-add-art" data-field="artists">＋艺人</button>
                    </div>
                  </div>
                </div>
                <div class="grid-3" style="margin-top:8px;">
                  ${[
                    ["lyricArtists", "作词"],
                    ["composeArtists", "作曲"],
                    ["arrangeArtists", "编曲"],
                  ]
                    .map(
                      ([fKey, fLabel]) => `<div>
                        <div class="field-lbl"><span>${fLabel}（留空不改）</span></div>
                        <div class="row">
                          <div class="artist-chips">
                            ${(d[fKey] || [])
                              .map(
                                (a, i) => `<span class="artist-chip${a.unlinked ? " unlinked" : ""}">${escapeHtml(a.ncm_name || a.name)}<button type="button" class="sub-rm-art" data-field="${fKey}" data-idx="${i}">×</button></span>`
                              )
                              .join("")}
                          </div>
                          <button type="button" class="btn xs sub-add-art" data-field="${fKey}">＋${fLabel}</button>
                        </div>
                      </div>`
                    )
                    .join("")}
                </div>
              </td>
            </tr>
          `);
        }
      }

      tbody.innerHTML = rowsHtml.join("");

      // Bind row events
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
          if (d.name.trim() !== origS.name) d.checked = true;
          updateQueueButtons();
        });
        tr.querySelector(".song-name-inp").addEventListener("blur", () => renderSongTable());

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
        if (runOne) {
          runOne.addEventListener("click", () => startBatchForSongs([sid]));
        }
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
            openArtistModal({ scope: "song", songId: sid, field: btn.dataset.field });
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
    }

    function renderCandidates() {
      const list = $("refCandList");
      $("refCountPill").textContent = state.candidates.length ? `找到 ${state.candidates.length} 条参考` : "暂无结果";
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
                <button type="button" class="btn xs primary" data-apply-all="${idx}">✨ 应用专辑+曲目名+来源</button>
                <button type="button" class="btn xs" data-apply-tracks="${idx}">仅同步曲目名</button>
                <button type="button" class="btn xs" data-apply-album="${idx}">仅应用专辑基础信息</button>
                ${c.coverUrl ? `<button type="button" class="btn xs" data-apply-cover="${idx}">选用此封面</button>` : ""}
                ${c.url ? `<button type="button" class="btn xs" data-apply-url="${idx}">仅添资料来源</button><a class="btn xs" href="${escapeHtml(c.url)}" target="_blank" rel="noopener noreferrer" style="text-decoration:none;">原页 ↗</a>` : ""}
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
        if (c.title && !state.lockedMap.albumName) state.albumDraft.name = c.title;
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
            if (d.name.trim() !== s.name.trim()) {
              d.checked = true;
              changed++;
            }
          }
        }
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
    // 6C. Local Audio Folder / File Import & Smart Matching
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

      // Add local cover images to cover pool
      for (const im of imageEntries.slice(0, 4)) {
        addCoverToPool({
          id: `local_cov_${im.file.name}_${im.file.size}`,
          label: `本地：${im.file.name}`,
          file: im.file,
          blob: im.file,
        });
      }

      // Merge into localFiles list (avoid duplicate same name+size)
      for (const pf of parsed) {
        const dup = state.localFiles.find((x) => x.name === pf.name && x.size === pf.size);
        if (!dup) {
          state.localFiles.push(pf);
          state.localFileMap.set(pf.id, pf);
        }
      }
      state.localFiles.sort((a, b) => a.disc - b.disc || a.trackNo - b.trackNo || a.name.localeCompare(b.name));

      // Smart match against existing NCM songs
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
          // Auto-check songs that need quality upgrade or are grey (user can easily click "全勾已匹配音频" for all)
          if (s.status.needsUpgrade && !b.file.oversized) {
            d.checked = true;
            autoCheckedUpgrade++;
          }
        }
      }
      // If all existing NCM tracks are already lossless (e.g. user wants to replace wrong audio or better master), auto-check all matched
      if (matchedCount > 0 && autoCheckedUpgrade === 0) {
        for (const s of state.songs) {
          const d = state.songDrafts.get(s.songId);
          if (d && d.localFileId && !state.localFileMap.get(d.localFileId)?.oversized) {
            d.checked = true;
          }
        }
      }

      $("btnClearLocalAudio").classList.toggle("hidden", state.localFiles.length === 0);
      $("localImportHint").textContent =
        `${folderLabel ? `已导入文件夹「${folderLabel}」：` : "已导入本地文件："}${parsed.length} 个音频，智能匹配 ${matchedCount}/${state.songs.length} 首` +
        (unmatchedFiles.length ? `（另有 ${unmatchedFiles.length} 个未匹配文件，可在单曲行下拉中手动指定）` : "") +
        "。";
      if (!$("edRevisionNotes").value.trim() && matchedCount > 0) {
        $("edRevisionNotes").value = "替换无损音源";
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

    // =========================================================================
    // 6D. Album Page Autofill (Current /wiki/album page)
    // =========================================================================
    async function runAlbumPageAutofill() {
      const diff = Eng.computeAlbumEditDiff(state.origAlbum, state.albumDraft, state.lockedMap);
      if (!diff.hasChanges) {
        logBatch("当前专辑信息未检测到任何修改项，无需在专辑页填表。");
        return;
      }
      const ch = diff.changes;
      $("swOverlay").classList.add("hidden");
      shield.setActive(true);
      activeLogFn = logBatch;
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
        logBatch("✅ 当前专辑页已填表完成！已停在【提交审核】前，请核对后手动提交。");
        playDoneBeep();
      } catch (e) {
        logBatch(`❌ 专辑页填表异常：${e.message}`);
      } finally {
        shield.setActive(false);
        activeLogFn = null;
      }
    }

    // =========================================================================
    // 6E. Cross-Tab Song Batch Orchestrator
    // =========================================================================
    const ipc = createIpcChannel(async (msg) => {
      if (!msg || !msg.jobId) return;
      const job = loadActiveJob();
      if (!job || job.jobId !== msg.jobId) return;

      if (msg.type === "request_file_blob") {
        // Fallback transfer: coordinator writes the requested single file's Blob to temp_blobs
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
        updateFabBadge(`进行中 ${msg.taskIdx + 1}/${job.tasks.length}`);
        logBatch(`[${msg.taskIdx + 1}/${job.tasks.length}] 已打开单曲页：${task.origName}`);
      } else if (msg.type === "worker_progress") {
        $("batchConsoleTitle").textContent = `执行中 [${msg.taskIdx + 1}/${job.tasks.length}] ${task ? task.origName : ""} — ${msg.message || ""}`;
      } else if (msg.type === "worker_awaiting_confirm") {
        if (draft) {
          draft.batchStatus = "awaiting_confirm";
          renderSongTable();
        }
        logBatch(`[${msg.taskIdx + 1}/${job.tasks.length}] ${task.origName} 已填完并上传，等待你在单曲页点击「提交审核」...`);
      } else if (msg.type === "worker_done") {
        if (draft) {
          draft.batchStatus = msg.status;
          draft.batchMsg = msg.message || "";
          renderSongTable();
        }
        const icon = msg.status === "submitted" ? "✅" : msg.status === "skipped" ? "⏭" : "⚠️";
        logBatch(`[${msg.taskIdx + 1}/${job.tasks.length}] ${icon} ${task.origName}：${msg.message || msg.status}`);

        // Close worker tab handle if full-auto submitted cleanly
        if (job.autoSubmit && msg.status === "submitted" && state.activeWorkerTab) {
          try { state.activeWorkerTab.close(); } catch (_) {}
          state.activeWorkerTab = null;
        }

        // If error in full-auto mode, pause queue so user can inspect the open song tab!
        if (msg.status === "error" && job.autoSubmit) {
          job.status = "paused";
          saveActiveJob(job);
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
          updateFabBadge("");
          $("batchConsoleTitle").textContent = `🎉 批量任务全部完成（共 ${job.tasks.length} 首）`;
          logBatch("🎉 全部选中单曲已处理完成！");
          playDoneBeep();
          batchDbClearAll();
        }
      } else if (msg.type === "job_stop") {
        clearTimeout(state.batchOpeningTimer);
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
      logBatch(`正在打开第 ${idx + 1}/${fresh.tasks.length} 首单曲页：${t.origName} (#${t.songId})...`);
      $("batchConsoleTitle").textContent = `正在处理 [${idx + 1}/${fresh.tasks.length}] ${t.origName}`;
      updateFabBadge(`${idx + 1}/${fresh.tasks.length}`);

      if (typeof GM_openInTab === "function") {
        state.activeWorkerTab = GM_openInTab(url, {
          active: !!fresh.openInForeground,
          insert: true,
          setParent: true,
        });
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

      // Store FileSystemFileHandle (instant, 0 bytes) for each task with audio
      for (const t of tasks) {
        if (t.changes.audio && t.changes.audio.localFileId) {
          const lf = state.localFileMap.get(t.changes.audio.localFileId);
          if (lf && lf.fileHandle) {
            try {
              await batchDbPut("files", `${jobId}::${lf.id}`, { handle: lf.fileHandle, name: lf.name });
            } catch (_) {}
          }
          // Note: if user used <input webkitdirectory> (no fileHandle), coordinator holds lf.file in memory
          // and serves it on-demand one song at a time via BroadcastChannel -> temp_blobs!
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
    // 6F. Modals: Settings, Artist Picker, Language Picker
    // =========================================================================
    async function openSettingsModal() {
      const s = loadSettings();
      state.settings = s;
      $("setDiscogsToken").value = s.discogsToken;
      $("setSpotifyCid").value = s.spotifyClientId;
      $("setSpotifyCsec").value = s.spotifyClientSecret;
      $("setCustomUpper").value = s.customUpperWords;
      $("importBackupMsg").textContent = "";
      const dirH = await loadDefaultAudioDirHandle();
      $("setDefaultDirStatus").textContent = dirH && dirH.name ? `已设置：${dirH.name}` : "未设置";
      $("settingsModal").classList.remove("hidden");
    }

    function openArtistModal(target) {
      state.artistPickerTarget = target;
      $("artistSearchInp").value = "";
      $("artistSearchResults").innerHTML = `<div style="color:#64748b;font-size:12px;">输入艺人名或网易云艺人 ID 后点击搜索</div>`;
      $("artistModal").classList.remove("hidden");
      setTimeout(() => $("artistSearchInp").focus(), 60);
    }

    async function runArtistSearch() {
      const q = String($("artistSearchInp").value || "").trim();
      if (!q) return;
      const box = $("artistSearchResults");
      box.innerHTML = `<div style="color:#64748b;">搜索中...</div>`;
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
            });
          }
        }
        const sr = await fetch(`/api/cloudsearch/get/web?s=${encodeURIComponent(q)}&type=100&limit=15`, {
          credentials: "same-origin",
        });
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
          box.innerHTML = `<div style="color:#64748b;">未找到匹配的网易云艺人，可点击右下角添加未关联艺人名</div>`;
          return;
        }
        box.innerHTML = items
          .map(
            (a) => `<div class="artist-res-row" data-aid="${escapeHtml(a.id)}" data-aname="${escapeHtml(a.name)}">
              <img src="${escapeHtml(a.picUrl ? a.picUrl + "?param=80y80" : "")}" alt="" />
              <div style="flex:1;min-width:0;">
                <div style="font-weight:700;">${escapeHtml(a.name)} <small style="color:#64748b;">ID: ${escapeHtml(a.id)}</small></div>
                <div style="font-size:11px;color:#64748b;">${a.albumSize} 专辑 · ${a.musicSize} 单曲${a.alias ? ` · ${escapeHtml(a.alias)}` : ""}</div>
              </div>
              <span class="btn xs primary">选择</span>
            </div>`
          )
          .join("");
        box.querySelectorAll(".artist-res-row").forEach((row) => {
          row.addEventListener("click", () => {
            commitPickedArtist({
              name: row.dataset.aname,
              ncm_id: row.dataset.aid,
              ncm_name: row.dataset.aname,
              unlinked: false,
            });
            rememberArtist(row.dataset.aname, row.dataset.aid, row.dataset.aname);
          });
        });
      } catch (e) {
        box.innerHTML = `<div style="color:#dc2626;">搜索失败：${escapeHtml(e.message)}</div>`;
      }
    }

    function commitPickedArtist(binding) {
      const t = state.artistPickerTarget;
      if (!t || !binding) return;
      const isDup = (arr) =>
        arr.some((x) =>
          binding.ncm_id && x.ncm_id
            ? String(x.ncm_id) === String(binding.ncm_id)
            : !binding.ncm_id && !x.ncm_id && String(x.name || "").toLowerCase() === String(binding.name || "").toLowerCase()
        );
      if (t.scope === "album") {
        if (!isDup(state.albumDraft.artists)) {
          state.albumDraft.artists.push(binding);
        }
        renderAlbumForm();
      } else if (t.scope === "song") {
        const d = state.songDrafts.get(t.songId);
        if (d) {
          const arr = d[t.field] || (d[t.field] = []);
          if (!isDup(arr)) arr.push(binding);
          d.checked = true;
          renderSongTable();
        }
      }
      $("artistModal").classList.add("hidden");
    }

    function openLangModal(target, initialLangs = []) {
      state.langPickerTarget = target;
      state.langPickerDraft = initialLangs.slice();
      $("langModalTitle").textContent = target.scope === "batch" ? "批量设置已勾选单曲的语种" : "设置单曲语种";
      renderLangModalGrid();
      $("langModal").classList.remove("hidden");
    }

    function renderLangModalGrid() {
      $("langModalGrid").innerHTML = Eng.NCM_LANGUAGES.map((l) => {
        const act = state.langPickerDraft.includes(l);
        return `<button type="button" class="lang-chip${act ? " active" : ""}" data-lang="${escapeHtml(l)}">${escapeHtml(l)}</button>`;
      }).join("");
      $("langModalGrid").querySelectorAll("button[data-lang]").forEach((b) => {
        b.addEventListener("click", () => {
          const l = b.dataset.lang;
          const idx = state.langPickerDraft.indexOf(l);
          if (idx >= 0) state.langPickerDraft.splice(idx, 1);
          else {
            if (l === "纯音乐") state.langPickerDraft = ["纯音乐"];
            else {
              state.langPickerDraft = state.langPickerDraft.filter((x) => x !== "纯音乐");
              if (state.langPickerDraft.length < 3) state.langPickerDraft.push(l);
            }
          }
          renderLangModalGrid();
        });
      });
    }

    // =========================================================================
    // 6G. Wire All UI Events
    // =========================================================================
    $("swOpenBtn").addEventListener("click", () => {
      $("swOverlay").classList.remove("hidden");
      if (!state.origAlbum) loadCurrentAlbumData();
      if (!sessionUpdateChecked) {
        sessionUpdateChecked = true;
        checkScriptUpdate(false).then((info) => {
          if (info) applyUpdateUi(info);
        });
      }
    });
    $("btnClosePanel").addEventListener("click", () => $("swOverlay").classList.add("hidden"));
    $("btnReloadAlbum").addEventListener("click", () => loadCurrentAlbumData());
    $("btnOpenSettings").addEventListener("click", openSettingsModal);

    $("swVerBtn").addEventListener("click", async () => {
      if (latestUpdateInfo && latestUpdateInfo.hasUpdate) {
        window.open(UPDATE_URL, "_blank");
        return;
      }
      $("swVerBtn").textContent = "检查更新中...";
      const info = await checkScriptUpdate(true);
      if (info) applyUpdateUi(info);
      else $("swVerBtn").textContent = `v${SCRIPT_VERSION}`;
    });

    // Reference search & direct URL
    $("btnToggleRefCard").addEventListener("click", () => {
      const b = $("refCardBody");
      const hidden = b.classList.toggle("hidden");
      $("btnToggleRefCard").textContent = hidden ? "展开" : "收起";
    });
    $("btnToggleAlbumCard").addEventListener("click", () => {
      $("albumEditBody").classList.toggle("hidden");
    });

    $("btnRunRefSearch").addEventListener("click", async () => {
      const album = String($("refSearchAlbum").value || "").trim();
      const artist = String($("refSearchArtist").value || "").trim();
      if (!album) return;
      const btn = $("btnRunRefSearch");
      btn.disabled = true;
      btn.textContent = "搜索中...";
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
            addCoverToPool({ id: `cov_${c.platform}_${c.id}`, label: `${c.platform}`, url: c.coverUrl, width: c.coverWidth, height: c.coverHeight });
          }
        });
        renderCandidates();
      } finally {
        btn.disabled = false;
        btn.textContent = "🔍 多平台搜索";
      }
    });

    $("btnParseRefUrl").addEventListener("click", async () => {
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
        btn.textContent = "🔗 解析直链";
      }
    });

    // Local audio pickers
    $("btnPickAudioDir").addEventListener("click", async () => {
      const pickerWin = getPickerWindow();
      if (typeof pickerWin.showDirectoryPicker === "function") {
        try {
          const opts = { mode: "read" };
          const savedDir = await loadDefaultAudioDirHandle();
          if (savedDir) opts.startIn = savedDir;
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
      $("btnClearLocalAudio").classList.add("hidden");
      $("localImportHint").textContent = "";
      renderDiagBar();
      renderSongTable();
    });

    // Cover mode buttons & checkbox
    $("chkReplaceCover").addEventListener("change", (ev) => {
      state.albumDraft.replaceCover = ev.target.checked && !!state.albumDraft.coverFile;
      updateAlbumDiffBadges();
    });
    shadow.querySelectorAll("#coverModeGrid .mode-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (state.selectedCoverId) selectCoverItem(state.selectedCoverId, btn.dataset.mode);
      });
    });

    // Album field inputs
    const bindAlbInput = (elId, key) => {
      $(elId).addEventListener("input", (ev) => {
        state.albumDraft[key] = ev.target.value;
        updateAlbumDiffBadges();
      });
    };
    bindAlbInput("edAlbumName", "name");
    bindAlbInput("edAlbumSub", "subTitle");
    bindAlbInput("edAlbumTrans", "transName");
    bindAlbInput("edAlbumCompany", "company");
    bindAlbInput("edAlbumDate", "publishTime");
    bindAlbInput("edAlbumDesc", "description");
    $("edAlbumType").addEventListener("change", (ev) => {
      state.albumDraft.type = ev.target.value;
      updateAlbumDiffBadges();
    });
    $("btnAddAlbumArtist").addEventListener("click", () => openArtistModal({ scope: "album" }));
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
      $("coverProcessorWrap").classList.add("hidden");
      renderAlbumForm();
    });

    const normAlbum = (mode) => {
      if (state.lockedMap.albumName) return;
      state.albumDraft.name = Eng.formatTitleStandard(state.albumDraft.name, mode, state.settings.customUpperWords);
      renderAlbumForm();
    };
    $("btnNormAlbumDiscogs").addEventListener("click", () => normAlbum("discogs"));
    $("btnNormAlbumRym").addEventListener("click", () => normAlbum("rym"));
    $("btnNormAlbumPunct").addEventListener("click", () => normAlbum("punct"));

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

    const batchNormSongs = (mode) => {
      for (const s of state.songs) {
        const d = state.songDrafts.get(s.songId);
        if (!d) continue;
        const formatted = Eng.formatTitleStandard(d.name, mode, state.settings.customUpperWords);
        if (formatted && formatted !== d.name) {
          d.name = formatted;
          if (d.name !== s.name) d.checked = true;
        }
      }
      renderSongTable();
    };
    $("btnBatchNormDiscogs").addEventListener("click", () => batchNormSongs("discogs"));
    $("btnBatchNormRym").addEventListener("click", () => batchNormSongs("rym"));
    $("btnBatchNormPunct").addEventListener("click", () => batchNormSongs("punct"));

    // Note template pills
    shadow.querySelectorAll("button[data-note-tpl]").forEach((b) => {
      b.addEventListener("click", () => {
        $("edRevisionNotes").value = b.dataset.noteTpl;
      });
    });

    // Execution mode cards
    const syncExecModeCards = () => {
      $("modeSemiCard").classList.toggle("active", !state.autoSubmit);
      $("modeAutoCard").classList.toggle("active", !!state.autoSubmit);
    };
    syncExecModeCards();
    $("modeSemiCard").addEventListener("click", () => { state.autoSubmit = false; syncExecModeCards(); });
    $("modeAutoCard").addEventListener("click", () => { state.autoSubmit = true; syncExecModeCards(); });
    $("chkOpenForeground").checked = state.settings.openInForeground !== false;

    // Action buttons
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
        ipc.postMessage({ type: "job_resume", jobId: job.jobId });
        logBatch("▶ 队列已继续。");
      } else {
        job.status = "paused";
        saveActiveJob(job);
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
        ipc.postMessage({ type: "job_stop", jobId: job.jobId });
      }
      updateFabBadge("");
      logBatch("⏹ 批量队列已终止。");
    });

    // Settings Modal wiring
    $("closeSettingsModal").addEventListener("click", () => $("settingsModal").classList.add("hidden"));
    $("btnCancelSettings").addEventListener("click", () => $("settingsModal").classList.add("hidden"));
    $("btnSaveSettings").addEventListener("click", () => {
      state.settings = saveSettings({
        discogsToken: $("setDiscogsToken").value.trim(),
        spotifyClientId: $("setSpotifyCid").value.trim(),
        spotifyClientSecret: $("setSpotifyCsec").value.trim(),
        customUpperWords: $("setCustomUpper").value.trim(),
      });
      $("settingsModal").classList.add("hidden");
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
        $("importBackupMsg").style.color = "#dc2626";
        $("importBackupMsg").textContent = `导入失败：${res.error}`;
      } else {
        state.settings = loadSettings();
        $("setDiscogsToken").value = state.settings.discogsToken;
        $("setSpotifyCid").value = state.settings.spotifyClientId;
        $("setSpotifyCsec").value = state.settings.spotifyClientSecret;
        $("setCustomUpper").value = state.settings.customUpperWords;
        $("importBackupMsg").style.color = "#15803d";
        $("importBackupMsg").textContent = `✅ 导入成功：Discogs Token ${res.hasToken ? "已同步" : "无"} · Spotify ${res.hasSpotify ? "已同步" : "无"} · 艺人记忆 ${res.artistCount} 条`;
      }
    });
    $("btnSetDefaultDir").addEventListener("click", async () => {
      const pw = getPickerWindow();
      if (typeof pw.showDirectoryPicker !== "function") return;
      try {
        const h = await pw.showDirectoryPicker({ mode: "read" });
        await saveDefaultAudioDirHandle(h);
        $("setDefaultDirStatus").textContent = `已设置：${h.name}`;
      } catch (_) {}
    });
    $("btnClearDefaultDir").addEventListener("click", async () => {
      await saveDefaultAudioDirHandle(null);
      $("setDefaultDirStatus").textContent = "未设置";
    });

    // Artist Modal wiring
    $("closeArtistModal").addEventListener("click", () => $("artistModal").classList.add("hidden"));
    $("btnRunArtistSearch").addEventListener("click", runArtistSearch);
    $("artistSearchInp").addEventListener("keydown", (ev) => { if (ev.key === "Enter") runArtistSearch(); });
    $("btnAddUnlinkedArtist").addEventListener("click", () => {
      const name = String($("artistSearchInp").value || "").trim();
      if (!name) return;
      commitPickedArtist({ name, ncm_id: "", ncm_name: "", unlinked: true });
    });

    // Language Modal wiring
    $("closeLangModal").addEventListener("click", () => $("langModal").classList.add("hidden"));
    $("btnClearLangModal").addEventListener("click", () => {
      state.langPickerDraft = [];
      renderLangModalGrid();
    });
    $("btnConfirmLangModal").addEventListener("click", () => {
      const t = state.langPickerTarget;
      if (t) {
        if (t.scope === "batch") {
          state.songDrafts.forEach((d) => {
            if (d.checked) d.languages = state.langPickerDraft.slice();
          });
        } else if (t.scope === "song") {
          const d = state.songDrafts.get(t.songId);
          if (d) {
            d.languages = state.langPickerDraft.slice();
            if (d.languages.length) d.checked = true;
          }
        }
        renderSongTable();
      }
      $("langModal").classList.add("hidden");
    });

    // ESC closes active sub-modal or main workbench
    const onKeyDown = (ev) => {
      if (ev.key !== "Escape") return;
      for (const id of ["artistModal", "langModal", "settingsModal"]) {
        if (!$(id).classList.contains("hidden")) {
          $(id).classList.add("hidden");
          return;
        }
      }
      if (!$("swOverlay").classList.contains("hidden")) {
        $("swOverlay").classList.add("hidden");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    if (uiWin !== window) uiWin.addEventListener("keydown", onKeyDown);

    const cleanup = () => {
      shield.setActive(false);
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
