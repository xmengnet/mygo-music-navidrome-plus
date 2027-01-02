// 推荐引擎：用播放历史构建品味画像，按艺人 / 流派 / 年代亲和度给候选曲目打分。
//
// 设计取舍：曲库大而播放历史稀疏时（实测 6.5 万首里只有约 340 首播放过），
// 协同过滤完全无法冷启动，因此以「规则启发 + 内容亲和」为主：
//   1. 同艺人深挖 —— 你反复听的艺人还有哪些歌没听过（置信度最高）
//   2. 同流派 —— 换口味但不跑偏
//   3. 收藏与遗忘 —— 显式正反馈 + 长期未播
//
// 性能约束（实测）：原生 /api/song 的全局排序（playCount / playDate）在冷缓存下要 10-30 秒，
// 且响应里带歌词、单首 4-6KB；而按 artist_id 过滤走索引只要 1 秒。
// 因此品味画像改用 Subsonic 的 getAlbumList2?type=frequent（1 秒、35KB，自带专辑播放次数、
// 流派与年代），候选曲目只用「按艺人过滤」的原生查询 + getSongsByGenre，全程不碰全局排序。
//
// 装了 sonic 插件（AudioMuse-AI / navidrome-sonic / maestro）时，getSimilarSongs2 会返回
// 音频相似结果，作为额外加成参与打分。

import { cached, list, t } from "./config.js";
import { toTrack } from "./mappers.js";
import { queryNativeDetailed } from "./navidrome.js";
import { optionalRequest } from "./subsonic.js";

const PROFILE_TTL = 30 * 60 * 1000;
const RESULT_TTL = 30 * 60 * 1000;
const RECENT_DAYS = 14; // 最近播放过的曲目不再推荐
const FORGOTTEN_DAYS = 30; // 收藏曲目超过这么久没听就算「遗忘」
const MAX_PER_ARTIST = 3; // 单艺人上限，保证列表多样性
const MAX_PER_ALBUM = 2;
const FREQUENT_ALBUMS = 50; // 常听专辑，用于构建品味画像
const ARTIST_FANOUT = 4; // 深挖几位常听艺人
const ARTIST_POOL = 30; // 每位艺人取多少首候选
const GENRE_FANOUT = 1;
const GENRE_POOL = 40;
const FETCH_CONCURRENCY = 6; // 登录已单飞，并发只影响 Navidrome 查询压力

// 曲库里的流派标签常以大小写、简繁、中英混写并存（Pop / pop / 国语流行乐 / 國語流行樂），
// 不归一化会把同一流派拆成多个弱信号。键为归一化后的形式（小写、去空格与连字符）。
const GENRE_ALIASES = new Map([
  ["國語流行樂", "国语流行乐"],
  ["国语流行", "国语流行乐"],
  ["华语流行", "国语流行乐"],
  ["華語流行樂", "国语流行乐"],
  ["mandopop", "国语流行乐"],
  ["マンドポップ", "国语流行乐"],
  ["pop", "流行"],
  ["流行乐", "流行"],
  ["rock", "摇滚"],
  ["摇滚乐", "摇滚"],
  ["jpop", "日本流行"],
  ["anime", "动画"],
  ["soundtrack", "原声"],
  ["ost", "原声"],
]);

// 伴奏、口白、纯音乐这类曲目通常不是用户想听的「歌」，按流派取候选时很容易混进来。
const FILLER_PATTERN = /(伴奏|纯音乐|口白|instrumental|karaoke|off\s*vocal|interlude|^intro\b|^outro\b)/i;

function normalizeGenre(raw) {
  const key = String(raw || "").trim().toLowerCase().replace(/[\s\-_/]+/g, "");
  if (!key) return "";
  return GENRE_ALIASES.get(key) || key;
}

function decadeOf(year) {
  const y = Number(year) || 0;
  if (y < 1950) return 0;
  return Math.floor(y / 10) * 10;
}

function mostCommonRaw(counts) {
  let best = "";
  let bestCount = -1;
  for (const [raw, n] of counts) {
    if (n > bestCount) {
      best = raw;
      bestCount = n;
    }
  }
  return best;
}

// 稳定抖动：同一天同一批次结果固定，但能打散同分曲目，避免每次都是同一批。
function jitter(id, seed) {
  let h = (seed >>> 0) || 1;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return ((h % 1000) / 1000 - 0.5) * 0.08;
}

// 原生 API 并发受限，按固定并发度跑完所有候选查询。
async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    for (;;) {
      const i = next++;
      if (i >= items.length) return;
      out[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return out;
}

// 把 Subsonic Child 与原生 song 统一成推荐引擎内部使用的候选结构。
function mapSubsonicSong(s) {
  return {
    track: toTrack(s),
    id: String(s.id),
    artistId: String(s.artistId || ""),
    artistName: String(s.artist || ""),
    albumId: String(s.albumId || ""),
    genre: String(s.genre || ""),
    year: Number(s.year) || 0,
    playCount: Number(s.playCount) || 0,
    playDate: String(s.played || ""),
  };
}

function isRecent(song, cutoff) {
  const ts = Date.parse(song.playDate || "");
  return Number.isFinite(ts) && ts >= cutoff;
}

// --- 品味画像 ---

// 用「常听专辑」而不是「按播放次数排序的单曲」构建画像：
// getAlbumList2?type=frequent 走索引，1 秒返回 50 张专辑（含播放次数、流派、年代），
// 而原生 /api/song 的全局 playCount 排序在冷缓存下要 10 秒以上。
async function buildProfile() {
  return cached("rec:profile", PROFILE_TTL, async () => {
    const [frequent, starred] = await Promise.all([
      optionalRequest("getAlbumList2", { type: "frequent", size: FREQUENT_ALBUMS }),
      optionalRequest("getStarred2"),
    ]);
    const albums = list(frequent?.albumList2?.album);
    const starredSongs = list(starred?.starred2?.song).map(mapSubsonicSong);

    const artistPlays = new Map(); // artistId -> { id, name, plays }
    const genrePlays = new Map(); // 归一化流派 -> { plays, rawCounts }
    const decadePlays = new Map(); // 年代 -> plays

    for (const a of albums) {
      const weight = Number(a.playCount) || 0;
      if (!weight) continue;
      const artistId = String(a.artistId || "");
      if (artistId) {
        const cur = artistPlays.get(artistId) || { id: artistId, name: String(a.artist || ""), plays: 0 };
        cur.plays += weight;
        if (!cur.name && a.artist) cur.name = String(a.artist);
        artistPlays.set(artistId, cur);
      }
      const genre = normalizeGenre(a.genre);
      if (genre) {
        const cur = genrePlays.get(genre) || { plays: 0, rawCounts: new Map() };
        cur.plays += weight;
        cur.rawCounts.set(a.genre, (cur.rawCounts.get(a.genre) || 0) + 1);
        genrePlays.set(genre, cur);
      }
      const decade = decadeOf(a.year);
      if (decade) decadePlays.set(decade, (decadePlays.get(decade) || 0) + weight);
    }

    const maxArtist = Math.max(1, ...[...artistPlays.values()].map((a) => a.plays));
    const artistWeights = new Map();
    for (const [id, a] of artistPlays) artistWeights.set(id, a.plays / maxArtist);

    const maxGenre = Math.max(1, ...[...genrePlays.values()].map((g) => g.plays));
    const genreWeights = new Map();
    for (const [name, g] of genrePlays) genreWeights.set(name, g.plays / maxGenre);

    const maxDecade = Math.max(1, ...[...decadePlays.values()]);
    const decadeWeights = new Map();
    for (const [decade, plays] of decadePlays) decadeWeights.set(decade, plays / maxDecade);

    return {
      hasHistory: artistPlays.size > 0,
      albumCount: albums.length,
      artistWeights,
      genreWeights,
      decadeWeights,
      topArtists: [...artistPlays.values()].sort((a, b) => b.plays - a.plays).slice(0, ARTIST_FANOUT),
      topGenres: [...genrePlays.entries()]
        .sort((a, b) => b[1].plays - a[1].plays)
        .slice(0, GENRE_FANOUT)
        .map(([name, g]) => ({ name, raw: mostCommonRaw(g.rawCounts), plays: g.plays })),
      starredSongs,
      starredArtistIds: new Set(starredSongs.map((s) => s.artistId).filter(Boolean)),
    };
  });
}

// --- 候选生成 ---

// 候选池按「播放次数升序」取，未播放的曲目排在最前，天然偏向没听过的歌；
// batch 递增时整体后移一页，实现「换一批」。
async function gatherCandidates(profile, batch) {
  const jobs = [];
  for (const artist of profile.topArtists) {
    jobs.push(() => queryNativeDetailed({
      offset: batch * ARTIST_POOL,
      size: ARTIST_POOL,
      sort: "playCount",
      order: "ASC",
      filters: { artist_id: artist.id },
    }).then((r) => r?.songs || []));
  }
  for (const genre of profile.topGenres) {
    if (!genre.raw) continue;
    jobs.push(() => optionalRequest("getSongsByGenre", {
      genre: genre.raw,
      count: GENRE_POOL,
      offset: batch * GENRE_POOL,
    }).then((r) => list(r?.songsByGenre?.song).map(mapSubsonicSong)));
  }

  const pages = await mapLimit(jobs, FETCH_CONCURRENCY, (job) => job().catch(() => []));
  const byId = new Map();
  for (const page of pages) {
    for (const song of page) {
      if (!song.id) continue;
      if (!byId.has(song.id)) byId.set(song.id, song);
    }
  }
  return [...byId.values()];
}

// --- sonic 加成 ---

// 装了 sonic 插件（AudioMuse-AI / navidrome-sonic / maestro）时，Navidrome 会在
// getOpenSubsonicExtensions 里声明 sonicSimilarity，此时 getSimilarSongs2 返回音频相似曲目。
// 未安装时该接口会退回 Last.fm / Deezer，对冷门曲库基本查不到东西而且很慢，
// 所以先用扩展声明做一次廉价探测（响应只有几百字节），结果缓存 1 小时。
const SONIC_TTL = 60 * 60 * 1000;

function sonicNeighbours(profile) {
  const seed = profile.starredSongs[0]?.id;
  if (!seed) return Promise.resolve(new Set());
  return cached(`rec:sonic:${seed}`, SONIC_TTL, async () => {
    const ext = await optionalRequest("getOpenSubsonicExtensions", {}, { timeoutMs: 5000 });
    const names = list(ext?.openSubsonicExtensions).map((e) => String(e?.name || ""));
    if (!names.includes("sonicSimilarity")) return new Set();
    const res = await optionalRequest("getSimilarSongs2", { id: seed, count: 40 }, { timeoutMs: 8000 });
    return new Set(list(res?.similarSongs2?.song).map((s) => String(s.id)));
  });
}

// --- 打分与挑选 ---

function scoreCandidate(song, profile, seed, sonicIds, recentCutoff) {
  let score = 0;
  // 音频相似度命中（仅在装了 sonic 插件时非空）
  if (sonicIds && sonicIds.has(song.id)) score += 0.25;
  // 艺人亲和度：最强信号，你反复听的艺人权重最高
  score += 0.55 * (profile.artistWeights.get(song.artistId) || 0);
  // 流派亲和度
  score += 0.2 * (profile.genreWeights.get(normalizeGenre(song.genre)) || 0);
  // 年代亲和度
  score += 0.1 * (profile.decadeWeights.get(decadeOf(song.year)) || 0);
  // 收藏过的艺人额外加成
  if (profile.starredArtistIds.has(song.artistId)) score += 0.1;
  // 未播放的曲目优先（re-discovery），已播放的按次数衰减
  if (song.playCount === 0) score += 0.08;
  else score -= 0.25 * Math.min(1, song.playCount / 5);
  // 最近播放过的直接排除（selectTop 里已过滤，这里再兜一层）
  if (isRecent(song, recentCutoff)) score -= 1;
  // 伴奏 / 口白 / 过短的过场曲降权
  if (FILLER_PATTERN.test(song.track.name)) score -= 0.3;
  if (song.track.duration > 0 && song.track.duration < 60000) score -= 0.2;
  score += jitter(song.id, seed);
  return score;
}

function selectTop(candidates, profile, { limit, seed, sonicIds = null, onlyArtists = null, excludeArtists = null, excludeIds = null }) {
  const recentCutoff = Date.now() - RECENT_DAYS * 86400000;
  const scored = [];
  for (const song of candidates) {
    if (isRecent(song, recentCutoff)) continue;
    if (excludeIds && excludeIds.has(song.id)) continue;
    if (onlyArtists && !onlyArtists.has(song.artistId)) continue;
    if (excludeArtists && excludeArtists.has(song.artistId)) continue;
    scored.push({ song, score: scoreCandidate(song, profile, seed, sonicIds, recentCutoff) });
  }
  scored.sort((a, b) => b.score - a.score);

  const out = [];
  const perArtist = new Map();
  const perAlbum = new Map();
  for (const { song } of scored) {
    if (out.length >= limit) break;
    const artistCount = perArtist.get(song.artistId) || 0;
    if (artistCount >= MAX_PER_ARTIST) continue;
    const albumCount = perAlbum.get(song.albumId) || 0;
    if (albumCount >= MAX_PER_ALBUM) continue;
    perArtist.set(song.artistId, artistCount + 1);
    perAlbum.set(song.albumId, albumCount + 1);
    out.push(song);
  }
  return out;
}

// 主列表按 2:1 交替合并「常听艺人」与「其他艺人」，
// 否则纯按得分排序会让前 20 首全是同几位艺人，看起来像在重复推荐。
function mergeBalanced(top, other, limit) {
  const out = [];
  let ti = 0;
  let oi = 0;
  while (out.length < limit && (ti < top.length || oi < other.length)) {
    for (let k = 0; k < 2 && ti < top.length && out.length < limit; k++) out.push(top[ti++]);
    if (oi < other.length && out.length < limit) out.push(other[oi++]);
  }
  return out;
}

// 收藏过但很久没听的曲目：显式正反馈 + 长期未播，是 re-discovery 里最稳的一档。
function forgottenFavourites(profile, limit) {
  const cutoff = Date.now() - FORGOTTEN_DAYS * 86400000;
  return profile.starredSongs
    .filter((s) => {
      const ts = Date.parse(s.playDate || "");
      return !Number.isFinite(ts) || ts < cutoff;
    })
    .slice(0, limit);
}

// --- 对外入口 ---

export function recommend({ batch = 0 } = {}) {
  const daySeed = Math.floor(Date.now() / 86400000);
  return cached(`rec:result:${daySeed}:${batch}`, RESULT_TTL, () => buildRecommendation(daySeed, batch));
}

async function buildRecommendation(daySeed, batch) {
  const profile = await buildProfile();
  if (!profile.hasHistory) {
    return { profile, main: [], artistDeep: [], explore: [], forgotten: [], fallback: true };
  }
  // 候选抓取与 sonic 探测并行发出；sonic 不可用时最多只多付一次探测开销（结果缓存 1 小时）。
  const [candidates, sonicIds] = await Promise.all([
    gatherCandidates(profile, batch),
    sonicNeighbours(profile).catch(() => new Set()),
  ]);
  const seed = daySeed + batch * 7919;
  const topArtistIds = new Set(profile.topArtists.map((a) => a.id));

  // 各区块之间去重：主列表先挑，后面两个区块只补充主列表没覆盖到的曲目，
  // 否则「同艺人深挖」会和「为你推荐」大面积重复。
  const mainTop = selectTop(candidates, profile, { limit: 12, seed, sonicIds, onlyArtists: topArtistIds });
  const mainOther = selectTop(candidates, profile, { limit: 8, seed: seed + 3, sonicIds, excludeArtists: topArtistIds });
  const main = mergeBalanced(mainTop, mainOther, 20);
  const used = new Set(main.map((s) => s.id));
  const artistDeep = selectTop(candidates, profile, { limit: 15, seed: seed + 1, sonicIds, onlyArtists: topArtistIds, excludeIds: used });
  for (const s of artistDeep) used.add(s.id);
  const explore = selectTop(candidates, profile, { limit: 15, seed: seed + 2, sonicIds, excludeArtists: topArtistIds, excludeIds: used });

  return {
    profile,
    main,
    full: selectTop(candidates, profile, { limit: 60, seed, sonicIds }),
    artistDeep,
    explore,
    forgotten: forgottenFavourites(profile, 15),
    fallback: false,
  };
}

// 原生 API 不可用（例如只用 API Key 登录）时的兜底：收藏 + 相似 + 随机。
async function fallbackTracks(limit) {
  const starred = await optionalRequest("getStarred2");
  const liked = list(starred?.starred2?.song);
  let similars = [];
  if (liked.length) {
    const seed = liked[Math.floor(Date.now() / 86400000) % liked.length];
    const sim = await optionalRequest("getSimilarSongs2", { id: seed.id, count: limit + 20 });
    similars = list(sim?.similarSongs2?.song);
  }
  const rand = await optionalRequest("getRandomSongs", { size: 80 });
  const pool = [...similars, ...liked, ...list(rand?.randomSongs?.song)];
  const seen = new Set();
  const out = [];
  for (const s of pool) {
    if (!s || !s.id || seen.has(String(s.id))) continue;
    seen.add(String(s.id));
    out.push(toTrack(s));
    if (out.length >= limit) break;
  }
  return out;
}

// 首页「每日推荐」卡片：复用同一套引擎，取综合得分最高的若干首。
export async function dailyPicks(limit = 20) {
  const result = await recommend({ batch: 0 });
  if (result.main.length) return result.main.slice(0, limit).map((s) => s.track);
  return fallbackTracks(limit);
}

function profileSubtitle(profile) {
  if (!profile.hasHistory) return "";
  const parts = [];
  if (profile.albumCount) parts.push(`${t("Based on", "基于")} ${profile.albumCount} ${t("frequently played albums", "张常听专辑")}`);
  const names = profile.topArtists.slice(0, 3).map((a) => a.name).filter(Boolean);
  if (names.length) parts.push(names.join(" · "));
  return parts.join(" · ");
}

export async function recommendPage({ batch = 0 } = {}) {
  const result = await recommend({ batch });
  const { profile } = result;

  if (result.fallback) {
    const tracks = await fallbackTracks(20);
    return {
      title: t("Recommendations", "推荐"),
      subtitle: t("Native Navidrome stats unavailable for this sign-in mode.", "当前登录方式无法读取播放统计（需账号密码登录）。"),
      sections: [{ tracks, empty: t("Nothing to recommend yet.", "暂时没有可推荐的内容。") }],
    };
  }

  const sections = [];
  if (result.main.length) {
    sections.push({
      title: t("Made for You", "为你推荐"),
      subtitle: profileSubtitle(profile),
      tracks: result.main.map((s) => s.track),
      morePage: "recommend-more",
    });
  }
  if (result.artistDeep.length) {
    sections.push({
      title: t("More from Artists You Play", "同艺人深挖"),
      subtitle: t("Unplayed tracks from the artists you listen to most", "你最常听的艺人里，你还没听过的歌"),
      tracks: result.artistDeep.map((s) => s.track),
    });
  }
  if (result.explore.length) {
    sections.push({
      title: t("Same Vibe, New Names", "换个口味"),
      subtitle: t("Matches your genres and eras, but different artists", "同流派、同年代，但换一批艺人"),
      tracks: result.explore.map((s) => s.track),
    });
  }
  if (result.forgotten.length) {
    sections.push({
      title: t("Forgotten Favourites", "遗忘的收藏"),
      subtitle: t("Saved but not played in a while", "收藏过，但很久没听了"),
      tracks: result.forgotten.map((s) => s.track),
    });
  }
  if (!sections.length) {
    sections.push({ tracks: [], empty: t("Nothing to recommend yet. Play a few songs first.", "暂时没有可推荐的内容，先听几首歌吧。") });
  }
  sections.push({
    links: [
      { title: t("Shuffle a new batch", "换一批"), page: `recommend:${batch + 1}` },
      { title: t("Full recommendation list", "完整推荐列表"), page: "recommend-more" },
    ],
  });
  return { title: t("Recommendations", "推荐"), subtitle: profileSubtitle(profile), sections };
}

export async function recommendMorePage({ batch = 0 } = {}) {
  const result = await recommend({ batch });
  const tracks = (result.full || result.main || []).map((s) => s.track);
  return {
    title: t("Full recommendation list", "完整推荐列表"),
    subtitle: profileSubtitle(result.profile),
    sections: [
      { tracks, empty: t("Nothing to recommend yet.", "暂时没有可推荐的内容。") },
      { links: [{ title: t("Shuffle a new batch", "换一批"), page: `recommend-more:${batch + 1}` }] },
    ],
  };
}
