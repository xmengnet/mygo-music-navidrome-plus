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

// 推荐引擎需要播放次数、最近播放时间、流派、年代等字段，toTrack 会把它们丢掉，因此单独映射一份。
// 注意：原生 /api/song 不支持字段裁剪，响应里带 lyrics，单首约 4-6KB，调用方需控制单次条数。
export function mapNativeSongsDetailed(rawSongs) {
  return list(rawSongs).filter((s) => !s.missing).map((s) => ({
    track: toTrack({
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
    }),
    id: String(s.id),
    artistId: String(s.artistId || s.albumArtistId || ""),
    artistName: String(s.artist || s.albumArtist || ""),
    albumId: String(s.albumId || ""),
    genre: String(s.genre || ""),
    year: Number(s.year || s.releaseYear) || 0,
    playCount: Number(s.playCount) || 0,
    playDate: String(s.playDate || ""),
    starred: Boolean(s.starred),
  }));
}

// 与 queryNativeSongs 的区别：可自定义单页条数，并返回带播放统计的完整字段。
// _sort 的合法值实测为 playCount / playDate / starred / rating / createdAt / random；
// 注意 lastPlayed 不是合法字段（会被忽略并返回未播放曲目），最近播放必须用 playDate。
export async function queryNativeDetailed({ offset = 0, size = 100, sort = "playCount", order = "DESC", filters = {} } = {}) {
  const params = { _start: offset, _end: offset + size, _sort: sort, _order: order };
  for (const [k, v] of Object.entries(filters)) {
    if (v !== undefined && v !== null && v !== "") params[k] = v;
  }
  const res = await nativeFetch("/api/song", params, { timeoutMs: 25000 });
  if (!res || !Array.isArray(res.data)) return null;
  return { songs: mapNativeSongsDetailed(res.data), total: res.total };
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
    // 最近播放必须按 playDate 排序：lastPlayed 不是合法字段，会被忽略并返回未播放曲目。
    const r = await queryNativeSongs({ offset, sort: "playDate", order: "DESC" });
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
