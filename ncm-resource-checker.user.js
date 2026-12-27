// ==UserScript==
// @name         网易云音乐资源检测助手 (NCM Resource Checker)
// @namespace    https://github.com/Lucien23s/ncm-album-upload-helper
// @version      1.2.5
// @description  在 Discogs / RateYourMusic / Bandcamp / Spotify / AOTY 专辑页一键检测网易云音乐收录状态、可听权限、音质与曲目对照，支持直连客户端播放、收藏专辑/关注艺人/加入歌单与一键跳转换源
// @author       Lucien23s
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
// @sandbox      DOM
// @noframes
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_cookie
// @connect      music.163.com
// @connect      api.discogs.com
// @connect      musicbrainz.org
// @connect      raw.githubusercontent.com
// @require      https://raw.githubusercontent.com/Lucien23s/ncm-album-helper/main/lib/ncm-resource-core.js?v=1.2.2
// @updateURL    https://raw.githubusercontent.com/Lucien23s/ncm-album-helper/main/ncm-resource-checker.user.js
// @downloadURL  https://raw.githubusercontent.com/Lucien23s/ncm-album-helper/main/ncm-resource-checker.user.js
// ==/UserScript==

(function () {
  "use strict";

  function hasRealAlbumPageContent() {
    try {
      const host = String(location.hostname || "").toLowerCase();
      if (host.endsWith("discogs.com")) {
        return !!document.querySelector('h1 a[href*="/artist/"], #release-tracklist, [class*="tracklist"], script[type="application/ld+json"]');
      }
      if (host.endsWith("rateyourmusic.com")) {
        return !!document.querySelector(".album_title");
      }
      if (host.endsWith("bandcamp.com")) {
        return !!document.querySelector("#name-section, .trackTitle");
      }
      if (host === "www.albumoftheyear.org" || host === "albumoftheyear.org") {
        return !!document.querySelector(".albumTitle, .albumHeadline");
      }
    } catch (_) {}
    return false;
  }

  function isChallengeOrErrorPage() {
    try {
      if (hasRealAlbumPageContent()) return false;
      const title = String(document.title || "");
      if (
        /just\s+a\s+moment|attention\s+required|verify\s+you\s+are\s+human|checking\s+your\s+browser|one\s+more\s+step|access\s+denied|security\s+(?:check|verification)|human\s+verification|captcha|cloudflare|rate\s+limit|blocked|请稍候|人机验证|安全验证/i.test(
          title
        )
      ) {
        return true;
      }
      if (
        document.querySelector(
          '#challenge-form, #challenge-running, #challenge-stage, #challenge-error-text, .cf-browser-verification, #cf-wrapper, .cf-error-details, #turnstile-wrapper, iframe[src*="challenges.cloudflare.com"], iframe[src*="hcaptcha.com"], iframe[src*="recaptcha"], #px-captcha, .g-recaptcha'
        )
      ) {
        return true;
      }
      const host = String(location.hostname || "").toLowerCase();
      if (host.endsWith("rateyourmusic.com") && !document.querySelector(".album_title")) {
        return true;
      }
    } catch (_) {}
    return false;
  }

  // Exit completely untouched on Cloudflare / security-verification / error pages
  if (isChallengeOrErrorPage()) return;

  const CHECKER_VERSION =
    typeof GM_info !== "undefined" && GM_info && GM_info.script && GM_info.script.version
      ? String(GM_info.script.version).trim()
      : "1.2.4";
  const CHECKER_UPDATE_URL = "https://raw.githubusercontent.com/Lucien23s/ncm-album-helper/main/ncm-resource-checker.user.js";
  const SETTINGS_KEY = "ncm_resource_checker_settings_v1";
  const UPDATE_CACHE_KEY = "ncm_resource_checker_update_cache_v1";
  const COLLECTED_KEY = "ncm_resource_checker_collected_v1";
  const FOLLOWED_KEY = "ncm_resource_checker_followed_v1";
  const BG_UPDATE_CHECK_COOLDOWN_MS = 10 * 60 * 1000;

  function loadIdSet(storageKey) {
    try {
      const raw = typeof GM_getValue === "function" ? GM_getValue(storageKey, "") : "";
      const arr = raw ? (typeof raw === "string" ? JSON.parse(raw) : raw) : [];
      return new Set(Array.isArray(arr) ? arr.map(String) : []);
    } catch (_) {
      return new Set();
    }
  }

  function saveIdSet(storageKey, setObj) {
    try {
      if (typeof GM_setValue === "function") {
        const arr = Array.from(setObj || []).slice(-1000);
        GM_setValue(storageKey, JSON.stringify(arr));
      }
    } catch (_) {}
  }

  function readNcmCsrfCookie() {
    return new Promise((resolve) => {
      try {
        if (typeof GM_cookie !== "undefined" && GM_cookie && typeof GM_cookie.list === "function") {
          GM_cookie.list({ domain: "music.163.com", name: "__csrf" }, (cookies, err) => {
            if (!err && Array.isArray(cookies) && cookies.length && cookies[0] && cookies[0].value) {
              resolve(String(cookies[0].value).trim());
              return;
            }
            resolve("");
          });
          return;
        }
      } catch (_) {}
      resolve("");
    });
  }

  function readNcmCompanionCookies() {
    return new Promise((resolve) => {
      try {
        if (typeof GM_cookie !== "undefined" && GM_cookie && typeof GM_cookie.list === "function") {
          GM_cookie.list({ domain: "music.163.com" }, (cookies, err) => {
            if (!err && Array.isArray(cookies)) {
              const hasUpload = cookies.some((c) => c && c.name === "ncm_ah_upload" && String(c.value || "").trim());
              const hasSwitcher = cookies.some((c) => c && c.name === "ncm_ah_switcher" && String(c.value || "").trim());
              resolve({ hasUpload, hasSwitcher });
              return;
            }
            resolve({ hasUpload: false, hasSwitcher: false });
          });
          return;
        }
      } catch (_) {}
      resolve({ hasUpload: false, hasSwitcher: false });
    });
  }

  let detectedCompanionState = { hasUpload: false, hasSwitcher: false, checked: false };

  function loadCheckerSettings() {
    try {
      const raw = typeof GM_getValue === "function" ? GM_getValue(SETTINGS_KEY, "") : "";
      const parsed = raw ? (typeof raw === "string" ? JSON.parse(raw) : raw) : {};
      return {
        discogsToken: String((parsed && parsed.discogsToken) || "").trim(),
        skipClientPlayConfirm: !!(parsed && parsed.skipClientPlayConfirm),
        showUploadBtn: parsed && typeof parsed.showUploadBtn === "boolean" ? parsed.showUploadBtn : null,
        showSwitcherBtn: parsed && typeof parsed.showSwitcherBtn === "boolean" ? parsed.showSwitcherBtn : null,
      };
    } catch (_) {
      return { discogsToken: "", skipClientPlayConfirm: false, showUploadBtn: null, showSwitcherBtn: null };
    }
  }

  function saveCheckerSettings(next) {
    const prev = loadCheckerSettings();
    const clean = {
      discogsToken:
        next && next.discogsToken !== undefined ? String(next.discogsToken || "").trim() : prev.discogsToken,
      skipClientPlayConfirm:
        next && next.skipClientPlayConfirm !== undefined ? !!next.skipClientPlayConfirm : prev.skipClientPlayConfirm,
      showUploadBtn:
        next && next.showUploadBtn !== undefined ? next.showUploadBtn : prev.showUploadBtn,
      showSwitcherBtn:
        next && next.showSwitcherBtn !== undefined ? next.showSwitcherBtn : prev.showSwitcherBtn,
    };
    try {
      if (typeof GM_setValue === "function") {
        GM_setValue(SETTINGS_KEY, JSON.stringify(clean));
      }
    } catch (_) {}
    return clean;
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
  const Core =
    (typeof globalThis !== "undefined" && globalThis.NcmResourceCore) ||
    (typeof window !== "undefined" && window.NcmResourceCore);

  if (!Core || typeof Core.createNcmResourceEngine !== "function") {
    console.error("[NCM Resource Checker] 未能加载核心库 NcmResourceCore");
    return;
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
        anonymous: opts.anonymous !== undefined ? opts.anonymous : false,
        timeout: opts.timeout || 10000,
        onload(resp) {
          resolve({
            status: resp.status,
            text: resp.responseText || "",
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

  const engine = Core.createNcmResourceEngine({
    requestFn: gmRequest,
    getCsrfToken: readNcmCsrfCookie,
    storage: {
      get: (k) => (typeof GM_getValue === "function" ? GM_getValue(k, "") : ""),
      set: (k, v) => {
        try {
          if (typeof GM_setValue === "function") GM_setValue(k, v);
        } catch (_) {}
      },
    },
  });

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  async function refreshCompanionPresence() {
    try {
      const c = await readNcmCompanionCookies();
      detectedCompanionState = {
        hasUpload: !!(detectedCompanionState.hasUpload || c.hasUpload),
        hasSwitcher: !!(detectedCompanionState.hasSwitcher || c.hasSwitcher),
        checked: true,
      };
    } catch (_) {}
  }

  function isUploadHelperInstalled() {
    try {
      if (checkerSettings && typeof checkerSettings.showUploadBtn === "boolean") {
        return checkerSettings.showUploadBtn;
      }
      if (detectedCompanionState.hasUpload) return true;
      if (document.documentElement && document.documentElement.dataset && document.documentElement.dataset.ncmUploadHelper) {
        return true;
      }
      return false;
    } catch (_) {
      return false;
    }
  }

  function isSourceSwitcherInstalled() {
    try {
      if (checkerSettings && typeof checkerSettings.showSwitcherBtn === "boolean") {
        return checkerSettings.showSwitcherBtn;
      }
      if (detectedCompanionState.hasSwitcher) return true;
      if (document.documentElement && document.documentElement.dataset && document.documentElement.dataset.ncmSourceSwitcher) {
        return true;
      }
      return false;
    } catch (_) {
      return false;
    }
  }

  function formatCompactCount(n) {
    const num = Number(n);
    if (!Number.isFinite(num) || num < 0) return "";
    if (num >= 10000) return `${(num / 10000).toFixed(num >= 100000 ? 0 : 1)}万`;
    if (num >= 1000) return `${(num / 1000).toFixed(1)}k`;
    return String(num);
  }

  function detectSiteKind() {
    const h = String(location.hostname || "").toLowerCase();
    const p = String(location.pathname || "").toLowerCase();
    if (h.endsWith("discogs.com") && /\/(?:release|master)\/\d+/.test(p)) return "discogs";
    if (h.endsWith("rateyourmusic.com") && p.startsWith("/release/")) return "rym";
    if (h.endsWith("bandcamp.com") && /^\/(?:album|track)\//.test(p)) return "bandcamp";
    if (h === "open.spotify.com" && /^\/(?:intl-[a-z-]+\/)?album\/[a-z0-9]+/i.test(p)) return "spotify";
    if ((h === "www.albumoftheyear.org" || h === "albumoftheyear.org") && /^\/album\/\d+-[^/]+\.php$/i.test(p)) return "aoty";
    return "";
  }

  function cleanDiscogsArtistName(name) {
    return String(name || "").replace(/\s*\(\d+\)\s*$/, "").trim();
  }

  function isElementHidden(el) {
    if (!el || el.nodeType !== 1) return false;
    try {
      const cs = window.getComputedStyle(el);
      return cs.display === "none" || cs.visibility === "hidden";
    } catch (_) {
      return false;
    }
  }

  function getCleanVisibleText(el, excludeSelector = "") {
    if (!el) return "";
    const parts = [];
    const skipSel = excludeSelector ? `.ncm-rc-host, script, style, input, button, ${excludeSelector}` : ".ncm-rc-host, script, style, input, button";
    for (const node of Array.from(el.childNodes || [])) {
      if (node.nodeType === 3) {
        const t = String(node.textContent || "").trim();
        if (t) parts.push(t);
      } else if (node.nodeType === 1) {
        if (node.matches && node.matches(skipSel)) continue;
        if (isElementHidden(node)) continue;
        const clone = node.cloneNode(true);
        clone.querySelectorAll(skipSel).forEach((n) => n.remove());
        const t = String(clone.textContent || "").replace(/\s+/g, " ").trim();
        if (t) parts.push(t);
      }
    }
    return parts.join(" ").replace(/\s+/g, " ").trim();
  }

  const NON_MUSICAL_CREDIT_ROLE_RE =
    /\b(?:artwork|design|photo(?:graphy)?|layout|sleeve|typography|liner\s+notes|lacquer|mastered|mastering|pressed|manufactured|distributed|management|art\s+direction|cover|illustration|painting|booking|legal|a&r|executive\s+producer)\b/i;

  function extractDomCreditArtists(containerSelectors, linkSelector, primaryArtists = [], extraBoxes = []) {
    const primarySet = new Set((primaryArtists || []).map((a) => String(a || "").toLowerCase()));
    const priority = [];
    const fallback = [];
    const seen = new Set();

    const addName = (raw, isNonMusical) => {
      const name = cleanDiscogsArtistName(raw);
      if (!name || name.length < 2) return;
      const key = name.toLowerCase();
      if (primarySet.has(key) || seen.has(key)) return;
      seen.add(key);
      if (isNonMusical) fallback.push(name);
      else priority.push(name);
    };

    const boxes = new Set(Array.isArray(extraBoxes) ? extraBoxes.filter(Boolean) : []);
    for (const sel of containerSelectors) {
      document.querySelectorAll(sel).forEach((box) => boxes.add(box));
    }

    for (const box of boxes) {
      box.querySelectorAll(linkSelector).forEach((a) => {
        if (a.closest(".section_recommendations, .section_lists, .review, .comment, .album_info")) return;
        const row = a.closest("li, tr, div");
        const rowText = String((row && row.textContent) || "");
        const isNonMusical = NON_MUSICAL_CREDIT_ROLE_RE.test(rowText);
        addName(a.textContent || "", isNonMusical);
      });
    }
    return [...priority, ...fallback].slice(0, 6);
  }

  function parseJsonLdObjects() {
    const out = [];
    document.querySelectorAll('script[type="application/ld+json"]').forEach((sc) => {
      try {
        const j = JSON.parse(sc.textContent || "");
        if (Array.isArray(j)) out.push(...j);
        else if (j && typeof j === "object") out.push(j);
      } catch (_) {}
    });
    return out;
  }

  function parseIsoDurationSec(iso) {
    const m = String(iso || "").match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i);
    if (!m) return Core.parseDurationToSec(iso);
    return (parseInt(m[1] || "0", 10) * 3600) + (parseInt(m[2] || "0", 10) * 60) + parseInt(m[3] || "0", 10);
  }

  // =========================================================================
  // Site DOM Extractors (100% DOM-only on RYM, zero extra requests!)
  // =========================================================================
  function extractDiscogsPageInfo() {
    const ldList = parseJsonLdObjects();
    const ldAlbum = ldList.find((x) => x && /MusicAlbum|MusicRelease/i.test(String(x["@type"] || "")));

    let album = "";
    let artists = [];
    let year = "";
    let tracks = [];
    let discogsArtistId = "";

    const h1 = document.querySelector("h1");
    if (h1) {
      const artLinks = Array.from(h1.querySelectorAll('a[href*="/artist/"]'));
      artLinks.forEach((a) => {
        const name = cleanDiscogsArtistName(a.textContent || "");
        if (name && !artists.includes(name)) artists.push(name);
        if (!discogsArtistId) {
          const m = String(a.getAttribute("href") || "").match(/\/artist\/(\d+)/);
          if (m) discogsArtistId = m[1];
        }
      });
      const fullH1 = getCleanVisibleText(h1);
      const dashIdx = fullH1.search(/\s+[–—-]\s+/);
      if (dashIdx > 0) {
        if (!artists.length) {
          const left = cleanDiscogsArtistName(fullH1.slice(0, dashIdx));
          if (left) artists.push(left);
        }
        album = fullH1.slice(dashIdx).replace(/^\s*[–—-]\s*/, "").trim();
      } else {
        album = fullH1;
      }
    }

    if (ldAlbum) {
      if (!album && ldAlbum.name) album = String(ldAlbum.name).trim();
      if (!artists.length && ldAlbum.byArtist) {
        const ba = Array.isArray(ldAlbum.byArtist) ? ldAlbum.byArtist : [ldAlbum.byArtist];
        ba.forEach((a) => {
          const n = cleanDiscogsArtistName(typeof a === "string" ? a : a && a.name);
          if (n && !artists.includes(n)) artists.push(n);
        });
      }
      if (ldAlbum.datePublished) year = String(ldAlbum.datePublished).trim();
      const ldTracks = (ldAlbum.track && ldAlbum.track.itemListElement) || ldAlbum.tracks || [];
      if (Array.isArray(ldTracks) && ldTracks.length) {
        tracks = ldTracks
          .map((item) => {
            const t = item && (item.item || item);
            const title = String((t && t.name) || "").trim();
            if (!title) return null;
            return { title, durationSec: parseIsoDurationSec(t && t.duration) };
          })
          .filter(Boolean);
      }
    }

    if (!tracks.length) {
      const rows = Array.from(document.querySelectorAll('#release-tracklist tr, [class*="tracklist"] tr, tr[data-track-position]'));
      const seen = new Set();
      for (const tr of rows) {
        const titleEl =
          tr.querySelector('[class*="trackTitle"], .tracklist_track_title, td[class*="title"] span') ||
          tr.querySelector("td:nth-child(3)");
        const title = String((titleEl && titleEl.textContent) || "").replace(/\s+/g, " ").trim();
        if (!title || seen.has(`${tracks.length}:${title}`)) continue;
        const durEl = tr.querySelector('[class*="duration"], .tracklist_track_duration');
        const durSec = Core.parseDurationToSec(durEl && durEl.textContent);
        seen.add(`${tracks.length}:${title}`);
        tracks.push({ title, durationSec: durSec });
      }
    }

    if (!year) {
      const bodyText = String((document.querySelector('[class*="info_"], .profile') || {}).textContent || "");
      const m = bodyText.match(/(?:Released|Year)\s*:?\s*([^\n]{4,36})/i);
      if (m) year = Core.formatPublishDate(m[1]) || (m[1].match(/\b(19\d{2}|20\d{2})\b/) || ["", ""])[1];
    }

    const creditArtists = extractDomCreditArtists(
      ["#release-credits", "#credits", '[class*="credits_"]', '[data-section="credits"]'],
      'a[href*="/artist/"]',
      artists
    );

    const hasReleaseMarkers =
      !!ldAlbum ||
      !!document.querySelector('#release-tracklist, [class*="tracklist"], tr[data-track-position], h1 a[href*="/artist/"]');
    if (!h1 || !hasReleaseMarkers || !album) return null;

    return {
      site: "Discogs",
      url: location.href,
      album,
      artists,
      creditArtists,
      discogsArtistId,
      year,
      tracks,
      anchorEl: h1,
    };
  }

  function isRymSecondaryTitleNode(node, parentEl) {
    if (!node || node.nodeType !== 1) return false;
    if (node.matches && node.matches(".subtext, .localized_name, .alt_title, .album_title_alt")) return true;
    if (node.tagName === "SPAN") {
      const inlineSize = String((node.style && node.style.fontSize) || "").trim();
      if (node.style && node.style.color && /em$/i.test(inlineSize) && parseFloat(inlineSize) < 1) {
        return true;
      }
      try {
        if (parentEl) {
          const pSize = parseFloat(window.getComputedStyle(parentEl).fontSize || "0");
          const cSize = parseFloat(window.getComputedStyle(node).fontSize || "0");
          if (pSize > 0 && cSize > 0 && cSize <= pSize * 0.82) return true;
        }
      } catch (_) {}
    }
    return false;
  }

  function extractRymPrimaryAndAlt(el, extraExcludeSel = "") {
    if (!el) return { primary: "", alts: [] };
    const skipSel = extraExcludeSel
      ? `.ncm-rc-host, script, style, input, button, ${extraExcludeSel}`
      : ".ncm-rc-host, script, style, input, button";
    const mainParts = [];
    const alts = [];
    const pushAlt = (raw) => {
      const t = String(raw || "").replace(/^\s*\[|\s*\]\s*$/g, "").replace(/\s+/g, " ").trim();
      if (t && !alts.some((x) => x.toLowerCase() === t.toLowerCase())) alts.push(t);
    };

    const walk = (parent) => {
      for (const node of Array.from(parent.childNodes || [])) {
        if (node.nodeType === 3) {
          const t = String(node.textContent || "").trim();
          if (t) mainParts.push(t);
        } else if (node.nodeType === 1) {
          if (node.matches && node.matches(skipSel)) continue;
          if (isElementHidden(node)) continue;
          if (isRymSecondaryTitleNode(node, el)) {
            pushAlt(node.textContent || "");
            continue;
          }
          walk(node);
        }
      }
    };
    walk(el);
    const primary = mainParts.join(" ").replace(/\s+/g, " ").trim();
    return {
      primary,
      alts: alts.filter((a) => a.toLowerCase() !== primary.toLowerCase()),
    };
  }

  function extractRymPageInfo() {
    // STRICTLY DOM-ONLY: zero network requests to rateyourmusic.com!
    const titleEl = document.querySelector(".album_title");
    const infoTable = document.querySelector(".album_info");
    // Require real RYM release DOM so Cloudflare / human-verification / error pages NEVER match!
    if (!titleEl || !infoTable) return null;

    const titleParsed = extractRymPrimaryAndAlt(
      titleEl,
      ".album_artist_small, .by_artist, .album_shortcut, .album_shortcut_wrap, [class*='artist']"
    );
    const album = titleParsed.primary;
    if (!album) return null;
    const altAlbums = titleParsed.alts;

    // Strictly read main album artist from .album_info (NEVER global a.artist, which leaks reviews/lists/credits!)
    const artists = [];
    const aliases = [];
    const pushArtistEl = (aEl) => {
      if (!aEl) return;
      const parsed = extractRymPrimaryAndAlt(aEl);
      let mainName = parsed.primary || String(aEl.textContent || "").replace(/\s+/g, " ").trim();
      // Handle bracketed RYM alt names like "青葉市子 [Ichiko Aoba]" / "長谷川白紙 [Hakushi Hasegawa]"
      const br = mainName.match(/^(.+?)\s*\[([^\]]+)\]\s*$/);
      if (br) {
        mainName = br[1].trim();
        const alt = br[2].trim();
        if (alt && !aliases.includes(alt)) aliases.push(alt);
      }
      if (mainName && !artists.includes(mainName)) artists.push(mainName);
      for (const alt of parsed.alts) {
        if (alt && alt !== mainName && !aliases.includes(alt)) aliases.push(alt);
      }
    };
    const infoRows = Array.from(document.querySelectorAll(".album_info tr"));
    for (const tr of infoRows) {
      const th = String((tr.querySelector("th") && tr.querySelector("th").textContent) || "").trim();
      if (/^Artist$/i.test(th)) {
        tr.querySelectorAll("td a.artist").forEach(pushArtistEl);
      }
    }
    if (!artists.length) {
      document.querySelectorAll('.album_info [itemprop="byArtist"] a.artist, .album_info a.artist').forEach(pushArtistEl);
    }
    if (!artists.length) {
      document.querySelectorAll(".album_artist_small a.artist").forEach(pushArtistEl);
    }

    let year = "";
    // Strictly prioritize the primary "Released" row inside .album_info (NEVER global [itemprop="datePublished"], which can hit user reviews/comments!)
    for (const tr of infoRows) {
      const th = String((tr.querySelector("th") && tr.querySelector("th").textContent) || "").trim();
      if (/^Released$/i.test(th) || /Released/i.test(th)) {
        const td = String((tr.querySelector("td") && tr.querySelector("td").textContent) || "");
        const parsed = Core.formatPublishDate(td);
        if (parsed) { year = parsed; break; }
      }
    }
    if (!year) {
      const pubNode = document.querySelector('.album_info [itemprop="datePublished"], .section_main_info [itemprop="datePublished"]');
      if (pubNode) {
        const rawDate = pubNode.getAttribute("content") || pubNode.getAttribute("datetime") || pubNode.textContent || "";
        year = Core.formatPublishDate(rawDate);
      }
    }

    // Strictly read ONLY the single primary release tracklist (never merge other pressings/issues' ul.tracks!)
    const tracks = [];
    const mainTrackList =
      document.querySelector("ul#tracks") ||
      document.querySelector("#tracks") ||
      document.querySelector(".section_tracklisting ul.tracks") ||
      document.querySelector("ul.tracks");
    let trackNodes = [];
    if (mainTrackList) {
      const direct = Array.from(mainTrackList.children).filter((el) => el.matches && el.matches("li.track"));
      trackNodes = direct.length ? direct : Array.from(mainTrackList.querySelectorAll("li.track"));
    }
    trackNodes.forEach((li) => {
      if (li.classList.contains("track_header") || li.querySelector(".tracklist_total") || isElementHidden(li)) return;
      const tEl = li.querySelector(".tracklist_title .rendered_text, .tracklist_title");
      if (!tEl) return;
      const parsedT = extractRymPrimaryAndAlt(tEl, ".tracklist_duration, .track_rating_hide, .tracklist_num");
      const title = parsedT.primary;
      const altTitle = parsedT.alts[0] || "";
      if (!title) return;
      const durEl = li.querySelector(".tracklist_duration");
      let durSec = null;
      if (durEl) {
        const inSec = durEl.getAttribute("data-inseconds");
        durSec = inSec && /^\d+$/.test(inSec) ? parseInt(inSec, 10) : Core.parseDurationToSec(durEl.textContent);
      }
      tracks.push({ title, altTitle, durationSec: durSec });
    });

    // Collect Credits container (also detect section headed by "Credits" if RYM changes wrapper class names)
    const extraCreditBoxes = [];
    document.querySelectorAll("h2, h3, .section_header, .release_my_catalog_section_header").forEach((hd) => {
      if (/^\s*credits\s*$/i.test(String(hd.textContent || ""))) {
        const box = hd.nextElementSibling || hd.parentElement;
        if (box) extraCreditBoxes.push(box);
      }
    });
    const creditArtists = extractDomCreditArtists(
      [
        "ul.credits",
        "#credits",
        '[id^="credits_"]',
        ".section_credits",
        ".release_credits",
        ".page_section_credits",
        ".page_release_credits_list",
        "table.credits",
      ],
      "a.artist",
      artists,
      extraCreditBoxes
    );

    return {
      site: "RYM",
      url: location.href,
      album,
      altAlbums,
      artists,
      aliases,
      creditArtists,
      year,
      tracks,
      anchorEl: titleEl || document.querySelector("h1"),
    };
  }

  function extractBandcampPageInfo() {
    let album = "";
    let artists = [];
    let year = "";
    let tracks = [];

    // Bandcamp embeds complete TralbumData right inside <script data-tralbum> in the DOM
    const tralbumScript = document.querySelector("script[data-tralbum]");
    if (tralbumScript) {
      try {
        const td = JSON.parse(tralbumScript.getAttribute("data-tralbum") || "{}");
        if (td.current && td.current.title) album = String(td.current.title).trim();
        if (td.artist) artists = [String(td.artist).trim()];
        if (td.album_release_date || (td.current && td.current.release_date)) {
          year = String(td.album_release_date || td.current.release_date);
        }
        if (Array.isArray(td.trackinfo)) {
          tracks = td.trackinfo
            .map((t) => {
              const title = String((t && t.title) || "").trim();
              if (!title) return null;
              return { title, durationSec: t.duration ? Math.round(Number(t.duration)) : null };
            })
            .filter(Boolean);
        }
      } catch (_) {}
    }

    // Also check JSON-LD MusicAlbum as reliable supplement on Bandcamp
    const ldList = parseJsonLdObjects();
    const ldAlbum = ldList.find((x) => x && /MusicAlbum|MusicRecording/i.test(String(x["@type"] || "")));
    if (ldAlbum) {
      if (!album && ldAlbum.name) album = String(ldAlbum.name).trim();
      if (!artists.length && ldAlbum.byArtist) {
        const ba = Array.isArray(ldAlbum.byArtist) ? ldAlbum.byArtist : [ldAlbum.byArtist];
        ba.forEach((a) => {
          const n = String((typeof a === "string" ? a : a && a.name) || "").trim();
          if (n && !artists.includes(n)) artists.push(n);
        });
      }
      if (!year && ldAlbum.datePublished) year = String(ldAlbum.datePublished).trim();
      if (!tracks.length && ldAlbum.track && Array.isArray(ldAlbum.track.itemListElement)) {
        tracks = ldAlbum.track.itemListElement
          .map((el) => {
            const item = el && (el.item || el);
            const title = String((item && item.name) || "").trim();
            if (!title) return null;
            return { title, durationSec: parseIsoDurationSec(item && item.duration) };
          })
          .filter(Boolean);
      }
    }

    const h2 = document.querySelector("#name-section h2.trackTitle, h2.trackTitle");
    if (!album && h2) album = getCleanVisibleText(h2);
    if (!artists.length) {
      const aEl = document.querySelector('#name-section h3 a, [itemprop="byArtist"] a, #band-name-location .title');
      const aName = String((aEl && aEl.textContent) || "").trim();
      if (aName) artists.push(aName);
    }
    if (!tracks.length) {
      document.querySelectorAll("#track_table tr.track_row_view").forEach((tr) => {
        const tEl = tr.querySelector(".track-title, span[itemprop='name']");
        const title = String((tEl && tEl.textContent) || "").trim();
        if (!title) return;
        const dEl = tr.querySelector(".time");
        tracks.push({ title, durationSec: Core.parseDurationToSec(dEl && dEl.textContent) });
      });
    }

    if (!h2 && !tralbumScript) return null;
    if (!album) return null;

    return {
      site: "Bandcamp",
      url: location.href,
      album,
      artists,
      year,
      tracks,
      anchorEl: h2,
    };
  }

  function extractSpotifyPageInfo() {
    let album = "";
    const h1 = document.querySelector('[data-testid="entityTitle"] h1, main h1');
    if (!h1) return null;
    album = getCleanVisibleText(h1);
    if (!album) return null;

    const artists = [];
    document.querySelectorAll('main [data-testid="creator-link"], main a[href^="/artist/"]').forEach((a) => {
      if (a.closest('[data-testid="tracklist-row"], [data-testid="more-by-artist"]')) return;
      const n = String(a.textContent || "").replace(/\s+/g, " ").trim();
      if (n && !artists.includes(n)) artists.push(n);
    });

    let year = "";
    const copyrightBox = document.querySelector('[data-testid="copyrights"], main [class*="copyright"]');
    if (copyrightBox) {
      const fullD = Core.formatPublishDate(copyrightBox.textContent || "");
      if (fullD && fullD.includes("/")) year = fullD;
    }
    if (!year) {
      const headerWrap = (h1 && h1.closest("section, header, div")) || document.querySelector("main");
      if (headerWrap) {
        year = Core.formatPublishDate(headerWrap.textContent || "");
      }
    }

    const tracks = [];
    document.querySelectorAll('[data-testid="tracklist-row"]').forEach((row) => {
      const link = row.querySelector('a[href*="/track/"]');
      const titleEl = (link && (link.querySelector("div") || link)) || row.querySelector('[dir="auto"]');
      const title = String((titleEl && titleEl.textContent) || "").replace(/\s+/g, " ").trim();
      if (!title) return;
      let durSec = null;
      const cells = Array.from(row.querySelectorAll("div, span"));
      for (let i = cells.length - 1; i >= 0; i--) {
        const txt = String(cells[i].textContent || "").trim();
        if (/^\d{1,2}:\d{2}$/.test(txt)) {
          durSec = Core.parseDurationToSec(txt);
          break;
        }
      }
      tracks.push({ title, durationSec: durSec });
    });

    const actionBar = document.querySelector('[data-testid="action-bar-row"]');
    return {
      site: "Spotify",
      url: location.href,
      album,
      artists,
      year,
      tracks,
      anchorEl: actionBar || h1,
    };
  }

  function extractAotyPageInfo() {
    // STRICTLY DOM-ONLY: zero network requests to albumoftheyear.org!
    const h1 = document.querySelector(".albumHeader h1, h1.albumTitle, .albumHeadline h1");
    if (!h1) return null;
    const album = getCleanVisibleText(h1);
    if (!album) return null;

    const ldList = parseJsonLdObjects();
    let ldAlbum = null;
    for (const obj of ldList) {
      const items = Array.isArray(obj && obj["@graph"]) ? obj["@graph"] : [obj];
      const hit = items.find((d) => d && [].concat(d["@type"] || []).includes("MusicAlbum"));
      if (hit) {
        ldAlbum = hit;
        break;
      }
    }

    const header = h1.closest(".albumHeadline, .albumHeader") || document.querySelector(".albumHeadline, .albumHeader");
    const artists = [];
    const pushArt = (raw) => {
      const n = String(raw || "").replace(/\s+/g, " ").trim();
      if (n && !artists.includes(n)) artists.push(n);
    };
    if (header) {
      header.querySelectorAll('.artist a[href*="/artist/"], .artistName a[href*="/artist/"]').forEach((a) => pushArt(a.textContent));
    }
    if (!artists.length && ldAlbum && ldAlbum.byArtist) {
      const ba = Array.isArray(ldAlbum.byArtist) ? ldAlbum.byArtist : [ldAlbum.byArtist];
      ba.forEach((a) => pushArt(typeof a === "string" ? a : a && a.name));
    }
    if (!artists.length) {
      const fallbackArt =
        (header && header.querySelector(".artist, .artistName")) || document.querySelector('h2.artist a[href*="/artist/"]');
      if (fallbackArt) pushArt(fallbackArt.textContent);
    }
    if (!artists.length) return null;

    let year = "";
    const infoRows = Array.from(document.querySelectorAll(".albumTopBox.info .detailRow"));
    const relRow = infoRows.find((r) => /\/\s*release\s*date/i.test(String(r.textContent || "")));
    const dateSrc = (relRow && relRow.textContent) || (ldAlbum && ldAlbum.datePublished) || "";
    year = Core.formatPublishDate(dateSrc);

    // Parse tracklist: supports both .trackListTable and plain numbered <ol> below "Track List" heading
    const tracks = [];
    const extractAotyTrackTitle = (cell) => {
      if (!cell) return "";
      const link = cell.querySelector('a[href*="/song/"]');
      const target = link || cell;
      const clone = target.cloneNode(true);
      clone
        .querySelectorAll('.length, .trackRating, .trackNotes, .featuredArtists, a[href*="/artist/"], button, script, style, [hidden]')
        .forEach((n) => n.remove());
      return String(clone.textContent || "").replace(/\s+/g, " ").trim();
    };
    const tableRows = Array.from(document.querySelectorAll(".trackListTable tr")).filter((tr) =>
      tr.querySelector("td.trackNumber, td.trackTitle")
    );
    if (tableRows.length) {
      tableRows.forEach((tr) => {
        const titleCell = tr.querySelector("td.trackTitle, .trackTitle");
        const title = extractAotyTrackTitle(titleCell);
        if (!title) return;
        const lenEl = tr.querySelector(".length, td.trackLength");
        tracks.push({ title, durationSec: Core.parseDurationToSec(lenEl && lenEl.textContent) });
      });
    } else {
      let ol = null;
      for (const hd of document.querySelectorAll('.sectionHeading, h2, h3, h4, [role="heading"]')) {
        if (/^\s*track\s*list\s*$/i.test(String(hd.textContent || "")) && !hd.closest("nav, footer")) {
          const next = hd.nextElementSibling;
          if (next) ol = next.matches("ol") ? next : next.querySelector("ol");
          if (ol) break;
        }
      }
      if (!ol) {
        const box = document.querySelector(".trackList, #trackList");
        if (box) ol = box.matches("ol") ? box : box.querySelector("ol");
      }
      if (ol) {
        Array.from(ol.children)
          .filter((el) => el.matches && el.matches("li"))
          .forEach((li) => {
            const title = extractAotyTrackTitle(li);
            if (!title) return;
            const lenEl = li.querySelector(".length");
            tracks.push({ title, durationSec: Core.parseDurationToSec(lenEl && lenEl.textContent) });
          });
      }
    }

    return {
      site: "AOTY",
      url: location.href,
      album,
      artists,
      year,
      tracks,
      anchorEl: h1,
    };
  }

  function extractCurrentPageInfo(siteKind) {
    if (siteKind === "discogs") return extractDiscogsPageInfo();
    if (siteKind === "rym") return extractRymPageInfo();
    if (siteKind === "bandcamp") return extractBandcampPageInfo();
    if (siteKind === "spotify") return extractSpotifyPageInfo();
    if (siteKind === "aoty") return extractAotyPageInfo();
    return null;
  }

  function buildUploadHelperHandoffUrl(info) {
    if (!info) return "https://music.163.com/#/wiki/add-album?artistId=104700";
    const qs = new URLSearchParams({ artistId: "104700" });
    if (info.site === "RYM" || info.site === "AOTY") {
      if (info.album) qs.set("ncmAutoAlbum", info.album);
      if (info.artists && info.artists[0]) qs.set("ncmAutoArtist", info.artists[0]);
    } else if (info.url) {
      qs.set("ncmAutoUrl", info.url);
    }
    return `https://music.163.com/#/wiki/add-album?${qs.toString()}`;
  }

  // =========================================================================
  // Isolated Shadow DOM UI (Trigger Pill + Floating Result Modal)
  // =========================================================================
  const CHECKER_CSS = `
    :host { all: initial; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif; }
    * { box-sizing: border-box; }
    .rc-trigger-btn {
      display: inline-flex; align-items: center; gap: 5px;
      padding: 3px 10px; border-radius: 999px;
      border: 1px solid #e60026; background: #fff; color: #e60026;
      font-size: 12px; font-weight: 700; line-height: 1.35;
      cursor: pointer; white-space: nowrap; font-family: inherit;
      box-shadow: 0 1px 6px rgba(230, 0, 38, 0.14);
      transition: background 0.15s, color 0.15s, transform 0.12s, box-shadow 0.15s;
    }
    .rc-trigger-btn:hover { background: #e60026; color: #fff; transform: translateY(-1px); box-shadow: 0 4px 14px rgba(230, 0, 38, 0.28); }
    .rc-trigger-btn.floating {
      position: fixed; right: 22px; bottom: 24px; z-index: 2147483000;
      padding: 9px 16px; font-size: 13px;
      background: linear-gradient(135deg, #e60026, #ff3b5c); color: #fff; border: none;
      box-shadow: 0 8px 22px rgba(230, 0, 38, 0.35);
    }
    .rc-trigger-btn.floating:hover { transform: translateY(-2px); box-shadow: 0 10px 26px rgba(230, 0, 38, 0.45); }

    .rc-backdrop {
      position: fixed; inset: 0; z-index: 2147483100;
      background: rgba(15, 23, 42, 0.56);
      display: flex; align-items: center; justify-content: center;
      padding: 20px;
    }
    .rc-backdrop.hidden { display: none !important; }
    .rc-modal {
      width: 100%; max-width: 780px; max-height: 86vh;
      background: #fff; color: #0f172a; border-radius: 14px;
      box-shadow: 0 24px 64px rgba(15, 23, 42, 0.35);
      display: flex; flex-direction: column; overflow: hidden;
      font-size: 13px; line-height: 1.5;
    }
    .rc-head {
      padding: 14px 18px; border-bottom: 1px solid #e2e8f0;
      display: flex; align-items: center; justify-content: space-between; gap: 10px;
      background: #f8fafc; flex-shrink: 0;
    }
    .rc-title-wrap { display: flex; align-items: center; gap: 8px; min-width: 0; flex-wrap: wrap; }
    .rc-dot { width: 10px; height: 10px; border-radius: 50%; background: #e60026; flex-shrink: 0; }
    .rc-title { font-size: 15px; font-weight: 700; color: #0f172a; margin: 0; }
    .rc-ver {
      font-size: 11px; color: #475569; background: #e2e8f0; padding: 2px 8px;
      border-radius: 999px; font-weight: 600; border: none; cursor: pointer; font-family: inherit;
      transition: background 0.12s, color 0.12s;
    }
    .rc-ver:hover { background: #cbd5e1; color: #0f172a; }
    .rc-ver.has-update { background: #fee2e2; color: #b91c1c; }
    .rc-ver.has-update:hover { background: #fecaca; }
    .rc-update-banner {
      padding: 8px 18px; background: #fef2f2; border-bottom: 1px solid #fecaca; color: #991b1b;
      display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap;
      font-size: 12.5px; font-weight: 600; flex-shrink: 0;
    }
    .rc-update-banner.hidden { display: none !important; }
    .rc-drawer {
      padding: 12px 18px; border-bottom: 1px solid #e2e8f0; background: #f8fafc;
      display: flex; flex-direction: column; gap: 8px; font-size: 12.5px; flex-shrink: 0;
    }
    .rc-drawer.hidden { display: none !important; }
    .rc-drawer-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .rc-input {
      flex: 1; min-width: 140px; padding: 5px 9px; border-radius: 7px;
      border: 1px solid #cbd5e1; background: #fff; color: #0f172a;
      font-size: 12.5px; font-family: inherit; outline: none;
    }
    .rc-input:focus { border-color: #e60026; box-shadow: 0 0 0 2px rgba(230, 0, 38, 0.12); }
    .rc-hint { font-size: 11.5px; color: #64748b; line-height: 1.5; }
    .rc-hint a { color: #1d4ed8; text-decoration: none; }
    .rc-hint a:hover { text-decoration: underline; }
    .rc-head-actions { display: flex; align-items: center; gap: 6px; flex-shrink: 0; }
    .rc-body { padding: 16px 18px; flex: 1 1 auto; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 12px; }
    .rc-body > * { flex-shrink: 0; }
    .rc-source-box {
      padding: 10px 12px; border-radius: 9px; background: #f8fafc; border: 1px solid #e2e8f0;
      display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap;
      flex-shrink: 0;
    }
    .rc-source-meta { min-width: 0; }
    .rc-source-name { font-size: 14px; font-weight: 700; color: #0f172a; word-break: break-word; }
    .rc-source-sub { font-size: 12px; color: #475569; margin-top: 2px; }

    .rc-btn {
      display: inline-flex; align-items: center; justify-content: center; gap: 4px;
      padding: 5px 11px; border-radius: 7px; border: 1px solid #cbd5e1;
      background: #fff; color: #1e293b; font-size: 12px; font-weight: 600;
      cursor: pointer; text-decoration: none; white-space: nowrap; font-family: inherit;
      transition: background 0.12s, border-color 0.12s, color 0.12s;
    }
    .rc-btn:hover { background: #f1f5f9; border-color: #94a3b8; }
    .rc-btn-primary { background: #e60026; border-color: #e60026; color: #fff; }
    .rc-btn-primary:hover { background: #c50021; border-color: #c50021; color: #fff; }
    .rc-btn-client { background: #0f172a; border-color: #0f172a; color: #fff; }
    .rc-btn-client:hover { background: #1e293b; border-color: #1e293b; color: #fff; }
    .rc-btn-upload { background: #16a34a; border-color: #16a34a; color: #fff; }
    .rc-btn-upload:hover { background: #15803d; border-color: #15803d; color: #fff; }
    .rc-btn-switcher { background: #fffbeb; border-color: #f59e0b; color: #b45309; }
    .rc-btn-switcher:hover { background: #fef3c7; border-color: #d97706; color: #92400e; }
    .rc-btn-active { background: #fef2f2; border-color: #fca5a5; color: #dc2626; }
    .rc-btn-active:hover { background: #fee2e2; border-color: #f87171; color: #b91c1c; }
    .rc-btn-followed { background: #eff6ff; border-color: #93c5fd; color: #1d4ed8; }
    .rc-btn-followed:hover { background: #dbeafe; border-color: #60a5fa; color: #1e40af; }
    .rc-btn:disabled { opacity: 0.55; cursor: not-allowed; }
    .rc-btn-xs { padding: 2px 7px; font-size: 11px; }

    .rc-toast {
      padding: 8px 18px; border-top: 1px solid #e2e8f0; background: #f0fdf4; color: #166534;
      font-size: 12px; font-weight: 600; display: flex; align-items: center; justify-content: space-between; gap: 8px;
      flex-shrink: 0;
    }
    .rc-toast.warn { background: #fffbeb; color: #92400e; }
    .rc-toast.err { background: #fef2f2; color: #991b1b; }
    .rc-toast.hidden { display: none !important; }
    .rc-toast a { color: #1d4ed8; text-decoration: underline; margin-left: 6px; }

    .rc-playlist-list {
      max-height: 240px; overflow-y: auto; display: flex; flex-direction: column; gap: 6px;
    }
    .rc-playlist-row {
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
      padding: 7px 10px; border: 1px solid #e2e8f0; border-radius: 8px; background: #fff;
      cursor: pointer; text-align: left; font-family: inherit; font-size: 12.5px; color: #0f172a;
      flex-shrink: 0;
    }
    .rc-playlist-row:hover { border-color: #e60026; background: #fff5f5; }
    .rc-playlist-meta { font-size: 11px; color: #64748b; }

    .rc-status-banner {
      padding: 12px 14px; border-radius: 9px; font-size: 13px; line-height: 1.55;
      display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap;
      flex-shrink: 0;
    }
    .rc-status-loading { background: #eff6ff; border: 1px solid #bfdbfe; color: #1d4ed8; }
    .rc-status-notfound { background: #fef2f2; border: 1px solid #fecaca; color: #991b1b; }
    .rc-status-ambiguous { background: #fffbeb; border: 1px solid #fde68a; color: #92400e; }

    .rc-card {
      border: 1px solid #e2e8f0; border-radius: 10px; background: #fff;
      overflow: hidden; box-shadow: 0 1px 4px rgba(15, 23, 42, 0.05);
      flex-shrink: 0;
    }
    .rc-card.level-exact { border-color: #86efac; }
    .rc-card.level-reissue { border-color: #93c5fd; }
    .rc-card-main { padding: 12px 14px; display: flex; gap: 12px; align-items: flex-start; }
    .rc-cover {
      width: 72px; height: 72px; border-radius: 8px; object-fit: cover;
      background: #e2e8f0; flex-shrink: 0; border: 1px solid #e2e8f0;
    }
    .rc-card-info { flex: 1; min-width: 0; }
    .rc-card-title-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    .rc-card-title { font-size: 14.5px; font-weight: 700; color: #0f172a; word-break: break-word; }
    .rc-card-sub { font-size: 12px; color: #475569; margin-top: 3px; display: flex; flex-wrap: wrap; gap: 6px 10px; }
    .rc-badges { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 6px; }
    .rc-pill {
      display: inline-flex; align-items: center; padding: 1px 7px; border-radius: 999px;
      font-size: 11px; font-weight: 700; line-height: 1.45; border: 1px solid transparent;
    }
    .rc-pill-green { background: #ecfdf3; color: #15803d; border-color: #86efac; }
    .rc-pill-blue { background: #eff6ff; color: #1d4ed8; border-color: #bfdbfe; }
    .rc-pill-amber { background: #fffbeb; color: #b45309; border-color: #fcd34d; }
    .rc-pill-red { background: #fef2f2; color: #b91c1c; border-color: #fecaca; }
    .rc-pill-slate { background: #f1f5f9; color: #475569; border-color: #cbd5e1; }
    .rc-pill-purple { background: #f5f3ff; color: #6d28d9; border-color: #c4b5fd; }
    .rc-card-actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 9px; }

    .rc-tracks-wrap {
      border-top: 1px solid #e2e8f0; background: #f8fafc; padding: 10px 14px;
    }
    .rc-tracks-wrap.hidden { display: none !important; }
    .rc-tracks-table { width: 100%; border-collapse: collapse; font-size: 12px; }
    .rc-tracks-table th {
      text-align: left; padding: 5px 6px; color: #64748b; font-weight: 600;
      border-bottom: 1px solid #e2e8f0; white-space: nowrap;
    }
    .rc-tracks-table td {
      padding: 5px 6px; border-bottom: 1px solid #eef2f6; vertical-align: middle; word-break: break-word;
    }
    .rc-tracks-table tr:last-child td { border-bottom: none; }
    .rc-tracks-table a { color: #1d4ed8; text-decoration: none; }
    .rc-tracks-table a:hover { text-decoration: underline; }
    .rc-missing { color: #94a3b8; font-style: italic; }

    .rc-foot {
      padding: 10px 18px; border-top: 1px solid #e2e8f0; background: #f8fafc;
      display: flex; align-items: center; justify-content: flex-end; gap: 8px; flex-wrap: wrap;
      font-size: 11.5px; color: #64748b; flex-shrink: 0;
    }

    .rc-confirm-backdrop {
      position: fixed; inset: 0; z-index: 2147483200;
      background: rgba(15, 23, 42, 0.52);
      display: flex; align-items: center; justify-content: center; padding: 20px;
    }
    .rc-confirm-backdrop.hidden { display: none !important; }
    .rc-confirm-box {
      width: 100%; max-width: 410px; background: #fff; color: #0f172a;
      border-radius: 12px; padding: 18px 20px;
      box-shadow: 0 20px 50px rgba(15, 23, 42, 0.35);
      display: flex; flex-direction: column; gap: 12px;
      font-size: 13px; line-height: 1.55;
    }
    .rc-confirm-title { font-size: 15px; font-weight: 700; color: #0f172a; margin: 0; }
    .rc-confirm-msg { color: #334155; }
    .rc-confirm-check {
      display: inline-flex; align-items: center; gap: 6px;
      font-size: 12.5px; color: #475569; cursor: pointer; user-select: none;
    }
    .rc-confirm-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 2px; }
  `;

  let modalHost = null;
  let modalShadow = null;
  let triggerHost = null;
  let currentUrlKey = "";
  let lastPageInfo = null;
  let lastResult = null;
  let isChecking = false;
  let checkerSettings = loadCheckerSettings();
  let collectedAlbumIds = loadIdSet(COLLECTED_KEY);
  let followedArtistIds = loadIdSet(FOLLOWED_KEY);
  let toastTimer = null;
  let pendingPlaylistTarget = null; // { title, trackIds }
  let availableUpdateVersion = "";
  let updateBannerDismissed = false;
  let verResetTimer = null;
  let sessionUpdateChecked = false;
  let inFlightUpdateCheck = null;

  function loadUpdateCache() {
    try {
      const raw = typeof GM_getValue === "function" ? GM_getValue(UPDATE_CACHE_KEY, "") : "";
      const parsed = raw ? (typeof raw === "string" ? JSON.parse(raw) : raw) : {};
      return {
        ts: Number((parsed && parsed.ts) || 0),
        latestVer: String((parsed && parsed.latestVer) || "").trim(),
      };
    } catch (_) {
      return { ts: 0, latestVer: "" };
    }
  }

  function saveUpdateCache(latestVer) {
    try {
      if (typeof GM_setValue === "function") {
        GM_setValue(UPDATE_CACHE_KEY, JSON.stringify({ ts: Date.now(), latestVer: String(latestVer || "").trim() }));
      }
    } catch (_) {}
  }

  function refreshTriggerUpdateBadge() {
    if (!triggerHost || !triggerHost.shadowRoot) return;
    const btn = triggerHost.shadowRoot.querySelector(".rc-trigger-btn");
    if (!btn) return;
    if (availableUpdateVersion) {
      btn.textContent = "🔍 检测网易云资源 · 有新版";
      btn.title = `发现新版本 v${availableUpdateVersion}，点击查看并更新`;
    } else {
      btn.textContent = "🔍 检测网易云资源";
      btn.title = "检测当前专辑在网易云音乐的收录与可听状态";
    }
  }

  function refreshVerBadge(tempText = "") {
    refreshTriggerUpdateBadge();
    if (!modalShadow) return;
    const btn = modalShadow.getElementById("rcVerBtn");
    if (!btn) return;
    if (tempText) {
      btn.textContent = tempText;
      return;
    }
    if (availableUpdateVersion) {
      btn.textContent = `v${CHECKER_VERSION} · 有新版`;
      btn.classList.add("has-update");
      btn.title = `发现新版本 v${availableUpdateVersion}，点击更新`;
    } else {
      btn.textContent = `v${CHECKER_VERSION}`;
      btn.classList.remove("has-update");
      btn.title = "点击检查脚本更新";
    }
  }

  function showUpdateBanner(latestVer, openedInstall = false) {
    if (!modalShadow) return;
    const banner = modalShadow.getElementById("rcUpdateBanner");
    const txt = modalShadow.getElementById("rcUpdateText");
    const refreshBtn = modalShadow.getElementById("rcBtnRefreshPage");
    if (!banner || !txt) return;
    banner.classList.remove("hidden");
    if (openedInstall) {
      txt.textContent = `已打开 v${latestVer} 更新页，在篡改猴确认更新后点击右侧刷新页面生效`;
      if (refreshBtn) refreshBtn.classList.remove("hidden");
    } else {
      txt.textContent = `🎉 发现新版本 v${latestVer}（当前 v${CHECKER_VERSION}）`;
      if (refreshBtn) refreshBtn.classList.add("hidden");
    }
  }

  async function checkForCheckerUpdate(manual = false, background = false) {
    // Immediately reflect any already-cached newer version across tabs
    const cached = loadUpdateCache();
    if (cached.latestVer && compareSemver(cached.latestVer, CHECKER_VERSION) > 0) {
      availableUpdateVersion = cached.latestVer;
      refreshVerBadge();
      if (!background && (manual || !updateBannerDismissed)) {
        showUpdateBanner(cached.latestVer, false);
      }
    }

    if (!manual) {
      if (background) {
        if (cached.ts && Date.now() - cached.ts < BG_UPDATE_CHECK_COOLDOWN_MS) return;
      } else if (sessionUpdateChecked) {
        return;
      }
    } else {
      refreshVerBadge("检查更新中...");
    }

    if (inFlightUpdateCheck && !manual) return inFlightUpdateCheck;

    const run = (async () => {
      try {
        const resp = await gmRequest(`${CHECKER_UPDATE_URL}?t=${Date.now()}`, {
          method: "GET",
          anonymous: true,
          timeout: 8000,
        });
        if (!resp || resp.status !== 200) throw new Error(`HTTP ${resp ? resp.status : "error"}`);
        const m = String(resp.text || "").slice(0, 4096).match(/\/\/\s*@version\s+([0-9]+(?:\.[0-9]+)*)/);
        const remoteVer = m ? m[1].trim() : "";
        if (remoteVer) {
          sessionUpdateChecked = true;
          saveUpdateCache(remoteVer);
        }
        if (remoteVer && compareSemver(remoteVer, CHECKER_VERSION) > 0) {
          availableUpdateVersion = remoteVer;
          refreshVerBadge();
          if (!background && (manual || !updateBannerDismissed)) {
            showUpdateBanner(remoteVer, false);
          }
        } else {
          availableUpdateVersion = "";
          if (manual) {
            refreshVerBadge(`v${CHECKER_VERSION} · 已最新`);
            clearTimeout(verResetTimer);
            verResetTimer = setTimeout(() => refreshVerBadge(), 2500);
          } else {
            refreshVerBadge();
          }
        }
      } catch (_) {
        if (manual) {
          refreshVerBadge("检查失败");
          clearTimeout(verResetTimer);
          verResetTimer = setTimeout(() => refreshVerBadge(), 2500);
        }
      } finally {
        inFlightUpdateCheck = null;
      }
    })();

    if (!manual) inFlightUpdateCheck = run;
    return run;
  }

  function ensureModalMounted() {
    if (modalHost && modalHost.isConnected) return;
    modalHost = document.createElement("div");
    modalHost.id = "ncm-resource-checker-modal-host";
    document.body.appendChild(modalHost);
    modalShadow = modalHost.attachShadow({ mode: "open" });

    const style = document.createElement("style");
    style.textContent = CHECKER_CSS;
    modalShadow.appendChild(style);

    const wrap = document.createElement("div");
    wrap.innerHTML = `
      <div id="rcBackdrop" class="rc-backdrop hidden">
        <div class="rc-modal" role="dialog" aria-label="网易云音乐资源检测结果">
          <div class="rc-head">
            <div class="rc-title-wrap">
              <span class="rc-dot"></span>
              <h3 class="rc-title">网易云音乐资源检测</h3>
              <button type="button" id="rcVerBtn" class="rc-ver" title="点击检查脚本更新">v${CHECKER_VERSION}</button>
            </div>
            <div class="rc-head-actions">
              <button type="button" id="rcBtnManualToggle" class="rc-btn rc-btn-xs">🔎 手动查</button>
              <button type="button" id="rcBtnSettings" class="rc-btn rc-btn-xs">⚙️ 设置</button>
              <button type="button" id="rcBtnRecheck" class="rc-btn rc-btn-xs">🔄 重新检测</button>
              <button type="button" id="rcBtnClose" class="rc-btn rc-btn-xs">✕ 关闭</button>
            </div>
          </div>
          <div id="rcUpdateBanner" class="rc-update-banner hidden">
            <span id="rcUpdateText"></span>
            <div style="display:flex;gap:6px;align-items:center;">
              <button type="button" id="rcBtnRefreshPage" class="rc-btn rc-btn-upload rc-btn-xs hidden">🔄 刷新页面</button>
              <button type="button" id="rcBtnDoUpdate" class="rc-btn rc-btn-primary rc-btn-xs">⬆️ 立即更新</button>
              <button type="button" id="rcBtnDismissUpdate" class="rc-btn rc-btn-xs">收起</button>
            </div>
          </div>
          <div id="rcManualDrawer" class="rc-drawer hidden">
            <div class="rc-drawer-row">
              <input type="text" id="rcManualAlbum" class="rc-input" placeholder="输入专辑名（必填）" />
              <input type="text" id="rcManualArtist" class="rc-input" placeholder="输入艺人名（可选）" />
              <button type="button" id="rcBtnManualSearch" class="rc-btn rc-btn-primary">查询网易云</button>
            </div>
          </div>
          <div id="rcSettingsDrawer" class="rc-drawer hidden">
            <div class="rc-drawer-row" style="justify-content:space-between;">
              <strong>Discogs Personal Access Token（可选）</strong>
              <span class="rc-hint"><a href="https://www.discogs.com/settings/developers" target="_blank" rel="noopener">获取免费 Token ↗</a></span>
            </div>
            <div class="rc-drawer-row">
              <input type="password" id="rcInputDiscogsToken" class="rc-input" autocomplete="new-password" spellcheck="false" placeholder="可选：留空不影响常规检测" />
              <button type="button" id="rcBtnToggleToken" class="rc-btn rc-btn-xs" title="显示 / 隐藏 Token">👁</button>
              <button type="button" id="rcBtnSaveSettings" class="rc-btn rc-btn-primary rc-btn-xs">💾 保存</button>
            </div>
            <div id="rcSettingsMsg" class="rc-hint">常规检测直接读取当前网页内容，无需配置 Token；仅在 Discogs 页面常规检索未命中时，用于补充查询艺人化名与成员列表。</div>
            <label class="rc-confirm-check" style="margin-top:2px;">
              <input type="checkbox" id="rcChkSkipPlayConfirm" />
              <span>点击「客户端直接播放」时跳过替换播放列表的确认提示</span>
            </label>
            <div style="display:flex;flex-wrap:wrap;gap:12px;margin-top:2px;">
              <label class="rc-confirm-check" title="未装上传助手时默认隐藏；访问过网易云上传页后会自动启用，也可在此手动开关">
                <input type="checkbox" id="rcChkShowUploadBtn" />
                <span>无音源时显示「去上传助手上传」</span>
              </label>
              <label class="rc-confirm-check" title="未装换源助手时默认隐藏；访问过网易云资料修改页后会自动启用，也可在此手动开关">
                <input type="checkbox" id="rcChkShowSwitcherBtn" />
                <span>已收录卡片显示「去换源/改资料」</span>
              </label>
            </div>
            <div class="rc-drawer-row" style="justify-content:space-between;padding-top:6px;border-top:1px solid #e2e8f0;">
              <span id="rcCacheHealthText" class="rc-hint">搜索缓存：-</span>
              <button type="button" id="rcBtnClearCache" class="rc-btn rc-btn-xs">🗑️ 清空搜索缓存</button>
            </div>
          </div>
          <div id="rcBody" class="rc-body"></div>
          <div id="rcToast" class="rc-toast hidden">
            <span id="rcToastText"></span>
            <button type="button" id="rcBtnCloseToast" class="rc-btn rc-btn-xs">✕</button>
          </div>
          <div id="rcFoot" class="rc-foot">
            <div id="rcFootActions" style="display:flex;gap:6px;align-items:center;"></div>
          </div>
        </div>
      </div>
      <div id="rcPlaylistBackdrop" class="rc-confirm-backdrop hidden">
        <div class="rc-confirm-box" style="max-width:440px;" role="dialog" aria-label="加入网易云歌单">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
            <h4 class="rc-confirm-title" id="rcPlaylistTitle">加入网易云歌单</h4>
            <button type="button" id="rcBtnClosePlaylist" class="rc-btn rc-btn-xs">✕</button>
          </div>
          <div id="rcPlaylistHint" class="rc-hint">正在读取你创建的网易云歌单...</div>
          <div id="rcPlaylistList" class="rc-playlist-list"></div>
          <div class="rc-drawer-row" style="padding-top:6px;border-top:1px solid #e2e8f0;">
            <input type="text" id="rcNewPlaylistName" class="rc-input" placeholder="或输入名称新建私密歌单..." />
            <button type="button" id="rcBtnCreatePlaylist" class="rc-btn rc-btn-primary rc-btn-xs">＋ 新建并加入</button>
          </div>
        </div>
      </div>
      <div id="rcConfirmBackdrop" class="rc-confirm-backdrop hidden">
        <div class="rc-confirm-box" role="alertdialog" aria-label="客户端直接播放提示">
          <h4 class="rc-confirm-title">⚠️ 客户端直接播放提示</h4>
          <div class="rc-confirm-msg">唤起网易云桌面客户端将<strong>直接开始播放并顶掉你当前的播放列表</strong>（无法仅跳转到专辑页）。确定继续吗？</div>
          <label class="rc-confirm-check">
            <input type="checkbox" id="rcConfirmDontAsk" />
            <span>以后忽略此提示</span>
          </label>
          <div class="rc-confirm-actions">
            <button type="button" id="rcBtnConfirmCancel" class="rc-btn">取消</button>
            <button type="button" id="rcBtnConfirmOk" class="rc-btn rc-btn-client">继续播放</button>
          </div>
        </div>
      </div>`;
    modalShadow.appendChild(wrap);

    const backdrop = modalShadow.getElementById("rcBackdrop");
    let downOnBackdrop = false;
    backdrop.addEventListener("mousedown", (e) => { downOnBackdrop = e.target === backdrop; });
    backdrop.addEventListener("click", (e) => {
      if (downOnBackdrop && e.target === backdrop) closeModal();
      downOnBackdrop = false;
    });
    modalShadow.getElementById("rcBtnClose").addEventListener("click", closeModal);
    modalShadow.getElementById("rcBtnRecheck").addEventListener("click", () => startDetection(true));

    modalShadow.getElementById("rcVerBtn").addEventListener("click", () => {
      if (availableUpdateVersion) {
        window.open(CHECKER_UPDATE_URL, "_blank", "noopener");
        showUpdateBanner(availableUpdateVersion, true);
      } else {
        checkForCheckerUpdate(true);
      }
    });
    modalShadow.getElementById("rcBtnDoUpdate").addEventListener("click", () => {
      window.open(CHECKER_UPDATE_URL, "_blank", "noopener");
      if (availableUpdateVersion) showUpdateBanner(availableUpdateVersion, true);
    });
    modalShadow.getElementById("rcBtnRefreshPage").addEventListener("click", () => location.reload());
    modalShadow.getElementById("rcBtnDismissUpdate").addEventListener("click", () => {
      updateBannerDismissed = true;
      modalShadow.getElementById("rcUpdateBanner").classList.add("hidden");
    });

    const settingsDrawer = modalShadow.getElementById("rcSettingsDrawer");
    const manualDrawer = modalShadow.getElementById("rcManualDrawer");
    const tokenInput = modalShadow.getElementById("rcInputDiscogsToken");
    const skipConfirmChk = modalShadow.getElementById("rcChkSkipPlayConfirm");
    const showUploadChk = modalShadow.getElementById("rcChkShowUploadBtn");
    const showSwitcherChk = modalShadow.getElementById("rcChkShowSwitcherBtn");
    const settingsMsg = modalShadow.getElementById("rcSettingsMsg");
    const cacheHealthEl = modalShadow.getElementById("rcCacheHealthText");
    const toastBar = modalShadow.getElementById("rcToast");
    const toastText = modalShadow.getElementById("rcToastText");

    const showToast = (msg, tone = "ok", withLoginLink = false) => {
      if (!toastBar || !toastText) return;
      toastBar.className = `rc-toast${tone === "warn" ? " warn" : tone === "err" ? " err" : ""}`;
      toastText.innerHTML =
        escapeHtml(msg) +
        (withLoginLink
          ? `<a href="https://music.163.com/" target="_blank" rel="noopener">去登录网易云网页版 ↗</a>`
          : "");
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => toastBar.classList.add("hidden"), withLoginLink ? 9000 : 4500);
    };
    modalHost._showToast = showToast;
    modalShadow.getElementById("rcBtnCloseToast").addEventListener("click", () => toastBar.classList.add("hidden"));

    const refreshCacheHealthUi = () => {
      if (!cacheHealthEl || typeof engine.getSearchHealth !== "function") return;
      const h = engine.getSearchHealth();
      cacheHealthEl.textContent =
        h.cooldownRemainingSec > 0
          ? `本地缓存 ${h.cacheEntries} 条 · 当前风控冷却剩余 ${h.cooldownRemainingSec} 秒`
          : `本地缓存 ${h.cacheEntries} 条（命中 ${h.stats.cacheHits} 次）`;
    };

    modalShadow.getElementById("rcBtnClearCache").addEventListener("click", () => {
      if (typeof engine.clearSearchCache === "function") engine.clearSearchCache();
      lastResult = null;
      refreshCacheHealthUi();
      showToast("已清空本地搜索缓存并重置冷却状态", "ok");
    });

    modalShadow.getElementById("rcBtnSettings").addEventListener("click", () => {
      const willOpen = settingsDrawer.classList.contains("hidden");
      manualDrawer.classList.add("hidden");
      settingsDrawer.classList.toggle("hidden", !willOpen);
      if (willOpen) {
        checkerSettings = loadCheckerSettings();
        tokenInput.value = checkerSettings.discogsToken || "";
        tokenInput.type = "password";
        if (skipConfirmChk) skipConfirmChk.checked = !!checkerSettings.skipClientPlayConfirm;
        if (showUploadChk) showUploadChk.checked = isUploadHelperInstalled();
        if (showSwitcherChk) showSwitcherChk.checked = isSourceSwitcherInstalled();
        refreshCacheHealthUi();
      }
    });
    modalShadow.getElementById("rcBtnToggleToken").addEventListener("click", () => {
      tokenInput.type = tokenInput.type === "password" ? "text" : "password";
    });
    modalShadow.getElementById("rcBtnSaveSettings").addEventListener("click", () => {
      checkerSettings = saveCheckerSettings({
        discogsToken: tokenInput.value,
        skipClientPlayConfirm: !!(skipConfirmChk && skipConfirmChk.checked),
      });
      settingsMsg.textContent = checkerSettings.discogsToken
        ? "✅ 已保存设置（仅保存在资源检测助手本地配置中）"
        : "✅ 已保存设置（已清除 Discogs Token）";
      settingsMsg.style.color = "#15803d";
    });
    if (skipConfirmChk) {
      skipConfirmChk.addEventListener("change", () => {
        checkerSettings = saveCheckerSettings({ skipClientPlayConfirm: !!skipConfirmChk.checked });
      });
    }
    if (showUploadChk) {
      showUploadChk.addEventListener("change", () => {
        checkerSettings = saveCheckerSettings({ showUploadBtn: !!showUploadChk.checked });
        if (lastPageInfo && lastResult && !isChecking) renderModalContent(lastPageInfo, { loading: false, result: lastResult });
      });
    }
    if (showSwitcherChk) {
      showSwitcherChk.addEventListener("change", () => {
        checkerSettings = saveCheckerSettings({ showSwitcherBtn: !!showSwitcherChk.checked });
        if (lastPageInfo && lastResult && !isChecking) renderModalContent(lastPageInfo, { loading: false, result: lastResult });
      });
    }

    const confirmBackdrop = modalShadow.getElementById("rcConfirmBackdrop");
    const confirmDontAsk = modalShadow.getElementById("rcConfirmDontAsk");
    let pendingOrpheusUrl = "";
    const closePlayConfirm = () => {
      pendingOrpheusUrl = "";
      if (confirmBackdrop) confirmBackdrop.classList.add("hidden");
    };
    const openPlayConfirm = (url) => {
      if (!url) return;
      checkerSettings = loadCheckerSettings();
      if (checkerSettings.skipClientPlayConfirm) {
        window.location.href = url;
        return;
      }
      pendingOrpheusUrl = url;
      if (confirmDontAsk) confirmDontAsk.checked = false;
      if (confirmBackdrop) confirmBackdrop.classList.remove("hidden");
    };
    modalShadow.getElementById("rcBtnConfirmCancel").addEventListener("click", closePlayConfirm);
    modalShadow.getElementById("rcBtnConfirmOk").addEventListener("click", () => {
      const url = pendingOrpheusUrl;
      if (confirmDontAsk && confirmDontAsk.checked) {
        checkerSettings = saveCheckerSettings({ skipClientPlayConfirm: true });
        if (skipConfirmChk) skipConfirmChk.checked = true;
      }
      closePlayConfirm();
      if (url) window.location.href = url;
    });
    confirmBackdrop.addEventListener("click", (e) => {
      if (e.target === confirmBackdrop) closePlayConfirm();
    });
    modalHost._openPlayConfirm = openPlayConfirm;

    // Playlist Picker Modal
    const plBackdrop = modalShadow.getElementById("rcPlaylistBackdrop");
    const plTitleEl = modalShadow.getElementById("rcPlaylistTitle");
    const plHintEl = modalShadow.getElementById("rcPlaylistHint");
    const plListEl = modalShadow.getElementById("rcPlaylistList");
    const plNewInp = modalShadow.getElementById("rcNewPlaylistName");
    const plCreateBtn = modalShadow.getElementById("rcBtnCreatePlaylist");

    const closePlaylistPicker = () => {
      pendingPlaylistTarget = null;
      if (plBackdrop) plBackdrop.classList.add("hidden");
    };
    const commitAddToPlaylist = async (playlistId, playlistName) => {
      if (!pendingPlaylistTarget || !pendingPlaylistTarget.trackIds.length) return;
      plHintEl.textContent = `正在加入歌单「${playlistName}」...`;
      const r = await engine.addTracksToPlaylist(playlistId, pendingPlaylistTarget.trackIds);
      if (!r.ok) {
        if (r.needLogin) {
          closePlaylistPicker();
          showToast(r.message, "warn", true);
        } else {
          plHintEl.textContent = `❌ ${r.message || "加入失败"}`;
        }
        return;
      }
      closePlaylistPicker();
      const summary =
        r.added > 0
          ? `✅ 已加入歌单「${r.playlistName || playlistName}」（新增 ${r.added} 首${r.skipped ? `，跳过 ${r.skipped} 首已存在` : ""}）`
          : `ℹ️ 「${r.playlistName || playlistName}」中已包含全部 ${r.skipped} 首曲目`;
      showToast(summary, "ok");
    };
    const openPlaylistPicker = async (title, trackIds) => {
      const ids = Array.from(new Set((trackIds || []).filter((x) => /^\d+$/.test(String(x || "")))));
      if (!ids.length) {
        showToast("没有可加入歌单的曲目", "warn");
        return;
      }
      pendingPlaylistTarget = { title, trackIds: ids };
      plTitleEl.textContent = `加入歌单：${title}（${ids.length} 首）`;
      plHintEl.textContent = "正在读取你创建的网易云歌单...";
      plListEl.innerHTML = "";
      plNewInp.value = "";
      plBackdrop.classList.remove("hidden");

      const res = await engine.getUserOwnedPlaylists();
      if (!res.ok) {
        if (res.needLogin) {
          plHintEl.innerHTML = `⚠️ ${escapeHtml(res.message)} <a href="https://music.163.com/" target="_blank" rel="noopener">去登录网易云网页版 ↗</a>`;
        } else {
          plHintEl.textContent = `❌ ${res.message || "读取歌单失败"}`;
        }
        return;
      }
      plHintEl.textContent = `已连接网易云账号：${res.account.nickname}（点击下方歌单直接加入）`;
      if (!res.playlists.length) {
        plListEl.innerHTML = `<div class="rc-hint">暂未找到你创建的歌单，可在下方直接新建私密歌单。</div>`;
        return;
      }
      plListEl.innerHTML = res.playlists
        .map(
          (pl) => `<button type="button" class="rc-playlist-row" data-pl-id="${escapeHtml(pl.id)}" data-pl-name="${escapeHtml(pl.name)}">
            <span>${escapeHtml(pl.name)}${pl.isPrivate ? " 🔒" : ""}</span>
            <span class="rc-playlist-meta">${pl.trackCount} 首</span>
          </button>`
        )
        .join("");
      plListEl.querySelectorAll(".rc-playlist-row").forEach((btn) => {
        btn.addEventListener("click", () => commitAddToPlaylist(btn.dataset.plId, btn.dataset.plName));
      });
    };
    modalHost._openPlaylistPicker = openPlaylistPicker;
    modalShadow.getElementById("rcBtnClosePlaylist").addEventListener("click", closePlaylistPicker);
    plBackdrop.addEventListener("click", (e) => {
      if (e.target === plBackdrop) closePlaylistPicker();
    });
    plCreateBtn.addEventListener("click", async () => {
      const name = String(plNewInp.value || "").trim();
      if (!name) return;
      plCreateBtn.disabled = true;
      try {
        const cr = await engine.createPrivatePlaylist(name);
        if (!cr.ok) {
          plHintEl.textContent = `❌ ${cr.message || "新建歌单失败"}`;
          return;
        }
        await commitAddToPlaylist(cr.playlist.id, cr.playlist.name);
      } finally {
        plCreateBtn.disabled = false;
      }
    });

    const runManualSearch = () => {
      const alb = String(modalShadow.getElementById("rcManualAlbum").value || "").trim();
      const art = String(modalShadow.getElementById("rcManualArtist").value || "").trim();
      if (!alb) return;
      startManualDetection(alb, art);
    };
    modalShadow.getElementById("rcBtnManualToggle").addEventListener("click", () => {
      const willOpen = manualDrawer.classList.contains("hidden");
      settingsDrawer.classList.add("hidden");
      manualDrawer.classList.toggle("hidden", !willOpen);
      if (willOpen) {
        const albEl = modalShadow.getElementById("rcManualAlbum");
        const artEl = modalShadow.getElementById("rcManualArtist");
        if (!albEl.value && lastPageInfo && lastPageInfo.album) albEl.value = lastPageInfo.album;
        if (!artEl.value && lastPageInfo && lastPageInfo.artists && lastPageInfo.artists[0]) {
          artEl.value = lastPageInfo.artists[0];
        }
        albEl.focus();
      }
    });
    modalShadow.getElementById("rcBtnManualSearch").addEventListener("click", runManualSearch);
    modalShadow.getElementById("rcManualAlbum").addEventListener("keydown", (e) => {
      if (e.key === "Enter") runManualSearch();
    });
    modalShadow.getElementById("rcManualArtist").addEventListener("keydown", (e) => {
      if (e.key === "Enter") runManualSearch();
    });

    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        if (plBackdrop && !plBackdrop.classList.contains("hidden")) {
          closePlaylistPicker();
          return;
        }
        if (confirmBackdrop && !confirmBackdrop.classList.contains("hidden")) {
          closePlayConfirm();
          return;
        }
        if (backdrop && !backdrop.classList.contains("hidden")) closeModal();
      }
    });
  }

  function closeModal() {
    if (!modalShadow) return;
    const bd = modalShadow.getElementById("rcBackdrop");
    if (bd) bd.classList.add("hidden");
  }

  function openModal() {
    ensureModalMounted();
    modalShadow.getElementById("rcBackdrop").classList.remove("hidden");
  }

  function renderPlayabilityPill(p) {
    if (!p) return "";
    if (p.overallStatus === "free") return `<span class="rc-pill rc-pill-green">🟢 ${escapeHtml(p.overallLabel)}</span>`;
    if (p.overallStatus === "vip") return `<span class="rc-pill rc-pill-amber">🟡 ${escapeHtml(p.overallLabel)}</span>`;
    if (p.overallStatus === "partial") return `<span class="rc-pill rc-pill-amber">🟠 ${escapeHtml(p.overallLabel)}</span>`;
    if (p.overallStatus === "paid") return `<span class="rc-pill rc-pill-amber">💰 ${escapeHtml(p.overallLabel)}</span>`;
    return `<span class="rc-pill rc-pill-red">⚫ ${escapeHtml(p.overallLabel)}</span>`;
  }

  function renderTrackStatusBadge(playability) {
    if (!playability) return `<span class="rc-pill rc-pill-slate">-</span>`;
    if (playability.status === "free") return `<span class="rc-pill rc-pill-green">免费</span>`;
    if (playability.status === "vip_sq") return `<span class="rc-pill rc-pill-green">免费/VIP无损</span>`;
    if (playability.status === "vip") return `<span class="rc-pill rc-pill-amber">VIP</span>`;
    if (playability.status === "paid") return `<span class="rc-pill rc-pill-amber">数字专辑</span>`;
    return `<span class="rc-pill rc-pill-red">灰歌</span>`;
  }

  function renderTrackQualityBadge(playability) {
    if (!playability || playability.status === "grey" || !playability.quality || playability.quality === "无音源") {
      return `<span style="color:#94a3b8">-</span>`;
    }
    const q = playability.quality;
    let cls = "rc-pill-slate";
    if (q === "超清母带" || q === "沉浸环绕" || q === "Hi-Res") cls = "rc-pill-purple";
    else if (q === "SQ 无损") cls = "rc-pill-green";
    else if (q === "HQ 320k") cls = "rc-pill-blue";
    return `<span class="rc-pill ${cls}">${escapeHtml(q)}</span>`;
  }

  function shouldShowUploadButton(stateObj) {
    if (!isUploadHelperInstalled()) return false;
    if (!stateObj || stateObj.loading || stateObj.error || !stateObj.result) return false;
    const matches = Array.isArray(stateObj.result.matches) ? stateObj.result.matches : [];
    if (!matches.length) return true;
    // Show upload button only when ALL matched editions have NO playable audio (grey/empty)
    return matches.every(
      (m) => !m || !m.playability || (m.playability.playableCount === 0 && m.playability.overallStatus !== "paid")
    );
  }

  function renderUploadButtonHtml(info, stateObj) {
    if (!shouldShowUploadButton(stateObj)) return "";
    const href = buildUploadHelperHandoffUrl(info);
    return `<a href="${escapeHtml(href)}" target="_blank" rel="noopener" class="rc-btn rc-btn-upload" title="网易云暂无可用音源，点击打开上传助手自动填入资料">🚀 去上传助手上传</a>`;
  }

  function renderModalContent(info, stateObj) {
    ensureModalMounted();
    const body = modalShadow.getElementById("rcBody");
    const footActions = modalShadow.getElementById("rcFootActions");
    const srcArtists = (info && info.artists && info.artists.length ? info.artists.join(" / ") : "未知艺人");
    const srcDateFmt = info && info.year ? Core.formatPublishDate(Core.foldDiacritics(String(info.year))) || String(info.year).trim() : "";
    const srcYear = srcDateFmt ? ` · ${srcDateFmt}` : "";
    const srcTrackCnt = info && info.tracks ? ` · ${info.tracks.length} 首曲目` : "";

    const altAlbHtml =
      info && info.altAlbums && info.altAlbums.length
        ? ` <span style="font-weight:500;color:#64748b;font-size:12.5px;">(${escapeHtml(info.altAlbums[0])})</span>`
        : "";
    const xl = stateObj && stateObj.result && stateObj.result.crossLanguageAliases;
    const xlTags = xl
      ? [...(xl.artists || []).slice(0, 2), ...(xl.relatedArtists || []).slice(0, 2), ...(xl.albums || []).slice(0, 2)]
      : [];
    const xlHtml = xlTags.length
      ? `<div class="rc-source-sub" style="color:#1d4ed8;">🌐 跨语种/关联补搜：${escapeHtml(xlTags.slice(0, 4).join(" / "))}</div>`
      : "";
    const sourceHtml = `
      <div class="rc-source-box">
        <div class="rc-source-meta">
          <div class="rc-source-name">${escapeHtml((info && info.album) || "未识别到专辑名")}${altAlbHtml}</div>
          <div class="rc-source-sub">${escapeHtml(srcArtists)} · 来源：${escapeHtml((info && info.site) || "-")}${escapeHtml(srcYear)}${escapeHtml(srcTrackCnt)}</div>
          ${xlHtml}
        </div>
        ${renderUploadButtonHtml(info, stateObj)}
      </div>`;

    if (stateObj.loading) {
      body.innerHTML = `${sourceHtml}<div class="rc-status-banner rc-status-loading"><span>⏳ ${escapeHtml(stateObj.progress || "正在检测网易云曲库...")}</span></div>`;
      footActions.innerHTML = "";
      return;
    }

    if (stateObj.error) {
      const cls = stateObj.rateLimited ? "rc-status-ambiguous" : "rc-status-notfound";
      const prefix = stateObj.rateLimited ? "⚠️ " : "❌ 检测失败：";
      body.innerHTML = `${sourceHtml}<div class="rc-status-banner ${cls}"><span>${prefix}${escapeHtml(stateObj.error)}</span></div>`;
      footActions.innerHTML = "";
      return;
    }

    const res = stateObj.result;
    const manualSearchQ = encodeURIComponent(`${(info && info.album) || ""} ${(info && info.artists && info.artists[0]) || ""}`.trim());
    const manualSearchUrl = `https://music.163.com/#/search/m/?s=${manualSearchQ}&type=10`;
    const hasExactMatch = !!(res && Array.isArray(res.matches) && res.matches.some((m) => m.matchLevel === "exact"));
    const canManualMb = !!(res && !hasExactMatch && !res.mbRescueAttempted);
    footActions.innerHTML =
      (canManualMb
        ? `<button type="button" id="rcBtnForceMb" class="rc-btn rc-btn-xs" title="通过 MusicBrainz 查询跨语种译名与艺人化名/成员后再补搜网易云">🌐 跨语种/化名补搜</button>`
        : "") +
      `<a href="${escapeHtml(manualSearchUrl)}" target="_blank" rel="noopener" class="rc-btn rc-btn-xs">🔍 去网易云网页手动搜 ↗</a>`;
    const forceMbBtn = modalShadow.getElementById("rcBtnForceMb");
    if (forceMbBtn) {
      forceMbBtn.addEventListener("click", () => {
        if (info && info.site === "手动查询") {
          startManualDetection(info.album, (info.artists && info.artists[0]) || "", true);
        } else {
          startDetection(true, true);
        }
      });
    }

    if (!res || !res.matches || !res.matches.length) {
      const isAmb = res && res.isUltraAmbiguous;
      const bannerCls = isAmb ? "rc-status-ambiguous" : "rc-status-notfound";
      const mbHint =
        res && res.mbRescueRateLimited
          ? "（MusicBrainz 当前节点限流，未能完成跨语种补搜）"
          : "";
      const msg = isAmb
        ? "⚠️ 该专辑的艺人名、专辑名与曲目名均为极高重名短词，自动检索无法可靠确认，请点击下方手动去网易云核对。"
        : `🔴 网易云音乐暂未检测到该专辑收录。${mbHint}`;
      body.innerHTML = `${sourceHtml}<div class="rc-status-banner ${bannerCls}"><span>${msg}</span></div>`;
      return;
    }

    const cardsHtml = res.matches
      .map((m, idx) => {
        const levelPillCls =
          m.matchLevel === "exact" ? "rc-pill-green" : m.matchLevel === "reissue" ? "rc-pill-blue" : "rc-pill-amber";
        const align = m.alignment;
        const trackMatchText =
          align && align.sourceCount > 0
            ? `曲目对照 ${align.matchedCount}/${align.sourceCount} 首（网易云共 ${m.playability.counts.total} 首）`
            : `网易云共 ${m.playability.counts.total} 首`;

        let rowsHtml = "";
        if (align && align.sourceCount > 0) {
          rowsHtml = align.pairs
            .map((pair) => {
              const sTitle = escapeHtml(pair.source.title);
              const sDur = Core.formatSec(pair.source.durationSec);
              if (!pair.matched || !pair.ncm) {
                return `<tr>
                  <td>${pair.source.index}</td>
                  <td>${sTitle} <span style="color:#94a3b8">(${sDur})</span></td>
                  <td class="rc-missing">未匹配到对应曲目</td>
                  <td><span class="rc-pill rc-pill-red">缺失</span></td>
                  <td>-</td>
                  <td>-</td>
                  <td>-</td>
                </tr>`;
              }
              const n = pair.ncm;
              const nDur = Core.formatSec(n.durationSec);
              const srcPill = n.isLicensed
                ? `<span class="rc-pill rc-pill-blue" title="版权方 ID: ${escapeHtml(String(n.cp))}">版权</span>`
                : `<span class="rc-pill rc-pill-slate" title="单曲 cp=0（无版权方 ID / 社区补充）">社区</span>`;
              const playBtn = n.playability.playable
                ? `<button type="button" data-orpheus-url="${escapeHtml(n.orpheusUrl)}" class="rc-btn rc-btn-client rc-btn-xs" title="客户端直接播放该曲（会替换当前播放队列）">▶</button>`
                : `<span style="color:#94a3b8">-</span>`;
              const addTrkBtn = n.id
                ? `<button type="button" data-pl-track-id="${escapeHtml(n.id)}" data-pl-track-title="${escapeHtml(n.title)}" class="rc-btn rc-btn-xs" title="将此单曲加入网易云歌单">＋</button>`
                : "";
              return `<tr>
                <td>${pair.source.index}</td>
                <td>${sTitle} <span style="color:#94a3b8">(${sDur})</span></td>
                <td><a href="${escapeHtml(n.webUrl)}" target="_blank" rel="noopener">${escapeHtml(n.title)}</a> <span style="color:#94a3b8">(${nDur})</span></td>
                <td>${renderTrackStatusBadge(n.playability)}</td>
                <td>${renderTrackQualityBadge(n.playability)}</td>
                <td>${srcPill}</td>
                <td style="white-space:nowrap;">${playBtn} ${addTrkBtn}</td>
              </tr>`;
            })
            .join("");
        } else {
          rowsHtml = (m.playability.tracks || [])
            .map((n) => {
              const srcPill = n.isLicensed
                ? `<span class="rc-pill rc-pill-blue" title="版权方 ID: ${escapeHtml(String(n.cp))}">版权</span>`
                : `<span class="rc-pill rc-pill-slate" title="单曲 cp=0（无版权方 ID / 社区补充）">社区</span>`;
              const playBtn = n.playability.playable
                ? `<button type="button" data-orpheus-url="${escapeHtml(n.orpheusUrl)}" class="rc-btn rc-btn-client rc-btn-xs" title="客户端直接播放该曲（会替换当前播放队列）">▶</button>`
                : `<span style="color:#94a3b8">-</span>`;
              const addTrkBtn = n.id
                ? `<button type="button" data-pl-track-id="${escapeHtml(n.id)}" data-pl-track-title="${escapeHtml(n.title)}" class="rc-btn rc-btn-xs" title="将此单曲加入网易云歌单">＋</button>`
                : "";
              return `<tr>
                <td>${n.index}</td>
                <td><a href="${escapeHtml(n.webUrl)}" target="_blank" rel="noopener">${escapeHtml(n.title)}</a></td>
                <td>${Core.formatSec(n.durationSec)}</td>
                <td>${renderTrackStatusBadge(n.playability)}</td>
                <td>${renderTrackQualityBadge(n.playability)}</td>
                <td>${srcPill}</td>
                <td style="white-space:nowrap;">${playBtn} ${addTrkBtn}</td>
              </tr>`;
            })
            .join("");
        }

        const tableHead =
          align && align.sourceCount > 0
            ? `<tr><th style="width:28px;">#</th><th>当前页曲目</th><th>网易云对应曲目</th><th style="width:74px;">权限</th><th style="width:76px;">音质</th><th style="width:50px;">来源</th><th style="width:66px;">操作</th></tr>`
            : `<tr><th style="width:28px;">#</th><th>网易云曲目</th><th style="width:50px;">时长</th><th style="width:74px;">权限</th><th style="width:76px;">音质</th><th style="width:50px;">来源</th><th style="width:66px;">操作</th></tr>`;
        const sourcePillCls =
          m.playability.sourceType === "mixed"
            ? "rc-pill-amber"
            : m.playability.sourceType === "licensed"
            ? "rc-pill-blue"
            : "rc-pill-slate";
        const subCountHtml =
          m.stats && m.stats.subCount !== null
            ? `<span class="rc-pill rc-pill-slate" title="网易云收藏数：${m.stats.subCount.toLocaleString("zh-CN")}">♥ 收藏 ${escapeHtml(formatCompactCount(m.stats.subCount))}</span>`
            : "";
        const commentCountHtml =
          m.stats && m.stats.commentCount !== null
            ? `<span class="rc-pill rc-pill-slate" title="网易云评论数：${m.stats.commentCount.toLocaleString("zh-CN")}">💬 评论 ${escapeHtml(formatCompactCount(m.stats.commentCount))}</span>`
            : "";
        const isCollected = collectedAlbumIds.has(String(m.id));
        const isFollowed = !!(m.primaryArtistId && followedArtistIds.has(String(m.primaryArtistId)));
        const switcherInstalled = isSourceSwitcherInstalled();
        const needsSwitchHint =
          m.playability.counts.grey > 0 ||
          (m.playability.bestQualityRank || 0) < 4 ||
          m.playability.sourceType !== "licensed";
        const switcherBtnHtml = switcherInstalled
          ? `<a href="https://music.163.com/#/wiki/album?albumId=${escapeHtml(m.id)}" target="_blank" rel="noopener" class="rc-btn${needsSwitchHint ? " rc-btn-switcher" : ""}" title="前往网易云专辑修改页使用自动换源与批量修改工作台">🛠️ 去换源/改资料</a>`
          : "";

        const ncmReleaseDate =
          m.publishDate || (m.publishTime ? Core.formatPublishDate(m.publishTime) : "") || (m.year ? String(m.year) : "");
        return `
          <div class="rc-card level-${escapeHtml(m.matchLevel)}">
            <div class="rc-card-main">
              ${m.coverUrl ? `<img class="rc-cover" src="${escapeHtml(m.coverUrl)}" alt="" />` : `<div class="rc-cover"></div>`}
              <div class="rc-card-info">
                <div class="rc-card-title-row">
                  <span class="rc-card-title">${escapeHtml(m.name)}</span>
                  <span class="rc-pill ${levelPillCls}">${escapeHtml(m.matchLabel)} · ${m.confidence}%</span>
                </div>
                <div class="rc-card-sub">
                  <span>艺人：<strong>${escapeHtml(m.artists.join(" / ") || "未知")}</strong></span>
                  ${ncmReleaseDate ? `<span>发行：${escapeHtml(ncmReleaseDate)}</span>` : ""}
                  ${m.company ? `<span>厂牌：${escapeHtml(m.company)}</span>` : ""}
                  <span>${escapeHtml(trackMatchText)}</span>
                </div>
                <div class="rc-badges">
                  ${renderPlayabilityPill(m.playability)}
                  <span class="rc-pill rc-pill-slate">最高音质：${escapeHtml(m.playability.bestQualityLabel)}</span>
                  <span class="rc-pill ${sourcePillCls}">${escapeHtml(m.playability.sourceTag)}</span>
                  ${subCountHtml}
                  ${commentCountHtml}
                  ${m.matchedUnderAlias ? `<span class="rc-pill rc-pill-purple">成员/化名归属：${escapeHtml(m.aliasHint)}</span>` : ""}
                </div>
                <div class="rc-card-actions">
                  ${m.orpheusUrl ? `<button type="button" data-orpheus-url="${escapeHtml(m.orpheusUrl)}" class="rc-btn rc-btn-client" title="唤起网易云桌面客户端直接播放该专辑（会替换当前播放列表）">▶ 客户端直接播放</button>` : ""}
                  <a href="${escapeHtml(m.webUrl)}" target="_blank" rel="noopener" class="rc-btn rc-btn-primary">🌐 网页打开专辑</a>
                  ${m.artistWebUrl ? `<a href="${escapeHtml(m.artistWebUrl)}" target="_blank" rel="noopener" class="rc-btn">👤 网易云艺人页</a>` : ""}
                  <button type="button" class="rc-btn${isCollected ? " rc-btn-active" : ""}" data-collect-album-id="${escapeHtml(m.id)}">${isCollected ? "♥ 已收藏" : "♡ 收藏专辑"}</button>
                  ${m.primaryArtistId ? `<button type="button" class="rc-btn${isFollowed ? " rc-btn-followed" : ""}" data-follow-artist-id="${escapeHtml(m.primaryArtistId)}" data-follow-artist-name="${escapeHtml(m.primaryArtistName || m.artists[0] || "")}">${isFollowed ? "✓ 已关注艺人" : "＋ 关注艺人"}</button>` : ""}
                  <button type="button" class="rc-btn" data-pl-album-idx="${idx}">＋ 加入歌单</button>
                  ${switcherBtnHtml}
                  <button type="button" class="rc-btn" data-toggle-tracks="${idx}">📋 展开曲目对照</button>
                </div>
              </div>
            </div>
            <div id="rcTracks_${idx}" class="rc-tracks-wrap hidden">
              <table class="rc-tracks-table">
                <thead>${tableHead}</thead>
                <tbody>${rowsHtml}</tbody>
              </table>
            </div>
          </div>`;
      })
      .join("");

    const partialBanner = res.rateLimitedPartial
      ? `<div class="rc-status-banner rc-status-ambiguous"><span>⚠️ 部分补充检索触发了网易云限流冷却，当前仅展示已命中的结果。</span></div>`
      : "";
    body.innerHTML = `${sourceHtml}${partialBanner}${cardsHtml}`;
    body.querySelectorAll("button[data-orpheus-url]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const url = btn.dataset.orpheusUrl;
        if (url && modalHost && typeof modalHost._openPlayConfirm === "function") {
          modalHost._openPlayConfirm(url);
        }
      });
    });
    body.querySelectorAll("button[data-collect-album-id]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.dataset.collectAlbumId;
        const want = !collectedAlbumIds.has(id);
        btn.disabled = true;
        try {
          const r = await engine.setAlbumCollected(id, want);
          if (!r.ok) {
            modalHost._showToast(r.message || "收藏操作失败", r.needLogin ? "warn" : "err", !!r.needLogin);
            return;
          }
          if (want) collectedAlbumIds.add(id);
          else collectedAlbumIds.delete(id);
          saveIdSet(COLLECTED_KEY, collectedAlbumIds);
          btn.classList.toggle("rc-btn-active", want);
          btn.textContent = want ? "♥ 已收藏" : "♡ 收藏专辑";
          modalHost._showToast(want ? "✅ 已收藏该专辑到网易云音乐" : "已取消收藏该专辑", "ok");
        } finally {
          btn.disabled = false;
        }
      });
    });
    body.querySelectorAll("button[data-follow-artist-id]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.dataset.followArtistId;
        const name = btn.dataset.followArtistName || "该艺人";
        const want = !followedArtistIds.has(id);
        btn.disabled = true;
        try {
          const r = await engine.setArtistFollowed(id, want);
          if (!r.ok) {
            modalHost._showToast(r.message || "关注操作失败", r.needLogin ? "warn" : "err", !!r.needLogin);
            return;
          }
          if (want) followedArtistIds.add(id);
          else followedArtistIds.delete(id);
          saveIdSet(FOLLOWED_KEY, followedArtistIds);
          btn.classList.toggle("rc-btn-followed", want);
          btn.textContent = want ? "✓ 已关注艺人" : "＋ 关注艺人";
          modalHost._showToast(want ? `✅ 已关注艺人「${name}」` : `已取消关注「${name}」`, "ok");
        } finally {
          btn.disabled = false;
        }
      });
    });
    body.querySelectorAll("button[data-pl-album-idx]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const m = res.matches[Number(btn.dataset.plAlbumIdx)];
        if (!m) return;
        const trackIds = (m.playability && Array.isArray(m.playability.tracks) ? m.playability.tracks : [])
          .map((t) => t.id)
          .filter(Boolean);
        modalHost._openPlaylistPicker(m.name, trackIds);
      });
    });
    body.querySelectorAll("button[data-pl-track-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        modalHost._openPlaylistPicker(btn.dataset.plTrackTitle || "单曲", [btn.dataset.plTrackId]);
      });
    });
    body.querySelectorAll("button[data-toggle-tracks]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = btn.dataset.toggleTracks;
        const panel = modalShadow.getElementById(`rcTracks_${idx}`);
        if (!panel) return;
        const willOpen = panel.classList.contains("hidden");
        panel.classList.toggle("hidden", !willOpen);
        btn.textContent = willOpen ? "📋 收起曲目对照" : "📋 展开曲目对照";
      });
    });
  }

  async function startManualDetection(album, artist, forceMusicBrainz = false) {
    if (isChecking) return;
    isChecking = true;
    const manualInfo = {
      site: "手动查询",
      url: "",
      album,
      artists: artist ? [artist] : [],
      creditArtists: [],
      year: "",
      tracks: [],
    };
    openModal();
    checkForCheckerUpdate(false);
    await refreshCompanionPresence();
    renderModalContent(manualInfo, {
      loading: true,
      progress: forceMusicBrainz ? "正在通过 MusicBrainz 跨语种/化名补搜..." : "正在检索网易云曲库...",
    });
    try {
      const res = await engine.detectAlbumResources({
        album: manualInfo.album,
        artists: manualInfo.artists,
        forceMusicBrainz,
        onProgress: (msg) => {
          renderModalContent(manualInfo, { loading: true, progress: msg });
        },
      });
      if (!res.ok) {
        renderModalContent(manualInfo, { loading: false, error: res.error || "检测失败", rateLimited: !!res.rateLimited });
      } else {
        renderModalContent(manualInfo, { loading: false, result: res });
      }
    } catch (e) {
      renderModalContent(manualInfo, { loading: false, error: (e && e.message) || String(e) });
    } finally {
      isChecking = false;
    }
  }

  async function startDetection(force = false, forceMusicBrainz = false) {
    const siteKind = detectSiteKind();
    if (!siteKind) return;
    const info = extractCurrentPageInfo(siteKind);
    if (!info) return;
    lastPageInfo = info;
    openModal();
    checkForCheckerUpdate(false);
    await refreshCompanionPresence();

    if (!force && !forceMusicBrainz && lastResult && currentUrlKey === location.href && !isChecking) {
      renderModalContent(info, { loading: false, result: lastResult });
      return;
    }
    if (isChecking) return;
    isChecking = true;
    currentUrlKey = location.href;
    checkerSettings = loadCheckerSettings();
    renderModalContent(info, {
      loading: true,
      progress: forceMusicBrainz ? "正在通过 MusicBrainz 跨语种/化名补搜..." : "正在解析当前页面专辑与曲目信息...",
    });

    try {
      const res = await engine.detectAlbumResources({
        album: info.album,
        altAlbums: info.altAlbums || [],
        artists: info.artists,
        aliases: info.aliases || [],
        creditArtists: info.creditArtists || [],
        discogsArtistId: info.discogsArtistId || "",
        discogsToken: checkerSettings.discogsToken || "",
        year: info.year,
        tracks: info.tracks,
        forceMusicBrainz,
        onProgress: (msg) => {
          renderModalContent(info, { loading: true, progress: msg });
        },
      });
      lastResult = res;
      if (!res.ok) {
        renderModalContent(info, { loading: false, error: res.error || "检测失败", rateLimited: !!res.rateLimited });
      } else {
        renderModalContent(info, { loading: false, result: res });
      }
    } catch (e) {
      renderModalContent(info, { loading: false, error: (e && e.message) || String(e) });
    } finally {
      isChecking = false;
    }
  }

  function unmountTrigger() {
    if (triggerHost && triggerHost.parentNode) {
      triggerHost.remove();
    }
    triggerHost = null;
  }

  function mountTriggerButton() {
    const siteKind = detectSiteKind();
    if (!siteKind || isChallengeOrErrorPage()) {
      unmountTrigger();
      return;
    }
    const info = extractCurrentPageInfo(siteKind);
    const anchor = info && info.anchorEl && info.anchorEl.isConnected ? info.anchorEl : null;
    if (!info || !anchor) {
      unmountTrigger();
      return;
    }

    if (triggerHost && triggerHost.isConnected) {
      // Already mounted cleanly for this URL
      if (triggerHost.dataset.url === location.href) return;
      unmountTrigger();
    }

    const host = document.createElement("span");
    host.className = "ncm-rc-host";
    host.dataset.url = location.href;
    host.style.cssText = "display:inline-flex;align-items:center;margin-left:10px;vertical-align:middle;line-height:normal;";
    const sh = host.attachShadow({ mode: "open" });
    const st = document.createElement("style");
    st.textContent = CHECKER_CSS;
    sh.appendChild(st);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "rc-trigger-btn";
    btn.textContent = "🔍 检测网易云资源";
    btn.title = "检测当前专辑在网易云音乐的收录与可听状态";
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      startDetection(false);
    });
    sh.appendChild(btn);

    if (siteKind === "rym") {
      const blockChild = anchor.querySelector(".album_artist_small, .by_artist, div");
      if (blockChild) {
        anchor.insertBefore(host, blockChild);
      } else {
        anchor.appendChild(host);
      }
    } else {
      anchor.appendChild(host);
    }
    triggerHost = host;
    refreshTriggerUpdateBadge();
    setTimeout(() => checkForCheckerUpdate(false, true), 2000);
  }

  // Re-render open modal if Upload Helper or Source Switcher announces itself slightly after our script
  const onCompanionPresent = () => {
    if (modalShadow && !modalShadow.getElementById("rcBackdrop").classList.contains("hidden") && lastPageInfo && lastResult && !isChecking) {
      renderModalContent(lastPageInfo, { loading: false, result: lastResult });
    }
  };
  document.addEventListener("ncm-upload-helper:present", onCompanionPresent);
  document.addEventListener("ncm-source-switcher:present", onCompanionPresent);
  window.addEventListener("ncm-upload-helper:present", onCompanionPresent);
  window.addEventListener("ncm-source-switcher:present", onCompanionPresent);

  // Initial mount + SPA route watcher (essential for Spotify & modern Discogs client navigation)
  let lastWatchedUrl = "";
  const syncMount = () => {
    const kind = detectSiteKind();
    if (!kind || isChallengeOrErrorPage()) {
      if (triggerHost) unmountTrigger();
      lastWatchedUrl = location.href;
      return;
    }
    if (location.href !== lastWatchedUrl) {
      lastWatchedUrl = location.href;
      lastResult = null;
      lastPageInfo = null;
      unmountTrigger();
    }
    if (!triggerHost || !triggerHost.isConnected) {
      mountTriggerButton();
    }
  };

  syncMount();
  setInterval(syncMount, 1000);
})();
