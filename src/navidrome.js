// Navidrome-specific capabilities via the Web native API and extended Subsonic parameters.
// Everything here degrades gracefully to standard Subsonic calls when native API is unavailable.

import { PAGE_SIZE, cached, fail, list, t } from "./config.js";
import { toAlbum, toArtist, toTrack } from "./mappers.js";
import { nativeFetch, request } from "./subsonic.js";

// --- Native song queries with sorting & filtering (return null so callers can fall back to Subsonic) ---

// Album cover art from Subsonic IDs uses plain album ID (not al-<id> prefix); native song coverArt uses albumId directly.
export function mapNativeSongs(rawSongs) {
  return list(rawSongs).filter((s) => !s.missing).map((s) => toTrack({
    id: s.id,
    title: s.title,
    artist: s.artist || s.albumArtist,
    artistId: s.artistId || s.albumArtistId,
    artists: Array.isArray(s.artists) ? s.artists.map((a) => (typeof a === "string" ? { name: a } : a)) : undefined,
    album: s.album,
    albumId: s.albumId,
    coverArt: s.albumId || undefined,
    duration: s.duration,
    year: s.year || s.releaseYear,
    suffix: s.suffix,
  }));
}

export async function queryNativeSongs({ offset = 0, sort = "playCount", order = "DESC", filters = {} } = {}) {
  const params = { _start: offset, _end: offset + PAGE_SIZE, _sort: sort, _order: order };
  for (const [k, v] of Object.entries(filters)) params[k] = v;
  const res = await nativeFetch("/api/song", params, { timeoutMs: 20000 });
  if (!res || !Array.isArray(res.data)) return null;
  const tracks = mapNativeSongs(res.data);
  const hasMore = res.total !== undefined ? offset + PAGE_SIZE < res.total : tracks.length >= PAGE_SIZE;
  return { tracks, more: hasMore, total: res.total };
}

// --- Library composition & listening stats ---

export function libraryOverview() {
  return cached("stats:overview", 10 * 60 * 1000, async () => {
    // Keep concurrency low (3 at a time) so Navidrome handles counts comfortably.
    const [songsRes, albumsRes, artistsRes] = await Promise.all([
      nativeFetch("/api/song", { _start: 0, _end: 1 }, { timeoutMs: 20000 }),
      nativeFetch("/api/album", { _start: 0, _end: 1 }, { timeoutMs: 20000 }),
      nativeFetch("/api/artist", { _start: 0, _end: 1 }, { timeoutMs: 20000 }),
    ]);
    const [flac, hires] = await Promise.all([flacTrackCount(), hiresTrackCount()]);
    if (!songsRes || songsRes.total === undefined) return null;
    return {
      songs: songsRes.total || 0,
      flac,
      hires,
      albums: albumsRes?.total || 0,
      artists: artistsRes?.total || 0,
    };
  });
}

export function topSongsByPlays(offset = 0) {
  return cached(`stats:topSongs:${offset}`, 5 * 60 * 1000, async () => {
    const r = await queryNativeSongs({ offset, sort: "playCount", order: "DESC" });
    return r;
  });
}

export function recentSongPlays(offset = 0) {
  return cached(`stats:recentSongs:${offset}`, 2 * 60 * 1000, async () => {
    const r = await queryNativeSongs({ offset, sort: "lastPlayed", order: "DESC" });
    return r;
  });
}

// Songs never played (playCount NULL sorts first with ASC) — great for discovering forgotten music in huge libraries.
export function unplayedGems(offset = 0) {
  return cached(`stats:unplayed:${offset}`, 10 * 60 * 1000, async () => {
    const r = await queryNativeSongs({ offset, sort: "playCount", order: "ASC", filters: { year: undefined } });
    return r;
  });
}

export function topArtistsBySize(offset = 0) {
  return cached(`stats:topArtists:${offset}`, 10 * 60 * 1000, async () => {
    const res = await nativeFetch("/api/artist", {
      _start: offset, _end: offset + 40, _sort: "songCount", _order: "DESC",
    }, { timeoutMs: 15000 });
    if (!res || !Array.isArray(res.data)) return null;
    const artists = res.data.filter((a) => a.name && a.name.trim()).map((a) => {
      const count = a.songCount || a.stats?.artist?.songCount || a.stats?.maincredit?.songCount || 0;
      const ar = toArtist({ id: a.id, name: a.name, imageAbsent: a.imageAbsent });
      return { artist: ar, songCount: count, subtitle: `${count} ${t("songs", "首歌曲")}` };
    });
    return { artists: artists.map((x) => x.artist), details: artists, more: res.total === undefined || offset + 40 < res.total, total: res.total };
  });
}

// --- Hi-Res / Lossless library explorer ---

export function hiresTracks(offset = 0) {
  return cached(`hires:tracks:${offset}`, 5 * 60 * 1000, async () => {
    // True Hi-Res: 24-bit depth sorted by highest sample rate first (192kHz, 96kHz, 48kHz).
    const r = await queryNativeSongs({ offset, sort: "sample_rate", order: "DESC", filters: { bit_depth: 24 } });
    return r;
  });
}

export function flacTrackCount() {
  return cached("count:flac", 10 * 60 * 1000, async () => {
    const res = await nativeFetch("/api/song", { _start: 0, _end: 1, suffix: "flac" }, { timeoutMs: 20000 });
    return res?.total || 0;
  });
}

export function hiresTrackCount() {
  return cached("count:hires", 10 * 60 * 1000, async () => {
    const res = await nativeFetch("/api/song", { _start: 0, _end: 1, bit_depth: 24 }, { timeoutMs: 20000 });
    return res?.total || 0;
  });
}

export function losslessFlacTracks(offset = 0) {
  return cached(`hires:flac:${offset}`, 5 * 60 * 1000, async () => {
    const r = await queryNativeSongs({ offset, sort: "createdAt", order: "DESC", filters: { suffix: "flac" } });
    return r;
  });
}

export function hiresAlbums(offset = 0) {
  return cached(`hires:albums:${offset}`, 5 * 60 * 1000, async () => {
    // Native album repository supports sorting by recent/added; filter albums by genre or fetch highest quality albums.
    const res = await nativeFetch("/api/album", {
      _start: offset, _end: offset + PAGE_SIZE, _sort: "year", _order: "DESC",
    }, { timeoutMs: 15000 });
    if (!res || !Array.isArray(res.data)) return null;
    return {
      albums: res.data.filter((a) => !a.missing).map((a) => toAlbum({
        id: a.id, name: a.name, artist: a.albumArtist, artistId: a.albumArtistId, coverArt: a.id, year: a.maxYear || a.minYear, starred: false,
      })),
      more: res.total === undefined || offset + PAGE_SIZE < res.total,
      total: res.total,
    };
  });
}

// --- Smart playlists ---

export function fetchNativePlaylistsMeta() {
  return cached("native:playlists:meta", 60 * 1000, async () => {
    const res = await nativeFetch("/api/playlist", { _start: 0, _end: 500, _sort: "name", _order: "ASC" }, { timeoutMs: 15000 });
    if (!res || !Array.isArray(res.data)) return null;
    const map = new Map();
    for (const p of res.data) {
      map.set(String(p.id), {
        isSmart: Boolean(p.rules && Object.keys(p.rules).length),
        rules: p.rules || null,
        ownerName: p.ownerName || "",
        publicFlag: Boolean(p.public),
      });
    }
    return map;
  });
}

// Translate common Navidrome smart playlist rule conditions into human-readable text.
function describeCondition(cond) {
  if (!cond || typeof cond !== "object") return "";
  const k = Object.keys(cond)[0];
  const val = cond[k];
  if (!val || typeof val !== "object") return "";
  const [field, expected] = Object.entries(val)[0] || [];
  const fieldNames = {
    loved: t("Liked", "喜欢"), rating: t("Rating", "评分"), playcount: t("Play count", "播放次数"),
    albumplaycount: t("Album plays", "专辑播放次数"), year: t("Year", "年份"), genre: t("Genre", "流派"),
    artist: t("Artist", "艺人"), albumartist: t("Album artist", "专辑艺人"), lastplayed: t("Last played", "最近播放"),
    dateloved: t("Date liked", "收藏日期"), bpm: t("BPM", "节奏"), duration: t("Duration", "时长"),
    bitdepth: t("Bit depth", "位深"), dateadded: t("Date added", "入库日期"),
  };
  const ops = { is: "=", isnot: "≠", gt: ">", lt: "<", contains: t("contains", "包含"), notcontains: t("not contains", "不含"), inTheLast: t("in last (days):", "最近天数:"), inTheRange: t("range:", "区间:") };
  const fname = fieldNames[String(field).toLowerCase()] || field || "";
  if (k === "inTheRange" && Array.isArray(expected)) return `${fname} ${expected[0]}–${expected[1]}`;
  if (k === "inTheLast") return `${t("In the last", "最近")} ${expected} ${t("days", "天")}`;
  const op = ops[k] || k;
  let valText = String(expected);
  if (expected === true) valText = "✓";
  if (expected === false) valText = "✗";
  return `${fname} ${op} ${valText}`.trim();
}

export function describeSmartRules(rules) {
  if (!rules || typeof rules !== "object") return "";
  const parts = [];
  if (Array.isArray(rules.all) && rules.all.length) {
    const conds = rules.all.map(describeCondition).filter(Boolean);
    if (conds.length) parts.push(`${t("Match all", "满足全部")}: ${conds.join("，")}`);
  }
  if (Array.isArray(rules.any) && rules.any.length) {
    const conds = rules.any.map(describeCondition).filter(Boolean);
    if (conds.length) parts.push(`${t("Match any", "满足任一")}: ${conds.join("，")}`);
  }
  if (rules.sort) {
    const rawSort = String(rules.sort);
    const s = rawSort.replace(/^[+-]/, "");
    const hasDir = rawSort.startsWith("-");
    parts.push(s === "random"
      ? t("Shuffled", "随机排序")
      : `${t("Sort by", "排序")} ${s}${hasDir ? ` (${t("descending", "降序")})` : ""}`);
  }
  if (rules.limit) parts.push(`${t("Limit", "上限")} ${rules.limit} ${t("songs", "首")}`);
  return parts.join(" · ");
}
