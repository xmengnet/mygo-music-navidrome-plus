// Navidrome Plus — MyGo Music plugin entry point.

import { fail, getConfig, invalidate, t } from "./config.js";
import { avatarUrl, request } from "./subsonic.js";

export {
  home, browse, album, artist,
} from "./browse.js";

export {
  search, suggest,
} from "./search.js";

export {
  getPlaylists as playlists,
  getPlaylist as playlist,
  createPlaylist, renamePlaylist, deletePlaylist,
  addToPlaylist, removeFromPlaylist, movePlaylistTrack,
  liked, isLiked, like,
  saveAlbum, followArtist, savedAlbums,
  recent, played, savePlaylist,
} from "./playlists.js";

export {
  stations, stationNext,
} from "./radio.js";

export { lyrics } from "./lyrics.js";
export { stream } from "./stream.js";

function publicAccount(a) {
  if (!a) return null;
  return { id: a.id, name: a.name, ...(a.imageUrl ? { imageUrl: a.imageUrl } : {}), page: "me" };
}

export async function signIn() {
  const res = await request("ping");
  if (res.status !== "ok") throw fail("setup", t("Connection to Navidrome failed.", "连接 Navidrome 失败。"));
  const cfg = getConfig();
  const name = cfg.username || t("Navidrome User", "Navidrome 用户");
  const acc = {
    id: name,
    name,
    server: cfg.server,
    page: "me",
  };
  if (cfg.username) acc.imageUrl = avatarUrl(cfg.username, 200);
  host.storage.set("account", acc);
  host.storage.remove("signedOut");
  return publicAccount(acc);
}

let autoLoginAt = 0;
export async function account() {
  const saved = host.storage.get("account");
  let cfg;
  try {
    cfg = getConfig();
  } catch {
    return null;
  }
  if (saved && saved.server === cfg.server && (!cfg.username || saved.id === cfg.username)) {
    return publicAccount(saved);
  }
  // Smooth UX: once server/username/password are filled in settings, connect automatically
  // without forcing a manual "Sign in" click (unless the listener explicitly signed out).
  if (host.storage.get("signedOut")) return null;
  const now = Date.now();
  if (now - autoLoginAt < 5000) return null;
  autoLoginAt = now;
  try {
    await request("ping", {}, { timeoutMs: 8000 });
  } catch {
    return null;
  }
  const name = cfg.username || "Navidrome";
  const acc = { id: name, name, server: cfg.server };
  if (cfg.username) acc.imageUrl = avatarUrl(cfg.username, 200);
  host.storage.set("account", acc);
  return publicAccount(acc);
}

export function signOut() {
  host.storage.remove("account");
  host.storage.set("signedOut", true);
  invalidate("");
}

export function setSetting({ key } = {}) {
  if (["server", "username", "password", "apiKey", "authMode"].includes(key)) {
    invalidate("");
    host.storage.remove("account");
    host.storage.remove("signedOut");
    autoLoginAt = 0;
  } else {
    invalidate(key);
  }
}
