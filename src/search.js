// Search across tracks, albums, artists and playlists, plus search suggestions.

import { PAGE_SIZE, list } from "./config.js";
import { toAlbum, toArtist, toPlaylist, toTrack } from "./mappers.js";
import { fetchPlaylists } from "./playlists.js";
import { request } from "./subsonic.js";

export async function search({ query = "", kind = "tracks", offset = 0 } = {}) {
  const q = String(query || "").trim();
  const start = Math.max(0, Number(offset) || 0);
  if (!q) {
    const key = ["tracks", "albums", "artists", "playlists"].includes(kind) ? kind : "tracks";
    return { [key]: [], more: false };
  }

  if (kind === "playlists") {
    const all = await fetchPlaylists();
    const ql = q.toLowerCase();
    const matches = all.filter((p) =>
      (p.name || "").toLowerCase().includes(ql) || (p.owner || "").toLowerCase().includes(ql) || (p.description || "").toLowerCase().includes(ql)
    );
    return { playlists: matches.slice(start, start + PAGE_SIZE), more: start + PAGE_SIZE < matches.length };
  }

  const spec = {
    tracks: { countKey: "songCount", offsetKey: "songOffset", field: "song", convert: toTrack },
    albums: { countKey: "albumCount", offsetKey: "albumOffset", field: "album", convert: toAlbum },
    artists: { countKey: "artistCount", offsetKey: "artistOffset", field: "artist", convert: toArtist },
  }[kind];
  if (!spec) return { [kind || "tracks"]: [], more: false };

  const params = { query: q, songCount: 0, albumCount: 0, artistCount: 0 };
  params[spec.countKey] = PAGE_SIZE + 1;
  params[spec.offsetKey] = start;
  const res = await request("search3", params);
  const items = list(res.searchResult3?.[spec.field]);
  return {
    [kind]: items.slice(0, PAGE_SIZE).map(spec.convert),
    more: items.length > PAGE_SIZE,
  };
}

export async function suggest({ query = "" } = {}) {
  const q = String(query || "").trim();
  if (!q) return [];
  const res = await request("search3", { query: q, songCount: 12, albumCount: 6, artistCount: 6 }).catch(() => null);
  if (!res) return [];
  const r = res.searchResult3 || {};
  const names = [
    ...list(r.song).map((s) => s.title),
    ...list(r.album).map((a) => a.name),
    ...list(r.artist).map((a) => a.name),
  ].filter(Boolean);
  return [...new Set(names)].slice(0, 10);
}
