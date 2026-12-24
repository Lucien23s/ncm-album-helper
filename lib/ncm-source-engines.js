// Shared metadata search, local audio parser, track alignment & diff engine
// for NCM Source Switcher & Batch Wiki Editor.
// Version: 1.0.0
(function (root, factory) {
  const api = factory(
    (typeof globalThis !== "undefined" && globalThis.NcmResourceCore) ||
      (typeof root !== "undefined" && root && root.NcmResourceCore) ||
      (typeof module === "object" && module && module.exports
        ? (() => {
            try {
              require("./ncm-resource-core.js");
              return globalThis.NcmResourceCore || null;
            } catch (_) {
              return null;
            }
          })()
        : null)
  );
  if (typeof module === "object" && module && module.exports) {
    module.exports = api;
  }
  if (typeof globalThis !== "undefined") {
    globalThis.NcmSourceEngines = api;
  }
  if (root && typeof root === "object") {
    root.NcmSourceEngines = api;
  }
})(typeof window !== "undefined" ? window : globalThis, function (ResourceCore) {
  "use strict";

  const ENGINE_VERSION = "1.0.0";
  const MAX_NCM_AUDIO_BYTES = 524288000; // 500 MiB (verified from NetEase p__song.js)
  const ALLOWED_AUDIO_EXT_RE = /\.(flac|wav|ape|mp3|m4a)$/i;
  const ALLOWED_IMAGE_EXT_RE = /\.(jpe?g|png|webp)$/i;

  const AUDIO_ERROR_OPTIONS = [
    { value: 1, key: "NOT_MATCH", label: "音频与歌曲不符" },
    { value: 2, key: "LOW_QUALITY", label: "音质太低" },
    { value: 3, key: "CATON", label: "音频有杂音或卡顿" },
    { value: 4, key: "OTHER", label: "其他" },
  ];

  const ALBUM_TYPE_OPTIONS = ["专辑", "EP", "Single", "精选集", "合集", "DEMO"];

  const ORIGINAL_COVER_OPTIONS = [
    { value: 0, label: "不修改" },
    { value: 1, label: "原唱" },
    { value: 2, label: "翻唱" },
    { value: 3, label: "其他" },
  ];

  const NCM_LANGUAGES = [
    "纯音乐",
    "英语",
    "日语",
    "国语",
    "粤语",
    "韩语",
    "法语",
    "德语",
    "西班牙语",
    "意大利语",
    "葡萄牙语",
    "俄语",
    "闽南语",
    "华语",
    "泰语",
    "印地语",
    "阿拉伯语",
    "荷兰语",
    "瑞典语",
    "挪威语",
    "芬兰语",
    "丹麦语",
    "波兰语",
    "土耳其语",
    "希腊语",
    "拉丁语",
    "冰岛语",
    "印尼语",
    "越南语",
    "维吾尔语",
    "藏语",
    "其他",
    "未知",
  ];

  const NCM_GENRES = [
    "流行",
    "摇滚",
    "民谣",
    "电子",
    "舞曲",
    "说唱",
    "轻音乐",
    "爵士",
    "乡村",
    "R&B/Soul",
    "古典",
    "民族",
    "英伦",
    "金属",
    "朋克",
    "蓝调",
    "雷鬼",
    "世界音乐",
    "拉丁",
    "另类/独立",
    "New Age",
    "古风",
    "后摇",
    "Bossa Nova",
    "原声",
    "实验",
  ];

  const DEFAULT_PLATFORM_PRIORITY = [
    "Discogs",
    "Bandcamp",
    "Spotify",
    "Apple Music",
    "YouTube Music",
    "Deezer",
    "MusicBrainz",
  ];

  const RYM_MINOR_WORDS = new Set([
    "a", "an", "and", "as", "at", "but", "by", "for", "from", "in",
    "into", "nor", "of", "off", "on", "onto", "or", "out", "over",
    "per", "so", "than", "the", "to", "up", "via", "with", "yet",
  ]);

  const BUILTIN_UPPER_WORDS = new Set([
    "DJ", "MC", "EP", "LP", "CD", "DVD", "OST", "VIP", "BPM", "IDM",
    "EDM", "R&B", "UK", "US", "USA", "NYC", "LA", "TV", "FM", "AM",
    "II", "III", "IV", "VI", "VII", "VIII", "IX", "XI", "XII",
    "DIY", "VHS", "AI", "3D", "HQ", "HD", "FX", "SFX", "AKA",
  ]);

  // =========================================================================
  // 1. General Text / Date / Punctuation / Normalization Helpers
  // =========================================================================
  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function safeJsonParse(text, fallback = null) {
    try {
      return JSON.parse(text);
    } catch (_) {
      return fallback;
    }
  }

  function decodeHtmlEntities(str) {
    return String(str || "")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&#39;|&apos;/g, "'")
      .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
      .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(parseInt(d, 10)));
  }

  function fmtDuration(sec) {
    const s = Math.max(0, Math.round(Number(sec) || 0));
    if (!s) return "--:--";
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${m}:${String(r).padStart(2, "0")}`;
  }

  function formatBytes(bytes) {
    const b = Number(bytes) || 0;
    if (b >= 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(1)} MB`;
    if (b >= 1024) return `${(b / 1024).toFixed(0)} KB`;
    return `${b} B`;
  }

  function formatEpochDate(ms) {
    const n = Number(ms);
    if (!Number.isFinite(n) || n <= 0) return "";
    // Use Beijing time (+8h) to match NetEase publishTime midnight CST timestamps
    const d = new Date(n + 8 * 3600 * 1000);
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, "0");
    const day = String(d.getUTCDate()).padStart(2, "0");
    if (y < 1900 || y > 2100) return "";
    return `${y}-${m}-${day}`;
  }

  function normalizeDateStr(raw) {
    const s = String(raw || "").trim();
    if (!s) return "";
    if (/^\d{10,13}$/.test(s)) {
      const ms = s.length === 10 ? Number(s) * 1000 : Number(s);
      return formatEpochDate(ms);
    }
    const m = s.match(/(\d{4})[-/.年](\d{1,2})(?:[-/.月](\d{1,2}))?/);
    if (m) {
      const y = m[1];
      const mo = String(Math.min(12, Math.max(1, parseInt(m[2], 10)))).padStart(2, "0");
      const da = String(Math.min(31, Math.max(1, parseInt(m[3] || "1", 10)))).padStart(2, "0");
      return `${y}-${mo}-${da}`;
    }
    const yOnly = s.match(/^(\d{4})$/);
    if (yOnly) return `${yOnly[1]}-01-01`;
    const parsed = Date.parse(s);
    if (!Number.isNaN(parsed)) {
      const d = new Date(parsed);
      const y = d.getUTCFullYear();
      const mo = String(d.getUTCMonth() + 1).padStart(2, "0");
      const da = String(d.getUTCDate()).padStart(2, "0");
      if (y >= 1900 && y <= 2100) return `${y}-${mo}-${da}`;
    }
    return "";
  }

  function normalizeAlbumType(raw) {
    const s = String(raw || "").trim();
    if (!s) return "";
    if (ALBUM_TYPE_OPTIONS.includes(s)) return s;
    const low = s.toLowerCase();
    if (/\b(single|maxi-single)\b/.test(low) || low.includes("单曲")) return "Single";
    if (/\b(ep|mini-album)\b/.test(low)) return "EP";
    if (/\b(compilation|best of|greatest hits|anthology)\b/.test(low) || low.includes("精选")) return "精选集";
    if (/\b(various|va|collection)\b/.test(low) || low.includes("合集")) return "合集";
    if (/\bdemo\b/.test(low)) return "DEMO";
    return "专辑";
  }

  function cleanDiscogsArtistName(name) {
    return String(name || "")
      .replace(/\s*\(\d+\)\s*$/, "")
      .replace(/\*$/, "")
      .trim();
  }

  function hasCjk(s) {
    return /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff\uac00-\ud7af]/.test(String(s || ""));
  }

  const WESTERN_PUNCT_MAP = {
    "\u2018": "'",
    "\u2019": "'",
    "\u201a": "'",
    "\u201b": "'",
    "\u00b4": "'",
    "\u0060": "'",
    "\uff40": "'",
    "\u02bc": "'",
    "\u02b9": "'",
    "\u201c": '"',
    "\u201d": '"',
    "\u201e": '"',
    "\u201f": '"',
    "\uff08": "(",
    "\uff09": ")",
    "\uff3b": "[",
    "\uff3d": "]",
    "\uff1a": ":",
    "\uff1b": ";",
    "\uff0c": ",",
    "\uff01": "!",
    "\uff1f": "?",
    "\uff06": "&",
    "\uff0f": "/",
    "\uff0d": "-",
    "\u2013": "-",
    "\u2014": "-",
    "\u3000": " ",
  };

  function fixWesternPunctuation(str) {
    const raw = String(str || "");
    if (!raw || hasCjk(raw)) return raw;
    let out = raw.replace(/[\u2018\u2019\u201a\u201b\u00b4\u0060\uff40\u02bc\u02b9\u201c\u201d\u201e\u201f\uff08\uff09\uff3b\uff3d\uff1a\uff1b\uff0c\uff01\uff1f\uff06\uff0f\uff0d\u2013\u2014\u3000]/g, (ch) => WESTERN_PUNCT_MAP[ch] || ch);
    // Replace letter-adjacent prime (e.g. It′s -> It's) while keeping 5′3″
    out = out.replace(/([A-Za-z])\u2032([A-Za-z])/g, "$1'$2");
    out = out.replace(/\s{2,}/g, " ").trim();
    return out;
  }

  function formatTitleStandard(rawTitle, mode = "discogs", customUpperWords = "") {
    const base = fixWesternPunctuation(String(rawTitle || "").trim());
    if (!base) return "";
    if (mode === "punct") return base;
    if (hasCjk(base)) return base;

    const upperSet = new Set(BUILTIN_UPPER_WORDS);
    String(customUpperWords || "")
      .split(/[\s,，;；\n]+/)
      .map((w) => w.trim().toUpperCase())
      .filter(Boolean)
      .forEach((w) => upperSet.add(w));

    const tokens = base.split(/(\s+|[-/:()[\]])/);
    let wordIdx = 0;
    const wordPositions = [];
    tokens.forEach((tok, idx) => {
      if (/[A-Za-z]/.test(tok)) wordPositions.push(idx);
    });
    const lastWordPos = wordPositions.length ? wordPositions[wordPositions.length - 1] : -1;

    return tokens
      .map((tok, idx) => {
        if (!/[A-Za-z]/.test(tok)) return tok;
        const isFirst = wordIdx === 0;
        const isLast = idx === lastWordPos;
        const prevSep = idx > 0 ? tokens[idx - 1] : "";
        const afterMajorSep = /[:\-/(\[]/.test(prevSep);
        wordIdx += 1;

        const bareUpper = tok.replace(/^[^A-Za-z0-9&]+|[^A-Za-z0-9&]+$/g, "").toUpperCase();
        if (upperSet.has(bareUpper)) {
          return tok.toUpperCase();
        }
        const low = tok.toLowerCase();
        if (mode === "rym" && !isFirst && !isLast && !afterMajorSep && RYM_MINOR_WORDS.has(low)) {
          return low;
        }
        // Capitalize first letter; handle contractions like Don't / It's cleanly
        return low.replace(/(^[a-z]|(?<=')[a-z])/, (ch, _, offset) => {
          if (offset > 0) return ch.toLowerCase();
          return ch.toUpperCase();
        });
      })
      .join("");
  }

  function normMatchKey(str) {
    let s = String(str || "")
      .normalize("NFKC")
      .toLowerCase()
      .replace(/[\u2018\u2019\u00b4\u0060\u02bc]/g, "'")
      .replace(/\s*\((?:feat\.?|ft\.?|featuring|prod\.?)\s+[^)]*\)/gi, " ")
      .replace(/\s*\[(?:feat\.?|ft\.?|featuring|prod\.?)\s+[^\]]*\]/gi, " ")
      .replace(/[^a-z0-9\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]+/g, " ")
      .trim();
    return s;
  }

  function diceSimilarity(a, b) {
    const na = normMatchKey(a).replace(/\s+/g, "");
    const nb = normMatchKey(b).replace(/\s+/g, "");
    if (!na || !nb) return 0;
    if (na === nb) return 1;
    if (na.length < 2 || nb.length < 2) return na === nb ? 1 : 0;
    const bigrams = new Map();
    for (let i = 0; i < na.length - 1; i++) {
      const bg = na.slice(i, i + 2);
      bigrams.set(bg, (bigrams.get(bg) || 0) + 1);
    }
    let hits = 0;
    for (let i = 0; i < nb.length - 1; i++) {
      const bg = nb.slice(i, i + 2);
      const cnt = bigrams.get(bg) || 0;
      if (cnt > 0) {
        hits += 1;
        bigrams.set(bg, cnt - 1);
      }
    }
    return (2 * hits) / (na.length - 1 + (nb.length - 1));
  }

  function computeTitleSimilarity(a, b) {
    const base = diceSimilarity(a, b);
    if (base >= 0.96) return base;
    // Strip parenthetical suffixes like (Remastered) / (Album Version) for secondary comparison
    const stripParen = (x) => String(x || "").replace(/\s*[\(\[（【][^)\]）】]*[\)\]）】]\s*/g, " ").trim();
    const sA = stripParen(a);
    const sB = stripParen(b);
    let best = base;
    if (sA && sB && (sA !== a || sB !== b)) {
      best = Math.max(best, diceSimilarity(sA, sB) * 0.94);
    }
    // Cross-script Japanese Kana <-> Romaji boost if ResourceCore is loaded
    if (ResourceCore && typeof ResourceCore.generateCrossScriptVariants === "function") {
      try {
        const va = ResourceCore.generateCrossScriptVariants(a || "");
        const vb = ResourceCore.generateCrossScriptVariants(b || "");
        for (const x of va) {
          for (const y of vb) {
            best = Math.max(best, diceSimilarity(x, y) * 0.96);
          }
        }
      } catch (_) {}
    }
    return best;
  }

  // =========================================================================
  // 2. NetEase Song Quality & Copyright Status Classifier
  // =========================================================================
  function classifyNcmSongStatus(song) {
    const songCp = Number((song && song.cp) || 0);
    const isOfficialCopyright = songCp > 0;
    const priv = (song && song.privilege) || {};
    const maxbr = Number(priv.playMaxbr || priv.maxbr || 0);

    if (ResourceCore && typeof ResourceCore.classifyNcmTrackPlayability === "function") {
      try {
        const p = ResourceCore.classifyNcmTrackPlayability(song);
        if (p) {
          const rank = Number(p.qualityRank || 0);
          const playable = !!p.playable || p.status === "paid";
          const qualityLabel = p.status === "grey" ? "无音源(灰)" : p.quality || "标准 128k";
          const needsUpgrade = p.status === "grey" || rank < 4;
          return {
            playable: p.status !== "grey",
            qualityLabel,
            qualityRank: rank,
            needsUpgrade,
            isOfficialCopyright,
            sourceLabel: isOfficialCopyright ? "版权库" : "社区/无版权",
            maxbr,
            fee: Number(p.fee || 0),
          };
        }
      } catch (_) {}
    }
    const st = priv.st !== undefined ? Number(priv.st) : Number((song && song.st) || 0);
    const fee = priv.fee !== undefined ? Number(priv.fee) : Number((song && song.fee) || 0);
    const pl = Number(priv.pl || 0);
    const fl = Number(priv.fl || 0);
    const lvl = String(priv.maxBrLevel || priv.playMaxBrLevel || "").toLowerCase();
    const isGrey = st < 0 || (fee === 0 && pl === 0 && fl === 0 && !priv.payed);

    let qualityLabel = "无音源(灰)";
    let qualityRank = 0;
    if (!isGrey) {
      if (lvl === "jymaster") {
        qualityLabel = "超清母带";
        qualityRank = 6;
      } else if (lvl === "sky") {
        qualityLabel = "沉浸环绕";
        qualityRank = 5;
      } else if (lvl === "hires" || maxbr > 999000 || (song && song.hr)) {
        qualityLabel = "Hi-Res";
        qualityRank = 5;
      } else if (lvl === "lossless" || maxbr >= 999000 || (song && song.sq)) {
        qualityLabel = "SQ 无损";
        qualityRank = 4;
      } else if (lvl === "exhigh" || maxbr >= 320000 || (song && song.h)) {
        qualityLabel = "HQ 320k";
        qualityRank = 3;
      } else if (lvl === "higher" || maxbr >= 192000 || (song && song.m)) {
        qualityLabel = "较高 192k";
        qualityRank = 2;
      } else {
        qualityLabel = "标准 128k";
        qualityRank = 1;
      }
    }

    return {
      playable: !isGrey,
      qualityLabel,
      qualityRank,
      needsUpgrade: isGrey || qualityRank < 4,
      isOfficialCopyright,
      sourceLabel: isOfficialCopyright ? "版权库" : "社区/无版权",
      maxbr,
      fee,
    };
  }

  function normalizeNcmAlbumResponse(apiData) {
    const alb = (apiData && apiData.album) || {};
    const rawSongs = Array.isArray(apiData && apiData.songs) ? apiData.songs : [];
    const albumArtists = (Array.isArray(alb.artists) && alb.artists.length ? alb.artists : alb.artist ? [alb.artist] : [])
      .filter((a) => a && a.name)
      .map((a) => ({
        name: String(a.name || "").trim(),
        ncm_id: a.id ? String(a.id) : "",
        ncm_name: String(a.name || "").trim(),
        unlinked: !a.id,
      }));

    const songs = rawSongs.map((s, idx) => {
      const cdNum = Math.max(1, parseInt(String(s.cd || "1").replace(/\D/g, ""), 10) || 1);
      const trackNum = Math.max(1, Number(s.no) || idx + 1);
      const status = classifyNcmSongStatus(s);
      const artists = (Array.isArray(s.ar) ? s.ar : Array.isArray(s.artists) ? s.artists : [])
        .filter((a) => a && a.name)
        .map((a) => ({
          name: String(a.name || "").trim(),
          ncm_id: a.id ? String(a.id) : "",
          ncm_name: String(a.name || "").trim(),
          unlinked: !a.id,
        }));
      return {
        songId: String(s.id || ""),
        disc: cdNum,
        trackNo: trackNum,
        name: String(s.name || "").trim(),
        subTitle: Array.isArray(s.alia) ? s.alia.filter(Boolean).join("; ") : "",
        transName: Array.isArray(s.tns) ? s.tns.filter(Boolean).join(" / ") : "",
        artists,
        durationSec: s.dt ? Math.round(Number(s.dt) / 1000) : 0,
        status,
      };
    });

    songs.sort((a, b) => a.disc - b.disc || a.trackNo - b.trackNo);

    return {
      albumId: String(alb.id || ""),
      name: String(alb.name || "").trim(),
      subTitle: Array.isArray(alb.alias) ? alb.alias.filter(Boolean).join("; ") : "",
      transName: Array.isArray(alb.transNames) ? alb.transNames.filter(Boolean).join(" / ") : "",
      type: normalizeAlbumType(alb.type || "专辑"),
      company: String(alb.company || "").trim(),
      publishTime: formatEpochDate(alb.publishTime),
      description: String(alb.description || "").trim(),
      picUrl: String(alb.picUrl || "").replace(/^http:\/\//i, "https://"),
      artists: albumArtists,
      songs,
    };
  }

  // =========================================================================
  // 3. Pure-JS Binary Local Audio Header Parser (FLAC / WAV / MP3 / M4A / APE)
  // =========================================================================
  function readAscii(u8, off, len) {
    let out = "";
    const end = Math.min(u8.length, off + len);
    for (let i = off; i < end; i++) out += String.fromCharCode(u8[i]);
    return out;
  }

  function decodeUtf8(u8) {
    if (typeof TextDecoder === "function") {
      try {
        return new TextDecoder("utf-8", { fatal: false }).decode(u8);
      } catch (_) {}
    }
    let out = "";
    for (let i = 0; i < u8.length; i++) out += String.fromCharCode(u8[i]);
    return out;
  }

  function parseFlacHeaderBytes(u8) {
    const out = { format: "FLAC", durationSec: 0, sampleRate: 0, bitsPerSample: 0, channels: 0, tags: {} };
    if (!u8 || u8.length < 42 || readAscii(u8, 0, 4) !== "fLaC") return out;
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    let pos = 4;
    while (pos + 4 <= u8.length) {
      const header = u8[pos];
      const isLast = (header & 0x80) !== 0;
      const blockType = header & 0x7f;
      const blockLen = (u8[pos + 1] << 16) | (u8[pos + 2] << 8) | u8[pos + 3];
      pos += 4;
      if (pos + blockLen > u8.length) {
        // Still parse STREAMINFO if present
        if (blockType === 0 && pos + 18 <= u8.length) {
          const b10 = u8[pos + 10];
          const b11 = u8[pos + 11];
          const b12 = u8[pos + 12];
          const b13 = u8[pos + 13];
          const sr = (b10 << 12) | (b11 << 4) | (b12 >> 4);
          const ch = ((b12 >> 1) & 0x07) + 1;
          const bps = (((b12 & 0x01) << 4) | (b13 >> 4)) + 1;
          const hiSamples = b13 & 0x0f;
          const loSamples = dv.getUint32(pos + 14, false);
          const totalSamples = hiSamples * 4294967296 + loSamples;
          out.sampleRate = sr;
          out.channels = ch;
          out.bitsPerSample = bps;
          if (sr > 0 && totalSamples > 0) out.durationSec = Math.round(totalSamples / sr);
        }
        break;
      }
      if (blockType === 0 && blockLen >= 18) {
        const b10 = u8[pos + 10];
        const b11 = u8[pos + 11];
        const b12 = u8[pos + 12];
        const b13 = u8[pos + 13];
        const sr = (b10 << 12) | (b11 << 4) | (b12 >> 4);
        const ch = ((b12 >> 1) & 0x07) + 1;
        const bps = (((b12 & 0x01) << 4) | (b13 >> 4)) + 1;
        const hiSamples = b13 & 0x0f;
        const loSamples = dv.getUint32(pos + 14, false);
        const totalSamples = hiSamples * 4294967296 + loSamples;
        out.sampleRate = sr;
        out.channels = ch;
        out.bitsPerSample = bps;
        if (sr > 0 && totalSamples > 0) out.durationSec = Math.round(totalSamples / sr);
      } else if (blockType === 4 && blockLen >= 8) {
        // VORBIS_COMMENT
        let p = pos;
        const vendorLen = dv.getUint32(p, true);
        p += 4 + vendorLen;
        if (p + 4 <= pos + blockLen) {
          const count = dv.getUint32(p, true);
          p += 4;
          for (let i = 0; i < count && i < 100 && p + 4 <= pos + blockLen; i++) {
            const len = dv.getUint32(p, true);
            p += 4;
            if (p + len > pos + blockLen) break;
            const entry = decodeUtf8(u8.subarray(p, p + len));
            p += len;
            const eq = entry.indexOf("=");
            if (eq > 0) {
              const k = entry.slice(0, eq).trim().toUpperCase();
              const v = entry.slice(eq + 1).trim();
              if (v && !out.tags[k]) out.tags[k] = v;
            }
          }
        }
      }
      pos += blockLen;
      if (isLast) break;
    }
    return out;
  }

  function parseWavHeaderBytes(u8, totalFileSize = 0) {
    const out = { format: "WAV", durationSec: 0, sampleRate: 0, bitsPerSample: 0, channels: 0, tags: {} };
    if (!u8 || u8.length < 44 || readAscii(u8, 0, 4) !== "RIFF" || readAscii(u8, 8, 4) !== "WAVE") {
      return out;
    }
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    let pos = 12;
    let byteRate = 0;
    let dataBytes = 0;
    while (pos + 8 <= u8.length) {
      const id = readAscii(u8, pos, 4);
      const size = dv.getUint32(pos + 4, true);
      pos += 8;
      if (id === "fmt " && pos + 16 <= u8.length) {
        out.channels = dv.getUint16(pos + 2, true);
        out.sampleRate = dv.getUint32(pos + 4, true);
        byteRate = dv.getUint32(pos + 8, true);
        out.bitsPerSample = dv.getUint16(pos + 14, true);
      } else if (id === "data") {
        dataBytes = size;
        break;
      }
      pos += size + (size % 2);
    }
    if (!dataBytes && totalFileSize > 44) dataBytes = totalFileSize - 44;
    if (byteRate > 0 && dataBytes > 0) {
      out.durationSec = Math.round(dataBytes / byteRate);
    }
    return out;
  }

  function parseApeHeaderBytes(u8) {
    const out = { format: "APE", durationSec: 0, sampleRate: 0, bitsPerSample: 0, channels: 0, tags: {} };
    if (!u8 || u8.length < 76 || readAscii(u8, 0, 4) !== "MAC ") return out;
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    const version = dv.getUint16(4, true);
    if (version >= 3980) {
      const descBytes = dv.getUint32(8, true);
      const hdrOff = descBytes >= 52 ? descBytes : 52;
      if (hdrOff + 24 <= u8.length) {
        const blocksPerFrame = dv.getUint32(hdrOff + 4, true);
        const finalFrameBlocks = dv.getUint32(hdrOff + 8, true);
        const totalFrames = dv.getUint32(hdrOff + 12, true);
        out.bitsPerSample = dv.getUint16(hdrOff + 16, true);
        out.channels = dv.getUint16(hdrOff + 18, true);
        out.sampleRate = dv.getUint32(hdrOff + 20, true);
        if (totalFrames > 0 && out.sampleRate > 0) {
          const totalBlocks = (totalFrames - 1) * blocksPerFrame + finalFrameBlocks;
          out.durationSec = Math.round(totalBlocks / out.sampleRate);
        }
      }
    }
    return out;
  }

  function parseMp3HeaderBytes(u8, totalFileSize = 0) {
    const out = { format: "MP3", durationSec: 0, sampleRate: 0, bitsPerSample: 0, channels: 0, tags: {} };
    if (!u8 || u8.length < 16) return out;
    let offset = 0;
    let audioStart = 0;
    if (readAscii(u8, 0, 3) === "ID3" && u8.length >= 10) {
      const ver = u8[3];
      const tagSize =
        ((u8[6] & 0x7f) << 21) | ((u8[7] & 0x7f) << 14) | ((u8[8] & 0x7f) << 7) | (u8[9] & 0x7f);
      audioStart = 10 + tagSize;
      // Parse basic ID3v2.3 / v2.4 text frames within buffered bytes
      let p = 10;
      const limit = Math.min(u8.length, audioStart);
      const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
      while (p + 10 < limit) {
        const fid = readAscii(u8, p, 4);
        if (!/^[A-Z0-9]{4}$/.test(fid)) break;
        const fsize =
          ver === 4
            ? ((u8[p + 4] & 0x7f) << 21) | ((u8[p + 5] & 0x7f) << 14) | ((u8[p + 6] & 0x7f) << 7) | (u8[p + 7] & 0x7f)
            : dv.getUint32(p + 4, false);
        p += 10;
        if (fsize <= 0 || p + fsize > limit) break;
        if (fid === "TIT2" || fid === "TPE1" || fid === "TALB" || fid === "TRCK" || fid === "TPOS") {
          const enc = u8[p];
          const slice = u8.subarray(p + 1, p + fsize);
          let val = "";
          if (enc === 3) {
            val = decodeUtf8(slice);
          } else if (enc === 1 || enc === 2) {
            try {
              const le = enc === 1 && slice.length >= 2 && slice[0] === 0xff && slice[1] === 0xfe;
              const start = slice.length >= 2 && ((slice[0] === 0xff && slice[1] === 0xfe) || (slice[0] === 0xfe && slice[1] === 0xff)) ? 2 : 0;
              val = new TextDecoder(le ? "utf-16le" : "utf-16be").decode(slice.subarray(start));
            } catch (_) {}
          } else {
            val = readAscii(slice, 0, slice.length);
          }
          val = val.replace(/\u0000+$/g, "").trim();
          if (val) {
            if (fid === "TIT2") out.tags.TITLE = val;
            if (fid === "TPE1") out.tags.ARTIST = val;
            if (fid === "TALB") out.tags.ALBUM = val;
            if (fid === "TRCK") out.tags.TRACKNUMBER = val;
            if (fid === "TPOS") out.tags.DISCNUMBER = val;
          }
        }
        p += fsize;
      }
      offset = Math.min(u8.length - 4, audioStart);
    }
    // Find MPEG sync word
    const MPEG1_L3_BR = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0];
    const MPEG1_SR = [44100, 48000, 32000, 0];
    for (let i = Math.max(0, offset); i + 4 < u8.length; i++) {
      if (u8[i] === 0xff && (u8[i + 1] & 0xe0) === 0xe0) {
        const verBits = (u8[i + 1] >> 3) & 0x03;
        const layerBits = (u8[i + 1] >> 1) & 0x03;
        const brIdx = (u8[i + 2] >> 4) & 0x0f;
        const srIdx = (u8[i + 2] >> 2) & 0x03;
        const chanMode = (u8[i + 3] >> 6) & 0x03;
        if (verBits === 3 && layerBits === 1 && brIdx > 0 && brIdx < 15 && srIdx < 3) {
          const bitrateKbps = MPEG1_L3_BR[brIdx];
          const sr = MPEG1_SR[srIdx];
          out.sampleRate = sr;
          out.channels = chanMode === 3 ? 1 : 2;
          // Check Xing / Info VBR header
          const xingOff = i + 4 + (chanMode === 3 ? 17 : 32);
          if (xingOff + 12 <= u8.length) {
            const magic = readAscii(u8, xingOff, 4);
            if (magic === "Xing" || magic === "Info") {
              const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
              const flags = dv.getUint32(xingOff + 4, false);
              if (flags & 1) {
                const frames = dv.getUint32(xingOff + 8, false);
                out.durationSec = Math.round((frames * 1152) / sr);
                break;
              }
            }
          }
          if (totalFileSize > audioStart && bitrateKbps > 0) {
            out.durationSec = Math.round(((totalFileSize - audioStart) * 8) / (bitrateKbps * 1000));
          }
          break;
        }
      }
    }
    return out;
  }

  function parseM4aHeaderBytes(u8) {
    const out = { format: "M4A", durationSec: 0, sampleRate: 0, bitsPerSample: 0, channels: 0, tags: {} };
    if (!u8 || u8.length < 32) return out;
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    // Scan for mvhd box for duration
    for (let i = 0; i + 28 < u8.length; i++) {
      if (u8[i] === 0x6d && u8[i + 1] === 0x76 && u8[i + 2] === 0x68 && u8[i + 3] === 0x64) {
        const version = u8[i + 4];
        if (version === 0 && i + 24 < u8.length) {
          const timescale = dv.getUint32(i + 16, false);
          const dur = dv.getUint32(i + 20, false);
          if (timescale > 0 && dur > 0) {
            out.durationSec = Math.round(dur / timescale);
            out.sampleRate = timescale;
            break;
          }
        } else if (version === 1 && i + 36 < u8.length) {
          const timescale = dv.getUint32(i + 24, false);
          const hi = dv.getUint32(i + 28, false);
          const lo = dv.getUint32(i + 32, false);
          const dur = hi * 4294967296 + lo;
          if (timescale > 0 && dur > 0) {
            out.durationSec = Math.round(dur / timescale);
            out.sampleRate = timescale;
            break;
          }
        }
      }
    }
    return out;
  }

  function parseFilenameTrackInfo(rawName, relPath = "") {
    const base = String(rawName || "").replace(/\.[^.]+$/, "").trim();
    let disc = 0;
    let trackNo = 0;
    let title = base;

    // Infer disc from parent folder (e.g. CD2 / Disc 2 / D2)
    const dirMatch = String(relPath || "").match(/(?:^|[\\/])(?:cd|disc|disk|d)\s*0*(\d+)(?:[\\/]|$)/i);
    if (dirMatch) disc = parseInt(dirMatch[1], 10) || 0;

    // Leading patterns: "1-02 Title", "01.02 - Title", "2_03 Title"
    let m = title.match(/^0*(\d{1,2})\s*[-._]\s*0*(\d{1,3})\s*(?:[-–—.]\s*|\s+)(.+)$/);
    if (m) {
      disc = parseInt(m[1], 10) || disc || 1;
      trackNo = parseInt(m[2], 10) || 0;
      title = m[3].trim();
    } else {
      // Vinyl side A1 / B2
      m = title.match(/^([A-D])0*(\d{1,2})\s*(?:[-–—.]\s*|\s+)(.+)$/i);
      if (m) {
        trackNo = parseInt(m[2], 10) || 0;
        title = m[3].trim();
      } else {
        // Standard "01 - Title" or "01. Title" or "01 Title"
        m = title.match(/^0*(\d{1,3})\s*(?:[-–—.]\s*|\s+)(.+)$/);
        if (m) {
          trackNo = parseInt(m[1], 10) || 0;
          title = m[2].trim();
        }
      }
    }

    // Strip leading "Artist - Title" only if clearly separated and not part of title
    let artistFromName = "";
    const dashParts = title.split(/\s+-\s+/);
    if (dashParts.length === 2 && dashParts[0].length <= 40 && dashParts[1].length >= 1) {
      artistFromName = dashParts[0].trim();
      title = dashParts[1].trim();
    }

    return {
      disc: disc || 1,
      trackNo,
      title: title || base,
      artistFromName,
    };
  }

  async function parseLocalAudioFile(file, opts = {}) {
    const name = String((file && file.name) || "");
    const relPath = String(opts.relativePath || (file && file.webkitRelativePath) || name);
    const size = Number((file && file.size) || 0);
    const extMatch = name.match(/\.([^.]+)$/);
    const ext = extMatch ? extMatch[1].toLowerCase() : "";
    const oversized = size > MAX_NCM_AUDIO_BYTES;

    let meta = { format: ext.toUpperCase(), durationSec: 0, sampleRate: 0, bitsPerSample: 0, channels: 0, tags: {} };
    try {
      if (file && typeof file.slice === "function") {
        // Read up to 256 KB header slice (fast & enough for FLAC/WAV/APE/MP3/M4A headers + Vorbis/ID3 tags)
        const sliceLen = Math.min(size || 262144, 262144);
        const ab = await file.slice(0, sliceLen).arrayBuffer();
        const u8 = new Uint8Array(ab);
        if (ext === "flac") meta = parseFlacHeaderBytes(u8);
        else if (ext === "wav") meta = parseWavHeaderBytes(u8, size);
        else if (ext === "ape") meta = parseApeHeaderBytes(u8);
        else if (ext === "mp3") meta = parseMp3HeaderBytes(u8, size);
        else if (ext === "m4a") meta = parseM4aHeaderBytes(u8);
      }
    } catch (_) {}

    const fnInfo = parseFilenameTrackInfo(name, relPath);
    const tagTrackRaw = meta.tags.TRACKNUMBER || "";
    const tagDiscRaw = meta.tags.DISCNUMBER || "";
    const tagTrack = parseInt(String(tagTrackRaw).split("/")[0], 10) || 0;
    const tagDisc = parseInt(String(tagDiscRaw).split("/")[0], 10) || 0;

    return {
      id: opts.id || `af_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      name,
      relativePath: relPath,
      ext,
      format: meta.format || ext.toUpperCase(),
      size,
      oversized,
      durationSec: meta.durationSec || 0,
      sampleRate: meta.sampleRate || 0,
      bitsPerSample: meta.bitsPerSample || 0,
      channels: meta.channels || 0,
      disc: tagDisc || fnInfo.disc || 1,
      trackNo: tagTrack || fnInfo.trackNo || 0,
      title: String(meta.tags.TITLE || fnInfo.title || name).trim(),
      artist: String(meta.tags.ARTIST || fnInfo.artistFromName || "").trim(),
      album: String(meta.tags.ALBUM || "").trim(),
      file: file || null,
      fileHandle: opts.fileHandle || null,
    };
  }

  // =========================================================================
  // 4. Smart Alignment: Local Audio <-> NCM Songs & Reference Tracks <-> NCM Songs
  // =========================================================================
  function matchLocalFilesToNcmSongs(ncmSongs, localFiles) {
    const songs = Array.isArray(ncmSongs) ? ncmSongs : [];
    const files = Array.isArray(localFiles) ? localFiles : [];
    const bindings = new Map(); // songId -> { file, score, durationDiffSec, confidence, reason }
    if (!songs.length || !files.length) {
      return { bindings, unmatchedFiles: files.slice() };
    }

    const pairs = [];
    for (let si = 0; si < songs.length; si++) {
      const s = songs[si];
      for (let fi = 0; fi < files.length; fi++) {
        const f = files[fi];
        const titleSim = Math.max(
          computeTitleSimilarity(s.name, f.title),
          computeTitleSimilarity(s.name, parseFilenameTrackInfo(f.name, f.relativePath).title)
        );
        const sameTrack = s.trackNo > 0 && f.trackNo > 0 && s.trackNo === f.trackNo;
        const sameDisc = s.disc === f.disc;
        const durDiff = s.durationSec > 0 && f.durationSec > 0 ? Math.abs(s.durationSec - f.durationSec) : null;

        let score = titleSim * 0.65;
        if (sameDisc && sameTrack) score += 0.25;
        else if (sameTrack) score += 0.14;
        else if (si === fi && songs.length === files.length) score += 0.12;

        if (durDiff !== null) {
          if (durDiff <= 2) score += 0.15;
          else if (durDiff <= 5) score += 0.10;
          else if (durDiff <= 10) score += 0.04;
          else if (durDiff >= 25) score -= 0.12;
        }

        // Only consider reasonable matches (or exact positional match when counts equal & title/dur decent)
        if (score >= 0.28 || (sameDisc && sameTrack && (durDiff === null || durDiff <= 15))) {
          pairs.push({ si, fi, score, titleSim, sameDisc, sameTrack, durDiff });
        }
      }
    }

    pairs.sort((a, b) => b.score - a.score || (a.durDiff ?? 999) - (b.durDiff ?? 999));
    const usedSongs = new Set();
    const usedFiles = new Set();

    for (const p of pairs) {
      if (usedSongs.has(p.si) || usedFiles.has(p.fi)) continue;
      usedSongs.add(p.si);
      usedFiles.add(p.fi);
      const s = songs[p.si];
      const f = files[p.fi];
      let confidence = "low";
      if (p.titleSim >= 0.8 && (p.durDiff === null || p.durDiff <= 6)) confidence = "high";
      else if (p.score >= 0.62 && (p.durDiff === null || p.durDiff <= 10)) confidence = "medium";

      const reasons = [];
      if (p.titleSim >= 0.85) reasons.push("歌名吻合");
      else if (p.titleSim >= 0.5) reasons.push("歌名相近");
      if (p.sameDisc && p.sameTrack) reasons.push("曲序一致");
      if (p.durDiff !== null && p.durDiff <= 3) reasons.push(`时长吻合(Δ${p.durDiff}s)`);
      else if (p.durDiff !== null && p.durDiff > 8) reasons.push(`时长差${p.durDiff}s`);

      bindings.set(String(s.songId), {
        fileId: f.id,
        file: f,
        score: Number(p.score.toFixed(3)),
        titleSim: Number(p.titleSim.toFixed(3)),
        durationDiffSec: p.durDiff,
        confidence,
        reason: reasons.join(" · ") || "顺序匹配",
      });
    }

    // Fallback: if exact same track count and some songs are still unmatched (e.g. totally renamed tracks like "01.flac")
    if (songs.length === files.length) {
      for (let i = 0; i < songs.length; i++) {
        if (!usedSongs.has(i) && !usedFiles.has(i)) {
          const s = songs[i];
          const f = files[i];
          const durDiff = s.durationSec > 0 && f.durationSec > 0 ? Math.abs(s.durationSec - f.durationSec) : null;
          usedSongs.add(i);
          usedFiles.add(i);
          bindings.set(String(s.songId), {
            fileId: f.id,
            file: f,
            score: 0.35,
            titleSim: computeTitleSimilarity(s.name, f.title),
            durationDiffSec: durDiff,
            confidence: durDiff !== null && durDiff <= 5 ? "medium" : "low",
            reason: durDiff !== null ? `同曲数按序兜底(Δ${durDiff}s)` : "同曲数按序兜底",
          });
        }
      }
    }

    const unmatchedFiles = files.filter((_, idx) => !usedFiles.has(idx));
    return { bindings, unmatchedFiles };
  }

  function alignReferenceTracksToNcmSongs(ncmSongs, refTracks) {
    const songs = Array.isArray(ncmSongs) ? ncmSongs : [];
    const refs = Array.isArray(refTracks) ? refTracks : [];
    const map = new Map(); // songId -> refTrack
    if (!songs.length || !refs.length) return map;

    const pairs = [];
    for (let si = 0; si < songs.length; si++) {
      const s = songs[si];
      for (let ri = 0; ri < refs.length; ri++) {
        const r = refs[ri];
        const titleSim = computeTitleSimilarity(s.name, r.title);
        const sameDisc = Number(r.disc || 1) === Number(s.disc || 1);
        const sameNo = Number(r.trackNo || 0) === Number(s.trackNo || 0) && Number(s.trackNo || 0) > 0;
        const durDiff = s.durationSec > 0 && r.durationSec > 0 ? Math.abs(s.durationSec - r.durationSec) : null;
        let score = titleSim * 0.65;
        if (sameDisc && sameNo) score += 0.25;
        else if (si === ri && songs.length === refs.length) score += 0.18;
        if (durDiff !== null && durDiff <= 4) score += 0.12;
        if (score >= 0.3) pairs.push({ si, ri, score });
      }
    }
    pairs.sort((a, b) => b.score - a.score);
    const usedS = new Set();
    const usedR = new Set();
    for (const p of pairs) {
      if (usedS.has(p.si) || usedR.has(p.ri)) continue;
      usedS.add(p.si);
      usedR.add(p.ri);
      map.set(String(songs[p.si].songId), refs[p.ri]);
    }
    if (songs.length === refs.length) {
      for (let i = 0; i < songs.length; i++) {
        if (!usedS.has(i) && !usedR.has(i)) {
          map.set(String(songs[i].songId), refs[i]);
        }
      }
    }
    return map;
  }

  // =========================================================================
  // 5. Diff Calculators (Minimal Changed Fields Only!)
  // =========================================================================
  function sameArtistBindingList(aList, bList) {
    const norm = (arr) =>
      (Array.isArray(arr) ? arr : [])
        .map((x) => `${String(x.ncm_id || "").trim()}|${String(x.ncm_name || x.name || "").trim().toLowerCase()}`)
        .filter((x) => x !== "|");
    const na = norm(aList);
    const nb = norm(bList);
    return na.length === nb.length && na.every((v, i) => v === nb[i]);
  }

  function sameStringList(a, b) {
    const na = (Array.isArray(a) ? a : []).map((x) => String(x || "").trim()).filter(Boolean);
    const nb = (Array.isArray(b) ? b : []).map((x) => String(x || "").trim()).filter(Boolean);
    return na.length === nb.length && na.every((v, i) => v === nb[i]);
  }

  function computeAlbumEditDiff(original, draft, lockedMap = {}) {
    const orig = original || {};
    const cur = draft || {};
    const changes = {};
    const changedLabels = [];

    if (cur.replaceCover && cur.coverFile && !lockedMap.img) {
      changes.coverFile = cur.coverFile;
      changedLabels.push("专辑封面");
    }
    const textFields = [
      ["name", "albumName", "专辑名"],
      ["subTitle", "albumSubTitle", "副标题"],
      ["type", "type", "类型"],
      ["transName", "transName", "翻译名"],
      ["company", "company", "发行公司"],
      ["publishTime", "publishTime", "发行时间"],
      ["description", "production", "专辑介绍"],
    ];
    for (const [k, lockKey, label] of textFields) {
      if (lockedMap[lockKey]) continue;
      const ov = String(orig[k] || "").trim();
      const nv = String(cur[k] || "").trim();
      if (nv !== ov && nv !== "") {
        changes[k] = nv;
        changedLabels.push(label);
      }
    }
    if (!lockedMap.artistIds && Array.isArray(cur.artists) && cur.artists.length && !sameArtistBindingList(orig.artists, cur.artists)) {
      changes.artists = cur.artists;
      changedLabels.push("专辑艺人");
    }
    if (!lockedMap.songTags && Array.isArray(cur.genres) && !sameStringList(orig.genres, cur.genres) && cur.genres.length > 0) {
      changes.genres = cur.genres.slice(0, 3);
      changedLabels.push("曲风");
    }

    return {
      hasChanges: changedLabels.length > 0,
      changes,
      changedLabels,
    };
  }

  function computeSongEditDiff(origSong, editDraft) {
    const orig = origSong || {};
    const d = editDraft || {};
    const changes = {};
    const changedLabels = [];

    if (d.replaceAudio && d.localFileId) {
      changes.audio = {
        localFileId: d.localFileId,
        fileName: d.localFileName || "",
        errorType: Number(d.audioErrorType) || 2,
      };
      changedLabels.push("更换音源");
    }

    const nvName = String(d.name || "").trim();
    if (nvName && nvName !== String(orig.name || "").trim()) {
      changes.songName = nvName;
      changedLabels.push("歌曲名");
    }
    const nvSub = String(d.subTitle || "").trim();
    if (nvSub && nvSub !== String(orig.subTitle || "").trim()) {
      changes.songSubTitle = nvSub;
      changedLabels.push("副标题");
    }
    const nvTrans = String(d.transName || "").trim();
    if (nvTrans && nvTrans !== String(orig.transName || "").trim()) {
      changes.transName = nvTrans;
      changedLabels.push("翻译名");
    }
    const nvDate = normalizeDateStr(d.publishTime || "");
    if (nvDate && nvDate !== String(orig.publishTime || "").trim()) {
      changes.publishTime = nvDate;
      changedLabels.push("发行时间");
    }
    if (Array.isArray(d.languages) && d.languages.length > 0) {
      changes.languages = d.languages.slice();
      changedLabels.push("语种");
    }
    if (Number(d.originalCover) > 0) {
      changes.originalCover = Number(d.originalCover);
      changedLabels.push("原/翻唱");
    }
    if (Array.isArray(d.artists) && d.artists.length > 0 && !sameArtistBindingList(orig.artists, d.artists)) {
      changes.artists = d.artists.slice();
      changedLabels.push("艺人");
    }
    if (Array.isArray(d.lyricArtists) && d.lyricArtists.length > 0) {
      changes.lyricArtists = d.lyricArtists.slice();
      changedLabels.push("作词");
    }
    if (Array.isArray(d.composeArtists) && d.composeArtists.length > 0) {
      changes.composeArtists = d.composeArtists.slice();
      changedLabels.push("作曲");
    }
    if (Array.isArray(d.arrangeArtists) && d.arrangeArtists.length > 0) {
      changes.arrangeArtists = d.arrangeArtists.slice();
      changedLabels.push("编曲");
    }

    return {
      hasChanges: changedLabels.length > 0,
      changes,
      changedLabels,
    };
  }

  // =========================================================================
  // 6. Multi-Platform Reference Search & Direct URL Parser (7 Platforms)
  // =========================================================================
  function createSourceMetadataClient({ requestFn }) {
    if (typeof requestFn !== "function") {
      throw new Error("createSourceMetadataClient requires requestFn(url, opts)");
    }

    let mbNextAllowedAt = 0;
    let mbChain = Promise.resolve();
    function mbSerialized(fn) {
      const next = mbChain.then(async () => {
        const wait = Math.max(0, mbNextAllowedAt - Date.now());
        if (wait > 0) await sleep(wait);
        mbNextAllowedAt = Date.now() + 1250;
        return fn();
      });
      mbChain = next.catch(() => {});
      return next;
    }

    async function mbGetWithRetry(url, retries = 2) {
      const backoffs = [1600, 3000, 4800];
      let lastResp = null;
      for (let i = 0; i <= retries; i++) {
        lastResp = await mbSerialized(() =>
          requestFn(url, {
            headers: {
              Accept: "application/json",
              "User-Agent": "NcmSourceSwitcher/1.0 (https://github.com/Lucien23s/ncm-album-upload-helper)",
            },
            anonymous: true,
            timeout: 10000,
          })
        );
        if (!lastResp || (lastResp.status !== 503 && lastResp.status !== 429 && lastResp.status !== 502 && lastResp.status !== 504)) {
          return lastResp;
        }
        const raMatch = String(lastResp.headers || "").match(/retry-after:\s*(\d+)/i);
        const raMs = raMatch ? parseInt(raMatch[1], 10) * 1000 : 0;
        const waitMs = Math.min(6000, Math.max(raMs, backoffs[i] || 3000) + 250);
        mbNextAllowedAt = Math.max(mbNextAllowedAt, Date.now() + waitMs);
      }
      return lastResp;
    }

    let spotifyTokenCache = { key: "", token: "", expiresAt: 0 };

    async function getSpotifyToken(cid, csec) {
      const k = `${cid}:${csec}`;
      if (!cid || !csec) return "";
      if (spotifyTokenCache.key === k && spotifyTokenCache.token && Date.now() < spotifyTokenCache.expiresAt) {
        return spotifyTokenCache.token;
      }
      const basic = typeof btoa === "function" ? btoa(k) : Buffer.from(k).toString("base64");
      const r = await requestFn("https://accounts.spotify.com/api/token", {
        method: "POST",
        headers: {
          Authorization: `Basic ${basic}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        data: "grant_type=client_credentials",
        timeout: 9000,
      });
      const d = safeJsonParse(r.text);
      if (d && d.access_token) {
        spotifyTokenCache = {
          key: k,
          token: d.access_token,
          expiresAt: Date.now() + Math.max(60, Number(d.expires_in || 3600) - 60) * 1000,
        };
        return d.access_token;
      }
      return "";
    }

    function scoreCandidate(cand, queryAlbum, queryArtist) {
      const tSim = computeTitleSimilarity(queryAlbum, cand.title || "");
      const aSim = queryArtist ? computeTitleSimilarity(queryArtist, (cand.artists || []).join(" ")) : 0.7;
      let score = tSim * 0.62 + aSim * 0.38;
      if (cand.coverUrl) score += 0.03;
      if (cand.tracks && cand.tracks.length) score += 0.04;
      if (cand.releaseDate) score += 0.02;
      if (cand.company) score += 0.02;
      return Math.min(1, Number(score.toFixed(3)));
    }

    // --- 6A. Discogs ---
    function parseDiscogsTracks(tracklist) {
      const out = [];
      let disc = 1;
      let trackNo = 0;
      for (const t of Array.isArray(tracklist) ? tracklist : []) {
        if (!t) continue;
        if (t.type_ && t.type_ !== "track") continue;
        const pos = String(t.position || "").trim();
        const dm = pos.match(/^(\d+)[-./](\d+)$/);
        if (dm) {
          disc = parseInt(dm[1], 10) || 1;
          trackNo = parseInt(dm[2], 10) || trackNo + 1;
        } else {
          trackNo += 1;
        }
        let durSec = 0;
        const durM = String(t.duration || "").match(/^(\d+):(\d{1,2})$/);
        if (durM) durSec = parseInt(durM[1], 10) * 60 + parseInt(durM[2], 10);
        const trkArtists = Array.isArray(t.artists)
          ? t.artists.map((a) => cleanDiscogsArtistName(a.name)).filter(Boolean)
          : [];
        out.push({
          disc,
          trackNo,
          title: String(t.title || "").trim(),
          durationSec: durSec,
          artists: trkArtists,
        });
      }
      return out;
    }

    function parseDiscogsReleaseObj(data, urlFallback = "") {
      const artists = (Array.isArray(data.artists) ? data.artists : [])
        .map((a) => cleanDiscogsArtistName(a.name))
        .filter(Boolean);
      const labels = (Array.isArray(data.labels) ? data.labels : [])
        .map((l) => cleanDiscogsArtistName(l.name))
        .filter((n) => n && !/^not on label$/i.test(n));
      const formats = Array.isArray(data.formats) ? data.formats : [];
      const fmtDesc = formats
        .map((f) => [f.name, ...(Array.isArray(f.descriptions) ? f.descriptions : [])].filter(Boolean).join(" "))
        .join(", ");
      const cover =
        (Array.isArray(data.images) && (data.images.find((im) => im.type === "primary") || data.images[0])) || null;
      return {
        platform: "Discogs",
        id: String(data.id || ""),
        title: String(data.title || "").trim(),
        artists,
        releaseDate: normalizeDateStr(data.released || data.year || ""),
        company: labels[0] || "",
        albumType: normalizeAlbumType(fmtDesc || "专辑"),
        coverUrl: cover ? String(cover.uri || cover.resource_url || "") : "",
        coverWidth: cover ? Number(cover.width || 0) : 0,
        coverHeight: cover ? Number(cover.height || 0) : 0,
        url: String(data.uri || urlFallback || (data.id ? `https://www.discogs.com/release/${data.id}` : "")),
        editionNote: [data.country, data.year, fmtDesc].filter(Boolean).join(" · "),
        tracks: parseDiscogsTracks(data.tracklist),
      };
    }

    async function fetchDiscogsByUrl(url, token) {
      if (!token) throw new Error("需先在设置中配置 Discogs Token 才能解析 Discogs 接口");
      const headers = {
        Authorization: `Discogs token=${token}`,
        "User-Agent": "NcmSourceSwitcher/1.0",
      };
      const rm = String(url).match(/\/release\/(\d+)/i);
      const mm = String(url).match(/\/master\/(\d+)/i);
      let releaseId = rm ? rm[1] : "";
      if (!releaseId && mm) {
        const mr = await requestFn(`https://api.discogs.com/masters/${mm[1]}`, { headers, timeout: 9000 });
        const md = safeJsonParse(mr.text);
        if (mr.status !== 200 || !md) throw new Error(`Discogs Master 请求失败 (HTTP ${mr.status})`);
        releaseId = String(md.main_release || "");
        if (!releaseId) {
          return parseDiscogsReleaseObj(md, url);
        }
      }
      if (!releaseId) throw new Error("未能从 Discogs 链接识别 release/master ID");
      const rr = await requestFn(`https://api.discogs.com/releases/${releaseId}`, { headers, timeout: 9000 });
      const rd = safeJsonParse(rr.text);
      if (rr.status !== 200 || !rd) throw new Error(`Discogs Release 请求失败 (HTTP ${rr.status})`);
      return parseDiscogsReleaseObj(rd, url);
    }

    async function searchDiscogs(album, artist, token) {
      if (!token) {
        return { platform: "Discogs", items: [], status: "skipped", note: "未配置 Token" };
      }
      const headers = {
        Authorization: `Discogs token=${token}`,
        "User-Agent": "NcmSourceSwitcher/1.0",
      };
      const qs = new URLSearchParams({
        q: [artist, album].filter(Boolean).join(" "),
        type: "release",
        per_page: "6",
      });
      const sr = await requestFn(`https://api.discogs.com/database/search?${qs.toString()}`, { headers, timeout: 9000 });
      if (sr.status === 401 || sr.status === 403) {
        return { platform: "Discogs", items: [], status: "error", note: "Token 无效或受限" };
      }
      const sd = safeJsonParse(sr.text);
      const results = (sd && Array.isArray(sd.results) ? sd.results : []).slice(0, 3);
      const items = [];
      for (const hit of results) {
        try {
          const rid = hit.id;
          if (!rid) continue;
          const rr = await requestFn(`https://api.discogs.com/releases/${rid}`, { headers, timeout: 8500 });
          if (rr.status === 200) {
            const rd = safeJsonParse(rr.text);
            if (rd) items.push(parseDiscogsReleaseObj(rd));
          }
        } catch (_) {}
      }
      return { platform: "Discogs", items, status: items.length ? "ok" : "empty" };
    }

    // --- 6B. Apple Music (iTunes API) ---
    function upgradeAppleCover(url) {
      return String(url || "").replace(/\/\d+x\d+bb\.(jpg|png|webp)$/i, "/1400x1400bb.jpg");
    }

    async function fetchAppleAlbumDetail(collectionId, country = "US") {
      const r = await requestFn(
        `https://itunes.apple.com/lookup?id=${encodeURIComponent(collectionId)}&entity=song&country=${country}`,
        { timeout: 9000 }
      );
      const d = safeJsonParse(r.text);
      const rows = (d && Array.isArray(d.results) ? d.results : []);
      const col = rows.find((x) => x.wrapperType === "collection");
      if (!col) return null;
      const tracks = rows
        .filter((x) => x.wrapperType === "track" && x.kind === "song")
        .map((t, i) => ({
          disc: Number(t.discNumber) || 1,
          trackNo: Number(t.trackNumber) || i + 1,
          title: String(t.trackName || "").trim(),
          durationSec: t.trackTimeMillis ? Math.round(t.trackTimeMillis / 1000) : 0,
          artists: t.artistName ? [String(t.artistName).trim()] : [],
        }));
      const rawCopy = String(col.copyright || "").replace(/^[℗©\s\d-]+/, "").trim();
      return {
        platform: "Apple Music",
        id: String(col.collectionId || collectionId),
        title: String(col.collectionName || "").replace(/\s*-\s*(EP|Single)\s*$/i, "").trim(),
        artists: col.artistName ? [String(col.artistName).trim()] : [],
        releaseDate: normalizeDateStr(col.releaseDate || ""),
        company: rawCopy,
        albumType: normalizeAlbumType(col.collectionName || "专辑"),
        coverUrl: upgradeAppleCover(col.artworkUrl100 || col.artworkUrl60 || ""),
        url: String(col.collectionViewUrl || `https://music.apple.com/${country.toLowerCase()}/album/${collectionId}`),
        editionNote: [country, `${tracks.length} 首`].join(" · "),
        tracks,
      };
    }

    async function fetchAppleMusicByUrl(url) {
      const m = String(url).match(/music\.apple\.com\/([a-z]{2})\/album\/[^?]*?(\d{6,})/i) ||
        String(url).match(/[?&]id=(\d{6,})/i);
      if (!m) throw new Error("未能从 Apple Music 链接识别专辑 ID");
      const country = m[2] ? m[1].toUpperCase() : "US";
      const cid = m[2] || m[1];
      const detail = (await fetchAppleAlbumDetail(cid, country)) || (await fetchAppleAlbumDetail(cid, "US"));
      if (!detail) throw new Error("Apple Music 未返回该专辑详情");
      return detail;
    }

    async function searchAppleMusic(album, artist) {
      const term = [artist, album].filter(Boolean).join(" ");
      const country = hasCjk(term) ? "JP" : "US";
      const r = await requestFn(
        `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&entity=album&limit=5&country=${country}`,
        { timeout: 9000 }
      );
      const d = safeJsonParse(r.text);
      const hits = (d && Array.isArray(d.results) ? d.results : []).slice(0, 2);
      const items = [];
      for (const h of hits) {
        if (!h.collectionId) continue;
        try {
          const det = await fetchAppleAlbumDetail(h.collectionId, country);
          if (det) items.push(det);
        } catch (_) {}
      }
      return { platform: "Apple Music", items, status: items.length ? "ok" : "empty" };
    }

    // --- 6C. Deezer ---
    async function fetchDeezerAlbumDetail(albumId) {
      const r = await requestFn(`https://api.deezer.com/album/${encodeURIComponent(albumId)}`, { timeout: 8500 });
      if (r.status === 403) {
        const err = new Error("Deezer 地区受限 (HTTP 403)");
        err.isRegion403 = true;
        throw err;
      }
      const d = safeJsonParse(r.text);
      if (!d || d.error || !d.id) return null;
      const tracks = ((d.tracks && d.tracks.data) || []).map((t, i) => ({
        disc: Number(t.disk_number) || 1,
        trackNo: Number(t.track_position) || i + 1,
        title: String(t.title || "").trim(),
        durationSec: Number(t.duration) || 0,
        artists: t.artist && t.artist.name ? [String(t.artist.name).trim()] : [],
      }));
      return {
        platform: "Deezer",
        id: String(d.id),
        title: String(d.title || "").trim(),
        artists: d.artist && d.artist.name ? [String(d.artist.name).trim()] : [],
        releaseDate: normalizeDateStr(d.release_date || ""),
        company: String(d.label || "").trim(),
        albumType: normalizeAlbumType(d.record_type || "专辑"),
        coverUrl: String(d.cover_xl || d.cover_big || d.cover_medium || ""),
        url: String(d.link || `https://www.deezer.com/album/${d.id}`),
        editionNote: [d.record_type, `${tracks.length} 首`].filter(Boolean).join(" · "),
        tracks,
      };
    }

    async function fetchDeezerByUrl(url) {
      const m = String(url).match(/deezer\.com\/(?:[a-z]{2}\/)?album\/(\d+)/i);
      if (!m) throw new Error("未能从 Deezer 链接识别专辑 ID");
      const det = await fetchDeezerAlbumDetail(m[1]);
      if (!det) throw new Error("Deezer 未返回专辑详情");
      return det;
    }

    async function searchDeezer(album, artist) {
      const q = [artist, album].filter(Boolean).join(" ");
      const r = await requestFn(`https://api.deezer.com/search/album?q=${encodeURIComponent(q)}&limit=4`, { timeout: 8500 });
      if (r.status === 403) {
        return { platform: "Deezer", items: [], status: "error", note: "地区受限 (403)" };
      }
      const d = safeJsonParse(r.text);
      const hits = (d && Array.isArray(d.data) ? d.data : []).slice(0, 2);
      const items = [];
      for (const h of hits) {
        if (!h.id) continue;
        try {
          const det = await fetchDeezerAlbumDetail(h.id);
          if (det) items.push(det);
        } catch (_) {}
      }
      return { platform: "Deezer", items, status: items.length ? "ok" : "empty" };
    }

    // --- 6D. Bandcamp ---
    async function parseBandcampPage(url) {
      const r = await requestFn(url, { timeout: 9500 });
      const html = r.text || "";
      if (r.status !== 200 || !html) return null;

      let ld = null;
      const ldMatches = [...html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
      for (const m of ldMatches) {
        const obj = safeJsonParse(m[1]);
        if (obj && (obj["@type"] === "MusicAlbum" || obj["@type"] === "MusicRecording")) {
          ld = obj;
          break;
        }
      }
      let tralbum = null;
      const taMatch = html.match(/data-tralbum=["']([^"']+)["']/i);
      if (taMatch) tralbum = safeJsonParse(decodeHtmlEntities(taMatch[1]));

      const title = String((ld && ld.name) || (tralbum && tralbum.current && tralbum.current.title) || "").trim();
      if (!title) return null;
      const artistName = String(
        (ld && ld.byArtist && (ld.byArtist.name || ld.byArtist)) || (tralbum && tralbum.artist) || ""
      ).trim();
      const coverUrl = String((ld && ld.image) || "").replace(/_\d+\.(jpg|png)$/i, "_10.$1");
      const releaseDate = normalizeDateStr(
        (ld && ld.datePublished) || (tralbum && tralbum.album_release_date) || (tralbum && tralbum.current && tralbum.current.release_date) || ""
      );
      const publisher = String((ld && ld.publisher && ld.publisher.name) || "").trim();

      let tracks = [];
      if (tralbum && Array.isArray(tralbum.trackinfo) && tralbum.trackinfo.length) {
        tracks = tralbum.trackinfo.map((t, i) => ({
          disc: 1,
          trackNo: Number(t.track_num) || i + 1,
          title: String(t.title || "").trim(),
          durationSec: Math.round(Number(t.duration) || 0),
          artists: t.artist ? [String(t.artist).trim()] : artistName ? [artistName] : [],
        }));
      } else if (ld && ld.track && Array.isArray(ld.track.itemListElement)) {
        tracks = ld.track.itemListElement.map((el, i) => {
          const item = el.item || el;
          return {
            disc: 1,
            trackNo: Number(el.position) || i + 1,
            title: String(item.name || "").trim(),
            durationSec: 0,
            artists: artistName ? [artistName] : [],
          };
        });
      }

      return {
        platform: "Bandcamp",
        id: String((tralbum && tralbum.id) || url),
        title,
        artists: artistName ? [artistName] : [],
        releaseDate,
        company: publisher && publisher.toLowerCase() !== artistName.toLowerCase() ? publisher : "",
        albumType: tracks.length <= 2 ? "Single" : tracks.length <= 6 ? "EP" : "专辑",
        coverUrl,
        url: String(url).split("?")[0],
        editionNote: ["数字版", `${tracks.length} 首`].join(" · "),
        tracks,
      };
    }

    async function searchBandcamp(album, artist) {
      const q = [artist, album].filter(Boolean).join(" ");
      const r = await requestFn(
        `https://bandcamp.com/search?q=${encodeURIComponent(q)}&item_type=a`,
        { timeout: 9000 }
      );
      const html = r.text || "";
      const urls = [...new Set([...html.matchAll(/https:\/\/[a-z0-9-]+\.bandcamp\.com\/album\/[a-z0-9\-_%]+/gi)].map((m) => m[0]))].slice(0, 2);
      const items = [];
      for (const u of urls) {
        try {
          const det = await parseBandcampPage(u);
          if (det) items.push(det);
        } catch (_) {}
      }
      return { platform: "Bandcamp", items, status: items.length ? "ok" : "empty" };
    }

    // --- 6E. Spotify ---
    async function fetchSpotifyEmbed(aid) {
      const r = await requestFn(`https://open.spotify.com/embed/album/${encodeURIComponent(aid)}`, { timeout: 9000 });
      const html = r.text || "";
      const m = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/i);
      const nd = m && safeJsonParse(m[1]);
      const entity = nd && nd.props && nd.props.pageProps && nd.props.pageProps.state && nd.props.pageProps.state.data && nd.props.pageProps.state.data.entity;
      if (!entity || !entity.name) return null;
      const artists = (entity.artists || []).map((a) => String(a.name || "").trim()).filter(Boolean);
      const imgs = (entity.visualIdentity && entity.visualIdentity.image) || (entity.coverArt && entity.coverArt.sources) || [];
      imgs.sort((a, b) => (Number(b.maxWidth || b.width) || 0) - (Number(a.maxWidth || a.width) || 0));
      const tracks = (entity.trackList || []).map((t, i) => ({
        disc: 1,
        trackNo: i + 1,
        title: String(t.title || "").trim(),
        durationSec: t.duration ? Math.round(Number(t.duration) / 1000) : 0,
        artists: t.subtitle ? String(t.subtitle).split(/,\s*/).filter(Boolean) : artists,
      }));
      return {
        platform: "Spotify",
        id: String(aid),
        title: String(entity.name || "").trim(),
        artists,
        releaseDate: normalizeDateStr((entity.releaseDate && entity.releaseDate.isoString) || ""),
        company: "",
        albumType: tracks.length <= 2 ? "Single" : tracks.length <= 6 ? "EP" : "专辑",
        coverUrl: imgs[0] ? String(imgs[0].url || "") : "",
        url: `https://open.spotify.com/album/${aid}`,
        editionNote: `Embed · ${tracks.length} 首`,
        tracks,
      };
    }

    async function fetchSpotifyByUrl(url, cid, csec) {
      const m = String(url).match(/open\.spotify\.com\/(?:intl-[a-z-]+\/)?album\/([A-Za-z0-9]+)/i);
      if (!m) throw new Error("未能从 Spotify 链接识别专辑 ID");
      const aid = m[1];
      const tok = await getSpotifyToken(cid, csec);
      if (tok) {
        const r = await requestFn(`https://api.spotify.com/v1/albums/${aid}`, {
          headers: { Authorization: `Bearer ${tok}` },
          timeout: 9000,
        });
        const d = safeJsonParse(r.text);
        if (r.status === 200 && d && d.id) {
          const imgs = Array.isArray(d.images) ? d.images.slice().sort((a, b) => (b.width || 0) - (a.width || 0)) : [];
          return {
            platform: "Spotify",
            id: String(d.id),
            title: String(d.name || "").trim(),
            artists: (d.artists || []).map((a) => String(a.name || "").trim()).filter(Boolean),
            releaseDate: normalizeDateStr(d.release_date || ""),
            company: String(d.label || "").trim(),
            albumType: normalizeAlbumType(d.album_type || "专辑"),
            coverUrl: imgs[0] ? String(imgs[0].url || "") : "",
            coverWidth: imgs[0] ? Number(imgs[0].width || 0) : 0,
            coverHeight: imgs[0] ? Number(imgs[0].height || 0) : 0,
            url: `https://open.spotify.com/album/${d.id}`,
            editionNote: [d.album_type, `${(d.tracks && d.tracks.items && d.tracks.items.length) || 0} 首`].filter(Boolean).join(" · "),
            tracks: ((d.tracks && d.tracks.items) || []).map((t, i) => ({
              disc: Number(t.disc_number) || 1,
              trackNo: Number(t.track_number) || i + 1,
              title: String(t.name || "").trim(),
              durationSec: t.duration_ms ? Math.round(t.duration_ms / 1000) : 0,
              artists: (t.artists || []).map((a) => String(a.name || "").trim()).filter(Boolean),
            })),
          };
        }
      }
      const emb = await fetchSpotifyEmbed(aid);
      if (!emb) throw new Error("Spotify 专辑解析失败（可在设置中填写 Spotify API 凭证提升稳定性）");
      return emb;
    }

    async function searchSpotify(album, artist, cid, csec) {
      const tok = await getSpotifyToken(cid, csec);
      if (!tok) {
        return { platform: "Spotify", items: [], status: "skipped", note: "未配置凭证(支持直链)" };
      }
      const q = [artist, album].filter(Boolean).join(" ");
      const r = await requestFn(
        `https://api.spotify.com/v1/search?q=${encodeURIComponent(q)}&type=album&limit=3`,
        { headers: { Authorization: `Bearer ${tok}` }, timeout: 9000 }
      );
      const d = safeJsonParse(r.text);
      const hits = (d && d.albums && Array.isArray(d.albums.items) ? d.albums.items : []).slice(0, 2);
      const items = [];
      for (const h of hits) {
        try {
          const det = await fetchSpotifyByUrl(`https://open.spotify.com/album/${h.id}`, cid, csec);
          if (det) items.push(det);
        } catch (_) {}
      }
      return { platform: "Spotify", items, status: items.length ? "ok" : "empty" };
    }

    // --- 6F. MusicBrainz ---
    async function fetchMbRelease(mbid) {
      const r = await mbGetWithRetry(
        `https://musicbrainz.org/ws/2/release/${encodeURIComponent(mbid)}?inc=artists+recordings+labels+release-groups&fmt=json`,
        2
      );
      if (!r || r.status === 503 || r.status === 429) return null;
      const d = safeJsonParse(r.text);
      if (!d || !d.id) return null;
      const artists = (d["artist-credit"] || [])
        .map((c) => String((c.artist && c.artist.name) || c.name || "").trim())
        .filter(Boolean);
      const tracks = [];
      (d.media || []).forEach((med, mIdx) => {
        const disc = Number(med.position) || mIdx + 1;
        (med.tracks || []).forEach((t, tIdx) => {
          const ms = Number(t.length || (t.recording && t.recording.length) || 0);
          tracks.push({
            disc,
            trackNo: Number(t.position) || tIdx + 1,
            title: String(t.title || (t.recording && t.recording.title) || "").trim(),
            durationSec: ms > 0 ? Math.round(ms / 1000) : 0,
            artists: [],
          });
        });
      });
      const label = ((d["label-info"] || [])[0] && d["label-info"][0].label && d["label-info"][0].label.name) || "";
      const rg = d["release-group"] || {};
      const hasCover = !!(d["cover-art-archive"] && d["cover-art-archive"].front);
      return {
        platform: "MusicBrainz",
        id: String(d.id),
        title: String(d.title || "").trim(),
        artists,
        releaseDate: normalizeDateStr(d.date || rg["first-release-date"] || ""),
        company: label && !/^\[no label\]$/i.test(label) ? label : "",
        albumType: normalizeAlbumType(rg["primary-type"] || "专辑"),
        coverUrl: hasCover ? `https://coverartarchive.org/release/${d.id}/front-1200` : "",
        url: `https://musicbrainz.org/release/${d.id}`,
        editionNote: [d.country, d.date, `${tracks.length} 首`].filter(Boolean).join(" · "),
        tracks,
      };
    }

    async function fetchMusicBrainzByUrl(url) {
      const rm = String(url).match(/musicbrainz\.org\/release\/([0-9a-f-]{36})/i);
      if (!rm) throw new Error("未能从 MusicBrainz 链接识别 Release MBID");
      const det = await fetchMbRelease(rm[1]);
      if (!det) throw new Error("MusicBrainz 详情拉取受限或不存在");
      return det;
    }

    async function searchMusicBrainz(album, artist) {
      const esc = (s) => String(s || "").replace(/[+\-&|!(){}[\]^"~*?:\\/]/g, " ").trim();
      const q = artist ? `release:"${esc(album)}" AND artist:"${esc(artist)}"` : `release:"${esc(album)}"`;
      const r = await mbGetWithRetry(
        `https://musicbrainz.org/ws/2/release?query=${encodeURIComponent(q)}&limit=4&fmt=json`,
        2
      );
      if (!r || r.status === 503 || r.status === 429) {
        return { platform: "MusicBrainz", items: [], status: "error", note: "请求受限 (503)" };
      }
      const d = safeJsonParse(r.text);
      const hits = (d && Array.isArray(d.releases) ? d.releases : []).slice(0, 1);
      const items = [];
      for (const h of hits) {
        try {
          const det = await fetchMbRelease(h.id);
          if (det) items.push(det);
        } catch (_) {}
      }
      return { platform: "MusicBrainz", items, status: items.length ? "ok" : "empty" };
    }

    // --- 6G. YouTube Music ---
    async function ytmPost(endpoint, payload) {
      const r = await requestFn(`https://music.youtube.com/youtubei/v1/${endpoint}?prettyPrint=false`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://music.youtube.com",
          Referer: "https://music.youtube.com/",
        },
        data: JSON.stringify({
          context: {
            client: { clientName: "WEB_REMIX", clientVersion: "1.20250101.01.00", hl: "en", gl: "US" },
          },
          ...payload,
        }),
        timeout: 8500,
      });
      return r.status === 200 ? safeJsonParse(r.text) : null;
    }

    async function fetchYtmAlbum(browseId) {
      const data = await ytmPost("browse", { browseId });
      if (!data) return null;
      const jsonStr = JSON.stringify(data);
      const hdr =
        (data.contents &&
          data.contents.twoColumnBrowseResultsRenderer &&
          data.contents.twoColumnBrowseResultsRenderer.tabs &&
          data.contents.twoColumnBrowseResultsRenderer.tabs[0] &&
          data.contents.twoColumnBrowseResultsRenderer.tabs[0].tabRenderer &&
          data.contents.twoColumnBrowseResultsRenderer.tabs[0].tabRenderer.content &&
          data.contents.twoColumnBrowseResultsRenderer.tabs[0].tabRenderer.content.sectionListRenderer &&
          data.contents.twoColumnBrowseResultsRenderer.tabs[0].tabRenderer.content.sectionListRenderer.contents &&
          data.contents.twoColumnBrowseResultsRenderer.tabs[0].tabRenderer.content.sectionListRenderer.contents[0] &&
          data.contents.twoColumnBrowseResultsRenderer.tabs[0].tabRenderer.content.sectionListRenderer.contents[0]
            .musicResponsiveHeaderRenderer) ||
        null;
      const title =
        (hdr && hdr.title && hdr.title.runs && hdr.title.runs.map((x) => x.text).join("").trim()) || "";
      if (!title) return null;

      const subRuns = (hdr && hdr.subtitle && hdr.subtitle.runs) || [];
      const yearRun = subRuns.find((r) => /^\d{4}$/.test(String(r.text || "").trim()));
      const strapRuns = (hdr && hdr.straplineTextOne && hdr.straplineTextOne.runs) || [];
      const artists = strapRuns
        .map((r) => String(r.text || "").trim())
        .filter((t) => t && !/^[•,&\s]+$/.test(t));
      const thumbs = (hdr && hdr.thumbnail && hdr.thumbnail.musicThumbnailRenderer && hdr.thumbnail.musicThumbnailRenderer.thumbnail && hdr.thumbnail.musicThumbnailRenderer.thumbnail.thumbnails) || [];
      const rawThumb = thumbs.length ? thumbs[thumbs.length - 1].url : "";
      const coverUrl = String(rawThumb || "").replace(/=w\d+-h\d+[^&]*/i, "=w1200-h1200-l90-rj");

      // Collect tracks from musicResponsiveListItemRenderer entries
      const tracks = [];
      const walk = (node) => {
        if (!node || typeof node !== "object") return;
        if (node.musicResponsiveListItemRenderer) {
          const item = node.musicResponsiveListItemRenderer;
          const cols = item.flexColumns || [];
          const tTitle =
            cols[0] &&
            cols[0].musicResponsiveListItemFlexColumnRenderer &&
            cols[0].musicResponsiveListItemFlexColumnRenderer.text &&
            cols[0].musicResponsiveListItemFlexColumnRenderer.text.runs &&
            cols[0].musicResponsiveListItemFlexColumnRenderer.text.runs.map((r) => r.text).join("").trim();
          const fixedCols = item.fixedColumns || [];
          const durTxt =
            fixedCols[0] &&
            fixedCols[0].musicResponsiveListItemFixedColumnRenderer &&
            fixedCols[0].musicResponsiveListItemFixedColumnRenderer.text &&
            fixedCols[0].musicResponsiveListItemFixedColumnRenderer.text.runs &&
            fixedCols[0].musicResponsiveListItemFixedColumnRenderer.text.runs.map((r) => r.text).join("").trim();
          let durSec = 0;
          const dm = String(durTxt || "").match(/^(\d+):(\d{2})$/);
          if (dm) durSec = parseInt(dm[1], 10) * 60 + parseInt(dm[2], 10);
          if (tTitle) {
            tracks.push({
              disc: 1,
              trackNo: tracks.length + 1,
              title: tTitle,
              durationSec: durSec,
              artists: [],
            });
          }
          return;
        }
        if (Array.isArray(node)) node.forEach(walk);
        else Object.values(node).forEach(walk);
      };
      walk(data.contents);

      return {
        platform: "YouTube Music",
        id: String(browseId),
        title,
        artists,
        releaseDate: yearRun ? `${yearRun.text.trim()}-01-01` : "",
        company: "",
        albumType: normalizeAlbumType(subRuns.map((r) => r.text).join(" ") || "专辑"),
        coverUrl,
        url: `https://music.youtube.com/browse/${browseId}`,
        editionNote: [yearRun && yearRun.text, `${tracks.length} 首`].filter(Boolean).join(" · "),
        tracks,
      };
    }

    async function searchYouTubeMusic(album, artist) {
      const q = [artist, album].filter(Boolean).join(" ");
      const data = await ytmPost("search", { query: q, params: "EgWKAQIYAWoKEAMQBBAJEAoQBQ%3D%3D" });
      if (!data) return { platform: "YouTube Music", items: [], status: "error", note: "请求失败" };
      const browseIds = [];
      const walk = (node) => {
        if (!node || typeof node !== "object" || browseIds.length >= 2) return;
        if (node.browseEndpoint && typeof node.browseEndpoint.browseId === "string" && /^MPREb_/.test(node.browseEndpoint.browseId)) {
          if (!browseIds.includes(node.browseEndpoint.browseId)) browseIds.push(node.browseEndpoint.browseId);
        }
        if (Array.isArray(node)) node.forEach(walk);
        else Object.values(node).forEach(walk);
      };
      walk(data);
      const items = [];
      for (const bid of browseIds) {
        try {
          const det = await fetchYtmAlbum(bid);
          if (det) items.push(det);
        } catch (_) {}
      }
      return { platform: "YouTube Music", items, status: items.length ? "ok" : "empty" };
    }

    async function parseDirectReferenceUrl(url, settings = {}) {
      const u = String(url || "").trim();
      if (!/^https?:\/\//i.test(u)) throw new Error("请输入完整的 http(s) 专辑链接");
      if (/discogs\.com/i.test(u)) return fetchDiscogsByUrl(u, settings.discogsToken || "");
      if (/bandcamp\.com/i.test(u)) {
        const res = await parseBandcampPage(u);
        if (!res) throw new Error("Bandcamp 页面解析失败");
        return res;
      }
      if (/spotify\.com/i.test(u)) return fetchSpotifyByUrl(u, settings.spotifyClientId || "", settings.spotifyClientSecret || "");
      if (/music\.apple\.com/i.test(u)) return fetchAppleMusicByUrl(u);
      if (/deezer\.com/i.test(u)) return fetchDeezerByUrl(u);
      if (/musicbrainz\.org/i.test(u)) return fetchMusicBrainzByUrl(u);
      if (/music\.youtube\.com\/browse\/(MPREb_[A-Za-z0-9_-]+)/i.test(u)) {
        const bid = u.match(/browse\/(MPREb_[A-Za-z0-9_-]+)/i)[1];
        const det = await fetchYtmAlbum(bid);
        if (!det) throw new Error("YouTube Music 专辑解析失败");
        return det;
      }
      throw new Error("暂不支持该链接格式（支持 Discogs / Bandcamp / Spotify / Apple Music / Deezer / YouTube Music / MusicBrainz）");
    }

    async function searchAllPlatforms(album, artist, settings = {}, onPlatformDone = null) {
      const tasks = [
        { name: "Discogs", run: () => searchDiscogs(album, artist, settings.discogsToken || "") },
        { name: "Bandcamp", run: () => searchBandcamp(album, artist) },
        { name: "Apple Music", run: () => searchAppleMusic(album, artist) },
        { name: "Deezer", run: () => searchDeezer(album, artist) },
        { name: "Spotify", run: () => searchSpotify(album, artist, settings.spotifyClientId || "", settings.spotifyClientSecret || "") },
        { name: "YouTube Music", run: () => searchYouTubeMusic(album, artist) },
        { name: "MusicBrainz", run: () => searchMusicBrainz(album, artist) },
      ];

      const statuses = [];
      const allItems = [];
      await Promise.all(
        tasks.map(async (t) => {
          let res;
          try {
            res = await t.run();
          } catch (err) {
            res = { platform: t.name, items: [], status: "error", note: (err && err.message) || "异常" };
          }
          const st = {
            platform: t.name,
            status: res.status || "empty",
            count: (res.items || []).length,
            note: res.note || "",
          };
          statuses.push(st);
          for (const item of res.items || []) {
            item.matchScore = scoreCandidate(item, album, artist);
            allItems.push(item);
          }
          if (typeof onPlatformDone === "function") {
            try { onPlatformDone(st, res.items || []); } catch (_) {}
          }
        })
      );

      const prio = Array.isArray(settings.sourcePriority) && settings.sourcePriority.length
        ? settings.sourcePriority
        : DEFAULT_PLATFORM_PRIORITY;
      const prioRank = (p) => {
        const idx = prio.indexOf(p);
        return idx >= 0 ? idx : 99;
      };

      allItems.sort((a, b) => {
        const diff = (b.matchScore || 0) - (a.matchScore || 0);
        if (Math.abs(diff) > 0.08) return diff;
        return prioRank(a.platform) - prioRank(b.platform);
      });

      return { candidates: allItems, statuses };
    }

    return {
      searchAllPlatforms,
      parseDirectReferenceUrl,
      fetchDiscogsByUrl,
      fetchAppleMusicByUrl,
      fetchDeezerByUrl,
      parseBandcampPage,
      fetchSpotifyByUrl,
      fetchMusicBrainzByUrl,
      fetchYtmAlbum,
    };
  }

  return {
    ENGINE_VERSION,
    MAX_NCM_AUDIO_BYTES,
    ALLOWED_AUDIO_EXT_RE,
    ALLOWED_IMAGE_EXT_RE,
    AUDIO_ERROR_OPTIONS,
    ALBUM_TYPE_OPTIONS,
    ORIGINAL_COVER_OPTIONS,
    NCM_LANGUAGES,
    NCM_GENRES,
    DEFAULT_PLATFORM_PRIORITY,
    sleep,
    safeJsonParse,
    decodeHtmlEntities,
    fmtDuration,
    formatBytes,
    formatEpochDate,
    normalizeDateStr,
    normalizeAlbumType,
    fixWesternPunctuation,
    formatTitleStandard,
    normMatchKey,
    computeTitleSimilarity,
    classifyNcmSongStatus,
    normalizeNcmAlbumResponse,
    parseFlacHeaderBytes,
    parseWavHeaderBytes,
    parseApeHeaderBytes,
    parseMp3HeaderBytes,
    parseM4aHeaderBytes,
    parseFilenameTrackInfo,
    parseLocalAudioFile,
    matchLocalFilesToNcmSongs,
    alignReferenceTracksToNcmSongs,
    computeAlbumEditDiff,
    computeSongEditDiff,
    createSourceMetadataClient,
  };
});
