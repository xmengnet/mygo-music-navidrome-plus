// Smart playlist templates, inline name matching, creation via Navidrome native API
// (same endpoint Feishin uses) and preview pages in MyGo's Browse format.

import { fail, list, t } from "./config.js";
import { toTrack } from "./mappers.js";
import { mapNativeSongs, queryNativeSongs } from "./navidrome.js";
import { invalidatePlaylists } from "./playlists.js";
import { nativeFetch, nativePost, request } from "./subsonic.js";

export const SMART_TEMPLATES = [
  {
    key: "unplayed",
    title: t("Unplayed Treasures", "冷门宝藏"),
    aliases: ["unplayed", "冷门", "冷门宝藏", "未播放"],
    desc: t("Tracks never played, shuffled (limit 100)", "从未播放过的歌曲随机排序（上限 100 首）"),
    rules: { all: [{ is: { playcount: 0 } }], sort: "random", limit: 100 },
  },
  {
    key: "loved-underplayed",
    title: t("Loved but Rarely Played", "喜欢但少听"),
    aliases: ["underplayed", "喜欢但少听", "喜欢未听"],
    desc: t("Liked tracks with fewer than 3 plays (limit 100)", "已喜欢、但播放次数少于 3 次的歌曲（上限 100 首）"),
    rules: { all: [{ is: { loved: true } }, { lt: { playcount: 3 } }], sort: "-dateloved", limit: 100 },
  },
  {
    key: "recently-added",
    title: t("Recently Added Mix", "新入库精选"),
    aliases: ["recent", "最近添加", "新入库"],
    desc: t("Tracks added in the last 30 days, shuffled (limit 100)", "最近 30 天入库的歌曲随机排序（上限 100 首）"),
    rules: { all: [{ inTheLast: { dateadded: 30 } }], sort: "random", limit: 100 },
  },
  {
    key: "80s",
    title: t("1980s Mix", "1980s 年代精选"),
    aliases: ["80s", "1980s"],
    desc: t("Songs from 1980–1989, shuffled (limit 100)", "1980–1989 年歌曲随机排序（上限 100 首）"),
    rules: { all: [{ inTheRange: { year: [1980, 1989] } }], sort: "random", limit: 100 },
  },
  {
    key: "90s",
    title: t("1990s Mix", "1990s 年代精选"),
    aliases: ["90s", "1990s"],
    desc: t("Songs from 1990–1999, shuffled (limit 100)", "1990–1999 年歌曲随机排序（上限 100 首）"),
    rules: { all: [{ inTheRange: { year: [1990, 1999] } }], sort: "random", limit: 100 },
  },
  {
    key: "2000s",
    title: t("2000s Mix", "2000s 年代精选"),
    aliases: ["2000s"],
    desc: t("Songs from 2000–2009, shuffled (limit 100)", "2000–2009 年歌曲随机排序（上限 100 首）"),
    rules: { all: [{ inTheRange: { year: [2000, 2009] } }], sort: "random", limit: 100 },
  },
  {
    key: "2010s",
    title: t("2010s Mix", "2010s 年代精选"),
    aliases: ["2010s"],
    desc: t("Songs from 2010–2019, shuffled (limit 100)", "2010–2019 年歌曲随机排序（上限 100 首）"),
    rules: { all: [{ inTheRange: { year: [2010, 2019] } }], sort: "random", limit: 100 },
  },
  {
    key: "hires-random",
    title: t("Hi-Res Random Mix", "高解析随机精选"),
    aliases: ["hires-random", "高解析随机", "hifi-random"],
    desc: t("24-bit and higher tracks in random order (limit 100)", "24bit 及以上高解析曲目随机排序（上限 100 首）"),
    rules: { all: [{ gt: { bitdepth: 23 } }], sort: "random", limit: 100 },
  },
];

export function matchSmartTemplate(rawName) {
  const raw = String(rawName || "").trim();
  if (!raw) return null;

  // Explicit prefix sp:<key or range> (or 智能:...) always wins
  const m = /^(?:sp|智能)[:：]\s*(.+)$/i.exec(raw);
  if (m) {
    const arg = m[1].trim();
    const lower = arg.toLowerCase();
    const byKey = SMART_TEMPLATES.find((tpl) =>
      tpl.key.toLowerCase() === lower || tpl.aliases.some((a) => a.toLowerCase() === lower)
    );
    if (byKey) return { name: byKey.title, rules: byKey.rules, template: byKey };
    const byRange = matchYearRange(arg);
    if (byRange) return byRange;
    return null;
  }

  // Year range directly typed in playlist name, e.g. "1985-1995"
  const byRange = matchYearRange(raw);
  if (byRange) return byRange;

  // Exact alias / template title match (never hijacks normal names like "My 80s Rock Mix")
  const lower = raw.toLowerCase();
  const exact = SMART_TEMPLATES.find((tpl) =>
    tpl.key.toLowerCase() === lower ||
    tpl.title.toLowerCase() === lower ||
    tpl.aliases.some((a) => a.toLowerCase() === lower)
  );
  return exact ? { name: exact.title, rules: exact.rules, template: exact } : null;
}

function matchYearRange(text) {
  const m = /^(\d{4})\s*[-~～—到]\s*(\d{4})$/.exec(text);
  if (!m) return null;
  const a = Number(m[1]);
  const b = Number(m[2]);
  if (a < 1900 || b > 2100 || a > b) return null;
  return {
    name: `${a}-${b} ${t("Mix", "精选")}`,
    rules: { all: [{ inTheRange: { year: [a, b] } }], sort: "random", limit: 100 },
    yearRange: [a, b],
  };
}

export function summarizeRules(rules) {
  if (!rules) return "";
  const parts = [];
  for (const item of list(rules.all || rules.any)) {
    const [op, obj] = Object.entries(item)[0] || [];
    const [field, val] = Object.entries(obj || {})[0] || [];
    if (!field) continue;
    if (op === "isMissing" && val) parts.push(t(`${field} missing/unplayed`, `${field} 未播放`));
    else if (op === "is") parts.push(`${field} = ${val === true ? "✓" : val === false ? "✗" : val}`);
    else if (op === "lt") parts.push(`${field} < ${val}`);
    else if (op === "gt") parts.push(`${field} > ${val}`);
    else if (op === "inTheLast") parts.push(t(`in last ${val} days`, `最近 ${val} 天`));
    else if (op === "inTheRange" && Array.isArray(val)) parts.push(`${val[0]}–${val[1]}`);
  }
  if (rules.limit) parts.push(t(`limit ${rules.limit}`, `上限 ${rules.limit} 首`));
  return parts.join(" · ");
}

export async function createSmartPlaylistByRules(name, rules) {
  // POST /api/playlist with `rules` object — the exact API Feishin uses to create Smart Playlists.
  const res = await nativePost("/api/playlist", {
    name: String(name || "Smart Playlist").trim(),
    comment: `${t("Smart Playlist", "智能歌单")} · ${summarizeRules(rules)}`,
    public: false,
    rules,
  });
  if (!res || !res.id) {
    throw fail("unavailable", t("Could not create Smart Playlist (username & password login required).", "创建智能歌单失败（需账号密码登录 Navidrome）。"));
  }
  invalidatePlaylists();
  return res.id;
}

export async function previewSmartTemplate(key) {
  const tpl = SMART_TEMPLATES.find((x) => x.key === key);
  if (!tpl) throw fail("unavailable", t("Template not found.", "模板不存在。"));
  const tracks = await previewTracks(tpl);
  const sampleInput = /[a-z]/i.test(tpl.aliases[0]) && /^[a-z0-9-]+$/i.test(tpl.aliases[0]) ? tpl.aliases[0] : tpl.title;
  return {
    title: `${t("Preview", "预览")} · ${tpl.title}`,
    subtitle: summarizeRules(tpl.rules),
    description: [
      t("Below are matching songs you can play right now.", "下方是符合该规则的实时匹配歌曲，可以直接播放试听。"),
      t("To create it permanently on your server: click + next to Playlists in the sidebar, type this name and press Enter:", "想保存为服务器上的永久智能歌单：点击左侧「我的歌单」旁的 + ，输入下面的名称后回车："),
      `「${sampleInput}」${sampleInput !== tpl.title ? `  ${t("or", "或")} 「${tpl.title}」` : ""}`,
      t("Custom year range tip: entering a range like 1985-1995 as the playlist name creates a smart playlist for those years.", "自定义年份技巧：在新建歌单名里直接输入 1985-1995 这样的年份区间，也能创建对应年代的智能歌单。"),
    ].join("\n"),
    sections: [{ title: t("Matching Tracks", "匹配歌曲"), tracks, empty: t("No matching tracks found.", "暂时没有匹配的歌曲。") }],
  };
}

export function smartGuidePage() {
  // Show template list as clean album-like cards WITHOUT external random URLs: use coverUrl-free cards
  // (MyGo renders its clean radio icon for link cards without imageUrl, which looks tidy in a grid).
  return {
    title: t("Smart Playlist Studio", "智能歌单工坊"),
    subtitle: t("Powered by Navidrome native Smart Playlists", "基于 Navidrome 原生智能歌单（与 Feishin 同源）"),
    description: [
      t("Navidrome Smart Playlists live on your server, update automatically as you listen, and appear in every client (Feishin, web UI, MyGo).", "智能歌单保存在 Navidrome 服务器数据库中，随听歌行为自动更新，在网页端、Feishin 和 MyGo 里都能同步看到。"),
      t("How to create one: browse a template below to preview songs, then click + next to Playlists in the sidebar and type the template's short name (like unplayed or 冷门宝藏, or 80s).", "怎么创建：先点击下方模板预览歌曲；确认喜欢后，点左侧「我的歌单」右边的 + 按钮，输入模板短名称（例如 unplayed、冷门宝藏 或 80s）回车即可创建到服务器。"),
      t("Custom year range: type any range like 1985-1995 directly as the new playlist name for a custom year-based smart playlist.", "自定义年份：新建歌单时直接输入 1985-1995 格式的年份区间，即可生成该区间年份的智能歌单。"),
    ].join("\n"),
    sections: [{
      title: t("Templates", "预设模板（点击预览）"),
      links: SMART_TEMPLATES.map((tpl) => ({
        title: tpl.title,
        subtitle: `${summarizeRules(tpl.rules)} · ${tpl.aliases[0]}`,
        page: `smart-preview:${tpl.key}`,
      })),
    }],
  };
}

async function previewTracks(tpl) {
  const key = tpl.key;
  try {
    if (key === "unplayed") {
      const r = await queryNativeSongs({ offset: 0, sort: "playCount", order: "ASC" });
      if (r && r.tracks.length) return r.tracks.slice(0, 50);
    }
    if (key === "loved-underplayed") {
      const st = await request("getStarred2");
      return list(st.starred2?.song).slice(0, 50).map(toTrack);
    }
    const range = tpl.rules.all.find((c) => c.inTheRange?.year)?.inTheRange?.year;
    if (range) {
      const [y1, y2] = range;
      // Sample 6 years across the range from native index
      const years = [y1, Math.round(y1 + (y2 - y1) / 4), Math.round(y1 + (y2 - y1) / 2), Math.round(y1 + (3 * (y2 - y1)) / 4), y2];
      const pages = await Promise.all(years.map((y) => nativeFetch("/api/song", { _start: 0, _end: 15, year: y }, { timeoutMs: 10000 })));
      const merged = pages.filter(Boolean).flatMap((p) => p.data || []);
      if (merged.length) return mapNativeSongs(merged).slice(0, 50);
    }
    if (key === "hires-random") {
      const r = await queryNativeSongs({ offset: 0, sort: "sample_rate", order: "DESC", filters: { bit_depth: 24 } });
      if (r) return r.tracks.slice(0, 50);
    }
    if (key === "recently-added") {
      const r = await queryNativeSongs({ offset: 0, sort: "createdAt", order: "DESC" });
      if (r) return r.tracks.slice(0, 50);
    }
  } catch { /* best-effort preview */ }
  const d = await request("getRandomSongs", { size: 40 });
  return list(d.randomSongs?.song).slice(0, 50).map(toTrack);
}
