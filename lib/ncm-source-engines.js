// Shared metadata search, local audio parser, track alignment, disc/order & duplicate detector
// for NCM Source Switcher & Batch Wiki Editor.
// Version: 1.3.1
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

  const ENGINE_VERSION = "1.3.1";
  const MAX_NCM_AUDIO_BYTES = 524288000; // 500 MiB (verified from NetEase p__song.js)
  const ALLOWED_AUDIO_EXT_RE = /\.(flac|wav|ape|mp3|m4a)$/i;
  const ALL_AUDIO_EXT_RE = /\.(flac|wav|ape|mp3|m4a|ogg|opus|wma|aiff|aif|wv|aac)$/i;
  const LOSSLESS_AUDIO_EXTS = new Set(["flac", "wav", "ape", "aiff", "aif", "wv"]);
  const ALLOWED_IMAGE_EXT_RE = /\.(jpe?g|png|webp)$/i;

  const DEFAULT_REVISION_TEMPLATES = {
    target: "notes", // "notes" (补充备注) | "source_after_link" (资料来源链接后面)
    joiner: "，",
    itemJoiner: "、",
    replaceAudio: "更换为无损音质",
    replaceCover: "更换为高清封面",
    fixTrackOrder: "更正为正确曲序",
    linkArtist: "正确关联艺人",
    correctInfo: "更正为正确{items}",
  };

  const TRACK_CORRECTION_ITEMS = [
    "曲目名称",
    "艺人名称",
    "语种",
    "副标题",
    "翻译名",
    "发行时间",
    "原/翻唱",
    "作词",
    "作曲",
    "编曲",
  ];

  const ALBUM_CORRECTION_ITEMS = [
    "专辑名称",
    "艺人名称",
    "发行时间",
    "发行公司",
    "专辑类型",
    "曲风",
    "副标题",
    "翻译名",
    "专辑介绍",
  ];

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

  // Exact NetEase official language catalog (222 items: 15 common + 23 Chinese sub-dialects + 184 other languages)
  // Aligned 1:1 with ncm-album-upload-helper.user.js and NetEase /wiki/album & /wiki/song bundles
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

  const NCM_CHINESE_SUB_LANGUAGES = [
    "国语", "粤语", "闽南语", "客家话", "重庆话", "四川话", "天津话", "东北话",
    "西安话", "河南话", "山东话", "山西话", "云南话", "长沙话", "上海话", "杭州话",
    "苏州话", "温州话", "南昌话", "海南话", "陕西话", "维吾尔语", "藏语",
  ];
  const NCM_CHINESE_SUB_SET = new Set(NCM_CHINESE_SUB_LANGUAGES);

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
  const NCM_EXCLUSIVE_LANGUAGES = new Set(["纯音乐", "未知", "其他"]);
  const MAX_NCM_GENRES = 3;

  // Exact NetEase official wiki genre tags (26 items, aligned 1:1 with ncm-album-upload-helper.user.js)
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

  function isValidNcmLanguage(lang) {
    return NCM_ALL_LANGUAGES_SET.has(String(lang || "").trim());
  }

  function normalizeLanguageList(raw, fallback = []) {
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

  function validateReleaseDateStrict(rawDate) {
    const s = String(rawDate || "").trim();
    if (!s) return { valid: true, normalized: "" };
    const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) {
      return {
        valid: false,
        error: `发行时间 “${s}” 格式不合法，必须为 YYYY-MM-DD（如 1992-11-09）。`,
      };
    }
    const year = parseInt(m[1], 10);
    const month = parseInt(m[2], 10);
    const day = parseInt(m[3], 10);
    if (year < 1850 || year > 2100) {
      return { valid: false, error: `发行年份 ${year} 超出合理范围（1850-2100）。` };
    }
    if (month < 1 || month > 12) {
      return { valid: false, error: `发行时间 “${s}” 的月份 ${m[2]} 不合法（01-12）。` };
    }
    const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    const daysInMonth = [31, isLeap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    const maxDay = daysInMonth[month - 1];
    if (day < 1 || day > maxDay) {
      return { valid: false, error: `发行时间 “${s}” 的日期 ${m[3]} 不合法（${year} 年 ${month} 月最多 ${maxDay} 天）。` };
    }
    return { valid: true, year, month, day, normalized: s };
  }

  const DEFAULT_PLATFORM_PRIORITY = [
    "Discogs",
    "Bandcamp",
    "Spotify",
    "Apple Music",
    "YouTube Music",
    "Deezer",
    "MusicBrainz",
  ];

  // Built-in uppercase acronyms aligned 1:1 with ncm-album-upload-helper.user.js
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
      custom: String(s.customUpperWords || s.custom_uppercase_words || ""),
      disabledBuiltin: normalizeDisabledBuiltinUpperWords(
        s.disabledBuiltinUpperWords || s.disabled_builtin_uppercase_words || []
      ),
    };
  }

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

    if (customSet && customSet.has(upper)) return true;
    if (DOTTED_ACRONYM_RE.test(core)) return true;
    if (ROMAN_NUMERAL_RE.test(core)) return true;
    if (/^[a-z]&[a-z]$/i.test(core)) return true;
    if (isBuiltinAllowed(upper)) return true;
    if (/^[bcdfghjklmnpqrstvwxz]{2,5}$/i.test(core) && !CONSONANT_NON_ACRONYMS.has(lower)) return true;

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

    const extM = core.match(FILE_EXT_RE);
    if (extM) {
      const stem = !isRym || forceCap ? capFirstLetter(extM[1]) : extM[1].toLowerCase();
      return lead + stem + "." + extM[2].toLowerCase() + trail;
    }
    if (ORDINAL_RE.test(core) || UNIT_MEASURE_RE.test(core)) return lead + lower + trail;
    if (isRym && RYM_ALWAYS_LOWER_EVEN_AT_END.has(lower)) return lead + lower + trail;
    if (isRym && !forceCap && RYM_MINOR_WORDS.has(lower) && !(customSet && customSet.has(upper))) {
      return lead + lower + trail;
    }
    if (!sourceIsUniformCase && /[a-z][A-Z]/.test(core) && !(customSet && customSet.has(upper))) {
      return lead + core + trail;
    }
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
          return formatSingleTitlePart(p, { ...opts, forceCap: forcePartCap });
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

    if (mode === "title_all" || mode === "discogs") {
      return text
        .split(/(\s+|[:?!()[\]"—–/])/)
        .map((p) =>
          /[a-zA-Z0-9\u00C0-\u024F]/.test(p)
            ? formatWordToken(p, {
                isRym: false,
                isFirst: true,
                isLast: true,
                sourceIsUniformCase: uniform,
                customSet,
                disabledBuiltinSet,
              })
            : p
        )
        .join("");
    }
    if (mode === "title_rym" || mode === "rym") {
      return text
        .split(/([:?!()[\]"—–/]|\s+-\s+)/)
        .map((p, i) => (i % 2 === 1 ? p : formatRymSegment(p, uniform, customSet, disabledBuiltinSet)))
        .join("");
    }
    return text;
  }

  // Context-Aware Fullwidth / Halfwidth Punctuation Detection & Conversion (aligned 1:1 with Upload Helper)
  const CJK_PUNCT_CHAR_RE = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\u3040-\u309F\u30A0-\u30FF\u31F0-\u31FF]/;
  const WESTERN_WORD_CHAR_RE = /[A-Za-z0-9\u00C0-\u024F\u0400-\u04FF\u0370-\u03FF\uAC00-\uD7AF]/;
  const FULLWIDTH_TO_HALFWIDTH_MAP = {
    "\uFF01": "!", "\uFF02": '"', "\uFF03": "#", "\uFF04": "$", "\uFF05": "%", "\uFF06": "&",
    "\uFF07": "'", "\uFF08": "(", "\uFF09": ")", "\uFF0A": "*", "\uFF0B": "+", "\uFF0C": ",",
    "\uFF0D": "-", "\uFF0E": ".", "\uFF0F": "/", "\uFF1A": ":", "\uFF1B": ";", "\uFF1C": "<",
    "\uFF1D": "=", "\uFF1E": ">", "\uFF1F": "?", "\uFF20": "@", "\uFF3B": "[", "\uFF3D": "]",
    "\uFF5B": "{", "\uFF5D": "}", "\uFF5E": "~", "\u3000": " ", "\u3001": ",", "\u3002": ".",
    "\u3010": "[", "\u3011": "]", "\u2018": "'", "\u2019": "'", "\u00B4": "'", "\u0060": "'",
    "\uFF40": "'", "\u201A": "'", "\u201B": "'", "\u02BC": "'", "\u02B9": "'",
    "\u201C": '"', "\u201D": '"', "\u201E": '"', "\u201F": '"',
  };
  const CJK_HALFWIDTH_TO_FULLWIDTH_MAP = {
    ",": "\uFF0C", "!": "\uFF01", "?": "\uFF1F", ";": "\uFF1B", ":": "\uFF1A",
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

    const bracketChars = "\uFF08\uFF09\uFF3B\uFF3D\uFF5B\uFF5D\u3010\u3011";
    let res = "";
    for (let i = 0; i < out.length; i++) {
      const ch = out[i];
      let mapped = FULLWIDTH_TO_HALFWIDTH_MAP[ch];
      if (!mapped && ch === "\u2032") {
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

    let out = src.replace(/([ ]?)\(([^()]+)\)/g, (match, leadSpace, inner, offset, fullStr) => {
      if (!CJK_PUNCT_CHAR_RE.test(inner)) return match;
      const beforeLead = offset > 0 ? fullStr[offset - 1] : "";
      const keepSpace = !CJK_PUNCT_CHAR_RE.test(beforeLead) && leadSpace && !beforeLead ? leadSpace : "";
      return `${keepSpace}\uFF08${inner.trim()}\uFF09`;
    });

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
      const shouldConvert = ch === ":" ? leftIsCjk : leftIsCjk || (rightIsCjk && !WESTERN_WORD_CHAR_RE.test(leftWord || ""));
      if (!shouldConvert) {
        res += ch;
        continue;
      }
      res += mapped;
      if (i + 1 < out.length && out[i + 1] === " ") {
        const afterSpace = out[i + 2] || "";
        if (CJK_PUNCT_CHAR_RE.test(afterSpace)) i += 1;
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
      checkText(typeof t === "string" ? t : t && (t.title || t.name), "track");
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

  function fixWesternPunctuation(str) {
    return convertWesternFullwidthPunctuation(str).trim();
  }

  function formatTitleStandard(rawTitle, mode = "title_all", customUpperWords = "", disabledBuiltinRaw = null) {
    const clean = String(rawTitle || "").trim();
    if (!clean) return "";
    if (mode === "punct") return convertWesternFullwidthPunctuation(clean).trim();
    const mappedMode = mode === "discogs" ? "title_all" : mode === "rym" ? "title_rym" : mode;
    return formatTrackTitle(clean, mappedMode, customUpperWords, disabledBuiltinRaw);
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
    // Only strip non-essential edition/feat parentheticals; NEVER strip distinct remix/VIP/version tags
    // when both titles have different parenthetical suffixes (e.g. "(Laxcity Remix)" vs "(Aweminus Remix)")!
    const NOISE_PAREN_RE = /\s*[\(\[（【]\s*(?:(?:\d{4}\s+)?remaster(?:ed)?(?:\s+\d{4})?|album\s+version|single\s+version|original\s+version|radio\s+edit|explicit|clean|bonus\s+track|digital|mono|stereo|feat\.?\s+[^)\]）】]*|ft\.?\s+[^)\]）】]*)\s*[\)\]）】]\s*/gi;
    const sA = String(a || "").replace(NOISE_PAREN_RE, " ").replace(/\s+/g, " ").trim();
    const sB = String(b || "").replace(NOISE_PAREN_RE, " ").replace(/\s+/g, " ").trim();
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
            sourceLabel: isOfficialCopyright ? "版权库" : "用户上传",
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
      sourceLabel: isOfficialCopyright ? "版权库" : "用户上传",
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
        if (fid === "TIT2" || fid === "TPE1" || fid === "TPE2" || fid === "TALB" || fid === "TRCK" || fid === "TPOS") {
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
            if (fid === "TPE2") out.tags.ALBUMARTIST = val;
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
    const out = { format: "M4A", durationSec: 0, sampleRate: 0, bitsPerSample: 0, channels: 0, isAlac: false, tags: {} };
    if (!u8 || u8.length < 32) return out;
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    // Detect ALAC codec atom ("alac") for lossless M4A
    for (let i = 0; i + 4 < u8.length; i++) {
      if (u8[i] === 0x61 && u8[i + 1] === 0x6c && u8[i + 2] === 0x61 && u8[i + 3] === 0x63) {
        out.isAlac = true;
        out.format = "ALAC";
        break;
      }
    }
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
    // Scan basic iTunes MP4 text atoms (©nam / ©ART / ©alb / aART)
    const atomDefs = [
      { bytes: [0xa9, 0x6e, 0x61, 0x6d], key: "TITLE" },
      { bytes: [0xa9, 0x41, 0x52, 0x54], key: "ARTIST" },
      { bytes: [0xa9, 0x61, 0x6c, 0x62], key: "ALBUM" },
      { bytes: [0x61, 0x41, 0x52, 0x54], key: "ALBUMARTIST" },
    ];
    for (let i = 4; i + 24 < u8.length; i++) {
      for (const ad of atomDefs) {
        if (
          !out.tags[ad.key] &&
          u8[i] === ad.bytes[0] &&
          u8[i + 1] === ad.bytes[1] &&
          u8[i + 2] === ad.bytes[2] &&
          u8[i + 3] === ad.bytes[3]
        ) {
          const atomSize = dv.getUint32(i - 4, false);
          const dataOff = i + 4;
          if (
            atomSize >= 24 &&
            dataOff + 16 <= u8.length &&
            readAscii(u8, dataOff + 4, 4) === "data"
          ) {
            const dataSize = dv.getUint32(dataOff, false);
            const textStart = dataOff + 16;
            const textEnd = Math.min(u8.length, dataOff + dataSize);
            if (textEnd > textStart && textEnd - textStart <= 512) {
              const val = decodeUtf8(u8.subarray(textStart, textEnd)).replace(/\u0000+$/g, "").trim();
              if (val) out.tags[ad.key] = val;
            }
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
    const isNcmSupported = ALLOWED_AUDIO_EXT_RE.test(name);
    const isLossless = LOSSLESS_AUDIO_EXTS.has(ext) || (ext === "m4a" && !!meta.isAlac);

    return {
      id: opts.id || `af_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      name,
      relativePath: relPath,
      ext,
      format: meta.format || ext.toUpperCase(),
      isLossless,
      isNcmSupported,
      size,
      oversized,
      durationSec: meta.durationSec || 0,
      sampleRate: meta.sampleRate || 0,
      bitsPerSample: meta.bitsPerSample || 0,
      channels: meta.channels || 0,
      disc: tagDisc || fnInfo.disc || 1,
      trackNo: tagTrack || fnInfo.trackNo || 0,
      rawTagTitle: String(meta.tags.TITLE || "").trim(),
      rawTagArtist: String(meta.tags.ARTIST || "").trim(),
      rawTagAlbum: String(meta.tags.ALBUM || "").trim(),
      rawTagAlbumArtist: String(meta.tags.ALBUMARTIST || meta.tags["ALBUM ARTIST"] || "").trim(),
      title: String(meta.tags.TITLE || fnInfo.title || name).trim(),
      artist: String(meta.tags.ARTIST || fnInfo.artistFromName || "").trim(),
      album: String(meta.tags.ALBUM || "").trim(),
      file: file || null,
      fileHandle: opts.fileHandle || null,
    };
  }

  // =========================================================================
  // 3B. Clean Local Audio Metadata Extraction (Aligned with Upload Helper)
  // =========================================================================
  function autoParenthesizeMixSuffix(title) {
    const s = String(title || "").trim();
    if (!s || /[(\[]/.test(s)) return s;
    const dashRe =
      /^(.+?)\s+[-–—]{1,2}\s+([^–—]+?\b(?:original\s+mix|original\s+version|original\s+edit|radio\s+edit|radio\s+mix|radio\s+version|single\s+edit|single\s+mix|single\s+version|album\s+version|album\s+mix|extended\s+mix|extended\s+version|extended\s+dub|club\s+mix|club\s+dub|vocal\s+mix|dub\s+mix|dub\s+version|instrumental(?:\s+mix|\s+version)?|a\s*cappella|acapella|bonus\s+track|acoustic(?:\s+version)?|live|demo|remaster(?:ed)?|mix|remix|dub|edit|rework|refix|bootleg|vip|version))$/i;
    const md = s.match(dashRe);
    if (md && md[1].trim() && md[2].trim()) return `${md[1].trim()} (${md[2].trim()})`;
    const fixedSuffixRe =
      /^(.+?)\s+((?:(?:original|radio|single|album|extended|club|vocal|deep|tech|acid|hard|dark|progressive|trance|house|ambient|acoustic|live|vip|short|long|full|main|alternate|alternative|bonus|special|classic|final|rough|clean|dirty|explicit|unedited|uncut|7"|12"|instrumental)\s+(?:(?:original|club|extended|radio|vocal)\s+)?(?:mix|remix|dub|edit|version|rework))|(?:original\s+mix|original\s+version|original\s+edit|radio\s+edit|radio\s+mix|radio\s+version|single\s+edit|single\s+mix|album\s+version|extended\s+mix|extended\s+version|club\s+mix|club\s+dub|vocal\s+mix|dub\s+mix|dub\s+version|bonus\s+track|a\s+cappella|acapella|instrumental|remastered|remaster|remix|edit|dub))$/i;
    const mf = s.match(fixedSuffixRe);
    if (mf && mf[1].trim() && mf[2].trim()) return `${mf[1].trim()} (${mf[2].trim()})`;
    return s;
  }

  function formatLocalFilenameAsTitle(af, context = {}) {
    if (!af) return "";
    const rawStem = String(af.name || "").replace(/\.[^.]+$/, "").trim();
    if (!rawStem) return String(af.rawTagTitle || af.title || "").trim();

    let s = rawStem;
    s = s.replace(/^\s*(?:(?:cd|disc|disk)\s*\d+[-_.\s]*)?\d{1,3}\s*[-._\s]+\s*/i, "");
    if (!s || /^\d+$/.test(s)) return String(af.rawTagTitle || rawStem).trim();

    if (rawStem.includes("_") && /^[a-z0-9_()\-\s.]+$/.test(rawStem) && (s.match(/-/g) || []).length >= 2) {
      s = s.replace(/-[a-z0-9]{2,6}$/, "");
    }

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
    if (af.rawTagAlbumArtist) entitiesToStrip.push(af.rawTagAlbumArtist);
    if (af.rawTagArtist) entitiesToStrip.push(af.rawTagArtist);
    if (context.albumTitle) entitiesToStrip.push(context.albumTitle);
    if (af.rawTagAlbum) entitiesToStrip.push(af.rawTagAlbum);
    const uniqueEntities = [...new Set(entitiesToStrip.map((x) => String(x || "").trim()).filter(Boolean))].sort(
      (a, b) => b.length - a.length
    );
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

    if (!/[(\[]/.test(s) && s.includes("__")) {
      const wrapped = s.match(/^(.+?)\s*_{2,}\s*([^_](?:.*?[^_])?)\s*_{2,}$/);
      if (wrapped && wrapped[1].trim() && wrapped[2].trim()) {
        s = `${wrapped[1].trim()} (${wrapped[2].trim()})`;
      } else {
        const dIdx = s.indexOf("__");
        const head = s.slice(0, dIdx).trim();
        const tail = s.slice(dIdx + 2).replace(/^_+|_+$/g, "").trim();
        if (head && tail) s = `${head} (${tail})`;
      }
    }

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

    if (!s) return String(af.rawTagTitle || rawStem).trim();
    s = autoParenthesizeMixSuffix(s);
    if (/[a-zA-Z]/.test(s)) {
      s = formatTrackTitle(s, context.formatMode || "title_all", context.customUpperWords || "");
    }
    return s;
  }

  function splitRawArtistNames(raw) {
    if (Array.isArray(raw)) {
      const out = [];
      for (const item of raw) {
        const s = typeof item === "string" ? item : item && (item.ncm_name || item.name);
        if (s) out.push(...splitRawArtistNames(s));
      }
      return [...new Set(out)];
    }
    const text = convertWesternFullwidthPunctuation(String(raw || ""))
      .replace(/\s+/g, " ")
      .trim();
    if (!text) return [];
    const parts = text
      .split(/\u0000+|\s*[;；]\s*|\s+\/\s+|\s*、\s*/)
      .map((p) => p.replace(/^[\s,]+|[\s,]+$/g, "").trim())
      .filter(Boolean);
    return [...new Set(parts)];
  }

  function cleanLocalAudioMetadata(af, context = {}) {
    if (!af) {
      return { cleanTitle: "", cleanArtists: [], titleSource: "", artistSource: "" };
    }
    const fmtMode = context.formatMode || "title_all"; // Default Discogs规范 (aligned with Upload Helper)
    const upperWords = context.customUpperWords || "";
    let cleanTitle = "";
    let titleSource = "";
    if (af.rawTagTitle && String(af.rawTagTitle).trim()) {
      let t = String(af.rawTagTitle).trim();
      // Only strip an obvious leading "01. " / "01 - " prefix inside embedded tag if it matches the track number
      if (af.trackNo > 0) {
        const re = new RegExp(`^0*${af.trackNo}\\s*[.\\-–—]+\\s+(.+)$`);
        const m = t.match(re);
        if (m && m[1].trim()) t = m[1].trim();
      }
      t = convertWesternFullwidthPunctuation(t).replace(/\s{2,}/g, " ").trim();
      t = autoParenthesizeMixSuffix(t);
      cleanTitle = /[a-zA-Z]/.test(t) ? formatTrackTitle(t, fmtMode, upperWords) : t;
      titleSource = "内嵌标签（已按规范清洗）";
    } else {
      let t = convertWesternFullwidthPunctuation(formatLocalFilenameAsTitle(af, { ...context, formatMode: fmtMode, customUpperWords: upperWords }))
        .replace(/\s{2,}/g, " ")
        .trim();
      cleanTitle = /[a-zA-Z]/.test(t) ? formatTrackTitle(t, fmtMode, upperWords) : t;
      titleSource = "文件名（已按规范清洗）";
    }

    let rawArt = "";
    let artistSource = "";
    if (af.rawTagArtist && String(af.rawTagArtist).trim()) {
      rawArt = af.rawTagArtist;
      artistSource = "内嵌标签";
    } else if (af.artist && String(af.artist).trim()) {
      rawArt = af.artist;
      artistSource = "文件名解析";
    } else if (af.rawTagAlbumArtist && String(af.rawTagAlbumArtist).trim()) {
      rawArt = af.rawTagAlbumArtist;
      artistSource = "专辑艺人标签";
    }
    const cleanArtists = splitRawArtistNames(rawArt);
    return { cleanTitle, cleanArtists, titleSource, artistSource };
  }

  // =========================================================================
  // 3C. Field Comparison & Diff Highlighting (Green = Same/Case-Format Only, Yellow = Diff)
  // =========================================================================
  function normCaseFormatKey(str) {
    return String(str || "")
      .normalize("NFKC")
      .replace(/[\u2018\u2019\u00b4\u0060\u02bc]/g, "'")
      .replace(/[\u201c\u201d]/g, '"')
      .replace(/[\u2013\u2014]/g, "-")
      .replace(/\s*([-/:()[\],&])\s*/g, "$1")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
  }

  function normalizeArtistTokenList(val) {
    const rawList = Array.isArray(val)
      ? val.map((x) => (typeof x === "string" ? x : x && (x.ncm_name || x.name || ""))).filter(Boolean)
      : [String(val || "")].filter(Boolean);
    const tokens = [];
    for (const entry of rawList) {
      const parts = String(entry)
        .split(/\s*(?:[,、;/]|&|\band\b|\bfeat\.?\b|\bft\.?\b|\bfeaturing\b|\bwith\b|\bx\b)\s*/i)
        .map((p) => normCaseFormatKey(p))
        .filter(Boolean);
      tokens.push(...parts);
    }
    return [...new Set(tokens)].sort();
  }

  function compareFieldValue(curVal, refVal, kind = "text") {
    if (kind === "duration") {
      const a = Number(curVal) || 0;
      const b = Number(refVal) || 0;
      if (!b) return "empty";
      if (!a) return "diff";
      return Math.abs(a - b) <= 3 ? "same" : "diff";
    }
    if (kind === "artists") {
      const refToks = normalizeArtistTokenList(refVal);
      if (!refToks.length) return "empty";
      const curToks = normalizeArtistTokenList(curVal);
      if (!curToks.length) return "diff";
      return curToks.length === refToks.length && curToks.every((t, i) => t === refToks[i]) ? "same" : "diff";
    }
    if (kind === "date") {
      const b = normalizeDateStr(refVal);
      if (!b) return "empty";
      const a = normalizeDateStr(curVal);
      return a && a === b ? "same" : "diff";
    }
    if (kind === "type") {
      const b = normalizeAlbumType(refVal);
      if (!b) return "empty";
      const a = normalizeAlbumType(curVal);
      return a && a === b ? "same" : "diff";
    }
    const b = String(refVal || "").trim();
    if (!b) return "empty";
    const a = String(curVal || "").trim();
    if (!a) return "diff";
    return normCaseFormatKey(a) === normCaseFormatKey(b) ? "same" : "diff";
  }

  function compareCandidateTracksWithNcm(ncmSongs, refTracks) {
    const songs = Array.isArray(ncmSongs) ? ncmSongs : [];
    const refs = Array.isArray(refTracks) ? refTracks : [];
    if (!refs.length) {
      return { status: "empty", alignedMap: new Map(), sameCount: 0, diffCount: 0, orderDiffCount: 0, countMatch: false };
    }
    const alignedMap = alignReferenceTracksToNcmSongs(songs, refs);
    let sameCount = 0;
    let diffCount = 0;
    let orderDiffCount = 0;
    for (let i = 0; i < songs.length; i++) {
      const s = songs[i];
      const r = alignedMap.get(String(s.songId));
      if (!r) {
        diffCount += 1;
        continue;
      }
      const refIdx = refs.indexOf(r);
      const rDisc = Number(r.disc || 1);
      const rNo = Number(r.trackNo || refIdx + 1);
      if (rDisc !== Number(s.disc || 1) || (refIdx >= 0 && refIdx !== i) || (rNo > 0 && rNo !== Number(s.trackNo || i + 1))) {
        orderDiffCount += 1;
      }
      if (compareFieldValue(s.name, r.title, "text") === "same") sameCount += 1;
      else diffCount += 1;
    }
    const countMatch = songs.length === refs.length;
    const status = countMatch && diffCount === 0 && orderDiffCount === 0 && sameCount === songs.length ? "same" : "diff";
    return { status, alignedMap, sameCount, diffCount, orderDiffCount, countMatch };
  }

  // =========================================================================
  // 3D. Extra Local Audio Smart Detection & Swapped Pair Detector
  // =========================================================================
  function detectSwappedLocalAudioPairs(ncmSongs, songDraftsMap, localFileMap) {
    const songs = Array.isArray(ncmSongs) ? ncmSongs : [];
    const entries = [];
    for (let i = 0; i < songs.length; i++) {
      const s = songs[i];
      const d = songDraftsMap && songDraftsMap.get(String(s.songId));
      const f = d && d.localFileId && localFileMap ? localFileMap.get(d.localFileId) : null;
      if (s.durationSec > 0 && f && f.durationSec > 0) {
        entries.push({ idx: i, song: s, file: f, diff: Math.abs(s.durationSec - f.durationSec) });
      }
    }
    const pairs = [];
    const used = new Set();
    for (let i = 0; i < entries.length; i++) {
      const a = entries[i];
      if (used.has(a.idx) || a.diff < 45) continue;
      for (let j = i + 1; j < entries.length; j++) {
        const b = entries[j];
        if (used.has(b.idx) || b.diff < 45) continue;
        const swapDiffA = Math.abs(a.song.durationSec - b.file.durationSec);
        const swapDiffB = Math.abs(b.song.durationSec - a.file.durationSec);
        if (swapDiffA <= 3 && swapDiffB <= 3) {
          used.add(a.idx);
          used.add(b.idx);
          pairs.push({
            songIdA: String(a.song.songId),
            songIdB: String(b.song.songId),
            labelA: `${String(a.song.disc).padStart(2, "0")}-${String(a.song.trackNo).padStart(2, "0")} ${a.song.name}`,
            labelB: `${String(b.song.disc).padStart(2, "0")}-${String(b.song.trackNo).padStart(2, "0")} ${b.song.name}`,
            curDiffA: a.diff,
            curDiffB: b.diff,
            swapDiffA,
            swapDiffB,
            fileIdA: a.file.id,
            fileIdB: b.file.id,
          });
          break;
        }
      }
    }
    return pairs;
  }

  function analyzeExtraLocalAudioFiles(ncmSongs, localFiles, songDraftsMap, opts = {}) {
    const songs = Array.isArray(ncmSongs) ? ncmSongs : [];
    const files = Array.isArray(localFiles) ? localFiles : [];
    const ignoredIds = opts.ignoredIds instanceof Set ? opts.ignoredIds : new Set();
    const albumCtx = opts.albumContext || {};

    const boundFileIds = new Set();
    const missingSongs = [];
    for (const s of songs) {
      const d = songDraftsMap && songDraftsMap.get(String(s.songId));
      if (d && d.localFileId) boundFileIds.add(d.localFileId);
      else missingSongs.push(s);
    }

    const supportedLossless = files.filter((f) => f.isLossless && f.isNcmSupported);
    const supportedAny = files.filter((f) => f.isNcmSupported);
    const unsupportedFiles = files.filter((f) => !f.isNcmSupported);
    const lossyFiles = files.filter((f) => !f.isLossless && f.isNcmSupported);
    const oversizedFiles = files.filter((f) => f.oversized);
    const activePool = supportedLossless.length ? supportedLossless : supportedAny.length ? supportedAny : files;

    const unmatchedActive = [];
    for (const f of activePool) {
      if (boundFileIds.has(f.id) || ignoredIds.has(f.id)) continue;
      const cleaned = cleanLocalAudioMetadata(f, albumCtx);
      // Check if it looks like a duplicate of an already-bound song or a candidate for a missing song
      let suggestedSong = null;
      let bestMissingScore = 0;
      for (const ms of missingSongs) {
        const sim = computeTitleSimilarity(ms.name, cleaned.cleanTitle || f.title);
        const durDiff = ms.durationSec > 0 && f.durationSec > 0 ? Math.abs(ms.durationSec - f.durationSec) : null;
        let sc = sim;
        if (durDiff !== null && durDiff <= 5) sc += 0.25;
        if (ms.trackNo > 0 && f.trackNo === ms.trackNo) sc += 0.2;
        if (sc > bestMissingScore) {
          bestMissingScore = sc;
          suggestedSong = ms;
        }
      }
      let duplicateOfSong = null;
      for (const s of songs) {
        if (!boundFileIds.has((songDraftsMap.get(String(s.songId)) || {}).localFileId)) continue;
        const sim = computeTitleSimilarity(s.name, cleaned.cleanTitle || f.title);
        if (sim >= 0.82) {
          duplicateOfSong = s;
          break;
        }
      }
      let diagnosisKind = "bonus_or_extra";
      let diagnosisText = "疑似多出的 Bonus Track / 豪华版加曲，或与当前网易云专辑版本不同";
      if (suggestedSong && bestMissingScore >= 0.32) {
        diagnosisKind = "possible_missing_match";
        diagnosisText = `可能对应未配对单曲「${suggestedSong.name}」`;
      } else if (duplicateOfSong) {
        diagnosisKind = "possible_duplicate";
        diagnosisText = `与已配对单曲「${duplicateOfSong.name}」高度相似（可能是重复文件或异版混音）`;
      }
      unmatchedActive.push({
        file: f,
        cleanTitle: cleaned.cleanTitle,
        cleanArtists: cleaned.cleanArtists,
        diagnosisKind,
        diagnosisText,
        suggestedSongId: suggestedSong && bestMissingScore >= 0.32 ? String(suggestedSong.songId) : "",
      });
    }

    return {
      unmatchedActive,
      ignoredCount: activePool.filter((f) => !boundFileIds.has(f.id) && ignoredIds.has(f.id)).length,
      missingSongs,
      unsupportedFiles,
      mixedLossyFiles: supportedLossless.length && lossyFiles.length ? lossyFiles : [],
      onlyLossy: !supportedLossless.length && lossyFiles.length > 0,
      oversizedFiles,
    };
  }

  // =========================================================================
  // 3E. Customizable Composable Revision Templates
  // =========================================================================
  function normalizeRevisionTemplates(raw) {
    const src = raw && typeof raw === "object" ? raw : {};
    return {
      target: src.target === "source_after_link" ? "source_after_link" : "notes",
      joiner: typeof src.joiner === "string" && src.joiner.length > 0 ? src.joiner : DEFAULT_REVISION_TEMPLATES.joiner,
      itemJoiner:
        typeof src.itemJoiner === "string" && src.itemJoiner.length > 0
          ? src.itemJoiner
          : DEFAULT_REVISION_TEMPLATES.itemJoiner,
      replaceAudio:
        typeof src.replaceAudio === "string" ? src.replaceAudio.trim() : DEFAULT_REVISION_TEMPLATES.replaceAudio,
      replaceCover:
        typeof src.replaceCover === "string" ? src.replaceCover.trim() : DEFAULT_REVISION_TEMPLATES.replaceCover,
      fixTrackOrder:
        typeof src.fixTrackOrder === "string" ? src.fixTrackOrder.trim() : DEFAULT_REVISION_TEMPLATES.fixTrackOrder,
      linkArtist:
        typeof src.linkArtist === "string" ? src.linkArtist.trim() : DEFAULT_REVISION_TEMPLATES.linkArtist,
      correctInfo:
        typeof src.correctInfo === "string" ? src.correctInfo.trim() : DEFAULT_REVISION_TEMPLATES.correctInfo,
    };
  }

  function composeRevisionTemplateText(tplConfigRaw, selection = {}) {
    const cfg = normalizeRevisionTemplates(tplConfigRaw);
    const parts = [];
    if (selection.replaceAudio && cfg.replaceAudio) {
      parts.push(cfg.replaceAudio);
    }
    if (selection.replaceCover && cfg.replaceCover) {
      parts.push(cfg.replaceCover);
    }
    if (selection.fixTrackOrder && cfg.fixTrackOrder) {
      parts.push(cfg.fixTrackOrder);
    }
    if (selection.linkArtist && cfg.linkArtist) {
      parts.push(cfg.linkArtist);
    }
    if (selection.correctInfo && cfg.correctInfo) {
      const items = [...new Set((Array.isArray(selection.correctItems) ? selection.correctItems : []).map((x) => String(x || "").trim()).filter(Boolean))];
      if (cfg.correctInfo.includes("{items}")) {
        const joined = items.length ? items.join(cfg.itemJoiner) : "信息";
        parts.push(cfg.correctInfo.replace(/\{items\}/g, joined));
      } else {
        parts.push(cfg.correctInfo);
      }
    }
    return parts.join(cfg.joiner);
  }

  function applyComposedTemplateToFields({ baseLinks = "", customNotes = "", composedText = "", target = "notes" } = {}) {
    const links = String(baseLinks || "").trim();
    const extraNotes = String(customNotes || "").trim();
    const tpl = String(composedText || "").trim();
    if (target === "source_after_link") {
      let source = links;
      if (tpl) {
        if (!links) source = tpl;
        else if (links.includes("\n")) source = `${links}\n${tpl}`;
        else source = `${links} ${tpl}`;
      }
      return { source, notes: extraNotes };
    }
    const notes = [tpl, extraNotes].filter(Boolean).join("；");
    return { source: links, notes };
  }

  function inferTrackTemplateSelection(origSong, draft, diff) {
    const ch = (diff && diff.changes) || {};
    const replaceAudio = !!ch.audio;
    let linkArtist = false;
    const correctItems = [];

    if (ch.songName) correctItems.push("曲目名称");
    if (ch.artists) {
      const origIds = ((origSong && origSong.artists) || []).map((a) => String(a.ncm_id || "")).join("|");
      const nextIds = (ch.artists || []).map((a) => String(a.ncm_id || "")).join("|");
      if (nextIds !== origIds && ch.artists.some((a) => a.ncm_id && !a.unlinked)) {
        linkArtist = true;
      }
      if (compareFieldValue((origSong && origSong.artists) || [], ch.artists, "artists") !== "same") {
        correctItems.push("艺人名称");
      } else if (!linkArtist) {
        linkArtist = true;
      }
    }
    if (ch.languages) correctItems.push("语种");
    if (ch.songSubTitle) correctItems.push("副标题");
    if (ch.transName) correctItems.push("翻译名");
    if (ch.publishTime) correctItems.push("发行时间");
    if (ch.originalCover) correctItems.push("原/翻唱");
    if (ch.lyricArtists) correctItems.push("作词");
    if (ch.composeArtists) correctItems.push("作曲");
    if (ch.arrangeArtists) correctItems.push("编曲");

    return {
      replaceAudio,
      replaceCover: false,
      fixTrackOrder: false,
      linkArtist,
      correctInfo: correctItems.length > 0,
      correctItems,
    };
  }

  function inferAlbumTemplateSelection(origAlbum, albumDraft, diff) {
    const ch = (diff && diff.changes) || {};
    const replaceCover = !!ch.coverFile;
    const fixTrackOrder = !!(ch.trackOrder && ch.trackOrder.changed);
    let linkArtist = false;
    const correctItems = [];

    if (ch.name) correctItems.push("专辑名称");
    if (ch.artists) {
      const origIds = ((origAlbum && origAlbum.artists) || []).map((a) => String(a.ncm_id || "")).join("|");
      const nextIds = (ch.artists || []).map((a) => String(a.ncm_id || "")).join("|");
      if (nextIds !== origIds && ch.artists.some((a) => a.ncm_id && !a.unlinked)) {
        linkArtist = true;
      }
      if (compareFieldValue((origAlbum && origAlbum.artists) || [], ch.artists, "artists") !== "same") {
        correctItems.push("艺人名称");
      } else if (!linkArtist) {
        linkArtist = true;
      }
    }
    if (ch.publishTime) correctItems.push("发行时间");
    if (ch.company) correctItems.push("发行公司");
    if (ch.type) correctItems.push("专辑类型");
    if (ch.genres) correctItems.push("曲风");
    if (ch.subTitle) correctItems.push("副标题");
    if (ch.transName) correctItems.push("翻译名");
    if (ch.description) correctItems.push("专辑介绍");

    return {
      replaceAudio: false,
      replaceCover,
      fixTrackOrder,
      linkArtist,
      correctInfo: correctItems.length > 0,
      correctItems,
    };
  }

  // =========================================================================
  // 3F. Track Reordering & Multi-Disc Splitting (Aligned with Upload Helper)
  // =========================================================================
  function normalizeContiguousDiscs(songs) {
    const list = Array.isArray(songs) ? songs : [];
    if (!list.length) return [];
    let mappedDisc = 1;
    let prevRaw = Math.max(1, parseInt(list[0].disc || 1, 10) || 1);
    const discCounters = {};
    return list.map((s, idx) => {
      const curRaw = Math.max(1, parseInt(s.disc || 1, 10) || 1);
      if (idx > 0 && curRaw > prevRaw) mappedDisc += 1;
      prevRaw = curRaw;
      discCounters[mappedDisc] = (discCounters[mappedDisc] || 0) + 1;
      return {
        ...s,
        disc: mappedDisc,
        trackNo: discCounters[mappedDisc],
      };
    });
  }

  function toggleDiscSplitAt(songs, splitIdx) {
    const base = normalizeContiguousDiscs(songs);
    const idx = parseInt(splitIdx, 10);
    if (!base.length || !Number.isInteger(idx) || idx < 1 || idx >= base.length) return base;
    const isAlreadySplit = base[idx].disc > base[idx - 1].disc;
    const delta = isAlreadySplit ? -1 : 1;
    const updated = base.map((s, i) => ({
      ...s,
      disc: i >= idx ? Math.max(1, s.disc + delta) : s.disc,
    }));
    return normalizeContiguousDiscs(updated);
  }

  function computeDropInsertIndex(fromIdx, targetIdx, placeAfter) {
    let idx = placeAfter ? targetIdx + 1 : targetIdx;
    if (fromIdx < idx) idx -= 1;
    return idx;
  }

  function reorderSongList(songs, fromIdx, toIdx, targetDiscOpt = null) {
    const list = Array.isArray(songs) ? songs.map((s) => ({ ...s })) : [];
    if (fromIdx < 0 || fromIdx >= list.length || toIdx < 0 || toIdx >= list.length || fromIdx === toIdx) {
      return normalizeContiguousDiscs(list);
    }
    const [moved] = list.splice(fromIdx, 1);
    if (targetDiscOpt !== null && targetDiscOpt !== undefined) {
      moved.disc = Math.max(1, parseInt(targetDiscOpt, 10) || 1);
    }
    list.splice(toIdx, 0, moved);
    return normalizeContiguousDiscs(list);
  }

  function buildTrackOrderDiff(origSongsRaw, curSongsRaw) {
    const orig = normalizeContiguousDiscs(origSongsRaw || []);
    const cur = normalizeContiguousDiscs(curSongsRaw || []);
    if (!orig.length || orig.length !== cur.length) {
      return {
        changed: false,
        discChanged: false,
        orderChanged: false,
        origDiscCount: orig.reduce((m, s) => Math.max(m, s.disc || 1), 1),
        curDiscCount: cur.reduce((m, s) => Math.max(m, s.disc || 1), 1),
        summary: "",
        targetOrder: cur.map((s) => ({ songId: String(s.songId), disc: s.disc, trackNo: s.trackNo, name: s.name })),
      };
    }
    const origMap = new Map(orig.map((s, idx) => [String(s.songId), { disc: s.disc, trackNo: s.trackNo, idx }]));
    let discChanged = false;
    let orderChanged = false;
    const origDiscCount = orig.reduce((m, s) => Math.max(m, s.disc || 1), 1);
    const curDiscCount = cur.reduce((m, s) => Math.max(m, s.disc || 1), 1);
    if (origDiscCount !== curDiscCount) discChanged = true;
    for (let i = 0; i < cur.length; i++) {
      const s = cur[i];
      const o = origMap.get(String(s.songId));
      if (!o) continue;
      if (o.disc !== s.disc) discChanged = true;
      if (o.idx !== i || o.trackNo !== s.trackNo) orderChanged = true;
    }
    const changed = discChanged || orderChanged;
    const parts = [];
    if (discChanged) parts.push(`分碟 ${origDiscCount}→${curDiscCount} 碟`);
    if (orderChanged) parts.push("调整曲序");
    return {
      changed,
      discChanged,
      orderChanged,
      origDiscCount,
      curDiscCount,
      summary: parts.join(" · "),
      targetOrder: cur.map((s) => ({ songId: String(s.songId), disc: s.disc, trackNo: s.trackNo, name: s.name })),
    };
  }

  function reorderSongsByReferenceTracks(curSongsRaw, refTracksRaw) {
    const songs = normalizeContiguousDiscs(curSongsRaw || []);
    const refs = Array.isArray(refTracksRaw) ? refTracksRaw : [];
    if (!songs.length || !refs.length) return songs;
    const aligned = alignReferenceTracksToNcmSongs(songs, refs);
    const refIndexMap = new Map(refs.map((r, i) => [r, i]));
    const positioned = songs.map((s, origIdx) => {
      const refT = aligned.get(String(s.songId));
      const rIdx = refT && refIndexMap.has(refT) ? refIndexMap.get(refT) : 10000 + origIdx;
      const rDisc = refT ? Math.max(1, parseInt(refT.disc || 1, 10) || 1) : s.disc || 1;
      return { song: { ...s, disc: rDisc }, rDisc, rIdx, origIdx };
    });
    positioned.sort((a, b) => a.rDisc - b.rDisc || a.rIdx - b.rIdx || a.origIdx - b.origIdx);
    return normalizeContiguousDiscs(positioned.map((x) => x.song));
  }

  // =========================================================================
  // 4. Smart Alignment: Local Audio <-> NCM Songs & Reference Tracks <-> NCM Songs
  // =========================================================================
  function matchLocalFilesToNcmSongs(ncmSongs, localFiles, opts = {}) {
    const songs = Array.isArray(ncmSongs) ? ncmSongs : [];
    const files = Array.isArray(localFiles) ? localFiles : [];
    const bindings = new Map(); // songId -> { file, score, durationDiffSec, confidence, reason }
    if (!songs.length || !files.length) {
      return { bindings, unmatchedFiles: files.slice() };
    }
    const albumCtx = opts.albumContext || {};

    const fileMetaCache = files.map((f) => {
      const fnTitle = parseFilenameTrackInfo(f.name, f.relativePath).title;
      const cleanedTitle = cleanLocalAudioMetadata(f, albumCtx).cleanTitle;
      return { f, fnTitle, cleanedTitle };
    });

    const pairs = [];
    for (let si = 0; si < songs.length; si++) {
      const s = songs[si];
      for (let fi = 0; fi < files.length; fi++) {
        const { f, fnTitle, cleanedTitle } = fileMetaCache[fi];
        const titleSim = Math.max(
          computeTitleSimilarity(s.name, f.title),
          computeTitleSimilarity(s.name, fnTitle),
          cleanedTitle ? computeTitleSimilarity(s.name, cleanedTitle) : 0
        );
        const sameTrack = s.trackNo > 0 && f.trackNo > 0 && s.trackNo === f.trackNo;
        const sameDisc = s.disc === f.disc;
        const durDiff = s.durationSec > 0 && f.durationSec > 0 ? Math.abs(s.durationSec - f.durationSec) : null;

        let score = titleSim * 0.72;
        if (sameDisc && sameTrack) score += 0.18;
        else if (sameTrack) score += 0.10;
        else if (si === fi && songs.length === files.length) score += 0.08;

        if (durDiff !== null) {
          if (durDiff <= 2) score += 0.16;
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
        // Weight title accuracy strongly above track position so reordered remixes align by true title!
        let score = titleSim * 0.80;
        if (sameDisc && sameNo) score += 0.12;
        else if (si === ri && songs.length === refs.length) score += 0.08;
        if (durDiff !== null && durDiff <= 4) score += 0.12;
        else if (durDiff !== null && durDiff >= 25) score -= 0.10;
        if (score >= 0.3) pairs.push({ si, ri, score, titleSim });
      }
    }
    pairs.sort((a, b) => b.score - a.score || b.titleSim - a.titleSim);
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

  function computeAlbumEditDiff(original, draft, lockedMap = {}, trackOrderDiff = null) {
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
    if (trackOrderDiff && trackOrderDiff.changed) {
      const blockedDisc = trackOrderDiff.discChanged && lockedMap.addDisc && lockedMap.adjustDisc;
      const blockedOrder = trackOrderDiff.orderChanged && lockedMap.sort;
      if (!(blockedDisc && !trackOrderDiff.orderChanged) && !(blockedOrder && !trackOrderDiff.discChanged)) {
        changes.trackOrder = trackOrderDiff;
        changedLabels.push(trackOrderDiff.discChanged ? "分碟与曲序" : "曲序");
      }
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
              "User-Agent": `NcmSourceSwitcher/${ENGINE_VERSION} (https://github.com/Lucien23s/ncm-album-helper)`,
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

      const description = String(
        (tralbum && tralbum.current && tralbum.current.about) || (ld && ld.description) || ""
      ).trim();

      return {
        platform: "Bandcamp",
        id: String((tralbum && tralbum.id) || url),
        title,
        description,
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

  // =========================================================================
  // 5B. NetEase Duplicate Album Auto-Detection (for /wiki/album-repeat-error)
  // =========================================================================
  function buildDuplicateAlbumUrl(albumId) {
    const cleanId = String(albumId || "").replace(/\D/g, "");
    return cleanId ? `https://music.163.com/#/album?id=${cleanId}` : "";
  }

  function extractNcmAlbumIdFromInput(raw) {
    const s = String(raw || "").trim();
    if (!s) return "";
    if (/^\d{4,}$/.test(s)) return s;
    const m = s.match(/[?&](?:id|albumId)=(\d{4,})/i) || s.match(/\/album\/(\d{4,})/i);
    return m ? m[1] : "";
  }

  async function detectDuplicateNcmAlbums(currentAlbum, opts = {}) {
    const curId = String((currentAlbum && currentAlbum.albumId) || "").trim();
    const curName = String((currentAlbum && currentAlbum.name) || "").trim();
    const curArtists = Array.isArray(currentAlbum && currentAlbum.artists) ? currentAlbum.artists : [];
    const curArtistNames = curArtists.map((a) => String(a.ncm_name || a.name || "").trim()).filter(Boolean);
    const curArtistIds = new Set(curArtists.map((a) => String(a.ncm_id || a.id || "").trim()).filter(Boolean));
    const curSongs = Array.isArray(currentAlbum && currentAlbum.songs) ? currentAlbum.songs : [];
    const curYear = parseInt(String((currentAlbum && currentAlbum.publishTime) || "").slice(0, 4), 10) || 0;

    if (!curId || !curName) return { duplicates: [], scannedCount: 0, queries: [] };

    const resourceEngine =
      opts.resourceEngine ||
      (opts.requestFn && ResourceCore && typeof ResourceCore.createNcmResourceEngine === "function"
        ? ResourceCore.createNcmResourceEngine({ requestFn: opts.requestFn })
        : null);

    const fetchJson = typeof opts.fetchJson === "function"
      ? opts.fetchJson
      : async (url) => {
          const r = await fetch(url, { credentials: "same-origin" });
          return r.json();
        };

    const candidateMap = new Map(); // albumId -> raw album summary
    const addCandidate = (alb, via) => {
      if (!alb) return;
      const id = String(alb.id || alb.albumId || "").trim();
      if (!id || id === curId) return;
      const existing = candidateMap.get(id);
      if (existing) {
        if (via && !existing._via.includes(via)) existing._via.push(via);
        return;
      }
      candidateMap.set(id, { ...alb, id, _via: via ? [via] : [] });
    };

    const queries = [];
    const strippedName = curName
      .replace(/^[\[\(【（]\s*|\s*[\]\)】）]$/g, "")
      .replace(/\s*[\(\[（【](?:deluxe|expanded|remaster(?:ed)?|anniversary|special|bonus|reissue|explicit|clean)[^)\]）】]*[\)\]）】]/gi, "")
      .trim();
    const primaryArtist = curArtistNames[0] || "";
    const addQ = (q) => {
      const s = String(q || "").replace(/\s+/g, " ").trim();
      if (s && !queries.includes(s)) queries.push(s);
    };
    if (primaryArtist) addQ(`${primaryArtist} ${curName}`);
    addQ(curName);
    if (strippedName && strippedName.toLowerCase() !== curName.toLowerCase()) {
      if (primaryArtist) addQ(`${primaryArtist} ${strippedName}`);
      addQ(strippedName);
    }

    // 1. Artist discography scan (catches duplicates regardless of search ranking!)
    const artistTasks = [];
    for (const aid of [...curArtistIds].slice(0, 3)) {
      artistTasks.push(
        (async () => {
          try {
            let hotAlbums = null;
            if (resourceEngine && typeof resourceEngine.fetchArtistAlbumsBatch === "function") {
              const res = await resourceEngine.fetchArtistAlbumsBatch([{ id: aid, limit: 80 }], 80);
              const hit = res && (res.get ? res.get(String(aid)) : res[aid]);
              if (Array.isArray(hit)) hotAlbums = hit;
            }
            if (!hotAlbums) {
              const data = await fetchJson(`/api/artist/albums/${encodeURIComponent(aid)}?limit=80&offset=0`);
              if (data && Array.isArray(data.hotAlbums)) hotAlbums = data.hotAlbums;
            }
            (hotAlbums || []).forEach((a) => addCandidate(a, "艺人专辑目录"));
          } catch (_) {}
        })()
      );
    }

    // 2. NetEase album search across queries (uses encrypted weapi cloudsearch via NcmResourceCore!)
    const searchTasks = queries.slice(0, 4).map((q) =>
      (async () => {
        try {
          let albums = null;
          if (resourceEngine && typeof resourceEngine.searchNcmRaw === "function") {
            const raw = await resourceEngine.searchNcmRaw(q, 10, 20, { bypassCache: false });
            if (raw && raw.result && Array.isArray(raw.result.albums)) albums = raw.result.albums;
          }
          if (!albums) {
            const data = await fetchJson(`/api/search/get?s=${encodeURIComponent(q)}&type=10&limit=20&offset=0`);
            if (data && data.result && Array.isArray(data.result.albums)) albums = data.result.albums;
          }
          (albums || []).forEach((a) => addCandidate(a, "站内搜索"));
        } catch (_) {}
      })()
    );

    await Promise.all([...artistTasks, ...searchTasks]);

    // 3. Pre-score candidates to pick the top plausible duplicates for full detail inspection
    const preScored = [];
    for (const alb of candidateMap.values()) {
      const aName = String(alb.name || "").trim();
      const aArts = (Array.isArray(alb.artists) && alb.artists.length ? alb.artists : alb.artist ? [alb.artist] : [])
        .map((x) => ({ id: String((x && x.id) || ""), name: String((x && x.name) || "").trim() }))
        .filter((x) => x.name);
      const aArtNames = aArts.map((x) => x.name);
      const exactArtistId = aArts.some((x) => x.id && curArtistIds.has(x.id));
      let artSim = exactArtistId ? 1 : 0;
      if (!exactArtistId && curArtistNames.length && aArtNames.length) {
        for (const ca of curArtistNames) {
          for (const aa of aArtNames) {
            artSim = Math.max(artSim, computeTitleSimilarity(ca, aa));
          }
        }
      }
      const titleSim = Math.max(
        computeTitleSimilarity(curName, aName),
        strippedName ? computeTitleSimilarity(strippedName, aName) : 0
      );
      const exactTitle = normCaseFormatKey(curName) === normCaseFormatKey(aName) ||
        (strippedName && normCaseFormatKey(strippedName) === normCaseFormatKey(aName));
      const aYear = alb.publishTime ? new Date(Number(alb.publishTime)).getUTCFullYear() : 0;
      const yearNear = curYear > 0 && aYear > 0 && Math.abs(curYear - aYear) <= 1;

      const preScore = titleSim * 0.65 + artSim * 0.30 + (exactTitle ? 0.15 : 0) + (yearNear ? 0.05 : 0);
      const plausible =
        (titleSim >= 0.72 && artSim >= 0.45) ||
        (exactTitle && (artSim >= 0.35 || curArtistNames.length === 0)) ||
        (exactArtistId && titleSim >= 0.55);
      if (plausible) {
        preScored.push({ alb, titleSim, artSim, exactArtistId, exactTitle, preScore });
      }
    }

    preScored.sort((a, b) => b.preScore - a.preScore);
    const topToInspect = preScored.slice(0, 8);

    // 4. Fetch full album detail for top candidates to compute tracklist overlap & quality status
    const duplicates = [];
    await Promise.all(
      topToInspect.map(async (item) => {
        const dupId = String(item.alb.id);
        let detail = null;
        try {
          let raw = null;
          if (resourceEngine && typeof resourceEngine.fetchAlbumDetail === "function") {
            raw = await resourceEngine.fetchAlbumDetail(dupId);
          }
          if (!raw || raw.code !== 200) {
            raw = await fetchJson(`/api/v1/album/${encodeURIComponent(dupId)}`);
          }
          if (raw && raw.code === 200) detail = normalizeNcmAlbumResponse(raw);
        } catch (_) {}

        const dName = (detail && detail.name) || String(item.alb.name || "").trim();
        const dArtists = (detail && detail.artists) ||
          (Array.isArray(item.alb.artists) ? item.alb.artists : item.alb.artist ? [item.alb.artist] : []).map((x) => ({
            name: String((x && x.name) || "").trim(),
            ncm_id: x && x.id ? String(x.id) : "",
          }));
        const dSongs = (detail && detail.songs) || [];
        const dPicUrl = (detail && detail.picUrl) || String(item.alb.picUrl || "").replace(/^http:\/\//i, "https://");
        const dDate = (detail && detail.publishTime) || formatEpochDate(item.alb.publishTime);
        const dCompany = (detail && detail.company) || String(item.alb.company || "").trim();

        // Compute tracklist overlap against current album
        let matchedTracks = 0;
        if (curSongs.length && dSongs.length) {
          const usedOther = new Set();
          for (const cs of curSongs) {
            let bestIdx = -1;
            let bestSim = 0;
            for (let j = 0; j < dSongs.length; j++) {
              if (usedOther.has(j)) continue;
              const sim = computeTitleSimilarity(cs.name, dSongs[j].name);
              if (sim > bestSim) {
                bestSim = sim;
                bestIdx = j;
              }
            }
            if (bestIdx >= 0 && bestSim >= 0.78) {
              usedOther.add(bestIdx);
              matchedTracks += 1;
            }
          }
        }
        const denom = Math.max(1, Math.min(curSongs.length || dSongs.length, dSongs.length || curSongs.length));
        const trackOverlap = curSongs.length && dSongs.length ? matchedTracks / denom : 0;

        const playableCount = dSongs.filter((s) => s.status && s.status.playable).length;
        const losslessCount = dSongs.filter((s) => s.status && s.status.playable && !s.status.needsUpgrade).length;
        const officialCount = dSongs.filter((s) => s.status && s.status.isOfficialCopyright).length;
        const isOfficial = officialCount > 0 && officialCount >= dSongs.length / 2;

        const isHigh =
          (item.exactTitle && (item.exactArtistId || item.artSim >= 0.8)) ||
          (item.titleSim >= 0.85 && (item.exactArtistId || item.artSim >= 0.8) && (trackOverlap >= 0.5 || !dSongs.length)) ||
          (trackOverlap >= 0.7 && item.artSim >= 0.6);

        const reasons = [];
        if (item.exactTitle) reasons.push("专辑名完全一致");
        else if (item.titleSim >= 0.85) reasons.push(`专辑名高度相似(${Math.round(item.titleSim * 100)}%)`);
        if (item.exactArtistId) reasons.push("同艺人页");
        else if (item.artSim >= 0.8) reasons.push("艺人名一致");
        if (curSongs.length && dSongs.length) {
          reasons.push(`曲目重合 ${matchedTracks}/${Math.max(curSongs.length, dSongs.length)}`);
        }

        // Only keep genuinely plausible duplicates (filter out unrelated same-artist albums if trackOverlap is 0 and title isn't exact)
        if (!isHigh && item.titleSim < 0.78 && trackOverlap < 0.4) return;

        duplicates.push({
          albumId: dupId,
          url: buildDuplicateAlbumUrl(dupId),
          name: dName,
          artists: dArtists,
          artistText: dArtists.map((a) => a.ncm_name || a.name).filter(Boolean).join(" / "),
          publishTime: dDate,
          company: dCompany,
          picUrl: dPicUrl,
          trackCount: dSongs.length || Number(item.alb.size || 0),
          matchedTracks,
          trackOverlap: Number(trackOverlap.toFixed(2)),
          playableCount,
          losslessCount,
          isOfficial,
          sourceLabel: isOfficial ? "版权库" : "用户上传",
          confidence: isHigh ? "high" : "medium",
          reasons,
          via: item.alb._via || [],
          score: Number((item.preScore + trackOverlap * 0.4).toFixed(3)),
        });
      })
    );

    duplicates.sort((a, b) => {
      if (a.confidence !== b.confidence) return a.confidence === "high" ? -1 : 1;
      if (b.score !== a.score) return b.score - a.score;
      return b.losslessCount - a.losslessCount;
    });

    return {
      duplicates,
      scannedCount: candidateMap.size,
      queries,
    };
  }

  return {
    ENGINE_VERSION,
    MAX_NCM_AUDIO_BYTES,
    ALLOWED_AUDIO_EXT_RE,
    ALL_AUDIO_EXT_RE,
    LOSSLESS_AUDIO_EXTS,
    ALLOWED_IMAGE_EXT_RE,
    AUDIO_ERROR_OPTIONS,
    ALBUM_TYPE_OPTIONS,
    ORIGINAL_COVER_OPTIONS,
    DEFAULT_REVISION_TEMPLATES,
    TRACK_CORRECTION_ITEMS,
    ALBUM_CORRECTION_ITEMS,
    NCM_LANGUAGES,
    NCM_CHINESE_SUB_LANGUAGES,
    NCM_CHINESE_SUB_SET,
    NCM_OTHER_LANGUAGES,
    NCM_ALL_LANGUAGES,
    NCM_EXCLUSIVE_LANGUAGES,
    MAX_NCM_GENRES,
    NCM_GENRES,
    KNOWN_UPPERCASE_GROUPS,
    KNOWN_UPPERCASE_ACRONYMS,
    DEFAULT_PLATFORM_PRIORITY,
    isValidNcmLanguage,
    normalizeLanguageList,
    isLanguageLockedByExclusive,
    toggleLanguageSelection,
    filterNcmLanguages,
    toggleGenreSelection,
    formatSubtitlePreset,
    validateReleaseDateStrict,
    normalizeDisabledBuiltinUpperWords,
    buildUpperWordOpts,
    formatTrackTitle,
    convertWesternFullwidthPunctuation,
    convertCjkHalfwidthPunctuation,
    analyzePunctuationIssues,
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
    autoParenthesizeMixSuffix,
    formatLocalFilenameAsTitle,
    splitRawArtistNames,
    cleanLocalAudioMetadata,
    normCaseFormatKey,
    compareFieldValue,
    compareCandidateTracksWithNcm,
    detectSwappedLocalAudioPairs,
    analyzeExtraLocalAudioFiles,
    normalizeRevisionTemplates,
    composeRevisionTemplateText,
    applyComposedTemplateToFields,
    inferTrackTemplateSelection,
    inferAlbumTemplateSelection,
    normalizeContiguousDiscs,
    toggleDiscSplitAt,
    computeDropInsertIndex,
    reorderSongList,
    buildTrackOrderDiff,
    reorderSongsByReferenceTracks,
    matchLocalFilesToNcmSongs,
    alignReferenceTracksToNcmSongs,
    computeAlbumEditDiff,
    computeSongEditDiff,
    buildDuplicateAlbumUrl,
    extractNcmAlbumIdFromInput,
    detectDuplicateNcmAlbums,
    createSourceMetadataClient,
  };
});
