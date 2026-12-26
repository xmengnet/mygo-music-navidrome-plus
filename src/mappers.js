// Mappers from Subsonic objects to MyGo music model shapes.

import { getConfig } from "./config.js";
import { coverUrl, list } from "./subsonic.js";

function configSafe() {
  try { return getConfig(); } catch { return null; }
}

export function toArtist(a) {
  if (!a) return { id: "", name: "" };
  const coverId = a.coverArt || (a.id && !a.imageAbsent && a.imageUrl !== null ? `ar-${a.id}` : "");
  const out = {
    id: String(a.id || ""),
    name: a.name || a.artist || "",
  };
  const img = a.imageUrl || (coverId ? coverUrl(coverId) : "");
  if (img && !a.imageAbsent) out.imageUrl = img;
  if (a.starred || a.following) out.following = true;
  return out;
}

function mapArtists(s) {
  const multi = list(s.artists || s.albumArtists);
  if (multi.length) return multi.map(toArtist);
  if (s.artist) return [{ id: String(s.artistId || ""), name: s.artist }];
  return [];
}

export function toAlbum(a) {
  if (!a) return { id: "", name: "" };
  const artists = list(a.artists).length
    ? list(a.artists).map(toArtist)
    : a.artist ? [{ id: String(a.artistId || ""), name: a.artist }] : [];
  const out = {
    id: String(a.id || ""),
    name: a.name || a.title || "",
    artists,
  };
  if (a.coverArt) out.imageUrl = coverUrl(a.coverArt);
  if (a.year) out.released = a.releaseDate ? String(a.releaseDate).slice(0, 10) : String(a.year);
  else if (a.releaseDate) out.released = String(a.releaseDate).slice(0, 10);
  if (a.starred) out.saved = true;
  return out;
}

export function toTrack(s) {
  const album = s.albumId || s.album
    ? toAlbum({
      id: s.albumId,
      name: s.album,
      coverArt: s.coverArt,
      artist: s.artist,
      artistId: s.artistId,
      year: s.year,
    })
    : { id: "", name: "" };
  const out = {
    id: String(s.id),
    name: s.title || s.name || "",
    artists: mapArtists(s),
    album,
    duration: Math.round((Number(s.duration) || 0) * 1000),
  };
  // Keep track URL pointing at the song's Subsonic share/page URL when available.
  const cfg = configSafe();
  if (cfg) out.url = `${cfg.server}/app/#/song/${encodeURIComponent(String(s.id))}/show`;
  if (s.missing || s.unavailable) out.unavailable = true;
  return out;
}

export function toPlaylist(p, currentUsername = "") {
  const mine = Boolean(p.owner) && p.owner === currentUsername;
  const out = {
    id: String(p.id),
    name: p.name || "",
    owner: p.owner || currentUsername || "",
    trackCount: Number(p.songCount) || 0,
  };
  if (p.coverArt) out.imageUrl = coverUrl(p.coverArt);
  if (p.comment) out.description = p.comment;
  if (mine) {
    out.mine = true;
    out.saved = true;
  } else if (p.owner) {
    out.saved = true;
  }
  return out;
}
