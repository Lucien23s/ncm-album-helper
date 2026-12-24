// ==UserScript==
// @name         网易云音乐资源检测助手 (NCM Resource Checker)
// @namespace    https://github.com/Lucien23s/ncm-album-upload-helper
// @version      1.0.3
// @description  在 Discogs / RateYourMusic / Bandcamp / Spotify 专辑页一键检测网易云音乐收录状态、可听权限与曲目对照，支持直连桌面客户端播放
// @author       Lucien23s
// @match        https://www.discogs.com/*release/*
// @match        https://www.discogs.com/*master/*
// @match        https://discogs.com/*release/*
// @match        https://discogs.com/*master/*
// @match        https://rateyourmusic.com/release/*
// @match        https://*.bandcamp.com/album/*
// @match        https://*.bandcamp.com/track/*
// @match        https://open.spotify.com/*
// @run-at       document-idle
// @grant        GM_xmlhttpRequest
// @grant        unsafeWindow
// @connect      music.163.com
// @connect      api.discogs.com
// @require      https://raw.githubusercontent.com/Lucien23s/ncm-album-upload-helper/main/lib/ncm-resource-core.js?v=1.0.3
// @updateURL    https://raw.githubusercontent.com/Lucien23s/ncm-album-upload-helper/main/ncm-resource-checker.user.js
// @downloadURL  https://raw.githubusercontent.com/Lucien23s/ncm-album-upload-helper/main/ncm-resource-checker.user.js
// ==/UserScript==

(function () {
  "use strict";

  const CHECKER_VERSION = "1.0.3";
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

  const engine = Core.createNcmResourceEngine({ requestFn: gmRequest });

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function isUploadHelperInstalled() {
    try {
      const uw = typeof unsafeWindow !== "undefined" && unsafeWindow ? unsafeWindow : window;
      return !!(uw && uw.__NCM_UPLOAD_HELPER_INSTALLED__);
    } catch (_) {
      return false;
    }
  }

  function detectSiteKind() {
    const h = String(location.hostname || "").toLowerCase();
    const p = String(location.pathname || "").toLowerCase();
    if (h.endsWith("discogs.com") && /\/(?:release|master)\/\d+/.test(p)) return "discogs";
    if (h.endsWith("rateyourmusic.com") && p.startsWith("/release/")) return "rym";
    if (h.endsWith("bandcamp.com") && /^\/(?:album|track)\//.test(p)) return "bandcamp";
    if (h === "open.spotify.com" && /^\/(?:intl-[a-z-]+\/)?album\/[a-z0-9]+/i.test(p)) return "spotify";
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
      const m = bodyText.match(/(?:Released|Year)\s*:?\s*[^\n]*?\b(19\d{2}|20\d{2})\b/i);
      if (m) year = m[1];
    }

    const creditArtists = extractDomCreditArtists(
      ["#release-credits", "#credits", '[class*="credits_"]', '[data-section="credits"]'],
      'a[href*="/artist/"]',
      artists
    );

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

  function extractRymPageInfo() {
    // STRICTLY DOM-ONLY: zero network requests to rateyourmusic.com!
    let album = "";
    const titleEl = document.querySelector(".album_title");
    if (titleEl) {
      album = getCleanVisibleText(
        titleEl,
        ".album_artist_small, .by_artist, .album_shortcut, .album_shortcut_wrap, [class*='artist']"
      );
    }
    if (!album) {
      const metaName = document.querySelector('meta[itemprop="name"]');
      if (metaName) album = String(metaName.getAttribute("content") || "").trim();
    }
    if (!album) {
      const h1 = document.querySelector("h1");
      if (h1) album = getCleanVisibleText(h1, ".album_artist_small, .by_artist");
    }

    // Strictly read main album artist from .album_info (NEVER global a.artist, which leaks reviews/lists/credits!)
    const artists = [];
    const pushArtist = (raw) => {
      const n = String(raw || "").replace(/\s+/g, " ").trim();
      if (n && !artists.includes(n)) artists.push(n);
    };
    const infoRows = Array.from(document.querySelectorAll(".album_info tr"));
    for (const tr of infoRows) {
      const th = String((tr.querySelector("th") && tr.querySelector("th").textContent) || "").trim();
      if (/^Artist$/i.test(th)) {
        tr.querySelectorAll("td a.artist").forEach((a) => pushArtist(a.textContent));
      }
    }
    if (!artists.length) {
      document.querySelectorAll('.album_info [itemprop="byArtist"] a.artist, .album_info a.artist').forEach((a) => {
        pushArtist(a.textContent);
      });
    }
    if (!artists.length) {
      document.querySelectorAll(".album_artist_small a.artist").forEach((a) => pushArtist(a.textContent));
    }

    let year = "";
    for (const tr of infoRows) {
      const th = String((tr.querySelector("th") && tr.querySelector("th").textContent) || "");
      if (/Released/i.test(th)) {
        const td = String((tr.querySelector("td") && tr.querySelector("td").textContent) || "");
        const m = td.match(/\b(19\d{2}|20\d{2})\b/);
        if (m) { year = m[1]; break; }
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
      const tClone = tEl.cloneNode(true);
      tClone.querySelectorAll(".tracklist_duration, .track_rating_hide, .tracklist_num").forEach((n) => n.remove());
      const title = String(tClone.textContent || "").replace(/\s+/g, " ").trim();
      if (!title) return;
      const durEl = li.querySelector(".tracklist_duration");
      let durSec = null;
      if (durEl) {
        const inSec = durEl.getAttribute("data-inseconds");
        durSec = inSec && /^\d+$/.test(inSec) ? parseInt(inSec, 10) : Core.parseDurationToSec(durEl.textContent);
      }
      tracks.push({ title, durationSec: durSec });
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
      artists,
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
    if (h1) album = getCleanVisibleText(h1);

    const artists = [];
    document.querySelectorAll('main [data-testid="creator-link"], main a[href^="/artist/"]').forEach((a) => {
      if (a.closest('[data-testid="tracklist-row"], [data-testid="more-by-artist"]')) return;
      const n = String(a.textContent || "").replace(/\s+/g, " ").trim();
      if (n && !artists.includes(n)) artists.push(n);
    });

    let year = "";
    const headerWrap = (h1 && h1.closest("section, header, div")) || document.querySelector("main");
    if (headerWrap) {
      const m = String(headerWrap.textContent || "").match(/\b(19\d{2}|20\d{2})\b/);
      if (m) year = m[1];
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

  function extractCurrentPageInfo(siteKind) {
    if (siteKind === "discogs") return extractDiscogsPageInfo();
    if (siteKind === "rym") return extractRymPageInfo();
    if (siteKind === "bandcamp") return extractBandcampPageInfo();
    if (siteKind === "spotify") return extractSpotifyPageInfo();
    return null;
  }

  function buildUploadHelperHandoffUrl(info) {
    if (!info) return "https://music.163.com/#/wiki/add-album?artistId=104700";
    const qs = new URLSearchParams({ artistId: "104700" });
    if (info.site === "RYM") {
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
      background: #f8fafc;
    }
    .rc-title-wrap { display: flex; align-items: center; gap: 8px; min-width: 0; flex-wrap: wrap; }
    .rc-dot { width: 10px; height: 10px; border-radius: 50%; background: #e60026; flex-shrink: 0; }
    .rc-title { font-size: 15px; font-weight: 700; color: #0f172a; margin: 0; }
    .rc-ver { font-size: 11px; color: #64748b; background: #e2e8f0; padding: 1px 7px; border-radius: 999px; font-weight: 600; }
    .rc-head-actions { display: flex; align-items: center; gap: 6px; flex-shrink: 0; }
    .rc-body { padding: 16px 18px; overflow-y: auto; display: flex; flex-direction: column; gap: 12px; }
    .rc-source-box {
      padding: 10px 12px; border-radius: 9px; background: #f8fafc; border: 1px solid #e2e8f0;
      display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap;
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
    .rc-btn-xs { padding: 2px 7px; font-size: 11px; }

    .rc-status-banner {
      padding: 12px 14px; border-radius: 9px; font-size: 13px; line-height: 1.55;
      display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap;
    }
    .rc-status-loading { background: #eff6ff; border: 1px solid #bfdbfe; color: #1d4ed8; }
    .rc-status-notfound { background: #fef2f2; border: 1px solid #fecaca; color: #991b1b; }
    .rc-status-ambiguous { background: #fffbeb; border: 1px solid #fde68a; color: #92400e; }

    .rc-card {
      border: 1px solid #e2e8f0; border-radius: 10px; background: #fff;
      overflow: hidden; box-shadow: 0 1px 4px rgba(15, 23, 42, 0.05);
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
      font-size: 11.5px; color: #64748b;
    }
  `;

  let modalHost = null;
  let modalShadow = null;
  let triggerHost = null;
  let currentUrlKey = "";
  let lastPageInfo = null;
  let lastResult = null;
  let isChecking = false;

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
              <span class="rc-ver">v${CHECKER_VERSION}</span>
            </div>
            <div class="rc-head-actions">
              <button type="button" id="rcBtnRecheck" class="rc-btn rc-btn-xs">🔄 重新检测</button>
              <button type="button" id="rcBtnClose" class="rc-btn rc-btn-xs">✕ 关闭</button>
            </div>
          </div>
          <div id="rcBody" class="rc-body"></div>
          <div id="rcFoot" class="rc-foot">
            <div id="rcFootActions" style="display:flex;gap:6px;align-items:center;"></div>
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
    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && backdrop && !backdrop.classList.contains("hidden")) closeModal();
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
    const srcYear = info && info.year ? ` · ${Core.foldDiacritics(String(info.year)).match(/\d{4}/)?.[0] || info.year}` : "";
    const srcTrackCnt = info && info.tracks ? ` · ${info.tracks.length} 首曲目` : "";

    const sourceHtml = `
      <div class="rc-source-box">
        <div class="rc-source-meta">
          <div class="rc-source-name">${escapeHtml((info && info.album) || "未识别到专辑名")}</div>
          <div class="rc-source-sub">${escapeHtml(srcArtists)} · 来源：${escapeHtml((info && info.site) || "-")}${escapeHtml(srcYear)}${escapeHtml(srcTrackCnt)}</div>
        </div>
        ${renderUploadButtonHtml(info, stateObj)}
      </div>`;

    if (stateObj.loading) {
      body.innerHTML = `${sourceHtml}<div class="rc-status-banner rc-status-loading"><span>⏳ ${escapeHtml(stateObj.progress || "正在检测网易云曲库...")}</span></div>`;
      footActions.innerHTML = "";
      return;
    }

    if (stateObj.error) {
      body.innerHTML = `${sourceHtml}<div class="rc-status-banner rc-status-notfound"><span>❌ 检测失败：${escapeHtml(stateObj.error)}</span></div>`;
      footActions.innerHTML = "";
      return;
    }

    const res = stateObj.result;
    const manualSearchQ = encodeURIComponent(`${(info && info.album) || ""} ${(info && info.artists && info.artists[0]) || ""}`.trim());
    const manualSearchUrl = `https://music.163.com/#/search/m/?s=${manualSearchQ}&type=10`;
    footActions.innerHTML = `<a href="${escapeHtml(manualSearchUrl)}" target="_blank" rel="noopener" class="rc-btn rc-btn-xs">🔍 去网易云网页手动搜 ↗</a>`;

    if (!res || !res.matches || !res.matches.length) {
      const isAmb = res && res.isUltraAmbiguous;
      const bannerCls = isAmb ? "rc-status-ambiguous" : "rc-status-notfound";
      const msg = isAmb
        ? "⚠️ 该专辑的艺人名、专辑名与曲目名均为极高重名短词，自动检索无法可靠确认，请点击下方手动去网易云核对。"
        : "🔴 网易云音乐暂未检测到该专辑收录。";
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
                ? `<a href="${escapeHtml(n.orpheusUrl)}" class="rc-btn rc-btn-client rc-btn-xs" title="唤起网易云桌面客户端播放该曲">▶</a>`
                : `<span style="color:#94a3b8">-</span>`;
              return `<tr>
                <td>${pair.source.index}</td>
                <td>${sTitle} <span style="color:#94a3b8">(${sDur})</span></td>
                <td><a href="${escapeHtml(n.webUrl)}" target="_blank" rel="noopener">${escapeHtml(n.title)}</a> <span style="color:#94a3b8">(${nDur})</span></td>
                <td>${renderTrackStatusBadge(n.playability)}</td>
                <td>${renderTrackQualityBadge(n.playability)}</td>
                <td>${srcPill}</td>
                <td>${playBtn}</td>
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
                ? `<a href="${escapeHtml(n.orpheusUrl)}" class="rc-btn rc-btn-client rc-btn-xs" title="唤起网易云桌面客户端播放该曲">▶</a>`
                : `<span style="color:#94a3b8">-</span>`;
              return `<tr>
                <td>${n.index}</td>
                <td><a href="${escapeHtml(n.webUrl)}" target="_blank" rel="noopener">${escapeHtml(n.title)}</a></td>
                <td>${Core.formatSec(n.durationSec)}</td>
                <td>${renderTrackStatusBadge(n.playability)}</td>
                <td>${renderTrackQualityBadge(n.playability)}</td>
                <td>${srcPill}</td>
                <td>${playBtn}</td>
              </tr>`;
            })
            .join("");
        }

        const tableHead =
          align && align.sourceCount > 0
            ? `<tr><th style="width:28px;">#</th><th>当前页曲目</th><th>网易云对应曲目</th><th style="width:74px;">权限</th><th style="width:76px;">音质</th><th style="width:50px;">来源</th><th style="width:40px;">播放</th></tr>`
            : `<tr><th style="width:28px;">#</th><th>网易云曲目</th><th style="width:50px;">时长</th><th style="width:74px;">权限</th><th style="width:76px;">音质</th><th style="width:50px;">来源</th><th style="width:40px;">播放</th></tr>`;
        const sourcePillCls =
          m.playability.sourceType === "mixed"
            ? "rc-pill-amber"
            : m.playability.sourceType === "licensed"
            ? "rc-pill-blue"
            : "rc-pill-slate";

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
                  ${m.year ? `<span>发行：${m.year}</span>` : ""}
                  ${m.company ? `<span>厂牌：${escapeHtml(m.company)}</span>` : ""}
                  <span>${escapeHtml(trackMatchText)}</span>
                </div>
                <div class="rc-badges">
                  ${renderPlayabilityPill(m.playability)}
                  <span class="rc-pill rc-pill-slate">最高音质：${escapeHtml(m.playability.bestQualityLabel)}</span>
                  <span class="rc-pill ${sourcePillCls}">${escapeHtml(m.playability.sourceTag)}</span>
                  ${m.matchedUnderAlias ? `<span class="rc-pill rc-pill-purple">成员/化名归属：${escapeHtml(m.aliasHint)}</span>` : ""}
                </div>
                <div class="rc-card-actions">
                  ${m.orpheusUrl ? `<a href="${escapeHtml(m.orpheusUrl)}" class="rc-btn rc-btn-client" title="直接唤起本机网易云音乐桌面客户端打开并播放该专辑">▶ 客户端播放</a>` : ""}
                  <a href="${escapeHtml(m.webUrl)}" target="_blank" rel="noopener" class="rc-btn rc-btn-primary">🌐 网页打开专辑</a>
                  ${m.artistWebUrl ? `<a href="${escapeHtml(m.artistWebUrl)}" target="_blank" rel="noopener" class="rc-btn">👤 网易云艺人页</a>` : ""}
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

    body.innerHTML = `${sourceHtml}${cardsHtml}`;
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

  async function startDetection(force = false) {
    const siteKind = detectSiteKind();
    if (!siteKind) return;
    const info = extractCurrentPageInfo(siteKind);
    lastPageInfo = info;
    openModal();

    if (!force && lastResult && currentUrlKey === location.href && !isChecking) {
      renderModalContent(info, { loading: false, result: lastResult });
      return;
    }
    if (isChecking) return;
    isChecking = true;
    currentUrlKey = location.href;
    renderModalContent(info, { loading: true, progress: "正在解析当前页面专辑与曲目信息..." });

    try {
      const res = await engine.detectAlbumResources({
        album: info.album,
        artists: info.artists,
        creditArtists: info.creditArtists || [],
        discogsArtistId: info.discogsArtistId || "",
        year: info.year,
        tracks: info.tracks,
        onProgress: (msg) => {
          renderModalContent(info, { loading: true, progress: msg });
        },
      });
      lastResult = res;
      if (!res.ok) {
        renderModalContent(info, { loading: false, error: res.error || "检测失败" });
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
    if (!siteKind) {
      unmountTrigger();
      return;
    }
    const info = extractCurrentPageInfo(siteKind);
    const anchor = info && info.anchorEl && info.anchorEl.isConnected ? info.anchorEl : null;

    if (triggerHost && triggerHost.isConnected) {
      // Already mounted cleanly for this URL
      if (triggerHost.dataset.url === location.href) return;
      unmountTrigger();
    }

    const host = document.createElement("span");
    host.className = "ncm-rc-host";
    host.dataset.url = location.href;
    const useInline = !!anchor;
    if (useInline) {
      host.style.cssText = "display:inline-flex;align-items:center;margin-left:10px;vertical-align:middle;line-height:normal;";
    }
    const sh = host.attachShadow({ mode: "open" });
    const st = document.createElement("style");
    st.textContent = CHECKER_CSS;
    sh.appendChild(st);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `rc-trigger-btn${useInline ? "" : " floating"}`;
    btn.textContent = "🔍 检测网易云资源";
    btn.title = "检测当前专辑在网易云音乐的收录与可听状态";
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      startDetection(false);
    });
    sh.appendChild(btn);

    if (useInline) {
      if (siteKind === "rym") {
        // Place right next to album title text inside .album_title (before any hidden/block child like .album_artist_small)
        const blockChild = anchor.querySelector(".album_artist_small, .by_artist, div");
        if (blockChild) {
          anchor.insertBefore(host, blockChild);
        } else {
          anchor.appendChild(host);
        }
      } else {
        // Discogs h1, Bandcamp h2.trackTitle, Spotify action-bar-row / h1: append inline inside the element
        anchor.appendChild(host);
      }
    } else {
      document.body.appendChild(host);
    }
    triggerHost = host;
  }

  // Re-render open modal if Upload Helper announces itself slightly after our script
  window.addEventListener("ncm-upload-helper:present", () => {
    if (modalShadow && !modalShadow.getElementById("rcBackdrop").classList.contains("hidden") && lastPageInfo && lastResult && !isChecking) {
      renderModalContent(lastPageInfo, { loading: false, result: lastResult });
    }
  });

  // Initial mount + SPA route watcher (essential for Spotify & modern Discogs client navigation)
  let lastWatchedUrl = "";
  const syncMount = () => {
    const kind = detectSiteKind();
    if (!kind) {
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
