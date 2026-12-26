// Playlists, likes, saved albums, follows and listening history.

import { LIKED_PLAYLIST_ID, PAGE_SIZE, cached, fail, invalidate, list, setting, t } from "./config.js";
import { toAlbum, toPlaylist, toTrack } from "./mappers.js";
import { request } from "./subsonic.js";
import { describeSmartRules, fetchNativePlaylistsMeta } from "./navidrome.js";
import { matchSmartTemplate, createSmartPlaylistByRules } from "./smart.js";

function mergePlaylistMeta(pl, metaMap, readonlyFlag) {
  const extra = metaMap ? metaMap.get(String(pl.id)) : null;
  const isSmart = Boolean(readonlyFlag) || Boolean(extra && extra.isSmart);
  if (isSmart) {
    // Smart playlists often report songCount=0 on Subsonic listing; omit rather than showing "0".
    if (pl.trackCount === 0) delete pl.trackCount;
    const notes = [t("Smart playlist (auto-updated by rules)", "智能歌单（按规则自动更新）")];
    const ruleText = extra ? describeSmartRules(extra.rules) : "";
    if (ruleText) notes.push(ruleText);
    const existing = String(pl.description || "");
    if (!existing.includes("Smart Playlist") && !existing.includes("智能歌单")) {
      pl.description = [...notes, existing].filter(Boolean).join(" · ");
    } else {
      // Comment already carries the rule summary from creation; show concise label plus original comment once.
      const cleanComment = existing.replace(/^Smart Playlist · |^智能歌单 · /, "");
      pl.description = [...notes.slice(0, 1), cleanComment].filter(Boolean).join(" · ");
    }
    return pl;
  }
  if (extra) {
    const ruleText = describeSmartRules(extra.rules);
    if (ruleText) pl.description = [pl.description, ruleText].filter(Boolean).join(" · ");
  }
  return pl;
}
let usernameCache = "";
export async function currentUsername() {
  const u = setting("username").trim();
  if (u) return u;
  if (usernameCache) return usernameCache;
  try {
    const auth = await request("getUser", {});
    usernameCache = auth.user?.username || "";
  } catch { /* ignore */ }
  return usernameCache;
}

export function fetchPlaylists() {
  return cached("playlists:list", 60 * 1000, async () => {
    const me = await currentUsername();
    const [data, metaMap] = await Promise.all([
      request("getPlaylists"),
      fetchNativePlaylistsMeta().catch(() => null),
    ]);
    return list(data.playlists?.playlist).map((p) => mergePlaylistMeta(toPlaylist(p, me), metaMap, p.readonly));
  });
}

export function fetchPlaylistEntries(id) {
  return cached(`playlists:entries:${id}`, 60 * 1000, async () => {
    const [data, metaMap] = await Promise.all([
      request("getPlaylist", { id }),
      fetchNativePlaylistsMeta().catch(() => null),
    ]);
    const p = data.playlist;
    if (!p) throw fail("unavailable", t("Playlist not found or inaccessible.", "歌单不存在或无权访问。"));
    const me = await currentUsername();
    return { meta: mergePlaylistMeta(toPlaylist(p, me), metaMap, p.readonly), songs: list(p.entry) };
  });
}

export async function getPlaylists() {
  const all = await fetchPlaylists();
  // Liked songs is a virtual fixed playlist (can't be renamed/deleted/edited by hand).
  return [
    {
      id: LIKED_PLAYLIST_ID,
      name: t("Liked Songs", "喜欢的音乐"),
      owner: await currentUsername(),
      mine: true,
      saved: true,
      fixed: true,
    },
    ...all,
  ];
}

export async function getPlaylist({ id }) {
  if (id === LIKED_PLAYLIST_ID) {
    const me = await currentUsername();
    const starred = await starredData();
    const tracks = list(starred.song).map(toTrack);
    return {
      id: LIKED_PLAYLIST_ID,
      name: t("Liked Songs", "喜欢的音乐"),
      owner: me,
      trackCount: tracks.length,
      mine: true,
      saved: true,
      fixed: true,
      tracks,
    };
  }
  const { meta, songs } = await fetchPlaylistEntries(id);
  return { ...meta, trackCount: songs.length, tracks: songs.map(toTrack) };
}

export async function createPlaylist({ name }) {
  const clean = String(name || "").trim() || t("New Playlist", "新建歌单");
  const smartMatch = matchSmartTemplate(clean);
  if (smartMatch) {
    const createdId = await createSmartPlaylistByRules(smartMatch.name, smartMatch.rules);
    // Navidrome evaluates new smart playlist rules asynchronously; retry briefly until tracks materialize.
    let detail = null;
    for (let attempt = 0; attempt < 5; attempt++) {
      invalidate(`playlists:entries:${createdId}`);
      detail = await getPlaylist({ id: createdId });
      if (detail.tracks && detail.tracks.length > 0) break;
      await new Promise((resolve) => setTimeout(resolve, 600));
    }
    return detail || { id: createdId, name: smartMatch.name, tracks: [] };
  }
  const res = await request("createPlaylist", { name: clean });
  invalidatePlaylists();
  if (res.playlist) {
    const me = await currentUsername();
    return toPlaylist(res.playlist, me);
  }
  const all = await fetchPlaylists();
  const found = all.find((p) => p.name === clean && p.mine);
  return found || { id: "", name: clean, mine: true, saved: true, trackCount: 0 };
}

export async function renamePlaylist({ id, name }) {
  if (id === LIKED_PLAYLIST_ID) throw fail("unavailable", t("Liked Songs cannot be renamed.", "「喜欢的音乐」不支持重命名。"));
  await request("updatePlaylist", { playlistId: id, name: String(name || "").trim() });
  invalidatePlaylists(id);
}

export async function deletePlaylist({ id }) {
  if (id === LIKED_PLAYLIST_ID) throw fail("unavailable", t("Liked Songs cannot be deleted.", "「喜欢的音乐」不支持删除。"));
  await request("deletePlaylist", { id });
  invalidatePlaylists(id);
}

async function assertEditablePlaylist(id) {
  try {
    const metaMap = await fetchNativePlaylistsMeta().catch(() => null);
    if (metaMap && metaMap.get(String(id))?.isSmart) {
      throw fail("unavailable", t("Smart playlists are updated automatically by their rules; add/remove is not supported.", "智能歌单由规则自动更新，不支持手动添加或移除歌曲。"));
    }
  } catch (e) {
    if (e && e.code) throw e;
  }
}

export async function addToPlaylist({ id, trackIds }) {
  if (id === LIKED_PLAYLIST_ID) {
    for (const tid of list(trackIds)) await like({ id: tid, on: true });
    return;
  }
  await assertEditablePlaylist(id);
  const ids = list(trackIds).map(String).filter(Boolean);
  for (let i = 0; i < ids.length; i += 200) {
    await request("updatePlaylist", { playlistId: id, songIdToAdd: ids.slice(i, i + 200) });
  }
  invalidatePlaylists(id);
}

export async function removeFromPlaylist({ id, trackIds }) {
  if (id === LIKED_PLAYLIST_ID) {
    for (const tid of list(trackIds)) await like({ id: tid, on: false });
    return;
  }
  await assertEditablePlaylist(id);
  const { songs } = await fetchPlaylistEntries(id);
  const wanted = new Set(list(trackIds).map(String));
  // Remove the requested song IDs (all matching positions, same as removing a song from a playlist).
  // Callers passing the last known full sequence of trackIds are handled by dedupe order below.
  const removeIndices = [];
  const remaining = new Set(wanted);
  for (let i = songs.length - 1; i >= 0; i--) {
    const sid = String(songs[i].id);
    if (remaining.has(sid)) removeIndices.push(i);
  }
  if (!removeIndices.length) return;
  for (let i = 0; i < removeIndices.length; i += 200) {
    await request("updatePlaylist", { playlistId: id, songIndexToRemove: removeIndices.slice(i, i + 200) });
  }
  invalidatePlaylists(id);
}

// Move a playlist track by reordering the full entry list via createPlaylist(playlistId, songId...).
export async function movePlaylistTrack({ id, from, to }) {
  await assertEditablePlaylist(id);
  const { songs } = await fetchPlaylistEntries(id);
  const n = songs.length;
  const f = Number(from);
  const target = Number(to);
  if (!Number.isInteger(f) || !Number.isInteger(target) || f < 0 || f >= n || target < 0 || target >= n) {
    throw fail("unavailable", t("Invalid track position in playlist.", "歌单内歌曲位置无效。"));
  }
  if (f === target) return;
  const ids = songs.map((s) => String(s.id));
  const [moved] = ids.splice(f, 1);
  ids.splice(target, 0, moved);
  for (let i = 0; i < ids.length; i += 400) {
    await request("createPlaylist", { playlistId: id, songId: ids.slice(i, i + 400) });
  }
  invalidatePlaylists(id);
}

// Likes / stars.
function starredData() {
  return cached("starred:all", 30 * 1000, async () => (await request("getStarred2")).starred2 || {});
}

export async function liked({ offset = 0 } = {}) {
  const s = await starredData();
  const songs = list(s.song);
  const start = Math.max(0, Number(offset) || 0);
  return { tracks: songs.slice(start, start + PAGE_SIZE).map(toTrack), more: start + PAGE_SIZE < songs.length };
}

export async function isLiked({ ids } = {}) {
  const s = await starredData();
  const set = new Set(list(s.song).map((x) => String(x.id)));
  const out = {};
  for (const id of list(ids)) out[String(id)] = set.has(String(id));
  return out;
}

export function invalidatePlaylists(id) {
  invalidate("playlists");
  if (id) invalidate(`playlists:entries:${id}`);
  invalidate("page:");
}

function invalidateStars() {
  invalidate("starred");
  invalidate("page:");
}

export async function like({ id, on }) {
  await request(on ? "star" : "unstar", { id });
  invalidateStars();
}

export async function saveAlbum({ id, on }) {
  await request(on ? "star" : "unstar", { albumId: id });
  invalidateStars();
}

export async function followArtist({ id, on }) {
  await request(on ? "star" : "unstar", { artistId: id });
  invalidateStars();
}

export async function savedAlbums({ offset = 0 } = {}) {
  const s = await starredData();
  const albums = list(s.album);
  const start = Math.max(0, Number(offset) || 0);
  return { albums: albums.slice(start, start + PAGE_SIZE).map(toAlbum), more: start + PAGE_SIZE < albums.length };
}

export async function recent() {
  const d = await request("getAlbumList2", { type: "recent", size: 10 });
  const albums = list(d.albumList2?.album);
  if (!albums.length) return [];
  const pages = await Promise.all(albums.slice(0, 4).map((a) => request("getAlbum", { id: a.id }).catch(() => null)));
  const seen = new Set();
  const out = [];
  for (const p of pages) {
    for (const s of list(p?.album?.song)) {
      if (!seen.has(String(s.id))) { seen.add(String(s.id)); out.push(toTrack(s)); }
      if (out.length >= PAGE_SIZE) return out;
    }
  }
  return out;
}

let scrobbleTimer = null;
let pendingScrobble = null;
export function played({ id }) {
  const sid = String(id || "");
  if (!sid) return;
  // Debounce scrobble slightly so skipping quickly through tracks doesn't spam the server.
  pendingScrobble = sid;
  if (scrobbleTimer) clearTimeout(scrobbleTimer);
  scrobbleTimer = setTimeout(() => {
    const target = pendingScrobble;
    pendingScrobble = null;
    request("scrobble", { id: target, submission: true }).catch(() => {});
  }, 3000);
}

export async function getLikedArtistIds() {
  const s = await starredData();
  return new Set(list(s.artist).map((a) => String(a.id)));
}
