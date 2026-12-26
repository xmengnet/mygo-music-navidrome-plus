// Mappers from Subsonic objects to MyGo music model shapes.
// Every text field is strictly coerced to a plain string (never "[object Object]").

import { coverUrl, list } from "./subsonic.js";

function str(v) {
  return v === undefined || v === null ? "" : String(v);
}

function toArtistStrict(a) {
  if (typeof a === "string") return { id: "", name: a };
  if (!a || typeof a !== "object") return { id: "", name: str(a) };
  const id = str(a.id);
  const coverId = a.coverArt || (id && !a.imageAbsent ? `ar-${id}` : "");
  const out = {
    id,
    name: str(a.name || a.artist),
  };
  const img = typeof a.imageUrl === "string" ? a.imageUrl : (coverId ? coverUrl(coverId) : "");
  if (img && !a.imageAbsent) out.imageUrl = img;
  if (a.starred || a.following) out.following = true;
  return out;
}

export function toArtist(a) {
  return toArtistStrict(a);
}

function mapArtists(s) {
  const multi = list(s.artists).map(toArtistStrict).filter((a) => a.name);
  if (multi.length) return multi;
  if (s.artist) return [{ id: str(s.artistId), name: str(s.artist) }];
  return [];
}

// Extract a plain "YYYY" or "YYYY-MM-DD" string from Navidrome's year / releaseDate fields.
function releasedText(a) {
  if (a.year !== undefined && a.year !== null && Number(a.year) > 0) return String(Math.trunc(Number(a.year)));
  const rd = a.releaseDate;
  if (typeof rd === "string" && /^\d{4}/.test(rd)) return rd.slice(0, 10);
  if (rd && typeof rd === "object" && Number(rd.year) > 0) return String(Math.trunc(Number(rd.year)));
  return "";
}

export function toAlbum(a) {
  if (!a || typeof a !== "object") return { id: "", name: str(a) };
  const artists = list(a.artists).map(toArtistStrict).filter((x) => x.name);
  const finalArtists = artists.length
    ? artists
    : a.artist ? [{ id: str(a.artistId), name: str(a.artist) }] : [];
  const out = {
    id: str(a.id),
    name: str(a.name || a.title),
    artists: finalArtists,
  };
  if (a.coverArt) out.imageUrl = coverUrl(str(a.coverArt));
  const rel = releasedText(a);
  if (rel) out.released = rel;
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
    id: str(s.id),
    name: str(s.title || s.name),
    artists: mapArtists(s),
    album,
    duration: Math.round((Number(s.duration) || 0) * 1000),
  };
  if (s.missing || s.unavailable) out.unavailable = true;
  return out;
}

export function toPlaylist(p, currentUsername = "") {
  const owner = str(p.owner);
  const mine = Boolean(owner) && owner === currentUsername;
  const out = {
    id: str(p.id),
    name: str(p.name),
    owner,
    trackCount: Number(p.songCount) || 0,
  };
  if (p.coverArt) out.imageUrl = coverUrl(str(p.coverArt));
  if (p.comment) out.description = str(p.comment);
  if (mine) {
    out.mine = true;
    out.saved = true;
  } else if (owner) {
    out.saved = true;
  }
  return out;
}
