// Internet radio stations, library shuffle station, artist/genre/song radio and daily picks.

import { PAGE_SIZE, list, t } from "./config.js";
import { toTrack } from "./mappers.js";
import { optionalRequest, request } from "./subsonic.js";

export const RADIO_SHUFFLE = "navidrome-plus:radio:shuffle";
export const RADIO_STARRED = "navidrome-plus:radio:starred";
export const RADIO_DAILY = "navidrome-plus:radio:daily";
const PREFIX = "navidrome-plus:radio:";
const INTERENT_PREFIX = `${PREFIX}internet:`;
const ARTIST_PREFIX = `${PREFIX}artist:`;
const GENRE_PREFIX = `${PREFIX}genre:`;
const DECADE_PREFIX = `${PREFIX}decade:`;
const TRACK_PREFIX = `${PREFIX}track:`;

const encodePart = (v) => encodeURIComponent(String(v));

export function artistRadioId(artistId, name) {
  return `${ARTIST_PREFIX}${encodeURIComponent(artistId)}:${encodeURIComponent(name || "")}`;
}

export function genreRadioId(genre) {
  return `${GENRE_PREFIX}${encodePart(genre)}`;
}

export function trackRadioId(trackId) {
  return `${TRACK_PREFIX}${encodePart(trackId)}`;
}

function dedupeTracks(tracks, limit = 50) {
  const seen = new Set();
  const out = [];
  for (const tr of tracks) {
    if (!tr || !tr.id || seen.has(String(tr.id))) continue;
    seen.add(String(tr.id));
    out.push(toTrack(tr));
    if (out.length >= limit) break;
  }
  return out;
}

function shuffleArray(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export async function stations() {
  const [radios, genres] = await Promise.all([
    optionalRequest("getInternetRadioStations"),
    optionalRequest("getGenres"),
  ]);
  const net = list(radios?.internetRadioStations?.internetRadioStation)
    .filter((r) => r.streamUrl)
    .map((r) => ({
      id: `${INTERENT_PREFIX}${encodePart(r.id)}`,
      name: r.name || t("Radio", "网络电台"),
      description: r.homePageUrl || r.streamUrl || "",
      imageUrl: r.imageUrl || undefined,
    }));
  // Top genres in the user's library become endless genre radio stations (filtered by getRandomSongs genre param).
  const topGenres = list(genres?.genres?.genre)
    .filter((g) => g.value)
    .sort((a, b) => (b.songCount || 0) - (a.songCount || 0))
    .slice(0, 3);
  const genreRadios = topGenres.map((g) => ({
    id: genreRadioId(g.value),
    name: `${g.value} · ${t("Shuffle", "随机漫游")}`,
    description: g.songCount ? `${t("Library mix ·", "曲库随机选曲 ·")} ${g.songCount} ${t("tracks", "首该流派歌曲")}` : t("Random picks from this genre", "该流派随机选曲"),
  }));
  const decadeRadios = [2010, 2000].map((y) => ({
    id: `${DECADE_PREFIX}${y}`,
    name: `${y}s · ${t("Shuffle", "年代随机")}`,
    description: `${t("Library mix", "曲库随机选曲")} · ${y}-${y + 9}`,
  }));
  return [
    { id: RADIO_DAILY, name: t("Daily Mix", "每日推荐"), description: t("Library mix · picked daily from favourites and your library", "曲库每日混音 · 每天根据你的喜好更新") },
    { id: RADIO_SHUFFLE, name: t("Library Shuffle", "曲库随机漫游"), description: t("Library mix · endless shuffle from all tracks, avoiding recent repeats", "曲库随机选曲 · 全曲库无限随机播放并尽量避免重复") },
    { id: RADIO_STARRED, name: t("Liked Mix", "收藏歌曲漫游"), description: t("Library mix · your liked songs mixed with similar tracks", "曲库随机选曲 · 你的收藏混合相似歌曲推荐") },
    ...genreRadios,
    ...decadeRadios,
    ...net,
  ];
}

function internetId(id) {
  const s = String(id || "");
  if (!s.startsWith(INTERENT_PREFIX)) return null;
  try { return decodeURIComponent(s.slice(INTERENT_PREFIX.length)); } catch { return s.slice(INTERENT_PREFIX.length); }
}

function findInternetStation(id) {
  return optionalRequest("getInternetRadioStations").then((r) => {
    const target = internetId(id);
    return list(r?.internetRadioStations?.internetRadioStation).find((x) => String(x.id) === String(target));
  });
}

export function resolveInternetRadioStation(trackId) {
  // Returns a promise of the radio station track (single pseudo-track for a stream).
  return findInternetStation(trackId).then((r) => {
    if (!r) return null;
    return {
      id: String(trackId),
      name: r.name || "Radio",
      artists: [],
      album: { id: String(trackId), name: t("Radio", "网络电台") },
      duration: 0,
      streamUrl: r.streamUrl,
    };
  });
}

export async function stationNext({ id } = {}) {
  if (id === RADIO_SHUFFLE) {
    const res = await request("getRandomSongs", { size: 100 });
    const songs = list(res.randomSongs?.song);
    let recent = [];
    try { recent = host.storage.get("radioRecent") || []; } catch { recent = []; }
    let picked = songs.filter((s) => !recent.includes(String(s.id)));
    if (picked.length < 10) {
      picked = songs;
      recent = [];
    }
    const tracks = dedupeTracks(shuffleArray(picked), 20);
    const nextRecent = [...recent, ...tracks.map((tr) => tr.id)].slice(-300);
    try { host.storage.set("radioRecent", nextRecent); } catch { /* ignore */ }
    return tracks;
  }
  if (id === RADIO_STARRED) {
    const starred = (await request("getStarred2")).starred2 || {};
    const likedSongs = list(starred.song);
    if (!likedSongs.length) return stationNext({ id: RADIO_SHUFFLE });
    const seeds = shuffleArray(likedSongs).slice(0, 4);
    const similars = await Promise.all(seeds.map((s) =>
      optionalRequest("getSimilarSongs2", { id: s.id, count: 40 }).then((r) => list(r?.similarSongs2?.song))
    ));
    const merged = shuffleArray([...seeds, ...similars.flat()]);
    return dedupeTracks(merged, 30);
  }
  if (id === RADIO_DAILY) {
    // Deterministic daily seed -> pick albums + random songs mixed with starred ones.
    const daySeed = Math.floor(Date.now() / 86400000);
    const starred = (await request("getStarred2")).starred2 || {};
    const [rand1, rand2] = await Promise.all([
      request("getRandomSongs", { size: 60 }),
      optionalRequest("getSimilarSongs2", { id: starred.song?.[daySeed % (starred.song?.length || 1)]?.id || "", count: 30 }),
    ]);
    return dedupeTracks(shuffleArray([
      ...list(starred.song).slice(daySeed % 10).slice(0, 20),
      ...list(rand1?.randomSongs?.song),
      ...list(rand2?.similarSongs2?.song),
    ]), 40);
  }
  const s = String(id || "");
  if (s.startsWith(ARTIST_PREFIX)) {
    const rest = s.slice(ARTIST_PREFIX.length);
    const artistId = decodeURIComponent(rest.split(":")[0] || "");
    const info = await optionalRequest("getArtistInfo2", { id: artistId });
    const similarArtists = list(info?.artistInfo2?.similarArtist);
    const [top, topSimilar] = await Promise.all([
      optionalRequest("getTopSongs", { artist: rest.split(":")[1] ? decodeURIComponent(rest.split(":").slice(1).join(":")) : "", count: 20 }),
      Promise.all(similarArtists.slice(0, 3).map((a) =>
        optionalRequest("getTopSongs", { artist: a.name, count: 10 }).then((r) => list(r?.topSongs?.song))
      )),
    ]);
    let tracks = dedupeTracks(list(top?.topSongs?.song), 30);
    if (!tracks.length) {
      const albums = await request("getArtist", { id: artistId }).catch(() => null);
      tracks = dedupeTracks(list(albums?.artist?.album).slice(0, 5), 5);
    }
    const extra = shuffleArray(topSimilar.flat());
    if (tracks.length && tracks.every((x) => x.id)) {
      return [...tracks.slice(0, 15), ...extra.slice(0, 20).map(toTrack)];
    }
    // Fallback: songs from artist's albums
    const d = await request("getArtist", { id: artistId });
    const firstAlbums = list(d.artist?.album).slice(0, 4);
    const albumPages = await Promise.all(firstAlbums.map((a) => request("getAlbum", { id: a.id }).catch(() => null)));
    return dedupeTracks(albumPages.flatMap((p) => list(p?.album?.song)), 30);
  }
  if (s.startsWith(GENRE_PREFIX)) {
    const genre = decodeURIComponent(s.slice(GENRE_PREFIX.length));
    // getRandomSongs supports genre filter natively on Navidrome for endless non-repeating playback.
    const r = await request("getRandomSongs", { size: 40, genre });
    let tracks = dedupeTracks(list(r.randomSongs?.song), 30);
    if (!tracks.length) {
      const d = await request("getSongsByGenre", { genre, count: 80, offset: Math.floor(Math.random() * 5) * 20 });
      tracks = dedupeTracks(shuffleArray(list(d.songsByGenre?.song)), 30);
    }
    return tracks;
  }
  if (s.startsWith(DECADE_PREFIX)) {
    const startYear = Number(s.slice(DECADE_PREFIX.length)) || 2000;
    const r = await request("getRandomSongs", { size: 40, fromYear: startYear, toYear: startYear + 9 });
    return dedupeTracks(list(r.randomSongs?.song), 30);
  }
  if (s.startsWith(TRACK_PREFIX)) {
    const trackId = decodeURIComponent(s.slice(TRACK_PREFIX.length));
    const sim = await optionalRequest("getSimilarSongs2", { id: trackId, count: 40 });
    return dedupeTracks(list(sim?.similarSongs2?.song), 30);
  }
  if (internetId(s) !== null) {
    const st = await findInternetStation(s);
    if (!st) return [];
    return [{ id: String(s), name: st.name || "Radio", artists: [], album: { id: String(s), name: t("Radio", "网络电台") }, duration: 0 }];
  }
  return stationNext({ id: RADIO_SHUFFLE });
}

export async function streamForStation({ id }) {
  const s = String(id || "");
  if (internetId(s) !== null) {
    const st = await findInternetStation(s);
    if (!st || !st.streamUrl) return null;
    return st;
  }
  // Non-internet radio tracks shouldn't arrive here (stationNext expands them to real song IDs).
  return null;
}
