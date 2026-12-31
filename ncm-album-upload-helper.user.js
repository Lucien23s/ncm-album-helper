// ==UserScript==
// @name         网易云音乐专辑上传助手 (NCM Album Upload Helper)
// @namespace    https://github.com/Lucien23s/ncm-album-upload-helper
// @version      2.0.90
// @description  多平台查首版资料(Discogs/Bandcamp/Spotify/YouTube Music/Apple Music/Deezer/MusicBrainz) + 本地无损文件夹匹配 + 1:1封面处理 + Discogs/RYM曲目规范化 + 全量分页艺人ID绑定 + 一键自动填表（停在提交审核前）
// @author       Lucien23s
// @match        https://music.163.com/wiki/add-album*
// @match        https://music.163.com/#/wiki/add-album*
// @match        https://music.163.com/wiki/contribution*
// @match        https://music.163.com/#/wiki/contribution*
// @match        https://music.163.com/artist*
// @match        https://music.163.com/#/artist*
// @run-at       document-idle
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        unsafeWindow
// @connect      discogs.com
// @connect      bandcamp.com
// @connect      bcbits.com
// @connect      music.youtube.com
// @connect      googleusercontent.com
// @connect      ytimg.com
// @connect      itunes.apple.com
// @connect      music.apple.com
// @connect      mzstatic.com
// @connect      api.deezer.com
// @connect      dzcdn.net
// @connect      musicbrainz.org
// @connect      coverartarchive.org
// @connect      archive.org
// @connect      spotify.com
// @connect      scdn.co
// @connect      spotifycdn.com
// @connect      music.163.com
// @connect      raw.githubusercontent.com
// @updateURL    https://raw.githubusercontent.com/Lucien23s/ncm-album-helper/main/ncm-album-upload-helper.user.js
// @downloadURL  https://raw.githubusercontent.com/Lucien23s/ncm-album-helper/main/ncm-album-upload-helper.user.js
// ==/UserScript==

(function () {
  "use strict";

  // Record a lightweight music.163.com cookie beacon so NCM Resource Checker can detect
  // installation without this script ever injecting into external sites like RYM / Discogs.
  try {
    if (typeof location !== "undefined" && String(location.hostname || "").toLowerCase().endsWith("music.163.com")) {
      document.cookie = "ncm_ah_upload=1; path=/; max-age=31536000; SameSite=Lax";
    }
  } catch (_) {}

  function parseNcmArtistPageId(pathname, search) {
    if (!/^\/artist\/?$/.test(String(pathname || ""))) return "";
    try {
      const id = String(new URLSearchParams(search || "").get("id") || "").trim();
      return /^\d+$/.test(id) && Number(id) > 0 ? id : "";
    } catch (_) {
      return "";
    }
  }

  function mountArtistPageUploadShortcut(artistId) {
    if (!artistId || typeof document === "undefined") return;
    const BTN_ID = "ncm-helper-artist-upload-btn";
    const place = () => {
      if (document.getElementById(BTN_ID)) return true;
      const wikiLink = Array.from(document.querySelectorAll("a")).find((a) =>
        /补充或修改艺人资料/.test(a.textContent || "")
      );
      const host = wikiLink || document.getElementById("artist-name");
      if (!host) return false;
      const link = document.createElement("a");
      link.id = BTN_ID;
      link.href = `https://music.163.com/#/wiki/add-album?artistId=${artistId}`;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = "＋ 直接上传专辑";
      link.title = "网易云音乐专辑上传助手：跳过两步跳转，直接在新标签页打开该艺人的专辑上传页";
      Object.assign(link.style, {
        display: "inline-block",
        marginLeft: "10px",
        padding: "1px 10px",
        border: "1px solid #d43c33",
        borderRadius: "12px",
        color: "#d43c33",
        background: "transparent",
        fontSize: "12px",
        lineHeight: "20px",
        textDecoration: "none",
        whiteSpace: "nowrap",
        verticalAlign: "middle",
        transition: "background 0.15s, color 0.15s",
      });
      link.addEventListener("mouseenter", () => {
        link.style.background = "#d43c33";
        link.style.color = "#fff";
      });
      link.addEventListener("mouseleave", () => {
        link.style.background = "transparent";
        link.style.color = "#d43c33";
      });
      const liRow = wikiLink && wikiLink.closest ? wikiLink.closest("li") : null;
      if (liRow && liRow.parentNode) {
        const item = document.createElement("li");
        item.className = liRow.className;
        link.style.marginLeft = "0";
        item.appendChild(link);
        liRow.insertAdjacentElement("afterend", item);
      } else {
        host.insertAdjacentElement("afterend", link);
      }
      return true;
    };
    if (place()) return;
    const deadline = Date.now() + 15000;
    const timer = setInterval(() => {
      if (place() || Date.now() > deadline) clearInterval(timer);
    }, 500);
  }

  function isNcmContributionPage(pathname) {
    return /^\/wiki\/contribution(?:\/|$)/.test(String(pathname || ""));
  }

  function findNcmContributionAnchor(doc = document) {
    if (!doc || typeof doc.querySelectorAll !== "function") return null;
    const matches = Array.from(doc.querySelectorAll("a, button, span, div")).filter((el) =>
      /^\s*云小编个人中心\s*$/.test(String(el.textContent || ""))
    );
    if (!matches.length) return null;
    const innermost =
      matches.find((el) => !matches.some((other) => other !== el && typeof el.contains === "function" && el.contains(other))) ||
      matches[0];
    return typeof innermost.closest === "function" ? innermost.closest("a, button") || innermost : innermost;
  }

  function mountContributionPageUploadShortcut(doc = document, win = window) {
    if (!doc || typeof doc.createElement !== "function") return;
    const BTN_ID = "ncm-helper-contribution-upload-btn";
    const place = () => {
      if (doc.getElementById && doc.getElementById(BTN_ID)) return true;
      const anchor = findNcmContributionAnchor(doc);
      if (!anchor) return false;
      const link = doc.createElement("a");
      link.id = BTN_ID;
      link.href = "https://music.163.com/#/wiki/add-album?artistId=104700";
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = "点此上传专辑";
      link.title = "网易云音乐专辑上传助手：在新标签页打开专辑上传页";

      let anchorStyle = null;
      let parentStyle = null;
      try {
        if (win && typeof win.getComputedStyle === "function") {
          anchorStyle = win.getComputedStyle(anchor);
          if (anchor.parentElement) parentStyle = win.getComputedStyle(anchor.parentElement);
        }
      } catch (_) {}

      const anchorH = Number(anchor.offsetHeight || 0);
      const pillH = anchorH >= 26 && anchorH <= 42 ? anchorH : 32;
      Object.assign(link.style, {
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        height: `${pillH}px`,
        padding: "0 16px",
        border: "1px solid #e60026",
        borderRadius: "999px",
        background: "#e60026",
        color: "#fff",
        fontSize: "13px",
        fontWeight: "500",
        lineHeight: "1",
        textDecoration: "none",
        whiteSpace: "nowrap",
        boxSizing: "border-box",
        cursor: "pointer",
        transition: "background 0.15s, border-color 0.15s",
      });
      link.addEventListener("mouseenter", () => {
        link.style.background = "#c50021";
        link.style.borderColor = "#c50021";
      });
      link.addEventListener("mouseleave", () => {
        link.style.background = "#e60026";
        link.style.borderColor = "#e60026";
      });

      if (anchorStyle && anchorStyle.position === "absolute") {
        const rightPx = parseFloat(anchorStyle.right) || 0;
        const anchorW = Number(anchor.offsetWidth || 0) || 120;
        Object.assign(link.style, {
          position: "absolute",
          right: `${rightPx + anchorW + 12}px`,
          top: anchorStyle.top || "auto",
          bottom: anchorStyle.bottom || "auto",
          transform: anchorStyle.transform && anchorStyle.transform !== "none" ? anchorStyle.transform : "",
        });
        anchor.insertAdjacentElement("afterend", link);
      } else if (anchorStyle && anchorStyle.float === "right") {
        Object.assign(link.style, { float: "right", marginRight: "12px" });
        anchor.insertAdjacentElement("afterend", link);
      } else if (parentStyle && /flex/i.test(String(parentStyle.display || ""))) {
        Object.assign(link.style, { marginLeft: "auto", marginRight: "12px", flexShrink: "0" });
        anchor.insertAdjacentElement("beforebegin", link);
      } else {
        Object.assign(link.style, { marginRight: "12px", verticalAlign: "middle" });
        anchor.insertAdjacentElement("beforebegin", link);
      }
      return true;
    };
    if (place()) {
      setTimeout(place, 1200);
      return;
    }
    const deadline = Date.now() + 15000;
    const timer = setInterval(() => {
      if (place()) {
        clearInterval(timer);
        setTimeout(place, 1200);
      } else if (Date.now() > deadline) {
        clearInterval(timer);
      }
    }, 400);
  }

  // On artist pages (/artist?id=...), only inject the quick upload button and exit immediately.
  const artistPageId = parseNcmArtistPageId(location.pathname, location.search);
  if (artistPageId) {
    mountArtistPageUploadShortcut(artistPageId);
    return;
  }

  // On contribution page (/wiki/contribution), only inject the quick upload button and exit immediately.
  if (isNcmContributionPage(location.pathname)) {
    mountContributionPageUploadShortcut(document, window);
    return;
  }

  // NetEase loads the actual upload form inside iframe#g_iframe at /wiki/add-album.
  // Run only inside the frame that hosts the form so we have direct DOM access to the React form.
  if (!location.pathname.startsWith("/wiki/add-album")) {
    return;
  }

  // NetEase's submit API (/weapi/rep/ugc/add/artist/album) requires a valid ?artistId=... in the URL
  // (otherwise outer artistId is null and the origin rejects submission with HTTP 400).
  // The URL artistId does NOT need to match the album's artists, so auto-complete bare URLs with a valid ID.
  try {
    const qs = new URLSearchParams(location.search || "");
    if (!qs.get("artistId") && typeof location.replace === "function") {
      const lastTs = Number((typeof sessionStorage !== "undefined" && sessionStorage.getItem("ncm_helper_aid_ts")) || 0);
      if (Date.now() - lastTs > 5000) {
        if (typeof sessionStorage !== "undefined") sessionStorage.setItem("ncm_helper_aid_ts", String(Date.now()));
        qs.set("artistId", "104700");
        const nextPath = `/wiki/add-album?${qs.toString()}`;
        try {
          if (window.top && window.top !== window && window.top.history) {
            window.top.history.replaceState(null, "", `/#${nextPath}`);
          }
        } catch (_) {}
        location.replace(`${location.origin}${nextPath}`);
        return;
      }
    }
  } catch (_) {}

  function getUiContext() {
    try {
      if (window.top && window.top !== window && window.top.document && window.top.document.body) {
        return { uiDoc: window.top.document, uiWin: window.top, inTopFrame: true };
      }
    } catch (_) {}
    return { uiDoc: document, uiWin: window, inTopFrame: false };
  }

  // =========================================================================
  // 1. Constants & Persistent Storage
  // =========================================================================
  const STORAGE_SETTINGS_KEY = "ncm_helper_settings_v2";
  const STORAGE_ARTIST_CACHE_KEY = "ncm_helper_artist_cache_v2";
  const VA_NCM_ID = "104700";

  const NCM_LANGUAGES = [
    "纯音乐",
    "未知",
    "英语",
    "华语",
    "日语",
    "韩语",
    "德语",
    "法语",
    "西班牙语",
    "葡萄牙语",
    "意大利语",
    "印地语",
    "俄语",
    "泰语",
    "其他",
  ];

  // NetEase wiki/add-album official 23 secondary items under "华语"
  const NCM_CHINESE_SUB_LANGUAGES = [
    "国语", "粤语", "闽南语", "客家话", "重庆话", "四川话", "天津话", "东北话",
    "西安话", "河南话", "山东话", "山西话", "云南话", "长沙话", "上海话", "杭州话",
    "苏州话", "温州话", "南昌话", "海南话", "陕西话", "维吾尔语", "藏语",
  ];
  const NCM_CHINESE_SUB_SET = new Set(NCM_CHINESE_SUB_LANGUAGES);

  // NetEase wiki/add-album official 184 additional minority languages
  const NCM_OTHER_LANGUAGES = [
    "阿布哈兹语", "阿法尔语", "南非语", "阿坎语", "阿尔巴尼亚语", "阿姆哈拉语", "阿拉伯语", "阿拉贡语",
    "亚美尼亚语", "阿萨姆语", "阿瓦尔语", "阿维斯陀语", "艾马拉语", "阿塞拜疆语", "班巴拉语", "巴什基尔语",
    "巴斯克语", "白俄罗斯语", "孟加拉国语", "比哈尔语", "比斯拉马语", "波斯尼亚语", "布列塔尼语", "保加利亚语",
    "缅甸语", "加泰隆语", "查莫罗语", "车臣语", "尼扬贾语", "楚瓦什语", "康沃尔语", "科西嘉语",
    "克里语", "克罗地亚语", "捷克语", "丹麦语", "迪维希语", "荷兰语", "不丹语", "世界语",
    "爱沙尼亚语", "埃维语", "法罗语", "斐济语", "芬兰语", "富拉语", "加利西亚语", "格鲁吉亚语",
    "现代希腊语", "瓜拉尼语", "古吉拉特语", "海地克里奥尔语", "豪萨语", "希伯来语", "赫雷罗语", "希里莫图语",
    "匈牙利语", "国际语A", "印尼语", "国际语E", "爱尔兰语", "伊博语", "依努庇克语", "伊多语",
    "冰岛语", "因纽特语", "爪哇语", "格陵兰语", "卡纳达语", "卡努里语", "克什米尔语", "哈萨克语",
    "高棉语", "基库尤语", "卢旺达语", "吉尔吉斯语", "科米语", "刚果语", "库尔德语", "宽亚玛语",
    "拉丁语", "卢森堡语", "卢干达语", "林堡语", "林加拉语", "老挝语", "立陶宛语", "卢巴语",
    "拉脱维亚语", "马恩岛语", "马其顿语", "马达加斯加语", "马来语", "马拉亚拉姆语", "马耳他语", "毛利语",
    "马拉提语", "马绍尔语", "蒙古语", "瑙鲁语", "纳瓦霍语", "北恩德贝勒语", "尼泊尔语", "恩敦加语",
    "书面挪威语", "新挪威语", "挪威语", "南恩德贝勒语", "奥克语", "奥吉布瓦语", "古教会斯拉夫语", "奥洛莫语",
    "奥利亚语", "奥塞梯语", "旁遮普语", "巴利语", "波斯语", "波兰语", "普什图语", "凯楚亚语",
    "罗曼什语", "基隆迪语", "罗马尼亚语", "梵语", "萨丁尼亚语", "信德语", "北萨米语", "萨摩亚语",
    "桑戈语", "塞尔维亚语", "苏格兰盖尔语", "绍纳语", "僧伽罗语", "斯洛伐克语", "斯洛文尼亚语", "索马里语",
    "南索托语", "巽他语", "斯瓦希里语", "斯瓦特语", "瑞典语", "泰米尔语", "泰卢固语", "塔吉克斯坦语",
    "提格里尼亚语", "土库曼语", "他加禄语", "塞茨瓦纳语", "汤加语", "土耳其语", "宗加语", "塔塔尔语",
    "特威语", "塔希提语", "乌克兰语", "乌尔都语", "乌兹别克语", "文达语", "越南语", "沃拉普克语",
    "沃伦语", "威尔士语", "沃洛夫语", "弗里西亚语", "科萨语", "依地语", "约鲁巴语", "壮语",
    "祖鲁语", "彝语", "印第安语", "菲律宾语", "古典希腊语", "低地苏格兰语", "夏威夷语", "拿坡里语",
    "波纳佩语", "萨利什语系", "拉贾斯坦语", "卡多语", "达科他语", "伊朗语支", "卡巴尔达语", "钵罗钵语",
  ];
  const NCM_ALL_LANGUAGES = [...NCM_LANGUAGES, ...NCM_CHINESE_SUB_LANGUAGES, ...NCM_OTHER_LANGUAGES];
  const NCM_ALL_LANGUAGES_SET = new Set(NCM_ALL_LANGUAGES);
  const NCM_EXCLUSIVE_LANGUAGES = new Set(["纯音乐", "未知", "其他"]); // 网易云规则：三者只能单独存在，不可与其他语种共存
  const MAX_NCM_GENRES = 3;

  function isValidNcmLanguage(lang) {
    return NCM_ALL_LANGUAGES_SET.has(String(lang || "").trim());
  }

  function normalizeLanguageList(raw, fallback = ["纯音乐"]) {
    const items = Array.isArray(raw)
      ? raw
      : typeof raw === "string"
      ? raw.split(/[,，/]+/)
      : [];
    const out = [];
    for (const item of items) {
      const s = String(item || "").trim();
      if (s && isValidNcmLanguage(s) && !out.includes(s)) out.push(s);
    }
    if (!out.length) return Array.isArray(fallback) ? [...fallback] : [];
    const ex = out.find((x) => NCM_EXCLUSIVE_LANGUAGES.has(x));
    if (ex && out.length > 1) return [out[0]];
    return out;
  }

  function isLanguageLockedByExclusive(currentList, candidateLang) {
    const arr = Array.isArray(currentList) ? currentList : [];
    if (arr.includes(candidateLang)) return false;
    if (!arr.length) return false;
    const hasExclusive = arr.some((x) => NCM_EXCLUSIVE_LANGUAGES.has(x));
    if (hasExclusive) return true;
    return NCM_EXCLUSIVE_LANGUAGES.has(candidateLang);
  }

  function toggleLanguageSelection(currentList, lang) {
    const arr = Array.isArray(currentList) ? [...currentList] : [];
    const clean = String(lang || "").trim();
    if (!isValidNcmLanguage(clean)) {
      return { list: arr, blocked: true, reason: `无效的网易云语种：${clean}` };
    }
    if (arr.includes(clean)) {
      return { list: arr.filter((x) => x !== clean), blocked: false, reason: "" };
    }
    const existingEx = arr.find((x) => NCM_EXCLUSIVE_LANGUAGES.has(x));
    if (existingEx) {
      return {
        list: arr,
        blocked: true,
        reason: `「${existingEx}」只能单独存在，不允许与其他语种同时勾选！请先取消「${existingEx}」。`,
      };
    }
    if (NCM_EXCLUSIVE_LANGUAGES.has(clean) && arr.length > 0) {
      return {
        list: arr,
        blocked: true,
        reason: `「${clean}」只能单独存在，不允许与其他语种同时勾选！请先取消已选语种。`,
      };
    }
    arr.push(clean);
    return { list: arr, blocked: false, reason: "" };
  }

  function filterNcmLanguages(query = "", category = "all") {
    const q = String(query || "").trim().toLowerCase();
    let pool;
    if (category === "common") pool = NCM_LANGUAGES;
    else if (category === "chinese") pool = NCM_CHINESE_SUB_LANGUAGES;
    else if (category === "other") pool = NCM_OTHER_LANGUAGES;
    else pool = NCM_ALL_LANGUAGES;
    if (!q) return [...pool];
    return pool.filter((l) => l.toLowerCase().includes(q));
  }

  function toggleGenreSelection(currentList, genre, maxCount = MAX_NCM_GENRES) {
    const arr = Array.isArray(currentList) ? [...currentList] : [];
    if (arr.includes(genre)) {
      return { list: arr.filter((x) => x !== genre), blocked: false };
    }
    if (arr.length >= maxCount) {
      return { list: arr, blocked: true };
    }
    arr.push(genre);
    return { list: arr, blocked: false };
  }

  function formatSubtitlePreset(kind, rawName) {
    const clean = String(rawName || "")
      .trim()
      .replace(/^[《<「『]+|[》>」』]+$/g, "")
      .trim();
    if (!clean) return "";
    if (kind === "game") return `游戏《${clean}》原声带`;
    if (kind === "movie") return `电影《${clean}》原声带`;
    return clean;
  }

  // NetEase wiki/add-album official genres (UI shows Chinese only; customized priority order)
  const NCM_GENRES = [
    "电子",
    "流行",
    "摇滚",
    "民谣",
    "嘻哈说唱",
    "R&B",
    "爵士",
    "古典",
    "金属",
    "放克",
    "蓝调",
    "雷鬼",
    "朋克",
    "新世纪",
    "中国传统特色",
    "轻音乐",
    "原声带",
    "世界音乐",
    "另类/独立",
    "儿童",
    "拉丁音乐",
    "乡村",
    "二次元",
    "国风",
    "慢摇DJ",
    "纯演奏音乐",
  ];

  const DEFAULT_SOURCE_PRIORITY = ["Discogs", "Bandcamp", "Spotify", "Apple Music", "YouTube Music", "Deezer", "MusicBrainz"];

  function normalizeSourcePriority(raw) {
    const valid = new Set(DEFAULT_SOURCE_PRIORITY);
    const out = [];
    if (Array.isArray(raw)) {
      for (const p of raw) {
        if (valid.has(p) && !out.includes(p)) out.push(p);
      }
    }
    const origSet = new Set(out);
    // When migrating a user's saved list that already contains YouTube Music & MusicBrainz (missing newly added Deezer),
    // insert Deezer right after YouTube Music (or Apple Music if YTM absent); append other missing platforms in default order.
    if (origSet.has("MusicBrainz") && !out.includes("Deezer")) {
      const anchor = origSet.has("YouTube Music") ? "YouTube Music" : origSet.has("Apple Music") ? "Apple Music" : null;
      if (anchor) out.splice(out.indexOf(anchor) + 1, 0, "Deezer");
    }
    for (const p of DEFAULT_SOURCE_PRIORITY) {
      if (!out.includes(p)) out.push(p);
    }
    return out;
  }

  // Built-in vowel-containing standard acronyms (collision-free; pure-consonant / X&Y / alphanumeric codes are handled by rules)
  const KNOWN_UPPERCASE_GROUPS = [
    {
      label: "音乐 / 音频 / 格式",
      words: [
        "EP", "OST", "VIP", "IDM", "EDM", "EBM", "UKG", "MIDI",
        "WAV", "FLAC", "AAC", "AIFF", "ALAC", "SACD", "OGG",
        "EQ", "DIY", "AKA", "LFO", "DAW", "VCO", "VCA", "ADSR",
      ],
    },
    {
      label: "厂牌 / 通用 / 机构",
      words: [
        "EMI", "RCA", "ECM",
        "OK", "UK", "USA", "NYC", "UFO", "FBI", "CIA", "NASA",
        "CPU", "GPU", "SOS", "POV", "USB", "HDMI", "HBO",
        "NATO", "UNESCO", "MDMA", "ADHD", "ASAP",
      ],
    },
  ];
  const KNOWN_UPPERCASE_ACRONYMS = new Set(KNOWN_UPPERCASE_GROUPS.flatMap((g) => g.words));

  function normalizeDisabledBuiltinUpperWords(raw) {
    const out = [];
    const seen = new Set();
    let items = [];
    if (raw instanceof Set) items = Array.from(raw);
    else if (Array.isArray(raw)) items = raw;
    else if (typeof raw === "string") items = raw.split(/[\s,，;；、]+/);
    for (const it of items) {
      const w = String(it || "").trim().toUpperCase();
      if (w && KNOWN_UPPERCASE_ACRONYMS.has(w) && !seen.has(w)) {
        seen.add(w);
        out.push(w);
      }
    }
    return out;
  }

  function buildUpperWordOpts(settingsObj) {
    const s = settingsObj && typeof settingsObj === "object" ? settingsObj : {};
    return {
      custom: String(s.custom_uppercase_words || ""),
      disabledBuiltin: normalizeDisabledBuiltinUpperWords(s.disabled_builtin_uppercase_words),
    };
  }

  const DEFAULT_SETTINGS = {
    discogs_token: "",
    spotify_client_id: "",
    spotify_client_secret: "",
    source_priority: [...DEFAULT_SOURCE_PRIORITY],
    cover_stretch_threshold: 1.2,
    cover_min_size: 600,
    default_genre: "",
    default_language: "",
    default_title_format: "title_all", // title_all / title_rym / lower / upper
    custom_uppercase_words: "",
    disabled_builtin_uppercase_words: [],
    track_number_mode: "per_disc", // per_disc (跨碟重置为1) / continuous (跨碟连续递增)
    match_warn_threshold: 95, // 自动填表前整体匹配度警告阈值 (%)
    default_audio_start_in: "", // "", "music", "downloads", "desktop", "documents"
    default_audio_dir_name: "", // 已绑定的默认音频起始目录名称（句柄持久化于 IndexedDB）
  };

  function storeGet(key, fallback) {
    try {
      if (typeof GM_getValue === "function") {
        const raw = GM_getValue(key, null);
        if (raw !== null && raw !== undefined) {
          return typeof raw === "string" ? JSON.parse(raw) : raw;
        }
      }
    } catch (_) {}
    try {
      const raw = localStorage.getItem(key);
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    return fallback;
  }

  function storeSet(key, value) {
    const serialized = JSON.stringify(value);
    try {
      if (typeof GM_setValue === "function") {
        GM_setValue(key, serialized);
      }
    } catch (_) {}
    try {
      localStorage.setItem(key, serialized);
    } catch (_) {}
  }

  function normalizeSettingsObject(rawObj) {
    const merged = { ...DEFAULT_SETTINGS, ...(rawObj && typeof rawObj === "object" ? rawObj : {}) };
    merged.discogs_token = String(merged.discogs_token || "").trim();
    merged.spotify_client_id = String(merged.spotify_client_id || "").trim();
    merged.spotify_client_secret = String(merged.spotify_client_secret || "").trim();
    merged.source_priority = normalizeSourcePriority(merged.source_priority);
    const thrCover = parseFloat(merged.cover_stretch_threshold);
    merged.cover_stretch_threshold = Number.isFinite(thrCover) && thrCover >= 1.0 && thrCover <= 2.0 ? thrCover : 1.2;
    merged.cover_min_size = 600;
    const rawGenre = rawObj && Object.prototype.hasOwnProperty.call(rawObj, "default_genre") ? rawObj.default_genre : DEFAULT_SETTINGS.default_genre;
    merged.default_genre = rawGenre === "" ? "" : NCM_GENRES.includes(rawGenre) ? rawGenre : "";
    const rawLang = rawObj && Object.prototype.hasOwnProperty.call(rawObj, "default_language") ? rawObj.default_language : DEFAULT_SETTINGS.default_language;
    merged.default_language = rawLang === "" ? "" : isValidNcmLanguage(rawLang) ? String(rawLang).trim() : "";
    merged.default_title_format = ["title_all", "title_rym", "lower", "upper"].includes(merged.default_title_format)
      ? merged.default_title_format
      : "title_all";
    merged.custom_uppercase_words = String(merged.custom_uppercase_words || "").trim();
    merged.disabled_builtin_uppercase_words = normalizeDisabledBuiltinUpperWords(merged.disabled_builtin_uppercase_words);
    merged.track_number_mode = merged.track_number_mode === "continuous" ? "continuous" : "per_disc";
    const thrMatch = Number(merged.match_warn_threshold);
    merged.match_warn_threshold = Number.isFinite(thrMatch) && thrMatch >= 50 && thrMatch <= 100 ? thrMatch : 95;
    merged.default_audio_start_in = ["", "music", "downloads", "desktop", "documents"].includes(merged.default_audio_start_in)
      ? merged.default_audio_start_in
      : "";
    merged.default_audio_dir_name = String(merged.default_audio_dir_name || "").trim();
    return merged;
  }

  function loadSettings() {
    return normalizeSettingsObject(storeGet(STORAGE_SETTINGS_KEY, {}) || {});
  }

  function saveSettingsStore(s) {
    const merged = normalizeSettingsObject(s);
    storeSet(STORAGE_SETTINGS_KEY, merged);
    return merged;
  }

  const AUDIO_DIR_IDB_NAME = "ncm_helper_fs_v1";
  const AUDIO_DIR_IDB_STORE = "handles";
  const AUDIO_DIR_IDB_KEY = "default_audio_dir";
  const WELL_KNOWN_AUDIO_DIR_LABELS = {
    music: "系统「音乐」文件夹",
    downloads: "系统「下载」文件夹",
    desktop: "系统「桌面」",
    documents: "系统「文档」文件夹",
  };

  function getDirectoryPickerWindow(preferredWin = null) {
    const candidates = [preferredWin, getUiContext().uiWin, window];
    for (const w of candidates) {
      try {
        if (w && typeof w.showDirectoryPicker === "function") return w;
      } catch (_) {}
    }
    return null;
  }

  function openAudioDirHandleDb(targetWin = null) {
    return new Promise((resolve) => {
      try {
        const idb = (targetWin && targetWin.indexedDB) || (typeof indexedDB !== "undefined" ? indexedDB : null);
        if (!idb) {
          resolve(null);
          return;
        }
        const req = idb.open(AUDIO_DIR_IDB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(AUDIO_DIR_IDB_STORE)) {
            db.createObjectStore(AUDIO_DIR_IDB_STORE);
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch (_) {
        resolve(null);
      }
    });
  }

  async function loadSavedAudioDirHandle(targetWin = null) {
    const db = await openAudioDirHandleDb(targetWin);
    if (!db) return null;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(AUDIO_DIR_IDB_STORE, "readonly");
        const req = tx.objectStore(AUDIO_DIR_IDB_STORE).get(AUDIO_DIR_IDB_KEY);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
        tx.oncomplete = () => { try { db.close(); } catch (_) {} };
        tx.onerror = () => { try { db.close(); } catch (_) {} };
      } catch (_) {
        try { db.close(); } catch (__) {}
        resolve(null);
      }
    });
  }

  async function saveAudioDirHandle(handle, targetWin = null) {
    if (!handle) return false;
    const db = await openAudioDirHandleDb(targetWin);
    if (!db) return false;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(AUDIO_DIR_IDB_STORE, "readwrite");
        tx.objectStore(AUDIO_DIR_IDB_STORE).put(handle, AUDIO_DIR_IDB_KEY);
        tx.oncomplete = () => {
          try { db.close(); } catch (_) {}
          resolve(true);
        };
        tx.onerror = () => {
          try { db.close(); } catch (_) {}
          resolve(false);
        };
      } catch (_) {
        try { db.close(); } catch (__) {}
        resolve(false);
      }
    });
  }

  async function clearSavedAudioDirHandle(targetWin = null) {
    const db = await openAudioDirHandleDb(targetWin);
    if (!db) return;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(AUDIO_DIR_IDB_STORE, "readwrite");
        tx.objectStore(AUDIO_DIR_IDB_STORE).delete(AUDIO_DIR_IDB_KEY);
        tx.oncomplete = () => {
          try { db.close(); } catch (_) {}
          resolve();
        };
        tx.onerror = () => {
          try { db.close(); } catch (_) {}
          resolve();
        };
      } catch (_) {
        try { db.close(); } catch (__) {}
        resolve();
      }
    });
  }

  const SCRIPT_VERSION = "2.0.90";
  const SCRIPT_UPDATE_URL =
    "https://raw.githubusercontent.com/Lucien23s/ncm-album-helper/main/ncm-album-upload-helper.user.js";

  let sessionUpdateCheckResult = null;
  let inFlightUpdateCheck = null;

  function getCurrentScriptVersion() {
    try {
      if (typeof GM_info !== "undefined" && GM_info && GM_info.script && GM_info.script.version) {
        return String(GM_info.script.version).trim();
      }
    } catch (_) {}
    return SCRIPT_VERSION;
  }

  function parseUserscriptVersion(text) {
    const m = String(text || "").match(/^\s*\/\/\s*@version\s+([0-9]+(?:\.[0-9]+)*)/m);
    return m ? m[1].trim() : "";
  }

  function compareSemver(a, b) {
    const pa = String(a || "").replace(/^v/i, "").split(".").map((n) => parseInt(n, 10) || 0);
    const pb = String(b || "").replace(/^v/i, "").split(".").map((n) => parseInt(n, 10) || 0);
    const len = Math.max(pa.length, pb.length);
    for (let i = 0; i < len; i++) {
      const na = pa[i] || 0;
      const nb = pb[i] || 0;
      if (na !== nb) return na > nb ? 1 : -1;
    }
    return 0;
  }

  async function checkScriptUpdateRemote(force = false) {
    const currentVersion = getCurrentScriptVersion();
    if (!force && sessionUpdateCheckResult && sessionUpdateCheckResult.ok) {
      return sessionUpdateCheckResult;
    }
    if (!force && inFlightUpdateCheck) {
      return inFlightUpdateCheck;
    }
    const doFetch = async () => {
      try {
        const resp = await gmRequest(`${SCRIPT_UPDATE_URL}?t=${Date.now()}`, {
          anonymous: true,
          timeout: 8000,
        });
        if (!resp || resp.status !== 200) {
          return { ok: false, currentVersion, latestVersion: "", hasUpdate: false };
        }
        const latestVersion = parseUserscriptVersion(String(resp.text || "").slice(0, 4096));
        if (!latestVersion) {
          return { ok: false, currentVersion, latestVersion: "", hasUpdate: false };
        }
        const hasUpdate = compareSemver(latestVersion, currentVersion) > 0;
        const result = {
          ok: true,
          currentVersion,
          latestVersion,
          hasUpdate,
        };
        sessionUpdateCheckResult = result;
        return result;
      } catch (_) {
        return { ok: false, currentVersion, latestVersion: "", hasUpdate: false };
      } finally {
        inFlightUpdateCheck = null;
      }
    };
    const promise = doFetch();
    if (!force) inFlightUpdateCheck = promise;
    return promise;
  }

  function loadArtistCache() {
    return storeGet(STORAGE_ARTIST_CACHE_KEY, {}) || {};
  }

  function normalizeArtistCacheAlias(rawAlias, customUpperWords = "") {
    const s = String(rawAlias || "").trim();
    if (!s) return "";
    return formatTrackTitle(s, "title_all", customUpperWords || "");
  }

  function rememberArtistStore(aliasName, ncmId, ncmName, customUpperWords = "") {
    const clean = String(aliasName || "").trim();
    const key = clean.toLowerCase();
    if (!key || !ncmId) return loadArtistCache();
    const cache = loadArtistCache();
    let maxTs = 0;
    for (const v of Object.values(cache)) {
      const ts = Number((v && v.updated_at) || 0);
      if (ts > maxTs) maxTs = ts;
    }
    const nextTs = Math.max(Date.now(), maxTs + 1);
    const effectiveUpper = customUpperWords || buildUpperWordOpts(loadSettings());
    cache[key] = {
      alias: normalizeArtistCacheAlias(clean, effectiveUpper),
      ncm_id: String(ncmId).trim(),
      ncm_name: String(ncmName || clean).trim(),
      updated_at: nextTs,
    };
    storeSet(STORAGE_ARTIST_CACHE_KEY, cache);
    return cache;
  }

  function deleteArtistStore(aliasKey) {
    const cache = loadArtistCache();
    delete cache[(aliasKey || "").trim().toLowerCase()];
    storeSet(STORAGE_ARTIST_CACHE_KEY, cache);
    return cache;
  }

  function getSortedArtistCacheEntries(cacheObj, query = "", customUpperWords = "") {
    const rawEntries = Object.entries(cacheObj || {})
      .filter(([key, val]) => key && val && typeof val === "object" && String(val.ncm_id || "").trim())
      .map(([key, val]) => [
        key,
        {
          ...val,
          alias: normalizeArtistCacheAlias(val.alias || key, customUpperWords),
        },
      ]);
    const q = String(query || "").trim().toLowerCase();
    const filtered = q
      ? rawEntries.filter(([key, val]) => {
          const alias = String(val.alias || key).toLowerCase();
          const ncmName = String(val.ncm_name || "").toLowerCase();
          const ncmId = String(val.ncm_id || "").toLowerCase();
          return alias.includes(q) || ncmName.includes(q) || ncmId.includes(q) || key.toLowerCase().includes(q);
        })
      : rawEntries;
    filtered.sort(([ka, va], [kb, vb]) => {
      const nameA = String(va.alias || ka).trim();
      const nameB = String(vb.alias || kb).trim();
      const cmp = nameA.localeCompare(nameB, "zh-CN", { sensitivity: "base", numeric: true });
      if (cmp !== 0) return cmp;
      return String(ka).localeCompare(String(kb), "en", { sensitivity: "base" });
    });
    return filtered;
  }

  function getRecentArtistCacheEntries(cacheObj, limit = 3, customUpperWords = "") {
    const cap = Math.max(0, parseInt(limit || 3, 10) || 3);
    if (!cap) return [];
    const indexed = Object.entries(cacheObj || {})
      .filter(([key, val]) => key && val && typeof val === "object" && String(val.ncm_id || "").trim())
      .map(([key, val], idx) => ({
        key,
        idx,
        ts: Number(val.updated_at || 0) || 0,
        val: {
          ...val,
          alias: normalizeArtistCacheAlias(val.alias || key, customUpperWords),
        },
      }));
    indexed.sort((a, b) => (b.ts - a.ts) || (b.idx - a.idx));
    const out = [];
    const seenIds = new Set();
    for (const item of indexed) {
      const nid = String(item.val.ncm_id || "").trim();
      if (seenIds.has(nid)) continue;
      seenIds.add(nid);
      out.push([item.key, item.val]);
      if (out.length >= cap) break;
    }
    return out;
  }

  function serializeArtistCacheBackup(cacheObj, customUpperWords = "") {
    const sorted = getSortedArtistCacheEntries(cacheObj, "", customUpperWords);
    const artists = {};
    for (const [key, val] of sorted) {
      const rec = {
        alias: normalizeArtistCacheAlias(val.alias || key, customUpperWords),
        ncm_id: String(val.ncm_id || "").trim(),
        ncm_name: String(val.ncm_name || val.alias || key).trim(),
      };
      if (Number(val.updated_at) > 0) rec.updated_at = Number(val.updated_at);
      artists[key] = rec;
    }
    return JSON.stringify(
      {
        schema: "ncm-album-helper-artist-cache",
        version: 1,
        exported_at: new Date().toISOString(),
        count: sorted.length,
        artists,
      },
      null,
      2
    );
  }

  function parseArtistCacheBackup(rawText, customUpperWords = "") {
    let parsed;
    try {
      parsed = JSON.parse(String(rawText || ""));
    } catch (e) {
      return { ok: false, error: `JSON 格式错误：${e.message}` };
    }
    if (!parsed || typeof parsed !== "object") {
      return { ok: false, error: "备份文件格式无效：根节点必须是 JSON 对象或数组" };
    }

    const isOfficialSchema = parsed.schema === "ncm-album-helper-artist-cache";
    const source = isOfficialSchema || (parsed.artists && typeof parsed.artists === "object")
      ? parsed.artists
      : parsed;

    const entries = {};
    let skipped = 0;

    const ingest = (rawKey, item) => {
      if (!item || typeof item !== "object") {
        skipped += 1;
        return;
      }
      const rawAlias = String(item.alias || rawKey || item.ncm_name || item.name || "").trim();
      const alias = normalizeArtistCacheAlias(rawAlias, customUpperWords);
      const ncmId = String(item.ncm_id ?? item.id ?? "").trim();
      const ncmName = String(item.ncm_name || item.name || alias).trim();
      if (!alias || !/^\d+$/.test(ncmId)) {
        skipped += 1;
        return;
      }
      const rec = {
        alias,
        ncm_id: ncmId,
        ncm_name: ncmName || alias,
      };
      if (Number(item.updated_at) > 0) rec.updated_at = Number(item.updated_at);
      entries[rawAlias.toLowerCase()] = rec;
    };

    if (Array.isArray(source)) {
      source.forEach((item) => ingest("", item));
    } else if (source && typeof source === "object") {
      Object.entries(source).forEach(([k, v]) => ingest(k, v));
    } else {
      return { ok: false, error: "备份文件缺少有效的 artists 映射内容" };
    }

    const count = Object.keys(entries).length;
    if (count === 0 && !isOfficialSchema) {
      return { ok: false, error: "未解析到有效的艺人映射记录（每条需包含 alias 与数字 ncm_id）" };
    }
    return { ok: true, entries, count, skipped };
  }

  function mergeArtistCache(existingCache, incomingEntries) {
    const merged = { ...(existingCache || {}) };
    let added = 0;
    let updated = 0;
    let unchanged = 0;
    for (const [key, val] of Object.entries(incomingEntries || {})) {
      const prev = merged[key];
      if (!prev) {
        merged[key] = { ...val };
        added += 1;
      } else if (
        String(prev.ncm_id || "") !== String(val.ncm_id || "") ||
        String(prev.ncm_name || "") !== String(val.ncm_name || "") ||
        String(prev.alias || "") !== String(val.alias || "")
      ) {
        merged[key] = { ...val };
        updated += 1;
      } else {
        unchanged += 1;
      }
    }
    return { merged, added, updated, unchanged, total: Object.keys(merged).length };
  }

  function importArtistCacheStore(incomingEntries) {
    const current = loadArtistCache();
    const res = mergeArtistCache(current, incomingEntries);
    storeSet(STORAGE_ARTIST_CACHE_KEY, res.merged);
    return res;
  }

  function serializeFullBackup(settingsObj, artistCacheObj) {
    const normSettings = normalizeSettingsObject(settingsObj);
    const upperOpts = buildUpperWordOpts(normSettings);
    const sorted = getSortedArtistCacheEntries(artistCacheObj, "", upperOpts);
    const artists = {};
    for (const [key, val] of sorted) {
      const rec = {
        alias: normalizeArtistCacheAlias(val.alias || key, upperOpts),
        ncm_id: String(val.ncm_id || "").trim(),
        ncm_name: String(val.ncm_name || val.alias || key).trim(),
      };
      if (Number(val.updated_at) > 0) rec.updated_at = Number(val.updated_at);
      artists[key] = rec;
    }
    return JSON.stringify(
      {
        schema: "ncm-album-helper-backup",
        version: 2,
        exported_at: new Date().toISOString(),
        settings: normSettings,
        artist_cache_count: sorted.length,
        artists,
      },
      null,
      2
    );
  }

  function parseFullBackup(rawText) {
    let parsed;
    try {
      parsed = JSON.parse(String(rawText || ""));
    } catch (e) {
      return { ok: false, error: `JSON 格式错误：${e.message}` };
    }
    if (!parsed || typeof parsed !== "object") {
      return { ok: false, error: "备份文件格式无效：根节点必须是 JSON 对象或数组" };
    }

    const isFullBackup =
      parsed.schema === "ncm-album-helper-backup" ||
      (parsed.settings && typeof parsed.settings === "object" && !Array.isArray(parsed.settings));

    if (isFullBackup) {
      const settings = normalizeSettingsObject(parsed.settings || {});
      let entries = {};
      let count = 0;
      let skipped = 0;
      if (parsed.artists && typeof parsed.artists === "object") {
        const artistRes = parseArtistCacheBackup(
          JSON.stringify({ schema: "ncm-album-helper-artist-cache", artists: parsed.artists }),
          buildUpperWordOpts(settings)
        );
        if (artistRes.ok) {
          entries = artistRes.entries;
          count = artistRes.count;
          skipped = artistRes.skipped;
        }
      }
      return {
        ok: true,
        hasSettings: true,
        settings,
        entries,
        count,
        skipped,
        legacyArtistOnly: false,
      };
    }

    // Backwards-compatible fallback: legacy artist-cache-only backup JSON
    const legacy = parseArtistCacheBackup(rawText);
    if (!legacy.ok) return legacy;
    return {
      ok: true,
      hasSettings: false,
      settings: null,
      entries: legacy.entries,
      count: legacy.count,
      skipped: legacy.skipped,
      legacyArtistOnly: true,
    };
  }

  // =========================================================================
  // 2. General Utilities & GM Cross-Origin Fetch
  // =========================================================================
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function decodeHtmlEntities(text) {
    if (!text) return "";
    const ta = document.createElement("textarea");
    ta.innerHTML = text;
    return ta.value;
  }

  function fmtDuration(sec) {
    if (!sec && sec !== 0) return "-";
    const s = Math.max(0, Math.round(sec));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  }

  function playDoneBeep() {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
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
          if (typeof ctx.close === "function") ctx.close().catch(() => {});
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
        responseType: opts.responseType || "text",
        anonymous: opts.anonymous !== undefined ? opts.anonymous : false,
        timeout: opts.timeout || 18000,
        onload(resp) {
          resolve({
            status: resp.status,
            finalUrl: resp.finalUrl || url,
            headers: resp.responseHeaders || "",
            text: opts.responseType === "arraybuffer" ? "" : String(resp.responseText || ""),
            buffer: opts.responseType === "arraybuffer" ? resp.response : null,
          });
        },
        onerror(err) {
          reject(new Error((err && (err.error || err.statusText)) || "网络请求失败"));
        },
        ontimeout() {
          reject(new Error("请求超时"));
        },
      });
    });
  }

  function safeJsonParse(text) {
    const s = String(text || "").trim();
    if (!s || (!s.startsWith("{") && !s.startsWith("["))) return null;
    try {
      return JSON.parse(s);
    } catch (_) {
      return null;
    }
  }

  function extractPageTitle(html) {
    const m = String(html || "").match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    return m ? decodeHtmlEntities(m[1]).replace(/\s+/g, " ").trim().slice(0, 50) : "";
  }

  // =========================================================================
  // 3. Metadata Normalization, Date Resolution, Relevance & Source Priority
  // =========================================================================
  function getSourcePriorityMap(priorityList) {
    const ordered = normalizeSourcePriority(priorityList);
    const map = {};
    ordered.forEach((p, idx) => {
      map[p] = idx;
    });
    return map;
  }

  function sortCandidatesByPriority(candidates, priorityList) {
    const pMap = getSourcePriorityMap(priorityList);
    return candidates.sort((a, b) => {
      const ea = a._discogs_extra_best ? 1 : 0;
      const eb = b._discogs_extra_best ? 1 : 0;
      if (ea !== eb) return ea - eb;
      const pa = pMap[a.platform] ?? 99;
      const pb = pMap[b.platform] ?? 99;
      if (pa !== pb) return pa - pb;
      const fa = a.is_first_release ? 0 : 1;
      const fb = b.is_first_release ? 0 : 1;
      if (fa !== fb) return fa - fb;
      return getCandidateLabelTrustRank(b) - getCandidateLabelTrustRank(a);
    });
  }

  function normSearchText(s) {
    return String(s || "")
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]+/gu, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function hasCjkChars(s) {
    return /[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/.test(String(s || ""));
  }

  function splitNormTokens(s) {
    const n = normSearchText(s);
    return n ? n.split(" ").filter(Boolean) : [];
  }

  function tokenizeSearchText(s) {
    return normSearchText(s)
      .split(" ")
      .filter((t) => t.length >= 2 || hasCjkChars(t));
  }

  function hasWholeTokenSequence(hayTokens, needleTokens) {
    if (!Array.isArray(hayTokens) || !Array.isArray(needleTokens) || !needleTokens.length) return false;
    if (needleTokens.length > hayTokens.length) return false;
    for (let i = 0; i <= hayTokens.length - needleTokens.length; i++) {
      let ok = true;
      for (let j = 0; j < needleTokens.length; j++) {
        if (hayTokens[i + j] !== needleTokens[j]) {
          ok = false;
          break;
        }
      }
      if (ok) return true;
    }
    return false;
  }

  const ROMAN_NUMERAL_TO_INT = {
    i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9, x: 10,
    xi: 11, xii: 12, xiii: 13, xiv: 14, xv: 15, xvi: 16, xvii: 17, xviii: 18, xix: 19, xx: 20,
  };

  function extractInstallmentTag(normTitle) {
    const tokens = splitNormTokens(normTitle);
    if (!tokens.length) return null;
    const last = tokens[tokens.length - 1];
    // Standalone or trailing Roman numeral (I..XX), e.g. "ii", "andres iii", "vol ii"
    if (Object.prototype.hasOwnProperty.call(ROMAN_NUMERAL_TO_INT, last)) {
      return ROMAN_NUMERAL_TO_INT[last];
    }
    // Explicit "vol 2", "volume 2", "part 2", "pt 2", "chapter 2", "no 2"
    for (let i = tokens.length - 1; i >= 1; i--) {
      const prev = tokens[i - 1];
      const cur = tokens[i];
      if (/^(?:vol|volume|part|pt|chapter|ch|book|act|disc|disk|no|ep)$/.test(prev)) {
        if (Object.prototype.hasOwnProperty.call(ROMAN_NUMERAL_TO_INT, cur)) return ROMAN_NUMERAL_TO_INT[cur];
        if (/^\d{1,2}$/.test(cur)) return parseInt(cur, 10);
      }
    }
    // Trailing small standalone number (1..30, excluding 4-digit years like 1995/2020)
    if (/^\d{1,2}$/.test(last)) {
      const n = parseInt(last, 10);
      if (n >= 1 && n <= 30) return n;
    }
    return null;
  }

  function hasConflictingInstallment(normA, normB) {
    const ia = extractInstallmentTag(normA);
    const ib = extractInstallmentTag(normB);
    return ia !== null && ib !== null && ia !== ib;
  }

  function stripAlbumEditionSuffix(title) {
    let s = String(title || "").trim();
    if (!s) return "";
    const patterns = [
      /\s*[-–—]\s*(?:single|ep|mini[- ]?album|album|lp|deluxe(?:\s+edition|\s+version)?|expanded(?:\s+edition)?|remaster(?:ed)?(?:\s+edition)?)\s*$/i,
      /\s*[(\[]\s*(?:(?:\d{4}\s+)?(?:remaster(?:ed)?|reissue|deluxe|super\s+deluxe|expanded|special|anniversary|collector'?s?|bonus\s+track(?:s)?|complete|standard|digital|explicit|clean|original|limited|japanese|uk|us|intl|international)(?:\s+(?:edition|version|mix|release|remaster(?:ed)?|tracks?))*|ep|single|lp|album|disc\s*\d+)\s*[)\]]\s*$/i,
    ];
    for (let pass = 0; pass < 3; pass++) {
      let changed = false;
      for (const re of patterns) {
        const next = s.replace(re, "").trim();
        if (next && next !== s) {
          s = next;
          changed = true;
        }
      }
      if (!changed) break;
    }
    return s;
  }

  function stripLeadingThe(normStr) {
    return String(normStr || "").replace(/^the\s+/, "").trim();
  }

  function isShortOrAmbiguousAlbumQuery(queryAlbum) {
    const qa = normSearchText(stripAlbumEditionSuffix(queryAlbum) || queryAlbum);
    if (!qa) return false;
    if (hasCjkChars(qa)) return qa.replace(/\s+/g, "").length <= 1;
    if (qa.length <= 3) return true;
    if (Object.prototype.hasOwnProperty.call(ROMAN_NUMERAL_TO_INT, qa)) return true;
    if (/^\d{1,3}$/.test(qa)) return true;
    return false;
  }

  function splitArtistNameSegments(rawArtist) {
    const cleaned = String(rawArtist || "")
      .replace(/\s*\(\d+\)\s*/g, " ")
      .replace(/\*+/g, "")
      .trim();
    if (!cleaned) return [];
    const parts = cleaned
      .split(/\s*(?:,|;|\/|、|，|\s+&\s+|\s+\+\s+|\s+x\s+|\s+feat\.?\s+|\s+ft\.?\s+|\s+featuring\s+|\s+with\s+|\s+vs\.?\s+|\s+pres\.?\s+|\s+presents\s+)\s*/i)
      .map((p) => p.trim())
      .filter(Boolean);
    return parts.length ? parts : [cleaned];
  }

  function scoreArtistMatch(queryArtist, candidateArtist, candidateTitle = "") {
    const qa = normSearchText(queryArtist);
    if (!qa || /^(various|various artists|va)$/.test(qa)) {
      return { ok: true, score: 100, tier: "va" };
    }
    const rawQaClean = String(queryArtist || "").trim().toLowerCase();
    const cleanedCandArt = String(candidateArtist || "")
      .replace(/\s*\(\d+\)\s*$/, "")
      .replace(/\*+\s*$/, "")
      .trim();
    const ca = normSearchText(cleanedCandArt);
    const qaNoThe = stripLeadingThe(qa);
    const caNoThe = stripLeadingThe(ca);

    // Tier 1: Exact whole artist match (+5 bonus if raw accents/script match identically)
    if (ca && ca === qa) {
      const accentBonus = cleanedCandArt.toLowerCase() === rawQaClean ? 5 : 0;
      return { ok: true, score: 100 + accentBonus, tier: "exact" };
    }
    if (ca && qaNoThe && caNoThe && caNoThe === qaNoThe && qaNoThe.length >= 2) {
      return { ok: true, score: 92, tier: "exact_no_the" };
    }

    // Tier 2: Exact match against one segment of a multi-artist collab (e.g. "Andrés, Moodymann")
    const segs = splitArtistNameSegments(cleanedCandArt);
    if (segs.length > 1) {
      for (const seg of segs) {
        const sn = normSearchText(seg);
        if (!sn) continue;
        if (sn === qa) {
          const accentBonus = seg.toLowerCase() === rawQaClean ? 3 : 0;
          return { ok: true, score: 88 + accentBonus, tier: "collab_exact" };
        }
        if (qaNoThe.length >= 2 && stripLeadingThe(sn) === qaNoThe) {
          return { ok: true, score: 84, tier: "collab_exact" };
        }
      }
    }

    // Tier 3: Bandcamp / Split release title prefix "Artist - Album" (e.g. label band_name + "Andrés - II")
    const rawTitle = String(candidateTitle || "").trim();
    if (rawTitle) {
      const mDash = rawTitle.match(/^(.+?)\s+[-–—:]\s+(.+)$/);
      if (mDash) {
        const prefixSegs = splitArtistNameSegments(mDash[1]);
        for (const seg of prefixSegs) {
          const sn = normSearchText(seg);
          if (sn === qa || (qaNoThe.length >= 2 && stripLeadingThe(sn) === qaNoThe)) {
            return { ok: true, score: 70, tier: "title_prefix_artist" };
          }
        }
      }
    }

    if (!ca) return { ok: false, score: 0, tier: "none" };

    const qTokens = splitNormTokens(qa);
    const cTokens = splitNormTokens(ca);
    const qCjk = hasCjkChars(qa);

    // Tier 4: Near-exact spelling / multi-word overlap on candidateArtist
    if (qTokens.length >= 2 && cTokens.length >= 2) {
      const cSet = new Set(cTokens);
      const hits = qTokens.filter((t) => cSet.has(t)).length;
      const precision = hits / cTokens.length;
      const recall = hits / qTokens.length;
      if (recall >= 0.75 && precision >= 0.6) {
        return { ok: true, score: Math.round(62 + ((precision + recall) / 2) * 20), tier: "multi_token" };
      }
    }
    if (qa.length >= 5 && ca.length >= 5) {
      const sim = levenshteinSimilarity(qa, ca);
      if (sim >= 0.82) {
        return { ok: true, score: Math.round(58 + (sim - 0.82) * 120), tier: "fuzzy_exact" };
      }
    }

    // Tier 5: Partial / extra-word containment (e.g. "Thomas Andres", "Don Andres", "Andrés Digital", "DJ Shadow")
    // Kept low-score so exact artists always win and short-album queries can reject homonymous artists cleanly!
    if (qCjk) {
      if (qa.length >= 2 && (ca.includes(qa) || (ca.length >= 2 && qa.includes(ca)))) {
        const ratio = Math.min(qa.length, ca.length) / Math.max(qa.length, ca.length);
        return { ok: ratio >= 0.4, score: Math.round(18 + ratio * 28), tier: "partial" };
      }
    } else if (hasWholeTokenSequence(cTokens, qTokens) || (cTokens.length >= 1 && cTokens.join("").length >= 4 && hasWholeTokenSequence(qTokens, cTokens))) {
      const ratio = Math.min(qTokens.length, cTokens.length) / Math.max(qTokens.length, cTokens.length);
      return { ok: true, score: Math.round(16 + ratio * 24), tier: "partial" };
    }

    return { ok: false, score: 0, tier: "none" };
  }

  function scoreAlbumMatch(queryAlbum, candidateTitle, queryArtist = "") {
    const rawQa = normSearchText(queryAlbum);
    const rawCt = normSearchText(candidateTitle);
    if (!rawQa) return { ok: true, score: 100, tier: "empty", isShortQuery: false };
    if (!rawCt) return { ok: false, score: 0, tier: "none", isShortQuery: isShortOrAmbiguousAlbumQuery(queryAlbum) };

    const qaClean = normSearchText(stripAlbumEditionSuffix(queryAlbum)) || rawQa;
    const ctClean = normSearchText(stripAlbumEditionSuffix(candidateTitle)) || rawCt;
    const qaNoThe = stripLeadingThe(qaClean) || qaClean;
    const ctNoThe = stripLeadingThe(ctClean) || ctClean;
    const artNorm = normSearchText(queryArtist);
    const isShort = isShortOrAmbiguousAlbumQuery(queryAlbum);

    // Tier 1: Exact match (raw or after stripping edition suffixes like "- Single", "(Deluxe)")
    if (rawCt === rawQa || ctClean === rawQa || ctClean === qaClean) {
      return { ok: true, score: 100, tier: "exact", isShortQuery: isShort };
    }
    if (qaNoThe.length >= 2 && ctNoThe === qaNoThe) {
      return { ok: true, score: 96, tier: "exact_no_the", isShortQuery: isShort };
    }

    // Tier 2: Artist-prefixed album symmetry (e.g. query "II" <-> candidate "ANDRES II" or "Andrés - II", and reverse!)
    if (artNorm && !/^(various|various artists|va)$/.test(artNorm)) {
      const artPrefixedQa = `${artNorm} ${qaClean}`;
      const artPrefixedCt = `${artNorm} ${ctClean}`;
      if (ctClean === artPrefixedQa || rawCt === `${artNorm} ${rawQa}`) {
        return { ok: true, score: 94, tier: "artist_album_exact", isShortQuery: isShort };
      }
      if (qaClean === artPrefixedCt || rawQa === `${artNorm} ${rawCt}`) {
        return { ok: true, score: 94, tier: "artist_album_exact", isShortQuery: isShort };
      }
    }

    // Strip leading artist prefix from both sides when comparing sequels (prevents "Andres II" fuzzy-matching "Andres III"!)
    const stripLeadArt = (s) => {
      if (artNorm && s.startsWith(`${artNorm} `)) {
        const rest = s.slice(artNorm.length + 1).trim();
        if (rest) return rest;
      }
      return s;
    };
    const coreQa = stripLeadArt(qaClean);
    const coreCt = stripLeadArt(ctClean);
    if (coreQa === coreCt && coreQa) {
      return { ok: true, score: 94, tier: "artist_album_exact", isShortQuery: isShort };
    }

    // Hard sequel/installment conflict guard: "II" vs "III", "Vol. 1" vs "Vol. 2", "Andres II" vs "Andres III"
    if (hasConflictingInstallment(coreQa, coreCt) || hasConflictingInstallment(qaClean, ctClean)) {
      return { ok: false, score: 0, tier: "installment_conflict", isShortQuery: isShort };
    }

    const qCjk = hasCjkChars(qaClean);
    const qaTokens = splitNormTokens(qaClean);
    const ctTokens = splitNormTokens(ctClean);

    // Special strict handling for short / Roman / numeric titles (e.g. "I", "II", "X", "2", "OK")
    if (isShort) {
      if (qCjk) {
        // Single-char CJK title: only allow exact or short annotated variant (e.g. "愛 (Deluxe)")
        if (ctClean.startsWith(qaClean) && ctClean.length <= qaClean.length + 4) {
          return { ok: true, score: 78, tier: "short_prefix", isShortQuery: true };
        }
        return { ok: false, score: 0, tier: "short_miss", isShortQuery: true };
      }
      // Must match as a WHOLE token sequence (so "ii" NEVER matches "iii", "wii", "hawaii")
      if (!hasWholeTokenSequence(ctTokens, qaTokens)) {
        return { ok: false, score: 0, tier: "short_miss", isShortQuery: true };
      }
      // Starts with query token(s) (e.g. "II (feat. X)", "II - Live") -> acceptable if concise
      const startsWithQ = qaTokens.every((t, i) => ctTokens[i] === t);
      const extraCount = ctTokens.length - qaTokens.length;
      if (startsWithQ && extraCount <= 4) {
        return { ok: true, score: Math.max(62, 84 - extraCount * 5), tier: "short_prefix", isShortQuery: true };
      }
      // Allow concise "Artist/Subtitle + II" (at most 1 extra word, e.g. "Andres II" when artist differed slightly)
      if (extraCount <= 1) {
        return { ok: true, score: 76, tier: "short_concise", isShortQuery: true };
      }
      // Long unrelated titles ending in "Vol. II" or "Durchschlafen II" -> reject for short query!
      return { ok: false, score: 0, tier: "short_dilute", isShortQuery: true };
    }

    // Normal-length queries: CJK substring or whole-token containment
    if (qCjk) {
      if (ctClean.includes(qaClean)) {
        const ratio = qaClean.length / Math.max(1, ctClean.length);
        const starts = ctClean.startsWith(qaClean) ? 8 : 0;
        return { ok: true, score: Math.min(92, Math.round(58 + ratio * 28 + starts)), tier: "cjk_contains", isShortQuery: false };
      }
      if (ctClean.length >= 2 && qaClean.includes(ctClean) && ctClean.length / qaClean.length >= 0.5) {
        const ratio = ctClean.length / qaClean.length;
        return { ok: true, score: Math.round(56 + ratio * 24), tier: "cjk_reverse", isShortQuery: false };
      }
    } else {
      if (hasWholeTokenSequence(ctTokens, qaTokens)) {
        const ratio = qaTokens.length / Math.max(1, ctTokens.length);
        const starts = qaTokens.every((t, i) => ctTokens[i] === t) ? 10 : 0;
        return { ok: true, score: Math.min(93, Math.round(55 + ratio * 30 + starts)), tier: "token_seq", isShortQuery: false };
      }
      if (ctClean.length >= 4 && ctTokens.length / Math.max(1, qaTokens.length) >= 0.5 && hasWholeTokenSequence(qaTokens, ctTokens)) {
        const ratio = ctTokens.length / Math.max(1, qaTokens.length);
        return { ok: true, score: Math.round(54 + ratio * 28), tier: "token_seq_rev", isShortQuery: false };
      }
    }

    // Fuzzy token overlap / Levenshtein on core titles (never when core itself is <=3 chars!)
    const coreQTokens = splitNormTokens(coreQa).filter((t) => t.length >= 2 || hasCjkChars(t));
    const coreCTokens = splitNormTokens(coreCt).filter((t) => t.length >= 2 || hasCjkChars(t));
    if (coreQTokens.length && coreCTokens.length && coreQa.length >= 4) {
      const cSet = new Set(coreCTokens);
      const hits = coreQTokens.filter((t) => cSet.has(t)).length;
      const recall = hits / coreQTokens.length;
      const precision = hits / coreCTokens.length;
      if (recall >= 0.6 && (precision >= 0.4 || hits >= 3)) {
        return { ok: true, score: Math.round(48 + ((recall * 0.65 + precision * 0.35) * 32)), tier: "token_overlap", isShortQuery: false };
      }
    }
    if (coreQa.length >= 4 && coreCt.length >= 4) {
      const sim = levenshteinSimilarity(coreQa, coreCt);
      if (sim >= 0.72) {
        return { ok: true, score: Math.round(48 + (sim - 0.72) * 130), tier: "fuzzy", isShortQuery: false };
      }
    }
    return { ok: false, score: 0, tier: "none", isShortQuery: false };
  }

  function artistMatchesQuery(queryArtist, candidateArtist, candidateTitle = "") {
    return scoreArtistMatch(queryArtist, candidateArtist, candidateTitle).ok;
  }

  function albumMatchesQuery(queryAlbum, candidateTitle, queryArtist = "") {
    return scoreAlbumMatch(queryAlbum, candidateTitle, queryArtist).ok;
  }

  function extractYearInt(raw) {
    const m = String(raw || "").match(/\b(19\d{2}|20\d{2})\b/);
    return m ? parseInt(m[1], 10) : null;
  }

  function scoreSearchCandidate(queryAlbum, queryArtist, candInfo, localProfile = null) {
    const hasArtist = !!(queryArtist && String(queryArtist).trim() && !/^(various|various artists|va)$/i.test(String(queryArtist).trim()));
    const title = String((candInfo && candInfo.title) || "").trim();
    const artistStr = String(
      (candInfo && (candInfo.artist || (Array.isArray(candInfo.artists) ? candInfo.artists.join(", ") : ""))) || ""
    ).trim();
    const rawTitleForArt = String((candInfo && candInfo.rawTitle) || title).trim();

    const albRes = scoreAlbumMatch(queryAlbum, title, queryArtist);
    const artRes = hasArtist
      ? scoreArtistMatch(queryArtist, artistStr, rawTitleForArt)
      : { ok: true, score: 100, tier: "no_artist" };

    let accepted = albRes.ok && artRes.ok;
    if (accepted && hasArtist) {
      // Short/Roman/numeric album titles (e.g. "II") MUST pair with a strong artist match to eliminate homonym collisions
      if (albRes.isShortQuery && artRes.score < 60) {
        accepted = false;
      } else if (artRes.score < 50 && albRes.score < 80) {
        // Never allow weak partial artist + weak partial album together
        accepted = false;
      }
    }

    let totalScore = artRes.score * 1.4 + albRes.score * 1.3;

    if (localProfile) {
      // Catalog number match (strongest signal when present on Discogs)
      if (candInfo && candInfo.catno && localProfile.catnoCandidates && localProfile.catnoCandidates.length) {
        const vCat = normCatno(candInfo.catno);
        if (vCat && vCat.length >= 4) {
          for (const lc of localProfile.catnoCandidates) {
            const nc = normCatno(lc);
            if (nc && nc.length >= 4 && (vCat === nc || (nc.length >= 5 && (vCat.includes(nc) || nc.includes(vCat))))) {
              totalScore += 90;
              break;
            }
          }
        }
      }
      // Track count alignment
      const cTracks = Number((candInfo && candInfo.trackCount) || 0);
      const lTracks = Number(localProfile.trackCount || 0);
      if (cTracks > 0 && lTracks > 0) {
        if (cTracks === lTracks) totalScore += 60;
        else if (Math.abs(cTracks - lTracks) <= 1) totalScore += 25;
        else if (Math.abs(cTracks - lTracks) <= 3 && lTracks >= 8) totalScore += 8;
        else if (lTracks >= 6 && cTracks <= 2) totalScore -= 35;
        else if (cTracks >= lTracks * 2.5 || lTracks >= cTracks * 2.5) totalScore -= 20;
      }
      // Record type alignment when track count isn't known (e.g. YouTube Music search cards!)
      const rType = String((candInfo && candInfo.recordType) || "").toLowerCase();
      if (rType && lTracks > 0) {
        if (lTracks >= 6 && rType === "single") totalScore -= 28;
        else if (lTracks >= 6 && rType === "album") totalScore += 14;
        else if (lTracks === 1 && rType === "single") totalScore += 14;
        else if (lTracks >= 2 && lTracks <= 5 && rType === "ep") totalScore += 10;
      }
      // Disc count alignment
      const cDiscs = Number((candInfo && candInfo.discCount) || 0);
      const lDiscs = Number(localProfile.discCount || 0);
      if (cDiscs > 0 && lDiscs > 1) {
        if (cDiscs === lDiscs) totalScore += 20;
        else if (cDiscs === 1) totalScore -= 8;
      }
      // Year alignment
      const cYear = extractYearInt(candInfo && candInfo.year);
      if (cYear && localProfile.year) {
        const yDiff = Math.abs(cYear - localProfile.year);
        if (yDiff === 0) totalScore += 30;
        else if (yDiff === 1) totalScore += 12;
        else if (yDiff >= 5) totalScore -= 10;
      }
      // Label alignment
      if (candInfo && candInfo.label && localProfile.label) {
        const nl = normSearchText(localProfile.label);
        const cl = normSearchText(Array.isArray(candInfo.label) ? candInfo.label.join(" ") : candInfo.label);
        if (nl && cl && (nl === cl || nl.includes(cl) || cl.includes(nl))) {
          totalScore += 35;
        }
      }
    }

    if (candInfo && typeof candInfo.luceneScore === "number" && candInfo.luceneScore > 0) {
      totalScore += Math.min(10, (candInfo.luceneScore / 100) * 10);
    }

    return {
      accepted,
      totalScore: Math.round(totalScore * 10) / 10,
      artistScore: artRes.score,
      artistTier: artRes.tier,
      albumScore: albRes.score,
      albumTier: albRes.tier,
      isShortQuery: albRes.isShortQuery,
    };
  }

  function pruneWeakArtistCandidates(scoredList) {
    if (!Array.isArray(scoredList) || scoredList.length <= 1) return scoredList || [];
    const hasStrongArtist = scoredList.some((x) => x && x.score && x.score.artistScore >= 65);
    if (!hasStrongArtist) return scoredList;
    return scoredList.filter((x) => x && x.score && x.score.artistScore >= 50);
  }

  function extractLabelFromCopyright(raw) {
    let s = String(raw || "").trim();
    if (!s) return "";
    // Strip leading copyright/phonogram markers and years like "℗ 1995 R&S Records" or "© 2025 (P) 2025 Label"
    s = s.replace(/^(?:[℗©®]|\([pc]\)|\b(?:copyright|all rights reserved)\b|\d{4}(?:\s*[-–—,\/&]\s*\d{4})*|\s|[,.;:])+/gi, "").trim();
    s = s.replace(/^(?:[℗©®]|\([pc]\)|\d{4}|\s|[,.;:])+/gi, "").trim();
    s = s.replace(/\s*(?:,?\s*under exclusive license.*|\.\s*all rights reserved.*|all rights reserved\.?)$/i, "").trim();
    return s;
  }

  const NO_LABEL_PATTERNS = [
    /^not\s+on\s+label\b/i,
    /^\[?\s*no\s+label\s*\]?$/i,
    /^n\/?a$/i,
    /^none$/i,
    /^self[- ]?released$/i,
  ];

  function normalizeLabel(raw) {
    const s = (raw || "").trim();
    if (!s) return "";
    for (const p of NO_LABEL_PATTERNS) {
      if (p.test(s)) return "No Label";
    }
    return s;
  }

  // Known pure digital music distributors / DIY aggregators / DDEX delivery partners
  // (Carefully excludes real record labels like Warp, Ninja Tune, R&S, PIAS, Kompakt, Sony/Warner/UMG, etc.)
  const DIGITAL_DISTRIBUTOR_SET = new Set([
    "distrokid",
    "tunecore",
    "tunecore japan",
    "cd baby",
    "cdbaby",
    "routenote",
    "amuse",
    "amuseio",
    "landr",
    "ditto",
    "ditto music",
    "unitedmasters",
    "onerpm",
    "symphonic",
    "symphonic distribution",
    "soundon",
    "repost network",
    "repost by soundcloud",
    "soundcloud",
    "imusician",
    "imusician digital",
    "record union",
    "emubands",
    "freshtunes",
    "level music",
    "too lost",
    "indiefy",
    "horus music",
    "songtradr",
    "vydia",
    "stem",
    "stem disintermedia",
    "mondotunes",
    "jumpstr",
    "anti-joy",
    "antijoy",
    "offstep",
    "madverse",
    "bandlab",
    "believe",
    "believe digital",
    "believe music",
    "believe distribution",
    "the orchard",
    "orchard",
    "merlin",
    "merlin network",
    "fuga",
    "idol",
    "ingrooves",
    "ingrooves music",
    "ada",
    "ada music",
    "alternative distribution alliance",
    "awal",
    "awal digital",
    "awal recordings",
    "virgin music",
    "virgin music label & artist services",
    "virgin music group",
    "secretly distribution",
    "redeye",
    "redeye distribution",
    "absolute label services",
    "venice music",
    "create music",
    "labelgrid",
    "label engine",
    "label worx",
    "labelworx",
    "proton",
    "cygnus music",
    "state51",
    "the state51 conspiracy",
    "zebralution",
    "kontor new media",
    "dig dis",
    "dashgo",
    "revelator",
    "audiosalad",
    "sonosuite",
    "dance all day",
    "daredo",
    "above board",
    "proper music",
    "integral",
    "pias integral",
    "mvd",
    "mvd audio",
    "word and sound",
    "kudos distribution",
    "kompakt distribution",
    "clone distribution",
    "rush hour distribution",
    "triple vision",
    "neuton",
    "srd",
    "southern record distributors",
    "linkcore",
    "nextone",
    "nex tone",
    "spaced",
    "spinnup",
    "awaldigital",
    "cymba",
  ]);

  function isDigitalDistributorOrGeneric(raw) {
    const s = String(raw || "").trim();
    if (!s) return true;
    // Generic / self-release / platform placeholders
    if (/^(?:not\s+on\s+label|\[?\s*no\s+label\s*\]?|none|n\/?a|unknown|independent|self[- ]?released|youtube|google|various|various\s+artists)$/i.test(s)) {
      return true;
    }
    // DistroKid auto-generated numeric fake labels like "123456 Records DK"
    if (/^\d{5,}\s*records(?:\s+dk)?$/i.test(s) || /\brecords\s+dk$/i.test(s)) {
      return true;
    }
    // Explicit distribution / aggregator / label-services suffixes
    if (/\b(?:distribution|distributor|distributors|aggregator|label\s+services|artist\s+services|digital\s+services|music\s+services|media\s+services|new\s+media)\b/i.test(s)) {
      return true;
    }
    // Normalize corporate/regional suffixes before dictionary lookup
    let norm = s
      .toLowerCase()
      .replace(/[.,()]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (DIGITAL_DISTRIBUTOR_SET.has(norm)) return true;

    const stripSuffixRe = /\s+(?:inc|llc|ltd|limited|corp|co|gmbh|sas|s\s*a\s*s|sa|bv|b\s*v|ab|pty|enterprises|group|international|worldwide|global|north\s+america|europe|uk|us|usa|france|germany|japan|nordic|benelux|australia|latam|asia|digital|music)$/i;
    let prev = "";
    while (norm && norm !== prev) {
      prev = norm;
      norm = norm.replace(stripSuffixRe, "").trim();
      if (DIGITAL_DISTRIBUTOR_SET.has(norm)) return true;
    }
    return false;
  }

  function filterRealLabelFromYtmSource(rawSource) {
    let s = String(rawSource || "").trim();
    if (!s) return "";
    s = s.replace(/^provided\s+to\s+youtube\s+by\s+/i, "").trim();
    s = extractLabelFromCopyright(s) || s;
    if (!s) return "";

    // Handle composite "Real Label / Distributor" strings like "Daft Life Ltd./ADA France"
    const parts = /[^/\s]{2,}\s*\/\s*[^/\s]{2,}/.test(s)
      ? s.split(/\s*\/\s*/).map((p) => p.trim()).filter(Boolean)
      : [s];

    const kept = [];
    for (const part of parts) {
      if (!isDigitalDistributorOrGeneric(part)) {
        kept.push(part);
      }
    }
    if (!kept.length) return "";
    return normalizeLabel(kept.join(" / "));
  }

  function cleanYtmDescription(raw) {
    let s = String(raw || "").replace(/\r\n/g, "\n").trim();
    if (!s) return "";
    // Strip trailing Wikipedia CC-BY-SA attribution added by YouTube Music Knowledge Graph
    s = s.replace(/\n*\s*From\s+Wikipedia\s*\([\s\S]*$/i, "").trim();
    s = s.replace(/\n{3,}/g, "\n\n").trim();
    return s;
  }

  function collectQuotableDescriptions(candidates) {
    const allowed = new Set(["Bandcamp", "YouTube Music"]);
    const out = [];
    const seen = new Set();
    for (const c of candidates || []) {
      if (!c || !allowed.has(c.platform)) continue;
      const desc = String(c.description || "").trim();
      if (!desc) continue;
      const dedupKey = `${c.platform}::${desc}`;
      if (seen.has(dedupKey)) continue;
      seen.add(dedupKey);
      const flat = desc.replace(/\s+/g, " ").trim();
      const snippet = flat.length > 420 ? `${flat.slice(0, 420)}…` : flat;
      out.push({
        platform: c.platform,
        title: String(c.title || "未命名专辑").trim(),
        artist: Array.isArray(c.artists) ? c.artists.join(" / ") : "",
        edition_note: String(c.edition_note || "").trim(),
        url: String(c.url || "").trim(),
        description: desc,
        snippet,
        length: desc.length,
      });
    }
    return out;
  }

  function normalizeNcmAlbumType(raw) {
    const s = String(raw || "").trim();
    if (!s) return "专辑";
    const low = s.toLowerCase();
    if (s === "单曲" || low === "single") return "Single";
    if (low === "demo") return "DEMO";
    if (low === "ep") return "EP";
    if (["专辑", "EP", "Single", "精选集", "合集", "DEMO"].includes(s)) return s;
    return "专辑";
  }

  function parseDateParts(raw) {
    const s = (raw || "").trim();
    let m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (m) return [m[1], m[2], m[3]];
    m = s.match(/^(\d{4})-(\d{2})$/);
    if (m) return [m[1], m[2], null];
    m = s.match(/^(\d{4})$/);
    if (m) return [m[1], null, null];
    return [null, null, null];
  }

  function validateReleaseDateStrict(rawDate) {
    const s = String(rawDate || "").trim();
    if (!s) {
      return { valid: false, error: "发行时间不能为空，请填写合法的 YYYY-MM-DD 日期（如 1992-11-09）。" };
    }
    const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) {
      return {
        valid: false,
        error: `发行时间 “${s}” 格式不合法，必须严格为 YYYY-MM-DD（4位年-2位月-2位日，如 1992-11-09）。`,
      };
    }
    const year = parseInt(m[1], 10);
    const month = parseInt(m[2], 10);
    const day = parseInt(m[3], 10);
    if (year < 1850 || year > 2100) {
      return { valid: false, error: `发行年份 ${year} 超出合理范围（1850-2100）。` };
    }
    if (month < 1 || month > 12) {
      return { valid: false, error: `发行时间 “${s}” 的月份 ${m[2]} 不合法（有效范围 01-12）。` };
    }
    const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    const daysInMonth = [31, isLeap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    const maxDay = daysInMonth[month - 1];
    if (day < 1 || day > maxDay) {
      const reason =
        month === 2 && day === 29 && !isLeap
          ? `${year} 年不是闰年，2 月最多只有 28 天`
          : `${year} 年 ${month} 月最多只有 ${maxDay} 天`;
      return { valid: false, error: `发行时间 “${s}” 的日期 ${m[3]} 不合法（${reason}）。` };
    }
    return { valid: true, year, month, day, normalized: s };
  }

  const LABEL_SOURCE_TIER = {
    Discogs: 1,
    MusicBrainz: 2,
    "Apple Music": 3,
    Spotify: 3,
    Deezer: 3,
    "YouTube Music": 4,
    Bandcamp: 5,
  };

  function splitBandcampArtistCredits(rawArtist) {
    const s = String(rawArtist || "").trim();
    if (!s) return [];
    const parts = s
      .split(/\s+(?:&|and|with|vs\.?|feat\.?|ft\.?|featuring|x|×|\+)\s+|\s*[,\/、]\s*|\s*&\s*/i)
      .map((p) => p.trim())
      .filter(Boolean);
    return parts.length ? parts : [s];
  }

  function bandcampCreditMatchesArtist(creditRaw, targetRaw) {
    const a = normSearchText(creditRaw);
    const b = normSearchText(targetRaw);
    if (!a || !b) return false;
    if (a === b) return true;
    const ca = a.replace(/\s+/g, "");
    const cb = b.replace(/\s+/g, "");
    if (!ca || !cb) return false;
    if (ca === cb) return true;
    const minLen = Math.min(ca.length, cb.length);
    if (minLen >= 4 && (ca.includes(cb) || cb.includes(ca))) return true;
    return false;
  }

  function classifyBandcampAccount(discography, albumArtistName, bandName) {
    const items = (discography || [])
      .slice(0, 20)
      .map((d) => String((d && (d.artist_name || d.artist)) || "").trim())
      .filter(Boolean);
    if (!items.length) {
      if (bandName && albumArtistName && bandcampCreditMatchesArtist(bandName, albumArtistName)) {
        return { kind: "artist_personal", trusted: false, reason: "账号名与艺人名一致（个人主页，非厂牌）" };
      }
      return { kind: "unknown", trusted: false, reason: "无法确认账号类型" };
    }

    const parsed = items.map((raw) => ({ raw, credits: splitBandcampArtistCredits(raw) }));
    const creditFreq = new Map();
    const keyToRep = new Map();
    for (const entry of parsed) {
      const seen = new Set();
      for (const cr of entry.credits) {
        const key = normSearchText(cr).replace(/\s+/g, "");
        if (!key || seen.has(key)) continue;
        seen.add(key);
        creditFreq.set(key, (creditFreq.get(key) || 0) + 1);
        if (!keyToRep.has(key)) keyToRep.set(key, cr);
      }
    }
    let dominantRaw = "";
    let dominantCount = 0;
    for (const [k, cnt] of creditFreq.entries()) {
      if (cnt > dominantCount) {
        dominantCount = cnt;
        dominantRaw = keyToRep.get(k) || "";
      }
    }
    const involvesArtist = (entry, target) => {
      if (!target) return false;
      return (
        entry.credits.some((cr) => bandcampCreditMatchesArtist(cr, target)) ||
        bandcampCreditMatchesArtist(entry.raw, target)
      );
    };
    const albumPart = albumArtistName ? parsed.filter((e) => involvesArtist(e, albumArtistName)).length : 0;
    const domPart = dominantRaw ? parsed.filter((e) => involvesArtist(e, dominantRaw)).length : 0;
    const ownerRef = albumPart >= domPart ? albumArtistName : dominantRaw;
    const ownerCount = Math.max(albumPart, domPart);
    const ownerRatio = ownerCount / parsed.length;

    // Releases that contain ownerRef (including collaborations like "A with B" / "A & B") count as SAME artist,
    // NOT independent third-party artists.
    const independentArtists = new Set();
    for (const entry of parsed) {
      if (!involvesArtist(entry, ownerRef)) {
        const key = normSearchText(entry.raw).replace(/\s+/g, "") || entry.raw.toLowerCase();
        independentArtists.add(key);
      }
    }

    if (independentArtists.size >= 2 && ownerRatio < 0.6) {
      return {
        kind: "label",
        trusted: true,
        independentArtistCount: independentArtists.size,
        ownerRatio: Math.round(ownerRatio * 100) / 100,
        reason: "Bandcamp 厂牌主页（含多位独立艺人作品）",
      };
    }
    return {
      kind: "artist_personal",
      trusted: false,
      independentArtistCount: independentArtists.size,
      ownerRatio: Math.round(ownerRatio * 100) / 100,
      reason: "疑为艺人个人主页（主页主要为同一艺人及其合作作品，账号名非真实厂牌）",
    };
  }

  function getCandidateLabelTrustRank(c) {
    if (!c) return 0;
    const raw = String(c.normalized_label || c.label || "").trim();
    if (!raw) return 0;
    if (c.platform === "Bandcamp") {
      if (c._label_trust === "verified") return 3;
      if (c._label_trust === "high") return 2;
      if (c._label_trust === "low") return 0;
      return 1;
    }
    return raw.toLowerCase() === "no label" ? 1 : 2;
  }

  function annotateCandidatesLabelTrust(candidates) {
    const list = candidates || [];
    const nonBcLabels = [];
    for (const c of list) {
      if (!c || c.platform === "Bandcamp") continue;
      const lbl = String(c.normalized_label || c.label || "").trim();
      if (!lbl || lbl.toLowerCase() === "no label") continue;
      const norm = normSearchText(lbl);
      if (!norm) continue;
      nonBcLabels.push({ platform: c.platform, label: lbl, norm, compact: norm.replace(/\s+/g, "") });
    }

    for (const c of list) {
      if (!c || c.platform !== "Bandcamp") continue;
      const lbl = String(c.normalized_label || c.label || "").trim();
      const normLbl = normSearchText(lbl);
      const compactLbl = normLbl.replace(/\s+/g, "");
      if (!normLbl) {
        c._label_trust = "low";
        c._label_trust_reason = "无发行公司信息";
        continue;
      }
      const matchedNonBc = nonBcLabels.find(
        (nb) =>
          nb.norm === normLbl ||
          (Math.min(nb.compact.length, compactLbl.length) >= 4 &&
            (nb.compact.includes(compactLbl) || compactLbl.includes(nb.compact)))
      );
      if (matchedNonBc) {
        c._label_trust = "verified";
        c._label_trust_reason = `已由 ${matchedNonBc.platform} 交叉证实为真实厂牌`;
        continue;
      }
      if (c._bc_has_explicit_label) {
        c._label_trust = "high";
        c._label_trust_reason = "Bandcamp 显式厂牌字段";
        continue;
      }
      if (c._bc_account_kind === "label") {
        c._label_trust = "high";
        c._label_trust_reason = c._bc_account_reason || "Bandcamp 厂牌主页（含多位独立艺人作品）";
        continue;
      }
      if (c._bc_account_kind === "artist_personal") {
        c._label_trust = "low";
        c._label_trust_reason = c._bc_account_reason || "疑为艺人个人账号名，非真实厂牌（低可信）";
        continue;
      }
      if (nonBcLabels.length) {
        c._label_trust = "low";
        c._label_trust_reason = `与 ${nonBcLabels[0].platform} 厂牌（${nonBcLabels[0].label}）不一致，疑为发布页账号名（低可信）`;
      } else {
        c._label_trust = "medium";
        c._label_trust_reason = "仅 Bandcamp 发布页账号名（未验证）";
      }
    }
    return list;
  }

  function resolveAlbumLabel(primary, allCandidates, priorityList = DEFAULT_SOURCE_PRIORITY) {
    if (!primary) return { final_label: "", source: "", upgraded: false, lowTrust: false, note: "" };
    const list = allCandidates || [primary];
    const pMap = getSourcePriorityMap(priorityList);
    const primRaw = String(primary.normalized_label || primary.label || "").trim();
    const primIsNoLabel = primRaw.toLowerCase() === "no label";

    const nonBcCandidates = list
      .filter((c) => c && c.platform !== "Bandcamp")
      .map((c) => {
        const lbl = String(c.normalized_label || c.label || "").trim();
        return { c, lbl, isNoLabel: lbl.toLowerCase() === "no label" };
      })
      .filter((x) => !!x.lbl);

    const pickBestNonBc = (allowNoLabel = false) => {
      const pool = allowNoLabel ? nonBcCandidates : nonBcCandidates.filter((x) => !x.isNoLabel);
      if (!pool.length) return null;
      pool.sort((a, b) => {
        const ta = LABEL_SOURCE_TIER[a.c.platform] ?? 9;
        const tb = LABEL_SOURCE_TIER[b.c.platform] ?? 9;
        if (ta !== tb) return ta - tb;
        return (pMap[a.c.platform] ?? 99) - (pMap[b.c.platform] ?? 99);
      });
      return pool[0];
    };

    if (primary.platform !== "Bandcamp") {
      if (primRaw) {
        return { final_label: primRaw, source: primary.platform, upgraded: false, lowTrust: false, note: "" };
      }
      const bestOther = pickBestNonBc(true);
      if (bestOther) {
        return {
          final_label: bestOther.lbl,
          source: bestOther.c.platform,
          upgraded: true,
          lowTrust: false,
          note: `${primary.platform} 未提供发行公司，已自动补全 ${bestOther.c.platform} 的「${bestOther.lbl}」`,
        };
      }
      const bestBc = list.find(
        (c) =>
          c &&
          c.platform === "Bandcamp" &&
          (c._label_trust === "verified" || c._label_trust === "high") &&
          String(c.normalized_label || c.label || "").trim()
      );
      if (bestBc) {
        const lbl = String(bestBc.normalized_label || bestBc.label || "").trim();
        return {
          final_label: lbl,
          source: "Bandcamp",
          upgraded: true,
          lowTrust: false,
          note: `${primary.platform} 未提供发行公司，已补全 Bandcamp 厂牌账号的「${lbl}」`,
        };
      }
      return { final_label: "", source: primary.platform, upgraded: false, lowTrust: false, note: "" };
    }

    // Primary is Bandcamp: non-Bandcamp platforms always have higher label priority than Bandcamp
    const bestNonBcReal = pickBestNonBc(false);
    if (bestNonBcReal) {
      const sameAsPrim = primRaw && normSearchText(primRaw) === normSearchText(bestNonBcReal.lbl);
      return {
        final_label: bestNonBcReal.lbl,
        source: bestNonBcReal.c.platform,
        upgraded: !sameAsPrim,
        lowTrust: false,
        note: sameAsPrim
          ? ""
          : `Bandcamp 发行公司常取发布页账号名，已优先采用 ${bestNonBcReal.c.platform} 的「${bestNonBcReal.lbl}」`,
      };
    }

    const discogsNoLabel = nonBcCandidates.find((x) => x.c.platform === "Discogs" && x.isNoLabel);
    if (discogsNoLabel && primary._label_trust === "low") {
      return {
        final_label: "No Label",
        source: "Discogs",
        upgraded: true,
        lowTrust: false,
        note: "Bandcamp 疑为艺人个人主页，已优先采用 Discogs 的「No Label」",
      };
    }

    if (primary._label_trust === "low") {
      const betterBc = list.find(
        (c) =>
          c &&
          c !== primary &&
          c.platform === "Bandcamp" &&
          (c._label_trust === "verified" || c._label_trust === "high") &&
          String(c.normalized_label || c.label || "").trim()
      );
      if (betterBc) {
        const lbl = String(betterBc.normalized_label || betterBc.label || "").trim();
        return {
          final_label: lbl,
          source: "Bandcamp",
          upgraded: true,
          lowTrust: false,
          note: `当前版本疑为艺人个人号，已优先采用同专辑 Bandcamp 厂牌主页的「${lbl}」`,
        };
      }
    }

    if (primRaw && !primIsNoLabel && primary._label_trust === "low") {
      return {
        final_label: primRaw,
        source: "Bandcamp",
        upgraded: false,
        lowTrust: true,
        note: `当前仅 Bandcamp 有发行公司且「${primRaw}」疑为艺人个人账号名（低可信），建议核实后修改或点右上「No Label」`,
      };
    }
    return { final_label: primRaw, source: "Bandcamp", upgraded: false, lowTrust: false, note: "" };
  }

  function resolveReleaseDate(primary, allCandidates, priorityList) {
    const fillOrder = normalizeSourcePriority(priorityList);
    let base = primary;
    let [y, mo, d] = parseDateParts(base.release_date);
    let borrowedFromOther = false;
    if (!y) {
      for (const cand of allCandidates) {
        const [cy, cmo, cd] = parseDateParts(cand.release_date);
        if (cy) {
          y = cy;
          mo = cmo;
          d = cd;
          base = cand;
          borrowedFromOther = cand !== primary;
          break;
        }
      }
    }
    if (!y) {
      return {
        final_date: "",
        base_source: base.platform,
        base_raw_date: base.release_date,
        is_completed: false,
        note: "各平台均未获取到有效发行年份，请手动填写 YYYY-MM-DD",
      };
    }
    // Bandcamp / Spotify / Apple Music / Deezer frequently default missing month/day on back-catalog releases to YYYY-01-01;
    // Discogs & MusicBrainz natively support partial dates (YYYY / YYYY-MM), so their 01-01 dates are genuine.
    const isLikelyJan1PlaceholderPlat = (p) =>
      p === "Bandcamp" || p === "Apple Music" || p === "Spotify" || p === "Deezer";
    const isBaseLikelyJan1 = mo === "01" && d === "01" && isLikelyJan1PlaceholderPlat(base.platform);

    if (mo && d && !isBaseLikelyJan1) {
      return {
        final_date: `${y}-${mo}-${d}`,
        base_source: base.platform,
        base_raw_date: base.release_date,
        is_completed: borrowedFromOther,
        note: borrowedFromOther
          ? `原选中 ${primary.platform} 缺少发行日期，已按优先级补全自 ${base.platform} (${base.release_date})`
          : `直接采用 ${base.platform} 完整日期`,
      };
    }

    if (isBaseLikelyJan1) {
      // Base platform itself is Bandcamp / Spotify / Apple Music / Deezer with YYYY-01-01 (likely default placeholder):
      // Prefer any same-year non-placeholder concrete date from other platforms (even lower priority)!
      for (const plat of fillOrder) {
        if (plat === base.platform) continue;
        for (const cand of allCandidates) {
          if (cand.platform !== plat) continue;
          const [cy, cmo, cd] = parseDateParts(cand.release_date);
          if (cy !== y || !cmo) continue;
          if (cmo === "01" && cd === "01" && isLikelyJan1PlaceholderPlat(plat)) continue;
          const finalD = cd || "01";
          return {
            final_date: `${y}-${cmo}-${finalD}`,
            base_source: base.platform,
            base_raw_date: base.release_date,
            is_completed: true,
            note: `${base.platform} 为 ${base.release_date}（疑似 01-01 默认占位），已优先采用同年份 ${plat} 具体日期 (${cand.release_date})`,
          };
        }
      }
      return {
        final_date: `${y}-01-01`,
        base_source: base.platform,
        base_raw_date: base.release_date,
        is_completed: true,
        note: `采用 ${base.platform} (${base.release_date})（同年份无其他非 01-01 具体日期，请留意是否为默认占位）`,
      };
    }

    // Rule: if primary release already has a month (YYYY-MM), do NOT query other platforms — just default day to 01
    if (mo && !d) {
      return {
        final_date: `${y}-${mo}-01`,
        base_source: base.platform,
        base_raw_date: base.release_date,
        is_completed: true,
        note: `首版 ${base.platform} (${base.release_date}) 已含年份与月份，缺省日按 01 补全`,
      };
    }

    // Only when primary release has ONLY a year (YYYY), try completing month/day from same-year platforms.
    // Follows user-configured priority order while preferring non-placeholder dates over Spotify / Apple Music "YYYY-01-01" defaults!
    const notes = [`首版年份 ${y} 取自 ${base.platform} (${base.release_date})`];
    let fallbackJan1 = null;
    for (const plat of fillOrder) {
      if (plat === base.platform) continue;
      for (const cand of allCandidates) {
        if (cand.platform !== plat) continue;
        const [cy, cmo, cd] = parseDateParts(cand.release_date);
        if (cy !== y) continue; // Different year = reissue, ignore!
        if (!mo && cmo) {
          const isStreamingJan1 =
            cmo === "01" && cd === "01" && isLikelyJan1PlaceholderPlat(plat);
          if (isStreamingJan1) {
            if (!fallbackJan1) fallbackJan1 = { plat, raw: cand.release_date, cmo, cd };
            continue;
          }
          mo = cmo;
          if (cd) {
            d = cd;
            notes.push(`月/日补全自 ${plat} (${cand.release_date})`);
          } else {
            notes.push(`月份补全自 ${plat} (${cand.release_date})`);
          }
          break;
        }
      }
      if (mo) break;
    }

    if (!mo && fallbackJan1) {
      mo = fallbackJan1.cmo;
      d = fallbackJan1.cd;
      notes.push(`同年份仅 ${fallbackJan1.plat} 提供 ${fallbackJan1.raw}（可能为默认 01-01，可人工复核）`);
    }

    const defaulted = [];
    if (!mo) {
      mo = "01";
      defaulted.push("月");
    }
    if (!d) {
      d = "01";
      defaulted.push("日");
    }
    if (defaulted.length) {
      notes.push(`同年份未获取到${defaulted.join("/")}，默认补 01`);
    }

    return {
      final_date: `${y}-${mo}-${d}`,
      base_source: base.platform,
      base_raw_date: base.release_date,
      is_completed: true,
      note: notes.join("；"),
    };
  }

  function chooseRecommendedSources(candidates, priorityList) {
    const order = normalizeSourcePriority(priorityList);
    const byPlat = {};
    for (const c of candidates) {
      if (!byPlat[c.platform] && c.url) byPlat[c.platform] = c.url;
    }
    for (const top of order) {
      if (byPlat[top]) return [byPlat[top]];
    }
    return Object.values(byPlat).filter(Boolean);
  }

  // =========================================================================
  // 4. Platform Fetchers (Discogs / Bandcamp / MusicBrainz / Spotify)
  // =========================================================================

  // --- 4.1 Discogs ---
  function cleanDiscogsArtist(name) {
    // Strip Discogs disambiguation suffixes like "World (2)" and trailing ANV markers like "L.T.J. Bukem*"
    return String(name || "")
      .replace(/\s*\(\d+\)\s*$/, "")
      .replace(/\*+\s*$/, "")
      .replace(/\s*\(\d+\)\s*$/, "")
      .trim();
  }

  function parseMinSec(durStr) {
    const m = String(durStr || "").trim().match(/^(\d+):(\d{1,2})$/);
    return m ? parseInt(m[1], 10) * 60 + parseInt(m[2], 10) : null;
  }

  function detectDiscogsType(formats, isVA) {
    const descs = [];
    for (const f of formats || []) {
      for (const d of f.descriptions || []) descs.push(String(d));
    }
    const raw = descs.join(", ");
    const lower = new Set(descs.map((d) => d.toLowerCase()));
    if (lower.has("demo")) return ["DEMO", raw || "DEMO"];
    if (lower.has("compilation")) return [isVA ? "合集" : "精选集", raw || "Compilation"];
    if (lower.has("ep") || lower.has("mini-album")) return ["EP", raw || "EP"];
    if (lower.has("single")) return ["Single", raw || "Single"];
    return ["专辑", raw || "Album"];
  }

  function normalizeDiscogsDate(raw) {
    const s = String(raw || "").trim();
    let m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (m) {
      if (m[2] === "00") return m[1];
      if (m[3] === "00") return `${m[1]}-${m[2]}`;
      return `${m[1]}-${m[2]}-${m[3]}`;
    }
    m = s.match(/^(\d{4})-(\d{2})$/);
    if (m) return m[2] === "00" ? m[1] : s;
    m = s.match(/^(\d{4})/);
    return m ? m[1] : "";
  }

  function parseDiscogsPos(position, fallbackIdx) {
    const pos = String(position || "").trim();
    // Explicit numeric disc-track (1-1, 2.3, CD1-1, Disc 2-4, LP1-2)
    let m = pos.match(/^(?:CD|Disc\s*|Disk\s*|LP\s*)?(\d+)\s*[-.]\s*(\d+)$/i);
    if (m) return [parseInt(m[1], 10), parseInt(m[2], 10), true];
    // Explicit numeric disc + vinyl side letter (1-A1, 2-B2, LP1-A)
    m = pos.match(/^(?:LP\s*|Disc\s*|Disk\s*)?(\d+)\s*[-.]\s*[A-Z]{1,2}(\d*)$/i);
    if (m) return [parseInt(m[1], 10), m[2] ? parseInt(m[2], 10) : fallbackIdx, true];
    if (/^\d+$/.test(pos)) return [1, parseInt(pos, 10), false];
    return [1, fallbackIdx, false];
  }

  const DISCOGS_DISC_HEADING_RE =
    /\b(?:cd\s*\d*|disc\s*\d*|disk\s*\d*|dvd\s*\d*|blu-?ray\s*\d*|bd\s*\d*|lp\s*\d*|record\s*\d*|vinyl\s*\d*|tape\s*\d*|cassette\s*\d*|this\s+side|that\s+side|logo\s+side|info\s+side|other\s+side|side\s+[a-z0-9]+|face\s+[a-z0-9]+|seite\s+[a-z0-9]+|(?:aa|[a-d])\s+side|bonus\s+(?:cd|disc|disk|dvd|lp|record|vinyl))\b|(?:^|\s)(?:7"|10"|12")(?:\s|$)/i;

  function parseDiscogsTracklist(tracklist, formats = null) {
    const items = Array.isArray(tracklist) ? tracklist : [];
    const tracks = [];
    const discHeadings = {};
    let totalMediaQty = 0;
    if (Array.isArray(formats) && formats.length) {
      for (const f of formats) {
        const q = parseInt(f && f.qty, 10);
        totalMediaQty += Number.isFinite(q) && q > 0 ? q : 1;
      }
    }

    // Count distinct Discogs heading blocks that have tracks after them
    let headingBlocksWithTracks = 0;
    let inHeadingRun = false;
    for (let i = 0; i < items.length; i++) {
      const tt = (items[i] && items[i].type_) || "track";
      if (tt === "heading") {
        inHeadingRun = true;
      } else if (tt === "track") {
        if (inHeadingRun) {
          headingBlocksWithTracks += 1;
          inHeadingRun = false;
        }
      }
    }

    let currentDisc = 1;
    let tracksInCurrentDisc = 0;
    let trkCounter = 0;
    let prevPosStr = "";
    let hasHeadingSplit = false;
    let hasExplicitNumericDisc = false;
    const rawMediaPrefixes = [];

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (!item) continue;
      const tt = item.type_ || "track";
      if (tt === "heading") {
        const hTitle = String(item.title || "").trim();
        // Find next track after this heading; ignore trailing footnote headings with no tracks
        let nextTrackItem = null;
        for (let j = i + 1; j < items.length; j++) {
          if (((items[j] && items[j].type_) || "track") === "track") {
            nextTrackItem = items[j];
            break;
          }
        }
        if (!nextTrackItem) continue;

        const nextPosStr = String(nextTrackItem.position || "").trim();
        const md = hTitle.match(/\b(?:CD|Disc|Disk)\s*(\d+)\b/i);
        const explicitHeadingDisc = md ? parseInt(md[1], 10) : 0;

        if (tracksInCurrentDisc > 0) {
          const [prevDisc, , prevExplicit] = parseDiscogsPos(prevPosStr, 0);
          const [nextDisc, , nextExplicit] = parseDiscogsPos(nextPosStr, 0);

          let startsNewDisc = false;
          if (prevExplicit && nextExplicit) {
            // Both adjacent tracks carry explicit disc numbers (e.g. 1-3 -> 1-4 vs 1-10 -> 2-1)
            startsNewDisc = nextDisc !== prevDisc;
          } else {
            const isDiscHeading = DISCOGS_DISC_HEADING_RE.test(hTitle);
            const isContinuousPlain =
              /^\d+$/.test(prevPosStr) &&
              /^\d+$/.test(nextPosStr) &&
              parseInt(nextPosStr, 10) === parseInt(prevPosStr, 10) + 1;
            const matchesMultiMediaHeadingCount =
              totalMediaQty >= 2 && headingBlocksWithTracks >= 2 && headingBlocksWithTracks <= totalMediaQty;
            startsNewDisc = isDiscHeading || !isContinuousPlain || matchesMultiMediaHeadingCount;
          }

          if (startsNewDisc) {
            currentDisc = explicitHeadingDisc > currentDisc ? explicitHeadingDisc : currentDisc + 1;
            tracksInCurrentDisc = 0;
            trkCounter = 0;
            hasHeadingSplit = true;
          } else {
            // Inline sub-heading inside the same disc (e.g. "Bonus Tracks" before 11, 12 on 1xCD)
            continue;
          }
        } else if (explicitHeadingDisc > currentDisc) {
          currentDisc = explicitHeadingDisc;
          trkCounter = 0;
        }

        if (hTitle) {
          discHeadings[currentDisc] = discHeadings[currentDisc] ? `${discHeadings[currentDisc]} / ${hTitle}` : hTitle;
        }
        continue;
      }
      if (tt !== "track") continue;

      trkCounter++;
      tracksInCurrentDisc++;
      const posStr = String(item.position || "").trim();
      let [dNum, tNum, isExplicitPosDisc] = parseDiscogsPos(posStr, trkCounter);
      if (isExplicitPosDisc && dNum > 1) hasExplicitNumericDisc = true;
      if (!isExplicitPosDisc && currentDisc > 1) {
        dNum = currentDisc;
      } else if (isExplicitPosDisc && dNum > currentDisc) {
        currentDisc = dNum;
      }
      prevPosStr = posStr;

      // Explicit multi-medium track position prefixes (e.g. CD-1..CD-10, DVD-1..DVD-3) when Discogs has no headings
      const mm = posStr.match(/^(CD|DVD|BD|BLURAY|SACD|VHS|TAPE|DATA)\s*[-.]\s*(\d+)$/i);
      rawMediaPrefixes.push(mm ? mm[1].toUpperCase() : "");

      const tArtists = (item.artists || [])
        .map((a) => ({
          name: cleanDiscogsArtist(a.name),
          ncm_id: null,
          ncm_name: null,
          unlinked: true,
          _raw_name: String(a.name || "").trim(),
          _anv: cleanDiscogsArtist(a.anv || ""),
          _discogs_id: a.id ? String(a.id) : null,
        }))
        .filter((x) => x.name);
      tracks.push({
        disc: dNum,
        track_number: tNum,
        title: String(item.title || "").trim(),
        duration_sec: parseMinSec(item.duration),
        artists: tArtists,
      });
    }

    // Fallback ONLY for explicit multi-medium prefixes (CD-1 / DVD-1 / BD-1) without headings or numeric discs
    if (!hasHeadingSplit && !hasExplicitNumericDisc && tracks.length >= 2) {
      const prefixOrder = [];
      const prefixMap = new Map();
      for (const mp of rawMediaPrefixes) {
        if (!mp) continue;
        if (!prefixMap.has(mp)) {
          prefixOrder.push(mp);
          prefixMap.set(mp, prefixOrder.length);
        }
      }
      if (prefixOrder.length >= 2) {
        let lastDisc = 1;
        const counters = {};
        for (let i = 0; i < tracks.length; i++) {
          const mp = rawMediaPrefixes[i];
          const md = mp ? prefixMap.get(mp) : lastDisc;
          lastDisc = md;
          counters[md] = (counters[md] || 0) + 1;
          tracks[i].disc = md;
          tracks[i].track_number = counters[md];
        }
        prefixOrder.forEach((mp, idx) => {
          const d = idx + 1;
          if (!discHeadings[d]) discHeadings[d] = mp;
        });
      }
    }

    return { tracks, discHeadings };
  }

  function parseDiscogsRateRemaining(headersStr) {
    const m = String(headersStr || "").match(/^x-discogs-ratelimit-remaining:\s*(\d+)/im);
    return m ? parseInt(m[1], 10) : null;
  }

  async function discogsGet(url, headers, retries = 1, abortOn429 = false, timeoutMs = 7500) {
    let resp = null;
    for (let i = 0; i <= retries; i++) {
      resp = await gmRequest(url, { headers, timeout: timeoutMs });
      if (resp.status === 429 && abortOn429) return resp;
      if (resp.status !== 429 && resp.status !== 502 && resp.status !== 503 && resp.status !== 504) return resp;
      if (i < retries) await sleep(1000 * (i + 1));
    }
    return resp;
  }

  // Known malformed Discogs releases that match almost every search and freeze browsers
  // (e.g. 360-500 KB all-Unicode titles or 6666-track entries).
  const DISCOGS_BLOCKED_RELEASE_IDS = new Set(["23116274", "29235688", "29948101"]);
  const DISCOGS_MAX_TITLE_LEN = 300;
  const DISCOGS_MAX_TRACKS = 400;
  const DISCOGS_MAX_NOTES_LEN = 20000;

  function isDiscogsReleaseBlocked(releaseId) {
    return DISCOGS_BLOCKED_RELEASE_IDS.has(String(releaseId || "").trim());
  }

  function truncateUnicodeText(text, maxLen, keepChars = 120) {
    if (typeof text !== "string" || text.length <= maxLen) return { text, truncated: false };
    return {
      text: `${Array.from(text.slice(0, maxLen + 100)).slice(0, keepChars).join("")}…`,
      truncated: true,
    };
  }

  function sanitizeDiscogsReleaseData(raw) {
    if (!raw || typeof raw !== "object") {
      return { blocked: false, oversized: false, truncatedTracks: 0, origTrackCount: 0, data: null };
    }
    if (isDiscogsReleaseBlocked(raw.id)) {
      return { blocked: true, oversized: true, truncatedTracks: 0, origTrackCount: 0, data: null };
    }
    const copy = { ...raw };
    let oversized = false;
    let truncatedTracks = 0;
    let origTrackCount = 0;

    if (typeof copy.title === "string") {
      const t = truncateUnicodeText(copy.title, DISCOGS_MAX_TITLE_LEN, 120);
      if (t.truncated) {
        copy.title = t.text;
        oversized = true;
      }
    }
    if (typeof copy.notes === "string" && copy.notes.length > DISCOGS_MAX_NOTES_LEN) {
      copy.notes = `${Array.from(copy.notes.slice(0, DISCOGS_MAX_NOTES_LEN + 100)).slice(0, DISCOGS_MAX_NOTES_LEN).join("")}…`;
    }
    if (Array.isArray(copy.tracklist)) {
      origTrackCount = copy.tracklist.length;
      let tl = copy.tracklist;
      if (tl.length > DISCOGS_MAX_TRACKS) {
        truncatedTracks = tl.length - DISCOGS_MAX_TRACKS;
        tl = tl.slice(0, DISCOGS_MAX_TRACKS);
        oversized = true;
      }
      copy.tracklist = tl.map((tr) => {
        if (!tr || typeof tr !== "object") return tr;
        if (typeof tr.title === "string") {
          const tt = truncateUnicodeText(tr.title, DISCOGS_MAX_TITLE_LEN, 120);
          if (tt.truncated) {
            oversized = true;
            return { ...tr, title: tt.text };
          }
        }
        return tr;
      });
    }
    return { blocked: false, oversized, truncatedTracks, origTrackCount, data: copy };
  }

  async function fetchDiscogsReleaseDetail(releaseId, headers, isFirst, editionNote, abortOn429 = false, opts = {}) {
    if (isDiscogsReleaseBlocked(releaseId)) {
      return abortOn429 ? { detail: null, status: 0, rateRemaining: null } : null;
    }
    const resp = await discogsGet(`https://api.discogs.com/releases/${releaseId}`, headers, abortOn429 ? 0 : 1, abortOn429);
    const rateRemaining = parseDiscogsRateRemaining(resp && resp.headers);
    if (!resp || resp.status !== 200) {
      return abortOn429 ? { detail: null, status: resp ? resp.status : 0, rateRemaining } : null;
    }
    const rawData = safeJsonParse(resp.text);
    const sanitized = sanitizeDiscogsReleaseData(rawData);
    if (sanitized.blocked || !sanitized.data || (sanitized.oversized && !(opts && opts.allowOversized))) {
      return abortOn429 ? { detail: null, status: resp.status, rateRemaining } : null;
    }
    const data = sanitized.data;

    const artistMeta = (data.artists || [])
      .map((a) => ({
        name: cleanDiscogsArtist(a.name),
        raw_name: String(a.name || "").trim(),
        anv: cleanDiscogsArtist(a.anv || ""),
        discogs_id: a.id ? String(a.id) : null,
      }))
      .filter((x) => x.name);
    let artists = artistMeta.map((x) => x.name);
    const isVA = artists.some((a) => /^(various|various artists)$/i.test(a));
    if (isVA) artists = ["Various Artists"];

    const label = data.labels && data.labels[0] ? cleanDiscogsArtist(data.labels[0].name) : "";
    const relDate = normalizeDiscogsDate(data.released || data.year || "");
    const [relType, rawType] = detectDiscogsType(data.formats || [], isVA);

    const images = data.images || [];
    const primary = images.find((im) => im.type === "primary") || images[0];
    const coverUrl = primary ? primary.uri || primary.resource_url : null;

    const { tracks, discHeadings } = parseDiscogsTracklist(data.tracklist || [], data.formats || []);

    const mediaFormats = (data.formats || [])
      .flatMap((f) => [f.name, ...(f.descriptions || []), f.qty && Number(f.qty) > 1 ? `${f.qty}x${f.name}` : ""])
      .map((s) => String(s || "").trim())
      .filter(Boolean);
    const fmts = (data.formats || []).map((f) => f.name).filter(Boolean).join("/");
    const truncNote = sanitized.truncatedTracks > 0 ? `仅展示前 ${DISCOGS_MAX_TRACKS} 首（共 ${sanitized.origTrackCount} 首）` : "";
    const note = [editionNote, data.country || "", fmts, relDate, truncNote].filter(Boolean).join(" · ");

    const detailObj = {
      platform: "Discogs",
      platform_id: String(releaseId),
      url: data.uri || `https://www.discogs.com/release/${releaseId}`,
      title: String(data.title || "").trim(),
      artists,
      _artist_meta: artistMeta,
      release_date: relDate,
      label,
      normalized_label: normalizeLabel(label),
      release_type: relType,
      raw_type: rawType,
      media_formats: mediaFormats,
      disc_headings: discHeadings,
      is_various_artists: isVA,
      is_first_release: !!isFirst,
      edition_note: note,
      description: String(data.notes || "").trim(),
      tracks,
      cover_url: coverUrl,
    };
    return abortOn429 ? { detail: detailObj, status: 200, rateRemaining } : detailObj;
  }

  function parseDiscogsVersionYear(released) {
    const m = String(released || "").trim().match(/^(\d{4})/);
    const y = m ? parseInt(m[1], 10) : 0;
    return y >= 1900 && y <= 2100 ? y : 9999;
  }

  function isDiscogsUnofficialFormat(fmt) {
    const s = Array.isArray(fmt) ? fmt.join(" ") : String(fmt || "");
    return /\b(?:unofficial|bootleg|counterfeit)\b/i.test(s);
  }

  function isDiscogsPromoFormat(fmt) {
    const s = Array.isArray(fmt) ? fmt.join(" ") : String(fmt || "");
    return /\b(?:promo|promotional|advance|pre-?release|test pressing|white label|acetate|sampler|mispress|not for sale)\b/i.test(s);
  }

  // 3-tier release hierarchy: 0 = Official Commercial, 1 = Official Promo/Test/White-Label, 2 = Unofficial/Bootleg
  function getDiscogsReleaseTier(fmt) {
    if (isDiscogsUnofficialFormat(fmt)) return 2;
    if (isDiscogsPromoFormat(fmt)) return 1;
    return 0;
  }

  function rankDiscogsMasterVersions(masterDetail, versions) {
    const mainId = masterDetail && masterDetail.main_release ? Number(masterDetail.main_release) : null;
    const masterYear = masterDetail && masterDetail.year ? parseDiscogsVersionYear(masterDetail.year) : 9999;
    const list = Array.isArray(versions) ? versions.slice() : [];

    const isReissue = (v) => /\b(reissue|repress|remastered|club edition)\b/i.test(String(v.format || ""));

    // Compute earliest year from Tier 0 (official commercial) releases first so early Promos (e.g. 1998 Promo vs 1999 retail) never hijack First Edition!
    const commercialYears = list
      .filter((v) => getDiscogsReleaseTier(v.format) === 0)
      .map((v) => parseDiscogsVersionYear(v.released))
      .filter((y) => y < 9999);
    const officialYears = list
      .filter((v) => getDiscogsReleaseTier(v.format) <= 1)
      .map((v) => parseDiscogsVersionYear(v.released))
      .filter((y) => y < 9999);
    const allYears = list.map((v) => parseDiscogsVersionYear(v.released)).filter((y) => y < 9999);
    const earliestYear = commercialYears.length
      ? Math.min(...commercialYears)
      : officialYears.length
      ? Math.min(...officialYears)
      : allYears.length
      ? Math.min(...allYears)
      : masterYear;

    const mainEntry = mainId ? list.find((v) => Number(v.id) === mainId) : null;
    const mainLabel = mainEntry ? normSearchText(mainEntry.label) : "";

    // If Key Release (main_release) isn't in the fetched versions page, include it using Master's canonical year
    if (mainId && !mainEntry) {
      list.unshift({
        id: mainId,
        released: masterYear < 9999 ? String(masterYear) : "",
        format: "",
        label: "",
        _syntheticMain: true,
      });
    }

    const scoreVersion = (v) => {
      const id = Number(v.id || 0);
      const isMain = !!(mainId && id === mainId);
      const y = v._syntheticMain ? masterYear : parseDiscogsVersionYear(v.released);
      const releaseTier = getDiscogsReleaseTier(v.format);
      const reiss = isReissue(v) ? 1 : 0;
      const validYearFlag = y < 9999 ? 0 : 1;
      // Discogs Key Release (main_release) is #1 whenever it is a commercial release sharing the earliest commercial year
      const mainTopTier = isMain && releaseTier === 0 && (y <= earliestYear || earliestYear >= 9999) ? 0 : 1;
      const sameLabelAsMain = mainLabel && normSearchText(v.label) === mainLabel ? 0 : 1;
      const datePrecision = /^\d{4}-\d{2}-\d{2}$/.test(String(v.released || ""))
        ? 0
        : /^\d{4}-\d{2}$/.test(String(v.released || ""))
        ? 1
        : 2;
      return [
        releaseTier,
        mainTopTier,
        validYearFlag,
        y,
        isMain ? 0 : 1,
        reiss,
        sameLabelAsMain,
        datePrecision,
        id || 999999999,
      ];
    };

    list.sort((a, b) => {
      const ka = scoreVersion(a);
      const kb = scoreVersion(b);
      for (let i = 0; i < ka.length; i++) {
        if (ka[i] !== kb[i]) return ka[i] - kb[i];
      }
      return 0;
    });

    const seen = new Set();
    const out = [];
    for (const v of list) {
      const id = Number(v.id || 0);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      out.push({ id, isMain: !!(mainId && id === mainId), version: v });
    }
    return out;
  }

  function parseDiscogsFormatDiscCount(formatStr) {
    const s = String(formatStr || "");
    const m = s.match(/(\d+)\s*[x×]\s*(?:cd|vinyl|lp|file|sacd|cassette|12"|7"|disc|all media)/i);
    if (m) return Math.max(1, Math.min(20, parseInt(m[1], 10) || 1));
    const m2 = s.match(/\b(\d+)\s*(?:cd|lp|disc)s?\b/i);
    if (m2) return Math.max(1, Math.min(20, parseInt(m2[1], 10) || 1));
    return 1;
  }

  function normCatno(s) {
    return String(s || "").replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  }

  function scoreDiscogsVersionMeta(v, localProfile) {
    if (!v || !localProfile) return 0;
    let score = 0;
    const fmt = String(v.format || "");
    const major = Array.isArray(v.major_formats) ? v.major_formats.join(" ") : "";
    const title = String(v.title || "");
    const country = String(v.country || "");
    const label = String(v.label || "");
    const catno = String(v.catno || "");
    const metaText = `${title} ${fmt} ${major} ${country}`.toLowerCase();

    // 1) Catalog number match (strongest signal!)
    const vCat = normCatno(catno);
    let catMatched = false;
    if (vCat && vCat.length >= 4 && localProfile.catnoCandidates && localProfile.catnoCandidates.length) {
      for (const c of localProfile.catnoCandidates) {
        const nc = normCatno(c);
        if (!nc || nc.length < 4) continue;
        if (vCat === nc || (nc.length >= 5 && (vCat.includes(nc) || nc.includes(vCat)))) {
          score += 100;
          catMatched = true;
          break;
        }
      }
    }

    // 2) Label match
    if (localProfile.label && label) {
      const nl = normSearchText(localProfile.label);
      const vl = normSearchText(label);
      if (nl && vl && (nl === vl || nl.includes(vl) || vl.includes(nl))) {
        score += 35;
      }
    }

    // 3) Release year match
    const vy = parseDiscogsVersionYear(v.released);
    if (localProfile.year && vy < 9999) {
      const yDiff = Math.abs(vy - localProfile.year);
      if (yDiff === 0) score += 30;
      else if (yDiff === 1) score += 12;
    }

    // 4) Disc count & format suitability
    const vDiscs = parseDiscogsFormatDiscCount(fmt);
    const locDiscs = Math.max(1, Number(localProfile.discCount) || 1);
    if (locDiscs > 1) {
      if (vDiscs === locDiscs) score += 32;
      else if (vDiscs > 1) score += 12;
      else if (/\b(?:deluxe|expanded|box set|special|anniversary|collector|bonus|complete)\b/i.test(metaText)) score += 14;
      else score -= 15;
    } else {
      if (vDiscs === 1 && /\b(?:cd|file|flac|wav|alac|lp|vinyl|album)\b/i.test(metaText)) score += 10;
      if (/\b(?:dvd|blu-?ray|vhs|cassette|7"|flexi-?disc|shellac|8-track)\b/i.test(metaText)) score -= 18;
      if (vDiscs >= 3 && (localProfile.trackCount || 0) <= 22) score -= 14;
    }

    // 5) Edition keywords & country hints
    let kwBonus = 0;
    for (const kw of localProfile.keywords || []) {
      if (kw === "digital" && /\b(?:file|flac|wav|mp3|alac|web|digital)\b/i.test(metaText)) kwBonus += 18;
      else if (kw === "vinyl" && /\b(?:vinyl|lp)\b/i.test(metaText)) kwBonus += 14;
      else if (kw === "cd" && /\bcd\b/i.test(metaText)) kwBonus += 10;
      else if (metaText.includes(kw)) kwBonus += 22;
    }
    score += Math.min(45, kwBonus);

    if (country && (localProfile.countries || []).some((c) => country.toLowerCase().includes(c.toLowerCase()))) {
      score += 20;
    }

    // 6) Penalize unofficial/promo unless exact catalog matched
    if (!catMatched) {
      if (/\b(?:unofficial|bootleg|counterfeit)\b/i.test(fmt)) score -= 25;
      if (/\b(?:promo|advance|test pressing|white label|acetate|sampler|mispress)\b/i.test(fmt)) score -= 20;
    }
    return score;
  }

  function discogsVersionArchetype(v) {
    const fmt = String(v.format || "").toLowerCase();
    const title = String(v.title || "").toLowerCase();
    const country = String(v.country || "").toLowerCase();
    const text = `${title} ${fmt}`;
    const discMult = parseDiscogsFormatDiscCount(fmt);
    const fmtBucket = /\b(?:file|flac|wav|alac|mp3)\b/.test(fmt)
      ? "file"
      : /\b(?:cd|sacd|hdcd)\b/.test(fmt)
      ? "cd"
      : /\b(?:vinyl|lp|12"|10"|7")\b/.test(fmt)
      ? "vinyl"
      : "other";
    const edBucket = /\b(?:box set)\b/.test(text)
      ? "box"
      : /\b(?:deluxe|expanded|super deluxe|complete|collector|anniversary|special edition)\b/.test(text)
      ? "deluxe"
      : /\b(?:bonus)\b/.test(text) || country === "japan"
      ? "japan_bonus"
      : /\b(?:remaster(?:ed)?)\b/.test(text)
      ? "remaster"
      : /\b(?:reissue|repress)\b/.test(text)
      ? "reissue"
      : "standard";
    const y = parseDiscogsVersionYear(v.released);
    const yBucket = y < 9999 ? Math.floor(y / 5) * 5 : 0;
    return `${discMult}|${fmtBucket}|${edBucket}|${yBucket}`;
  }

  function selectDiscogsVersionsForLocalMatch(masterDetail, versions, localProfile, maxProbes = 8) {
    const canonical = rankDiscogsMasterVersions(masterDetail, versions);
    if (!canonical.length) return [];
    const cap = Math.max(1, maxProbes);
    const picked = [];
    const pickedIds = new Set();

    // Slot #1: Always keep canonical First Edition so first-release date/label is never lost!
    const first = canonical[0];
    picked.push({
      ...first,
      isCanonicalFirst: true,
      metaScore: scoreDiscogsVersionMeta(first.version, localProfile),
    });
    pickedIds.add(first.id);
    if (picked.length >= cap) return picked;

    const rest = canonical.slice(1).map((entry, idx) => ({
      ...entry,
      isCanonicalFirst: false,
      metaScore: scoreDiscogsVersionMeta(entry.version, localProfile),
      archetype: discogsVersionArchetype(entry.version),
      canonicalIdx: idx + 1,
    }));
    rest.sort((a, b) => (b.metaScore - a.metaScore) || (a.canonicalIdx - b.canonicalIdx));

    // Round 1: Pick the highest-scoring version per distinct edition archetype (prevents 8 identical regional CDs!)
    const seenArchetypes = new Set([discogsVersionArchetype(first.version)]);
    const leftovers = [];
    for (const item of rest) {
      if (picked.length >= cap) break;
      if (pickedIds.has(item.id)) continue;
      if (!seenArchetypes.has(item.archetype)) {
        seenArchetypes.add(item.archetype);
        pickedIds.add(item.id);
        picked.push(item);
      } else {
        leftovers.push(item);
      }
    }

    // Round 2: Fill remaining slots with next highest-scoring versions
    for (const item of leftovers) {
      if (picked.length >= cap) break;
      if (pickedIds.has(item.id)) continue;
      pickedIds.add(item.id);
      picked.push(item);
    }
    return picked;
  }

  async function fetchDiscogsMasterOrderedVersions(masterId, headers, wantExtended = false) {
    const [mr, vr] = await Promise.all([
      discogsGet(`https://api.discogs.com/masters/${masterId}`, headers).catch(() => null),
      discogsGet(
        `https://api.discogs.com/masters/${masterId}/versions?sort=released&sort_order=asc&per_page=${wantExtended ? 100 : 50}`,
        headers
      ).catch(() => null),
    ]);
    const masterDetail = mr && mr.status === 200 ? safeJsonParse(mr.text) : null;
    const vJson = vr && vr.status === 200 ? safeJsonParse(vr.text) || {} : {};
    let versions = Array.isArray(vJson.versions) ? vJson.versions.slice() : [];
    const totalVersions = Number((vJson.pagination && vJson.pagination.items) || versions.length);
    const totalPages = Number((vJson.pagination && vJson.pagination.pages) || 1);
    let rateRemaining = parseDiscogsRateRemaining(vr && vr.headers);
    if (rateRemaining === null) rateRemaining = parseDiscogsRateRemaining(mr && mr.headers);

    // If Master has >100 versions and we are in local-match mode, also grab the latest 100 versions (desc)
    // to cover recent Remaster / Deluxe / Anniversary / Digital editions — just 1 extra call!
    if (wantExtended && totalPages > 1 && (rateRemaining === null || rateRemaining > 8)) {
      const vrLatest = await discogsGet(
        `https://api.discogs.com/masters/${masterId}/versions?sort=released&sort_order=desc&per_page=100`,
        headers,
        0,
        true
      ).catch(() => null);
      if (vrLatest) {
        const rem2 = parseDiscogsRateRemaining(vrLatest.headers);
        if (rem2 !== null) rateRemaining = rem2;
        if (vrLatest.status === 200) {
          const latestList = (safeJsonParse(vrLatest.text) || {}).versions || [];
          const seen = new Set(versions.map((v) => Number(v.id)));
          for (const lv of latestList) {
            if (lv && lv.id && !seen.has(Number(lv.id))) {
              seen.add(Number(lv.id));
              versions.push(lv);
            }
          }
        }
      }
    }

    const ranked = rankDiscogsMasterVersions(masterDetail, versions);
    return {
      ranked,
      masterDetail,
      versions,
      totalVersions: Math.max(totalVersions, versions.length),
      indexedVersions: versions.length,
      rateRemaining,
      status: vr ? vr.status : mr ? mr.status : 0,
    };
  }

  function parseDiscogsSearchTitle(rawTitle) {
    const s = String(rawTitle || "").trim();
    if (!s) return { artist: "", album: "" };
    const sep = s.indexOf(" - ");
    if (sep > 0) {
      return {
        artist: cleanDiscogsArtist(s.slice(0, sep)),
        album: s.slice(sep + 3).trim(),
      };
    }
    return { artist: "", album: s };
  }

  function scoreDiscogsSearchItem(item, album, artist, localProfile = null) {
    if (!item || typeof item !== "object") {
      return { accepted: false, totalScore: 0, artistScore: 0, albumScore: 0, parsed: { artist: "", album: "" } };
    }
    const parsed = parseDiscogsSearchTitle(item.title || "");
    const fmtStr = Array.isArray(item.format) ? item.format.join(" ") : String(item.format || "");
    const sc = scoreSearchCandidate(
      album,
      artist,
      {
        title: parsed.album || item.title || "",
        artist: parsed.artist || "",
        rawTitle: item.title || "",
        year: item.year,
        label: item.label,
        catno: item.catno,
        discCount: parseDiscogsFormatDiscCount(fmtStr),
        recordType: /\bsingle\b/i.test(fmtStr) ? "single" : /\bep\b/i.test(fmtStr) ? "ep" : /\balbum\b/i.test(fmtStr) ? "album" : "",
      },
      localProfile
    );
    return { ...sc, parsed };
  }

  function rankDiscogsMastersWithScores(items, album, artist, localProfile = null) {
    const list = items || [];
    const hasQuery = !!(String(album || "").trim() || String(artist || "").trim());
    const byMaster = new Map();

    const ingest = (mid, item, isExplicitMaster) => {
      if (!mid || mid <= 0) return;
      const sc = hasQuery
        ? scoreDiscogsSearchItem(item, album, artist, localProfile)
        : { accepted: true, totalScore: 100, artistScore: 100, albumScore: 100 };
      if (!sc.accepted) return;
      const prev = byMaster.get(mid);
      const effScore = sc.totalScore + (isExplicitMaster ? 6 : 0);
      if (!prev) {
        byMaster.set(mid, {
          id: mid,
          score: sc,
          bestScore: effScore,
          supportCount: 1,
          hasExplicitMaster: isExplicitMaster,
        });
      } else {
        prev.supportCount += 1;
        if (isExplicitMaster) prev.hasExplicitMaster = true;
        if (effScore > prev.bestScore) {
          prev.bestScore = effScore;
          prev.score = sc;
        }
      }
    };

    for (const it of list) {
      if (!it) continue;
      if (it.type === "master" && Number(it.id) > 0) {
        ingest(Number(it.id), it, true);
      } else if (it.type === "release" && Number(it.master_id) > 0 && !isDiscogsReleaseBlocked(it.id)) {
        ingest(Number(it.master_id), it, false);
      }
    }

    let entries = Array.from(byMaster.values());
    entries = pruneWeakArtistCandidates(entries);
    entries.sort((a, b) => {
      const sa = a.bestScore + Math.min(6, (a.supportCount - 1) * 2);
      const sb = b.bestScore + Math.min(6, (b.supportCount - 1) * 2);
      if (Math.abs(sb - sa) > 0.5) return sb - sa;
      if (a.hasExplicitMaster !== b.hasExplicitMaster) return a.hasExplicitMaster ? -1 : 1;
      return a.id - b.id;
    });
    return entries;
  }

  function discoverDiscogsMasterIds(items, album, artist, localProfile = null) {
    return rankDiscogsMastersWithScores(items, album, artist, localProfile).map((e) => e.id);
  }

  function filterDiscogsSearchReleases(items, album, artist, localProfile = null) {
    const raw = (items || []).filter((it) => it && it.type === "release" && Number(it.id) > 0 && !isDiscogsReleaseBlocked(it.id));
    const hasQuery = !!(String(album || "").trim() || String(artist || "").trim());
    if (!hasQuery) return raw.map((item) => ({ item, score: { accepted: true, totalScore: 100, artistScore: 100, albumScore: 100 } }));
    const scored = [];
    for (const item of raw) {
      const sc = scoreDiscogsSearchItem(item, album, artist, localProfile);
      if (sc.accepted) scored.push({ item, score: sc });
    }
    return pruneWeakArtistCandidates(scored);
  }

  function rankStandaloneDiscogsReleases(releases) {
    const list = (releases || []).filter((r) => r && Number(r.id) > 0 && !isDiscogsReleaseBlocked(r.id));
    return list.slice().sort((a, b) => {
      const scoreRel = (r) => {
        const fmt = Array.isArray(r.format) ? r.format.join(" ") : String(r.format || "");
        const releaseTier = getDiscogsReleaseTier(fmt);
        const y = parseDiscogsVersionYear(r.year);
        const validY = y < 9999 ? 0 : 1;
        const isFile = /\b(?:file|mp3|flac|wav|aiff)\b/i.test(fmt) ? 1 : 0;
        return [releaseTier, validY, y, isFile, Number(r.id) || 999999999];
      };
      const ka = scoreRel(a);
      const kb = scoreRel(b);
      for (let i = 0; i < ka.length; i++) {
        if (ka[i] !== kb[i]) return ka[i] - kb[i];
      }
      return 0;
    });
  }

  async function searchDiscogs(album, artist, token, maxResults = 3, localContext = null) {
    const hasToken = !!(token && token.trim());
    const headers = { "User-Agent": `NCMAlbumUploadHelper/${SCRIPT_VERSION}` };
    if (hasToken) {
      headers.Authorization = `Discogs token=${token.trim()}`;
    }

    const hasLocal = !!(localContext && localContext.files && localContext.files.length);
    const localProfile = hasLocal ? localContext.profile || buildLocalAudioProfile(localContext.files) : null;
    const perPage = hasLocal ? "25" : "20";

    const results = [];
    const seenIds = new Set();
    const probeStats = hasLocal
      ? {
          enabled: true,
          totalVersions: 0,
          indexedVersions: 0,
          probedCount: 0,
          maxProbes: hasToken ? 8 : 5,
          earlyStopped: false,
          stoppedByRateLimit: false,
        }
      : null;

    try {
      let rateRemaining = null;
      const runDiscogsQuery = async (paramsObj) => {
        const qs = new URLSearchParams({ per_page: perPage, ...paramsObj });
        const resp = await discogsGet(`https://api.discogs.com/database/search?${qs.toString()}`, headers);
        const rem = parseDiscogsRateRemaining(resp && resp.headers);
        if (rem !== null) rateRemaining = rem;
        return resp;
      };

      const queryAttempts = [];
      if (artist) {
        queryAttempts.push({ artist, release_title: album });
        // If album carries leading artist prefix (e.g. "ANDRES II" for artist "Andrés"), also prepare stripped core query ("II")
        const normArt = normSearchText(artist);
        const normAlb = normSearchText(album);
        if (normArt && normAlb.startsWith(`${normArt} `) && normAlb.length > normArt.length + 1) {
          const strippedCore = String(album || "").trim().slice(artist.trim().length).replace(/^[\s\-–—:]+/, "").trim();
          if (strippedCore && strippedCore.toLowerCase() !== album.trim().toLowerCase()) {
            queryAttempts.push({ artist, release_title: strippedCore });
          }
        }
        queryAttempts.push({ q: `${artist} ${album}`.trim() });
      } else {
        queryAttempts.push({ q: String(album || "").trim() });
      }

      let items = [];
      let rankedMasters = [];
      let scoredReleases = [];
      for (let qi = 0; qi < queryAttempts.length; qi++) {
        const resp = await runDiscogsQuery(queryAttempts[qi]);
        if (qi === 0 && resp.status === 401) {
          return [
            [],
            hasToken
              ? "Discogs Token 无效或已失效，请在⚙️设置页检查（可点输入框右侧「👁」核对是否被浏览器密码自动填充覆盖）"
              : "Discogs 官方已于 2026-12-01 停止匿名 API 访问，请先在⚙️设置页填写免费的 Personal Access Token",
            probeStats,
          ];
        }
        if (resp.status !== 200) {
          if (qi === 0) return [[], `Discogs 搜索失败 (HTTP ${resp.status})`, probeStats];
          continue;
        }
        const batch = (safeJsonParse(resp.text) || {}).results || [];
        if (batch.length) {
          const seenRaw = new Set(items.map((x) => `${x.type}:${x.id}`));
          for (const it of batch) {
            const k = `${it && it.type}:${it && it.id}`;
            if (it && !seenRaw.has(k)) {
              seenRaw.add(k);
              items.push(it);
            }
          }
        }
        rankedMasters = rankDiscogsMastersWithScores(items, album, artist, localProfile);
        scoredReleases = filterDiscogsSearchReleases(items, album, artist, localProfile);
        const hasStrongHit =
          rankedMasters.some((m) => m.score.artistScore >= 65 && m.score.albumScore >= 85) ||
          scoredReleases.some((r) => r.score.artistScore >= 65 && r.score.albumScore >= 85);
        if (hasStrongHit) break;
        if (rateRemaining !== null && rateRemaining <= 6) break;
      }

      const masterIds = rankedMasters.map((m) => m.id);
      const releases = scoredReleases.map((r) => r.item);
      const releaseScoreMap = new Map(scoredReleases.map((r) => [Number(r.item.id), r.score]));

      if (!hasLocal) {
        const topMasterScore = rankedMasters.length ? rankedMasters[0].bestScore : -1;
        const topRelScore = scoredReleases.length
          ? scoredReleases.reduce((mx, r) => Math.max(mx, r.score.totalScore), -1)
          : -1;
        const preferStandaloneFirst = !rankedMasters.length || (topRelScore >= topMasterScore + 25);

        const fetchStandaloneBatch = async () => {
          const topTierFloor = topRelScore - 20;
          const highRel = scoredReleases
            .filter((r) => r.score.totalScore >= topTierFloor)
            .map((r) => r.item);
          const restRel = scoredReleases
            .filter((r) => r.score.totalScore < topTierFloor)
            .map((r) => r.item);
          const orderedRel = [...rankStandaloneDiscogsReleases(highRel), ...rankStandaloneDiscogsReleases(restRel)];
          const targets = [];
          for (const r of orderedRel) {
            if (results.length + targets.length >= maxResults) break;
            if (!r.id || seenIds.has(r.id)) continue;
            seenIds.add(r.id);
            const isFirst = results.length === 0 && targets.length === 0;
            targets.push({ id: r.id, isFirst, note: isFirst ? "首版 (最早独立版)" : "独立版本" });
          }
          if (!targets.length) return;
          const fetched = await Promise.all(
            targets.map((t) => fetchDiscogsReleaseDetail(t.id, headers, t.isFirst, t.note).catch(() => null))
          );
          for (const det of fetched) {
            if (det) results.push(det);
          }
        };

        const fetchMastersBatch = async () => {
          for (const mid of masterIds.slice(0, 2)) {
            if (results.length >= maxResults) break;
            const { ranked } = await fetchDiscogsMasterOrderedVersions(mid, headers, false);
            if (!ranked.length) continue;
            const targets = [];
            for (let i = 0; i < ranked.length; i++) {
              if (results.length + targets.length >= maxResults) break;
              const entry = ranked[i];
              const rid = entry.id;
              if (!rid || seenIds.has(rid)) continue;
              seenIds.add(rid);
              const isFirst = results.length === 0 && targets.length === 0;
              const note = isFirst
                ? entry.isMain
                  ? "首版 (Master主版)"
                  : "首版 (Master解析)"
                : "其他版本";
              targets.push({ id: rid, isFirst, note });
            }
            if (!targets.length) continue;
            const fetched = await Promise.all(
              targets.map((t) => fetchDiscogsReleaseDetail(t.id, headers, t.isFirst, t.note).catch(() => null))
            );
            for (const det of fetched) {
              if (det) results.push(det);
            }
            if (results.length >= maxResults) break;
          }
        };

        if (preferStandaloneFirst) {
          await fetchStandaloneBatch();
          if (results.length < maxResults) await fetchMastersBatch();
        } else {
          await fetchMastersBatch();
          if (results.length < maxResults) await fetchStandaloneBatch();
        }
        return [results, null, null];
      }

      // === Multi-Version Deep Scan Mode (when local audio folder is pre-imported) ===
      const maxProbes = probeStats.maxProbes;
      const trackMode = localContext.trackNumberMode || "per_disc";
      const probed = [];
      let canonicalFirstObj = null;

      const probeQueue = [];
      const queueIds = new Set();
      const masterCap = masterIds.length > 1 || releases.length ? Math.max(4, Math.min(8, maxProbes - 2)) : maxProbes;
      const targetMasters = masterIds.slice(0, rateRemaining !== null && rateRemaining <= 10 ? 1 : 2);
      const masterResults = targetMasters.length
        ? await Promise.all(
            targetMasters.map((mid) => fetchDiscogsMasterOrderedVersions(mid, headers, true).catch(() => null))
          )
        : [];
      for (let mi = 0; mi < targetMasters.length; mi++) {
        if (probeQueue.length >= maxProbes) break;
        const mRes = masterResults[mi];
        if (!mRes) continue;
        const mid = targetMasters[mi];
        if (mRes.rateRemaining !== null) {
          rateRemaining = rateRemaining === null ? mRes.rateRemaining : Math.min(rateRemaining, mRes.rateRemaining);
        }
        probeStats.totalVersions += mRes.totalVersions;
        probeStats.indexedVersions += mRes.indexedVersions;
        const slotBudget = mi === 0 ? masterCap : Math.max(2, maxProbes - probeQueue.length);
        const selected = selectDiscogsVersionsForLocalMatch(mRes.masterDetail, mRes.versions, localProfile, slotBudget);
        for (const entry of selected) {
          if (!entry.id || queueIds.has(entry.id) || probeQueue.length >= maxProbes) continue;
          queueIds.add(entry.id);
          probeQueue.push({
            ...entry,
            isCanonicalFirst: mi === 0 && !!entry.isCanonicalFirst,
            sourceGroup: `master:${mid}`,
          });
        }
      }

      // Supplement with accepted direct search releases if probe slots remain (e.g. standalone editions without a Master)
      if (probeQueue.length < maxProbes && releases.length) {
        const remainingRel = releases.filter((r) => r && r.id && !queueIds.has(Number(r.id)));
        let earliestStandaloneId = null;
        if (probeQueue.length === 0 && remainingRel.length) {
          const topRelSc = remainingRel.reduce((mx, r) => Math.max(mx, (releaseScoreMap.get(Number(r.id)) || {}).totalScore || 0), 0);
          const topTierRel = remainingRel.filter((r) => ((releaseScoreMap.get(Number(r.id)) || {}).totalScore || 0) >= topRelSc - 20);
          const earliestSorted = rankStandaloneDiscogsReleases(topTierRel.length ? topTierRel : remainingRel);
          if (earliestSorted.length) {
            const firstRel = earliestSorted[0];
            earliestStandaloneId = Number(firstRel.id);
            queueIds.add(earliestStandaloneId);
            probeQueue.push({
              id: earliestStandaloneId,
              isMain: false,
              isCanonicalFirst: true,
              canonicalIdx: 0,
              sourceGroup: "standalone",
              metaScore:
                scoreDiscogsVersionMeta(
                  {
                    title: firstRel.title,
                    released: firstRel.year,
                    country: firstRel.country,
                    format: Array.isArray(firstRel.format) ? firstRel.format.join(", ") : firstRel.format,
                    label: Array.isArray(firstRel.label) ? firstRel.label[0] : firstRel.label,
                    catno: firstRel.catno,
                  },
                  localProfile
                ) + ((releaseScoreMap.get(earliestStandaloneId) || {}).totalScore || 0),
              isStandalone: true,
            });
            probeStats.totalVersions += 1;
            probeStats.indexedVersions += 1;
          }
        }
        const rankedRel = remainingRel
          .filter((r) => Number(r.id) !== earliestStandaloneId && !queueIds.has(Number(r.id)))
          .map((r, rIdx) => ({
            id: Number(r.id),
            isMain: false,
            isCanonicalFirst: false,
            canonicalIdx: 100 + rIdx,
            sourceGroup: "standalone",
            metaScore:
              scoreDiscogsVersionMeta(
                {
                  title: r.title,
                  released: r.year,
                  country: r.country,
                  format: Array.isArray(r.format) ? r.format.join(", ") : r.format,
                  label: Array.isArray(r.label) ? r.label[0] : r.label,
                  catno: r.catno,
                },
                localProfile
              ) + ((releaseScoreMap.get(Number(r.id)) || {}).totalScore || 0),
            isStandalone: true,
          }))
          .sort((a, b) => b.metaScore - a.metaScore);
        for (const r of rankedRel) {
          if (probeQueue.length >= maxProbes) break;
          queueIds.add(r.id);
          probeQueue.push(r);
          probeStats.totalVersions += 1;
          probeStats.indexedVersions += 1;
        }
      }

      const bailedMasterGroups = new Set();
      const masterBestRate = new Map();
      const masterProbeCounts = new Map();
      const BATCH_SIZE = 4;
      const tProbeStart = Date.now();
      const PROBE_SOFT_BUDGET_MS = 8500;
      let cursor = 0;
      let batchIndex = 0;

      while (cursor < probeQueue.length) {
        if (probeStats.probedCount >= maxResults && typeof localContext.isStillActive === "function" && !localContext.isStillActive()) {
          break;
        }
        if (batchIndex > 0 && probeStats.probedCount >= 3 && Date.now() - tProbeStart >= PROBE_SOFT_BUDGET_MS) {
          break;
        }
        if (batchIndex > 0 && rateRemaining !== null && rateRemaining <= 4) {
          probeStats.stoppedByRateLimit = true;
          break;
        }
        if (batchIndex > 0 && rateRemaining !== null && rateRemaining < 15) {
          await sleep(300);
        }

        const safeBatchCap =
          rateRemaining !== null ? Math.max(1, Math.min(BATCH_SIZE, rateRemaining - 4)) : BATCH_SIZE;
        const batch = [];
        while (cursor < probeQueue.length && batch.length < safeBatchCap) {
          const entry = probeQueue[cursor++];
          if (!entry || !entry.id || seenIds.has(entry.id)) continue;
          if (entry.sourceGroup && bailedMasterGroups.has(entry.sourceGroup)) continue;
          seenIds.add(entry.id);
          const isFirst = !!entry.isCanonicalFirst && !canonicalFirstObj && !batch.some((b) => b.isFirst);
          const note = isFirst
            ? entry.isMain
              ? "首版 (Master主版)"
              : entry.isStandalone
              ? "首版 (最早独立版)"
              : "首版 (Master解析)"
            : entry.isStandalone
            ? "独立版本"
            : "其他版本";
          batch.push({ entry, idx: cursor - 1, isFirst, note });
        }
        if (!batch.length) break;
        batchIndex += 1;

        const fetchedList = await Promise.all(
          batch.map((b) =>
            fetchDiscogsReleaseDetail(b.entry.id, headers, b.isFirst, b.note, true).catch(() => null)
          )
        );

        let hitRateLimit = false;
        let hitEarlyStop = false;
        for (let bi = 0; bi < batch.length; bi++) {
          const { entry, idx, isFirst } = batch[bi];
          const fetched = fetchedList[bi];
          if (fetched && fetched.rateRemaining !== null) {
            rateRemaining = rateRemaining === null ? fetched.rateRemaining : Math.min(rateRemaining, fetched.rateRemaining);
          }
          if (fetched && fetched.status === 429) {
            probeStats.stoppedByRateLimit = true;
            hitRateLimit = true;
            continue;
          }
          if (!fetched || !fetched.detail) continue;

          const det = fetched.detail;
          probeStats.probedCount += 1;
          det._discogs_canonical_rank = isFirst ? 0 : (entry.canonicalIdx != null ? entry.canonicalIdx : 100 + idx);
          det._discogs_source_group = entry.sourceGroup || "";
          det._local_eval = evaluateCandidateAgainstLocal(det, localContext.files, trackMode);
          if (isFirst) canonicalFirstObj = det;
          probed.push(det);

          if (entry.sourceGroup && entry.sourceGroup.startsWith("master:")) {
            const curRate = det._local_eval && det._local_eval.valid ? det._local_eval.contentMatchRate : 0;
            masterBestRate.set(entry.sourceGroup, Math.max(masterBestRate.get(entry.sourceGroup) || 0, curRate));
            const cnt = (masterProbeCounts.get(entry.sourceGroup) || 0) + 1;
            masterProbeCounts.set(entry.sourceGroup, cnt);
            const hasOtherGroupsAhead = probeQueue
              .slice(cursor)
              .some((q) => q && q.sourceGroup && q.sourceGroup !== entry.sourceGroup && !bailedMasterGroups.has(q.sourceGroup));
            if (hasOtherGroupsAhead && cnt >= 1 && (masterBestRate.get(entry.sourceGroup) || 0) < 30) {
              bailedMasterGroups.add(entry.sourceGroup);
            }
          }

          const ev = det._local_eval;
          const effMatchRate = ev && ev.valid ? Math.max(ev.matchRate || 0, ev.contentMatchRate || 0) : 0;
          if (
            ev &&
            ev.valid &&
            ev.exactTrackCount &&
            effMatchRate >= 97 &&
            ev.missingCount === 0 &&
            ev.unmatchedCount === 0 &&
            (ev.avgDurationDiffSec === null || ev.avgDurationDiffSec <= 5)
          ) {
            probeStats.earlyStopped = true;
            hitEarlyStop = true;
          }
        }

        if (typeof localContext.onProgress === "function") {
          const bestSoFar = probed.reduce((m, x) => Math.max(m, (x._local_eval && x._local_eval.matchRate) || 0), 0);
          localContext.onProgress(
            `Discogs 多版本并发比对中（已比对 ${probeStats.probedCount}/${probeQueue.length} 版，共索引 ${probeStats.indexedVersions} 版，当前最高匹配 ${bestSoFar}%）...`
          );
        }

        if (hitRateLimit || hitEarlyStop) break;
      }

      const byMatch = probed.slice().sort((a, b) => {
        const ea = (a._local_eval && a._local_eval.compositeScore) || -1;
        const eb = (b._local_eval && b._local_eval.compositeScore) || -1;
        if (Math.abs(eb - ea) > 0.35) return eb - ea;
        const da = (a._local_eval && a._local_eval.avgDurationDiffSec) ?? 999;
        const db = (b._local_eval && b._local_eval.avgDurationDiffSec) ?? 999;
        if (da !== db) return da - db;
        return (a._discogs_canonical_rank ?? 999) - (b._discogs_canonical_rank ?? 999);
      });

      const bestMatchRate =
        byMatch.length && byMatch[0]._local_eval && byMatch[0]._local_eval.valid ? byMatch[0]._local_eval.contentMatchRate : 0;
      const canonFirstRate =
        canonicalFirstObj && canonicalFirstObj._local_eval && canonicalFirstObj._local_eval.valid
          ? canonicalFirstObj._local_eval.contentMatchRate
          : 0;

      // If canonicalFirstObj clearly belongs to a WRONG album (<35% match) while another probed Discogs release matches >=65%,
      // promote the matching album versions directly instead of locking 3 wrong editions at the top!
      if (bestMatchRate >= 65 && canonicalFirstObj && canonFirstRate < 35) {
        const goodVersions = byMatch.filter((p) => p._local_eval && p._local_eval.contentMatchRate >= 45);
        const promoted = goodVersions.slice(0, maxResults);
        if (promoted.length) {
          promoted[0].is_first_release = true;
          return [promoted, null, probeStats];
        }
      }

      // Always keep canonical First Edition in slot #0, then up to maxResults (3) canonical Discogs versions.
      // If the overall best-matched Discogs version is a 4th+ version outside those top 3,
      // flag it with `_discogs_extra_best = true` so aggregateMetadata appends it at the bottom of the table!
      const byCanonical = probed
        .slice()
        .sort((a, b) => (a._discogs_canonical_rank ?? 999) - (b._discogs_canonical_rank ?? 999));
      const finalDiscogs = [];
      const keptIds = new Set();
      if (canonicalFirstObj) {
        finalDiscogs.push(canonicalFirstObj);
        keptIds.add(canonicalFirstObj.platform_id);
      }
      for (const p of byCanonical) {
        if (finalDiscogs.length >= maxResults) break;
        if (keptIds.has(p.platform_id)) continue;
        finalDiscogs.push(p);
        keptIds.add(p.platform_id);
      }

      if (byMatch.length && !keptIds.has(byMatch[0].platform_id)) {
        const extraBest = byMatch[0];
        extraBest._discogs_extra_best = true;
        extraBest.edition_note = ["深度比对追加", extraBest.edition_note].filter(Boolean).join(" · ");
        finalDiscogs.push(extraBest);
      }

      return [finalDiscogs, null, probeStats];
    } catch (e) {
      return [results, `Discogs 查询异常: ${e.message}`, probeStats];
    }
  }

  async function fetchDiscogsByUrl(url, token) {
    const hasToken = !!(token && token.trim());
    if (!hasToken) {
      return [null, "Discogs 官方已于 2026-12-01 停止匿名 API 访问，请先在⚙️设置页填写免费的 Personal Access Token 后再解析 Discogs 链接"];
    }
    const headers = {
      "User-Agent": "NCMAlbumUploadHelper/2.0.23",
      Authorization: `Discogs token=${token.trim()}`,
    };

    const mRel = url.match(/discogs\.com\/(?:[a-z]{2}\/)?release\/(\d+)/i);
    const mMas = url.match(/discogs\.com\/(?:[a-z]{2}\/)?master\/(\d+)/i);
    if (!mRel && !mMas) {
      return [null, "无法识别 Discogs 链接，请粘贴包含 /release/数字 或 /master/数字 的地址"];
    }
    try {
      if (mRel) {
        if (isDiscogsReleaseBlocked(mRel[1])) {
          return [null, "该 Discogs 条目数据异常，暂不支持解析"];
        }
        const det = await fetchDiscogsReleaseDetail(mRel[1], headers, true, "直链解析", false, { allowOversized: true });
        return det ? [det, null] : [null, `无法获取 Discogs Release ${mRel[1]}`];
      }
      const { ranked, status } = await fetchDiscogsMasterOrderedVersions(mMas[1], headers);
      if (!ranked.length) {
        return [null, status && status !== 200 ? `无法获取 Discogs Master ${mMas[1]} (HTTP ${status})` : "该 Discogs Master 下未找到版本"];
      }
      const top = ranked[0];
      const det = await fetchDiscogsReleaseDetail(
        top.id,
        headers,
        true,
        top.isMain ? "首版 (Master主版直链)" : "首版 (Master直链解析)",
        false,
        { allowOversized: true }
      );
      return det ? [det, null] : [null, "无法获取 Discogs 首版详情"];
    } catch (e) {
      return [null, `解析 Discogs 链接异常: ${e.message}`];
    }
  }

  // --- 4.2 Bandcamp (uses bandcamp.com mobile JSON API to support custom domains without @connect issues!) ---
  const BC_SEARCH_VARIANTS = [
    { host: "bandcamp.com", contentType: "application/json" },
    { host: "daily.bandcamp.com", contentType: "application/json" },
    { host: "bandcamp.bandcamp.com", contentType: "application/json" },
    { host: "daily.bandcamp.com", contentType: "text/plain;charset=UTF-8" },
  ];
  let bcWorkingVariantIdx = null;

  function cleanBandcampUrl(raw) {
    let url = String(raw || "").split("?")[0].trim();
    const last = Math.max(url.lastIndexOf("https://"), url.lastIndexOf("http://"));
    if (last > 0) url = url.slice(last);
    return url;
  }

  function parseBandcampDate(raw) {
    if (typeof raw === "number" && Number.isFinite(raw) && raw > 100000000) {
      return new Date(raw * 1000).toISOString().slice(0, 10);
    }
    const s = String(raw || "").trim();
    if (!s) return "";
    if (/^\d{9,11}$/.test(s)) {
      return new Date(parseInt(s, 10) * 1000).toISOString().slice(0, 10);
    }
    const iso = s.match(/^(\d{4}-\d{2}-\d{2})/);
    if (iso) return iso[1];
    const ts = Date.parse(s);
    if (Number.isFinite(ts)) {
      return new Date(ts).toISOString().slice(0, 10);
    }
    const y = s.match(/(\d{4})/);
    return y ? y[1] : "";
  }

  function parseIsoDuration(dur) {
    const m = String(dur || "").match(/(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
    if (!m) return null;
    const total = (parseInt(m[1] || "0", 10) * 3600) + (parseInt(m[2] || "0", 10) * 60) + parseInt(m[3] || "0", 10);
    return total > 0 ? total : null;
  }

  function inferBandcampType(title, itemType, trackCount, isVA) {
    const low = String(title || "").toLowerCase();
    if (itemType === "track" || itemType === "t" || trackCount === 1) return ["Single", "Single"];
    if (low.includes("demo")) return ["DEMO", "DEMO"];
    if (low.includes("compilation") || isVA) return [isVA ? "合集" : "精选集", "Compilation"];
    if (/\bep\b/.test(low) || (trackCount >= 2 && trackCount <= 5)) return ["EP", "EP"];
    return ["专辑", "Album"];
  }

  function buildBandcampEditionNote(artistName, label, relDate) {
    const cleanArtist = String(artistName || "").trim();
    const cleanLabel = String(label || "").trim();
    const cleanDate = String(relDate || "").trim();
    const publisher =
      cleanLabel && (!cleanArtist || normSearchText(cleanLabel) !== normSearchText(cleanArtist))
        ? cleanLabel
        : "";
    return ["数字版", publisher, cleanDate].filter(Boolean).join(" · ");
  }

  async function fetchBandcampMobileDetail(bandId, tralbumType, tralbumId, fallbackUrl) {
    const tType = tralbumType === "t" ? "t" : "a";
    const apiUrl = `https://bandcamp.com/api/mobile/24/tralbum_details?band_id=${encodeURIComponent(bandId)}&tralbum_type=${tType}&tralbum_id=${encodeURIComponent(tralbumId)}`;
    const resp = await gmRequest(apiUrl, {
      headers: { Accept: "application/json, text/plain, */*" },
      timeout: 8500,
    });
    if (resp.status !== 200) return [null, `HTTP ${resp.status}`];
    const data = safeJsonParse(resp.text);
    if (!data || data.error || !data.title) return [null, "Bandcamp API 返回空数据"];

    const title = String(data.title || "").trim();
    const artistName = String(data.tralbum_artist || (data.band && data.band.name) || "").trim();
    let artists = artistName ? [artistName] : [];
    const isVA = artists.some((a) => /^(various|various artists)$/i.test(a));
    if (isVA) artists = ["Various Artists"];

    const explicitLabel = String(data.label || "").trim();
    const bandName = String((data.band && data.band.name) || "").trim();
    const label = explicitLabel || bandName;
    const bcAccountKind = explicitLabel
      ? "explicit_label"
      : bandName && artistName && bandcampCreditMatchesArtist(bandName, artistName)
      ? "artist_personal"
      : "unknown";
    const relDate = parseBandcampDate(data.release_date || data.publish_date || "");
    const description = [String(data.about || "").trim(), String(data.credits || "").trim()]
      .filter(Boolean)
      .join("\n\n");
    const coverUrl = data.art_id ? `https://f4.bcbits.com/img/a${data.art_id}_10.jpg` : null;
    const canonicalUrl = cleanBandcampUrl(data.bandcamp_url || fallbackUrl || "");

    const normAlbArt = normSearchText(artistName);
    const rawTracks = (data.tracks || []).filter((t) => t && t.title);
    const dashed = rawTracks.filter((t) => / - /.test(String(t.title || ""))).length;
    const splitTitles = isVA || (rawTracks.length >= 2 && dashed >= rawTracks.length * 0.5);
    const tracks = rawTracks.map((t, idx) => {
      let tName = String(t.title || "").trim();
      let tArt = String(t.artist || "").trim();
      if (!tArt && splitTitles && tName.includes(" - ")) {
        const pos = tName.indexOf(" - ");
        tArt = tName.slice(0, pos).trim();
        tName = tName.slice(pos + 3).trim();
      } else if (tArt && tName.toLowerCase().startsWith(`${tArt.toLowerCase()} - `)) {
        tName = tName.slice(tArt.length + 3).trim();
      }
      if (!tArt && t.band_name && (isVA || normSearchText(t.band_name) !== normAlbArt)) {
        tArt = String(t.band_name).trim();
      }
      return {
        disc: 1,
        track_number: parseInt(t.track_num || idx + 1, 10),
        title: tName,
        duration_sec: t.duration ? Math.round(Number(t.duration)) : null,
        artists: tArt ? [{ name: tArt, ncm_id: null, ncm_name: null, unlinked: true }] : [],
      };
    });

    const [relType, rawType] = inferBandcampType(title, data.type || tType, tracks.length, isVA);
    return [
      {
        platform: "Bandcamp",
        platform_id: `${bandId}:${tralbumId}`,
        url: canonicalUrl,
        title,
        artists,
        release_date: relDate,
        label,
        normalized_label: normalizeLabel(label),
        release_type: relType,
        raw_type: rawType,
        is_various_artists: isVA,
        is_first_release: false,
        edition_note: buildBandcampEditionNote(artistName, bandName || label, relDate),
        description,
        tracks,
        cover_url: coverUrl,
        _bc_band_id: String(bandId || ""),
        _bc_band_name: bandName,
        _bc_has_explicit_label: !!explicitLabel,
        _bc_account_kind: bcAccountKind,
        _bc_account_reason: bcAccountKind === "artist_personal" ? "账号名与艺人名一致（个人主页，非厂牌）" : "",
      },
      null,
    ];
  }

  const bcBandDetailsCache = new Map();
  async function fetchBandcampBandDetails(bandId) {
    const key = String(bandId || "").trim();
    if (!key) return null;
    if (bcBandDetailsCache.has(key)) return bcBandDetailsCache.get(key);
    try {
      const resp = await gmRequest(
        `https://bandcamp.com/api/mobile/24/band_details?band_id=${encodeURIComponent(key)}`,
        { headers: { Accept: "application/json, text/plain, */*" }, timeout: 2500 }
      );
      if (resp.status !== 200) return null;
      const data = safeJsonParse(resp.text);
      if (data && !data.error) {
        bcBandDetailsCache.set(key, data);
        return data;
      }
    } catch (_) {}
    return null;
  }

  async function probeBandcampAccountTypes(candidates) {
    const list = candidates || [];
    annotateCandidatesLabelTrust(list);
    const toProbe = list.filter(
      (c) =>
        c &&
        c.platform === "Bandcamp" &&
        c._bc_band_id &&
        !c._bc_has_explicit_label &&
        c._bc_account_kind === "unknown" &&
        c._label_trust !== "verified"
    );
    if (!toProbe.length) return;
    await Promise.all(
      toProbe.map(async (c) => {
        const bData = await fetchBandcampBandDetails(c._bc_band_id);
        if (!bData) return;
        const cls = classifyBandcampAccount(
          bData.discography || [],
          (c.artists || [])[0] || "",
          c._bc_band_name || c.label || ""
        );
        c._bc_account_kind = cls.kind;
        c._bc_account_reason = cls.reason || "";
      })
    );
    annotateCandidatesLabelTrust(list);
  }

  async function parseBandcampAlbumPage(url) {
    const resp = await gmRequest(url);
    if (resp.status !== 200) return [null, `HTTP ${resp.status}`];
    const html = resp.text || "";

    let tralbum = null;
    const mTr = html.match(/data-tralbum="([^"]*)"/);
    if (mTr) tralbum = safeJsonParse(decodeHtmlEntities(mTr[1]));

    let ld = null;
    const mLd = html.match(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/i);
    if (mLd) ld = safeJsonParse(mLd[1]);

    if (!tralbum && !ld) {
      const pt = extractPageTitle(html);
      return [null, `未解析到 Bandcamp 专辑数据${pt ? ` (${pt})` : ""}`];
    }

    const current = (tralbum && tralbum.current) || {};
    const title = String(current.title || (ld && ld.name) || "").trim();
    if (!title) return [null, "页面缺少专辑标题"];

    const artistName = String((tralbum && tralbum.artist) || (ld && ld.byArtist && ld.byArtist.name) || "").trim();
    let artists = artistName ? [artistName] : [];
    const isVA = artists.some((a) => /^(various|various artists)$/i.test(a));
    if (isVA) artists = ["Various Artists"];

    const mBand = html.match(/data-band="([^"]*)"/);
    const bandData = mBand ? safeJsonParse(decodeHtmlEntities(mBand[1])) : null;
    const bandId = (bandData && bandData.id) || (current && current.band_id) || "";
    const explicitLabel = String((tralbum && tralbum.label) || "").trim();
    const bandName = String((bandData && bandData.name) || (ld && ld.publisher && ld.publisher.name) || "").trim();
    const label = explicitLabel || bandName;
    const bcAccountKind = explicitLabel
      ? "explicit_label"
      : bandName && artistName && bandcampCreditMatchesArtist(bandName, artistName)
      ? "artist_personal"
      : "unknown";
    const relDate = parseBandcampDate(
      (tralbum && tralbum.album_release_date) || current.release_date || (ld && ld.datePublished) || ""
    );

    const extractDiv = (cls) => {
      const m = html.match(new RegExp(`<div[^>]*class="[^"]*\\b${cls}\\b[^"]*"[^>]*>([\\s\\S]*?)<\\/div>`, "i"));
      if (!m) return "";
      return decodeHtmlEntities(m[1].replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, ""))
        .split("\n").map((l) => l.trim()).join("\n").replace(/\n{3,}/g, "\n\n").trim();
    };
    const about = extractDiv("tralbum-about");
    const credits = extractDiv("tralbum-credits");
    const description = [about, credits].filter(Boolean).join("\n\n") || String((ld && ld.description) || "").trim();

    let coverUrl = null;
    const artId = (tralbum && tralbum.art_id) || current.art_id;
    if (artId) {
      coverUrl = `https://f4.bcbits.com/img/a${artId}_10.jpg`;
    } else if (ld && ld.image) {
      const rawImg = Array.isArray(ld.image) ? ld.image[0] : ld.image;
      if (typeof rawImg === "string") coverUrl = rawImg.replace(/_\d+(\.\w+)$/, "_10$1");
    }

    const tracks = [];
    const rawTracks = ((tralbum && tralbum.trackinfo) || []).filter((t) => t && t.title);
    if (rawTracks.length) {
      const dashed = rawTracks.filter((t) => !t.artist && / - /.test(t.title)).length;
      const splitTitles = isVA || (rawTracks.length >= 2 && dashed >= rawTracks.length * 0.5);
      rawTracks.forEach((t, idx) => {
        let tName = String(t.title || "").trim();
        let tArt = String(t.artist || "").trim();
        if (tArt && tName.toLowerCase().startsWith(`${tArt.toLowerCase()} - `)) {
          tName = tName.slice(tArt.length + 3).trim();
        } else if (!tArt && splitTitles && tName.includes(" - ")) {
          const pos = tName.indexOf(" - ");
          tArt = tName.slice(0, pos).trim();
          tName = tName.slice(pos + 3).trim();
        }
        tracks.push({
          disc: 1,
          track_number: parseInt(t.track_num || idx + 1, 10),
          title: tName,
          duration_sec: t.duration ? Math.round(Number(t.duration)) : null,
          artists: tArt ? [{ name: tArt, ncm_id: null, ncm_name: null, unlinked: true }] : [],
        });
      });
    } else if (ld && ld.track && Array.isArray(ld.track.itemListElement)) {
      ld.track.itemListElement.forEach((item, idx) => {
        const obj = item.item || {};
        let tName = String(obj.name || "").trim();
        let tArtists = [];
        if (isVA && tName.includes(" - ")) {
          const pos = tName.indexOf(" - ");
          tArtists = [{ name: tName.slice(0, pos).trim(), ncm_id: null, ncm_name: null, unlinked: true }];
          tName = tName.slice(pos + 3).trim();
        }
        tracks.push({
          disc: 1,
          track_number: parseInt(item.position || idx + 1, 10),
          title: tName,
          duration_sec: parseIsoDuration(obj.duration),
          artists: tArtists,
        });
      });
    }

    const [relType, rawType] = inferBandcampType(title, tralbum && tralbum.item_type, tracks.length, isVA);
    return [
      {
        platform: "Bandcamp",
        platform_id: url,
        url,
        title,
        artists,
        release_date: relDate,
        label,
        normalized_label: normalizeLabel(label),
        release_type: relType,
        raw_type: rawType,
        is_various_artists: isVA,
        is_first_release: false,
        edition_note: buildBandcampEditionNote(artistName, bandName || label, relDate),
        description,
        tracks,
        cover_url: coverUrl,
        _bc_band_id: String(bandId || ""),
        _bc_band_name: bandName,
        _bc_has_explicit_label: !!explicitLabel,
        _bc_account_kind: bcAccountKind,
        _bc_account_reason: bcAccountKind === "artist_personal" ? "账号名与艺人名一致（个人主页，非厂牌）" : "",
      },
      null,
    ];
  }

  async function searchBandcamp(album, artist, maxResults = 2, localProfile = null) {
    const queryPlan = [];
    const seenQ = new Set();
    const addQ = (s, strictArtist) => {
      const clean = String(s || "").trim();
      const key = clean.toLowerCase();
      if (clean && !seenQ.has(key)) {
        seenQ.add(key);
        queryPlan.push({ q: clean, strictArtist });
      }
    };
    const hasArtist = !!(artist && artist.trim());
    addQ(`${artist} ${album}`, hasArtist);
    const shortAlb = String(album || "").split(/\s+[-–—]\s+|\s*\(/)[0].trim();
    if (shortAlb && shortAlb.length >= 3 && shortAlb !== album.trim()) {
      addQ(hasArtist ? `${artist} ${shortAlb}` : shortAlb, hasArtist);
    } else if (hasArtist && album && !isShortOrAmbiguousAlbumQuery(album)) {
      // At most 1 fallback query omitting artist (strict artist filter still applies) so misses finish quickly
      addQ(album, true);
    }

    const results = [];
    const diags = [];
    const indices = BC_SEARCH_VARIANTS.map((_, i) => i);
    if (bcWorkingVariantIdx !== null) {
      const p = indices.indexOf(bcWorkingVariantIdx);
      if (p > 0) {
        indices.splice(p, 1);
        indices.unshift(bcWorkingVariantIdx);
      }
    }

    try {
      const matchedAlbums = [];
      const matchedTracks = [];
      const seenKey = new Set();

      for (const { q, strictArtist } of queryPlan) {
        const body = JSON.stringify({
          search_text: q,
          search_filter: "a",
          full_page: false,
          fan_id: null,
        });
        let gotResponse = false;
        for (const idx of indices) {
          const { host, contentType } = BC_SEARCH_VARIANTS[idx];
          try {
            const resp = await gmRequest(
              `https://${host}/api/bcsearch_public_api/1/autocomplete_elastic`,
              {
                method: "POST",
                headers: {
                  "Content-Type": contentType,
                  Accept: "application/json, text/plain, */*",
                },
                data: body,
                timeout: 8000,
              }
            );
            const data = safeJsonParse(resp.text);
            if (data && data.__api_special__ !== "exception") {
              bcWorkingVariantIdx = idx;
              gotResponse = true;
              const items = ((data.auto || {}).results) || data.results || [];
              for (const item of items) {
                if (item.type !== "a" && item.type !== "t") continue;
                let rawU = item.item_url_path || item.url || "";
                if (rawU.startsWith("/") && item.item_url_root) {
                  rawU = item.item_url_root.replace(/\/$/, "") + rawU;
                }
                const href = cleanBandcampUrl(rawU);
                const itemName = String(item.name || "").trim();
                const itemBand = String(item.band_name || "").trim();
                const sc = scoreSearchCandidate(
                  album,
                  strictArtist ? artist : "",
                  { title: itemName, artist: itemBand, rawTitle: itemName },
                  localProfile
                );
                if (!sc.accepted) continue;

                const uniq = item.band_id && item.id ? `${item.type}:${item.band_id}:${item.id}` : href;
                if (!uniq || seenKey.has(uniq)) continue;
                seenKey.add(uniq);
                const entry = {
                  type: item.type,
                  id: item.id,
                  band_id: item.band_id,
                  name: itemName,
                  band_name: itemBand,
                  href,
                  score: sc,
                };
                if (item.type === "a") matchedAlbums.push(entry);
                else matchedTracks.push(entry);
              }
              break;
            } else {
              const pt = extractPageTitle(resp.text);
              diags.push(`${host}: HTTP ${resp.status}${pt ? ` (${pt})` : ""}`);
            }
          } catch (e) {
            diags.push(`${host}: ${e.message}`);
          }
        }
        // Stop running fallback queries as soon as we already have at least one strong exact-artist + exact-album hit!
        const hasStrongHit = matchedAlbums.some((x) => x.score.artistScore >= 65 && x.score.albumScore >= 85);
        if (hasStrongHit) break;
        if (!gotResponse && diags.length >= 4) break;
      }

      const rawTargets = matchedAlbums.length ? matchedAlbums : matchedTracks;
      const targets = pruneWeakArtistCandidates(rawTargets)
        .slice()
        .sort((a, b) => (b.score.totalScore - a.score.totalScore));

      const detailResults = await Promise.all(
        targets.slice(0, maxResults).map(async (item) => {
          let parsed = null;
          let err = null;
          if (item.band_id && item.id) {
            try {
              [parsed, err] = await fetchBandcampMobileDetail(item.band_id, item.type, item.id, item.href);
            } catch (e) {
              err = e.message;
            }
          }
          // Only fall back to HTML scraping when the URL is directly on *.bandcamp.com (never hit custom domains!)
          if (!parsed && item.href && /^https?:\/\/(?:[^/]+\.)?bandcamp\.com\//i.test(item.href)) {
            try {
              [parsed, err] = await parseBandcampAlbumPage(item.href);
            } catch (e) {
              err = e.message;
            }
          }
          return { parsed, err };
        })
      );
      for (const { parsed, err } of detailResults) {
        if (parsed) {
          // Final sanity check against fetched artist/title
          const finalSc = scoreSearchCandidate(
            album,
            hasArtist ? artist : "",
            { title: parsed.title, artists: parsed.artists, rawTitle: parsed.title },
            localProfile
          );
          if (!finalSc.accepted) continue;
          results.push(parsed);
        } else if (err) {
          diags.push(err);
        }
      }

      if (!results.length && diags.length && !targets.length) {
        return [
          [],
          `Bandcamp 提示：${diags.slice(0, 2).join("; ")}（可点右上角「去 Bandcamp 核对」或粘贴专辑直链）`,
        ];
      }
      return [results, null];
    } catch (e) {
      return [results, `Bandcamp 查询异常: ${e.message}`];
    }
  }

  async function fetchBandcampByUrl(url) {
    const clean = cleanBandcampUrl(url);
    if (!/^https?:\/\/(?:[^/]+\.)?bandcamp\.com\//i.test(clean)) {
      return [null, "请输入 *.bandcamp.com 专辑链接（独立自定义域名请改用上方关键词搜索）"];
    }
    try {
      return await parseBandcampAlbumPage(clean);
    } catch (e) {
      return [null, `解析 Bandcamp 链接异常: ${e.message}`];
    }
  }

  // --- 4.3 Apple Music / iTunes Public API (Zero Auth, Fast & Rock-Solid) ---
  function upgradeAppleCoverUrl(url) {
    const s = String(url || "").trim();
    if (!s) return null;
    return s.replace(/\/\d+x\d+bb\.(jpg|jpeg|png|webp)$/i, "/1500x1500bb.jpg");
  }

  function parseAppleMusicAlbum(col, trackItems, countryCode) {
    const rawTitle = String(col.collectionName || "").trim();
    const artistName = String(col.artistName || "").trim();
    let artists = artistName ? [artistName] : [];
    const isVA = artists.some((a) => /^(various|various artists)$/i.test(a));
    if (isVA) artists = ["Various Artists"];

    let cleanTitle = rawTitle;
    let relType = "专辑";
    let rawType = "Album";
    if (/\s*-\s*Single$/i.test(rawTitle)) {
      cleanTitle = rawTitle.replace(/\s*-\s*Single$/i, "").trim();
      relType = "Single";
      rawType = "Single";
    } else if (/\s*-\s*EP$/i.test(rawTitle)) {
      cleanTitle = rawTitle.replace(/\s*-\s*EP$/i, "").trim();
      relType = "EP";
      rawType = "EP";
    } else if (isVA || String(col.collectionType || "").toLowerCase().includes("compilation")) {
      relType = isVA ? "合集" : "精选集";
      rawType = "Compilation";
    } else if (trackItems.length === 1) {
      relType = "Single";
      rawType = "Single";
    }

    const relDate = String(col.releaseDate || "").slice(0, 10);
    const label = extractLabelFromCopyright(col.copyright || "");
    const normAlbArt = normSearchText(artistName);

    const sortedTracks = trackItems
      .slice()
      .sort((a, b) => (parseInt(a.discNumber || 1, 10) - parseInt(b.discNumber || 1, 10)) || (parseInt(a.trackNumber || 0, 10) - parseInt(b.trackNumber || 0, 10)));

    const tracks = sortedTracks.map((trk, idx) => {
      const tArt = String(trk.artistName || "").trim();
      const includeArt = tArt && (isVA || normSearchText(tArt) !== normAlbArt);
      return {
        disc: parseInt(trk.discNumber || 1, 10) || 1,
        track_number: parseInt(trk.trackNumber || idx + 1, 10) || idx + 1,
        title: String(trk.trackName || "").trim(),
        duration_sec: trk.trackTimeMillis ? Math.round(Number(trk.trackTimeMillis) / 1000) : null,
        artists: includeArt ? [{ name: tArt, ncm_id: null, ncm_name: null, unlinked: true }] : [],
      };
    });

    const cc = String(countryCode || "US").toUpperCase();
    const rawUrl = String(col.collectionViewUrl || "").split("?")[0].trim();
    const url = rawUrl || `https://music.apple.com/${cc.toLowerCase()}/album/${col.collectionId}`;
    const coverUrl = upgradeAppleCoverUrl(col.artworkUrl100 || col.artworkUrl60 || "");

    return {
      platform: "Apple Music",
      platform_id: String(col.collectionId || ""),
      url,
      title: cleanTitle || rawTitle,
      artists,
      release_date: relDate,
      label,
      normalized_label: normalizeLabel(label),
      release_type: relType,
      raw_type: rawType,
      media_formats: ["Digital"],
      disc_headings: {},
      is_various_artists: isVA,
      is_first_release: false,
      edition_note: [cc, relDate].filter(Boolean).join(" · "),
      description: "",
      tracks,
      cover_url: coverUrl,
    };
  }

  async function fetchAppleMusicAlbumDetail(collectionId, countryCode = "US") {
    const cc = String(countryCode || "US").toUpperCase();
    const resp = await gmRequest(
      `https://itunes.apple.com/lookup?id=${encodeURIComponent(collectionId)}&entity=song&country=${encodeURIComponent(cc)}`,
      { anonymous: true, timeout: 7500 }
    );
    if (resp.status !== 200) return null;
    const data = safeJsonParse(resp.text);
    const items = (data && data.results) || [];
    const col = items.find((x) => x.wrapperType === "collection" || x.collectionType === "Album");
    if (!col) return null;
    const trackItems = items.filter((x) => x.wrapperType === "track");
    return parseAppleMusicAlbum(col, trackItems, cc);
  }

  async function searchAppleMusic(album, artist, maxResults = 2, localProfile = null) {
    const hasArtist = !!(artist && artist.trim());
    const combinedQuery = `${artist || ""} ${album || ""}`;
    const hasCJK = hasCjkChars(combinedQuery);
    const primaryRegions = hasCJK ? ["CN", "JP", "US"] : ["US", "JP", "CN"];
    const fallbackRegions = hasCJK ? ["TW", "HK", "GB", "DE"] : ["GB", "DE", "TW"];
    const fullTerm = hasArtist ? `${artist} ${album}`.trim() : album.trim();
    const asciiFoldedFull = fullTerm.normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
    const results = [];

    const queryStorefront = async (cc, term) => {
      try {
        const resp = await gmRequest(
          `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&entity=album&limit=25&country=${encodeURIComponent(cc)}`,
          { anonymous: true, timeout: 7500 }
        );
        if (resp.status !== 200) return { cc, items: [], status: resp.status };
        const raw = ((safeJsonParse(resp.text) || {}).results) || [];
        const scored = [];
        for (const x of raw) {
          if (!x.collectionId || !x.collectionName) continue;
          const cleanName = String(x.collectionName).replace(/\s*-\s*(?:EP|Single)$/i, "").trim();
          const rawType = /\s*-\s*Single$/i.test(x.collectionName)
            ? "single"
            : /\s*-\s*EP$/i.test(x.collectionName)
            ? "ep"
            : Number(x.trackCount) === 1
            ? "single"
            : "album";
          const sc = scoreSearchCandidate(
            album,
            hasArtist ? artist : "",
            {
              title: cleanName || x.collectionName,
              artist: x.artistName,
              rawTitle: x.collectionName,
              year: x.releaseDate,
              trackCount: x.trackCount,
              recordType: rawType,
            },
            localProfile
          );
          if (sc.accepted) scored.push({ col: x, cc, score: sc });
        }
        return { cc, items: scored, status: 200 };
      } catch (_) {
        return { cc, items: [], status: 0 };
      }
    };

    try {
      const byColId = new Map();
      let lastStatus = 200;

      const runWave = async (regionList, term) => {
        const wave = await Promise.all(regionList.map((cc) => queryStorefront(cc, term)));
        for (const w of wave) {
          if (w.status && w.status !== 200) lastStatus = w.status;
          for (const entry of w.items) {
            // Preserve first-seen (higher-priority storefront) copy when same collectionId exists across regions
            const prev = byColId.get(entry.col.collectionId);
            if (!prev || entry.score.totalScore > prev.score.totalScore) {
              byColId.set(entry.col.collectionId, prev ? { ...prev, score: entry.score } : entry);
            }
          }
        }
      };

      const hasStrongHit = () =>
        Array.from(byColId.values()).some((x) => x.score.artistScore >= 65 && x.score.albumScore >= 75);

      // Wave 1: Primary storefronts concurrently (US + JP + CN) with full query
      await runWave(primaryRegions, fullTerm);
      // Wave 2: If no strong hit, combine fallback storefronts + ASCII-folded query (if diacritics exist) in ONE parallel wave!
      if (!hasStrongHit()) {
        const wave2Jobs = [runWave(fallbackRegions, fullTerm)];
        if (asciiFoldedFull && asciiFoldedFull !== fullTerm) {
          wave2Jobs.push(runWave(primaryRegions.slice(0, 2), asciiFoldedFull));
        } else if (hasArtist && !isShortOrAmbiguousAlbumQuery(album)) {
          wave2Jobs.push(runWave(primaryRegions.slice(0, 2), album.trim()));
        }
        await Promise.all(wave2Jobs);
      }

      if (!byColId.size && lastStatus !== 200) {
        return [[], `Apple Music 搜索失败 (HTTP ${lastStatus})`];
      }

      const ranked = pruneWeakArtistCandidates(Array.from(byColId.values())).sort((a, b) => {
        if (Math.abs(b.score.totalScore - a.score.totalScore) > 0.5) {
          return b.score.totalScore - a.score.totalScore;
        }
        return String(a.col.releaseDate || "9999").localeCompare(String(b.col.releaseDate || "9999"));
      });

      const fetchedAm = await Promise.all(
        ranked.slice(0, maxResults).map(({ col, cc }) => fetchAppleMusicAlbumDetail(col.collectionId, cc).catch(() => null))
      );
      for (const det of fetchedAm) {
        if (det) results.push(det);
      }
      return [results, null];
    } catch (e) {
      return [results, `Apple Music 查询异常: ${e.message}`];
    }
  }

  async function fetchAppleMusicByUrl(url) {
    const m =
      String(url || "").match(/(?:music|itunes)\.apple\.com\/(?:([a-z]{2})\/)?album\/(?:[^/?#]+\/)?(?:id)?(\d+)/i);
    if (!m) {
      return [null, "无法识别 Apple Music 链接（需含 music.apple.com/.../album/.../数字ID）"];
    }
    const cc = (m[1] || "US").toUpperCase();
    const cid = m[2];
    try {
      let det = await fetchAppleMusicAlbumDetail(cid, cc);
      if (!det && cc !== "US") det = await fetchAppleMusicAlbumDetail(cid, "US");
      if (!det) return [null, `未获取到 Apple Music 专辑 ${cid} 详情`];
      det.edition_note = ["直链解析", det.edition_note].filter(Boolean).join(" · ");
      return [det, null];
    } catch (e) {
      return [null, `解析 Apple Music 链接异常: ${e.message}`];
    }
  }

  // --- 4.4 MusicBrainz (Serialized Post-Response Rate-Limiter + Retry-After + Jitter + url-rels) ---
  const MB_HEADERS = {
    "User-Agent": `NCMAlbumUploadHelper/${SCRIPT_VERSION} ( https://github.com/Lucien23s/ncm-album-helper )`,
    Accept: "application/json",
  };
  let mbNextAllowedAt = 0;
  let mbSerialChain = Promise.resolve();

  function mbRunSerialized(fn, minGapMs = 1250) {
    const task = mbSerialChain.then(async () => {
      const wait = Math.max(0, mbNextAllowedAt - Date.now());
      if (wait > 0) await sleep(wait);
      try {
        return await fn();
      } finally {
        mbNextAllowedAt = Math.max(mbNextAllowedAt, Date.now() + minGapMs);
      }
    });
    mbSerialChain = task.catch(() => {});
    return task;
  }

  function parseRetryAfterMs(headersStr) {
    const m = String(headersStr || "").match(/^retry-after:\s*(\d+)/im);
    return m ? Math.min(8000, Math.max(1200, parseInt(m[1], 10) * 1000)) : 0;
  }

  function escapeLucene(str) {
    return String(str || "").replace(/[\\"]/g, " ").replace(/\s+/g, " ").trim();
  }

  async function mbGet(url, retries = 2, opts = {}) {
    const backoffs = [1500, 2600, 4000, 5500];
    const baseTimeoutMs = (opts && opts.timeout) || 7500;
    const deadlineMs = opts && typeof opts.deadlineMs === "number" ? opts.deadlineMs : 0;
    const diag = opts && opts.diag && typeof opts.diag === "object" ? opts.diag : null;
    let resp = null;
    for (let i = 0; i <= retries; i++) {
      if (deadlineMs && i > 0 && Date.now() >= deadlineMs - 1000) {
        if (diag) diag.budgetExceeded = true;
        break;
      }
      if (deadlineMs && Math.max(0, mbNextAllowedAt - Date.now()) + 1200 > Math.max(0, deadlineMs - Date.now())) {
        if (diag) diag.budgetExceeded = true;
        break;
      }
      try {
        resp = await mbRunSerialized(async () => {
          if (deadlineMs && Date.now() >= deadlineMs - 600) {
            if (diag) diag.budgetExceeded = true;
            return null;
          }
          const timeoutMs = deadlineMs
            ? Math.max(3000, Math.min(baseTimeoutMs, deadlineMs - Date.now()))
            : baseTimeoutMs;
          return gmRequest(url, { headers: MB_HEADERS, anonymous: true, timeout: timeoutMs });
        }, 1250);
        if (!resp) break;
        if (diag) diag.status = resp.status;
        if (resp.status !== 503 && resp.status !== 429 && resp.status !== 502 && resp.status !== 504) {
          return resp;
        }
        const raMs = parseRetryAfterMs(resp.headers);
        const jitter = 200 + Math.floor(Math.random() * 350);
        const waitMs = Math.min(6500, Math.max(raMs, backoffs[i] || 3000) + jitter);
        // Always enforce server cooldown even on the last attempt so subsequent requests don't pile into 503
        mbNextAllowedAt = Math.max(mbNextAllowedAt, Date.now() + waitMs);
        if (i < retries) {
          if (deadlineMs && Date.now() + waitMs >= deadlineMs - 1500) {
            if (diag) diag.budgetExceeded = true;
            break;
          }
        }
      } catch (e) {
        const msg = String((e && e.message) || e || "");
        if (diag) {
          if (/timeout|超时/i.test(msg)) diag.timedOut = true;
          else diag.error = msg;
        }
        if (i >= retries) throw e;
        const waitMs = (backoffs[i] || 1800) + 200;
        mbNextAllowedAt = Math.max(mbNextAllowedAt, Date.now() + waitMs);
        if (deadlineMs && Date.now() + waitMs >= deadlineMs - 1500) {
          if (diag) diag.budgetExceeded = true;
          throw e;
        }
      }
    }
    return resp;
  }

  async function probeMbCoverUrl(mbid, timeoutMs = 2500) {
    try {
      const cResp = await gmRequest(`https://coverartarchive.org/release/${mbid}/front`, {
        method: "HEAD",
        headers: MB_HEADERS,
        anonymous: true,
        timeout: timeoutMs,
      });
      if (cResp.status >= 200 && cResp.status < 400) return cResp.finalUrl;
    } catch (_) {}
    return null;
  }

  function mapMbType(primary, secondary, isVA) {
    const sec = new Set((secondary || []).map((s) => String(s).toLowerCase()));
    const p = String(primary || "").toLowerCase();
    const raw = [primary, ...(secondary || [])].filter(Boolean).join(" / ");
    if (sec.has("demo")) return ["DEMO", raw || "DEMO"];
    if (sec.has("compilation")) return [isVA ? "合集" : "精选集", raw || "Compilation"];
    if (p === "ep") return ["EP", raw || "EP"];
    if (p === "single") return ["Single", raw || "Single"];
    return ["专辑", raw || "Album"];
  }

  function extractMbLinkedUrls(relations) {
    const relUrls = (relations || [])
      .map((r) => String((r && r.url && r.url.resource) || "").trim())
      .filter(Boolean);
    const out = {
      spotify: null,
      discogs: null,
      bandcamp: null,
      appleMusic: null,
      deezer: null,
      youtubeMusic: null,
    };
    for (const u of relUrls) {
      if (!out.spotify && /open\.spotify\.com\/(?:intl-[a-z-]+\/)?album\/[A-Za-z0-9]+/i.test(u)) {
        out.spotify = u;
      } else if (/discogs\.com\/(?:[a-z]{2}\/)?(?:release|master)\/\d+/i.test(u)) {
        // Prefer exact /release/ URL over /master/ if both exist
        if (!out.discogs || (/\/release\/\d+/i.test(u) && !/\/release\/\d+/i.test(out.discogs))) {
          out.discogs = u;
        }
      } else if (!out.bandcamp && /^https?:\/\/(?:[^/]+\.)?bandcamp\.com\/album\/[^/?#]+/i.test(u)) {
        out.bandcamp = u;
      } else if (!out.appleMusic && /(?:music|itunes)\.apple\.com\/(?:[a-z]{2}\/)?album\/(?:[^/?#]+\/)?(?:id)?\d+/i.test(u)) {
        out.appleMusic = u;
      } else if (!out.deezer && /deezer\.com\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?album\/\d+/i.test(u)) {
        out.deezer = u;
      } else if (
        !out.youtubeMusic &&
        (/music\.youtube\.com\/browse\/MPREb_[A-Za-z0-9_-]+/i.test(u) || /[?&]list=OLAK5uy_[A-Za-z0-9_-]+/i.test(u))
      ) {
        out.youtubeMusic = u;
      }
    }
    return out;
  }

  async function fetchMbReleaseDetail(mbid, opts = {}) {
    const retries = typeof opts.retries === "number" ? opts.retries : 2;
    const reqOpts = {};
    if (opts && typeof opts.deadlineMs === "number") reqOpts.deadlineMs = opts.deadlineMs;
    if (opts && opts.diag && typeof opts.diag === "object") reqOpts.diag = opts.diag;
    const resp = await mbGet(
      `https://musicbrainz.org/ws/2/release/${mbid}?inc=recordings+artist-credits+labels+release-groups+url-rels&fmt=json`,
      retries,
      reqOpts
    );
    if (!resp || resp.status !== 200) return null;
    const detail = safeJsonParse(resp.text);
    if (!detail) return null;

    let artists = (detail["artist-credit"] || [])
      .map((a) => String(a.name || (a.artist && a.artist.name) || "").trim())
      .filter(Boolean);
    const isVA = artists.some((a) => /^(various|various artists)$/i.test(a));
    if (isVA) artists = ["Various Artists"];

    const rg = detail["release-group"] || {};
    const [relType, rawType] = mapMbType(rg["primary-type"], rg["secondary-types"], isVA);

    const lblInfo = detail["label-info"] || [];
    const label = lblInfo[0] && lblInfo[0].label ? String(lblInfo[0].label.name || "").trim() : "";

    const normAlbArt = normSearchText(artists.join(" "));
    const tracks = [];
    const mediaFormats = [];
    const discHeadings = {};
    (detail.media || []).forEach((medium, dIdx) => {
      if (medium && medium.format) mediaFormats.push(String(medium.format).trim());
      if (medium && medium.title) discHeadings[dIdx + 1] = String(medium.title).trim();
      (medium.tracks || []).forEach((trk, tIdx) => {
        const rec = trk.recording || {};
        const durMs = trk.length || rec.length;
        const tAc = trk["artist-credit"] || rec["artist-credit"] || [];
        const rawTArtists = tAc
          .map((a) => String(a.name || (a.artist && a.artist.name) || "").trim())
          .filter(Boolean);
        const includeTrackArtists = isVA || normSearchText(rawTArtists.join(" ")) !== normAlbArt;
        tracks.push({
          disc: dIdx + 1,
          track_number: parseInt(trk.position || tIdx + 1, 10),
          title: String(trk.title || rec.title || "").trim(),
          duration_sec: durMs ? Math.round(durMs / 1000) : null,
          artists: includeTrackArtists
            ? rawTArtists.map((name) => ({ name, ncm_id: null, ncm_name: null, unlinked: true }))
            : [],
        });
      });
    });

    const linkedUrls = extractMbLinkedUrls(detail.relations || []);
    const linkedSpotifyUrl = linkedUrls.spotify || null;

    let coverUrl = null;
    if (!opts.skipCoverProbe) {
      coverUrl = await probeMbCoverUrl(mbid, opts.coverTimeoutMs || 3000);
    }

    const relDate = String(detail.date || "").trim();
    const note = [detail.country || "", relDate].filter(Boolean).join(" · ");

    return {
      platform: "MusicBrainz",
      platform_id: mbid,
      url: `https://musicbrainz.org/release/${mbid}`,
      title: String(detail.title || "").trim(),
      artists,
      release_date: relDate,
      label,
      normalized_label: normalizeLabel(label),
      release_type: relType,
      raw_type: rawType,
      media_formats: mediaFormats,
      disc_headings: discHeadings,
      is_various_artists: isVA,
      is_first_release: false,
      edition_note: note,
      description: "",
      tracks,
      cover_url: coverUrl,
      _linked_spotify_url: linkedSpotifyUrl,
      _linked_urls: linkedUrls,
    };
  }

  async function searchMusicBrainz(album, artist, maxResults = 2, localProfile = null, opts = {}) {
    const cleanAlb = escapeLucene(album);
    const cleanArt = escapeLucene(artist);
    const hasArtist = !!(artist && artist.trim());
    const exactParts = [`release:"${cleanAlb}"`];
    if (cleanArt) exactParts.push(`artist:"${cleanArt}"`);
    const limit = 20;
    const isRetry = !!(opts && opts.isRetry);
    const searchRetries = isRetry ? 3 : 2;
    const detailRetries = isRetry ? 3 : 2;
    const mbBudgetMs = isRetry ? 26000 : 16000;
    const deadlineMs = Date.now() + mbBudgetMs;
    const results = [];
    try {
      let resp = await mbGet(
        `https://musicbrainz.org/ws/2/release/?query=${encodeURIComponent(exactParts.join(" AND "))}&fmt=json&limit=${limit}`,
        searchRetries,
        { deadlineMs }
      );
      if (!resp || resp.status !== 200) {
        const code = resp ? resp.status : "err";
        return [
          [],
          `MusicBrainz 服务器繁忙 (HTTP ${code})`,
        ];
      }
      let rels = ((safeJsonParse(resp.text) || {}).releases || []).slice();

      const scoreAndFilterMb = (rawList) => {
        const scored = [];
        for (const r of rawList || []) {
          if (!r || !r.id) continue;
          const acStr = (r["artist-credit"] || [])
            .map((a) => String(a.name || (a.artist && a.artist.name) || "").trim())
            .filter(Boolean)
            .join(", ");
          const lblNames = (r["label-info"] || [])
            .map((li) => String((li && li.label && li.label.name) || "").trim())
            .filter(Boolean);
          const catnos = (r["label-info"] || [])
            .map((li) => String((li && li["catalog-number"]) || "").trim())
            .filter(Boolean);
          const rg = r["release-group"] || {};
          const rawType = String(rg["primary-type"] || "").toLowerCase();
          const sc = scoreSearchCandidate(
            album,
            hasArtist ? artist : "",
            {
              title: r.title,
              artist: acStr,
              rawTitle: r.title,
              year: r.date,
              trackCount: Number(r["track-count"] || 0),
              discCount: Array.isArray(r.media) ? r.media.length : 1,
              label: lblNames.join(" "),
              catno: catnos[0] || "",
              recordType: rawType,
              luceneScore: Number(r.score || 0),
            },
            localProfile
          );
          if (sc.accepted) scored.push({ rel: r, score: sc });
        }
        return pruneWeakArtistCandidates(scored);
      };

      let scoredRels = scoreAndFilterMb(rels);
      if (!scoredRels.length && Date.now() < deadlineMs - 2000) {
        const looseParts = [`release:(${cleanAlb})`];
        if (cleanArt) looseParts.push(`artist:(${cleanArt})`);
        const resp2 = await mbGet(
          `https://musicbrainz.org/ws/2/release/?query=${encodeURIComponent(looseParts.join(" AND "))}&fmt=json&limit=${limit}`,
          0,
          { deadlineMs }
        );
        if (resp2 && resp2.status === 200) {
          const rels2 = ((safeJsonParse(resp2.text) || {}).releases || []).slice();
          scoredRels = scoreAndFilterMb(rels2);
        }
      }

      scoredRels.sort((a, b) => {
        if (Math.abs(b.score.totalScore - a.score.totalScore) > 0.5) {
          return b.score.totalScore - a.score.totalScore;
        }
        return String(a.rel.date || "9999-99-99").localeCompare(String(b.rel.date || "9999-99-99"));
      });
      const topRels = scoredRels.slice(0, maxResults).map((x) => x.rel);
      const coverProbes = [];
      const detailDiag = { status: 0, timedOut: false, budgetExceeded: false, error: "" };
      for (const rel of topRels) {
        if (results.length >= 1 && Date.now() >= deadlineMs - 2200) break;
        const perDiag = { status: 0, timedOut: false, budgetExceeded: false, error: "" };
        let det = null;
        try {
          det = await fetchMbReleaseDetail(rel.id, { skipCoverProbe: true, retries: detailRetries, deadlineMs, diag: perDiag });
        } catch (err) {
          const msg = String((err && err.message) || err || "");
          if (/timeout|超时/i.test(msg)) perDiag.timedOut = true;
          else perDiag.error = msg;
        }
        if (det) {
          results.push(det);
          // Overlap Cover Art Archive HEAD probe with the next MB release fetch (zero serial blocking!)
          coverProbes.push(
            probeMbCoverUrl(rel.id, 1800).then((cu) => {
              if (cu) det.cover_url = cu;
            })
          );
        } else {
          if (perDiag.status) detailDiag.status = perDiag.status;
          if (perDiag.timedOut) detailDiag.timedOut = true;
          if (perDiag.budgetExceeded) detailDiag.budgetExceeded = true;
          if (perDiag.error && !detailDiag.error) detailDiag.error = perDiag.error;
          // If MB actively returned 503/429 and remaining budget is tight, avoid piling on more detail calls
          if ((perDiag.status === 503 || perDiag.status === 429) && Date.now() >= deadlineMs - 4500) break;
        }
      }
      if (coverProbes.length) await Promise.all(coverProbes);
      if (topRels.length && !results.length) {
        let reason = "拉取详情失败";
        if (detailDiag.status === 503 || detailDiag.status === 429) {
          reason = `拉取详情受限 (HTTP ${detailDiag.status}，接口限流或共享代理 IP 繁忙，可稍后点重试)`;
        } else if (detailDiag.timedOut) {
          reason = "拉取详情超时（服务器响应较慢，可点重试单独拉取）";
        } else if (detailDiag.budgetExceeded) {
          reason = "单次检索耗时超限（可点重试单独拉取详情）";
        } else if (detailDiag.status) {
          reason = `拉取详情受限 (HTTP ${detailDiag.status})`;
        }
        return [[], `MusicBrainz 已搜到版本但${reason}`];
      }
      return [results, null];
    } catch (e) {
      return [results, `MusicBrainz 查询异常: ${e.message}`];
    }
  }

  async function fetchMusicBrainzByUrl(url) {
    const mRel = url.match(/musicbrainz\.org\/release\/([0-9a-f-]{36})/i);
    const mRg = url.match(/musicbrainz\.org\/release-group\/([0-9a-f-]{36})/i);
    if (!mRel && !mRg) return [null, "无法识别 MusicBrainz 链接（需含 /release/UUID 或 /release-group/UUID）"];
    try {
      let mbid = mRel ? mRel[1] : null;
      if (!mbid && mRg) {
        const rgResp = await mbGet(`https://musicbrainz.org/ws/2/release-group/${mRg[1]}?inc=releases&fmt=json`, 4);
        if (!rgResp || rgResp.status !== 200) return [null, `MusicBrainz Release Group 获取失败`];
        const rels = ((safeJsonParse(rgResp.text) || {}).releases || []).slice();
        rels.sort((a, b) => String(a.date || "9999-99-99").localeCompare(String(b.date || "9999-99-99")));
        if (!rels.length) return [null, "该 Release Group 下未找到发行版本"];
        mbid = rels[0].id;
      }
      const det = await fetchMbReleaseDetail(mbid);
      if (!det) return [null, "获取 MusicBrainz 专辑详情失败（服务器繁忙，请稍后重试）"];
      det.edition_note = ["直链解析", det.edition_note].filter(Boolean).join(" · ");
      return [det, null];
    } catch (e) {
      return [null, `解析 MusicBrainz 链接异常: ${e.message}`];
    }
  }

  // --- 4.5 Spotify (Official API if configured + Zero-Auth Embed Parser for Direct/Linked URLs) ---
  async function getSpotifyToken(cid, csec) {
    if (!cid || !csec) return null;
    const auth = btoa(`${cid}:${csec}`);
    const resp = await gmRequest("https://accounts.spotify.com/api/token", {
      method: "POST",
      headers: {
        Authorization: `Basic ${auth}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      data: "grant_type=client_credentials",
    });
    if (resp.status !== 200) return null;
    return (safeJsonParse(resp.text) || {}).access_token || null;
  }

  function parseSpotifyApiAlbum(data, aid) {
    let artists = (data.artists || []).map((a) => String(a.name || "").trim()).filter(Boolean);
    const isVA = artists.some((a) => /^(various|various artists)$/i.test(a));
    if (isVA) artists = ["Various Artists"];

    const rawType = String(data.album_type || "album").toLowerCase();
    let relType = "专辑";
    if (rawType === "compilation") relType = isVA ? "合集" : "精选集";
    else if (rawType === "single") relType = (data.total_tracks || 1) >= 3 ? "EP" : "Single";

    const coverUrl = data.images && data.images[0] ? data.images[0].url : null;
    const normAlbArt = normSearchText(artists.join(" "));
    const tracks = ((data.tracks && data.tracks.items) || []).map((trk, idx) => {
      const tArtNames = (trk.artists || []).map((a) => String(a.name || "").trim()).filter(Boolean);
      const includeArt = isVA || normSearchText(tArtNames.join(" ")) !== normAlbArt;
      return {
        disc: parseInt(trk.disc_number || 1, 10),
        track_number: parseInt(trk.track_number || idx + 1, 10),
        title: String(trk.name || "").trim(),
        duration_sec: trk.duration_ms ? Math.round(trk.duration_ms / 1000) : null,
        artists: includeArt ? tArtNames.map((name) => ({ name, ncm_id: null, ncm_name: null, unlinked: true })) : [],
      };
    });
    const label = String(data.label || "").trim();
    return {
      platform: "Spotify",
      platform_id: aid,
      url: (data.external_urls && data.external_urls.spotify) || `https://open.spotify.com/album/${aid}`,
      title: String(data.name || "").trim(),
      artists,
      release_date: String(data.release_date || "").trim(),
      label,
      normalized_label: normalizeLabel(label),
      release_type: relType,
      raw_type: rawType,
      media_formats: ["Digital"],
      disc_headings: {},
      is_various_artists: isVA,
      is_first_release: false,
      edition_note: ["数字版", String(data.release_date || "").trim()].filter(Boolean).join(" · "),
      description: "",
      tracks,
      cover_url: coverUrl,
    };
  }

  async function fetchSpotifyEmbedAlbum(aid) {
    try {
      const resp = await gmRequest(`https://open.spotify.com/embed/album/${aid}`, { timeout: 12000 });
      if (resp.status !== 200) return null;
      const m = String(resp.text || "").match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/i);
      if (!m) return null;
      const nd = safeJsonParse(m[1]);
      const ent = nd && nd.props && nd.props.pageProps && nd.props.pageProps.state && nd.props.pageProps.state.data && nd.props.pageProps.state.data.entity;
      if (!ent || !ent.name) return null;

      const rawSub = String(ent.subtitle || "").trim();
      const artistList = rawSub ? rawSub.split(/\s*,\s*/).filter(Boolean) : [];
      const isVA = artistList.some((a) => /^(various|various artists)$/i.test(a));
      const normAlbArt = normSearchText(artistList.join(" "));

      const imgs =
        (ent.visualIdentity && ent.visualIdentity.image) ||
        (ent.coverArt && ent.coverArt.sources) ||
        [];
      let coverUrl = imgs.length ? imgs[0].url : null;
      if (coverUrl) coverUrl = coverUrl.replace("ab67616d00001e02", "ab67616d0000b273");

      const tracks = (ent.trackList || []).map((t, idx) => {
        const sub = String(t.subtitle || "").trim();
        const tNames = sub ? sub.split(/\s*,\s*/).filter(Boolean) : [];
        const includeArt = isVA || (tNames.length && normSearchText(tNames.join(" ")) !== normAlbArt);
        return {
          disc: 1,
          track_number: idx + 1,
          title: String(t.title || "").trim(),
          duration_sec: t.duration ? Math.round(Number(t.duration) / 1000) : null,
          artists: includeArt ? tNames.map((name) => ({ name, ncm_id: null, ncm_name: null, unlinked: true })) : [],
        };
      });
      return {
        title: String(ent.name || "").trim(),
        artists: isVA ? ["Various Artists"] : artistList,
        isVA,
        coverUrl,
        tracks,
      };
    } catch (_) {
      return null;
    }
  }

  async function searchSpotify(album, artist, cid, csec, maxResults = 2, localProfile = null) {
    if (!cid || !csec) return [[], null];
    const hasArtist = !!(artist && artist.trim());
    const results = [];
    try {
      const token = await getSpotifyToken(cid, csec);
      if (!token) return [[], "Spotify Token 获取失败，请检查 Client ID / Secret"];
      const headers = { Authorization: `Bearer ${token}` };

      const querySpotify = async (rawQ) => {
        const resp = await gmRequest(`https://api.spotify.com/v1/search?q=${encodeURIComponent(rawQ)}&type=album&limit=20`, { headers, timeout: 8000 });
        if (resp.status !== 200) return { items: [], status: resp.status };
        const raw = ((((safeJsonParse(resp.text) || {}).albums || {}).items) || []).slice();
        const scored = [];
        for (const it of raw) {
          if (!it || !it.id || !it.name) continue;
          const artNames = (it.artists || []).map((a) => String(a.name || "").trim()).filter(Boolean);
          const sc = scoreSearchCandidate(
            album,
            hasArtist ? artist : "",
            {
              title: it.name,
              artists: artNames,
              rawTitle: it.name,
              year: it.release_date,
              trackCount: Number(it.total_tracks || 0),
              recordType: it.album_type,
            },
            localProfile
          );
          if (sc.accepted) scored.push({ item: it, score: sc });
        }
        return { items: pruneWeakArtistCandidates(scored), status: 200 };
      };

      const structuredQ = `album:"${album}"` + (hasArtist ? ` artist:"${artist}"` : "");
      let res = await querySpotify(structuredQ);
      if (res.status !== 200) return [[], `Spotify 搜索失败 (HTTP ${res.status})`];
      let scoredItems = res.items;
      if (!scoredItems.length) {
        const plainQ = `${artist || ""} ${album || ""}`.trim();
        const res2 = await querySpotify(plainQ);
        if (res2.status === 200) scoredItems = res2.items;
      }

      scoredItems.sort((a, b) => {
        if (Math.abs(b.score.totalScore - a.score.totalScore) > 0.5) {
          return b.score.totalScore - a.score.totalScore;
        }
        return String(a.item.release_date || "9999").localeCompare(String(b.item.release_date || "9999"));
      });

      const fetchedSp = await Promise.all(
        scoredItems.slice(0, maxResults).map(async ({ item: it }) => {
          try {
            const dr = await gmRequest(`https://api.spotify.com/v1/albums/${it.id}`, { headers, timeout: 8000 });
            if (dr.status !== 200) return null;
            const d = safeJsonParse(dr.text);
            return d ? parseSpotifyApiAlbum(d, it.id) : null;
          } catch (_) {
            return null;
          }
        })
      );
      for (const det of fetchedSp) {
        if (det) results.push(det);
      }
      return [results, null];
    } catch (e) {
      return [results, `Spotify 查询异常: ${e.message}`];
    }
  }

  async function fetchSpotifyByUrl(url, cid, csec, notePrefix = "直链解析") {
    const m = url.match(/open\.spotify\.com\/(?:intl-[a-z-]+\/)?album\/([A-Za-z0-9]+)/i);
    if (!m) return [null, "无法识别 Spotify 专辑链接（需含 open.spotify.com/album/...）"];
    const aid = m[1];
    const canonical = `https://open.spotify.com/album/${aid}`;
    try {
      if (cid && csec) {
        const token = await getSpotifyToken(cid, csec);
        if (token) {
          const dr = await gmRequest(`https://api.spotify.com/v1/albums/${aid}`, {
            headers: { Authorization: `Bearer ${token}` },
          });
          if (dr.status === 200) {
            const d = safeJsonParse(dr.text);
            if (d) {
              const rel = parseSpotifyApiAlbum(d, aid);
              rel.edition_note = [notePrefix, rel.release_date || "数字版"].filter(Boolean).join(" · ");
              return [rel, null];
            }
          }
        }
      }

      const [embed, pageResp] = await Promise.all([
        fetchSpotifyEmbedAlbum(aid),
        gmRequest(canonical, {
          headers: {
            "User-Agent": "NCMAlbumUploadHelper/2.0.7",
            Accept: "text/html,application/xhtml+xml",
          },
          anonymous: true,
          timeout: 12000,
        }).catch(() => null),
      ]);

      let ogTitle = "";
      let desc = "";
      let ogCover = null;
      let relDate = "";
      let ogArtists = [];
      let relType = "专辑";
      let label = "";
      if (pageResp && pageResp.status === 200) {
        const html = String(pageResp.text || "");
        const doc = new DOMParser().parseFromString(html, "text/html");
        const meta = (p) => {
          const el = doc.querySelector(`meta[property="${p}"], meta[name="${p}"]`);
          if (el) return String(el.getAttribute("content") || "").trim();
          const re = new RegExp(`<meta[^>]+(?:property|name)=["']${p}["'][^>]+content=["']([^"']*)["']`, "i");
          const rm = html.match(re);
          return rm ? decodeHtmlEntities(rm[1]).trim() : "";
        };
        ogTitle = meta("og:title")
          .replace(/^Listen to\s+/i, "")
          .replace(/\s*-\s*(?:Album|EP|Single)\s+by\s+.*$/i, "")
          .replace(/\s*\|\s*Spotify$/i, "")
          .trim();
        desc = meta("og:description");
        ogCover = meta("og:image") || null;
        relDate = meta("music:release_date").slice(0, 10);
        if (desc) {
          const parts = desc.split("·").map((s) => s.trim());
          if (parts[0]) ogArtists = [parts[0]];
          if (parts[1]) {
            const low = parts[1].toLowerCase();
            if (low.includes("ep")) relType = "EP";
            else if (low.includes("single")) relType = "Single";
            else if (low.includes("compilation")) relType = "精选集";
          }
          if (!relDate && parts[2]) {
            const ym = parts[2].match(/(\d{4})/);
            if (ym) relDate = ym[1];
          }
        }
        // Extract copyright / record label (e.g. "℗ 1995 R&S Records" or "© 2001 Daft Life Limited") from SSR HTML
        const cprMatches = html.match(/[℗©]\s*\d{4}[^<"\r\n]{1,100}/g) || [];
        const pLine = cprMatches.find((s) => s.startsWith("℗")) || cprMatches[0] || "";
        if (pLine) {
          label = extractLabelFromCopyright(decodeHtmlEntities(pLine));
        }
      }

      const title = (embed && embed.title) || ogTitle;
      if (!title) return [null, "未能从 Spotify 页面提取专辑信息（可在设置中配置 Spotify API）"];
      let artists = (embed && embed.artists && embed.artists.length) ? embed.artists : ogArtists;
      const isVA = (embed && embed.isVA) || artists.some((a) => /^(various|various artists)$/i.test(a));
      if (isVA) {
        artists = ["Various Artists"];
        if (relType === "精选集") relType = "合集";
      }
      const tracks = (embed && embed.tracks) || [];
      if (relType === "专辑" && tracks.length === 1) relType = "Single";

      return [
        {
          platform: "Spotify",
          platform_id: aid,
          url: canonical,
          title,
          artists,
          release_date: relDate,
          label,
          normalized_label: normalizeLabel(label),
          release_type: relType,
          raw_type: tracks.length ? "Spotify Embed" : "Spotify Web",
          is_various_artists: isVA,
          is_first_release: false,
          edition_note: [notePrefix || "数字版", relDate].filter(Boolean).join(" · "),
          description: "",
          tracks,
          cover_url: ogCover || (embed && embed.coverUrl) || null,
        },
        null,
      ];
    } catch (e) {
      return [null, `解析 Spotify 链接异常: ${e.message}`];
    }
  }

  // --- 4.6 YouTube Music (Zero Auth InnerTube WEB_REMIX Public Search & Browse) ---
  const YTM_CLIENT_CTX = {
    context: {
      client: {
        clientName: "WEB_REMIX",
        clientVersion: "1.20250101.01.00",
        hl: "en",
        gl: "US",
      },
    },
  };

  function upgradeYtmCoverUrl(url) {
    const s = String(url || "").trim();
    if (!s) return null;
    if (/googleusercontent\.com/i.test(s)) {
      return s.replace(/=w\d+-h\d+[^&]*$/i, "=w1400-h1400-l95-rj");
    }
    return s;
  }

  async function ytmPost(endpoint, payload, timeoutMs = 8500) {
    return gmRequest(`https://music.youtube.com/youtubei/v1/${endpoint}?prettyPrint=false`, {
      method: "POST",
      anonymous: true,
      headers: {
        "Content-Type": "application/json",
        Origin: "https://music.youtube.com",
        Referer: "https://music.youtube.com/",
      },
      data: JSON.stringify({ ...YTM_CLIENT_CTX, ...payload }),
      timeout: timeoutMs,
    });
  }

  async function fetchYouTubeMusicRealLabel(creditsBrowseId) {
    if (!creditsBrowseId) return "";
    try {
      const resp = await ytmPost("browse", { browseId: creditsBrowseId }, 4500);
      if (resp.status !== 200) return "";
      const cj = safeJsonParse(resp.text);
      if (!cj) return "";
      const runsText = (obj) => ((obj && obj.runs) || []).map((r) => r.text || "").join("").trim();
      const sections = [];
      const findSections = (n) => {
        if (!n || typeof n !== "object") return;
        if (n.dismissableDialogContentSectionRenderer) {
          sections.push(n.dismissableDialogContentSectionRenderer);
        }
        for (const v of Object.values(n)) findSections(v);
      };
      findSections(cj);
      const srcSec = sections.find((sec) => /metadata\s+provided\s+by|^source$/i.test(runsText(sec.title)));
      if (!srcSec) return "";
      const rawSource = runsText(srcSec.subtitle);
      return filterRealLabelFromYtmSource(rawSource);
    } catch (_) {
      return "";
    }
  }

  function mapYtmType(rawTypeStr, trackCount, isVA) {
    const low = String(rawTypeStr || "").toLowerCase();
    if (low.includes("ep")) return ["EP", "EP"];
    if (low.includes("single") || trackCount === 1) return ["Single", "Single"];
    if (isVA) return ["合集", "Compilation"];
    return ["专辑", "Album"];
  }

  async function fetchYouTubeMusicAlbumDetail(browseId) {
    const resp = await ytmPost("browse", { browseId });
    if (resp.status !== 200) return null;
    const bj = safeJsonParse(resp.text);
    if (!bj) return null;

    const header =
      (bj.contents &&
        bj.contents.twoColumnBrowseResultsRenderer &&
        bj.contents.twoColumnBrowseResultsRenderer.tabs &&
        bj.contents.twoColumnBrowseResultsRenderer.tabs[0] &&
        bj.contents.twoColumnBrowseResultsRenderer.tabs[0].tabRenderer &&
        bj.contents.twoColumnBrowseResultsRenderer.tabs[0].tabRenderer.content &&
        bj.contents.twoColumnBrowseResultsRenderer.tabs[0].tabRenderer.content.sectionListRenderer &&
        bj.contents.twoColumnBrowseResultsRenderer.tabs[0].tabRenderer.content.sectionListRenderer.contents &&
        bj.contents.twoColumnBrowseResultsRenderer.tabs[0].tabRenderer.content.sectionListRenderer.contents[0] &&
        bj.contents.twoColumnBrowseResultsRenderer.tabs[0].tabRenderer.content.sectionListRenderer.contents[0].musicResponsiveHeaderRenderer) ||
      (bj.header && bj.header.musicDetailHeaderRenderer) ||
      null;

    const runsText = (obj) => ((obj && obj.runs) || []).map((r) => r.text || "").join("").trim();
    const title = runsText(header && header.title) || String((bj.microformat && bj.microformat.microformatDataRenderer && bj.microformat.microformatDataRenderer.title) || "").trim();
    if (!title) return null;

    const strap = runsText(header && header.straplineTextOne);
    const sub = runsText(header && header.subtitle);
    const subParts = sub.split(/\s*[•·]\s*/).map((s) => s.trim()).filter(Boolean);
    const rawTypePart = subParts.find((p) => /^(album|ep|single)$/i.test(p)) || "Album";
    const yearPart = subParts.find((p) => /^\d{4}$/.test(p)) || "";

    let artistStr = strap;
    if (!artistStr) {
      const nonMeta = subParts.filter((p) => !/^(album|ep|single|\d{4})$/i.test(p));
      artistStr = nonMeta[0] || "";
    }
    let artists = artistStr ? artistStr.split(/\s*(?:,|&|and)\s*/i).map((s) => s.trim()).filter(Boolean) : [];
    // Keep original artist name if splitting would break bands like "R & S" or "Simon & Garfunkel"
    if (artistStr && !artistStr.includes(",")) artists = [artistStr];
    const isVA = artists.some((a) => /^(various|various artists)$/i.test(a));
    if (isVA) artists = ["Various Artists"];

    const thumbs =
      (header && header.thumbnail && header.thumbnail.musicThumbnailRenderer && header.thumbnail.musicThumbnailRenderer.thumbnail && header.thumbnail.musicThumbnailRenderer.thumbnail.thumbnails) ||
      (header && header.thumbnail && header.thumbnail.croppedSquareThumbnailRenderer && header.thumbnail.croppedSquareThumbnailRenderer.thumbnail && header.thumbnail.croppedSquareThumbnailRenderer.thumbnail.thumbnails) ||
      [];
    const coverUrl = thumbs.length ? upgradeYtmCoverUrl(thumbs[thumbs.length - 1].url) : null;

    const rawDesc = runsText(
      (header && header.description && header.description.musicDescriptionShelfRenderer && header.description.musicDescriptionShelfRenderer.description) ||
      (header && header.description)
    );
    const description = cleanYtmDescription(rawDesc);

    let playlistId = null;
    let creditsBrowseId = null;
    const rawTracks = [];
    const walk = (n) => {
      if (!n || typeof n !== "object") return;
      if (!playlistId && typeof n.playlistId === "string" && n.playlistId.startsWith("OLAK5uy_")) {
        playlistId = n.playlistId;
      }
      if (!creditsBrowseId && typeof n.browseId === "string" && n.browseId.startsWith("MPTC")) {
        creditsBrowseId = n.browseId;
      }
      if (n.musicResponsiveListItemRenderer) {
        const r = n.musicResponsiveListItemRenderer;
        const tTitle = runsText(r.flexColumns && r.flexColumns[0] && r.flexColumns[0].musicResponsiveListItemFlexColumnRenderer && r.flexColumns[0].musicResponsiveListItemFlexColumnRenderer.text);
        const tSub = runsText(r.flexColumns && r.flexColumns[1] && r.flexColumns[1].musicResponsiveListItemFlexColumnRenderer && r.flexColumns[1].musicResponsiveListItemFlexColumnRenderer.text);
        const durText = runsText(r.fixedColumns && r.fixedColumns[0] && r.fixedColumns[0].musicResponsiveListItemFixedColumnRenderer && r.fixedColumns[0].musicResponsiveListItemFixedColumnRenderer.text);
        if (tTitle) rawTracks.push({ title: tTitle, sub: tSub, dur: durText });
      }
      for (const v of Object.values(n)) walk(v);
    };
    walk(bj);

    const realLabel = await fetchYouTubeMusicRealLabel(creditsBrowseId);

    const normAlbArt = normSearchText(artists.join(" "));
    const tracks = rawTracks.map((t, idx) => {
      let tArtists = [];
      if (t.sub) {
        const cleanSub = t.sub.split(/\s*[•·]\s*/)[0].trim();
        if (cleanSub && !/^\d[\d,.]*\s*(?:plays|views|次播放)/i.test(cleanSub)) {
          if (isVA || normSearchText(cleanSub) !== normAlbArt) {
            tArtists = [{ name: cleanSub, ncm_id: null, ncm_name: null, unlinked: true }];
          }
        }
      }
      return {
        disc: 1,
        track_number: idx + 1,
        title: t.title,
        duration_sec: parseMinSec(t.dur),
        artists: tArtists,
      };
    });

    const [relType, rawType] = mapYtmType(rawTypePart, tracks.length, isVA);
    const canonicalUrl = playlistId
      ? `https://music.youtube.com/playlist?list=${playlistId}`
      : `https://music.youtube.com/browse/${browseId}`;

    return {
      platform: "YouTube Music",
      platform_id: browseId,
      url: canonicalUrl,
      title,
      artists,
      release_date: yearPart,
      label: realLabel,
      normalized_label: realLabel,
      release_type: relType,
      raw_type: rawType,
      is_various_artists: isVA,
      is_first_release: false,
      edition_note: ["数字版", yearPart].filter(Boolean).join(" · "),
      description,
      tracks,
      cover_url: coverUrl,
    };
  }

  async function searchYouTubeMusic(album, artist, maxResults = 2, localProfile = null) {
    const hasArtist = !!(artist && artist.trim());
    const q = `${artist || ""} ${album || ""}`.trim();
    const results = [];
    try {
      const resp = await ytmPost("search", {
        query: q,
        params: "EgWKAQIYAWoKEAMQBBAJEAoQBQ%3D%3D", // Albums filter
      });
      if (resp.status !== 200) return [[], `YouTube Music 搜索失败 (HTTP ${resp.status})`];
      const sj = safeJsonParse(resp.text);
      if (!sj) return [[], null];

      const hits = [];
      const seenBid = new Set();
      const runsText = (obj) => ((obj && obj.runs) || []).map((r) => r.text || "").join("").trim();
      const walk = (n) => {
        if (!n || typeof n !== "object") return;
        if (n.musicResponsiveListItemRenderer) {
          const r = n.musicResponsiveListItemRenderer;
          const bid = r.navigationEndpoint && r.navigationEndpoint.browseEndpoint && r.navigationEndpoint.browseEndpoint.browseId;
          if (typeof bid === "string" && bid.startsWith("MPREb_") && !seenBid.has(bid)) {
            const tTitle = runsText(r.flexColumns && r.flexColumns[0] && r.flexColumns[0].musicResponsiveListItemFlexColumnRenderer && r.flexColumns[0].musicResponsiveListItemFlexColumnRenderer.text);
            const tSub = runsText(r.flexColumns && r.flexColumns[1] && r.flexColumns[1].musicResponsiveListItemFlexColumnRenderer && r.flexColumns[1].musicResponsiveListItemFlexColumnRenderer.text);
            const subParts = tSub.split(/\s*[•·]\s*/).map((s) => s.trim()).filter(Boolean);
            const tType = subParts.find((p) => /^(album|ep|single)$/i.test(p)) || "";
            const tYear = subParts.find((p) => /^\d{4}$/.test(p)) || "";
            const tArt = subParts.filter((p) => !/^(album|ep|single|\d{4})$/i.test(p)).join(", ");
            if (tTitle) {
              const sc = scoreSearchCandidate(
                album,
                hasArtist ? artist : "",
                {
                  title: tTitle,
                  artist: tArt,
                  rawTitle: tTitle,
                  year: tYear,
                  recordType: tType,
                },
                localProfile
              );
              if (sc.accepted) {
                seenBid.add(bid);
                hits.push({ browseId: bid, title: tTitle, artist: tArt, year: tYear, score: sc });
              }
            }
          }
        }
        for (const v of Object.values(n)) walk(v);
      };
      walk(sj);

      const rankedHits = pruneWeakArtistCandidates(hits).sort((a, b) => {
        if (Math.abs(b.score.totalScore - a.score.totalScore) > 0.5) {
          return b.score.totalScore - a.score.totalScore;
        }
        return String(a.year || "9999").localeCompare(String(b.year || "9999"));
      });

      const fetchedYtm = await Promise.all(
        rankedHits.slice(0, maxResults).map((h) => fetchYouTubeMusicAlbumDetail(h.browseId).catch(() => null))
      );
      for (const det of fetchedYtm) {
        if (det) results.push(det);
      }
      return [results, null];
    } catch (e) {
      return [results, `YouTube Music 查询异常: ${e.message}`];
    }
  }

  async function fetchYouTubeMusicByUrl(url) {
    const raw = String(url || "").trim();
    const mBrowse = raw.match(/music\.youtube\.com\/browse\/(MPREb_[A-Za-z0-9_-]+)/i);
    const mList = raw.match(/[?&]list=(OLAK5uy_[A-Za-z0-9_-]+)/i);
    if (!mBrowse && !mList) {
      return [null, "无法识别 YouTube Music 专辑链接（需含 music.youtube.com/playlist?list=OLAK5uy_... 或 /browse/MPREb_...）"];
    }
    try {
      let browseId = mBrowse ? mBrowse[1] : null;
      if (!browseId && mList) {
        const vlResp = await ytmPost("browse", { browseId: `VL${mList[1]}` });
        if (vlResp.status === 200) {
          const m = String(vlResp.text || "").match(/MPREb_[A-Za-z0-9_-]+/);
          if (m) browseId = m[0];
        }
      }
      if (!browseId) return [null, "未能从该 YouTube Music 歌单解析到专辑 ID"];
      const det = await fetchYouTubeMusicAlbumDetail(browseId);
      if (!det) return [null, "获取 YouTube Music 专辑详情失败"];
      det.edition_note = ["直链解析", det.release_date || "数字版"].filter(Boolean).join(" · ");
      return [det, null];
    } catch (e) {
      return [null, `解析 YouTube Music 链接异常: ${e.message}`];
    }
  }

  // --- 4.7 Deezer (Zero Auth Public API + 1400px HD Cover + Clean Label) ---
  function upgradeDeezerCoverUrl(url) {
    const s = String(url || "").trim();
    if (!s) return null;
    if (/dzcdn\.net\/images\/cover\//i.test(s)) {
      return s.replace(/\/\d+x\d+-[^/?#]+\.jpg(?:\?.*)?$/i, "/1400x1400-000000-80-0-0.jpg");
    }
    return s;
  }

  function mapDeezerType(recordType, trackCount, isVA) {
    const low = String(recordType || "").toLowerCase();
    if (low === "ep") return ["EP", "EP"];
    if (low === "single" || trackCount === 1) return ["Single", "Single"];
    if (low === "compile" || low === "compilation" || isVA) return [isVA ? "合集" : "精选集", "Compilation"];
    return ["专辑", "Album"];
  }

  function formatDeezerHttpError(status, bodyText = "") {
    if (status === 403) {
      return "Deezer 拒绝访问 (HTTP 403，当前代理节点或地区不可用，可尝试切换欧美等支持地区节点)";
    }
    return `Deezer 搜索失败 (HTTP ${status})`;
  }

  async function deezerGet(path, preferEnglish = true) {
    const headers = preferEnglish ? { "Accept-Language": "en-US,en;q=0.9" } : {};
    return gmRequest(`https://api.deezer.com${path}`, {
      anonymous: true,
      headers,
      timeout: 8000,
    });
  }

  async function fetchDeezerAlbumDetail(albumId, preferEnglish = true, notePrefix = "", opts = {}) {
    const [albResp, trkResp] = await Promise.all([
      deezerGet(`/album/${albumId}`, preferEnglish),
      deezerGet(`/album/${albumId}/tracks?limit=100`, preferEnglish).catch(() => ({ status: 0, text: "" })),
    ]);
    if (albResp.status !== 200) {
      if (opts && opts.withError) return { detail: null, error: formatDeezerHttpError(albResp.status, albResp.text) };
      return null;
    }
    const dj = safeJsonParse(albResp.text);
    if (!dj || dj.error || !dj.title) {
      if (opts && opts.withError) {
        return {
          detail: null,
          error: dj && dj.error ? `Deezer 错误: ${dj.error.message || dj.error.code}` : "获取 Deezer 专辑详情失败",
        };
      }
      return null;
    }

    const tj = trkResp.status === 200 ? safeJsonParse(trkResp.text) : null;
    const rawTrackList = (tj && Array.isArray(tj.data) && tj.data.length ? tj.data : (dj.tracks && dj.tracks.data)) || [];

    const mainContribs = (dj.contributors || [])
      .filter((c) => c && c.name && (!c.role || String(c.role).toLowerCase() === "main"))
      .map((c) => String(c.name).trim());
    let artists = mainContribs.length
      ? [...new Set(mainContribs)]
      : dj.artist && dj.artist.name
      ? [String(dj.artist.name).trim()]
      : [];
    const isVA = artists.some((a) => /^(various|various artists)$/i.test(a));
    if (isVA) artists = ["Various Artists"];

    const rawDate = String(dj.release_date || "").trim();
    const relDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) && !rawDate.startsWith("0000") ? rawDate : "";
    const rawLabel = String(dj.label || "").trim();
    const normLabel = normalizeLabel(rawLabel);

    const normAlbArt = normSearchText(artists.join(" "));
    const tracks = rawTrackList.map((t, idx) => {
      const tArt = String((t.artist && t.artist.name) || "").trim();
      const includeArt = tArt && (isVA || normSearchText(tArt) !== normAlbArt);
      return {
        disc: parseInt(t.disk_number || 1, 10) || 1,
        track_number: parseInt(t.track_position || idx + 1, 10) || idx + 1,
        title: String(t.title || "").trim(),
        duration_sec: typeof t.duration === "number" && t.duration > 0 ? Math.round(t.duration) : null,
        artists: includeArt ? [{ name: tArt, ncm_id: null, ncm_name: null, unlinked: true }] : [],
      };
    });

    const [relType, rawType] = mapDeezerType(dj.record_type, tracks.length || dj.nb_tracks || 0, isVA);
    const coverUrl = upgradeDeezerCoverUrl(dj.cover_xl || dj.cover_big || dj.cover_medium || null);
    const canonicalUrl = String(dj.link || `https://www.deezer.com/album/${albumId}`).trim();

    const detailObj = {
      platform: "Deezer",
      platform_id: String(dj.id || albumId),
      url: canonicalUrl,
      title: String(dj.title || "").trim(),
      artists,
      release_date: relDate,
      label: rawLabel,
      normalized_label: normLabel,
      release_type: relType,
      raw_type: rawType,
      media_formats: ["Digital"],
      disc_headings: {},
      is_various_artists: isVA,
      is_first_release: false,
      edition_note: [notePrefix || "数字版", relDate].filter(Boolean).join(" · "),
      description: "",
      tracks,
      cover_url: coverUrl,
    };
    return opts && opts.withError ? { detail: detailObj, error: null } : detailObj;
  }

  async function searchDeezer(album, artist, maxResults = 2, localProfile = null) {
    const hasArtist = !!(artist && artist.trim());
    const plainQ = `${artist || ""} ${album || ""}`.trim();
    const hasCJK = hasCjkChars(plainQ);
    const preferEnglish = !hasCJK;
    const results = [];
    try {
      const queryDeezer = async (rawQ) => {
        const resp = await deezerGet(`/search/album?q=${encodeURIComponent(rawQ)}&limit=25`, preferEnglish);
        if (resp.status !== 200) return { hits: [], error: formatDeezerHttpError(resp.status, resp.text) };
        const sj = safeJsonParse(resp.text);
        if (!sj || sj.error) {
          return { hits: [], error: sj && sj.error ? `Deezer 错误: ${sj.error.message || sj.error.code}` : null };
        }
        const scored = [];
        const seenIds = new Set();
        for (const item of sj.data || []) {
          const aid = String(item.id || "");
          if (!aid || seenIds.has(aid)) continue;
          const tTitle = String(item.title || "").trim();
          const tArt = String((item.artist && item.artist.name) || "").trim();
          if (!tTitle) continue;
          const sc = scoreSearchCandidate(
            album,
            hasArtist ? artist : "",
            {
              title: tTitle,
              artist: tArt,
              rawTitle: tTitle,
              trackCount: Number(item.nb_tracks || 0),
              recordType: item.record_type,
            },
            localProfile
          );
          if (!sc.accepted) continue;
          seenIds.add(aid);
          scored.push({ aid, nbTracks: Number(item.nb_tracks || 0), score: sc });
        }
        return { hits: pruneWeakArtistCandidates(scored), error: null };
      };

      const queries = hasArtist
        ? [`artist:"${String(artist).replace(/"/g, " ").trim()}" album:"${String(album).replace(/"/g, " ").trim()}"`, plainQ]
        : [plainQ];

      const queryResults = await Promise.all(queries.map((q) => queryDeezer(q)));
      let rawHits = [];
      let lastErr = null;
      for (const res of queryResults) {
        if (res.hits && res.hits.length) {
          rawHits = res.hits;
          break;
        }
        if (res.error && !lastErr) lastErr = res.error;
      }
      if (!rawHits.length && lastErr) return [[], lastErr];

      rawHits.sort((a, b) => b.score.totalScore - a.score.totalScore);
      const hits = rawHits.slice(0, maxResults).map((x) => x.aid);

      const details = await Promise.all(hits.map((aid) => fetchDeezerAlbumDetail(aid, preferEnglish)));
      for (const d of details) {
        if (d) results.push(d);
      }
      return [results, null];
    } catch (e) {
      return [results, `Deezer 查询异常: ${e.message}`];
    }
  }

  async function fetchDeezerByUrl(url) {
    const raw = String(url || "").trim();
    const m = raw.match(/deezer\.com\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?album\/(\d+)/i);
    if (!m) return [null, "无法识别 Deezer 专辑链接（需含 deezer.com/album/数字ID）"];
    try {
      const res = await fetchDeezerAlbumDetail(m[1], true, "直链解析", { withError: true });
      if (!res || !res.detail) return [null, (res && res.error) || "获取 Deezer 专辑详情失败"];
      return [res.detail, null];
    } catch (e) {
      return [null, `解析 Deezer 链接异常: ${e.message}`];
    }
  }

  function formatCleanEditionNote(platform, rawNote) {
    const plat = String(platform || "").trim();
    const note = String(rawNote || "").trim();
    if (!note) return "";
    if (!plat) return note;
    const escPlat = plat.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const exactRe = new RegExp(`^${escPlat}$`, "i");
    const leadRe = new RegExp(`^${escPlat}\\s+(.+)$`, "i");
    const parts = note
      .split(/\s*·\s*/)
      .map((seg) => {
        let s = seg.trim();
        if (!s || exactRe.test(s)) return "";
        const mLead = s.match(leadRe);
        if (mLead) {
          s = mLead[1].trim();
          const mParen = s.match(/^\(([^()]+)\)$/);
          if (mParen) s = mParen[1].trim();
        }
        return s;
      })
      .filter(Boolean);
    const out = [];
    for (const p of parts) {
      if (!out.length || out[out.length - 1].toLowerCase() !== p.toLowerCase()) out.push(p);
    }
    return out.join(" · ");
  }

  function buildPlatformExtSearchMap(query) {
    const q = String(query || "").trim();
    if (!q) return {};
    const enc = encodeURIComponent(q);
    return {
      Discogs: { url: `https://www.discogs.com/search/?q=${enc}&type=release`, note: "检索发行版" },
      Bandcamp: { url: `https://bandcamp.com/search?q=${enc}`, note: "检索全部分类" },
      Spotify: { url: `https://open.spotify.com/search/${enc}`, note: "检索全部" },
      "YouTube Music": { url: `https://music.youtube.com/search?q=${enc}`, note: "检索全部" },
      "Apple Music": { url: `https://music.apple.com/us/search?term=${enc}`, note: "检索全部" },
      Deezer: { url: `https://www.deezer.com/search/${enc}`, note: "检索全部" },
      MusicBrainz: { url: `https://musicbrainz.org/search?query=${enc}&type=release`, note: "检索发行版" },
    };
  }

  function buildCoverItemFromCandidate(c, keySuffix) {
    if (!c || !c.cover_url) return null;
    const editionNote = formatCleanEditionNote(c.platform, c.edition_note) || String(c.release_date || c.title || "").trim();
    return {
      id: `web_${keySuffix}_${Date.now()}`,
      source: c.platform,
      edition_note: editionNote,
      url: c.cover_url,
      preview_url: null,
      blob: null,
      width: null,
      height: null,
      ratio: null,
      warning: null,
      label: `${c.platform} (${editionNote || c.title})`,
    };
  }

  function formatCoverFloatDims(width, height, ratio) {
    if (!width || !height) return "";
    if (width !== height && ratio) return `${width}×${height} (${ratio}:1)`;
    return `${width}×${height}`;
  }

  function computeCoverFloatSidePos(anchorRect, boxWidth, boxHeight, vw, vh, preferredMaxWidth = 560) {
    const gap = 12;
    const margin = 14;
    const availRight = Math.max(0, vw - anchorRect.right - gap - margin);
    const availLeft = Math.max(0, anchorRect.left - gap - margin);
    const placeRight = availRight >= preferredMaxWidth || availRight >= availLeft;
    const availSide = placeRight ? availRight : availLeft;
    const maxBoxW = Math.max(220, Math.min(preferredMaxWidth, Math.floor(availSide)));
    const effW = Math.min(boxWidth || maxBoxW, maxBoxW);
    let left = placeRight ? anchorRect.right + gap : anchorRect.left - gap - effW;
    left = Math.max(margin, Math.min(vw - effW - margin, left));
    let top = anchorRect.top + anchorRect.height / 2 - boxHeight / 2;
    top = Math.max(margin, Math.min(vh - boxHeight - margin, top));
    return {
      side: placeRight ? "right" : "left",
      left: Math.round(left),
      top: Math.round(top),
      maxWidth: maxBoxW,
    };
  }

  function getErrorRetryButtonConfig(platformStatuses) {
    const failed = (platformStatuses || [])
      .filter((x) => x && x.state === "error" && x.platform)
      .map((x) => x.platform);
    const uniqueFailed = Array.from(new Set(failed));
    if (uniqueFailed.length === 1) {
      return { mode: "single", platforms: uniqueFailed, label: `🔄 单独重试 ${uniqueFailed[0]}` };
    }
    if (uniqueFailed.length > 1) {
      return { mode: "failed_only", platforms: uniqueFailed, label: `🔄 仅重试失败平台 (${uniqueFailed.length})` };
    }
    return { mode: "all", platforms: [], label: "🔄 重新检索" };
  }

  // --- 4.8 Layer 2: Cross-Platform Anchor Rescue, Distinctive Track Reverse-Search & Relevance Partitioning ---
  const GENERIC_TRACK_TITLE_RE =
    /^(?:intro|outro|interlude|skit|untitled|prelude|epilogue|reprise|overture|finale|bonus\s+track|hidden\s+track|intermission|silence|blank|credits|theme|track\s*\d+|untitled\s*\d+|part\s*[0-9ivx]+|pt\.?\s*[0-9ivx]+)$/i;

  const COMMON_WEAK_TRACK_WORDS = new Set([
    "the", "and", "for", "with", "from", "you", "your", "love", "song", "music", "live", "mix",
    "remix", "dub", "edit", "version", "original", "radio", "extended", "instrumental", "demo",
    "acoustic", "bonus", "track", "part", "pt", "vol", "feat", "ft", "time", "life", "night",
    "day", "one", "two", "all", "out", "now", "way", "back", "down", "into", "over", "home",
  ]);

  function stripTrackMixParensForSearch(rawTitle) {
    let s = String(rawTitle || "").trim();
    if (!s) return "";
    // Remove leading track numbering if raw filename slipped in
    s = s.replace(/^\d{1,3}\s*[-._)]\s+/, "").trim();
    // Remove trailing mix/feat/remaster parens to improve cross-platform song search recall
    s = s
      .replace(/\s*[(\[]\s*(?:feat\.?|ft\.?|featuring|original\s+mix|radio\s+edit|album\s+version|remaster(?:ed)?|bonus\s+track|explicit|clean)[^)\]]*[)\]]\s*$/gi, "")
      .replace(/\s*-\s*(?:original\s+mix|radio\s+edit|album\s+version|remaster(?:ed)?)\s*$/i, "")
      .trim();
    return s;
  }

  function pickDistinctiveTrackQueries(trackSources, album = "", artist = "", maxCount = 2) {
    const normAlb = normSearchText(album);
    const normArt = normSearchText(artist);
    const scored = [];
    const seen = new Set();

    for (const item of trackSources || []) {
      if (!item) continue;
      let raw = "";
      if (typeof item === "string") {
        raw = item;
      } else if (item.title && !item.file_name) {
        raw = String(item.title || "");
      } else if (item.tag_title) {
        raw = String(item.tag_title || "");
      } else if (item.file_name) {
        // Strip extension and leading track numbers / artist prefix from filename
        raw = String(item.file_name || "")
          .replace(/\.[^.]+$/, "")
          .replace(/^\s*(?:cd\s*\d+\s*[-._ ]*)?(?:d\d+[-._ ])?\d{1,3}\s*[-._)\s]+\s*/i, "")
          .replace(/_/g, " ")
          .trim();
        if (artist) {
          const escArt = String(artist).trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
          raw = raw.replace(new RegExp(`^${escArt}\\s*[-–—]\\s*`, "i"), "").trim();
        }
      }
      const cleaned = stripTrackMixParensForSearch(raw);
      const norm = normSearchText(cleaned);
      if (!norm || seen.has(norm)) continue;
      if (GENERIC_TRACK_TITLE_RE.test(norm)) continue;
      if (norm === normAlb || norm === normArt) continue;

      const isCjk = hasCjkChars(norm);
      if (isCjk) {
        if (norm.replace(/\s+/g, "").length < 2) continue;
      } else if (norm.length < 5) {
        continue;
      }

      const tokens = splitNormTokens(norm);
      let score = 0;
      if (isCjk) {
        const len = norm.replace(/\s+/g, "").length;
        score += len >= 3 && len <= 12 ? 40 : 24;
      } else {
        if (tokens.length >= 2 && tokens.length <= 5) score += 38;
        else if (tokens.length >= 6 && tokens.length <= 8) score += 22;
        else if (tokens.length === 1 && norm.length >= 7) score += 20;
        else score += 10;

        const strongTokens = tokens.filter((t) => t.length >= 3 && !COMMON_WEAK_TRACK_WORDS.has(t) && !/^\d+$/.test(t));
        score += Math.min(30, strongTokens.length * 10);
        const avgLen = tokens.reduce((a, t) => a + t.length, 0) / Math.max(1, tokens.length);
        if (avgLen >= 4.5) score += 12;
        if (strongTokens.length === 0) score -= 25;
      }
      if (norm.length > 48) score -= 12;

      seen.add(norm);
      scored.push({ query: cleaned, norm, score });
    }

    scored.sort((a, b) => b.score - a.score || a.norm.length - b.norm.length);
    return scored.filter((x) => x.score >= 20).slice(0, maxCount).map((x) => x.query);
  }

  function countSharedTrackTitles(tracksA, tracksB) {
    const extractSet = (list) => {
      const s = new Set();
      for (const t of list || []) {
        const raw = typeof t === "string" ? t : (t && (t.title || t.tag_title)) || "";
        const n = normSearchText(stripTrackMixParensForSearch(raw));
        if (!n) continue;
        if (hasCjkChars(n) ? n.replace(/\s+/g, "").length >= 2 : n.length >= 3) {
          s.add(n);
        }
      }
      return s;
    };
    const setA = extractSet(tracksA);
    const setB = extractSet(tracksB);
    if (!setA.size || !setB.size) return 0;
    let shared = 0;
    for (const k of setA) {
      if (setB.has(k)) shared += 1;
    }
    return shared;
  }

  function tagCandidateNotePrefix(cand, prefix) {
    if (!cand || !prefix) return cand;
    const cur = String(cand.edition_note || "").trim();
    if (cur.startsWith(prefix)) return cand;
    cand.edition_note = cur ? `${prefix} · ${cur}` : prefix;
    return cand;
  }

  function scoreFetchedCandidateMeta(cand, album, artist, localProfile = null) {
    if (!cand) return { accepted: false, totalScore: 0, artistScore: 0, albumScore: 0, isShortQuery: false };
    return scoreSearchCandidate(
      album,
      artist,
      {
        title: cand.title,
        artists: cand.artists,
        rawTitle: cand.title,
        year: cand.release_date,
        trackCount: Array.isArray(cand.tracks) ? cand.tracks.length : 0,
        label: cand.normalized_label || cand.label || "",
        recordType: cand.raw_type || cand.release_type || "",
      },
      localProfile
    );
  }

  function buildCrossPlatformConsensus(candidates, album, artist, localProfile = null) {
    const list = candidates || [];
    const hasLocalEval = list.some((c) => c && c._local_eval && c._local_eval.valid);
    const anchors = [];

    for (const c of list) {
      if (!c) continue;
      const sc = scoreFetchedCandidateMeta(c, album, artist, localProfile);
      c._query_score = sc;
      if (hasLocalEval) {
        const ev = c._local_eval;
        if (ev && ev.valid && (ev.contentMatchRate >= 65 || (ev.contentMatchRate >= 50 && sc.artistScore >= 80))) {
          anchors.push({ cand: c, score: sc, rate: ev.contentMatchRate });
        }
      } else if (sc.accepted && sc.artistScore >= 85 && sc.albumScore >= 85) {
        anchors.push({ cand: c, score: sc, rate: 100 });
      }
    }

    anchors.sort((a, b) => (b.rate - a.rate) || (b.score.totalScore - a.score.totalScore));

    const years = new Set();
    const trackCounts = [];
    const mbLinkedUrls = {
      spotify: null,
      discogs: null,
      bandcamp: null,
      appleMusic: null,
      deezer: null,
      youtubeMusic: null,
    };
    let anchorTracks = [];

    for (const { cand } of anchors) {
      const y = extractYearInt(cand.release_date);
      if (y) years.add(y);
      const tc = Array.isArray(cand.tracks) ? cand.tracks.length : 0;
      if (tc > 0) trackCounts.push(tc);
      if (tc > anchorTracks.length) anchorTracks = cand.tracks;
      if (cand.platform === "MusicBrainz" && cand._linked_urls) {
        for (const k of Object.keys(mbLinkedUrls)) {
          if (!mbLinkedUrls[k] && cand._linked_urls[k]) mbLinkedUrls[k] = cand._linked_urls[k];
        }
      }
    }

    // Even if MB wasn't among local-eval anchors (e.g. slight track diff), still pick up MB linked URLs if MB passed strict query score
    for (const c of list) {
      if (c && c.platform === "MusicBrainz" && c._linked_urls && c._query_score && c._query_score.accepted && c._query_score.artistScore >= 65) {
        for (const k of Object.keys(mbLinkedUrls)) {
          if (!mbLinkedUrls[k] && c._linked_urls[k]) mbLinkedUrls[k] = c._linked_urls[k];
        }
      }
    }

    return {
      hasConsensus: anchors.length > 0,
      anchors: anchors.map((a) => a.cand),
      years,
      trackCounts,
      anchorTracks,
      mbLinkedUrls,
    };
  }

  function verifyRescuedCandidate(cand, album, artist, localFiles = [], trackMode = "per_disc", consensus = null) {
    if (!cand || !cand.title) return false;
    const hasArtist = !!(artist && String(artist).trim() && !/^(various|various artists|va)$/i.test(String(artist).trim()));
    const sc = scoreFetchedCandidateMeta(cand, album, artist, null);
    cand._query_score = sc;

    if (Array.isArray(localFiles) && localFiles.length) {
      const ev = evaluateCandidateAgainstLocal(cand, localFiles, trackMode);
      cand._local_eval = ev;
      if (ev.valid && ev.contentMatchRate >= 45) return true;
      if (ev.valid && ev.matchedCount >= 2 && ev.contentMatchRate >= 35 && (!hasArtist || sc.artistScore >= 65)) return true;
      return false;
    }

    if (hasArtist && !cand.is_various_artists && sc.artistScore < 65) return false;
    if (sc.accepted) return true;
    if (consensus && Array.isArray(consensus.anchorTracks) && consensus.anchorTracks.length) {
      const shared = countSharedTrackTitles(cand.tracks, consensus.anchorTracks);
      if (shared >= 2) return true;
      if (shared >= 1 && sc.albumScore >= 60) return true;
    }
    return false;
  }

  function trackTitleMatchesQuery(trackQuery, candTrackTitle) {
    const q = normSearchText(stripTrackMixParensForSearch(trackQuery));
    const c = normSearchText(stripTrackMixParensForSearch(candTrackTitle));
    if (!q || !c) return false;
    if (c === q || c.includes(q) || (c.length >= 5 && q.includes(c))) return true;
    return levenshteinSimilarity(q, c) >= 0.78;
  }

  async function rescueAppleMusicByTrack(album, artist, trackQueries, localProfile = null) {
    const hasArtist = !!(artist && artist.trim());
    const hasCJK = hasCjkChars(`${artist || ""} ${album || ""}`);
    const regions = hasCJK ? ["CN", "JP", "US"] : ["US", "GB"];
    const picked = new Map();

    for (const tq of (trackQueries || []).slice(0, 1)) {
      const term = hasArtist ? `${artist} ${tq}`.trim() : tq;
      await Promise.all(
        regions.map(async (cc) => {
          try {
            const resp = await gmRequest(
              `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&entity=song&limit=15&country=${encodeURIComponent(cc)}`,
              { anonymous: true, timeout: 6500 }
            );
            if (resp.status !== 200) return;
            const items = ((safeJsonParse(resp.text) || {}).results) || [];
            for (const it of items) {
              if (!it.collectionId || !it.trackName) continue;
              if (!trackTitleMatchesQuery(tq, it.trackName)) continue;
              const artSc = hasArtist ? scoreArtistMatch(artist, it.artistName, it.collectionName) : { ok: true, score: 100 };
              if (hasArtist && artSc.score < 65) continue;
              const albSc = scoreAlbumMatch(album, it.collectionName || "", artist);
              let s = artSc.score + albSc.score;
              if (localProfile && localProfile.trackCount && Number(it.trackCount) === localProfile.trackCount) s += 60;
              if (localProfile && localProfile.year && extractYearInt(it.releaseDate) === localProfile.year) s += 25;
              const prev = picked.get(it.collectionId);
              if (!prev || s > prev.s) picked.set(it.collectionId, { colId: it.collectionId, cc, s });
            }
          } catch (_) {}
        })
      );
      if (picked.size) break;
    }

    const ordered = Array.from(picked.values()).sort((a, b) => b.s - a.s).slice(0, 2);
    const fetched = await Promise.all(
      ordered.map((item) => fetchAppleMusicAlbumDetail(item.colId, item.cc).catch(() => null))
    );
    return fetched.filter(Boolean).map((det) => tagCandidateNotePrefix(det, "曲目反查"));
  }

  async function rescueDeezerByTrack(album, artist, trackQueries, localProfile = null) {
    const hasArtist = !!(artist && artist.trim());
    const preferEnglish = !hasCjkChars(`${artist || ""} ${album || ""}`);
    const picked = new Map();

    for (const tq of (trackQueries || []).slice(0, 1)) {
      const cleanT = String(tq).replace(/"/g, " ").trim();
      const queries = hasArtist
        ? [`artist:"${String(artist).replace(/"/g, " ").trim()}" track:"${cleanT}"`, `${artist} ${cleanT}`.trim()]
        : [`track:"${cleanT}"`, cleanT];
      const qResponses = await Promise.all(
        queries.map((q) => deezerGet(`/search/track?q=${encodeURIComponent(q)}&limit=15`, preferEnglish).catch(() => null))
      );
      for (const resp of qResponses) {
        if (!resp || resp.status !== 200) continue;
        const sj = safeJsonParse(resp.text);
        if (!sj || sj.error) continue;
        for (const it of sj.data || []) {
          const aid = String((it.album && it.album.id) || "");
          if (!aid || !it.title) continue;
          if (!trackTitleMatchesQuery(tq, it.title)) continue;
          const artName = String((it.artist && it.artist.name) || "").trim();
          const albName = String((it.album && it.album.title) || "").trim();
          const artSc = hasArtist ? scoreArtistMatch(artist, artName, albName) : { ok: true, score: 100 };
          if (hasArtist && artSc.score < 65) continue;
          const albSc = scoreAlbumMatch(album, albName, artist);
          const s = artSc.score + albSc.score;
          const prev = picked.get(aid);
          if (!prev || s > prev.s) picked.set(aid, { aid, s });
        }
        if (picked.size) break;
      }
      if (picked.size) break;
    }

    const ordered = Array.from(picked.values()).sort((a, b) => b.s - a.s).slice(0, 2);
    const fetched = await Promise.all(
      ordered.map((item) => fetchDeezerAlbumDetail(item.aid, preferEnglish, "曲目反查").catch(() => null))
    );
    return fetched.filter(Boolean);
  }

  async function rescueSpotifyByTrack(album, artist, trackQueries, cid, csec, localProfile = null) {
    if (!cid || !csec) return [];
    const hasArtist = !!(artist && artist.trim());
    const token = await getSpotifyToken(cid, csec).catch(() => null);
    if (!token) return [];
    const headers = { Authorization: `Bearer ${token}` };
    const picked = new Map();

    for (const tq of (trackQueries || []).slice(0, 1)) {
      const cleanT = String(tq).replace(/"/g, " ").trim();
      const q = `track:"${cleanT}"` + (hasArtist ? ` artist:"${String(artist).replace(/"/g, " ").trim()}"` : "");
      try {
        const resp = await gmRequest(`https://api.spotify.com/v1/search?q=${encodeURIComponent(q)}&type=track&limit=15`, { headers });
        if (resp.status !== 200) continue;
        const items = ((((safeJsonParse(resp.text) || {}).tracks || {}).items) || []).slice();
        for (const it of items) {
          const alb = it && it.album;
          if (!alb || !alb.id || !it.name) continue;
          if (!trackTitleMatchesQuery(tq, it.name)) continue;
          const artStr = (it.artists || alb.artists || []).map((a) => a.name).filter(Boolean).join(", ");
          const artSc = hasArtist ? scoreArtistMatch(artist, artStr, alb.name) : { ok: true, score: 100 };
          if (hasArtist && artSc.score < 65) continue;
          const albSc = scoreAlbumMatch(album, alb.name || "", artist);
          let s = artSc.score + albSc.score;
          if (localProfile && localProfile.trackCount && Number(alb.total_tracks) === localProfile.trackCount) s += 60;
          const prev = picked.get(alb.id);
          if (!prev || s > prev.s) picked.set(alb.id, { aid: alb.id, s });
        }
        if (picked.size) break;
      } catch (_) {}
    }

    const ordered = Array.from(picked.values()).sort((a, b) => b.s - a.s).slice(0, 1);
    const out = [];
    for (const item of ordered) {
      try {
        const dr = await gmRequest(`https://api.spotify.com/v1/albums/${item.aid}`, { headers });
        if (dr.status !== 200) continue;
        const d = safeJsonParse(dr.text);
        if (d) out.push(tagCandidateNotePrefix(parseSpotifyApiAlbum(d, item.aid), "曲目反查"));
      } catch (_) {}
    }
    return out;
  }

  async function rescueYouTubeMusicByTrack(album, artist, trackQueries, localProfile = null) {
    const hasArtist = !!(artist && artist.trim());
    const picked = new Map();
    const runsText = (obj) => ((obj && obj.runs) || []).map((r) => r.text || "").join("").trim();

    for (const tq of (trackQueries || []).slice(0, 1)) {
      const q = hasArtist ? `${artist} ${tq}`.trim() : tq;
      try {
        const resp = await ytmPost(
          "search",
          {
            query: q,
            params: "EgWKAQIIAWoKEAMQBBAJEAoQBQ%3D%3D", // Songs filter
          },
          10000
        );
        if (resp.status !== 200) continue;
        const sj = safeJsonParse(resp.text);
        if (!sj) continue;

        const walk = (n) => {
          if (!n || typeof n !== "object") return;
          if (n.musicResponsiveListItemRenderer) {
            const r = n.musicResponsiveListItemRenderer;
            const tTitle = runsText(
              r.flexColumns &&
                r.flexColumns[0] &&
                r.flexColumns[0].musicResponsiveListItemFlexColumnRenderer &&
                r.flexColumns[0].musicResponsiveListItemFlexColumnRenderer.text
            );
            const tSub = runsText(
              r.flexColumns &&
                r.flexColumns[1] &&
                r.flexColumns[1].musicResponsiveListItemFlexColumnRenderer &&
                r.flexColumns[1].musicResponsiveListItemFlexColumnRenderer.text
            );
            if (tTitle && trackTitleMatchesQuery(tq, tTitle)) {
              // Find linked album browseId (MPREb_...) in flexColumns runs
              let albBid = null;
              let albName = "";
              for (const fc of r.flexColumns || []) {
                const runs = (fc && fc.musicResponsiveListItemFlexColumnRenderer && fc.musicResponsiveListItemFlexColumnRenderer.text && fc.musicResponsiveListItemFlexColumnRenderer.text.runs) || [];
                for (const run of runs) {
                  const bid = run && run.navigationEndpoint && run.navigationEndpoint.browseEndpoint && run.navigationEndpoint.browseEndpoint.browseId;
                  if (typeof bid === "string" && bid.startsWith("MPREb_")) {
                    albBid = bid;
                    albName = String(run.text || "").trim();
                    break;
                  }
                }
                if (albBid) break;
              }
              if (albBid) {
                const subParts = tSub.split(/\s*[•·]\s*/).map((s) => s.trim()).filter(Boolean);
                const tArt = subParts[0] || "";
                const artSc = hasArtist ? scoreArtistMatch(artist, tArt, albName) : { ok: true, score: 100 };
                if (!hasArtist || artSc.score >= 65) {
                  const albSc = scoreAlbumMatch(album, albName, artist);
                  const s = artSc.score + albSc.score;
                  const prev = picked.get(albBid);
                  if (!prev || s > prev.s) picked.set(albBid, { bid: albBid, s });
                }
              }
            }
          }
          for (const v of Object.values(n)) walk(v);
        };
        walk(sj);
        if (picked.size) break;
      } catch (_) {}
    }

    const ordered = Array.from(picked.values()).sort((a, b) => b.s - a.s).slice(0, 1);
    const out = [];
    for (const item of ordered) {
      const det = await fetchYouTubeMusicAlbumDetail(item.bid);
      if (det) out.push(tagCandidateNotePrefix(det, "曲目反查"));
    }
    return out;
  }

  async function rescueDiscogsByTrack(album, artist, trackQueries, token, localProfile = null) {
    if (!token || !token.trim()) return [];
    const headers = {
      "User-Agent": `NCMAlbumUploadHelper/${SCRIPT_VERSION}`,
      Authorization: `Discogs token=${token.trim()}`,
    };
    const picked = [];
    const seen = new Set();

    for (const tq of (trackQueries || []).slice(0, 1)) {
      const qs = new URLSearchParams({ type: "release", track: tq, per_page: "10" });
      if (artist) qs.set("artist", artist);
      try {
        const resp = await discogsGet(`https://api.discogs.com/database/search?${qs.toString()}`, headers, 1, true);
        if (!resp || resp.status !== 200) continue;
        const items = (safeJsonParse(resp.text) || {}).results || [];
        for (const it of items) {
          if (!it || !it.id || isDiscogsReleaseBlocked(it.id) || seen.has(Number(it.id))) continue;
          const sc = scoreDiscogsSearchItem(it, album, artist, localProfile);
          if (artist && sc.artistScore < 65) continue;
          seen.add(Number(it.id));
          picked.push({ id: Number(it.id), score: sc.totalScore + (sc.accepted ? 40 : 0) });
        }
        if (picked.length) break;
      } catch (_) {}
    }

    picked.sort((a, b) => b.score - a.score);
    const out = [];
    for (const item of picked.slice(0, 2)) {
      const det = await fetchDiscogsReleaseDetail(item.id, headers, out.length === 0, "曲目反查");
      if (det) out.push(det);
    }
    return out;
  }

  function partitionCandidatesByRelevance(candidates, album, artist, localFiles = [], consensus = null) {
    const list = Array.isArray(candidates) ? candidates : [];
    if (!list.length) return { primary: [], filtered: [] };
    const hasArtist = !!(artist && String(artist).trim() && !/^(various|various artists|va)$/i.test(String(artist).trim()));
    const hasLocal = Array.isArray(localFiles) && localFiles.length > 0;

    // Ensure every candidate has a fresh query score
    const scored = list.map((c) => {
      const sc = scoreFetchedCandidateMeta(c, album, artist, null);
      c._query_score = sc;
      return { cand: c, sc };
    });

    const primary = [];
    const filtered = [];

    if (hasLocal) {
      let bestRate = 0;
      for (const { cand } of scored) {
        const r = cand._local_eval && cand._local_eval.valid ? Number(cand._local_eval.contentMatchRate || 0) : 0;
        if (r > bestRate) bestRate = r;
      }
      if (bestRate >= 65) {
        for (const { cand, sc } of scored) {
          if (cand._manual_restored) {
            delete cand._filter_reason;
            primary.push(cand);
            continue;
          }
          const ev = cand._local_eval;
          const rate = ev && ev.valid ? Number(ev.contentMatchRate || 0) : 0;
          if (ev && ev.valid && rate < 25) {
            cand._filter_reason = `本地曲目匹配度过低 (${rate}%)`;
            filtered.push(cand);
          } else if (ev && ev.valid && rate < 45 && hasArtist && sc.artistScore < 50) {
            cand._filter_reason = `艺人不一致且匹配偏低 (${rate}%)`;
            filtered.push(cand);
          } else {
            delete cand._filter_reason;
            primary.push(cand);
          }
        }
      } else {
        for (const { cand } of scored) {
          delete cand._filter_reason;
          primary.push(cand);
        }
      }
    } else {
      const strongAnchors = scored.filter(({ sc }) => sc.artistScore >= 85 && sc.albumScore >= 85);
      if (strongAnchors.length > 0) {
        const allAnchorsMultiTrack =
          strongAnchors.every(({ cand }) => Array.isArray(cand.tracks) && cand.tracks.length >= 5);
        for (const { cand, sc } of scored) {
          if (cand._manual_restored) {
            delete cand._filter_reason;
            primary.push(cand);
            continue;
          }
          const tc = Array.isArray(cand.tracks) ? cand.tracks.length : 0;
          if (hasArtist && !cand.is_various_artists && sc.artistScore < 50) {
            cand._filter_reason = "艺人名称不一致";
            filtered.push(cand);
          } else if (sc.albumScore < 55) {
            cand._filter_reason = "专辑名称相关度偏低";
            filtered.push(cand);
          } else if (allAnchorsMultiTrack && tc > 0 && tc <= 1 && sc.albumScore < 90) {
            cand._filter_reason = "疑似无关单曲条目";
            filtered.push(cand);
          } else {
            delete cand._filter_reason;
            primary.push(cand);
          }
        }
      } else {
        for (const { cand } of scored) {
          delete cand._filter_reason;
          primary.push(cand);
        }
      }
    }

    // Safety net: never hide every single candidate
    if (!primary.length) {
      return {
        primary: list.map((c) => {
          delete c._filter_reason;
          return c;
        }),
        filtered: [],
      };
    }
    return { primary, filtered };
  }

  async function retrySinglePlatform(platform, album, artist, settings, localContext = null, rescueHints = null) {
    const localProfile = localContext && localContext.profile ? localContext.profile : null;
    const hasLocal = !!(localContext && localContext.files && localContext.files.length);
    const trackMode = (localContext && localContext.trackNumberMode) || (settings && settings.track_number_mode) || "per_disc";
    let res;
    if (platform === "Discogs") res = await searchDiscogs(album, artist, settings.discogs_token, 3, localContext);
    else if (platform === "Bandcamp") res = await searchBandcamp(album, artist, 2, localProfile);
    else if (platform === "Spotify") res = await searchSpotify(album, artist, settings.spotify_client_id, settings.spotify_client_secret, 2, localProfile);
    else if (platform === "YouTube Music") res = await searchYouTubeMusic(album, artist, 2, localProfile);
    else if (platform === "Apple Music") res = await searchAppleMusic(album, artist, 2, localProfile);
    else if (platform === "Deezer") res = await searchDeezer(album, artist, 2, localProfile);
    else if (platform === "MusicBrainz") res = await searchMusicBrainz(album, artist, 2, localProfile, { isRetry: true });
    else return [[], `未知平台 ${platform}`];

    const items = Array.isArray(res[0]) ? res[0] : [];
    const err = res[1] || null;
    const extraStats = res[2] || null;
    const fatalErr = err && /HTTP 401|HTTP 403|Token/i.test(String(err));
    if (!items.length && !fatalErr) {
      const anchorTracks = (rescueHints && Array.isArray(rescueHints.anchorTracks) ? rescueHints.anchorTracks : []);
      const trackQueries = hasLocal
        ? pickDistinctiveTrackQueries(localContext.files, album, artist, 2)
        : anchorTracks.length
        ? pickDistinctiveTrackQueries(anchorTracks, album, artist, 2)
        : [];
      if (trackQueries.length) {
        let rescued = [];
        try {
          if (platform === "Apple Music") rescued = await rescueAppleMusicByTrack(album, artist, trackQueries, localProfile);
          else if (platform === "Deezer") rescued = await rescueDeezerByTrack(album, artist, trackQueries, localProfile);
          else if (platform === "YouTube Music") rescued = await rescueYouTubeMusicByTrack(album, artist, trackQueries, localProfile);
          else if (platform === "Spotify") {
            rescued = await rescueSpotifyByTrack(album, artist, trackQueries, settings.spotify_client_id, settings.spotify_client_secret, localProfile);
          } else if (platform === "Discogs") {
            rescued = await rescueDiscogsByTrack(album, artist, trackQueries, settings.discogs_token, localProfile);
          }
        } catch (_) {}
        const verified = rescued.filter((c) =>
          verifyRescuedCandidate(c, album, artist, hasLocal ? localContext.files : [], trackMode, { anchorTracks })
        );
        if (verified.length) {
          return extraStats !== null ? [verified, null, extraStats] : [verified, null];
        }
      }
    }
    return res;
  }

  async function aggregateMetadata(album, artist, settings, localContext = null) {
    const tSearchStart = Date.now();
    const query = `${artist} ${album}`.trim();
    const rymUrl = `https://rateyourmusic.com/search?searchterm=${encodeURIComponent(query)}`;
    const bcUrl = `https://bandcamp.com/search?q=${encodeURIComponent(query)}`;
    const ytmUrl = `https://music.youtube.com/search?q=${encodeURIComponent(query)}`;
    const amUrl = `https://music.apple.com/us/search?term=${encodeURIComponent(query)}`;

    const hasSpotifyKey = !!(settings.spotify_client_id && settings.spotify_client_secret);
    const hasDiscogsToken = !!(settings.discogs_token && settings.discogs_token.trim());
    const hasLocal = !!(localContext && localContext.files && localContext.files.length);
    const localProfile = hasLocal ? localContext.profile || buildLocalAudioProfile(localContext.files) : null;
    const trackMode = (localContext && localContext.trackNumberMode) || settings.track_number_mode || "per_disc";
    const priorityOrder = normalizeSourcePriority(settings.source_priority);
    const onPlatformUpdate = localContext && typeof localContext.onPlatformUpdate === "function" ? localContext.onPlatformUpdate : null;
    const onProgress = localContext && typeof localContext.onProgress === "function" ? localContext.onProgress : null;
    const isStillActive = () => !(localContext && typeof localContext.isStillActive === "function" && !localContext.isStillActive());

    const platformItems = {
      Discogs: [],
      Bandcamp: [],
      Spotify: [],
      "YouTube Music": [],
      "Apple Music": [],
      Deezer: [],
      MusicBrainz: [],
    };
    const platformErrs = {
      Discogs: null,
      Bandcamp: null,
      Spotify: null,
      "YouTube Music": null,
      "Apple Music": null,
      Deezer: null,
      MusicBrainz: null,
    };
    const platformDone = {
      Discogs: !hasDiscogsToken,
      Bandcamp: false,
      Spotify: !hasSpotifyKey,
      "YouTube Music": false,
      "Apple Music": false,
      Deezer: false,
      MusicBrainz: false,
    };
    const platformElapsed = {};
    let discogsProbeStats = null;
    let spLinkedViaMb = false;
    const earlyLocalTrackQueries = hasLocal ? pickDistinctiveTrackQueries(localContext.files, album, artist, 2) : [];
    const earlyTrackRescueJobs = [];
    const earlyTrackRescuedPlatforms = new Set();
    const earlyBcProbeJobs = [];

    const activePlatforms = priorityOrder.filter((p) => !platformDone[p]);
    const totalActive = Math.max(1, activePlatforms.length);
    let stage1DoneCount = 0;

    const buildSnapshot = (isFinal, phase = "stage1", progressPct = 10, statusText = "") => {
      const rawCandidates = [];
      const errors = [];
      for (const p of priorityOrder) {
        const items = platformItems[p] || [];
        rawCandidates.push(...items);
        if (platformErrs[p]) errors.push(platformErrs[p]);
      }

      if (hasLocal) {
        for (const c of rawCandidates) {
          if (c && !c._local_eval) {
            c._local_eval = evaluateCandidateAgainstLocal(c, localContext.files, trackMode);
          }
        }
      }

      annotateCandidatesLabelTrust(rawCandidates);
      sortCandidatesByPriority(rawCandidates, priorityOrder);
      if (hasLocal && rawCandidates.length) {
        pickBestCandidateForLocal(rawCandidates, localContext.files, priorityOrder, trackMode);
      }

      let candidates = rawCandidates;
      let filteredCandidates = [];
      if (isFinal) {
        const finalConsensus = buildCrossPlatformConsensus(rawCandidates, album, artist, localProfile);
        const part = partitionCandidatesByRelevance(
          rawCandidates,
          album,
          artist,
          hasLocal ? localContext.files : [],
          finalConsensus
        );
        candidates = part.primary;
        filteredCandidates = part.filtered;
        annotateCandidatesLabelTrust(candidates);
        sortCandidatesByPriority(candidates, priorityOrder);
      }

      let bestLocalMatch = null;
      if (hasLocal && candidates.length) {
        bestLocalMatch = pickBestCandidateForLocal(candidates, localContext.files, priorityOrder, trackMode);
        if (isFinal) {
          for (let i = candidates.length - 1; i >= 0; i--) {
            if (candidates[i]._discogs_extra_best && !candidates[i]._is_best_local_match) {
              candidates.splice(i, 1);
            }
          }
          if (bestLocalMatch && bestLocalMatch.bestCandidate) {
            bestLocalMatch.bestIdx = candidates.indexOf(bestLocalMatch.bestCandidate);
          }
        }
      }

      const primaryCountByPlat = {};
      for (const c of candidates) {
        primaryCountByPlat[c.platform] = (primaryCountByPlat[c.platform] || 0) + 1;
      }
      const filteredCountByPlat = {};
      for (const c of filteredCandidates) {
        filteredCountByPlat[c.platform] = (filteredCountByPlat[c.platform] || 0) + 1;
      }

      const platformStatuses = priorityOrder.map((p) => {
        const cnt = primaryCountByPlat[p] || 0;
        const fCnt = filteredCountByPlat[p] || 0;
        const err = platformErrs[p] || null;
        const isUnconfigured =
          (p === "Discogs" && !hasDiscogsToken) || (p === "Spotify" && !hasSpotifyKey && !spLinkedViaMb && cnt === 0);
        if (isUnconfigured) {
          return {
            platform: p,
            state: "unconfigured",
            count: 0,
            message: p === "Discogs" ? "需填免费 Token（点击配置）" : "未配 API（支持直链）",
          };
        }
        if (!isFinal && !platformDone[p]) {
          return { platform: p, state: "loading", count: cnt, message: "检索中..." };
        }
        const elapsedMs = typeof platformElapsed[p] === "number" ? platformElapsed[p] : null;
        if (err && !cnt) {
          return { platform: p, state: "error", count: 0, message: err, elapsed_ms: elapsedMs };
        }
        if (cnt > 0) {
          return { platform: p, state: "ok", count: cnt, message: `${cnt} 条`, elapsed_ms: elapsedMs };
        }
        return {
          platform: p,
          state: "empty",
          count: 0,
          message: fCnt > 0 ? "0 条 (已过滤)" : "0 条",
          elapsed_ms: elapsedMs,
        };
      });

      const anchorCand =
        (bestLocalMatch && bestLocalMatch.bestCandidate && !bestLocalMatch.bestEval.isLowConfidence
          ? candidates.find((c) => c._local_eval && c._local_eval.valid && !c._local_eval.isLowConfidence) || bestLocalMatch.bestCandidate
          : candidates[0]) || null;
      const dateRes = anchorCand ? resolveReleaseDate(anchorCand, candidates, priorityOrder) : null;
      const recSources = chooseRecommendedSources(candidates, priorityOrder);
      const covers = [];
      const seenCov = new Set();
      candidates.forEach((c, i) => {
        if (!c.cover_url || seenCov.has(c.cover_url)) return;
        seenCov.add(c.cover_url);
        const item = buildCoverItemFromCandidate(c, i);
        if (item) covers.push(item);
      });

      return {
        query,
        query_album: album,
        query_artist: artist,
        rym_search_url: rymUrl,
        bc_search_url: bcUrl,
        ytm_search_url: ytmUrl,
        am_search_url: amUrl,
        candidates,
        filtered_candidates: filteredCandidates,
        date_resolution: dateRes,
        recommended_sources: recSources,
        covers,
        errors,
        platform_statuses: platformStatuses,
        discogs_probe_stats: discogsProbeStats,
        best_local_match: bestLocalMatch,
        phase,
        progress_pct: progressPct,
        status_text: statusText,
        elapsed_ms: Date.now() - tSearchStart,
      };
    };

    const emitPartial = (phase, pct, statusText) => {
      if (!onPlatformUpdate || !isStillActive()) return;
      try {
        onPlatformUpdate(buildSnapshot(false, phase, pct, statusText));
      } catch (_) {}
    };

    // Immediate initial progress & loading pills
    emitPartial(
      "stage1",
      8,
      hasLocal
        ? `正在并发检索全平台（0/${totalActive} 完成），并结合本地 ${localProfile.trackCount} 首音频比对 Discogs 多版本...`
        : `正在并发检索全平台（0/${totalActive} 完成）...`
    );

    // Early zero-auth Spotify rescue promise triggered the moment MusicBrainz finishes during Stage 1
    let earlyMbSpotifyJob = null;

    const wrapStage1 = (plat, promiseFactory) => {
      const tPlatStart = Date.now();
      return Promise.resolve()
        .then(promiseFactory)
        .catch((e) => [[], `${plat} 查询异常: ${e && e.message ? e.message : String(e)}`, null])
        .then((res) => {
          const items = Array.isArray(res && res[0]) ? res[0].slice() : [];
          const err = (res && res[1]) || null;
          if (plat === "Discogs" && Array.isArray(res) && res[2]) {
            discogsProbeStats = res[2];
          }
          platformItems[plat] = items;
          platformErrs[plat] = err;
          platformDone[plat] = true;
          platformElapsed[plat] = Date.now() - tPlatStart;
          stage1DoneCount += 1;

          // Overlap Bandcamp account type probe immediately while slower Stage 1 platforms finish!
          if (plat === "Bandcamp" && items.length && isStillActive()) {
            earlyBcProbeJobs.push(probeBandcampAccountTypes(items).catch(() => {}));
          }

          // When local audio tracks are pre-imported, overlap track-title rescue for missed streaming platforms immediately inside Stage 1!
          const isHardErrNow = /HTTP 401|HTTP 403|超时|timeout|网络错误|Token/i.test(String(err || ""));
          if (hasLocal && earlyLocalTrackQueries.length && !items.length && !isHardErrNow && isStillActive()) {
            const earlyRescuers = {
              "Apple Music": () => rescueAppleMusicByTrack(album, artist, earlyLocalTrackQueries, localProfile),
              Deezer: () => rescueDeezerByTrack(album, artist, earlyLocalTrackQueries, localProfile),
              "YouTube Music": () => rescueYouTubeMusicByTrack(album, artist, earlyLocalTrackQueries, localProfile),
              Spotify: hasSpotifyKey
                ? () =>
                    rescueSpotifyByTrack(
                      album,
                      artist,
                      earlyLocalTrackQueries,
                      settings.spotify_client_id,
                      settings.spotify_client_secret,
                      localProfile
                    )
                : null,
            };
            const fn = earlyRescuers[plat];
            if (fn && !earlyTrackRescuedPlatforms.has(plat)) {
              earlyTrackRescuedPlatforms.add(plat);
              earlyTrackRescueJobs.push(
                (async () => {
                  try {
                    const rescuedList = await fn();
                    for (const cand of rescuedList || []) {
                      if (!cand) continue;
                      if (verifyRescuedCandidate(cand, album, artist, localContext.files, trackMode, null)) {
                        const dup = platformItems[plat].some((x) => x && x.platform_id === cand.platform_id);
                        if (!dup) platformItems[plat].unshift(cand);
                      }
                    }
                  } catch (_) {}
                })()
              );
            }
          }

          // If MusicBrainz returned a linked Spotify album URL and Spotify API is unconfigured, kick off zero-auth fetch right now in parallel!
          if (plat === "MusicBrainz" && !hasSpotifyKey && items.length && !earlyMbSpotifyJob) {
            const spUrl = items.map((c) => c && c._linked_urls && c._linked_urls.spotify).find(Boolean);
            if (spUrl) {
              earlyMbSpotifyJob = fetchSpotifyByUrl(spUrl, "", "", "MB关联")
                .then((fetched) => {
                  const cand = Array.isArray(fetched) ? fetched[0] : fetched;
                  if (!cand) return;
                  tagCandidateNotePrefix(cand, "MB关联");
                  if (verifyRescuedCandidate(cand, album, artist, hasLocal ? localContext.files : [], trackMode, null)) {
                    const dup = platformItems.Spotify.some((x) => x && x.platform_id === cand.platform_id);
                    if (!dup) {
                      platformItems.Spotify.unshift(cand);
                      spLinkedViaMb = true;
                    }
                  }
                })
                .catch(() => {});
            }
          }

          const pct = Math.min(80, Math.round(8 + (stage1DoneCount / totalActive) * 72));
          const waitingList = activePlatforms.filter((p) => !platformDone[p]);
          const msg = waitingList.length
            ? `已返回 ${stage1DoneCount}/${totalActive} 个平台，正在等待 ${waitingList.join(" / ")}...`
            : `全平台首轮检索完成（${totalActive}/${totalActive}），正在核对关联与补救...`;
          emitPartial("stage1", pct, msg);
          return res;
        });
    };

    // === Stage 1: Concurrent 7-platform search with per-platform streaming updates ===
    const stage1Tasks = [];
    if (hasDiscogsToken) {
      stage1Tasks.push(
        wrapStage1("Discogs", () =>
          searchDiscogs(
            album,
            artist,
            settings.discogs_token,
            3,
            hasLocal
              ? {
                  ...localContext,
                  profile: localProfile,
                  onProgress: (msg) => {
                    const pct = Math.min(78, Math.round(8 + (stage1DoneCount / totalActive) * 70 + 3));
                    if (onProgress) onProgress(msg, pct);
                  },
                }
              : null
          )
        )
      );
    }
    stage1Tasks.push(wrapStage1("Bandcamp", () => searchBandcamp(album, artist, 2, localProfile)));
    if (hasSpotifyKey) {
      stage1Tasks.push(
        wrapStage1("Spotify", () =>
          searchSpotify(album, artist, settings.spotify_client_id, settings.spotify_client_secret, 2, localProfile)
        )
      );
    }
    stage1Tasks.push(wrapStage1("YouTube Music", () => searchYouTubeMusic(album, artist, 2, localProfile)));
    stage1Tasks.push(wrapStage1("Apple Music", () => searchAppleMusic(album, artist, 2, localProfile)));
    stage1Tasks.push(wrapStage1("Deezer", () => searchDeezer(album, artist, 2, localProfile)));
    stage1Tasks.push(wrapStage1("MusicBrainz", () => searchMusicBrainz(album, artist, 2, localProfile)));

    await Promise.all(stage1Tasks);
    const earlyOverlaps = [];
    if (earlyMbSpotifyJob) earlyOverlaps.push(earlyMbSpotifyJob);
    if (earlyTrackRescueJobs.length) earlyOverlaps.push(Promise.all(earlyTrackRescueJobs));
    if (earlyBcProbeJobs.length) earlyOverlaps.push(Promise.all(earlyBcProbeJobs));
    if (earlyOverlaps.length && isStillActive()) {
      await Promise.race([Promise.all(earlyOverlaps), sleep(2500)]);
    }

    // Evaluate Stage 1 candidates against local files (if present) so consensus & rescue know which platforms truly hit!
    const allStage1 = Object.values(platformItems).flat();
    if (hasLocal) {
      for (const c of allStage1) {
        if (c && !c._local_eval) {
          c._local_eval = evaluateCandidateAgainstLocal(c, localContext.files, trackMode);
        }
      }
    }

    const consensus = buildCrossPlatformConsensus(allStage1, album, artist, localProfile);
    const hasTrustedHit = (plat) => {
      const arr = platformItems[plat] || [];
      if (!arr.length) return false;
      if (hasLocal) {
        return arr.some((c) => c && c._local_eval && c._local_eval.valid && c._local_eval.contentMatchRate >= 45);
      }
      return arr.some((c) => {
        const sc = c && (c._query_score || scoreFetchedCandidateMeta(c, album, artist, localProfile));
        return sc && sc.accepted && sc.artistScore >= 65;
      });
    };
    const isHardPlatformFailure = (plat) => /HTTP 401|HTTP 403|超时|timeout|网络错误|Token/i.test(String(platformErrs[plat] || ""));

    // === Stage 2A: Cross-platform MusicBrainz url-rels direct link rescue ===
    const mbUrlJobs = [];
    const linked = consensus.mbLinkedUrls || {};
    const queueMbLink = (plat, url, fetcher) => {
      if (!url || hasTrustedHit(plat)) return;
      mbUrlJobs.push(
        (async () => {
          try {
            const fetched = await fetcher(url);
            const cand = Array.isArray(fetched) ? fetched[0] : fetched;
            if (!cand) return;
            tagCandidateNotePrefix(cand, "MB关联");
            if (verifyRescuedCandidate(cand, album, artist, hasLocal ? localContext.files : [], trackMode, consensus)) {
              const dup = platformItems[plat].some((x) => x && x.platform_id === cand.platform_id);
              if (!dup) {
                platformItems[plat].unshift(cand);
                if (plat === "Spotify") spLinkedViaMb = true;
              }
            }
          } catch (_) {}
        })()
      );
    };

    if (linked.spotify && (!hasSpotifyKey || !hasTrustedHit("Spotify")) && !spLinkedViaMb) {
      queueMbLink("Spotify", linked.spotify, (u) =>
        fetchSpotifyByUrl(u, hasSpotifyKey ? settings.spotify_client_id : "", hasSpotifyKey ? settings.spotify_client_secret : "", "MB关联")
      );
    }
    if (linked.discogs && hasDiscogsToken) {
      queueMbLink("Discogs", linked.discogs, (u) => fetchDiscogsByUrl(u, settings.discogs_token));
    }
    if (linked.bandcamp) {
      queueMbLink("Bandcamp", linked.bandcamp, (u) => fetchBandcampByUrl(u));
    }
    if (linked.appleMusic) {
      queueMbLink("Apple Music", linked.appleMusic, (u) => fetchAppleMusicByUrl(u));
    }
    if (linked.deezer && !isHardPlatformFailure("Deezer")) {
      queueMbLink("Deezer", linked.deezer, (u) => fetchDeezerByUrl(u));
    }
    if (linked.youtubeMusic) {
      queueMbLink("YouTube Music", linked.youtubeMusic, (u) => fetchYouTubeMusicByUrl(u));
    }
    if (mbUrlJobs.length && isStillActive()) {
      emitPartial("stage2a", 86, "正在按 MusicBrainz 关联外链补全未命中平台...");
      await Promise.race([Promise.all(mbUrlJobs), sleep(3500)]);
    }

    // === Stage 2B: Distinctive Track-Title Reverse Lookup for still-missed platforms (with 3.5s soft budget) ===
    const trackQueries = hasLocal
      ? earlyLocalTrackQueries
      : consensus.anchorTracks.length
      ? pickDistinctiveTrackQueries(consensus.anchorTracks, album, artist, 2)
      : [];

    if (trackQueries.length && isStillActive()) {
      const trackJobs = [];
      const queueTrackRescue = (plat, fn) => {
        if (hasTrustedHit(plat) || isHardPlatformFailure(plat) || earlyTrackRescuedPlatforms.has(plat)) return;
        trackJobs.push(
          (async () => {
            try {
              const rescuedList = await fn();
              for (const cand of rescuedList || []) {
                if (!cand) continue;
                if (verifyRescuedCandidate(cand, album, artist, hasLocal ? localContext.files : [], trackMode, consensus)) {
                  const dup = platformItems[plat].some((x) => x && x.platform_id === cand.platform_id);
                  if (!dup) platformItems[plat].unshift(cand);
                }
              }
            } catch (_) {}
          })()
        );
      };

      if (hasDiscogsToken) {
        queueTrackRescue("Discogs", () => rescueDiscogsByTrack(album, artist, trackQueries, settings.discogs_token, localProfile));
      }
      queueTrackRescue("Apple Music", () => rescueAppleMusicByTrack(album, artist, trackQueries, localProfile));
      queueTrackRescue("Deezer", () => rescueDeezerByTrack(album, artist, trackQueries, localProfile));
      queueTrackRescue("YouTube Music", () => rescueYouTubeMusicByTrack(album, artist, trackQueries, localProfile));
      if (hasSpotifyKey) {
        queueTrackRescue("Spotify", () =>
          rescueSpotifyByTrack(album, artist, trackQueries, settings.spotify_client_id, settings.spotify_client_secret, localProfile)
        );
      }
      if (trackJobs.length) {
        const msg = `正在对未命中平台执行曲目反查补搜（参考曲目「${trackQueries[0]}」）...`;
        if (onProgress) onProgress(msg, 93);
        emitPartial("stage2b", 93, msg);
        await Promise.race([Promise.all(trackJobs), sleep(3500)]);
      }
    }

    const allBeforeFinal = Object.values(platformItems).flat();
    if (allBeforeFinal.some((c) => c && c.platform === "Bandcamp" && c._bc_account_kind === "unknown") && isStillActive()) {
      await Promise.race([probeBandcampAccountTypes(allBeforeFinal), sleep(1200)]);
    }

    return buildSnapshot(true, "done", 100, "");
  }

  async function parseReleaseByUrl(url, settings) {
    const raw = String(url || "").trim();
    const low = raw.toLowerCase();
    let rel = null;
    let err = null;
    if (low.includes("bandcamp.com")) {
      [rel, err] = await fetchBandcampByUrl(raw);
    } else if (low.includes("discogs.com")) {
      [rel, err] = await fetchDiscogsByUrl(raw, settings.discogs_token);
    } else if (low.includes("music.youtube.com") || (low.includes("youtube.com") && low.includes("list=olak5uy_"))) {
      [rel, err] = await fetchYouTubeMusicByUrl(raw);
    } else if (low.includes("music.apple.com") || low.includes("itunes.apple.com")) {
      [rel, err] = await fetchAppleMusicByUrl(raw);
    } else if (low.includes("deezer.com")) {
      [rel, err] = await fetchDeezerByUrl(raw);
    } else if (low.includes("musicbrainz.org")) {
      [rel, err] = await fetchMusicBrainzByUrl(raw);
    } else if (low.includes("spotify.com")) {
      [rel, err] = await fetchSpotifyByUrl(raw, settings.spotify_client_id, settings.spotify_client_secret);
    } else {
      return [null, null, "暂不支持该站点链接，目前支持 Discogs / Bandcamp / Spotify / YouTube Music / Apple Music / Deezer / MusicBrainz"];
    }
    if (err || !rel) return [null, null, err || "未能解析到专辑信息"];
    const cover = buildCoverItemFromCandidate(rel, "url");
    return [rel, cover, null];
  }

  // =========================================================================
  // 5. NetEase Artist Search (Same-Origin Fast Fetch + Adaptive Batch + Two-Stage Pipeline)
  // =========================================================================
  const NCM_ARTIST_MAX_RESULTS = 200;
  const NCM_ARTIST_PAGE_SIZE = 20;
  const NCM_ARTIST_SOFT_BUDGET_MS = 1600;
  const NCM_ARTIST_SEARCH_CACHE_MAX = 80;

  async function ncmApiFetchJson(path, opts = {}) {
    if (opts.signal && opts.signal.aborted) return null;
    const timeoutMs = opts.timeout || 10000;
    const method = opts.method || "GET";
    const canSameOriginFetch =
      typeof fetch === "function" &&
      typeof location === "object" &&
      location &&
      /(^|\.)music\.163\.com$/i.test(String(location.hostname || ""));

    if (canSameOriginFetch) {
      let ctrl = null;
      let timer = null;
      let onExternalAbort = null;
      try {
        if (typeof AbortController === "function") {
          ctrl = new AbortController();
          timer = setTimeout(() => ctrl.abort(), timeoutMs);
          if (opts.signal) {
            onExternalAbort = () => ctrl.abort();
            if (opts.signal.aborted) ctrl.abort();
            else opts.signal.addEventListener("abort", onExternalAbort, { once: true });
          }
        }
        const fResp = await fetch(path, {
          method,
          headers: opts.headers || {},
          body: opts.data,
          credentials: "omit",
          signal: ctrl ? ctrl.signal : undefined,
        });
        if (fResp.ok) {
          const parsed = safeJsonParse(await fResp.text());
          if (parsed && (!parsed.code || parsed.code === 200)) return parsed;
        }
      } catch (_) {
        if (opts.signal && opts.signal.aborted) return null;
      } finally {
        if (timer) clearTimeout(timer);
        if (opts.signal && onExternalAbort) {
          try { opts.signal.removeEventListener("abort", onExternalAbort); } catch (_) {}
        }
      }
      if (opts.signal && opts.signal.aborted) return null;
    }

    // Fallback: GM_xmlhttpRequest (for non-same-origin contexts or if native fetch failed)
    const fullUrl = `https://music.163.com${path}`;
    try {
      const resp = await gmRequest(fullUrl, {
        method,
        anonymous: true,
        headers: {
          Referer: "https://music.163.com/",
          Cookie: "appver=2.0.2",
          ...(opts.headers || {}),
        },
        data: opts.data,
        timeout: timeoutMs,
      });
      if (opts.signal && opts.signal.aborted) return null;
      if (resp.status === 200) {
        const parsed = safeJsonParse(resp.text);
        if (parsed && (!parsed.code || parsed.code === 200)) return parsed;
      }
    } catch (_) {}

    // Final fallback: credentialed same-origin fetch if both anonymous paths failed
    if (canSameOriginFetch && !(opts.signal && opts.signal.aborted)) {
      try {
        const fResp = await fetch(path, {
          method,
          headers: opts.headers || {},
          body: opts.data,
          credentials: "include",
        });
        if (fResp.ok) {
          const parsed = safeJsonParse(await fResp.text());
          if (parsed && (!parsed.code || parsed.code === 200)) return parsed;
        }
      } catch (_) {}
    }
    return null;
  }

  const NCM_ARTIST_SEARCH_CACHE = new Map();
  const NCM_ARTIST_ALBUM_EP_CACHE = new Map();
  const NCM_ALBUM_SUBCOUNT_CACHE = new Map();

  function setNcmSearchCache(key, value) {
    if (!key) return;
    if (NCM_ARTIST_SEARCH_CACHE.has(key)) NCM_ARTIST_SEARCH_CACHE.delete(key);
    else if (NCM_ARTIST_SEARCH_CACHE.size >= NCM_ARTIST_SEARCH_CACHE_MAX) {
      const oldest = NCM_ARTIST_SEARCH_CACHE.keys().next().value;
      if (oldest !== undefined) NCM_ARTIST_SEARCH_CACHE.delete(oldest);
    }
    NCM_ARTIST_SEARCH_CACHE.set(key, value);
  }

  function extractNcmPublishYear(publishTime) {
    if (publishTime === null || publishTime === undefined || publishTime === "" || publishTime === 0) return null;
    const n = Number(publishTime);
    if (!Number.isFinite(n) || n === 0) return null;
    // NetEase publishTime uses Beijing Time (UTC+8) midnight; shift +8h before reading UTC year
    const y = new Date(n + 8 * 3600 * 1000).getUTCFullYear();
    return y >= 1900 && y <= 2100 ? y : null;
  }

  function classifyNcmAlbumCategory(item) {
    if (!item) return null;
    const t = String(item.type || "").trim().toLowerCase();
    const sz = parseInt(item.size || 0, 10) || 0;
    if (t === "专辑" || t === "album") return "专辑";
    if (t === "ep") return "EP";
    if (t === "ep/single") return sz >= 3 ? "EP" : "单曲";
    if (t === "single" || t === "单曲") return "单曲";
    // Exclude 精选集 / 合集 / DEMO etc.
    return null;
  }

  function formatNcmWorkDisplay(work) {
    const name = String((work && work.name) || "").trim();
    if (!name) return "";
    const cat = work.category || "";
    if (work.year && cat) return `${name} (${work.year}/${cat})`;
    if (cat) return `${name} (${cat})`;
    return name;
  }

  function countNcmArtistAlbumsAndEps(hotAlbums) {
    let albumCount = 0;
    let epCount = 0;
    for (const item of hotAlbums || []) {
      const cat = classifyNcmAlbumCategory(item);
      if (cat === "专辑") albumCount += 1;
      else if (cat === "EP") epCount += 1;
    }
    return { albumCount, epCount, totalAlbumEp: albumCount + epCount };
  }

  function selectNcmRepresentativeWorks(hotAlbums, subCountMap = null, limit = 3) {
    const albums = [];
    const eps = [];
    const singles = [];
    const getSub = (id) => {
      if (!subCountMap) return -1;
      const key = String(id || "");
      if (subCountMap instanceof Map) return subCountMap.has(key) ? subCountMap.get(key) : -1;
      return Object.prototype.hasOwnProperty.call(subCountMap, key) ? Number(subCountMap[key]) : -1;
    };

    (hotAlbums || []).forEach((item, idx) => {
      const cat = classifyNcmAlbumCategory(item);
      if (!cat) return;
      const name = String(item.name || "").trim();
      if (!name) return;
      const entry = {
        id: String(item.id || ""),
        name,
        category: cat,
        year: extractNcmPublishYear(item.publishTime),
        subCount: getSub(item.id),
        idx,
      };
      if (cat === "专辑") albums.push(entry);
      else if (cat === "EP") eps.push(entry);
      else if (cat === "单曲") singles.push(entry);
    });

    const minYear = (arr) => {
      let best = null;
      for (const x of arr) {
        if (x.year !== null && (best === null || x.year < best)) best = x.year;
      }
      return best;
    };
    const earliestAlbumYear = minYear(albums);
    const earliestWorkYear = minYear([...albums, ...eps, ...singles]);

    const sortBucket = (arr) =>
      arr.slice().sort((a, b) => {
        if (b.subCount !== a.subCount) return b.subCount - a.subCount;
        const ya = a.year ?? 9999;
        const yb = b.year ?? 9999;
        if (ya !== yb) return ya - yb;
        return a.idx - b.idx;
      });

    const chosen = [];
    const seenKey = new Set();
    const takeFrom = (arr) => {
      for (const item of sortBucket(arr)) {
        if (chosen.length >= limit) break;
        const k = `${item.name.toLowerCase()}|${item.category}`;
        if (seenKey.has(k)) continue;
        seenKey.add(k);
        chosen.push(item);
      }
    };

    // Strict priority: 专辑 -> EP (NEVER mix Singles if artist has any 专辑 or EP); fallback to 单曲 only when 0 专辑 & 0 EP
    if (albums.length > 0 || eps.length > 0) {
      takeFrom(albums);
      if (chosen.length < limit) takeFrom(eps);
    } else {
      takeFrom(singles);
    }

    const topSubCount = chosen.reduce((mx, x) => Math.max(mx, x.subCount >= 0 ? x.subCount : 0), 0);
    return {
      albumCount: albums.length,
      epCount: eps.length,
      totalAlbumEp: albums.length + eps.length,
      sampleWorks: chosen.map(formatNcmWorkDisplay).filter(Boolean),
      earliestAlbumYear,
      earliestWorkYear,
      topSubCount,
    };
  }

  function pickSubCountProbeIds(bucket, cap = 10) {
    const valid = (bucket || []).filter((x) => x && x.id);
    if (valid.length <= cap) return valid.map((x) => String(x.id));
    const headN = Math.floor(cap / 2);
    const tailN = cap - headN;
    const picked = [...valid.slice(0, headN), ...valid.slice(valid.length - tailN)];
    return [...new Set(picked.map((x) => String(x.id)))];
  }

  function buildCompactNcmAlbums(hotAlbums) {
    return (hotAlbums || []).map((x) => ({
      id: String((x && x.id) || ""),
      name: String((x && x.name) || "").trim(),
      type: (x && x.type) || "",
      size: parseInt((x && x.size) || 0, 10) || 0,
      publishTime: (x && x.publishTime) || 0,
    }));
  }

  function extractSubCountProbeIdsFromAlbums(allAlbums, workLimit = 3) {
    const albums = [];
    const eps = [];
    const singles = [];
    for (const item of allAlbums || []) {
      const cat = classifyNcmAlbumCategory(item);
      if (cat === "专辑") albums.push(item);
      else if (cat === "EP") eps.push(item);
      else if (cat === "单曲") singles.push(item);
    }
    const probeIds = [];
    if (albums.length > 0 || eps.length > 0) {
      if (albums.length > 1) probeIds.push(...pickSubCountProbeIds(albums, 10));
      if (albums.length < workLimit && eps.length > 1) probeIds.push(...pickSubCountProbeIds(eps, 6));
    } else if (singles.length > 1) {
      probeIds.push(...pickSubCountProbeIds(singles, 6));
    }
    return [...new Set(probeIds)];
  }

  function buildEmptyArtistAlbumProfile() {
    return {
      albumCount: 0,
      epCount: 0,
      totalAlbumEp: 0,
      sampleWorks: [],
      earliestAlbumYear: null,
      earliestWorkYear: null,
      topSubCount: 0,
      hasMore: false,
      ok: true,
      stage: "full",
      _compactAlbums: [],
      _probeIds: [],
    };
  }

  function buildArtistAlbumProfileFromList(hotAlbums, hasMore = false, subCountMap = null, workLimit = 3) {
    const compact = buildCompactNcmAlbums(hotAlbums);
    const probeIds = extractSubCountProbeIdsFromAlbums(compact, workLimit);
    let effectiveSubMap = subCountMap;
    if (!effectiveSubMap && probeIds.length && probeIds.every((id) => NCM_ALBUM_SUBCOUNT_CACHE.has(id))) {
      effectiveSubMap = NCM_ALBUM_SUBCOUNT_CACHE;
    }
    const summary = selectNcmRepresentativeWorks(compact, effectiveSubMap, workLimit);
    const isFull = !probeIds.length || (!!effectiveSubMap && probeIds.every((id) => (effectiveSubMap instanceof Map ? effectiveSubMap.has(id) : Object.prototype.hasOwnProperty.call(effectiveSubMap, id))));
    return {
      ...summary,
      hasMore: !!hasMore,
      ok: true,
      stage: isFull ? "full" : "albums",
      _compactAlbums: compact,
      _probeIds: probeIds,
    };
  }

  async function fetchNcmAlbumSubCounts(albumIds, opts = {}) {
    const unique = [...new Set((albumIds || []).map((id) => String(id || "").trim()).filter(Boolean))];
    const missing = unique.filter((id) => !NCM_ALBUM_SUBCOUNT_CACHE.has(id));
    if (missing.length && !(opts.signal && opts.signal.aborted)) {
      await runWithConcurrency(missing, opts.concurrency || 6, async (id) => {
        if (opts.signal && opts.signal.aborted) return;
        try {
          const dyn = await ncmApiFetchJson(`/api/album/detail/dynamic?id=${id}`, {
            timeout: 4000,
            signal: opts.signal,
          });
          if (opts.signal && opts.signal.aborted) return;
          const sc = dyn && typeof dyn.subCount === "number" ? dyn.subCount : 0;
          NCM_ALBUM_SUBCOUNT_CACHE.set(id, sc);
        } catch (_) {
          if (!(opts.signal && opts.signal.aborted)) NCM_ALBUM_SUBCOUNT_CACHE.set(id, 0);
        }
      });
    }
    const out = new Map();
    for (const id of unique) {
      out.set(id, NCM_ALBUM_SUBCOUNT_CACHE.has(id) ? NCM_ALBUM_SUBCOUNT_CACHE.get(id) : 0);
    }
    return out;
  }

  async function fetchNcmArtistAlbumProfile(artistId, workLimit = 3, opts = {}) {
    const aid = String(artistId || "").trim();
    const failedRes = {
      albumCount: 0,
      epCount: 0,
      totalAlbumEp: 0,
      sampleWorks: [],
      earliestAlbumYear: null,
      earliestWorkYear: null,
      topSubCount: 0,
      hasMore: false,
      ok: false,
      stage: "albums",
      _compactAlbums: [],
      _probeIds: [],
    };
    if (!aid) return failedRes;
    if (NCM_ARTIST_ALBUM_EP_CACHE.has(aid)) {
      const cached = NCM_ARTIST_ALBUM_EP_CACHE.get(aid);
      if (opts.stage1Only || cached.stage === "full" || !cached._probeIds || !cached._probeIds.length) {
        return cached;
      }
      const subMap = await fetchNcmAlbumSubCounts(cached._probeIds, { signal: opts.signal });
      if (opts.signal && opts.signal.aborted) return cached;
      const upgraded = buildArtistAlbumProfileFromList(cached._compactAlbums, cached.hasMore, subMap, workLimit);
      NCM_ARTIST_ALBUM_EP_CACHE.set(aid, upgraded);
      return upgraded;
    }
    if (opts.albumSizeHint === 0) {
      const emptyProf = buildEmptyArtistAlbumProfile();
      NCM_ARTIST_ALBUM_EP_CACHE.set(aid, emptyProf);
      return emptyProf;
    }
    try {
      let allAlbums = [];
      let hasMore = false;
      const hint = Number(opts.albumSizeHint || 0);
      if (hint > 140) {
        const tailOff = Math.max(60, hint - 30);
        const [headData, tailData] = await Promise.all([
          ncmApiFetchJson(`/api/artist/albums/${aid}?limit=60&offset=0`, { timeout: 6000, signal: opts.signal }),
          ncmApiFetchJson(`/api/artist/albums/${aid}?limit=40&offset=${tailOff}`, { timeout: 6000, signal: opts.signal }),
        ]);
        if (opts.signal && opts.signal.aborted) return failedRes;
        if (!headData && !tailData) return failedRes;
        const seenAlb = new Set();
        for (const item of [...((headData && headData.hotAlbums) || []), ...((tailData && tailData.hotAlbums) || [])]) {
          const k = String((item && item.id) || "");
          if (!k || seenAlb.has(k)) continue;
          seenAlb.add(k);
          allAlbums.push(item);
        }
        hasMore = true;
      } else {
        const reqLim = hint > 0 ? Math.min(160, hint + 15) : 160;
        const data1 = await ncmApiFetchJson(`/api/artist/albums/${aid}?limit=${reqLim}&offset=0`, {
          timeout: 6500,
          signal: opts.signal,
        });
        if (!data1 || !Array.isArray(data1.hotAlbums)) return failedRes;
        allAlbums = data1.hotAlbums.slice();
        hasMore = !!data1.more;
      }

      if (opts.stage1Only) {
        const prof1 = buildArtistAlbumProfileFromList(allAlbums, hasMore, null, workLimit);
        NCM_ARTIST_ALBUM_EP_CACHE.set(aid, prof1);
        return prof1;
      }
      const probeIds = extractSubCountProbeIdsFromAlbums(allAlbums, workLimit);
      const subCountMap = probeIds.length ? await fetchNcmAlbumSubCounts(probeIds, { signal: opts.signal }) : new Map();
      const result = buildArtistAlbumProfileFromList(allAlbums, hasMore, subCountMap, workLimit);
      NCM_ARTIST_ALBUM_EP_CACHE.set(aid, result);
      return result;
    } catch (_) {
      return failedRes;
    }
  }

  function computeArtistNameSimilarity(query, name, aliases = []) {
    const qLow = String(query || "").trim().toLowerCase();
    const nmLow = String(name || "").trim().toLowerCase();
    if (!qLow || !nmLow) return 0;
    if (nmLow === qLow) return 1;
    const aliasLows = (aliases || []).map((x) => String(x || "").trim().toLowerCase()).filter(Boolean);
    if (aliasLows.includes(qLow)) return 0.99;

    const scoreOne = (target) => {
      if (!target) return 0;
      let s = levenshteinSimilarity(qLow, target);
      if (target.startsWith(qLow)) s = Math.min(0.98, s + 0.08);
      else if (target.includes(qLow)) s = Math.min(0.95, s + 0.04);
      return s;
    };
    let best = scoreOne(nmLow);
    for (const al of aliasLows) {
      const sa = scoreOne(al);
      if (sa > best) best = sa;
    }
    return Math.round(Math.min(0.98, best) * 1000) / 1000;
  }

  function sortNcmArtistCandidates(candidates, query) {
    return (candidates || [])
      .map((c, idx) => ({
        c,
        idx,
        sim: computeArtistNameSimilarity(query, c.name, c.alias),
      }))
      .sort((a, b) => {
        // 0) Exact numeric ID match always pinned to #1
        const ia = a.c.is_id_exact ? 1 : 0;
        const ib = b.c.is_id_exact ? 1 : 0;
        if (ib !== ia) return ib - ia;
        // 1) Name similarity descending
        if (b.sim !== a.sim) return b.sim - a.sim;
        // 1b) Within identical sim tie-group, loaded artists come before still-loading ones
        const ra = a.c.album_loading ? 0 : 1;
        const rb = b.c.album_loading ? 0 : 1;
        if (rb !== ra) return rb - ra;
        // 2) Has Album (专辑) > No Album
        const ha = (a.c.album_count || 0) > 0 ? 1 : 0;
        const hb = (b.c.album_count || 0) > 0 ? 1 : 0;
        if (hb !== ha) return hb - ha;
        // 3) Older earliest release year > Newer (album year when both have albums, else EP/single year)
        const ya = (ha ? a.c.earliest_album_year : a.c.earliest_work_year) ?? 9999;
        const yb = (hb ? b.c.earliest_album_year : b.c.earliest_work_year) ?? 9999;
        if (ya !== yb) return ya - yb;
        // 4) Gentle tie-breakers
        if ((b.c.album_count || 0) !== (a.c.album_count || 0)) return (b.c.album_count || 0) - (a.c.album_count || 0);
        if ((b.c.ep_count || 0) !== (a.c.ep_count || 0)) return (b.c.ep_count || 0) - (a.c.ep_count || 0);
        if ((b.c.top_sub_count || 0) !== (a.c.top_sub_count || 0)) return (b.c.top_sub_count || 0) - (a.c.top_sub_count || 0);
        return a.idx - b.idx;
      })
      .map((x) => x.c);
  }

  async function runWithConcurrency(items, concurrency, fn) {
    const list = Array.from(items || []);
    let cursor = 0;
    const workers = Array.from({ length: Math.min(concurrency, list.length) }, async () => {
      while (cursor < list.length) {
        const idx = cursor++;
        await fn(list[idx], idx);
      }
    });
    await Promise.all(workers);
  }

  async function fetchNcmArtistPageRaw(query, offset, limit, opts = {}) {
    if (opts.signal && opts.signal.aborted) return { arts: [], total: 0 };
    const body = new URLSearchParams({
      s: query,
      type: "100",
      offset: String(offset),
      limit: String(limit),
    }).toString();
    for (const ep of ["/api/cloudsearch/pc", "/api/search/get"]) {
      if (opts.signal && opts.signal.aborted) return { arts: [], total: 0 };
      const data = await ncmApiFetchJson(ep, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        data: body,
        timeout: opts.timeout || 9000,
        signal: opts.signal,
      });
      if (data) {
        const res = data.result || {};
        const arts = res.artists || [];
        const total = parseInt(res.artistCount || arts.length, 10) || 0;
        if (arts.length || total === 0) return { arts, total };
      }
    }
    return { arts: [], total: 0 };
  }

  function extractNcmRewriteQuery(resultObj, originalQuery = "") {
    if (!resultObj || typeof resultObj !== "object") return "";
    const origLow = String(originalQuery || "").trim().toLowerCase();
    const rw = resultObj.queryRewriteInfo && String(resultObj.queryRewriteInfo.rewriteQuery || "").trim();
    if (rw && rw.toLowerCase() !== origLow) return rw;
    const reminders = resultObj.searchQcReminder && Array.isArray(resultObj.searchQcReminder.qcReminders)
      ? resultObj.searchQcReminder.qcReminders
      : [];
    for (const r of reminders) {
      const part = String((r && r.qcReminderPart) || "");
      const m = part.match(/[“"「]([^”"」]+)[”"」]/);
      if (m && m[1] && m[1].trim().toLowerCase() !== origLow) return m[1].trim();
    }
    return "";
  }

  async function fetchNcmSongsPageRaw(query, offset = 0, limit = 50, opts = {}) {
    if (opts.signal && opts.signal.aborted) return { songs: [], total: 0, rewriteQuery: "" };
    const body = new URLSearchParams({
      s: query,
      type: "1",
      offset: String(offset),
      limit: String(limit),
    }).toString();
    for (const ep of ["/api/cloudsearch/pc", "/api/search/get"]) {
      if (opts.signal && opts.signal.aborted) return { songs: [], total: 0, rewriteQuery: "" };
      const data = await ncmApiFetchJson(ep, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        data: body,
        timeout: opts.timeout || 8000,
        signal: opts.signal,
      });
      if (data) {
        const res = data.result || {};
        const songs = res.songs || [];
        const total = parseInt(res.songCount || songs.length, 10) || 0;
        const rewriteQuery = extractNcmRewriteQuery(res, query);
        if (songs.length || total === 0 || rewriteQuery) return { songs, total, rewriteQuery };
      }
    }
    return { songs: [], total: 0, rewriteQuery: "" };
  }

  function formatNcmFeaturedSongLabel(songTitle, albumName, pubYear) {
    const title = String(songTitle || "").trim();
    if (!title) return "";
    const parts = [];
    if (pubYear) parts.push(`${pubYear}/参与曲`);
    else parts.push("参与曲");
    if (albumName) parts.push(`《${albumName}》`);
    return `${title} (${parts.join(" · ")})`;
  }

  function isFuzzyArtistNameMatch(query, name, aliases = []) {
    const q = String(query || "").trim();
    const nm = String(name || "").trim();
    if (!q || !nm) return false;
    const sim = computeArtistNameSimilarity(q, nm, aliases);
    if (sim >= 0.68) return true;
    const qLow = q.toLowerCase();
    const targets = [nm, ...(aliases || [])]
      .map((x) => String(x || "").trim().toLowerCase())
      .filter(Boolean);
    for (const t of targets) {
      if (Math.min(qLow.length, t.length) >= 4 && damerauLevenshteinDist(qLow, t) <= 2) {
        return true;
      }
    }
    return false;
  }

  function isPlausibleNcmRewriteQuery(origQuery, rewriteQuery) {
    const q = String(origQuery || "").trim();
    const rw = String(rewriteQuery || "").trim();
    if (!q || !rw || q.toLowerCase() === rw.toLowerCase()) return false;
    const qLow = q.toLowerCase();
    const rwLow = rw.toLowerCase();
    const qDigits = qLow.replace(/\D+/g, "");
    const rwDigits = rwLow.replace(/\D+/g, "");
    // Never accept a server spell-rewrite that alters a 3+ digit identifier (e.g. "2121a" -> "1219")
    if (qDigits.length >= 3 && rwDigits !== qDigits && !qDigits.includes(rwDigits) && !rwDigits.includes(qDigits)) {
      return false;
    }
    const maxLen = Math.max(qLow.length, rwLow.length);
    const dist = damerauLevenshteinDist(qLow, rwLow);
    if (maxLen <= 5 && dist > 1) return false;
    const sim = computeArtistNameSimilarity(q, rw);
    return sim >= 0.72 || (maxLen >= 6 && dist <= 2 && sim >= 0.65);
  }

  function buildNcmFuzzyFallbackQueries(query, maxQueries = 4) {
    const q = String(query || "").trim().replace(/\s+/g, " ");
    const qLow = q.toLowerCase();
    if (!q || /^\d+$/.test(q) || q.length < 3) return [];

    const out = [];
    const seen = new Set([qLow]);
    const cap = Math.max(1, parseInt(maxQueries || 4, 10) || 4);
    const push = (cand) => {
      if (out.length >= cap) return;
      const s = String(cand || "").trim().replace(/\s+/g, " ");
      if (!s || s.length < 2) return;
      const k = s.toLowerCase();
      if (seen.has(k)) return;
      seen.add(k);
      out.push(s);
    };

    // 1) High-precision shorthand & punctuation normalization (e.g. "words 2 be heard" -> "words 2 b heard")
    const punctClean = q.replace(/[-_/.]+/g, " ").replace(/\s+/g, " ").trim();
    if (punctClean.toLowerCase() !== qLow) push(punctClean);

    const shortContracted = punctClean
      .replace(/\b(?:to|too)\b/gi, "2")
      .replace(/\bbe\b/gi, "b")
      .replace(/\bfor\b/gi, "4")
      .replace(/\byou\b/gi, "u")
      .replace(/\band\b/gi, "&")
      .replace(/(\d)([a-zA-Z])\b/g, "$1 $2");
    push(shortContracted);

    if (/\b(?:2|4|b|u)\b|&/i.test(punctClean)) {
      const expanded = punctClean
        .replace(/&/g, " and ")
        .replace(/\b2\b/g, "to")
        .replace(/\bb\b/gi, "be")
        .replace(/\b4\b/g, "for")
        .replace(/\bu\b/gi, "you");
      push(expanded);
    }

    if (/^the\s+/i.test(punctClean)) {
      push(punctClean.replace(/^the\s+/i, ""));
    }

    const tokens = punctClean.split(/\s+/).filter(Boolean);
    if (tokens.length === 1) {
      const w = tokens[0];
      const dedup = w.replace(/([a-zA-Z])\1+/g, "$1");
      if (dedup.length >= 4 && dedup.toLowerCase() !== w.toLowerCase()) push(dedup);
      if (/^[a-zA-Z0-9']+$/.test(w) && w.length >= 5) {
        const prefLen = Math.max(4, Math.ceil(w.length * 0.6));
        if (prefLen < w.length) push(w.slice(0, prefLen));
      }
      if (/[\u4e00-\u9fff]/.test(w) && w.length >= 3) {
        push(w.slice(0, w.length - 1));
        push(w.slice(1));
      }
      return out;
    }

    if (tokens.length === 2) {
      const byLen = [...tokens].sort((a, b) => b.length - a.length);
      for (const tok of byLen) {
        if (tok.length >= 3 || (/[\u4e00-\u9fff]/.test(tok) && tok.length >= 2)) {
          push(tok);
        }
      }
      return out;
    }

    // 3+ tokens: drop short/stop tokens first, then last/first token, then top-2 longest tokens
    const STOP_SHORT = new Set([
      "a", "an", "the", "of", "in", "on", "at", "to", "too", "be", "b", "for", "and", "or", "&", "n", "2", "4", "u", "vs", "ft", "feat",
    ]);
    const dropIdxOrder = tokens
      .map((t, idx) => ({
        idx,
        t,
        prio: STOP_SHORT.has(t.toLowerCase()) ? 0 : t.length <= 2 ? 1 : idx === tokens.length - 1 ? 2 : idx === 0 ? 3 : 4,
      }))
      .sort((a, b) => (a.prio - b.prio) || (a.t.length - b.t.length))
      .map((x) => x.idx);

    for (const di of dropIdxOrder) {
      if (out.length >= cap) break;
      push(tokens.filter((_, i) => i !== di).join(" "));
    }

    if (out.length < cap) {
      const top2 = tokens
        .map((t, idx) => ({ t, idx }))
        .sort((a, b) => b.t.length - a.t.length)
        .slice(0, 2)
        .sort((a, b) => a.idx - b.idx)
        .map((x) => x.t)
        .join(" ");
      push(top2);
    }

    return out;
  }

  function extractArtistsFromNcmSongs(songs, query, existingIds = null, opts = {}) {
    const q = String(query || "").trim();
    const qLow = q.toLowerCase();
    const normCompact = (s) =>
      String(s || "")
        .toLowerCase()
        .replace(/[^a-z0-9\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]+/g, "");
    const qCompact = normCompact(q);
    if (!q || !qCompact) return { artists: [], greyNames: [] };

    const broaden = !!(opts && opts.broaden);
    const fuzzyMode = !!(opts && opts.fuzzyMode);
    const minSim = typeof (opts && opts.minSim) === "number" ? opts.minSim : 0.78;
    const maxArtists = Math.max(1, parseInt((opts && opts.maxArtists) || 12, 10) || 12);
    const existSet = existingIds instanceof Set ? existingIds : new Set(existingIds || []);
    const foundMap = new Map();
    const greySet = new Set();

    for (const s of songs || []) {
      if (!s) continue;
      const arList = Array.isArray(s.ar) ? s.ar : Array.isArray(s.artists) ? s.artists : [];
      const alObj = s.al || s.album || null;
      const songTitle = String(s.name || "").trim();
      const albumName = String((alObj && alObj.name) || "").trim();
      const pubYear = extractNcmPublishYear(s.publishTime || (alObj && alObj.publishTime) || 0);
      const fallbackPic = String((alObj && alObj.picUrl) || "");

      for (const a of arList) {
        if (!a) continue;
        const rawName = String(a.name || "").trim();
        if (!rawName) continue;
        const aliases = Array.isArray(a.alias) ? a.alias : [];
        const sim = computeArtistNameSimilarity(q, rawName, aliases);
        const nmLow = rawName.toLowerCase();
        const compactExact =
          normCompact(rawName) === qCompact || aliases.some((al) => normCompact(al) === qCompact);
        const strictMatch = compactExact || sim >= minSim;
        const fuzzyMatch = fuzzyMode && isFuzzyArtistNameMatch(q, rawName, aliases);
        const broadMatch =
          broaden &&
          qLow.length >= 3 &&
          sim >= 0.58 &&
          (nmLow.includes(qLow) || qLow.includes(nmLow));
        if (!strictMatch && !fuzzyMatch && !broadMatch) continue;

        const aidNum = parseInt(a.id || 0, 10) || 0;
        if (aidNum <= 0) {
          greySet.add(rawName);
          continue;
        }
        const aid = String(aidNum);
        if (existSet.has(aid)) continue;

        let entry = foundMap.get(aid);
        if (!entry) {
          entry = {
            id: aid,
            name: rawName,
            alias: aliases,
            sim: compactExact ? Math.max(sim, 0.995) : sim,
            hitCount: 0,
            earliestYear: null,
            sampleWorks: [],
            _seenSongs: new Set(),
            fallbackPic,
          };
          foundMap.set(aid, entry);
        }
        entry.hitCount += 1;
        if (pubYear && (!entry.earliestYear || pubYear < entry.earliestYear)) {
          entry.earliestYear = pubYear;
        }
        if (songTitle) {
          const songKey = songTitle.toLowerCase();
          if (!entry._seenSongs.has(songKey) && entry.sampleWorks.length < 3) {
            entry._seenSongs.add(songKey);
            const lbl = formatNcmFeaturedSongLabel(songTitle, albumName, pubYear);
            if (lbl) entry.sampleWorks.push(lbl);
          }
        }
      }
    }

    const artists = Array.from(foundMap.values())
      .sort((a, b) => (b.sim - a.sim) || (b.hitCount - a.hitCount) || ((a.earliestYear ?? 9999) - (b.earliestYear ?? 9999)))
      .slice(0, maxArtists)
      .map(({ _seenSongs, ...rest }) => rest);
    return { artists, greyNames: Array.from(greySet) };
  }

  function toNcmCandidate(art, extra = null) {
    const aid = String((art && art.id) || "");
    return {
      id: aid,
      name: String((art && art.name) || ""),
      alias: (art && art.alias) || [],
      avatar: (art && (art.img1v1Url || art.picUrl)) || "",
      album_size: parseInt((art && art.albumSize) || 0, 10) || 0,
      album_count: 0,
      ep_count: 0,
      album_ep_total: 0,
      album_ep_more: false,
      album_ep_ok: false,
      album_loading: false,
      subcount_refined: false,
      is_id_exact: false,
      is_song_discovered: !!(art && art.is_song_discovered),
      is_fuzzy_match: !!(art && art.is_fuzzy_match),
      earliest_album_year: null,
      earliest_work_year: (art && art.earliest_work_year) || null,
      top_sub_count: 0,
      music_size: parseInt((art && art.musicSize) || 0, 10) || 0,
      sample_works: [],
      featured_works: Array.isArray(art && art.featured_works) ? art.featured_works : [],
      url: `https://music.163.com/#/artist?id=${aid}`,
      ...(extra || {}),
    };
  }

  function applyAlbumProfileToCandidate(c, prof) {
    c.album_count = prof.albumCount;
    c.ep_count = prof.epCount;
    c.album_ep_total = prof.totalAlbumEp;
    c.album_ep_more = prof.hasMore;
    c.album_ep_ok = prof.ok;
    c.album_loading = false;
    c.subcount_refined = prof.stage === "full";
    c.earliest_album_year = prof.earliestAlbumYear;
    if (prof.earliestWorkYear != null) {
      c.earliest_work_year = c.earliest_work_year ? Math.min(c.earliest_work_year, prof.earliestWorkYear) : prof.earliestWorkYear;
    }
    c.top_sub_count = prof.topSubCount;
    c.sample_works = prof.sampleWorks || [];
  }

  function mergeIdExactAndSearchResults(idArtist, searchArtists, query, maxResults = NCM_ARTIST_MAX_RESULTS) {
    const q = String(query || "").trim();
    const cap = Math.max(1, parseInt(maxResults || NCM_ARTIST_MAX_RESULTS, 10) || NCM_ARTIST_MAX_RESULTS);
    const idCand = idArtist && idArtist.id ? toNcmCandidate(idArtist, { is_id_exact: true }) : null;
    const idExactId = idCand ? idCand.id : null;

    const seen = new Set();
    if (idExactId) seen.add(idExactId);
    const uniqueRaw = [];
    for (const a of searchArtists || []) {
      const aid = String((a && a.id) || "");
      if (!aid || seen.has(aid)) continue;
      seen.add(aid);
      uniqueRaw.push(a);
    }

    const preRankedOthers = uniqueRaw
      .map((a, idx) => ({
        a,
        idx,
        sim: computeArtistNameSimilarity(q, a.name, a.alias),
        hasAnyAlb: (parseInt(a.albumSize || 0, 10) || 0) > 0 ? 1 : 0,
      }))
      .sort((x, y) => (y.sim - x.sim) || (y.hasAnyAlb - x.hasAnyAlb) || (x.idx - y.idx))
      .map((x) => toNcmCandidate(x.a, { is_id_exact: false }));

    const list = (idCand ? [idCand, ...preRankedOthers] : preRankedOthers).slice(0, cap);
    return { list, idExactId };
  }

  function planArtistAlbumFetchBatches(candidates, query, cachedMap = null) {
    const cachedIds = [];
    const zeroAlbumIds = [];
    const tinyP0 = [];
    const tinyP1 = [];
    const smallP0 = [];
    const smallP1 = [];
    const tasks = [];

    for (const c of candidates || []) {
      if (!c || !c.id) continue;
      if (cachedMap && cachedMap.has(c.id)) {
        cachedIds.push(c.id);
        continue;
      }
      const sz = parseInt(c.album_size || 0, 10) || 0;
      if (sz <= 0) {
        zeroAlbumIds.push(c.id);
        continue;
      }
      const prio = c.is_id_exact || computeArtistNameSimilarity(query, c.name, c.alias) >= 0.99 ? 0 : 1;
      if (sz <= 15) {
        (prio === 0 ? tinyP0 : tinyP1).push(c);
      } else if (sz <= 45) {
        (prio === 0 ? smallP0 : smallP1).push(c);
      } else if (sz <= 140) {
        tasks.push({ kind: "single", prio, weight: 1, item: c, limit: Math.min(160, sz + 15) });
      } else {
        tasks.push({
          kind: "giant",
          prio,
          weight: 2,
          item: c,
          headLimit: 60,
          tailOffset: Math.max(60, sz - 30),
          tailLimit: 40,
        });
      }
    }

    const pushChunks = (arr, chunkSize, prio) => {
      for (let i = 0; i < arr.length; i += chunkSize) {
        tasks.push({
          kind: "batch",
          prio,
          weight: 0,
          items: arr.slice(i, i + chunkSize),
        });
      }
    };
    pushChunks(tinyP0, 5, 0);
    pushChunks(smallP0, 3, 0);
    pushChunks(tinyP1, 5, 1);
    pushChunks(smallP1, 3, 1);

    tasks.sort((a, b) => (a.prio - b.prio) || (a.weight - b.weight));
    return { cachedIds, zeroAlbumIds, tasks };
  }

  async function executeArtistAlbumBatches(plan, opts = {}) {
    const signal = opts.signal;
    const onArtistDone = typeof opts.onArtistDone === "function" ? opts.onArtistDone : null;
    const workLimit = opts.workLimit || 3;

    // 0-album artists resolve instantaneously with 0 network calls
    for (const id of (plan && plan.zeroAlbumIds) || []) {
      const emptyProf = buildEmptyArtistAlbumProfile();
      NCM_ARTIST_ALBUM_EP_CACHE.set(id, emptyProf);
      if (onArtistDone) onArtistDone(id, emptyProf);
    }

    const tasks = (plan && plan.tasks) || [];
    if (!tasks.length || (signal && signal.aborted)) return;

    const finishOne = (id, hotAlbums, hasMore) => {
      const prof = buildArtistAlbumProfileFromList(hotAlbums, hasMore, null, workLimit);
      NCM_ARTIST_ALBUM_EP_CACHE.set(id, prof);
      if (onArtistDone) onArtistDone(id, prof);
    };

    const failOne = (id) => {
      const failed = {
        albumCount: 0,
        epCount: 0,
        totalAlbumEp: 0,
        sampleWorks: [],
        earliestAlbumYear: null,
        earliestWorkYear: null,
        topSubCount: 0,
        hasMore: false,
        ok: false,
        stage: "albums",
        _compactAlbums: [],
        _probeIds: [],
      };
      if (onArtistDone) onArtistDone(id, failed);
    };

    await runWithConcurrency(tasks, opts.concurrency || 6, async (task) => {
      if (signal && signal.aborted) return;
      if (task.kind === "batch") {
        const params = {};
        for (const c of task.items) {
          const lim = Math.min(70, (parseInt(c.album_size || 0, 10) || 10) + 15);
          params[`/api/artist/albums/${c.id}`] = JSON.stringify({ limit: lim, offset: 0 });
        }
        const batchJson = await ncmApiFetchJson("/api/batch", {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          data: new URLSearchParams(params).toString(),
          timeout: 6500,
          signal,
        });
        if (signal && signal.aborted) return;
        const missingFallback = [];
        for (const c of task.items) {
          const key = `/api/artist/albums/${c.id}`;
          const entry = batchJson && batchJson[key];
          if (entry && (!entry.code || entry.code === 200) && Array.isArray(entry.hotAlbums)) {
            finishOne(c.id, entry.hotAlbums, !!entry.more);
          } else {
            missingFallback.push(c);
          }
        }
        if (missingFallback.length && !(signal && signal.aborted)) {
          await Promise.all(missingFallback.map(async (c) => {
            const lim = Math.min(70, (parseInt(c.album_size || 0, 10) || 10) + 15);
            const r = await ncmApiFetchJson(`/api/artist/albums/${c.id}?limit=${lim}&offset=0`, { timeout: 6000, signal });
            if (signal && signal.aborted) return;
            if (r && Array.isArray(r.hotAlbums)) finishOne(c.id, r.hotAlbums, !!r.more);
            else failOne(c.id);
          }));
        }
      } else if (task.kind === "single") {
        const c = task.item;
        const r = await ncmApiFetchJson(`/api/artist/albums/${c.id}?limit=${task.limit}&offset=0`, { timeout: 6500, signal });
        if (signal && signal.aborted) return;
        if (r && Array.isArray(r.hotAlbums)) finishOne(c.id, r.hotAlbums, !!r.more);
        else failOne(c.id);
      } else if (task.kind === "giant") {
        const c = task.item;
        const [headData, tailData] = await Promise.all([
          ncmApiFetchJson(`/api/artist/albums/${c.id}?limit=${task.headLimit}&offset=0`, { timeout: 6500, signal }),
          ncmApiFetchJson(`/api/artist/albums/${c.id}?limit=${task.tailLimit}&offset=${task.tailOffset}`, { timeout: 6500, signal }),
        ]);
        if (signal && signal.aborted) return;
        if (!headData && !tailData) {
          failOne(c.id);
          return;
        }
        const seenAlb = new Set();
        const merged = [];
        for (const item of [...((headData && headData.hotAlbums) || []), ...((tailData && tailData.hotAlbums) || [])]) {
          const k = String((item && item.id) || "");
          if (!k || seenAlb.has(k)) continue;
          seenAlb.add(k);
          merged.push(item);
        }
        finishOne(c.id, merged, true);
      }
    });
  }

  function buildHotSongsFeaturedWorks(hotSongs, existingWorks = []) {
    const out = [...(existingWorks || [])];
    const seen = new Set(out.map((x) => String(x || "").split(" (")[0].trim().toLowerCase()));
    for (const s of hotSongs || []) {
      if (out.length >= 3) break;
      const title = String((s && s.name) || "").trim();
      if (!title) continue;
      const key = title.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const alObj = s.al || s.album || null;
      const albumName = String((alObj && alObj.name) || "").trim();
      const pubYear = extractNcmPublishYear(s.publishTime || (alObj && alObj.publishTime) || 0);
      const lbl = formatNcmFeaturedSongLabel(title, albumName, pubYear);
      if (lbl) out.push(lbl);
    }
    return out;
  }

  async function ensureNcmArtistSearchCache(query, opts = {}) {
    const q = String(query || "").trim();
    const cacheKey = q.toLowerCase();
    if (!q) {
      return {
        rawTotal: 0,
        total: 0,
        capped: false,
        preRanked: [],
        idExactId: null,
        songDiscoveredCount: 0,
        greySongMatches: [],
      };
    }
    if (NCM_ARTIST_SEARCH_CACHE.has(cacheKey)) {
      return NCM_ARTIST_SEARCH_CACHE.get(cacheKey);
    }

    const signal = opts.signal;
    const isNumeric = /^\d+$/.test(q);
    const p1Promise = fetchNcmArtistPageRaw(q, 0, 100, { signal });
    const p2Promise = fetchNcmArtistPageRaw(q, 100, 100, { signal });
    const idPromise = isNumeric ? ncmApiFetchJson(`/api/v1/artist/${q}`, { timeout: 5000, signal }) : Promise.resolve(null);
    const songPromise = !isNumeric ? fetchNcmSongsPageRaw(q, 0, 50, { signal }) : null;

    const [p1, p2, idData] = await Promise.all([p1Promise, p2Promise, idPromise]);
    if (signal && signal.aborted) return null;

    let idArt = idData && idData.artist && idData.artist.id ? { ...idData.artist } : null;
    if (idArt && !(parseInt(idArt.albumSize || 0, 10) > 0) && Array.isArray(idData.hotSongs) && idData.hotSongs.length) {
      idArt.featured_works = buildHotSongsFeaturedWorks(idData.hotSongs);
    }

    const directArts = [...p1.arts, ...p2.arts];
    let verifiedSongArts = [];
    let greySongMatches = [];
    let correctedQuery = "";
    let deferredRwQuery = "";
    const correctedDirectArts = [];

    if (songPromise) {
      const existingIds = new Set(directArts.map((a) => String((a && a.id) || "")).filter(Boolean));
      if (idArt && idArt.id) existingIds.add(String(idArt.id));

      // Always await song search fully when artist search returned few/no hits; cap wait to 280ms when artist search already returned >=15 hits
      const songRes =
        p1.arts.length < 15
          ? await songPromise
          : await Promise.race([songPromise, new Promise((resolve) => setTimeout(() => resolve(null), 280))]);
      if (signal && signal.aborted) return null;

      // Layer 1: If NetEase song search returned an official server spell-correction (queryRewriteInfo.rewriteQuery),
      // only trust it directly when it is genuinely similar to the user's query (e.g. kraftworks -> kraftwerk).
      // Wild rewrites (e.g. 2121a -> 1219) are deferred so Layer 2 client-side fuzzy search ("2121") gets priority!
      const rwQuery = songRes && songRes.rewriteQuery ? String(songRes.rewriteQuery).trim() : "";
      if (rwQuery && p1.arts.length < 5 && !(signal && signal.aborted)) {
        if (isPlausibleNcmRewriteQuery(q, rwQuery)) {
          const corrPage = await fetchNcmArtistPageRaw(rwQuery, 0, 100, { signal, timeout: 6000 });
          if (signal && signal.aborted) return null;
          if (corrPage && Array.isArray(corrPage.arts) && corrPage.arts.length) {
            correctedQuery = rwQuery;
            for (const a of corrPage.arts) {
              const aid = String((a && a.id) || "");
              if (!aid || existingIds.has(aid)) continue;
              existingIds.add(aid);
              correctedDirectArts.push({ ...a, is_fuzzy_match: true });
            }
          }
        } else {
          deferredRwQuery = rwQuery;
        }
      }

      if (songRes && Array.isArray(songRes.songs)) {
        const effectiveSongQuery = correctedQuery || q;
        let allSongs = songRes.songs;
        let songExt = extractArtistsFromNcmSongs(allSongs, effectiveSongQuery, existingIds, {
          broaden: p1.arts.length === 0 && correctedDirectArts.length === 0,
          maxArtists: 8,
        });
        // If artist search returned 0 and page 1 of songs found no valid clickable artist, probe page 2 of songs
        if (p1.arts.length === 0 && correctedDirectArts.length === 0 && !songExt.artists.length && songRes.total > allSongs.length && !(signal && signal.aborted)) {
          const songRes2 = await fetchNcmSongsPageRaw(q, allSongs.length, 50, { signal });
          if (signal && signal.aborted) return null;
          if (songRes2 && Array.isArray(songRes2.songs) && songRes2.songs.length) {
            allSongs = [...allSongs, ...songRes2.songs];
            songExt = extractArtistsFromNcmSongs(allSongs, effectiveSongQuery, existingIds, {
              broaden: true,
              maxArtists: 8,
            });
          }
        }
        greySongMatches = songExt.greyNames || [];

        if (songExt.artists.length && !(signal && signal.aborted)) {
          const verified = [];
          await runWithConcurrency(songExt.artists, 6, async (da) => {
            if (signal && signal.aborted) return;
            const vd = await ncmApiFetchJson(`/api/v1/artist/${da.id}`, { timeout: 4000, signal });
            if (signal && signal.aborted) return;
            if (vd && (!vd.code || vd.code === 200) && vd.artist && vd.artist.id) {
              verified.push({
                ...vd.artist,
                id: vd.artist.id,
                name: vd.artist.name || da.name,
                alias: (vd.artist.alias && vd.artist.alias.length ? vd.artist.alias : da.alias) || [],
                img1v1Url: vd.artist.img1v1Url || vd.artist.picUrl || da.fallbackPic || "",
                is_song_discovered: true,
                is_fuzzy_match: !!correctedQuery,
                featured_works: buildHotSongsFeaturedWorks(vd.hotSongs, da.sampleWorks),
                earliest_work_year: da.earliestYear || null,
              });
            }
          });
          if (signal && signal.aborted) return null;
          verifiedSongArts = verified;
        }
      }
    }

    const rankQuery = correctedQuery || q;
    const initialCombined = [...directArts, ...correctedDirectArts, ...verifiedSongArts];
    const initialBestSim = initialCombined.length
      ? Math.max(...initialCombined.slice(0, 12).map((a) => computeArtistNameSimilarity(rankQuery, a && a.name, a && a.alias)))
      : 0;
    const fuzzyAddedArts = [];

    // Layer 2: Trigger client-side query relaxation ONLY when direct + server spell-correction still yielded 0 or few weak hits (< 0.86)
    if (!isNumeric && !correctedQuery && (initialCombined.length === 0 || (initialCombined.length < 5 && initialBestSim < 0.86)) && !(signal && signal.aborted)) {
      const relaxedQueries = buildNcmFuzzyFallbackQueries(q, 4);
      if (relaxedQueries.length) {
        const seenAllIds = new Set(initialCombined.map((a) => String((a && a.id) || "")).filter(Boolean));
        if (idArt && idArt.id) seenAllIds.add(String(idArt.id));

        const fuzzyDirectPool = [];
        const fuzzySongsPool = [];
        await Promise.all(
          relaxedQueries.map(async (fq) => {
            if (signal && signal.aborted) return;
            const [faRes, fsRes] = await Promise.all([
              fetchNcmArtistPageRaw(fq, 0, 40, { signal, timeout: 6000 }),
              fetchNcmSongsPageRaw(fq, 0, 30, { signal, timeout: 6000 }),
            ]);
            if (signal && signal.aborted) return;
            if (faRes && Array.isArray(faRes.arts)) fuzzyDirectPool.push(...faRes.arts);
            if (fsRes && Array.isArray(fsRes.songs)) fuzzySongsPool.push(...fsRes.songs);
          })
        );
        if (signal && signal.aborted) return null;

        for (const a of fuzzyDirectPool) {
          const aid = String((a && a.id) || "");
          if (!aid || seenAllIds.has(aid)) continue;
          if (!isFuzzyArtistNameMatch(q, a.name, a.alias)) continue;
          seenAllIds.add(aid);
          fuzzyAddedArts.push({ ...a, is_fuzzy_match: true });
        }

        if (fuzzySongsPool.length && !(signal && signal.aborted)) {
          const fSongExt = extractArtistsFromNcmSongs(fuzzySongsPool, q, seenAllIds, {
            fuzzyMode: true,
            minSim: 0.68,
            broaden: false,
            maxArtists: 6,
          });
          if (fSongExt.greyNames && fSongExt.greyNames.length) {
            const gSet = new Set(greySongMatches);
            fSongExt.greyNames.forEach((gn) => gSet.add(gn));
            greySongMatches = Array.from(gSet);
          }
          if (fSongExt.artists.length) {
            await runWithConcurrency(fSongExt.artists, 6, async (da) => {
              if (signal && signal.aborted) return;
              if (seenAllIds.has(da.id)) return;
              const vd = await ncmApiFetchJson(`/api/v1/artist/${da.id}`, { timeout: 4000, signal });
              if (signal && signal.aborted) return;
              if (vd && (!vd.code || vd.code === 200) && vd.artist && vd.artist.id) {
                seenAllIds.add(da.id);
                fuzzyAddedArts.push({
                  ...vd.artist,
                  id: vd.artist.id,
                  name: vd.artist.name || da.name,
                  alias: (vd.artist.alias && vd.artist.alias.length ? vd.artist.alias : da.alias) || [],
                  img1v1Url: vd.artist.img1v1Url || vd.artist.picUrl || da.fallbackPic || "",
                  is_song_discovered: true,
                  is_fuzzy_match: true,
                  featured_works: buildHotSongsFeaturedWorks(vd.hotSongs, da.sampleWorks),
                  earliest_work_year: da.earliestYear || null,
                });
              }
            });
            if (signal && signal.aborted) return null;
          }
        }
      }
    }

    // Layer 3 last-resort fallback: if even client-side fuzzy search yielded 0 artists and NetEase gave a deferred rewrite query, use it rather than empty
    if (!correctedQuery && deferredRwQuery && !directArts.length && !verifiedSongArts.length && !fuzzyAddedArts.length && !(signal && signal.aborted)) {
      const corrPage = await fetchNcmArtistPageRaw(deferredRwQuery, 0, 100, { signal, timeout: 6000 });
      if (signal && signal.aborted) return null;
      if (corrPage && Array.isArray(corrPage.arts) && corrPage.arts.length) {
        correctedQuery = deferredRwQuery;
        const seenFallback = new Set();
        for (const a of corrPage.arts) {
          const aid = String((a && a.id) || "");
          if (!aid || seenFallback.has(aid)) continue;
          seenFallback.add(aid);
          correctedDirectArts.push({ ...a, is_fuzzy_match: true });
        }
      }
    }

    const finalRankQuery = correctedQuery || q;
    const { list, idExactId } = mergeIdExactAndSearchResults(
      idArt,
      [...directArts, ...correctedDirectArts, ...verifiedSongArts, ...fuzzyAddedArts],
      finalRankQuery,
      NCM_ARTIST_MAX_RESULTS
    );
    const searchTotal = Math.max(p1.total, p2.total, directArts.length, correctedDirectArts.length);
    const rawTotal = Math.max(searchTotal, list.length);
    const total = list.length;
    const capped = rawTotal > NCM_ARTIST_MAX_RESULTS;
    const totalSongDiscovered = list.filter((c) => c.is_song_discovered).length;
    const totalFuzzyMatched = list.filter((c) => c.is_fuzzy_match).length;
    const entry = {
      rawTotal,
      total,
      capped,
      preRanked: list,
      idExactId,
      songDiscoveredCount: totalSongDiscovered,
      fuzzyMatchedCount: totalFuzzyMatched,
      correctedQuery,
      greySongMatches,
    };
    setNcmSearchCache(cacheKey, entry);
    return entry;
  }

  function computePageEnrichCount(preRanked, query, page, pageSize = NCM_ARTIST_PAGE_SIZE) {
    const start = (page - 1) * pageSize;
    const remaining = Math.max(0, (preRanked || []).length - start);
    if (page !== 1) return Math.min(pageSize, remaining);
    let enrichCount = Math.min(pageSize, remaining);
    if (remaining > pageSize) {
      const bItem = preRanked[pageSize - 1];
      const bSim = bItem && bItem.is_id_exact ? 1 : computeArtistNameSimilarity(query, bItem && bItem.name, bItem && bItem.alias);
      if (bSim >= 0.99) {
        const cap = Math.min(26, remaining);
        while (enrichCount < cap) {
          const next = preRanked[enrichCount];
          const nextSim = next && next.is_id_exact ? 1 : computeArtistNameSimilarity(query, next && next.name, next && next.alias);
          if (nextSim < 0.99) break;
          enrichCount++;
        }
      }
    }
    return enrichCount;
  }

  async function fetchNcmArtistsStage1(query, page = 1, pageSize = NCM_ARTIST_PAGE_SIZE, opts = {}) {
    const q = String(query || "").trim();
    const ps = Math.max(1, parseInt(pageSize || NCM_ARTIST_PAGE_SIZE, 10) || NCM_ARTIST_PAGE_SIZE);
    if (!q) {
      return {
        items: [],
        total: 0,
        raw_total: 0,
        capped: false,
        page: 1,
        page_size: ps,
        total_pages: 1,
        has_pending_albums: false,
        pendingPromise: null,
        windowCandidates: [],
        elapsed_ms: 0,
      };
    }

    const tStart = Date.now();
    const signal = opts.signal;
    const entry = await ensureNcmArtistSearchCache(q, { signal });
    if (!entry || (signal && signal.aborted)) return null;

    const totalPages = Math.max(1, Math.ceil(entry.total / ps));
    const safePage = Math.max(1, Math.min(parseInt(page || 1, 10) || 1, totalPages));
    const start = (safePage - 1) * ps;
    const enrichCount = computePageEnrichCount(entry.preRanked, q, safePage, ps);
    const windowCandidates = entry.preRanked.slice(start, start + enrichCount).map((x) => ({ ...x }));
    const byId = new Map(windowCandidates.map((c) => [c.id, c]));

    // Apply already-cached profiles right away
    for (const c of windowCandidates) {
      if (NCM_ARTIST_ALBUM_EP_CACHE.has(c.id)) {
        applyAlbumProfileToCandidate(c, NCM_ARTIST_ALBUM_EP_CACHE.get(c.id));
      } else if (c.album_size > 0) {
        c.album_loading = true;
      }
    }

    const sortQuery = entry.correctedQuery || q;
    const plan = planArtistAlbumFetchBatches(windowCandidates, sortQuery, NCM_ARTIST_ALBUM_EP_CACHE);
    const syncPreRankedOrder = () => {
      const sortedAll = sortNcmArtistCandidates(windowCandidates, sortQuery);
      const baseById = new Map(entry.preRanked.slice(start, start + enrichCount).map((b) => [b.id, b]));
      const reorderedBase = sortedAll.map((s) => baseById.get(s.id) || s);
      entry.preRanked.splice(start, enrichCount, ...reorderedBase);
      return sortedAll;
    };

    const hasNetworkTasks = plan.tasks.length > 0;
    const allDonePromise = executeArtistAlbumBatches(plan, {
      concurrency: opts.concurrency || 6,
      signal,
      onArtistDone: (aid, prof) => {
        const c = byId.get(aid);
        if (c) applyAlbumProfileToCandidate(c, prof);
        if (typeof opts.onArtistLoaded === "function") opts.onArtistLoaded(aid, prof, c);
      },
    }).then(() => {
      if (signal && signal.aborted) return null;
      return syncPreRankedOrder();
    });

    let hasPending = false;
    if (hasNetworkTasks) {
      if (opts.waitAll) {
        await allDonePromise;
      } else {
        const softBudget = typeof opts.softBudgetMs === "number" ? opts.softBudgetMs : NCM_ARTIST_SOFT_BUDGET_MS;
        const remaining = Math.max(120, softBudget - (Date.now() - tStart));
        const winner = await Promise.race([
          allDonePromise.then(() => "done"),
          new Promise((resolve) => setTimeout(() => resolve("timeout"), remaining)),
        ]);
        hasPending = winner === "timeout" && windowCandidates.some((c) => c.album_loading);
      }
    } else {
      await allDonePromise;
    }

    if (signal && signal.aborted) return null;

    const sortedNow = hasPending ? sortNcmArtistCandidates(windowCandidates, sortQuery) : syncPreRankedOrder();
    const items = sortedNow.slice(0, ps);
    return {
      items,
      total: entry.total,
      raw_total: entry.rawTotal,
      capped: entry.capped,
      page: safePage,
      page_size: ps,
      total_pages: totalPages,
      song_discovered_count: entry.songDiscoveredCount || 0,
      fuzzy_matched_count: entry.fuzzyMatchedCount || 0,
      corrected_query: entry.correctedQuery || "",
      grey_song_matches: entry.greySongMatches || [],
      has_pending_albums: hasPending,
      pendingPromise: hasPending ? allDonePromise : null,
      windowCandidates,
      elapsed_ms: Date.now() - tStart,
    };
  }

  async function refineVisibleCandidatesSubCounts(items, opts = {}) {
    const signal = opts.signal;
    const onArtistRefined = typeof opts.onArtistRefined === "function" ? opts.onArtistRefined : null;
    const workLimit = opts.workLimit || 3;
    const list = (items || []).filter((c) => c && c.id && !c.album_loading);
    if (!list.length || (signal && signal.aborted)) return;

    // Background exact-count backfill for visible artists sampled with hasMore (total <= 400) so "2+ · 5+" upgrades to exact "3 · 11" without delaying Stage 1
    const backfillTargets = list.filter((c) => {
      const prof = NCM_ARTIST_ALBUM_EP_CACHE.get(c.id);
      return prof && prof.ok && prof.hasMore && !prof._backfilled && (parseInt(c.album_size || 0, 10) || 0) <= 400;
    });
    if (backfillTargets.length && !(signal && signal.aborted)) {
      await runWithConcurrency(backfillTargets, Math.min(3, opts.concurrency || 6), async (c) => {
        if (signal && signal.aborted) return;
        const prof = NCM_ARTIST_ALBUM_EP_CACHE.get(c.id);
        if (!prof || !prof.ok || !prof.hasMore || prof._backfilled) return;
        const sz = parseInt(c.album_size || 0, 10) || 0;
        const isGiantSampled = sz > 140;
        const offset = isGiantSampled ? 60 : (prof._compactAlbums || []).length;
        const lim = isGiantSampled ? Math.min(380, Math.max(120, sz - 60 + 60)) : 250;
        const midData = await ncmApiFetchJson(`/api/artist/albums/${c.id}?limit=${lim}&offset=${offset}`, {
          timeout: 6000,
          signal,
        });
        if (signal && signal.aborted) return;
        if (!midData || !Array.isArray(midData.hotAlbums)) {
          prof._backfilled = true;
          return;
        }
        const seenAlb = new Set();
        const merged = [];
        for (const x of [...(prof._compactAlbums || []), ...midData.hotAlbums]) {
          const k = String((x && x.id) || "");
          if (!k || seenAlb.has(k)) continue;
          seenAlb.add(k);
          merged.push(x);
        }
        const tailOffset = isGiantSampled ? Math.max(60, sz - 30) : Infinity;
        const stillHasMore = !!midData.more && (!isGiantSampled || offset + midData.hotAlbums.length < tailOffset);
        const rebuilt = buildArtistAlbumProfileFromList(merged, stillHasMore, null, workLimit);
        rebuilt._backfilled = true;
        NCM_ARTIST_ALBUM_EP_CACHE.set(c.id, rebuilt);
        applyAlbumProfileToCandidate(c, rebuilt);
        if (onArtistRefined) onArtistRefined(c.id, rebuilt, c);
      });
    }
    if (signal && signal.aborted) return;

    // Ordered queue by display row order so top visible artists refine first (~250-400ms)
    const pendingCounts = new Map();
    const albumToArtists = new Map();
    const orderedMissingAlbumIds = [];
    const queuedAlbumSet = new Set();
    const candById = new Map();

    const finalizeArtist = (aid) => {
      const prof = NCM_ARTIST_ALBUM_EP_CACHE.get(aid);
      if (!prof || !prof.ok) return;
      const upgraded = buildArtistAlbumProfileFromList(prof._compactAlbums, prof.hasMore, NCM_ALBUM_SUBCOUNT_CACHE, workLimit);
      NCM_ARTIST_ALBUM_EP_CACHE.set(aid, upgraded);
      const cand = candById.get(aid);
      if (cand) applyAlbumProfileToCandidate(cand, upgraded);
      if (onArtistRefined) onArtistRefined(aid, upgraded, cand);
    };

    for (const c of list) {
      const prof = NCM_ARTIST_ALBUM_EP_CACHE.get(c.id);
      if (!prof || !prof.ok || prof.stage === "full") continue;
      const probeIds = prof._probeIds || [];
      if (!probeIds.length) {
        candById.set(c.id, c);
        finalizeArtist(c.id);
        continue;
      }
      const missingForArtist = probeIds.filter((id) => !NCM_ALBUM_SUBCOUNT_CACHE.has(id));
      candById.set(c.id, c);
      if (!missingForArtist.length) {
        finalizeArtist(c.id);
        continue;
      }
      pendingCounts.set(c.id, missingForArtist.length);
      for (const albId of missingForArtist) {
        if (!albumToArtists.has(albId)) albumToArtists.set(albId, []);
        albumToArtists.get(albId).push(c.id);
        if (!queuedAlbumSet.has(albId)) {
          queuedAlbumSet.add(albId);
          orderedMissingAlbumIds.push(albId);
        }
      }
    }

    if (!orderedMissingAlbumIds.length || (signal && signal.aborted)) return;

    await runWithConcurrency(orderedMissingAlbumIds, opts.concurrency || 6, async (albId) => {
      if (signal && signal.aborted) return;
      let sc = 0;
      try {
        const dyn = await ncmApiFetchJson(`/api/album/detail/dynamic?id=${albId}`, {
          timeout: 4000,
          signal,
        });
        if (signal && signal.aborted) return;
        sc = dyn && typeof dyn.subCount === "number" ? dyn.subCount : 0;
      } catch (_) {
        if (signal && signal.aborted) return;
      }
      NCM_ALBUM_SUBCOUNT_CACHE.set(albId, sc);
      const waitingArtists = albumToArtists.get(albId) || [];
      for (const aid of waitingArtists) {
        const left = (pendingCounts.get(aid) || 1) - 1;
        pendingCounts.set(aid, left);
        if (left <= 0 && !(signal && signal.aborted)) {
          finalizeArtist(aid);
        }
      }
    });
  }

  async function searchNcmArtistsPaginated(query, page = 1, pageSize = NCM_ARTIST_PAGE_SIZE) {
    const res = await fetchNcmArtistsStage1(query, page, pageSize, { waitAll: true });
    if (!res) return { items: [], total: 0, raw_total: 0, capped: false, page: 1, page_size: pageSize, total_pages: 1 };
    await refineVisibleCandidatesSubCounts(res.items, { concurrency: 6 });
    return {
      items: res.items,
      total: res.total,
      raw_total: res.raw_total,
      capped: res.capped,
      page: res.page,
      page_size: res.page_size,
      total_pages: res.total_pages,
    };
  }

  // =========================================================================
  // 6. Pure-JS Local Audio Folder Scanner (FLAC / WAV Header Parser + Smart Match)
  // =========================================================================
  // 网易云前端实际允许上传的音频扩展名：flac / wav / ape / mp3 / m4a
  const NCM_ALLOWED_AUDIO_EXTS = new Set([".flac", ".wav", ".ape", ".mp3", ".m4a"]);
  const LOSSLESS_EXTS = new Set([".flac", ".wav", ".ape"]); // FLAC、WAV、APE 均为无损
  const LOSSY_EXTS = new Set([".mp3", ".m4a", ".aac", ".ogg", ".opus", ".wma", ".aiff", ".aif", ".wv"]);
  const IMAGE_EXTS = new Set([".jpg", ".jpeg", ".png", ".webp", ".bmp"]);
  const MAX_AUDIO_SIZE_BYTES = 500 * 1024 * 1024; // 网易云单首音频硬性上限 500MB

  function fmtFileSizeMB(bytes) {
    return `${(Number(bytes || 0) / (1024 * 1024)).toFixed(1)} MB`;
  }

  function isAudioOversized(fileOrSize) {
    const sz = typeof fileOrSize === "number" ? fileOrSize : Number((fileOrSize && fileOrSize.size) || 0);
    return sz > MAX_AUDIO_SIZE_BYTES;
  }

  function isAudioFormatSupported(extOrName) {
    const s = String(extOrName || "").trim().toLowerCase();
    if (!s) return true;
    const ext = s.startsWith(".") ? s : getExt(s);
    return NCM_ALLOWED_AUDIO_EXTS.has(ext);
  }

  async function isM4aAlac(file) {
    try {
      const head = await file.slice(0, Math.min(file.size || 0, 65536)).arrayBuffer();
      const text = new TextDecoder("latin1").decode(new Uint8Array(head));
      return text.includes("alac");
    } catch (_) {
      return false;
    }
  }

  function collectOversizedTracks(tracks) {
    const list = [];
    (tracks || []).forEach((t, idx) => {
      const sz = (t._file && typeof t._file.size === "number" ? t._file.size : t.file_size) || 0;
      if ((t._file || t.file_id) && sz > MAX_AUDIO_SIZE_BYTES) {
        list.push({
          scope: `Disc ${t.disc || 1} #${t.track_number || idx + 1}《${t.title || "未命名"}》`,
          file_name: t.file_name || (t._file && t._file.name) || "未知音频",
          size_bytes: sz,
          size_text: fmtFileSizeMB(sz),
        });
      }
    });
    return list;
  }

  function collectUnsupportedAudioTracks(tracks) {
    const list = [];
    (tracks || []).forEach((t, idx) => {
      const fname = t.file_name || (t._file && t._file.name) || "";
      if ((t._file || t.file_id) && fname && !isAudioFormatSupported(fname)) {
        list.push({
          scope: `Disc ${t.disc || 1} #${t.track_number || idx + 1}《${t.title || "未命名"}》`,
          file_name: fname,
          ext: getExt(fname) || "未知格式",
        });
      }
    });
    return list;
  }

  function collectLossyTracks(tracks) {
    const list = [];
    (tracks || []).forEach((t, idx) => {
      const fname = t.file_name || (t._file && t._file.name) || "";
      if ((t._file || t.file_id) && t.is_lossless === false) {
        list.push({
          scope: `Disc ${t.disc || 1} #${t.track_number || idx + 1}《${t.title || "未命名"}》`,
          file_name: fname || "未知音频",
          ext: getExt(fname) || "有损格式",
        });
      }
    });
    return list;
  }

  function collectMissingRequiredFields(payload, opts = {}) {
    const p = payload || {};
    const missing = [];
    if (!String(p.title || "").trim()) {
      missing.push({ key: "title", label: "专辑名", detail: "请填写专辑名称", scrollTarget: "title" });
    }
    if (!String(p.album_type || "").trim()) {
      missing.push({ key: "type", label: "类型", detail: "请选择专辑类型", scrollTarget: "type" });
    }
    if (!String(p.company || "").trim()) {
      missing.push({
        key: "company",
        label: "发行公司",
        detail: "请填写发行公司 / 厂牌（无厂牌可点击「对无厂牌发行一键填入 No Label」）",
        scrollTarget: "company",
      });
    }
    if (!String(p.release_date || "").trim()) {
      missing.push({
        key: "date",
        label: "发行时间",
        detail: "请填写完整发行日期（YYYY-MM-DD，如 1992-11-09）",
        scrollTarget: "date",
      });
    }
    const langs = normalizeLanguageList(p.languages || p.language, []);
    if (!langs.length) {
      missing.push({ key: "language", label: "语种", detail: "请至少选择一个专辑语种", scrollTarget: "language" });
    }
    const artists = Array.isArray(p.artists) ? p.artists.filter((a) => a && String(a.name || "").trim()) : [];
    if (!artists.length) {
      missing.push({
        key: "artists",
        label: "专辑艺人",
        detail: "请至少添加一位专辑艺人（或勾选 Various Artists）",
        scrollTarget: "artists",
      });
    }
    const sources = Array.isArray(p.sources) ? p.sources.map((s) => String(s || "").trim()).filter(Boolean) : [];
    if (!sources.length) {
      missing.push({ key: "sources", label: "资料来源", detail: "请至少填写一条资料来源链接", scrollTarget: "sources" });
    }
    const tracks = Array.isArray(p.tracks) ? p.tracks : [];
    if (!tracks.length) {
      missing.push({
        key: "tracks",
        label: "曲目列表",
        detail: "请先在步骤 ① 选用版本或导入本地音频文件夹",
        scrollTarget: "audio",
      });
    } else {
      const untitledCount = tracks.filter((t) => !String((t && t.title) || "").trim()).length;
      if (untitledCount > 0) {
        missing.push({
          key: "track_titles",
          label: "单曲名称",
          detail: `有 ${untitledCount} 首曲目尚未填写歌曲名`,
          scrollTarget: "audio",
        });
      }
      if (!tracks.some((t) => !!(t && t._file))) {
        missing.push({
          key: "audio_files",
          label: "本地音频文件",
          detail: "尚未导入或绑定任何本地音频文件，请先导入本地音频文件夹",
          scrollTarget: "audio",
        });
      }
    }
    if (!p.coverFile) {
      missing.push({
        key: "cover",
        label: "专辑封面",
        detail: opts.hasSelectedCover
          ? "已选封面尚未完成规范化或不符合尺寸要求，请在步骤 ④ 重新选择可用封面"
          : "尚未选择专辑封面，请在步骤 ④ 点选一张可用封面",
        scrollTarget: "cover",
      });
    }
    return missing;
  }

  function renumberTracks(tracks, mode = "per_disc") {
    const m = mode === "continuous" ? "continuous" : "per_disc";
    const discCounters = {};
    let globalCounter = 0;
    return (tracks || []).map((t) => {
      const d = parseInt(t.disc || 1, 10) || 1;
      globalCounter += 1;
      discCounters[d] = (discCounters[d] || 0) + 1;
      return {
        ...t,
        disc: d,
        track_number: m === "continuous" ? globalCounter : discCounters[d],
        _disc_track_number: discCounters[d],
        _global_track_number: globalCounter,
      };
    });
  }

  function normalizeContiguousDiscs(tracks, mode = "per_disc") {
    const list = tracks || [];
    if (!list.length) return [];
    let mappedDisc = 1;
    let prevRaw = Math.max(1, parseInt(list[0].disc || 1, 10) || 1);
    const normalized = list.map((t, idx) => {
      const curRaw = Math.max(1, parseInt(t.disc || 1, 10) || 1);
      if (idx > 0 && curRaw > prevRaw) {
        mappedDisc += 1;
      }
      prevRaw = curRaw;
      return {
        ...t,
        disc: mappedDisc,
        _disc_track_number: null,
        _global_track_number: null,
      };
    });
    return renumberTracks(normalized, mode);
  }

  function toggleDiscSplitAt(tracks, splitIdx, mode = "per_disc") {
    const base = normalizeContiguousDiscs(tracks, mode);
    const idx = parseInt(splitIdx, 10);
    if (!base.length || !Number.isInteger(idx) || idx < 1 || idx >= base.length) return base;
    const isAlreadySplit = base[idx].disc > base[idx - 1].disc;
    const delta = isAlreadySplit ? -1 : 1;
    const updated = base.map((t, i) => ({
      ...t,
      disc: i >= idx ? Math.max(1, t.disc + delta) : t.disc,
      _disc_track_number: null,
      _global_track_number: null,
    }));
    return renumberTracks(updated, mode);
  }

  function evaluateSmartDiscSplit(tracks, ctx = {}) {
    const list = normalizeContiguousDiscs(tracks || [], "per_disc");
    if (!list.length) {
      return { isMultiDiscRaw: false, rawDiscCount: 0, keepMultiDisc: false, rule: "empty", reason: "" };
    }
    const groupMap = new Map();
    const rawHeadings = (ctx && ctx.disc_headings) || {};
    for (const t of list) {
      const d = t.disc || 1;
      if (!groupMap.has(d)) {
        groupMap.set(d, {
          disc: d,
          tracks: [],
          count: 0,
          totalDur: 0,
          maxTrackDur: 0,
          heading: String(rawHeadings[d] || rawHeadings[String(d)] || "").trim(),
        });
      }
      const g = groupMap.get(d);
      g.tracks.push(t);
      g.count += 1;
      const dur = Number(t.duration_sec) || 0;
      if (dur > 0) {
        g.totalDur += dur;
        if (dur > g.maxTrackDur) g.maxTrackDur = dur;
      }
    }
    const discGroups = Array.from(groupMap.values()).sort((a, b) => a.disc - b.disc);
    const rawDiscCount = discGroups.length;
    // Strict invariant: NEVER auto-split if original reference source has only 1 disc
    if (rawDiscCount <= 1) {
      return { isMultiDiscRaw: false, rawDiscCount: 1, keepMultiDisc: false, rule: "single_raw", reason: "" };
    }

    const SIDE_HEADING_RE = /\b(?:this\s+side|that\s+side|logo\s+side|info\s+side|other\s+side|side\s+[a-z0-9]+|face\s+[a-z0-9]+|seite\s+[a-z0-9]+|(?:aa|[a-d])\s+side)\b/i;
    const VINYL_TAPE_RE = /\b(?:vinyl|lp|12"|10"|7"|12\s*inch|10\s*inch|7\s*inch|cassette|shellac|flexi|lathe|acetate|8-track)\b/i;
    const DIGITAL_CD_RE = /\b(?:cd|cdr|cd-r|sacd|dvd|blu-ray|file|digital|flac|wav|mp3|alac|aiff|web)\b/i;
    const DJ_MIX_RE = /\b(?:continuous\s*(?:dj\s*)?mix|dj\s*mix|megamix|full\s*mix|non[\s-]*stop(?:\s*mix)?|album\s*mix|live\s*mix|live\s*set|mixed\s+by|dj\s+set|continuous\s+play)\b/i;
    const DJ_MIX_STRICT_RE = /\b(?:continuous\s*(?:dj\s*)?mix|dj\s*mix|megamix|non[\s-]*stop(?:\s*mix)?)\b/i;
    const BONUS_DISC_RE = /\b(?:bonus|remix(?:es|ed)?|instrumental(?:s)?|acapella(?:s)?|a\s*cappella|acoustic|live|demo(?:s)?|b[\s-]*side(?:s)?|outtake(?:s)?|dub(?:s|plate)?|unmixed|mixed|radio\s*edit(?:s)?|rarities|extras?)\b/i;

    const allHeadings = Object.values(rawHeadings).map((x) => String(x || "").trim()).filter(Boolean);
    const hasSideHeading = allHeadings.some((h) => SIDE_HEADING_RE.test(h));
    const fmtText = [
      ...(Array.isArray(ctx.media_formats) ? ctx.media_formats : []),
      ctx.raw_type || "",
      ctx.edition_note || "",
    ].join(" ");
    const isVinylOrTapeOnly = VINYL_TAPE_RE.test(fmtText) && !DIGITAL_CD_RE.test(fmtText);
    const isPhysicalSideNoise = hasSideHeading || isVinylOrTapeOnly;

    const totalTracks = list.length;
    const totalDuration = discGroups.reduce((s, g) => s + g.totalDur, 0);
    const nonTrivialDiscs = discGroups.filter((g) => g.totalDur >= 300 || g.count >= 2).length;

    // Layer 1: Respect local folder's matching multi-disc structure
    const localDiscCount = parseInt(ctx.localDiscCount || 0, 10) || 0;
    if (localDiscCount >= 2 && localDiscCount === rawDiscCount) {
      return {
        isMultiDiscRaw: true,
        rawDiscCount,
        keepMultiDisc: true,
        rule: "local_match",
        reason: `与本地音频文件夹的 ${localDiscCount} 碟结构一致`,
      };
    }

    // Layer 2 Condition A: Explicit DJ Mix / Continuous Mix disc with >= 30 min (1800s); regular long singles NEVER trigger!
    const djMixDisc = discGroups.find((g) => {
      const text = `${g.heading} ${g.tracks.map((t) => t.title || "").join(" ")}`;
      if (g.totalDur >= 1800 && DJ_MIX_RE.test(text)) return true;
      if (g.totalDur === 0 && g.count <= 2 && DJ_MIX_STRICT_RE.test(text)) return true;
      return false;
    });

    // Layer 2 Condition B: Total duration exceeds standard CD capacity (>= 78 min = 4680s)
    const exceedsCdCapacity = totalDuration >= 4680 && nonTrivialDiscs >= 2;

    // Layer 2 Condition C (user-specified): Non-vinyl/tape with totalTracks >= 12 AND every disc >= 4 tracks
    const balancedMultiDisc = !isPhysicalSideNoise && totalTracks >= 12 && discGroups.every((g) => g.count >= 4);

    // Layer 2 Condition D: Main album Disc 1 + distinct Bonus/Remix/Instrumental/Live/Demo secondary disc
    const disc1 = discGroups[0];
    const disc1Substantial = disc1 && (disc1.count >= 5 || disc1.totalDur >= 1500);
    const disc1BonusRatio = disc1 && disc1.count ? disc1.tracks.filter((t) => BONUS_DISC_RE.test(t.title || "")).length / disc1.count : 0;
    const bonusDisc = disc1Substantial
      ? discGroups.slice(1).find((g) => {
          if (g.heading && BONUS_DISC_RE.test(g.heading)) return true;
          const bCount = g.tracks.filter((t) => BONUS_DISC_RE.test(t.title || "")).length;
          return g.count > 0 && bCount > g.count / 2 && disc1BonusRatio < 0.5;
        })
      : null;

    // Layer 0: Vinyl/Tape physical side split defaults to merging unless substantive exception applies
    if (isPhysicalSideNoise) {
      if (djMixDisc) {
        return {
          isMultiDiscRaw: true,
          rawDiscCount,
          keepMultiDisc: true,
          rule: "dj_mix",
          reason: `Disc ${djMixDisc.disc} 含 ≥30 分钟 DJ Mix 独立碟`,
        };
      }
      if (bonusDisc) {
        return {
          isMultiDiscRaw: true,
          rawDiscCount,
          keepMultiDisc: true,
          rule: "bonus_disc",
          reason: `Disc ${bonusDisc.disc} 为独立 Bonus / Remix / 附加版本副碟`,
        };
      }
      if (totalDuration >= 4800 && discGroups.every((g) => g.count >= 4)) {
        return {
          isMultiDiscRaw: true,
          rawDiscCount,
          keepMultiDisc: true,
          rule: "long_vinyl_set",
          reason: `大型多片套装（总时长 ${Math.round(totalDuration / 60)} 分钟且各碟均 ≥4 首）`,
        };
      }
      return {
        isMultiDiscRaw: true,
        rawDiscCount,
        keepMultiDisc: false,
        rule: "vinyl_merge",
        reason: hasSideHeading ? "黑胶/磁带物理翻面分碟，已自动合并为单碟" : "黑胶/磁带物理分片，已自动合并为单碟",
      };
    }

    if (djMixDisc) {
      return {
        isMultiDiscRaw: true,
        rawDiscCount,
        keepMultiDisc: true,
        rule: "dj_mix",
        reason: `Disc ${djMixDisc.disc} 含 ≥30 分钟 DJ Mix 独立碟`,
      };
    }
    if (exceedsCdCapacity) {
      return {
        isMultiDiscRaw: true,
        rawDiscCount,
        keepMultiDisc: true,
        rule: "cd_capacity",
        reason: `总时长 ${Math.round(totalDuration / 60)} 分钟（超过单张 CD 78 分钟容量）`,
      };
    }
    if (balancedMultiDisc) {
      return {
        isMultiDiscRaw: true,
        rawDiscCount,
        keepMultiDisc: true,
        rule: "balanced_multi",
        reason: `共 ${totalTracks} 首且各碟均 ≥4 首，符合完整多碟结构`,
      };
    }
    if (bonusDisc) {
      return {
        isMultiDiscRaw: true,
        rawDiscCount,
        keepMultiDisc: true,
        rule: "bonus_disc",
        reason: `Disc ${bonusDisc.disc} 为独立 Bonus / Remix / 附加版本副碟`,
      };
    }

    // Layer 3: Default merge for redundant short/sparse multi-disc splits
    return {
      isMultiDiscRaw: true,
      rawDiscCount,
      keepMultiDisc: false,
      rule: "short_merge",
      reason: `曲目较少或短碟拆分（共 ${totalTracks} 首${totalDuration ? ` / ${Math.round(totalDuration / 60)} 分钟` : ""}），已自动合并为单碟`,
    };
  }

  function applySmartDiscDecision(tracks, keepMultiDisc, mode = "per_disc") {
    const list = (tracks || []).map((t) => ({
      ...t,
      disc: keepMultiDisc ? Math.max(1, parseInt(t._raw_disc || t.disc || 1, 10) || 1) : 1,
      _disc_track_number: null,
      _global_track_number: null,
    }));
    return keepMultiDisc ? normalizeContiguousDiscs(list, mode) : renumberTracks(list, mode);
  }

  function collectDuplicateAudioBindings(tracks) {
    const byFile = new Map();
    (tracks || []).forEach((t, idx) => {
      if (!t.file_id) return;
      const scope = `Disc ${t.disc || 1} #${t.track_number || idx + 1}《${t.title || "未命名"}》`;
      if (!byFile.has(t.file_id)) {
        byFile.set(t.file_id, { file_name: t.file_name || "未知音频", scopes: [] });
      }
      byFile.get(t.file_id).scopes.push(scope);
    });
    const dups = [];
    for (const info of byFile.values()) {
      if (info.scopes.length > 1) dups.push(info);
    }
    return dups;
  }

  function getExt(filename) {
    const idx = filename.lastIndexOf(".");
    return idx >= 0 ? filename.slice(idx).toLowerCase() : "";
  }

  function getStem(filename) {
    const idx = filename.lastIndexOf(".");
    return idx >= 0 ? filename.slice(0, idx) : filename;
  }

  function cleanMatchText(s) {
    let t = String(s || "").toLowerCase();
    t = t.replace(/^\s*(?:cd\d+[-_\s.]*)?\d{1,3}\s*[-._\s]+\s*/, "");
    t = t.replace(/_/g, " ");
    t = t.replace(/[^\w\s\u4e00-\u9fff]/g, " ");
    return t.replace(/\s+/g, " ").trim();
  }

  function damerauLevenshteinDist(a, b) {
    const s1 = String(a || "");
    const s2 = String(b || "");
    if (!s1) return s2.length;
    if (!s2) return s1.length;
    if (s1 === s2) return 0;
    const m = s1.length;
    const n = s2.length;
    // Damerau-Levenshtein (OSA): adjacent character transpositions like "age" <-> "aeg" count as 1 edit instead of 2
    const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
    for (let i = 0; i <= m; i++) dp[i][0] = i;
    for (let j = 0; j <= n; j++) dp[0][j] = j;
    for (let i = 1; i <= m; i++) {
      for (let j = 1; j <= n; j++) {
        const cost = s1[i - 1] === s2[j - 1] ? 0 : 1;
        let val = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
        if (i > 1 && j > 1 && s1[i - 1] === s2[j - 2] && s1[i - 2] === s2[j - 1]) {
          val = Math.min(val, dp[i - 2][j - 2] + 1);
        }
        dp[i][j] = val;
      }
    }
    return dp[m][n];
  }

  function levenshteinSimilarity(a, b) {
    if (!a || !b) return 0;
    if (a === b) return 1;
    const dist = damerauLevenshteinDist(a, b);
    return Math.max(0, 1 - dist / Math.max(a.length, b.length));
  }

  function detectSwappedAudioPairs(tracks) {
    const list = tracks || [];
    const pairs = [];
    const used = new Set();
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      if (used.has(i) || !a || !a._file || !a.duration_sec || !a.file_duration_sec) continue;
      const rA = Math.round(a.duration_sec);
      const fA = Math.round(a.file_duration_sec);
      const diffA = Math.abs(rA - fA);
      // Strict threshold: both tracks must deviate > 2 minutes (120s) AND match reference with 0s error after swap
      if (diffA <= 120) continue;
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j];
        if (used.has(j) || !b || !b._file || !b.duration_sec || !b.file_duration_sec) continue;
        const rB = Math.round(b.duration_sec);
        const fB = Math.round(b.file_duration_sec);
        const diffB = Math.abs(rB - fB);
        if (diffB <= 120) continue;
        const swappedDiffA = Math.abs(rA - fB);
        const swappedDiffB = Math.abs(rB - fA);
        if (swappedDiffA === 0 && swappedDiffB === 0) {
          used.add(i);
          used.add(j);
          pairs.push({
            idxA: i,
            idxB: j,
            labelA: `Disc ${a.disc || 1} #${a.track_number || i + 1}《${a.title || "未命名"}》`,
            labelB: `Disc ${b.disc || 1} #${b.track_number || j + 1}《${b.title || "未命名"}》`,
            curDiffA: diffA,
            curDiffB: diffB,
            swappedDiffA,
            swappedDiffB,
          });
          break;
        }
      }
    }
    return pairs;
  }

  function extractCleanLocalTitle(af) {
    if (!af) return "";
    if (af.tag_title && String(af.tag_title).trim()) return String(af.tag_title).trim();
    const stem = getStem(af.file_name || "");
    const stripped = stem
      .replace(/^\s*(?:(?:cd|disc|disk)\s*\d+[-_.\s]*)?\d{1,3}\s*[-._\s]+\s*/i, "")
      .replace(/_/g, " ")
      .trim();
    return stripped || stem.trim();
  }

  function detectLocalTitleDiffs(tracks, localFiles) {
    const list = tracks || [];
    const files = localFiles || [];
    if (!list.length || !files.length) return [];
    const afById = new Map(files.map((f) => [f.id, f]));
    const diffs = [];
    list.forEach((t, idx) => {
      if (!t || !t._file || !t.file_id) return;
      const af = afById.get(t.file_id);
      if (!af) return;
      const refTitle = (typeof t._ref_title === "string" && t._ref_title.trim()
        ? t._ref_title
        : t.title || ""
      ).trim();
      let localTitle = extractCleanLocalTitle(af);
      if (!refTitle || !localTitle) return;

      const cleanRef = cleanMatchText(refTitle);
      let cleanLocal = cleanMatchText(localTitle);
      // If bare filename (no embedded title tag) uses "Artist - Title", strip leading artist prefix when right side matches better
      if (!af.tag_title && localTitle.includes(" - ")) {
        const dashParts = localTitle.split(/\s+-\s+/);
        if (dashParts.length >= 2) {
          const tail = dashParts.slice(1).join(" - ").trim();
          const cleanTail = cleanMatchText(tail);
          if (cleanTail && levenshteinSimilarity(cleanRef, cleanTail) > levenshteinSimilarity(cleanRef, cleanLocal)) {
            localTitle = tail;
            cleanLocal = cleanTail;
          }
        }
      }
      if (!cleanRef || !cleanLocal || cleanRef === cleanLocal) return;

      const dist = damerauLevenshteinDist(cleanRef, cleanLocal);
      const sim = levenshteinSimilarity(cleanRef, cleanLocal);
      const maxLen = Math.max(cleanRef.length, cleanLocal.length);
      if (sim < 0.45 && !(dist <= 2 && maxLen >= 3)) return;

      const cur = String(t.title || "").trim();
      diffs.push({
        idx,
        label: `Disc ${t.disc || 1} #${t.track_number || idx + 1}`,
        refTitle,
        localTitle,
        simPct: Math.round(sim * 100),
        dist,
        usingRef: cur === refTitle,
        usingLocal: cur === localTitle,
      });
    });
    return diffs;
  }

  function computeDropInsertIndex(fromIdx, targetIdx, placeAfter) {
    let dest = placeAfter ? targetIdx + 1 : targetIdx;
    if (fromIdx < dest) dest -= 1;
    return dest;
  }

  function reorderArrayItem(arr, fromIdx, insertIdx) {
    const copy = [...(arr || [])];
    if (
      fromIdx < 0 ||
      fromIdx >= copy.length ||
      insertIdx < 0 ||
      insertIdx >= copy.length ||
      fromIdx === insertIdx
    ) {
      return copy;
    }
    const [item] = copy.splice(fromIdx, 1);
    copy.splice(insertIdx, 0, item);
    return copy;
  }

  function inferDiscFromRelPath(relPath, fileName) {
    const parts = String(relPath || "").split(/[\\/]/).slice(0, -1);
    for (const part of parts) {
      const m = part.match(/(?:cd|disc|disk)\s*0*(\d+)/i);
      if (m) return parseInt(m[1], 10);
    }
    const mf = getStem(fileName).match(/^\s*(?:cd|disc)?\s*(\d+)[-_.](\d{2})\b/i);
    if (mf) return parseInt(mf[1], 10);
    return 1;
  }

  function inferTrackNumFromStem(stem) {
    const mcd = stem.match(/^\s*(?:cd|disc)?\s*\d+[-_.](\d{1,2})\b/i);
    if (mcd) return parseInt(mcd[1], 10);
    const m = stem.match(/^\s*0*(\d{1,3})(?:\s*[-._\s]|$)/);
    return m ? parseInt(m[1], 10) : null;
  }

  function parseIntTag(v) {
    const m = String(v || "").match(/^\s*(\d+)/);
    return m ? parseInt(m[1], 10) : null;
  }

  // Fast pure-JS FLAC metadata block parser (reads STREAMINFO + VORBIS_COMMENT + embedded PICTURE)
  async function parseFlacHeader(file) {
    const info = {
      title: null,
      artist: null,
      album: null,
      albumArtist: null,
      year: null,
      label: null,
      catno: null,
      trackNumber: null,
      disc: null,
      durationSec: null,
      pictureBlob: null,
    };
    try {
      // Read initial 512KB (covers tags + typical embedded covers; extend if picture block is larger)
      const headSize = Math.min(file.size, 4 * 1024 * 1024);
      const buf = await file.slice(0, headSize).arrayBuffer();
      const view = new DataView(buf);
      const bytes = new Uint8Array(buf);
      if (buf.byteLength < 10) return info;

      const dec = new TextDecoder("utf-8");
      let offset = 0;
      // Skip optional prepended ID3v2 header if present before "fLaC"
      if (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) {
        const id3Size =
          ((bytes[6] & 0x7f) << 21) |
          ((bytes[7] & 0x7f) << 14) |
          ((bytes[8] & 0x7f) << 7) |
          (bytes[9] & 0x7f);
        offset = 10 + id3Size;
      }
      if (
        offset + 8 > buf.byteLength ||
        bytes[offset] !== 0x66 ||
        bytes[offset + 1] !== 0x4c ||
        bytes[offset + 2] !== 0x61 ||
        bytes[offset + 3] !== 0x43
      ) {
        return info; // "fLaC"
      }
      offset += 4;
      while (offset + 4 <= buf.byteLength) {
        const hdr = bytes[offset];
        const isLast = (hdr & 0x80) !== 0;
        const blockType = hdr & 0x7f;
        const blockLen = (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3];
        offset += 4;
        if (offset + blockLen > buf.byteLength) break;

        if (blockType === 0 && blockLen >= 18) {
          // STREAMINFO: sampleRate (20 bits at byte 10..12), totalSamples (36 bits at byte 13..17)
          const b10 = bytes[offset + 10];
          const b11 = bytes[offset + 11];
          const b12 = bytes[offset + 12];
          const b13 = bytes[offset + 13];
          const sampleRate = (b10 << 12) | (b11 << 4) | (b12 >> 4);
          const totalSamplesHigh = b13 & 0x0f;
          const totalSamplesLow = view.getUint32(offset + 14, false);
          const totalSamples = totalSamplesHigh * 4294967296 + totalSamplesLow;
          if (sampleRate > 0 && totalSamples > 0) {
            info.durationSec = Math.round(totalSamples / sampleRate);
          }
        } else if (blockType === 4) {
          // VORBIS_COMMENT (little-endian lengths)
          let p = offset;
          if (p + 4 <= offset + blockLen) {
            const vendorLen = view.getUint32(p, true);
            p += 4 + vendorLen;
            if (p + 4 <= offset + blockLen) {
              const count = view.getUint32(p, true);
              p += 4;
              for (let i = 0; i < count && p + 4 <= offset + blockLen; i++) {
                const len = view.getUint32(p, true);
                p += 4;
                if (p + len > offset + blockLen) break;
                const kv = dec.decode(bytes.subarray(p, p + len));
                p += len;
                const eq = kv.indexOf("=");
                if (eq > 0) {
                  const k = kv.slice(0, eq).trim().toUpperCase();
                  const v = kv.slice(eq + 1).trim();
                  if (k === "TITLE" && !info.title) info.title = v;
                  else if ((k === "ARTIST" || k === "ARTISTS" || k === "PERFORMER") && !info.artist) info.artist = v;
                  else if (k === "ALBUM" && !info.album) info.album = v;
                  else if (
                    (k === "ALBUMARTIST" || k === "ALBUM ARTIST" || k === "ALBUM_ARTIST" || k === "ALBUM-ARTIST" || k === "ALBUMARTISTS" || k === "BAND") &&
                    !info.albumArtist
                  ) info.albumArtist = v;
                  else if ((k === "DATE" || k === "YEAR" || k === "ORIGINALDATE") && !info.year) {
                    const ym = v.match(/\b(19\d{2}|20\d{2})\b/);
                    if (ym) info.year = parseInt(ym[1], 10);
                  } else if ((k === "ORGANIZATION" || k === "LABEL" || k === "PUBLISHER") && !info.label) {
                    info.label = v;
                  } else if ((k === "CATALOGNUMBER" || k === "CATALOG" || k === "CATALOGNO" || k === "CATALOG#") && !info.catno) {
                    info.catno = v;
                  } else if (k === "TRACKNUMBER" && !info.trackNumber) info.trackNumber = parseIntTag(v);
                  else if (k === "DISCNUMBER" && !info.disc) info.disc = parseIntTag(v);
                }
              }
            }
          }
        } else if (blockType === 6 && !info.pictureBlob) {
          // PICTURE block (big-endian lengths)
          let p = offset + 4; // skip picture type
          if (p + 4 <= offset + blockLen) {
            const mimeLen = view.getUint32(p, false);
            p += 4;
            if (p + mimeLen + 4 <= offset + blockLen) {
              const mime = dec.decode(bytes.subarray(p, p + mimeLen)) || "image/jpeg";
              p += mimeLen;
              const descLen = view.getUint32(p, false);
              p += 4 + descLen + 16; // skip desc + width/height/depth/colors
              if (p + 4 <= offset + blockLen) {
                const dataLen = view.getUint32(p, false);
                p += 4;
                if (dataLen > 0 && p + dataLen <= offset + blockLen) {
                  info.pictureBlob = new Blob([bytes.subarray(p, p + dataLen)], { type: mime });
                }
              }
            }
          }
        }

        offset += blockLen;
        if (isLast) break;
      }
    } catch (_) {}
    return info;
  }

  function createEmptyAudioTagInfo() {
    return {
      title: null,
      artist: null,
      album: null,
      albumArtist: null,
      year: null,
      label: null,
      catno: null,
      trackNumber: null,
      disc: null,
      durationSec: null,
      pictureBlob: null,
    };
  }

  function decodeId3String(bytes, encoding) {
    if (!bytes || !bytes.length) return "";
    try {
      if (encoding === 3) {
        return new TextDecoder("utf-8").decode(bytes).replace(/\0+$/g, "").trim();
      }
      if (encoding === 1) {
        if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
          return new TextDecoder("utf-16le").decode(bytes.subarray(2)).replace(/\0+$/g, "").trim();
        }
        if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
          return new TextDecoder("utf-16be").decode(bytes.subarray(2)).replace(/\0+$/g, "").trim();
        }
        return new TextDecoder("utf-16le").decode(bytes).replace(/\0+$/g, "").trim();
      }
      if (encoding === 2) {
        return new TextDecoder("utf-16be").decode(bytes).replace(/\0+$/g, "").trim();
      }
      return new TextDecoder("iso-8859-1").decode(bytes).replace(/\0+$/g, "").trim();
    } catch (_) {
      return "";
    }
  }

  function parseId3v2Buffer(buf, targetInfo) {
    const info = targetInfo || createEmptyAudioTagInfo();
    try {
      const bytes = new Uint8Array(buf);
      if (bytes.length < 10 || bytes[0] !== 0x49 || bytes[1] !== 0x44 || bytes[2] !== 0x33) return info;
      const ver = bytes[3];
      const flags = bytes[5];
      const tagSize =
        ((bytes[6] & 0x7f) << 21) |
        ((bytes[7] & 0x7f) << 14) |
        ((bytes[8] & 0x7f) << 7) |
        (bytes[9] & 0x7f);
      const limit = Math.min(bytes.length, 10 + tagSize);
      const view = new DataView(buf);
      let pos = 10;

      // Skip ID3v2.3 / v2.4 extended header if present
      if ((flags & 0x40) && ver >= 3 && pos + 4 <= limit) {
        const extSize =
          ver === 4
            ? ((bytes[pos] & 0x7f) << 21) | ((bytes[pos + 1] & 0x7f) << 14) | ((bytes[pos + 2] & 0x7f) << 7) | (bytes[pos + 3] & 0x7f)
            : view.getUint32(pos, false) + 4;
        pos += Math.max(4, extSize);
      }

      const applyTextFrame = (fid, rawVal) => {
        const val = String(rawVal || "").replace(/\0/g, " ").trim();
        if (!val) return;
        if ((fid === "TIT2" || fid === "TT2") && !info.title) info.title = val;
        else if ((fid === "TPE1" || fid === "TP1") && !info.artist) info.artist = val;
        else if ((fid === "TPE2" || fid === "TP2") && !info.albumArtist) info.albumArtist = val;
        else if ((fid === "TALB" || fid === "TAL") && !info.album) info.album = val;
        else if ((fid === "TPUB" || fid === "TPB") && !info.label) info.label = val;
        else if ((fid === "TRCK" || fid === "TRK") && !info.trackNumber) info.trackNumber = parseIntTag(val);
        else if ((fid === "TPOS" || fid === "TPA") && !info.disc) info.disc = parseIntTag(val);
        else if ((fid === "TDRC" || fid === "TYER" || fid === "TYE" || fid === "TDOR") && !info.year) {
          const ym = val.match(/\b(19\d{2}|20\d{2})\b/);
          if (ym) info.year = parseInt(ym[1], 10);
        }
      };

      while (pos < limit) {
        if (bytes[pos] === 0) break;
        let fid = "";
        let fsize = 0;
        let headerLen = 0;
        if (ver === 2) {
          if (pos + 6 > limit) break;
          fid = String.fromCharCode(bytes[pos], bytes[pos + 1], bytes[pos + 2]);
          fsize = (bytes[pos + 3] << 16) | (bytes[pos + 4] << 8) | bytes[pos + 5];
          headerLen = 6;
        } else {
          if (pos + 10 > limit) break;
          fid = String.fromCharCode(bytes[pos], bytes[pos + 1], bytes[pos + 2], bytes[pos + 3]);
          if (ver === 4) {
            fsize =
              ((bytes[pos + 4] & 0x7f) << 21) |
              ((bytes[pos + 5] & 0x7f) << 14) |
              ((bytes[pos + 6] & 0x7f) << 7) |
              (bytes[pos + 7] & 0x7f);
          } else {
            fsize = view.getUint32(pos + 4, false);
          }
          headerLen = 10;
        }
        if (!/^[A-Z0-9]{3,4}$/.test(fid) || fsize <= 0 || pos + headerLen + fsize > limit) break;
        const dataStart = pos + headerLen;
        const frameData = bytes.subarray(dataStart, dataStart + fsize);

        if (fid[0] === "T" && fid !== "TXXX" && fid !== "TXX") {
          const enc = frameData[0];
          const txt = decodeId3String(frameData.subarray(1), enc);
          applyTextFrame(fid, txt);
        } else if (fid === "TXXX" && frameData.length > 2) {
          const enc = frameData[0];
          const isWide = enc === 1 || enc === 2;
          let sep = -1;
          if (isWide) {
            for (let p = 1; p + 1 < frameData.length; p += 2) {
              if (frameData[p] === 0 && frameData[p + 1] === 0) { sep = p; break; }
            }
          } else {
            sep = frameData.indexOf(0, 1);
          }
          if (sep > 1) {
            const desc = decodeId3String(frameData.subarray(1, sep), enc).toUpperCase();
            const val = decodeId3String(frameData.subarray(sep + (isWide ? 2 : 1)), enc);
            if ((desc === "CATALOGNUMBER" || desc === "CATALOG" || desc === "CATALOGNO") && val && !info.catno) {
              info.catno = val;
            } else if ((desc === "LABEL" || desc === "ORGANIZATION") && val && !info.label) {
              info.label = val;
            }
          }
        } else if (fid === "APIC" && !info.pictureBlob && frameData.length > 16) {
          const enc = frameData[0];
          const mimeEnd = frameData.indexOf(0, 1);
          if (mimeEnd > 1 && mimeEnd + 2 < frameData.length) {
            const mime = new TextDecoder("iso-8859-1").decode(frameData.subarray(1, mimeEnd)).trim() || "image/jpeg";
            let p = mimeEnd + 2; // skip null + pictureType
            if (enc === 1 || enc === 2) {
              while (p + 1 < frameData.length && !(frameData[p] === 0 && frameData[p + 1] === 0)) p += 2;
              p += 2;
            } else {
              while (p < frameData.length && frameData[p] !== 0) p += 1;
              p += 1;
            }
            if (p < frameData.length) {
              info.pictureBlob = new Blob([frameData.subarray(p)], { type: mime.includes("/") ? mime : "image/jpeg" });
            }
          }
        }
        pos += headerLen + fsize;
      }
    } catch (_) {}
    return info;
  }

  function parseApeFooterBuffer(buf, targetInfo) {
    const info = targetInfo || createEmptyAudioTagInfo();
    try {
      const bytes = new Uint8Array(buf);
      if (bytes.length < 32) return info;
      const view = new DataView(buf);
      const checkFooterAt = (off) => {
        if (off < 0 || off + 32 > bytes.length) return false;
        return String.fromCharCode(...bytes.subarray(off, off + 8)) === "APETAGEX";
      };
      let footerOff = -1;
      if (checkFooterAt(bytes.length - 32)) footerOff = bytes.length - 32;
      else if (bytes.length >= 160 && checkFooterAt(bytes.length - 160)) footerOff = bytes.length - 160;
      if (footerOff < 0) return info;

      const tagSize = view.getUint32(footerOff + 12, true); // includes footer (32B), excludes header
      const itemCount = view.getUint32(footerOff + 16, true);
      const itemsStart = footerOff + 32 - tagSize;
      if (itemsStart < 0 || itemCount > 512) return info;

      const dec = new TextDecoder("utf-8");
      let p = itemsStart;
      for (let i = 0; i < itemCount && p + 8 < footerOff; i++) {
        const valSize = view.getUint32(p, true);
        const itemFlags = view.getUint32(p + 4, true);
        p += 8;
        const keyEnd = bytes.indexOf(0, p);
        if (keyEnd < 0 || keyEnd >= footerOff || keyEnd + 1 + valSize > footerOff) break;
        const key = new TextDecoder("iso-8859-1").decode(bytes.subarray(p, keyEnd)).trim().toUpperCase();
        p = keyEnd + 1;
        const isBinary = ((itemFlags >> 1) & 3) === 1;
        if (!isBinary && valSize > 0) {
          const val = dec.decode(bytes.subarray(p, p + valSize)).replace(/\0/g, " ").trim();
          if (val) {
            if (key === "TITLE" && !info.title) info.title = val;
            else if ((key === "ARTIST" || key === "ARTISTS" || key === "PERFORMER") && !info.artist) info.artist = val;
            else if (key === "ALBUM" && !info.album) info.album = val;
            else if ((key === "ALBUM ARTIST" || key === "ALBUMARTIST" || key === "ALBUM_ARTIST" || key === "ALBUM-ARTIST" || key === "BAND") && !info.albumArtist) info.albumArtist = val;
            else if ((key === "TRACK" || key === "TRACKNUMBER") && !info.trackNumber) info.trackNumber = parseIntTag(val);
            else if ((key === "DISC" || key === "DISCNUMBER") && !info.disc) info.disc = parseIntTag(val);
            else if ((key === "YEAR" || key === "DATE") && !info.year) {
              const ym = val.match(/\b(19\d{2}|20\d{2})\b/);
              if (ym) info.year = parseInt(ym[1], 10);
            } else if ((key === "LABEL" || key === "PUBLISHER") && !info.label) info.label = val;
            else if ((key === "CATALOG" || key === "CATALOGNUMBER" || key === "CATALOGNO") && !info.catno) info.catno = val;
          }
        }
        p += valSize;
      }
    } catch (_) {}
    return info;
  }

  async function parseMp3Tags(file) {
    const info = createEmptyAudioTagInfo();
    try {
      const headBuf = await file.slice(0, Math.min(file.size, 4 * 1024 * 1024)).arrayBuffer();
      parseId3v2Buffer(headBuf, info);
      if (file.size >= 128) {
        const tailSize = Math.min(file.size, 65536);
        const tailBuf = await file.slice(file.size - tailSize, file.size).arrayBuffer();
        parseApeFooterBuffer(tailBuf, info);
        // ID3v1 / ID3v1.1 fallback (last 128 bytes)
        const tb = new Uint8Array(tailBuf);
        const id3v1Off = tb.length - 128;
        if (id3v1Off >= 0 && tb[id3v1Off] === 0x54 && tb[id3v1Off + 1] === 0x41 && tb[id3v1Off + 2] === 0x47) {
          const dec = new TextDecoder("iso-8859-1");
          const readStr = (s, len) => dec.decode(tb.subarray(id3v1Off + s, id3v1Off + s + len)).replace(/\0+$/g, "").trim();
          const t = readStr(3, 30);
          const ar = readStr(33, 30);
          const al = readStr(63, 30);
          const yr = readStr(93, 4);
          if (t && !info.title) info.title = t;
          if (ar && !info.artist) info.artist = ar;
          if (al && !info.album) info.album = al;
          if (/^(19|20)\d{2}$/.test(yr) && !info.year) info.year = parseInt(yr, 10);
          if (tb[id3v1Off + 125] === 0 && tb[id3v1Off + 126] > 0 && !info.trackNumber) {
            info.trackNumber = tb[id3v1Off + 126];
          }
        }
      }
    } catch (_) {}
    return info;
  }

  function parseMp4IlstFromBuffer(buf, info) {
    const bytes = new Uint8Array(buf);
    const view = new DataView(buf);
    const dec = new TextDecoder("utf-8");
    let foundIlst = false;

    const readFourCC = (off) =>
      String.fromCharCode(bytes[off], bytes[off + 1], bytes[off + 2], bytes[off + 3]);

    const walk = (start, end, depth) => {
      if (depth > 8) return;
      let pos = start;
      while (pos + 8 <= end) {
        let size = view.getUint32(pos, false);
        const type = readFourCC(pos + 4);
        let hdr = 8;
        if (size === 1 && pos + 16 <= end) {
          size = view.getUint32(pos + 12, false);
          hdr = 16;
        } else if (size === 0) {
          size = end - pos;
        }
        if (size < hdr || pos + size > end) break;
        const boxEnd = pos + size;

        if (type === "moov" || type === "udta") {
          walk(pos + hdr, boxEnd, depth + 1);
        } else if (type === "meta") {
          // FullBox: 4 bytes version+flags before child atoms
          walk(pos + hdr + 4, boxEnd, depth + 1);
        } else if (type === "ilst") {
          foundIlst = true;
          let ip = pos + hdr;
          while (ip + 8 <= boxEnd) {
            const isz = view.getUint32(ip, false);
            const itype = readFourCC(ip + 4);
            if (isz < 8 || ip + isz > boxEnd) break;
            // Find child 'data' atom inside item
            let dp = ip + 8;
            while (dp + 16 <= ip + isz) {
              const dsz = view.getUint32(dp, false);
              const dtype = readFourCC(dp + 4);
              if (dsz < 16 || dp + dsz > ip + isz) break;
              if (dtype === "data") {
                const flagType = view.getUint32(dp + 8, false) & 0xffffff;
                const payload = bytes.subarray(dp + 16, dp + dsz);
                if (itype === "trkn" && payload.length >= 4 && !info.trackNumber) {
                  const tn = (payload[2] << 8) | payload[3];
                  if (tn > 0) info.trackNumber = tn;
                } else if (itype === "disk" && payload.length >= 4 && !info.disc) {
                  const dn = (payload[2] << 8) | payload[3];
                  if (dn > 0) info.disc = dn;
                } else if (itype === "covr" && !info.pictureBlob && payload.length > 0) {
                  const mime = flagType === 14 ? "image/png" : "image/jpeg";
                  info.pictureBlob = new Blob([payload], { type: mime });
                } else if (flagType === 1) {
                  const val = dec.decode(payload).replace(/\0/g, "").trim();
                  if (val) {
                    if (itype === "\xA9nam" && !info.title) info.title = val;
                    else if (itype === "\xA9ART" && !info.artist) info.artist = val;
                    else if (itype === "aART" && !info.albumArtist) info.albumArtist = val;
                    else if (itype === "\xA9alb" && !info.album) info.album = val;
                    else if (itype === "\xA9day" && !info.year) {
                      const ym = val.match(/\b(19\d{2}|20\d{2})\b/);
                      if (ym) info.year = parseInt(ym[1], 10);
                    }
                  }
                }
                break;
              }
              dp += dsz;
            }
            ip += isz;
          }
        }
        pos = boxEnd;
      }
    };

    walk(0, bytes.length, 0);
    return foundIlst;
  }

  async function parseMp4Tags(file) {
    const info = createEmptyAudioTagInfo();
    try {
      const sliceSize = Math.min(file.size, 4 * 1024 * 1024);
      const headBuf = await file.slice(0, sliceSize).arrayBuffer();
      const found = parseMp4IlstFromBuffer(headBuf, info);
      if (!found && file.size > sliceSize) {
        const tailBuf = await file.slice(file.size - sliceSize, file.size).arrayBuffer();
        // Scan for 'moov' atom inside tail slice when moov sits after mdat
        const tb = new Uint8Array(tailBuf);
        const tv = new DataView(tailBuf);
        for (let i = 4; i + 4 <= tb.length; i++) {
          if (tb[i] === 0x6d && tb[i + 1] === 0x6f && tb[i + 2] === 0x6f && tb[i + 3] === 0x76) {
            const sz = tv.getUint32(i - 4, false);
            if (sz >= 16 && i - 4 + sz <= tb.length) {
              parseMp4IlstFromBuffer(tailBuf.slice(i - 4, i - 4 + sz), info);
              break;
            }
          }
        }
      }
    } catch (_) {}
    return info;
  }

  async function parseApeTags(file) {
    const info = createEmptyAudioTagInfo();
    try {
      const tailSize = Math.min(file.size, 65536);
      const tailBuf = await file.slice(file.size - tailSize, file.size).arrayBuffer();
      parseApeFooterBuffer(tailBuf, info);
    } catch (_) {}
    return info;
  }

  async function parseWavTags(file) {
    const info = createEmptyAudioTagInfo();
    try {
      const readSize = Math.min(file.size, 256 * 1024);
      const buf = await file.slice(0, readSize).arrayBuffer();
      const view = new DataView(buf);
      const bytes = new Uint8Array(buf);
      if (buf.byteLength < 44) return info;
      if (String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]) !== "RIFF") return info;
      const dec = new TextDecoder("utf-8");
      let offset = 12;
      let byteRate = 0;
      let dataSize = 0;
      while (offset + 8 <= buf.byteLength) {
        const id = String.fromCharCode(bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3]);
        const sz = view.getUint32(offset + 4, true);
        if (id === "fmt " && offset + 16 <= buf.byteLength) {
          byteRate = view.getUint32(offset + 16, true);
        } else if (id === "data") {
          dataSize = sz;
        } else if (id === "LIST" && offset + 12 <= buf.byteLength) {
          const listType = String.fromCharCode(bytes[offset + 8], bytes[offset + 9], bytes[offset + 10], bytes[offset + 11]);
          if (listType === "INFO") {
            let p = offset + 12;
            const listEnd = Math.min(buf.byteLength, offset + 8 + sz);
            while (p + 8 <= listEnd) {
              const cid = String.fromCharCode(bytes[p], bytes[p + 1], bytes[p + 2], bytes[p + 3]);
              const csz = view.getUint32(p + 4, true);
              if (p + 8 + csz > listEnd) break;
              const val = dec.decode(bytes.subarray(p + 8, p + 8 + csz)).replace(/\0+$/g, "").trim();
              if (val) {
                if (cid === "INAM" && !info.title) info.title = val;
                else if (cid === "IART" && !info.artist) info.artist = val;
                else if (cid === "IPRD" && !info.album) info.album = val;
                else if ((cid === "ITRK" || cid === "TRCK") && !info.trackNumber) info.trackNumber = parseIntTag(val);
                else if (cid === "IDSC" && !info.disc) info.disc = parseIntTag(val);
                else if (cid === "ICRD" && !info.year) {
                  const ym = val.match(/\b(19\d{2}|20\d{2})\b/);
                  if (ym) info.year = parseInt(ym[1], 10);
                }
              }
              p += 8 + csz + (csz % 2);
            }
          }
        } else if ((id === "id3 " || id === "ID3 ") && offset + 8 + sz <= buf.byteLength) {
          parseId3v2Buffer(buf.slice(offset + 8, offset + 8 + sz), info);
        }
        const nextOff = offset + 8 + sz + (sz % 2);
        if (nextOff <= offset || nextOff > buf.byteLength) break;
        offset = nextOff;
      }
      if (byteRate > 0 && dataSize > 0) info.durationSec = Math.round(dataSize / byteRate);
      // Trailing LIST/INFO or id3 chunk often lives after a large PCM data chunk
      if (file.size > readSize && (!info.title || !info.trackNumber)) {
        const tailSize = Math.min(file.size - readSize, 131072);
        const tailBuf = await file.slice(file.size - tailSize, file.size).arrayBuffer();
        const tb = new Uint8Array(tailBuf);
        const tv = new DataView(tailBuf);
        for (let i = 0; i + 12 <= tb.length; i++) {
          if (tb[i] === 0x4c && tb[i + 1] === 0x49 && tb[i + 2] === 0x53 && tb[i + 3] === 0x54 &&
              tb[i + 8] === 0x49 && tb[i + 9] === 0x4e && tb[i + 10] === 0x46 && tb[i + 11] === 0x4f) {
            const sz = tv.getUint32(i + 4, true);
            let p = i + 12;
            const listEnd = Math.min(tb.length, i + 8 + sz);
            while (p + 8 <= listEnd) {
              const cid = String.fromCharCode(tb[p], tb[p + 1], tb[p + 2], tb[p + 3]);
              const csz = tv.getUint32(p + 4, true);
              if (p + 8 + csz > listEnd) break;
              const val = dec.decode(tb.subarray(p + 8, p + 8 + csz)).replace(/\0+$/g, "").trim();
              if (val) {
                if (cid === "INAM" && !info.title) info.title = val;
                else if (cid === "IART" && !info.artist) info.artist = val;
                else if (cid === "IPRD" && !info.album) info.album = val;
                else if ((cid === "ITRK" || cid === "TRCK") && !info.trackNumber) info.trackNumber = parseIntTag(val);
                else if (cid === "IDSC" && !info.disc) info.disc = parseIntTag(val);
                else if (cid === "ICRD" && !info.year) {
                  const ym = val.match(/\b(19\d{2}|20\d{2})\b/);
                  if (ym) info.year = parseInt(ym[1], 10);
                }
              }
              p += 8 + csz + (csz % 2);
            }
            break;
          } else if (((tb[i] === 0x69 && tb[i + 1] === 0x64) || (tb[i] === 0x49 && tb[i + 1] === 0x44)) &&
                     tb[i + 2] === 0x33 && tb[i + 3] === 0x20) {
            const sz = tv.getUint32(i + 4, true);
            if (sz >= 10 && i + 8 + sz <= tb.length) {
              parseId3v2Buffer(tailBuf.slice(i + 8, i + 8 + sz), info);
              break;
            }
          }
        }
      }
    } catch (_) {}
    return info;
  }

  async function parseWavDuration(file) {
    const info = await parseWavTags(file);
    return info.durationSec;
  }

  function probeAudioElementDuration(file) {
    return new Promise((resolve) => {
      const url = URL.createObjectURL(file);
      const audio = document.createElement("audio");
      audio.preload = "metadata";
      const finish = (val) => {
        URL.revokeObjectURL(url);
        resolve(val);
      };
      const timer = setTimeout(() => finish(null), 2500);
      audio.onloadedmetadata = () => {
        clearTimeout(timer);
        finish(Number.isFinite(audio.duration) ? Math.round(audio.duration) : null);
      };
      audio.onerror = () => {
        clearTimeout(timer);
        finish(null);
      };
      audio.src = url;
    });
  }

  function scoreAudioMatch(track, af) {
    let score = 0;
    const issues = [];
    if ((track.disc || 1) === af.disc) {
      score += 0.15;
    } else {
      score -= 0.2;
      issues.push(`盘号不符（曲目 Disc ${track.disc || 1} vs 音频 Disc ${af.disc}）`);
    }

    if (af.track_number !== null && af.track_number !== undefined) {
      const targetNum = track.track_number || 1;
      const numMatched =
        targetNum === af.track_number ||
        (track._disc_track_number != null && track._disc_track_number === af.track_number) ||
        (track._global_track_number != null && track._global_track_number === af.track_number);
      if (numMatched) {
        score += 0.25;
      } else {
        issues.push(`音轨号不符（曲目 #${targetNum} vs 音频 #${af.track_number}）`);
      }
    } else {
      score += 0.1;
      issues.push("音频未识别到音轨号");
    }

    const tClean = cleanMatchText(track.title);
    const stemClean = cleanMatchText(getStem(af.file_name));
    const simStem = levenshteinSimilarity(tClean, stemClean);
    const simTag = af.tag_title ? levenshteinSimilarity(tClean, cleanMatchText(af.tag_title)) : 0;
    const bestSim = Math.max(simStem, simTag);
    score += bestSim * 0.45;
    if (bestSim < 0.85) {
      issues.push(`标题相似度 ${Math.round(bestSim * 100)}%（${af.file_name}）`);
    }

    if (track.duration_sec && af.duration_sec) {
      const diff = Math.abs(track.duration_sec - af.duration_sec);
      const mildLimit = Math.max(20, Math.round(track.duration_sec * 0.05));
      if (diff <= 5) {
        // 0~5s: normal rip/pre-gap/platform rounding tolerance -> full points, zero cumulative drag
        score += 0.2;
      } else if (diff <= 10) {
        // 6~10s: mild real-world mastering variance -> tiny -0.03 margin (still 100% when disc/track#/title match, no album-wide cumulative drop)
        score += 0.17;
      } else if (diff <= mildLimit) {
        score += 0.08;
        issues.push(`时长略有偏差（差 ${diff}s）`);
      } else {
        score -= 0.15;
        issues.push(`时长偏差较大（差 ${diff}s，疑似不同版本或错曲）`);
      }
    } else {
      score += 0.15;
    }

    const afSupported = af.is_ncm_supported !== undefined ? af.is_ncm_supported : isAudioFormatSupported(af.ext || af.file_name);
    if (!afSupported) {
      score = Math.min(score, 0.35);
      issues.push(`网易云不支持该格式（${af.ext}），仅支持 FLAC / WAV / APE / MP3 / M4A`);
    }

    if (!af.is_lossless) {
      score = Math.min(score, 0.65);
      score = Math.max(0, score - 0.15);
      issues.push(`非无损音频（${af.ext}）`);
    }

    const afOversized = af.is_oversized || isAudioOversized(af.file_size || (af.file && af.file.size) || 0);
    if (afOversized) {
      const sz = af.file_size || (af.file && af.file.size) || 0;
      score = Math.min(score, 0.5);
      issues.push(`单音频超过网易云 500MB 上限（${fmtFileSizeMB(sz)}），请先剪切音频`);
    }

    let finalScore = Math.round(Math.max(0, Math.min(1, score)) * 1000) / 1000;
    if (!issues.length && finalScore >= 0.95) finalScore = 1.0;
    return [finalScore, issues];
  }

  function rematchLocalFilesToTracks(existingTracks, audioFiles) {
    const allFiles = audioFiles || [];
    const supportedLossless = allFiles.filter((f) => f.is_lossless && isAudioFormatSupported(f.ext || f.file_name));
    const supportedAny = allFiles.filter((f) => isAudioFormatSupported(f.ext || f.file_name));
    const pool = supportedLossless.length ? supportedLossless : supportedAny.length ? supportedAny : allFiles;
    const matchedTracks = (existingTracks || []).map((t) => ({
      ...t,
      file_id: null,
      file_path: null,
      file_name: null,
      file_size: 0,
      is_oversized: false,
      file_duration_sec: null,
      _file: null,
      is_lossless: null,
      match_confidence: 0,
      match_issues: ["未匹配到本地音频"],
    }));
    if (!pool.length) return { matchedTracks, missing: matchedTracks.length, unmatchedCount: 0 };

    const pairs = [];
    matchedTracks.forEach((trk, ti) => {
      pool.forEach((af, fi) => {
        const [sc, iss] = scoreAudioMatch(trk, af);
        pairs.push({ sc, iss, ti, fi });
      });
    });
    pairs.sort((a, b) => b.sc - a.sc);

    const usedT = new Set();
    const usedF = new Set();
    for (const p of pairs) {
      if (usedT.has(p.ti) || usedF.has(p.fi) || p.sc < 0.25) continue;
      const af = pool[p.fi];
      matchedTracks[p.ti].file_id = af.id;
      matchedTracks[p.ti].file_path = af.file_path;
      matchedTracks[p.ti].file_name = af.file_name;
      matchedTracks[p.ti].file_size = af.file_size || (af.file && af.file.size) || 0;
      matchedTracks[p.ti].is_oversized = !!af.is_oversized || isAudioOversized(matchedTracks[p.ti].file_size);
      matchedTracks[p.ti].file_duration_sec = af.duration_sec;
      matchedTracks[p.ti]._file = af.file;
      matchedTracks[p.ti].is_lossless = af.is_lossless;
      matchedTracks[p.ti].match_confidence = p.sc;
      matchedTracks[p.ti].match_issues = p.iss;
      usedT.add(p.ti);
      usedF.add(p.fi);
    }

    const missing = matchedTracks.filter((t) => !t._file).length;
    const unmatchedCount = pool.length - usedF.size;
    return { matchedTracks, missing, unmatchedCount };
  }

  function buildTracksFromUnmatchedLocalFiles(existingTracks, audioFiles, opts = {}) {
    const baseTracks = Array.isArray(existingTracks) ? existingTracks.slice() : [];
    const allFiles = Array.isArray(audioFiles) ? audioFiles : [];
    const supportedLossless = allFiles.filter((f) => f.is_lossless && isAudioFormatSupported(f.ext || f.file_name));
    const supportedAny = allFiles.filter((f) => isAudioFormatSupported(f.ext || f.file_name));
    const pool = supportedLossless.length ? supportedLossless : supportedAny.length ? supportedAny : allFiles;
    const boundIds = new Set(baseTracks.map((t) => t && t.file_id).filter(Boolean));

    const unmatched = pool
      .filter((f) => f && f.id && !boundIds.has(f.id))
      .slice()
      .sort((a, b) => {
        const da = parseInt(a.disc || 1, 10) || 1;
        const db = parseInt(b.disc || 1, 10) || 1;
        if (da !== db) return da - db;
        const ta = parseInt(a.track_num || 9999, 10) || 9999;
        const tb = parseInt(b.track_num || 9999, 10) || 9999;
        if (ta !== tb) return ta - tb;
        return String(a.file_name || "").localeCompare(String(b.file_name || ""));
      });
    if (!unmatched.length) return { tracks: baseTracks, appendedCount: 0 };

    const isVA = !!opts.isVA;
    const albumArtists = Array.isArray(opts.albumArtists) ? opts.albumArtists : [];
    const normAlbArt = normSearchText(albumArtists.join(" "));
    const albumTitle = String(opts.albumTitle || "").trim();
    const releaseGroup = String(opts.releaseGroup || "").trim();
    const formatMode = opts.formatMode || "title_all";
    const customUpperWords = opts.customUpperWords || "";
    const trackNumberMode = opts.trackNumberMode || "per_disc";
    const lastDisc = baseTracks.length ? Math.max(1, parseInt(baseTracks[baseTracks.length - 1].disc || 1, 10) || 1) : 1;

    const appended = unmatched.map((f, idx) => {
      const fDisc = Math.max(1, parseInt(f.disc || 1, 10) || 1);
      const disc = fDisc > lastDisc ? fDisc : lastDisc;
      const tArt = String(f.tag_artist || "").trim();
      const includeArt = !!(tArt && (isVA || (normAlbArt && normSearchText(tArt) !== normAlbArt)));
      const cleanTitle =
        formatLocalFilenameAsTitle(f, {
          albumArtists,
          albumTitle,
          releaseGroup,
          formatMode,
          customUpperWords,
          trackArtists: tArt ? [tArt] : [],
        }) ||
        String(f.tag_title || "").trim() ||
        String(f.file_name || "").replace(/\.[^.]+$/, "").trim();
      const fSize = f.file_size || (f.file && f.file.size) || 0;
      const oversized = !!f.is_oversized || isAudioOversized(fSize);
      const unsupported = f.is_ncm_supported === false || !isAudioFormatSupported(f.ext || f.file_name);
      const issues = [];
      if (unsupported) issues.push(`网易云不支持该格式（${f.ext || getExt(f.file_name)}），仅支持 FLAC / WAV / APE / MP3 / M4A`);
      if (!f.is_lossless) issues.push(`非无损音频（${f.ext || getExt(f.file_name)}）`);
      if (oversized) issues.push(`单音频超过网易云 500MB 上限（${fmtFileSizeMB(fSize)}），请先剪切音频`);
      const conf = unsupported ? 0.35 : oversized ? 0.5 : f.is_lossless ? 1.0 : 0.6;

      return {
        disc,
        track_number: baseTracks.length + idx + 1,
        title: cleanTitle,
        _orig_title: cleanTitle,
        _ref_title: cleanTitle,
        duration_sec: f.duration_sec || null,
        artists: includeArt ? [{ name: tArt, ncm_id: null, ncm_name: null, unlinked: true }] : [],
        inherit_album_artists: !isVA,
        language: null,
        genres: null,
        file_id: f.id,
        file_path: f.file_path,
        file_name: f.file_name,
        file_size: fSize,
        is_oversized: oversized,
        file_duration_sec: f.duration_sec || null,
        _file: f.file,
        is_lossless: f.is_lossless,
        match_confidence: conf,
        match_issues: issues,
      };
    });

    const merged = normalizeContiguousDiscs([...baseTracks, ...appended], trackNumberMode);
    return { tracks: merged, appendedCount: appended.length };
  }

  const FOLDER_CATNO_NOISE = new Set([
    "FLAC", "MP3", "WAV", "APE", "ALAC", "AAC", "OGG", "M4A", "WEB", "EAC", "RIP", "CUE", "LOG",
    "CD1", "CD2", "CD3", "CD4", "2CD", "3CD", "4CD", "LP2", "2LP", "3LP", "SACD", "SHM", "UHQCD",
    "BSCD2", "HQCD", "XRCD", "16BIT", "24BIT", "44KHZ", "48KHZ", "96KHZ", "192KHZ", "320K", "VBR",
  ]);

  function extractFolderHints(folderName) {
    const raw = String(folderName || "").trim();
    const low = raw.toLowerCase();
    const hints = {
      year: null,
      keywords: [],
      countries: [],
      catnoCandidates: [],
      inferredArtist: "",
      inferredAlbum: "",
      releaseGroup: "",
    };
    if (!raw) return hints;

    // Prefer year inside parentheses/brackets, e.g. "(1992)" or "[2014 Remaster]"
    const bracketYears = [];
    for (const m of raw.matchAll(/[(\[][^)\]]*?\b(19[5-9]\d|20[0-3]\d)\b[^)\]]*?[)\]]/g)) {
      bracketYears.push(parseInt(m[1], 10));
    }
    if (bracketYears.length) {
      hints.year = bracketYears[bracketYears.length - 1];
    } else {
      const ym = raw.match(/\b(19[5-9]\d|20[0-3]\d)\b/);
      if (ym) hints.year = parseInt(ym[1], 10);
    }

    const kwRules = [
      ["deluxe", /\bdeluxe\b|豪华版/i],
      ["expanded", /\bexpanded\b|扩展版/i],
      ["remaster", /\bremaster(?:ed)?\b|重制/i],
      ["anniversary", /\banniversary\b|\b\d{1,2}(?:th|st|nd|rd)\b|周年/i],
      ["special", /\bspecial\b|特别版/i],
      ["bonus", /\bbonus\b|加曲|附赠/i],
      ["limited", /\blimited\b|限定/i],
      ["complete", /\bcomplete\b|完整版/i],
      ["collector", /\bcollector(?:'?s)?\b|典藏/i],
      ["reissue", /\breissue\b|\brepress\b|再版/i],
      ["digital", /\b(?:web|digital|flac|bandcamp|qobuz|tidal)\b/i],
      ["vinyl", /\b(?:vinyl|lp|2lp|3lp)\b|黑胶/i],
      ["cd", /\b(?:\d*cd|sacd|shm-?cd|hqcd|uhqcd)\b/i],
      ["mono", /\bmono\b/i],
      ["live", /\blive\b/i],
      ["acoustic", /\bacoustic\b/i],
      ["instrumental", /\binstrumental\b/i],
      ["extended", /\bextended\b/i],
      ["box", /\bbox(?:\s*set)?\b/i],
    ];
    for (const [k, re] of kwRules) {
      if (re.test(raw)) hints.keywords.push(k);
    }

    const countryRules = [
      ["Japan", /\b(?:japan|jpn|jp)\b|日版|日本/i],
      ["UK", /\buk\b|英版/i],
      ["US", /\b(?:us|usa)\b|美版/i],
      ["Europe", /\b(?:europe|eu)\b|欧版/i],
      ["Germany", /\b(?:germany|ger)\b|德版/i],
      ["France", /\b(?:france|fra)\b|法版/i],
      ["Taiwan", /\b(?:taiwan|tw)\b|台版/i],
      ["Hong Kong", /\b(?:hong\s*kong|hk)\b|港版/i],
      ["Korea", /\b(?:korea|kr)\b|韩版/i],
    ];
    for (const [c, re] of countryRules) {
      if (re.test(raw)) {
        hints.countries.push(c);
        if (c === "Japan" && !hints.keywords.includes("japan")) hints.keywords.push("japan");
      }
    }

    // Extract catalog-number-like tokens inside brackets/parens (e.g. WARPCD21, AMB 3922 CD, WPCR-12345)
    const catSet = new Set();
    for (const seg of raw.matchAll(/[(\[]([^)\]]+)[)\]]/g)) {
      const inner = seg[1];
      for (const cm of inner.matchAll(/\b([A-Za-z]{2,6})([-_\s]?)(\d{2,6})(?:([-_\s]?)([A-Za-z0-9]{1,4}))?\b/g)) {
        const prefix = cm[1].toUpperCase();
        const sep1 = cm[2];
        const digits = cm[3];
        const suffix = (cm[5] || "").toUpperCase();
        const tok = cm[0].trim();
        const norm = tok.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
        if (FOLDER_CATNO_NOISE.has(prefix) || FOLDER_CATNO_NOISE.has(norm)) continue;
        if (/^(?:BIT|KHZ|HZ|KBPS|FLAC|WAV|MP3|APE|ALAC|WEB|RIP|EAC)$/.test(suffix)) continue;
        if (sep1 === " " && /^(?:19\d{2}|20\d{2})$/.test(digits) && !suffix) continue;
        if (norm.length >= 4 && norm.length <= 16 && !/^\d+$/.test(norm)) {
          catSet.add(tok);
        }
      }
    }
    hints.catnoCandidates = Array.from(catSet);

    // Extract trailing scene release group if present (e.g. ...-WEB-1997-LOSSLESS-NMT -> "NMT")
    const grpMatch = raw.match(/-(?:WEB|CD|CDR|CDM|CDS|VINYL|VLS|LP|2LP|3LP|FLAC|LOSSLESS|MP3|ALAC|WAV|24BIT|16BIT|19\d{2}|20\d{2})(?:-[A-Za-z0-9()]+)*-([A-Za-z0-9]{2,12})$/i);
    if (grpMatch && !/^(?:FLAC|LOSSLESS|MP3|WAV|ALAC|WEB|CD|VINYL|LP|19\d{2}|20\d{2}|24BIT|16BIT|REMASTER(?:ED)?|DELUXE|BONUS)$/i.test(grpMatch[1])) {
      hints.releaseGroup = grpMatch[1];
    }

    // Infer "Artist - Album" from cleaned folder name (supports both standard "Artist - Album" and scene "Artist_Name-Album_Name-(CAT)-WEB-1997-GRP")
    let cleaned = raw
      .replace(/^\s*(?:\[\d{4}\]|\(\d{4}\))\s*/, "")
      .replace(/\s*\[[^\]]*\]\s*/g, " ")
      .replace(/\s*\(\s*(?:19\d{2}|20\d{2}|flac|wav|mp3|web|cd|\d+cd|vinyl|lp|remaster[^)]*|deluxe[^)]*|japan[^)]*)\s*\)\s*/gi, " ")
      .replace(/\s+/g, " ")
      .trim();
    const parts = cleaned.split(/\s+[-–—]\s+/);
    if (parts.length >= 2 && parts[0].trim() && parts[1].trim()) {
      hints.inferredArtist = parts[0].trim();
      hints.inferredAlbum = parts.slice(1).join(" - ").trim();
    } else if (!/\s+[-–—]\s+/.test(raw) && raw.includes("_") && raw.includes("-")) {
      // Scene-style folder name: e.g. Lost_Tribe-The_Distant_Voices_EP-(HOOJ054)-WEB-1997-LOSSLESS-NMT
      let sceneBase = raw
        .replace(/-\([^)]+\).*$/i, "")
        .replace(/-(?:WEB|CD|CDR|CDM|CDS|VINYL|VLS|LP|2LP|3LP|FLAC|LOSSLESS|MP3|ALAC|WAV|24BIT|16BIT|19\d{2}|20\d{2})(?:-.*)?$/i, "")
        .replace(/\s*\[[^\]]*\]\s*/g, " ")
        .trim();
      const sParts = sceneBase.split(/-+/).map((x) => x.replace(/_/g, " ").replace(/\s+/g, " ").trim()).filter(Boolean);
      if (sParts.length >= 2) {
        hints.inferredArtist = sParts[0];
        hints.inferredAlbum = sParts.slice(1).join(" - ");
      } else if (sParts.length === 1 && !/^(?:music|audio|album|cd\d*|disc\d*)$/i.test(sParts[0])) {
        hints.inferredAlbum = sParts[0];
      }
    } else if (cleaned && !/^(?:music|audio|album|cd\d*|disc\d*|new folder|新建文件夹)$/i.test(cleaned)) {
      hints.inferredAlbum = cleaned;
    }
    if (low.includes("bonus") && !hints.keywords.includes("bonus")) hints.keywords.push("bonus");
    return hints;
  }

  function pickMostCommonStringWithCount(list) {
    const counts = new Map();
    let total = 0;
    for (const item of list || []) {
      const s = String(item || "").trim();
      if (!s) continue;
      total += 1;
      const k = s.toLowerCase();
      const prev = counts.get(k);
      if (prev) prev.count += 1;
      else counts.set(k, { value: s, count: 1 });
    }
    let best = null;
    for (const entry of counts.values()) {
      if (!best || entry.count > best.count) best = entry;
    }
    return best ? { value: best.value, count: best.count, total, distinct: counts.size } : { value: "", count: 0, total: 0, distinct: 0 };
  }

  function pickMostCommonString(list) {
    return pickMostCommonStringWithCount(list).value;
  }

  function isGenericVariousArtistName(name) {
    return /^(?:various|various artists|va|v\.a\.|群星|合辑)$/i.test(String(name || "").trim());
  }

  function inferCommonArtistFromFilenames(audioFiles) {
    const candidates = [];
    for (const f of audioFiles || []) {
      const stem = getStem(f && f.file_name);
      // Match "01-lost_tribe-angel..." or "01 - Lost Tribe - Angel"
      const mScene = stem.match(/^\s*(?:(?:cd|disc)\s*\d+[-_.\s]*)?\d{1,3}[-_.]+([^-]+)-/i);
      const mSpaced = stem.match(/^\s*(?:(?:cd|disc)\s*\d+[-_.\s]*)?\d{1,3}\s*[-._\s]+\s*([^-–—]+?)\s+[-–—]\s+/i);
      const rawArt = (mSpaced && mSpaced[1]) || (mScene && mScene[1]) || "";
      const cleanArt = rawArt.replace(/_/g, " ").replace(/\s+/g, " ").trim();
      if (cleanArt && cleanArt.length >= 2 && cleanArt.length <= 60 && !/^\d+$/.test(cleanArt)) {
        candidates.push(cleanArt);
      }
    }
    if (!candidates.length) return "";
    const top = pickMostCommonStringWithCount(candidates);
    if (top.value && !isGenericVariousArtistName(top.value) && top.count >= Math.max(2, Math.ceil((audioFiles || []).length * 0.6))) {
      return top.value === top.value.toLowerCase()
        ? formatTrackTitle(top.value, "title_all")
        : top.value;
    }
    return "";
  }

  function autoParenthesizeMixSuffix(title) {
    const s = String(title || "").trim();
    if (!s || /[(\[]/.test(s)) return s;

    // 1) Explicit dash separator before any version / remix / dub / edit phrase (e.g. "Angel - Matt Darey Remix")
    const dashRe = /^(.+?)\s+[-–—]{1,2}\s+([^–—]+?\b(?:original\s+mix|original\s+version|original\s+edit|radio\s+edit|radio\s+mix|radio\s+version|single\s+edit|single\s+mix|single\s+version|album\s+version|album\s+mix|extended\s+mix|extended\s+version|extended\s+dub|club\s+mix|club\s+dub|vocal\s+mix|dub\s+mix|dub\s+version|instrumental(?:\s+mix|\s+version)?|a\s*cappella|acapella|bonus\s+track|acoustic(?:\s+version)?|live|demo|remaster(?:ed)?|mix|remix|dub|edit|rework|refix|bootleg|vip|version))$/i;
    const md = s.match(dashRe);
    if (md && md[1].trim() && md[2].trim()) {
      return `${md[1].trim()} (${md[2].trim()})`;
    }

    // 2) Well-known multi-word / fixed mix & version suffixes without dash (e.g. "Angel Original Mix", "Track Radio Mix", "Song Club Dub", "Angel Edit")
    const fixedSuffixRe = /^(.+?)\s+((?:(?:original|radio|single|album|extended|club|vocal|deep|tech|acid|hard|dark|progressive|trance|house|ambient|acoustic|live|vip|short|long|full|main|alternate|alternative|bonus|special|classic|final|rough|clean|dirty|explicit|unedited|uncut|7"|12"|instrumental)\s+(?:(?:original|club|extended|radio|vocal)\s+)?(?:mix|remix|dub|edit|version|rework))|(?:original\s+mix|original\s+version|original\s+edit|radio\s+edit|radio\s+mix|radio\s+version|single\s+edit|single\s+mix|album\s+version|extended\s+mix|extended\s+version|club\s+mix|club\s+dub|vocal\s+mix|dub\s+mix|dub\s+version|bonus\s+track|a\s+cappella|acapella|instrumental|remastered|remaster|remix|edit|dub))$/i;
    const mf = s.match(fixedSuffixRe);
    if (mf && mf[1].trim() && mf[2].trim()) {
      return `${mf[1].trim()} (${mf[2].trim()})`;
    }
    return s;
  }

  function formatLocalFilenameAsTitle(af, context = {}) {
    if (!af) return "";
    const rawStem = getStem(af.file_name || "").trim();
    if (!rawStem) return String(af.tag_title || "").trim();

    let s = rawStem;
    // 1) Strip leading disc/track number prefix (e.g. "01-", "01. ", "1-02_", "CD1-03 - ")
    s = s.replace(/^\s*(?:(?:cd|disc|disk)\s*\d+[-_.\s]*)?\d{1,3}\s*[-._\s]+\s*/i, "");
    // If stem was purely a track number (e.g. "01.flac"), fall back to embedded tag title
    if (!s || /^\d+$/.test(s)) {
      return String(af.tag_title || rawStem).trim();
    }

    // 2) Strip trailing scene release group tag (e.g. "-nmt" matching folder group "NMT")
    const relGroup = String(context.releaseGroup || "").trim();
    if (relGroup) {
      const escapedGrp = relGroup.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      s = s.replace(new RegExp(`[-_\\s]+${escapedGrp}$`, "i"), "");
    } else if (rawStem.includes("_") && /^[a-z0-9_()\-\s.]+$/.test(rawStem)) {
      // Scene lowercase underscore filename fallback: strip short trailing group suffix like "-nmt" when preceded by another "-"
      if ((s.match(/-/g) || []).length >= 2) {
        s = s.replace(/-[a-z0-9]{2,6}$/, "");
      }
    }

    // 3) Helper to build flexible regex matching an artist/album name across spaces, underscores, and hyphens
    const stripLeadingEntity = (str, entityName) => {
      const cleanEnt = String(entityName || "").trim();
      if (!cleanEnt || cleanEnt.length < 2) return str;
      const tokens = cleanEnt
        .split(/[\s_\-–—.]+/)
        .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
        .filter(Boolean);
      if (!tokens.length) return str;
      const pat = tokens.join("[\\s_\\-–—.]+");
      const re = new RegExp(`^${pat}(?:\\s*[-–—]+\\s*|__+|\\s+-\\s+)`, "i");
      const next = str.replace(re, "").trim();
      return next || str;
    };

    const entitiesToStrip = [];
    if (Array.isArray(context.albumArtists)) entitiesToStrip.push(...context.albumArtists);
    if (Array.isArray(context.trackArtists)) entitiesToStrip.push(...context.trackArtists);
    if (af.tag_album_artist) entitiesToStrip.push(af.tag_album_artist);
    if (af.tag_artist) entitiesToStrip.push(af.tag_artist);
    if (context.albumTitle) entitiesToStrip.push(context.albumTitle);
    if (af.tag_album) entitiesToStrip.push(af.tag_album);
    // Longest entities first so "Lost Tribe feat. X" is tried before "Lost Tribe"
    const uniqueEntities = [...new Set(entitiesToStrip.map((x) => String(x || "").trim()).filter(Boolean))]
      .sort((a, b) => b.length - a.length);
    for (let pass = 0; pass < 2; pass++) {
      let changed = false;
      for (const ent of uniqueEntities) {
        const next = stripLeadingEntity(s, ent);
        if (next !== s && next.length >= 1) {
          s = next;
          changed = true;
        }
      }
      if (!changed) break;
    }

    // 4) Decode Scene double-underscore parentheses BEFORE collapsing underscores
    //    e.g. "angel__original_mix" / "angel__four_four_mix__" -> "angel (original_mix)" / "angel (four_four_mix)"
    if (!/[(\[]/.test(s) && s.includes("__")) {
      const wrapped = s.match(/^(.+?)\s*_{2,}\s*([^_](?:.*?[^_])?)\s*_{2,}$/);
      if (wrapped && wrapped[1].trim() && wrapped[2].trim()) {
        s = `${wrapped[1].trim()} (${wrapped[2].trim()})`;
      } else {
        const dIdx = s.indexOf("__");
        const head = s.slice(0, dIdx).trim();
        const tail = s.slice(dIdx + 2).replace(/^_+|_+$/g, "").trim();
        if (head && tail) {
          s = `${head} (${tail})`;
        }
      }
    }

    // 5) Replace underscores, normalize stray leading/trailing dashes & parenthesis spacing
    s = s
      .replace(/_+/g, " ")
      .replace(/^[\s\-–—.]+/, "")
      .replace(/[\s\-–—]+$/, "")
      .replace(/\(\s+/g, "(")
      .replace(/\s+\)/g, ")")
      .replace(/\[\s+/g, "[")
      .replace(/\s+\]/g, "]")
      .replace(/\s{2,}/g, " ")
      .trim();

    if (!s) return String(af.tag_title || rawStem).trim();

    // 6) Auto-parenthesize common Mix / Remix / Dub / Edit / Radio Mix suffixes when not yet wrapped
    s = autoParenthesizeMixSuffix(s);

    // 7) If filename was pure lowercase scene style (contains Latin letters & zero uppercase letters), format cleanly
    if (/[a-z]/.test(s) && !/[A-Z]/.test(s)) {
      s = formatTrackTitle(s, context.formatMode || "title_all", context.customUpperWords || "");
    }
    return s;
  }

  function buildLocalAudioProfile(audioFiles, folderName = "") {
    const allFiles = audioFiles || [];
    const supportedLossless = allFiles.filter((f) => f.is_lossless && isAudioFormatSupported(f.ext || f.file_name));
    const supportedAny = allFiles.filter((f) => isAudioFormatSupported(f.ext || f.file_name));
    const pool = supportedLossless.length ? supportedLossless : supportedAny.length ? supportedAny : allFiles;
    const hints = extractFolderHints(folderName);

    const discSet = new Set(pool.map((f) => parseInt(f.disc || 1, 10) || 1));
    const discCount = Math.max(1, discSet.size, ...Array.from(discSet, (d) => (d <= 20 ? d : 1)));

    const tagAlbum = pickMostCommonString(pool.map((f) => f.tag_album));
    const rawTagAlbumArtist = pickMostCommonString(pool.map((f) => f.tag_album_artist));
    const tagAlbumArtist = rawTagAlbumArtist && !isGenericVariousArtistName(rawTagAlbumArtist) ? rawTagAlbumArtist : "";

    const trackArtistStats = pickMostCommonStringWithCount(pool.map((f) => f.tag_artist));
    const primaryTrackArtistStats = pickMostCommonStringWithCount(
      pool.map((f) => String(f.tag_artist || "").replace(/\s+(?:feat\.?|ft\.?|featuring|vs\.?|pres\.?|presents)\s+.*$/i, "").trim())
    );
    let tagArtist = tagAlbumArtist;
    if (!tagArtist && trackArtistStats.value && !isGenericVariousArtistName(trackArtistStats.value)) {
      if (trackArtistStats.distinct <= 2 || trackArtistStats.count >= Math.ceil(trackArtistStats.total * 0.5)) {
        tagArtist = trackArtistStats.value;
      }
    }
    if (!tagArtist && primaryTrackArtistStats.value && !isGenericVariousArtistName(primaryTrackArtistStats.value)) {
      if (primaryTrackArtistStats.distinct <= 2 || primaryTrackArtistStats.count >= Math.ceil(primaryTrackArtistStats.total * 0.5)) {
        tagArtist = primaryTrackArtistStats.value;
      }
    }
    const inferredFilenameArtist = !tagArtist && !hints.inferredArtist ? inferCommonArtistFromFilenames(pool) : "";

    const tagLabel = pickMostCommonString(pool.map((f) => f.tag_label));
    const tagCatno = pickMostCommonString(pool.map((f) => f.tag_catno));
    const tagYears = pool.map((f) => f.tag_year).filter((y) => Number.isInteger(y) && y >= 1900 && y <= 2035);
    const tagYear = tagYears.length ? tagYears[0] : null;

    // Also inspect track titles for bonus/remix/live/remaster edition clues
    const kwSet = new Set(hints.keywords);
    const trackText = pool.map((f) => `${f.tag_title || ""} ${f.file_name || ""}`).join(" ");
    if (/\bbonus\b/i.test(trackText)) kwSet.add("bonus");
    if (/\bremaster(?:ed)?\b/i.test(trackText)) kwSet.add("remaster");
    if (/\bdemo\b/i.test(trackText)) kwSet.add("deluxe");

    const catnoCandidates = [...hints.catnoCandidates];
    if (tagCatno && !catnoCandidates.includes(tagCatno)) catnoCandidates.unshift(tagCatno);

    const totalDurationSec = pool.reduce((acc, f) => acc + (Number(f.duration_sec) || 0), 0);

    return {
      folderName: String(folderName || "").trim(),
      releaseGroup: hints.releaseGroup || "",
      trackCount: pool.length,
      discCount,
      totalDurationSec,
      losslessCount: supportedLossless.length,
      allLossless: pool.length > 0 && pool.every((f) => f.is_lossless),
      album: tagAlbum || hints.inferredAlbum || "",
      artist: tagArtist || hints.inferredArtist || inferredFilenameArtist || "",
      year: tagYear || hints.year || null,
      label: tagLabel || "",
      catno: tagCatno || "",
      catnoCandidates,
      keywords: Array.from(kwSet),
      countries: hints.countries,
    };
  }

  function formatLoadedFolderDisplayName(folderName, profile) {
    const raw = String(folderName || "").trim();
    const artist = String((profile && profile.artist) || "").trim();
    const album = String((profile && profile.album) || "").trim();
    if (!raw || raw === "已选目录") {
      if (artist && album) return `${artist} - ${album}`;
      return raw || "已选目录";
    }
    if (/[-–—]/.test(raw)) return raw;
    if (artist && album) {
      const escArt = artist.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const escAlb = album.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const m = raw.match(new RegExp(`^(${escArt})\\s+(${escAlb}.*)$`, "i"));
      if (m) return `${m[1]} - ${m[2]}`;
    }
    return raw;
  }

  const LOW_EDITION_MATCH_THRESHOLD = 75;

  function evaluateCandidateAgainstLocal(candidate, localFiles, trackNumberMode = "per_disc") {
    const allFiles = localFiles || [];
    const supportedLossless = allFiles.filter((f) => f.is_lossless && isAudioFormatSupported(f.ext || f.file_name));
    const supportedAny = allFiles.filter((f) => isAudioFormatSupported(f.ext || f.file_name));
    const pool = supportedLossless.length ? supportedLossless : supportedAny.length ? supportedAny : allFiles;
    const rawTracks = (candidate && candidate.tracks) || [];
    if (!rawTracks.length || !pool.length) {
      return {
        valid: false,
        compositeScore: -1,
        matchRate: 0,
        contentMatchRate: 0,
        isLowConfidence: true,
        matchedCount: 0,
        trackCount: rawTracks.length,
        localCount: pool.length,
        missingCount: rawTracks.length,
        unmatchedCount: pool.length,
        exactTrackCount: false,
        discCountMatch: false,
        avgDurationDiffSec: null,
        maxDurationDiffSec: null,
        durCloseness: 0,
        mismatchDetails: !rawTracks.length ? ["该候选版本未提供曲目列表"] : ["尚未导入本地音频文件"],
      };
    }

    const numbered = renumberTracks(rawTracks, trackNumberMode);
    const { matchedTracks, missing, unmatchedCount } = rematchLocalFilesToTracks(numbered, allFiles);
    const trackCount = matchedTracks.length;
    const localCount = pool.length;
    const matchedCount = trackCount - missing;
    const denom = Math.max(trackCount, localCount);

    const candDiscs = new Set(matchedTracks.map((t) => parseInt(t.disc || 1, 10) || 1)).size;
    const localDiscs = new Set(pool.map((f) => parseInt(f.disc || 1, 10) || 1)).size;
    const smartDiscEval = evaluateSmartDiscSplit(numbered, {
      platform: candidate.platform,
      media_formats: candidate.media_formats,
      disc_headings: candidate.disc_headings,
      raw_type: candidate.raw_type,
      edition_note: candidate.edition_note,
      localDiscCount: localDiscs,
    });
    const smartCandDiscs = smartDiscEval.isMultiDiscRaw && !smartDiscEval.keepMultiDisc ? 1 : candDiscs;
    const exactTrackCount = trackCount === localCount;
    const discCountMatch = candDiscs === localDiscs || smartCandDiscs === localDiscs;

    const confSum = matchedTracks.reduce((acc, t) => acc + (t._file ? Number(t.match_confidence) || 0 : 0), 0);
    const avgTrackConf = confSum / Math.max(1, trackCount);
    const coverageRatio = matchedCount / Math.max(1, denom);
    const matchRate = Math.round((confSum / Math.max(1, denom)) * 1000) / 10;

    // Pure content/metadata match rate (excludes lossy/size format penalties so a 100%-matching MP3 album isn't falsely called wrong-edition!)
    const poolById = new Map(pool.map((f) => [f.id, f]));
    let contentSum = 0;
    for (const t of matchedTracks) {
      if (!t._file || !t.file_id) continue;
      const af = poolById.get(t.file_id);
      if (!af) continue;
      const [cSc] = scoreAudioMatch(t, {
        ...af,
        is_lossless: true,
        is_ncm_supported: true,
        is_oversized: false,
        file_size: 1024,
      });
      contentSum += cSc;
    }
    const contentMatchRate = Math.round((contentSum / Math.max(1, denom)) * 1000) / 10;
    const isLowConfidence = contentMatchRate < LOW_EDITION_MATCH_THRESHOLD;

    const durDiffs = [];
    for (const t of matchedTracks) {
      if (t._file && t.duration_sec && t.file_duration_sec) {
        durDiffs.push(Math.abs(t.duration_sec - t.file_duration_sec));
      }
    }
    const avgDurationDiffSec = durDiffs.length
      ? Math.round((durDiffs.reduce((a, b) => a + b, 0) / durDiffs.length) * 10) / 10
      : null;
    const maxDurationDiffSec = durDiffs.length ? Math.max(...durDiffs) : null;

    // Neutral 0.84 when candidate omits printed durations (common on Discogs vinyl/CD),
    // while verified exact durations (0~2s) earn 0.94~1.00 and large diffs (>10s) drop sharply.
    let durCloseness = 0.84;
    if (avgDurationDiffSec !== null) {
      if (avgDurationDiffSec <= 5) {
        durCloseness = 1 - avgDurationDiffSec * 0.03; // 0s->1.00, 2s->0.94, 5s->0.85
      } else {
        durCloseness = Math.max(0, 0.85 - (avgDurationDiffSec - 5) * 0.04); // 10s->0.65, 20s->0.25, 26s+->0
      }
    }

    const avgContentConf = contentSum / Math.max(1, trackCount);
    const compositeScore =
      Math.round(
        (coverageRatio * 0.45 +
          avgContentConf * 0.35 +
          durCloseness * 0.12 +
          (exactTrackCount ? 0.05 : 0) +
          (discCountMatch ? 0.03 : 0)) *
          10000
      ) / 100;

    // Build concise human-readable mismatch breakdown for hover tooltip on candidate match badge
    const mismatchDetails = [];
    if (!exactTrackCount) {
      mismatchDetails.push(`曲目总数不一致：官方 ${trackCount} 首 vs 本地 ${localCount} 首`);
    }
    if (!discCountMatch) {
      mismatchDetails.push(`分碟数不一致：官方 ${candDiscs} 碟 vs 本地 ${localDiscs} 碟`);
    }
    if (missing > 0) {
      const missNames = matchedTracks
        .filter((t) => !t._file)
        .slice(0, 3)
        .map((t) => `#${t.track_number}《${t.title || "未命名"}》`)
        .join("、");
      mismatchDetails.push(`有 ${missing} 首官方曲目未匹配到本地音频${missNames ? `（${missNames}${missing > 3 ? " 等" : ""}）` : ""}`);
    }
    if (unmatchedCount > 0) {
      const usedFids = new Set(matchedTracks.map((t) => t.file_id).filter(Boolean));
      const extraNames = pool
        .filter((f) => !usedFids.has(f.id))
        .slice(0, 3)
        .map((f) => f.file_name)
        .join("、");
      mismatchDetails.push(`有 ${unmatchedCount} 个本地音频未在官方曲目表中找到${extraNames ? `（${extraNames}${unmatchedCount > 3 ? " 等" : ""}）` : ""}`);
    }
    const perTrackIssues = [];
    for (const t of matchedTracks) {
      if (!t._file || !t.file_id) continue;
      const af = poolById.get(t.file_id);
      if (!af) continue;
      const [cSc, cIss] = scoreAudioMatch(t, {
        ...af,
        is_lossless: true,
        is_ncm_supported: true,
        is_oversized: false,
        file_size: 1024,
      });
      if (cIss.length || cSc < 0.999) {
        const localHint = af.tag_title && cleanMatchText(af.tag_title) !== cleanMatchText(t.title) ? `本地标签：${af.tag_title}` : "";
        const issText = cIss.length ? cIss.join("；") : `匹配 ${Math.round(cSc * 100)}%`;
        perTrackIssues.push(
          `D${t.disc || 1} #${t.track_number}《${t.title || "未命名"}》(${Math.round(cSc * 100)}%)：${issText}${localHint && !issText.includes(af.tag_title) ? `（${localHint}）` : ""}`
        );
      }
    }
    if (perTrackIssues.length) {
      const limit = 8;
      mismatchDetails.push(...perTrackIssues.slice(0, limit));
      if (perTrackIssues.length > limit) {
        mismatchDetails.push(`…其余 ${perTrackIssues.length - limit} 首曲目亦存在差异`);
      }
    }
    if (!mismatchDetails.length) {
      mismatchDetails.push(
        avgDurationDiffSec !== null
          ? `所有曲目名称、分碟、音轨号与时长均完全吻合（平均时长差 ${avgDurationDiffSec}s）`
          : "所有曲目名称、分碟与音轨号均完全吻合（该源未标注单曲时长）"
      );
    }

    return {
      valid: true,
      compositeScore,
      matchRate,
      contentMatchRate,
      isLowConfidence,
      matchedCount,
      trackCount,
      localCount,
      missingCount: missing,
      unmatchedCount,
      exactTrackCount,
      discCountMatch,
      avgDurationDiffSec,
      maxDurationDiffSec,
      durCloseness: Math.round(durCloseness * 1000) / 1000,
      mismatchDetails,
    };
  }

  function formatLabelDiscogs(rawLabel, customUpperWords = "") {
    const s = String(rawLabel || "").trim();
    if (!s) return "";
    if (/^no\s+label$/i.test(s)) return "No Label";
    return formatTrackTitle(s, "title_all", customUpperWords || "");
  }

  function formatDetectedAlbumArtistPhrase(profile) {
    const alb = String((profile && profile.album) || "").trim();
    const art = String((profile && profile.artist) || "").trim();
    const parts = [];
    if (alb) parts.push(`专辑名称为「${alb}」`);
    if (art) parts.push(`艺人名称为「${art}」`);
    return parts.length ? `检测到${parts.join("，")}，` : "";
  }

  function classifyOverallMatchBadgeState(rate, hasIssues, threshold = 95) {
    if (rate >= 100 && !hasIssues) return "perfect";
    const thr = Number(threshold) || 95;
    if (rate >= thr) return "good";
    return "imperfect";
  }

  function isFormMatchingCandidate(formSnap, candidate, expectedDate = "", expectedCompany = "") {
    if (!formSnap || !candidate) return false;
    const normLow = (s) => String(s || "").trim().toLowerCase();
    if (normLow(formSnap.title) !== normLow(candidate.title)) return false;
    if (normalizeNcmAlbumType(formSnap.type) !== normalizeNcmAlbumType(candidate.release_type)) return false;
    const candLabel = normLow(expectedCompany || candidate.normalized_label || candidate.label);
    if (normLow(formSnap.company) !== candLabel) return false;
    const expDate = normLow(expectedDate || candidate.release_date);
    if (expDate && normLow(formSnap.date) !== expDate) return false;
    if (candidate.is_various_artists) {
      if (!formSnap.isVA) return false;
    } else {
      if (formSnap.isVA) return false;
      const fa = (formSnap.artists || []).map((a) => normLow(a)).filter(Boolean);
      const ca = (candidate.artists || []).map((a) => normLow(a)).filter(Boolean);
      if (fa.length !== ca.length || fa.some((x, i) => x !== ca[i])) return false;
    }
    const cTracks = candidate.tracks || [];
    if (cTracks.length) {
      if (!formSnap.hasReferenceTracklist) return false;
      const fTracks = formSnap.tracks || [];
      if (fTracks.length !== cTracks.length) return false;
      const smartEval = evaluateSmartDiscSplit(cTracks, {
        platform: candidate.platform,
        media_formats: candidate.media_formats,
        disc_headings: candidate.disc_headings,
        raw_type: candidate.raw_type,
        edition_note: candidate.edition_note,
      });
      const allowAutoMergedSingleDisc = smartEval.isMultiDiscRaw && !smartEval.keepMultiDisc;
      for (let i = 0; i < cTracks.length; i++) {
        const fDisc = parseInt(fTracks[i].disc || 1, 10) || 1;
        const cDisc = parseInt(cTracks[i].disc || 1, 10) || 1;
        if (fDisc !== cDisc && !(allowAutoMergedSingleDisc && fDisc === 1)) return false;
        if (normLow(fTracks[i].title) !== normLow(cTracks[i].title)) return false;
      }
    }
    return true;
  }

  function pickBestCandidateForLocal(
    candidates,
    localFiles,
    priorityOrder = DEFAULT_SOURCE_PRIORITY,
    trackNumberMode = "per_disc"
  ) {
    const list = candidates || [];
    const pMap = getSourcePriorityMap(priorityOrder);
    let bestIdx = -1;
    let bestEval = null;

    list.forEach((c, idx) => {
      c._is_best_local_match = false;
      const ev = evaluateCandidateAgainstLocal(c, localFiles, trackNumberMode);
      c._local_eval = ev;
      if (!ev.valid) return;
      if (bestIdx < 0) {
        bestIdx = idx;
        bestEval = ev;
        return;
      }
      const scoreDiff = ev.compositeScore - bestEval.compositeScore;
      if (Math.abs(scoreDiff) > 0.35) {
        if (scoreDiff > 0) {
          bestIdx = idx;
          bestEval = ev;
        }
        return;
      }
      // Tie-break within 0.35 pts: exact track count -> tighter duration -> platform priority -> first release
      if (ev.exactTrackCount !== bestEval.exactTrackCount) {
        if (ev.exactTrackCount) {
          bestIdx = idx;
          bestEval = ev;
        }
        return;
      }
      const da = ev.avgDurationDiffSec ?? 999;
      const db = bestEval.avgDurationDiffSec ?? 999;
      if (Math.abs(da - db) > 1.5 && da < 999 && db < 999) {
        if (da < db) {
          bestIdx = idx;
          bestEval = ev;
        }
        return;
      }
      const pa = pMap[c.platform] ?? 99;
      const pb = pMap[list[bestIdx].platform] ?? 99;
      if (pa !== pb) {
        if (pa < pb) {
          bestIdx = idx;
          bestEval = ev;
        }
        return;
      }
      if (c.is_first_release !== list[bestIdx].is_first_release) {
        if (c.is_first_release) {
          bestIdx = idx;
          bestEval = ev;
        }
        return;
      }
      const ta = getCandidateLabelTrustRank(c);
      const tb = getCandidateLabelTrustRank(list[bestIdx]);
      if (ta !== tb) {
        if (ta > tb) {
          bestIdx = idx;
          bestEval = ev;
        }
      }
    });

    if (bestIdx >= 0) {
      list[bestIdx]._is_best_local_match = true;
    }
    return {
      bestIdx,
      bestCandidate: bestIdx >= 0 ? list[bestIdx] : null,
      bestEval,
    };
  }

  function reconcileSearchResultWithLocalState(
    data,
    currentLocalFiles,
    priorityOrder = DEFAULT_SOURCE_PRIORITY,
    trackNumberMode = "per_disc",
    startedLocalRev = 0,
    currentLocalRev = 0
  ) {
    const rawList = Array.isArray(data && data.candidates) ? data.candidates.slice() : [];
    const rawFiltered = Array.isArray(data && data.filtered_candidates) ? data.filtered_candidates.slice() : [];
    const hasCurrentLocal = Array.isArray(currentLocalFiles) && currentLocalFiles.length > 0;
    const qAlb = String((data && data.query_album) || "").trim();
    const qArt = String((data && data.query_artist) || "").trim();

    if (!hasCurrentLocal) {
      const cleanedPrimary = rawList.filter((c) => !(c && c._discogs_extra_best));
      const cleanedFiltered = rawFiltered.filter((c) => !(c && c._discogs_extra_best));
      [...cleanedPrimary, ...cleanedFiltered].forEach((c) => {
        if (!c) return;
        delete c._local_eval;
        delete c._is_best_local_match;
      });
      if (qAlb && cleanedFiltered.length) {
        const combined = [...cleanedPrimary, ...cleanedFiltered];
        annotateCandidatesLabelTrust(combined);
        sortCandidatesByPriority(combined, priorityOrder);
        const part = partitionCandidatesByRelevance(combined, qAlb, qArt, []);
        annotateCandidatesLabelTrust(part.primary);
        sortCandidatesByPriority(part.primary, priorityOrder);
        return {
          candidates: part.primary,
          filteredCandidates: part.filtered,
          bestLocal: null,
          discogsProbeStats: null,
          hasActiveLocal: false,
          droppedExtraBest: part.primary.length !== rawList.length,
        };
      }
      return {
        candidates: cleanedPrimary,
        filteredCandidates: cleanedFiltered,
        bestLocal: null,
        discogsProbeStats: null,
        hasActiveLocal: false,
        droppedExtraBest: cleanedPrimary.length !== rawList.length,
      };
    }

    const sameRevision = startedLocalRev === currentLocalRev;
    if (sameRevision && data && data.best_local_match && data.best_local_match.bestIdx >= 0) {
      return {
        candidates: rawList,
        filteredCandidates: rawFiltered,
        bestLocal: data.best_local_match,
        discogsProbeStats: data.discogs_probe_stats || null,
        hasActiveLocal: true,
        droppedExtraBest: false,
      };
    }

    const combined = sameRevision
      ? [...rawList, ...rawFiltered]
      : [...rawList, ...rawFiltered].filter((c) => !(c && c._discogs_extra_best));
    annotateCandidatesLabelTrust(combined);
    sortCandidatesByPriority(combined, priorityOrder);
    if (combined.length) {
      pickBestCandidateForLocal(combined, currentLocalFiles, priorityOrder, trackNumberMode);
    }
    const part = qAlb
      ? partitionCandidatesByRelevance(combined, qAlb, qArt, currentLocalFiles)
      : { primary: combined, filtered: [] };
    annotateCandidatesLabelTrust(part.primary);
    sortCandidatesByPriority(part.primary, priorityOrder);
    const bestLocal = part.primary.length
      ? pickBestCandidateForLocal(part.primary, currentLocalFiles, priorityOrder, trackNumberMode)
      : null;
    return {
      candidates: part.primary,
      filteredCandidates: part.filtered,
      bestLocal,
      discogsProbeStats: sameRevision ? (data && data.discogs_probe_stats) || null : null,
      hasActiveLocal: true,
      droppedExtraBest: part.primary.length !== rawList.length,
    };
  }

  function getFileRelativePath(file) {
    return String((file && (file._relPath || file.webkitRelativePath || file.name)) || "");
  }

  function hasDraggedFiles(dataTransfer) {
    if (!dataTransfer) return false;
    try {
      const types = Array.from(dataTransfer.types || []);
      return types.includes("Files");
    } catch (_) {
      return false;
    }
  }

  async function collectDroppedFolderFiles(dataTransfer) {
    if (!dataTransfer) return [];
    const items = Array.from(dataTransfer.items || []);
    const entries = items
      .map((item) => (item && typeof item.webkitGetAsEntry === "function" ? item.webkitGetAsEntry() : null))
      .filter(Boolean);
    if (!entries.length) {
      return Array.from(dataTransfer.files || []);
    }
    const collected = [];
    const walkEntry = async (entry, prefix) => {
      if (!entry) return;
      if (entry.isFile) {
        const file = await new Promise((resolve) => {
          try {
            entry.file(resolve, () => resolve(null));
          } catch (_) {
            resolve(null);
          }
        });
        if (file) {
          file._relPath = `${prefix}${file.name}`;
          collected.push(file);
        }
      } else if (entry.isDirectory && typeof entry.createReader === "function") {
        const reader = entry.createReader();
        const nextPrefix = `${prefix}${entry.name}/`;
        for (;;) {
          const batch = await new Promise((resolve) => {
            try {
              reader.readEntries(resolve, () => resolve([]));
            } catch (_) {
              resolve([]);
            }
          });
          if (!batch || !batch.length) break;
          for (const child of batch) {
            await walkEntry(child, nextPrefix);
          }
        }
      }
    };
    for (const entry of entries) {
      await walkEntry(entry, "");
    }
    return collected;
  }

  async function collectFilesFromDirectoryHandle(dirHandle, maxDepth = 8, maxFiles = 600) {
    if (!dirHandle || typeof dirHandle.values !== "function") return [];
    const collected = [];
    const rootPrefix = dirHandle.name ? `${dirHandle.name}/` : "";
    const walk = async (handle, prefix, depth) => {
      if (!handle || depth > maxDepth || collected.length >= maxFiles) return;
      for await (const entry of handle.values()) {
        if (collected.length >= maxFiles) break;
        if (!entry) continue;
        if (entry.kind === "file") {
          const ext = getExt(entry.name || "");
          if (!LOSSLESS_EXTS.has(ext) && !LOSSY_EXTS.has(ext) && !IMAGE_EXTS.has(ext) && ext !== ".cue") {
            continue;
          }
          try {
            const file = await entry.getFile();
            if (file) {
              file._relPath = `${prefix}${entry.name}`;
              collected.push(file);
            }
          } catch (_) {}
        } else if (entry.kind === "directory") {
          await walk(entry, `${prefix}${entry.name}/`, depth + 1);
        }
      }
    };
    await walk(dirHandle, rootPrefix, 0);
    return collected;
  }

  async function scanLocalFolderFiles(fileList, existingTracks) {
    const files = Array.from(fileList || []);
    const warnings = [];
    const audioFiles = [];
    const localCovers = [];
    const cueFiles = [];
    const seenEmbeddedSizes = new Set();

    for (const file of files) {
      const ext = getExt(file.name);
      const relPath = getFileRelativePath(file);
      if (LOSSLESS_EXTS.has(ext) || LOSSY_EXTS.has(ext)) {
        // Strict ordering priority: Embedded Metadata Attributes > Filename/Folder Number > Alphabetical Order
        const fallbackDisc = inferDiscFromRelPath(relPath, file.name);
        const fallbackTrkNum = inferTrackNumFromStem(getStem(file.name));
        let meta = null;
        if (ext === ".flac") meta = await parseFlacHeader(file);
        else if (ext === ".mp3") meta = await parseMp3Tags(file);
        else if (ext === ".m4a") meta = await parseMp4Tags(file);
        else if (ext === ".ape" || ext === ".wv") meta = await parseApeTags(file);
        else if (ext === ".wav") meta = await parseWavTags(file);

        const disc = (meta && meta.disc) || fallbackDisc || 1;
        const trkNum = (meta && meta.trackNumber) ?? fallbackTrkNum;
        const tagTitle = (meta && meta.title) || null;
        const tagArtist = (meta && meta.artist) || null;
        const tagAlbum = (meta && meta.album) || null;
        const tagAlbumArtist = (meta && meta.albumArtist) || null;
        const tagYear = (meta && meta.year) || null;
        const tagLabel = (meta && meta.label) || null;
        const tagCatno = (meta && meta.catno) || null;
        let durSec = (meta && meta.durationSec) || null;
        if (meta && meta.pictureBlob && !seenEmbeddedSizes.has(meta.pictureBlob.size)) {
          seenEmbeddedSizes.add(meta.pictureBlob.size);
          localCovers.push(await buildLocalCoverCandidate(meta.pictureBlob, "音频内嵌封面", `内嵌于 ${file.name}`));
        }
        if (durSec === null) {
          durSec = await probeAudioElementDuration(file);
        }

        const fileSize = file.size || 0;
        const ncmSupported = isAudioFormatSupported(ext);
        let fileIsLossless = LOSSLESS_EXTS.has(ext) || ext === ".aiff" || ext === ".aif" || ext === ".wv";
        if (ext === ".m4a") {
          fileIsLossless = await isM4aAlac(file);
        }
        audioFiles.push({
          id: `af_${audioFiles.length}_${Date.now()}`,
          file,
          file_path: relPath,
          file_name: file.name,
          file_size: fileSize,
          is_oversized: isAudioOversized(fileSize),
          is_ncm_supported: ncmSupported,
          ext,
          disc,
          track_number: trkNum,
          tag_title: tagTitle,
          tag_artist: tagArtist,
          tag_album: tagAlbum,
          tag_album_artist: tagAlbumArtist,
          tag_year: tagYear,
          tag_label: tagLabel,
          tag_catno: tagCatno,
          duration_sec: durSec,
          is_lossless: fileIsLossless,
        });
      } else if (IMAGE_EXTS.has(ext)) {
        localCovers.push(await buildLocalCoverCandidate(file, "本地文件夹", relPath));
      } else if (ext === ".cue") {
        cueFiles.push(file.name);
      }
    }

    audioFiles.sort((a, b) => {
      if (a.disc !== b.disc) return a.disc - b.disc;
      const ta = a.track_number ?? 9999;
      const tb = b.track_number ?? 9999;
      if (ta !== tb) return ta - tb;
      return a.file_name.toLowerCase().localeCompare(b.file_name.toLowerCase());
    });

    const supportedLossless = audioFiles.filter((f) => f.is_lossless && f.is_ncm_supported);
    const supportedAny = audioFiles.filter((f) => f.is_ncm_supported);
    const unsupported = audioFiles.filter((f) => !f.is_ncm_supported);
    const lossless = audioFiles.filter((f) => f.is_lossless);
    const lossy = audioFiles.filter((f) => !f.is_lossless);
    if (unsupported.length) {
      const exts = [...new Set(unsupported.map((f) => f.ext))].join(" / ");
      warnings.push(`检测到 ${unsupported.length} 个网易云不支持上传的音频格式（${exts}），网易云仅支持 FLAC / WAV / APE / MP3 / M4A，请先转码为 FLAC 或 WAV。`);
    }
    if (lossy.length && !supportedLossless.length) {
      warnings.push(`未检测到可上传的无损音频（FLAC / WAV / APE），当前为 ${lossy.length} 个有损音频（如 MP3），建议优先更换无损音源。`);
    } else if (lossy.length) {
      warnings.push(`目录中混有 ${lossy.length} 个有损音频文件，已优先使用 ${supportedLossless.length} 个无损文件匹配。`);
    }
    if (cueFiles.length && lossless.length <= cueFiles.length) {
      warnings.push("检测到 .cue 文件且无损文件数量很少，疑似整轨音频（未分轨），请先分轨后再上传！");
    }
    const oversizedFiles = audioFiles.filter((f) => f.is_oversized);
    if (oversizedFiles.length) {
      const desc = oversizedFiles.map((f) => `${f.file_name}（${fmtFileSizeMB(f.file_size)}）`).join("、");
      warnings.push(
        `检测到 ${oversizedFiles.length} 个单音频超过网易云 500MB 上限：${desc}。请先剪切或压缩音频后重新导入（若未处理将禁止自动填表）！`
      );
    }

    const folderWarnings = [...warnings];
    const pool = supportedLossless.length ? supportedLossless : supportedAny.length ? supportedAny : audioFiles;

    if (!existingTracks || !existingTracks.length) {
      const discCounters = {};
      const synthesized = pool.map((f) => {
        discCounters[f.disc] = (discCounters[f.disc] || 0) + 1;
        const tNum = f.track_number || discCounters[f.disc];
        const fallbackTitle = getStem(f.file_name)
          .replace(/^\s*(?:cd\d+[-_\s.]*)?\d{1,3}\s*[-._\s]+\s*/, "")
          .replace(/_/g, " ")
          .trim();
        const title = f.tag_title || fallbackTitle || getStem(f.file_name);
        const synIssues = [];
        if (!f.is_ncm_supported) synIssues.push(`网易云不支持该格式（${f.ext}），仅支持 FLAC / WAV / APE / MP3 / M4A`);
        if (!f.is_lossless) synIssues.push(`非无损音频（${f.ext}）`);
        if (f.is_oversized) synIssues.push(`单音频超过网易云 500MB 上限（${fmtFileSizeMB(f.file_size)}），请先剪切音频`);
        return {
          disc: f.disc,
          track_number: tNum,
          title,
          _orig_title: title,
          duration_sec: f.duration_sec,
          artists: f.tag_artist ? [{ name: f.tag_artist, ncm_id: null, ncm_name: null, unlinked: true }] : [],
          inherit_album_artists: true,
          language: null,
          genres: null,
          file_id: f.id,
          file_path: f.file_path,
          file_name: f.file_name,
          file_size: f.file_size || 0,
          is_oversized: !!f.is_oversized,
          file_duration_sec: f.duration_sec,
          _file: f.file,
          is_lossless: f.is_lossless,
          match_confidence: f.is_oversized ? 0.5 : f.is_lossless ? 1.0 : 0.6,
          match_issues: synIssues,
        };
      });
      return { files: audioFiles, matched_tracks: synthesized, local_covers: localCovers, warnings, folder_warnings: folderWarnings };
    }

    const matchedTracks = existingTracks.map((t) => ({
      ...t,
      file_id: null,
      file_path: null,
      file_name: null,
      file_size: 0,
      is_oversized: false,
      file_duration_sec: null,
      _file: null,
      is_lossless: null,
      match_confidence: 0,
      match_issues: ["未匹配到本地音频"],
    }));

    const pairs = [];
    matchedTracks.forEach((trk, ti) => {
      pool.forEach((af, fi) => {
        const [sc, iss] = scoreAudioMatch(trk, af);
        pairs.push({ sc, iss, ti, fi });
      });
    });
    pairs.sort((a, b) => b.sc - a.sc);

    const usedT = new Set();
    const usedF = new Set();
    for (const p of pairs) {
      if (usedT.has(p.ti) || usedF.has(p.fi) || p.sc < 0.25) continue;
      const af = pool[p.fi];
      matchedTracks[p.ti].file_id = af.id;
      matchedTracks[p.ti].file_path = af.file_path;
      matchedTracks[p.ti].file_name = af.file_name;
      matchedTracks[p.ti].file_size = af.file_size || 0;
      matchedTracks[p.ti].is_oversized = !!af.is_oversized;
      matchedTracks[p.ti].file_duration_sec = af.duration_sec;
      matchedTracks[p.ti]._file = af.file;
      matchedTracks[p.ti].is_lossless = af.is_lossless;
      matchedTracks[p.ti].match_confidence = p.sc;
      matchedTracks[p.ti].match_issues = p.iss;
      usedT.add(p.ti);
      usedF.add(p.fi);
    }

    const missing = matchedTracks.filter((t) => !t._file).length;
    const unmatchedCount = pool.length - usedF.size;
    if (missing) warnings.push(`有 ${missing} 首官方曲目未匹配到本地音频文件，请手动检查或指定。`);
    if (unmatchedCount > 0) warnings.push(`有 ${unmatchedCount} 个本地音频未被匹配到官方曲目表（可能是 Bonus Track）。`);

    return { files: audioFiles, matched_tracks: matchedTracks, local_covers: localCovers, warnings, folder_warnings: folderWarnings };
  }

  // =========================================================================
  // 7. Pure-JS HTML5 Canvas 1:1 Cover Processor
  // =========================================================================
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
    return {
      allowed: true,
      level: "ok",
      maxSide,
      targetSide: maxSide,
      message: null,
    };
  }

  function coverSizeWarning(w, h) {
    return evaluateCoverResolution(w, h).message;
  }

  async function buildLocalCoverCandidate(blob, source, label) {
    let w = null;
    let h = null;
    let previewUrl = URL.createObjectURL(blob);
    try {
      const { img, url } = await loadImageFromBlob(blob);
      w = img.naturalWidth;
      h = img.naturalHeight;
      URL.revokeObjectURL(previewUrl);
      previewUrl = url;
    } catch (_) {}
    const ratio = w && h ? Math.round((Math.max(w, h) / Math.max(1, Math.min(w, h))) * 1000) / 1000 : null;
    return {
      id: `loc_${Math.random().toString(36).slice(2, 10)}`,
      source,
      url: null,
      blob,
      preview_url: previewUrl,
      width: w,
      height: h,
      ratio,
      warning: coverSizeWarning(w, h),
      label,
    };
  }

  async function fetchRemoteCoverBlob(cover) {
    if (cover.blob) return cover.blob;
    if (cover._fetchPromise) return cover._fetchPromise;
    cover._fetchPromise = (async () => {
      try {
        const resp = await gmRequest(cover.url, { responseType: "arraybuffer", timeout: 20000 });
        if (resp.status < 200 || resp.status >= 400 || !resp.buffer) {
          throw new Error(`下载封面失败 (HTTP ${resp.status})`);
        }
        const blob = new Blob([resp.buffer], { type: "image/jpeg" });
        cover.blob = blob;
        const { img, url } = await loadImageFromBlob(blob);
        cover.preview_url = url;
        cover.width = img.naturalWidth;
        cover.height = img.naturalHeight;
        cover.ratio = Math.round((Math.max(cover.width, cover.height) / Math.max(1, Math.min(cover.width, cover.height))) * 1000) / 1000;
        cover.warning = coverSizeWarning(cover.width, cover.height);
        return blob;
      } finally {
        cover._fetchPromise = null;
      }
    })();
    return cover._fetchPromise;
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
    const avg = count ? lumaSum / count : 0;
    return avg >= 150 ? "pad_white" : "pad_black";
  }

  function computeEdgeRgbFromPixels(data, width, height) {
    if (!data || !width || !height) return "rgb(0, 0, 0)";
    let r = 0;
    let g = 0;
    let b = 0;
    let n = 0;
    const band = Math.max(1, Math.min(2, Math.floor(Math.min(width, height) / 4)));
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (x >= band && x < width - band && y >= band && y < height - band) continue;
        const idx = (y * width + x) * 4;
        r += data[idx] || 0;
        g += data[idx + 1] || 0;
        b += data[idx + 2] || 0;
        n++;
      }
    }
    if (!n) return "rgb(0, 0, 0)";
    return `rgb(${Math.round(r / n)}, ${Math.round(g / n)}, ${Math.round(b / n)})`;
  }

  function sampleCoverEdgeColor(img) {
    const c = document.createElement("canvas");
    c.width = 32;
    c.height = 32;
    const ctx = c.getContext("2d");
    ctx.drawImage(img, 0, 0, 32, 32);
    const data = ctx.getImageData(0, 0, 32, 32).data;
    return computeEdgeRgbFromPixels(data, 32, 32);
  }

  async function processCoverToSquare(cover, mode, settings) {
    const blob = await fetchRemoteCoverBlob(cover);
    const { img, url } = await loadImageFromBlob(blob);
    const ow = img.naturalWidth;
    const oh = img.naturalHeight;
    const resEval = evaluateCoverResolution(ow, oh);
    if (!resEval.allowed) {
      URL.revokeObjectURL(url);
      throw new Error(resEval.message);
    }
    const threshold = settings.cover_stretch_threshold || 1.2;
    const minSize = settings.cover_min_size || 600;
    const ratio = Math.max(ow, oh) / Math.max(1, Math.min(ow, oh));

    const recommendedMode = ratio <= threshold ? "stretch" : detectBorderPadMode(img);
    const appliedMode = mode === "auto" ? recommendedMode : mode;
    const minOrigSide = Math.min(ow, oh);
    if (appliedMode === "crop" && minOrigSide < 300) {
      URL.revokeObjectURL(url);
      throw new Error(`分辨率 ${ow}×${oh} 最短边低于 300px，无法使用强行裁剪`);
    }
    const targetSide = appliedMode === "crop" ? Math.max(minOrigSide, minSize) : Math.max(ow, oh, minSize);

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
        const bgX = Math.round((targetSide - bgW) / 2);
        const bgY = Math.round((targetSide - bgH) / 2);
        const blurPx = Math.max(12, Math.round(targetSide / 22));
        ctx.save();
        try {
          if ("filter" in ctx) ctx.filter = `blur(${blurPx}px)`;
        } catch (_) {}
        ctx.drawImage(img, bgX, bgY, bgW, bgH);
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
      const ox = Math.floor((targetSide - nw) / 2);
      const oy = Math.floor((targetSide - nh) / 2);
      ctx.drawImage(img, ox, oy, nw, nh);
    }
    URL.revokeObjectURL(url);

    const outBlob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.92));
    const outFile = new File([outBlob], "album_cover_1x1.jpg", { type: "image/jpeg" });
    const outPreviewUrl = URL.createObjectURL(outBlob);

    return {
      file: outFile,
      preview_url: outPreviewUrl,
      orig_width: ow,
      orig_height: oh,
      final_width: targetSide,
      final_height: targetSide,
      applied_mode: appliedMode,
      recommended_mode: recommendedMode,
      warning: coverSizeWarning(ow, oh),
    };
  }

  // =========================================================================
  // 8. Standard Track Title Formatter (4 Modes: Discogs+Acronyms / RYM / Lower / Upper)
  // =========================================================================
  const RYM_MINOR_WORDS = new Set([
    "a", "an", "the",
    "and", "but", "or", "nor", "for", "yet", "so",
    "as", "at", "by", "in", "of", "on", "to",
    "vs", "vs.", "v.", "versus", "etc", "etc.", "o'", "'n'", "n'", "'n",
  ]);
  const RYM_ALWAYS_LOWER_EVEN_AT_END = new Set(["etc", "etc."]);
  const CONSONANT_NON_ACRONYMS = new Set([
    "shh", "hmm", "tsk", "brr", "nth", "psst", "pfft",
    "vs", "ft", "pt", "mr", "ms", "mrs", "dr", "jr", "sr", "st", "nd", "rd", "th",
  ]);
  const ROMAN_NUMERAL_RE = /^(?:I{2,3}|IV|VI{1,3}|IX|XI{1,3}|XII|XIV|XV|XVI|XVII|XVIII|XIX|XX)$/i;
  const DOTTED_ACRONYM_RE = /^(?:[A-Za-z]\.){2,}[A-Za-z]?$/;
  const FILE_EXT_RE = /^(.+)\.(wav|flac|mp3|aiff|ogg|m4a|zip|exe|txt|jpg|png|gif|mov|mp4|pdf)$/i;
  const ORDINAL_RE = /^\d+(?:st|nd|rd|th)$/i;
  const UNIT_MEASURE_RE = /^\d+(?:ms|s|sec|min|hr|hrs|hz|khz|mhz|ghz|kb|mb|gb|tb|db|bpm|fps|px|mm|cm|m|km|in|ft|lb|oz|kg|g|ml|l|w|v|a|x)$/i;

  function parseCustomUppercaseSet(raw) {
    const set = new Set();
    if (raw instanceof Set) {
      raw.forEach((v) => {
        const s = String(v || "").trim().toUpperCase();
        if (s) set.add(s);
      });
      return set;
    }
    const items = Array.isArray(raw) ? raw : String(raw || "").split(/[\s,，;；、]+/);
    for (const it of items) {
      const s = String(it || "").trim().toUpperCase();
      if (s) set.add(s);
    }
    return set;
  }

  function parseUppercaseOptions(customOrOpts, disabledBuiltinRaw = null) {
    if (
      customOrOpts &&
      typeof customOrOpts === "object" &&
      !(customOrOpts instanceof Set) &&
      !Array.isArray(customOrOpts)
    ) {
      return {
        customSet: parseCustomUppercaseSet(customOrOpts.custom || customOrOpts.custom_uppercase_words || ""),
        disabledBuiltinSet: parseCustomUppercaseSet(
          disabledBuiltinRaw !== null && disabledBuiltinRaw !== undefined
            ? disabledBuiltinRaw
            : customOrOpts.disabledBuiltin || customOrOpts.disabled_builtin_uppercase_words || []
        ),
      };
    }
    return {
      customSet: parseCustomUppercaseSet(customOrOpts || ""),
      disabledBuiltinSet: parseCustomUppercaseSet(disabledBuiltinRaw || []),
    };
  }

  function capFirstLetter(word) {
    return word.toLowerCase().replace(/[a-zA-Z\u00C0-\u024F]/, (ch) => ch.toUpperCase());
  }

  function shouldKeepWordUppercase(core, opts) {
    const { customSet, disabledBuiltinSet } = opts || {};
    const lower = core.toLowerCase();
    const upper = core.toUpperCase();
    const isBuiltinAllowed = (w) =>
      KNOWN_UPPERCASE_ACRONYMS.has(w) && !(disabledBuiltinSet && disabledBuiltinSet.has(w));

    // 1. User custom uppercase wordlist (unconditional)
    if (customSet && customSet.has(upper)) return true;

    // 2. Dotted acronyms, Roman numerals, single-letter & pairs (R&B, R&S), built-in vowel-containing acronyms
    if (DOTTED_ACRONYM_RE.test(core)) return true;
    if (ROMAN_NUMERAL_RE.test(core)) return true;
    if (/^[a-z]&[a-z]$/i.test(core)) return true;
    if (isBuiltinAllowed(upper)) return true;

    // 3. Consonant-only acronyms (2-5 chars, no A/E/I/O/U/Y -> hits DJ, LP, CD, BPM, DNB, VHS, HD, HQ, TB, TR, SP, etc.)
    if (/^[bcdfghjklmnpqrstvwxz]{2,5}$/i.test(core) && !CONSONANT_NON_ACRONYMS.has(lower)) return true;

    // 4. Alphanumeric codes whose letter part is single-letter, built-in acronym, or pure-consonant
    //    (hits 3D, 4K, U2, M83, DX7, MPC2000, MK2, B2B, MP3, MP4, CD1, LP2, EP2; excludes Day1, Vol2, No1, Mix2, Act1, Pt2)
    if (ORDINAL_RE.test(core) || UNIT_MEASURE_RE.test(core)) return false;
    if (/^[a-z0-9]+$/i.test(core) && /[a-z]/i.test(core) && /\d/.test(core)) {
      const lettersOnly = core.replace(/\d+/g, "");
      const lettersLower = lettersOnly.toLowerCase();
      const lettersUpper = lettersOnly.toUpperCase();
      if (
        lettersOnly.length === 1 ||
        isBuiltinAllowed(lettersUpper) ||
        (/^[bcdfghjklmnpqrstvwxz]{2,5}$/i.test(lettersOnly) && !CONSONANT_NON_ACRONYMS.has(lettersLower))
      ) {
        return true;
      }
    }

    return false;
  }

  function formatSingleTitlePart(part, opts) {
    if (!part) return part;
    const { isRym, forceCap, sourceIsUniformCase, customSet, disabledBuiltinSet } = opts;
    const m = part.match(/^([^a-zA-Z0-9\u00C0-\u024F']*)(.*?)([^a-zA-Z0-9\u00C0-\u024F'.]*)$/);
    if (!m) return part;
    const [, lead, core, trail] = m;
    if (!core) return part;
    const lower = core.toLowerCase();
    const upper = core.toUpperCase();

    // Preserve file extensions (e.g. track01.wav -> Track01.wav)
    const extM = core.match(FILE_EXT_RE);
    if (extM) {
      const stem = !isRym || forceCap ? capFirstLetter(extM[1]) : extM[1].toLowerCase();
      return lead + stem + "." + extM[2].toLowerCase() + trail;
    }

    // Ordinals & measurement units stay lowercase (1st, 2nd, 3rd, 12in, 100ms)
    if (ORDINAL_RE.test(core) || UNIT_MEASURE_RE.test(core)) {
      return lead + lower + trail;
    }

    // RYM always-lowercase words (etc.) and minor words (vs., etc.) check before dotted acronyms
    if (isRym && RYM_ALWAYS_LOWER_EVEN_AT_END.has(lower)) return lead + lower + trail;
    if (isRym && !forceCap && RYM_MINOR_WORDS.has(lower) && !(customSet && customSet.has(upper))) {
      return lead + lower + trail;
    }

    // Preserve intentional CamelCase (iPhone, dBridge, McCartney) when source isn't uniform case
    if (!sourceIsUniformCase && /[a-z][A-Z]/.test(core) && !(customSet && customSet.has(upper))) {
      return lead + core + trail;
    }

    // Uppercase preservation check (custom list / built-in standard acronyms / consonant & alphanumeric rules)
    if (shouldKeepWordUppercase(core, { customSet, disabledBuiltinSet })) {
      return lead + upper + trail;
    }

    if (core.startsWith("'") && core.length > 1) return lead + "'" + capFirstLetter(core.slice(1)) + trail;
    return lead + capFirstLetter(core) + trail;
  }

  function formatWordToken(tok, opts) {
    if (!tok || !/[a-zA-Z0-9\u00C0-\u024F]/.test(tok)) return tok;
    if (tok.includes("-")) {
      const parts = tok.split("-");
      return parts
        .map((p, pi) => {
          const forcePartCap = opts.isRym
            ? (opts.isFirst && pi === 0) || (opts.isLast && pi === parts.length - 1)
            : true;
          return formatSingleTitlePart(p, {
            ...opts,
            forceCap: forcePartCap,
          });
        })
        .join("-");
    }
    return formatSingleTitlePart(tok, {
      ...opts,
      forceCap: opts.isRym ? opts.isFirst || opts.isLast : true,
    });
  }

  function formatRymSegment(seg, sourceIsUniformCase, customSet, disabledBuiltinSet) {
    const rawTokens = seg.split(/(\s+)/);
    const wordIndices = [];
    rawTokens.forEach((tok, i) => {
      if (/[a-zA-Z0-9\u00C0-\u024F]/.test(tok)) wordIndices.push(i);
    });
    if (!wordIndices.length) return seg;
    const firstIdx = wordIndices[0];
    const lastIdx = wordIndices[wordIndices.length - 1];

    for (const idx of wordIndices) {
      rawTokens[idx] = formatWordToken(rawTokens[idx], {
        isRym: true,
        isFirst: idx === firstIdx,
        isLast: idx === lastIdx,
        sourceIsUniformCase,
        customSet,
        disabledBuiltinSet,
      });
    }
    return rawTokens.join("");
  }

  function formatTrackTitle(rawTitle, mode, customUppercaseRaw = "", disabledBuiltinRaw = null) {
    const text = String(rawTitle || "");
    if (!text.trim()) return text;
    if (mode === "lower") return text.toLowerCase();
    if (mode === "upper") return text.toUpperCase();
    const letters = text.replace(/[^a-zA-Z]/g, "");
    const uniform = !letters || letters === letters.toUpperCase() || letters === letters.toLowerCase();
    const { customSet, disabledBuiltinSet } = parseUppercaseOptions(customUppercaseRaw, disabledBuiltinRaw);

    if (mode === "title_all") {
      return text
        .split(/(\s+|[:?!()[\]"—–/])/)
        .map((p) =>
          /[a-zA-Z0-9\u00C0-\u024F]/.test(p)
            ? formatWordToken(p, { isRym: false, isFirst: true, isLast: true, sourceIsUniformCase: uniform, customSet, disabledBuiltinSet })
            : p
        )
        .join("");
    }
    if (mode === "title_rym") {
      return text
        .split(/([:?!()[\]"—–/]|\s+-\s+)/)
        .map((p, i) => (i % 2 === 1 ? p : formatRymSegment(p, uniform, customSet, disabledBuiltinSet)))
        .join("");
    }
    return text;
  }

  // --- 8.5 Context-Aware Fullwidth / Halfwidth Punctuation Detection & Conversion ---
  // Only Chinese & Japanese (Han + Kana) conventionally use fullwidth punctuation; Korean uses halfwidth.
  const CJK_PUNCT_CHAR_RE = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\u3040-\u309F\u30A0-\u30FF\u31F0-\u31FF]/;
  const WESTERN_WORD_CHAR_RE = /[A-Za-z0-9\u00C0-\u024F\u0400-\u04FF\u0370-\u03FF\uAC00-\uD7AF]/;
  const FULLWIDTH_TO_HALFWIDTH_MAP = {
    "\uFF01": "!", // ！
    "\uFF02": '"', // ＂
    "\uFF03": "#", // ＃
    "\uFF04": "$", // ＄
    "\uFF05": "%", // ％
    "\uFF06": "&", // ＆
    "\uFF07": "'", // ＇
    "\uFF08": "(", // （
    "\uFF09": ")", // ）
    "\uFF0A": "*", // ＊
    "\uFF0B": "+", // ＋
    "\uFF0C": ",", // ，
    "\uFF0D": "-", // －
    "\uFF0E": ".", // ．
    "\uFF0F": "/", // ／
    "\uFF1A": ":", // ：
    "\uFF1B": ";", // ；
    "\uFF1C": "<", // ＜
    "\uFF1D": "=", // ＝
    "\uFF1E": ">", // ＞
    "\uFF1F": "?", // ？
    "\uFF20": "@", // ＠
    "\uFF3B": "[", // ［
    "\uFF3D": "]", // ］
    "\uFF5B": "{", // ｛
    "\uFF5D": "}", // ｝
    "\uFF5E": "~", // ～
    "\u3000": " ", // 全角空格
    "\u3001": ",", // 、
    "\u3002": ".", // 。
    "\u3010": "[", // 【
    "\u3011": "]", // 】
    "\u2018": "'", // ‘
    "\u2019": "'", // ’
    "\u00B4": "'", // ´ (acute accent often misused as apostrophe, e.g. Victory´s / It´s)
    "\u0060": "'", // ` (grave accent misused as apostrophe)
    "\uFF40": "'", // ｀
    "\u201A": "'", // ‚
    "\u201B": "'", // ‛
    "\u02BC": "'", // ʼ
    "\u02B9": "'", // ʹ
    "\u201C": '"', // “
    "\u201D": '"', // ”
    "\u201E": '"', // „
    "\u201F": '"', // ‟
  };
  const CJK_HALFWIDTH_TO_FULLWIDTH_MAP = {
    ",": "\uFF0C", // ，
    "!": "\uFF01", // ！
    "?": "\uFF1F", // ？
    ";": "\uFF1B", // ；
    ":": "\uFF1A", // ：
  };

  function findNearestNonSpaceChar(str, idx, step, skipChars = "") {
    let i = idx + step;
    while (i >= 0 && i < str.length) {
      const ch = str[i];
      if (!/\s/.test(ch) && (!skipChars || !skipChars.includes(ch))) return ch;
      i += step;
    }
    return "";
  }

  function convertWesternFullwidthPunctuation(raw) {
    const src = String(raw || "");
    if (!src) return src;
    const hasCjk = CJK_PUNCT_CHAR_RE.test(src);

    // Step 1: Convert paired fullwidth brackets whose interior is non-CJK and not preceded by CJK
    let out = src;
    const bracketPairs = [
      [/\uFF08([^\uFF08\uFF09]*)\uFF09/g, "(", ")"],
      [/\uFF3B([^\uFF3B\uFF3D]*)\uFF3D/g, "[", "]"],
      [/\uFF5B([^\uFF5B\uFF5D]*)\uFF5D/g, "{", "}"],
      [/\u3010([^\u3010\u3011]*)\u3011/g, "[", "]"],
    ];
    for (const [re, openCh, closeCh] of bracketPairs) {
      out = out.replace(re, (match, inner, offset, fullStr) => {
        if (CJK_PUNCT_CHAR_RE.test(inner)) return match;
        const prevNonSpace = findNearestNonSpaceChar(fullStr, offset, -1);
        if (hasCjk && prevNonSpace && CJK_PUNCT_CHAR_RE.test(prevNonSpace)) return match;
        const prevImmediate = offset > 0 ? fullStr[offset - 1] : "";
        const needLeadingSpace = prevImmediate && WESTERN_WORD_CHAR_RE.test(prevImmediate);
        return `${needLeadingSpace ? " " : ""}${openCh}${inner.trim()}${closeCh}`;
      });
    }

    // Step 2: Convert remaining fullwidth punctuation & curly quotes in Western context
    const bracketChars = "\uFF08\uFF09\uFF3B\uFF3D\uFF5B\uFF5D\u3010\u3011";
    let res = "";
    for (let i = 0; i < out.length; i++) {
      const ch = out[i];
      let mapped = FULLWIDTH_TO_HALFWIDTH_MAP[ch];
      if (!mapped && ch === "\u2032") {
        // Convert prime ′ to apostrophe only when adjacent to a letter (avoids feet/minutes like 5′3″)
        const prevC = i > 0 ? out[i - 1] : "";
        const nextC = i + 1 < out.length ? out[i + 1] : "";
        if (/[A-Za-z\u00C0-\u024F]/.test(prevC) || /[A-Za-z\u00C0-\u024F]/.test(nextC)) {
          mapped = "'";
        }
      }
      if (!mapped) {
        res += ch;
        continue;
      }
      if (hasCjk && bracketChars.includes(ch)) {
        res += ch;
        continue;
      }
      if (hasCjk) {
        const left = findNearestNonSpaceChar(out, i, -1);
        const right = findNearestNonSpaceChar(out, i, 1);
        if ((left && CJK_PUNCT_CHAR_RE.test(left)) || (right && CJK_PUNCT_CHAR_RE.test(right))) {
          res += ch;
          continue;
        }
        if (!WESTERN_WORD_CHAR_RE.test(left || "") && !WESTERN_WORD_CHAR_RE.test(right || "")) {
          res += ch;
          continue;
        }
      }
      res += mapped;
      // Add clean post-punctuation space for fullwidth , ; : ! ? followed directly by a Western letter (not digits like 12:30)
      if ((mapped === "," || mapped === ";" || mapped === ":" || mapped === "!" || mapped === "?") && i + 1 < out.length) {
        const nextCh = out[i + 1];
        if (/[A-Za-z\u00C0-\u024F\u0400-\u04FF\u0370-\u03FF]/.test(nextCh)) {
          res += " ";
        }
      }
    }
    return res.replace(/[ ]{2,}/g, " ");
  }

  function convertCjkHalfwidthPunctuation(raw) {
    const src = String(raw || "");
    if (!src || !CJK_PUNCT_CHAR_RE.test(src)) return src;

    // Step 1: Convert halfwidth parentheses (...) ONLY when the content inside contains Chinese/Japanese characters
    // (Leaves standard English suffixes like "晴天 (Live)", "夜に駆ける (Remix)", "(feat. XXX)" completely untouched!)
    let out = src.replace(/([ ]?)\(([^()]+)\)/g, (match, leadSpace, inner, offset, fullStr) => {
      if (!CJK_PUNCT_CHAR_RE.test(inner)) return match;
      const beforeLead = offset > 0 ? fullStr[offset - 1] : "";
      // Fullwidth "（" carries its own left visual margin; drop redundant space before it
      const keepSpace = !CJK_PUNCT_CHAR_RE.test(beforeLead) && leadSpace && !beforeLead ? leadSpace : "";
      return `${keepSpace}\uFF08${inner.trim()}\uFF09`;
    });

    // Step 2: Convert halfwidth , ! ? ; : adjacent to Chinese/Japanese characters
    const punctSkip = ",!?;:\uFF0C\uFF01\uFF1F\uFF1B\uFF1A";
    let res = "";
    for (let i = 0; i < out.length; i++) {
      const ch = out[i];
      const mapped = CJK_HALFWIDTH_TO_FULLWIDTH_MAP[ch];
      if (!mapped) {
        res += ch;
        continue;
      }
      const leftWord = findNearestNonSpaceChar(out, i, -1, punctSkip);
      const rightWord = findNearestNonSpaceChar(out, i, 1, punctSkip);
      const leftIsCjk = !!(leftWord && CJK_PUNCT_CHAR_RE.test(leftWord));
      const rightIsCjk = !!(rightWord && CJK_PUNCT_CHAR_RE.test(rightWord));

      // Colon requires CJK on the left so "12:30 梦" and "feat: 周杰伦" are never touched
      const shouldConvert = ch === ":" ? leftIsCjk : leftIsCjk || (rightIsCjk && !WESTERN_WORD_CHAR_RE.test(leftWord || ""));
      if (!shouldConvert) {
        res += ch;
        continue;
      }
      res += mapped;
      // Collapse a single redundant halfwidth space immediately after fullwidth punctuation before CJK
      if (i + 1 < out.length && out[i + 1] === " ") {
        const afterSpace = out[i + 2] || "";
        if (CJK_PUNCT_CHAR_RE.test(afterSpace)) {
          i += 1;
        }
      }
    }
    return res;
  }

  function analyzePunctuationIssues({ albumTitle = "", tracks = [], unlinkedArtists = [] } = {}) {
    const western = { count: 0, albumAffected: false, trackCount: 0, artistCount: 0, example: null };
    const cjk = { count: 0, albumAffected: false, trackCount: 0, artistCount: 0, example: null };

    const checkText = (raw, kind) => {
      const s = String(raw || "").trim();
      if (!s) return;
      const wFixed = convertWesternFullwidthPunctuation(s);
      if (wFixed !== s) {
        western.count += 1;
        if (kind === "album") western.albumAffected = true;
        else if (kind === "track") western.trackCount += 1;
        else if (kind === "artist") western.artistCount += 1;
        if (!western.example) western.example = { before: s, after: wFixed };
      }
      const cFixed = convertCjkHalfwidthPunctuation(s);
      if (cFixed !== s) {
        cjk.count += 1;
        if (kind === "album") cjk.albumAffected = true;
        else if (kind === "track") cjk.trackCount += 1;
        else if (kind === "artist") cjk.artistCount += 1;
        if (!cjk.example) cjk.example = { before: s, after: cFixed };
      }
    };

    checkText(albumTitle, "album");
    for (const t of tracks || []) {
      checkText(typeof t === "string" ? t : t && t.title, "track");
    }
    const seenArt = new Set();
    for (const a of unlinkedArtists || []) {
      const name = typeof a === "string" ? a : a && a.name;
      const k = String(name || "").trim();
      if (!k || seenArt.has(k)) continue;
      seenArt.add(k);
      checkText(k, "artist");
    }

    return {
      westernFullwidth: western,
      cjkHalfwidth: cjk,
      hasAny: western.count > 0 || cjk.count > 0,
    };
  }

  // =========================================================================
  // 9. Native In-Page NetEase Form Autofiller (Direct DOM, Zero Wind Control!)
  // =========================================================================
  function isElVisible(el) {
    if (!el) return false;
    const s = window.getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return s.display !== "none" && s.visibility !== "hidden" && parseFloat(s.opacity || "1") > 0 && r.width > 4 && r.height > 4;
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

  function getPageWindow() {
    try {
      if (typeof unsafeWindow !== "undefined" && unsafeWindow) return unsafeWindow;
    } catch (_) {}
    return window;
  }

  function findFormFieldByLabel(labelText, fallbackIds = [], rootScope = document) {
    if (rootScope === document) {
      for (const fid of fallbackIds) {
        const el = document.getElementById(fid);
        if (el) return el;
      }
    } else {
      for (const fid of fallbackIds) {
        const el = rootScope.querySelector(`[id="${fid}"], [id$="_${fid}"]`);
        if (el) return el;
      }
    }

    const norm = (el) => (el.innerText || el.textContent || "").replace(/[*：:\s]/g, "");
    const labelCandidates = Array.from(
      rootScope.querySelectorAll("label, .ant-form-item-label, [class*='label'], [class*='Label']")
    );
    const lbl =
      labelCandidates.find((l) => norm(l) === labelText) ||
      labelCandidates.find((l) => norm(l).includes(labelText));
    if (lbl) {
      const innerLabel = lbl.tagName === "LABEL" ? lbl : lbl.querySelector("label");
      const forId = innerLabel && innerLabel.getAttribute("for");
      if (forId) {
        const el = document.getElementById(forId);
        if (el && (rootScope === document || rootScope.contains(el))) return el;
      }
      const fi = lbl.closest(".ant-form-item, .ant-row, [class*='form-item'], [class*='formItem']");
      if (fi) {
        const ctrl = fi.querySelector(".ant-select, input:not([type='hidden']):not([type='file']), textarea");
        if (ctrl) return ctrl;
      }
    }

    // XPath fallback (mirrors verified Playwright ancestor/following field lookup)
    try {
      const xpaths = [
        `.//*[contains(normalize-space(.), '${labelText}')]/ancestor::div[contains(@class,'ant-form-item') or contains(@class,'form-item')][1]//*[contains(@class,'ant-select') or self::input[not(@type='hidden') and not(@type='file')] or self::textarea]`,
        `.//*[normalize-space(text())='${labelText}' or normalize-space(text())='* ${labelText}']/following::*[self::input[not(@type='hidden') and not(@type='file')] or self::textarea][1]`,
      ];
      for (const xp of xpaths) {
        const res = document.evaluate(xp, rootScope, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null);
        if (res && res.singleNodeValue) return res.singleNodeValue;
      }
    } catch (_) {}
    return null;
  }

  class AutofillAbortedError extends Error {
    constructor() {
      super("已手动停止自动填表");
      this.name = "AutofillAbortedError";
    }
  }

  function checkAutofillAbort(shouldAbort) {
    if (typeof shouldAbort === "function" && shouldAbort()) {
      throw new AutofillAbortedError();
    }
  }

  function isArtistBindingLinked(a) {
    return !!(a && a.ncm_id && !a.unlinked && String(a.ncm_id).trim());
  }

  function normArtistBindingNames(a) {
    if (!a) return [];
    const out = [];
    const n1 = String(a.name || "").trim().toLowerCase();
    const n2 = String(a.ncm_name || "").trim().toLowerCase();
    if (n1) out.push(n1);
    if (n2 && n2 !== n1) out.push(n2);
    return out;
  }

  function isSameArtistBinding(a, b) {
    if (!a || !b) return false;
    const aLinked = isArtistBindingLinked(a);
    const bLinked = isArtistBindingLinked(b);
    if (aLinked && bLinked) {
      return String(a.ncm_id).trim() === String(b.ncm_id).trim();
    }
    if (!aLinked && !bLinked) {
      const na = String(a.name || "").trim().toLowerCase();
      const nb = String(b.name || "").trim().toLowerCase();
      return !!(na && nb && na === nb);
    }
    return false;
  }

  function findMatchingArtistIndex(list, binding, excludeIdx = -1) {
    const arr = Array.isArray(list) ? list : [];
    if (!binding) return { index: -1, kind: "none" };
    for (let i = 0; i < arr.length; i++) {
      if (i === excludeIdx) continue;
      if (isSameArtistBinding(arr[i], binding)) {
        return { index: i, kind: "exact" };
      }
    }
    const bLinked = isArtistBindingLinked(binding);
    const bNames = normArtistBindingNames(binding);
    if (bNames.length) {
      for (let i = 0; i < arr.length; i++) {
        if (i === excludeIdx) continue;
        const aLinked = isArtistBindingLinked(arr[i]);
        if (aLinked === bLinked) continue;
        const aNames = normArtistBindingNames(arr[i]);
        if (aNames.some((n) => bNames.includes(n))) {
          return { index: i, kind: bLinked ? "upgrade-unlinked" : "covered-by-linked" };
        }
      }
    }
    return { index: -1, kind: "none" };
  }

  function dedupeArtistBindings(list) {
    const out = [];
    for (const item of list || []) {
      if (!item) continue;
      const m = findMatchingArtistIndex(out, item, -1);
      if (m.kind === "exact" || m.kind === "covered-by-linked") continue;
      if (m.kind === "upgrade-unlinked") {
        out[m.index] = item;
      } else {
        out.push(item);
      }
    }
    return out;
  }

  function upsertArtistBinding(list, binding, editIndex = -1) {
    const next = Array.isArray(list) ? list.slice() : [];
    if (!binding) return { list: next, action: "noop" };
    if (editIndex >= 0 && editIndex < next.length) {
      const m = findMatchingArtistIndex(next, binding, editIndex);
      if (m.kind === "exact" || m.kind === "covered-by-linked") {
        next.splice(editIndex, 1);
        return { list: next, action: "merged" };
      }
      if (m.kind === "upgrade-unlinked") {
        next[m.index] = binding;
        next.splice(editIndex, 1);
        return { list: next, action: "merged" };
      }
      next[editIndex] = binding;
      return { list: next, action: "updated" };
    }
    const m = findMatchingArtistIndex(next, binding, -1);
    if (m.kind === "exact" || m.kind === "covered-by-linked") {
      return { list: next, action: "duplicate" };
    }
    if (m.kind === "upgrade-unlinked") {
      next[m.index] = binding;
      return { list: next, action: "upgraded" };
    }
    next.push(binding);
    return { list: next, action: "added" };
  }

  function stringListsEqual(aList, bList) {
    if ((aList || []).length !== (bList || []).length) return false;
    const sa = [...(aList || [])].sort();
    const sb = [...(bList || [])].sort();
    return sa.every((v, i) => v === sb[i]);
  }

  function clickAntTrigger(trigger) {
    trigger.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
    trigger.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, cancelable: true }));
    trigger.click();
  }

  function clickRemoveIconReliably(btn) {
    if (!btn) return;
    try {
      btn.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
      btn.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, cancelable: true }));
      btn.click();
    } catch (_) {}
  }

  function getAntSelectDisplayTexts(selBox) {
    if (!selBox) return [];
    const tags = getAntSelectTagItems(selBox).map((t) => t.text).filter(Boolean);
    if (tags.length) return tags;
    const single = selBox.querySelector(".ant-select-selection-item, .ant-select-selection-selected-value");
    if (single) {
      const txt = String(single.innerText || single.textContent || "").trim();
      if (txt) return [txt];
    }
    return [];
  }

  function isAntSelectOptionAlreadySelected(selBox, optionText, strictExact = false) {
    const cur = getAntSelectDisplayTexts(selBox);
    if (!cur.length) return false;
    const target = String(optionText || "").trim();
    if (!target) return false;
    if (strictExact) return cur.some((t) => t === target);
    const low = target.toLowerCase();
    return cur.some((t) => t === target || t.toLowerCase() === low);
  }

  function findDropdownForSelectField(selBox, isLanguageField = false) {
    const inp = selBox && selBox.querySelector("input");
    try {
      const ctrlId = inp && (inp.getAttribute("aria-controls") || inp.getAttribute("aria-owns"));
      if (ctrlId) {
        const ctrlEl = document.getElementById(ctrlId);
        const ownedDd = ctrlEl && (ctrlEl.closest(".ant-select-dropdown") || ctrlEl);
        if (
          ownedDd &&
          !ownedDd.classList.contains("ant-select-dropdown-hidden") &&
          !ownedDd.classList.contains("ant-slide-up-leave") &&
          isElVisible(ownedDd)
        ) {
          return ownedDd;
        }
      }
    } catch (_) {}
    const list = Array.from(document.querySelectorAll(".ant-select-dropdown")).filter(
      (d) =>
        !d.classList.contains("ant-select-dropdown-hidden") &&
        !d.classList.contains("ant-slide-up-leave") &&
        isElVisible(d)
    );
    if (!list.length) return null;
    if (isLanguageField) {
      const treeDds = list.filter((d) => d.classList.contains("ant-select-tree-dropdown") || d.querySelector(".ant-select-tree"));
      if (treeDds.length) return treeDds[treeDds.length - 1];
    } else {
      const nonTreeDds = list.filter((d) => !d.classList.contains("ant-select-tree-dropdown"));
      if (nonTreeDds.length) return nonTreeDds[nonTreeDds.length - 1];
    }
    return list[list.length - 1] || null;
  }

  function isDropdownOptionElementSelected(el) {
    if (!el) return false;
    if (el.getAttribute("aria-selected") === "true" || el.getAttribute("aria-checked") === "true") return true;
    if (
      el.classList.contains("ant-select-item-option-selected") ||
      el.classList.contains("ant-select-dropdown-menu-item-selected") ||
      el.classList.contains("ant-select-tree-node-selected")
    ) {
      return true;
    }
    const treeNode = el.closest && el.closest(".ant-select-tree-treenode");
    if (
      treeNode &&
      (treeNode.classList.contains("ant-select-tree-treenode-checkbox-checked") ||
        treeNode.classList.contains("ant-select-tree-treenode-selected"))
    ) {
      return true;
    }
    return false;
  }

  function safeDismissDropdown(rootScope = document) {
    if (rootScope && rootScope !== document) {
      const hdr = rootScope.querySelector(".ant-modal-header, .ant-modal-title");
      if (hdr) {
        hdr.click();
        return;
      }
    }
    document.body.click();
  }

  function guessAudioMime(name) {
    const ext = getExt(name || "");
    const map = {
      ".flac": "audio/flac",
      ".wav": "audio/wav",
      ".mp3": "audio/mpeg",
      ".m4a": "audio/mp4",
      ".aac": "audio/aac",
      ".ogg": "audio/ogg",
      ".opus": "audio/opus",
      ".jpg": "image/jpeg",
      ".jpeg": "image/jpeg",
      ".png": "image/png",
    };
    return map[ext] || "";
  }

  function toPageFile(f) {
    if (!f) return null;
    const pw = getPageWindow();
    const FileCtor = (pw && pw.File) || File;
    const mime = f.type || guessAudioMime(f.name);
    if (f instanceof FileCtor && (!mime || f.type === mime)) return f;
    try {
      return new FileCtor([f], f.name || "audio.flac", {
        type: mime,
        lastModified: f.lastModified || Date.now(),
      });
    } catch (_) {
      return new File([f], f.name || "audio.flac", {
        type: mime,
        lastModified: f.lastModified || Date.now(),
      });
    }
  }

  function toLocalFrameFile(f) {
    return toPageFile(f);
  }

  function normalizeCompleteDateStr(raw) {
    const [y, mo, d] = parseDateParts(raw);
    if (!y) return String(raw || "").trim();
    return `${y}-${mo || "01"}-${d || "01"}`;
  }

  async function fillNcmTextField(labelText, value, fallbackIds = [], rootScope = document) {
    if (!value) return true;
    const target = findFormFieldByLabel(labelText, fallbackIds, rootScope);
    const inp = target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")
      ? target
      : target?.querySelector("input:not([type='hidden']), textarea");
    if (!inp) return false;
    if (String(inp.value || "").trim() === String(value || "").trim()) {
      return true;
    }
    inp.scrollIntoView({ block: "center" });
    await sleep(100);
    setReactInputValue(inp, value);
    inp.blur();
    await sleep(120);
    return true;
  }

  async function fillNcmDateField(rawDateStr) {
    if (!rawDateStr) return true;
    const dateStr = normalizeCompleteDateStr(rawDateStr);
    const target = findFormFieldByLabel("发行时间", ["publishTime"]);
    const inp = target && target.tagName === "INPUT" ? target : target?.querySelector("input");
    if (!inp) return false;
    if (String(inp.value || "").trim() === dateStr) {
      return true;
    }
    inp.scrollIntoView({ block: "center" });
    await sleep(120);
    const pickerBox = inp.closest(".ant-picker") || inp;
    clickAntTrigger(pickerBox);
    inp.click();
    await sleep(250);
    setReactInputValue(inp, dateStr);
    await sleep(350);

    // Click the exact calendar day cell <td title="YYYY-MM-DD"> so Ant Design commits real Date/Moment
    const dd = Array.from(document.querySelectorAll(".ant-picker-dropdown")).find(isElVisible);
    if (dd) {
      const cell = dd.querySelector(`td[title="${dateStr}"] .ant-picker-cell-inner`) || dd.querySelector(`td[title="${dateStr}"]`);
      if (cell) {
        cell.click();
        await sleep(300);
        return true;
      }
    }
    inp.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, bubbles: true }));
    await sleep(250);
    return true;
  }

  async function selectNcmDropdown(labelText, optionText, fallbackIds = [], logFn = () => {}, rootScope = document, shouldAbort = null) {
    if (!optionText) return true;
    checkAutofillAbort(shouldAbort);
    const target = findFormFieldByLabel(labelText, fallbackIds, rootScope);
    const selBox = target?.closest(".ant-select") || target;
    const trigger = selBox?.querySelector(".ant-select-selector, .ant-select-selection") || selBox;
    if (!trigger) {
      logFn(`  [提示] 未找到「${labelText}」下拉框`);
      return false;
    }

    const isLanguageField = labelText === "语种";
    const isChineseSub = isLanguageField && NCM_CHINESE_SUB_SET.has(optionText);

    // If this exact option is already selected, do NOT click it again (avoids toggling it OFF in multi-select!)
    if (isAntSelectOptionAlreadySelected(selBox, optionText, isLanguageField)) {
      return true;
    }

    const getScrollContainer = (ddEl) => {
      if (!ddEl) return null;
      const sels = [
        ".ant-select-tree-list-holder",
        ".rc-virtual-list-holder",
        ".ant-select-dropdown-menu",
      ];
      for (const s of sels) {
        const el = ddEl.querySelector(s);
        if (el && el.scrollHeight > el.clientHeight + 2) return el;
      }
      for (const s of sels) {
        const el = ddEl.querySelector(s);
        if (el) return el;
      }
      return null;
    };

    for (let attempt = 0; attempt < 2; attempt++) {
      checkAutofillAbort(shouldAbort);
      // Only click trigger if this select is not already open (prevents toggling multi-select closed on 2nd tag!)
      let dd =
        selBox && selBox.classList.contains("ant-select-open")
          ? findDropdownForSelectField(selBox, isLanguageField)
          : null;
      if (!dd) {
        trigger.scrollIntoView({ block: "center" });
        await sleep(120);
        clickAntTrigger(trigger);
        dd = await waitForCondition(() => findDropdownForSelectField(selBox, isLanguageField), 2000, 80);
      }
      if (!dd) {
        if (attempt === 0) {
          safeDismissDropdown(rootScope);
          await sleep(220);
          continue;
        }
        logFn(`  [提示] 下拉框「${labelText}」未展开`);
        return false;
      }

      // Inspect searchInp AFTER dropdown opens! Ant Design keeps input.readOnly=true while closed
      // and flips readOnly=false only once open.
      // Attempt 0 tries search filtering if available; Attempt 1 falls back to pure top-to-bottom scan.
      const searchInp = isLanguageField
        ? (selBox && selBox.querySelector('input[type="search"], input')) ||
          (dd && dd.querySelector('input[type="search"], input'))
        : null;
      let usedTreeSearch = false;
      if (isLanguageField && searchInp && !searchInp.disabled && searchInp.type !== "hidden") {
        if (attempt === 0 && (!searchInp.readOnly || selBox.classList.contains("ant-select-show-search"))) {
          setReactInputValue(searchInp, optionText);
          usedTreeSearch = true;
          await sleep(320);
        } else if (searchInp.value) {
          try { setReactInputValue(searchInp, ""); } catch (_) {}
          await sleep(200);
        }
      }

      const activeDd = findDropdownForSelectField(selBox, isLanguageField) || dd;

      if (isLanguageField) {
        if (isChineseSub) {
          // Ensure closed 华语 switcher is expanded so its 23 secondary children are visible
          const closedSw = Array.from(activeDd.querySelectorAll(".ant-select-tree-switcher_close")).filter(isElVisible);
          if (closedSw.length) {
            closedSw.forEach((sw) => sw.click());
            await sleep(300);
          }
        } else if (!usedTreeSearch) {
          // Collapse expanded 华语 branch when not targeting a Chinese secondary dialect
          const openSw = Array.from(activeDd.querySelectorAll(".ant-select-tree-switcher_open")).filter(isElVisible);
          if (openSw.length) {
            openSw.forEach((sw) => sw.click());
            await sleep(300);
          }
        }
      }

      // CRITICAL: Always reset virtual-list scroll position to TOP (0) before scanning downward!
      // Ant Design retains the previous scrollTop across re-opens, which otherwise starts mid-list and skips top items like 纯音乐.
      const initScroller = getScrollContainer(findDropdownForSelectField(selBox, isLanguageField) || activeDd);
      if (initScroller && initScroller.scrollTop > 0) {
        initScroller.scrollTop = 0;
        try { initScroller.dispatchEvent(new Event("scroll")); } catch (_) {}
        await sleep(200);
      }

      const maxScrollSteps = isLanguageField ? 80 : 18;
      for (let step = 0; step < maxScrollSteps; step++) {
        checkAutofillAbort(shouldAbort);
        const curDd = findDropdownForSelectField(selBox, isLanguageField) || activeDd;
        const items = Array.from(
          curDd.querySelectorAll(
            '.ant-select-tree-node-content-wrapper, .ant-select-item-option, .ant-select-dropdown-menu-item, li[role="option"], [role="option"]'
          )
        ).filter(isElVisible);

        const optLow = String(optionText || "").trim().toLowerCase();
        // For 语种 (TreeSelect), STRICT exact equality only!
        // Prevents "国语" from ever mis-matching parent "华语" or substring "孟加拉国语".
        let hit = items.find((el) => (el.innerText || "").trim() === optionText);
        if (!hit && !isLanguageField) hit = items.find((el) => (el.innerText || "").trim().toLowerCase() === optLow);
        if (!hit && !isLanguageField) hit = items.find((el) => (el.innerText || "").trim().startsWith(optionText));
        if (!hit && !isLanguageField) hit = items.find((el) => (el.innerText || "").trim().includes(optionText));
        if (hit) {
          if (!isDropdownOptionElementSelected(hit)) {
            hit.scrollIntoView({ block: "nearest" });
            hit.click();
          }
          let landed = await waitForCondition(
            () => isAntSelectOptionAlreadySelected(selBox, optionText, isLanguageField),
            850,
            90
          );
          // Ant Design checkable TreeSelect fallback: click sibling checkbox if clicking content wrapper didn't commit
          if (!landed && isLanguageField) {
            const treeNode = hit.closest && hit.closest(".ant-select-tree-treenode");
            const cb = treeNode && treeNode.querySelector(".ant-select-tree-checkbox");
            if (cb && isElVisible(cb)) {
              cb.click();
              landed = await waitForCondition(
                () => isAntSelectOptionAlreadySelected(selBox, optionText, isLanguageField),
                750,
                90
              );
            }
          }
          if (usedTreeSearch && searchInp) {
            try { setReactInputValue(searchInp, ""); } catch (_) {}
          }
          if (landed || !isLanguageField) {
            await sleep(160);
            return true;
          }
          break;
        }

        const scroller = getScrollContainer(curDd);
        if (scroller && scroller.scrollTop + scroller.clientHeight < scroller.scrollHeight - 4) {
          const prevTop = scroller.scrollTop;
          scroller.scrollTop += Math.max(120, Math.floor(scroller.clientHeight * 0.65));
          try { scroller.dispatchEvent(new Event("scroll")); } catch (_) {}
          await sleep(160);
          if (scroller.scrollTop === prevTop) break;
        } else {
          break;
        }
      }

      if (usedTreeSearch && searchInp) {
        try { setReactInputValue(searchInp, ""); } catch (_) {}
      }
      if (isAntSelectOptionAlreadySelected(selBox, optionText, isLanguageField)) {
        return true;
      }
      if (attempt === 0) {
        // Reset scroll to 0 while dropdown is still open before closing & retrying
        const openDd = findDropdownForSelectField(selBox, isLanguageField);
        const sc = getScrollContainer(openDd);
        if (sc) sc.scrollTop = 0;
        safeDismissDropdown(rootScope);
        await sleep(240);
      }
    }
    logFn(`  [提示] 「${labelText}」未匹配到选项「${optionText}」`);
    return false;
  }

  function isLikelyRawNumericArtistTag(tagText, art) {
    if (!art || !art.ncm_id || art.unlinked) return false;
    const idStr = String(art.ncm_id || "").trim();
    if (!idStr || !/^\d+$/.test(idStr)) return false;
    const cleanTag = String(tagText || "").replace(/[×✕]\s*$/g, "").trim();
    if (!cleanTag) return false;
    const targetName = String(art.ncm_name || art.name || "").trim();
    return cleanTag === idStr && targetName !== idStr;
  }

  function isArtistDropdownNoiseText(rawText) {
    const t = String(rawText || "").replace(/\s+/g, " ").trim();
    if (!t) return true;
    if (/(?:点击直接添加|直接添加|新建艺人|创建艺人|添加新艺人)/.test(t)) return true;
    if (/^(?:加载中|搜索中|正在搜索|暂无数据|无数据|暂无匹配|未找到)(?:[\s.。…!！]|$)/.test(t)) return true;
    if (/^(?:no\s*data|loading)\b/i.test(t)) return true;
    return false;
  }

  function pickBestNcmArtistOption(candidates, art, searchKeyword, existingTagTexts = []) {
    if (!Array.isArray(candidates) || !candidates.length || !art) return null;
    const idStr = String(art.ncm_id || "").trim();
    const keyStr = String(searchKeyword || "").trim();
    const isIdSearch = !!(idStr && keyStr === idStr);
    const ncmNameLow = String(art.ncm_name || "").trim().toLowerCase();
    const nameLow = String(art.name || "").trim().toLowerCase();
    const targetNames = [ncmNameLow, nameLow].filter(Boolean);
    const existingSet = new Set(
      (existingTagTexts || []).map((t) => String(t || "").replace(/[×✕]\s*$/g, "").trim().toLowerCase()).filter(Boolean)
    );

    const valid = [];
    for (const cand of candidates) {
      if (!cand || cand.isLoadingOrEmpty || cand.isDirectAdd) continue;
      const text = String(cand.text || "").replace(/\s+/g, " ").trim();
      if (!text && !cand.hasImg) continue;
      if (isArtistDropdownNoiseText(text)) continue;
      // Never click Ant Design tags-mode raw numeric echo option (e.g. "332538" without avatar)
      if (idStr && /^\d+$/.test(idStr) && text === idStr && !cand.hasImg && !targetNames.includes(idStr)) {
        continue;
      }
      valid.push({ ...cand, text, lower: text.toLowerCase() });
    }
    if (!valid.length) return null;

    const matchesTargetName = (low) => targetNames.some((tn) => tn && low.includes(tn));
    const exactTargetName = (low) => targetNames.some((tn) => tn && low === tn);
    const matchesId = (txt) => !!(idStr && new RegExp(`(?:^|\\D)${idStr.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:\\D|$)`).test(txt));

    // Priority 1: Both ID and target name match
    const p1 = valid.find((c) => matchesId(c.text) && matchesTargetName(c.lower));
    if (p1) return p1;

    // Priority 2: Target name matches
    const nameHits = valid.filter((c) => matchesTargetName(c.lower));
    if (nameHits.length) {
      const exactHits = nameHits.filter((c) => exactTargetName(c.lower));
      if (isIdSearch) {
        return exactHits.find((c) => c.hasImg) || exactHits[0] || nameHits.find((c) => c.hasImg) || nameHits[0];
      }
      // On name fallback search, only pick if unambiguous (single matching candidate or single exact match)
      if (exactHits.length === 1) return exactHits[0];
      if (nameHits.length === 1) return nameHits[0];
      return null;
    }

    if (isIdSearch) {
      // Priority 3: Card containing exact ID with avatar (e.g. artist renamed since cached)
      const p3 = valid.find((c) => c.hasImg && matchesId(c.text));
      if (p3) return p3;

      // Priority 4: Unique avatar card for an exact ID search whose text is not a stale already-selected artist tag
      const nonStaleAvatar = valid.filter(
        (c) => c.hasImg && c.text !== idStr && !existingSet.has(c.lower)
      );
      if (nonStaleAvatar.length === 1) return nonStaleAvatar[0];
    }

    return null;
  }

  function findDropdownForAntSelect(selBox, inp) {
    try {
      const ctrlId = inp && (inp.getAttribute("aria-controls") || inp.getAttribute("aria-owns"));
      if (ctrlId) {
        const ctrlEl = document.getElementById(ctrlId);
        const ownedDd = ctrlEl && (ctrlEl.closest(".ant-select-dropdown") || ctrlEl);
        if (ownedDd && !ownedDd.classList.contains("ant-select-dropdown-hidden") && isElVisible(ownedDd)) {
          return ownedDd;
        }
      }
    } catch (_) {}
    const dds = Array.from(document.querySelectorAll(".ant-select-dropdown")).filter(
      (d) =>
        !d.classList.contains("ant-select-dropdown-hidden") &&
        !d.classList.contains("ant-select-tree-dropdown") &&
        isElVisible(d)
    );
    return dds[dds.length - 1] || null;
  }

  function getAntSelectTagItems(selBox) {
    if (!selBox) return [];
    const items = Array.from(selBox.querySelectorAll(".ant-select-selection-item, .ant-select-selection__choice"));
    return items.map((el) => {
      const contentEl = el.querySelector(".ant-select-selection-item-content, .ant-select-selection__choice__content");
      const rawText = contentEl
        ? String(contentEl.innerText || contentEl.textContent || "").trim()
        : String(el.innerText || el.textContent || "").replace(/[×✕]\s*$/g, "").trim();
      const rmBtn = el.querySelector(".ant-select-selection-item-remove, .ant-select-selection__choice__remove");
      return { el, text: rawText, rmBtn };
    });
  }

  function collectArtistDropdownCandidates(dd) {
    if (!dd) return [];
    const seen = new Set();
    const out = [];
    const pushEl = (el) => {
      if (!el || seen.has(el) || !isElVisible(el)) return;
      seen.add(el);
      const text = String(el.innerText || el.textContent || "").replace(/\s+/g, " ").trim();
      const hasImg = !!el.querySelector("img");
      const isLoadingOrEmpty = !!(el.querySelector(".ant-spin, .ant-empty") || el.classList.contains("ant-select-item-empty"));
      const isDirectAdd = /(?:点击直接添加|直接添加|新建艺人|创建艺人|添加新艺人)/.test(text);
      out.push({ el, text, hasImg, isLoadingOrEmpty, isDirectAdd });
    };
    const opts = Array.from(
      dd.querySelectorAll('.ant-select-item-option, .ant-select-dropdown-menu-item, [role="option"]')
    );
    opts.forEach(pushEl);
    if (!out.length) {
      const imgs = Array.from(dd.querySelectorAll("img")).filter(isElVisible);
      imgs.forEach((im) => {
        const tile = im.closest('li, [class*="item"], [class*="card"], div') || im;
        pushEl(tile);
      });
    }
    return out;
  }

  async function fillNcmArtistSelect(containerRoot, artists, logFn = () => {}, rootScope = document, opts = {}) {
    const uniqueArtists = dedupeArtistBindings(artists || []);
    if (!uniqueArtists.length) return true;
    const selBox = containerRoot?.closest(".ant-select") || containerRoot;
    const trigger = selBox?.querySelector(".ant-select-selector, .ant-select-selection") || selBox;
    const inp = selBox?.querySelector("input");
    if (!trigger || !inp) return false;

    const shouldAbort = opts && opts.shouldAbort;
    const scopeLabel = String((opts && opts.scopeLabel) || "艺人").trim();
    const failedCollector = opts && Array.isArray(opts.failedCollector) ? opts.failedCollector : null;
    const idTimeoutMs = Number((opts && opts.idTimeoutMs) || 6000);
    const nameFallbackTimeoutMs = Number((opts && opts.nameFallbackTimeoutMs) || 5000);
    const pollIntervalMs = Number((opts && opts.pollIntervalMs) || 150);
    const debounceWaitMs = Number((opts && opts.debounceWaitMs) || 300);

    const clearInputQuietly = async () => {
      try {
        if (inp.value) {
          setReactInputValue(inp, "");
          await sleep(160);
        }
      } catch (_) {}
    };

    const removeDirtyNumericTags = async (art, startIdx = 0) => {
      let removed = false;
      const tags = getAntSelectTagItems(selBox);
      for (let idx = tags.length - 1; idx >= startIdx; idx--) {
        if (isLikelyRawNumericArtistTag(tags[idx].text, art) && tags[idx].rmBtn) {
          clickRemoveIconReliably(tags[idx].rmBtn);
          removed = true;
          await sleep(200);
        }
      }
      return removed;
    };

    let anyOk = false;
    for (const art of uniqueArtists) {
      checkAutofillAbort(shouldAbort);
      const isLinked = !!(art && art.ncm_id && !art.unlinked);
      const idStr = isLinked ? String(art.ncm_id).trim() : "";
      const displayName = String((art && (art.ncm_name || art.name)) || idStr || "").trim();
      if (!idStr && !displayName) continue;

      if (isLinked) {
        const attempts = [
          { keyword: idStr, timeoutMs: idTimeoutMs, kind: "ID" },
          { keyword: idStr, timeoutMs: idTimeoutMs, kind: "ID重试" },
        ];
        if (displayName && displayName !== idStr) {
          attempts.push({ keyword: displayName, timeoutMs: nameFallbackTimeoutMs, kind: "艺人名兜底" });
        }

        let selected = false;
        for (let ai = 0; ai < attempts.length; ai++) {
          checkAutofillAbort(shouldAbort);
          const att = attempts[ai];
          const beforeTags = getAntSelectTagItems(selBox);
          const beforeTexts = beforeTags.map((t) => t.text);

          trigger.scrollIntoView({ block: "center" });
          await sleep(100);
          await clearInputQuietly();
          if (!selBox.classList.contains("ant-select-open")) {
            clickAntTrigger(trigger);
            await sleep(220);
          }
          setReactInputValue(inp, att.keyword);
          await sleep(debounceWaitMs);

          const matched = await waitForCondition(() => {
            const dd = findDropdownForAntSelect(selBox, inp);
            if (!dd) return false;
            const cands = collectArtistDropdownCandidates(dd);
            const hit = pickBestNcmArtistOption(cands, art, att.keyword, beforeTexts);
            return hit || false;
          }, att.timeoutMs, pollIntervalMs);

          if (matched && matched.el) {
            try {
              if (typeof matched.el.scrollIntoView === "function") {
                matched.el.scrollIntoView({ block: "nearest" });
              }
            } catch (_) {}
            matched.el.click();

            const targetLows = [art.ncm_name, art.name]
              .map((s) => String(s || "").trim().toLowerCase())
              .filter(Boolean);
            const landed = await waitForCondition(() => {
              const cur = getAntSelectTagItems(selBox);
              if (cur.length > beforeTags.length) return cur;
              if (
                beforeTags.length > 0 &&
                targetLows.length &&
                cur.some((t) => targetLows.includes(t.text.toLowerCase())) &&
                !inp.value
              ) {
                return cur;
              }
              return false;
            }, 1800, 120);

            const removedDirty = await removeDirtyNumericTags(art, beforeTags.length);
            if (removedDirty) {
              logFn(`  [提示] ${scopeLabel}「${displayName}」(${att.kind}) 误生成了纯数字标签 ${idStr}，已自动撤回并重试...`);
              await clearInputQuietly();
              await sleep(300);
              continue;
            }

            if (landed) {
              await clearInputQuietly();
              await sleep(220);
              selected = true;
              anyOk = true;
              break;
            }
          }

          // Clear residual numeric keyword before retrying or moving on so blur never commits raw ID
          await clearInputQuietly();
          await removeDirtyNumericTags(art, beforeTags.length);
          if (ai + 1 < attempts.length) {
            logFn(`  [提示] ${scopeLabel}「${displayName}」(ID: ${idStr}) ${att.kind}等待超时，正在尝试${attempts[ai + 1].kind}...`);
            await sleep(350);
          }
        }

        if (!selected) {
          await clearInputQuietly();
          await removeDirtyNumericTags(art, 0);
          logFn(`  [提示] ${scopeLabel}「${displayName}」(ID: ${idStr}) 未能加载出下拉卡片，已跳过以避免误填纯数字，请提交前手动补选`);
          if (failedCollector) {
            failedCollector.push({ scopeLabel, name: displayName, id: idStr });
          }
        }
        continue;
      }

      // Unlinked artist: add directly by plain name (never executed for linked ncm_id artists!)
      const keyword = String(art.name || "").trim();
      if (!keyword) continue;

      trigger.scrollIntoView({ block: "center" });
      await sleep(120);
      await clearInputQuietly();
      if (!selBox.classList.contains("ant-select-open")) {
        clickAntTrigger(trigger);
        await sleep(220);
      }
      setReactInputValue(inp, keyword);
      await sleep(debounceWaitMs);

      const directAdd = await waitForCondition(() => {
        const dd = findDropdownForAntSelect(selBox, inp);
        const searchRoot = dd || document;
        const hit = Array.from(searchRoot.querySelectorAll("a, button, span, div")).find(
          (x) => isElVisible(x) && x.children.length === 0 && (x.innerText || "").includes("点击直接添加")
        );
        return hit || false;
      }, 1600, pollIntervalMs);

      if (directAdd) {
        directAdd.click();
        anyOk = true;
        await sleep(350);
      } else {
        inp.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, bubbles: true }));
        anyOk = true;
        await sleep(350);
      }
    }

    // Blur safely without dismissing parent modal
    safeDismissDropdown(rootScope);
    await sleep(200);
    return anyOk;
  }

  // --- Built-in Anti-Stall Upload & Crop Hardening ---
  let activeAutofillLogFn = null;
  let ncmUploadRetryCount = 0;

  function isNcmNosChunkUrl(url) {
    const s = String(url || "");
    return /[?&]offset=\d+/.test(s) && /[?&]version=1\.0(?:&|$)/.test(s);
  }

  function computeNosChunkTimeoutMs(byteSize) {
    const bytes = Number(byteSize) || 0;
    // At least 20s per chunk, or 32 KB/s floor for large chunks so slow normal uploads never false-timeout.
    return Math.max(20000, Math.round(bytes / 32));
  }

  async function waitForCondition(predicate, timeoutMs = 6000, intervalMs = 120) {
    const deadline = Date.now() + Math.max(0, Number(timeoutMs) || 0);
    for (;;) {
      let val = false;
      try {
        val = predicate();
      } catch (_) {}
      if (val) return val;
      if (Date.now() >= deadline) return false;
      await sleep(intervalMs);
    }
  }

  function getVisibleAntMessages(doc = document, selector = ".ant-message-error, .ant-message-warning") {
    try {
      return Array.from(doc.querySelectorAll(selector))
        .filter(isElVisible)
        .map((el) => String(el.innerText || el.textContent || "").trim())
        .filter(Boolean);
    } catch (_) {
      return [];
    }
  }

  function isNcmCropModalVisible(doc = document) {
    try {
      return Array.from(doc.querySelectorAll(".ant-modal, [role='dialog']")).some(
        (m) => isElVisible(m) && !!m.querySelector(".cropper-container")
      );
    } catch (_) {
      return false;
    }
  }

  // NetEase's NOS chunk uploader retries failed chunks across edge servers,
  // but its XHR helper sets no timeout so a stalled chunk (often at 22%) hangs forever.
  function installNcmUploadTimeoutHook(targetWin = getPageWindow(), onRetry = null) {
    try {
      const XhrCtor = targetWin && targetWin.XMLHttpRequest;
      const proto = XhrCtor && XhrCtor.prototype;
      if (!proto) return false;
      if (typeof onRetry === "function") proto.__ncmHelperOnRetry = onRetry;
      if (proto.__ncmHelperUploadTimeoutInstalled) return true;
      proto.__ncmHelperUploadTimeoutInstalled = true;
      const origOpen = proto.open;
      const origSend = proto.send;
      proto.open = function (method, url, ...rest) {
        try {
          this.__ncmHelperNosChunk = String(method || "").toUpperCase() === "POST" && isNcmNosChunkUrl(url);
        } catch (_) {
          this.__ncmHelperNosChunk = false;
        }
        return origOpen.call(this, method, url, ...rest);
      };
      proto.send = function (body) {
        try {
          if (this.__ncmHelperNosChunk && !this.timeout) {
            const bytes = Number((body && (body.size || body.byteLength)) || 0);
            this.timeout = computeNosChunkTimeoutMs(bytes);
            this.addEventListener(
              "timeout",
              () => {
                ncmUploadRetryCount += 1;
                try {
                  const cb = proto.__ncmHelperOnRetry;
                  if (typeof cb === "function") cb(ncmUploadRetryCount);
                  else if (typeof activeAutofillLogFn === "function") {
                    activeAutofillLogFn(`  网络响应较慢，正在重新上传当前分片（第 ${ncmUploadRetryCount} 次）...`);
                  }
                } catch (_) {}
                try {
                  const EvCtor =
                    (targetWin && (targetWin.ProgressEvent || targetWin.Event)) ||
                    (typeof ProgressEvent === "function" ? ProgressEvent : Event);
                  this.dispatchEvent(new EvCtor("error"));
                } catch (_) {}
              },
              { once: true }
            );
          }
        } catch (_) {}
        return origSend.call(this, body);
      };
      return true;
    } catch (_) {
      return false;
    }
  }

  // NetEase's cropper modal calls canvas.toBlob(cb) without a MIME type, re-encoding JPEG covers
  // as huge lossless PNGs before re-uploading. Redirect untyped cropper exports to JPEG 0.95.
  function installNcmCropJpegHook(targetWin = getPageWindow(), doc = document) {
    try {
      const CanvasCtor = targetWin && targetWin.HTMLCanvasElement;
      const proto = CanvasCtor && CanvasCtor.prototype;
      if (!proto || typeof proto.toBlob !== "function") return false;
      if (proto.__ncmHelperCropJpegInstalled) return true;
      proto.__ncmHelperCropJpegInstalled = true;
      const origToBlob = proto.toBlob;
      proto.toBlob = function (callback, type, quality) {
        let shouldJpeg = false;
        try {
          shouldJpeg = type === undefined && typeof callback === "function" && isNcmCropModalVisible(doc);
        } catch (_) {
          shouldJpeg = false;
        }
        if (shouldJpeg) {
          return origToBlob.call(this, callback, "image/jpeg", 0.95);
        }
        return origToBlob.call(this, callback, type, quality);
      };
      return true;
    } catch (_) {
      return false;
    }
  }

  // Prevent repeated clicks on the cropper modal's 确定 button while NetEase uploads the cropped cover.
  function installNcmCropGuard(doc = document) {
    try {
      if (!doc || typeof doc.addEventListener !== "function") return false;
      if (doc.__ncmHelperCropGuardInstalled) return true;
      doc.__ncmHelperCropGuardInstalled = true;
      doc.addEventListener(
        "click",
        (event) => {
          const target = event.target;
          const btn = target && target.closest ? target.closest(".ant-modal-footer .ant-btn-primary") : null;
          const modal = btn && btn.closest ? btn.closest(".ant-modal, [role='dialog']") : null;
          if (!modal || !modal.querySelector(".cropper-container")) return;
          if (modal.dataset.ncmCropBusy === "1") {
            event.preventDefault();
            event.stopImmediatePropagation();
            return;
          }
          modal.dataset.ncmCropBusy = "1";
          const started = Date.now();
          const baselineErrors = new Set(getVisibleAntMessages(doc));
          const footer = modal.querySelector(".ant-modal-footer");
          const note = doc.createElement("span");
          note.className = "ncm-helper-crop-busy-note";
          note.style.cssText = "margin-right:12px;font-size:12px;color:#64748b;vertical-align:middle;";
          if (footer) footer.prepend(note);
          let timer = null;
          const cleanup = () => {
            if (timer) clearInterval(timer);
            try { delete modal.dataset.ncmCropBusy; } catch (_) {}
            try { note.remove(); } catch (_) {}
          };
          const tick = () => {
            if (!modal.isConnected || !isElVisible(modal)) {
              cleanup();
              return;
            }
            const curErrors = getVisibleAntMessages(doc);
            if (curErrors.some((msg) => !baselineErrors.has(msg))) {
              cleanup();
              return;
            }
            const sec = Math.round((Date.now() - started) / 1000);
            if (sec > 120) {
              cleanup();
              return;
            }
            note.textContent =
              sec < 15
                ? `正在上传裁剪后的封面… ${sec} 秒`
                : `网易云图片服务器响应较慢，已等待 ${sec} 秒，请稍候`;
          };
          timer = setInterval(tick, 500);
          tick();
        },
        true
      );
      return true;
    } catch (_) {
      return false;
    }
  }

  function ensureNcmAntiStallHooks() {
    const pw = getPageWindow();
    installNcmUploadTimeoutHook(pw);
    installNcmCropJpegHook(pw, document);
    installNcmCropGuard(document);
  }

  async function uploadNcmCoverFile(coverFile, logFn, shouldAbort = null) {
    if (!coverFile) return false;
    checkAutofillAbort(shouldAbort);
    ensureNcmAntiStallHooks();
    const selectors = [
      '[class*="imgContainer___"] input[type="file"][accept*=".jpg"]',
      '[class*="imgContainer___"] input[type="file"][accept*=".png"]',
      'input[type="file"][accept*=".jpg,.png"]',
      'input[type="file"][accept*="image"]',
    ];
    let inp = null;
    for (const s of selectors) {
      const el = document.querySelector(s);
      if (el) {
        inp = el;
        break;
      }
    }
    if (!inp) {
      logFn("未找到封面图片上传框");
      return false;
    }

    const errorsBefore = new Set(getVisibleAntMessages(document, ".ant-message-error"));
    const coverHost = inp.closest('[class*="imgContainer___"]') || inp.parentElement;

    try { inp.value = ""; } catch (_) {}
    const dt = new DataTransfer();
    dt.items.add(toLocalFrameFile(coverFile));
    inp.files = dt.files;
    inp.dispatchEvent(new Event("change", { bubbles: true }));

    // Phase A: Wait up to 90s for raw cover upload + '编辑专辑照片' cropper modal to load
    const openDeadline = Date.now() + 90000;
    let modal = null;
    let lastPct = "";
    let lastPctAt = Date.now();
    let stallLogged = false;
    while (Date.now() < openDeadline) {
      checkAutofillAbort(shouldAbort);
      const m = Array.from(document.querySelectorAll(".ant-modal, [role='dialog']")).find(isElVisible);
      if (m) {
        const cropper = m.querySelector(".cropper-container");
        const cropImg = m.querySelector(".cropper-canvas img, .cropper-view-box img, img");
        if (cropper && cropImg && cropImg.complete && cropImg.naturalWidth > 0) {
          modal = m;
          break;
        }
      }
      const newErr = getVisibleAntMessages(document, ".ant-message-error").find((msg) => !errorsBefore.has(msg));
      if (newErr) {
        logFn(`封面上传提示错误（${newErr}），请手动核对封面`);
        return false;
      }
      const btnTxt = coverHost ? String((coverHost.querySelector("button") && coverHost.querySelector("button").textContent) || "").trim() : "";
      const pctMatch = btnTxt.match(/^(\d{1,3})%$/);
      if (pctMatch) {
        if (btnTxt !== lastPct) {
          lastPct = btnTxt;
          lastPctAt = Date.now();
          stallLogged = false;
        } else if (!stallLogged && Date.now() - lastPctAt >= 15000) {
          stallLogged = true;
          logFn(
            pctMatch[1] === "22"
              ? "  封面上传停留在 22% 已超过 15 秒，正在等待网易云图片服务器响应..."
              : `  封面上传停留在 ${btnTxt} 已超过 15 秒，网易云服务器较慢，请稍候...`
          );
        }
      }
      await sleep(300);
    }

    if (!modal) {
      logFn("封面已注入（90 秒内未检测到裁剪弹窗，请手动核对）");
      return true;
    }

    // Phase B: Click 确定 ONCE (preventing duplicate concurrent uploads), wait up to 60s for close
    await sleep(450);
    const findConfirmBtn = () => {
      let btn = modal.querySelector(".ant-modal-footer .ant-btn-primary, .ant-btn-primary");
      if (!btn || !isElVisible(btn)) {
        btn = Array.from(modal.querySelectorAll("button")).find(
          (b) => isElVisible(b) && /^\s*确\s*定\s*$/.test((b.innerText || "").trim())
        );
      }
      return btn;
    };

    const confirmErrorsBefore = new Set(getVisibleAntMessages(document));
    const firstBtn = findConfirmBtn();
    if (firstBtn && !firstBtn.disabled) firstBtn.click();

    const confirmStarted = Date.now();
    const confirmDeadline = confirmStarted + 60000;
    let slowLogged = false;
    let retriedOnce = false;
    while (Date.now() < confirmDeadline) {
      checkAutofillAbort(shouldAbort);
      await sleep(300);
      if (!modal.isConnected || !isElVisible(modal)) {
        logFn("已自动确认「编辑专辑照片」1:1 裁剪弹窗");
        await sleep(450);
        return true;
      }
      if (!slowLogged && Date.now() - confirmStarted >= 12000) {
        slowLogged = true;
        logFn("  裁剪后封面正在上传中，请稍候...");
      }
      // Only retry once if NetEase reported an explicit error and our busy guard released
      const freshErr = getVisibleAntMessages(document).find((msg) => !confirmErrorsBefore.has(msg));
      if (freshErr && modal.dataset.ncmCropBusy !== "1" && !retriedOnce) {
        retriedOnce = true;
        confirmErrorsBefore.add(freshErr);
        logFn(`  裁剪封面上传提示（${freshErr}），正在重新确认...`);
        await sleep(1000);
        if (!modal.isConnected || !isElVisible(modal)) {
          logFn("已自动确认「编辑专辑照片」1:1 裁剪弹窗");
          await sleep(450);
          return true;
        }
        const retryBtn = findConfirmBtn();
        if (retryBtn && !retryBtn.disabled) retryBtn.click();
      }
    }
    logFn("封面弹窗点击确定后等待超时（60 秒），请确认状态后手动点击确定");
    return true;
  }

  function injectFileToInput(fileInput, file) {
    const pw = getPageWindow();
    const pageFile = toPageFile(file);
    try { fileInput.value = ""; } catch (_) {}
    let dt;
    try {
      const DtCtor = (pw && pw.DataTransfer) || DataTransfer;
      dt = new DtCtor();
      dt.items.add(pageFile);
    } catch (_) {
      dt = new DataTransfer();
      dt.items.add(pageFile);
    }
    fileInput.files = dt.files;
    const EvCtor = (pw && pw.Event) || Event;
    fileInput.dispatchEvent(new EvCtor("input", { bubbles: true }));
    fileInput.dispatchEvent(new EvCtor("change", { bubbles: true }));
  }

  function getDiscRowCount(discIdx) {
    const wrappers = Array.from(document.querySelectorAll("#songs .ant-table-wrapper"));
    const table = wrappers[discIdx - 1];
    if (!table) return 0;
    return table.querySelectorAll("tbody tr:not(.ant-table-measure-row):not(.ant-table-placeholder)").length;
  }

  async function injectAudioViaBatchButton(batchBtn, file, logFn = () => {}) {
    const pw = getPageWindow();
    const wins = [pw];
    if (window !== pw) wins.push(window);

    const saved = [];
    let intercepted = false;
    let interceptHow = "";
    const beforeInputs = new Set(Array.from(document.querySelectorAll('input[type="file"]')));

    const deliverToInput = (inp, how) => {
      if (intercepted) return;
      intercepted = true;
      interceptHow = how;
      try { inp.value = ""; } catch (_) {}
      let dt;
      try {
        const DtCtor = (pw && pw.DataTransfer) || DataTransfer;
        dt = new DtCtor();
        dt.items.add(toPageFile(file));
      } catch (_) {
        dt = new DataTransfer();
        dt.items.add(toPageFile(file));
      }
      inp.files = dt.files;
      setTimeout(() => {
        const EvCtor = (pw && pw.Event) || Event;
        inp.dispatchEvent(new EvCtor("input", { bubbles: true }));
        inp.dispatchEvent(new EvCtor("change", { bubbles: true }));
      }, 0);
    };

    try {
      for (const w of wins) {
        if (!w) continue;
        // 1. Hook HTMLElement.prototype.click & HTMLInputElement.prototype.click
        for (const proto of [w.HTMLElement && w.HTMLElement.prototype, w.HTMLInputElement && w.HTMLInputElement.prototype]) {
          if (!proto || saved.some((s) => s.obj === proto && s.key === "click")) continue;
          const hadOwn = Object.prototype.hasOwnProperty.call(proto, "click");
          const orig = proto.click;
          saved.push({ obj: proto, key: "click", hadOwn, orig });
          proto.click = function (...args) {
            if (!intercepted && this && this.tagName === "INPUT" && this.type === "file") {
              deliverToInput(this, "proto.click");
              return;
            }
            return orig.apply(this, args);
          };
        }
        // 2. Hook EventTarget.prototype.dispatchEvent for programmatic MouseEvent("click") on input[type="file"]
        const etProto = w.EventTarget && w.EventTarget.prototype;
        if (etProto && !saved.some((s) => s.obj === etProto && s.key === "dispatchEvent")) {
          const hadOwn = Object.prototype.hasOwnProperty.call(etProto, "dispatchEvent");
          const orig = etProto.dispatchEvent;
          saved.push({ obj: etProto, key: "dispatchEvent", hadOwn, orig });
          etProto.dispatchEvent = function (ev, ...rest) {
            if (!intercepted && ev && ev.type === "click" && this && this.tagName === "INPUT" && this.type === "file") {
              deliverToInput(this, "dispatchEvent.click");
              return true;
            }
            return orig.call(this, ev, ...rest);
          };
        }
      }

      const clickTargets = [batchBtn];
      const altTarget = batchBtn.closest(".ant-upload, button, label, [role='button']");
      if (altTarget && altTarget !== batchBtn) clickTargets.push(altTarget);

      for (const tgt of clickTargets) {
        tgt.scrollIntoView({ block: "center" });
        await sleep(60);
        tgt.click();
        const deadline = Date.now() + 450;
        while (!intercepted && Date.now() < deadline) {
          await sleep(40);
        }
        if (intercepted) break;
      }

      // 3. Check if clicking mounted a new <input type="file"> (e.g. inside a modal or #songs)
      if (!intercepted) {
        const afterInputs = Array.from(document.querySelectorAll('input[type="file"]')).filter(
          (i) => !beforeInputs.has(i)
        );
        if (afterInputs.length) {
          deliverToInput(afterInputs[afterInputs.length - 1], "mounted-input");
        }
      }
    } finally {
      for (let i = saved.length - 1; i >= 0; i--) {
        const { obj, key, hadOwn, orig } = saved[i];
        try {
          if (hadOwn) obj[key] = orig;
          else delete obj[key];
        } catch (_) {
          obj[key] = orig;
        }
      }
    }

    if (intercepted) {
      return { ok: true, how: interceptHow };
    }
    return { ok: false, how: "" };
  }

  function buildAutofillCoverSig(coverFile) {
    if (!coverFile) return "";
    return `${coverFile.name || ""}|${coverFile.size || 0}|${coverFile.lastModified || 0}`;
  }

  function buildAutofillArtistsSig(artists) {
    return dedupeArtistBindings(artists || [])
      .map((a) => (isArtistBindingLinked(a) ? `id:${String(a.ncm_id).trim()}` : `nm:${String(a.name || "").trim().toLowerCase()}`))
      .join(",");
  }

  function buildAutofillTrackFileKey(t) {
    if (!t) return "";
    if (t._file) {
      return `${t._file.name || t.file_name || ""}|${t._file.size || t.file_size || 0}|${t._file.lastModified || 0}`;
    }
    return String(t.file_id || t.file_name || "");
  }

  function buildAutofillTrackMetaSig(t) {
    if (!t) return "";
    return JSON.stringify({
      title: String(t.title || "").trim(),
      artists: buildAutofillArtistsSig(t.artists || []),
      langs: normalizeLanguageList(t.languages || t.language, []),
      genres: Array.isArray(t.genres) ? t.genres.filter(Boolean).slice(0, MAX_NCM_GENRES) : [],
    });
  }

  function hasUploadedNcmCoverPreview(doc = document) {
    try {
      const container = doc.querySelector('[class*="imgContainer___"]');
      if (!container) return false;
      const imgs = Array.from(container.querySelectorAll("img"));
      return imgs.some((im) => {
        const src = String(im.getAttribute("src") || im.src || "").trim();
        return src && !src.startsWith("data:image/svg") && im.naturalWidth > 0 && isElVisible(im);
      });
    } catch (_) {
      return false;
    }
  }

  function isAlbumArtistsAlreadyFilledOnPage(selBox, targetArtists, progress) {
    if (!selBox || !Array.isArray(targetArtists) || !targetArtists.length) return false;
    const expected = dedupeArtistBindings(targetArtists);
    const sig = buildAutofillArtistsSig(expected);
    if (!progress || progress.albumArtistsSig !== sig) return false;
    const curTags = getAntSelectTagItems(selBox).map((t) => t.text.toLowerCase()).filter(Boolean);
    if (curTags.length !== expected.length) return false;
    return expected.every((a) => {
      const candidates = [a.ncm_name, a.name].map((s) => String(s || "").trim().toLowerCase()).filter(Boolean);
      return candidates.some((c) => curTags.includes(c));
    });
  }

  function computeDiscResumePlan(existingRowCount, tracksWithFile, prevRecords) {
    const existing = Math.max(0, parseInt(existingRowCount || 0, 10) || 0);
    const list = Array.isArray(tracksWithFile) ? tracksWithFile : [];
    const prev = Array.isArray(prevRecords) ? prevRecords : [];

    if (existing === 0) {
      return { startUploadIdx: 0, mode: "fresh", records: [] };
    }

    // Exact prefix match from this session's recorded uploads -> seamless resume or metadata-only sync!
    if (prev.length === existing && existing <= list.length) {
      const prefixMatches = prev.every((rec, idx) => rec && rec.fileKey === buildAutofillTrackFileKey(list[idx]));
      if (prefixMatches) {
        return {
          startUploadIdx: existing,
          mode: existing === list.length ? "already_uploaded" : "resume_prefix",
          records: prev.slice(),
        };
      }
    }

    // Safety guard: NEVER blindly append duplicate tracks when rows already exist on the page!
    if (existing >= list.length) {
      return {
        startUploadIdx: list.length,
        mode: existing === list.length ? "existing_count_match" : "existing_overflow",
        records: list.map((t, idx) =>
          prev[idx] && prev[idx].fileKey === buildAutofillTrackFileKey(t)
            ? { ...prev[idx] }
            : { fileKey: buildAutofillTrackFileKey(t), metaSig: "", renamedOk: false }
        ),
      };
    }

    // Page has fewer rows than target (e.g. user manually uploaded first N tracks or interrupted before recording)
    return {
      startUploadIdx: existing,
      mode: "resume_partial_unknown",
      records: list.slice(0, existing).map((t, idx) =>
        prev[idx] && prev[idx].fileKey === buildAutofillTrackFileKey(t)
          ? { ...prev[idx] }
          : { fileKey: buildAutofillTrackFileKey(t), metaSig: "", renamedOk: false }
      ),
    };
  }

  async function uploadDiscTracksNative(discIdx, tracks, logFn, failedArtistCollector = null, shouldAbort = null, progress = null) {
    checkAutofillAbort(shouldAbort);
    const findButtonsByText = (regex) => {
      const matches = Array.from(document.querySelectorAll("button, a, label, span, div")).filter((el) => {
        if (!isElVisible(el)) return false;
        const txt = (el.innerText || "").trim();
        return regex.test(txt);
      });
      // Keep innermost matching elements (prefer button/label/a over outer wrappers)
      return matches.filter((el) => !matches.some((other) => other !== el && el.contains(other)));
    };
    const getBatchUploadBtns = () => findButtonsByText(/^\s*批量上传歌曲\s*$/);
    const findAddDiscBtn = () => findButtonsByText(/^\s*添加光盘\s*$/)[0] || null;

    // Ensure enough discs exist (including Disc 01 on a fresh page!)
    for (let tries = 0; tries < discIdx + 2; tries++) {
      checkAutofillAbort(shouldAbort);
      const curBtns = getBatchUploadBtns();
      if (curBtns.length >= discIdx) break;
      const addBtn = findAddDiscBtn();
      if (!addBtn) {
        logFn(`  [提示] 未找到「添加光盘」按钮，跳过 Disc ${discIdx}`);
        return;
      }
      addBtn.scrollIntoView({ block: "center" });
      addBtn.click();
      logFn(`  已点击「添加光盘」创建 Disc ${String(curBtns.length + 1).padStart(2, "0")}`);
      await waitForCondition(() => getBatchUploadBtns().length > curBtns.length, 6000, 150);
      await sleep(250);
    }

    const batchBtns = getBatchUploadBtns();
    const batchBtn = batchBtns[discIdx - 1];
    if (!batchBtn) {
      logFn(`  [提示] 点击「添加光盘」后仍未找到 Disc ${String(discIdx).padStart(2, "0")} 的「批量上传歌曲」按钮`);
      return;
    }

    // Strictly locate <input type="file"> belonging to this disc (never grab unrelated cover/page inputs!)
    const findDiscAudioInput = () => {
      const lbl = batchBtn.closest("label");
      if (lbl) {
        if (lbl.htmlFor) {
          const byFor = document.getElementById(lbl.htmlFor);
          if (byFor && byFor.type === "file") return byFor;
        }
        const inLbl = lbl.querySelector('input[type="file"]');
        if (inLbl) return inLbl;
      }
      const uploadWrap = batchBtn.closest(".ant-upload, [class*='upload'], [class*='Upload']");
      if (uploadWrap) {
        const inWrap = uploadWrap.querySelector('input[type="file"]');
        if (inWrap) return inWrap;
      }
      let p = batchBtn.parentElement;
      for (let depth = 0; depth < 3 && p && p !== document.body; depth++, p = p.parentElement) {
        const inP = p.querySelector('input[type="file"]');
        if (inP) return inP;
      }
      const songInputs = Array.from(document.querySelectorAll('#songs input[type="file"]'));
      return songInputs[discIdx - 1] || null;
    };

    const tracksWithFile = [];
    for (const t of tracks) {
      if (!t._file) {
        logFn(`  [跳过] Disc ${String(discIdx).padStart(2, "0")} #${t.track_number} ${t.title}（未绑定本地音频）`);
      } else {
        tracksWithFile.push(t);
      }
    }
    if (!tracksWithFile.length) return;

    const existingRows = getDiscRowCount(discIdx);
    const prevDiscRecs = progress && progress.discs && Array.isArray(progress.discs[discIdx]) ? progress.discs[discIdx] : [];
    const plan = computeDiscResumePlan(existingRows, tracksWithFile, prevDiscRecs);
    const discRecords = plan.records;
    if (progress) {
      if (!progress.discs) progress.discs = {};
      progress.discs[discIdx] = discRecords;
    }

    const discTag = `Disc ${String(discIdx).padStart(2, "0")}`;
    if (plan.mode === "already_uploaded") {
      logFn(`  [续传] ${discTag} 全部 ${existingRows} 首音频已存在，跳过重复上传，仅同步未完成或已修改的单曲元数据...`);
    } else if (plan.mode === "resume_prefix") {
      logFn(`  [续传] ${discTag} 前 ${existingRows} 首音频已上传，自动接续从第 ${existingRows + 1} 首继续上传...`);
    } else if (plan.mode === "existing_count_match") {
      logFn(`  [防重复] ${discTag} 页面已有 ${existingRows} 首歌曲，跳过重复上传音频，直接核对并同步元数据（如需重传请先清空页面曲目或刷新）`);
    } else if (plan.mode === "existing_overflow") {
      logFn(`  [防重复] ${discTag} 页面已有 ${existingRows} 首歌曲（多于当前 ${tracksWithFile.length} 首），已跳过音频上传以避免重复，请手动核对或刷新页面`);
    } else if (plan.mode === "resume_partial_unknown") {
      logFn(`  [防重复] ${discTag} 检测到页面已有 ${existingRows} 首歌曲，将从第 ${existingRows + 1} 首继续补传...`);
    }

    let directInput = findDiscAudioInput();
    let mode = directInput ? "direct" : "intercept";
    const uploadedTracks = tracksWithFile.slice(0, plan.startUploadIdx);
    let newlyUploadedCount = 0;

    for (let ti = plan.startUploadIdx; ti < tracksWithFile.length; ti++) {
      checkAutofillAbort(shouldAbort);
      const t = tracksWithFile[ti];
      const rowsBefore = getDiscRowCount(discIdx);
      let injected = false;

      if (mode === "direct" && directInput && directInput.isConnected) {
        injectFileToInput(directInput, t._file);
        injected = true;
        const added = await waitForCondition(() => getDiscRowCount(discIdx) > rowsBefore, 6000, 150);
        await sleep(250);
        // On first newly uploaded track, verify a row actually appeared; if not, auto-fallback to batch button interception!
        if (newlyUploadedCount === 0 && !added) {
          logFn("  正在切换方式继续上传歌曲...");
          mode = "intercept";
          const res = await injectAudioViaBatchButton(batchBtn, t._file, logFn);
          injected = res.ok;
          if (injected) {
            await waitForCondition(() => getDiscRowCount(discIdx) > rowsBefore, 6000, 150);
            await sleep(250);
          }
        }
      } else {
        const res = await injectAudioViaBatchButton(batchBtn, t._file, logFn);
        injected = res.ok;
        if (injected) {
          await waitForCondition(() => getDiscRowCount(discIdx) > rowsBefore, 6000, 150);
          await sleep(250);
        }
      }

      if (injected) {
        newlyUploadedCount++;
        uploadedTracks.push(t);
        discRecords[ti] = {
          fileKey: buildAutofillTrackFileKey(t),
          metaSig: "",
          renamedOk: false,
        };
        logFn(`  已注入音频: ${discTag} #${String(t.track_number).padStart(2, "0")} ${t.title}`);
      } else {
        logFn(`  [提示] ${discTag} #${t.track_number} 未能触发上传，跳过剩余曲目（请手动点「批量上传歌曲」）`);
        break;
      }
    }

    if (uploadedTracks.length) {
      await renameUploadedTracksNative(discIdx, uploadedTracks, logFn, failedArtistCollector, shouldAbort, discRecords);
    }
  }

  function clearAntSelectTags(selBox) {
    if (!selBox) return;
    const rmBtns = Array.from(selBox.querySelectorAll(".ant-select-selection-item-remove, .ant-select-selection__choice__remove"));
    rmBtns.forEach((b) => clickRemoveIconReliably(b));
  }

  function collectModalValidationErrors(modal) {
    if (!modal) return [];
    return Array.from(modal.querySelectorAll(".ant-form-item-explain-error, .ant-form-explain"))
      .filter(isElVisible)
      .map((el) => String(el.innerText || el.textContent || "").trim())
      .filter(Boolean);
  }

  async function closeModalSafely(modal) {
    if (!modal || !modal.isConnected || !isElVisible(modal)) return true;
    const cancelBtn =
      Array.from(modal.querySelectorAll(".ant-modal-footer button, button")).find(
        (b) => isElVisible(b) && /^\s*取\s*消\s*$/.test((b.innerText || "").trim())
      ) || modal.querySelector(".ant-modal-close");
    if (cancelBtn) {
      cancelBtn.click();
      return !!(await waitForCondition(() => !modal.isConnected || !isElVisible(modal), 2200, 120));
    }
    return false;
  }

  async function renameUploadedTracksNative(discIdx, tracks, logFn, failedArtistCollector = null, shouldAbort = null, discRecords = null) {
    await waitForCondition(() => getDiscRowCount(discIdx) >= tracks.length, 5000, 200);
    await sleep(300);
    const wrappers = Array.from(document.querySelectorAll("#songs .ant-table-wrapper"));
    const table = wrappers[discIdx - 1];
    if (!table) return;

    const rows = Array.from(
      table.querySelectorAll("tbody tr:not(.ant-table-measure-row):not(.ant-table-placeholder)")
    );
    if (!rows.length) return;

    const total = Math.min(rows.length, tracks.length);
    logFn(`  开始批量修正 Disc ${String(discIdx).padStart(2, "0")} 歌曲名与单曲元数据（共 ${total} 首）...`);
    let renamed = 0;
    let skippedDone = 0;

    for (let i = 0; i < total; i++) {
      checkAutofillAbort(shouldAbort);
      const t = tracks[i];
      const targetTitle = String(t.title || "").trim();
      if (!targetTitle) continue;
      const trackScopeLabel = `Disc ${String(discIdx).padStart(2, "0")} #${String(t.track_number || i + 1).padStart(2, "0")} ${targetTitle}`;
      const row = rows[i];
      const curMetaSig = buildAutofillTrackMetaSig(t);
      const rec = Array.isArray(discRecords) ? discRecords[i] : null;
      const rowText = String(row.innerText || row.textContent || "");
      if (rec && rec.renamedOk && rec.metaSig === curMetaSig && rowText.includes(targetTitle)) {
        skippedDone++;
        renamed++;
        continue;
      }

      row.scrollIntoView({ block: "center" });
      await sleep(120);

      const editBtn = Array.from(row.querySelectorAll("a, span, button")).find(
        (el) => isElVisible(el) && /^\s*编辑\s*$/.test((el.innerText || "").trim())
      );
      if (!editBtn) continue;
      editBtn.click();

      const findVisibleEditTarget = () => {
        const ms = Array.from(document.querySelectorAll(".ant-modal, [role='dialog']")).filter(isElVisible);
        if (ms.length) {
          const topModal = ms[ms.length - 1];
          const hasInp = Array.from(topModal.querySelectorAll("input")).some(
            (x) => isElVisible(x) && (!x.type || x.type === "text")
          );
          if (hasInp) return { modal: topModal, inlineInp: null };
        }
        const inl = Array.from(row.querySelectorAll("input")).find(
          (x) => isElVisible(x) && (!x.type || x.type === "text")
        );
        if (inl) return { modal: null, inlineInp: inl };
        return null;
      };
      const editTarget = await waitForCondition(findVisibleEditTarget, 3000, 100);
      await sleep(120);

      // Case A: Edit modal popped up
      const modal = editTarget && editTarget.modal;
      if (modal) {
        let mInp = null;
        const lbl = Array.from(modal.querySelectorAll("label")).find((l) => (l.innerText || "").includes("歌曲名"));
        if (lbl && lbl.getAttribute("for")) mInp = document.getElementById(lbl.getAttribute("for"));
        if (!mInp && lbl) {
          const fi = lbl.closest(".ant-form-item, .ant-row");
          if (fi) mInp = fi.querySelector('input[type="text"], input:not([type])');
        }
        if (!mInp) {
          mInp = Array.from(modal.querySelectorAll("input")).find((x) => isElVisible(x) && (!x.type || x.type === "text"));
        }
        if (mInp) {
          setReactInputValue(mInp, targetTitle);
          await sleep(180);

          // Artists: fill when track has custom artists OR when NetEase failed to inherit any artist into the modal
          if (t.artists && t.artists.length) {
            const artField =
              findFormFieldByLabel("艺人", ["artistIds", "artistRepVos"], modal) ||
              findFormFieldByLabel("歌手", [], modal);
            if (artField) {
              const selBox = artField.closest(".ant-select") || artField;
              const existingArtTags = getAntSelectTagItems(selBox);
              if (t._custom_artists || existingArtTags.length === 0) {
                if (existingArtTags.length > 0) {
                  await clearAntSelectTagsAsync(selBox);
                  await sleep(160);
                } else if (!t._custom_artists) {
                  logFn(`  [补填] ${trackScopeLabel} 弹窗内未继承艺人，已自动补填`);
                }
                await fillNcmArtistSelect(selBox, t.artists, logFn, modal, {
                  scopeLabel: trackScopeLabel,
                  failedCollector: failedArtistCollector,
                  shouldAbort,
                });
              }
            }
          }

          // Languages: ALWAYS verify modal's actual tags against expected track languages (custom OR inherited!)
          // Fixes NetEase failing to inherit album language (e.g. "纯音乐") into batch-uploaded tracks.
          const expectedLangs = normalizeLanguageList(t.languages || t.language, []);
          const fillModalLanguages = async (forceRefill = false) => {
            if (!expectedLangs.length) return true;
            const lField = findFormFieldByLabel("语种", ["language"], modal);
            if (!lField) return false;
            const lBox = lField.closest(".ant-select") || lField;
            const curLangs = getAntSelectDisplayTexts(lBox);
            if (!forceRefill && stringListsEqual(curLangs, expectedLangs)) return true;
            if (!t._custom_language && !forceRefill && curLangs.length === 0) {
              logFn(`  [补填] ${trackScopeLabel} 未自动继承语种，正在补填：${expectedLangs.join(" / ")}`);
            }
            if (curLangs.length > 0) {
              await clearAntSelectTagsAsync(lBox);
              await sleep(160);
            }
            let allOk = true;
            for (const lang of expectedLangs) {
              checkAutofillAbort(shouldAbort);
              const ok = await selectNcmDropdown("语种", lang, ["language"], logFn, modal, shouldAbort);
              if (!ok) allOk = false;
            }
            safeDismissDropdown(modal);
            await sleep(160);
            return allOk;
          };
          await fillModalLanguages(false);

          // Genres: ALWAYS verify modal's actual tags against expected track genres (custom OR inherited!)
          const expectedGenres = Array.isArray(t.genres) ? t.genres.filter(Boolean).slice(0, MAX_NCM_GENRES) : [];
          if (expectedGenres.length) {
            const gField = findFormFieldByLabel("曲风", ["songTags"], modal);
            if (gField) {
              const gBox = gField.closest(".ant-select") || gField;
              const curGenres = getAntSelectDisplayTexts(gBox);
              if (!stringListsEqual(curGenres, expectedGenres)) {
                if (!t._custom_genres && curGenres.length === 0) {
                  logFn(`  [补填] ${trackScopeLabel} 未自动继承曲风，正在补填：${expectedGenres.join(" / ")}`);
                }
                if (curGenres.length > 0) {
                  await clearAntSelectTagsAsync(gBox);
                  await sleep(160);
                }
                for (const g of expectedGenres) {
                  checkAutofillAbort(shouldAbort);
                  await selectNcmDropdown("曲风", g, ["songTags"], logFn, modal, shouldAbort);
                }
                safeDismissDropdown(modal);
                await sleep(160);
              }
            }
          }

          const findSaveBtn = () => {
            let btn = modal.querySelector(".ant-modal-footer .ant-btn-primary, .ant-btn-primary");
            if (!btn) {
              btn = Array.from(modal.querySelectorAll("button")).find(
                (b) => isElVisible(b) && /^\s*(确\s*定|保\s*存)\s*$/.test((b.innerText || "").trim())
              );
            }
            return btn;
          };
          const saveBtn = findSaveBtn();
          if (saveBtn) {
            saveBtn.click();
            let closed = await waitForCondition(() => !modal.isConnected || !isElVisible(modal), 4000, 150);
            if (!closed) {
              // Auto-recover if validation complained about missing language
              const errs = collectModalValidationErrors(modal);
              if (expectedLangs.length && errs.some((e) => /语种/.test(e))) {
                logFn(`  [重试] ${trackScopeLabel} 触发「${errs.join("；")}」，正在强制重新选择语种...`);
                await fillModalLanguages(true);
                const retrySaveBtn = findSaveBtn();
                if (retrySaveBtn) retrySaveBtn.click();
                closed = await waitForCondition(() => !modal.isConnected || !isElVisible(modal), 3500, 150);
              }
            }
            if (closed) {
              renamed++;
              if (rec) {
                rec.renamedOk = true;
                rec.metaSig = curMetaSig;
              }
            } else {
              if (rec) rec.renamedOk = false;
              const finalErrs = collectModalValidationErrors(modal);
              logFn(
                `  [警告] ${trackScopeLabel} 弹窗未能保存（${finalErrs.join("；") || "保存超时"}），已自动关闭弹窗以继续后续曲目，请提交前手动核对`
              );
              await closeModalSafely(modal);
            }
            continue;
          }
        }
      }

      // Case B: Inline input inside table row
      const inlineInp = Array.from(row.querySelectorAll("input")).find(
        (x) => isElVisible(x) && (!x.type || x.type === "text")
      );
      if (inlineInp) {
        setReactInputValue(inlineInp, targetTitle);
        await sleep(150);
        const saveInline = Array.from(row.querySelectorAll("a, span, button")).find(
          (el) => isElVisible(el) && /^\s*(保\s*存|确\s*定|完\s*成)\s*$/.test((el.innerText || "").trim())
        );
        if (saveInline) saveInline.click();
        else inlineInp.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, bubbles: true }));
        await sleep(350);
        renamed++;
        if (rec) {
          rec.renamedOk = true;
          rec.metaSig = curMetaSig;
        }
      }
    }
    const skipNote = skippedDone > 0 ? `（其中 ${skippedDone} 首已完成且未变更，自动跳过）` : "";
    logFn(`  Disc ${String(discIdx).padStart(2, "0")} 歌曲名与元数据修正完成：${renamed}/${total} 首${skipNote}`);
  }

  async function checkAgreementCheckboxNative() {
    const candidates = Array.from(document.querySelectorAll("label.ant-checkbox-wrapper, .ant-checkbox-wrapper"));
    let target = candidates.find(
      (el) => (el.innerText || "").includes("内容发布需知") || (el.innerText || "").includes("同意")
    );
    if (!target) {
      const allCb = Array.from(document.querySelectorAll('input[type="checkbox"]'));
      const last = allCb[allCb.length - 1];
      if (last) target = last.closest("label") || last;
    }
    if (!target) return false;
    const inp = target.tagName === "INPUT" ? target : target.querySelector('input[type="checkbox"]');
    if (inp && inp.checked) return true;
    target.scrollIntoView({ block: "center" });
    await sleep(120);
    target.click();
    await sleep(200);
    return true;
  }

  async function clearAntSelectTagsAsync(selBox) {
    if (!selBox) return true;
    const getCount = () => getAntSelectTagItems(selBox).length;
    if (getCount() === 0) return true;

    // 1. Try Ant Design's built-in clear-all icon if present
    const clearIcon = selBox.querySelector(".ant-select-clear, .ant-select-selection__clear");
    if (clearIcon) {
      clickRemoveIconReliably(clearIcon);
      await sleep(180);
      if (getCount() === 0) return true;
    }

    // 2. Remove tags one by one from the end (avoids React batched stale-state drops when clicking all at once)
    let stuckRounds = 0;
    for (let step = 0; step < 16; step++) {
      const tags = getAntSelectTagItems(selBox);
      if (!tags.length) return true;
      const before = tags.length;
      const last = tags[tags.length - 1];
      if (last && last.rmBtn) {
        clickRemoveIconReliably(last.rmBtn);
        await sleep(130);
        if (getCount() < before) {
          stuckRounds = 0;
          continue;
        }
        const innerIcon = last.rmBtn.querySelector('[role="img"], svg, span');
        if (innerIcon) {
          clickRemoveIconReliably(innerIcon);
          await sleep(130);
          if (getCount() < before) {
            stuckRounds = 0;
            continue;
          }
        }
      }
      // 3. Backspace fallback on empty input (Ant Design multi-select native tag removal)
      const inp = selBox.querySelector("input");
      if (inp) {
        try {
          inp.focus();
          if (inp.value) {
            setReactInputValue(inp, "");
            await sleep(80);
          }
          inp.dispatchEvent(new KeyboardEvent("keydown", { key: "Backspace", code: "Backspace", keyCode: 8, which: 8, bubbles: true, cancelable: true }));
          inp.dispatchEvent(new KeyboardEvent("keyup", { key: "Backspace", code: "Backspace", keyCode: 8, which: 8, bubbles: true }));
        } catch (_) {}
        await sleep(140);
        if (getCount() < before) {
          stuckRounds = 0;
          continue;
        }
      }
      stuckRounds += 1;
      if (stuckRounds >= 2) break;
    }
    return getCount() === 0;
  }

  function inspectTrackRowUploadStatus(row) {
    if (!row) return { status: "unknown", label: "" };
    const text = String(row.innerText || row.textContent || "");
    const hasSuccess = text.includes("上传成功");
    const hasError = text.includes("上传失败") || !!row.querySelector(".ant-progress-status-exception");
    const hasUploading =
      text.includes("上传中") ||
      text.includes("初始化") ||
      !!row.querySelector(".ant-progress-status-active");
    const pctEl = row.querySelector(".ant-progress-text");
    const pctMatch = String((pctEl && pctEl.textContent) || text).match(/(\d{1,3})\s*%/);
    const pctText = pctMatch ? `${pctMatch[1]}%` : "";

    if (hasSuccess && !hasError && !hasUploading) {
      return { status: "success", label: "上传成功" };
    }
    if (hasError) {
      return { status: "error", label: pctText ? `上传失败 ${pctText}` : "上传失败" };
    }
    if (hasUploading) {
      return { status: "uploading", label: pctText ? `上传中 ${pctText}` : text.includes("初始化") ? "初始化" : "上传中" };
    }
    return { status: "unknown", label: "" };
  }

  function findVisibleDeleteConfirmBtn() {
    const dialogs = Array.from(
      document.querySelectorAll(".ant-modal-confirm, .ant-popover:not(.ant-popover-hidden), .ant-modal, [role='dialog']")
    ).filter(isElVisible);
    for (let idx = dialogs.length - 1; idx >= 0; idx--) {
      const dlg = dialogs[idx];
      const txt = String(dlg.innerText || dlg.textContent || "");
      if (!/移除|删除|确定/.test(txt)) continue;
      const okBtn =
        dlg.querySelector(
          ".ant-modal-confirm-btns .ant-btn-primary, .ant-popover-buttons .ant-btn-primary, .ant-modal-footer .ant-btn-primary"
        ) ||
        Array.from(dlg.querySelectorAll("button")).find(
          (b) => isElVisible(b) && /^\s*(确\s*定|确\s*认|删\s*除)\s*$/.test((b.innerText || "").trim())
        );
      if (okBtn && isElVisible(okBtn)) return okBtn;
    }
    return null;
  }

  async function clearAllUploadedTracksNative(logFn, shouldAbort = null) {
    let deletedSongs = 0;
    const wrappers = Array.from(document.querySelectorAll("#songs .ant-table-wrapper"));
    for (let dIdx = wrappers.length; dIdx >= 1; dIdx--) {
      checkAutofillAbort(shouldAbort);
      let safety = getDiscRowCount(dIdx) + 3;
      while (safety-- > 0) {
        checkAutofillAbort(shouldAbort);
        const curWrappers = Array.from(document.querySelectorAll("#songs .ant-table-wrapper"));
        const table = curWrappers[dIdx - 1];
        if (!table) break;
        const rows = Array.from(
          table.querySelectorAll("tbody tr:not(.ant-table-measure-row):not(.ant-table-placeholder)")
        );
        if (!rows.length) break;
        const beforeCount = rows.length;
        const targetRow = rows[rows.length - 1];
        targetRow.scrollIntoView({ block: "center" });
        await sleep(80);
        const delBtn = Array.from(targetRow.querySelectorAll("a, button, span")).find(
          (el) => isElVisible(el) && /^\s*删除\s*$/.test((el.innerText || "").trim())
        );
        if (!delBtn) break;
        delBtn.click();
        const confirmBtn = await waitForCondition(
          () => (getDiscRowCount(dIdx) < beforeCount ? "__DELETED__" : findVisibleDeleteConfirmBtn()),
          2600,
          90
        );
        if (confirmBtn && confirmBtn !== "__DELETED__") {
          confirmBtn.click();
          const dropped = await waitForCondition(() => getDiscRowCount(dIdx) < beforeCount, 3200, 100);
          if (!dropped) break;
        } else if (confirmBtn !== "__DELETED__") {
          break;
        }
        deletedSongs++;
        await sleep(120);
      }
    }

    // Remove extra empty discs (Disc 02+) so disc layout starts clean
    let discSafety = 10;
    while (discSafety-- > 0) {
      checkAutofillAbort(shouldAbort);
      const curWrappers = Array.from(document.querySelectorAll("#songs .ant-table-wrapper"));
      if (curWrappers.length <= 1) break;
      const lastDiscIdx = curWrappers.length;
      if (getDiscRowCount(lastDiscIdx) > 0) break;
      const delDiscBtns = Array.from(document.querySelectorAll("#songs button, #songs a, #songs span")).filter(
        (el) => isElVisible(el) && /^\s*删除光盘\s*$/.test((el.innerText || "").trim())
      );
      const cleanDelDiscBtns = delDiscBtns.filter((el) => !delDiscBtns.some((other) => other !== el && el.contains(other)));
      const lastBtn = cleanDelDiscBtns[cleanDelDiscBtns.length - 1];
      if (!lastBtn) break;
      lastBtn.scrollIntoView({ block: "center" });
      lastBtn.click();
      const confirmBtn = await waitForCondition(
        () =>
          document.querySelectorAll("#songs .ant-table-wrapper").length < curWrappers.length
            ? "__DELETED__"
            : findVisibleDeleteConfirmBtn(),
        2400,
        90
      );
      if (confirmBtn && confirmBtn !== "__DELETED__") {
        confirmBtn.click();
        const dropped = await waitForCondition(
          () => document.querySelectorAll("#songs .ant-table-wrapper").length < curWrappers.length,
          3000,
          100
        );
        if (!dropped) break;
      } else if (confirmBtn !== "__DELETED__") {
        break;
      }
      await sleep(140);
    }

    const remainingSongs = Array.from(document.querySelectorAll("#songs .ant-table-wrapper")).reduce(
      (sum, _, idx) => sum + getDiscRowCount(idx + 1),
      0
    );
    if (deletedSongs > 0) {
      logFn(`🔁 已清空页面原有曲目：共移除 ${deletedSongs} 首${remainingSongs > 0 ? `（仍有 ${remainingSongs} 首未能自动删除）` : ""}`, 8);
    }
    return { deletedSongs, remainingSongs };
  }

  async function retryStuckAudioNative(payload, onLog, opts = {}) {
    const log = (msg, pct) => onLog(msg, pct);
    const shouldAbort = opts && opts.shouldAbort;
    ensureNcmAntiStallHooks();
    ncmUploadRetryCount = 0;
    activeAutofillLogFn = log;
    try {
      checkAutofillAbort(shouldAbort);
      log("正在扫描页面曲目上传状态，查找卡在「上传中 / 初始化」或「上传失败」的音频...", 8);

      const discMap = new Map();
      const sorted = (payload.tracks || [])
        .slice()
        .sort((a, b) => (a.disc - b.disc) || (a.track_number - b.track_number));
      for (const t of sorted) {
        if (!t._file) continue;
        const d = t.disc || 1;
        if (!discMap.has(d)) discMap.set(d, []);
        discMap.get(d).push(t);
      }
      const discNums = Array.from(discMap.keys()).sort((a, b) => a - b);
      const wrappers = Array.from(document.querySelectorAll("#songs .ant-table-wrapper"));
      if (!wrappers.length) {
        log("⚠️ 当前页面曲目表为空，未发现可重传的歌曲。请先点击「一键填入当前页面」或「重新填表」。", 100);
        return { retried: 0, successCount: 0, missingCount: sorted.filter((t) => t._file).length, failed: 0 };
      }

      const normRowName = (s) =>
        String(s || "")
          .replace(/\.[a-z0-9]{2,5}$/i, "")
          .replace(/[\s\-_—–·.,:;!?'"()\[\]【】（）]/g, "")
          .toLowerCase();

      const targets = [];
      let successCount = 0;
      let missingCount = 0;

      for (let dIdx = 0; dIdx < discNums.length; dIdx++) {
        const dNum = discNums[dIdx];
        const tracksWithFile = discMap.get(dNum) || [];
        const table = wrappers[dIdx];
        if (!table) {
          missingCount += tracksWithFile.length;
          continue;
        }
        const rows = Array.from(
          table.querySelectorAll("tbody tr:not(.ant-table-measure-row):not(.ant-table-placeholder)")
        );
        if (rows.length < tracksWithFile.length) {
          missingCount += tracksWithFile.length - rows.length;
        }
        for (let i = 0; i < rows.length; i++) {
          const row = rows[i];
          const st = inspectTrackRowUploadStatus(row);
          if (st.status === "success") {
            successCount++;
            continue;
          }
          if (st.status !== "error" && st.status !== "uploading") continue;

          // Resolve exact local file for this row (exact index when counts match, else title/filename fallback)
          let track = null;
          if (rows.length === tracksWithFile.length) {
            track = tracksWithFile[i];
          } else {
            const cells = row.querySelectorAll("td");
            const rowTitle = String((cells[1] && (cells[1].innerText || cells[1].textContent)) || "").trim();
            const normTarget = normRowName(rowTitle);
            if (normTarget) {
              track =
                tracksWithFile.find((t) => normRowName(t.title) === normTarget) ||
                tracksWithFile.find((t) => normRowName(t._file && t._file.name) === normTarget) ||
                tracksWithFile.find((t) => normTarget.includes(normRowName(t.title)) && normRowName(t.title).length >= 2) ||
                null;
            }
            if (!track) track = tracksWithFile[i] || null;
          }
          targets.push({ discIdx: dIdx + 1, rowIdx: i, row, st, track });
        }
      }

      if (!targets.length) {
        if (missingCount > 0) {
          log(
            `⚠️ 未发现卡住/失败的行（已有 ${successCount} 首上传成功），但页面缺少 ${missingCount} 首歌曲。如需按正确曲序补全，请点「🔁 清空重填（重传全部音频）」。`,
            100
          );
        } else {
          log(`✅ 全部 ${successCount} 首音频均已显示「上传成功」，未发现卡住或上传失败的曲目。`, 100);
        }
        return { retried: 0, successCount, missingCount, failed: 0 };
      }

      log(`检测到 ${targets.length} 首音频未完成上传（另有 ${successCount} 首已上传成功，保持不动），开始原地重传...`, 20);
      let retried = 0;
      let failed = 0;

      for (let idx = 0; idx < targets.length; idx++) {
        checkAutofillAbort(shouldAbort);
        const item = targets[idx];
        const pct = 20 + Math.round((75 * (idx + 1)) / targets.length);
        const t = item.track;
        const discTag = `Disc ${String(item.discIdx).padStart(2, "0")}`;
        const scopeLabel = `${discTag} #${String((t && t.track_number) || item.rowIdx + 1).padStart(2, "0")} ${(t && t.title) || "未知曲目"}`;

        if (!t || !t._file) {
          failed++;
          log(`  [跳过] ${scopeLabel}（未匹配到本地音频文件，请手动点击该行「编辑」重传）`, pct);
          continue;
        }

        // Re-query current row in case table re-rendered after previous modal save
        const freshWrappers = Array.from(document.querySelectorAll("#songs .ant-table-wrapper"));
        const freshTable = freshWrappers[item.discIdx - 1];
        const freshRows = freshTable
          ? Array.from(freshTable.querySelectorAll("tbody tr:not(.ant-table-measure-row):not(.ant-table-placeholder)"))
          : [];
        const row = freshRows[item.rowIdx] || item.row;
        if (!row || !row.isConnected) {
          failed++;
          log(`  [跳过] ${scopeLabel}（未找到对应曲目行）`, pct);
          continue;
        }

        row.scrollIntoView({ block: "center" });
        await sleep(120);
        const editBtn = Array.from(row.querySelectorAll("a, span, button")).find(
          (el) => isElVisible(el) && /^\s*编辑\s*$/.test((el.innerText || "").trim())
        );
        if (!editBtn) {
          failed++;
          log(`  [跳过] ${scopeLabel}（未找到「编辑」按钮）`, pct);
          continue;
        }
        editBtn.click();

        const findAudioEditModal = () => {
          const ms = Array.from(document.querySelectorAll(".ant-modal, [role='dialog']")).filter(isElVisible);
          for (let mIdx = ms.length - 1; mIdx >= 0; mIdx--) {
            const m = ms[mIdx];
            const fInp = m.querySelector('#f-audio input[type="file"], input[type="file"][accept*="audio"], input[type="file"]');
            if (fInp) return { modal: m, fileInput: fInp };
          }
          return null;
        };
        const found = await waitForCondition(findAudioEditModal, 3500, 100);
        if (!found) {
          failed++;
          log(`  [失败] ${scopeLabel}（未能打开编辑弹窗或未找到音频上传控件）`, pct);
          continue;
        }

        const { modal, fileInput } = found;
        await sleep(140);
        injectFileToInput(fileInput, t._file);
        await sleep(420);

        const saveBtn =
          modal.querySelector(".ant-modal-footer .ant-btn-primary, .ant-btn-primary") ||
          Array.from(modal.querySelectorAll("button")).find(
            (b) => isElVisible(b) && /^\s*(确\s*定|保\s*存)\s*$/.test((b.innerText || "").trim())
          );
        let closed = false;
        if (saveBtn) {
          saveBtn.click();
          closed = !!(await waitForCondition(() => !modal.isConnected || !isElVisible(modal), 3500, 120));
        }
        if (!closed) {
          // NetEase Fa's onCancel also commits { ...initValue, uploadTask: newTask } to the row!
          await closeModalSafely(modal);
        }
        await sleep(220);
        retried++;
        log(`  ✅ 已原地重传 ${scopeLabel}（原状态：${item.st.label}）`, pct);
      }

      const missNote = missingCount > 0 ? `；另检测到页面缺少 ${missingCount} 首歌曲，可按需使用「重新填表」` : "";
      log(
        `✅ 卡住/失败音频原地重传已触发：成功触发 ${retried}/${targets.length} 首（其余 ${successCount} 首已成功音频保持不动${missNote}）。请等待上传进度走到 100% 后再提交审核。`,
        100
      );
      playDoneBeep();
      return { retried, successCount, missingCount, failed };
    } finally {
      activeAutofillLogFn = null;
    }
  }

  async function runNativeAutofill(payload, onLog, opts = {}) {
    const log = (msg, pct) => onLog(msg, pct);
    const shouldAbort = opts && opts.shouldAbort;
    const freshRestart = !!(opts && opts.freshRestart);
    const progress = (opts && opts.progress) || { coverSig: "", albumArtistsSig: "", discs: {} };
    ensureNcmAntiStallHooks();
    ncmUploadRetryCount = 0;
    activeAutofillLogFn = log;
    try {
      checkAutofillAbort(shouldAbort);
      if (freshRestart) {
        log("🔁 正在清空页面原有曲目并重置填表进度，准备从头重新填表...", 3);
        await clearAllUploadedTracksNative(log, shouldAbort);
        progress.coverSig = "";
        progress.albumArtistsSig = "";
        progress.discs = {};
      }
      const isResuming =
        !freshRestart &&
        (!!progress.coverSig ||
          !!progress.albumArtistsSig ||
          Object.values(progress.discs || {}).some((arr) => Array.isArray(arr) && arr.length > 0));
      log(
        freshRestart
          ? "开始从头重新填表，按顺序填写基础信息并重新上传封面与全部歌曲..."
          : isResuming
          ? "检测到当前页面已有填表进度，将自动接续未完成项并跳过已完成的封面与音频..."
          : "开始自动填表，按顺序填写基础信息并上传封面与歌曲...",
        5
      );

      // 1. Basic metadata BEFORE audio upload so tracks inherit Artist / Language / Genre automatically
      const okTitle = await fillNcmTextField("专辑名", payload.title, ["albumName"]);
      log(`专辑名: ${payload.title} (${okTitle ? "OK" : "需人工核对"})`, 12);
      checkAutofillAbort(shouldAbort);

      if (payload.subtitle) await fillNcmTextField("副标题", payload.subtitle, ["subTitle", "subtitle"]);
      if (payload.translated_title) await fillNcmTextField("翻译名", payload.translated_title, ["transName", "translatedName"]);
      checkAutofillAbort(shouldAbort);

      const normAlbumType = normalizeNcmAlbumType(payload.album_type);
      const okType = await selectNcmDropdown("类型", normAlbumType, ["type", "albumType", "subType"], log, document, shouldAbort);
      safeDismissDropdown();
      await sleep(180);
      log(`专辑类型: ${payload.album_type} (${okType ? "OK" : "需人工核对"})`, 20);
      checkAutofillAbort(shouldAbort);

      const failedArtists = [];
      const artTarget = findFormFieldByLabel("专辑艺人", ["artistIds", "artistRepVos"]);
      const artBox = artTarget ? artTarget.closest(".ant-select") || artTarget : null;
      if (artBox && isAlbumArtistsAlreadyFilledOnPage(artBox, payload.artists, progress)) {
        log(`专辑艺人: ${payload.artists.map((a) => `${a.name}(${a.ncm_id || "未关联"})`).join(", ")} (已填好，跳过)`, 30);
      } else {
        if (artBox && payload.artists && payload.artists.length) {
          const clearedArt = await clearAntSelectTagsAsync(artBox);
          if (!clearedArt) {
            log("  [提示] 专辑艺人原有标签未能完全清空，请提交前人工核对");
          }
          await sleep(180);
        }
        const okArt = await fillNcmArtistSelect(artTarget, payload.artists, log, document, {
          scopeLabel: "专辑艺人",
          failedCollector: failedArtists,
          shouldAbort,
        });
        if (okArt && !failedArtists.some((f) => f.scopeLabel === "专辑艺人")) {
          progress.albumArtistsSig = buildAutofillArtistsSig(payload.artists);
        }
        log(
          `专辑艺人: ${payload.artists.map((a) => `${a.name}(${a.ncm_id || "未关联"})`).join(", ")} (${okArt ? "OK" : "需人工核对"})`,
          30
        );
      }
      checkAutofillAbort(shouldAbort);

      if (payload.company) {
        const okCo = await fillNcmTextField("发行公司", payload.company, ["company", "publishCompany", "recordCompany"]);
        log(`发行公司: ${payload.company} (${okCo ? "OK" : "需人工核对"})`, 36);
      }
      checkAutofillAbort(shouldAbort);

      if (payload.release_date) {
        const normalizedDate = normalizeCompleteDateStr(payload.release_date);
        const okDt = await fillNcmDateField(normalizedDate);
        log(`发行时间: ${normalizedDate} (${okDt ? "OK" : "需人工核对"})`, 44);
      }
      checkAutofillAbort(shouldAbort);

      const albumLangs = normalizeLanguageList(payload.languages || payload.language, ["纯音乐"]);
      if (albumLangs.length) {
        const langTarget = findFormFieldByLabel("语种", ["language"]);
        const langBox = langTarget ? langTarget.closest(".ant-select") || langTarget : null;
        const curAlbumLangs = langBox ? getAntSelectDisplayTexts(langBox) : [];
        if (stringListsEqual(curAlbumLangs, albumLangs)) {
          log(`语种: ${albumLangs.join(", ")} (已填好，跳过)`, 52);
        } else {
          if (langBox && curAlbumLangs.length) {
            await clearAntSelectTagsAsync(langBox);
            await sleep(160);
          }
          let okLangAll = true;
          for (const lang of albumLangs) {
            checkAutofillAbort(shouldAbort);
            const ok = await selectNcmDropdown("语种", lang, ["language"], log, document, shouldAbort);
            if (!ok) okLangAll = false;
          }
          safeDismissDropdown();
          await sleep(200);
          log(`语种: ${albumLangs.join(", ")} (${okLangAll ? "OK" : "需人工核对"})`, 52);
        }
      }
      checkAutofillAbort(shouldAbort);

      const albumGenres = (payload.genres || []).filter(Boolean);
      if (albumGenres.length) {
        const genreTarget = findFormFieldByLabel("曲风", ["songTags"]);
        const genreBox = genreTarget ? genreTarget.closest(".ant-select") || genreTarget : null;
        const curAlbumGenres = genreBox ? getAntSelectDisplayTexts(genreBox) : [];
        if (stringListsEqual(curAlbumGenres, albumGenres)) {
          log(`曲风: ${albumGenres.join(", ")} (已填好，跳过)`, 58);
        } else {
          if (genreBox && curAlbumGenres.length) {
            await clearAntSelectTagsAsync(genreBox);
            await sleep(160);
          }
          let okGenreAll = true;
          for (const g of albumGenres) {
            checkAutofillAbort(shouldAbort);
            const ok = await selectNcmDropdown("曲风", g, ["songTags"], log, document, shouldAbort);
            if (!ok) okGenreAll = false;
          }
          safeDismissDropdown();
          await sleep(180);
          log(`曲风: ${albumGenres.join(", ")} (${okGenreAll ? "OK" : "需人工核对"})`, 58);
        }
      }
      checkAutofillAbort(shouldAbort);

      if (payload.description) {
        await fillNcmTextField("专辑介绍", payload.description, ["description", "albumDesc", "briefDesc"]);
      }
      checkAutofillAbort(shouldAbort);

      // 2. Cover upload + auto-confirm crop modal (skip if same cover already uploaded on page)
      if (payload.coverFile) {
        const coverSig = buildAutofillCoverSig(payload.coverFile);
        if (coverSig && progress.coverSig === coverSig && hasUploadedNcmCoverPreview(document)) {
          log("封面上传: 已存在相同封面，自动跳过", 68);
        } else {
          const okCov = await uploadNcmCoverFile(payload.coverFile, log, shouldAbort);
          if (okCov) progress.coverSig = coverSig;
          log(`封面上传: ${okCov ? "OK" : "请手动核对"}`, 68);
        }
      }
      checkAutofillAbort(shouldAbort);

      // 3. Tracks by disc (with smart resume & duplicate upload protection)
      if (payload.tracks && payload.tracks.length) {
        try {
          const discMap = new Map();
          const sorted = payload.tracks.slice().sort((a, b) => (a.disc - b.disc) || (a.track_number - b.track_number));
          for (const t of sorted) {
            const d = t.disc || 1;
            if (!discMap.has(d)) discMap.set(d, []);
            discMap.get(d).push(t);
          }
          const discNums = Array.from(discMap.keys()).sort((a, b) => a - b);
          for (let i = 0; i < discNums.length; i++) {
            checkAutofillAbort(shouldAbort);
            const dNum = discNums[i];
            const list = discMap.get(dNum);
            log(`正在处理 Disc ${String(dNum).padStart(2, "0")}（共 ${list.length} 首）...`, 70 + Math.round((20 * (i + 1)) / discNums.length));
            await uploadDiscTracksNative(dNum, list, log, failedArtists, shouldAbort, progress);
          }
        } catch (e) {
          if (e && e.name === "AutofillAbortedError") throw e;
          log(`歌曲上传环节遇到提示（将继续填资料来源）: ${e.message}`);
        }
      }
      checkAutofillAbort(shouldAbort);

      // 4. Sources, remark & agreement checkbox (NEVER click 提交审核!)
      if (payload.sources && payload.sources.length) {
        const okSrc = await fillNcmTextField("资料来源", payload.sources.join("\n"), ["source"]);
        log(`资料来源已填入 (${okSrc ? "OK" : "需人工核对"})`, 95);
      }
      if (payload.remark) {
        await fillNcmTextField("补充备注", payload.remark, ["remark", "comment", "note"]);
      }

      const okAgree = await checkAgreementCheckboxNative();
      log(`自动勾选《网易云音乐内容发布需知》(${okAgree ? "OK" : "请手动勾选"})`, 98);
      if (failedArtists.length) {
        log(`⚠️ 以下 ${failedArtists.length} 处艺人因接口超时未能自动选上（已跳过，避免误填数字 ID），请在提交审核前手动补选：`, 99);
        failedArtists.forEach((item) => {
          log(`  - ${item.scopeLabel}：${item.name} (ID: ${item.id})`);
        });
      }
      log("✅ 自动填表全部完成！已停在【提交审核】之前，请核对封面、曲目与艺人无误后手动点击提交审核。", 100);
      playDoneBeep();
    } finally {
      activeAutofillLogFn = null;
    }
  }

  // =========================================================================
  // 10. Shadow DOM Workbench UI (100% CSS-Isolated, Full-Featured)
  // =========================================================================
  const WORKBENCH_CSS = `
    :host { all: initial; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif; }
    * { box-sizing: border-box; }
    .fab-btn {
      position: fixed; right: 24px; bottom: 72px; z-index: 2147483000;
      display: inline-flex; align-items: center; gap: 8px;
      padding: 11px 18px; border-radius: 999px; border: none;
      background: linear-gradient(135deg, #e60026, #ff3b5c); color: #fff;
      font-size: 14px; font-weight: 700; cursor: pointer;
      box-shadow: 0 8px 24px rgba(230, 0, 38, 0.35);
      transition: transform 0.15s, box-shadow 0.15s;
    }
    .fab-btn:hover { transform: translateY(-2px); box-shadow: 0 12px 28px rgba(230, 0, 38, 0.45); }

    .autofill-shield {
      position: fixed; inset: 0; z-index: 2147482990;
      background: rgba(15, 23, 42, 0.08);
      box-shadow: inset 0 0 0 3px rgba(230, 0, 38, 0.45);
      cursor: not-allowed;
      pointer-events: auto;
      user-select: none;
    }
    .autofill-shield-pill {
      position: fixed; top: 14px; left: 50%; transform: translateX(-50%);
      display: inline-flex; align-items: center; gap: 8px; flex-wrap: wrap; justify-content: center;
      max-width: min(92vw, 760px);
      padding: 7px 16px; border-radius: 999px;
      background: rgba(15, 23, 42, 0.92); color: #f8fafc;
      border: 1px solid rgba(255, 255, 255, 0.16);
      box-shadow: 0 10px 28px rgba(15, 23, 42, 0.32);
      font-size: 12.5px; font-weight: 600; line-height: 1.4;
      pointer-events: none;
    }
    .autofill-shield-sub { color: #cbd5e1; font-weight: 400; font-size: 12px; }

    .mini-progress-bar {
      position: fixed; right: 24px; bottom: 126px; z-index: 2147483050;
      width: 360px; background: #0f172a; color: #f8fafc; border-radius: 10px;
      padding: 10px 14px; box-shadow: 0 10px 28px rgba(15, 23, 42, 0.35);
      font-size: 12px; border: 1px solid #334155;
    }
    .mini-progress-bar .mp-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px; font-weight: 700; gap: 6px; }
    .mini-progress-bar .mp-track { height: 6px; background: #334155; border-radius: 999px; overflow: hidden; margin-bottom: 6px; }
    .mini-progress-bar .mp-fill { height: 100%; background: #22c55e; transition: width 0.25s; }
    .mini-progress-bar .mp-msg { color: #cbd5e1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .btn-danger-xs { background: #dc2626; color: #fff; border-color: #dc2626; }
    .btn-danger-xs:hover:not(:disabled) { background: #b91c1c; border-color: #b91c1c; }

    .wb-overlay {
      position: fixed; inset: 0; z-index: 2147483060;
      background: rgba(15, 23, 42, 0.58);
      display: flex; align-items: center; justify-content: center;
      padding: 18px 68px;
    }
    @media (max-width: 960px) {
      .wb-overlay { padding: 18px 16px; }
    }
    .wb-shell {
      position: relative; width: 100%; max-width: 1280px; height: 92vh;
      display: flex; flex-direction: column;
    }
    .wb-window {
      width: 100%; height: 100%; background: #f5f7fb; color: #1f2430;
      border-radius: 14px; overflow: hidden; display: flex; flex-direction: column;
      box-shadow: 0 24px 60px rgba(15, 23, 42, 0.35);
      font-size: 14px; line-height: 1.5;
    }
    .topbar {
      background: #fff; border-bottom: 1px solid #e5e8f0; padding: 12px 20px;
      display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-shrink: 0;
    }
    .brand { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
    .brand .dot { width: 11px; height: 11px; border-radius: 50%; background: #e60026; }
    .brand h1 { margin: 0; font-size: 16px; font-weight: 700; }
    .version-badge {
      display: inline-flex; align-items: center; gap: 4px;
      padding: 2px 8px; border-radius: 999px;
      background: #fef2f2; color: #e60026; border: 1px solid #fecaca;
      font-size: 11.5px; font-weight: 700; line-height: 1.4;
      cursor: pointer; font-family: inherit; transition: background 0.15s, border-color 0.15s, color 0.15s;
    }
    .version-badge:hover { background: #fee2e2; border-color: #fca5a5; }
    .version-badge.has-update { background: #e60026; color: #fff; border-color: #e60026; }
    .version-badge.has-update:hover { background: #c50021; border-color: #c50021; }
    .wb-update-banner {
      display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap;
      padding: 8px 20px; background: #fff7ed; border-bottom: 1px solid #fed7aa;
      color: #9a3412; font-size: 12.5px; font-weight: 600; flex-shrink: 0;
    }
    .author-contact {
      font-size: 12px; color: #64748b; font-weight: 500;
      padding: 2px 8px; border-radius: 999px; background: #f8fafc; border: 1px solid #e2e8f0;
    }
    .badge { background: #fef2f2; color: #e60026; border: 1px solid #fecaca; padding: 2px 8px; border-radius: 999px; font-size: 12px; font-weight: 600; }
    .topbar-actions { display: flex; gap: 8px; align-items: center; }

    .wb-body { flex: 1; overflow-y: auto; padding: 16px 20px 40px; display: flex; flex-direction: column; gap: 16px; }
    .card { background: #fff; border: 1px solid #e5e8f0; border-radius: 10px; padding: 16px 18px; box-shadow: 0 1px 3px rgba(15, 23, 42, 0.04); }
    .card-header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; gap: 10px; flex-wrap: wrap; }
    .card-header h2 { margin: 0; font-size: 15px; font-weight: 700; }
    .sub-title { margin: 0 0 10px; font-size: 14px; color: #334155; font-weight: 700; }
    .sub-hint { font-size: 12px; color: #667085; margin-bottom: 8px; }
    .divider { height: 1px; background: #e5e8f0; margin: 14px 0; }

    .search-bar { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
    .search-bar input { flex: 1; min-width: 200px; }
    .search-bar-labeled { align-items: flex-end; }
    .search-field { flex: 1; min-width: 200px; display: flex; flex-direction: column; gap: 4px; }
    .search-field label { font-size: 12px; font-weight: 600; color: #344054; line-height: 1.25; }
    .search-field input { width: 100%; box-sizing: border-box; flex: none; min-width: 0; }
    .desc-empty-hint {
      display: inline-flex; align-items: center;
      padding: 2px 9px; border-radius: 6px;
      background: #fff7ed; border: 1px solid #fdba74; color: #c2410c;
      font-size: 12px; font-weight: 600; line-height: 1.4;
    }
    .search-inputs-layout { display: flex; align-items: stretch; gap: 10px; }
    .search-inputs-main { flex: 1; min-width: 0; }
    .search-help-rail {
      display: flex; align-items: center; justify-content: center; flex-shrink: 0;
      padding-top: 20px;
    }
    .search-help-icon {
      display: inline-flex; align-items: center; justify-content: center;
      width: 24px; height: 24px; border-radius: 50%;
      background: #dbeafe; color: #1d4ed8; border: 1px solid #93c5fd;
      font-size: 13px; font-weight: 800; line-height: 1; cursor: help;
      user-select: none; transition: background 0.15s, color 0.15s, border-color 0.15s;
    }
    .search-help-icon:hover, .search-help-icon:focus { background: #2563eb; color: #fff; border-color: #2563eb; outline: none; }
    .direct-url-bar { display: flex; gap: 8px; margin-top: 8px; align-items: center; flex-wrap: wrap; }
    .direct-url-bar input { flex: 1; min-width: 240px; font-size: 13px; padding: 6px 10px; }

    input[type="text"], input[type="password"], input[type="number"], select, textarea {
      width: 100%; padding: 8px 10px; border: 1px solid #d0d5dd; border-radius: 7px;
      font-size: 13px; font-family: inherit; background: #fff; color: #1f2430;
    }
    input:focus, select:focus, textarea:focus { outline: none; border-color: #e60026; box-shadow: 0 0 0 3px rgba(230, 0, 38, 0.08); }
    input:disabled, button:disabled { opacity: 0.55; cursor: not-allowed; }
    .auto-wrap-input { resize: none; overflow: hidden; min-height: 36px; line-height: 1.4; word-break: break-word; overflow-wrap: anywhere; }

    .btn {
      display: inline-flex; align-items: center; justify-content: center; gap: 5px;
      padding: 8px 14px; border-radius: 7px; border: 1px solid transparent;
      font-size: 13px; font-weight: 600; cursor: pointer; text-decoration: none; white-space: nowrap; font-family: inherit;
    }
    .btn-primary { background: #e60026; color: #fff; }
    .btn-primary:hover:not(:disabled) { background: #c50021; }
    .btn-success { background: #16a34a; color: #fff; }
    .btn-success:hover:not(:disabled) { background: #15803d; }
    .btn-secondary { background: #f8fafc; color: #1f2430; border-color: #d0d5dd; }
    .btn-secondary:hover:not(:disabled) { background: #eef2f6; }
    .btn-ghost { background: transparent; color: #2563eb; border-color: #bfdbfe; }
    .btn-ghost:hover:not(:disabled) { background: #eff6ff; }
    .btn-sm { padding: 5px 10px; font-size: 12px; }
    .btn-xs { padding: 2px 7px; font-size: 11px; line-height: 1.35; }
    .btn-active { background: #1f2430 !important; color: #fff !important; border-color: #1f2430 !important; }

    .form-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; align-items: start; }
    .form-grid-row1 { display: grid; grid-template-columns: minmax(200px, 1.22fr) minmax(102px, 0.5fr) minmax(270px, 1.44fr) minmax(148px, 0.84fr); gap: 12px; align-items: start; }
    .form-grid-row2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; align-items: start; margin-top: 12px; }
    @media (max-width: 860px) {
      .form-grid-row1 { grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); }
      .form-grid-row2 { grid-template-columns: 1fr; }
    }
    .field > label { display: flex; align-items: center; height: 26px; font-size: 12px; font-weight: 600; color: #475467; margin-bottom: 5px; }
    .label-row { position: relative; display: flex; align-items: center; justify-content: space-between; height: 26px; margin-bottom: 5px; gap: 6px; }
    .label-row label { margin-bottom: 0; font-size: 12px; font-weight: 600; color: #475467; white-space: nowrap; }

    .title-fmt-wrap { display: inline-flex; align-items: center; gap: 4px; }
    .title-fmt-menu {
      position: absolute; top: calc(100% + 4px); left: 0; right: auto; z-index: 45;
      width: max-content; min-width: 300px; max-width: min(440px, calc(100vw - 88px));
      background: #fff; border: 1px solid #e5e8f0; border-radius: 8px;
      box-shadow: 0 10px 26px rgba(15, 23, 42, 0.16); padding: 6px;
      display: flex; flex-direction: column; gap: 4px;
    }
    .title-fmt-opt {
      text-align: left; padding: 6px 10px; border: none; border-radius: 6px;
      background: transparent; color: #1f2430; font-size: 12px; line-height: 1.4;
      white-space: normal; cursor: pointer; font-family: inherit;
    }
    .title-fmt-opt:hover { background: #fff1f2; color: #b91c1c; }
    .title-fmt-opt.restore { border-top: 1px solid #e5e8f0; margin-top: 2px; padding-top: 7px; color: #2563eb; font-weight: 600; }

    .ext-check-wrap { position: relative; display: inline-flex; align-items: center; }
    .ext-check-menu {
      position: absolute; top: calc(100% + 4px); right: 0; left: auto; z-index: 45;
      min-width: 235px; background: #fff; border: 1px solid #e5e8f0; border-radius: 8px;
      box-shadow: 0 10px 26px rgba(15, 23, 42, 0.16); padding: 6px;
      display: flex; flex-direction: column; gap: 3px;
    }
    .ext-check-item {
      display: flex; align-items: center; justify-content: space-between; gap: 10px;
      padding: 7px 10px; border-radius: 6px; text-decoration: none;
      color: #1f2430; font-size: 12px; font-weight: 600; white-space: nowrap;
    }
    .ext-check-item:hover { background: #eff6ff; color: #1d4ed8; }
    .ext-check-tag { font-size: 11px; color: #64748b; font-weight: 400; }

    .desc-quote-menu {
      position: absolute; top: calc(100% + 4px); right: 0; left: auto; z-index: 46;
      width: 460px; max-width: min(480px, 82vw); max-height: 390px; overflow-y: auto;
      background: #fff; border: 1px solid #e5e8f0; border-radius: 8px;
      box-shadow: 0 10px 26px rgba(15, 23, 42, 0.16); padding: 6px;
      display: flex; flex-direction: column; gap: 4px;
    }
    .desc-quote-item {
      display: flex; flex-direction: column; align-items: stretch; gap: 3px;
      width: 100%; text-align: left; padding: 8px 10px; border: 1px solid transparent;
      border-radius: 6px; background: #fff; cursor: pointer; font-family: inherit;
    }
    .desc-quote-item:hover { background: #eff6ff; border-color: #bfdbfe; }
    .desc-quote-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 12px; color: #0f172a; }
    .desc-quote-title { display: flex; align-items: center; gap: 6px; min-width: 0; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .desc-quote-plat {
      flex-shrink: 0; font-size: 10px; font-weight: 700; padding: 1px 6px; border-radius: 999px;
      background: #e0f2fe; color: #0369a1;
    }
    .desc-quote-plat.ytm { background: #fee2e2; color: #b91c1c; }
    .desc-quote-meta { flex-shrink: 0; font-size: 11px; color: #64748b; }
    .desc-quote-sub { font-size: 11px; color: #475569; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .desc-quote-preview {
      font-size: 11px; color: #64748b; line-height: 1.45;
      display: -webkit-box; -webkit-line-clamp: 5; -webkit-box-orient: vertical; overflow: hidden;
      word-break: break-word;
    }

    .cand-cell { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
    .cand-cell.nowrap { align-items: center; }
    .cand-cell-val { flex: 1; min-width: 0; }
    .cand-nowrap { white-space: nowrap !important; word-break: keep-all !important; overflow-wrap: normal !important; }
    .cand-nowrap a { white-space: nowrap !important; display: inline-block; }
    .cand-type-cell { width: 120px; max-width: 135px; }
    .cand-type-raw { font-size: 11px; color: #94a3b8; line-height: 1.35; margin-top: 2px; word-break: break-word; }
    .cand-link-stack {
      display: grid; grid-template-rows: 15px auto 15px; justify-items: center; align-items: center;
      row-gap: 2px; width: 100%;
    }
    .cand-link-stack a { white-space: nowrap; font-size: 12px; line-height: 15px; height: 15px; display: inline-block; }
    .cand-link-spacer { display: block; height: 15px; width: 1px; pointer-events: none; }
    .cand-center-cell { text-align: center !important; }
    #candidatesWrap > .data-table > thead > tr > th { text-align: center; }
    #candidatesWrap > .data-table > thead > tr > th,
    #candidatesWrap > .data-table > tbody > tr:not(.cand-tracks-row) > td {
      border-right: 1px solid #e8ecf2;
    }
    #candidatesWrap > .data-table > thead > tr > th:last-child,
    #candidatesWrap > .data-table > tbody > tr > td:last-child {
      border-right: none;
    }
    .field-err-hint { margin-top: 4px; font-size: 12px; color: #dc2626; font-weight: 600; line-height: 1.4; }
    .input-invalid { border-color: #ef4444 !important; background: #fef2f2 !important; }
    .modal-sec-title { font-weight: 700; margin: 6px 0 2px; color: #9a3412; }
    .modal-sec-title:first-child { margin-top: 0; }
    .modal-sec-title.danger { color: #991b1b; }
    .field-use-btn {
      flex-shrink: 0; padding: 1px 6px; font-size: 11px; line-height: 1.4;
      border-radius: 4px; border: 1px solid #d0d5dd; background: #f8fafc; color: #475467;
      cursor: pointer; font-weight: 600; font-family: inherit;
    }
    .field-use-btn:hover { background: #eff6ff; border-color: #93c5fd; color: #1d4ed8; }
    .field-use-btn.applied { background: #dcfce7; border-color: #86efac; color: #15803d; }
    .field-use-btn.active { background: #eff6ff; border-color: #60a5fa; color: #1d4ed8; }

    .cand-tracks-row td { background: #f8fafc !important; padding: 10px 12px !important; border-bottom: 1px solid #dbe2ea; }
    .cand-tracks-box { border: 1px solid #dbe2ea; border-radius: 8px; background: #fff; overflow: hidden; }
    .cand-tracks-head {
      display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;
      padding: 7px 10px; background: #f1f5f9; border-bottom: 1px solid #e2e8f0; font-size: 12px; color: #334155; font-weight: 600;
    }
    .cand-tracks-scroll { max-height: 280px; overflow-y: auto; }
    .cand-tracks-table { width: 100%; border-collapse: collapse; font-size: 12px; }
    .cand-tracks-table th, .cand-tracks-table td {
      padding: 5px 9px; border-bottom: 1px solid #f1f5f9; text-align: left; vertical-align: middle; line-height: 1.4;
    }
    .cand-tracks-table th { background: #f8fafc; color: #475467; font-weight: 600; position: sticky; top: 0; z-index: 1; white-space: nowrap; }
    .cand-tracks-table tr:last-child td { border-bottom: none; }

    .status-msg { margin-top: 8px; font-size: 13px; color: #667085; }
    .platform-status-bar { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; align-items: center; }
    .plat-pill {
      display: inline-flex; align-items: center; gap: 5px; padding: 3px 9px; border-radius: 999px;
      font-size: 12px; font-weight: 600; border: 1px solid #e2e8f0; background: #f8fafc; color: #475569;
      font-family: inherit;
    }
    .plat-pill.ok { background: #ecfdf3; border-color: #86efac; color: #166534; }
    .plat-pill.empty { background: #f8fafc; border-color: #e2e8f0; color: #64748b; }
    .plat-pill.error { background: #fff7ed; border-color: #fdba74; color: #c2410c; cursor: pointer; }
    .plat-pill.error:hover { background: #ffedd5; border-color: #fb923c; }
    .plat-pill.unconfigured { background: #f1f5f9; border-color: #cbd5e1; color: #64748b; cursor: pointer; }
    .plat-pill.unconfigured:hover { background: #e2e8f0; color: #334155; }
    .plat-pill.loading { background: #eff6ff; border-color: #93c5fd; color: #1d4ed8; }
    .warn-box { margin-top: 10px; padding: 10px 12px; background: #fff8e6; border: 1px solid #f5c242; border-radius: 8px; font-size: 13px; color: #854d0e; }
    .danger-box { margin-top: 10px; padding: 10px 12px; background: #fef2f2; border: 1.5px solid #ef4444; border-radius: 8px; font-size: 13px; color: #b91c1c; font-weight: 600; }
    .info-banner { margin-top: 12px; padding: 10px 12px; background: #eef6ff; border: 1px solid #93c5fd; border-radius: 8px; font-size: 13px; color: #1e40af; }
    .best-match-banner {
      margin-top: 10px; padding: 10px 12px; background: #ecfdf3; border: 1px solid #86efac;
      border-radius: 8px; font-size: 13px; color: #166534; line-height: 1.5;
    }
    .best-match-banner .bm-sub { font-size: 12px; color: #15803d; margin-top: 4px; }
    .best-match-banner.low-warn {
      background: #fff7ed; border-color: #fb923c; color: #9a3412;
    }
    .best-match-banner.low-warn .bm-sub { color: #b45309; font-weight: 600; }
    .filtered-cands-wrap {
      margin-top: 8px; border: 1px dashed #cbd5e1; border-radius: 8px; background: #f8fafc; overflow: hidden;
    }
    .filtered-cands-toggle {
      width: 100%; display: flex; align-items: center; justify-content: space-between; gap: 8px;
      padding: 7px 12px; border: none; background: transparent; color: #475569;
      font-size: 12px; font-weight: 600; cursor: pointer; text-align: left;
    }
    .filtered-cands-toggle:hover { background: #f1f5f9; color: #1e293b; }
    .filtered-cands-body {
      border-top: 1px solid #e2e8f0; background: #fff; overflow-x: auto;
    }
    .filtered-cands-table {
      width: 100%; border-collapse: collapse; font-size: 12px; color: #475569;
    }
    .filtered-cands-table th {
      background: #f8fafc; color: #64748b; font-weight: 600; padding: 6px 8px;
      border-bottom: 1px solid #e2e8f0; text-align: left; white-space: nowrap;
    }
    .filtered-cands-table td {
      padding: 6px 8px; border-bottom: 1px solid #f1f5f9; vertical-align: middle;
    }
    .filtered-cands-table tr:last-child td { border-bottom: none; }
    .filtered-reason-pill {
      display: inline-block; margin-top: 3px; padding: 1px 6px; border-radius: 999px;
      background: #fef2f2; border: 1px solid #fecaca; color: #b91c1c; font-size: 11px; font-weight: 600;
    }
    .pre-import-bar {
      margin-top: 0; margin-bottom: 10px; padding: 8px 10px; border-radius: 8px; border: 1px dashed #cbd5e1;
      background: #f8fafc; display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
      transition: border-color 0.15s, background 0.15s, box-shadow 0.15s;
    }
    .pre-import-bar.active { border-style: solid; border-color: #86efac; background: #f0fdf4; }
    .pre-import-bar.drag-over { border-style: solid; border-color: #2563eb; background: #eff6ff; box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.14); }
    .wb-drop-overlay {
      position: absolute; inset: 10px; z-index: 60; pointer-events: none;
      border: 2.5px dashed #2563eb; border-radius: 12px;
      background: rgba(239, 246, 255, 0.86);
      display: flex; align-items: center; justify-content: center;
    }
    .wb-drop-badge {
      padding: 14px 24px; border-radius: 12px; background: #fff; color: #1d4ed8;
      border: 1px solid #93c5fd; font-size: 15px; font-weight: 700;
      box-shadow: 0 10px 28px rgba(37, 99, 235, 0.18);
    }
    .pre-import-hint { font-size: 12px; color: #64748b; flex: 1; min-width: 220px; line-height: 1.45; }
    .pre-import-bar.active .pre-import-hint { color: #166534; font-weight: 500; }
    .cand-match-row { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; margin-top: 4px; }
    .best-match-tag {
      display: inline-flex; align-items: center; gap: 3px; padding: 1px 6px; border-radius: 999px;
      background: #16a34a; color: #fff; font-size: 10px; font-weight: 700; white-space: nowrap;
    }
    .best-match-tag.low { background: #d97706; color: #fff; }
    .cand-match-pill {
      display: inline-flex; align-items: center; padding: 1px 6px; border-radius: 999px;
      font-size: 10px; font-weight: 700; white-space: nowrap; border: 1px solid transparent;
    }
    .cand-match-pill.high { background: #ecfdf3; color: #15803d; border-color: #86efac; }
    .cand-match-pill.mid { background: #fff7ed; color: #c2410c; border-color: #fdba74; }
    .cand-match-pill.low { background: #fef2f2; color: #b91c1c; border-color: #fecaca; }
    .cand-match-detail { font-size: 10px; color: #64748b; white-space: nowrap; }

    .table-wrap { margin-top: 12px; overflow-x: auto; border: 1px solid #e5e8f0; border-radius: 8px; }
    .data-table { width: 100%; border-collapse: collapse; font-size: 13px; }
    .data-table th, .data-table td {
      padding: 8px 9px; border-bottom: 1px solid #e5e8f0; text-align: left; vertical-align: middle;
      word-break: break-word; overflow-wrap: anywhere; white-space: normal; line-height: 1.45;
    }
    .data-table th { background: #f8fafc; color: #475467; font-weight: 600; white-space: nowrap; }
    .data-table tr.selected-row { background: #fff5f5; }
    #tracksBody td { padding: 8px 5px; }
    .tracks-table-wrap { position: relative; overflow-x: auto; }
    .tracks-table { table-layout: fixed; width: 100%; }
    .tracks-table th { padding: 8px 5px; font-size: 12px; text-align: center; }
    .tracks-table td { padding: 8px 5px; font-size: 12px; }
    .tracks-table select[data-k="file_id"] { width: 100%; max-width: 100%; min-width: 0; font-size: 11.5px; padding: 4px 5px; }
    .tracks-table textarea[data-k="title"] { font-size: 12.5px; padding: 5px 7px; }
    .tracks-table .track-artist-controls { gap: 4px; }
    .tracks-table .track-inherit-toggle { font-size: 11px; gap: 3px; }
    .tracks-table .track-genre-btn { font-size: 11px; padding: 4px 6px !important; min-height: 27px; }
    .tracks-table tr.disc-boundary-row td { border-top: 2.5px solid #6366f1 !important; }
    .disc-num-cell { text-align: center; }
    .disc-num-badge {
      display: inline-flex; align-items: center; justify-content: center;
      min-width: 28px; height: 26px; padding: 0 5px; border-radius: 6px;
      font-size: 12px; font-weight: 700; user-select: none; cursor: default;
      border: 1px solid #bfdbfe; background: #eff6ff; color: #1d4ed8;
    }
    .disc-num-badge.disc-c-1 { border-color: #c4b5fd; background: #f5f3ff; color: #6d28d9; }
    .disc-num-badge.disc-c-2 { border-color: #a7f3d0; background: #ecfdf5; color: #047857; }
    .disc-num-badge.disc-c-3 { border-color: #fcd34d; background: #fffbeb; color: #b45309; }
    .tracks-table .track-num-badge { min-width: 28px; height: 26px; font-size: 12px; }
    .track-split-overlay {
      position: absolute; left: 0; right: 0; height: 0; z-index: 22;
      pointer-events: none;
    }
    .track-split-line {
      position: absolute; left: 0; right: 0; top: -4px; height: 8px;
      pointer-events: auto; cursor: pointer;
    }
    .track-split-line::after {
      content: ""; position: absolute; left: 0; right: 0; top: 3px; height: 2px;
      background: #3b82f6; box-shadow: 0 0 6px rgba(59, 130, 246, 0.45);
    }
    .track-split-pill {
      position: absolute; left: 36px; top: -11px; z-index: 2;
      display: inline-flex; align-items: center; gap: 3px;
      padding: 2px 9px; border-radius: 999px; border: 1px solid #2563eb;
      background: #2563eb; color: #fff; font-family: inherit;
      font-size: 11px; font-weight: 700; line-height: 1.4;
      cursor: pointer; pointer-events: auto; white-space: nowrap;
      box-shadow: 0 3px 10px rgba(37, 99, 235, 0.35);
      transition: transform 0.1s, background 0.12s;
    }
    .track-split-pill:hover { background: #1d4ed8; transform: scale(1.03); }
    .track-split-overlay.is-unsplit .track-split-line::after {
      background: #ea580c; box-shadow: 0 0 6px rgba(234, 88, 12, 0.45);
    }
    .track-split-overlay.is-unsplit .track-split-pill {
      background: #ea580c; border-color: #c2410c;
      box-shadow: 0 3px 10px rgba(234, 88, 12, 0.35);
    }
    .track-split-overlay.is-unsplit .track-split-pill:hover { background: #c2410c; }
    .disc-smart-banner {
      display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;
      margin-top: 8px; padding: 7px 11px; border-radius: 8px;
      background: #f0f9ff; border: 1px solid #bae6fd; color: #0369a1;
      font-size: 12px; line-height: 1.45;
    }
    .disc-smart-actions { display: inline-flex; align-items: center; gap: 6px; flex-shrink: 0; }
    .tracks-split-tip { font-size: 12px; color: #64748b; }
    .empty-cell, .data-table td.empty-cell { text-align: center !important; color: #667085; padding: 18px !important; }

    .genre-picker { position: relative; }
    .genre-display {
      min-height: 36px; padding: 4px 10px; border: 1px solid #d0d5dd; border-radius: 7px;
      background: #fff; display: flex; align-items: center; justify-content: space-between; gap: 6px;
      cursor: pointer; user-select: none;
    }
    .genre-display:hover { border-color: #94a3b8; }
    .genre-display-tags { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; flex: 1; min-width: 0; }
    .picker-caret {
      display: inline-flex; align-items: center; justify-content: center;
      width: 18px; height: 18px; color: #475569; flex-shrink: 0;
    }
    .picker-caret svg { width: 16px; height: 16px; display: block; }
    .genre-tag {
      display: inline-flex; align-items: center; gap: 4px; padding: 2px 8px; border-radius: 999px;
      background: #fef2f2; color: #b91c1c; border: 1px solid #fecaca; font-size: 12px; font-weight: 600;
    }
    .genre-tag button { border: none; background: transparent; color: #b91c1c; cursor: pointer; padding: 0 2px; font-size: 12px; }
    .genre-placeholder { color: #94a3b8; font-size: 13px; }
    .genre-dropdown {
      position: absolute; top: calc(100% + 4px); left: 0; right: 0; min-width: 320px; z-index: 40;
      background: #fff; border: 1px solid #e5e8f0; border-radius: 8px; box-shadow: 0 8px 24px rgba(15, 23, 42, 0.14);
      padding: 10px; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px; max-height: 250px; overflow-y: auto;
    }
    .genre-grid-modal { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
    .genre-opt {
      padding: 6px 6px; border: 1px solid #e5e8f0; border-radius: 6px; background: #f8fafc;
      color: #1f2430; font-size: 12px; cursor: pointer; text-align: center; font-family: inherit;
    }
    .genre-opt:hover:not(:disabled) { border-color: #fca5a5; background: #fff5f5; }
    .genre-opt.selected { background: #e60026; color: #fff; border-color: #e60026; font-weight: 600; }
    .genre-opt:disabled { opacity: 0.42; cursor: not-allowed; background: #f1f5f9; color: #94a3b8; border-color: #e2e8f0; }
    .genre-limit-bar {
      grid-column: 1 / -1; display: flex; align-items: center; justify-content: space-between;
      font-size: 11px; color: #64748b; padding-bottom: 5px; margin-bottom: 2px; border-bottom: 1px solid #f1f5f9;
    }
    .genre-limit-bar.full { color: #b91c1c; font-weight: 600; }

    .lang-picker { position: relative; }
    .lang-display {
      min-height: 36px; padding: 4px 10px; border: 1px solid #d0d5dd; border-radius: 7px;
      background: #fff; display: flex; align-items: center; justify-content: space-between; gap: 6px;
      cursor: pointer; font-size: 13px; color: #1f2430; user-select: none;
    }
    .lang-display:hover { border-color: #94a3b8; }
    .lang-display-tags { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; flex: 1; min-width: 0; }
    .lang-chip {
      display: inline-flex; align-items: center; gap: 4px; padding: 2px 8px; border-radius: 999px;
      background: #eff6ff; color: #1d4ed8; border: 1px solid #bfdbfe; font-size: 12px; font-weight: 600;
    }
    .lang-chip.exclusive { background: #fef2f2; color: #b91c1c; border-color: #fecaca; }
    .lang-chip button { border: none; background: transparent; color: inherit; cursor: pointer; padding: 0 2px; font-size: 11px; }
    .lang-caret { font-size: 11px; color: #64748b; flex-shrink: 0; }
    .lang-popover {
      position: absolute; top: calc(100% + 4px); left: 0; z-index: 48;
      display: flex; align-items: flex-start; gap: 6px;
    }
    .lang-main-pane {
      width: 235px; background: #fff; border: 1px solid #e5e8f0; border-radius: 8px;
      box-shadow: 0 10px 26px rgba(15, 23, 42, 0.16); padding: 6px;
      display: flex; flex-direction: column; gap: 2px; max-height: 340px; overflow-y: auto;
    }
    .lang-rule-hint {
      font-size: 11px; line-height: 1.4; padding: 4px 6px 6px; margin-bottom: 2px;
      border-bottom: 1px solid #f1f5f9; color: #64748b;
    }
    .lang-rule-hint.warn {
      background: #fef2f2; color: #b91c1c; font-weight: 600; border-radius: 5px;
      border: 1px solid #fecaca; margin-bottom: 4px; padding: 5px 7px;
    }
    .lang-row { display: flex; align-items: center; justify-content: space-between; gap: 4px; }
    .lang-opt-btn {
      flex: 1; text-align: left; padding: 6px 8px; border: none; border-radius: 6px;
      background: transparent; color: #1f2430; font-size: 13px; cursor: pointer; font-family: inherit;
    }
    .lang-opt-btn:hover { background: #f1f5f9; }
    .lang-opt-btn.selected { background: #fef2f2; color: #b91c1c; font-weight: 700; }
    .lang-opt-btn.exclusive-locked, .genre-opt.exclusive-locked {
      opacity: 0.42; background: #f1f5f9 !important; color: #94a3b8 !important;
      border-color: #e2e8f0 !important; cursor: not-allowed;
    }
    .lang-sub-toggle {
      flex-shrink: 0; padding: 3px 7px; border: 1px solid #cbd5e1; border-radius: 5px;
      background: #f8fafc; color: #334155; font-size: 11px; font-weight: 600; cursor: pointer; font-family: inherit;
    }
    .lang-sub-toggle:hover { border-color: #93c5fd; color: #1d4ed8; background: #eff6ff; }
    .lang-sub-toggle.open { background: #eff6ff; border-color: #3b82f6; color: #1d4ed8; }
    .lang-more-btn {
      margin-top: 4px; padding: 7px 8px; border: none; border-top: 1px solid #e5e8f0;
      border-radius: 0 0 6px 6px; background: #f8fafc; color: #2563eb;
      font-size: 12px; font-weight: 600; text-align: left; cursor: pointer; font-family: inherit;
    }
    .lang-more-btn:hover { background: #eff6ff; }
    .lang-chinese-pane {
      width: 280px; background: #fff; border: 1.5px solid #93c5fd; border-radius: 8px;
      box-shadow: 0 10px 26px rgba(15, 23, 42, 0.16); padding: 8px;
    }
    .lang-chinese-head {
      display: flex; align-items: center; justify-content: space-between; gap: 6px;
      font-size: 11px; font-weight: 700; color: #1d4ed8; margin-bottom: 6px;
    }
    .lang-chinese-grid {
      display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 5px;
      max-height: 260px; overflow-y: auto;
    }
    .lang-modal-selected {
      display: flex; flex-wrap: wrap; align-items: center; gap: 6px;
      margin-bottom: 8px; min-height: 28px; padding: 5px 8px;
      background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 7px; font-size: 12px;
    }
    .album-inherit-bar {
      margin-bottom: 8px; padding: 8px 10px; border-radius: 8px;
      background: #eff6ff; border: 1px solid #bfdbfe; font-size: 12px;
    }
    .album-inherit-head {
      display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;
      margin-bottom: 6px; color: #1e40af; font-weight: 600;
    }
    .album-inherit-pills { display: flex; flex-wrap: wrap; gap: 6px; }
    .inherit-pill {
      display: inline-flex; align-items: center; gap: 4px; padding: 3px 9px; border-radius: 999px;
      border: 1px dashed #93c5fd; background: #fff; color: #334155; font-size: 12px;
      cursor: pointer; font-family: inherit;
    }
    .inherit-pill:hover { border-color: #3b82f6; color: #1d4ed8; }
    .inherit-pill.active {
      border-style: solid; border-color: #2563eb; background: #2563eb; color: #fff; font-weight: 600;
    }
    .inherit-pill.exclusive-locked {
      opacity: 0.42; background: #f1f5f9 !important; color: #94a3b8 !important;
      border-color: #cbd5e1 !important; cursor: not-allowed;
    }
    .lang-modal-tabs { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
    .lang-modal-grid {
      display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px;
      max-height: 300px; overflow-y: auto; padding-right: 2px;
    }
    .subtitle-preset-menu {
      position: absolute; top: calc(100% + 4px); right: 0; left: auto; z-index: 45;
      width: max-content; min-width: 250px; background: #fff; border: 1px solid #e5e8f0; border-radius: 8px;
      box-shadow: 0 10px 26px rgba(15, 23, 42, 0.16); padding: 6px;
      display: flex; flex-direction: column; gap: 4px;
    }
    .preset-preview-box {
      margin-top: 8px; padding: 8px 10px; border-radius: 7px;
      background: #f8fafc; border: 1px solid #e2e8f0; font-size: 13px; color: #0f172a;
    }

    .artist-chips { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
    .artist-chip {
      display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px;
      border-radius: 999px; border: 1px solid #d0d5dd; background: #f8fafc; font-size: 12px;
    }
    .artist-chip.bound { background: #ecfdf3; border-color: #86efac; color: #166534; }
    .artist-chip.unlinked { background: #f1f5f9; color: #64748b; }
    .artist-chip.locked { background: #fef9c3; border-color: #fde047; color: #854d0e; }
    .artist-status-tag { font-size: 11px; padding: 1px 6px; border-radius: 999px; font-weight: 600; }
    .artist-chip.bound .artist-status-tag { background: #dcfce7; color: #15803d; }
    .artist-chip.unlinked .artist-status-tag { background: #fef2f2; color: #dc2626; border: 1px solid #fecaca; }
    .chip-btn { border: none; background: transparent; cursor: pointer; padding: 0 3px; font-size: 12px; }
    .chip-action-pill {
      display: inline-flex; align-items: center; gap: 3px;
      padding: 2px 8px; border-radius: 999px;
      border: 1px solid #86efac; background: #fff; color: #15803d;
      font-size: 11px; font-weight: 600; line-height: 1.35; cursor: pointer;
      white-space: nowrap; transition: background 0.15s, border-color 0.15s, color 0.15s;
    }
    .chip-action-pill:hover { background: #dcfce7; border-color: #4ade80; color: #166534; }
    .artist-chip.unlinked .chip-action-pill {
      border-color: #93c5fd; background: #eff6ff; color: #1d4ed8;
    }
    .artist-chip.unlinked .chip-action-pill:hover {
      background: #dbeafe; border-color: #3b82f6; color: #1e40af;
    }
    .inline-add { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin-top: 6px; }
    .inline-add input[type="text"] { max-width: 300px; }
    .checkbox-inline { display: inline-flex !important; align-items: center; gap: 5px; margin: 0 !important; cursor: pointer; font-size: 13px !important; font-weight: 600 !important; color: #1f2430 !important; }
    .va-locked-badge { font-size: 12px; padding: 2px 8px; border-radius: 999px; background: #fef3c7; color: #92400e; border: 1px solid #fcd34d; font-weight: 600; }

    .optional-box { margin-top: 12px; padding: 10px 12px; background: #fafbfc; border: 1px dashed #d0d5dd; border-radius: 8px; }
    .optional-box summary { cursor: pointer; font-weight: 600; color: #475467; }

    .title-format-bar {
      display: flex; align-items: center; gap: 8px; margin-top: 12px; padding: 8px 10px;
      background: #f8fafc; border: 1px solid #e5e8f0; border-radius: 8px; flex-wrap: wrap;
    }
    .title-format-label { font-size: 12px; font-weight: 600; color: #475467; white-space: nowrap; }
    .title-format-bar select { width: auto; min-width: 365px; max-width: 100%; padding: 5px 10px; font-size: 13px; }
    .format-card-controls {
      display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
      padding: 10px 12px; background: #f8fafc; border: 1px solid #e5e8f0; border-radius: 9px;
    }
    .format-card-controls select { width: auto; min-width: 360px; max-width: 100%; padding: 6px 10px; font-size: 13px; }
    .format-card-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    .btn-fmt-done {
      background: #ecfdf3 !important; border-color: #86efac !important; color: #15803d !important; font-weight: 600 !important;
    }
    .btn-fmt-done:hover {
      background: #dcfce7 !important; border-color: #4ade80 !important; color: #166534 !important;
    }
    .format-restore-row {
      display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
      margin-top: 8px; padding-top: 8px; border-top: 1px dashed #e2e8f0; font-size: 12px; color: #64748b;
    }
    .punct-alert-box {
      margin-top: 10px; padding: 10px 12px; border-radius: 9px;
      background: #fffbeb; border: 1px solid #fcd34d; color: #92400e;
      font-size: 12.5px; line-height: 1.5; display: flex; flex-direction: column; gap: 8px;
    }
    .punct-alert-row {
      display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap;
    }
    .punct-alert-text { flex: 1; min-width: 220px; }
    .punct-example-chip {
      display: inline-block; margin-left: 6px; padding: 1px 6px; border-radius: 5px;
      background: rgba(255, 255, 255, 0.78); border: 1px solid #fde68a;
      color: #78350f; font-size: 11.5px; font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
    }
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
    .search-progress-bar.running { animation: wbSearchShimmer 1.4s linear infinite; }
    .search-progress-bar.done { background: #16a34a; animation: none; }
    @keyframes wbSearchShimmer { 0% { background-position: 200% 0; } 100% { background-position: 0% 0; } }
    .search-progress-pct {
      font-size: 11.5px; font-weight: 700; color: #2563eb; min-width: 38px; text-align: right; white-space: nowrap;
    }
    .search-progress-pct.done { color: #15803d; }
    .cand-plat-head { display: inline-flex; align-items: center; gap: 5px; flex-wrap: wrap; }
    .cand-cover-badge {
      display: inline-flex; align-items: center; justify-content: center;
      padding: 1px 6px; border-radius: 999px; border: 1px solid #bfdbfe; background: #eff6ff;
      color: #1d4ed8; font-size: 10.5px; font-weight: 600; line-height: 1.35; cursor: zoom-in; user-select: none;
      white-space: nowrap; transition: background 0.15s, border-color 0.15s, color 0.15s;
    }
    .cand-cover-badge:hover, .cand-cover-badge:focus {
      background: #2563eb; border-color: #2563eb; color: #fff; outline: none;
    }
    .cover-float-preview {
      position: fixed; left: 50%; top: 50%; transform: translate(-50%, -50%);
      z-index: 2147483647; max-width: min(560px, calc(100vw - 32px)); padding: 10px;
      border-radius: 10px; background: #0f172a; color: #f8fafc;
      box-shadow: 0 22px 60px rgba(15, 23, 42, 0.55); border: 1px solid rgba(148, 163, 184, 0.35);
      pointer-events: none;
    }
    .cover-float-preview.is-anchored { transform: none; }
    .cover-float-img-box {
      min-width: 240px; min-height: 240px;
      max-width: min(540px, calc(100vw - 52px));
      max-height: min(540px, calc(100vh - 96px));
      border-radius: 6px; background: #1e293b;
      display: flex; align-items: center; justify-content: center; overflow: hidden;
    }
    .cover-float-preview.is-anchored .cover-float-img-box {
      min-width: 200px; min-height: 200px;
      max-width: 100%;
    }
    .cover-float-img-box img {
      max-width: min(540px, calc(100vw - 52px));
      max-height: min(540px, calc(100vh - 96px));
      width: auto; height: auto; object-fit: contain; display: block;
    }
    .cover-float-preview.is-anchored .cover-float-img-box img {
      max-width: 100%;
    }
    .cover-float-cap {
      margin-top: 6px; font-size: 11.5px; line-height: 1.4; color: #cbd5e1; word-break: break-word;
    }

    .track-artist-cell { display: flex; flex-direction: column; gap: 6px; }
    .track-artist-controls { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .track-inherit-toggle { display: inline-flex; align-items: center; gap: 4px; font-size: 12px; color: #475467; cursor: pointer; white-space: nowrap; }
    .track-inherit-toggle.disabled { opacity: 0.55; cursor: not-allowed; }
    .track-artist-pills { display: flex; flex-wrap: wrap; gap: 4px; }
    .track-artist-pill { display: inline-flex; align-items: center; gap: 3px; padding: 2px 6px; border-radius: 999px; font-size: 11px; border: 1px solid #d0d5dd; background: #f8fafc; }
    .track-artist-pill.bound { background: #ecfdf3; border-color: #86efac; color: #166534; }
    .track-artist-pill.unlinked { background: #f1f5f9; color: #64748b; }
    .track-artist-pill button { border: none; background: transparent; cursor: pointer; padding: 0 2px; font-size: 11px; }
    .track-genre-btn { white-space: normal !important; line-height: 1.35; text-align: center; padding: 5px 8px !important; min-height: 30px; width: 100%; justify-content: center; word-break: break-word; }
    .track-title-cell { display: flex; align-items: center; gap: 4px; width: 100%; }
    .track-title-cell textarea { flex: 1; min-width: 0; }
    .track-title-drop-btn {
      flex-shrink: 0; height: 28px; min-width: 24px; padding: 0 5px;
      border-radius: 6px; border: 1px solid #d0d5dd; background: #f8fafc; color: #475467;
      font-size: 11px; line-height: 1; cursor: pointer; display: inline-flex; align-items: center; justify-content: center;
    }
    .track-title-drop-btn:hover { background: #eff6ff; border-color: #93c5fd; color: #1d4ed8; }
    .track-title-popover {
      position: fixed; z-index: 2147483646; min-width: 270px; max-width: min(440px, calc(100vw - 24px));
      background: #fff; border: 1px solid #cbd5e1; border-radius: 8px;
      box-shadow: 0 10px 26px rgba(15, 23, 42, 0.2); padding: 6px;
      display: flex; flex-direction: column; gap: 4px;
    }
    .track-title-opt {
      display: flex; flex-direction: column; align-items: stretch; gap: 2px;
      width: 100%; text-align: left; padding: 7px 10px; border: 1px solid transparent; border-radius: 6px;
      background: #fff; color: #1f2430; cursor: pointer; font-family: inherit;
    }
    .track-title-opt:hover { background: #eff6ff; border-color: #bfdbfe; }
    .track-title-opt.active { background: #eff6ff; border-color: #93c5fd; }
    .track-title-opt-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 11px; color: #64748b; font-weight: 600; }
    .track-title-opt.active .track-title-opt-head { color: #1d4ed8; }
    .track-title-opt-val { font-size: 13px; color: #0f172a; font-weight: 600; word-break: break-word; line-height: 1.35; }

    .match-summary-badge { position: relative; display: inline-flex; align-items: center; gap: 4px; padding: 3px 10px; border-radius: 999px; font-size: 12px; font-weight: 700; }
    .match-summary-badge.perfect { background: #ecfdf3; color: #15803d; border: 1px solid #86efac; }
    .match-summary-badge.good { background: #eff6ff; color: #1d4ed8; border: 1px solid #93c5fd; cursor: help; }
    .match-summary-badge.imperfect { background: #fff7ed; color: #c2410c; border: 1px solid #fdba74; cursor: help; }
    .match-summary-badge.neutral { background: #f1f5f9; color: #475569; border: 1px solid #cbd5e1; cursor: help; }
    .tooltip-wrap { position: relative; display: inline-flex; align-items: center; gap: 4px; cursor: help; white-space: nowrap; }
    .tooltip-box {
      display: none; position: absolute; bottom: calc(100% + 6px); right: 0; min-width: 240px; max-width: 360px;
      padding: 8px 10px; border-radius: 8px; background: #1e293b; color: #f8fafc; font-size: 12px; font-weight: 400;
      line-height: 1.45; white-space: normal; z-index: 60; box-shadow: 0 8px 20px rgba(15, 23, 42, 0.25); pointer-events: none;
    }
    .match-summary-badge .tooltip-box { left: 0; right: auto; bottom: auto; top: calc(100% + 6px); }
    .match-summary-badge:hover .tooltip-box { display: block; }
    .floating-tip {
      position: fixed; z-index: 2147483647; min-width: 220px; max-width: min(380px, calc(100vw - 24px));
      padding: 8px 11px; border-radius: 8px; background: #1e293b; color: #f8fafc; font-size: 12px; font-weight: 400;
      line-height: 1.5; white-space: normal; word-break: break-word;
      box-shadow: 0 10px 26px rgba(15, 23, 42, 0.3); pointer-events: none;
    }
    .floating-tip.wide {
      max-width: min(460px, calc(100vw - 24px)); padding: 10px 13px; line-height: 1.55;
    }
    .floating-tip code {
      background: rgba(255, 255, 255, 0.13); color: #e2e8f0;
      padding: 1px 4px; border-radius: 4px; font-family: Consolas, monospace; font-size: 11px;
    }
    .conf-high { color: #16a34a; font-weight: 700; white-space: nowrap; }
    .conf-mid { color: #d97706; font-weight: 700; white-space: nowrap; }
    .conf-low { color: #dc2626; font-weight: 700; white-space: nowrap; }
    .conf-na { color: #64748b; font-weight: 600; white-space: nowrap; }
    .lossy-tag { display: inline-block; font-size: 10px; padding: 1px 5px; border-radius: 4px; background: #fee2e2; color: #b91c1c; font-weight: 700; white-space: nowrap; }
    .oversized-tag { display: inline-block; font-size: 10px; padding: 1px 5px; border-radius: 4px; background: #dc2626; color: #fff; font-weight: 700; white-space: nowrap; }
    .no-ref-selected-warn {
      margin-top: 8px; padding: 7px 11px; border-radius: 8px;
      background: #fff7ed; border: 1px solid #fdba74; color: #c2410c;
      font-size: 12px; font-weight: 600; line-height: 1.45;
    }
    .tracklist-source-bar {
      display: flex; align-items: center; justify-content: flex-start; gap: 10px; flex-wrap: wrap;
      margin-top: 8px; margin-bottom: 0; padding: 7px 10px; border-radius: 8px;
      background: #f8fafc; border: 1px solid #e2e8f0; font-size: 12px; color: #334155;
    }
    .tracklist-source-bar.ref-active { background: #eff6ff; border-color: #bfdbfe; color: #1e40af; }
    .tracklist-source-bar.local-active { background: #f0fdf4; border-color: #bbf7d0; color: #166534; }
    .seg-switch {
      display: inline-flex; align-items: stretch; padding: 2px; gap: 2px;
      border-radius: 7px; background: #e2e8f0; border: 1px solid #cbd5e1;
      flex-shrink: 0;
    }
    .seg-btn {
      border: none; background: transparent; color: #475569;
      font-family: inherit; font-size: 12px; font-weight: 600;
      padding: 4px 10px; border-radius: 5px; cursor: pointer;
      white-space: nowrap; line-height: 1.35;
      transition: background 0.15s, color 0.15s, box-shadow 0.15s;
    }
    .seg-btn:hover:not(:disabled):not(.active) { background: rgba(255, 255, 255, 0.65); color: #0f172a; }
    .seg-btn.active {
      background: #fff; color: #1d4ed8;
      box-shadow: 0 1px 3px rgba(15, 23, 42, 0.14);
    }
    .seg-btn.active.seg-local { color: #15803d; }
    .seg-btn.active.seg-neutral { color: #334155; }
    .seg-btn:disabled { opacity: 0.42; cursor: not-allowed; }
    .seg-switch-sm .seg-btn { padding: 2px 10px; font-size: 11px; }
    .track-num-cell { text-align: center; }
    .track-num-badge {
      display: inline-flex; align-items: center; justify-content: center;
      min-width: 34px; height: 28px; padding: 0 6px; border-radius: 6px;
      background: #f1f5f9; border: 1px solid #e2e8f0; color: #475569;
      font-size: 13px; font-weight: 700; user-select: none; cursor: default;
    }
    .swap-suggest-banner {
      margin-top: 10px; padding: 9px 12px; border-radius: 8px;
      background: #eef2ff; border: 1px solid #a5b4fc; font-size: 12px; color: #3730a3; line-height: 1.5;
    }
    .swap-suggest-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; margin-top: 5px; }
    .swap-suggest-row:first-child { margin-top: 0; }
    .title-diff-banner {
      margin-top: 10px; padding: 9px 12px; border-radius: 8px;
      background: #fffbeb; border: 1px solid #fcd34d; font-size: 12px; color: #92400e; line-height: 1.5;
    }
    .title-diff-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; margin-top: 5px; }
    .date-info-icon {
      display: inline-flex; align-items: center; justify-content: center;
      width: 17px; height: 17px; border-radius: 50%;
      background: #dbeafe; color: #1d4ed8; border: 1px solid #93c5fd;
      font-size: 11px; font-weight: 800; line-height: 1; cursor: help; flex-shrink: 0;
      user-select: none; transition: background 0.15s, color 0.15s;
    }
    .date-info-icon:hover, .date-info-icon:focus { background: #2563eb; color: #fff; border-color: #2563eb; outline: none; }
    .date-info-icon.warn { background: #fef3c7; color: #b45309; border-color: #f59e0b; }
    .date-info-icon.warn:hover, .date-info-icon.warn:focus { background: #d97706; color: #fff; border-color: #d97706; }
    .cand-label-low-trust {
      display: inline-block; margin-top: 3px; padding: 0 4px; border-radius: 4px;
      font-size: 10px; font-weight: 600; line-height: 1.45;
      color: #b45309; background: #fffbeb; border: 1px solid #fcd34d;
    }
    .drag-handle {
      display: inline-flex; align-items: center; justify-content: center;
      cursor: grab; user-select: none; color: #94a3b8; font-size: 14px; line-height: 1;
      padding: 2px 3px; border-radius: 4px; letter-spacing: -1px;
    }
    .drag-handle:hover { color: #334155; background: #e2e8f0; }
    .drag-handle:active { cursor: grabbing; }
    .drag-handle-cell { width: 28px; padding: 6px 3px !important; text-align: center !important; }
    .data-table tbody tr.dragging { opacity: 0.42; background: #eff6ff !important; }
    .data-table tbody tr.drag-over-top td { box-shadow: inset 0 2px 0 #2563eb; }
    .data-table tbody tr.drag-over-bottom td { box-shadow: inset 0 -2px 0 #2563eb; }

    .cover-layout { display: grid; grid-template-columns: 1.35fr 1fr; gap: 18px; align-items: stretch; }
    @media (max-width: 900px) { .cover-layout { grid-template-columns: 1fr; } }
    .cover-pool-col { display: flex; flex-direction: column; min-width: 0; }
    .cover-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(145px, 1fr)); gap: 10px; align-content: start; align-items: start; }
    .cover-grid.is-empty { flex: 1; display: flex; align-items: center; justify-content: center; min-height: 300px; }
    .cover-grid > .empty-cell { grid-column: 1 / -1; width: 100%; text-align: center; }
    @media (max-width: 900px) { .cover-grid.is-empty { min-height: 140px; } }
    .cover-item { border: 2px solid #c7d2fe; border-radius: 8px; overflow: hidden; background: #fff; cursor: pointer; transition: border-color 0.15s, box-shadow 0.15s, background 0.15s; }
    .cover-item.is-highest-res { border-color: #f59e0b; background: #fffbeb; box-shadow: 0 0 0 2px rgba(245, 158, 11, 0.24); }
    .cover-item.active { border-color: #e60026; box-shadow: 0 0 0 3px rgba(230, 0, 38, 0.14); }
    .cover-item.is-highest-res.active { border-color: #e60026; box-shadow: 0 0 0 3px rgba(230, 0, 38, 0.16); }
    .cover-item.disallowed { border-color: #fecaca; background: #fef2f2; opacity: 0.78; cursor: not-allowed; }
    .cover-item.disallowed .cover-thumb-wrap { filter: grayscale(20%); }
    .cover-thumb-wrap { position: relative; aspect-ratio: 1/1; background: #e0e7ff; border-bottom: 1px solid #c7d2fe; display: flex; align-items: center; justify-content: center; overflow: hidden; }
    .cover-item.is-highest-res .cover-thumb-wrap { border-bottom-color: #fde68a; }
    .cover-thumb-wrap img { max-width: 100%; max-height: 100%; object-fit: contain; }
    .cover-best-res-badge {
      position: absolute; top: 4px; left: 4px; z-index: 2;
      display: inline-flex; align-items: center; gap: 2px;
      padding: 1px 6px; border-radius: 4px;
      background: linear-gradient(135deg, #f59e0b, #d97706); color: #fff;
      border: 1px solid rgba(255, 255, 255, 0.35);
      font-size: 10px; font-weight: 700; line-height: 1.35; white-space: nowrap;
      box-shadow: 0 1px 4px rgba(180, 83, 9, 0.35);
      pointer-events: none; user-select: none;
    }
    .cover-item.is-highest-res .cover-dims { color: #b45309; font-weight: 700; }
    .cover-hover-pill {
      position: absolute; top: 4px; right: 4px; z-index: 2;
      display: inline-flex; align-items: center; justify-content: center;
      padding: 1px 5px; border-radius: 4px;
      background: rgba(15, 23, 42, 0.68); color: #f8fafc;
      border: 1px solid rgba(255, 255, 255, 0.24);
      font-size: 10px; font-weight: 600; line-height: 1.35; white-space: nowrap;
      cursor: zoom-in; user-select: none;
      transition: background 0.14s ease, border-color 0.14s ease;
    }
    .cover-hover-pill:hover,
    .cover-hover-pill:focus { background: #2563eb; border-color: #2563eb; color: #fff; outline: none; }
    .cover-info { padding: 6px 8px; font-size: 11px; }
    .cover-source { font-weight: 700; color: #0f172a; }
    .cover-edition {
      color: #475569; font-size: 10.5px; line-height: 1.35; margin-top: 1px;
      display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
      word-break: break-word;
    }
    .cover-dims { color: #667085; margin-top: 2px; }
    .cover-warn { color: #dc2626; font-weight: 600; margin-top: 2px; }
    .cover-warn-amber { color: #d97706; font-weight: 600; margin-top: 2px; }
    .cover-warn-red { color: #dc2626; font-weight: 600; margin-top: 2px; }
    .cover-preview-col {
      display: flex; flex-direction: column; align-items: stretch; min-width: 0;
      container-type: inline-size;
    }
    .cover-preview-tip {
      width: 100%; margin: 0 0 12px; color: #667085;
      font-size: 12px; line-height: 1.5; text-align: left;
    }
    .processed-box {
      width: 100%; max-width: 300px; aspect-ratio: 1/1; margin: 0 auto;
      border: 3px solid #3b82f6; border-radius: 10px; background: #dbeafe;
      box-shadow: 0 0 0 3px rgba(59, 130, 246, 0.15);
      display: flex; align-items: center; justify-content: center; overflow: hidden;
    }
    .processed-box img { width: 100%; height: 100%; object-fit: contain; }
    .mode-btns {
      display: grid; grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 6px; margin-top: 12px; width: 100%;
    }
    .mode-btns .btn {
      width: 100%; min-width: 0; padding: 5px 6px; font-size: 11.5px; gap: 3px;
      white-space: nowrap;
    }
    .mode-btns .btn:disabled {
      opacity: 0.45; cursor: not-allowed;
    }
    @container (max-width: 455px) {
      .mode-btns { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; }
      .mode-btns .btn { padding: 5px 8px; font-size: 12px; gap: 4px; }
    }
    .cover-meta-info { margin-top: 8px; font-size: 12px; color: #475467; text-align: left; }

    .tracks-footer-actions { display: flex; align-items: center; justify-content: flex-start; gap: 8px; margin-top: 10px; }
    .progress-wrap { height: 8px; background: #e2e8f0; border-radius: 999px; overflow: hidden; margin-bottom: 10px; }
    .progress-bar { height: 100%; background: linear-gradient(90deg, #e60026, #fb7185); transition: width 0.3s, background 0.25s; }
    .progress-bar.done { background: linear-gradient(90deg, #16a34a, #22c55e); }
    .log-box-label { font-size: 12px; font-weight: 600; color: #475467; margin: 2px 0 6px; }
    .log-box { margin: 0; padding: 12px; background: #0f172a; color: #e2e8f0; border-radius: 8px; font-size: 12px; max-height: 220px; overflow-y: auto; white-space: pre-wrap; font-family: Consolas, monospace; }

    /* Inner Modals + Fixed Outer Close Button */
    .modal { position: fixed; inset: 0; z-index: 2147483100; background: rgba(15, 23, 42, 0.65); display: flex; align-items: center; justify-content: center; padding: 28px 48px; }
    .modal-shell { position: relative; width: 100%; max-width: 720px; display: flex; flex-direction: column; }
    .modal-content { background: #fff; border-radius: 12px; padding: 18px 20px; width: 100%; max-height: 86vh; overflow-y: auto; box-shadow: 0 20px 50px rgba(15, 23, 42, 0.35); color: #1f2430; }
    .modal-header { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; margin-bottom: 12px; }
    .modal-header h3 { margin: 0; font-size: 16px; }
    .settings-sticky-head {
      position: sticky; top: -18px; z-index: 6; background: #fff;
      margin: -18px -18px 12px; padding: 14px 18px 12px;
      border-bottom: 1px solid #e5e8f0;
    }
    .settings-head-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    .field-span-all { grid-column: 1 / -1; }
    .modal-close-outer {
      position: absolute; top: -12px; right: -42px; z-index: 10;
      border: 2px solid rgba(255,255,255,0.85); background: rgba(15, 23, 42, 0.88); color: #fff;
      width: 34px; height: 34px; border-radius: 50%; cursor: pointer; font-size: 16px; font-weight: 700;
      display: flex; align-items: center; justify-content: center; box-shadow: 0 4px 12px rgba(0,0,0,0.35);
    }
    .modal-close-outer:hover { background: #e60026; transform: scale(1.08); }
    .wb-close-outer {
      width: auto; min-width: 52px; height: 32px; padding: 0 12px;
      border-radius: 999px; top: -8px; right: -60px;
      font-size: 12.5px; font-weight: 700; white-space: nowrap;
      font-family: inherit; letter-spacing: 0.5px;
    }
    @media (max-width: 960px) {
      .wb-close-outer { top: 8px; right: 8px; }
    }

    .artist-results { display: flex; flex-direction: column; gap: 8px; }
    .artist-result-row { display: flex; align-items: center; gap: 12px; padding: 8px 10px; border: 1px solid #e5e8f0; border-radius: 8px; }
    .artist-result-row.is-id-exact { border-color: #86efac; background: #f0fdf4; }
    .artist-result-row img { width: 48px; height: 48px; border-radius: 6px; object-fit: cover; background: #f1f5f9; }
    .artist-result-info { flex: 1; min-width: 0; word-break: break-word; overflow-wrap: anywhere; }
    .artist-result-name { font-weight: 700; display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    .artist-id-exact-badge { display: inline-flex; align-items: center; padding: 1px 7px; border-radius: 999px; font-size: 11px; font-weight: 700; background: #dcfce7; color: #15803d; border: 1px solid #86efac; line-height: 1.4; }
    .artist-fuzzy-badge { display: inline-flex; align-items: center; padding: 1px 7px; border-radius: 999px; font-size: 11px; font-weight: 700; background: #f5f3ff; color: #6d28d9; border: 1px solid #c4b5fd; line-height: 1.4; }
    .artist-result-sub { font-size: 12px; color: #667085; }
    .unlinked-footer { margin-top: 12px; padding: 10px 12px; border-top: 1px solid #e5e8f0; background: #f8fafc; border-radius: 0 0 8px 8px; font-size: 13px; color: #475467; display: flex; align-items: center; justify-content: space-between; gap: 10px; }
    .unlinked-link-btn { border: none; background: transparent; color: #2563eb; font-weight: 600; cursor: pointer; text-decoration: underline; font-size: 13px; }
    .pagination-bar { margin-top: 12px; display: flex; align-items: center; justify-content: center; gap: 6px; flex-wrap: wrap; }
    .page-btn { min-width: 32px; height: 30px; padding: 0 8px; border: 1px solid #d0d5dd; border-radius: 6px; background: #fff; color: #1f2430; font-size: 12px; font-weight: 600; cursor: pointer; }
    .page-btn.active { background: #e60026; border-color: #e60026; color: #fff; }
    .page-jump-wrap { display: inline-flex; align-items: center; gap: 4px; margin-left: 6px; font-size: 12px; color: #667085; }
    .page-jump-wrap input { width: 52px; padding: 3px 6px; font-size: 12px; text-align: center; }

    .unlinked-warn-list { max-height: 260px; overflow-y: auto; border: 1px solid #fed7aa; background: #fff7ed; border-radius: 8px; padding: 10px 12px; font-size: 13px; color: #9a3412; display: flex; flex-direction: column; gap: 6px; }
    .oversized-block-list { max-height: 260px; overflow-y: auto; border: 1.5px solid #fca5a5; background: #fef2f2; border-radius: 8px; padding: 10px 12px; font-size: 13px; color: #991b1b; display: flex; flex-direction: column; gap: 6px; }
    .cache-toolbar { margin-bottom: 8px; }
    .cache-toolbar input {
      width: 100%; padding: 6px 10px; border: 1px solid #cbd5e1; border-radius: 6px;
      font-size: 12px; color: #1e293b; background: #fff; box-sizing: border-box;
    }
    .cache-toolbar input:focus { outline: none; border-color: #3b82f6; box-shadow: 0 0 0 2px rgba(59,130,246,0.15); }
    .cache-count-badge {
      display: inline-block; padding: 1px 7px; border-radius: 999px;
      background: #e2e8f0; color: #475569; font-size: 11px; font-weight: 600;
    }
    .cache-feedback {
      margin-bottom: 8px; padding: 6px 10px; border-radius: 6px; font-size: 12px;
      border: 1px solid #bbf7d0; background: #f0fdf4; color: #166534;
    }
    .cache-feedback.error { border-color: #fecaca; background: #fef2f2; color: #991b1b; }
    .cache-recent-box {
      margin-bottom: 10px; padding: 8px 10px; border-radius: 8px;
      background: #f0f9ff; border: 1px solid #bae6fd;
    }
    .cache-recent-head {
      font-size: 12px; font-weight: 700; color: #0369a1; margin-bottom: 6px;
      display: flex; align-items: center; justify-content: space-between;
    }
    .cache-recent-list { display: flex; flex-direction: column; gap: 5px; }
    .cache-recent-box .cache-row { background: #fff; border: 1px solid #e0f2fe; }
    .cache-list {
      display: flex; flex-direction: column; gap: 6px; max-height: 220px; overflow-y: auto;
      padding-right: 2px;
    }
    .cache-row {
      display: flex; justify-content: space-between; align-items: center; gap: 8px;
      flex-shrink: 0; padding: 6px 10px; background: #f8fafc; border-radius: 6px; font-size: 12px;
    }
    .cache-row span { min-width: 0; overflow-wrap: anywhere; }
    .settings-cred-box {
      margin-bottom: 14px; padding: 12px 14px; border-radius: 10px;
      background: #f8fafc; border: 1px solid #e2e8f0;
    }
    .settings-cred-title {
      margin: 0 0 10px; font-size: 13.5px; font-weight: 700; color: #334155; line-height: 1.4;
      display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap;
    }
    .settings-cred-title-left { display: inline-flex; align-items: center; gap: 6px; }
    .settings-cred-links { display: inline-flex; align-items: center; gap: 12px; flex-wrap: wrap; font-weight: 500; }
    .settings-cred-links a { font-size: 11.5px; color: #2563eb; text-decoration: none; white-space: nowrap; }
    .settings-cred-links a:hover { text-decoration: underline; }
    .priority-head-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: nowrap; margin-bottom: 8px; }
    .priority-head-title { margin: 0; font-size: 13.5px; color: #334155; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .priority-head-note { font-size: 11.5px; font-weight: 400; color: #64748b; }
    .priority-list { display: flex; flex-direction: column; gap: 6px; }
    .priority-row {
      display: flex; align-items: center; justify-content: space-between; gap: 10px;
      padding: 7px 10px; border: 1px solid #e2e8f0; border-radius: 8px; background: #f8fafc; font-size: 13px;
      cursor: grab; user-select: none; transition: background 0.12s, border-color 0.12s;
    }
    .priority-row:hover { background: #f1f5f9; border-color: #cbd5e1; }
    .priority-row:active { cursor: grabbing; }
    .priority-row.dragging { opacity: 0.42; background: #eff6ff; border-color: #93c5fd; }
    .priority-row.drag-over-top { box-shadow: inset 0 2px 0 #2563eb; border-top-color: #2563eb; }
    .priority-row.drag-over-bottom { box-shadow: inset 0 -2px 0 #2563eb; border-bottom-color: #2563eb; }
    .priority-left { display: flex; align-items: center; gap: 8px; min-width: 0; }
    .priority-rank {
      display: inline-flex; align-items: center; justify-content: center;
      width: 24px; height: 22px; border-radius: 6px; background: #e60026; color: #fff;
      font-size: 11px; font-weight: 700; flex-shrink: 0;
    }
    .priority-desc { font-size: 12px; color: #64748b; }
    .priority-drag-hint { font-size: 11px; color: #94a3b8; white-space: nowrap; flex-shrink: 0; }
    .builtin-upper-box {
      margin-top: 8px; padding: 10px 12px 12px; border-radius: 8px;
      background: #f8fafc; border: 1px solid #e2e8f0; font-size: 12px; color: #334155;
    }
    .builtin-upper-note { font-size: 11.5px; color: #64748b; line-height: 1.5; margin-bottom: 8px; }
    .builtin-upper-group + .builtin-upper-group { margin-top: 10px; }
    .builtin-upper-group-title { font-size: 11.5px; font-weight: 700; color: #475569; margin-bottom: 8px; }
    .builtin-upper-tags { display: flex; flex-wrap: wrap; gap: 9px 10px; }
    .builtin-upper-tag {
      position: relative; display: inline-flex; align-items: center;
      padding: 2px 10px 2px 8px; border-radius: 5px;
      background: #fff; border: 1px solid #cbd5e1; color: #1e293b;
      font-size: 11.5px; font-weight: 600; font-family: Consolas, monospace;
      line-height: 1.5;
    }
    .builtin-upper-tag-remove {
      position: absolute; top: -6px; right: -6px;
      width: 14px; height: 14px; padding: 0;
      border-radius: 50%; border: 1px solid #cbd5e1;
      background: #fff; color: #64748b;
      font-size: 10px; line-height: 1; font-weight: 700; font-family: system-ui, sans-serif;
      display: inline-flex; align-items: center; justify-content: center;
      cursor: pointer; transition: background 0.12s, color 0.12s, border-color 0.12s;
    }
    .builtin-upper-tag-remove:hover {
      background: #e60026; border-color: #e60026; color: #fff;
    }
    .builtin-upper-empty { font-size: 11.5px; color: #94a3b8; font-style: italic; }
    .hidden { display: none !important; }
  `;

  const WORKBENCH_HTML = `
    <div id="wbFloatingTip" class="floating-tip hidden"></div>
    <div id="wbCoverFloatPreview" class="cover-float-preview hidden"></div>
    <div id="wbTrackTitleMenu" class="track-title-popover hidden"></div>
    <button id="fabOpenWorkbench" class="fab-btn" type="button">🎵 专辑上传助手</button>

    <div id="autofillShield" class="autofill-shield hidden" aria-live="polite">
      <div class="autofill-shield-pill">
        <span>🔒 正在自动填表，页面已锁定防误触</span>
        <span class="autofill-shield-sub">请勿切走页面；如需中断请点右下角「停止」</span>
      </div>
    </div>

    <div id="miniProgress" class="mini-progress-bar hidden">
      <div class="mp-head">
        <span id="mpTitle">🚀 正在自动填表...</span>
        <div style="display:flex;gap:6px;align-items:center;flex-shrink:0;">
          <button id="btnAbortAutofill" type="button" class="btn btn-danger-xs btn-xs hidden" title="立即停止自动填表并解锁页面">⏹ 停止</button>
          <button id="btnResumeAutofill" type="button" class="btn btn-success btn-xs hidden" title="直接从上次中断位置继续自动填表">▶ 继续</button>
          <button id="btnMiniRetryStuck" type="button" class="btn btn-secondary btn-xs hidden" title="自动检测并原地重传页面上卡在上传中或上传失败的音频（不影响已成功的歌曲）">🩹 重传卡住</button>
          <button id="btnExpandFromMini" type="button" class="btn btn-secondary btn-xs">展开日志</button>
          <button id="btnCloseMini" type="button" class="btn btn-secondary btn-xs" title="关闭进度条">✕</button>
        </div>
      </div>
      <div class="mp-track"><div id="mpFill" class="mp-fill" style="width:0%"></div></div>
      <div id="mpMsg" class="mp-msg">准备中...</div>
    </div>

    <div id="wbOverlay" class="wb-overlay hidden">
      <div class="wb-shell">
        <button id="btnCloseWorkbench" type="button" class="modal-close-outer wb-close-outer" title="收起工作台">收起</button>
        <div id="wbWindow" class="wb-window" style="position:relative;">
          <div id="wbDropOverlay" class="wb-drop-overlay hidden">
            <div class="wb-drop-badge">📂 松开鼠标，导入本地音频文件夹</div>
          </div>
          <header class="topbar">
            <div class="brand">
              <span class="dot"></span>
              <h1>网易云音乐专辑上传助手</h1>
              <button id="wbVersionBadge" type="button" class="version-badge" title="点击检查脚本更新">版本号：2.0.82</button>
              <span class="author-contact">作者联系方式（B站/小红书/网易云）：我有麒麟腿</span>
            </div>
            <div class="topbar-actions">
              <button id="btnOpenSettings" type="button" class="btn btn-secondary btn-sm">⚙️ 设置与记忆库</button>
              <button id="btnResetAllWorkbench" type="button" class="btn btn-secondary btn-sm">🧹 清空所有内容</button>
            </div>
          </header>
          <div id="wbUpdateBanner" class="wb-update-banner hidden">
            <span id="wbUpdateBannerText">🎉 发现新版本</span>
            <div style="display:flex;align-items:center;gap:6px;">
              <button id="btnBannerRefreshPage" type="button" class="btn btn-success btn-xs hidden">🔄 刷新当前页面</button>
              <button id="btnBannerUpdateNow" type="button" class="btn btn-primary btn-xs">⬆️ 立即更新</button>
              <button id="btnBannerDismissUpdate" type="button" class="btn btn-secondary btn-xs">收起</button>
            </div>
          </div>

          <div class="wb-body">
            <!-- Step 1 -->
            <section class="card">
              <div class="card-header">
                <h2>① 多平台查资料 & 候选对比</h2>
                <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                  <div id="extCheckWrap" class="ext-check-wrap hidden">
                    <button id="btnExtCheckMenu" type="button" class="btn btn-ghost btn-sm">🔗 去未命中平台核对 ▾</button>
                    <div id="extCheckMenu" class="ext-check-menu hidden"></div>
                  </div>
                  <div id="otherRefWrap" class="ext-check-wrap hidden">
                    <button id="btnOtherRefMenu" type="button" class="btn btn-secondary btn-sm">🌐 去其他参考平台核对 ▾</button>
                    <div id="otherRefMenu" class="ext-check-menu hidden"></div>
                  </div>
                </div>
              </div>
              <div id="preImportBar" class="pre-import-bar" title="点击选择或直接将本地专辑文件夹拖拽至工作台导入">
                <input id="audioFolderInput" type="file" webkitdirectory multiple class="hidden" />
                <button id="btnPrePickFolder" type="button" class="btn btn-secondary btn-sm">📁 导入本地音频文件夹</button>
                <span id="preImportHint" class="pre-import-hint">导入本地音频后，检索将自动比对全平台与 Discogs 多版本并推荐最佳匹配，步骤 ② 自动同步曲目匹配</span>
                <button id="btnClearPreImport" type="button" class="btn btn-ghost btn-xs hidden">✕ 清除本地参考</button>
              </div>
              <div class="search-inputs-layout">
                <div class="search-inputs-main">
                  <div class="search-bar search-bar-labeled">
                    <div class="search-field">
                      <label for="searchAlbum">专辑名称</label>
                      <input id="searchAlbum" type="text" placeholder="必填" />
                    </div>
                    <div class="search-field">
                      <label for="searchArtist">艺人名称</label>
                      <input id="searchArtist" type="text" placeholder="可选，填了更精准" />
                    </div>
                    <button id="btnSearch" type="button" class="btn btn-primary">🔍 检索资料</button>
                  </div>
                  <div class="direct-url-bar">
                    <input id="directReleaseUrl" type="text" placeholder="（可选）直接粘贴 Discogs / Bandcamp / Spotify / YouTube Music / Apple Music / Deezer / MusicBrainz 的专辑页链接进行资料补充" />
                    <button id="btnParseDirectUrl" type="button" class="btn btn-secondary btn-sm">🔗 解析专辑直链</button>
                  </div>
                </div>
                <div class="search-help-rail">
                  <span id="searchHelpInfoBtn" class="search-help-icon" tabindex="0" aria-label="资料检索与直链解析说明">i</span>
                </div>
              </div>
              <div id="searchStatus" class="status-msg"></div>
              <div id="searchProgressWrap" class="search-progress-wrap hidden">
                <div class="search-progress-track"><div id="searchProgressBar" class="search-progress-bar"></div></div>
                <span id="searchProgressPct" class="search-progress-pct">0%</span>
              </div>
              <div id="platformStatusBar" class="platform-status-bar hidden"></div>
              <div id="searchErrors" class="warn-box hidden"></div>

              <div id="candidatesWrap" class="table-wrap hidden">
                <table class="data-table">
                  <thead>
                    <tr>
                      <th style="min-width:165px;">平台 / 版本</th><th style="min-width:150px;">专辑名</th><th style="min-width:105px;">艺人</th><th class="cand-nowrap">发行日期</th>
                      <th style="min-width:115px;">发行公司</th><th style="width:120px;max-width:135px;">类型</th><th class="cand-nowrap">曲目列表</th><th class="cand-nowrap">链接</th><th class="cand-nowrap">操作</th>
                    </tr>
                  </thead>
                  <tbody id="candidatesBody"></tbody>
                </table>
              </div>
              <div id="filteredCandidatesWrap" class="filtered-cands-wrap hidden"></div>
              <div id="bestMatchBanner" class="best-match-banner hidden"></div>

              <div class="divider"></div>
              <div class="label-row" style="margin-bottom:8px;height:auto;">
                <h3 class="sub-title" style="margin:0;">最终定稿信息（可自由混搭修改）</h3>
                <button id="btnClearFinalMeta" type="button" class="btn btn-secondary btn-sm">🧹 一键清空</button>
              </div>
              <div class="form-grid-row1">
                <div class="field">
                  <div id="albumTitleLabelRow" class="label-row">
                    <label>* 专辑名</label>
                  </div>
                  <textarea id="fTitle" class="auto-wrap-input" rows="1" placeholder="专辑名称"></textarea>
                </div>
                <div class="field">
                  <label>* 类型</label>
                  <select id="fType">
                    <option value="专辑">专辑</option>
                    <option value="EP">EP</option>
                    <option value="Single">Single</option>
                    <option value="精选集">精选集</option>
                    <option value="合集">合集</option>
                    <option value="DEMO">DEMO</option>
                  </select>
                </div>
                <div class="field">
                  <div class="label-row">
                    <span style="display:inline-flex;align-items:center;gap:6px;">
                      <label>* 发行公司</label>
                      <span id="companyResolutionInfoBtn" class="date-info-icon hidden" tabindex="0" aria-label="发行公司来源与可信度说明">i</span>
                    </span>
                    <button id="btnSetNoLabel" type="button" class="btn btn-ghost btn-xs">对无厂牌发行一键填入 No Label</button>
                  </div>
                  <input id="fCompany" type="text" placeholder="厂牌 / 发行公司（无厂牌可点击右上按钮）" />
                </div>
                <div class="field">
                  <div class="label-row" style="justify-content:flex-start;gap:6px;">
                    <label>* 发行时间 (YYYY-MM-DD)</label>
                    <span id="dateResolutionInfoBtn" class="date-info-icon hidden" tabindex="0" aria-label="发行日期补齐规则说明">i</span>
                  </div>
                  <input id="fDate" type="text" placeholder="例如 1992-11-09" />
                  <div id="fDateErr" class="field-err-hint hidden"></div>
                </div>
              </div>
              <div class="form-grid-row2">
                <div class="field">
                  <label>* 语种（可多选，纯音乐/未知/其他三者仅可单选）</label>
                  <div id="albumLangPicker" class="lang-picker">
                    <input id="fLanguage" type="hidden" value="" />
                    <div id="albumLangDisplay" class="lang-display" tabindex="0"></div>
                    <div id="albumLangPopover" class="lang-popover hidden">
                      <div id="albumLangMainPane" class="lang-main-pane"></div>
                      <div id="albumLangChinesePane" class="lang-chinese-pane hidden">
                        <div class="lang-chinese-head">
                          <span>华语二级语种 / 方言 (23)</span>
                        </div>
                        <div id="albumLangChineseGrid" class="lang-chinese-grid"></div>
                      </div>
                    </div>
                  </div>
                </div>
                <div class="field">
                  <label id="albumGenreLabel">曲风（最多选 3 个）</label>
                  <div id="albumGenrePicker" class="genre-picker">
                    <div id="albumGenreDisplay" class="genre-display" tabindex="0"></div>
                    <div id="albumGenreDropdown" class="genre-dropdown hidden"></div>
                  </div>
                </div>
              </div>

              <div class="field" style="margin-top:14px;">
                <div class="label-row" style="justify-content:flex-start;gap:16px;">
                  <label>* 专辑艺人（支持多艺人，推荐绑定精准网易云 ID）</label>
                  <label class="checkbox-inline"><input id="fIsVA" type="checkbox" /> Various Artists 专辑</label>
                  <span id="vaLockedHint" class="va-locked-badge hidden">🔒 已锁定为网易云标准 Various Artists (ID: 104700)</span>
                </div>
                <div class="inline-add">
                  <input id="newArtistInput" type="text" placeholder="输入艺人名或网易云艺人 ID，检索后确认添加..." />
                  <button id="btnAddArtist" type="button" class="btn btn-secondary btn-sm">🔍 检索并添加艺人</button>
                </div>
                <div id="albumArtistsList" class="artist-chips"></div>
              </div>

              <div class="field" style="margin-top:12px;">
                <label id="fSourcesLabel">* 资料来源（每行一条，已按 Discogs &gt; Bandcamp &gt; Spotify &gt; Apple Music &gt; MusicBrainz 自动优选）</label>
                <textarea id="fSources" rows="3" placeholder="https://www.discogs.com/release/..."></textarea>
              </div>

              <details class="optional-box">
                <summary>展开可选字段（副标题 / 翻译名 / 专辑介绍 / 补充备注）</summary>
                <div class="form-grid" style="margin-top:10px;">
                  <div class="field">
                    <div id="subtitleLabelRow" class="label-row">
                      <label>副标题</label>
                      <div id="subtitlePresetWrap" class="ext-check-wrap">
                        <button id="btnSubtitlePresetMenu" type="button" class="btn btn-ghost btn-xs">✨ 一键填入指定格式 ▾</button>
                        <div id="subtitlePresetMenu" class="subtitle-preset-menu hidden">
                          <button type="button" class="title-fmt-opt" data-preset="game">🎮 游戏《XXX》原声带</button>
                          <button type="button" class="title-fmt-opt" data-preset="movie">🎬 电影《XXX》原声带</button>
                        </div>
                      </div>
                    </div>
                    <input id="fSubtitle" type="text" placeholder="可填写所属影视/游戏信息，例如：游戏《XXX》原声带" />
                  </div>
                  <div class="field"><label>翻译名</label><input id="fTransTitle" type="text" placeholder="可选" /></div>
                </div>
                <div class="field" style="margin-top:10px;">
                  <div class="label-row">
                    <label>专辑介绍</label>
                    <span id="albumDescEmptyHint" class="desc-empty-hint hidden">未从当前获取的信息来源中检索到专辑介绍</span>
                    <div id="albumDescWrap" class="ext-check-wrap hidden">
                      <button id="btnAlbumDescMenu" type="button" class="btn btn-ghost btn-xs">📝 引用专辑介绍 ▾</button>
                      <div id="albumDescMenu" class="desc-quote-menu hidden"></div>
                    </div>
                  </div>
                  <textarea id="fDesc" rows="5" placeholder="可选"></textarea>
                </div>
                <div class="field" style="margin-top:10px;">
                  <label>补充备注（仅审核人员可见）</label>
                  <textarea id="fRemark" rows="2" placeholder="可选"></textarea>
                </div>
              </details>
            </section>

            <!-- Step 2 -->
            <section class="card">
              <div class="card-header">
                <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
                  <h2>② 曲目匹配</h2>
                  <span id="overallMatchBadge" class="match-summary-badge hidden"></span>
                </div>
              </div>
              <div id="noRefSelectedWarn" class="no-ref-selected-warn">⚠️ 当前未导入本地音频，请返回上方选择本地音频文件夹！</div>
              <div id="tracklistSourceBar" class="tracklist-source-bar">
                <div id="tracklistModeSwitch" class="seg-switch" role="group" aria-label="切换曲目列表匹配模式">
                  <button type="button" class="seg-btn" data-tl-mode="reference">与选用的参考资料匹配</button>
                  <button type="button" class="seg-btn" data-tl-mode="local">使用本地曲目列表</button>
                </div>
                <span id="tracklistSourceText">📋 当前选用的在线参考曲目列表：尚未选用</span>
              </div>
              <div id="discSmartBanner" class="disc-smart-banner hidden"></div>
              <div id="audioWarnings" class="warn-box hidden"></div>
              <div id="oversizedAudioBanner" class="danger-box hidden"></div>
              <div id="swapSuggestBanner" class="swap-suggest-banner hidden"></div>
              <div id="titleDiffSuggestBanner" class="title-diff-banner hidden"></div>

              <div id="tracksTableWrap" class="table-wrap tracks-table-wrap" style="margin-top:12px;">
                <table class="data-table tracks-table">
                  <colgroup>
                    <col style="width:32px;" />
                    <col style="width:40px;" />
                    <col style="width:40px;" />
                    <col style="width:24%;" />
                    <col style="width:62px;" />
                    <col style="width:152px;" />
                    <col style="width:92px;" />
                    <col style="width:92px;" />
                    <col style="width:19%;" />
                    <col style="width:68px;" />
                    <col style="width:50px;" />
                  </colgroup>
                  <thead>
                    <tr>
                      <th style="text-align:center;" title="按住左侧手柄拖动调整曲目顺序">排序</th>
                      <th style="text-align:center;" title="碟号已锁定：将鼠标移至两首曲目之间的横线上可点击「分碟 / 取消分碟」">碟号</th>
                      <th style="text-align:center;" title="曲序已锁定自动计算，请拖动左侧 ⋮⋮ 调整顺序或通过行间横线分碟">曲序</th>
                      <th title="将填入网易云的标准歌曲名">标准歌曲名</th>
                      <th id="tracksDurationHeader" style="text-align:center;white-space:nowrap;">官方时长</th>
                      <th title="VA / 合作曲可精准绑定单曲艺人">单曲艺人</th>
                      <th>语种</th>
                      <th>曲风</th>
                      <th title="匹配的本地音频文件">本地音频文件</th>
                      <th style="text-align:center;">匹配度</th>
                      <th style="text-align:center;">操作</th>
                    </tr>
                  </thead>
                  <tbody id="tracksBody">
                    <tr><td colspan="11" class="empty-cell">请先在步骤 ① 选用版本，或导入本地音频文件夹</td></tr>
                  </tbody>
                </table>
                <div id="trackSplitOverlay" class="track-split-overlay hidden">
                  <div class="track-split-line"></div>
                  <button type="button" id="btnTrackSplitToggle" class="track-split-pill">✂ 在此分碟</button>
                </div>
              </div>

              <div class="tracks-footer-actions">
                <button id="btnAddTrack" type="button" class="btn btn-secondary btn-sm">+ 手动加一首</button>
                <span class="tracks-split-tip">💡 提示：将鼠标移至两首曲目之间的横线上，可点击「分碟 / 取消分碟」</span>
              </div>
            </section>

            <!-- Step 3: Format Normalization -->
            <section class="card" id="formatNormCard">
              <div class="card-header" style="margin-bottom:10px;justify-content:flex-start;gap:6px;">
                <h2>③ 格式规范化</h2>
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
                  <button id="btnFormatAlbumTitle" type="button" class="btn btn-secondary btn-sm">规范专辑名</button>
                  <button id="btnApplyTitleFormat" type="button" class="btn btn-secondary btn-sm">规范曲目列表</button>
                  <button id="btnFormatUnlinkedArtists" type="button" class="btn btn-secondary btn-sm hidden">规范未关联艺人</button>
                  <button id="btnFormatAllTitles" type="button" class="btn btn-primary btn-sm">✨ 一键全部规范</button>
                </div>
              </div>
              <div id="formatRestoreRow" class="format-restore-row hidden">
                <span>撤销修改：</span>
                <button id="btnRestoreOrigAlbumTitle" type="button" class="btn btn-ghost btn-xs hidden">↩ 恢复原始专辑名</button>
                <button id="btnRestoreOrigTitles" type="button" class="btn btn-ghost btn-xs hidden">↩ 恢复原始曲目名</button>
                <button id="btnRestoreOrigUnlinkedArtists" type="button" class="btn btn-ghost btn-xs hidden">↩ 恢复未关联艺人名</button>
              </div>
              <div id="punctDetectBox" class="punct-alert-box hidden"></div>
            </section>

            <!-- Step 4 -->
            <section class="card">
              <div class="card-header" style="margin-bottom:10px;"><h2>④ 封面挑选 & 规范化</h2></div>
              <div class="cover-layout">
                <div class="cover-pool-col">
                  <div class="sub-hint" style="margin-top:0;margin-bottom:6px;">封面基准尺寸为 600×600，低于基准尺寸超过一半不允许使用，略低于时自动拉伸到基准尺寸，高于时则保持原尺寸不变</div>
                  <div id="coverPoolSourceHint" class="sub-hint hidden" style="margin-bottom:10px;">已汇聚各平台封面 + 本地文件夹图片 + 音频内嵌封面，鼠标停留封面右上角可查看原图</div>
                  <div id="coverGrid" class="cover-grid is-empty"><div class="empty-cell">暂无封面候选</div></div>
                </div>
                <div class="cover-preview-col">
                  <div class="sub-hint" style="margin-top:0;margin-bottom:6px;">1:1 上传成品预览</div>
                  <div class="cover-preview-tip">最终提交时需要规范为 1:1，当原封面尺寸比例不为 1:1 时系统根据比值自动推荐规范策略（可在设置中调整阈值），也可自行挑选策略</div>
                  <div id="processedCoverBox" class="processed-box"><span class="empty-cell">请在左侧点选一张封面</span></div>
                  <div id="coverModeBtns" class="mode-btns hidden">
                    <button data-mode="auto" type="button" class="btn btn-sm btn-secondary">✨ 自动推荐</button>
                    <button data-mode="stretch" type="button" class="btn btn-sm btn-secondary">↔️ 拉伸 1:1</button>
                    <button data-mode="crop" type="button" class="btn btn-sm btn-secondary" title="以较短边居中裁剪为 1:1（最短边低于 300px 不可用）">✂️ 强行裁剪</button>
                    <button data-mode="pad_blur" type="button" class="btn btn-sm btn-secondary">🌫 模糊背景</button>
                    <button data-mode="pad_edge" type="button" class="btn btn-sm btn-secondary">🎨 边缘吸色</button>
                    <button data-mode="pad_black" type="button" class="btn btn-sm btn-secondary">⬛ 黑底填充</button>
                    <button data-mode="pad_white" type="button" class="btn btn-sm btn-secondary">⬜ 白底填充</button>
                  </div>
                  <div id="coverMetaInfo" class="cover-meta-info"></div>
                </div>
              </div>
            </section>

            <!-- Step 5 -->
            <section class="card">
              <div class="card-header" style="margin-bottom:6px;">
                <h2>⑤ 一键填入当前上传页</h2>
                <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                  <button id="btnRetryStuckAudio" type="button" class="btn btn-secondary hidden" title="自动扫描页面上卡在「上传中 / 初始化」或「上传失败」的歌曲并原地重传，不影响已上传成功的歌曲">🩹 重传卡住/失败音频</button>
                  <button id="btnRefillFresh" type="button" class="btn btn-secondary hidden" style="color:#dc2626;border-color:#fca5a5;" title="先清空页面已上传的曲目，再从头完整重新填表并重新上传全部音频">🔁 清空重填（重传全部音频）</button>
                  <button id="btnStartAutofill" type="button" class="btn btn-success">🚀 一键填入当前页面</button>
                </div>
              </div>
              <div class="sub-hint" style="margin-top:0;margin-bottom:10px;">自动填写的过程中请勿操作鼠标和键盘，填写完毕后会提示并停在提交审核前由你确认</div>
              <div class="log-box-label">填写进度</div>
              <div class="progress-wrap"><div id="progressBar" class="progress-bar" style="width:0%"></div></div>
              <div class="log-box-label">工作日志</div>
              <pre id="uploadLogs" class="log-box">就绪。点击上方按钮后将收起工作台，直接在当前日常浏览器页面完成填表与歌曲上传，并停在“提交审核”前。</pre>
            </section>
          </div>
        </div>
      </div>
    </div>

    <!-- Artist Picker Modal -->
    <div id="artistModal" class="modal hidden">
      <div class="modal-shell">
        <button type="button" class="modal-close-outer" id="closeArtistModal">✕</button>
        <div class="modal-content">
          <div class="modal-header"><h3 id="artistModalTitle">检索并添加网易云艺人</h3></div>
          <div class="search-bar" style="margin-bottom:10px;">
            <input id="ncmArtistQuery" type="text" placeholder="输入艺人名或纯数字网易云艺人 ID" />
            <button id="btnSearchNcmArtist" type="button" class="btn btn-primary">搜索</button>
          </div>
          <div id="ncmArtistSummary" class="sub-hint hidden"></div>
          <div id="ncmArtistResults" class="artist-results"></div>
          <div id="ncmArtistPagination" class="pagination-bar hidden"></div>
          <div id="ncmUnlinkedFooter" class="unlinked-footer hidden"></div>
        </div>
      </div>
    </div>

    <!-- Autofill Soft Warning Modal (Lossy Audio / Unlinked Artists) -->
    <div id="unlinkedWarnModal" class="modal hidden">
      <div class="modal-shell" style="max-width:580px;">
        <button type="button" class="modal-close-outer" id="closeUnlinkedWarnModal">✕</button>
        <div class="modal-content">
          <div class="modal-header"><h3 id="autofillWarnTitle">⚠️ 自动填表前警告确认</h3></div>
          <p id="autofillWarnDesc" style="margin:0 0 10px;font-size:13px;color:#475467;">检测到以下可优化或需人工确认的项目：</p>
          <div id="unlinkedWarnList" class="unlinked-warn-list"></div>
          <div style="margin-top:16px;display:flex;justify-content:flex-end;gap:10px;flex-wrap:wrap;">
            <button id="btnCancelAutofillUnlinked" type="button" class="btn btn-primary">返回修改</button>
            <button id="btnConfirmAutofillUnlinked" type="button" class="btn btn-secondary">无视警告，继续填表</button>
          </div>
        </div>
      </div>
    </div>

    <!-- Hard Validation Block Modal (Invalid Date / >500MB Audio / Unsupported Audio Format) -->
    <div id="oversizedBlockModal" class="modal hidden">
      <div class="modal-shell" style="max-width:580px;">
        <button type="button" class="modal-close-outer" id="closeOversizedBlockModal">✕</button>
        <div class="modal-content">
          <div class="modal-header"><h3 style="color:#dc2626;">⛔ 无法开始自动填表：请先完善以下必填项或修正问题</h3></div>
          <p style="margin:0 0 10px;font-size:13px;color:#475467;">以下项目为必填项或违反网易云上传规则，完善并修正后即可自动填表：</p>
          <div id="oversizedBlockList" class="oversized-block-list"></div>
          <div style="margin-top:16px;display:flex;justify-content:flex-end;">
            <button id="btnCloseOversizedBlock" type="button" class="btn btn-primary">返回修正</button>
          </div>
        </div>
      </div>
    </div>

    <!-- Track Genre Modal -->
    <div id="trackGenreModal" class="modal hidden">
      <div class="modal-shell" style="max-width:560px;">
        <button type="button" class="modal-close-outer" id="closeTrackGenreModal">✕</button>
        <div class="modal-content">
          <div class="modal-header"><h3 id="trackGenreModalTitle">选择单曲曲风（最多 3 个）</h3></div>
          <div id="trackGenreInheritBar" class="album-inherit-bar hidden"></div>
          <div id="trackGenreLimitHint" class="sub-hint" style="margin:0 0 8px;"></div>
          <div id="trackGenreGrid" class="genre-grid-modal"></div>
          <div style="margin-top:14px;display:flex;justify-content:space-between;align-items:center;">
            <button id="btnTrackGenreInherit" type="button" class="btn btn-secondary btn-sm">恢复继承专辑曲风</button>
            <button id="btnTrackGenreConfirm" type="button" class="btn btn-primary btn-sm">确定</button>
          </div>
        </div>
      </div>
    </div>

    <!-- Language Picker Modal (All 222 Official NCM Languages, Multi-Select with Exclusivity Guard) -->
    <div id="langPickerModal" class="modal hidden">
      <div class="modal-shell" style="max-width:650px;">
        <button type="button" class="modal-close-outer" id="closeLangPickerModal">✕</button>
        <div class="modal-content">
          <div class="modal-header"><h3 id="langPickerModalTitle">选择网易云官方语种 / 方言</h3></div>
          <div id="langPickerInheritBar" class="album-inherit-bar hidden"></div>
          <div id="langPickerSelectedBar" class="lang-modal-selected hidden"></div>
          <div id="langPickerRuleHint" class="lang-rule-hint" style="margin-bottom:8px;">支持多选；「纯音乐 / 未知 / 其他」只能单独存在，不可与其他语种同时勾选。</div>
          <div class="cache-toolbar">
            <input id="langPickerSearch" type="search" placeholder="🔍 搜索网易云全部 222 个官方语种或华语方言（如：国语、粤语、冰岛语、阿拉伯语）" />
          </div>
          <div id="langPickerTabs" class="lang-modal-tabs">
            <button type="button" class="btn btn-secondary btn-xs btn-active" data-lang-tab="all">全部 (222)</button>
            <button type="button" class="btn btn-secondary btn-xs" data-lang-tab="common">常用 (15)</button>
            <button type="button" class="btn btn-secondary btn-xs" data-lang-tab="chinese">华语二级方言 (23)</button>
            <button type="button" class="btn btn-secondary btn-xs" data-lang-tab="other">其他小语种 (184)</button>
          </div>
          <div id="langPickerGrid" class="lang-modal-grid"></div>
          <div id="langPickerFooter" class="hidden" style="margin-top:14px;display:flex;justify-content:space-between;align-items:center;gap:8px;">
            <button id="btnLangPickerInherit" type="button" class="btn btn-secondary btn-sm hidden">恢复继承专辑语种</button>
            <div style="margin-left:auto;display:flex;gap:8px;">
              <button id="btnLangPickerCancel" type="button" class="btn btn-secondary btn-sm">取消</button>
              <button id="btnLangPickerConfirm" type="button" class="btn btn-primary btn-sm">确定</button>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Subtitle Preset Modal (Game / Movie OST) -->
    <div id="subtitlePresetModal" class="modal hidden">
      <div class="modal-shell" style="max-width:460px;">
        <button type="button" class="modal-close-outer" id="closeSubtitlePresetModal">✕</button>
        <div class="modal-content">
          <div class="modal-header"><h3 id="subtitlePresetTitle">填入作品名称</h3></div>
          <div class="field">
            <label id="subtitlePresetLabel">请输入名称</label>
            <input id="subtitlePresetInput" type="text" placeholder="例如：穿越火线" />
          </div>
          <div id="subtitlePresetPreview" class="preset-preview-box">预览：-</div>
          <div style="margin-top:14px;display:flex;justify-content:flex-end;gap:8px;">
            <button id="btnCancelSubtitlePreset" type="button" class="btn btn-secondary btn-sm">取消</button>
            <button id="btnConfirmSubtitlePreset" type="button" class="btn btn-primary btn-sm">确认填入</button>
          </div>
        </div>
      </div>
    </div>

    <!-- Settings Modal -->
    <div id="settingsModal" class="modal hidden">
      <div class="modal-shell">
        <button type="button" class="modal-close-outer" id="closeSettingsModal">✕</button>
        <div class="modal-content">
          <div class="modal-header settings-sticky-head">
            <h3>设置与记忆库</h3>
            <div class="settings-head-actions">
              <button id="btnSaveSettings" type="button" class="btn btn-primary btn-sm">💾 保存设置</button>
              <button id="btnExportBackup" type="button" class="btn btn-secondary btn-sm" title="导出全部设置、自定义全大写词表、优先级排序与艺人记忆库">📤 导出备份</button>
              <button id="btnImportBackup" type="button" class="btn btn-secondary btn-sm" title="导入全量设置与记忆库备份（向下兼容旧版仅艺人映射备份）">📥 导入备份</button>
              <input id="backupImportInput" type="file" accept=".json,application/json" style="display:none;" />
            </div>
          </div>
          <div id="settingsFeedback" class="cache-feedback hidden" style="margin-bottom:10px;"></div>
          <div class="settings-cred-box">
            <h4 class="settings-cred-title">
              <span class="settings-cred-title-left">
                <span>资料访问凭据配置</span>
                <span id="credHelpInfoBtn" class="date-info-icon" tabindex="0" aria-label="资料访问凭据配置说明">i</span>
              </span>
              <span class="settings-cred-links">
                <a href="https://www.discogs.com/settings/developers" target="_blank" rel="noopener">获取 Discogs Token ↗</a>
                <a href="https://developer.spotify.com/dashboard" target="_blank" rel="noopener">获取 Spotify 凭据 ↗</a>
              </span>
            </h4>
            <div class="form-grid">
              <div class="field field-span-all">
                <label>Discogs Personal Access Token</label>
                <div style="display:flex;gap:6px;align-items:center;">
                  <input id="sDiscogsToken" type="password" autocomplete="new-password" data-lpignore="true" data-1p-ignore="true" spellcheck="false" placeholder="粘贴 Discogs Token" style="flex:1;" />
                  <button id="btnToggleDiscogsToken" type="button" class="btn btn-secondary btn-xs" title="显示 / 隐藏 Token">👁</button>
                </div>
              </div>
              <div class="field"><label>Spotify Client ID</label><input id="sSpotifyId" type="text" autocomplete="off" data-lpignore="true" spellcheck="false" placeholder="可选" /></div>
              <div class="field">
                <label>Spotify Client Secret</label>
                <div style="display:flex;gap:6px;align-items:center;">
                  <input id="sSpotifySecret" type="password" autocomplete="new-password" data-lpignore="true" data-1p-ignore="true" spellcheck="false" placeholder="可选" style="flex:1;" />
                  <button id="btnToggleSpotifySecret" type="button" class="btn btn-secondary btn-xs" title="显示 / 隐藏 Client Secret">👁</button>
                </div>
              </div>
            </div>
          </div>
          <div class="form-grid">
            <div class="field"><label>默认曲风</label><select id="sDefaultGenre"></select></div>
            <div class="field"><label>默认语种</label><select id="sDefaultLang"></select></div>
            <div class="field" title="步骤 ④「自动推荐」模式：原图长边÷短边 ≤ 该阈值时自动拉伸 1:1，高于该阈值时自动改用黑/白底留边填充">
              <label>自动推荐封面规范策略的尺寸比例阈值（默认 1.2）</label>
              <input id="sThreshold" type="number" step="0.01" min="1.0" max="2.0" />
            </div>
            <div class="field">
              <label>默认格式规范化规则</label>
              <select id="sDefaultTitleFormat">
                <option value="title_all">① 所有单词首字母大写+保留部分全大写规则（Discogs规范）</option>
                <option value="title_rym">② 部分单词首字母大写+保留部分全大写规则（RYM规范）</option>
                <option value="lower">③ 全部小写</option>
                <option value="upper">④ 全部大写</option>
              </select>
            </div>
            <div class="field">
              <label>跨碟曲序编号方式</label>
              <select id="sTrackNumberMode">
                <option value="per_disc">跨碟重置为 1（推荐，与网易云分碟一致）</option>
                <option value="continuous">跨碟连续递增（如 Disc 2 接续 Disc 1 编号）</option>
              </select>
            </div>
            <div class="field">
              <label>自动填表前匹配度警告阈值（弱规则，可无视）</label>
              <select id="sMatchWarnThreshold">
                <option value="90">低于 90% 警告</option>
                <option value="95">低于 95% 警告（推荐）</option>
                <option value="98">低于 98% 警告</option>
                <option value="100">非 100% 即警告</option>
              </select>
            </div>
            <div class="field field-span-all">
              <label>默认音频导入文件夹（每次点击「导入本地音频文件夹」时自动定位的起始目录）</label>
              <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
                <select id="sDefaultAudioStartIn" style="flex:1;min-width:190px;">
                  <option value="">不指定（使用浏览器默认位置）</option>
                  <option value="music">系统「音乐」文件夹</option>
                  <option value="downloads">系统「下载」文件夹</option>
                  <option value="desktop">系统「桌面」</option>
                  <option value="documents">系统「文档」文件夹</option>
                </select>
                <button id="btnPickDefaultAudioDir" type="button" class="btn btn-secondary btn-sm">📂 绑定自定义文件夹</button>
                <button id="btnClearDefaultAudioDir" type="button" class="btn btn-ghost btn-sm hidden">清除绑定</button>
              </div>
              <div id="defaultAudioDirStatus" class="sub-hint" style="margin:5px 0 0;"></div>
            </div>
          </div>
          <div class="divider"></div>
          <div class="priority-head-row">
            <h4 class="priority-head-title">资料源优先级与可信度排序<span class="priority-head-note">（可拖拽调整顺序，越靠前越优先用于首版、日期补全与来源链接）</span></h4>
            <button id="btnResetPriority" type="button" class="btn btn-ghost btn-xs hidden" style="flex-shrink:0;">↺ 恢复默认</button>
          </div>
          <div id="sourcePriorityList" class="priority-list"></div>
          <div class="divider"></div>
          <div class="label-row" style="margin-bottom:4px;flex-wrap:wrap;gap:8px;">
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
              <h4 class="sub-title" style="margin:0;">格式规范化 · 自定义全大写词表</h4>
              <span id="customUpperWordsCount" class="cache-count-badge">0 个词</span>
            </div>
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
              <button id="btnResetBuiltinUpper" type="button" class="btn btn-ghost btn-xs hidden" style="flex-shrink:0;">↺ 恢复默认</button>
              <button id="btnToggleBuiltinUpper" type="button" class="btn btn-ghost btn-xs">查看内置默认词表 ▾</button>
            </div>
          </div>
          <div class="sub-hint" style="margin-top:0;margin-bottom:8px;">可选，逗号 / 空格 / 换行分隔，作用是在使用 Discogs / RYM 规范化时强制保持全大写，可随全量备份一同导入导出</div>
          <textarea id="sCustomUpperWords" rows="2" placeholder="例如：ABBA YMO DEVO"></textarea>
          <div id="builtinUpperBox" class="builtin-upper-box hidden"></div>
          <div class="divider"></div>
          <div class="label-row" style="margin-bottom:4px;flex-wrap:wrap;gap:8px;">
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
              <h4 class="sub-title" style="margin:0;">已记忆的艺人映射</h4>
              <span id="artistCacheCount" class="cache-count-badge">0 条</span>
            </div>
          </div>
          <div class="sub-hint" style="margin-top:0;margin-bottom:8px;">【按艺人名字典序排列，搜索关键词一律按 Discogs 规则化，映射方式：搜索关键词 → 网易云数据库中艺人名 (ID: XXX)】</div>
          <div id="artistCacheRecentBox" class="cache-recent-box hidden"></div>
          <div class="cache-toolbar">
            <input id="artistCacheSearch" type="search" placeholder="🔍 搜索已记忆的艺人别名、网易云艺人名或 ID" />
          </div>
          <div id="artistCacheList" class="cache-list"></div>
        </div>
      </div>
    </div>

    <!-- Script Update Notice Modal -->
    <div id="updateNoticeModal" class="modal hidden">
      <div class="modal-shell" style="max-width:460px;">
        <button type="button" class="modal-close-outer" id="closeUpdateNoticeModal">✕</button>
        <div class="modal-content">
          <div class="modal-header"><h3 id="updateModalTitle">🎉 发现新版本</h3></div>
          <div id="updateModalBody" style="font-size:13px;color:#334155;line-height:1.6;"></div>
          <div style="margin-top:16px;display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap;">
            <button id="btnLaterUpdate" type="button" class="btn btn-secondary btn-sm">稍后提醒</button>
            <button id="btnUpdateNow" type="button" class="btn btn-primary btn-sm">⬆️ 立即更新</button>
          </div>
        </div>
      </div>
    </div>
  `;

  // =========================================================================
  // 11. Mount Shadow DOM & Wire All Interactive State
  // =========================================================================
  function mountWorkbench() {
    ensureNcmAntiStallHooks();
    const { uiDoc, uiWin } = getUiContext();
    const existing = uiDoc.getElementById("ncm-album-helper-host");
    if (existing) existing.remove();

    const host = uiDoc.createElement("div");
    host.id = "ncm-album-helper-host";
    uiDoc.body.appendChild(host);
    const shadow = host.attachShadow({ mode: "open" });

    const styleEl = uiDoc.createElement("style");
    styleEl.textContent = WORKBENCH_CSS;
    shadow.appendChild(styleEl);

    const wrap = uiDoc.createElement("div");
    wrap.innerHTML = WORKBENCH_HTML;
    shadow.appendChild(wrap);

    const cleanupHost = () => {
      try {
        host.remove();
      } catch (_) {}
    };
    window.addEventListener("pagehide", cleanupHost);
    window.addEventListener("beforeunload", cleanupHost);

    const $ = (id) => shadow.getElementById(id);

    const state = {
      settings: loadSettings(),
      artistCache: loadArtistCache(),
      candidates: [],
      filteredCandidates: [],
      showFilteredCandidates: false,
      hasSearchedMetadata: false,
      platformStatuses: [],
      lastSearchQuery: { album: "", artist: "" },
      selectedCandidateIdx: 0,
      bestMatchModified: false,
      albumArtists: [],
      albumLanguages: [],
      albumGenres: [],
      tracks: [],
      localFiles: [],
      localAudioRev: 0,
      searchSeq: 0,
      localFolderName: "",
      localFolderWarnings: [],
      localProfile: null,
      defaultAudioDirHandle: null,
      lastAutoFilledSearch: { album: "", artist: "" },
      discogsProbeStats: null,
      pendingFolderPickOrigin: "step2",
      hasScannedAudio: false,
      hasReferenceTracklist: false,
      referenceTracklistInfo: null, // { label, candidate, tracks }
      discSmartInfo: null, // { rawDiscCount, keepMultiDisc, appliedMultiDisc, reason, manualAdjusted }
      draggingTrackIdx: -1,
      appliedSwapRecords: [],
      expandedCandTracks: new Set(),
      webCovers: [],
      localCovers: [],
      selectedCover: null,
      processedCover: null,
      coverMode: "auto",
      origAlbumTitle: null,
      formatSourceAlbumTitle: null,
      fmtDone: { album: false, tracks: false, unlinked: false, all: false },
      userActedDuringSearchSeq: 0,
      artistPickerTarget: null,
      artistSearchPage: 1,
      artistSearchTotalPages: 1,
      artistSearchTotal: 0,
      artistSearchToken: 0,
      artistSearchAbort: null,
      artistPrefetchTimer: null,
      artistPrefetchRunning: false,
      artistPrefetchPaused: false,
      pendingAutofillPayload: null,
      pendingAutofillOpts: null,
      lastAutofillPayload: null,
      autofillRunning: false,
      autofillAborted: false,
      autofillProgress: { coverSig: "", albumArtistsSig: "", discs: {} },
      hardBlockScrollTarget: "audio",
      warnScrollTarget: "artists",
      albumLangChineseOpen: false,
      albumLangWarnMsg: "",
      langPickerTarget: null,
      langPickerTab: "all",
      langPickerTemp: [],
      langPickerWarnMsg: "",
      subtitlePresetKind: null,
      trackGenreTargetIdx: null,
      trackGenreTemp: [],
      settingsPriorityDraft: [...DEFAULT_SOURCE_PRIORITY],
      settingsDisabledBuiltinUpperDraft: [],
      dateResolutionNote: "",
      companyResolutionNote: "",
      autofillLogs: [],
    };

    function autoResize(el) {
      if (!el) return;
      el.style.height = "auto";
      el.style.height = `${Math.max(el.scrollHeight, 34)}px`;
    }

    const CARET_SVG_HTML = `<span class="picker-caret" aria-hidden="true"><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="5 8 10 13 15 8"></polyline></svg></span>`;

    function hideFloatingTip() {
      const tip = $("wbFloatingTip");
      if (tip) tip.classList.add("hidden");
    }

    let coverFloatHoverToken = 0;
    let coverFloatSource = null;
    function hideCoverFloatPreview() {
      coverFloatHoverToken += 1;
      coverFloatSource = null;
      const box = $("wbCoverFloatPreview");
      if (box) {
        box.classList.add("hidden");
        box.classList.remove("is-anchored");
        box.style.left = "";
        box.style.top = "";
        box.style.maxWidth = "";
        box.innerHTML = "";
      }
    }

    function showCoverFloatPreview(anchorEl, coverUrl, coverLabel, opts = {}) {
      const box = $("wbCoverFloatPreview");
      const coverObj = (opts && opts.coverObj) || null;
      const initialSrc = (coverObj && (coverObj.preview_url || coverObj.url)) || coverUrl || "";
      if (!box || !initialSrc) return;
      const myHover = ++coverFloatHoverToken;
      coverFloatSource = (opts && opts.source) || "candidate";
      const anchorMode = (opts && opts.anchorMode) || "center";
      const cached =
        coverObj ||
        (coverUrl && (state.webCovers || []).find((wc) => wc && wc.url === coverUrl)) ||
        null;
      const positionBox = () => {
        if (myHover !== coverFloatHoverToken) return;
        if (anchorMode === "side" && anchorEl) {
          const vw = uiWin.innerWidth || window.innerWidth || 1280;
          const vh = uiWin.innerHeight || window.innerHeight || 800;
          const aRect = anchorEl.getBoundingClientRect();
          const initPos = computeCoverFloatSidePos(aRect, 560, 560, vw, vh);
          box.classList.add("is-anchored");
          box.style.maxWidth = `${initPos.maxWidth}px`;
          const bRect = box.getBoundingClientRect();
          const bW = bRect.width || Math.min(360, initPos.maxWidth);
          const bH = bRect.height || 300;
          const finalPos = computeCoverFloatSidePos(aRect, bW, bH, vw, vh);
          box.style.maxWidth = `${finalPos.maxWidth}px`;
          box.style.left = `${finalPos.left}px`;
          box.style.top = `${finalPos.top}px`;
        } else {
          box.classList.remove("is-anchored");
          box.style.left = "";
          box.style.top = "";
          box.style.maxWidth = "";
        }
      };
      const renderPopup = (src, dimsText) => {
        if (myHover !== coverFloatHoverToken) return;
        const cap = [coverLabel || "专辑封面", dimsText || ""].filter(Boolean).join(" · ");
        box.innerHTML = `
          <div class="cover-float-img-box">
            <img src="${escapeHtml(src)}" referrerpolicy="no-referrer" alt="封面预览" />
          </div>
          <div class="cover-float-cap">${escapeHtml(cap)}</div>`;
        box.classList.remove("hidden");
        positionBox();
        const imgEl = box.querySelector("img");
        if (imgEl && anchorMode === "side") {
          imgEl.addEventListener("load", positionBox, { once: true });
        }
      };
      const hasKnownDims = Boolean(cached && cached.width && cached.height);
      const canFetchRemote = Boolean((cached && cached.url) || (!coverObj && coverUrl && /^https?:\/\//i.test(coverUrl)));
      const initDims = hasKnownDims
        ? formatCoverFloatDims(cached.width, cached.height, cached.ratio)
        : (canFetchRemote ? "加载尺寸中..." : "");
      renderPopup((cached && cached.preview_url) || initialSrc, initDims);
      if (canFetchRemote && (!cached || !cached.preview_url)) {
        const remoteUrl = (cached && cached.url) || coverUrl;
        const targetCov = cached || { url: remoteUrl, blob: null, preview_url: null, width: null, height: null, ratio: null };
        fetchRemoteCoverBlob(targetCov)
          .then(() => {
            if (myHover !== coverFloatHoverToken) return;
            const dims = formatCoverFloatDims(targetCov.width, targetCov.height, targetCov.ratio);
            renderPopup(targetCov.preview_url || remoteUrl, dims);
            if (cached && state.webCovers.includes(cached)) renderCoverPool();
          })
          .catch(() => {});
      }
    }

    function bindCoverHoverBadges(rootEl) {
      if (!rootEl) return;
      rootEl.querySelectorAll(".cand-cover-badge[data-cover-url]").forEach((badge) => {
        const url = badge.dataset.coverUrl || "";
        const label = badge.dataset.coverLabel || "";
        if (!url) return;
        badge.addEventListener("mouseenter", () => showCoverFloatPreview(badge, url, label));
        badge.addEventListener("mouseleave", hideCoverFloatPreview);
        badge.addEventListener("focus", () => showCoverFloatPreview(badge, url, label));
        badge.addEventListener("blur", hideCoverFloatPreview);
      });
    }

    function setSearchProgress(pct, phase = "running") {
      const wrap = $("searchProgressWrap");
      const bar = $("searchProgressBar");
      const pctEl = $("searchProgressPct");
      if (!wrap || !bar || !pctEl) return;
      const clamped = Math.max(0, Math.min(100, Math.round(Number(pct) || 0)));
      wrap.classList.remove("hidden");
      bar.style.width = `${clamped}%`;
      bar.classList.toggle("running", phase === "running");
      bar.classList.toggle("done", phase === "done");
      pctEl.classList.toggle("done", phase === "done");
      pctEl.textContent = `${clamped}%`;
    }

    function hideSearchProgress() {
      const wrap = $("searchProgressWrap");
      const bar = $("searchProgressBar");
      const pctEl = $("searchProgressPct");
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

    function hideTrackTitleMenu() {
      const menu = $("wbTrackTitleMenu");
      if (menu) {
        menu.classList.add("hidden");
        menu.innerHTML = "";
        delete menu.dataset.openTrackIdx;
      }
    }

    function openTrackTitleMenu(anchorEl, trackIdx, refTitle, localTitle) {
      const menu = $("wbTrackTitleMenu");
      const trk = state.tracks[trackIdx];
      if (!menu || !anchorEl || !trk) return;
      if (!menu.classList.contains("hidden") && menu.dataset.openTrackIdx === String(trackIdx)) {
        hideTrackTitleMenu();
        return;
      }
      const cur = String(trk.title || "").trim();
      const opts = [
        { kind: "ref", label: "① 官方资料曲目名", value: refTitle },
        { kind: "local", label: "② 本地文件名（已格式化）", value: localTitle },
      ].filter((o) => o.value);
      menu.dataset.openTrackIdx = String(trackIdx);
      menu.innerHTML = opts
        .map((o) => {
          const active = cur === o.value;
          return `<button type="button" class="track-title-opt${active ? " active" : ""}" data-tt-kind="${o.kind}">
            <span class="track-title-opt-head"><span>${escapeHtml(o.label)}</span><span>${active ? "✓ 当前" : ""}</span></span>
            <span class="track-title-opt-val">${escapeHtml(o.value)}</span>
          </button>`;
        })
        .join("");
      menu.querySelectorAll("button[data-tt-kind]").forEach((btn) => {
        btn.addEventListener("click", (ev) => {
          ev.stopPropagation();
          const chosen = opts.find((o) => o.kind === btn.dataset.ttKind);
          hideTrackTitleMenu();
          if (!chosen) return;
          trk.title = chosen.value;
          trk._orig_title = chosen.value;
          syncBestMatchBannerFromState();
          renderTracks();
        });
      });
      menu.classList.remove("hidden");
      const rect = anchorEl.getBoundingClientRect();
      const menuRect = menu.getBoundingClientRect();
      const vw = uiWin.innerWidth || window.innerWidth || 1280;
      const vh = uiWin.innerHeight || window.innerHeight || 800;
      let left = rect.left;
      if (left + menuRect.width > vw - 10) left = Math.max(10, rect.right - menuRect.width);
      let top = rect.bottom + 4;
      if (top + menuRect.height > vh - 10) {
        top = Math.max(10, rect.top - menuRect.height - 4);
      }
      menu.style.left = `${Math.round(left)}px`;
      menu.style.top = `${Math.round(top)}px`;
    }

    function showFloatingTipFor(anchorEl, htmlContent, opts = {}) {
      const tip = $("wbFloatingTip");
      if (!tip || !anchorEl || !htmlContent) return;
      tip.classList.toggle("wide", !!(opts && opts.wide));
      tip.innerHTML = htmlContent;
      tip.classList.remove("hidden");
      const rect = anchorEl.getBoundingClientRect();
      const tipRect = tip.getBoundingClientRect();
      const vw = uiWin.innerWidth || window.innerWidth || 1280;
      const vh = uiWin.innerHeight || window.innerHeight || 800;
      let left = rect.right - tipRect.width;
      if (left < 10) left = Math.max(10, Math.min(rect.left, vw - tipRect.width - 10));
      if (left + tipRect.width > vw - 10) left = Math.max(10, vw - tipRect.width - 10);
      // Show above if plenty of room, otherwise flip smoothly below so top rows NEVER get clipped!
      let top = rect.top - tipRect.height - 8;
      if (top < 12) {
        top = rect.bottom + 8;
      }
      if (top + tipRect.height > vh - 10) {
        top = Math.max(10, vh - tipRect.height - 10);
      }
      tip.style.left = `${Math.round(left)}px`;
      tip.style.top = `${Math.round(top)}px`;
    }

    function bindFloatingTips(rootEl) {
      if (!rootEl) return;
      rootEl.querySelectorAll(".tooltip-wrap").forEach((wrap) => {
        const box = wrap.querySelector(".tooltip-box");
        if (!box) return;
        const html = box.innerHTML;
        wrap.addEventListener("mouseenter", () => showFloatingTipFor(wrap, html));
        wrap.addEventListener("mouseleave", hideFloatingTip);
      });
    }

    function updateDateResolutionInfo(dr) {
      const btn = $("dateResolutionInfoBtn");
      if (!btn) return;
      if (dr && dr.is_completed && dr.note) {
        state.dateResolutionNote = `<div><strong>📅 发行日期补齐规则</strong></div><div style="margin-top:3px;">推算结果：<strong>${escapeHtml(dr.final_date || "未知")}</strong></div><div style="margin-top:2px;">${escapeHtml(dr.note)}</div>`;
        btn.classList.remove("hidden");
      } else {
        state.dateResolutionNote = "";
        btn.classList.add("hidden");
        hideFloatingTip();
      }
    }

    function updateCompanyResolutionInfo(lr) {
      const btn = $("companyResolutionInfoBtn");
      if (!btn) return;
      if (lr && (lr.upgraded || lr.lowTrust) && lr.note) {
        const heading = lr.lowTrust ? "⚠️ 发行公司可信度提醒" : "🏷 发行公司跨平台优先选用";
        state.companyResolutionNote = `<div><strong>${heading}</strong></div><div style="margin-top:3px;">当前采用：<strong>${escapeHtml(lr.final_label || "未填写")}</strong></div><div style="margin-top:2px;">${escapeHtml(lr.note)}</div>`;
        btn.classList.toggle("warn", !!lr.lowTrust);
        btn.classList.remove("hidden");
      } else {
        state.companyResolutionNote = "";
        btn.classList.remove("warn");
        btn.classList.add("hidden");
        hideFloatingTip();
      }
    }

    function populateSettingsDefaultGenreSelect(selectedGenre) {
      const sel = $("sDefaultGenre");
      if (!sel) return;
      const val = selectedGenre === "" ? "" : NCM_GENRES.includes(selectedGenre) ? selectedGenre : "";
      sel.innerHTML =
        `<option value="">（不选择默认选项）</option>` +
        NCM_GENRES.map((v) => `<option value="${escapeHtml(v)}">${escapeHtml(v)}</option>`).join("");
      sel.value = val;
    }

    function populateSelect(sel, items) {
      sel.innerHTML = items.map((v) => `<option value="${escapeHtml(v)}">${escapeHtml(v)}</option>`).join("");
    }

    function bindArtistFromCache(name) {
      const clean = String(name || "").trim();
      const cached = state.artistCache[clean.toLowerCase()];
      if (cached) {
        return { name: clean, ncm_id: cached.ncm_id, ncm_name: cached.ncm_name, unlinked: false };
      }
      return { name: clean, ncm_id: null, ncm_name: null, unlinked: true };
    }

    // --- Album Genres ---
    function renderAlbumGenrePicker() {
      const disp = $("albumGenreDisplay");
      const dd = $("albumGenreDropdown");
      const lbl = $("albumGenreLabel");
      if (state.albumGenres.length > MAX_NCM_GENRES) {
        state.albumGenres = state.albumGenres.slice(0, MAX_NCM_GENRES);
      }
      const count = state.albumGenres.length;
      const isFull = count >= MAX_NCM_GENRES;
      if (lbl) lbl.textContent = `曲风（最多选 ${MAX_NCM_GENRES} 个 · 已选 ${count}/${MAX_NCM_GENRES}）`;

      if (!count) {
        disp.innerHTML = `<span class="genre-placeholder">点击选择曲风（最多选 ${MAX_NCM_GENRES} 个）...</span>${CARET_SVG_HTML}`;
      } else {
        const chipsHtml = state.albumGenres
          .map((g) => `<span class="genre-tag">${escapeHtml(g)}<button type="button" data-rm="${escapeHtml(g)}">✕</button></span>`)
          .join("");
        disp.innerHTML = `<span class="genre-display-tags">${chipsHtml}</span>${CARET_SVG_HTML}`;
        disp.querySelectorAll("button[data-rm]").forEach((btn) => {
          btn.addEventListener("click", (e) => {
            e.stopPropagation();
            state.albumGenres = state.albumGenres.filter((x) => x !== btn.dataset.rm);
            renderAlbumGenrePicker();
            renderTracks();
          });
        });
      }
      const statusHtml = `<div class="genre-limit-bar${isFull ? " full" : ""}"><span>${
        isFull
          ? `已达网易云上限 ${count}/${MAX_NCM_GENRES}，请先取消已选项`
          : `已选 ${count}/${MAX_NCM_GENRES}（还可再选 ${MAX_NCM_GENRES - count} 个）`
      }</span></div>`;
      dd.innerHTML =
        statusHtml +
        NCM_GENRES.map((g) => {
          const sel = state.albumGenres.includes(g);
          const dis = !sel && isFull;
          return `<button type="button" class="genre-opt ${sel ? "selected" : ""}" data-g="${escapeHtml(g)}" ${
            dis ? `disabled title="网易云最多只支持 ${MAX_NCM_GENRES} 个曲风，请先取消已选项"` : ""
          }>${escapeHtml(g)}</button>`;
        }).join("");
      dd.querySelectorAll("button[data-g]").forEach((btn) => {
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          const g = btn.dataset.g;
          const res = toggleGenreSelection(state.albumGenres, g, MAX_NCM_GENRES);
          if (res.blocked) return;
          state.albumGenres = res.list;
          renderAlbumGenrePicker();
          renderTracks();
        });
      });
    }

    // --- Multi-Select Language Pickers (15 Common + Dedicated 华语 Secondary Sub-Panel + 222 Official NCM Modal) ---
    function setAlbumLanguages(langs) {
      state.albumLanguages = normalizeLanguageList(langs, []);
      $("fLanguage").value = state.albumLanguages.join(",");
      state.albumLangWarnMsg = "";
      renderAlbumLangPicker();
      renderTracks();
    }

    function populateSettingsDefaultLangSelect(selectedLang) {
      const sel = $("sDefaultLang");
      if (!sel) return;
      const val = selectedLang === "" ? "" : isValidNcmLanguage(selectedLang) ? String(selectedLang).trim() : "";
      const opts = [`<option value="">（不选择默认选项）</option>`].concat(
        NCM_LANGUAGES.map((l) => `<option value="${escapeHtml(l)}">${escapeHtml(l)}</option>`)
      );
      if (val && !NCM_LANGUAGES.includes(val)) {
        const tag = NCM_CHINESE_SUB_SET.has(val) ? "（华语二级）" : "（小语种）";
        opts.push(`<option value="${escapeHtml(val)}">${escapeHtml(val)}${tag}</option>`);
      }
      opts.push(`<option value="__MORE_LANG__">🌐 更多语种 / 华语二级…</option>`);
      sel.innerHTML = opts.join("");
      sel.value = val;
    }

    function renderAlbumLangPicker() {
      const curList = normalizeLanguageList(state.albumLanguages, []);
      state.albumLanguages = curList;
      $("fLanguage").value = curList.join(",");

      const disp = $("albumLangDisplay");
      const mainPane = $("albumLangMainPane");
      const cnPane = $("albumLangChinesePane");
      const cnGrid = $("albumLangChineseGrid");
      if (!disp || !mainPane || !cnPane || !cnGrid) return;

      const hasCnSub = curList.some((x) => NCM_CHINESE_SUB_SET.has(x));
      const activeEx = curList.find((x) => NCM_EXCLUSIVE_LANGUAGES.has(x));

      if (!curList.length) {
        disp.innerHTML = `<span class="genre-placeholder">点击选择语种（可多选）...</span>${CARET_SVG_HTML}`;
      } else {
        const chipsHtml = curList
          .map((lang) => {
            const isEx = NCM_EXCLUSIVE_LANGUAGES.has(lang);
            const subTag = NCM_CHINESE_SUB_SET.has(lang) ? " (华语)" : "";
            return `<span class="lang-chip${isEx ? " exclusive" : ""}">${escapeHtml(lang)}${subTag}<button type="button" data-rm-lang="${escapeHtml(lang)}">✕</button></span>`;
          })
          .join("");
        disp.innerHTML = `<span class="lang-display-tags">${chipsHtml}</span>${CARET_SVG_HTML}`;
        disp.querySelectorAll("button[data-rm-lang]").forEach((btn) => {
          btn.addEventListener("click", (e) => {
            e.stopPropagation();
            state.albumLanguages = state.albumLanguages.filter((x) => x !== btn.dataset.rmLang);
            state.albumLangWarnMsg = "";
            renderAlbumLangPicker();
            renderTracks();
          });
        });
      }

      const handleAlbumLangToggle = (lang) => {
        const res = toggleLanguageSelection(state.albumLanguages, lang);
        if (res.blocked) {
          state.albumLangWarnMsg = res.reason;
          renderAlbumLangPicker();
          return;
        }
        state.albumLanguages = res.list;
        state.albumLangWarnMsg = "";
        renderAlbumLangPicker();
        renderTracks();
      };

      mainPane.innerHTML = "";
      const ruleEl = document.createElement("div");
      ruleEl.className = `lang-rule-hint${state.albumLangWarnMsg ? " warn" : ""}`;
      if (state.albumLangWarnMsg) {
        ruleEl.textContent = `⚠️ ${state.albumLangWarnMsg}`;
      } else if (activeEx) {
        ruleEl.textContent = `已选「${activeEx}」（仅可单独存在，取消后可多选其他语种）`;
      } else {
        ruleEl.textContent = "可多选，「纯音乐/未知/其他」三者仅可单选";
      }
      mainPane.appendChild(ruleEl);

      NCM_LANGUAGES.forEach((lang) => {
        const row = document.createElement("div");
        row.className = "lang-row";
        const isSel = curList.includes(lang);
        const isLocked = isLanguageLockedByExclusive(curList, lang);
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `lang-opt-btn${isSel ? " selected" : ""}${isLocked ? " exclusive-locked" : ""}`;
        btn.textContent = isSel ? `✓ ${lang}` : lang;
        if (isLocked) btn.title = "纯音乐 / 未知 / 其他只能单独存在，不可与其他语种同时勾选";
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          handleAlbumLangToggle(lang);
        });
        row.appendChild(btn);

        if (lang === "华语") {
          const toggle = document.createElement("button");
          toggle.type = "button";
          toggle.className = `lang-sub-toggle${state.albumLangChineseOpen || hasCnSub ? " open" : ""}`;
          toggle.textContent = state.albumLangChineseOpen ? "收起 ◂" : "二级 ▸";
          toggle.title = "展开或收起华语下的 23 个二级语种 / 方言";
          toggle.addEventListener("click", (e) => {
            e.stopPropagation();
            state.albumLangChineseOpen = !state.albumLangChineseOpen;
            renderAlbumLangPicker();
          });
          row.appendChild(toggle);
        }
        mainPane.appendChild(row);
      });

      const moreBtn = document.createElement("button");
      moreBtn.type = "button";
      moreBtn.className = "lang-more-btn";
      moreBtn.textContent = `🌐 更多网易云语种 (${NCM_OTHER_LANGUAGES.length})…`;
      moreBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        state.albumLangChineseOpen = false;
        $("albumLangPopover").classList.add("hidden");
        openLangPickerModal({ type: "album" }, "other");
      });
      mainPane.appendChild(moreBtn);

      cnPane.classList.toggle("hidden", !state.albumLangChineseOpen);
      cnGrid.innerHTML = NCM_CHINESE_SUB_LANGUAGES.map((sub) => {
        const isSel = curList.includes(sub);
        const isLocked = isLanguageLockedByExclusive(curList, sub);
        return `<button type="button" class="genre-opt${isSel ? " selected" : ""}${isLocked ? " exclusive-locked" : ""}" data-sub-lang="${escapeHtml(sub)}"${
          isLocked ? ' title="纯音乐 / 未知 / 其他只能单独存在，不可与其他语种同时勾选"' : ""
        }>${escapeHtml(sub)}</button>`;
      }).join("");
      cnGrid.querySelectorAll("button[data-sub-lang]").forEach((b) => {
        b.addEventListener("click", (e) => {
          e.stopPropagation();
          handleAlbumLangToggle(b.dataset.subLang);
        });
      });
    }

    function openLangPickerModal(target, initialTab = "all") {
      state.langPickerTarget = target;
      state.langPickerTab = initialTab;
      state.langPickerWarnMsg = "";
      const isSingle = target.type === "settings";
      if (target.type === "album") {
        state.langPickerTemp = [...state.albumLanguages];
        $("langPickerModalTitle").textContent = "选择专辑语种（支持多选 · 网易云官方 222 项）";
      } else if (target.type === "track") {
        const t = state.tracks[target.trackIndex];
        const cur = t && t.languages && t.languages.length ? t.languages : state.albumLanguages;
        state.langPickerTemp = [...cur];
        $("langPickerModalTitle").textContent = `单曲语种：${(t && t.title) || `第 ${target.trackIndex + 1} 首`}（支持多选）`;
      } else {
        const cur = $("sDefaultLang").value;
        state.langPickerTemp = isValidNcmLanguage(cur) ? [cur] : ["纯音乐"];
        $("langPickerModalTitle").textContent = "选择默认语种（网易云官方 222 项）";
      }

      $("langPickerSelectedBar").classList.toggle("hidden", isSingle);
      $("langPickerFooter").classList.toggle("hidden", isSingle);
      $("btnLangPickerInherit").classList.toggle("hidden", target.type !== "track");
      $("langPickerSearch").value = "";
      renderLangPickerGrid();
      $("langPickerModal").classList.remove("hidden");
      setTimeout(() => $("langPickerSearch").focus(), 40);
    }

    function renderLangPickerGrid() {
      const target = state.langPickerTarget;
      const isSingle = target && target.type === "settings";
      const q = $("langPickerSearch").value.trim();
      const tab = q ? "all" : state.langPickerTab;
      $("langPickerTabs")
        .querySelectorAll("button[data-lang-tab]")
        .forEach((btn) => {
          btn.classList.toggle("btn-active", btn.dataset.langTab === tab);
        });

      const curList = state.langPickerTemp || [];
      const activeEx = curList.find((x) => NCM_EXCLUSIVE_LANGUAGES.has(x));

      const inheritBar = $("langPickerInheritBar");
      if (inheritBar) {
        if (target && target.type === "track" && state.albumLanguages.length) {
          inheritBar.classList.remove("hidden");
          inheritBar.innerHTML = `
            <div class="album-inherit-head">
              <span>📦 专辑已选语种（点选保留其中单个 / 多个，或下方自选其他）：</span>
              <div style="display:flex;gap:4px;">
                <button type="button" class="btn btn-secondary btn-xs" data-li-act="all">全选继承</button>
                <button type="button" class="btn btn-secondary btn-xs" data-li-act="clear">清空重选</button>
              </div>
            </div>
            <div class="album-inherit-pills">
              ${state.albumLanguages
                .map((lang) => {
                  const active = curList.includes(lang);
                  const locked = isLanguageLockedByExclusive(curList, lang);
                  return `<button type="button" class="inherit-pill${active ? " active" : ""}${locked ? " exclusive-locked" : ""}" data-li-val="${escapeHtml(lang)}">${active ? "✓" : "+"} ${escapeHtml(lang)}</button>`;
                })
                .join("")}
            </div>`;
          inheritBar.querySelector("[data-li-act='all']").addEventListener("click", () => {
            state.langPickerTemp = [...state.albumLanguages];
            state.langPickerWarnMsg = "";
            renderLangPickerGrid();
          });
          inheritBar.querySelector("[data-li-act='clear']").addEventListener("click", () => {
            state.langPickerTemp = [];
            state.langPickerWarnMsg = "";
            renderLangPickerGrid();
          });
          inheritBar.querySelectorAll("button[data-li-val]").forEach((btn) => {
            btn.addEventListener("click", () => {
              const res = toggleLanguageSelection(state.langPickerTemp, btn.dataset.liVal);
              if (res.blocked) {
                state.langPickerWarnMsg = res.reason;
                renderLangPickerGrid();
                return;
              }
              state.langPickerTemp = res.list;
              state.langPickerWarnMsg = "";
              renderLangPickerGrid();
            });
          });
        } else {
          inheritBar.classList.add("hidden");
          inheritBar.innerHTML = "";
        }
      }

      const selBar = $("langPickerSelectedBar");
      if (!isSingle && selBar) {
        if (!curList.length) {
          selBar.innerHTML = `<span style="color:#94a3b8;">尚未选择语种（请从下方点击勾选）</span>`;
        } else {
          selBar.innerHTML =
            `<span style="color:#64748b;font-weight:600;">已选：</span>` +
            curList
              .map((lang) => {
                const isEx = NCM_EXCLUSIVE_LANGUAGES.has(lang);
                return `<span class="lang-chip${isEx ? " exclusive" : ""}">${escapeHtml(lang)}<button type="button" data-rm-mlang="${escapeHtml(lang)}">✕</button></span>`;
              })
              .join("");
          selBar.querySelectorAll("button[data-rm-mlang]").forEach((btn) => {
            btn.addEventListener("click", () => {
              state.langPickerTemp = state.langPickerTemp.filter((x) => x !== btn.dataset.rmMlang);
              state.langPickerWarnMsg = "";
              renderLangPickerGrid();
            });
          });
        }
      }

      const ruleEl = $("langPickerRuleHint");
      if (ruleEl) {
        ruleEl.classList.toggle("warn", !!state.langPickerWarnMsg);
        if (isSingle) {
          ruleEl.textContent = "点击下方任意语种即可设为默认语种。";
        } else if (state.langPickerWarnMsg) {
          ruleEl.textContent = `⚠️ ${state.langPickerWarnMsg}`;
        } else if (activeEx) {
          ruleEl.textContent = `当前已选「${activeEx}」（只能单独存在，其余语种已置灰；先取消「${activeEx}」后可多选其他语种）。`;
        } else if (curList.length) {
          ruleEl.textContent = "可继续多选其他语种；「纯音乐 / 未知 / 其他」已置灰（不可与其他语种同时勾选）。";
        } else {
          ruleEl.textContent = "支持多选；「纯音乐 / 未知 / 其他」只能单独存在，不可与其他语种同时勾选。";
        }
      }

      const items = filterNcmLanguages(q, tab);
      const grid = $("langPickerGrid");
      if (!items.length) {
        grid.innerHTML = `<div class="empty-cell" style="grid-column:1/-1;">未在网易云官方语种库中找到匹配 “${escapeHtml(q)}” 的语种</div>`;
        return;
      }
      grid.innerHTML = items
        .map((lang) => {
          const sel = curList.includes(lang);
          const locked = !isSingle && isLanguageLockedByExclusive(curList, lang);
          const hint = locked
            ? ` title="纯音乐 / 未知 / 其他只能单独存在，不可与其他语种同时勾选"`
            : NCM_CHINESE_SUB_SET.has(lang)
            ? ` title="华语二级语种"`
            : "";
          return `<button type="button" class="genre-opt${sel ? " selected" : ""}${locked ? " exclusive-locked" : ""}" data-pick-lang="${escapeHtml(lang)}"${hint}>${escapeHtml(lang)}</button>`;
        })
        .join("");
      grid.querySelectorAll("button[data-pick-lang]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const picked = btn.dataset.pickLang;
          if (!target) return;
          if (isSingle) {
            $("langPickerModal").classList.add("hidden");
            populateSettingsDefaultLangSelect(picked);
            return;
          }
          const res = toggleLanguageSelection(state.langPickerTemp, picked);
          if (res.blocked) {
            state.langPickerWarnMsg = res.reason;
            renderLangPickerGrid();
            return;
          }
          state.langPickerTemp = res.list;
          state.langPickerWarnMsg = "";
          renderLangPickerGrid();
        });
      });
    }

    // --- Various Artists State ---
    function applyVariousArtistsState(isVA) {
      $("fIsVA").checked = !!isVA;
      $("newArtistInput").disabled = !!isVA;
      $("btnAddArtist").disabled = !!isVA;
      $("vaLockedHint").classList.toggle("hidden", !isVA);
      if (isVA) {
        state.albumArtists = [{ name: "Various Artists", ncm_id: VA_NCM_ID, ncm_name: "Various Artists", unlinked: false }];
        state.tracks.forEach((t) => { t.inherit_album_artists = false; });
      } else {
        state.tracks.forEach((t) => {
          if (t.inherit_album_artists === false && !(t.artists && t.artists.length)) t.inherit_album_artists = true;
        });
      }
      renderAlbumArtists();
      renderTracks();
    }

    function renderAlbumArtists() {
      const wrap = $("albumArtistsList");
      const isVA = $("fIsVA").checked;
      wrap.innerHTML = "";
      if (!state.albumArtists.length) {
        wrap.innerHTML = `<span style="font-size:12px;color:#94a3b8;">暂未添加专辑艺人，请在上方输入框检索并添加</span>`;
        syncBestMatchBannerFromState();
        refreshFormatNormCard();
        return;
      }
      state.albumArtists.forEach((a, idx) => {
        const chip = document.createElement("span");
        const isLinked = !!a.ncm_id && !a.unlinked;
        chip.className = `artist-chip ${isVA ? "locked" : isLinked ? "bound" : "unlinked"}`;
        const statusBadge = isLinked
          ? `<span class="artist-status-tag">已关联艺人链接 · ID: ${escapeHtml(a.ncm_id)}</span>`
          : `<span class="artist-status-tag">⚠️ 未关联艺人链接</span>`;
        const displayName = a.ncm_name && a.ncm_name !== a.name ? `${a.name} → ${a.ncm_name}` : a.name;
        if (isVA) {
          chip.innerHTML = `<span><strong>${escapeHtml(displayName)}</strong></span>${statusBadge}<span>🔒</span>`;
        } else {
          const searchBtnText = isLinked ? "🔍 重新检索并关联" : "🔍 检索并关联";
          const searchBtnTitle = isLinked ? "重新检索并关联网易云艺人" : "检索并关联网易云艺人";
          chip.innerHTML = `<span><strong>${escapeHtml(displayName)}</strong></span>${statusBadge}<button type="button" class="chip-action-pill" title="${searchBtnTitle}">${searchBtnText}</button><button type="button" class="chip-btn" title="移除">✕</button>`;
          const btns = chip.querySelectorAll("button");
          btns[0].addEventListener("click", () => openArtistPicker({ type: "edit-album", index: idx }, a.name));
          btns[1].addEventListener("click", () => {
            state.albumArtists.splice(idx, 1);
            renderAlbumArtists();
          });
        }
        wrap.appendChild(chip);
      });
      syncBestMatchBannerFromState();
      refreshFormatNormCard();
    }

    // --- Unified Format Normalization & Punctuation Detection Card ---
    function isUnlinkedArtistObj(a) {
      if (!a || !String(a.name || "").trim()) return false;
      if (String(a.ncm_id || "") === VA_NCM_ID) return false;
      return !a.ncm_id || !!a.unlinked;
    }

    function collectUnlinkedArtistRefs() {
      const refs = [];
      const isVA = $("fIsVA") && $("fIsVA").checked;
      if (!isVA) {
        (state.albumArtists || []).forEach((a) => {
          if (isUnlinkedArtistObj(a)) refs.push({ obj: a, scope: "album" });
        });
      }
      (state.tracks || []).forEach((t) => {
        (t && t.artists ? t.artists : []).forEach((a) => {
          if (isUnlinkedArtistObj(a)) refs.push({ obj: a, scope: "track" });
        });
      });
      return refs;
    }

    function syncFormatRestoreRow() {
      const row = $("formatRestoreRow");
      if (!row) return;
      const bAlb = $("btnRestoreOrigAlbumTitle");
      const bTrk = $("btnRestoreOrigTitles");
      const bArt = $("btnRestoreOrigUnlinkedArtists");
      const anyVisible =
        (bAlb && !bAlb.classList.contains("hidden")) ||
        (bTrk && !bTrk.classList.contains("hidden")) ||
        (bArt && !bArt.classList.contains("hidden"));
      row.classList.toggle("hidden", !anyVisible);
    }

    function formatScopePhrase(info) {
      const parts = [];
      if (info.albumAffected) parts.push("专辑名");
      if (info.trackCount > 0) parts.push(`${info.trackCount} 首曲目`);
      if (info.artistCount > 0) parts.push(`${info.artistCount} 位未关联艺人`);
      return parts.join("、");
    }

    function applyPunctuationFix(direction) {
      const fixFn = (raw) => {
        let s = String(raw || "");
        if (direction === "to_half" || direction === "both") s = convertWesternFullwidthPunctuation(s);
        if (direction === "to_full" || direction === "both") s = convertCjkHalfwidthPunctuation(s);
        return s;
      };

      let albumChanged = false;
      let tracksChanged = false;
      let artistsChanged = false;

      const curAlbum = $("fTitle") ? $("fTitle").value : "";
      if (curAlbum.trim()) {
        const nextAlbum = fixFn(curAlbum);
        if (nextAlbum !== curAlbum) {
          if (state.origAlbumTitle === null) state.origAlbumTitle = curAlbum;
          const prevSrc = state.formatSourceAlbumTitle !== null ? state.formatSourceAlbumTitle : state.origAlbumTitle;
          state.formatSourceAlbumTitle = fixFn(prevSrc);
          $("fTitle").value = nextAlbum;
          autoResize($("fTitle"));
          $("btnRestoreOrigAlbumTitle").classList.remove("hidden");
          albumChanged = true;
        }
      }

      (state.tracks || []).forEach((t) => {
        if (!t || typeof t.title !== "string" || !t.title.trim()) return;
        const nextT = fixFn(t.title);
        if (nextT !== t.title) {
          if (typeof t._orig_title !== "string") t._orig_title = t.title;
          const prevSrc = typeof t._format_source_title === "string" ? t._format_source_title : t._orig_title;
          t._format_source_title = fixFn(prevSrc);
          t.title = nextT;
          tracksChanged = true;
        }
      });

      const unlinkedRefs = collectUnlinkedArtistRefs();
      unlinkedRefs.forEach(({ obj }) => {
        const curName = String(obj.name || "");
        const nextName = fixFn(curName);
        if (nextName !== curName) {
          if (typeof obj._orig_name !== "string") obj._orig_name = curName;
          const prevSrc = typeof obj._format_source_name === "string" ? obj._format_source_name : obj._orig_name;
          obj._format_source_name = fixFn(prevSrc);
          obj.name = nextName;
          artistsChanged = true;
        }
      });

      if (tracksChanged) $("btnRestoreOrigTitles").classList.remove("hidden");
      if (artistsChanged) $("btnRestoreOrigUnlinkedArtists").classList.remove("hidden");
      if (albumChanged || tracksChanged || artistsChanged) markBestMatchModified();
      if (artistsChanged) renderAlbumArtists();
      if (tracksChanged || artistsChanged) renderTracks();
      else refreshFormatNormCard();
    }

    function resetFmtDone(scope = "all") {
      if (!state.fmtDone) state.fmtDone = { album: false, tracks: false, unlinked: false, all: false };
      if (scope === "all") {
        state.fmtDone.album = false;
        state.fmtDone.tracks = false;
        state.fmtDone.unlinked = false;
        state.fmtDone.all = false;
      } else {
        state.fmtDone[scope] = false;
        state.fmtDone.all = false;
      }
    }

    function refreshFormatNormCard() {
      const btnAlb = $("btnFormatAlbumTitle");
      const btnTrk = $("btnApplyTitleFormat");
      const btnArt = $("btnFormatUnlinkedArtists");
      const btnAll = $("btnFormatAllTitles");
      const btnRestoreArt = $("btnRestoreOrigUnlinkedArtists");
      const unlinkedRefs = collectUnlinkedArtistRefs();
      const hasAlb = !!($("fTitle") && $("fTitle").value.trim());
      const hasTrk = (state.tracks || []).length > 0;
      const hasArt = unlinkedRefs.length > 0;
      if (!hasAlb) state.fmtDone.album = false;
      if (!hasTrk) state.fmtDone.tracks = false;
      if (!hasArt) state.fmtDone.unlinked = false;

      if (btnAlb) {
        const done = !!state.fmtDone.album;
        btnAlb.textContent = done ? "√ 已规范专辑名" : "规范专辑名";
        btnAlb.classList.toggle("btn-fmt-done", done);
      }
      if (btnTrk) {
        const done = !!state.fmtDone.tracks;
        btnTrk.textContent = done ? "√ 已规范曲目列表" : "规范曲目列表";
        btnTrk.classList.toggle("btn-fmt-done", done);
      }
      if (btnArt) {
        if (hasArt) {
          const uniqCount = new Set(unlinkedRefs.map((r) => String(r.obj.name || "").trim().toLowerCase())).size;
          const done = !!state.fmtDone.unlinked;
          btnArt.textContent = done ? `√ 已规范未关联艺人 (${uniqCount})` : `规范未关联艺人 (${uniqCount})`;
          btnArt.classList.toggle("btn-fmt-done", done);
          btnArt.classList.remove("hidden");
        } else {
          btnArt.classList.remove("btn-fmt-done");
          btnArt.classList.add("hidden");
        }
      }
      if (btnAll) {
        const anyTarget = hasAlb || hasTrk || hasArt;
        const allActiveDone =
          anyTarget &&
          (!hasAlb || state.fmtDone.album) &&
          (!hasTrk || state.fmtDone.tracks) &&
          (!hasArt || state.fmtDone.unlinked);
        const done = anyTarget && (state.fmtDone.all || allActiveDone);
        btnAll.textContent = done ? "√ 已全部规范" : "✨ 一键全部规范";
        btnAll.classList.toggle("btn-fmt-done", done);
      }
      if (btnRestoreArt) {
        const hasModifiedUnlinked = unlinkedRefs.some(({ obj }) => typeof obj._orig_name === "string" && obj._orig_name !== obj.name);
        btnRestoreArt.classList.toggle("hidden", !hasModifiedUnlinked);
      }
      syncFormatRestoreRow();

      const box = $("punctDetectBox");
      if (!box) return;
      const albumTitle = $("fTitle") ? $("fTitle").value : "";
      const analysis = analyzePunctuationIssues({
        albumTitle,
        tracks: state.tracks || [],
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
        const exHtml = w.example
          ? `<span class="punct-example-chip">${escapeHtml(w.example.before)} → ${escapeHtml(w.example.after)}</span>`
          : "";
        rows.push(`
          <div class="punct-alert-row">
            <div class="punct-alert-text">💡 检测到西文含全角或异形标点（${escapeHtml(formatScopePhrase(w))}）${exHtml}</div>
            <button type="button" class="btn btn-secondary btn-xs" data-punct-fix="to_half">一键转为标准半角</button>
          </div>`);
      }
      if (analysis.cjkHalfwidth.count > 0) {
        const c = analysis.cjkHalfwidth;
        const exHtml = c.example
          ? `<span class="punct-example-chip">${escapeHtml(c.example.before)} → ${escapeHtml(c.example.after)}</span>`
          : "";
        rows.push(`
          <div class="punct-alert-row">
            <div class="punct-alert-text">💡 检测到中日文含半角标点（${escapeHtml(formatScopePhrase(c))}）${exHtml}</div>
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

    // --- Step 1: Search & Direct URL ---
    function showSearchErrors(errList) {
      if (!errList || !errList.length) {
        $("searchErrors").classList.add("hidden");
        return;
      }
      const retryCfg = getErrorRetryButtonConfig(state.platformStatuses);
      $("searchErrors").innerHTML = `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
          <span>部分平台提示：${escapeHtml(errList.join(" | "))}</span>
          <button type="button" id="btnRetrySearch" class="btn btn-secondary btn-xs">${escapeHtml(retryCfg.label)}</button>
        </div>`;
      const btn = $("btnRetrySearch");
      btn.addEventListener("click", () => {
        if (retryCfg.platforms.length) {
          btn.disabled = true;
          btn.textContent = "⏳ 重试中...";
          Promise.all(retryCfg.platforms.map((p) => retrySinglePlatformUI(p)));
        } else {
          doSearch();
        }
      });
      $("searchErrors").classList.remove("hidden");
    }

    function buildExtCheckItems() {
      const { album, artist } = state.lastSearchQuery || {};
      const q = `${artist || ""} ${album || ""}`.trim();
      if (!q) return [];
      const urlMap = buildPlatformExtSearchMap(q);
      const hitPlatforms = new Set((state.candidates || []).map((c) => c.platform));
      const order = normalizeSourcePriority(state.settings.source_priority);
      const items = [];
      for (const plat of order) {
        if (hitPlatforms.has(plat) || !urlMap[plat]) continue;
        items.push({ platform: plat, url: urlMap[plat].url, note: urlMap[plat].note });
      }
      return items;
    }

    function buildOtherRefItems() {
      const { album, artist } = state.lastSearchQuery || {};
      const q = `${artist || ""} ${album || ""}`.trim();
      if (!q) return [];
      const enc = encodeURIComponent(q);
      return [
        { platform: "RateYourMusic", url: `https://rateyourmusic.com/search?searchterm=${enc}`, note: "检索全部（分类 / 风格 / 首版）" },
        { platform: "AOTY", url: `https://www.albumoftheyear.org/search/albums/?q=${enc}`, note: "Album of The Year" },
        { platform: "Beatport", url: `https://www.beatport.com/search?q=${enc}`, note: "俱乐部电子 / 厂牌" },
        { platform: "Bleep", url: `https://bleep.com/search/query?q=${enc}`, note: "地下电子 / 实体版" },
        { platform: "Juno", url: `https://www.juno.co.uk/search/?q%5Ball%5D%5B%5D=${enc}`, note: "Juno Records 黑胶 / 实体" },
      ];
    }

    function renderExtCheckMenu() {
      const wrap = $("extCheckWrap");
      const menu = $("extCheckMenu");
      const btn = $("btnExtCheckMenu");
      if (wrap && menu && btn) {
        const items = buildExtCheckItems();
        if (!items.length) {
          wrap.classList.add("hidden");
          menu.classList.add("hidden");
        } else {
          wrap.classList.remove("hidden");
          btn.textContent = `🔗 去未命中平台核对 (${items.length}) ▾`;
          menu.innerHTML = items
            .map(
              (it) =>
                `<a class="ext-check-item" href="${escapeHtml(it.url)}" target="_blank" rel="noopener"><span>去 ${escapeHtml(it.platform)} 核对</span><span class="ext-check-tag">${escapeHtml(it.note)} ↗</span></a>`
            )
            .join("");
          menu.querySelectorAll("a").forEach((a) => {
            a.addEventListener("click", () => menu.classList.add("hidden"));
          });
        }
      }

      const refWrap = $("otherRefWrap");
      const refMenu = $("otherRefMenu");
      if (refWrap && refMenu) {
        const refItems = buildOtherRefItems();
        if (!refItems.length) {
          refWrap.classList.add("hidden");
          refMenu.classList.add("hidden");
        } else {
          refWrap.classList.remove("hidden");
          refMenu.innerHTML = refItems
            .map(
              (it) =>
                `<a class="ext-check-item" href="${escapeHtml(it.url)}" target="_blank" rel="noopener"><span>去 ${escapeHtml(it.platform)} 核对</span><span class="ext-check-tag">${escapeHtml(it.note)} ↗</span></a>`
            )
            .join("");
          refMenu.querySelectorAll("a").forEach((a) => {
            a.addEventListener("click", () => refMenu.classList.add("hidden"));
          });
        }
      }
    }

    function renderAlbumDescMenu() {
      const wrap = $("albumDescWrap");
      const menu = $("albumDescMenu");
      const btn = $("btnAlbumDescMenu");
      const emptyHint = $("albumDescEmptyHint");
      if (!wrap || !menu || !btn) return;
      const items = collectQuotableDescriptions(state.candidates);
      if (!items.length) {
        wrap.classList.add("hidden");
        menu.classList.add("hidden");
        menu.innerHTML = "";
        if (emptyHint) emptyHint.classList.toggle("hidden", !state.hasSearchedMetadata);
        return;
      }
      if (emptyHint) emptyHint.classList.add("hidden");
      wrap.classList.remove("hidden");
      btn.textContent = `📝 引用专辑介绍 (${items.length}) ▾`;
      menu.innerHTML = "";
      items.forEach((it) => {
        const opt = document.createElement("button");
        opt.type = "button";
        opt.className = "desc-quote-item";
        const platClass = it.platform === "YouTube Music" ? "desc-quote-plat ytm" : "desc-quote-plat";
        const cleanNote = formatCleanEditionNote(it.platform, it.edition_note);
        const subMeta = [it.artist, cleanNote].filter(Boolean).join(" · ");
        opt.innerHTML = `
          <div class="desc-quote-head">
            <span class="desc-quote-title"><span class="${platClass}">${escapeHtml(it.platform)}</span>${escapeHtml(it.title)}</span>
            <span class="desc-quote-meta">${it.length} 字</span>
          </div>
          ${subMeta ? `<div class="desc-quote-sub">${escapeHtml(subMeta)}</div>` : ""}
          <div class="desc-quote-preview">${escapeHtml(it.snippet)}</div>
        `;
        opt.addEventListener("click", () => {
          $("fDesc").value = it.description;
          menu.classList.add("hidden");
        });
        menu.appendChild(opt);
      });
    }

    function renderPlatformStatuses() {
      const bar = $("platformStatusBar");
      if (!state.platformStatuses || !state.platformStatuses.length) {
        bar.classList.add("hidden");
        return;
      }
      bar.classList.remove("hidden");
      bar.innerHTML = "";
      state.platformStatuses.forEach((ps) => {
        const el = document.createElement(ps.state === "error" || ps.state === "unconfigured" ? "button" : "span");
        if (el.tagName === "BUTTON") el.type = "button";
        el.className = `plat-pill ${ps.state}`;
        const elapsedTip = typeof ps.elapsed_ms === "number" ? `（耗时 ${(ps.elapsed_ms / 1000).toFixed(1)}s）` : "";
        if (ps.state === "ok") {
          el.textContent = `✓ ${ps.platform}: ${ps.count} 条`;
          if (elapsedTip) el.title = `${ps.platform}：${ps.count} 条${elapsedTip}`;
        } else if (ps.state === "empty") {
          el.textContent = `${ps.platform}: 0 条`;
          if (elapsedTip) el.title = `${ps.platform}：${ps.message || "0 条"}${elapsedTip}`;
        } else if (ps.state === "loading") {
          el.textContent = `⏳ ${ps.platform}: ${ps.message || "检索中..."}`;
        } else if (ps.state === "unconfigured") {
          el.textContent = `⚙ ${ps.platform}: ${ps.message}`;
          el.title =
            ps.platform === "Discogs"
              ? "2026-12-01 起 Discogs 停止匿名 API，点击打开设置填写免费 Personal Access Token"
              : "点击打开设置配置 Spotify API（也可直接在上方粘贴 Spotify 专辑直链解析）";
          el.addEventListener("click", openSettingsModal);
        } else if (ps.state === "error") {
          el.textContent = `⚠ ${ps.platform}: 失败 ↻`;
          el.title = `${ps.message}${elapsedTip}（点击仅单独重试 ${ps.platform}）`;
          el.addEventListener("click", () => retrySinglePlatformUI(ps.platform));
        }
        bar.appendChild(el);
      });
    }

    function buildCurrentLocalContext(onProgress = null, searchSeq = null) {
      if (!state.localFiles || !state.localFiles.length) return null;
      const capturedRev = state.localAudioRev;
      const isStillActive = () =>
        state.localFiles.length > 0 &&
        state.localAudioRev === capturedRev &&
        (searchSeq === null || state.searchSeq === searchSeq);
      const guardedProgress =
        typeof onProgress === "function"
          ? (msg) => {
              if (isStillActive()) onProgress(msg);
            }
          : null;
      return {
        files: state.localFiles,
        profile: state.localProfile || buildLocalAudioProfile(state.localFiles, state.localFolderName),
        trackNumberMode: state.settings.track_number_mode || "per_disc",
        onProgress: guardedProgress,
        isStillActive,
      };
    }

    function renderPreImportBar() {
      const bar = $("preImportBar");
      const btn = $("btnPrePickFolder");
      const hint = $("preImportHint");
      const clearBtn = $("btnClearPreImport");
      if (!bar || !btn || !hint) return;

      if (state.localFiles && state.localFiles.length) {
        const p = state.localProfile || buildLocalAudioProfile(state.localFiles, state.localFolderName);
        const fName = formatLoadedFolderDisplayName(state.localFolderName, p);
        const tags = [];
        if (p.year) tags.push(`${p.year}年`);
        if (p.label) tags.push(p.label);
        if (p.catno) tags.push(`编号 ${p.catno}`);
        else if (p.catnoCandidates && p.catnoCandidates.length) tags.push(`疑似编号 ${p.catnoCandidates[0]}`);
        const tagStr = tags.length ? ` · 识别特征：${tags.join(" / ")}` : "";
        const losslessStr = p.allLossless ? "全部无损" : p.losslessCount ? `含 ${p.losslessCount} 首无损` : "非无损";

        const detectedPhrase = formatDetectedAlbumArtistPhrase(p);
        bar.classList.add("active");
        btn.textContent = "🔄 更换本地音频文件夹";
        hint.textContent = `✅ 已载入文件夹「${fName}」：${detectedPhrase}曲目数量为 ${p.trackCount} 首（${p.discCount} 碟 · ${losslessStr}${tagStr}） - 检索时自动比对全平台与 Discogs 多版本推荐最佳匹配`;
        if (clearBtn) clearBtn.classList.remove("hidden");
      } else {
        bar.classList.remove("active");
        btn.textContent = "📁 导入本地音频文件夹";
        hint.textContent = "导入本地音频后，检索将自动比对全平台与 Discogs 多版本并推荐最佳匹配，步骤 ② 自动同步曲目匹配";
        if (clearBtn) clearBtn.classList.add("hidden");
      }
      const boundName =
        (state.defaultAudioDirHandle && state.defaultAudioDirHandle.name) ||
        state.settings.default_audio_dir_name ||
        "";
      const presetLabel = WELL_KNOWN_AUDIO_DIR_LABELS[state.settings.default_audio_start_in] || "";
      if (boundName) {
        btn.title = `默认起始目录：「${boundName}」（可在⚙️设置修改）`;
      } else if (presetLabel) {
        btn.title = `默认起始目录：${presetLabel}（可在⚙️设置修改）`;
      } else {
        btn.title = "选择或将本地专辑文件夹拖拽至工作台导入";
      }
    }

    function doesCurrentFormMatchCandidate(candidate) {
      if (!candidate) return false;
      const dr = resolveReleaseDate(candidate, state.candidates, state.settings.source_priority);
      const lr = resolveAlbumLabel(candidate, state.candidates, state.settings.source_priority);
      const expCompany = lr && lr.final_label
        ? formatLabelDiscogs(lr.final_label, buildUpperWordOpts(state.settings))
        : "";
      const snap = {
        title: $("fTitle") ? $("fTitle").value : "",
        type: $("fType") ? $("fType").value : "专辑",
        company: $("fCompany") ? $("fCompany").value : "",
        date: $("fDate") ? $("fDate").value : "",
        isVA: !!($("fIsVA") && $("fIsVA").checked),
        artists: (state.albumArtists || []).map((a) => a.name),
        hasReferenceTracklist: state.hasReferenceTracklist,
        tracks: state.tracks || [],
      };
      return isFormMatchingCandidate(snap, candidate, dr && dr.final_date ? dr.final_date : "", expCompany);
    }

    function renderBestMatchBanner(bestRes, discogsStats = null) {
      const box = $("bestMatchBanner");
      if (!box) return;
      if (!state.localFiles.length || !bestRes || !bestRes.bestCandidate || !bestRes.bestEval || !bestRes.bestEval.valid) {
        box.classList.add("hidden");
        box.innerHTML = "";
        return;
      }
      const c = bestRes.bestCandidate;
      const ev = bestRes.bestEval;
      const durTxt = ev.avgDurationDiffSec !== null ? `，平均时长差 ${ev.avgDurationDiffSec}s` : "";
      const countTag = ev.exactTrackCount
        ? `${ev.matchedCount}/${ev.localCount} 曲完全吻合`
        : `${ev.matchedCount}/${ev.localCount} 曲对应（官方 ${ev.trackCount} 首 vs 本地 ${ev.localCount} 首）`;
      const isCurrent = doesCurrentFormMatchCandidate(c);
      const isLow = !!ev.isLowConfidence;
      box.classList.toggle("low-warn", isLow);

      const subParts = [];
      if (isLow) {
        subParts.push(
          "⛔ 不建议直接选用当前最佳匹配版本的信息，目前所有已获取的信息来源与本地文件匹配度均过低，建议仔细核对本地文件是否有误或自行搜索更多可靠信息来源。"
        );
      }
      if (discogsStats && discogsStats.enabled && discogsStats.probedCount > 0) {
        subParts.push(
          `Discogs 共索引 ${discogsStats.indexedVersions}/${discogsStats.totalVersions} 个版本，已比对 ${discogsStats.probedCount} 版（默认展示前 3 版；若最佳版本在第 3 版之后，已额外追加至表格末尾）。`
        );
      }
      if (!isLow && !c.is_first_release && state.candidates.some((x) => x.is_first_release)) {
        subParts.push("💡 当前最匹配版本并非首版；如需沿用首版发行日期或厂牌，可在上方「首版」行单点对应字段旁的「选」混搭。");
      }

      const contentNote =
        ev.contentMatchRate !== ev.matchRate
          ? `（曲目内容匹配 ${ev.contentMatchRate}%，含无损/格式扣分后 ${ev.matchRate}%；${countTag}${durTxt}）`
          : `（${countTag}${durTxt}）`;

      const cleanBestNote = formatCleanEditionNote(c.platform, c.edition_note);
      box.innerHTML = `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
          <div>
            <strong>${isLow ? "⚠️ 智能寻版最高匹配偏低：" : "🏆 智能寻版最佳推荐："}</strong>${escapeHtml(c.platform)}${cleanBestNote ? `（${escapeHtml(cleanBestNote)}）` : ""}
            &nbsp;-&nbsp; 匹配度 <strong>${ev.contentMatchRate}%</strong>${escapeHtml(contentNote)}
          </div>
          ${
            isCurrent
              ? `<span style="font-size:12px;font-weight:700;color:#15803d;white-space:nowrap;">✓ 当前状态：已采用</span>`
              : `<span style="font-size:12px;font-weight:700;color:#b45309;white-space:nowrap;">⚠️ 当前状态：未采用（或有更改）</span>`
          }
        </div>
        ${subParts.length ? `<div class="bm-sub">${subParts.map((s) => `<div>${escapeHtml(s)}</div>`).join("")}</div>` : ""}`;
      box.classList.remove("hidden");
    }

    function syncBestMatchBannerFromState() {
      if (!state.localFiles.length || !state.candidates.length) return;
      const bestIdx = state.candidates.findIndex((x) => x._is_best_local_match);
      if (bestIdx >= 0 && state.candidates[bestIdx]._local_eval) {
        renderBestMatchBanner(
          { bestIdx, bestCandidate: state.candidates[bestIdx], bestEval: state.candidates[bestIdx]._local_eval },
          state.discogsProbeStats
        );
      }
    }

    function markBestMatchModified() {
      state.bestMatchModified = true;
      syncBestMatchBannerFromState();
    }

    function rebuildWebCoversFromCandidates() {
      const existingByUrl = new Map(state.webCovers.map((wc) => [wc.url, wc]));
      const rebuilt = [];
      const seenCov = new Set();
      state.candidates.forEach((c, i) => {
        if (!c || !c.cover_url || seenCov.has(c.cover_url)) return;
        seenCov.add(c.cover_url);
        const kept = existingByUrl.get(c.cover_url) || buildCoverItemFromCandidate(c, i);
        if (kept) rebuilt.push(kept);
      });
      state.webCovers = rebuilt;
    }

    function syncPlatformStatusCountsFromCandidates() {
      if (!Array.isArray(state.platformStatuses) || !state.platformStatuses.length) return;
      const primaryCnt = {};
      const filteredCnt = {};
      for (const c of state.candidates || []) {
        if (c && c.platform) primaryCnt[c.platform] = (primaryCnt[c.platform] || 0) + 1;
      }
      for (const c of state.filteredCandidates || []) {
        if (c && c.platform) filteredCnt[c.platform] = (filteredCnt[c.platform] || 0) + 1;
      }
      for (const st of state.platformStatuses) {
        if (!st || st.state === "loading" || st.state === "unconfigured" || st.state === "error") continue;
        const cnt = primaryCnt[st.platform] || 0;
        const fCnt = filteredCnt[st.platform] || 0;
        if (cnt > 0) {
          st.state = "ok";
          st.count = cnt;
          st.message = `${cnt} 条`;
        } else {
          st.state = "empty";
          st.count = 0;
          st.message = fCnt > 0 ? "0 条 (已过滤)" : "0 条";
        }
      }
    }

    function refreshLocalCandidateMatching(autoSelectBest = false) {
      const qAlb = String((state.lastSearchQuery && state.lastSearchQuery.album) || "").trim();
      const qArt = String((state.lastSearchQuery && state.lastSearchQuery.artist) || "").trim();
      const combined = [...state.candidates, ...state.filteredCandidates];

      if (!state.localFiles.length || !combined.length) {
        combined.forEach((c) => {
          if (!c) return;
          delete c._local_eval;
          delete c._is_best_local_match;
        });
        if (qAlb && state.filteredCandidates.length) {
          sortCandidatesByPriority(combined, state.settings.source_priority);
          const part = partitionCandidatesByRelevance(combined, qAlb, qArt, []);
          state.candidates = part.primary;
          state.filteredCandidates = part.filtered;
          syncPlatformStatusCountsFromCandidates();
          renderPlatformStatuses();
          rebuildWebCoversFromCandidates();
          renderCoverPool();
        }
        renderBestMatchBanner(null, null);
        renderCandidates();
        return null;
      }

      const prevSel = state.candidates[state.selectedCandidateIdx] || null;
      const trackMode = state.settings.track_number_mode || "per_disc";
      annotateCandidatesLabelTrust(combined);
      sortCandidatesByPriority(combined, state.settings.source_priority);
      pickBestCandidateForLocal(combined, state.localFiles, state.settings.source_priority, trackMode);
      if (qAlb) {
        const part = partitionCandidatesByRelevance(combined, qAlb, qArt, state.localFiles);
        state.candidates = part.primary;
        state.filteredCandidates = part.filtered;
      } else {
        state.candidates = combined;
        state.filteredCandidates = [];
      }
      annotateCandidatesLabelTrust(state.candidates);
      sortCandidatesByPriority(state.candidates, state.settings.source_priority);
      const bestRes = state.candidates.length
        ? pickBestCandidateForLocal(state.candidates, state.localFiles, state.settings.source_priority, trackMode)
        : null;
      if (prevSel) {
        const nextIdx = state.candidates.findIndex((c) => c.url === prevSel.url && c.platform === prevSel.platform);
        state.selectedCandidateIdx = nextIdx;
      }
      syncPlatformStatusCountsFromCandidates();
      renderPlatformStatuses();
      rebuildWebCoversFromCandidates();
      renderCoverPool();
      probeWebCovers();
      if (autoSelectBest && bestRes && bestRes.bestIdx >= 0) {
        applyCandidate(bestRes.bestIdx);
      } else {
        renderCandidates();
        renderBestMatchBanner(bestRes, state.discogsProbeStats);
      }
      return bestRes;
    }

    async function retrySinglePlatformUI(platform) {
      const { album, artist } = state.lastSearchQuery;
      if (!album) return;
      const st = state.platformStatuses.find((x) => x.platform === platform);
      if (!st || st.state === "loading") return;
      st.state = "loading";
      st.message = "重试中...";
      renderPlatformStatuses();
      const retryBtn = $("btnRetrySearch");
      if (retryBtn && !state.platformStatuses.some((x) => x.state === "error")) {
        retryBtn.disabled = true;
        retryBtn.textContent = "⏳ 重试中...";
      }

      const startedLocalRev = state.localAudioRev;
      try {
        const localCtx = buildCurrentLocalContext((msg) => {
          $("searchStatus").textContent = msg;
        });
        const anchorCand = state.candidates.find((c) => c && Array.isArray(c.tracks) && c.tracks.length >= 2) || null;
        const rescueHints = anchorCand ? { anchorTracks: anchorCand.tracks } : null;
        const retryRes = await retrySinglePlatform(platform, album, artist, state.settings, localCtx, rescueHints);
        const [items, err, extraStats] = retryRes;
        const stillSameLocal = state.localFiles.length > 0 && state.localAudioRev === startedLocalRev;
        if (platform === "Discogs") {
          state.discogsProbeStats = stillSameLocal && extraStats ? extraStats : null;
        }
        let list = Array.isArray(items) ? items : [];
        if (!state.localFiles.length) {
          list = list.filter((c) => !(c && c._discogs_extra_best));
          list.forEach((c) => {
            if (!c) return;
            delete c._local_eval;
            delete c._is_best_local_match;
          });
        }
        if (err && !list.length) {
          st.state = "error";
          st.message = err;
          st.count = 0;
        } else if (list.length) {
          st.state = "ok";
          st.count = list.length;
          st.message = `${list.length} 条`;

          // Merge into candidates, keeping existing user selection intact
          const prevSel = state.candidates[state.selectedCandidateIdx] || null;
          state.candidates = state.candidates.filter((c) => c.platform !== platform);
          state.filteredCandidates = state.filteredCandidates.filter((c) => c.platform !== platform);
          state.candidates.push(...list);

          // If MusicBrainz returned a linked Spotify URL and Spotify isn't present yet, follow it automatically
          const coverSources = list.slice();
          if (
            platform === "MusicBrainz" &&
            !state.candidates.some((c) => c.platform === "Spotify")
          ) {
            const mbWithSp = list.find((c) => c && c._linked_spotify_url);
            if (mbWithSp) {
              const [spCand] = await fetchSpotifyByUrl(mbWithSp._linked_spotify_url, "", "", "MB关联");
              if (spCand) {
                state.candidates.push(spCand);
                coverSources.push(spCand);
                const spSt = state.platformStatuses.find((x) => x.platform === "Spotify");
                if (spSt) {
                  spSt.state = "ok";
                  spSt.count = 1;
                  spSt.message = "1 条";
                }
              }
            }
          }

          if (platform === "Bandcamp") {
            await Promise.race([probeBandcampAccountTypes(state.candidates), sleep(2500)]);
          } else {
            annotateCandidatesLabelTrust(state.candidates);
          }
          sortCandidatesByPriority(state.candidates, state.settings.source_priority);

          if (prevSel) {
            const nextIdx = state.candidates.findIndex((c) => c.url === prevSel.url && c.platform === prevSel.platform);
            state.selectedCandidateIdx = nextIdx >= 0 ? nextIdx : 0;
          } else {
            state.selectedCandidateIdx = 0;
          }

          // Add any newly found covers
          let addedCov = false;
          for (const c of coverSources) {
            if (c.cover_url && !state.webCovers.some((wc) => wc.url === c.cover_url)) {
              const cov = buildCoverItemFromCandidate(c, `retry_${platform}`);
              if (cov) {
                state.webCovers.push(cov);
                addedCov = true;
              }
            }
          }
          renderAlbumDescMenu();
          if (state.localFiles.length) {
            refreshLocalCandidateMatching(false);
          } else {
            renderCandidates();
          }
          const curCand = state.candidates[state.selectedCandidateIdx] || state.candidates[0];
          if (curCand) {
            const dr = resolveReleaseDate(curCand, state.candidates, state.settings.source_priority);
            if (dr && dr.final_date) {
              $("fDate").value = dr.final_date;
              validateDateInputUI();
              updateDateResolutionInfo(dr);
            } else {
              updateDateResolutionInfo(null);
            }
            const lr = resolveAlbumLabel(curCand, state.candidates, state.settings.source_priority);
            if (lr && lr.upgraded && lr.final_label) {
              $("fCompany").value = formatLabelDiscogs(lr.final_label, buildUpperWordOpts(state.settings));
              updateCompanyResolutionInfo(lr);
            }
          }
          if (addedCov) {
            renderCoverPool();
            probeWebCovers();
          }
          $("searchStatus").textContent = `${platform} 单独重试成功，新增 ${list.length} 条候选（当前共 ${state.candidates.length} 条，发行日期已自动复算）。`;
        } else {
          st.state = "empty";
          st.count = 0;
          st.message = "0 条";
          $("searchStatus").textContent = `${platform} 重试完成，未找到匹配专辑。`;
        }
      } catch (e) {
        st.state = "error";
        st.message = `${platform} 重试异常: ${e.message}`;
      }

      renderPlatformStatuses();
      renderExtCheckMenu();
      const remainingErrs = state.platformStatuses.filter((x) => x.state === "error").map((x) => x.message);
      showSearchErrors(remainingErrs);
    }

    async function doSearch() {
      const album = $("searchAlbum").value.trim();
      const artist = $("searchArtist").value.trim();
      if (!album) { alert("请输入专辑名"); return; }
      state.lastSearchQuery = { album, artist };
      const searchSeq = (state.searchSeq = (state.searchSeq || 0) + 1);
      const startedLocalRev = state.localAudioRev;
      const localCtx = buildCurrentLocalContext((msg, pct) => {
        if (state.searchSeq !== searchSeq) return;
        $("searchStatus").textContent = msg;
        if (typeof pct === "number") setSearchProgress(pct, "running");
      }, searchSeq);

      const mergeWebCoversPreservingBlobs = (incomingCovers) => {
        const existingByUrl = new Map((state.webCovers || []).map((wc) => [wc.url, wc]));
        return (incomingCovers || []).map((c) => {
          const prev = existingByUrl.get(c.url);
          if (prev) {
            if (c.edition_note && !prev.edition_note) prev.edition_note = c.edition_note;
            return prev;
          }
          return c;
        });
      };

      const searchCtx = {
        ...(localCtx || {}),
        isStillActive: () => state.searchSeq === searchSeq,
        onProgress: (msg, pct) => {
          if (state.searchSeq !== searchSeq) return;
          if (msg) $("searchStatus").textContent = msg;
          if (typeof pct === "number") setSearchProgress(pct, "running");
        },
        onPlatformUpdate: (snap) => {
          if (state.searchSeq !== searchSeq || !snap) return;
          const prevSel = state.candidates[state.selectedCandidateIdx] || null;
          state.candidates = snap.candidates || [];
          state.filteredCandidates = snap.filtered_candidates || [];
          state.platformStatuses = snap.platform_statuses || [];
          state.discogsProbeStats = snap.discogs_probe_stats || state.discogsProbeStats;
          state.webCovers = mergeWebCoversPreservingBlobs(snap.covers || []);
          if (prevSel && state.userActedDuringSearchSeq === searchSeq) {
            state.selectedCandidateIdx = state.candidates.findIndex(
              (c) => c.url === prevSel.url && c.platform === prevSel.platform
            );
          } else {
            state.selectedCandidateIdx = -1;
          }
          if (snap.status_text) $("searchStatus").textContent = snap.status_text;
          if (typeof snap.progress_pct === "number") setSearchProgress(snap.progress_pct, "running");
          renderPlatformStatuses();
          if (state.candidates.length) {
            state.hasSearchedMetadata = true;
            renderCandidates();
            renderCoverPool();
            probeWebCovers();
          }
        },
      };

      $("btnSearch").disabled = true;
      $("searchStatus").textContent = localCtx
        ? `正在并发检索全平台，并结合本地 ${localCtx.profile.trackCount} 首音频比对 Discogs 多版本...`
        : "正在并发检索 Discogs、Bandcamp、Spotify、YouTube Music、Apple Music、Deezer、MusicBrainz...";
      setSearchProgress(8, "running");
      $("platformStatusBar").classList.add("hidden");
      $("searchErrors").classList.add("hidden");
      $("bestMatchBanner").classList.add("hidden");
      if ($("filteredCandidatesWrap")) $("filteredCandidatesWrap").classList.add("hidden");
      state.candidates = [];
      state.filteredCandidates = [];
      state.selectedCandidateIdx = -1;
      state.expandedCandTracks.clear();
      renderCandidates();
      try {
        const data = await aggregateMetadata(album, artist, state.settings, searchCtx);
        if (state.searchSeq !== searchSeq) return;
        const userAlreadyChose = state.userActedDuringSearchSeq === searchSeq;
        const prevSel = userAlreadyChose ? state.candidates[state.selectedCandidateIdx] || null : null;
        const reconciled = reconcileSearchResultWithLocalState(
          data,
          state.localFiles,
          state.settings.source_priority,
          state.settings.track_number_mode || "per_disc",
          startedLocalRev,
          state.localAudioRev
        );
        state.candidates = reconciled.candidates;
        state.filteredCandidates = reconciled.filteredCandidates || [];
        state.showFilteredCandidates = false;
        state.hasSearchedMetadata = true;
        state.discogsProbeStats = reconciled.discogsProbeStats;
        state.expandedCandTracks.clear();
        state.platformStatuses = data.platform_statuses || [];
        syncPlatformStatusCountsFromCandidates();
        if (reconciled.droppedExtraBest) {
          rebuildWebCoversFromCandidates();
        } else {
          state.webCovers = mergeWebCoversPreservingBlobs(data.covers);
        }
        if (reconciled.hasActiveLocal && !userAlreadyChose) state.referenceTracklistInfo = null;

        setSearchProgress(100, "done");
        renderExtCheckMenu();
        renderPlatformStatuses();
        showSearchErrors(data.errors);

        renderAlbumDescMenu();
        if (prevSel) {
          state.selectedCandidateIdx = state.candidates.findIndex(
            (c) => c.url === prevSel.url && c.platform === prevSel.platform
          );
        }
        renderCandidates();
        if (!userAlreadyChose) {
          updateDateResolutionInfo(null);
          updateCompanyResolutionInfo(null);
          const recSources = reconciled.droppedExtraBest
            ? chooseRecommendedSources(state.candidates, state.settings.source_priority)
            : data.recommended_sources;
          if (recSources.length) $("fSources").value = recSources.join("\n");
        }

        const elapsedTxt = typeof data.elapsed_ms === "number" ? `（用时 ${(data.elapsed_ms / 1000).toFixed(1)}s）` : "";
        const filteredNote = state.filteredCandidates.length ? `（已自动折叠 ${state.filteredCandidates.length} 条低相关结果）` : "";
        if (state.candidates.length) {
          const bestLocal = reconciled.bestLocal;
          if (reconciled.hasActiveLocal && bestLocal && bestLocal.bestIdx >= 0) {
            const bestCand = state.candidates[bestLocal.bestIdx];
            if (!userAlreadyChose) {
              state.selectedCandidateIdx = -1;
              state.bestMatchModified = true;
            }
            renderCandidates();
            renderBestMatchBanner(bestLocal, state.discogsProbeStats);
            renderPreImportBar();
            $("searchStatus").textContent = bestLocal.bestEval.isLowConfidence
              ? `共找到 ${state.candidates.length} 个候选版本${filteredNote}${elapsedTxt}，但所有版本与本地音频匹配度均过低（最高仅 ${bestLocal.bestEval.contentMatchRate}%），请谨慎核对后再手动选用。`
              : `共找到 ${state.candidates.length} 个候选版本${filteredNote}${elapsedTxt}，已在列表中标注最佳匹配：${bestCand.platform}（曲目内容匹配 ${bestLocal.bestEval.contentMatchRate}%），请按需点「全选用」或单字段「选」。`;
          } else if (userAlreadyChose) {
            renderBestMatchBanner(null, null);
            $("searchStatus").textContent = `全平台检索完成，共找到 ${state.candidates.length} 个候选版本${filteredNote}${elapsedTxt}（已保留你中途选用的内容）。`;
          } else {
            applyCandidate(0, data.date_resolution?.final_date);
            renderBestMatchBanner(null, null);
            $("searchStatus").textContent = `共找到 ${state.candidates.length} 个候选版本${filteredNote}${elapsedTxt}，已默认采用最优首版。`;
          }
        } else {
          renderBestMatchBanner(null, null);
          $("searchStatus").textContent = `未检索到候选版本${elapsedTxt}，你可以粘贴直链或在步骤 ② 直接导入本地音频。`;
        }
        renderCoverPool();
        probeWebCovers();
      } catch (e) {
        if (state.searchSeq !== searchSeq) return;
        hideSearchProgress();
        $("searchStatus").textContent = "检索失败：" + e.message;
        showSearchErrors([e.message]);
      } finally {
        if (state.searchSeq === searchSeq) $("btnSearch").disabled = false;
      }
    }

    async function parseDirectUrl() {
      const url = $("directReleaseUrl").value.trim();
      if (!url) { alert("请先粘贴 Discogs / Bandcamp / Spotify / YouTube Music / Apple Music / Deezer / MusicBrainz 专辑链接"); return; }
      const prevStatus = $("searchStatus").textContent;
      $("btnParseDirectUrl").disabled = true;
      $("searchStatus").textContent = "正在解析专辑直链...";
      try {
        const [cand, cov, err] = await parseReleaseByUrl(url, state.settings);
        if (err || !cand) {
          $("searchStatus").textContent = prevStatus;
          alert("解析专辑直链失败：" + (err || "未知错误"));
          return;
        }
        const exIdx = state.candidates.findIndex((c) => c.url === cand.url);
        if (exIdx >= 0) state.candidates[exIdx] = cand;
        else state.candidates.push(cand);
        if (cand.platform === "Bandcamp") {
          await Promise.race([probeBandcampAccountTypes(state.candidates), sleep(2000)]);
        } else {
          annotateCandidatesLabelTrust(state.candidates);
        }
        state.hasSearchedMetadata = true;
        renderAlbumDescMenu();
        if (cov && !state.webCovers.some((c) => c.url === cov.url)) {
          state.webCovers.push(cov);
          renderCoverPool();
          probeWebCovers();
        }
        if (state.localFiles.length) {
          refreshLocalCandidateMatching(state.candidates.length === 1);
        } else {
          renderCandidates();
          if (state.candidates.length === 1) applyCandidate(0);
        }
        renderExtCheckMenu();
        $("searchStatus").textContent = `已成功解析 ${cand.platform} 专辑《${cand.title}》并加入候选列表（点“选用”即可套用）。`;
        $("directReleaseUrl").value = "";
      } finally {
        $("btnParseDirectUrl").disabled = false;
      }
    }

    function flashUseBtn(btn) {
      if (!btn) return;
      if (!btn.dataset.origLabel) {
        btn.dataset.origLabel = btn.textContent;
      }
      if (!btn.dataset.lockedWidth) {
        const rect = btn.getBoundingClientRect();
        const w = rect && rect.width ? Math.ceil(rect.width) : 0;
        if (w > 0) {
          btn.dataset.lockedWidth = String(w);
          btn.style.minWidth = `${w}px`;
          btn.style.width = `${w}px`;
          btn.style.textAlign = "center";
          btn.style.boxSizing = "border-box";
        }
      }
      if (btn._flashTimer) clearTimeout(btn._flashTimer);
      btn.textContent = "✓";
      btn.classList.add("applied");
      btn._flashTimer = setTimeout(() => {
        btn.textContent = btn.dataset.origLabel || btn.textContent;
        btn.classList.remove("applied");
        btn.style.minWidth = "";
        btn.style.width = "";
        btn.style.textAlign = "";
        delete btn.dataset.lockedWidth;
        delete btn.dataset.origLabel;
        btn._flashTimer = null;
      }, 900);
    }

    function buildLocalSynthesizedTracks(audioFiles) {
      const allFiles = audioFiles || [];
      const supportedLossless = allFiles.filter((f) => f.is_lossless && isAudioFormatSupported(f.ext || f.file_name));
      const supportedAny = allFiles.filter((f) => isAudioFormatSupported(f.ext || f.file_name));
      const pool = supportedLossless.length ? supportedLossless : supportedAny.length ? supportedAny : allFiles;
      const isVA = $("fIsVA").checked;
      const discCounters = {};
      const syn = pool.map((f) => {
        discCounters[f.disc] = (discCounters[f.disc] || 0) + 1;
        const tNum = f.track_number || discCounters[f.disc];
        const fallbackTitle = getStem(f.file_name)
          .replace(/^\s*(?:cd\d+[-_\s.]*)?\d{1,3}\s*[-._\s]+\s*/, "")
          .replace(/_/g, " ")
          .trim();
        const title = f.tag_title || fallbackTitle || getStem(f.file_name);
        const synIssues = [];
        if (f.is_ncm_supported === false) synIssues.push(`网易云不支持该格式（${f.ext}），仅支持 FLAC / WAV / APE / MP3 / M4A`);
        if (!f.is_lossless) synIssues.push(`非无损音频（${f.ext}）`);
        if (f.is_oversized) synIssues.push(`单音频超过网易云 500MB 上限（${fmtFileSizeMB(f.file_size)}），请先剪切音频`);
        return {
          disc: f.disc,
          track_number: tNum,
          title,
          _orig_title: title,
          duration_sec: f.duration_sec,
          artists: f.tag_artist ? [bindArtistFromCache(f.tag_artist)] : [],
          inherit_album_artists: !isVA,
          language: null,
          genres: null,
          file_id: f.id,
          file_path: f.file_path,
          file_name: f.file_name,
          file_size: f.file_size || 0,
          is_oversized: !!f.is_oversized,
          file_duration_sec: f.duration_sec,
          _file: f.file,
          is_lossless: f.is_lossless,
          match_confidence: f.is_oversized ? 0.5 : f.is_lossless ? 1.0 : 0.6,
          match_issues: synIssues,
        };
      });
      return renumberTracks(syn, state.settings.track_number_mode);
    }

    function applyTracksFromCandidate(c) {
      const rawTracks = (c.tracks || []).map((t) => ({
        ...t,
        _raw_disc: Math.max(1, parseInt(t.disc || 1, 10) || 1),
        _ref_title: t.title || "",
        _orig_title: t.title || "",
        language: null,
        genres: null,
        inherit_album_artists: !($("fIsVA").checked || c.is_various_artists),
        artists: dedupeArtistBindings((t.artists || []).map((a) => bindArtistFromCache(a.name))),
      }));
      const localDiscs = state.localProfile ? state.localProfile.discCount : 0;
      const smartEval = evaluateSmartDiscSplit(rawTracks, {
        platform: c.platform,
        media_formats: c.media_formats,
        disc_headings: c.disc_headings,
        raw_type: c.raw_type,
        edition_note: c.edition_note,
        localDiscCount: localDiscs,
      });
      let nextTracks = smartEval.isMultiDiscRaw
        ? applySmartDiscDecision(rawTracks, smartEval.keepMultiDisc, state.settings.track_number_mode)
        : normalizeContiguousDiscs(rawTracks, state.settings.track_number_mode);

      state.discSmartInfo = smartEval.isMultiDiscRaw
        ? {
            rawDiscCount: smartEval.rawDiscCount,
            keepMultiDisc: smartEval.keepMultiDisc,
            appliedMultiDisc: smartEval.keepMultiDisc,
            reason: smartEval.reason,
            manualAdjusted: false,
          }
        : null;

      state.hasReferenceTracklist = nextTracks.length > 0;
      if (nextTracks.length > 0) {
        const cleanNote = formatCleanEditionNote(c.platform, c.edition_note);
        const subDesc = cleanNote ? ` · ${cleanNote}` : c.release_date ? ` · ${c.release_date}` : "";
        state.referenceTracklistInfo = {
          label: `${c.platform}${subDesc}（${nextTracks.length} 首）`,
          candidate: c,
        };
      }
      if (state.localFiles && state.localFiles.length) {
        const rm = rematchLocalFilesToTracks(nextTracks, state.localFiles);
        nextTracks = rm.matchedTracks;
      }
      state.tracks = nextTracks;
      state.appliedSwapRecords = [];
      resetFmtDone("tracks");
      $("btnRestoreOrigTitles").classList.add("hidden");
      renderPreImportBar();
      renderTracks();
    }

    function validateDateInputUI(showEmptyError = false) {
      const inp = $("fDate");
      const errEl = $("fDateErr");
      if (!inp || !errEl) return { valid: true };
      const raw = inp.value.trim();
      if (!raw && !showEmptyError) {
        inp.classList.remove("input-invalid");
        errEl.classList.add("hidden");
        errEl.textContent = "";
        return { valid: false, error: "发行时间不能为空" };
      }
      const res = validateReleaseDateStrict(raw);
      if (res.valid) {
        inp.classList.remove("input-invalid");
        errEl.classList.add("hidden");
        errEl.textContent = "";
      } else {
        inp.classList.add("input-invalid");
        errEl.textContent = `⛔ ${res.error}`;
        errEl.classList.remove("hidden");
      }
      return res;
    }

    function applyCandidateField(idx, field, btn) {
      const c = state.candidates[idx];
      if (!c) return;
      const fieldNames = {
        title: "专辑名",
        artists: "专辑艺人",
        release_date: "发行日期",
        label: "发行公司",
        release_type: "类型",
        tracks: "曲目列表",
        url: "资料来源链接",
      };

      if (field === "title") {
        $("fTitle").value = c.title || "";
        state.origAlbumTitle = c.title || "";
        state.formatSourceAlbumTitle = null;
        resetFmtDone("album");
        $("btnRestoreOrigAlbumTitle").classList.add("hidden");
        autoResize($("fTitle"));
        refreshFormatNormCard();
      } else if (field === "artists") {
        resetFmtDone("unlinked");
        if (c.is_various_artists) {
          applyVariousArtistsState(true);
        } else {
          state.albumArtists = dedupeArtistBindings((c.artists || []).map((n) => bindArtistFromCache(n)));
          applyVariousArtistsState(false);
        }
        scheduleUnlinkedArtistsPrefetch();
      } else if (field === "release_date") {
        const dr = resolveReleaseDate(c, state.candidates, state.settings.source_priority);
        $("fDate").value = dr.final_date || "";
        validateDateInputUI(true);
        updateDateResolutionInfo(dr);
      } else if (field === "label") {
        $("fCompany").value = formatLabelDiscogs(c.normalized_label || c.label || "", buildUpperWordOpts(state.settings));
        updateCompanyResolutionInfo(
          c.platform === "Bandcamp" && c._label_trust === "low"
            ? {
                final_label: c.normalized_label || c.label || "",
                upgraded: false,
                lowTrust: true,
                note: c._label_trust_reason || "该 Bandcamp 发行公司疑为艺人个人账号名（低可信），建议核实或点右上「No Label」",
              }
            : null
        );
      } else if (field === "release_type") {
        $("fType").value = normalizeNcmAlbumType(c.release_type);
      } else if (field === "tracks") {
        applyTracksFromCandidate(c);
        scheduleUnlinkedArtistsPrefetch();
      } else if (field === "url") {
        if (c.url) {
          const existing = $("fSources").value
            .split("\n")
            .map((s) => s.trim())
            .filter(Boolean);
          if (!existing.includes(c.url)) {
            existing.push(c.url);
            $("fSources").value = existing.join("\n");
          }
        }
      }

      state.userActedDuringSearchSeq = state.searchSeq;
      flashUseBtn(btn);
      syncBestMatchBannerFromState();
      $("searchStatus").textContent =
        field === "url"
          ? `已另起一行添加 ${c.platform} 链接到资料来源（若已存在则自动去重）。`
          : `已单独选用 ${c.platform} 的「${fieldNames[field] || field}」。`;
    }

    function renderFilteredCandidates() {
      const wrap = $("filteredCandidatesWrap");
      if (!wrap) return;
      const list = Array.isArray(state.filteredCandidates) ? state.filteredCandidates : [];
      if (!list.length) {
        wrap.classList.add("hidden");
        wrap.innerHTML = "";
        return;
      }
      wrap.classList.remove("hidden");
      const open = !!state.showFilteredCandidates;
      const rowsHtml = open
        ? list
            .map((c, fi) => {
              const tc = Array.isArray(c.tracks) ? c.tracks.length : 0;
              const reason = c._filter_reason || "低相关候选";
              const linkHtml = c.url
                ? `<a href="${escapeHtml(c.url)}" target="_blank" rel="noopener">查看</a>`
                : `<span style="color:#94a3b8;">-</span>`;
              const cleanNote = formatCleanEditionNote(c.platform, c.edition_note);
              const covLabel = `${c.platform}${cleanNote ? ` · ${cleanNote}` : ""}`;
              const covBadge = c.cover_url
                ? `<span class="cand-cover-badge" data-cover-url="${escapeHtml(c.cover_url)}" data-cover-label="${escapeHtml(covLabel)}" tabindex="0" title="悬浮查看高清封面">查看封面</span>`
                : "";
              return `<tr>
                <td><div class="cand-plat-head"><strong>${escapeHtml(c.platform)}</strong>${covBadge}</div><div style="font-size:11px;color:#64748b;">${escapeHtml(cleanNote)}</div><span class="filtered-reason-pill">${escapeHtml(reason)}</span></td>
                <td>${escapeHtml(c.title || "-")}</td>
                <td>${escapeHtml((c.artists || []).join(", ") || "-")}</td>
                <td class="cand-nowrap">${escapeHtml(c.release_date || "-")}</td>
                <td class="cand-nowrap">${tc} 首</td>
                <td class="cand-nowrap">${linkHtml}</td>
                <td class="cand-nowrap"><button type="button" class="btn btn-secondary btn-xs" data-restore-filtered="${fi}">移回主列表</button></td>
              </tr>`;
            })
            .join("")
        : "";
      wrap.innerHTML = `
        <button type="button" class="filtered-cands-toggle" id="btnToggleFilteredCands">
          <span>🔍 已自动折叠 ${list.length} 条低相关结果（不会混入封面池与日期补全）</span>
          <span>${open ? "收起 ▴" : "展开查看 ▾"}</span>
        </button>
        ${
          open
            ? `<div class="filtered-cands-body">
                <table class="filtered-cands-table">
                  <thead>
                    <tr>
                      <th>平台 / 折叠原因</th><th>专辑名</th><th>艺人</th><th>发行日期</th><th>曲数</th><th>链接</th><th>操作</th>
                    </tr>
                  </thead>
                  <tbody>${rowsHtml}</tbody>
                </table>
              </div>`
            : ""
        }`;
      const toggleBtn = wrap.querySelector("#btnToggleFilteredCands");
      if (toggleBtn) {
        toggleBtn.addEventListener("click", () => {
          state.showFilteredCandidates = !state.showFilteredCandidates;
          renderFilteredCandidates();
        });
      }
      wrap.querySelectorAll("button[data-restore-filtered]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const fi = parseInt(btn.dataset.restoreFiltered, 10);
          const restored = state.filteredCandidates[fi];
          if (!restored) return;
          state.filteredCandidates.splice(fi, 1);
          restored._manual_restored = true;
          delete restored._filter_reason;
          state.candidates.push(restored);
          annotateCandidatesLabelTrust(state.candidates);
          sortCandidatesByPriority(state.candidates, state.settings.source_priority);
          syncPlatformStatusCountsFromCandidates();
          renderPlatformStatuses();
          rebuildWebCoversFromCandidates();
          renderAlbumDescMenu();
          if (state.localFiles.length) {
            const bestRes = pickBestCandidateForLocal(
              state.candidates,
              state.localFiles,
              state.settings.source_priority,
              state.settings.track_number_mode || "per_disc"
            );
            renderCandidates();
            renderBestMatchBanner(bestRes, state.discogsProbeStats);
          } else {
            renderCandidates();
          }
          renderCoverPool();
          probeWebCovers();
          $("searchStatus").textContent = `已将 ${restored.platform}（${restored.title || "未命名"}）移回主候选列表。`;
        });
      });
      if (open) bindCoverHoverBadges(wrap);
    }

    function renderCandidates() {
      const body = $("candidatesBody");
      if (!state.candidates.length) {
        $("candidatesWrap").classList.add("hidden");
        renderFilteredCandidates();
        return;
      }
      $("candidatesWrap").classList.remove("hidden");
      body.innerHTML = "";
      const cellWithUse = (valHtml, field, enabled = true, btnText = "选", btnTitle = "仅选用此字段", nowrap = false) =>
        `<div class="cand-cell${nowrap ? " nowrap" : ""}"><div class="cand-cell-val${nowrap ? " cand-nowrap" : ""}">${valHtml}</div>${
          enabled ? `<button type="button" class="field-use-btn" data-use="${field}" title="${escapeHtml(btnTitle)}">${escapeHtml(btnText)}</button>` : ""
        }</div>`;

      state.candidates.forEach((c, idx) => {
        const tr = document.createElement("tr");
        if (idx === state.selectedCandidateIdx) tr.classList.add("selected-row");
        const trackCount = (c.tracks || []).length;
        const isExpanded = state.expandedCandTracks.has(idx);
        const normType = normalizeNcmAlbumType(c.release_type);
        const tracksCellHtml = trackCount
          ? `<div class="cand-cell nowrap"><span class="cand-cell-val cand-nowrap">${trackCount} 首</span><button type="button" class="field-use-btn${isExpanded ? " active" : ""}" data-toggle-tracks="${idx}" title="${isExpanded ? "收起曲目列表" : "展开查看曲目列表"}">${isExpanded ? "收起 ▴" : "展开 ▾"}</button><button type="button" class="field-use-btn" data-use="tracks" title="仅选用此版本的曲目列表">选</button></div>`
          : `<span style="color:#94a3b8;">0 首</span>`;
        let matchRowHtml = "";
        if (state.localFiles.length > 0 && c._local_eval && c._local_eval.valid) {
          const ev = c._local_eval;
          const durTxt = ev.avgDurationDiffSec !== null ? ` · Δ${ev.avgDurationDiffSec}s` : "";
          const shownRate = ev.contentMatchRate != null ? ev.contentMatchRate : ev.matchRate;
          const badgeHtml = c._is_best_local_match
            ? ev.isLowConfidence
              ? `<span class="best-match-tag low">⚠️ 相对最高 ${shownRate}%（偏低）</span>`
              : `<span class="best-match-tag">🏆 最佳匹配 ${shownRate}%</span>`
            : `<span class="cand-match-pill ${shownRate >= 95 ? "high" : shownRate >= 75 ? "mid" : "low"}">匹配 ${shownRate}%</span>`;
          const detailsList = Array.isArray(ev.mismatchDetails) && ev.mismatchDetails.length
            ? ev.mismatchDetails
            : [`匹配度 ${shownRate}%（${ev.matchedCount}/${ev.localCount} 曲${durTxt}）`];
          const tipHtml =
            `<div style="font-weight:700;margin-bottom:4px;">${escapeHtml(c.platform)} 匹配明细：${shownRate}%（${ev.matchedCount}/${ev.localCount} 曲${escapeHtml(durTxt)}）</div>` +
            detailsList.map((d) => `<div>• ${escapeHtml(d)}</div>`).join("");
          matchRowHtml = `<div class="cand-match-row"><span class="tooltip-wrap">${badgeHtml}<div class="tooltip-box">${tipHtml}</div></span><span class="cand-match-detail">${ev.matchedCount}/${ev.localCount}曲${durTxt}</span></div>`;
        }
        const typeValHtml = `<div>${escapeHtml(normType)}</div>${c.raw_type ? `<div class="cand-type-raw">${escapeHtml(c.raw_type)}</div>` : ""}`;
        const linkCellHtml = c.url
          ? `<div class="cand-link-stack"><a href="${escapeHtml(c.url)}" target="_blank" rel="noopener">查看</a><button type="button" class="field-use-btn" data-use="url" title="另起一行添加此链接到资料来源（不覆盖已有内容）">添加至参考资料</button><span class="cand-link-spacer" aria-hidden="true"></span></div>`
          : `<span style="color:#94a3b8;">-</span>`;
        const cleanNote = formatCleanEditionNote(c.platform, c.edition_note);
        const covLabel = `${c.platform}${cleanNote ? ` · ${cleanNote}` : ""}`;
        const covBadgeHtml = c.cover_url
          ? `<span class="cand-cover-badge" data-cover-url="${escapeHtml(c.cover_url)}" data-cover-label="${escapeHtml(covLabel)}" tabindex="0" title="悬浮查看高清封面">查看封面</span>`
          : "";
        const labelValHtml = c.label
          ? `<div>${escapeHtml(c.label)}</div>${
              c.platform === "Bandcamp" && c._label_trust === "low"
                ? `<div class="cand-label-low-trust" title="${escapeHtml(c._label_trust_reason || "疑为艺人个人账号名，非真实厂牌（低可信）")}">⚠️ 低可信（个人号）</div>`
                : ""
            }`
          : "-";
        tr.innerHTML = `
          <td><div class="cand-plat-head"><strong>${escapeHtml(c.platform)}</strong>${covBadgeHtml}</div><div style="font-size:11px;color:#667085">${escapeHtml(cleanNote)}</div>${matchRowHtml}</td>
          <td>${cellWithUse(escapeHtml(c.title || "-"), "title", !!c.title)}</td>
          <td>${cellWithUse(escapeHtml((c.artists || []).join(", ") || "-"), "artists", !!(c.artists && c.artists.length))}</td>
          <td class="cand-nowrap">${cellWithUse(escapeHtml(c.release_date || "-"), "release_date", !!c.release_date, "选", "仅选用此字段", true)}</td>
          <td>${cellWithUse(labelValHtml, "label", !!c.label)}</td>
          <td class="cand-type-cell">${cellWithUse(typeValHtml, "release_type", !!c.release_type, "选", "仅选用此字段", false)}</td>
          <td class="cand-nowrap">${tracksCellHtml}</td>
          <td class="cand-nowrap cand-center-cell">${linkCellHtml}</td>
          <td class="cand-nowrap cand-center-cell"><button type="button" class="btn btn-secondary btn-xs" data-use-all="1">全选用</button></td>`;
        tr.querySelectorAll("button[data-use]").forEach((btn) => {
          btn.addEventListener("click", () => applyCandidateField(idx, btn.dataset.use, btn));
        });
        const toggleBtn = tr.querySelector("button[data-toggle-tracks]");
        if (toggleBtn) {
          toggleBtn.addEventListener("click", () => {
            if (state.expandedCandTracks.has(idx)) state.expandedCandTracks.delete(idx);
            else state.expandedCandTracks.add(idx);
            renderCandidates();
          });
        }
        tr.querySelector("button[data-use-all]").addEventListener("click", () => {
          state.userActedDuringSearchSeq = state.searchSeq;
          applyCandidate(idx);
          $("searchStatus").textContent = `已一键全选用 ${c.platform}（${c.title}）的全部字段。`;
        });
        body.appendChild(tr);

        if (isExpanded && trackCount > 0) {
          const mode = state.settings.track_number_mode === "continuous" ? "continuous" : "per_disc";
          const modeLabel = mode === "continuous" ? "跨碟连续递增" : "跨碟重置为 1";
          const numbered = renumberTracks(c.tracks || [], mode);
          const fallbackArt = (c.artists || []).join(", ") || "同专辑艺人";
          const rowsHtml = numbered
            .map((t) => {
              const tArtNames = (t.artists || [])
                .map((a) => (typeof a === "string" ? a : a && a.name ? a.name : ""))
                .filter(Boolean);
              const artHtml = escapeHtml(tArtNames.length ? tArtNames.join(", ") : fallbackArt);
              return `<tr>
                <td class="cand-nowrap">${t.disc || 1}</td>
                <td class="cand-nowrap">${t.track_number}</td>
                <td>${artHtml}</td>
                <td>${escapeHtml(t.title || "-")}</td>
                <td class="cand-nowrap">${escapeHtml(fmtDuration(t.duration_sec))}</td>
              </tr>`;
            })
            .join("");
          const subTr = document.createElement("tr");
          subTr.className = "cand-tracks-row";
          subTr.innerHTML = `
            <td colspan="9">
              <div class="cand-tracks-box">
                <div class="cand-tracks-head">
                  <span>🎵 ${escapeHtml(c.platform)} 曲目列表（共 ${trackCount} 首 · 曲序模式：${modeLabel}）</span>
                </div>
                <div class="cand-tracks-scroll">
                  <table class="cand-tracks-table">
                    <thead>
                      <tr>
                        <th style="width:64px;">碟号</th>
                        <th style="width:64px;">曲序</th>
                        <th style="width:24%;">单曲艺人</th>
                        <th>单曲名称</th>
                        <th style="width:76px;">时长</th>
                      </tr>
                    </thead>
                    <tbody>${rowsHtml}</tbody>
                  </table>
                </div>
              </div>
            </td>`;
          body.appendChild(subTr);
        }
      });
      bindFloatingTips(body);
      bindCoverHoverBadges(body);
      renderFilteredCandidates();
    }

    function applyCandidate(idx, overrideDate = null) {
      const c = state.candidates[idx];
      if (!c) return;
      state.selectedCandidateIdx = idx;
      state.bestMatchModified = false;
      renderCandidates();

      $("fTitle").value = c.title || "";
      state.origAlbumTitle = c.title || "";
      state.formatSourceAlbumTitle = null;
      resetFmtDone("all");
      $("btnRestoreOrigAlbumTitle").classList.add("hidden");
      autoResize($("fTitle"));
      $("fType").value = normalizeNcmAlbumType(c.release_type);
      const lr = resolveAlbumLabel(c, state.candidates, state.settings.source_priority);
      $("fCompany").value = formatLabelDiscogs(lr.final_label || "", buildUpperWordOpts(state.settings));
      updateCompanyResolutionInfo(lr);
      const dr = resolveReleaseDate(c, state.candidates, state.settings.source_priority);
      const finalDate = overrideDate || dr.final_date || "";
      $("fDate").value = finalDate;
      validateDateInputUI(!!finalDate);
      updateDateResolutionInfo(dr);

      if (c.is_various_artists) {
        applyVariousArtistsState(true);
      } else {
        state.albumArtists = dedupeArtistBindings((c.artists || []).map((n) => bindArtistFromCache(n)));
        applyVariousArtistsState(false);
      }
      applyTracksFromCandidate(c);

      if (!overrideDate && c.url) {
        $("fSources").value = c.url;
      }
      if (state.localFiles.length) {
        renderPreImportBar();
        syncBestMatchBannerFromState();
      }
      scheduleUnlinkedArtistsPrefetch();
    }

    // --- Step 2: Audio Folder & Tracks ---
    function computeOverallMatch() {
      if (!state.hasScannedAudio || !state.tracks.length) return null;
      const issues = [];
      const dupBindings = collectDuplicateAudioBindings(state.tracks);

      if (!state.hasReferenceTracklist) {
        state.tracks.forEach((t, idx) => {
          const label = `Disc ${t.disc || 1} #${t.track_number || idx + 1}《${t.title || "未命名"}》`;
          if (!t._file) {
            issues.push(`${label}：未绑定本地音频`);
            return;
          }
          const ti = [];
          const fname = t.file_name || (t._file && t._file.name) || "";
          if (fname && !isAudioFormatSupported(fname)) {
            ti.push(`网易云不支持该格式（${getExt(fname)}），仅支持 FLAC / WAV / APE / MP3 / M4A`);
          }
          if (t.is_lossless === false) ti.push("非无损音频");
          const sz = (t._file && typeof t._file.size === "number" ? t._file.size : t.file_size) || 0;
          if (sz > MAX_AUDIO_SIZE_BYTES) {
            ti.push(`单音频超过网易云 500MB 上限（${fmtFileSizeMB(sz)}），请先剪切音频`);
          }
          if (ti.length) issues.push(`${label}：${ti.join("；")}`);
        });
        dupBindings.forEach((d) => {
          issues.push(`同一本地音频被重复绑定到多首曲目：${d.file_name} → ${d.scopes.join("、")}`);
        });
        return { rate: null, unableToMatch: true, issues, dupBindings };
      }

      let sum = 0;
      state.tracks.forEach((t, idx) => {
        const label = `Disc ${t.disc || 1} #${t.track_number || idx + 1}《${t.title || "未命名"}》`;
        if (!t._file) {
          issues.push(`${label}：未匹配到本地音频`);
          return;
        }
        const conf = typeof t.match_confidence === "number" ? t.match_confidence : 1;
        sum += conf;
        const ti = [...(t.match_issues || [])];
        const fname = t.file_name || (t._file && t._file.name) || "";
        if (fname && !isAudioFormatSupported(fname) && !ti.some((x) => x.includes("不支持该格式"))) {
          ti.push(`网易云不支持该格式（${getExt(fname)}），仅支持 FLAC / WAV / APE / MP3 / M4A`);
        }
        if (t.is_lossless === false && !ti.some((x) => x.includes("无损"))) ti.push("非无损音频");
        const sz = (t._file && typeof t._file.size === "number" ? t._file.size : t.file_size) || 0;
        if (sz > MAX_AUDIO_SIZE_BYTES && !ti.some((x) => x.includes("500MB"))) {
          ti.push(`单音频超过网易云 500MB 上限（${fmtFileSizeMB(sz)}），请先剪切音频`);
        }
        if (ti.length) issues.push(`${label}：${ti.join("；")}`);
        else if (conf < 0.99) issues.push(`${label}：匹配度 ${Math.round(conf * 100)}%`);
      });
      dupBindings.forEach((d) => {
        issues.push(`同一本地音频被重复绑定到多首曲目：${d.file_name} → ${d.scopes.join("、")}`);
      });
      const usedIds = new Set(state.tracks.map((t) => t.file_id).filter(Boolean));
      const pool = state.localFiles.some((f) => f.is_lossless)
        ? state.localFiles.filter((f) => f.is_lossless)
        : state.localFiles;
      pool.filter((f) => !usedIds.has(f.id)).forEach((f) => issues.push(`多余本地音频未匹配：${f.file_name}`));

      let rate = Math.round((sum / state.tracks.length) * 1000) / 10;
      if (issues.length && rate >= 100) rate = 99;
      return { rate, unableToMatch: false, issues, dupBindings };
    }

    function renderOverallMatchBadge() {
      const badge = $("overallMatchBadge");
      const info = computeOverallMatch();
      if (!info) {
        badge.classList.add("hidden");
        return;
      }
      badge.classList.remove("hidden", "perfect", "good", "imperfect", "neutral");
      if (info.unableToMatch) {
        badge.classList.add(info.issues.length ? "imperfect" : "neutral");
        badge.innerHTML = info.issues.length
          ? `⚠️ 匹配度：无法匹配（存在 ${info.issues.length} 项提醒，悬停查看）
            <div class="tooltip-box">
              <div style="font-weight:700;margin-bottom:4px;">未获取参考曲目列表（以下为音频校验提醒）：</div>
              ${info.issues.map((x) => `<div>• ${escapeHtml(x)}</div>`).join("")}
            </div>`
          : `ℹ️ 匹配度：无法匹配（未获取参考曲目列表）
            <div class="tooltip-box">
              <div>• 未选用资料来源的参考曲目列表，当前曲目由本地音频直接生成，无法计算匹配度；后续若在步骤 ① 选用曲目列表，将自动重新匹配。</div>
            </div>`;
        return;
      }
      const badgeState = classifyOverallMatchBadgeState(info.rate, info.issues.length > 0, state.settings.match_warn_threshold);
      if (badgeState === "perfect") {
        badge.classList.add("perfect");
        badge.innerHTML = "✅ 整体匹配度：100%（全部无损）";
      } else if (badgeState === "good") {
        badge.classList.add("good");
        badge.innerHTML = `
          整体匹配度：${info.rate}%（悬停看明细）
          <div class="tooltip-box">
            <div style="font-weight:700;margin-bottom:4px;">未达 100% 原因（含无损校验）：</div>
            ${info.issues.map((x) => `<div>• ${escapeHtml(x)}</div>`).join("")}
          </div>`;
      } else {
        badge.classList.add("imperfect");
        badge.innerHTML = `
          ⚠️ 整体匹配度：${info.rate}%（悬停看明细）
          <div class="tooltip-box">
            <div style="font-weight:700;margin-bottom:4px;">未达 100% 原因（含无损校验）：</div>
            ${info.issues.map((x) => `<div>• ${escapeHtml(x)}</div>`).join("")}
          </div>`;
      }
    }

    function renderOversizedBanner() {
      const banner = $("oversizedAudioBanner");
      if (!banner) return;
      const oversized = collectOversizedTracks(state.tracks);
      const unsupported = collectUnsupportedAudioTracks(state.tracks);
      if (!oversized.length && !unsupported.length) {
        banner.classList.add("hidden");
        banner.innerHTML = "";
        return;
      }
      const blocks = [];
      if (oversized.length) {
        blocks.push(
          `<div>⛔ 检测到 ${oversized.length} 首曲目绑定的单音频超过网易云 500MB 硬性限制，请先剪切音频后重新导入（未处理前禁止自动填表）：</div>` +
            oversized
              .map((x) => `<div style="font-weight:500;margin-top:3px;">• ${escapeHtml(x.scope)} - ${escapeHtml(x.file_name)}（${escapeHtml(x.size_text)} &gt; 500 MB）</div>`)
              .join("")
        );
      }
      if (unsupported.length) {
        blocks.push(
          `<div style="${oversized.length ? "margin-top:8px;" : ""}">⛔ 检测到 ${unsupported.length} 首曲目绑定了网易云不支持的音频格式（仅支持 FLAC / WAV / APE / MP3 / M4A），请先转码为 FLAC 或 WAV（未处理前禁止自动填表）：</div>` +
            unsupported
              .map((x) => `<div style="font-weight:500;margin-top:3px;">• ${escapeHtml(x.scope)} - ${escapeHtml(x.file_name)}（不支持格式 ${escapeHtml(x.ext)}）</div>`)
              .join("")
        );
      }
      banner.innerHTML = blocks.join("");
      banner.classList.remove("hidden");
    }

    function renderTracklistSourceBar() {
      const bar = $("tracklistSourceBar");
      const txt = $("tracklistSourceText");
      const sw = $("tracklistModeSwitch");
      const noRefWarn = $("noRefSelectedWarn");
      if (!bar || !txt || !sw) return;
      bar.classList.remove("ref-active", "local-active");

      const refBtn = sw.querySelector('button[data-tl-mode="reference"]');
      const localBtn = sw.querySelector('button[data-tl-mode="local"]');
      const hasRef = !!(state.referenceTracklistInfo && state.referenceTracklistInfo.candidate);
      const hasLocal = state.localFiles.length > 0;
      const isRefMode = !!(state.hasReferenceTracklist && hasRef);
      const isLocalMode = !isRefMode && hasLocal;

      if (noRefWarn) {
        if (!hasLocal) {
          noRefWarn.textContent = "⚠️ 当前未导入本地音频，请返回上方选择本地音频文件夹！";
          noRefWarn.classList.remove("hidden");
        } else if (!hasRef) {
          noRefWarn.textContent = "⚠️ 当前未选用参考曲目列表，请返回上方选用在线参考资料，否则只能使用本地匹配方式！";
          noRefWarn.classList.remove("hidden");
        } else {
          noRefWarn.classList.add("hidden");
        }
      }

      if (refBtn) {
        refBtn.disabled = !hasRef;
        refBtn.classList.toggle("active", isRefMode);
        refBtn.title = hasRef
          ? `与 ${state.referenceTracklistInfo.label} 智能匹配`
          : "请先在步骤 ① 选用参考曲目列表";
      }

      if (localBtn) {
        localBtn.disabled = !hasLocal;
        localBtn.classList.toggle("active", isLocalMode);
        localBtn.classList.toggle("seg-local", isLocalMode);
        localBtn.title = hasLocal
          ? "使用本地音频文件夹的标签/文件名生成曲目列表"
          : "请先导入本地音频文件夹";
      }

      const durTh = $("tracksDurationHeader");
      if (durTh) {
        durTh.textContent = isLocalMode ? "本地时长" : "官方时长";
      }

      if (isRefMode) {
        bar.classList.add("ref-active");
        txt.textContent = `📋 当前选用的在线参考曲目列表：${state.referenceTracklistInfo.label}`;
        txt.title = "";
      } else if (isLocalMode) {
        bar.classList.add("local-active");
        txt.textContent = hasRef
          ? "📁 使用本地文件夹内的曲目列表（已保留在线参考版本）"
          : "📁 使用本地文件夹内的曲目列表（尚未选用在线参考版本）";
        txt.title = hasRef ? `已保留在线参考版本：${state.referenceTracklistInfo.label}` : "";
      } else {
        txt.textContent = "📋 当前选用的在线参考曲目列表：尚未选用（请在步骤 ① 选用版本或直接导入本地音频文件夹）";
        txt.title = "";
      }
    }

    function bindTrackToLocalAudio(trk, af) {
      if (!trk || !af) return;
      const [sc, iss] = scoreAudioMatch(trk, af);
      trk.file_id = af.id;
      trk.file_path = af.file_path;
      trk.file_name = af.file_name;
      trk.file_size = af.file_size || (af.file && af.file.size) || 0;
      trk.is_oversized = !!af.is_oversized || isAudioOversized(trk.file_size);
      trk.file_duration_sec = af.duration_sec;
      trk._file = af.file;
      trk.is_lossless = af.is_lossless;
      trk.match_confidence = sc;
      trk.match_issues = iss;
    }

    function renderSwapSuggestBanner() {
      const box = $("swapSuggestBanner");
      if (!box) return;
      if (!state.hasReferenceTracklist || !state.hasScannedAudio || !state.tracks.length) {
        state.appliedSwapRecords = [];
        box.classList.add("hidden");
        box.innerHTML = "";
        return;
      }

      // Keep only previously applied swaps whose track bindings still match the swapped state
      const validApplied = (state.appliedSwapRecords || []).filter((rec) => {
        const tA = state.tracks[rec.idxA];
        const tB = state.tracks[rec.idxB];
        return tA && tB && tA.file_id === rec.swappedFileIdA && tB.file_id === rec.swappedFileIdB;
      });
      state.appliedSwapRecords = validApplied;

      const detected = detectSwappedAudioPairs(state.tracks);
      const rows = [];
      const seenKeys = new Set();

      validApplied.forEach((rec) => {
        seenKeys.add(rec.key);
        rows.push({
          ...rec,
          applied: true,
        });
      });

      detected.forEach((p) => {
        const tA = state.tracks[p.idxA];
        const tB = state.tracks[p.idxB];
        const key = `${p.idxA}-${p.idxB}:${tA?.file_id || ""}:${tB?.file_id || ""}`;
        if (seenKeys.has(key)) return;
        seenKeys.add(key);
        rows.push({
          key,
          idxA: p.idxA,
          idxB: p.idxB,
          labelA: p.labelA,
          labelB: p.labelB,
          curDiffA: p.curDiffA,
          curDiffB: p.curDiffB,
          origFileIdA: tA ? tA.file_id : null,
          origFileIdB: tB ? tB.file_id : null,
          swappedFileIdA: tB ? tB.file_id : null,
          swappedFileIdB: tA ? tA.file_id : null,
          applied: false,
        });
      });

      if (!rows.length) {
        box.classList.add("hidden");
        box.innerHTML = "";
        return;
      }

      box.innerHTML =
        `<div style="font-weight:700;margin-bottom:4px;">🔀 检测到疑似本地音频命名/曲序互换（偏差超 2 分钟且互换后与参考时长完全一致，建议试听确认）：</div>` +
        rows
          .map((item) => {
            const detail = item.applied
              ? `已互换音频，当前与参考时长误差均为 0s（原时长差 ${item.curDiffA}s / ${item.curDiffB}s）`
              : `当前时长差 ${item.curDiffA}s / ${item.curDiffB}s，互换音频后与参考时长误差均为 0s`;
            return `
          <div class="swap-suggest-row">
            <span>• ${escapeHtml(item.labelA)} ↔ ${escapeHtml(item.labelB)}（${detail}）</span>
            <span class="seg-switch seg-switch-sm" role="group" aria-label="曲目音频互换处理">
              <button type="button" class="seg-btn ${item.applied ? "active" : ""}" data-swap-action="apply" data-swap-key="${escapeHtml(item.key)}" title="互换这两首曲目绑定的本地音频">更改</button>
              <button type="button" class="seg-btn ${!item.applied ? "active seg-neutral" : ""}" data-swap-action="revert" data-swap-key="${escapeHtml(item.key)}" title="保持原始匹配，不互换音频">不更改</button>
            </span>
          </div>`;
          })
          .join("");

      box.querySelectorAll("button[data-swap-action]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const action = btn.dataset.swapAction;
          const key = btn.dataset.swapKey;
          const item = rows.find((r) => r.key === key);
          if (!item) return;
          const tA = state.tracks[item.idxA];
          const tB = state.tracks[item.idxB];
          if (!tA || !tB) return;

          if (action === "apply" && !item.applied) {
            const afA = state.localFiles.find((f) => f.id === item.origFileIdA);
            const afB = state.localFiles.find((f) => f.id === item.origFileIdB);
            if (!afA || !afB) return;
            bindTrackToLocalAudio(tA, afB);
            bindTrackToLocalAudio(tB, afA);
            state.appliedSwapRecords.push({
              key: item.key,
              idxA: item.idxA,
              idxB: item.idxB,
              labelA: item.labelA,
              labelB: item.labelB,
              curDiffA: item.curDiffA,
              curDiffB: item.curDiffB,
              origFileIdA: item.origFileIdA,
              origFileIdB: item.origFileIdB,
              swappedFileIdA: afB.id,
              swappedFileIdB: afA.id,
            });
            markBestMatchModified();
            renderTracks();
          } else if (action === "revert" && item.applied) {
            const afOrigA = state.localFiles.find((f) => f.id === item.origFileIdA);
            const afOrigB = state.localFiles.find((f) => f.id === item.origFileIdB);
            if (afOrigA) bindTrackToLocalAudio(tA, afOrigA);
            if (afOrigB) bindTrackToLocalAudio(tB, afOrigB);
            state.appliedSwapRecords = (state.appliedSwapRecords || []).filter((r) => r.key !== item.key);
            renderTracks();
          }
        });
      });
      box.classList.remove("hidden");
    }

    function renderTitleDiffSuggestBanner() {
      const box = $("titleDiffSuggestBanner");
      if (!box) return;
      // Strictly active ONLY in online reference tracklist mode!
      if (!state.hasReferenceTracklist || !state.hasScannedAudio || !state.tracks.length || !state.localFiles.length) {
        box.classList.add("hidden");
        box.innerHTML = "";
        return;
      }
      const diffs = detectLocalTitleDiffs(state.tracks, state.localFiles);
      if (!diffs.length) {
        box.classList.add("hidden");
        box.innerHTML = "";
        return;
      }
      box.innerHTML =
        `<div style="font-weight:700;margin-bottom:4px;">✏️ 检测到本地歌名与在线参考曲目存在疑似拼写差异（仅在线参考模式启用，可逐条选择更改或不更改）：</div>` +
        diffs
          .map(
            (d) => `
          <div class="title-diff-row">
            <span>• <strong>${escapeHtml(d.label)}</strong>：本地「${escapeHtml(d.localTitle)}」 是否更改为 参考「${escapeHtml(d.refTitle)}」？（相似度 ${d.simPct}%）</span>
            <span class="seg-switch seg-switch-sm" role="group" aria-label="拼写差异处理">
              <button type="button" class="seg-btn ${d.usingRef ? "active" : ""}" data-td-idx="${d.idx}" data-td-choice="ref" title="采用在线参考曲目名">更改</button>
              <button type="button" class="seg-btn ${d.usingLocal ? "active seg-neutral" : ""}" data-td-idx="${d.idx}" data-td-choice="local" title="保留本地音频曲目名">不更改</button>
            </span>
          </div>`
          )
          .join("");
      box.querySelectorAll("button[data-td-idx]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const ti = parseInt(btn.dataset.tdIdx, 10);
          const choice = btn.dataset.tdChoice;
          const item = diffs.find((x) => x.idx === ti);
          const trk = state.tracks[ti];
          if (!item || !trk) return;
          if (choice === "ref") {
            trk.title = item.refTitle;
            trk._orig_title = item.refTitle;
          } else {
            trk.title = item.localTitle;
            trk._orig_title = item.localTitle;
            markBestMatchModified();
          }
          renderTracks();
        });
      });
      box.classList.remove("hidden");
    }

    function renderAudioWarnings() {
      const box = $("audioWarnings");
      if (!box) return;
      const items = (state.localFolderWarnings || []).map((w) => ({
        text: String(w || "").replace(/^\s*⚠️\s*/, ""),
        kind: "plain",
      }));
      let unmatchedCount = 0;
      if (state.hasReferenceTracklist && state.hasScannedAudio && state.tracks.length && state.localFiles.length) {
        const supportedLossless = state.localFiles.filter((f) => f.is_lossless && isAudioFormatSupported(f.ext || f.file_name));
        const supportedAny = state.localFiles.filter((f) => isAudioFormatSupported(f.ext || f.file_name));
        const pool = supportedLossless.length ? supportedLossless : supportedAny.length ? supportedAny : state.localFiles;
        const missing = state.tracks.filter((t) => !t._file).length;
        const boundIds = new Set(state.tracks.map((t) => t.file_id).filter(Boolean));
        unmatchedCount = pool.filter((f) => !boundIds.has(f.id)).length;
        if (missing > 0) {
          items.push({ text: `有 ${missing} 首官方曲目未匹配到本地音频文件，请手动检查或指定。`, kind: "plain" });
        }
        if (unmatchedCount > 0) {
          items.push({
            text: `有 ${unmatchedCount} 个本地音频未被匹配到官方曲目表（可能是 Bonus Track）。`,
            kind: "unmatched_local",
          });
        }
      }
      if (!items.length) {
        box.classList.add("hidden");
        box.innerHTML = "";
        return;
      }
      box.innerHTML = items
        .map((w) => {
          if (w.kind === "unmatched_local") {
            return `<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;"><span>⚠️ ${escapeHtml(w.text)}</span><button type="button" id="btnAppendUnmatchedLocal" class="btn btn-secondary btn-xs">+ 一键追加这 ${unmatchedCount} 首未匹配音频</button></div>`;
          }
          return `<div>⚠️ ${escapeHtml(w.text)}</div>`;
        })
        .join("");
      const appendBtn = box.querySelector("#btnAppendUnmatchedLocal");
      if (appendBtn) {
        appendBtn.addEventListener("click", () => {
          const fmtSelect = $("trackTitleFormatSelect");
          const formatMode = (fmtSelect && fmtSelect.value) || state.settings.default_title_format || "title_all";
          const res = buildTracksFromUnmatchedLocalFiles(state.tracks, state.localFiles, {
            isVA: $("fIsVA").checked,
            albumArtists: state.albumArtists.map((a) => a.name).filter(Boolean),
            albumTitle: $("fTitle").value.trim(),
            releaseGroup: (state.localProfile && state.localProfile.releaseGroup) || "",
            formatMode,
            customUpperWords: buildUpperWordOpts(state.settings),
            trackNumberMode: state.settings.track_number_mode || "per_disc",
          });
          if (!res.appendedCount) return;
          // Bind any newly appended track artists from local artist cache
          const startIdx = state.tracks.length;
          for (let i = startIdx; i < res.tracks.length; i++) {
            const trk = res.tracks[i];
            if (trk && Array.isArray(trk.artists) && trk.artists.length) {
              trk.artists = dedupeArtistBindings(trk.artists.map((a) => bindArtistFromCache(a.name)));
            }
          }
          state.tracks = res.tracks;
          state.appliedSwapRecords = [];
          if (state.discSmartInfo) state.discSmartInfo.manualAdjusted = true;
          markBestMatchModified();
          scheduleUnlinkedArtistsPrefetch();
          renderTracks();
        });
      }
      box.classList.remove("hidden");
    }

    function hideTrackSplitOverlay() {
      const ov = $("trackSplitOverlay");
      if (!ov) return;
      ov.classList.add("hidden");
      ov.dataset.splitIdx = "";
    }

    function rescoreBoundTracks(tracks) {
      if (!state.hasReferenceTracklist || !state.localFiles.length) return;
      const afMap = new Map(state.localFiles.map((f) => [f.id, f]));
      (tracks || []).forEach((trk) => {
        if (trk.file_id && afMap.has(trk.file_id)) {
          const [sc, iss] = scoreAudioMatch(trk, afMap.get(trk.file_id));
          trk.match_confidence = sc;
          trk.match_issues = iss;
        }
      });
    }

    function renderDiscSmartBanner() {
      const box = $("discSmartBanner");
      if (!box) return;
      const info = state.discSmartInfo;
      // Only show banner when smart disc engine auto-merged a multi-disc reference into a single disc
      if (!state.hasReferenceTracklist || !info || !state.tracks.length || info.appliedMultiDisc || info.manualAdjusted) {
        box.classList.add("hidden");
        box.innerHTML = "";
        return;
      }
      box.innerHTML =
        `<span>💿 智能分碟：参考资料原为 ${info.rawDiscCount} 碟（${escapeHtml(info.reason)}）</span>` +
        `<span class="disc-smart-actions"><button type="button" class="btn btn-secondary btn-xs" data-disc-act="restore">恢复原始 ${info.rawDiscCount} 碟</button></span>`;
      box.querySelectorAll("button[data-disc-act]").forEach((btn) => {
        btn.addEventListener("click", () => {
          state.tracks = applySmartDiscDecision(state.tracks, true, state.settings.track_number_mode);
          rescoreBoundTracks(state.tracks);
          state.appliedSwapRecords = [];
          info.appliedMultiDisc = true;
          info.manualAdjusted = false;
          markBestMatchModified();
          renderTracks();
        });
      });
      box.classList.remove("hidden");
    }

    function renderTracks() {
      hideFloatingTip();
      hideTrackTitleMenu();
      hideTrackSplitOverlay();
      renderTracklistSourceBar();
      renderDiscSmartBanner();
      renderOverallMatchBadge();
      renderAudioWarnings();
      renderOversizedBanner();
      renderSwapSuggestBanner();
      renderTitleDiffSuggestBanner();
      const body = $("tracksBody");
      if (!state.tracks.length) {
        body.innerHTML = `<tr><td colspan="11" class="empty-cell">暂无曲目</td></tr>`;
        refreshFormatNormCard();
        return;
      }
      const albumLangsText = state.albumLanguages.length ? state.albumLanguages.join("/") : "未设";
      const albumGenresText = state.albumGenres.length ? state.albumGenres.join("/") : "未设";
      const isVA = $("fIsVA").checked;
      const dupFileIds = new Set();
      const fileBindCounts = new Map();
      state.tracks.forEach((tr) => {
        if (tr.file_id) fileBindCounts.set(tr.file_id, (fileBindCounts.get(tr.file_id) || 0) + 1);
      });
      for (const [fid, cnt] of fileBindCounts.entries()) {
        if (cnt > 1) dupFileIds.add(fid);
      }

      const afById = new Map((state.localFiles || []).map((f) => [f.id, f]));
      const titleCleanBaseCtx = {
        albumArtists: (state.albumArtists || []).map((a) => a.name).concat(state.localProfile && state.localProfile.artist ? [state.localProfile.artist] : []),
        albumTitle: ($("fTitle") && $("fTitle").value.trim()) || (state.localProfile && state.localProfile.album) || "",
        releaseGroup: (state.localProfile && state.localProfile.releaseGroup) || "",
        formatMode: ($("trackTitleFormatSelect") && $("trackTitleFormatSelect").value) || state.settings.default_title_format || "title_all",
        customUpperWords: buildUpperWordOpts(state.settings),
      };

      body.innerHTML = "";
      let dragTrackFrom = -1;
      const clearTrackDragIndicators = () => {
        body.querySelectorAll("tr").forEach((r) => r.classList.remove("drag-over-top", "drag-over-bottom", "dragging"));
      };
      state.tracks.forEach((t, idx) => {
        const tr = document.createElement("tr");
        tr.dataset.trackIdx = String(idx);
        let confHtml = "-";
        if (state.hasScannedAudio || t._file) {
          const isDup = !!(t.file_id && dupFileIds.has(t.file_id));
          const dupTag = isDup ? `<span class="oversized-tag">重复绑定</span>` : "";
          if (!state.hasReferenceTracklist) {
            if (!t._file) {
              confHtml = `<span class="tooltip-wrap conf-na">无法匹配 <span class="lossy-tag">未绑定</span><div class="tooltip-box">• 未获取参考曲目列表，且当前曲目未绑定本地音频</div></span>`;
            } else {
              const sz = (t._file && typeof t._file.size === "number" ? t._file.size : t.file_size) || 0;
              const oversized = sz > MAX_AUDIO_SIZE_BYTES || !!t.is_oversized;
              const fname = t.file_name || (t._file && t._file.name) || "";
              const unsupported = !!(fname && !isAudioFormatSupported(fname));
              const lossy = t.is_lossless === false ? `<span class="lossy-tag">有损</span>` : "";
              const overTag = oversized ? `<span class="oversized-tag">超500M</span>` : "";
              const unsupTag = unsupported ? `<span class="oversized-tag">不支持格式</span>` : "";
              const iss = ["未获取参考曲目列表，无法计算匹配度"];
              if (unsupported) iss.push(`网易云不支持该格式（${getExt(fname)}），仅支持 FLAC / WAV / APE / MP3 / M4A`);
              if (t.is_lossless === false) iss.push("非无损音频");
              if (oversized) iss.push(`单音频超过网易云 500MB 上限（${fmtFileSizeMB(sz)}），请先剪切音频`);
              if (isDup) iss.push("该本地音频已被重复绑定到多首曲目，请检查");
              const cls = oversized || unsupported || isDup ? "conf-low" : "conf-na";
              confHtml = `<span class="tooltip-wrap ${cls}">无法匹配 ${unsupTag}${overTag}${dupTag}${lossy}<div class="tooltip-box">${iss.map((x) => `<div>• ${escapeHtml(x)}</div>`).join("")}</div></span>`;
            }
          } else if (!t._file) {
            confHtml = `<span class="tooltip-wrap conf-low">0%<div class="tooltip-box">• 未匹配到本地音频文件</div></span>`;
          } else {
            const pct = Math.round((typeof t.match_confidence === "number" ? t.match_confidence : 1) * 100);
            const sz = (t._file && typeof t._file.size === "number" ? t._file.size : t.file_size) || 0;
            const oversized = sz > MAX_AUDIO_SIZE_BYTES || !!t.is_oversized;
            const fname = t.file_name || (t._file && t._file.name) || "";
            const unsupported = !!(fname && !isAudioFormatSupported(fname));
            const cls = oversized || unsupported || isDup ? "conf-low" : pct >= 95 ? "conf-high" : pct >= 60 ? "conf-mid" : "conf-low";
            const lossy = t.is_lossless === false ? `<span class="lossy-tag">有损</span>` : "";
            const overTag = oversized ? `<span class="oversized-tag">超500M</span>` : "";
            const unsupTag = unsupported ? `<span class="oversized-tag">不支持格式</span>` : "";
            const iss = [...(t.match_issues || [])];
            if (unsupported && !iss.some((x) => x.includes("不支持该格式"))) {
              iss.push(`网易云不支持该格式（${getExt(fname)}），仅支持 FLAC / WAV / APE / MP3 / M4A`);
            }
            if (t.is_lossless === false && !iss.some((x) => x.includes("无损"))) iss.push("非无损音频");
            if (oversized && !iss.some((x) => x.includes("500MB"))) {
              iss.push(`单音频超过网易云 500MB 上限（${fmtFileSizeMB(sz)}），请先剪切音频`);
            }
            if (isDup) iss.push("该本地音频已被重复绑定到多首曲目，请检查");
            confHtml = pct < 100 || iss.length || oversized || unsupported || isDup
              ? `<span class="tooltip-wrap ${cls}">${pct}% ${unsupTag}${overTag}${dupTag}${lossy}<div class="tooltip-box">${(iss.length ? iss : [`匹配度 ${pct}%`]).map((x) => `<div>• ${escapeHtml(x)}</div>`).join("")}</div></span>`
              : `<span class="${cls}">100%</span>`;
          }
        }

        const pills = (t.artists || [])
          .map((a, ai) => {
            const linked = !!a.ncm_id && !a.unlinked;
            const txt = linked ? `${a.name} (${a.ncm_id})` : `${a.name} (未关联)`;
            return `<span class="track-artist-pill ${linked ? "bound" : "unlinked"}">${escapeHtml(txt)}<button type="button" data-act="edit-tr-a" data-aidx="${ai}">🔍</button><button type="button" data-act="del-tr-a" data-aidx="${ai}">✕</button></span>`;
          })
          .join("");

        const trLangs = t.languages && t.languages.length ? t.languages : t.language ? normalizeLanguageList(t.language, []) : null;
        const trLangLabel = trLangs && trLangs.length ? trLangs.join("/") : `继承(${albumLangsText})`;
        const trLangCustom = !!(trLangs && trLangs.length);

        const trGenreLabel = t.genres && t.genres.length ? t.genres.join("/") : `继承(${albumGenresText})`;
        const trGenreCustom = !!(t.genres && t.genres.length);

        const fileOpts = [`<option value="">-- 未绑定音频 --</option>`]
          .concat(
            state.localFiles.map(
              (f) => `<option value="${escapeHtml(f.id)}" ${t.file_id === f.id ? "selected" : ""}>D${f.disc} ${escapeHtml(f.file_name)}${f.is_ncm_supported === false ? " [不支持格式]" : ""}${f.is_oversized ? ` [超500M · ${fmtFileSizeMB(f.file_size)}]` : ""}${f.is_lossless ? "" : " [有损]"} (${fmtDuration(f.duration_sec)})</option>`
            )
          )
          .join("");

        const boundAf = t.file_id ? afById.get(t.file_id) : null;
        const canDropTitle = !!(state.hasReferenceTracklist && t._file && boundAf);
        const refTitleOpt = (typeof t._ref_title === "string" && t._ref_title.trim() ? t._ref_title : t.title || "").trim();
        const localTitleOpt = canDropTitle
          ? formatLocalFilenameAsTitle(boundAf, {
              ...titleCleanBaseCtx,
              trackArtists: (t.artists || []).map((a) => a.name),
            })
          : "";
        const titleCellHtml = canDropTitle
          ? `<div class="track-title-cell"><textarea class="auto-wrap-input" rows="1" data-k="title">${escapeHtml(t.title || "")}</textarea><button type="button" class="track-title-drop-btn" data-act="open-title-menu" title="切换：① 官方资料曲目名 / ② 本地格式化文件名">▾</button></div>`
          : `<textarea class="auto-wrap-input" rows="1" data-k="title">${escapeHtml(t.title || "")}</textarea>`;

        const inheritChecked = !isVA && t.inherit_album_artists !== false;
        const curDisc = Math.max(1, parseInt(t.disc || 1, 10) || 1);
        const prevDisc = idx > 0 ? Math.max(1, parseInt(state.tracks[idx - 1].disc || 1, 10) || 1) : curDisc;
        if (idx > 0 && curDisc > prevDisc) {
          tr.classList.add("disc-boundary-row");
        }
        tr.innerHTML = `
          <td class="drag-handle-cell"><span class="drag-handle" title="按住拖动调整曲目顺序">⋮⋮</span></td>
          <td class="disc-num-cell"><span class="disc-num-badge disc-c-${(curDisc - 1) % 4}" title="碟号已锁定：将鼠标移至两首曲目之间的横线上可点击「分碟 / 取消分碟」">${curDisc}</span></td>
          <td class="track-num-cell"><span class="track-num-badge" title="曲序已锁定自动计算，请拖动左侧 ⋮⋮ 调整顺序或通过行间横线分碟">${t.track_number || idx + 1}</span></td>
          <td>${titleCellHtml}</td>
          <td style="text-align:center;">${fmtDuration(t.duration_sec)}</td>
          <td>
            <div class="track-artist-cell">
              <div class="track-artist-controls">
                <label class="track-inherit-toggle ${isVA ? "disabled" : ""}">
                  <input type="checkbox" data-act="toggle-inherit" ${inheritChecked ? "checked" : ""} ${isVA ? "disabled" : ""} /> 继承专辑艺人
                </label>
                <button type="button" class="btn btn-secondary btn-xs" data-act="add-tr-artist">+ 艺人</button>
              </div>
              ${pills ? `<div class="track-artist-pills">${pills}</div>` : ""}
            </div>
          </td>
          <td><button type="button" class="btn ${trLangCustom ? "btn-ghost" : "btn-secondary"} btn-xs track-genre-btn" data-act="edit-tr-lang">${escapeHtml(trLangLabel)}</button></td>
          <td><button type="button" class="btn ${trGenreCustom ? "btn-ghost" : "btn-secondary"} btn-xs track-genre-btn" data-act="edit-tr-genre">${escapeHtml(trGenreLabel)}</button></td>
          <td${state.localFiles.length ? "" : ' style="text-align:center;"'}>${state.localFiles.length ? `<select data-k="file_id">${fileOpts}</select>` : `<span style="font-size:11.5px;color:#94a3b8">未导入本地音频</span>`}</td>
          <td style="text-align:center;">${confHtml}</td>
          <td style="text-align:center;"><button type="button" class="btn btn-secondary btn-xs" data-act="del" style="white-space:nowrap;">删除</button></td>`;

        tr.querySelectorAll("input[data-k], textarea[data-k]").forEach((inp) => {
          if (inp.tagName === "TEXTAREA") {
            setTimeout(() => autoResize(inp), 0);
            inp.addEventListener("input", () => {
              if (inp.value.includes("\n")) inp.value = inp.value.replace(/[\r\n]+/g, " ");
              autoResize(inp);
              t.title = inp.value;
              t._orig_title = inp.value;
              delete t._format_source_title;
              resetFmtDone("tracks");
              refreshFormatNormCard();
            });
          }
          inp.addEventListener("change", () => {
            const k = inp.dataset.k;
            if (k === "title") {
              t.title = inp.value.replace(/[\r\n]+/g, " ").trim();
              t._orig_title = t.title;
              delete t._format_source_title;
              resetFmtDone("tracks");
              markBestMatchModified();
              renderTitleDiffSuggestBanner();
              refreshFormatNormCard();
            }
          });
        });

        const titleDropBtn = tr.querySelector("[data-act='open-title-menu']");
        if (titleDropBtn && canDropTitle) {
          titleDropBtn.addEventListener("click", (ev) => {
            ev.stopPropagation();
            openTrackTitleMenu(titleDropBtn.parentElement || titleDropBtn, idx, refTitleOpt, localTitleOpt);
          });
        }

        tr.querySelector("[data-act='toggle-inherit']").addEventListener("change", (e) => {
          t.inherit_album_artists = e.target.checked;
        });
        tr.querySelector("[data-act='edit-tr-lang']").addEventListener("click", () => {
          openLangPickerModal({ type: "track", trackIndex: idx }, "common");
        });
        const fSel = tr.querySelector("select[data-k='file_id']");
        if (fSel) {
          fSel.addEventListener("change", () => {
            const found = state.localFiles.find((f) => f.id === fSel.value);
            t.file_id = found ? found.id : null;
            t.file_path = found ? found.file_path : null;
            t.file_name = found ? found.file_name : null;
            t.file_size = found ? found.file_size || (found.file && found.file.size) || 0 : 0;
            t.is_oversized = found ? !!found.is_oversized || isAudioOversized(t.file_size) : false;
            t.file_duration_sec = found ? found.duration_sec : null;
            t._file = found ? found.file : null;
            t.is_lossless = found ? found.is_lossless : null;
            const issues = [];
            if (!found) {
              issues.push("未匹配到本地音频");
            } else {
              if (found.is_ncm_supported === false) issues.push(`网易云不支持该格式（${found.ext}），仅支持 FLAC / WAV / APE / MP3 / M4A`);
              if (!found.is_lossless) issues.push(`非无损音频（${found.ext}）`);
              if (t.is_oversized) issues.push(`单音频超过网易云 500MB 上限（${fmtFileSizeMB(t.file_size)}），请先剪切音频`);
            }
            t.match_confidence = !found ? 0 : found.is_ncm_supported === false ? 0.35 : t.is_oversized ? 0.5 : found.is_lossless ? 1 : 0.6;
            t.match_issues = issues;
            renderTracks();
          });
        }
        tr.querySelector("[data-act='add-tr-artist']").addEventListener("click", () => openArtistPicker({ type: "add-track", trackIndex: idx }, ""));
        tr.querySelectorAll("[data-act='edit-tr-a']").forEach((btn) => {
          btn.addEventListener("click", () => {
            const ai = parseInt(btn.dataset.aidx, 10);
            openArtistPicker({ type: "edit-track", trackIndex: idx, artistIndex: ai }, t.artists[ai]?.name || "");
          });
        });
        tr.querySelectorAll("[data-act='del-tr-a']").forEach((btn) => {
          btn.addEventListener("click", () => {
            t.artists.splice(parseInt(btn.dataset.aidx, 10), 1);
            renderTracks();
          });
        });
        tr.querySelector("[data-act='edit-tr-genre']").addEventListener("click", () => openTrackGenreModal(idx));
        tr.querySelector("[data-act='del']").addEventListener("click", () => {
          state.tracks.splice(idx, 1);
          state.appliedSwapRecords = [];
          if (!state.tracks.length) {
            state.hasReferenceTracklist = false;
            state.discSmartInfo = null;
          } else {
            state.tracks = normalizeContiguousDiscs(state.tracks, state.settings.track_number_mode);
            rescoreBoundTracks(state.tracks);
            if (state.discSmartInfo) state.discSmartInfo.manualAdjusted = true;
          }
          markBestMatchModified();
          renderTracks();
        });

        const handleEl = tr.querySelector(".drag-handle");
        if (handleEl) {
          const enableDrag = () => { tr.draggable = true; };
          const disableDrag = () => { if (dragTrackFrom < 0) tr.draggable = false; };
          handleEl.addEventListener("pointerdown", enableDrag);
          handleEl.addEventListener("mousedown", enableDrag);
          handleEl.addEventListener("pointerup", disableDrag);
        }
        tr.addEventListener("dragstart", (e) => {
          dragTrackFrom = idx;
          state.draggingTrackIdx = idx;
          hideTrackSplitOverlay();
          tr.classList.add("dragging");
          if (e.dataTransfer) {
            e.dataTransfer.effectAllowed = "move";
            try { e.dataTransfer.setData("text/plain", String(idx)); } catch (_) {}
          }
        });
        tr.addEventListener("dragover", (e) => {
          if (dragTrackFrom < 0 || dragTrackFrom === idx) return;
          e.preventDefault();
          if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
          const rect = tr.getBoundingClientRect();
          const placeAfter = e.clientY > rect.top + rect.height / 2;
          body.querySelectorAll("tr").forEach((r) => {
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
          const fromIdx = dragTrackFrom;
          dragTrackFrom = -1;
          state.draggingTrackIdx = -1;
          tr.draggable = false;
          clearTrackDragIndicators();
          if (fromIdx < 0 || fromIdx === idx) return;
          const rect = tr.getBoundingClientRect();
          const placeAfter = e.clientY > rect.top + rect.height / 2;
          const insertIdx = computeDropInsertIndex(fromIdx, idx, placeAfter);
          if (insertIdx === fromIdx) return;
          const targetDisc = parseInt(state.tracks[idx]?.disc || 1, 10) || 1;
          let reordered = reorderArrayItem(state.tracks, fromIdx, insertIdx);
          if (reordered[insertIdx]) reordered[insertIdx].disc = targetDisc;
          reordered = normalizeContiguousDiscs(reordered, state.settings.track_number_mode);
          rescoreBoundTracks(reordered);
          state.tracks = reordered;
          state.appliedSwapRecords = [];
          if (state.discSmartInfo) state.discSmartInfo.manualAdjusted = true;
          markBestMatchModified();
          renderTracks();
        });
        tr.addEventListener("dragend", () => {
          dragTrackFrom = -1;
          state.draggingTrackIdx = -1;
          tr.draggable = false;
          clearTrackDragIndicators();
        });

        body.appendChild(tr);
      });
      bindFloatingTips(body);
      refreshFormatNormCard();
    }

    function openTrackGenreModal(trackIdx) {
      const t = state.tracks[trackIdx];
      if (!t) return;
      state.trackGenreTargetIdx = trackIdx;
      state.trackGenreTemp = (t.genres ? [...t.genres] : [...state.albumGenres]).slice(0, MAX_NCM_GENRES);
      $("trackGenreModalTitle").textContent = `单曲曲风：${t.title || `第 ${trackIdx + 1} 首`}（最多 ${MAX_NCM_GENRES} 个）`;
      renderTrackGenreGrid();
      $("trackGenreModal").classList.remove("hidden");
    }

    function renderTrackGenreGrid() {
      const grid = $("trackGenreGrid");
      const hint = $("trackGenreLimitHint");
      const inheritBar = $("trackGenreInheritBar");
      const t = state.tracks[state.trackGenreTargetIdx];
      const count = state.trackGenreTemp.length;
      const isFull = count >= MAX_NCM_GENRES;

      if (inheritBar) {
        if (state.albumGenres.length) {
          inheritBar.classList.remove("hidden");
          inheritBar.innerHTML = `
            <div class="album-inherit-head">
              <span>📦 专辑已选曲风（点选保留其中单个 / 多个，或下方自选其他）：</span>
              <div style="display:flex;gap:4px;">
                <button type="button" class="btn btn-secondary btn-xs" data-gi-act="all">全选继承</button>
                <button type="button" class="btn btn-secondary btn-xs" data-gi-act="clear">清空重选</button>
              </div>
            </div>
            <div class="album-inherit-pills">
              ${state.albumGenres
                .map((g) => {
                  const active = state.trackGenreTemp.includes(g);
                  const dis = !active && isFull;
                  return `<button type="button" class="inherit-pill${active ? " active" : ""}${dis ? " exclusive-locked" : ""}" data-gi-val="${escapeHtml(g)}" ${
                    dis ? `disabled title="已达 3 个曲风上限，请先取消已选项"` : ""
                  }>${active ? "✓" : "+"} ${escapeHtml(g)}</button>`;
                })
                .join("")}
            </div>`;
          inheritBar.querySelector("[data-gi-act='all']").addEventListener("click", () => {
            state.trackGenreTemp = [...state.albumGenres].slice(0, MAX_NCM_GENRES);
            renderTrackGenreGrid();
          });
          inheritBar.querySelector("[data-gi-act='clear']").addEventListener("click", () => {
            state.trackGenreTemp = [];
            renderTrackGenreGrid();
          });
          inheritBar.querySelectorAll("button[data-gi-val]").forEach((btn) => {
            btn.addEventListener("click", () => {
              const res = toggleGenreSelection(state.trackGenreTemp, btn.dataset.giVal, MAX_NCM_GENRES);
              if (res.blocked) return;
              state.trackGenreTemp = res.list;
              renderTrackGenreGrid();
            });
          });
        } else {
          inheritBar.classList.add("hidden");
          inheritBar.innerHTML = "";
        }
      }

      if (hint) {
        const keptInherited = state.albumGenres.filter((g) => state.trackGenreTemp.includes(g));
        const extraCustom = state.trackGenreTemp.filter((g) => !state.albumGenres.includes(g));
        const parts = [];
        if (keptInherited.length) parts.push(`继承自专辑：${keptInherited.join(" / ")}`);
        if (extraCustom.length) parts.push(`单曲自选：${extraCustom.join(" / ")}`);
        const detailNote = parts.length ? `（${parts.join("；")}）` : "";
        hint.textContent = isFull
          ? `已选 ${count}/${MAX_NCM_GENRES}，已达网易云曲风上限${detailNote}；如需更换请先取消已选项。`
          : `已选 ${count}/${MAX_NCM_GENRES}${detailNote}，还可再选 ${MAX_NCM_GENRES - count} 个（也可取消已选项后重选）。`;
        hint.style.color = isFull ? "#b91c1c" : "#64748b";
      }
      grid.innerHTML = NCM_GENRES.map((g) => {
        const sel = state.trackGenreTemp.includes(g);
        const dis = !sel && isFull;
        return `<button type="button" class="genre-opt ${sel ? "selected" : ""}" data-g="${escapeHtml(g)}" ${
          dis ? `disabled title="网易云最多只支持 ${MAX_NCM_GENRES} 个曲风，请先取消已选项"` : ""
        }>${escapeHtml(g)}</button>`;
      }).join("");
      grid.querySelectorAll("button[data-g]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const g = btn.dataset.g;
          const res = toggleGenreSelection(state.trackGenreTemp, g, MAX_NCM_GENRES);
          if (res.blocked) return;
          state.trackGenreTemp = res.list;
          renderTrackGenreGrid();
        });
      });
    }

    // --- Step 3: Covers ---
    function getAllCovers() {
      return [...state.webCovers, ...state.localCovers];
    }

    async function probeWebCovers() {
      const pending = (state.webCovers || []).filter((cov) => cov && !(cov.width && cov.height) && !cov._probing);
      if (!pending.length) return;
      await runWithConcurrency(pending, 3, async (cov) => {
        if (cov.width && cov.height) return;
        cov._probing = true;
        try {
          await fetchRemoteCoverBlob(cov);
          if (state.selectedCover && state.selectedCover.id === cov.id && !evaluateCoverResolution(cov.width, cov.height).allowed) {
            state.selectedCover = null;
            state.processedCover = null;
            $("processedCoverBox").innerHTML = `<span class="empty-cell">请在左侧点选一张封面</span>`;
            $("coverModeBtns").classList.add("hidden");
            $("coverMetaInfo").textContent = "";
          }
          renderCoverPool();
        } catch (_) {
        } finally {
          cov._probing = false;
        }
      });
    }

    function renderCoverPool() {
      const grid = $("coverGrid");
      const srcHint = $("coverPoolSourceHint");
      const all = getAllCovers();
      if (srcHint) srcHint.classList.toggle("hidden", !all.length);
      if (!all.length) {
        if (coverFloatSource === "pool") hideCoverFloatPreview();
        grid.classList.add("is-empty");
        grid.innerHTML = `<div class="empty-cell">暂无封面候选</div>`;
        return;
      }
      grid.classList.remove("is-empty");
      grid.innerHTML = "";
      let maxAllowedPixels = 0;
      all.forEach((c) => {
        if (!c || !(c.width > 0 && c.height > 0)) return;
        if (!evaluateCoverResolution(c.width, c.height).allowed) return;
        const px = c.width * c.height;
        if (px > maxAllowedPixels) maxAllowedPixels = px;
      });
      const canHighlightBestRes = all.length >= 2 && maxAllowedPixels > 0;
      all.forEach((c) => {
        const resEval = evaluateCoverResolution(c.width, c.height);
        const disallowed = !resEval.allowed;
        const isHighestRes =
          canHighlightBestRes && !disallowed && c.width > 0 && c.height > 0 && c.width * c.height === maxAllowedPixels;
        const item = document.createElement("div");
        item.className = `cover-item ${!disallowed && state.selectedCover && state.selectedCover.id === c.id ? "active" : ""}${disallowed ? " disallowed" : ""}${isHighestRes ? " is-highest-res" : ""}`;
        if (disallowed && resEval.message) item.title = resEval.message;
        else if (isHighestRes) item.title = "当前候选池中分辨率最高";
        const dims = c.width && c.height ? `${c.width}×${c.height} (${c.ratio}:1)` : "加载尺寸中...";
        const thumbSrc = c.preview_url || c.url || "";
        const warnCls = resEval.level === "blocked" ? "cover-warn-red" : "cover-warn-amber";
        const warnMsg = resEval.message || c.warning || "";
        const rawEdition = formatCleanEditionNote(c.source, c.edition_note);
        const rawLabel = String(c.label || "").trim();
        const editionText = rawEdition || (rawLabel && rawLabel !== c.source ? rawLabel : "");
        const hoverLabel = [c.source, editionText].filter(Boolean).join(" · ") || "专辑封面";
        item.innerHTML = `
          <div class="cover-thumb-wrap">
            ${isHighestRes ? `<span class="cover-best-res-badge">★ 最高分辨率</span>` : ""}
            ${thumbSrc ? `<img src="${escapeHtml(thumbSrc)}" alt="${escapeHtml(c.source)}" /><span class="cover-hover-pill" tabindex="0" aria-label="悬浮查看大图">查看大图</span>` : `<span class="sub-hint">加载中</span>`}
          </div>
          <div class="cover-info">
            <div class="cover-source">${escapeHtml(c.source)}</div>
            ${editionText ? `<div class="cover-edition" title="${escapeHtml(editionText)}">${escapeHtml(editionText)}</div>` : ""}
            <div class="cover-dims">${escapeHtml(dims)}</div>
            ${warnMsg ? `<div class="${warnCls}">${escapeHtml(warnMsg)}</div>` : ""}
          </div>`;
        const thumbWrap = item.querySelector(".cover-thumb-wrap");
        const hoverPill = item.querySelector(".cover-hover-pill");
        if (hoverPill && thumbSrc) {
          const openPreview = () =>
            showCoverFloatPreview(thumbWrap || hoverPill, c.url || "", hoverLabel, {
              coverObj: c,
              source: "pool",
              anchorMode: "side",
            });
          hoverPill.addEventListener("mouseenter", openPreview);
          hoverPill.addEventListener("mouseleave", hideCoverFloatPreview);
          hoverPill.addEventListener("focus", openPreview);
          hoverPill.addEventListener("blur", hideCoverFloatPreview);
        }
        if (!disallowed) {
          item.addEventListener("click", () => {
            hideCoverFloatPreview();
            selectCover(c, "auto");
          });
        }
        grid.appendChild(item);
      });
      if (coverFloatSource === "pool" && !grid.querySelector(".cover-hover-pill:hover")) {
        hideCoverFloatPreview();
      }
    }

    async function selectCover(cover, mode = "auto") {
      if (cover && cover.width && cover.height && !evaluateCoverResolution(cover.width, cover.height).allowed) {
        return;
      }
      state.selectedCover = cover;
      state.coverMode = mode;
      renderCoverPool();
      $("processedCoverBox").innerHTML = `<span class="empty-cell">正在生成 1:1 封面...</span>`;
      try {
        const res = await processCoverToSquare(cover, mode, state.settings);
        state.processedCover = res;
        $("processedCoverBox").innerHTML = `<img src="${res.preview_url}" alt="1:1 成品" />`;
        $("coverModeBtns").classList.remove("hidden");
        const minOrigSide = Math.min(res.orig_width || 0, res.orig_height || 0);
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
          }[res.applied_mode] || res.applied_mode;
        const origRatio = Math.max(res.orig_width, res.orig_height) / Math.max(1, Math.min(res.orig_width, res.orig_height));
        const ratioText = res.orig_width !== res.orig_height ? `（长宽比 ${origRatio.toFixed(2)}）` : "";
        $("coverMetaInfo").innerHTML = `<div>原图：${res.orig_width}×${res.orig_height}${ratioText} → 输出：<strong>${res.final_width}×${res.final_height}</strong>（${modeLabel}）</div>`;
      } catch (e) {
        const blocked = cover && cover.width && cover.height && !evaluateCoverResolution(cover.width, cover.height).allowed;
        if (blocked) {
          state.selectedCover = null;
          state.processedCover = null;
          $("coverModeBtns").classList.add("hidden");
          $("coverMetaInfo").textContent = "";
          renderCoverPool();
        }
        $("processedCoverBox").innerHTML = `<span class="cover-warn">${blocked ? escapeHtml(e.message) : `处理失败: ${escapeHtml(e.message)}`}</span>`;
      }
    }

    // --- Artist Picker Modal (Two-Stage Fast Search + ID Exact Pin + Multi-Artist Prefetch) ---
    function abortActiveArtistSearch() {
      state.artistSearchToken += 1;
      if (state.artistSearchAbort) {
        try { state.artistSearchAbort.abort(); } catch (_) {}
        state.artistSearchAbort = null;
      }
    }

    function closeArtistModal() {
      abortActiveArtistSearch();
      $("artistModal").classList.add("hidden");
      state.artistPrefetchPaused = false;
      scheduleUnlinkedArtistsPrefetch();
    }

    function collectUnlinkedArtistNamesForPrefetch(limit = 6) {
      const names = [];
      const seen = new Set();
      const pushName = (a) => {
        if (!a || (a.ncm_id && !a.unlinked)) return;
        const n = String(a.name || "").trim();
        if (!n || /^various\s+artists$/i.test(n)) return;
        const k = n.toLowerCase();
        if (seen.has(k) || NCM_ARTIST_SEARCH_CACHE.has(k)) return;
        seen.add(k);
        names.push(n);
      };
      (state.albumArtists || []).forEach(pushName);
      for (const t of state.tracks || []) {
        (t.artists || []).forEach(pushName);
        if (names.length >= limit) break;
      }
      return names.slice(0, limit);
    }

    function scheduleUnlinkedArtistsPrefetch() {
      if (state.artistPrefetchTimer) {
        clearTimeout(state.artistPrefetchTimer);
        state.artistPrefetchTimer = null;
      }
      state.artistPrefetchTimer = setTimeout(() => {
        state.artistPrefetchTimer = null;
        runUnlinkedArtistsPrefetchQueue();
      }, 800);
    }

    async function runUnlinkedArtistsPrefetchQueue() {
      if (state.artistPrefetchRunning || state.artistPrefetchPaused) return;
      const modal = $("artistModal");
      if (modal && !modal.classList.contains("hidden")) return;
      const queue = collectUnlinkedArtistNamesForPrefetch(6);
      if (!queue.length) return;
      state.artistPrefetchRunning = true;
      try {
        for (const name of queue) {
          if (state.artistPrefetchPaused) break;
          if (modal && !modal.classList.contains("hidden")) break;
          if (NCM_ARTIST_SEARCH_CACHE.has(name.toLowerCase())) continue;
          try {
            await fetchNcmArtistsStage1(name, 1, NCM_ARTIST_PAGE_SIZE, {
              concurrency: 2,
              waitAll: true,
            });
          } catch (_) {}
        }
      } finally {
        state.artistPrefetchRunning = false;
      }
    }

    const ARTIST_COUNT_MORE_TIP = "该艺人总发行数较多（含大量单曲），首屏仅首尾采样以保证 2 秒内出结果；+ 表示实际数量不少于该值";

    function formatArtistCountTag(c) {
      if (c.album_loading) return "专辑/EP: 加载中…";
      if (c.album_ep_ok) {
        return `专辑: ${c.album_count}${c.album_ep_more ? "+" : ""} · EP: ${c.ep_count}${c.album_ep_more ? "+" : ""}`;
      }
      return "专辑/EP: 获取失败";
    }

    function formatArtistWorksTag(c) {
      if (c.album_loading) return "代表作：正在加载…";
      if (c.sample_works && c.sample_works.length) return `代表作：${c.sample_works.join(" / ")}`;
      if (c.featured_works && c.featured_works.length) return `参与单曲：${c.featured_works.join(" / ")}`;
      return "暂无作品";
    }

    function renderArtistSummary(data) {
      const el = $("ncmArtistSummary");
      const extraNotes = [];
      if (data.corrected_query) extraNotes.push(`已按网易云纠错词「${data.corrected_query}」检索`);
      else if (data.fuzzy_matched_count > 0) extraNotes.push("已按相似度自动容错查找");
      const extraNote = extraNotes.length ? `（${extraNotes.join("，")}）` : "";
      const baseText = data.capped
        ? `共匹配 ${data.raw_total} 位，已精选前 ${data.total} 位${extraNote}（最多 ${NCM_ARTIST_MAX_RESULTS} 位），当前第 ${data.page} / ${data.total_pages} 页（按名称相似度 → 有专辑优先 → 最早年份老优先排序）`
        : `共找到 ${data.total} 位相关艺人${extraNote}，当前第 ${data.page} / ${data.total_pages} 页（按名称相似度 → 有专辑优先 → 最早年份老优先排序）`;
      el.classList.remove("hidden");
      el.textContent = baseText;
    }

    function updateArtistRowInPlace(artistId, c) {
      const container = $("ncmArtistResults");
      if (!container || !c) return;
      const aid = String(artistId || "");
      const rows = container.querySelectorAll(".artist-result-row");
      for (const row of rows) {
        if (row.dataset.artistId !== aid) continue;
        const countEl = row.querySelector("[data-role='count']");
        if (countEl) {
          countEl.textContent = `ID: ${c.id} · ${formatArtistCountTag(c)}`;
          if (c.album_ep_ok && c.album_ep_more) countEl.title = ARTIST_COUNT_MORE_TIP;
          else countEl.removeAttribute("title");
        }
        const worksEl = row.querySelector("[data-role='works']");
        if (worksEl) worksEl.textContent = formatArtistWorksTag(c);
        break;
      }
    }

    function getArtistPickerContextState() {
      const tgt = state.artistPickerTarget;
      const isVA = $("fIsVA") && $("fIsVA").checked;
      if (!tgt) return { list: [], excludeIdx: -1, inheritedList: [] };
      if (tgt.type === "add-album") {
        return { list: state.albumArtists || [], excludeIdx: -1, inheritedList: [] };
      }
      if (tgt.type === "edit-album") {
        return { list: state.albumArtists || [], excludeIdx: tgt.index, inheritedList: [] };
      }
      const trk = state.tracks[tgt.trackIndex];
      const inheritedList = !isVA && trk && trk.inherit_album_artists !== false ? state.albumArtists || [] : [];
      if (tgt.type === "add-track") {
        return { list: (trk && trk.artists) || [], excludeIdx: -1, inheritedList };
      }
      if (tgt.type === "edit-track") {
        return { list: (trk && trk.artists) || [], excludeIdx: tgt.artistIndex, inheritedList };
      }
      return { list: [], excludeIdx: -1, inheritedList: [] };
    }

    function checkArtistCandidateDuplicateState(binding) {
      const ctx = getArtistPickerContextState();
      const inOwn = findMatchingArtistIndex(ctx.list, binding, ctx.excludeIdx);
      if (inOwn.kind === "exact" || inOwn.kind === "covered-by-linked") {
        return { blocked: true, reason: "already" };
      }
      if (ctx.inheritedList.length) {
        const inAlb = findMatchingArtistIndex(ctx.inheritedList, binding, -1);
        if (inAlb.kind === "exact" || inAlb.kind === "covered-by-linked") {
          return { blocked: true, reason: "inherited" };
        }
      }
      return { blocked: false, reason: "" };
    }

    function renderArtistResultList(items, q) {
      const container = $("ncmArtistResults");
      container.innerHTML = "";
      (items || []).forEach((c) => {
        const row = document.createElement("div");
        row.className = `artist-result-row${c.is_id_exact ? " is-id-exact" : ""}`;
        row.dataset.artistId = String(c.id || "");
        const candidateBinding = { name: c.name, ncm_id: c.id, ncm_name: c.name, unlinked: false };
        const dupState = checkArtistCandidateDuplicateState(candidateBinding);
        const idExactBadge = c.is_id_exact ? `<span class="artist-id-exact-badge">ID 精准匹配</span>` : "";
        const fuzzyBadge =
          !c.is_id_exact && c.is_fuzzy_match
            ? `<span class="artist-fuzzy-badge" title="按名称相似度自动匹配">近似匹配</span>`
            : "";
        const countTitleAttr = c.album_ep_ok && c.album_ep_more ? ` title="${escapeHtml(ARTIST_COUNT_MORE_TIP)}"` : "";
        const btnHtml = dupState.blocked
          ? dupState.reason === "inherited"
            ? `<button type="button" class="btn btn-secondary btn-sm" disabled title="当前单曲已勾选「继承专辑艺人」，该艺人会自动包含，无需重复添加">专辑已继承</button>`
            : `<button type="button" class="btn btn-secondary btn-sm" disabled title="该艺人已关联，无需重复添加">已关联</button>`
          : `<button type="button" class="btn btn-primary btn-sm">选择并关联</button>`;
        row.innerHTML = `
          <img src="${escapeHtml(c.avatar)}" alt="" />
          <div class="artist-result-info">
            <div class="artist-result-name"><span>${escapeHtml(c.name)}</span>${idExactBadge}${fuzzyBadge}<span data-role="count"${countTitleAttr} style="font-size:12px;font-weight:400;color:#667085">ID: ${escapeHtml(c.id)} · ${escapeHtml(formatArtistCountTag(c))}</span></div>
            <div class="artist-result-sub" data-role="works">${escapeHtml(formatArtistWorksTag(c))}</div>
            <div class="artist-result-sub"><a href="${escapeHtml(c.url)}" target="_blank" rel="noopener">打开网易云艺人主页核实 ↗</a></div>
          </div>
          ${btnHtml}`;
        if (!dupState.blocked) {
          row.querySelector("button").addEventListener("click", () => {
            commitArtistToTarget(candidateBinding);
            const upperWords = buildUpperWordOpts(state.settings);
            const aliasToRemember = q && !/^\d+$/.test(q) ? q : c.name;
            state.artistCache = rememberArtistStore(aliasToRemember, c.id, c.name, upperWords);
          });
        }
        container.appendChild(row);
      });
    }

    function openArtistPicker(target, initialQuery = "") {
      abortActiveArtistSearch();
      state.artistPrefetchPaused = true;
      state.artistPickerTarget = target;
      state.artistSearchPage = 1;
      state.artistSearchTotalPages = 1;
      const isTrack = target.type === "add-track" || target.type === "edit-track";
      $("artistModalTitle").textContent = isTrack ? "检索并添加单曲艺人（关联网易云 ID）" : "检索并添加专辑艺人（关联网易云 ID）";
      $("ncmArtistQuery").value = initialQuery || "";
      $("ncmArtistSummary").classList.add("hidden");
      $("ncmArtistPagination").classList.add("hidden");
      $("ncmUnlinkedFooter").classList.add("hidden");
      $("ncmArtistResults").innerHTML = `<div class="empty-cell">输入艺人名或网易云数字 ID 点击搜索</div>`;
      $("artistModal").classList.remove("hidden");
      setTimeout(() => $("ncmArtistQuery").focus(), 30);
      if (initialQuery) runArtistSearch(1);
    }

    function renderUnlinkedFooter(q, hasResults) {
      const footer = $("ncmUnlinkedFooter");
      const clean = String(q || "").trim();
      if (!clean) { footer.classList.add("hidden"); return; }
      const unlinkedBinding = { name: clean, ncm_id: null, ncm_name: null, unlinked: true };
      const dupState = checkArtistCandidateDuplicateState(unlinkedBinding);
      footer.classList.remove("hidden");
      if (dupState.blocked) {
        footer.innerHTML = `
          <span style="color:#64748b;">「${escapeHtml(clean)}」${
            dupState.reason === "inherited" ? "已通过「继承专辑艺人」包含，无需重复添加。" : "已在当前艺人列表中，无需重复添加。"
          }</span>`;
        return;
      }
      footer.innerHTML = `
        <span>${hasResults ? "以上都不是目标艺人？" : "无匹配结果，"}</span>
        <button type="button" class="unlinked-link-btn" id="btnAddUnlinkedDirect">
          点击以「未关联艺人链接」直接添加「${escapeHtml(clean)}」
        </button>`;
      $("btnAddUnlinkedDirect").addEventListener("click", () => {
        commitArtistToTarget(unlinkedBinding);
      });
    }

    function renderArtistPagination() {
      const bar = $("ncmArtistPagination");
      const totalPages = state.artistSearchTotalPages;
      const page = state.artistSearchPage;
      if (totalPages <= 1) { bar.classList.add("hidden"); return; }
      bar.classList.remove("hidden");
      const range = totalPages <= 7
        ? Array.from({ length: totalPages }, (_, i) => i + 1)
        : [1, ...(page > 4 ? ["..."] : []), ...Array.from({ length: 5 }, (_, i) => page - 2 + i).filter((p) => p > 1 && p < totalPages), ...(page < totalPages - 3 ? ["..."] : []), totalPages];

      bar.innerHTML = `
        <button type="button" class="page-btn" data-p="${page - 1}" ${page <= 1 ? "disabled" : ""}>上一页</button>
        ${range.map((x) => (x === "..." ? `<span>…</span>` : `<button type="button" class="page-btn ${x === page ? "active" : ""}" data-p="${x}">${x}</button>`)).join("")}
        <button type="button" class="page-btn" data-p="${page + 1}" ${page >= totalPages ? "disabled" : ""}>下一页</button>
        <span class="page-jump-wrap">跳至 <input type="number" id="ncmPageJump" min="1" max="${totalPages}" value="${page}" /> / ${totalPages} 页 <button type="button" class="page-btn" id="btnPageJump">跳转</button></span>`;

      bar.querySelectorAll("button[data-p]").forEach((b) => {
        b.addEventListener("click", () => {
          const p = parseInt(b.dataset.p, 10);
          if (p >= 1 && p <= totalPages && p !== page) runArtistSearch(p);
        });
      });
      const doJump = () => {
        const p = parseInt($("ncmPageJump").value, 10);
        if (p >= 1 && p <= totalPages && p !== page) runArtistSearch(p);
      };
      $("btnPageJump").addEventListener("click", doJump);
      $("ncmPageJump").addEventListener("keydown", (e) => { if (e.key === "Enter") doJump(); });
    }

    async function runArtistSearch(page = 1) {
      const q = $("ncmArtistQuery").value.trim();
      if (!q) return;
      abortActiveArtistSearch();
      const myToken = state.artistSearchToken;
      const abortCtrl = typeof AbortController === "function" ? new AbortController() : null;
      state.artistSearchAbort = abortCtrl;
      state.artistPrefetchPaused = true;
      const signal = abortCtrl ? abortCtrl.signal : undefined;

      $("ncmArtistResults").innerHTML = `<div class="empty-cell">检索网易云艺人中（第 ${page} 页）...</div>`;
      $("ncmArtistPagination").classList.add("hidden");
      $("ncmUnlinkedFooter").classList.add("hidden");
      try {
        const data = await fetchNcmArtistsStage1(q, page, NCM_ARTIST_PAGE_SIZE, {
          signal,
          softBudgetMs: NCM_ARTIST_SOFT_BUDGET_MS,
          onArtistLoaded: (aid, prof, cand) => {
            if (myToken !== state.artistSearchToken) return;
            const target = cand || { id: aid };
            if (!cand) applyAlbumProfileToCandidate(target, prof);
            updateArtistRowInPlace(aid, target);
          },
        });
        if (!data || myToken !== state.artistSearchToken) return;

        state.artistSearchPage = data.page;
        state.artistSearchTotal = data.total;
        state.artistSearchTotalPages = data.total_pages;
        if (!data.items.length) {
          $("ncmArtistSummary").classList.add("hidden");
          const greyNames = (data.grey_song_matches || []).slice(0, 2);
          $("ncmArtistResults").innerHTML = greyNames.length
            ? `<div class="empty-cell">未找到可关联主页的网易云艺人（「${escapeHtml(greyNames.join("、"))}」在单曲中均为灰色无主页状态，请在下方以未关联添加）</div>`
            : `<div class="empty-cell">未找到匹配的网易云艺人</div>`;
          renderUnlinkedFooter(q, false);
          return;
        }

        renderArtistSummary(data);
        renderArtistResultList(data.items, q);
        renderArtistPagination();
        renderUnlinkedFooter(q, true);
        const content = $("artistModal").querySelector(".modal-content");
        if (content) content.scrollTop = 0;

        // Stage 2 (Non-blocking): refine displayed rows' representative works by subCount from top to bottom
        const runStage2Refine = (targetItems) =>
          refineVisibleCandidatesSubCounts(targetItems, {
            signal,
            concurrency: 6,
            onArtistRefined: (aid, _prof, cand) => {
              if (myToken !== state.artistSearchToken) return;
              updateArtistRowInPlace(aid, cand);
            },
          });

        const stage2Promise = runStage2Refine(data.items);

        // If 1-2 giant artists exceeded the 1.6s soft budget, automatically rerank once they finish loading
        if (data.pendingPromise) {
          const prevOrderIds = data.items.map((x) => x.id).join(",");
          data.pendingPromise.then((sortedAll) => {
            if (!sortedAll || myToken !== state.artistSearchToken) return;
            const finalItems = sortedAll.slice(0, NCM_ARTIST_PAGE_SIZE);
            const nextOrderIds = finalItems.map((x) => x.id).join(",");
            finalItems.forEach((c) => updateArtistRowInPlace(c.id, c));
            if (nextOrderIds !== prevOrderIds) {
              renderArtistResultList(finalItems, q);
              renderArtistSummary(data);
              runStage2Refine(finalItems).catch(() => {});
            } else {
              runStage2Refine(finalItems).catch(() => {});
            }
          }).catch(() => {});
        }

        stage2Promise.catch(() => {});
      } catch (e) {
        if (myToken !== state.artistSearchToken) return;
        $("ncmArtistResults").innerHTML = `<div class="cover-warn">检索出错: ${escapeHtml(e.message)}</div>`;
        renderUnlinkedFooter(q, false);
      }
    }

    function commitArtistToTarget(binding) {
      const tgt = state.artistPickerTarget;
      if (!tgt) return;
      const isAlbum = tgt.type === "add-album" || tgt.type === "edit-album";
      const isVA = $("fIsVA") && $("fIsVA").checked;
      if (isAlbum && String(binding.ncm_id || "") === VA_NCM_ID) {
        $("newArtistInput").value = "";
        closeArtistModal();
        applyVariousArtistsState(true);
        return;
      }
      if (tgt.type === "add-album") {
        state.albumArtists = upsertArtistBinding(state.albumArtists, binding, -1).list;
        $("newArtistInput").value = "";
        renderAlbumArtists();
      } else if (tgt.type === "edit-album") {
        state.albumArtists = upsertArtistBinding(state.albumArtists, binding, tgt.index).list;
        renderAlbumArtists();
      } else if (tgt.type === "add-track") {
        const trk = state.tracks[tgt.trackIndex];
        if (trk) {
          const inheritedDup =
            !isVA &&
            trk.inherit_album_artists !== false &&
            ["exact", "covered-by-linked"].includes(findMatchingArtistIndex(state.albumArtists, binding, -1).kind);
          if (!inheritedDup) {
            trk.artists = upsertArtistBinding(trk.artists || [], binding, -1).list;
          }
        }
        renderTracks();
      } else if (tgt.type === "edit-track") {
        const trk = state.tracks[tgt.trackIndex];
        if (trk && Array.isArray(trk.artists)) {
          const inheritedDup =
            !isVA &&
            trk.inherit_album_artists !== false &&
            ["exact", "covered-by-linked"].includes(findMatchingArtistIndex(state.albumArtists, binding, -1).kind);
          if (inheritedDup) {
            trk.artists.splice(tgt.artistIndex, 1);
            trk.artists = dedupeArtistBindings(trk.artists);
          } else {
            trk.artists = upsertArtistBinding(trk.artists, binding, tgt.artistIndex).list;
          }
        }
        renderTracks();
      }
      closeArtistModal();
    }

    // --- Step 4: Autofill Trigger & Unlinked Warning ---
    function mergeTrackArtists(track, isVA) {
      const extra = dedupeArtistBindings(track.artists || []);
      if (isVA || track.inherit_album_artists === false) return extra;
      return dedupeArtistBindings([...(state.albumArtists || []), ...extra]);
    }

    function collectUnlinkedWarnings(payload) {
      const list = [];
      const albUn = (payload.artists || []).filter((a) => !a.ncm_id || a.unlinked);
      if (albUn.length) list.push({ scope: "专辑艺人", names: albUn.map((a) => a.name) });
      const albSet = new Set(albUn.map((a) => a.name.toLowerCase()));
      (payload.tracks || []).forEach((t, idx) => {
        const tu = (t.artists || []).filter((a) => (!a.ncm_id || a.unlinked) && !albSet.has((a.name || "").toLowerCase()));
        if (tu.length) list.push({ scope: `Disc ${t.disc || 1} #${t.track_number || idx + 1}《${t.title || "未命名"}》`, names: tu.map((a) => a.name) });
      });
      return list;
    }

    function artistListsEqual(aList, bList) {
      if ((aList || []).length !== (bList || []).length) return false;
      const key = (a) => (a.ncm_id && !a.unlinked ? `id:${a.ncm_id}` : `nm:${String(a.name || "").toLowerCase()}`);
      const sa = (aList || []).map(key).sort();
      const sb = (bList || []).map(key).sort();
      return sa.every((v, i) => v === sb[i]);
    }

    const AUTOFILL_KB_EVENTS = ["keydown", "keypress", "keyup", "beforeinput", "compositionstart", "paste", "cut"];
    const AUTOFILL_PTR_EVENTS = ["wheel", "mousedown", "mouseup", "pointerdown", "pointerup", "click", "dblclick", "contextmenu"];

    const blockTrustedKeyboardInput = (e) => {
      if (!state.autofillRunning || !e || !e.isTrusted) return;
      // Block ALL human keyboard/text/IME input everywhere during autofill (even if focus is inside Shadow host!)
      e.preventDefault();
      e.stopImmediatePropagation();
    };

    const blockTrustedPointerInput = (e) => {
      if (!state.autofillRunning || !e || !e.isTrusted) return;
      try {
        const path = typeof e.composedPath === "function" ? e.composedPath() : [];
        const mini = $("miniProgress");
        const wbShell = $("wbOverlay") && !$("wbOverlay").classList.contains("hidden") ? $("wbOverlay").querySelector(".wb-shell") : null;
        if (mini && path.includes(mini)) return;
        if (wbShell && path.includes(wbShell)) return;
      } catch (_) {}
      e.preventDefault();
      e.stopImmediatePropagation();
    };

    function getAutofillGuardTargets() {
      const set = new Set();
      [window, document, uiWin, uiDoc, getPageWindow(), shadow].forEach((t) => {
        if (t && typeof t.addEventListener === "function") set.add(t);
      });
      return Array.from(set);
    }

    function setAutofillShieldActive(active) {
      const shield = $("autofillShield");
      const abortBtn = $("btnAbortAutofill");
      const closeMiniBtn = $("btnCloseMini");
      if (shield) shield.classList.toggle("hidden", !active);
      if (abortBtn) {
        abortBtn.classList.toggle("hidden", !active);
        abortBtn.disabled = false;
        abortBtn.textContent = "⏹ 停止";
      }
      if (closeMiniBtn) closeMiniBtn.classList.toggle("hidden", !!active);
      if (active) {
        try {
          if (uiDoc && uiDoc.activeElement && typeof uiDoc.activeElement.blur === "function") uiDoc.activeElement.blur();
          if (document && document.activeElement && typeof document.activeElement.blur === "function") document.activeElement.blur();
        } catch (_) {}
      }
      const targets = getAutofillGuardTargets();
      for (const t of targets) {
        for (const ev of AUTOFILL_KB_EVENTS) {
          try {
            if (active) t.addEventListener(ev, blockTrustedKeyboardInput, true);
            else t.removeEventListener(ev, blockTrustedKeyboardInput, true);
          } catch (_) {}
        }
        for (const ev of AUTOFILL_PTR_EVENTS) {
          try {
            if (active) t.addEventListener(ev, blockTrustedPointerInput, true);
            else t.removeEventListener(ev, blockTrustedPointerInput, true);
          } catch (_) {}
        }
      }
    }

    function refreshAutofillActionButtons() {
      const hasHistory =
        !!state.lastAutofillPayload ||
        !!(state.autofillProgress && (state.autofillProgress.coverSig || state.autofillProgress.albumArtistsSig || Object.keys(state.autofillProgress.discs || {}).length > 0)) ||
        document.querySelectorAll("#songs .ant-table-wrapper tbody tr:not(.ant-table-measure-row):not(.ant-table-placeholder)").length > 0;
      const showExtra = hasHistory && state.tracks.some((t) => !!t._file);
      if ($("btnRetryStuckAudio")) {
        $("btnRetryStuckAudio").classList.toggle("hidden", !showExtra);
        $("btnRetryStuckAudio").disabled = !!state.autofillRunning;
      }
      if ($("btnRefillFresh")) {
        $("btnRefillFresh").classList.toggle("hidden", !hasHistory);
        $("btnRefillFresh").disabled = !!state.autofillRunning;
      }
      if ($("btnMiniRetryStuck")) {
        $("btnMiniRetryStuck").classList.toggle("hidden", !showExtra || !!state.autofillRunning);
      }
    }

    async function executeRetryStuckAudio() {
      if (state.autofillRunning) return;
      const hasLocalFiles = state.tracks.some((t) => !!t._file);
      const payload = hasLocalFiles
        ? { tracks: state.tracks.slice() }
        : state.lastAutofillPayload && Array.isArray(state.lastAutofillPayload.tracks)
        ? state.lastAutofillPayload
        : null;
      if (!payload) {
        alert("当前工作台没有绑定本地音频，请先导入本地音频文件夹后再试。");
        return;
      }
      state.autofillRunning = true;
      state.autofillAborted = false;
      $("btnStartAutofill").disabled = true;
      refreshAutofillActionButtons();
      if ($("btnResumeAutofill")) $("btnResumeAutofill").classList.add("hidden");
      state.autofillLogs = [];
      $("uploadLogs").textContent = "";
      $("mpTitle").textContent = "🩹 正在检测并重传卡住/失败音频...";
      $("mpFill").style.width = "0%";
      $("progressBar").style.width = "0%";
      $("progressBar").classList.remove("done");
      $("wbOverlay").classList.add("hidden");
      $("miniProgress").classList.remove("hidden");
      setAutofillShieldActive(true);

      const appendLog = (msg, pct) => {
        state.autofillLogs.push(msg);
        $("uploadLogs").textContent = state.autofillLogs.join("\n");
        $("uploadLogs").scrollTop = $("uploadLogs").scrollHeight;
        $("mpMsg").textContent = msg;
        if (typeof pct === "number") {
          $("progressBar").style.width = `${pct}%`;
          $("mpFill").style.width = `${pct}%`;
        }
      };

      try {
        const res = await retryStuckAudioNative(payload, appendLog, {
          shouldAbort: () => state.autofillAborted,
        });
        $("progressBar").classList.add("done");
        $("mpTitle").textContent =
          res && res.retried > 0
            ? `✅ 已原地重传 ${res.retried} 首卡住/失败音频`
            : "✅ 检测完成（无卡住/失败音频）";
      } catch (e) {
        if (e && e.name === "AutofillAbortedError") {
          appendLog("⏹ 已手动停止重传操作，页面已解锁。");
          $("mpTitle").textContent = "⏹ 已停止重传音频";
          $("mpMsg").textContent = "已停止并解锁";
        } else {
          const errLine = `重传音频异常: ${e.message}`;
          appendLog(errLine);
          $("mpTitle").textContent = "⚠️ 重传音频遇到异常";
          $("mpMsg").textContent = errLine;
        }
      } finally {
        state.autofillRunning = false;
        setAutofillShieldActive(false);
        $("btnStartAutofill").disabled = false;
        refreshAutofillActionButtons();
      }
    }

    async function executeAutofill(payload, opts = {}) {
      if (state.autofillRunning) return;
      const freshRestart = !!(opts && opts.freshRestart);
      state.autofillRunning = true;
      state.autofillAborted = false;
      state.lastAutofillPayload = payload;
      $("btnStartAutofill").disabled = true;
      refreshAutofillActionButtons();
      if ($("btnResumeAutofill")) $("btnResumeAutofill").classList.add("hidden");
      state.autofillLogs = [];
      $("uploadLogs").textContent = "";
      $("mpTitle").textContent = freshRestart ? "🔁 正在清空并重新填表..." : "🚀 正在自动填表...";
      $("mpFill").style.width = "0%";
      $("progressBar").style.width = "0%";
      $("progressBar").classList.remove("done");
      $("wbOverlay").classList.add("hidden");
      $("miniProgress").classList.remove("hidden");
      setAutofillShieldActive(true);

      const appendLog = (msg, pct) => {
        state.autofillLogs.push(msg);
        $("uploadLogs").textContent = state.autofillLogs.join("\n");
        $("uploadLogs").scrollTop = $("uploadLogs").scrollHeight;
        $("mpMsg").textContent = msg;
        if (typeof pct === "number") {
          $("progressBar").style.width = `${pct}%`;
          $("mpFill").style.width = `${pct}%`;
        }
      };

      try {
        await runNativeAutofill(payload, appendLog, {
          shouldAbort: () => state.autofillAborted,
          progress: state.autofillProgress,
          freshRestart,
        });
        $("mpTitle").textContent = "✅ 自动填表完成（请核对后提交）";
        $("progressBar").classList.add("done");
        $("btnStartAutofill").textContent = "✏️ 仅更新文字/封面（不重传音频）";
        $("btnStartAutofill").title = "把工作台里刚改过的专辑信息、艺人、封面、歌名同步覆盖到当前网易云页面，跳过已上传的音频";
      } catch (e) {
        if (e && e.name === "AutofillAbortedError") {
          appendLog("⏹ 已手动停止自动填表，页面操作已恢复解锁。点击右下角「▶ 继续」即可自动接续未完成进度。");
          $("mpTitle").textContent = "⏹ 已停止自动填表（可续传）";
          $("mpMsg").textContent = "已停止并解锁；点右上角「▶ 继续」即可自动接续";
          $("btnStartAutofill").textContent = "▶ 继续自动填表（自动接续进度）";
          if ($("btnResumeAutofill")) $("btnResumeAutofill").classList.remove("hidden");
        } else {
          const errLine = `填表异常: ${e.message}`;
          appendLog(errLine);
          $("mpTitle").textContent = "⚠️ 自动填表遇到异常";
          $("mpMsg").textContent = errLine;
          $("btnStartAutofill").textContent = "▶ 继续自动填表（自动接续进度）";
          if ($("btnResumeAutofill")) $("btnResumeAutofill").classList.remove("hidden");
        }
      } finally {
        state.autofillRunning = false;
        setAutofillShieldActive(false);
        $("btnStartAutofill").disabled = false;
        refreshAutofillActionButtons();
      }
    }

    function startAutofill(opts = {}) {
      const freshRestart = !!(opts && opts.freshRestart);
      const title = $("fTitle").value.replace(/[\r\n]+/g, " ").trim();
      const albumLangs = normalizeLanguageList(state.albumLanguages, []);
      const albumGenres = state.albumGenres.slice(0, MAX_NCM_GENRES);
      const isVA = $("fIsVA").checked;
      const payload = {
        title,
        subtitle: $("fSubtitle").value.trim(),
        translated_title: $("fTransTitle").value.trim(),
        album_type: $("fType").value,
        artists: state.albumArtists,
        company: $("fCompany").value.trim(),
        release_date: $("fDate").value.trim(),
        language: albumLangs[0] || "",
        languages: albumLangs,
        genres: albumGenres,
        description: $("fDesc").value.trim(),
        coverFile: state.processedCover ? state.processedCover.file : null,
        tracks: state.tracks.map((t) => {
          const mergedArt = mergeTrackArtists(t, isVA);
          const customLangList =
            t.languages && t.languages.length
              ? normalizeLanguageList(t.languages, [])
              : t.language
              ? normalizeLanguageList(t.language, [])
              : null;
          const trLangs = customLangList && customLangList.length ? customLangList : [...albumLangs];
          const trGenres = (t.genres && t.genres.length ? [...t.genres] : [...albumGenres]).slice(0, MAX_NCM_GENRES);
          return {
            ...t,
            artists: mergedArt,
            language: trLangs[0] || "",
            languages: trLangs,
            genres: trGenres,
            _custom_artists: isVA ? mergedArt.length > 0 : !artistListsEqual(mergedArt, state.albumArtists),
            _custom_language: !!(customLangList && customLangList.length && !stringListsEqual(customLangList, albumLangs)),
            _custom_genres: !!(t.genres && t.genres.length && !stringListsEqual(t.genres, albumGenres)),
          };
        }),
        sources: $("fSources").value.split("\n").map((s) => s.trim()).filter(Boolean),
        remark: $("fRemark").value.trim(),
        is_various_artists: isVA,
      };

      // Hard blocks (强校验，不允许无视警告):
      // 1) All required metadata, tracks/audio, and cover must be filled
      // 2) Release date strict YYYY-MM-DD + calendar/leap-year validity
      // 3) Single audio file > 500MB
      // 4) Audio format unsupported by NetEase (must be FLAC / WAV / APE / MP3 / M4A)
      const dateCheck = validateDateInputUI(true);
      const missingRequired = collectMissingRequiredFields(payload, { hasSelectedCover: !!state.selectedCover });
      const hasInvalidNonEmptyDate = !!(payload.release_date && !dateCheck.valid);
      const oversized = collectOversizedTracks(payload.tracks);
      const unsupportedAudio = collectUnsupportedAudioTracks(payload.tracks);
      if (missingRequired.length || hasInvalidNonEmptyDate || oversized.length || unsupportedAudio.length) {
        const blockHtml = [];
        if (missingRequired.length) {
          blockHtml.push(`<div class="modal-sec-title danger">📋 必填资料尚未完善（共 ${missingRequired.length} 项）</div>`);
          missingRequired.forEach((m) => {
            blockHtml.push(`<div>• <strong>${escapeHtml(m.label)}</strong>：${escapeHtml(m.detail)}</div>`);
          });
        }
        if (hasInvalidNonEmptyDate) {
          blockHtml.push(`<div class="modal-sec-title danger">📅 发行时间不合法</div>`);
          blockHtml.push(`<div>• ${escapeHtml(dateCheck.error)}</div>`);
        }
        if (oversized.length) {
          blockHtml.push(`<div class="modal-sec-title danger">📦 单音频超过 500MB 上限</div>`);
          oversized.forEach((x) => {
            blockHtml.push(`<div>• <strong>${escapeHtml(x.scope)}</strong>：${escapeHtml(x.file_name)}（<strong>${escapeHtml(x.size_text)}</strong> &gt; 500 MB，请先剪切音频）</div>`);
          });
        }
        if (unsupportedAudio.length) {
          blockHtml.push(`<div class="modal-sec-title danger">🚫 网易云不支持的音频格式（仅支持 FLAC / WAV / APE / MP3 / M4A）</div>`);
          unsupportedAudio.forEach((x) => {
            blockHtml.push(`<div>• <strong>${escapeHtml(x.scope)}</strong>：${escapeHtml(x.file_name)}（不支持 <strong>${escapeHtml(x.ext)}</strong>，请先转码为 FLAC 或 WAV）</div>`);
          });
        }
        state.hardBlockScrollTarget = missingRequired.length
          ? missingRequired[0].scrollTarget
          : hasInvalidNonEmptyDate
          ? "date"
          : "audio";
        $("oversizedBlockList").innerHTML = blockHtml.join("");
        $("oversizedBlockModal").classList.remove("hidden");
        return;
      }

      // Soft warnings (弱规则，弹警告提醒，可返回修正或确认继续):
      // 1) Local audio matching issues (unable to match / below threshold / missing audio / duplicate bindings)
      // 2) Lossy audio files (e.g. MP3 / AAC M4A)
      // 3) Unlinked artists (plain text without NCM artist ID)
      const matchInfo = state.hasScannedAudio ? computeOverallMatch() : null;
      const matchThreshold = Number(state.settings.match_warn_threshold) || 95;
      const dupBindings = collectDuplicateAudioBindings(payload.tracks);
      const missingAudioTracks = state.hasScannedAudio ? payload.tracks.filter((t) => !t._file) : [];
      const hasMatchWarn = !!(
        state.hasScannedAudio &&
        (
          !state.hasReferenceTracklist ||
          (matchInfo && matchInfo.rate !== null && matchInfo.rate < matchThreshold) ||
          missingAudioTracks.length > 0 ||
          dupBindings.length > 0
        )
      );
      const lossyTracks = collectLossyTracks(payload.tracks);
      const unlinkedWarnings = collectUnlinkedWarnings(payload);
      if (hasMatchWarn || lossyTracks.length || unlinkedWarnings.length) {
        state.pendingAutofillPayload = payload;
        state.pendingAutofillOpts = { freshRestart };
        const warnHtml = [];
        if (hasMatchWarn) {
          if (!state.hasReferenceTracklist) {
            warnHtml.push(`<div class="modal-sec-title">🎯 未获取参考曲目列表（匹配度：无法匹配）</div>`);
            warnHtml.push(`<div>• 当前曲目表由本地音频直接生成，未经过资料来源曲目核对，请确认曲目名、碟号与音频顺序无误。</div>`);
            if (missingAudioTracks.length) {
              warnHtml.push(`<div>• 有 <strong>${missingAudioTracks.length}</strong> 首曲目尚未绑定本地音频。</div>`);
            }
            dupBindings.forEach((d) => {
              warnHtml.push(`<div>• <strong>重复绑定音频</strong>：${escapeHtml(d.file_name)} → ${escapeHtml(d.scopes.join("、"))}</div>`);
            });
          } else {
            const rateTxt = matchInfo && matchInfo.rate !== null ? `${matchInfo.rate}%` : "-";
            const reasonHead =
              matchInfo && matchInfo.rate !== null && matchInfo.rate < matchThreshold
                ? `整体匹配度 ${rateTxt} 低于警告阈值 ${matchThreshold}%`
                : dupBindings.length
                ? `检测到同一音频重复绑定（整体匹配度 ${rateTxt}）`
                : `检测到 ${missingAudioTracks.length} 首曲目未匹配到本地音频（整体匹配度 ${rateTxt}）`;
            warnHtml.push(`<div class="modal-sec-title">🎯 本地音频匹配提醒：${escapeHtml(reasonHead)}（可在⚙️设置调整阈值）</div>`);
            const detailList = (matchInfo && matchInfo.issues && matchInfo.issues.length)
              ? matchInfo.issues
              : [`整体匹配度 ${rateTxt}，建议核对曲目与本地音频对应关系`];
            detailList.forEach((msg) => {
              warnHtml.push(`<div>• ${escapeHtml(msg)}</div>`);
            });
          }
        }
        if (lossyTracks.length) {
          warnHtml.push(`<div class="modal-sec-title">🎧 检测到 ${lossyTracks.length} 首有损音频（FLAC / WAV / APE 为无损，MP3 为有损；建议优先更换无损音源）</div>`);
          lossyTracks.forEach((x) => {
            warnHtml.push(`<div>• <strong>${escapeHtml(x.scope)}</strong>：${escapeHtml(x.file_name)}（有损格式 ${escapeHtml(x.ext)}）</div>`);
          });
        }
        if (unlinkedWarnings.length) {
          warnHtml.push(`<div class="modal-sec-title">👤 未关联网易云链接的艺人（将按纯文本方式提交）</div>`);
          unlinkedWarnings.forEach((w) => {
            warnHtml.push(`<div>• <strong>${escapeHtml(w.scope)}</strong>：${escapeHtml(w.names.join("、"))}</div>`);
          });
        }
        state.warnScrollTarget = hasMatchWarn || lossyTracks.length ? "audio" : "artists";
        const titleParts = [];
        if (hasMatchWarn) titleParts.push(!state.hasReferenceTracklist ? "未核对曲目表" : "音频匹配度告警");
        if (lossyTracks.length) titleParts.push("有损音频");
        if (unlinkedWarnings.length) titleParts.push("未关联艺人");
        $("autofillWarnTitle").textContent = `⚠️ 自动填表前提醒：${titleParts.join(" / ")}`;
        $("autofillWarnDesc").textContent =
          lossyTracks.length && !unlinkedWarnings.length && !hasMatchWarn
            ? "网易云允许上传 MP3/FLAC/WAV/APE/M4A，但以下音频为有损格式，建议优先使用无损 FLAC 或 WAV："
            : "自动填表前检测到以下需确认的问题（弱规则，可返回修改或无视继续）：";
        $("unlinkedWarnList").innerHTML = warnHtml.join("");
        $("unlinkedWarnModal").classList.remove("hidden");
        return;
      }
      executeAutofill(payload, { freshRestart });
    }

    // --- Settings Modal ---
    function showSettingsFeedback(msg, isError = false) {
      const box = $("settingsFeedback");
      if (!box) return;
      if (!msg) {
        box.classList.add("hidden");
        box.textContent = "";
        return;
      }
      box.textContent = msg;
      box.classList.toggle("error", !!isError);
      box.classList.remove("hidden");
    }

    function updateCustomUpperWordsCount() {
      const el = $("customUpperWordsCount");
      const inp = $("sCustomUpperWords");
      if (!el || !inp) return;
      const cnt = parseCustomUppercaseSet(inp.value).size;
      el.textContent = `共 ${cnt} 个词`;
    }

    function updateBuiltinUpperToggleText() {
      const btn = $("btnToggleBuiltinUpper");
      const resetBtn = $("btnResetBuiltinUpper");
      const box = $("builtinUpperBox");
      if (!btn || !box) return;
      const total = KNOWN_UPPERCASE_ACRONYMS.size;
      const disabledCount = normalizeDisabledBuiltinUpperWords(state.settingsDisabledBuiltinUpperDraft).length;
      const activeCount = Math.max(0, total - disabledCount);
      const countText = disabledCount > 0 ? `${activeCount}/${total}` : `${total}`;
      const expanded = !box.classList.contains("hidden");
      btn.textContent = expanded ? `收起内置默认词表 (${countText}) ▴` : `查看内置默认词表 (${countText}) ▾`;
      if (resetBtn) {
        resetBtn.classList.toggle("hidden", disabledCount === 0);
      }
    }

    function renderBuiltinUpperWordsBox() {
      const box = $("builtinUpperBox");
      if (!box) return;
      const disabledSet = new Set(normalizeDisabledBuiltinUpperWords(state.settingsDisabledBuiltinUpperDraft));
      const groupsHtml = KNOWN_UPPERCASE_GROUPS.map((g) => {
        const activeWords = g.words.filter((w) => !disabledSet.has(w));
        const tagsHtml = activeWords.length
          ? activeWords
              .map(
                (w) =>
                  `<span class="builtin-upper-tag"><span>${escapeHtml(w)}</span><button type="button" class="builtin-upper-tag-remove" data-word="${escapeHtml(w)}" title="移除内置词 ${escapeHtml(w)}">×</button></span>`
              )
              .join("")
          : `<span class="builtin-upper-empty">该分组内置词已全部移除</span>`;
        const groupCountText = activeWords.length === g.words.length ? `${g.words.length}` : `${activeWords.length}/${g.words.length}`;
        return `<div class="builtin-upper-group"><div class="builtin-upper-group-title">${escapeHtml(g.label)}（${groupCountText}）</div><div class="builtin-upper-tags">${tagsHtml}</div></div>`;
      }).join("");
      box.innerHTML =
        `<div class="builtin-upper-note">以下无歧义缩写已由内置白名单默认全大写，无需重复填写；点击右上角 × 可从内置词表移除（保存后生效）。另外，纯辅音 2-5 字母（如 DJ、LP、BPM、HD、TB-303）、单字母/辅音+数字型号（如 3D、4K、DX7、MP3）、带点缩写（如 R.E.M.）、罗马数字与 X&amp;Y（如 R&amp;B）也会由规则自动保持全大写。</div>` +
        groupsHtml;
      box.querySelectorAll(".builtin-upper-tag-remove").forEach((rmBtn) => {
        rmBtn.addEventListener("click", () => {
          const w = String(rmBtn.dataset.word || "").trim().toUpperCase();
          if (!w) return;
          const next = normalizeDisabledBuiltinUpperWords([...state.settingsDisabledBuiltinUpperDraft, w]);
          state.settingsDisabledBuiltinUpperDraft = next;
          renderBuiltinUpperWordsBox();
          renderArtistCacheList();
        });
      });
      updateBuiltinUpperToggleText();
    }

    function renderArtistCacheList() {
      const wrap = $("artistCacheList");
      const recentBox = $("artistCacheRecentBox");
      const countEl = $("artistCacheCount");
      const searchEl = $("artistCacheSearch");
      const query = searchEl ? searchEl.value.trim() : "";
      const upperWords = {
        custom: ($("sCustomUpperWords") && $("sCustomUpperWords").value) || state.settings.custom_uppercase_words || "",
        disabledBuiltin: state.settingsDisabledBuiltinUpperDraft,
      };
      const allEntries = getSortedArtistCacheEntries(state.artistCache, "", upperWords);
      const entries = query ? getSortedArtistCacheEntries(state.artistCache, query, upperWords) : allEntries;

      if (countEl) {
        countEl.textContent = query
          ? `显示 ${entries.length} / 共 ${allEntries.length} 条`
          : `共 ${allEntries.length} 条`;
      }

      if (recentBox) {
        const recentEntries = getRecentArtistCacheEntries(state.artistCache, 3, upperWords);
        if (!recentEntries.length) {
          recentBox.classList.add("hidden");
          recentBox.innerHTML = "";
        } else {
          recentBox.classList.remove("hidden");
          recentBox.innerHTML = `<div class="cache-recent-head"><span>🕒 最近记忆（最新 ${recentEntries.length} 条）</span></div><div class="cache-recent-list"></div>`;
          const rList = recentBox.querySelector(".cache-recent-list");
          recentEntries.forEach(([key, val]) => {
            const row = document.createElement("div");
            row.className = "cache-row";
            row.innerHTML = `<span><strong>${escapeHtml(val.alias)}</strong> → ${escapeHtml(val.ncm_name)} (ID: ${escapeHtml(val.ncm_id)})</span><button type="button" class="btn btn-secondary btn-xs">删除</button>`;
            row.querySelector("button").addEventListener("click", () => {
              state.artistCache = deleteArtistStore(key);
              renderArtistCacheList();
            });
            rList.appendChild(row);
          });
        }
      }

      if (!allEntries.length) {
        wrap.innerHTML = `<div class="empty-cell">尚无记忆记录，绑定艺人 ID 后会自动记住</div>`;
        return;
      }
      if (!entries.length) {
        wrap.innerHTML = `<div class="empty-cell">未找到匹配 “${escapeHtml(query)}” 的艺人映射</div>`;
        return;
      }
      wrap.innerHTML = "";
      entries.forEach(([key, val]) => {
        const row = document.createElement("div");
        row.className = "cache-row";
        row.innerHTML = `<span><strong>${escapeHtml(val.alias)}</strong> → ${escapeHtml(val.ncm_name)} (ID: ${escapeHtml(val.ncm_id)})</span><button type="button" class="btn btn-secondary btn-xs">删除</button>`;
        row.querySelector("button").addEventListener("click", () => {
          state.artistCache = deleteArtistStore(key);
          renderArtistCacheList();
        });
        wrap.appendChild(row);
      });
    }

    const PLATFORM_HINTS = {
      Discogs: "实体首版 / 厂牌 / 曲目规范",
      Bandcamp: "独立发行数字首版 / 完整专辑介绍",
      Spotify: "流媒体标准曲目、厂牌与发行日期",
      "YouTube Music": "零密钥 / 1400px 封面 / 完整曲目 / 真实厂牌与简介",
      "Apple Music": "零密钥 / 自动全区服检索 / 1500px 封面",
      Deezer: "零密钥 / 干净厂牌与精确发行日 / 1400px 封面",
      MusicBrainz: "社区精确发行日期 / 关联链接",
    };

    function updateSourcesLabel() {
      const lbl = $("fSourcesLabel");
      if (!lbl) return;
      const order = normalizeSourcePriority(state.settings.source_priority);
      lbl.textContent = `* 资料来源（每行一条，已按 ${order.join(" > ")} 自动优选，可在⚙️设置调整）`;
    }

    function renderSourcePriorityList() {
      const wrap = $("sourcePriorityList");
      if (!wrap) return;
      const list = state.settingsPriorityDraft;
      const resetBtn = $("btnResetPriority");
      if (resetBtn) {
        const isDefault =
          list.length === DEFAULT_SOURCE_PRIORITY.length &&
          list.every((p, i) => p === DEFAULT_SOURCE_PRIORITY[i]);
        resetBtn.classList.toggle("hidden", isDefault);
      }
      wrap.innerHTML = "";
      let dragFromIdx = -1;
      const clearDragClasses = () => {
        wrap.querySelectorAll(".priority-row").forEach((el) =>
          el.classList.remove("dragging", "drag-over-top", "drag-over-bottom")
        );
      };
      list.forEach((plat, idx) => {
        const row = document.createElement("div");
        row.className = "priority-row";
        row.draggable = true;
        row.dataset.prioIdx = String(idx);
        row.innerHTML = `
          <div class="priority-left">
            <span class="drag-handle" title="按住拖动调整优先级">⋮⋮</span>
            <span class="priority-rank">#${idx + 1}</span>
            <strong>${escapeHtml(plat)}</strong>
            <span class="priority-desc">${escapeHtml(PLATFORM_HINTS[plat] || "")}</span>
          </div>
          <span class="priority-drag-hint">拖拽排序</span>`;
        row.addEventListener("dragstart", (e) => {
          dragFromIdx = idx;
          row.classList.add("dragging");
          if (e.dataTransfer) {
            e.dataTransfer.effectAllowed = "move";
            try { e.dataTransfer.setData("text/plain", String(idx)); } catch (_) {}
          }
        });
        row.addEventListener("dragover", (e) => {
          if (dragFromIdx < 0 || dragFromIdx === idx) return;
          e.preventDefault();
          if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
          const rect = row.getBoundingClientRect();
          const placeAfter = e.clientY > rect.top + rect.height / 2;
          wrap.querySelectorAll(".priority-row").forEach((el) => {
            if (el !== row) el.classList.remove("drag-over-top", "drag-over-bottom");
          });
          row.classList.toggle("drag-over-top", !placeAfter);
          row.classList.toggle("drag-over-bottom", placeAfter);
        });
        row.addEventListener("dragleave", () => {
          row.classList.remove("drag-over-top", "drag-over-bottom");
        });
        row.addEventListener("drop", (e) => {
          e.preventDefault();
          const from = dragFromIdx;
          dragFromIdx = -1;
          clearDragClasses();
          if (from < 0 || from === idx) return;
          const rect = row.getBoundingClientRect();
          const placeAfter = e.clientY > rect.top + rect.height / 2;
          const insertIdx = computeDropInsertIndex(from, idx, placeAfter);
          if (insertIdx === from) return;
          state.settingsPriorityDraft = reorderArrayItem(state.settingsPriorityDraft, from, insertIdx);
          renderSourcePriorityList();
        });
        row.addEventListener("dragend", () => {
          dragFromIdx = -1;
          clearDragClasses();
        });
        wrap.appendChild(row);
      });
    }

    function renderDefaultAudioDirStatus() {
      const statusEl = $("defaultAudioDirStatus");
      const pickBtn = $("btnPickDefaultAudioDir");
      const clearBtn = $("btnClearDefaultAudioDir");
      const selEl = $("sDefaultAudioStartIn");
      const pickerWin = getDirectoryPickerWindow(uiWin);
      const supported = !!pickerWin;
      const handle = state.defaultAudioDirHandle;
      const preset = (selEl && selEl.value) || state.settings.default_audio_start_in || "";

      if (pickBtn) {
        pickBtn.disabled = !supported;
        pickBtn.textContent = handle ? "📂 更换绑定文件夹" : "📂 绑定自定义文件夹";
      }
      if (clearBtn) {
        clearBtn.classList.toggle("hidden", !handle);
      }
      if (!statusEl) return;
      if (!supported) {
        statusEl.textContent = "当前浏览器不支持记住自定义文件夹，建议使用桌面版 Edge / Chrome。";
        statusEl.style.color = "#64748b";
        return;
      }
      if (handle) {
        statusEl.textContent = `✅ 已绑定自定义默认目录：「${handle.name}」（优先于上方预设，每次点击导入将直接定位到该目录）`;
        statusEl.style.color = "#15803d";
      } else if (preset && WELL_KNOWN_AUDIO_DIR_LABELS[preset]) {
        statusEl.textContent = `当前将从 ${WELL_KNOWN_AUDIO_DIR_LABELS[preset]} 打开；也可点击右侧「绑定自定义文件夹」记住任意磁盘目录（仅需选一次）。`;
        statusEl.style.color = "#1d4ed8";
      } else if (state.settings.default_audio_dir_name) {
        statusEl.textContent = `上次记忆目录「${state.settings.default_audio_dir_name}」的本地句柄未在本机找到（如跨设备导入备份），请重新点击「绑定自定义文件夹」授权一次。`;
        statusEl.style.color = "#b45309";
      } else {
        statusEl.textContent = "受浏览器安全限制无法直接读取手填磁盘路径文本；点击「绑定自定义文件夹」选一次父目录后，浏览器会持久化记住它，之后每次导入音频都直接打开该目录。";
        statusEl.style.color = "#64748b";
      }
    }

    function populateSettingsForm(s) {
      $("sDiscogsToken").type = "password";
      $("sDiscogsToken").value = s.discogs_token || "";
      $("sThreshold").value = s.cover_stretch_threshold || 1.2;
      populateSettingsDefaultGenreSelect(s.default_genre === "" ? "" : NCM_GENRES.includes(s.default_genre) ? s.default_genre : "");
      populateSettingsDefaultLangSelect(s.default_language === "" ? "" : isValidNcmLanguage(s.default_language) ? s.default_language : "");
      $("sDefaultTitleFormat").value = s.default_title_format || "title_all";
      $("sCustomUpperWords").value = s.custom_uppercase_words || "";
      updateCustomUpperWordsCount();
      state.settingsDisabledBuiltinUpperDraft = [...normalizeDisabledBuiltinUpperWords(s.disabled_builtin_uppercase_words)];
      renderBuiltinUpperWordsBox();
      $("sTrackNumberMode").value = s.track_number_mode === "continuous" ? "continuous" : "per_disc";
      const curThr = Number(s.match_warn_threshold);
      $("sMatchWarnThreshold").value = String([90, 95, 98, 100].includes(curThr) ? curThr : 95);
      if ($("sDefaultAudioStartIn")) {
        $("sDefaultAudioStartIn").value = s.default_audio_start_in || "";
      }
      renderDefaultAudioDirStatus();
      $("sSpotifyId").value = s.spotify_client_id || "";
      $("sSpotifySecret").value = s.spotify_client_secret || "";
      state.settingsPriorityDraft = [...normalizeSourcePriority(s.source_priority)];
      renderSourcePriorityList();
    }

    function collectSettingsFromModal() {
      const gVal = $("sDefaultGenre").value;
      const lVal = $("sDefaultLang").value;
      const startInVal = $("sDefaultAudioStartIn") ? $("sDefaultAudioStartIn").value : state.settings.default_audio_start_in || "";
      return normalizeSettingsObject({
        discogs_token: $("sDiscogsToken").value.trim(),
        spotify_client_id: $("sSpotifyId").value.trim(),
        spotify_client_secret: $("sSpotifySecret").value.trim(),
        source_priority: [...state.settingsPriorityDraft],
        cover_stretch_threshold: parseFloat($("sThreshold").value) || 1.2,
        cover_min_size: 600,
        default_genre: gVal === "" ? "" : NCM_GENRES.includes(gVal) ? gVal : "",
        default_language: lVal === "" ? "" : isValidNcmLanguage(lVal) ? lVal : "",
        default_title_format: $("sDefaultTitleFormat").value || "title_all",
        custom_uppercase_words: $("sCustomUpperWords").value.trim(),
        disabled_builtin_uppercase_words: [...state.settingsDisabledBuiltinUpperDraft],
        track_number_mode: $("sTrackNumberMode").value === "continuous" ? "continuous" : "per_disc",
        match_warn_threshold: parseInt($("sMatchWarnThreshold").value, 10) || 95,
        default_audio_start_in: startInVal,
        default_audio_dir_name:
          (state.defaultAudioDirHandle && state.defaultAudioDirHandle.name) ||
          state.settings.default_audio_dir_name ||
          "",
      });
    }

    function applySettingsToWorkbench(prevTrackNumberMode) {
      state.albumGenres = state.settings.default_genre ? [state.settings.default_genre] : [];
      renderAlbumGenrePicker();
      state.albumLanguages = state.settings.default_language ? [state.settings.default_language] : [];
      $("fLanguage").value = state.albumLanguages.join(",");
      renderAlbumLangPicker();
      $("trackTitleFormatSelect").value = state.settings.default_title_format;
      updateSourcesLabel();
      if (state.tracks.length && prevTrackNumberMode !== state.settings.track_number_mode) {
        state.tracks = renumberTracks(state.tracks, state.settings.track_number_mode);
      }
      if (state.candidates.length) {
        const prevSel = state.candidates[state.selectedCandidateIdx] || null;
        const expandedObjs = new Set([...state.expandedCandTracks].map((i) => state.candidates[i]).filter(Boolean));
        sortCandidatesByPriority(state.candidates, state.settings.source_priority);
        if (prevSel) {
          const nextIdx = state.candidates.findIndex((c) => c.url === prevSel.url && c.platform === prevSel.platform);
          state.selectedCandidateIdx = nextIdx >= 0 ? nextIdx : 0;
        }
        state.expandedCandTracks = new Set();
        state.candidates.forEach((c, i) => {
          if (expandedObjs.has(c)) state.expandedCandTracks.add(i);
        });
        if (state.localFiles.length) {
          refreshLocalCandidateMatching(false);
        } else {
          renderCandidates();
        }
      }
      if (state.platformStatuses.length) {
        const pMap = getSourcePriorityMap(state.settings.source_priority);
        state.platformStatuses.sort((a, b) => (pMap[a.platform] ?? 99) - (pMap[b.platform] ?? 99));
        renderPlatformStatuses();
      }
      renderExtCheckMenu();
      renderAlbumDescMenu();
      renderPreImportBar();
      renderTracks();
    }

    function openSettingsModal() {
      populateSettingsForm(state.settings);
      if ($("artistCacheSearch")) $("artistCacheSearch").value = "";
      showSettingsFeedback("");
      renderArtistCacheList();
      $("settingsModal").classList.remove("hidden");
    }

    // --- Init Defaults & Event Wiring ---
    populateSettingsDefaultLangSelect(state.settings.default_language === "" ? "" : isValidNcmLanguage(state.settings.default_language) ? state.settings.default_language : "");
    populateSettingsDefaultGenreSelect(state.settings.default_genre === "" ? "" : NCM_GENRES.includes(state.settings.default_genre) ? state.settings.default_genre : "");

    state.albumLanguages = state.settings.default_language ? [state.settings.default_language] : [];
    $("fLanguage").value = state.albumLanguages.join(",");
    state.albumGenres = state.settings.default_genre ? [state.settings.default_genre] : [];
    $("trackTitleFormatSelect").value = state.settings.default_title_format || "title_all";
    updateSourcesLabel();
    renderAlbumLangPicker();
    renderAlbumGenrePicker();
    renderAlbumArtists();
    renderTracklistSourceBar();
    renderPreImportBar();

    // Preload saved default audio folder handle from IndexedDB asynchronously so user-gesture activation
    // is never consumed before calling showDirectoryPicker() on button click.
    loadSavedAudioDirHandle(uiWin || window)
      .then((handle) => {
        if (!handle) return;
        state.defaultAudioDirHandle = handle;
        if (handle.name && state.settings.default_audio_dir_name !== handle.name) {
          state.settings = saveSettingsStore({ ...state.settings, default_audio_dir_name: handle.name });
        }
        renderPreImportBar();
        if (!$("settingsModal").classList.contains("hidden")) {
          renderDefaultAudioDirStatus();
        }
      })
      .catch(() => {});

    const currentVer = getCurrentScriptVersion();
    let availableUpdateVersion = "";
    let updatePopupShownInSession = false;
    let updateBannerDismissedInSession = false;
    let versionBadgeResetTimer = null;

    const refreshVersionBadge = (tempText = "") => {
      const badge = $("wbVersionBadge");
      if (!badge) return;
      if (tempText) {
        badge.textContent = tempText;
        return;
      }
      if (availableUpdateVersion) {
        badge.textContent = `版本号：${currentVer} · 有新版`;
        badge.classList.add("has-update");
        badge.title = `发现新版本 v${availableUpdateVersion}，点击立即更新`;
      } else {
        badge.textContent = `版本号：${currentVer}`;
        badge.classList.remove("has-update");
        badge.title = "点击手动检查更新";
      }
    };

    const showUpdateModalFor = (latestVer) => {
      $("updateModalTitle").textContent = `🎉 发现新版本 v${latestVer}`;
      $("updateModalBody").innerHTML = `
        <div>当前版本：<strong>v${escapeHtml(currentVer)}</strong> → 最新版本：<strong style="color:#e60026;">v${escapeHtml(latestVer)}</strong></div>
        <div style="margin-top:8px;color:#475467;">点击「立即更新」将打开脚本更新页，由油猴（Tampermonkey）弹出更新确认框；<strong>确认更新后请刷新当前页面才能生效</strong>。</div>`;
      $("updateNoticeModal").classList.remove("hidden");
    };

    const openScriptUpdateInstall = () => {
      window.open(SCRIPT_UPDATE_URL, "_blank", "noopener");
      $("updateNoticeModal").classList.add("hidden");
      if ($("wbUpdateBanner")) $("wbUpdateBanner").classList.remove("hidden");
      if ($("btnBannerRefreshPage")) $("btnBannerRefreshPage").classList.remove("hidden");
      if ($("wbUpdateBannerText")) {
        $("wbUpdateBannerText").textContent = "已打开更新页，在油猴中确认更新后请点击右侧「刷新当前页面」使其生效";
      }
    };

    const applyUpdateCheckResult = (res, opts = {}) => {
      const { manual = false, allowPopup = false } = opts;
      if (versionBadgeResetTimer) {
        clearTimeout(versionBadgeResetTimer);
        versionBadgeResetTimer = null;
      }
      if (!res || !res.ok) {
        if (manual) {
          refreshVersionBadge("检查失败");
          versionBadgeResetTimer = setTimeout(() => refreshVersionBadge(), 2200);
        }
        return;
      }
      if (res.hasUpdate && res.latestVersion) {
        availableUpdateVersion = res.latestVersion;
        refreshVersionBadge();
        $("fabOpenWorkbench").textContent = "🎵 专辑上传助手 · 有新版";
        $("wbUpdateBannerText").textContent = `🎉 发现新版本 v${res.latestVersion}（当前 v${currentVer}），点击右侧更新，更新后需刷新当前页面才能生效`;
        if (!updateBannerDismissedInSession || manual) {
          $("wbUpdateBanner").classList.remove("hidden");
        }
        if (manual || (allowPopup && !updatePopupShownInSession)) {
          updatePopupShownInSession = true;
          showUpdateModalFor(res.latestVersion);
        }
      } else {
        availableUpdateVersion = "";
        $("fabOpenWorkbench").textContent = "🎵 专辑上传助手";
        $("wbUpdateBanner").classList.add("hidden");
        if (manual) {
          refreshVersionBadge("✓ 已是最新");
          versionBadgeResetTimer = setTimeout(() => refreshVersionBadge(), 2200);
        } else {
          refreshVersionBadge();
        }
      }
    };

    const runScriptUpdateCheck = async (manual = false, allowPopup = false) => {
      if (manual) refreshVersionBadge("检查中...");
      const res = await checkScriptUpdateRemote(manual);
      applyUpdateCheckResult(res, { manual, allowPopup });
    };

    state.settingsDisabledBuiltinUpperDraft = [...normalizeDisabledBuiltinUpperWords(state.settings.disabled_builtin_uppercase_words)];
    renderBuiltinUpperWordsBox();
    refreshVersionBadge();
    setTimeout(() => {
      const isOpen = !$("wbOverlay").classList.contains("hidden");
      runScriptUpdateCheck(false, isOpen);
    }, 2200);

    $("wbVersionBadge").addEventListener("click", () => {
      if (availableUpdateVersion) {
        showUpdateModalFor(availableUpdateVersion);
      } else {
        runScriptUpdateCheck(true, true);
      }
    });
    $("btnUpdateNow").addEventListener("click", openScriptUpdateInstall);
    $("btnBannerUpdateNow").addEventListener("click", openScriptUpdateInstall);
    if ($("btnBannerRefreshPage")) {
      $("btnBannerRefreshPage").addEventListener("click", () => {
        (uiWin || window).location.reload();
      });
    }
    $("btnLaterUpdate").addEventListener("click", () => $("updateNoticeModal").classList.add("hidden"));
    $("btnBannerDismissUpdate").addEventListener("click", () => {
      updateBannerDismissedInSession = true;
      $("wbUpdateBanner").classList.add("hidden");
    });

    $("fabOpenWorkbench").addEventListener("click", () => {
      $("wbOverlay").classList.remove("hidden");
      $("miniProgress").classList.add("hidden");
      refreshAutofillActionButtons();
      if (state.autofillLogs && state.autofillLogs.length) {
        requestAnimationFrame(() => {
          const logsEl = $("uploadLogs");
          if (logsEl) logsEl.scrollTop = logsEl.scrollHeight;
        });
      }
      if (availableUpdateVersion) {
        if (!updatePopupShownInSession) {
          updatePopupShownInSession = true;
          showUpdateModalFor(availableUpdateVersion);
        }
      } else {
        runScriptUpdateCheck(false, true);
      }
    });
    $("btnAbortAutofill").addEventListener("click", () => {
      if (!state.autofillRunning) return;
      state.autofillAborted = true;
      $("btnAbortAutofill").disabled = true;
      $("btnAbortAutofill").textContent = "停止中...";
      $("mpTitle").textContent = "⏹ 正在停止自动填表...";
      $("mpMsg").textContent = "等待当前步骤结束后立即解锁页面...";
    });
    if ($("btnResumeAutofill")) {
      $("btnResumeAutofill").addEventListener("click", () => {
        if (state.autofillRunning) return;
        if (state.lastAutofillPayload) {
          executeAutofill(state.lastAutofillPayload);
        } else {
          startAutofill();
        }
      });
    }
    if ($("btnMiniRetryStuck")) {
      $("btnMiniRetryStuck").addEventListener("click", () => {
        if (state.autofillRunning) return;
        executeRetryStuckAudio();
      });
    }
    $("btnExpandFromMini").addEventListener("click", () => {
      $("wbOverlay").classList.remove("hidden");
      if (!state.autofillRunning) $("miniProgress").classList.add("hidden");
      refreshAutofillActionButtons();
      requestAnimationFrame(() => {
        const wbBody = shadow.querySelector(".wb-body");
        if (wbBody) wbBody.scrollTop = wbBody.scrollHeight;
        const logsEl = $("uploadLogs");
        if (logsEl) logsEl.scrollTop = logsEl.scrollHeight;
      });
    });
    $("btnCloseMini").addEventListener("click", () => {
      if (state.autofillRunning) return;
      $("miniProgress").classList.add("hidden");
    });
    $("btnCloseWorkbench").addEventListener("click", () => {
      hideCoverFloatPreview();
      $("wbOverlay").classList.add("hidden");
    });
    $("btnResetAllWorkbench").addEventListener("click", () => {
      if (!confirm("确定清空整个工作台的所有检索结果、定稿信息、本地音频与封面吗？（不会影响已保存的设置与记忆库）")) {
        return;
      }
      // Step 1: search & candidates
      $("searchAlbum").value = "";
      $("searchArtist").value = "";
      $("directReleaseUrl").value = "";
      $("searchStatus").textContent = "";
      hideSearchProgress();
      hideCoverFloatPreview();
      $("platformStatusBar").classList.add("hidden");
      $("platformStatusBar").innerHTML = "";
      $("searchErrors").classList.add("hidden");
      $("searchErrors").innerHTML = "";
      $("bestMatchBanner").classList.add("hidden");
      $("bestMatchBanner").innerHTML = "";
      updateDateResolutionInfo(null);
      $("extCheckWrap").classList.add("hidden");
      $("otherRefWrap").classList.add("hidden");
      state.candidates = [];
      state.hasSearchedMetadata = false;
      renderAlbumDescMenu();
      state.platformStatuses = [];
      state.lastSearchQuery = { album: "", artist: "" };
      state.selectedCandidateIdx = -1;
      state.bestMatchModified = false;
      state.expandedCandTracks.clear();
      state.discogsProbeStats = null;
      renderCandidates();

      // Step 1: final metadata (restore default language & genre from settings)
      $("fTitle").value = "";
      state.origAlbumTitle = null;
      state.formatSourceAlbumTitle = null;
      resetFmtDone("all");
      $("btnRestoreOrigAlbumTitle").classList.add("hidden");
      $("btnRestoreOrigUnlinkedArtists").classList.add("hidden");
      autoResize($("fTitle"));
      $("fType").value = "专辑";
      $("fCompany").value = "";
      updateCompanyResolutionInfo(null);
      $("fDate").value = "";
      $("fDate").classList.remove("input-invalid");
      $("fDateErr").classList.add("hidden");
      $("fDateErr").textContent = "";
      updateDateResolutionInfo(null);
      state.albumLanguages = state.settings.default_language ? [state.settings.default_language] : [];
      $("fLanguage").value = state.albumLanguages.join(",");
      state.albumLangChineseOpen = false;
      state.albumLangWarnMsg = "";
      renderAlbumLangPicker();
      state.albumGenres = state.settings.default_genre ? [state.settings.default_genre] : [];
      renderAlbumGenrePicker();
      state.albumArtists = [];
      $("newArtistInput").value = "";
      applyVariousArtistsState(false);
      $("fSources").value = "";
      $("fSubtitle").value = "";
      $("fTransTitle").value = "";
      $("fDesc").value = "";
      $("fRemark").value = "";

      // Step 2: tracks & local audio
      state.searchSeq = (state.searchSeq || 0) + 1;
      state.localAudioRev = (state.localAudioRev || 0) + 1;
      $("btnSearch").disabled = false;
      state.tracks = [];
      state.hasReferenceTracklist = false;
      state.referenceTracklistInfo = null;
      state.discSmartInfo = null;
      state.appliedSwapRecords = [];
      state.localFiles = [];
      state.localFolderName = "";
      state.localFolderWarnings = [];
      state.localProfile = null;
      state.lastAutoFilledSearch = { album: "", artist: "" };
      state.hasScannedAudio = false;
      $("audioWarnings").classList.add("hidden");
      $("audioWarnings").innerHTML = "";
      $("oversizedAudioBanner").classList.add("hidden");
      $("oversizedAudioBanner").innerHTML = "";
      $("swapSuggestBanner").classList.add("hidden");
      $("swapSuggestBanner").innerHTML = "";
      $("titleDiffSuggestBanner").classList.add("hidden");
      $("titleDiffSuggestBanner").innerHTML = "";
      $("btnRestoreOrigTitles").classList.add("hidden");
      renderPreImportBar();
      renderTracks();

      // Step 3: covers
      state.webCovers = [];
      state.localCovers = [];
      state.selectedCover = null;
      state.processedCover = null;
      state.coverMode = "auto";
      $("processedCoverBox").innerHTML = `<span class="empty-cell">请在左侧点选一张封面</span>`;
      $("coverModeBtns").classList.add("hidden");
      $("coverMetaInfo").textContent = "";
      renderCoverPool();

      // Step 4: logs & progress
      state.autofillLogs = [];
      state.autofillProgress = { coverSig: "", albumArtistsSig: "", discs: {} };
      state.lastAutofillPayload = null;
      state.pendingAutofillPayload = null;
      state.pendingAutofillOpts = null;
      $("btnStartAutofill").textContent = "🚀 一键填入当前页面";
      $("btnStartAutofill").title = "";
      if ($("btnResumeAutofill")) $("btnResumeAutofill").classList.add("hidden");
      refreshAutofillActionButtons();
      $("progressBar").style.width = "0%";
      $("progressBar").classList.remove("done");
      $("uploadLogs").textContent = "就绪。点击上方按钮后将收起工作台，直接在当前日常浏览器页面完成填表与歌曲上传，并停在“提交审核”前。";
    });

    $("btnSearch").addEventListener("click", doSearch);
    $("searchAlbum").addEventListener("keydown", (e) => { if (e.key === "Enter") doSearch(); });
    $("searchArtist").addEventListener("keydown", (e) => { if (e.key === "Enter") doSearch(); });
    $("btnParseDirectUrl").addEventListener("click", parseDirectUrl);
    $("directReleaseUrl").addEventListener("keydown", (e) => { if (e.key === "Enter") parseDirectUrl(); });

    function formatAlbumTitleNow(mode) {
      const cur = $("fTitle").value.replace(/[\r\n]+/g, " ").trim();
      if (!cur) return false;
      if (state.origAlbumTitle === null) state.origAlbumTitle = cur;
      const base = state.formatSourceAlbumTitle !== null ? state.formatSourceAlbumTitle : state.origAlbumTitle;
      $("fTitle").value = formatTrackTitle(base, mode, buildUpperWordOpts(state.settings));
      autoResize($("fTitle"));
      state.fmtDone.album = true;
      $("btnRestoreOrigAlbumTitle").classList.remove("hidden");
      refreshFormatNormCard();
      return true;
    }

    function formatTracksNow(mode) {
      if (!state.tracks.length) return false;
      const upperOpts = buildUpperWordOpts(state.settings);
      state.tracks.forEach((t) => {
        if (typeof t._orig_title !== "string") t._orig_title = t.title || "";
        const base = typeof t._format_source_title === "string" ? t._format_source_title : t._orig_title;
        t.title = formatTrackTitle(base, mode, upperOpts);
      });
      state.fmtDone.tracks = true;
      $("btnRestoreOrigTitles").classList.remove("hidden");
      return true;
    }

    function formatUnlinkedArtistsNow(mode) {
      const refs = collectUnlinkedArtistRefs();
      if (!refs.length) return false;
      const upperOpts = buildUpperWordOpts(state.settings);
      refs.forEach(({ obj }) => {
        if (typeof obj._orig_name !== "string") obj._orig_name = obj.name || "";
        const base = typeof obj._format_source_name === "string" ? obj._format_source_name : obj._orig_name;
        obj.name = formatTrackTitle(base, mode, upperOpts);
      });
      state.fmtDone.unlinked = true;
      $("btnRestoreOrigUnlinkedArtists").classList.remove("hidden");
      return true;
    }

    $("trackTitleFormatSelect").addEventListener("change", () => {
      resetFmtDone("all");
      refreshFormatNormCard();
    });

    $("fTitle").addEventListener("input", () => {
      if ($("fTitle").value.includes("\n")) $("fTitle").value = $("fTitle").value.replace(/[\r\n]+/g, " ");
      state.origAlbumTitle = $("fTitle").value;
      state.formatSourceAlbumTitle = null;
      resetFmtDone("album");
      $("btnRestoreOrigAlbumTitle").classList.add("hidden");
      autoResize($("fTitle"));
      markBestMatchModified();
      refreshFormatNormCard();
    });
    $("fType").addEventListener("change", () => markBestMatchModified());
    $("fCompany").addEventListener("input", () => {
      updateCompanyResolutionInfo(null);
      markBestMatchModified();
    });
    $("btnFormatAlbumTitle").addEventListener("click", () => {
      const mode = $("trackTitleFormatSelect").value || "title_all";
      if (!formatAlbumTitleNow(mode)) { alert("当前专辑名为空"); return; }
      markBestMatchModified();
    });
    $("btnRestoreOrigAlbumTitle").addEventListener("click", () => {
      if (typeof state.origAlbumTitle === "string") {
        $("fTitle").value = state.origAlbumTitle;
        autoResize($("fTitle"));
      }
      state.formatSourceAlbumTitle = null;
      resetFmtDone("album");
      $("btnRestoreOrigAlbumTitle").classList.add("hidden");
      refreshFormatNormCard();
    });
    $("btnFormatUnlinkedArtists").addEventListener("click", () => {
      const mode = $("trackTitleFormatSelect").value || "title_all";
      if (!formatUnlinkedArtistsNow(mode)) { alert("当前没有未关联艺人"); return; }
      markBestMatchModified();
      renderAlbumArtists();
      renderTracks();
    });
    $("btnRestoreOrigUnlinkedArtists").addEventListener("click", () => {
      collectUnlinkedArtistRefs().forEach(({ obj }) => {
        if (typeof obj._orig_name === "string") obj.name = obj._orig_name;
        delete obj._format_source_name;
      });
      resetFmtDone("unlinked");
      $("btnRestoreOrigUnlinkedArtists").classList.add("hidden");
      renderAlbumArtists();
      renderTracks();
    });
    $("btnFormatAllTitles").addEventListener("click", () => {
      const mode = $("trackTitleFormatSelect").value || "title_all";
      const didAlb = formatAlbumTitleNow(mode);
      const didTrk = formatTracksNow(mode);
      const didArt = formatUnlinkedArtistsNow(mode);
      if (!didAlb && !didTrk && !didArt) { alert("当前专辑名、曲目列表与未关联艺人均为空"); return; }
      state.fmtDone.all = true;
      markBestMatchModified();
      if (didArt) renderAlbumArtists();
      if (didTrk || didArt) renderTracks();
      else refreshFormatNormCard();
    });
    $("btnSetNoLabel").addEventListener("click", () => {
      $("fCompany").value = "No Label";
      updateCompanyResolutionInfo(null);
      markBestMatchModified();
    });
    $("fDate").addEventListener("input", () => {
      validateDateInputUI(false);
      updateDateResolutionInfo(null);
      markBestMatchModified();
    });
    $("fDate").addEventListener("change", () => {
      validateDateInputUI(true);
      updateDateResolutionInfo(null);
      markBestMatchModified();
    });
    const companyInfoBtnEl = $("companyResolutionInfoBtn");
    if (companyInfoBtnEl) {
      companyInfoBtnEl.addEventListener("mouseenter", () => {
        if (state.companyResolutionNote) showFloatingTipFor(companyInfoBtnEl, state.companyResolutionNote);
      });
      companyInfoBtnEl.addEventListener("mouseleave", hideFloatingTip);
      companyInfoBtnEl.addEventListener("focus", () => {
        if (state.companyResolutionNote) showFloatingTipFor(companyInfoBtnEl, state.companyResolutionNote);
      });
      companyInfoBtnEl.addEventListener("blur", hideFloatingTip);
    }
    const dateInfoBtnEl = $("dateResolutionInfoBtn");
    if (dateInfoBtnEl) {
      dateInfoBtnEl.addEventListener("mouseenter", () => {
        if (state.dateResolutionNote) showFloatingTipFor(dateInfoBtnEl, state.dateResolutionNote);
      });
      dateInfoBtnEl.addEventListener("mouseleave", hideFloatingTip);
      dateInfoBtnEl.addEventListener("focus", () => {
        if (state.dateResolutionNote) showFloatingTipFor(dateInfoBtnEl, state.dateResolutionNote);
      });
      dateInfoBtnEl.addEventListener("blur", hideFloatingTip);
    }

    const SEARCH_HELP_TIP_HTML = [
      `<div style="font-weight:700;font-size:12.5px;margin-bottom:6px;color:#fff;">📖 资料检索与直链解析说明</div>`,
      `<div style="margin-bottom:5px;"><strong>支持平台：</strong>Discogs、Bandcamp、Spotify、YouTube Music、Apple Music、Deezer、MusicBrainz。</div>`,
      `<div style="margin-bottom:5px;"><strong>关键词检索：</strong>输入专辑名（搭配艺人名更精准）即可并发搜索；其中 <strong>Discogs</strong> 与 <strong>Spotify</strong> 需先在右上角「⚙️ 设置与记忆库」中配置访问凭据才支持关键词搜索。</div>`,
      `<div style="margin-bottom:5px;"><strong>直链解析：</strong>若检索资料时未出现想要的结果（未命中），可通过点击上方「去未命中平台核对」→ 选取平台打开搜索页 → 找到目标专辑并复制专辑页链接 → 粘贴进直链框点击「解析专辑直链」进行资料补充。</div>`,
      `<div style="color:#cbd5e1;"><strong>提示：</strong>「去其他参考平台核对」中的站点（如 RateYourMusic）仅作人工核对参考，不支持直链解析。</div>`,
    ].join("");
    const searchHelpBtnEl = $("searchHelpInfoBtn");
    if (searchHelpBtnEl) {
      const showSearchHelp = () => showFloatingTipFor(searchHelpBtnEl, SEARCH_HELP_TIP_HTML, { wide: true });
      searchHelpBtnEl.addEventListener("mouseenter", showSearchHelp);
      searchHelpBtnEl.addEventListener("mouseleave", hideFloatingTip);
      searchHelpBtnEl.addEventListener("focus", showSearchHelp);
      searchHelpBtnEl.addEventListener("blur", hideFloatingTip);
    }

    const CRED_HELP_TIP_HTML = [
      `<div style="font-weight:700;font-size:12.5px;margin-bottom:6px;color:#fff;">🔑 资料访问凭据配置说明</div>`,
      `<div style="margin-bottom:6px;color:#cbd5e1;">可选，填后支持关键词直接搜索，不填也可通过直链解析补充资料（凭据仅保存在本地浏览器）。</div>`,
      `<div style="margin-bottom:6px;"><strong>1. Discogs Token（免费账号即可）：</strong><br/>点击「获取 Discogs Token ↗」打开 Discogs 链接（需登录 Discogs 账号）→ 点击 <code>Generate new token</code> 生成并粘贴保存。</div>`,
      `<div><strong>2. Spotify Client ID / Secret（需有效 Premium 会员账号）：</strong><br/>点击「获取 Spotify 凭据 ↗」打开 Spotify 链接 → 点击 <code>Create app</code> → Redirect URI 填 <code>http://127.0.0.1:8888/callback</code>（不可填 localhost）→ 勾选 <code>Web API</code> 保存 → 进入应用 <code>Settings</code> 复制 Client ID 与 Client Secret（点 View client secret 查看）粘贴保存。</div>`,
    ].join("");
    const credHelpBtnEl = $("credHelpInfoBtn");
    if (credHelpBtnEl) {
      const showCredHelp = () => showFloatingTipFor(credHelpBtnEl, CRED_HELP_TIP_HTML, { wide: true });
      credHelpBtnEl.addEventListener("mouseenter", showCredHelp);
      credHelpBtnEl.addEventListener("mouseleave", hideFloatingTip);
      credHelpBtnEl.addEventListener("focus", showCredHelp);
      credHelpBtnEl.addEventListener("blur", hideFloatingTip);
    }

    const FORMAT_HELP_TIP_HTML = [
      `<div style="font-weight:700;font-size:12.5px;margin-bottom:6px;color:#fff;">✨ 格式规范化说明</div>`,
      `<div style="margin-bottom:6px;color:#cbd5e1;">统一规范专辑名、曲目列表与未关联艺人名，并自动检测全/半角标点。</div>`,
      `<div style="margin-bottom:4px;"><strong>① Discogs 规范：</strong>所有英文单词首字母大写，同时按规则与词表保留全大写缩写。</div>`,
      `<div style="margin-bottom:4px;"><strong>② RYM 规范：</strong>句首、句尾及实词首字母大写，常见冠词/短介词/连词（如 the、of、in、and）保持小写，同时保留全大写缩写。</div>`,
      `<div style="margin-bottom:4px;"><strong>③ 全部小写 / ④ 全部大写：</strong>整段统一转为全小写或全大写。</div>`,
      `<div style="margin-bottom:4px;"><strong>自定义全大写词表：</strong>可在右上角「⚙️ 设置与记忆库」中维护词表（含内置默认词表，如EP、OST），用于在使用 Discogs / RYM 规范化时强制保持指定缩写全大写。</div>`,
      `<div style="margin-bottom:4px;"><strong>全/半角标点检测：</strong>自动检测西文含全角/弯引号及中日文含半角标点（放行 Live / Remix / Feat. 等英文后缀），检出时将在下方提供一键转换。</div>`,
      `<div style="color:#cbd5e1;"><strong>提示：</strong>默认规则可在「⚙️ 设置与记忆库」中调整；选用在线参考资料默认保留平台原始大小写，按需手动点击按钮应用（已关联官方库的艺人不受影响）。</div>`,
    ].join("");
    const formatHelpBtnEl = $("formatHelpInfoBtn");
    if (formatHelpBtnEl) {
      const showFormatHelp = () => showFloatingTipFor(formatHelpBtnEl, FORMAT_HELP_TIP_HTML, { wide: true });
      formatHelpBtnEl.addEventListener("mouseenter", showFormatHelp);
      formatHelpBtnEl.addEventListener("mouseleave", hideFloatingTip);
      formatHelpBtnEl.addEventListener("focus", showFormatHelp);
      formatHelpBtnEl.addEventListener("blur", hideFloatingTip);
    }
    const wbOverlayScrollEl = $("wbOverlay");
    if (wbOverlayScrollEl) {
      wbOverlayScrollEl.addEventListener("scroll", () => { hideFloatingTip(); hideCoverFloatPreview(); }, { passive: true });
    }
    const settingsScrollEl = $("settingsModal") && $("settingsModal").querySelector(".modal-content");
    if (settingsScrollEl) settingsScrollEl.addEventListener("scroll", hideFloatingTip, { passive: true });

    $("albumLangDisplay").addEventListener("click", (e) => {
      e.stopPropagation();
      const pop = $("albumLangPopover");
      const opening = pop.classList.contains("hidden");
      if (opening) {
        state.albumLangWarnMsg = "";
        state.albumLangChineseOpen = state.albumLanguages.some((l) => NCM_CHINESE_SUB_SET.has(l));
        renderAlbumLangPicker();
      }
      pop.classList.toggle("hidden");
    });
    $("langPickerSearch").addEventListener("input", renderLangPickerGrid);
    $("langPickerTabs").querySelectorAll("button[data-lang-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.langPickerTab = btn.dataset.langTab || "all";
        if ($("langPickerSearch").value.trim()) $("langPickerSearch").value = "";
        renderLangPickerGrid();
      });
    });
    $("btnLangPickerInherit").addEventListener("click", () => {
      const target = state.langPickerTarget;
      if (target && target.type === "track") {
        const t = state.tracks[target.trackIndex];
        if (t) {
          t.languages = null;
          t.language = null;
        }
        renderTracks();
      }
      $("langPickerModal").classList.add("hidden");
    });
    $("btnLangPickerCancel").addEventListener("click", () => $("langPickerModal").classList.add("hidden"));
    $("btnLangPickerConfirm").addEventListener("click", () => {
      const target = state.langPickerTarget;
      const picked = normalizeLanguageList(state.langPickerTemp, []);
      if (!target) {
        $("langPickerModal").classList.add("hidden");
        return;
      }
      if (target.type === "album") {
        if (!picked.length) {
          state.langPickerWarnMsg = "请至少选择一个专辑语种";
          renderLangPickerGrid();
          return;
        }
        setAlbumLanguages(picked);
      } else if (target.type === "track") {
        const t = state.tracks[target.trackIndex];
        if (t) {
          t.language = null;
          t.languages = !picked.length || stringListsEqual(picked, state.albumLanguages) ? null : picked;
        }
        renderTracks();
      }
      $("langPickerModal").classList.add("hidden");
    });
    $("sDefaultLang").addEventListener("change", (e) => {
      if (e.target.value === "__MORE_LANG__") {
        const prev = state.settings.default_language === "" ? "" : isValidNcmLanguage(state.settings.default_language) ? state.settings.default_language : "";
        populateSettingsDefaultLangSelect(prev);
        openLangPickerModal({ type: "settings" }, "all");
      }
    });

    function openSubtitlePresetModal(kind) {
      state.subtitlePresetKind = kind;
      const isGame = kind === "game";
      $("subtitlePresetTitle").textContent = isGame ? "🎮 一键填入游戏原声带" : "🎬 一键填入影视原声带";
      $("subtitlePresetLabel").textContent = isGame ? "请输入游戏名称" : "请输入影视/电影名称";
      $("subtitlePresetInput").placeholder = isGame ? "例如：穿越火线" : "例如：银翼杀手";
      $("subtitlePresetInput").value = "";
      $("subtitlePresetPreview").textContent = `预览：${isGame ? "游戏《XXX》原声带" : "电影《XXX》原声带"}`;
      $("subtitlePresetModal").classList.remove("hidden");
      setTimeout(() => $("subtitlePresetInput").focus(), 40);
    }

    function updateSubtitlePresetPreview() {
      const formatted = formatSubtitlePreset(state.subtitlePresetKind, $("subtitlePresetInput").value);
      const fallback = state.subtitlePresetKind === "game" ? "游戏《XXX》原声带" : "电影《XXX》原声带";
      $("subtitlePresetPreview").textContent = `预览：${formatted || fallback}`;
    }

    function commitSubtitlePreset() {
      const formatted = formatSubtitlePreset(state.subtitlePresetKind, $("subtitlePresetInput").value);
      if (!formatted) {
        alert("请先输入作品名称");
        $("subtitlePresetInput").focus();
        return;
      }
      $("fSubtitle").value = formatted;
      $("subtitlePresetModal").classList.add("hidden");
    }

    $("btnSubtitlePresetMenu").addEventListener("click", (e) => {
      e.stopPropagation();
      $("subtitlePresetMenu").classList.toggle("hidden");
    });
    $("subtitlePresetMenu").querySelectorAll("button[data-preset]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        $("subtitlePresetMenu").classList.add("hidden");
        openSubtitlePresetModal(btn.dataset.preset);
      });
    });
    $("subtitlePresetInput").addEventListener("input", updateSubtitlePresetPreview);
    $("subtitlePresetInput").addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        commitSubtitlePreset();
      }
    });
    $("btnCancelSubtitlePreset").addEventListener("click", () => $("subtitlePresetModal").classList.add("hidden"));
    $("btnConfirmSubtitlePreset").addEventListener("click", commitSubtitlePreset);

    $("btnExtCheckMenu").addEventListener("click", (e) => {
      e.stopPropagation();
      $("otherRefMenu").classList.add("hidden");
      $("extCheckMenu").classList.toggle("hidden");
    });
    $("btnOtherRefMenu").addEventListener("click", (e) => {
      e.stopPropagation();
      $("extCheckMenu").classList.add("hidden");
      $("otherRefMenu").classList.toggle("hidden");
    });
    $("btnAlbumDescMenu").addEventListener("click", (e) => {
      e.stopPropagation();
      $("albumDescMenu").classList.toggle("hidden");
    });
    $("albumGenreDisplay").addEventListener("click", (e) => {
      e.stopPropagation();
      $("albumGenreDropdown").classList.toggle("hidden");
    });
    shadow.addEventListener("click", (e) => {
      if (!$("albumGenrePicker").contains(e.target)) $("albumGenreDropdown").classList.add("hidden");
      if (!$("albumLangPicker").contains(e.target)) {
        $("albumLangPopover").classList.add("hidden");
        state.albumLangChineseOpen = false;
      }
      if (!$("subtitlePresetWrap").contains(e.target)) $("subtitlePresetMenu").classList.add("hidden");
      if (!$("extCheckWrap").contains(e.target)) $("extCheckMenu").classList.add("hidden");
      if (!$("otherRefWrap").contains(e.target)) $("otherRefMenu").classList.add("hidden");
      if (!$("albumDescWrap").contains(e.target)) $("albumDescMenu").classList.add("hidden");
      const ttMenu = $("wbTrackTitleMenu");
      if (ttMenu && !ttMenu.classList.contains("hidden") && !ttMenu.contains(e.target) && !e.target.closest(".track-title-drop-btn")) {
        hideTrackTitleMenu();
      }
    });

    $("fIsVA").addEventListener("change", (e) => {
      applyVariousArtistsState(e.target.checked);
      markBestMatchModified();
    });
    const triggerAddArtist = () => {
      if ($("fIsVA").checked) return;
      openArtistPicker({ type: "add-album" }, $("newArtistInput").value.trim());
    };
    $("btnAddArtist").addEventListener("click", triggerAddArtist);
    $("newArtistInput").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); triggerAddArtist(); } });

    $("btnPrePickFolder").addEventListener("click", async () => {
      state.pendingFolderPickOrigin = "step1";
      const pickerWin = getDirectoryPickerWindow(uiWin);
      const startIn = state.defaultAudioDirHandle || state.settings.default_audio_start_in || null;
      if (pickerWin && startIn) {
        try {
          // Do NOT pass `id` when `startIn` is set, because Chromium gives remembered `id` priority over `startIn`.
          const dirHandle = await pickerWin.showDirectoryPicker({ mode: "read", startIn });
          if (!dirHandle) return;
          $("btnPrePickFolder").disabled = true;
          $("preImportHint").textContent = `正在读取文件夹「${dirHandle.name || "已选目录"}」内的音频与封面...`;
          try {
            const files = await collectFilesFromDirectoryHandle(dirHandle);
            if (!files.length) {
              alert("未在所选文件夹中检测到音频文件（FLAC / WAV / APE / MP3 / M4A 等），请确认选择了包含音频的专辑目录。");
              renderPreImportBar();
              return;
            }
            await importLocalAudioFiles(files, "step1");
          } finally {
            $("btnPrePickFolder").disabled = false;
          }
          return;
        } catch (err) {
          if (err && err.name === "AbortError") return;
          // If the saved startIn directory was moved/deleted or picker failed, seamlessly fall back to classic input
          try {
            $("audioFolderInput").click();
          } catch (_) {}
          return;
        }
      }
      $("audioFolderInput").click();
    });
    $("btnClearPreImport").addEventListener("click", () => {
      const hadLocalSelected =
        state.selectedCover && state.localCovers.some((c) => c.id === state.selectedCover.id);
      state.localAudioRev = (state.localAudioRev || 0) + 1;
      state.localFiles = [];
      state.localFolderName = "";
      state.localFolderWarnings = [];
      state.localProfile = null;
      state.localCovers = [];
      state.hasScannedAudio = false;
      state.discogsProbeStats = null;
      if ($("btnSearch") && $("btnSearch").disabled) {
        $("searchStatus").textContent = "已取消本地音频参考，正在继续检索全平台资料...";
      }
      $("audioWarnings").classList.add("hidden");
      $("audioWarnings").innerHTML = "";
      if (hadLocalSelected) {
        state.selectedCover = null;
        state.processedCover = null;
        $("processedCoverBox").innerHTML = `<span class="empty-cell">请在左侧点选一张封面</span>`;
        $("coverModeBtns").classList.add("hidden");
        $("coverMetaInfo").textContent = "";
      }
      if (state.hasReferenceTracklist) {
        state.tracks = state.tracks.map((t) => ({
          ...t,
          file_id: null,
          file_path: null,
          file_name: null,
          file_size: 0,
          is_oversized: false,
          file_duration_sec: null,
          _file: null,
          is_lossless: null,
          match_confidence: 0,
          match_issues: [],
        }));
      } else {
        state.tracks = [];
      }
      refreshLocalCandidateMatching(false);
      renderPreImportBar();
      renderTracks();
      renderCoverPool();
    });

    async function importLocalAudioFiles(fileList, origin = "step1") {
      const files = Array.from(fileList || []);
      if (!files.length) return;
      const hasAnyAudio = files.some((f) => {
        const ext = getExt(f && f.name);
        return LOSSLESS_EXTS.has(ext) || LOSSY_EXTS.has(ext);
      });
      if (!hasAnyAudio) {
        alert("未在导入内容中检测到音频文件（FLAC / WAV / APE / MP3 / M4A 等），请拖入或选择包含音频的专辑文件夹。");
        return;
      }
      $("btnPrePickFolder").disabled = true;
      $("preImportHint").textContent = `正在扫描 ${files.length} 个本地文件（解析标签、时长与内嵌封面）...`;
      $("audioWarnings").classList.add("hidden");
      const scanRev = state.localAudioRev;
      try {
        const res = await scanLocalFolderFiles(files, state.hasReferenceTracklist ? state.tracks : []);
        if (state.localAudioRev !== scanRev) {
          renderPreImportBar();
          return;
        }
        const refFile = files.find((f) => getFileRelativePath(f).includes("/")) || files[0];
        const firstRel = getFileRelativePath(refFile);
        const folderName = firstRel.includes("/") ? firstRel.split("/")[0] : "已选目录";
        state.localAudioRev = (state.localAudioRev || 0) + 1;
        state.localFiles = res.files;
        state.localFolderName = folderName;
        state.localFolderWarnings = Array.isArray(res.folder_warnings) ? res.folder_warnings : [];
        state.localProfile = buildLocalAudioProfile(res.files, folderName);
        state.hasScannedAudio = true;
        state.discogsProbeStats = null;
        state.localCovers = res.local_covers;

        // Auto-fill album & artist search boxes from audio tags / folder / filenames when empty or previously auto-filled
        if (state.localProfile) {
          const curAlb = $("searchAlbum").value.trim();
          const curArt = $("searchArtist").value.trim();
          const prevAuto = state.lastAutoFilledSearch || { album: "", artist: "" };
          if (state.localProfile.album && (!curAlb || curAlb === prevAuto.album)) {
            $("searchAlbum").value = state.localProfile.album;
            prevAuto.album = state.localProfile.album;
          }
          if (state.localProfile.artist && (!curArt || curArt === prevAuto.artist)) {
            $("searchArtist").value = state.localProfile.artist;
            prevAuto.artist = state.localProfile.artist;
          }
          state.lastAutoFilledSearch = prevAuto;
        }

        if (origin === "step1" && state.candidates.length) {
          // Existing candidates already fetched: annotate all candidates without overwriting user's form!
          const bestRes = refreshLocalCandidateMatching(false);
          if (bestRes && bestRes.bestCandidate && bestRes.bestEval) {
            $("searchStatus").textContent = bestRes.bestEval.isLowConfidence
              ? `已导入本地参考「${folderName}」，但各候选版本匹配度均过低（最高仅 ${bestRes.bestEval.contentMatchRate}%），请谨慎核对。`
              : `已导入本地参考「${folderName}」，已在列表中标注最佳匹配：${bestRes.bestCandidate.platform}（曲目内容匹配 ${bestRes.bestEval.contentMatchRate}%），可按需点选。`;
          }
          if (state.hasReferenceTracklist && state.tracks.length) {
            const rm = rematchLocalFilesToTracks(state.tracks, state.localFiles);
            state.tracks = rm.matchedTracks;
          } else {
            state.tracks = renumberTracks(
              res.matched_tracks.map((t) => ({
                ...t,
                inherit_album_artists: $("fIsVA").checked ? false : t.inherit_album_artists !== false,
                artists: dedupeArtistBindings((t.artists || []).map((a) => (a.ncm_id ? a : bindArtistFromCache(a.name)))),
              })),
              state.settings.track_number_mode
            );
          }
          state.appliedSwapRecords = [];
          renderTracks();
        } else {
          let nextTracks = res.matched_tracks.map((t) => ({
            ...t,
            inherit_album_artists: $("fIsVA").checked ? false : t.inherit_album_artists !== false,
            artists: (t.artists || []).map((a) => (a.ncm_id ? a : bindArtistFromCache(a.name))),
          }));
          if (!state.hasReferenceTracklist) {
            nextTracks = renumberTracks(nextTracks, state.settings.track_number_mode);
          }
          state.tracks = nextTracks;
          state.appliedSwapRecords = [];
          renderTracks();
          if (state.candidates.length) {
            refreshLocalCandidateMatching(false);
          }
        }

        renderPreImportBar();
        renderCoverPool();
      } catch (err) {
        alert("扫描本地文件夹失败：" + err.message);
        renderPreImportBar();
      } finally {
        $("btnPrePickFolder").disabled = false;
      }
    }

    $("audioFolderInput").addEventListener("change", async (e) => {
      const files = e.target.files;
      if (!files || !files.length) return;
      const origin = state.pendingFolderPickOrigin || "step1";
      try {
        await importLocalAudioFiles(files, origin);
      } finally {
        e.target.value = "";
      }
    });

    // Single-album folder drag-and-drop import on the workbench window
    (() => {
      const wbWin = $("wbWindow");
      const dropOverlay = $("wbDropOverlay");
      const preBar = $("preImportBar");
      if (!wbWin) return;
      let dragDepth = 0;
      const setDragging = (active) => {
        if (dropOverlay) dropOverlay.classList.toggle("hidden", !active);
        if (preBar) preBar.classList.toggle("drag-over", !!active);
      };
      wbWin.addEventListener("dragenter", (e) => {
        if (!hasDraggedFiles(e.dataTransfer)) return;
        e.preventDefault();
        dragDepth += 1;
        setDragging(true);
      });
      wbWin.addEventListener("dragover", (e) => {
        if (!hasDraggedFiles(e.dataTransfer)) return;
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
        setDragging(true);
      });
      wbWin.addEventListener("dragleave", (e) => {
        if (!hasDraggedFiles(e.dataTransfer)) return;
        dragDepth = Math.max(0, dragDepth - 1);
        if (dragDepth === 0) setDragging(false);
      });
      wbWin.addEventListener("drop", async (e) => {
        if (!hasDraggedFiles(e.dataTransfer)) return;
        e.preventDefault();
        e.stopPropagation();
        dragDepth = 0;
        setDragging(false);
        try {
          const droppedFiles = await collectDroppedFolderFiles(e.dataTransfer);
          if (droppedFiles.length) {
            await importLocalAudioFiles(droppedFiles, "step1");
          }
        } catch (err) {
          alert("读取拖入的文件夹失败：" + (err && err.message ? err.message : String(err)));
        }
      });
    })();

    $("btnApplyTitleFormat").addEventListener("click", () => {
      const mode = $("trackTitleFormatSelect").value || "title_all";
      if (!formatTracksNow(mode)) { alert("当前曲目列表为空"); return; }
      markBestMatchModified();
      renderTracks();
    });
    $("btnRestoreOrigTitles").addEventListener("click", () => {
      state.tracks.forEach((t) => {
        if (typeof t._orig_title === "string") t.title = t._orig_title;
        delete t._format_source_title;
      });
      resetFmtDone("tracks");
      $("btnRestoreOrigTitles").classList.add("hidden");
      renderTracks();
    });

    $("btnAddTrack").addEventListener("click", () => {
      const last = state.tracks.length ? state.tracks[state.tracks.length - 1] : null;
      const nextDisc = last ? parseInt(last.disc || 1, 10) || 1 : 1;
      const nextTrackNum =
        state.settings.track_number_mode === "continuous"
          ? state.tracks.length + 1
          : state.tracks.filter((x) => (parseInt(x.disc || 1, 10) || 1) === nextDisc).length + 1;
      state.tracks.push({
        disc: nextDisc,
        track_number: nextTrackNum,
        title: "",
        _orig_title: "",
        artists: [],
        inherit_album_artists: !$("fIsVA").checked,
        language: null,
        genres: null,
      });
      state.tracks = normalizeContiguousDiscs(state.tracks, state.settings.track_number_mode);
      markBestMatchModified();
      renderTracks();
    });

    // Zero-height hover-line disc split / unsplit interaction inside #tracksTableWrap
    const tracksTableWrapEl = $("tracksTableWrap");
    const trackSplitOverlayEl = $("trackSplitOverlay");
    const btnTrackSplitToggleEl = $("btnTrackSplitToggle");
    if (tracksTableWrapEl && trackSplitOverlayEl && btnTrackSplitToggleEl) {
      tracksTableWrapEl.addEventListener("mousemove", (e) => {
        if (state.draggingTrackIdx >= 0 || !state.tracks || state.tracks.length < 2) {
          hideTrackSplitOverlay();
          return;
        }
        // Keep overlay stable while pointer is directly over the pill or split line
        if (trackSplitOverlayEl.contains(e.target) && !trackSplitOverlayEl.classList.contains("hidden")) {
          return;
        }
        const rows = Array.from($("tracksBody").querySelectorAll("tr[data-track-idx]"));
        if (rows.length < 2) {
          hideTrackSplitOverlay();
          return;
        }
        let bestIdx = -1;
        let bestDist = Infinity;
        let bestY = 0;
        for (let i = 1; i < rows.length; i++) {
          const topY = rows[i].getBoundingClientRect().top;
          const dist = Math.abs(e.clientY - topY);
          if (dist < bestDist) {
            bestDist = dist;
            bestIdx = i;
            bestY = topY;
          }
        }
        if (bestIdx >= 1 && bestDist <= 8) {
          const wrapRect = tracksTableWrapEl.getBoundingClientRect();
          const tblEl = tracksTableWrapEl.querySelector("table");
          const relTop = Math.round(bestY - wrapRect.top);
          const isAlreadySplit = (state.tracks[bestIdx].disc || 1) > (state.tracks[bestIdx - 1].disc || 1);
          const prevDisc = state.tracks[bestIdx - 1].disc || 1;
          trackSplitOverlayEl.style.top = `${relTop}px`;
          if (tblEl) trackSplitOverlayEl.style.width = `${tblEl.scrollWidth}px`;
          trackSplitOverlayEl.dataset.splitIdx = String(bestIdx);
          trackSplitOverlayEl.classList.toggle("is-unsplit", isAlreadySplit);
          btnTrackSplitToggleEl.textContent = isAlreadySplit
            ? `✕ 取消分碟（合并回 Disc ${prevDisc}）`
            : `✂ 在此分碟（下方设为 Disc ${prevDisc + 1}）`;
          btnTrackSplitToggleEl.title = isAlreadySplit
            ? `点击取消此处分碟，将下方曲目合并至 Disc ${prevDisc}`
            : `点击此处将下方曲目拆分为 Disc ${prevDisc + 1}`;
          trackSplitOverlayEl.classList.remove("hidden");
        } else {
          hideTrackSplitOverlay();
        }
      });
      tracksTableWrapEl.addEventListener("mouseleave", hideTrackSplitOverlay);
      trackSplitOverlayEl.addEventListener("click", (e) => {
        e.stopPropagation();
        const splitIdx = parseInt(trackSplitOverlayEl.dataset.splitIdx || "", 10);
        if (!Number.isInteger(splitIdx) || splitIdx < 1 || splitIdx >= state.tracks.length) return;
        state.tracks = toggleDiscSplitAt(state.tracks, splitIdx, state.settings.track_number_mode);
        rescoreBoundTracks(state.tracks);
        state.appliedSwapRecords = [];
        if (state.discSmartInfo) state.discSmartInfo.manualAdjusted = true;
        markBestMatchModified();
        hideTrackSplitOverlay();
        renderTracks();
      });
    }

    $("coverGrid").addEventListener("mouseleave", () => {
      if (coverFloatSource === "pool") hideCoverFloatPreview();
    });

    $("coverModeBtns").addEventListener("click", (e) => {
      const btn = e.target.closest("button[data-mode]");
      if (btn && !btn.disabled && state.selectedCover) selectCover(state.selectedCover, btn.dataset.mode);
    });

    $("btnClearFinalMeta").addEventListener("click", () => {
      if (!confirm("确定要一键清空「最终定稿信息」中的所有已填内容吗？")) {
        return;
      }
      $("fTitle").value = "";
      state.origAlbumTitle = null;
      state.formatSourceAlbumTitle = null;
      resetFmtDone("all");
      $("btnRestoreOrigAlbumTitle").classList.add("hidden");
      $("btnRestoreOrigUnlinkedArtists").classList.add("hidden");
      autoResize($("fTitle"));
      $("fType").value = "专辑";
      $("fCompany").value = "";
      updateCompanyResolutionInfo(null);
      $("fDate").value = "";
      $("fDate").classList.remove("input-invalid");
      $("fDateErr").classList.add("hidden");
      $("fDateErr").textContent = "";
      updateDateResolutionInfo(null);
      state.albumLanguages = [];
      $("fLanguage").value = "";
      state.albumLangChineseOpen = false;
      state.albumLangWarnMsg = "";
      renderAlbumLangPicker();
      state.albumGenres = [];
      renderAlbumGenrePicker();
      state.albumArtists = [];
      $("newArtistInput").value = "";
      applyVariousArtistsState(false);
      $("fSources").value = "";
      $("fSubtitle").value = "";
      $("fTransTitle").value = "";
      $("fDesc").value = "";
      $("fRemark").value = "";
      state.selectedCandidateIdx = -1;
      state.bestMatchModified = true;
      if (state.candidates.length) renderCandidates();
      syncBestMatchBannerFromState();
      renderTracks();
      $("searchStatus").textContent = "已一键清空最终定稿信息。";
    });

    $("tracklistModeSwitch").querySelectorAll("button[data-tl-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const mode = btn.dataset.tlMode;
        if (mode === "local") {
          if (!state.localFiles.length || !state.hasReferenceTracklist) return;
          state.hasReferenceTracklist = false;
          state.discSmartInfo = null;
          state.appliedSwapRecords = [];
          state.tracks = normalizeContiguousDiscs(buildLocalSynthesizedTracks(state.localFiles), state.settings.track_number_mode);
          $("btnRestoreOrigTitles").classList.add("hidden");
          markBestMatchModified();
          renderPreImportBar();
          renderTracks();
        } else if (mode === "reference") {
          if (!state.referenceTracklistInfo || !state.referenceTracklistInfo.candidate || state.hasReferenceTracklist) return;
          applyTracksFromCandidate(state.referenceTracklistInfo.candidate);
        }
      });
    });

    const wbBodyEl = shadow.querySelector(".wb-body");
    if (wbBodyEl) wbBodyEl.addEventListener("scroll", () => { hideFloatingTip(); hideTrackTitleMenu(); hideTrackSplitOverlay(); }, { passive: true });

    $("btnToggleDiscogsToken").addEventListener("click", () => {
      const inp = $("sDiscogsToken");
      inp.type = inp.type === "password" ? "text" : "password";
    });
    $("btnToggleSpotifySecret").addEventListener("click", () => {
      const inp = $("sSpotifySecret");
      inp.type = inp.type === "password" ? "text" : "password";
    });

    $("btnStartAutofill").addEventListener("click", () => startAutofill({ freshRestart: false }));
    $("btnRetryStuckAudio").addEventListener("click", () => executeRetryStuckAudio());
    $("btnRefillFresh").addEventListener("click", () => {
      if (state.autofillRunning) return;
      if (
        !confirm(
          "确定先清空当前页面已上传的曲目，再从头重新填表并重新上传全部音频吗？\n\n提示：如果只是个别歌曲上传卡住或失败，建议直接点「🩹 重传卡住/失败音频」，无需重传全部曲目。"
        )
      ) {
        return;
      }
      startAutofill({ freshRestart: true });
    });
    $("btnOpenSettings").addEventListener("click", openSettingsModal);
    $("btnResetPriority").addEventListener("click", () => {
      state.settingsPriorityDraft = [...DEFAULT_SOURCE_PRIORITY];
      renderSourcePriorityList();
    });
    let saveSettingsFlashTimer = null;
    $("btnSaveSettings").addEventListener("click", () => {
      const prevTrackNumberMode = state.settings.track_number_mode || "per_disc";
      state.settings = saveSettingsStore(collectSettingsFromModal());
      applySettingsToWorkbench(prevTrackNumberMode);
      const saveBtn = $("btnSaveSettings");
      if (saveBtn) {
        if (saveSettingsFlashTimer) clearTimeout(saveSettingsFlashTimer);
        saveBtn.textContent = "✅ 已保存";
        saveSettingsFlashTimer = setTimeout(() => {
          saveBtn.textContent = "💾 保存设置";
          saveSettingsFlashTimer = null;
        }, 1600);
      }
    });

    if ($("sDefaultAudioStartIn")) {
      $("sDefaultAudioStartIn").addEventListener("change", () => {
        renderDefaultAudioDirStatus();
      });
    }
    if ($("btnPickDefaultAudioDir")) {
      $("btnPickDefaultAudioDir").addEventListener("click", async () => {
        const pickerWin = getDirectoryPickerWindow(uiWin);
        if (!pickerWin) {
          showSettingsFeedback("当前浏览器不支持绑定默认目录，请使用桌面版 Edge 或 Chrome。", true);
          return;
        }
        const curStartIn =
          state.defaultAudioDirHandle ||
          ($("sDefaultAudioStartIn") && $("sDefaultAudioStartIn").value) ||
          state.settings.default_audio_start_in ||
          undefined;
        try {
          const opts = curStartIn ? { mode: "read", startIn: curStartIn } : { mode: "read" };
          const handle = await pickerWin.showDirectoryPicker(opts);
          if (!handle) return;
          const ok = await saveAudioDirHandle(handle, pickerWin);
          state.defaultAudioDirHandle = handle;
          state.settings = saveSettingsStore({
            ...state.settings,
            default_audio_dir_name: handle.name || "",
          });
          renderDefaultAudioDirStatus();
          renderPreImportBar();
          showSettingsFeedback(
            ok
              ? `已绑定默认音频导入文件夹：「${handle.name}」，之后每次导入本地音频都将默认定位到该目录。`
              : `已临时记住默认目录「${handle.name}」（浏览器未能持久保存，请检查站点存储权限）。`,
            !ok
          );
        } catch (err) {
          if (err && err.name === "AbortError") return;
          showSettingsFeedback(`绑定默认文件夹失败：${(err && err.message) || String(err)}`, true);
        }
      });
    }
    if ($("btnClearDefaultAudioDir")) {
      $("btnClearDefaultAudioDir").addEventListener("click", async () => {
        await clearSavedAudioDirHandle(uiWin || window);
        state.defaultAudioDirHandle = null;
        state.settings = saveSettingsStore({
          ...state.settings,
          default_audio_dir_name: "",
        });
        renderDefaultAudioDirStatus();
        renderPreImportBar();
        showSettingsFeedback("已清除绑定的自定义默认音频目录。", false);
      });
    }

    $("sCustomUpperWords").addEventListener("input", () => {
      updateCustomUpperWordsCount();
      renderArtistCacheList();
    });
    $("btnToggleBuiltinUpper").addEventListener("click", () => {
      const box = $("builtinUpperBox");
      if (!box) return;
      box.classList.toggle("hidden");
      updateBuiltinUpperToggleText();
    });
    $("btnResetBuiltinUpper").addEventListener("click", () => {
      state.settingsDisabledBuiltinUpperDraft = [];
      renderBuiltinUpperWordsBox();
      renderArtistCacheList();
    });
    $("artistCacheSearch").addEventListener("input", renderArtistCacheList);

    $("btnExportBackup").addEventListener("click", () => {
      const currentSettings = collectSettingsFromModal();
      const sortedArtists = getSortedArtistCacheEntries(state.artistCache, "");
      const wordCount = parseCustomUppercaseSet(currentSettings.custom_uppercase_words).size;
      const jsonText = serializeFullBackup(currentSettings, state.artistCache);
      const now = new Date();
      const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}`;
      const filename = `ncm-helper-backup-${stamp}.json`;
      const blob = new Blob([jsonText], { type: "application/json;charset=utf-8" });
      const urlApi = (uiWin && uiWin.URL) || URL;
      const blobUrl = urlApi.createObjectURL(blob);
      const a = uiDoc.createElement("a");
      a.href = blobUrl;
      a.download = filename;
      a.rel = "noopener";
      a.addEventListener("click", (ev) => ev.stopPropagation());
      // Keep <a> detached from document.body so NetEase's top-level SPA click router
      // never intercepts it into /#blob:... (404).
      a.click();
      setTimeout(() => urlApi.revokeObjectURL(blobUrl), 10000);
      showSettingsFeedback(
        `已导出全量配置与记忆库备份：${filename}（含全部设置、${wordCount} 个自定义全大写词、${sortedArtists.length} 条艺人映射）`,
        false
      );
    });

    $("btnImportBackup").addEventListener("click", () => {
      $("backupImportInput").value = "";
      $("backupImportInput").click();
    });

    $("backupImportInput").addEventListener("change", async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      try {
        const text = await file.text();
        const parsed = parseFullBackup(text);
        if (!parsed.ok) {
          showSettingsFeedback(`导入失败：${parsed.error}`, true);
          return;
        }
        const prevTrackNumberMode = state.settings.track_number_mode || "per_disc";
        if (parsed.hasSettings && parsed.settings) {
          state.settings = saveSettingsStore(parsed.settings);
          populateSettingsForm(state.settings);
          applySettingsToWorkbench(prevTrackNumberMode);
        }
        const res = importArtistCacheStore(parsed.entries || {});
        state.artistCache = res.merged;
        renderArtistCacheList();
        const skipNote = parsed.skipped ? `，忽略无效 ${parsed.skipped} 条` : "";
        if (parsed.hasSettings) {
          const wordCount = parseCustomUppercaseSet(state.settings.custom_uppercase_words).size;
          showSettingsFeedback(
            `全量导入成功：已恢复全部设置（含 ${wordCount} 个自定义全大写词与资料源优先级），艺人映射新增 ${res.added} 条、更新 ${res.updated} 条、未变化 ${res.unchanged} 条${skipNote}（当前共 ${res.total} 条）。`,
            false
          );
        } else {
          showSettingsFeedback(
            `导入成功（兼容旧版艺人映射备份，未修改其他设置）：新增 ${res.added} 条，更新 ${res.updated} 条，未变化 ${res.unchanged} 条${skipNote}（当前共 ${res.total} 条）。`,
            false
          );
        }
      } catch (err) {
        showSettingsFeedback(`读取备份文件失败：${err.message}`, true);
      } finally {
        e.target.value = "";
      }
    });

    $("btnSearchNcmArtist").addEventListener("click", () => runArtistSearch(1));
    $("ncmArtistQuery").addEventListener("keydown", (e) => { if (e.key === "Enter") runArtistSearch(1); });

    $("btnTrackGenreInherit").addEventListener("click", () => {
      const t = state.tracks[state.trackGenreTargetIdx];
      if (t) t.genres = null;
      $("trackGenreModal").classList.add("hidden");
      renderTracks();
    });
    $("btnTrackGenreConfirm").addEventListener("click", () => {
      const t = state.tracks[state.trackGenreTargetIdx];
      if (t) {
        const picked = state.trackGenreTemp.slice(0, MAX_NCM_GENRES);
        t.genres = !picked.length || stringListsEqual(picked, state.albumGenres) ? null : picked;
      }
      $("trackGenreModal").classList.add("hidden");
      renderTracks();
    });

    $("btnCancelAutofillUnlinked").addEventListener("click", () => {
      $("unlinkedWarnModal").classList.add("hidden");
      const target = state.warnScrollTarget === "audio" ? $("tracksBody") : $("albumArtistsList");
      if (target) target.scrollIntoView({ behavior: "smooth", block: "center" });
    });
    $("btnConfirmAutofillUnlinked").addEventListener("click", () => {
      $("unlinkedWarnModal").classList.add("hidden");
      if (state.pendingAutofillPayload) {
        const p = state.pendingAutofillPayload;
        const o = state.pendingAutofillOpts || {};
        state.pendingAutofillPayload = null;
        state.pendingAutofillOpts = null;
        executeAutofill(p, o);
      }
    });

    $("btnCloseOversizedBlock").addEventListener("click", () => {
      $("oversizedBlockModal").classList.add("hidden");
      const scrollMap = {
        title: { el: $("fTitle"), focus: true },
        type: { el: $("fType"), focus: true },
        company: { el: $("fCompany"), focus: true },
        date: { el: $("fDate"), focus: true },
        language: { el: $("albumLangDisplay"), focus: true },
        artists: { el: $("newArtistInput"), focus: true },
        sources: { el: $("fSources"), focus: true },
        cover: { el: $("coverGrid"), focus: false },
      };
      const mapped = scrollMap[state.hardBlockScrollTarget];
      if (mapped && mapped.el) {
        mapped.el.scrollIntoView({ behavior: "smooth", block: "center" });
        if (mapped.focus && typeof mapped.el.focus === "function") {
          setTimeout(() => mapped.el.focus(), 200);
        }
        return;
      }
      const target = $("oversizedAudioBanner") && !$("oversizedAudioBanner").classList.contains("hidden")
        ? $("oversizedAudioBanner")
        : $("tracksBody");
      if (target) target.scrollIntoView({ behavior: "smooth", block: "center" });
    });

    const modalIds = ["artistModal", "settingsModal", "trackGenreModal", "langPickerModal", "subtitlePresetModal", "unlinkedWarnModal", "oversizedBlockModal", "updateNoticeModal"];
    $("closeArtistModal").addEventListener("click", closeArtistModal);
    $("closeSettingsModal").addEventListener("click", () => $("settingsModal").classList.add("hidden"));
    $("closeTrackGenreModal").addEventListener("click", () => $("trackGenreModal").classList.add("hidden"));
    $("closeLangPickerModal").addEventListener("click", () => $("langPickerModal").classList.add("hidden"));
    $("closeSubtitlePresetModal").addEventListener("click", () => $("subtitlePresetModal").classList.add("hidden"));
    $("closeUnlinkedWarnModal").addEventListener("click", () => $("unlinkedWarnModal").classList.add("hidden"));
    $("closeOversizedBlockModal").addEventListener("click", () => $("oversizedBlockModal").classList.add("hidden"));
    $("closeUpdateNoticeModal").addEventListener("click", () => $("updateNoticeModal").classList.add("hidden"));

    modalIds.forEach((id) => {
      const el = $(id);
      let downOnBackdrop = false;
      el.addEventListener("mousedown", (e) => {
        downOnBackdrop = e.target === el;
      });
      el.addEventListener("click", (e) => {
        if (downOnBackdrop && e.target === el) {
          if (id === "artistModal") closeArtistModal();
          else el.classList.add("hidden");
        }
        downOnBackdrop = false;
      });
    });
    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        let closedModal = false;
        modalIds.forEach((id) => {
          if (!$(id).classList.contains("hidden")) {
            if (id === "artistModal") closeArtistModal();
            else $(id).classList.add("hidden");
            closedModal = true;
          }
        });
        if (!closedModal && !$("wbOverlay").classList.contains("hidden")) {
          hideCoverFloatPreview();
          $("wbOverlay").classList.add("hidden");
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    if (uiWin !== window) {
      uiWin.addEventListener("keydown", onKeyDown);
      window.addEventListener("pagehide", () => {
        try { setAutofillShieldActive(false); } catch (_) {}
        try { uiWin.removeEventListener("keydown", onKeyDown); } catch (_) {}
      });
    } else {
      window.addEventListener("pagehide", () => {
        try { setAutofillShieldActive(false); } catch (_) {}
      });
    }
    // Auto-handoff from NCM Resource Checker (?ncmAutoUrl=... or ?ncmAutoAlbum=...&ncmAutoArtist=...)
    try {
      const readHandoffParams = () => {
        const sources = [];
        try { sources.push(new URLSearchParams(location.search || "")); } catch (_) {}
        try {
          const topHash = String((window.top && window.top.location && window.top.location.hash) || "");
          const qIdx = topHash.indexOf("?");
          if (qIdx >= 0) sources.push(new URLSearchParams(topHash.slice(qIdx + 1)));
        } catch (_) {}
        const getParam = (k) => {
          for (const sp of sources) {
            const v = sp.get(k);
            if (v && v.trim()) return v.trim();
          }
          return "";
        };
        return {
          autoUrl: getParam("ncmAutoUrl"),
          autoAlbum: getParam("ncmAutoAlbum"),
          autoArtist: getParam("ncmAutoArtist"),
        };
      };
      const handoff = readHandoffParams();
      if (handoff.autoUrl || handoff.autoAlbum) {
        $("wbOverlay").classList.remove("hidden");
        setTimeout(() => {
          if (handoff.autoUrl) {
            $("directReleaseUrl").value = handoff.autoUrl;
            $("btnParseDirectUrl").click();
          } else if (handoff.autoAlbum) {
            $("searchAlbum").value = handoff.autoAlbum;
            if (handoff.autoArtist) $("searchArtist").value = handoff.autoArtist;
            $("btnSearch").click();
          }
        }, 250);
      }
    } catch (_) {}
  }

  mountWorkbench();
})();
