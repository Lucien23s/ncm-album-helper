// ==Library==
// @name         NCM Resource Core
// @version      1.2.2
// @description  Shared NetEase Cloud Music resource detection, MusicBrainz cross-language alias rescue, track alignment, playability inspection, weapi client, rate-limit protection, and desktop protocol library.
// @author       Lucien23s
// ==/Library==

(function (root) {
  "use strict";

  const CORE_VERSION = "1.2.2";
  const sleepMs = (ms) => new Promise((r) => setTimeout(r, Math.max(0, Number(ms) || 0)));

  // Words that NetEase's search box may censor / return 0 for when used alone or verbatim
  const NCM_SENSITIVE_WORD_RE = /\b(?:jesus|fuck(?:ing|ed|er|s)?|shit(?:ty|s)?|bitch(?:es)?|cunt|dick|pussy|whore|slut|nigger|faggot|kill(?:er|ing)?|suicide|cocaine|heroin|porn|nazi|hitler)\b/gi;

  // Uninformative generic track titles that should NOT be used for reverse track lookup
  const GENERIC_TRACK_TITLE_RE =
    /^(?:intro(?:duction)?|outro|interlude|prelude|postlude|prologue|epilogue|untitled|no\s*title|track\s*\d+|bonus(?:\s*track)?|hidden(?:\s*track)?|skit|silence| reprise|theme|finale|overture|part\s*[ivx\d]+|pt\.?\s*[ivx\d]+|[a-z0-9]{1,2}|[ivxlcdm]{1,4})$/i;

  const GENERIC_ALBUM_TITLE_RE =
    /^(?:untitled|self[- ]?titled|ep|lp|demo|single|greatest\s+hits|best\s+of|anthology|collection|live|vol\.?\s*\d+|volume\s*\d+|ii|iii|iv|[a-z0-9]{1,3})$/i;

  const EDITION_NOISE_RE =
    /\s*[\(\[\{]\s*(?:deluxe|expanded|remaster(?:ed)?|anniversary|special|limited|collector'?s?|bonus\s+tracks?|reissue|japan(?:ese)?|uk|us|intl|international|digital|explicit|clean|standard|complete|original\s+(?:motion\s+picture\s+)?soundtrack|ost|mono|stereo|\d{4}\s+remaster|\d{4}\s+mix|disc\s*\d+|cd\s*\d+)[^\)\]\}]*[\)\]\}]\s*/gi;

  const DIACRITIC_SPECIAL_MAP = {
    "ø": "o", "Ø": "O", "æ": "ae", "Æ": "AE", "œ": "oe", "Œ": "OE",
    "ß": "ss", "ð": "d", "Ð": "D", "þ": "th", "Þ": "Th", "ł": "l", "Ł": "L",
    "đ": "d", "Đ": "D", "ı": "i", "İ": "I",
  };

  function foldDiacritics(str) {
    const s = String(str || "").replace(/[øØæÆœŒßðÐþÞłŁđĐıİ]/g, (ch) => DIACRITIC_SPECIAL_MAP[ch] || ch);
    try {
      return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").normalize("NFC");
    } catch (_) {
      return s;
    }
  }

  // =========================================================================
  // Cross-Script Helpers: Japanese Kana <-> Hepburn Romaji & Mixed-Script Split
  // =========================================================================
  const KANA_DIGRAPHS = {
    きゃ:"kya",きゅ:"kyu",きょ:"kyo",しゃ:"sha",しゅ:"shu",しょ:"sho",ちゃ:"cha",ちゅ:"chu",ちょ:"cho",
    にゃ:"nya",にゅ:"nyu",にょ:"nyo",ひゃ:"hya",ひゅ:"hyu",ひょ:"hyo",みゃ:"mya",みゅ:"myu",みょ:"myo",
    りゃ:"rya",りゅ:"ryu",りょ:"ryo",ぎゃ:"gya",ぎゅ:"gyu",ぎょ:"gyo",じゃ:"ja",じゅ:"ju",じょ:"jo",
    びゃ:"bya",びゅ:"byu",びょ:"byo",ぴゃ:"pya",ぴゅ:"pyu",ぴょ:"pyo",
    ふぁ:"fa",ふぃ:"fi",ふぇ:"fe",ふぉ:"fo",てぃ:"ti",でぃ:"di",しぇ:"she",ちぇ:"che",じぇ:"je",
    うぃ:"wi",うぇ:"we",うぉ:"wo",つぁ:"tsa",つぃ:"tsi",つぇ:"tse",つぉ:"tso",
    ゔぁ:"va",ゔぃ:"vi",ゔぇ:"ve",ゔぉ:"vo",
  };
  const KANA_SINGLES = {
    あ:"a",い:"i",う:"u",え:"e",お:"o",か:"ka",き:"ki",く:"ku",け:"ke",こ:"ko",
    さ:"sa",し:"shi",す:"su",せ:"se",そ:"so",た:"ta",ち:"chi",つ:"tsu",て:"te",と:"to",
    な:"na",に:"ni",ぬ:"nu",ね:"ne",の:"no",は:"ha",ひ:"hi",ふ:"fu",へ:"he",ほ:"ho",
    ま:"ma",み:"mi",む:"mu",め:"me",も:"mo",や:"ya",ゆ:"yu",よ:"yo",
    ら:"ra",り:"ri",る:"ru",れ:"re",ろ:"ro",わ:"wa",ゐ:"wi",ゑ:"we",を:"o",ん:"n",
    が:"ga",ぎ:"gi",ぐ:"gu",げ:"ge",ご:"go",ざ:"za",じ:"ji",ず:"zu",ぜ:"ze",ぞ:"zo",
    だ:"da",ぢ:"ji",づ:"zu",で:"de",ど:"do",ば:"ba",び:"bi",ぶ:"bu",べ:"be",ぼ:"bo",
    ぱ:"pa",ぴ:"pi",ぷ:"pu",ぺ:"pe",ぽ:"po",ゔ:"vu",
    ぁ:"a",ぃ:"i",ぅ:"u",ぇ:"e",ぉ:"o",ゃ:"ya",ゅ:"yu",ょ:"yo",ゎ:"wa",
  };
  const ROMAJI_TO_HIRA = {
    kya:"きゃ",kyu:"きゅ",kyo:"きょ",sha:"しゃ",shu:"しゅ",sho:"しょ",sya:"しゃ",syu:"しゅ",syo:"しょ",
    cha:"ちゃ",chu:"ちゅ",cho:"ちょ",tya:"ちゃ",tyu:"ちゅ",tyo:"ちょ",nya:"にゃ",nyu:"にゅ",nyo:"にょ",
    hya:"ひゃ",hyu:"ひゅ",hyo:"ひょ",mya:"みゃ",myu:"みゅ",myo:"みょ",rya:"りゃ",ryu:"りゅ",ryo:"りょ",
    gya:"ぎゃ",gyu:"ぎゅ",gyo:"ぎょ",ja:"じゃ",ju:"じゅ",jo:"じょ",jya:"じゃ",jyu:"じゅ",jyo:"じょ",
    zya:"じゃ",zyu:"じゅ",zyo:"じょ",bya:"びゃ",byu:"びゅ",byo:"びょ",pya:"ぴゃ",pyu:"ぴゅ",pyo:"ぴょ",
    shi:"し",chi:"ち",tsu:"つ",she:"しぇ",che:"ちぇ",je:"じぇ",tsa:"つぁ",tsi:"つぃ",tse:"つぇ",tso:"つぉ",
    fa:"ふぁ",fi:"ふぃ",fe:"ふぇ",fo:"ふぉ",ti:"てぃ",di:"でぃ",va:"ゔぁ",vi:"ゔぃ",vu:"ゔ",ve:"ゔぇ",vo:"ゔぉ",
    wi:"うぃ",we:"うぇ",wo:"を",
    ka:"か",ki:"き",ku:"く",ke:"け",ko:"こ",sa:"さ",si:"し",su:"す",se:"せ",so:"そ",
    ta:"た",tu:"つ",te:"て",to:"と",na:"な",ni:"に",nu:"ぬ",ne:"ね",no:"の",
    ha:"は",hi:"ひ",fu:"ふ",hu:"ふ",he:"へ",ho:"ほ",ma:"ま",mi:"み",mu:"む",me:"め",mo:"も",
    ya:"や",yu:"ゆ",yo:"よ",ra:"ら",ri:"り",ru:"る",re:"れ",ro:"ろ",wa:"わ",
    ga:"が",gi:"ぎ",gu:"ぐ",ge:"げ",go:"ご",za:"ざ",ji:"じ",zi:"じ",zu:"ず",ze:"ぜ",zo:"ぞ",
    da:"だ",du:"づ",de:"で",do:"ど",ba:"ば",bi:"び",bu:"ぶ",be:"べ",bo:"ぼ",
    pa:"ぱ",pi:"ぴ",pu:"ぷ",pe:"ぺ",po:"ぽ",a:"あ",i:"い",u:"う",e:"え",o:"お",
  };

  function katakanaToHiragana(str) {
    return String(str || "").replace(/[\u30A1-\u30F6]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60));
  }

  function hiraganaToKatakana(str) {
    return String(str || "").replace(/[\u3041-\u3096]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) + 0x60));
  }

  function isPureKanaString(str) {
    const s = String(str || "").replace(/[\s\u3000\-–—・.!?'"()[\]]+/g, "");
    return s.length >= 2 && /^[\u3041-\u3096\u30A1-\u30F6\u30FC]+$/.test(s);
  }

  function kanaToRomaji(str) {
    const hira = katakanaToHiragana(String(str || ""));
    let out = "";
    for (let i = 0; i < hira.length; i++) {
      const ch = hira[i];
      if (ch === "っ") {
        const next2 = hira.slice(i + 1, i + 3);
        const nextRom = KANA_DIGRAPHS[next2] || KANA_SINGLES[hira[i + 1]] || "";
        if (nextRom) out += nextRom.startsWith("ch") ? "t" : nextRom[0];
        continue;
      }
      if (ch === "ー") {
        const prev = out[out.length - 1];
        if (prev && "aeiou".includes(prev)) out += prev;
        continue;
      }
      const pair = hira.slice(i, i + 2);
      if (KANA_DIGRAPHS[pair]) {
        out += KANA_DIGRAPHS[pair];
        i++;
      } else if (KANA_SINGLES[ch]) {
        out += KANA_SINGLES[ch];
      } else {
        out += ch;
      }
    }
    return out.replace(/\s+/g, " ").trim();
  }

  function romajiWordToHiragana(word) {
    let s = String(word || "").toLowerCase();
    // Expand macrons (Hepburn long vowels: ō -> ou, ū -> uu, ā -> aa, ī -> ii, ē -> ee)
    s = s.replace(/ā/g, "aa").replace(/ī/g, "ii").replace(/ū/g, "uu").replace(/ē/g, "ee").replace(/ō/g, "ou");
    s = foldDiacritics(s).replace(/['’]/g, "");
    if (!s || !/^[a-z]+$/.test(s)) return "";
    let out = "";
    let i = 0;
    while (i < s.length) {
      // Geminate consonant (kk, tt, pp, ss, tch, etc.) -> っ
      if (i + 2 < s.length && s.slice(i, i + 3) === "tch") {
        out += "っ";
        i += 1;
        continue;
      }
      if (i + 1 < s.length && s[i] === s[i + 1] && "bcdfghjklmpqrstvwxyz".includes(s[i])) {
        if (s[i] === "n") {
          out += "ん";
          i += 1;
          continue;
        }
        out += "っ";
        i += 1;
        continue;
      }
      // Match longest mora (3 -> 2 -> 1)
      let matched = false;
      for (const len of [3, 2, 1]) {
        const sub = s.slice(i, i + len);
        if (sub.length === len && ROMAJI_TO_HIRA[sub]) {
          out += ROMAJI_TO_HIRA[sub];
          i += len;
          matched = true;
          break;
        }
      }
      if (matched) continue;
      // Syllabic n (or m before b/p/m, e.g. Shimbun / Roppongi)
      if (s[i] === "n" || (s[i] === "m" && i + 1 < s.length && "bpm".includes(s[i + 1]))) {
        out += "ん";
        i += 1;
        continue;
      }
      return ""; // Not valid Japanese Romaji syllable structure
    }
    return out;
  }

  function romajiToKanaVariants(str) {
    const raw = String(str || "").trim();
    if (!raw || /[\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af]/.test(raw)) return [];
    const tokens = raw.split(/[\s\-–—]+/).filter(Boolean);
    if (!tokens.length || tokens.length > 5) return [];
    const hiraParts = [];
    let totalLetters = 0;
    for (const tok of tokens) {
      const cleanTok = tok.replace(/^[^a-zA-ZāīūēōĀĪŪĒŌ]+|[^a-zA-ZāīūēōĀĪŪĒŌ]+$/g, "");
      if (!cleanTok) continue;
      totalLetters += cleanTok.length;
      const h = romajiWordToHiragana(cleanTok);
      if (!h) return [];
      hiraParts.push(h);
    }
    if (!hiraParts.length || totalLetters < 3) return [];
    const hiraSpaced = hiraParts.join(" ");
    const hiraCompact = hiraParts.join("");
    const kataCompact = hiraganaToKatakana(hiraCompact);
    const out = [];
    const pushU = (v) => {
      if (v && !out.includes(v)) out.push(v);
    };
    pushU(hiraCompact);
    if (hiraSpaced !== hiraCompact) pushU(hiraSpaced);
    pushU(kataCompact);
    return out;
  }

  function collapseSpacedLatin(str) {
    // Converts vaporwave/styled spacing like "t e l e p a t h テレパシー能力者" -> "telepath テレパシー能力者"
    return String(str || "").replace(/(^|[\s(\[])((?:[A-Za-z]\s+){3,}[A-Za-z])(?=$|[\s)\]\u3040-\u9fff])/g, (m, pre, seq) => {
      return pre + seq.replace(/\s+/g, "");
    });
  }

  function generateCrossScriptVariants(raw, opts = {}) {
    const src = String(raw || "").trim();
    if (!src) return [];
    const out = [];
    const srcLower = src.toLowerCase();
    const pushV = (v) => {
      const s = String(v || "").replace(/\s+/g, " ").trim();
      if (!s || s.length < 2) return;
      if (s.toLowerCase() === srcLower) return;
      if (!out.some((x) => x.toLowerCase() === s.toLowerCase())) out.push(s);
    };

    // 1. Collapse styled single-letter Latin spacing (e.g. "t e l e p a t h テレパシー能力者")
    const collapsed = collapseSpacedLatin(src);
    if (collapsed !== src) pushV(collapsed);

    // 2. Split bilingual bracketed / slashed forms (e.g. "青葉市子 [Ichiko Aoba]", "坂本龍一 / Ryuichi Sakamoto")
    const bracketMatch = src.match(/^(.+?)\s*[\[(（]([^[\]()（）]+)[\])）]\s*$/);
    if (bracketMatch) {
      const left = bracketMatch[1].trim();
      const right = bracketMatch[2].trim();
      const leftCjk = /[\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af\u0400-\u04ff]/.test(left);
      const rightCjk = /[\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af\u0400-\u04ff]/.test(right);
      if (leftCjk !== rightCjk) {
        pushV(left);
        pushV(right);
      }
    }
    const slashParts = src.split(/\s+\/\s+/).map((p) => p.trim()).filter(Boolean);
    if (slashParts.length === 2) {
      const p0Cjk = /[\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af\u0400-\u04ff]/.test(slashParts[0]);
      const p1Cjk = /[\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af\u0400-\u04ff]/.test(slashParts[1]);
      if (p0Cjk !== p1Cjk) {
        pushV(slashParts[0]);
        pushV(slashParts[1]);
      }
    }

    // 3. Mixed Latin + CJK/Kana/Hangul inside one name (e.g. "t e l e p a t h テレパシー能力者")
    const hasLatin = /[A-Za-z]{2,}/.test(collapsed);
    const hasNonLatin = /[\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af]{2,}/.test(collapsed);
    if (hasLatin && hasNonLatin) {
      const latinOnly = collapsed.replace(/[\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af]+/g, " ").replace(/\s+/g, " ").trim();
      const nonLatinOnly = collapsed.replace(/[A-Za-z0-9]+/g, " ").replace(/\s+/g, " ").trim();
      if (latinOnly.length >= 3) pushV(latinOnly);
      if (nonLatinOnly.length >= 2) pushV(nonLatinOnly);
    }

    // 4. Japanese Kana <-> Hepburn Romaji
    if (isPureKanaString(src)) {
      const rom = kanaToRomaji(src);
      if (rom && rom.length >= 3) {
        pushV(rom);
        // Also collapse doubled long vowels (e.g. terepashii -> terepashi)
        const shortRom = rom.replace(/([aeiou])\1+/g, "$1");
        if (shortRom !== rom && shortRom.length >= 3) pushV(shortRom);
      }
    } else if (opts.enableRomajiToKana !== false) {
      for (const kv of romajiToKanaVariants(src)) pushV(kv);
    }

    return out.slice(0, 6);
  }

  function stripEditionNoise(title) {
    let s = String(title || "").trim();
    if (!s) return "";
    s = s.replace(EDITION_NOISE_RE, " ");
    s = s.replace(/\s+[-–—]\s+(?:ep|single|remaster(?:ed)?|deluxe(?:\s+edition)?|expanded(?:\s+edition)?|reissue)\s*$/i, "");
    s = s.replace(/\s+(?:ep|single)$/i, "");
    return s.replace(/\s+/g, " ").trim();
  }

  function normMatchText(str, stripNoise = true) {
    let s = stripNoise ? stripEditionNoise(str) : String(str || "");
    s = foldDiacritics(s).toLowerCase();
    s = s.replace(/[’'`´]/g, "");
    s = s.replace(/&/g, " and ");
    s = s.replace(/[^a-z0-9\u0370-\u03ff\u0400-\u04ff\u0590-\u05ff\u0600-\u06ff\u0900-\u097f\u0e00-\u0e7f\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af]+/g, " ");
    return s.replace(/\s+/g, " ").trim();
  }

  function normCompactText(str, stripNoise = true) {
    return normMatchText(str, stripNoise).replace(/\s+/g, "");
  }

  function tokenizeWords(str) {
    const n = normMatchText(str, true);
    return n ? n.split(" ").filter(Boolean) : [];
  }

  function levenshtein(a, b) {
    const s = String(a || "");
    const t = String(b || "");
    if (s === t) return 0;
    const m = s.length;
    const n = t.length;
    if (!m) return n;
    if (!n) return m;
    if (Math.abs(m - n) > 40) return Math.max(m, n);
    let prev = new Array(n + 1);
    let curr = new Array(n + 1);
    for (let j = 0; j <= n; j++) prev[j] = j;
    for (let i = 1; i <= m; i++) {
      curr[0] = i;
      const sc = s.charCodeAt(i - 1);
      for (let j = 1; j <= n; j++) {
        const cost = sc === t.charCodeAt(j - 1) ? 0 : 1;
        curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      }
      const tmp = prev;
      prev = curr;
      curr = tmp;
    }
    return prev[n];
  }

  function computeTitleSimilarity(a, b) {
    const na = normMatchText(a, true);
    const nb = normMatchText(b, true);
    if (!na || !nb) return 0;
    if (na === nb) return 1;
    const ca = na.replace(/\s+/g, "");
    const cb = nb.replace(/\s+/g, "");
    if (ca === cb) return 0.98; // Handles Deadringer <-> Dead Ringer, A-B <-> A B

    const wa = new Set(na.split(" ").filter(Boolean));
    const wb = new Set(nb.split(" ").filter(Boolean));
    let inter = 0;
    for (const w of wa) if (wb.has(w)) inter++;
    const jaccard = inter / Math.max(1, wa.size + wb.size - inter);

    const maxLen = Math.max(ca.length, cb.length);
    const editSim = 1 - levenshtein(ca, cb) / Math.max(1, maxLen);

    let containBonus = 0;
    const minLen = Math.min(ca.length, cb.length);
    const padA = ` ${na} `;
    const padB = ` ${nb} `;
    if (minLen >= 5 && (padA.includes(padB) || padB.includes(padA))) {
      containBonus = Math.min(0.92, 0.72 + (minLen / maxLen) * 0.2);
    }
    return Math.max(jaccard, editSim, containBonus);
  }

  function stripArtistFromAlbumTitle(albumTitle, artistNames) {
    const base = normMatchText(albumTitle, true);
    if (!base) return "";
    for (const rawArt of artistNames || []) {
      const art = normMatchText(rawArt, false);
      if (!art || art.length < 2) continue;
      if (base.startsWith(`${art} `)) {
        const rest = base.slice(art.length).trim();
        if (rest) return rest;
      }
      if (base.endsWith(` ${art}`)) {
        const rest = base.slice(0, base.length - art.length).trim();
        if (rest) return rest;
      }
    }
    return "";
  }

  function computeAlbumTitleSimilarity(sourceAlbum, ncmAlbum, artistNames = [], artistMatched = false) {
    let best = computeTitleSimilarity(sourceAlbum, ncmAlbum);
    if (!artistMatched || !artistNames || !artistNames.length) return best;
    const strippedSrc = stripArtistFromAlbumTitle(sourceAlbum, artistNames);
    if (strippedSrc) {
      const s1 = computeTitleSimilarity(strippedSrc, ncmAlbum);
      if (s1 > best) best = s1;
    }
    const strippedNcm = stripArtistFromAlbumTitle(ncmAlbum, artistNames);
    if (strippedNcm) {
      const s2 = computeTitleSimilarity(sourceAlbum, strippedNcm);
      if (s2 > best) best = s2;
    }
    if (strippedSrc && strippedNcm) {
      const s3 = computeTitleSimilarity(strippedSrc, strippedNcm);
      if (s3 > best) best = s3;
    }
    return best;
  }

  function computeArtistSimilarity(sourceArtists, ncmArtistNames) {
    const srcList = (Array.isArray(sourceArtists) ? sourceArtists : [sourceArtists])
      .map((x) => (typeof x === "string" ? x : x && x.name ? x.name : ""))
      .map((s) => s.trim())
      .filter(Boolean);
    const ncmList = (Array.isArray(ncmArtistNames) ? ncmArtistNames : [ncmArtistNames])
      .map((x) => (typeof x === "string" ? x : x && x.name ? x.name : ""))
      .map((s) => s.trim())
      .filter(Boolean);
    if (!srcList.length || !ncmList.length) return 0;

    let best = 0;
    for (const sa of srcList) {
      for (const na of ncmList) {
        const sim = computeTitleSimilarity(sa, na);
        if (sim > best) best = sim;
        // Also compare without leading "The "
        const saNoThe = sa.replace(/^the\s+/i, "");
        const naNoThe = na.replace(/^the\s+/i, "");
        if (saNoThe !== sa || naNoThe !== na) {
          const sim2 = computeTitleSimilarity(saNoThe, naNoThe);
          if (sim2 > best) best = sim2;
        }
      }
    }
    return best;
  }

  function parseDurationToSec(raw) {
    if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
      return raw > 10000 ? Math.round(raw / 1000) : Math.round(raw);
    }
    const s = String(raw || "").trim();
    if (!s) return null;
    const m = s.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
    if (!m) return null;
    if (m[3] !== undefined) {
      return parseInt(m[1], 10) * 3600 + parseInt(m[2], 10) * 60 + parseInt(m[3], 10);
    }
    return parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
  }

  function formatSec(sec) {
    if (sec === null || sec === undefined || !Number.isFinite(sec) || sec <= 0) return "-";
    const s = Math.round(sec);
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${m}:${String(r).padStart(2, "0")}`;
  }

  function safeJsonParse(text) {
    try {
      return JSON.parse(String(text || ""));
    } catch (_) {
      return null;
    }
  }

  function trimNcmQuery(str, maxLen = 28) {
    const clean = String(str || "").replace(/\s+/g, " ").trim();
    if (clean.length <= maxLen) return clean;
    // Cut on word boundary near maxLen so we don't chop a word in half
    const cut = clean.slice(0, maxLen);
    const lastSpace = cut.lastIndexOf(" ");
    if (lastSpace >= Math.floor(maxLen * 0.55)) {
      return cut.slice(0, lastSpace).trim();
    }
    return cut.trim();
  }

  function stripSensitiveWords(str) {
    return String(str || "")
      .replace(NCM_SENSITIVE_WORD_RE, " ")
      .replace(/\b[a-z]\*{2,}\b/gi, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function hasSensitiveWords(str) {
    const s = String(str || "");
    NCM_SENSITIVE_WORD_RE.lastIndex = 0;
    return NCM_SENSITIVE_WORD_RE.test(s) || /\b[a-z]\*{2,}\b/i.test(s);
  }

  function buildOrpheusUrl(type, id, cmd = "play") {
    const cleanId = String(id || "").trim();
    if (!cleanId) return "";
    const payload = {
      type: String(type || "album"),
      id: cleanId,
      cmd: String(cmd || "play"),
      channel: "webset",
    };
    try {
      const json = JSON.stringify(payload);
      const b64 = typeof btoa === "function" ? btoa(json) : Buffer.from(json, "utf8").toString("base64");
      return `orpheus://${b64}`;
    } catch (_) {
      return "";
    }
  }

  function buildNcmWebUrl(type, id) {
    const cleanId = String(id || "").trim();
    if (!cleanId) return "";
    if (type === "artist") return `https://music.163.com/#/artist?id=${cleanId}`;
    if (type === "song") return `https://music.163.com/#/song?id=${cleanId}`;
    return `https://music.163.com/#/album?id=${cleanId}`;
  }

  function classifyNcmTrackPlayability(song) {
    const priv = (song && song.privilege) || {};
    const st = typeof priv.st === "number" ? priv.st : typeof song.st === "number" ? song.st : 0;
    const fee = typeof priv.fee === "number" ? priv.fee : typeof song.fee === "number" ? song.fee : 0;
    const pl = typeof priv.pl === "number" ? priv.pl : 0;
    const fl = typeof priv.fl === "number" ? priv.fl : 0;
    const maxbr = Number(priv.maxbr || 0);
    const maxBrLevel = String(priv.maxBrLevel || priv.playMaxBrLevel || "").toLowerCase();

    // No copyright / greyed out
    if (st < 0 || (fee === 0 && pl === 0 && fl === 0 && !priv.payed)) {
      return { status: "grey", label: "无版权/灰歌", playable: false, quality: "无音源", qualityRank: 0, fee, st };
    }

    let quality = "标准 128k";
    let qualityRank = 1;
    if (maxBrLevel === "jymaster") {
      quality = "超清母带";
      qualityRank = 6;
    } else if (maxBrLevel === "sky") {
      quality = "沉浸环绕";
      qualityRank = 5;
    } else if (maxBrLevel === "hires" || maxbr > 999000 || (song && song.hr)) {
      quality = "Hi-Res";
      qualityRank = 5;
    } else if (maxBrLevel === "lossless" || maxbr >= 999000 || (song && song.sq)) {
      quality = "SQ 无损";
      qualityRank = 4;
    } else if (maxBrLevel === "exhigh" || maxbr >= 320000 || (song && song.h)) {
      quality = "HQ 320k";
      qualityRank = 3;
    } else if (maxBrLevel === "higher" || maxbr >= 192000 || (song && song.m)) {
      quality = "较高 192k";
      qualityRank = 2;
    }

    if (fee === 4) {
      return { status: "paid", label: "数字专辑付费", playable: false, quality, qualityRank, fee, st };
    }
    if (fee === 1) {
      return { status: "vip", label: "VIP 可听", playable: true, quality, qualityRank, fee, st };
    }
    if (fee === 8) {
      return { status: "vip_sq", label: "免费/VIP无损", playable: true, quality, qualityRank, fee, st };
    }
    return { status: "free", label: "免费可听", playable: true, quality, qualityRank, fee, st };
  }

  function summarizeAlbumPlayability(songs, albumObj) {
    const list = Array.isArray(songs) ? songs : [];
    const counts = { total: list.length, free: 0, vip: 0, paid: 0, grey: 0 };
    let bestQualityRank = 0;
    let bestQualityLabel = "无音源";
    const albumCopyrightId = Number((albumObj && albumObj.copyrightId) || 0);
    let licensedCount = 0;
    let communityCount = 0;

    const trackDetails = list.map((s, idx) => {
      const p = classifyNcmTrackPlayability(s);
      if (p.status === "free" || p.status === "vip_sq") counts.free++;
      else if (p.status === "vip") counts.vip++;
      else if (p.status === "paid") counts.paid++;
      else counts.grey++;

      if ((p.playable || p.status === "paid") && (p.qualityRank || 0) > bestQualityRank) {
        bestQualityRank = p.qualityRank || 0;
        bestQualityLabel = p.quality;
      }
      const songCp = Number((s && s.cp) || 0);
      const isLicensed = songCp > 0;
      if (isLicensed) licensedCount++;
      else communityCount++;
      const ars = (s && (s.ar || s.artists)) || [];
      const trackAliases = [...((s && s.alia) || []), ...((s && s.tns) || [])]
        .map((x) => String(x || "").trim())
        .filter(Boolean);
      return {
        index: idx + 1,
        id: String((s && s.id) || ""),
        title: String((s && s.name) || "").trim(),
        aliases: trackAliases,
        artists: ars.map((a) => String((a && a.name) || "").trim()).filter(Boolean),
        durationSec: parseDurationToSec(s && (s.dt || s.duration)),
        cp: songCp,
        isLicensed,
        sourceTag: isLicensed ? "版权库" : "社区/无归属",
        playability: p,
        webUrl: buildNcmWebUrl("song", s && s.id),
        orpheusUrl: buildOrpheusUrl("song", s && s.id, "play"),
      };
    });

    const hasPositiveCp = albumCopyrightId > 0 || licensedCount > 0;
    let sourceType = "community";
    let sourceTag = "社区/无版权归属";
    if (licensedCount > 0 && communityCount > 0) {
      sourceType = "mixed";
      sourceTag = `混合来源 (${licensedCount}版权/${communityCount}社区)`;
    } else if (hasPositiveCp) {
      sourceType = "licensed";
      sourceTag = "版权库";
    }

    const playableCount = counts.free + counts.vip;
    let overallStatus = "grey";
    let overallLabel = "暂无曲目";
    if (counts.total === 0) {
      overallStatus = "empty";
      overallLabel = "空专辑（0 首）";
    } else if (playableCount === 0 && counts.paid > 0) {
      overallStatus = "paid";
      overallLabel = `需购买数字专辑 (${counts.paid}/${counts.total})`;
    } else if (playableCount === 0) {
      overallStatus = "grey";
      overallLabel = `全部灰歌无版权 (0/${counts.total})`;
    } else if (counts.grey > 0) {
      overallStatus = "partial";
      overallLabel = `部分可听 (${playableCount}/${counts.total}，${counts.grey} 首灰歌)`;
    } else if (counts.vip > 0) {
      overallStatus = "vip";
      overallLabel = `全曲可听 (${counts.total}/${counts.total}，含 VIP)`;
    } else {
      overallStatus = "free";
      overallLabel = `全曲免费可听 (${counts.total}/${counts.total})`;
    }

    return {
      counts,
      playableCount,
      overallStatus,
      overallLabel,
      bestQualityLabel,
      sourceType,
      sourceTag,
      hasPositiveCp,
      albumCopyrightId,
      licensedCount,
      communityCount,
      tracks: trackDetails,
    };
  }

  function isDistinctiveTrackTitle(title) {
    const raw = String(title || "").trim();
    if (!raw) return false;
    const stripped = stripEditionNoise(raw);
    if (!stripped) return false;
    if (GENERIC_TRACK_TITLE_RE.test(stripped)) return false;
    const compact = normCompactText(stripped, true);
    if (compact.length < 4) return false;
    if (/^\d+$/.test(compact)) return false;
    return true;
  }

  function pickDistinctiveTracks(tracks, albumTitle = "", limit = 3) {
    const albNorm = normCompactText(albumTitle, true);
    const scored = [];
    const seen = new Set();
    for (const t of tracks || []) {
      const title = String((t && t.title) || (typeof t === "string" ? t : "")).trim();
      if (!isDistinctiveTrackTitle(title)) continue;
      const clean = stripEditionNoise(title);
      const compact = normCompactText(clean, true);
      if (seen.has(compact)) continue;
      seen.add(compact);

      const words = tokenizeWords(clean);
      let score = Math.min(20, compact.length);
      if (words.length >= 2 && words.length <= 5) score += 12;
      if (words.length >= 3) score += 6;
      // Avoid picking a track with the exact same name as the album if we have other options
      if (albNorm && compact === albNorm) score -= 8;
      if (hasSensitiveWords(clean)) score -= 10;
      scored.push({ title: clean, rawTitle: title, durationSec: parseDurationToSec(t && t.durationSec), score });
    }
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, limit);
  }

  function isUltraAmbiguousAlbum(input) {
    const albCompact = normCompactText(input.album || "", true);
    const artCompact = normCompactText((input.artists && input.artists[0]) || input.artist || "", true);
    const weakAlbum = albCompact.length <= 3 || GENERIC_ALBUM_TITLE_RE.test(stripEditionNoise(input.album || ""));
    const weakArtist = artCompact.length <= 3;
    const distinctiveTracks = pickDistinctiveTracks(input.tracks || [], input.album || "", 3);
    return weakAlbum && weakArtist && distinctiveTracks.length === 0;
  }

  function alignTracklists(sourceTracks, ncmTracks) {
    const src = (sourceTracks || []).map((t, idx) => ({
      index: idx + 1,
      title: String((t && t.title) || (typeof t === "string" ? t : "")).trim(),
      altTitle: String((t && t.altTitle) || "").trim(),
      durationSec: parseDurationToSec(t && (t.durationSec ?? t.duration_sec ?? t.duration)),
    }));
    const ncm = Array.isArray(ncmTracks) ? ncmTracks : [];
    const usedNcm = new Set();
    const pairs = [];
    let matchedCount = 0;
    let strongCount = 0;

    for (const st of src) {
      let bestIdx = -1;
      let bestScore = 0;
      let bestDurDiff = null;
      const srcVariants = [st.title];
      if (st.altTitle && st.altTitle.toLowerCase() !== st.title.toLowerCase()) srcVariants.push(st.altTitle);
      if (isPureKanaString(st.title)) {
        const r = kanaToRomaji(st.title);
        if (r) srcVariants.push(r);
      }

      for (let j = 0; j < ncm.length; j++) {
        if (usedNcm.has(j)) continue;
        const nt = ncm[j];
        const ncmVariants = [nt.title, ...((nt.aliases || []).slice(0, 3))].filter(Boolean);
        if (isPureKanaString(nt.title)) {
          const r = kanaToRomaji(nt.title);
          if (r) ncmVariants.push(r);
        }
        let titleSim = 0;
        for (const sv of srcVariants) {
          for (const nv of ncmVariants) {
            const sim = computeTitleSimilarity(sv, nv);
            if (sim > titleSim) titleSim = sim;
          }
        }
        const durDiff =
          st.durationSec && nt.durationSec ? Math.abs(st.durationSec - nt.durationSec) : null;
        let combined = titleSim;
        if (durDiff !== null) {
          if (durDiff <= 3) combined += 0.14;
          else if (durDiff <= 6) combined += 0.07;
          else if (durDiff >= 25 && titleSim < 0.85) combined -= 0.18;
        }
        // Slight preference for nearby track position when titles are short/ambiguous
        if (Math.abs(st.index - nt.index) <= 1 && titleSim >= 0.6) combined += 0.04;
        if (combined > bestScore) {
          bestScore = combined;
          bestIdx = j;
          bestDurDiff = durDiff;
        }
      }

      if (bestIdx >= 0 && bestScore >= 0.62) {
        usedNcm.add(bestIdx);
        matchedCount++;
        if (bestScore >= 0.85) strongCount++;
        pairs.push({
          source: st,
          ncm: ncm[bestIdx],
          score: Math.min(1, bestScore),
          durationDiffSec: bestDurDiff,
          matched: true,
        });
      } else {
        pairs.push({
          source: st,
          ncm: null,
          score: 0,
          durationDiffSec: null,
          matched: false,
        });
      }
    }

    const unmatchedNcm = ncm.filter((_, idx) => !usedNcm.has(idx));
    const denom = Math.max(1, src.length);
    const matchRate = src.length ? matchedCount / denom : 0;

    return {
      sourceCount: src.length,
      ncmCount: ncm.length,
      matchedCount,
      strongCount,
      matchRate,
      pairs,
      unmatchedNcm,
    };
  }

  // =========================================================================
  // Pure-JS NetEase weapi Encryption (WebCrypto AES-128-CBC + BigInt RSA)
  // Zero external dependencies; runs in modern browsers and Node 18+.
  // =========================================================================
  const WEAPI_IV = "0102030405060708";
  const WEAPI_PRESET_KEY = "0CoJUm6Qyw8W8jud";
  const WEAPI_B64_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const WEAPI_MODULUS =
    "00e0b509f6259df8642dbc35662901477df22677ec152b5ff68ace615bb7b725152b3ab17a876aea8a5aa76d2e417629ec4ee341f56135fccf695280104e0312ecbda92557c93870114af6c9d05c4f7f0c3685b7a46bee255932575cce10b424d813cfe4875d3e82047b97ddef52741d546b8e289dc6935b3ece0462db0a22b8e7";
  const WEAPI_EXPONENT = "010001";
  const WEAPI_N = typeof BigInt === "function" ? BigInt("0x" + WEAPI_MODULUS) : null;
  const WEAPI_E = typeof BigInt === "function" ? BigInt("0x" + WEAPI_EXPONENT) : null;

  function bytesToBase64(bytes) {
    if (typeof btoa === "function") {
      let bin = "";
      const chunk = 0x8000;
      for (let i = 0; i < bytes.length; i += chunk) {
        bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
      }
      return btoa(bin);
    }
    if (typeof Buffer !== "undefined") {
      return Buffer.from(bytes).toString("base64");
    }
    throw new Error("Base64 encoder unavailable");
  }

  function getSubtleCrypto() {
    const c = (typeof crypto !== "undefined" && crypto) || (typeof globalThis !== "undefined" && globalThis.crypto);
    return c && c.subtle ? c : null;
  }

  async function weapiAesEncrypt(text, keyStr) {
    const c = getSubtleCrypto();
    if (!c) throw new Error("WebCrypto AES-CBC unavailable");
    const enc = new TextEncoder();
    const cryptoKey = await c.subtle.importKey("raw", enc.encode(keyStr), { name: "AES-CBC" }, false, ["encrypt"]);
    const encrypted = await c.subtle.encrypt(
      { name: "AES-CBC", iv: enc.encode(WEAPI_IV) },
      cryptoKey,
      enc.encode(text)
    );
    return bytesToBase64(new Uint8Array(encrypted));
  }

  function weapiRsaEncrypt(text) {
    if (!WEAPI_N || !WEAPI_E) throw new Error("BigInt RSA unavailable");
    const bytes = new TextEncoder().encode(text);
    let m = 0n;
    for (let i = 0; i < bytes.length; i++) {
      m = (m << 8n) | BigInt(bytes[i]);
    }
    let res = 1n;
    let base = m % WEAPI_N;
    let exp = WEAPI_E;
    while (exp > 0n) {
      if (exp & 1n) res = (res * base) % WEAPI_N;
      base = (base * base) % WEAPI_N;
      exp >>= 1n;
    }
    return res.toString(16).padStart(256, "0");
  }

  function weapiRandomKey() {
    const c = getSubtleCrypto();
    const bytes = new Uint8Array(16);
    if (c && typeof c.getRandomValues === "function") {
      c.getRandomValues(bytes);
    } else {
      for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
    }
    let out = "";
    for (let i = 0; i < 16; i++) out += WEAPI_B64_CHARS[bytes[i] % 64];
    return out;
  }

  async function weapiForm(payload) {
    const text = JSON.stringify(payload || {});
    const secret = weapiRandomKey();
    const first = await weapiAesEncrypt(text, WEAPI_PRESET_KEY);
    const params = await weapiAesEncrypt(first, secret);
    const encSecKey = weapiRsaEncrypt(secret.split("").reverse().join(""));
    return { params, encSecKey };
  }

  const MONTH_NAME_MAP = {
    jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4,
    may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8,
    sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
  };

  function formatPublishDate(raw) {
    if (raw === null || raw === undefined || raw === "") return "";
    if (typeof raw === "number" && Number.isInteger(raw) && raw >= 1850 && raw <= 2100) {
      return String(raw);
    }
    if (typeof raw === "number" || /^-?\d{7,14}$/.test(String(raw).trim())) {
      const ms = Number(raw);
      if (!Number.isFinite(ms) || Math.abs(ms) < 1000000 || ms < -2208988800000 || ms > 4133980799999) {
        return "";
      }
      // NetEase publishTime timestamps represent Beijing time (UTC+8) midnight
      const d = new Date(ms + 8 * 3600 * 1000);
      const y = d.getUTCFullYear();
      const mo = d.getUTCMonth() + 1;
      const da = d.getUTCDate();
      if (y < 1900 || y > 2100) return "";
      return `${y}/${String(mo).padStart(2, "0")}/${String(da).padStart(2, "0")}`;
    }
    const s = String(raw).replace(/\s+/g, " ").trim();
    if (!s) return "";
    let m = s.match(/(?:^|\D)(19\d{2}|20\d{2})[-/.年](\d{1,2})[-/.月](\d{1,2})(?:日)?(?=$|\D)/);
    if (m) {
      const mo = parseInt(m[2], 10);
      const da = parseInt(m[3], 10);
      if (mo >= 1 && mo <= 12 && da >= 1 && da <= 31) {
        return `${m[1]}/${String(mo).padStart(2, "0")}/${String(da).padStart(2, "0")}`;
      }
    }
    m = s.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,9})\.?,?\s+(19\d{2}|20\d{2})\b/i);
    if (m) {
      const mo = MONTH_NAME_MAP[m[2].toLowerCase()];
      const da = parseInt(m[1], 10);
      if (mo && da >= 1 && da <= 31) {
        return `${m[3]}/${String(mo).padStart(2, "0")}/${String(da).padStart(2, "0")}`;
      }
    }
    m = s.match(/\b([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(19\d{2}|20\d{2})\b/i);
    if (m) {
      const mo = MONTH_NAME_MAP[m[1].toLowerCase()];
      const da = parseInt(m[2], 10);
      if (mo && da >= 1 && da <= 31) {
        return `${m[3]}/${String(mo).padStart(2, "0")}/${String(da).padStart(2, "0")}`;
      }
    }
    m = s.match(/(?:^|\D)(19\d{2}|20\d{2})[-/.年](\d{1,2})(?:月)?(?=$|\D)/);
    if (m) {
      const mo = parseInt(m[2], 10);
      if (mo >= 1 && mo <= 12) return `${m[1]}/${String(mo).padStart(2, "0")}`;
    }
    m = s.match(/\b([A-Za-z]{3,9})\.?,?\s+(19\d{2}|20\d{2})\b/i);
    if (m && MONTH_NAME_MAP[m[1].toLowerCase()]) {
      return `${m[2]}/${String(MONTH_NAME_MAP[m[1].toLowerCase()]).padStart(2, "0")}`;
    }
    m = s.match(/\b(19\d{2}|20\d{2})\b/);
    return m ? m[1] : "";
  }

  function extractYear(raw) {
    if (typeof raw === "number") {
      if (Number.isInteger(raw) && raw >= 1850 && raw <= 2100) return raw;
      if (Number.isFinite(raw) && Math.abs(raw) >= 1000000 && raw >= -2208988800000 && raw <= 4133980799999) {
        const y = new Date(raw + 8 * 3600 * 1000).getUTCFullYear();
        return y >= 1900 && y <= 2100 ? y : null;
      }
      return null;
    }
    const m = String(raw || "").match(/\b(19\d{2}|20\d{2})\b/);
    return m ? parseInt(m[1], 10) : null;
  }

  const NCM_SEARCH_ROUTES = [
    "/api/cloudsearch/pc",
    "/api/search/get",
    "/weapi/cloudsearch/pc",
    "/weapi/search/get",
  ];
  const NCM_SEARCH_KEYS = {
    1: ["songs", "songCount"],
    10: ["albums", "albumCount"],
    100: ["artists", "artistCount"],
  };
  const SEARCH_CACHE_STORAGE_KEY = "ncm_rc_search_cache_v1";
  const SEARCH_BUDGET_STORAGE_KEY = "ncm_rc_search_budget_v1";

  function classifyNcmResponseKind(resp, json) {
    const status = Number((resp && resp.status) || 0);
    const code = json && json.code !== undefined ? Number(json.code) : NaN;
    if (
      [403, 405, 429, 503].includes(status) ||
      [-460, -462, 405, 429, 503, 8821].includes(code)
    ) {
      return "blocked";
    }
    if (status === 401 || code === 301 || code === 401) return "auth";
    if (!status) return "network";
    if ([404, 501].includes(status) || [404, 501].includes(code)) return "unsupported";
    return status === 200 && code === 200 ? "success" : "error";
  }

  function parseRetryAfterHeaderMs(headersStr) {
    const m = String(headersStr || "").match(/^retry-after:\s*([^\r\n]+)/im);
    if (!m) return 0;
    const val = m[1].trim();
    if (/^\d+$/.test(val)) return parseInt(val, 10) * 1000;
    const ts = Date.parse(val);
    return Number.isFinite(ts) ? Math.max(0, ts - Date.now()) : 0;
  }

  function extractCsrfFromHeaders(headersStr) {
    const m = String(headersStr || "").match(/__csrf=([A-Za-z0-9]+)/);
    return m ? m[1] : "";
  }

  function createNcmResourceEngine(options = {}) {
    const requestFn = options.requestFn;
    if (typeof requestFn !== "function") {
      throw new Error("createNcmResourceEngine requires a requestFn(url, opts) function");
    }
    const storage = options.storage || null;
    const getCsrfTokenOpt = typeof options.getCsrfToken === "function" ? options.getCsrfToken : null;

    const apiCache = new Map();
    const mbMinGapMs =
      typeof options.mbMinGapMs === "number" && Number.isFinite(options.mbMinGapMs)
        ? Math.max(0, options.mbMinGapMs)
        : 1250;
    let mbNextAllowedAt = 0;
    let mbCooldownUntil = 0;
    let mbSerialChain = Promise.resolve();

    function needsAutoMusicBrainzCrossLang({ album = "", artists = [] } = {}) {
      const texts = [String(album || ""), ...(artists || []).map((a) => String(a || ""))].filter(Boolean);
      for (const t of texts) {
        // Non-Latin scripts: CJK, Kana, Hangul, Cyrillic, Greek, Hebrew, Arabic, Devanagari, Thai
        if (/[\u0370-\u03FF\u0400-\u04FF\u0590-\u06FF\u0900-\u097F\u0E00-\u0E7F\u3040-\u30FF\u4E00-\u9FFF\uAC00-\uD7AF]/.test(t)) {
          return true;
        }
        // Hepburn Romaji macrons (strong signal of romanized Japanese on RYM/Discogs)
        if (/[āīūēōĀĪŪĒŌ]/.test(t)) return true;
      }
      // Ultra-short non-ASCII symbol artist name (e.g. Ø, µ-Ziq, †‡†)
      const primary = String((artists && artists[0]) || "").trim();
      if (primary && primary.length <= 4 && /[^\x00-\x7F]/.test(primary)) return true;
      return false;
    }

    function mbRunSerialized(fn) {
      const task = mbSerialChain.then(async () => {
        const wait = Math.max(0, mbNextAllowedAt - Date.now());
        if (wait > 0) await sleepMs(wait);
        try {
          return await fn();
        } finally {
          mbNextAllowedAt = Date.now() + mbMinGapMs;
        }
      });
      mbSerialChain = task.catch(() => {});
      return task;
    }

    async function mbFetchJson(url, opts = {}) {
      const maxRetries = typeof opts.maxRetries === "number" ? opts.maxRetries : 0;
      const deadlineAt = Number(opts.deadlineAt || 0);
      const forceBypassCooldown = !!opts.force;
      if (!forceBypassCooldown && mbCooldownUntil > Date.now()) {
        return { data: null, rateLimited: true };
      }
      const backoffs = mbMinGapMs > 0 ? [1000, 1800] : [10, 10];
      let sawRateLimit = false;
      for (let attempt = 0; attempt <= maxRetries; attempt++) {
        const remain = deadlineAt ? deadlineAt - Date.now() : 4000;
        if (deadlineAt && remain < 900) break;
        const reqTimeout = Math.max(1500, Math.min(3800, remain));
        try {
          const resp = await mbRunSerialized(() =>
            requestFn(url, {
              method: "GET",
              headers: {
                Accept: "application/json",
                "User-Agent": `NCMAlbumHelper/${CORE_VERSION} ( https://github.com/Lucien23s/ncm-album-helper )`,
              },
              anonymous: true,
              timeout: reqTimeout,
            })
          );
          if (resp && resp.status === 200) {
            return { data: safeJsonParse(resp.text), rateLimited: false };
          }
          const st = resp ? resp.status : 0;
          if (st === 503 || st === 429 || st === 502 || st === 504) {
            sawRateLimit = true;
            if (mbMinGapMs > 0) mbCooldownUntil = Date.now() + 3 * 60 * 1000;
            if (attempt < maxRetries && (!deadlineAt || deadlineAt - Date.now() > 1600)) {
              const waitMs = Math.min(2000, backoffs[attempt] || 1000);
              await sleepMs(waitMs);
              continue;
            }
          }
          return { data: null, rateLimited: sawRateLimit };
        } catch (_) {
          if (attempt < maxRetries && (!deadlineAt || deadlineAt - Date.now() > 1500)) {
            await sleepMs(backoffs[attempt] || 900);
            continue;
          }
          return { data: null, rateLimited: sawRateLimit };
        }
      }
      return { data: null, rateLimited: sawRateLimit };
    }

    function classifyScriptBucket(str) {
      const s = String(str || "");
      if (/[\u3040-\u30FF]/.test(s)) return "ja_kana";
      if (/[\uAC00-\uD7AF]/.test(s)) return "hangul";
      if (/[\u4E00-\u9FFF]/.test(s)) return "cjk";
      if (/[\u0400-\u04FF]/.test(s)) return "cyrillic";
      if (/[\u0370-\u03FF]/.test(s)) return "greek";
      if (/[A-Za-z]/.test(s)) return "latin";
      return "other";
    }

    function escapeMbPhrase(str) {
      return String(str || "")
        .replace(/["\\]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
    }

    function rankMusicBrainzAliases(rawAliases, sourceNames = [], maxCount = 6) {
      const srcList = (sourceNames || []).map((x) => String(x || "").trim()).filter(Boolean);
      const srcLower = new Set(srcList.map((x) => x.toLowerCase()));
      const srcBuckets = new Set(srcList.map(classifyScriptBucket));
      const localeWeight = (loc) => {
        const l = String(loc || "").toLowerCase();
        if (!l) return 0;
        if (l === "zh_hans" || l === "zh-cn" || l === "zh_cn" || l === "zh") return 36;
        if (l === "zh_hant" || l === "zh-tw" || l === "zh-hk" || l === "zh_tw" || l === "zh_hk") return 30;
        if (l.startsWith("ja")) return 30;
        if (l.startsWith("en")) return 28;
        if (l.startsWith("ko")) return 24;
        if (l.startsWith("ru")) return 18;
        if (/^(?:fr|de|es|it|pt|pl|uk|el)/.test(l)) return 10;
        return 2;
      };

      const bestByKey = new Map();
      for (const al of Array.isArray(rawAliases) ? rawAliases : []) {
        const name = String(typeof al === "string" ? al : (al && al.name) || "").trim();
        if (!name || name.length > 80) continue;
        const hasNonAscii = /[^\x00-\x7F]/.test(name);
        if (!hasNonAscii && name.length < 2) continue;
        const lk = name.toLowerCase();
        if (srcLower.has(lk)) continue;

        const bucket = classifyScriptBucket(name);
        const diffScript = !srcBuckets.has(bucket);
        const type = String((al && al.type) || "");
        const loc = String((al && al.locale) || "");

        // Skip same-script typo search hints
        if (type === "Search hint" && !diffScript) {
          const sameSim = srcList.length ? Math.max(...srcList.map((s) => computeTitleSimilarity(s, name))) : 0;
          if (sameSim >= 0.72) continue;
        }

        let score = localeWeight(loc);
        if (diffScript) score += 42;
        if (al && al.primary) score += 16;
        if (type === "Artist name" || type === "Legal name" || type === "Release group name") score += 12;
        else if (type === "Search hint") score -= 14;
        if (al && al.ended) score -= 4;
        // Prefer concise clean names over comma-inverted sort names
        if (!/,/.test(name)) score += 4;

        const prev = bestByKey.get(lk);
        if (!prev || score > prev.score) {
          bestByKey.set(lk, { name, score });
        }
      }

      return Array.from(bestByKey.values())
        .sort((a, b) => b.score - a.score)
        .slice(0, maxCount)
        .map((x) => x.name);
    }

    async function fetchMusicBrainzCrossLanguageInfo({ album = "", artists = [], aliases = [], year = 0, isVA = false, force = false } = {}) {
      const cleanAlb = stripEditionNoise(album) || String(album || "").trim();
      const srcArtists = (artists || []).map((a) => String(a || "").trim()).filter(Boolean);
      const primaryArt = srcArtists[0] || "";
      const allSrcArtists = [...new Set([...srcArtists, ...(aliases || []).map((a) => String(a || "").trim()).filter(Boolean)])];
      const cacheKey = `MB_XLANG:${primaryArt.toLowerCase()}::${cleanAlb.toLowerCase()}::${year || ""}`;
      if (!force && apiCache.has(cacheKey)) return apiCache.get(cacheKey);

      const empty = { artistAliases: [], relatedArtists: [], albumAliases: [], mbArtistId: "", mbReleaseGroupId: "", rateLimited: false };
      if (!primaryArt && !cleanAlb) return empty;
      if (!force && mbCooldownUntil > Date.now()) return { ...empty, rateLimited: true };

      const budgetMs = force ? 8000 : 4500;
      const deadlineAt = Date.now() + budgetMs;
      const mbOpts = { maxRetries: force ? 1 : 0, deadlineAt, force };
      const hasTime = () => Date.now() + 1100 < deadlineAt;
      let rateLimited = false;

      const artistAliasPool = [];
      const relatedArtistPool = [];
      const albumAliasPool = [];
      const srcAlbLower = new Set([String(album || "").trim().toLowerCase(), cleanAlb.toLowerCase()].filter(Boolean));
      const srcArtLower = new Set(srcArtists.map((a) => a.toLowerCase()));

      const pushUniqueStr = (list, raw, skipSet = null) => {
        const s = String(raw || "").trim();
        if (!s || s.length > 90) return;
        const hasNonAscii = /[^\x00-\x7F]/.test(s);
        if (!hasNonAscii && s.length < 2) return;
        const lk = s.toLowerCase();
        if (skipSet && skipSet.has(lk)) return;
        if (!list.some((x) => x.toLowerCase() === lk)) list.push(s);
      };

      let mbArtistId = "";
      let mbReleaseGroupId = "";
      let matchedRgYear = 0;

      // Step 1: Release-Group search (locks exact artist even for 1-char/special-char names like Ø + Metri!)
      if (cleanAlb && (primaryArt || isVA) && hasTime()) {
        const qAlb = escapeMbPhrase(cleanAlb);
        const qArt = escapeMbPhrase(primaryArt);
        const qs =
          primaryArt && !isVA
            ? `releasegroup:"${qAlb}" AND artist:"${qArt}"`
            : `releasegroup:"${qAlb}"`;
        const rgRes = await mbFetchJson(
          `https://musicbrainz.org/ws/2/release-group?query=${encodeURIComponent(qs)}&fmt=json&limit=5`,
          mbOpts
        );
        if (rgRes.rateLimited) rateLimited = true;
        const rgData = rgRes.data;
        const rgs = (rgData && rgData["release-groups"]) || [];
        let bestRg = null;
        let bestRgScore = 0;
        for (const rg of rgs) {
          if (!rg || !rg.id || Number(rg.score || 0) < 70) continue;
          const rgArts = (rg["artist-credit"] || [])
            .flatMap((c) => [c && c.name, c && c.artist && c.artist.name])
            .filter(Boolean);
          const rgTitles = [rg.title, ...((rg.releases || []).map((r) => r && r.title))].filter(Boolean);
          const aSim = isVA || !primaryArt ? 0.7 : computeArtistSimilarity(allSrcArtists, rgArts);
          const tSim = rgTitles.length ? Math.max(...rgTitles.map((t) => computeTitleSimilarity(cleanAlb, t))) : 0;
          const rgYear = extractYear(rg["first-release-date"]);
          const yOk = !year || !rgYear || Math.abs(year - rgYear) <= 2;
          const strongDualMbHit = !isVA && !!primaryArt && Number(rg.score || 0) >= 92 && yOk;
          if (strongDualMbHit || ((aSim >= 0.65 || (tSim >= 0.8 && yOk)) && (tSim >= 0.65 || Number(rg.score || 0) >= 90))) {
            const sc = Number(rg.score || 0) + aSim * 40 + tSim * 35 + (yOk && rgYear ? 12 : 0);
            if (sc > bestRgScore) {
              bestRgScore = sc;
              bestRg = rg;
            }
          }
        }
        if (bestRg) {
          mbReleaseGroupId = String(bestRg.id);
          matchedRgYear = extractYear(bestRg["first-release-date"]);
          pushUniqueStr(albumAliasPool, bestRg.title, srcAlbLower);
          for (const rel of bestRg.releases || []) {
            if (!rel || !rel.title) continue;
            const cleanRelTitle = stripEditionNoise(rel.title) || rel.title;
            pushUniqueStr(albumAliasPool, cleanRelTitle, srcAlbLower);
          }
          const primaryAc = (bestRg["artist-credit"] || []).find((c) => c && c.artist && c.artist.id);
          if (primaryAc && !isVA) {
            mbArtistId = String(primaryAc.artist.id);
            pushUniqueStr(artistAliasPool, primaryAc.artist.name, srcArtLower);
            pushUniqueStr(artistAliasPool, primaryAc.name, srcArtLower);
          }
          // Only fetch RG detail if we still lack cross-script album aliases AND have budget left
          if (albumAliasPool.length === 0 && hasTime() && !rateLimited) {
            const rgDetRes = await mbFetchJson(
              `https://musicbrainz.org/ws/2/release-group/${encodeURIComponent(mbReleaseGroupId)}?inc=aliases+releases&fmt=json`,
              mbOpts
            );
            if (rgDetRes.rateLimited) rateLimited = true;
            const rgDet = rgDetRes.data;
            if (rgDet) {
              for (const al of rankMusicBrainzAliases(rgDet.aliases || [], [album, cleanAlb], 6)) {
                pushUniqueStr(albumAliasPool, al, srcAlbLower);
              }
              const sortedRels = [...(rgDet.releases || [])].sort(
                (a, b) => (b && b.status === "Pseudo-Release" ? 1 : 0) - (a && a.status === "Pseudo-Release" ? 1 : 0)
              );
              for (const rel of sortedRels) {
                if (!rel || !rel.title) continue;
                const cleanRel = stripEditionNoise(rel.title) || rel.title;
                if (classifyScriptBucket(cleanRel) !== classifyScriptBucket(cleanAlb) || rel.status === "Pseudo-Release") {
                  pushUniqueStr(albumAliasPool, cleanRel, srcAlbLower);
                }
              }
            }
          }
        }
      }

      // Step 2: Artist cross-language aliases & persona/member relations
      if (primaryArt && !isVA && hasTime() && !rateLimited) {
        if (!mbArtistId) {
          const qArt = escapeMbPhrase(primaryArt);
          const aRes = await mbFetchJson(
            `https://musicbrainz.org/ws/2/artist?query=${encodeURIComponent(`artist:"${qArt}"`)}&fmt=json&limit=5`,
            mbOpts
          );
          if (aRes.rateLimited) rateLimited = true;
          const aData = aRes.data;
          const list = (aData && aData.artists) || [];
          let bestArt = null;
          let bestArtScore = 0;
          for (const a of list) {
            if (!a || !a.id || Number(a.score || 0) < 85) continue;
            const candNames = [a.name, a["sort-name"], ...((a.aliases || []).map((x) => x && x.name))].filter(Boolean);
            const sim = computeArtistSimilarity(allSrcArtists, candNames);
            if (sim >= 0.78) {
              const sc = Number(a.score || 0) + sim * 50;
              if (sc > bestArtScore) {
                bestArtScore = sc;
                bestArt = a;
              }
            }
          }
          if (bestArt) {
            mbArtistId = String(bestArt.id);
            pushUniqueStr(artistAliasPool, bestArt.name, srcArtLower);
            for (const al of rankMusicBrainzAliases(bestArt.aliases || [], allSrcArtists, 6)) {
              pushUniqueStr(artistAliasPool, al, srcArtLower);
            }
          }
        }

        if (mbArtistId && hasTime() && !rateLimited) {
          const aDetRes = await mbFetchJson(
            `https://musicbrainz.org/ws/2/artist/${encodeURIComponent(mbArtistId)}?inc=aliases+artist-rels&fmt=json`,
            mbOpts
          );
          if (aDetRes.rateLimited) rateLimited = true;
          const aDet = aDetRes.data;
          if (aDet) {
            pushUniqueStr(artistAliasPool, aDet.name, srcArtLower);
            for (const al of rankMusicBrainzAliases(aDet.aliases || [], allSrcArtists, 6)) {
              pushUniqueStr(artistAliasPool, al, srcArtLower);
            }
            for (const rel of aDet.relations || []) {
              if (!rel || !rel.artist || !rel.artist.name) continue;
              const rType = String(rel.type || "").toLowerCase();
              const rDir = String(rel.direction || "").toLowerCase();
              const isPersona = rType === "is person" || rType === "artist rename" || rType === "renamed from";
              const isMemberOfThisGroup = (rType === "member of band" || rType === "collaboration") && rDir === "backward";
              if (isPersona || isMemberOfThisGroup) {
                pushUniqueStr(relatedArtistPool, rel.artist.name, srcArtLower);
              }
            }
          }

          // Step 3 (only on explicit manual force OR if budget remains comfortably): same-year RG check
          if (!mbReleaseGroupId && year && albumAliasPool.length === 0 && hasTime() && !rateLimited) {
            const rgListRes = await mbFetchJson(
              `https://musicbrainz.org/ws/2/release-group?artist=${encodeURIComponent(mbArtistId)}&limit=50&fmt=json`,
              mbOpts
            );
            if (rgListRes.rateLimited) rateLimited = true;
            const rgListData = rgListRes.data;
            const yrMatches = ((rgListData && rgListData["release-groups"]) || []).filter((rg) => {
              const y = extractYear(rg && rg["first-release-date"]);
              return y && Math.abs(y - year) <= 1;
            });
            if (yrMatches.length > 0 && yrMatches.length <= 4) {
              for (const rg of yrMatches) {
                const t = stripEditionNoise(rg.title || "") || String(rg.title || "").trim();
                if (t && classifyScriptBucket(t) !== classifyScriptBucket(cleanAlb)) {
                  pushUniqueStr(albumAliasPool, t, srcAlbLower);
                }
              }
            }
          }
        }
      }

      const result = {
        artistAliases: artistAliasPool.slice(0, 6),
        relatedArtists: relatedArtistPool.slice(0, 6),
        albumAliases: albumAliasPool.slice(0, 6),
        mbArtistId,
        mbReleaseGroupId,
        matchedRgYear,
        rateLimited,
      };
      if (!rateLimited || artistAliasPool.length || relatedArtistPool.length || albumAliasPool.length) {
        apiCache.set(cacheKey, result);
      }
      return result;
    }
    const inFlightSearches = new Map();
    let cachedCsrfToken = "";
    let lastRateLimitInfo = null;

    const searchBudget = {
      loaded: false,
      until: 0,
      strikes: 0,
      lastCode: null,
      lastStatus: 0,
      preferred: {},
      cache: new Map(), // key -> { until, result }
      stats: { requests: 0, cacheHits: 0, coalesced: 0, rejections: 0 },
    };

    function loadSearchPersistence() {
      if (searchBudget.loaded) return;
      searchBudget.loaded = true;
      if (!storage || typeof storage.get !== "function") return;
      try {
        const bRaw = storage.get(SEARCH_BUDGET_STORAGE_KEY);
        const b = typeof bRaw === "string" ? safeJsonParse(bRaw) : bRaw;
        if (b && typeof b === "object") {
          if (Number.isFinite(b.until)) searchBudget.until = b.until;
          if (Number.isFinite(b.strikes)) searchBudget.strikes = b.strikes;
          if (Number.isFinite(b.lastCode)) searchBudget.lastCode = b.lastCode;
          if (Number.isFinite(b.lastStatus)) searchBudget.lastStatus = b.lastStatus;
          if (b.preferred && typeof b.preferred === "object") {
            for (const [k, v] of Object.entries(b.preferred)) {
              if (NCM_SEARCH_ROUTES.includes(v)) searchBudget.preferred[k] = v;
            }
          }
        }
      } catch (_) {}
      try {
        const cRaw = storage.get(SEARCH_CACHE_STORAGE_KEY);
        const arr = typeof cRaw === "string" ? safeJsonParse(cRaw) : cRaw;
        const now = Date.now();
        if (Array.isArray(arr)) {
          for (const entry of arr.slice(-180)) {
            if (Array.isArray(entry) && typeof entry[0] === "string" && entry[1] && entry[1].until > now) {
              searchBudget.cache.set(entry[0], entry[1]);
            }
          }
        }
      } catch (_) {}
    }

    function persistSearchBudget() {
      if (!storage || typeof storage.set !== "function") return;
      try {
        storage.set(
          SEARCH_BUDGET_STORAGE_KEY,
          JSON.stringify({
            until: searchBudget.until,
            strikes: searchBudget.strikes,
            lastCode: searchBudget.lastCode,
            lastStatus: searchBudget.lastStatus,
            preferred: searchBudget.preferred,
          })
        );
      } catch (_) {}
    }

    function persistSearchCache() {
      if (!storage || typeof storage.set !== "function") return;
      try {
        const now = Date.now();
        for (const [k, v] of searchBudget.cache) {
          if (!v || v.until <= now) searchBudget.cache.delete(k);
        }
        while (searchBudget.cache.size > 160) {
          searchBudget.cache.delete(searchBudget.cache.keys().next().value);
        }
        const entries = Array.from(searchBudget.cache.entries());
        let serialized = JSON.stringify(entries);
        while (serialized.length > 750000 && entries.length > 20) {
          entries.splice(0, Math.ceil(entries.length * 0.25));
          serialized = JSON.stringify(entries);
        }
        storage.set(SEARCH_CACHE_STORAGE_KEY, serialized);
      } catch (_) {}
    }

    function clearSearchCache() {
      loadSearchPersistence();
      apiCache.clear();
      searchBudget.cache.clear();
      searchBudget.until = 0;
      searchBudget.strikes = 0;
      searchBudget.lastCode = null;
      searchBudget.lastStatus = 0;
      lastRateLimitInfo = null;
      persistSearchBudget();
      persistSearchCache();
    }

    function getSearchHealth() {
      loadSearchPersistence();
      const now = Date.now();
      return {
        cacheEntries: searchBudget.cache.size,
        cooldownRemainingSec: searchBudget.until > now ? Math.ceil((searchBudget.until - now) / 1000) : 0,
        lastCode: searchBudget.lastCode,
        lastStatus: searchBudget.lastStatus,
        preferredRoutes: { ...searchBudget.preferred },
        stats: { ...searchBudget.stats },
      };
    }

    function makeRateLimitError() {
      const waitSec = Math.max(1, Math.ceil((searchBudget.until - Date.now()) / 1000));
      const codeStr = searchBudget.lastCode !== null ? `code ${searchBudget.lastCode}` : `HTTP ${searchBudget.lastStatus || 405}`;
      const err = new Error(
        `网易云搜索触发风控限流（${codeStr}），已自动冷却保护以防进一步限制（并非曲库未收录）。请等待约 ${waitSec} 秒后再试。`
      );
      err.rateLimited = true;
      err.retryAt = searchBudget.until;
      err.code = searchBudget.lastCode;
      err.status = searchBudget.lastStatus;
      return err;
    }

    async function resolveCsrfToken() {
      if (getCsrfTokenOpt) {
        try {
          const t = await getCsrfTokenOpt();
          if (t) {
            cachedCsrfToken = String(t).trim();
            return cachedCsrfToken;
          }
        } catch (_) {}
      }
      return cachedCsrfToken || "";
    }

    async function ncmGet(path, opts = {}) {
      const cacheKey = `GET:${path}`;
      if (!opts.noCache && apiCache.has(cacheKey)) {
        return apiCache.get(cacheKey);
      }
      const url = path.startsWith("http") ? path : `https://music.163.com${path}`;
      const resp = await requestFn(url, {
        method: opts.method || "GET",
        headers: {
          Referer: "https://music.163.com/",
          ...(opts.headers || {}),
        },
        data: opts.data,
        anonymous: opts.anonymous !== undefined ? opts.anonymous : false,
        timeout: opts.timeout || 8000,
      });
      const hdrCsrf = extractCsrfFromHeaders(resp && resp.headers);
      if (hdrCsrf) cachedCsrfToken = hdrCsrf;
      const json = resp && resp.status === 200 ? safeJsonParse(resp.text) : null;
      if (json && !opts.noCache) {
        apiCache.set(cacheKey, json);
      }
      return json;
    }

    async function weapiPost(pathname, payload = {}, opts = {}) {
      const csrf = opts.anonymous ? "" : await resolveCsrfToken();
      const bodyPayload = opts.anonymous ? { ...payload } : { csrf_token: csrf, ...payload };
      const formObj = await weapiForm(bodyPayload);
      const bodyStr = new URLSearchParams(formObj).toString();
      const qs = csrf && !opts.anonymous ? `?csrf_token=${encodeURIComponent(csrf)}` : "";
      const url = `https://music.163.com/weapi${pathname}${qs}`;
      const resp = await requestFn(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Referer: "https://music.163.com/",
          Origin: "https://music.163.com",
          ...(opts.headers || {}),
        },
        data: bodyStr,
        anonymous: opts.anonymous !== undefined ? opts.anonymous : false,
        timeout: opts.timeout || 8500,
      });
      const hdrCsrf = extractCsrfFromHeaders(resp && resp.headers);
      if (hdrCsrf) cachedCsrfToken = hdrCsrf;
      const json = resp ? safeJsonParse(resp.text) : null;
      return { status: (resp && resp.status) || 0, json, resp };
    }

    async function searchNcmRaw(query, type = 10, limit = 15, opts = {}) {
      loadSearchPersistence();
      const q = String(query || "").trim();
      if (!q) return null;

      const cacheId = JSON.stringify([Number(type), Number(limit), q.toLowerCase()]);
      const now = Date.now();
      if (!opts.bypassCache) {
        const hit = searchBudget.cache.get(cacheId);
        if (hit && hit.until > now) {
          searchBudget.stats.cacheHits += 1;
          return hit.result;
        }
      }

      if (searchBudget.until > now) {
        const err = makeRateLimitError();
        lastRateLimitInfo = { retryAt: err.retryAt, code: err.code, status: err.status, message: err.message };
        if (opts.throwOnRateLimit) throw err;
        return null;
      }

      if (inFlightSearches.has(cacheId)) {
        searchBudget.stats.coalesced += 1;
        return inFlightSearches.get(cacheId);
      }

      const work = (async () => {
        const enc = encodeURIComponent(q);
        const typeKey = String(type);
        const pref = searchBudget.preferred[typeKey];
        const routeOrder = pref
          ? [pref, ...NCM_SEARCH_ROUTES.filter((r) => r !== pref)]
          : NCM_SEARCH_ROUTES;
        const [listKey, countKey] = NCM_SEARCH_KEYS[type] || ["albums", "albumCount"];

        for (const route of routeOrder) {
          if (searchBudget.until > Date.now()) {
            const err = makeRateLimitError();
            lastRateLimitInfo = { retryAt: err.retryAt, code: err.code, status: err.status, message: err.message };
            if (opts.throwOnRateLimit) throw err;
            return null;
          }
          searchBudget.stats.requests += 1;
          let resp = null;
          let json = null;
          try {
            if (route.startsWith("/weapi/")) {
              const wr = await weapiPost(
                route.slice("/weapi".length),
                { s: q, type: Number(type), limit: Number(limit), offset: 0, total: true },
                { timeout: 8000 }
              );
              resp = wr.resp || { status: wr.status, headers: "" };
              json = wr.json;
            } else {
              const url = `https://music.163.com${route}?s=${enc}&type=${type}&limit=${limit}&offset=0`;
              resp = await requestFn(url, {
                method: "GET",
                headers: { Referer: "https://music.163.com/" },
                timeout: 7500,
              });
              json = resp && resp.status === 200 ? safeJsonParse(resp.text) : safeJsonParse((resp && resp.text) || "");
            }
          } catch (_) {
            continue;
          }

          const kind = classifyNcmResponseKind(resp, json);
          if (kind === "blocked") {
            searchBudget.strikes = Math.min(searchBudget.strikes + 1, 5);
            searchBudget.lastStatus = Number((resp && resp.status) || 0);
            searchBudget.lastCode = json && json.code !== undefined ? Number(json.code) : searchBudget.lastStatus;
            const retryAfterMs = parseRetryAfterHeaderMs(resp && resp.headers);
            const backoffMs = Math.min(60000 * Math.pow(2, searchBudget.strikes - 1), 900000);
            searchBudget.until = Date.now() + Math.max(backoffMs, retryAfterMs);
            searchBudget.stats.rejections += 1;
            persistSearchBudget();
            const err = makeRateLimitError();
            lastRateLimitInfo = { retryAt: err.retryAt, code: err.code, status: err.status, message: err.message };
            if (opts.throwOnRateLimit) throw err;
            return null;
          }

          if (kind === "success" && json && json.result) {
            const items = json.result[listKey];
            const isValid = Array.isArray(items) || json.result[countKey] === 0;
            if (isValid) {
              searchBudget.preferred[typeKey] = route;
              searchBudget.strikes = 0;
              searchBudget.until = 0;
              searchBudget.lastCode = null;
              searchBudget.lastStatus = 0;
              const hasItems = Array.isArray(items) && items.length > 0;
              const ttl = hasItems ? 24 * 3600 * 1000 : 5 * 60 * 1000;
              searchBudget.cache.delete(cacheId);
              searchBudget.cache.set(cacheId, { until: Date.now() + ttl, result: json.result });
              persistSearchBudget();
              persistSearchCache();
              return json.result;
            }
          }

          // Only try next route if unsupported or malformed/empty non-blocked error
          if (kind === "unsupported" || kind === "error") continue;
          break;
        }
        return null;
      })();

      inFlightSearches.set(cacheId, work);
      try {
        return await work;
      } finally {
        inFlightSearches.delete(cacheId);
      }
    }

    async function fetchAlbumDynamicStats(albumId) {
      const aid = String(albumId || "").trim();
      if (!/^\d+$/.test(aid)) return null;
      const ck = `ALBDYN:${aid}`;
      if (apiCache.has(ck)) return apiCache.get(ck);
      try {
        const j = await ncmGet(`/api/album/detail/dynamic?id=${aid}`, { timeout: 6000 });
        if (j && j.code === 200) {
          const stats = {
            subCount: Number.isFinite(Number(j.subCount)) && Number(j.subCount) >= 0 ? Number(j.subCount) : null,
            commentCount: Number.isFinite(Number(j.commentCount)) && Number(j.commentCount) >= 0 ? Number(j.commentCount) : null,
            shareCount: Number.isFinite(Number(j.shareCount)) && Number(j.shareCount) >= 0 ? Number(j.shareCount) : null,
          };
          apiCache.set(ck, stats);
          return stats;
        }
      } catch (_) {}
      return null;
    }

    // =========================================================================
    // NetEase Web Account Actions (Uses Browser's Existing music.163.com Session)
    // =========================================================================
    async function getLoggedInAccount() {
      try {
        const w = await weapiPost("/w/nuser/account/get", {});
        const p = w && w.json && w.json.profile;
        if (p && Number(p.userId) > 0) {
          return { loggedIn: true, userId: String(p.userId), nickname: String(p.nickname || ""), avatarUrl: p.avatarUrl || "" };
        }
      } catch (_) {}
      try {
        const a = await ncmGet("/api/nuser/account/get", { noCache: true, timeout: 6500 });
        const p = a && a.profile;
        if (p && Number(p.userId) > 0) {
          return { loggedIn: true, userId: String(p.userId), nickname: String(p.nickname || ""), avatarUrl: p.avatarUrl || "" };
        }
      } catch (_) {}
      return { loggedIn: false, userId: "", nickname: "", avatarUrl: "" };
    }

    async function setAlbumCollected(albumId, wantCollect = true) {
      const id = String(albumId || "").trim();
      if (!/^\d+$/.test(id)) return { ok: false, message: "无效的专辑 ID" };
      const action = wantCollect ? "sub" : "unsub";
      try {
        const w = await weapiPost(`/album/${action}`, { id });
        if (w.json && w.json.code === 200) return { ok: true, collected: !!wantCollect };
        if (w.json && (w.json.code === 301 || w.status === 401)) {
          return { ok: false, needLogin: true, message: "请先在当前浏览器登录网页版网易云音乐 (music.163.com)" };
        }
      } catch (_) {}
      try {
        const csrf = await resolveCsrfToken();
        const r = await requestFn(
          `https://music.163.com/api/album/${action}?id=${encodeURIComponent(id)}&csrf_token=${encodeURIComponent(csrf)}`,
          {
            method: "POST",
            headers: { Referer: "https://music.163.com/", Origin: "https://music.163.com" },
            timeout: 8000,
          }
        );
        const j = safeJsonParse((r && r.text) || "");
        if (j && j.code === 200) return { ok: true, collected: !!wantCollect };
        if (j && (j.code === 301 || (r && r.status === 401))) {
          return { ok: false, needLogin: true, message: "请先在当前浏览器登录网页版网易云音乐 (music.163.com)" };
        }
        return { ok: false, code: j && j.code, message: (j && (j.message || j.msg)) || "收藏操作失败，请确认已登录网页版网易云" };
      } catch (e) {
        return { ok: false, message: (e && e.message) || "请求失败" };
      }
    }

    async function getArtistFollowState(artistId) {
      const id = String(artistId || "").trim();
      if (!/^\d+$/.test(id)) return null;
      try {
        const j = await ncmGet(`/api/artist/${id}`, { noCache: true, timeout: 6500 });
        if (j && j.artist) {
          return {
            followed: Boolean(j.artist.followed),
            fansCount: Number(j.artist.fansCount || j.artist.fansSize || 0),
          };
        }
      } catch (_) {}
      return null;
    }

    async function setArtistFollowed(artistId, wantFollow = true) {
      const id = String(artistId || "").trim();
      if (!/^\d+$/.test(id)) return { ok: false, message: "无效的艺人 ID" };
      const action = wantFollow ? "sub" : "unsub";
      try {
        const w = await weapiPost(`/artist/${action}`, { id, artistId: id });
        if (w.json && w.json.code === 200) return { ok: true, followed: !!wantFollow };
        if (w.json && (w.json.code === 301 || w.status === 401)) {
          return { ok: false, needLogin: true, message: "请先在当前浏览器登录网页版网易云音乐 (music.163.com)" };
        }
      } catch (_) {}
      try {
        const csrf = await resolveCsrfToken();
        const r = await requestFn(
          `https://music.163.com/api/artist/${action}?id=${encodeURIComponent(id)}&artistId=${encodeURIComponent(id)}&csrf_token=${encodeURIComponent(csrf)}`,
          {
            method: "POST",
            headers: { Referer: "https://music.163.com/", Origin: "https://music.163.com" },
            timeout: 8000,
          }
        );
        const j = safeJsonParse((r && r.text) || "");
        if (j && j.code === 200) return { ok: true, followed: !!wantFollow };
        if (j && (j.code === 301 || (r && r.status === 401))) {
          return { ok: false, needLogin: true, message: "请先在当前浏览器登录网页版网易云音乐 (music.163.com)" };
        }
        return { ok: false, code: j && j.code, message: (j && (j.message || j.msg)) || "关注操作失败，请确认已登录网页版网易云" };
      } catch (e) {
        return { ok: false, message: (e && e.message) || "请求失败" };
      }
    }

    async function getUserOwnedPlaylists() {
      const acc = await getLoggedInAccount();
      if (!acc.loggedIn || !acc.userId) {
        return { ok: false, needLogin: true, playlists: [], message: "请先在当前浏览器登录网页版网易云音乐 (music.163.com)" };
      }
      try {
        const w = await weapiPost("/user/playlist", { uid: acc.userId, offset: 0, limit: 100, includeVideo: false });
        const list = (w.json && Array.isArray(w.json.playlist) ? w.json.playlist : []).filter(
          (pl) => pl && pl.id && String((pl.creator && pl.creator.userId) || pl.userId || "") === acc.userId
        );
        return {
          ok: true,
          account: acc,
          playlists: list.map((pl) => ({
            id: String(pl.id),
            name: String(pl.name || "未命名歌单"),
            trackCount: Number(pl.trackCount || 0),
            isPrivate: Number(pl.privacy) === 10,
          })),
        };
      } catch (e) {
        return { ok: false, playlists: [], message: (e && e.message) || "读取歌单列表失败" };
      }
    }

    async function createPrivatePlaylist(name) {
      const cleanName = String(name || "").trim();
      if (!cleanName) return { ok: false, message: "请输入歌单名称" };
      const acc = await getLoggedInAccount();
      if (!acc.loggedIn) {
        return { ok: false, needLogin: true, message: "请先在当前浏览器登录网页版网易云音乐 (music.163.com)" };
      }
      try {
        const w = await weapiPost("/playlist/create", { name: cleanName, privacy: 10, type: "NORMAL" });
        if (w.json && w.json.code === 200 && w.json.playlist && w.json.playlist.id) {
          return {
            ok: true,
            playlist: {
              id: String(w.json.playlist.id),
              name: String(w.json.playlist.name || cleanName),
              trackCount: 0,
              isPrivate: true,
            },
          };
        }
        return { ok: false, message: (w.json && (w.json.message || w.json.msg)) || "创建歌单失败" };
      } catch (e) {
        return { ok: false, message: (e && e.message) || "创建歌单失败" };
      }
    }

    async function addTracksToPlaylist(playlistId, trackIds) {
      const pid = String(playlistId || "").trim();
      const ids = Array.from(new Set((trackIds || []).map((x) => String(x || "").trim()).filter((x) => /^\d+$/.test(x))));
      if (!/^\d+$/.test(pid) || !ids.length) return { ok: false, message: "歌单或曲目 ID 无效" };
      const acc = await getLoggedInAccount();
      if (!acc.loggedIn) {
        return { ok: false, needLogin: true, message: "请先在当前浏览器登录网页版网易云音乐 (music.163.com)" };
      }
      try {
        // Check existing trackIds to avoid duplicates
        let existing = new Set();
        let playlistName = "";
        try {
          const det = await weapiPost("/v3/playlist/detail", { id: pid, n: 0, s: 0 });
          const pl = det.json && det.json.playlist;
          if (pl) {
            playlistName = String(pl.name || "");
            if (Array.isArray(pl.trackIds)) {
              existing = new Set(pl.trackIds.map((t) => String(t && t.id)).filter(Boolean));
            }
          }
        } catch (_) {}

        const pending = ids.filter((id) => !existing.has(id));
        const skipped = ids.length - pending.length;
        if (!pending.length) {
          return { ok: true, added: 0, skipped, playlistName };
        }
        const w = await weapiPost("/playlist/manipulate/tracks", {
          op: "add",
          pid,
          trackIds: JSON.stringify(pending),
          imme: true,
        });
        if (w.json && w.json.code === 200) {
          return { ok: true, added: pending.length, skipped, playlistName };
        }
        if (w.json && w.json.code === 502) {
          return { ok: true, added: 0, skipped: ids.length, playlistName };
        }
        if (w.json && (w.json.code === 301 || w.status === 401)) {
          return { ok: false, needLogin: true, message: "请先在当前浏览器登录网页版网易云音乐 (music.163.com)" };
        }
        return { ok: false, message: (w.json && (w.json.message || w.json.msg)) || "加入歌单失败" };
      } catch (e) {
        return { ok: false, message: (e && e.message) || "加入歌单请求失败" };
      }
    }

    async function fetchArtistAlbumsBatch(artistSpecs, defaultLimit = 60) {
      const normalized = [];
      const seen = new Set();
      for (const item of artistSpecs || []) {
        const id = String(typeof item === "object" && item ? item.id : item || "").trim();
        if (!/^\d+$/.test(id) || seen.has(id)) continue;
        seen.add(id);
        const limit =
          typeof item === "object" && item && Number(item.limit) > 0 ? Number(item.limit) : defaultLimit;
        normalized.push({ id, limit });
      }
      const out = new Map();
      if (!normalized.length) return out;

      // Chunk in groups of 4 so /api/batch payloads stay compact and reliable
      for (let i = 0; i < normalized.length; i += 4) {
        const chunk = normalized.slice(i, i + 4);
        const bodyParts = [];
        const uncached = [];
        for (const spec of chunk) {
          const ck = `ARTALB:${spec.id}:${spec.limit}`;
          if (apiCache.has(ck)) {
            out.set(spec.id, apiCache.get(ck));
          } else {
            uncached.push(spec);
            bodyParts.push(
              `${encodeURIComponent(`/api/artist/albums/${spec.id}`)}=${encodeURIComponent(
                JSON.stringify({ limit: spec.limit, offset: 0 })
              )}`
            );
          }
        }
        if (!uncached.length) continue;

        const failedSpecs = [];
        try {
          const resp = await requestFn("https://music.163.com/api/batch", {
            method: "POST",
            headers: {
              "Content-Type": "application/x-www-form-urlencoded",
              Referer: "https://music.163.com/",
            },
            data: bodyParts.join("&"),
            timeout: 8500,
          });
          const bj = resp && resp.status === 200 ? safeJsonParse(resp.text) : null;
          if (bj && bj.code === 200) {
            for (const spec of uncached) {
              const entry = bj[`/api/artist/albums/${spec.id}`];
              if (entry && entry.code === 200 && Array.isArray(entry.hotAlbums)) {
                apiCache.set(`ARTALB:${spec.id}:${spec.limit}`, entry.hotAlbums);
                out.set(spec.id, entry.hotAlbums);
              } else {
                failedSpecs.push(spec);
              }
            }
          } else {
            failedSpecs.push(...uncached);
          }
        } catch (_) {
          failedSpecs.push(...uncached);
        }

        if (failedSpecs.length) {
          await Promise.all(
            failedSpecs.map(async (spec) => {
              try {
                const j = await ncmGet(`/api/artist/albums/${spec.id}?limit=${spec.limit}&offset=0`, { timeout: 6500 });
                const albums = (j && Array.isArray(j.hotAlbums) && j.hotAlbums) || [];
                if (j && j.code === 200) apiCache.set(`ARTALB:${spec.id}:${spec.limit}`, albums);
                out.set(spec.id, albums);
              } catch (_) {
                out.set(spec.id, []);
              }
            })
          );
        }
      }
      return out;
    }

    async function fetchAlbumDetail(albumId) {
      const aid = String(albumId || "").trim();
      if (!/^\d+$/.test(aid)) return null;
      const j = await ncmGet(`/api/v1/album/${aid}`, { timeout: 8000 });
      if (!j || j.code !== 200 || !j.album) return null;
      return j;
    }

    async function fetchDiscogsArtistAliases(discogsArtistId, discogsToken = "") {
      const id = String(discogsArtistId || "").trim();
      const token = String(discogsToken || "").trim();
      // Discogs stopped anonymous API access; skip cleanly if no personal token is configured
      if (!/^\d+$/.test(id) || !token) return { aliases: [], members: [], realName: "" };
      const cacheKey = `DISCOGS_ART:${id}`;
      if (apiCache.has(cacheKey)) return apiCache.get(cacheKey);
      try {
        const resp = await requestFn(`https://api.discogs.com/artists/${id}`, {
          method: "GET",
          headers: {
            Accept: "application/json",
            Authorization: `Discogs token=${token}`,
            "User-Agent": `NCMResourceChecker/${CORE_VERSION} ( https://github.com/Lucien23s/ncm-album-helper )`,
          },
          anonymous: true,
          timeout: 6500,
        });
        const j = resp && resp.status === 200 ? safeJsonParse(resp.text) : null;
        if (!j) return { aliases: [], members: [], realName: "" };
        const aliases = [];
        const members = [];
        const pushUnique = (list, raw) => {
          const s = String(raw || "").replace(/\s*\(\d+\)\s*$/, "").trim();
          if (s && !list.some((x) => x.toLowerCase() === s.toLowerCase())) list.push(s);
        };
        if (j.realname) pushUnique(aliases, j.realname);
        for (const al of j.aliases || []) pushUnique(aliases, al && al.name);
        // Include group/duo members (e.g. So -> Eriko Toyoda, Markus Popp)
        const rawMembers = Array.isArray(j.members) ? [...j.members] : [];
        rawMembers.sort((a, b) => Number(b && b.active !== false) - Number(a && a.active !== false));
        for (const mb of rawMembers) {
          pushUnique(members, mb && mb.name);
          pushUnique(aliases, mb && mb.name);
        }
        for (const gp of (j.groups || []).slice(0, 3)) pushUnique(aliases, gp && gp.name);
        for (const nv of (j.namevariations || []).slice(0, 3)) pushUnique(aliases, nv);
        const res = {
          aliases: aliases.slice(0, 10),
          members: members.slice(0, 8),
          realName: String(j.realname || "").trim(),
        };
        apiCache.set(cacheKey, res);
        return res;
      } catch (_) {
        return { aliases: [], members: [], realName: "" };
      }
    }

    /**
     * 4-Layer NetEase Resource Detection Funnel
     * @param {Object} input
     *   - album: string
     *   - artists: string[]
     *   - aliases?: string[] (known artist aliases/real names)
     *   - discogsArtistId?: string (optional, only queried if Layers 1-3 miss on Discogs!)
     *   - year?: string|number
     *   - tracks?: Array<{ title: string, durationSec?: number }>
     *   - otherAlbums?: string[] (optional artist fingerprint albums already visible on page)
     *   - onProgress?: (stepText: string) => void
     */
    async function detectAlbumResources(input = {}) {
      loadSearchPersistence();
      lastRateLimitInfo = null;
      if (searchBudget.until > Date.now()) {
        const err = makeRateLimitError();
        return {
          ok: false,
          rateLimited: true,
          retryAt: err.retryAt,
          error: err.message,
          matches: [],
        };
      }
      const progress = typeof input.onProgress === "function" ? input.onProgress : () => {};
      const albumTitle = String(input.album || "").trim();
      const rawAltAlbums = Array.isArray(input.altAlbums)
        ? input.altAlbums.map((a) => String(a || "").trim()).filter(Boolean)
        : [];
      const albumCrossVariants = [];
      const allSourceAlbums = albumTitle ? [albumTitle] : [];
      const pushAlbVar = (v) => {
        const s = String(v || "").trim();
        if (!s) return;
        if (s.toLowerCase() === albumTitle.toLowerCase()) return;
        if (!albumCrossVariants.some((x) => x.toLowerCase() === s.toLowerCase())) {
          albumCrossVariants.push(s);
          allSourceAlbums.push(s);
        }
      };
      rawAltAlbums.forEach(pushAlbVar);
      generateCrossScriptVariants(albumTitle).forEach(pushAlbVar);

      const rawArtists = Array.isArray(input.artists)
        ? input.artists.map((a) => String(a || "").trim()).filter(Boolean)
        : input.artist
        ? [String(input.artist).trim()].filter(Boolean)
        : [];
      const primaryArtist = rawArtists[0] || "";
      const knownAliases = Array.isArray(input.aliases)
        ? input.aliases.map((a) => String(a || "").trim()).filter(Boolean)
        : [];
      const ownScriptArtistVariants = [];
      const artistCrossVariants = [];
      const pushArtVar = (v, isOwnScript = false) => {
        const s = String(v || "").trim();
        if (!s) return;
        if (rawArtists.some((a) => a.toLowerCase() === s.toLowerCase())) return;
        if (isOwnScript && !ownScriptArtistVariants.some((x) => x.toLowerCase() === s.toLowerCase())) {
          ownScriptArtistVariants.push(s);
        }
        if (!artistCrossVariants.some((x) => x.toLowerCase() === s.toLowerCase())) artistCrossVariants.push(s);
      };
      rawArtists.forEach((a) => generateCrossScriptVariants(a).forEach((v) => pushArtVar(v, true)));
      knownAliases.forEach((a) => pushArtVar(a, false));
      const primaryArtistComparePool = [...rawArtists, ...ownScriptArtistVariants];
      const allKnownArtistNames = [...rawArtists, ...artistCrossVariants];
      const pushCanonicalCrossArtist = (v) => {
        const s = String(v || "").trim();
        if (!s) return;
        if (!primaryArtistComparePool.some((x) => x.toLowerCase() === s.toLowerCase())) {
          primaryArtistComparePool.push(s);
        }
        if (!allKnownArtistNames.some((x) => x.toLowerCase() === s.toLowerCase())) {
          allKnownArtistNames.push(s);
        }
      };

      const creditArtists = Array.isArray(input.creditArtists)
        ? input.creditArtists.map((a) => String(a || "").trim()).filter(Boolean)
        : [];
      const sourceYear = extractYear(input.year);
      const sourceTracks = Array.isArray(input.tracks) ? input.tracks : [];
      const otherAlbums = Array.isArray(input.otherAlbums) ? input.otherAlbums.filter(Boolean) : [];
      const isVA = rawArtists.some((a) => /^(?:various|various\s+artists|v\.?a\.?)$/i.test(a));

      const bestAlbumTitleSim = (ncmAlbumObj, artistPool, artistMatched) => {
        const ncmNames = [
          ncmAlbumObj && ncmAlbumObj.name,
          ...((ncmAlbumObj && ncmAlbumObj.alias) || []),
          ...((ncmAlbumObj && ncmAlbumObj.transNames) || []),
        ]
          .map((x) => String(x || "").trim())
          .filter(Boolean);
        let best = 0;
        for (const srcAlb of allSourceAlbums) {
          for (const nn of ncmNames) {
            const sim = computeAlbumTitleSimilarity(srcAlb, nn, artistPool, artistMatched);
            if (sim > best) best = sim;
            if (isPureKanaString(nn)) {
              const nr = kanaToRomaji(nn);
              if (nr) {
                const simR = computeAlbumTitleSimilarity(srcAlb, nr, artistPool, artistMatched);
                if (simR > best) best = simR;
              }
            }
          }
        }
        return best;
      };

      if (!albumTitle && !primaryArtist) {
        return { ok: false, error: "未能从当前页面识别到专辑名或艺人名", matches: [], status: "error" };
      }

      const candidateMap = new Map(); // albumId -> { id, reasons: Set, trackVotes: number, aliasUsed: string, quickMeta }
      const addCandidate = (albumId, reason, extra = {}) => {
        const aid = String(albumId || "").trim();
        if (!/^\d+$/.test(aid)) return;
        let rec = candidateMap.get(aid);
        if (!rec) {
          rec = { id: aid, reasons: new Set(), trackVotes: 0, aliasUsed: "", quickScore: 0 };
          candidateMap.set(aid, rec);
        }
        if (reason) rec.reasons.add(reason);
        if (extra.trackVote) rec.trackVotes += extra.trackVote;
        if (extra.aliasUsed && !rec.aliasUsed) rec.aliasUsed = extra.aliasUsed;
        if (typeof extra.quickScore === "number" && extra.quickScore > rec.quickScore) {
          rec.quickScore = extra.quickScore;
        }
      };

      const searchArtistAndScanDiscography = async (artistQuery, aliasLabel = "") => {
        if (!artistQuery || isVA) return;
        const cleanQ = stripSensitiveWords(artistQuery) || artistQuery;
        const queries = [artistQuery];
        const folded = foldDiacritics(artistQuery);
        if (folded && folded.toLowerCase() !== artistQuery.toLowerCase()) queries.push(folded);
        if (cleanQ && cleanQ.toLowerCase() !== artistQuery.toLowerCase()) queries.push(cleanQ);

        const foundArtists = new Map();
        for (const q of queries.slice(0, 2)) {
          const res = await searchNcmRaw(trimNcmQuery(q, 28), 100, 25);
          for (const ar of (res && res.artists) || []) {
            if (!ar || !ar.id) continue;
            const ncmArtNames = [ar.name, ar.trans, ...(ar.alias || []), ...(ar.transNames || [])].filter(Boolean);
            const sim = computeArtistSimilarity([artistQuery, folded, ...allKnownArtistNames], ncmArtNames);
            if (sim >= 0.65 || (ar.albumSize > 0 && foundArtists.size < 6)) {
              const prev = foundArtists.get(String(ar.id));
              if (!prev || sim > prev.sim) {
                foundArtists.set(String(ar.id), { id: String(ar.id), name: ar.name, sim, albumSize: Number(ar.albumSize || 0) });
              }
            }
          }
          if (Array.from(foundArtists.values()).some((x) => x.sim >= 0.95) && foundArtists.size >= 5) break;
        }

        const topArtists = Array.from(foundArtists.values())
          .sort((a, b) => ((b.sim >= 0.95 ? 1 : 0) - (a.sim >= 0.95 ? 1 : 0)) || (b.sim - a.sim) || (b.albumSize - a.albumSize))
          .slice(0, 8);
        if (!topArtists.length) return { exactArtistFound: false };

        const albumsByArtist = await fetchArtistAlbumsBatch(
          topArtists.map((a) => ({ id: a.id, limit: a.sim >= 0.9 ? 200 : 40 })),
          60
        );
        for (const ar of topArtists) {
          const albList = albumsByArtist.get(ar.id) || [];
          // Bonus check: if we have otherAlbums fingerprint from page, confirm artist identity!
          let catalogOverlap = 0;
          if (otherAlbums.length && albList.length) {
            for (const oa of otherAlbums.slice(0, 10)) {
              if (albList.some((na) => computeTitleSimilarity(oa, na.name) >= 0.82)) catalogOverlap++;
            }
          }
          for (const na of albList) {
            if (!na || !na.id) continue;
            const tSim = bestAlbumTitleSim(na, [artistQuery, ar.name, ...allKnownArtistNames], ar.sim >= 0.72);
            const nYear = extractYear(na.publishTime);
            const yearClose = !!(sourceYear && nYear && Math.abs(sourceYear - nYear) <= 1);
            if (tSim >= 0.72 || (tSim >= 0.58 && (yearClose || catalogOverlap >= 1))) {
              addCandidate(na.id, aliasLabel ? `艺人化名目录(${aliasLabel})` : "艺人作品目录", {
                aliasUsed: aliasLabel,
                quickScore: tSim * 100 + (yearClose ? 12 : 0) + (ar.sim >= 0.9 ? 15 : 0) + catalogOverlap * 5,
              });
            }
          }
        }
        return { exactArtistFound: topArtists.some((a) => a.sim >= 0.9) };
      };

      // === Layer 1: Artist Entity Lock-On + Direct Discography Scan ===
      if (primaryArtist && !isVA) {
        progress("正在检索网易云曲库...");
        const l1 = await searchArtistAndScanDiscography(primaryArtist, "");
        // Cross-script artist lookup (e.g. Kururi -> くるり, 青葉市子 [Ichiko Aoba], telepath テレパシー能力者)
        if (artistCrossVariants.length && (candidateMap.size === 0 || !(l1 && l1.exactArtistFound))) {
          for (const av of artistCrossVariants.slice(0, 3)) {
            const isOwn = ownScriptArtistVariants.some((x) => x.toLowerCase() === av.toLowerCase());
            await searchArtistAndScanDiscography(av, isOwn ? "" : av);
            if (candidateMap.size > 0) break;
          }
        }
      }

      // === Layer 2: Multi-Angle Short-Query Direct Album Search (<=28 chars) ===
      progress("正在检索专辑信息...");
      const cleanAlb = stripEditionNoise(albumTitle) || albumTitle;
      const foldedAlb = foldDiacritics(cleanAlb);
      const foldedArt = foldDiacritics(primaryArtist);
      const albumQueries = [];
      const pushAlbQ = (q) => {
        const s = trimNcmQuery(String(q || "").replace(/\s+/g, " ").trim(), 28);
        if (s && !albumQueries.some((x) => x.toLowerCase() === s.toLowerCase())) {
          albumQueries.push(s);
        }
      };

      // Album-FIRST + Artist avoids NetEase artist-entity over-expansion!
      if (cleanAlb && primaryArtist && !isVA) {
        pushAlbQ(`${cleanAlb} ${primaryArtist}`);
        pushAlbQ(`${primaryArtist} ${cleanAlb}`);
      }
      const albDistinctive =
        normCompactText(cleanAlb, true).length >= 5 && !GENERIC_ALBUM_TITLE_RE.test(cleanAlb);
      if (albDistinctive || isVA || !primaryArtist) {
        pushAlbQ(cleanAlb);
      }
      // Diacritic / punctuation variant if different
      if (foldedAlb !== cleanAlb || foldedArt !== primaryArtist) {
        pushAlbQ(isVA || !foldedArt ? foldedAlb : `${foldedAlb} ${foldedArt}`);
      }
      if (/[-/]/.test(cleanAlb)) {
        const spaced = cleanAlb.replace(/[-/]+/g, " ").replace(/\s+/g, " ").trim();
        pushAlbQ(isVA || !primaryArtist ? spaced : `${spaced} ${primaryArtist}`);
      }
      // Cross-script / alternate album title queries (e.g. Romaji <-> Kana, RYM localized alt title)
      for (const altAlb of albumCrossVariants.slice(0, 2)) {
        const cleanAlt = stripEditionNoise(altAlb) || altAlb;
        const altArt = artistCrossVariants[0] || primaryArtist;
        pushAlbQ(isVA || !altArt ? cleanAlt : `${cleanAlt} ${altArt}`);
        if (normCompactText(cleanAlt, true).length >= 4) pushAlbQ(cleanAlt);
      }

      const runAlbumQuery = async (q) => {
        const res = await searchNcmRaw(q, 10, 15);
        const albums = (res && res.albums) || [];
        if (!albums.length && hasSensitiveWords(q)) {
          const safeQ = stripSensitiveWords(q);
          if (safeQ && safeQ.length >= 3) {
            const res2 = await searchNcmRaw(safeQ, 10, 15);
            return (res2 && res2.albums) || [];
          }
        }
        return albums;
      };

      const layer2Lists = await Promise.all(albumQueries.slice(0, 6).map(runAlbumQuery));
      const allSrcArtists = [...allKnownArtistNames];
      for (const albList of layer2Lists) {
        for (const a of albList || []) {
          if (!a || !a.id) continue;
          const ncmArts = [
            a.artist && a.artist.name,
            a.artist && a.artist.trans,
            ...((a.artist && a.artist.alias) || []),
            ...((a.artists || []).flatMap((x) => [x && x.name, x && x.trans, ...((x && x.alias) || [])])),
          ].filter(Boolean);
          const aSim = isVA ? 0.6 : computeArtistSimilarity(allSrcArtists, ncmArts);
          const tSim = bestAlbumTitleSim(a, [...allSrcArtists, ...ncmArts], !isVA && aSim >= 0.72);
          if (tSim >= 0.72 && (isVA || !primaryArtist || aSim >= 0.55 || tSim >= 0.92)) {
            addCandidate(a.id, "专辑直搜", { quickScore: tSim * 90 + aSim * 30 });
          } else if (aSim >= 0.85 && tSim >= 0.55) {
            addCandidate(a.id, "专辑直搜", { quickScore: tSim * 80 + aSim * 25 });
          }
        }
      }

      // === Layer 3: Distinctive Track-Title Reverse Lookup (catches renamed reissues & misspellings!) ===
      const distinctiveTracks = pickDistinctiveTracks(sourceTracks, albumTitle, 3);
      if (distinctiveTracks.length) {
        progress("正在按曲目比对检索...");
        const trackVoteAlbums = new Map(); // albId -> Set(trackIdx)
        await Promise.all(
          distinctiveTracks.map(async (dt, idx) => {
            const qBase =
              primaryArtist && !isVA
                ? trimNcmQuery(`${foldedArt || primaryArtist} ${foldDiacritics(dt.title)}`, 28)
                : trimNcmQuery(foldDiacritics(dt.title), 28);
            let res = await searchNcmRaw(qBase, 1, 15);
            let songs = (res && res.songs) || [];
            if (!songs.length && hasSensitiveWords(qBase)) {
              const safeQ = stripSensitiveWords(qBase);
              if (safeQ.length >= 3) {
                res = await searchNcmRaw(safeQ, 1, 15);
                songs = (res && res.songs) || [];
              }
            }
            // If artist+track returned nothing (e.g. Ø alias mismatch), retry track-only when track is long & unique
            if (!songs.length && primaryArtist && normCompactText(dt.title, true).length >= 8) {
              res = await searchNcmRaw(trimNcmQuery(dt.title, 28), 1, 12);
              songs = (res && res.songs) || [];
            }
            for (const s of songs) {
              if (!s || !s.al || !s.al.id) continue;
              const sSim = computeTitleSimilarity(dt.title, s.name);
              if (sSim < 0.78) continue;
              const sArts = (s.ar || s.artists || []).map((x) => x && x.name).filter(Boolean);
              const aSim = isVA || !primaryArtist ? 0.6 : computeArtistSimilarity(allSrcArtists, sArts);
              const sDur = parseDurationToSec(s.dt || s.duration);
              const durOk = !dt.durationSec || !sDur || Math.abs(dt.durationSec - sDur) <= 8;
              if ((aSim >= 0.5 || isVA || !primaryArtist) && durOk) {
                const aid = String(s.al.id);
                if (!trackVoteAlbums.has(aid)) trackVoteAlbums.set(aid, new Set());
                trackVoteAlbums.get(aid).add(idx);
              } else if (durOk && sSim >= 0.92 && dt.durationSec && sDur && Math.abs(dt.durationSec - sDur) <= 3) {
                // Even if uploaded under an alias/different artist name, exact track title + exact ±3s duration!
                const aid = String(s.al.id);
                if (!trackVoteAlbums.has(aid)) trackVoteAlbums.set(aid, new Set());
                trackVoteAlbums.get(aid).add(idx);
              }
            }
          })
        );

        for (const [aid, idxSet] of trackVoteAlbums.entries()) {
          const votes = idxSet.size;
          if (votes >= 2 || (votes === 1 && (distinctiveTracks.length === 1 || candidateMap.has(aid)))) {
            addCandidate(aid, `单曲反搜(${votes}首命中)`, {
              trackVote: votes,
              quickScore: 65 + votes * 25,
            });
          } else if (votes === 1 && candidateMap.size < 4) {
            addCandidate(aid, "单曲反搜(1首命中)", { trackVote: 1, quickScore: 60 });
          }
        }
      }

      // === Layer 4: Full Tracklist, Duration & Playability Verification Helper ===
      const checkedAlbumIds = new Set();
      const verified = [];

      const verifyCandidateBatch = async (batch, extraAliases = []) => {
        const toCheck = (batch || []).filter((c) => c && c.id && !checkedAlbumIds.has(c.id));
        if (!toCheck.length) return;
        toCheck.forEach((c) => checkedAlbumIds.add(c.id));
        progress(`正在核验 ${toCheck.length} 个候选专辑的曲目与权限...`);

        await Promise.all(
          toCheck.map(async (cand) => {
            const det = await fetchAlbumDetail(cand.id);
            if (!det || !det.album) return;
            const alb = det.album;
            const playInfo = summarizeAlbumPlayability(det.songs || [], alb);
            const alignment = alignTracklists(sourceTracks, playInfo.tracks);

            const ncmArtists = [alb.artist && alb.artist.name, ...((alb.artists || []).map((x) => x && x.name))]
              .map((s) => String(s || "").trim())
              .filter(Boolean);
            const uniqueNcmArtists = [...new Set(ncmArtists)];
            const ncmArtistsWithAliases = [
              ...uniqueNcmArtists,
              alb.artist && alb.artist.trans,
              ...((alb.artist && alb.artist.alias) || []),
              ...((alb.artists || []).flatMap((x) => [x && x.trans, ...((x && x.alias) || [])])),
            ]
              .map((s) => String(s || "").trim())
              .filter(Boolean);
            // Also include kana<->romaji variants of NCM artist names so e.g. Kururi matches くるり as same artist
            const ncmArtComparePool = [...ncmArtistsWithAliases];
            uniqueNcmArtists.forEach((na) => {
              if (isPureKanaString(na)) {
                const r = kanaToRomaji(na);
                if (r) ncmArtComparePool.push(r);
              }
            });
            const displayArtSim = isVA ? 0.7 : computeArtistSimilarity(primaryArtistComparePool, uniqueNcmArtists);
            const primaryArtSim = isVA ? 0.7 : computeArtistSimilarity(primaryArtistComparePool, ncmArtComparePool);
            const aliasPool = [...new Set([...(cand.aliasUsed ? [cand.aliasUsed] : []), ...knownAliases, ...extraAliases])];
            const aliasArtSim = aliasPool.length ? computeArtistSimilarity(aliasPool, ncmArtComparePool) : 0;
            const bestArtSim = Math.max(primaryArtSim, aliasArtSim);
            const matchedUnderAlias = !isVA && displayArtSim < 0.65 && (aliasArtSim >= 0.75 || !!cand.aliasUsed || primaryArtSim >= 0.75);
            const titleSim = bestAlbumTitleSim(
              alb,
              [...allKnownArtistNames, ...aliasPool, ...uniqueNcmArtists],
              !isVA && bestArtSim >= 0.72
            );

            const ncmYear = extractYear(alb.publishTime);
            const yearMatch = !!(sourceYear && ncmYear && Math.abs(sourceYear - ncmYear) <= 1);

            // Strict acceptance & classification to avoid false positives
            const hasSourceTracks = sourceTracks.length > 0;
            const strongTrackOverlap =
              hasSourceTracks &&
              ((alignment.matchedCount >= 2 && alignment.matchRate >= 0.25) ||
                (sourceTracks.length <= 3 && alignment.matchedCount >= 1 && alignment.strongCount >= 1) ||
                alignment.matchRate >= 0.4);
            const cleanSrcAlb = stripEditionNoise(albumTitle) || albumTitle;
            const hasNonAsciiAlb = /[^\x00-\x7F]/.test(cleanSrcAlb) || /[^\x00-\x7F]/.test(String(alb.name || ""));
            const compactSrcLen = normCompactText(cleanSrcAlb, true).length;
            const compactNcmLen = normCompactText(alb.name || "", true).length;
            const isDistinctiveAlbumTitle =
              !GENERIC_ALBUM_TITLE_RE.test(cleanSrcAlb) &&
              (compactSrcLen >= 6 || (hasNonAsciiAlb && Math.max(compactSrcLen, compactNcmLen) >= 3));

            let matchLevel = "reject";
            let matchLabel = "";
            let confidence = 0;

            if (titleSim >= 0.8 && (bestArtSim >= 0.65 || isVA || !primaryArtist)) {
              if (!hasSourceTracks || strongTrackOverlap || (sourceTracks.length <= 3 && alignment.matchedCount >= 1)) {
                matchLevel = "exact";
                matchLabel = matchedUnderAlias ? "精准命中（成员/化名归属）" : "精准命中";
                confidence = Math.round(Math.min(100, 62 + titleSim * 20 + (hasSourceTracks ? alignment.matchRate * 18 : 12)));
              } else if (titleSim >= 0.92 && bestArtSim >= 0.85 && isDistinctiveAlbumTitle && (yearMatch || titleSim >= 0.96)) {
                // Exact artist + distinctive exact album title (e.g. suites/mixes split differently or localized track names)
                matchLevel = "exact";
                matchLabel = matchedUnderAlias ? "精准命中（成员/化名归属）" : "精准命中（曲目拆分/版本不同）";
                confidence = Math.round(Math.min(96, 76 + (yearMatch ? 12 : 0) + alignment.matchRate * 10));
              } else if (
                (yearMatch && Math.abs(sourceTracks.length - playInfo.counts.total) <= 3) ||
                (titleSim >= 0.9 && bestArtSim >= 0.8 && isDistinctiveAlbumTitle)
              ) {
                matchLevel = "possible";
                matchLabel = "同名候选（曲目差异较大）";
                confidence = Math.round(56 + titleSim * 18 + (yearMatch ? 8 : 0));
              }
            } else if (strongTrackOverlap && (bestArtSim >= 0.55 || isVA || alignment.matchedCount >= 3)) {
              matchLevel = titleSim >= 0.65 ? "exact" : "reissue";
              matchLabel =
                matchLevel === "reissue"
                  ? matchedUnderAlias
                    ? "改名再版/异名版（成员/化名归属）"
                    : "疑似改名再版 / 异名收录"
                  : matchedUnderAlias
                  ? "精准命中（成员/化名归属）"
                  : "精准命中";
              confidence = Math.round(
                Math.min(98, 55 + alignment.matchRate * 35 + (bestArtSim >= 0.7 ? 8 : 0))
              );
            } else if (titleSim >= 0.88 && yearMatch && (!hasSourceTracks || alignment.matchedCount >= 1)) {
              matchLevel = "possible";
              matchLabel = "疑似命中（艺人名不同，请核对）";
              confidence = Math.round(55 + alignment.matchRate * 25);
            }

            if (matchLevel === "reject") return;

            verified.push({
              id: String(alb.id),
              name: String(alb.name || "").trim(),
              artists: uniqueNcmArtists,
              primaryArtistId: String((alb.artist && alb.artist.id) || ""),
              primaryArtistName: String((alb.artist && alb.artist.name) || uniqueNcmArtists[0] || "").trim(),
              coverUrl: alb.picUrl ? `${String(alb.picUrl).replace(/^http:/i, "https:")}?param=200y200` : "",
              year: ncmYear,
              publishDate: formatPublishDate(alb.publishTime),
              publishTime: Number(alb.publishTime) || 0,
              company: String(alb.company || "").trim(),
              type: String(alb.type || "").trim(),
              matchLevel,
              matchLabel,
              confidence,
              matchedUnderAlias,
              aliasHint: matchedUnderAlias ? uniqueNcmArtists.join(" / ") : "",
              reasons: Array.from(cand.reasons),
              playability: playInfo,
              alignment,
              webUrl: buildNcmWebUrl("album", alb.id),
              artistWebUrl: alb.artist && alb.artist.id ? buildNcmWebUrl("artist", alb.artist.id) : "",
              orpheusUrl: buildOrpheusUrl("album", alb.id, "play"),
            });
          })
        );
      };

      const initialRanked = Array.from(candidateMap.values())
        .sort((a, b) => (b.trackVotes - a.trackVotes) || (b.quickScore - a.quickScore))
        .slice(0, 7);
      await verifyCandidateBatch(initialRanked, knownAliases);

      const hasStrongMatch = () =>
        verified.some((v) => v.matchLevel === "exact" || (v.matchLevel === "reissue" && v.confidence >= 85));

      // === Alias / Member / Page-Credits Rescue ===
      // Triggered when initial verification yielded 0 confirmed matches (even if homonym junk candidates existed!)
      if (verified.length === 0 && !isVA) {
        const rescueNames = [];
        const pushRescue = (raw) => {
          const s = String(raw || "").replace(/\s*\(\d+\)\s*$/, "").trim();
          if (!s || s.length < 2) return;
          if (rawArtists.some((a) => a.toLowerCase() === s.toLowerCase())) return;
          if (!rescueNames.some((x) => x.toLowerCase() === s.toLowerCase())) rescueNames.push(s);
        };
        knownAliases.forEach(pushRescue);
        artistCrossVariants.forEach(pushRescue);
        creditArtists.forEach(pushRescue);

        if (input.discogsArtistId && input.discogsToken) {
          progress("正在通过关联成员/化名继续检索...");
          const aliasInfo = await fetchDiscogsArtistAliases(input.discogsArtistId, input.discogsToken);
          (aliasInfo.aliases || []).forEach(pushRescue);
        }

        if (rescueNames.length) {
          progress(`正在通过关联成员/化名继续检索（${rescueNames.slice(0, 3).join(" / ")}）...`);
          const beforeIds = new Set(candidateMap.keys());
          for (const al of rescueNames.slice(0, 6)) {
            await searchArtistAndScanDiscography(al, al);
            // Also try direct album search under that member/alias if discography scan missed
            const addedFromArt = Array.from(candidateMap.keys()).some((id) => !beforeIds.has(id));
            if (!addedFromArt && cleanAlb) {
              const res = await searchNcmRaw(trimNcmQuery(`${al} ${cleanAlb}`, 28), 10, 8);
              for (const a of (res && res.albums) || []) {
                if (!a || !a.id) continue;
                const tSim = bestAlbumTitleSim(a, [...allKnownArtistNames, al], true);
                if (tSim >= 0.72) {
                  addCandidate(a.id, `成员/化名直搜(${al})`, { aliasUsed: al, quickScore: tSim * 90 });
                }
              }
            }
          }
          const rescueCandidates = Array.from(candidateMap.values())
            .filter((c) => !checkedAlbumIds.has(c.id))
            .sort((a, b) => (b.trackVotes - a.trackVotes) || (b.quickScore - a.quickScore))
            .slice(0, 7);
          await verifyCandidateBatch(rescueCandidates, rescueNames);
        }
      }

      // === MusicBrainz Cross-Language Alias & Persona Rescue ===
      // Auto-triggers ONLY when non-Latin / Hepburn-macron / special-symbol signals exist (never slows down plain English albums!),
      // OR when the user explicitly requests forceMusicBrainz: true via the on-demand button.
      let mbCrossLangInfo = null;
      let mbRescueAttempted = false;
      const shouldRunMbAuto =
        !!input.forceMusicBrainz ||
        needsAutoMusicBrainzCrossLang({ album: albumTitle, artists: rawArtists });
      if (!hasStrongMatch() && !input.skipMusicBrainz && shouldRunMbAuto && !(searchBudget.until > Date.now())) {
        mbRescueAttempted = true;
        progress("正在通过 MusicBrainz 跨语种别名补搜...");
        mbCrossLangInfo = await fetchMusicBrainzCrossLanguageInfo({
          album: albumTitle,
          artists: rawArtists,
          aliases: [...knownAliases, ...artistCrossVariants],
          year: sourceYear,
          isVA,
          force: !!input.forceMusicBrainz,
        });

        const newMbAlbums = [];
        for (const ma of (mbCrossLangInfo && mbCrossLangInfo.albumAliases) || []) {
          if (!allSourceAlbums.some((x) => x.toLowerCase() === ma.toLowerCase())) {
            pushAlbVar(ma);
            newMbAlbums.push(ma);
          }
        }
        const newMbArtists = [];
        for (const ar of (mbCrossLangInfo && mbCrossLangInfo.artistAliases) || []) {
          const isNew = !allKnownArtistNames.some((x) => x.toLowerCase() === ar.toLowerCase());
          pushCanonicalCrossArtist(ar);
          if (isNew) newMbArtists.push(ar);
        }
        const newMbRelated = [];
        for (const rel of (mbCrossLangInfo && mbCrossLangInfo.relatedArtists) || []) {
          if (!allKnownArtistNames.some((x) => x.toLowerCase() === rel.toLowerCase())) {
            allKnownArtistNames.push(rel);
            newMbRelated.push(rel);
          }
        }

        if (newMbAlbums.length || newMbArtists.length || newMbRelated.length) {
          const previewTags = [...newMbArtists.slice(0, 2), ...newMbRelated.slice(0, 1), ...newMbAlbums.slice(0, 2)];
          progress(`正在用跨语种名称检索网易云（${previewTags.slice(0, 3).join(" / ")}）...`);

          // 1. Scan NetEase artist discographies for newly discovered cross-language artist names & personas
          for (const ar of newMbArtists.slice(0, 3)) {
            await searchArtistAndScanDiscography(ar, "");
          }
          for (const rel of newMbRelated.slice(0, 3)) {
            await searchArtistAndScanDiscography(rel, rel);
          }

          // 2. Direct NetEase album search for cross-language album titles & artist combos
          const mbAlbumQueries = [];
          const pushMbQ = (q) => {
            const s = trimNcmQuery(String(q || "").replace(/\s+/g, " ").trim(), 28);
            if (s && !mbAlbumQueries.some((x) => x.toLowerCase() === s.toLowerCase())) mbAlbumQueries.push(s);
          };
          const bestMbArt = newMbArtists[0] || newMbRelated[0] || primaryArtist;
          for (const ma of newMbAlbums.slice(0, 3)) {
            const cleanMa = stripEditionNoise(ma) || ma;
            if (bestMbArt && !isVA) pushMbQ(`${cleanMa} ${bestMbArt}`);
            if (primaryArtist && !isVA && primaryArtist !== bestMbArt) pushMbQ(`${cleanMa} ${primaryArtist}`);
            if (normCompactText(cleanMa, true).length >= 3) pushMbQ(cleanMa);
          }
          if (!newMbAlbums.length && cleanAlb) {
            for (const ar of [...newMbArtists, ...newMbRelated].slice(0, 2)) {
              pushMbQ(`${cleanAlb} ${ar}`);
            }
          }

          if (mbAlbumQueries.length) {
            const mbResLists = await Promise.all(mbAlbumQueries.slice(0, 5).map(runAlbumQuery));
            for (const albList of mbResLists) {
              for (const a of albList || []) {
                if (!a || !a.id) continue;
                const ncmArts = [
                  a.artist && a.artist.name,
                  a.artist && a.artist.trans,
                  ...((a.artist && a.artist.alias) || []),
                  ...((a.artists || []).flatMap((x) => [x && x.name, x && x.trans, ...((x && x.alias) || [])])),
                ].filter(Boolean);
                const aSim = isVA ? 0.6 : computeArtistSimilarity(allKnownArtistNames, ncmArts);
                const tSim = bestAlbumTitleSim(a, [...allKnownArtistNames, ...ncmArts], !isVA && aSim >= 0.72);
                if (tSim >= 0.72 && (isVA || !primaryArtist || aSim >= 0.55 || tSim >= 0.92)) {
                  const usedRel = newMbRelated.find((r) => computeArtistSimilarity([r], ncmArts) >= 0.78) || "";
                  addCandidate(a.id, "MusicBrainz跨语种补搜", { aliasUsed: usedRel, quickScore: tSim * 92 + aSim * 30 });
                }
              }
            }
          }

          // Re-verify previously rejected candidates if cross-language album/artist names were discovered
          const verifiedIds = new Set(verified.map((v) => v.id));
          for (const cid of Array.from(checkedAlbumIds)) {
            if (!verifiedIds.has(cid)) checkedAlbumIds.delete(cid);
          }
          const mbRescueCandidates = Array.from(candidateMap.values())
            .filter((c) => !checkedAlbumIds.has(c.id))
            .sort((a, b) => (b.trackVotes - a.trackVotes) || (b.quickScore - a.quickScore))
            .slice(0, 8);
          await verifyCandidateBatch(mbRescueCandidates, [...knownAliases, ...newMbRelated]);
        }
      }

      if (!verified.length) {
        if (lastRateLimitInfo || searchBudget.until > Date.now()) {
          const err = makeRateLimitError();
          return {
            ok: false,
            rateLimited: true,
            retryAt: err.retryAt,
            error: err.message,
            matches: [],
            querySummary: { album: albumTitle, artists: rawArtists, trackCount: sourceTracks.length },
          };
        }
        const ambiguous = isUltraAmbiguousAlbum({ album: albumTitle, artists: rawArtists, tracks: sourceTracks });
        return {
          ok: true,
          status: ambiguous ? "ambiguous" : "not_found",
          isUltraAmbiguous: ambiguous,
          matches: [],
          mbRescueAttempted,
          mbRescueRateLimited: !!(mbCrossLangInfo && mbCrossLangInfo.rateLimited),
          querySummary: { album: albumTitle, artists: rawArtists, trackCount: sourceTracks.length },
        };
      }

      const levelRank = { exact: 3, reissue: 2, possible: 1 };
      verified.sort(
        (a, b) =>
          (levelRank[b.matchLevel] - levelRank[a.matchLevel]) ||
          (b.confidence - a.confidence) ||
          (b.playability.playableCount - a.playability.playableCount)
      );

      // Attach dynamic stats (subCount & commentCount) for top verified matches in parallel (non-blocking)
      try {
        await Promise.all(
          verified.slice(0, 5).map(async (m) => {
            const dyn = await fetchAlbumDynamicStats(m.id);
            if (dyn) m.stats = dyn;
          })
        );
      } catch (_) {}

      const ambiguous = !verified.length && isUltraAmbiguousAlbum({ album: albumTitle, artists: rawArtists, tracks: sourceTracks });
      return {
        ok: true,
        status: verified.length ? "found" : ambiguous ? "ambiguous" : "not_found",
        isUltraAmbiguous: ambiguous,
        matches: verified,
        rateLimitedPartial: !!(lastRateLimitInfo || searchBudget.until > Date.now()),
        mbRescueAttempted,
        mbRescueRateLimited: !!(mbCrossLangInfo && mbCrossLangInfo.rateLimited),
        crossLanguageAliases:
          mbCrossLangInfo &&
          (mbCrossLangInfo.artistAliases.length || mbCrossLangInfo.albumAliases.length || mbCrossLangInfo.relatedArtists.length)
            ? {
                artists: mbCrossLangInfo.artistAliases,
                albums: mbCrossLangInfo.albumAliases,
                relatedArtists: mbCrossLangInfo.relatedArtists,
              }
            : null,
        querySummary: { album: albumTitle, artists: rawArtists, trackCount: sourceTracks.length },
      };
    }

    return {
      version: CORE_VERSION,
      detectAlbumResources,
      fetchMusicBrainzCrossLanguageInfo,
      fetchAlbumDetail,
      fetchAlbumDynamicStats,
      fetchArtistAlbumsBatch,
      searchNcmRaw,
      weapiPost,
      getLoggedInAccount,
      setAlbumCollected,
      getArtistFollowState,
      setArtistFollowed,
      getUserOwnedPlaylists,
      createPrivatePlaylist,
      addTracksToPlaylist,
      getSearchHealth,
      clearSearchCache,
      buildOrpheusUrl,
      buildNcmWebUrl,
      classifyNcmTrackPlayability,
      summarizeAlbumPlayability,
      alignTracklists,
      computeTitleSimilarity,
      computeArtistSimilarity,
    };
  }

  const api = {
    version: CORE_VERSION,
    createNcmResourceEngine,
    weapiForm,
    classifyNcmResponseKind,
    buildOrpheusUrl,
    buildNcmWebUrl,
    parseDurationToSec,
    formatSec,
    formatPublishDate,
    extractYear,
    foldDiacritics,
    stripEditionNoise,
    normMatchText,
    computeTitleSimilarity,
    computeArtistSimilarity,
    isDistinctiveTrackTitle,
    pickDistinctiveTracks,
    isUltraAmbiguousAlbum,
    classifyNcmTrackPlayability,
    summarizeAlbumPlayability,
    alignTracklists,
    trimNcmQuery,
    stripSensitiveWords,
    hasSensitiveWords,
    kanaToRomaji,
    romajiToKanaVariants,
    generateCrossScriptVariants,
  };
  if (root) root.NcmResourceCore = api;
  if (typeof window !== "undefined" && window && window !== root) {
    try { window.NcmResourceCore = api; } catch (_) {}
  }
})(typeof globalThis !== "undefined" ? globalThis : typeof window !== "undefined" ? window : this);
