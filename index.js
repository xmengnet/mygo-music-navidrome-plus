// Navidrome Plus for MyGo Music — bundled from src/ by scripts/build.mjs. Do not edit index.js directly.


// src/config.js
var CLIENT_NAME = "mygo-music-navidrome-plus";
var API_VERSION = "1.16.1";
var PAGE_SIZE = 50;
function fail(code, message) {
  const err = new Error(message || "");
  err.code = code;
  return err;
}
function t(en, zh) {
  const lang = typeof host.language === "function" ? host.language() : "en";
  return lang && lang.toLowerCase().startsWith("zh") ? zh || en : en;
}
function list(value) {
  if (Array.isArray(value)) return value;
  return value ? [value] : [];
}
function setting(key, fallback = "") {
  const raw = host.setting(key);
  if (raw === void 0 || raw === null || raw === "") return fallback;
  return String(raw);
}
function externalLyricsEnabled() {
  const raw = (host.setting("externalLyrics") || "").toString().trim().toLowerCase();
  if (raw === "") return true;
  return raw === "true" || raw === "1" || raw === "yes";
}
function getConfig() {
  const rawServer = setting("server").trim();
  if (!rawServer) throw fail("setup", t("Enter your Navidrome server URL in plugin settings.", "\u8BF7\u5728\u63D2\u4EF6\u8BBE\u7F6E\u4E2D\u586B\u5199 Navidrome \u670D\u52A1\u5668\u5730\u5740\u3002"));
  let u;
  try {
    u = new URL(rawServer);
  } catch {
    throw fail("setup", t("Server URL is invalid. Include http:// or https://", "\u670D\u52A1\u5668\u5730\u5740\u65E0\u6548\uFF0C\u8BF7\u586B\u5199\u5B8C\u6574\u7684 HTTP \u6216 HTTPS \u5730\u5740\u3002"));
  }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password || u.search || u.hash) {
    throw fail("setup", t("Server URL must be HTTP(S) without embedded credentials, query or fragment.", "\u670D\u52A1\u5668\u5730\u5740\u987B\u4E3A\u4E0D\u542B\u5185\u5D4C\u51ED\u636E\u3001\u67E5\u8BE2\u53C2\u6570\u6216\u951A\u70B9\u7684 HTTP/HTTPS \u5730\u5740\u3002"));
  }
  const server = rawServer.replace(/\/+$/, "");
  const username = setting("username").trim();
  const password = host.setting("password") || "";
  if (!username) throw fail("setup", t("Enter your username in plugin settings.", "\u8BF7\u5728\u63D2\u4EF6\u8BBE\u7F6E\u4E2D\u586B\u5199\u7528\u6237\u540D\u3002"));
  if (!password) throw fail("setup", t("Enter your password in plugin settings.", "\u8BF7\u5728\u63D2\u4EF6\u8BBE\u7F6E\u4E2D\u586B\u5199\u5BC6\u7801\u3002"));
  return { server, username, password, mode: "token" };
}
var cache = /* @__PURE__ */ new Map();
function cached(key, ttlMs, producer) {
  const now = Date.now();
  const hit = cache.get(key);
  if (hit && hit.expires > now) return Promise.resolve(hit.value);
  return Promise.resolve().then(producer).then((value) => {
    cache.set(key, { value, expires: Date.now() + ttlMs });
    if (cache.size > 600) {
      const oldest = [...cache.entries()].sort((a, b) => a[1].expires - b[1].expires);
      for (const [k] of oldest.slice(0, 150)) cache.delete(k);
    }
    return value;
  });
}
function invalidate(prefix) {
  for (const key of cache.keys()) {
    if (key.startsWith(prefix)) cache.delete(key);
  }
}

// src/subsonic.js
function randomSalt() {
  return Math.random().toString(36).slice(2, 12) + Date.now().toString(36);
}
async function fetchTimeout(url, init = {}, timeoutMs = 2e4) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err) {
    if (err && (err.name === "AbortError" || /abort/i.test(String(err.message || "")))) {
      throw fail("unavailable", t("Request to Navidrome timed out.", "\u8FDE\u63A5 Navidrome \u8BF7\u6C42\u8D85\u65F6\uFF0C\u8BF7\u68C0\u67E5\u7F51\u7EDC\u6216\u670D\u52A1\u5668\u72B6\u6001\u3002"));
    }
    throw fail("unavailable", t(`Cannot reach Navidrome: ${err?.message || err}`, `\u65E0\u6CD5\u8FDE\u63A5 Navidrome\uFF1A${err?.message || err}`));
  } finally {
    clearTimeout(timer);
  }
}
function buildUrl(method, params = {}, cfg = getConfig()) {
  const cleanMethod = method.endsWith(".view") ? method : `${method}.view`;
  const url = new URL(`${cfg.server}/rest/${cleanMethod}`);
  const base = { v: API_VERSION, c: CLIENT_NAME, f: "json" };
  if (cfg.mode === "apiKey") {
    base.apiKey = cfg.apiKey;
    if (cfg.username) base.u = cfg.username;
  } else {
    base.u = cfg.username;
    if (cfg.mode === "password" || !cfg.password) {
      if (cfg.mode === "password") base.p = cfg.password;
      else {
        const s = randomSalt();
        base.s = s;
        base.t = host.crypto.md5(cfg.password + s);
      }
    } else {
      const s = randomSalt();
      base.s = s;
      base.t = host.crypto.md5(cfg.password + s);
    }
  }
  const merged = { ...base, ...params };
  for (const [key, value] of Object.entries(merged)) {
    if (value === void 0 || value === null) continue;
    for (const item of Array.isArray(value) ? value : [value]) {
      if (item === void 0 || item === null) continue;
      url.searchParams.append(key, String(item));
    }
  }
  return url.toString();
}
function coverUrl(coverId, fixedSize) {
  if (!coverId) return "";
  const params = fixedSize ? { id: coverId, size: fixedSize } : { id: coverId, size: "{size}" };
  return buildUrl("getCoverArt", params);
}
function avatarUrl(username, fixedSize) {
  if (!username) return "";
  return buildUrl("getAvatar", { username, ...fixedSize ? { size: fixedSize } : {} });
}
async function request(method, params = {}, options = {}) {
  const cfg = getConfig();
  const url = buildUrl(method, params, cfg);
  const response = await fetchTimeout(url, { method: "GET" }, options.timeoutMs || 2e4);
  if (response.status === 401 || response.status === 403) {
    throw fail("setup", t("Authentication failed (HTTP " + response.status + "). Check username, password or API key.", `\u8BA4\u8BC1\u5931\u8D25\uFF08HTTP ${response.status}\uFF09\uFF0C\u8BF7\u68C0\u67E5\u7528\u6237\u540D\u3001\u5BC6\u7801\u6216 API Key\u3002`));
  }
  if (!response.ok) {
    throw fail("unavailable", t(`Navidrome request failed (HTTP ${response.status}) for ${method}`, `Navidrome \u8BF7\u6C42 ${method} \u5931\u8D25\uFF08HTTP ${response.status}\uFF09`));
  }
  let body;
  try {
    body = await response.json();
  } catch {
    throw fail("unavailable", t("Navidrome returned an invalid JSON response.", "Navidrome \u8FD4\u56DE\u4E86\u65E0\u6CD5\u89E3\u6790\u7684\u54CD\u5E94\u3002"));
  }
  const data = body && body["subsonic-response"];
  if (!data || data.status !== "ok") {
    const e = data && data.error;
    const code = e && Number(e.code);
    if (code === 40 || code === 41 || code === 44) {
      throw fail("setup", e && e.message || t("Navidrome rejected our credentials.", "Navidrome \u62D2\u7EDD\u4E86\u5F53\u524D\u51ED\u636E\uFF0C\u8BF7\u68C0\u67E5\u8D26\u53F7\u5BC6\u7801\u3002"));
    }
    if (code === 0 || code === 10) {
      throw new Error(e && e.message || "missing required parameter");
    }
    throw fail("unavailable", e && e.message || t("Navidrome returned an error.", "Navidrome \u8FD4\u56DE\u4E86\u672A\u77E5\u9519\u8BEF\u3002"));
  }
  return data;
}
var unsupportedMethods = /* @__PURE__ */ new Set();
async function optionalRequest(method, params = {}, options = {}) {
  if (unsupportedMethods.has(method) && !options.force) return null;
  try {
    return await request(method, params, { timeoutMs: options.timeoutMs || 12e3 });
  } catch (err) {
    const msg = String(err?.message || "");
    if (/HTTP 404|not found|unknown.*(method|endpoint)|unsupported|404/i.test(msg) || err?.code === "unavailable" && /404/.test(msg)) {
      unsupportedMethods.add(method);
    }
    return null;
  }
}
var nativeSession = null;
var loginInFlight = null;
async function nativeFetch(path, params = {}, options = {}) {
  const cfg = getConfig();
  if (!cfg.username || !cfg.password) return null;
  const sessionKey = `${cfg.server}
${cfg.username}
${cfg.password}`;
  async function login() {
    if (loginInFlight && loginInFlight.key === sessionKey) return loginInFlight.promise;
    const promise = (async () => {
      try {
        const response2 = await fetchTimeout(`${cfg.server}/auth/login`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "Accept": "application/json" },
          body: JSON.stringify({ username: cfg.username, password: cfg.password })
        }, 15e3);
        if (!response2.ok) return null;
        const data2 = await response2.json().catch(() => null);
        if (!data2 || !data2.token) return null;
        nativeSession = { key: sessionKey, token: data2.token };
        return nativeSession;
      } catch {
        return null;
      }
    })();
    loginInFlight = { key: sessionKey, promise };
    try {
      return await promise;
    } finally {
      if (loginInFlight && loginInFlight.promise === promise) loginInFlight = null;
    }
  }
  let session = nativeSession && nativeSession.key === sessionKey ? nativeSession : await login();
  if (!session) return null;
  const url = new URL(`${cfg.server}${path}`);
  for (const [k, v] of Object.entries(params)) {
    if (v !== void 0 && v !== null) url.searchParams.set(k, String(v));
  }
  async function call(s) {
    return fetchTimeout(url.toString(), { headers: { "X-ND-Authorization": `Bearer ${s.token}`, "Accept": "application/json" } }, options.timeoutMs || 2e4);
  }
  let response = await call(session);
  if (response.status === 401) {
    session = await login();
    if (!session) return null;
    response = await call(session);
  }
  if (response.status === 404 || response.status === 405) return null;
  if (!response.ok) return null;
  const data = await response.json().catch(() => null);
  if (data === null) return null;
  return { data, total: Number(response.headers.get("x-total-count")) || void 0 };
}

// src/mappers.js
function str(v) {
  return v === void 0 || v === null ? "" : String(v);
}
function toArtistStrict(a) {
  if (typeof a === "string") return { id: "", name: a };
  if (!a || typeof a !== "object") return { id: "", name: str(a) };
  const id = str(a.id);
  const coverId = a.coverArt || (id && !a.imageAbsent ? `ar-${id}` : "");
  const out = {
    id,
    name: str(a.name || a.artist)
  };
  const img = typeof a.imageUrl === "string" ? a.imageUrl : coverId ? coverUrl(coverId) : "";
  if (img && !a.imageAbsent) out.imageUrl = img;
  if (a.starred || a.following) out.following = true;
  return out;
}
function toArtist(a) {
  return toArtistStrict(a);
}
function mapArtists(s) {
  const multi = list(s.artists).map(toArtistStrict).filter((a) => a.name);
  if (multi.length) return multi;
  if (s.artist) return [{ id: str(s.artistId), name: str(s.artist) }];
  return [];
}
function releasedText(a) {
  if (a.year !== void 0 && a.year !== null && Number(a.year) > 0) return String(Math.trunc(Number(a.year)));
  const rd = a.releaseDate;
  if (typeof rd === "string" && /^\d{4}/.test(rd)) return rd.slice(0, 10);
  if (rd && typeof rd === "object" && Number(rd.year) > 0) return String(Math.trunc(Number(rd.year)));
  return "";
}
function toAlbum(a) {
  if (!a || typeof a !== "object") return { id: "", name: str(a) };
  const artists = list(a.artists).map(toArtistStrict).filter((x) => x.name);
  const finalArtists = artists.length ? artists : a.artist ? [{ id: str(a.artistId), name: str(a.artist) }] : [];
  const out = {
    id: str(a.id),
    name: str(a.name || a.title),
    artists: finalArtists
  };
  if (a.coverArt) out.imageUrl = coverUrl(str(a.coverArt));
  const rel = releasedText(a);
  if (rel) out.released = rel;
  if (a.starred) out.saved = true;
  return out;
}
function toTrack(s) {
  const album2 = s.albumId || s.album ? toAlbum({
    id: s.albumId,
    name: s.album,
    coverArt: s.coverArt,
    artist: s.artist,
    artistId: s.artistId,
    year: s.year
  }) : { id: "", name: "" };
  const out = {
    id: str(s.id),
    name: str(s.title || s.name),
    artists: mapArtists(s),
    album: album2,
    duration: Math.round((Number(s.duration) || 0) * 1e3)
  };
  if (s.missing || s.unavailable) out.unavailable = true;
  return out;
}
function toPlaylist(p, currentUsername2 = "") {
  const owner = str(p.owner);
  const mine = Boolean(owner) && owner === currentUsername2;
  const out = {
    id: str(p.id),
    name: str(p.name),
    owner,
    trackCount: Number(p.songCount) || 0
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

// src/playlists.js
var usernameCache = "";
async function currentUsername() {
  const u = setting("username").trim();
  if (u) return u;
  if (usernameCache) return usernameCache;
  try {
    const auth = await request("getUser", {});
    usernameCache = auth.user?.username || "";
  } catch {
  }
  return usernameCache;
}
function fetchPlaylists() {
  return cached("playlists:list", 60 * 1e3, async () => {
    const me = await currentUsername();
    const data = await request("getPlaylists");
    return list(data.playlists?.playlist).map((item) => toPlaylist(item, me));
  });
}
function fetchPlaylistEntries(id) {
  return cached(`playlists:entries:${id}`, 60 * 1e3, async () => {
    const data = await request("getPlaylist", { id });
    const pl = data.playlist;
    if (!pl) throw fail("unavailable", t("Playlist not found or inaccessible.", "\u6B4C\u5355\u4E0D\u5B58\u5728\u6216\u65E0\u6743\u8BBF\u95EE\u3002"));
    const me = await currentUsername();
    return { meta: toPlaylist(pl, me), songs: list(pl.entry) };
  });
}
async function getPlaylists() {
  return fetchPlaylists();
}
async function getPlaylist({ id }) {
  const { meta, songs } = await fetchPlaylistEntries(id);
  return { ...meta, trackCount: songs.length, tracks: songs.map(toTrack) };
}
async function createPlaylist({ name }) {
  const clean = String(name || "").trim() || t("New Playlist", "\u65B0\u5EFA\u6B4C\u5355");
  const res = await request("createPlaylist", { name: clean });
  invalidatePlaylists();
  if (res.playlist) {
    const me = await currentUsername();
    return toPlaylist(res.playlist, me);
  }
  const all = await fetchPlaylists();
  const found = all.find((x) => x.name === clean && x.mine);
  return found || { id: "", name: clean, mine: true, saved: true, trackCount: 0 };
}
async function renamePlaylist({ id, name }) {
  await request("updatePlaylist", { playlistId: id, name: String(name || "").trim() });
  invalidatePlaylists(id);
}
async function deletePlaylist({ id }) {
  await request("deletePlaylist", { id });
  invalidatePlaylists(id);
}
async function addToPlaylist({ id, trackIds }) {
  const ids = list(trackIds).map(String).filter(Boolean);
  for (let i = 0; i < ids.length; i += 200) {
    await request("updatePlaylist", { playlistId: id, songIdToAdd: ids.slice(i, i + 200) });
  }
  invalidatePlaylists(id);
}
async function removeFromPlaylist({ id, trackIds }) {
  const { songs } = await fetchPlaylistEntries(id);
  const wanted = new Set(list(trackIds).map(String));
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
async function movePlaylistTrack({ id, from, to }) {
  const { songs } = await fetchPlaylistEntries(id);
  const n = songs.length;
  const f = Number(from);
  const target = Number(to);
  if (!Number.isInteger(f) || !Number.isInteger(target) || f < 0 || f >= n || target < 0 || target >= n) {
    throw fail("unavailable", t("Invalid track position in playlist.", "\u6B4C\u5355\u5185\u6B4C\u66F2\u4F4D\u7F6E\u65E0\u6548\u3002"));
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
function starredData() {
  return cached("starred:all", 30 * 1e3, async () => (await request("getStarred2")).starred2 || {});
}
async function liked({ offset = 0 } = {}) {
  const s = await starredData();
  const songs = list(s.song);
  const start = Math.max(0, Number(offset) || 0);
  return { tracks: songs.slice(start, start + PAGE_SIZE).map(toTrack), more: start + PAGE_SIZE < songs.length };
}
async function isLiked({ ids } = {}) {
  const s = await starredData();
  const set = new Set(list(s.song).map((x) => String(x.id)));
  const out = {};
  for (const id of list(ids)) out[String(id)] = set.has(String(id));
  return out;
}
function invalidatePlaylists(id) {
  invalidate("playlists");
  if (id) invalidate(`playlists:entries:${id}`);
  invalidate("page:");
}
function invalidateStars() {
  invalidate("starred");
  invalidate("page:");
}
async function like({ id, on }) {
  await request(on ? "star" : "unstar", { id });
  invalidateStars();
}
async function saveAlbum({ id, on }) {
  await request(on ? "star" : "unstar", { albumId: id });
  invalidateStars();
}
async function followArtist({ id, on }) {
  await request(on ? "star" : "unstar", { artistId: id });
  invalidateStars();
}
async function savedAlbums({ offset = 0 } = {}) {
  const s = await starredData();
  const albums = list(s.album);
  const start = Math.max(0, Number(offset) || 0);
  return { albums: albums.slice(start, start + PAGE_SIZE).map(toAlbum), more: start + PAGE_SIZE < albums.length };
}
async function recent() {
  const d = await request("getAlbumList2", { type: "recent", size: 10 });
  const albums = list(d.albumList2?.album);
  if (!albums.length) return [];
  const pages = await Promise.all(albums.slice(0, 4).map((a) => request("getAlbum", { id: a.id }).catch(() => null)));
  const seen = /* @__PURE__ */ new Set();
  const out = [];
  for (const p of pages) {
    for (const s of list(p?.album?.song)) {
      if (!seen.has(String(s.id))) {
        seen.add(String(s.id));
        out.push(toTrack(s));
      }
      if (out.length >= PAGE_SIZE) return out;
    }
  }
  return out;
}
var scrobbleTimer = null;
var pendingScrobble = null;
function played({ id }) {
  const sid = String(id || "");
  if (!sid) return;
  pendingScrobble = sid;
  if (scrobbleTimer) clearTimeout(scrobbleTimer);
  scrobbleTimer = setTimeout(() => {
    const target = pendingScrobble;
    pendingScrobble = null;
    request("scrobble", { id: target, submission: true }).catch(() => {
    });
  }, 3e3);
}
async function getLikedArtistIds() {
  const s = await starredData();
  return new Set(list(s.artist).map((a) => String(a.id)));
}

// src/navidrome.js
function mapNativeSongs(rawSongs) {
  return list(rawSongs).filter((s) => !s.missing).map((s) => toTrack({
    id: s.id,
    title: s.title,
    artist: s.artist || s.albumArtist,
    artistId: s.artistId || s.albumArtistId,
    artists: Array.isArray(s.artists) ? s.artists.map((a) => typeof a === "string" ? { name: a } : a) : void 0,
    album: s.album,
    albumId: s.albumId,
    coverArt: s.albumId || void 0,
    duration: s.duration,
    year: s.year || s.releaseYear,
    suffix: s.suffix
  }));
}
async function queryNativeSongs({ offset = 0, sort = "playCount", order = "DESC", filters = {} } = {}) {
  const params = { _start: offset, _end: offset + PAGE_SIZE, _sort: sort, _order: order };
  for (const [k, v] of Object.entries(filters)) params[k] = v;
  const res = await nativeFetch("/api/song", params, { timeoutMs: 2e4 });
  if (!res || !Array.isArray(res.data)) return null;
  const tracks = mapNativeSongs(res.data);
  const hasMore = res.total !== void 0 ? offset + PAGE_SIZE < res.total : tracks.length >= PAGE_SIZE;
  return { tracks, more: hasMore, total: res.total };
}
function mapNativeSongsDetailed(rawSongs) {
  return list(rawSongs).filter((s) => !s.missing).map((s) => ({
    track: toTrack({
      id: s.id,
      title: s.title,
      artist: s.artist || s.albumArtist,
      artistId: s.artistId || s.albumArtistId,
      artists: Array.isArray(s.artists) ? s.artists.map((a) => typeof a === "string" ? { name: a } : a) : void 0,
      album: s.album,
      albumId: s.albumId,
      coverArt: s.albumId || void 0,
      duration: s.duration,
      year: s.year || s.releaseYear,
      suffix: s.suffix
    }),
    id: String(s.id),
    artistId: String(s.artistId || s.albumArtistId || ""),
    artistName: String(s.artist || s.albumArtist || ""),
    albumId: String(s.albumId || ""),
    genre: String(s.genre || ""),
    year: Number(s.year || s.releaseYear) || 0,
    playCount: Number(s.playCount) || 0,
    playDate: String(s.playDate || ""),
    starred: Boolean(s.starred)
  }));
}
async function queryNativeDetailed({ offset = 0, size = 100, sort = "playCount", order = "DESC", filters = {} } = {}) {
  const params = { _start: offset, _end: offset + size, _sort: sort, _order: order };
  for (const [k, v] of Object.entries(filters)) {
    if (v !== void 0 && v !== null && v !== "") params[k] = v;
  }
  const res = await nativeFetch("/api/song", params, { timeoutMs: 25e3 });
  if (!res || !Array.isArray(res.data)) return null;
  return { songs: mapNativeSongsDetailed(res.data), total: res.total };
}
function libraryOverview() {
  return cached("stats:overview", 10 * 60 * 1e3, async () => {
    const [songsRes, albumsRes, artistsRes] = await Promise.all([
      nativeFetch("/api/song", { _start: 0, _end: 1 }, { timeoutMs: 2e4 }),
      nativeFetch("/api/album", { _start: 0, _end: 1 }, { timeoutMs: 2e4 }),
      nativeFetch("/api/artist", { _start: 0, _end: 1 }, { timeoutMs: 2e4 })
    ]);
    const [flac, hires] = await Promise.all([flacTrackCount(), hiresTrackCount()]);
    if (!songsRes || songsRes.total === void 0) return null;
    return {
      songs: songsRes.total || 0,
      flac,
      hires,
      albums: albumsRes?.total || 0,
      artists: artistsRes?.total || 0
    };
  });
}
function topSongsByPlays(offset = 0) {
  return cached(`stats:topSongs:${offset}`, 5 * 60 * 1e3, async () => {
    const r = await queryNativeSongs({ offset, sort: "playCount", order: "DESC" });
    return r;
  });
}
function recentSongPlays(offset = 0) {
  return cached(`stats:recentSongs:${offset}`, 2 * 60 * 1e3, async () => {
    const r = await queryNativeSongs({ offset, sort: "playDate", order: "DESC" });
    return r;
  });
}
function unplayedGems(offset = 0) {
  return cached(`stats:unplayed:${offset}`, 10 * 60 * 1e3, async () => {
    const r = await queryNativeSongs({ offset, sort: "playCount", order: "ASC", filters: { year: void 0 } });
    return r;
  });
}
function topArtistsBySize(offset = 0) {
  return cached(`stats:topArtists:${offset}`, 10 * 60 * 1e3, async () => {
    const res = await nativeFetch("/api/artist", {
      _start: offset,
      _end: offset + 40,
      _sort: "songCount",
      _order: "DESC"
    }, { timeoutMs: 15e3 });
    if (!res || !Array.isArray(res.data)) return null;
    const artists = res.data.filter((a) => a.name && a.name.trim()).map((a) => {
      const count = a.songCount || a.stats?.artist?.songCount || a.stats?.maincredit?.songCount || 0;
      const ar = toArtist({ id: a.id, name: a.name, imageAbsent: a.imageAbsent });
      return { artist: ar, songCount: count, subtitle: `${count} ${t("songs", "\u9996\u6B4C\u66F2")}` };
    });
    return { artists: artists.map((x) => x.artist), details: artists, more: res.total === void 0 || offset + 40 < res.total, total: res.total };
  });
}
function hiresTracks(offset = 0) {
  return cached(`hires:tracks:${offset}`, 5 * 60 * 1e3, async () => {
    const r = await queryNativeSongs({ offset, sort: "sample_rate", order: "DESC", filters: { bit_depth: 24 } });
    return r;
  });
}
function flacTrackCount() {
  return cached("count:flac", 10 * 60 * 1e3, async () => {
    const res = await nativeFetch("/api/song", { _start: 0, _end: 1, suffix: "flac" }, { timeoutMs: 2e4 });
    return res?.total || 0;
  });
}
function hiresTrackCount() {
  return cached("count:hires", 10 * 60 * 1e3, async () => {
    const res = await nativeFetch("/api/song", { _start: 0, _end: 1, bit_depth: 24 }, { timeoutMs: 2e4 });
    return res?.total || 0;
  });
}
function losslessFlacTracks(offset = 0) {
  return cached(`hires:flac:${offset}`, 5 * 60 * 1e3, async () => {
    const r = await queryNativeSongs({ offset, sort: "createdAt", order: "DESC", filters: { suffix: "flac" } });
    return r;
  });
}

// src/recommend.js
var PROFILE_TTL = 30 * 60 * 1e3;
var RESULT_TTL = 30 * 60 * 1e3;
var RECENT_DAYS = 14;
var FORGOTTEN_DAYS = 30;
var MAX_PER_ARTIST = 3;
var MAX_PER_ALBUM = 2;
var FREQUENT_ALBUMS = 50;
var ARTIST_FANOUT = 4;
var ARTIST_POOL = 30;
var GENRE_FANOUT = 1;
var GENRE_POOL = 40;
var FETCH_CONCURRENCY = 6;
var GENRE_ALIASES = /* @__PURE__ */ new Map([
  ["\u570B\u8A9E\u6D41\u884C\u6A02", "\u56FD\u8BED\u6D41\u884C\u4E50"],
  ["\u56FD\u8BED\u6D41\u884C", "\u56FD\u8BED\u6D41\u884C\u4E50"],
  ["\u534E\u8BED\u6D41\u884C", "\u56FD\u8BED\u6D41\u884C\u4E50"],
  ["\u83EF\u8A9E\u6D41\u884C\u6A02", "\u56FD\u8BED\u6D41\u884C\u4E50"],
  ["mandopop", "\u56FD\u8BED\u6D41\u884C\u4E50"],
  ["\u30DE\u30F3\u30C9\u30DD\u30C3\u30D7", "\u56FD\u8BED\u6D41\u884C\u4E50"],
  ["pop", "\u6D41\u884C"],
  ["\u6D41\u884C\u4E50", "\u6D41\u884C"],
  ["rock", "\u6447\u6EDA"],
  ["\u6447\u6EDA\u4E50", "\u6447\u6EDA"],
  ["jpop", "\u65E5\u672C\u6D41\u884C"],
  ["anime", "\u52A8\u753B"],
  ["soundtrack", "\u539F\u58F0"],
  ["ost", "\u539F\u58F0"]
]);
var FILLER_PATTERN = /(伴奏|纯音乐|口白|instrumental|karaoke|off\s*vocal|interlude|^intro\b|^outro\b)/i;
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
function jitter(id, seed) {
  let h = seed >>> 0 || 1;
  for (let i = 0; i < id.length; i++) h = h * 31 + id.charCodeAt(i) >>> 0;
  return (h % 1e3 / 1e3 - 0.5) * 0.08;
}
async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    for (; ; ) {
      const i = next++;
      if (i >= items.length) return;
      out[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return out;
}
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
    playDate: String(s.played || "")
  };
}
function isRecent(song, cutoff) {
  const ts = Date.parse(song.playDate || "");
  return Number.isFinite(ts) && ts >= cutoff;
}
async function buildProfile() {
  return cached("rec:profile", PROFILE_TTL, async () => {
    const [frequent, starred] = await Promise.all([
      optionalRequest("getAlbumList2", { type: "frequent", size: FREQUENT_ALBUMS }),
      optionalRequest("getStarred2")
    ]);
    const albums = list(frequent?.albumList2?.album);
    const starredSongs = list(starred?.starred2?.song).map(mapSubsonicSong);
    const artistPlays = /* @__PURE__ */ new Map();
    const genrePlays = /* @__PURE__ */ new Map();
    const decadePlays = /* @__PURE__ */ new Map();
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
        const cur = genrePlays.get(genre) || { plays: 0, rawCounts: /* @__PURE__ */ new Map() };
        cur.plays += weight;
        cur.rawCounts.set(a.genre, (cur.rawCounts.get(a.genre) || 0) + 1);
        genrePlays.set(genre, cur);
      }
      const decade = decadeOf(a.year);
      if (decade) decadePlays.set(decade, (decadePlays.get(decade) || 0) + weight);
    }
    const maxArtist = Math.max(1, ...[...artistPlays.values()].map((a) => a.plays));
    const artistWeights = /* @__PURE__ */ new Map();
    for (const [id, a] of artistPlays) artistWeights.set(id, a.plays / maxArtist);
    const maxGenre = Math.max(1, ...[...genrePlays.values()].map((g) => g.plays));
    const genreWeights = /* @__PURE__ */ new Map();
    for (const [name, g] of genrePlays) genreWeights.set(name, g.plays / maxGenre);
    const maxDecade = Math.max(1, ...[...decadePlays.values()]);
    const decadeWeights = /* @__PURE__ */ new Map();
    for (const [decade, plays] of decadePlays) decadeWeights.set(decade, plays / maxDecade);
    return {
      hasHistory: artistPlays.size > 0,
      albumCount: albums.length,
      artistWeights,
      genreWeights,
      decadeWeights,
      topArtists: [...artistPlays.values()].sort((a, b) => b.plays - a.plays).slice(0, ARTIST_FANOUT),
      topGenres: [...genrePlays.entries()].sort((a, b) => b[1].plays - a[1].plays).slice(0, GENRE_FANOUT).map(([name, g]) => ({ name, raw: mostCommonRaw(g.rawCounts), plays: g.plays })),
      starredSongs,
      starredArtistIds: new Set(starredSongs.map((s) => s.artistId).filter(Boolean))
    };
  });
}
async function gatherCandidates(profile, batch) {
  const jobs = [];
  for (const artist2 of profile.topArtists) {
    jobs.push(() => queryNativeDetailed({
      offset: batch * ARTIST_POOL,
      size: ARTIST_POOL,
      sort: "playCount",
      order: "ASC",
      filters: { artist_id: artist2.id }
    }).then((r) => r?.songs || []));
  }
  for (const genre of profile.topGenres) {
    if (!genre.raw) continue;
    jobs.push(() => optionalRequest("getSongsByGenre", {
      genre: genre.raw,
      count: GENRE_POOL,
      offset: batch * GENRE_POOL
    }).then((r) => list(r?.songsByGenre?.song).map(mapSubsonicSong)));
  }
  const pages = await mapLimit(jobs, FETCH_CONCURRENCY, (job) => job().catch(() => []));
  const byId = /* @__PURE__ */ new Map();
  for (const page of pages) {
    for (const song of page) {
      if (!song.id) continue;
      if (!byId.has(song.id)) byId.set(song.id, song);
    }
  }
  return [...byId.values()];
}
var SONIC_TTL = 60 * 60 * 1e3;
function sonicNeighbours(profile) {
  const seed = profile.starredSongs[0]?.id;
  if (!seed) return Promise.resolve(/* @__PURE__ */ new Set());
  return cached(`rec:sonic:${seed}`, SONIC_TTL, async () => {
    const ext = await optionalRequest("getOpenSubsonicExtensions", {}, { timeoutMs: 5e3 });
    const names = list(ext?.openSubsonicExtensions).map((e) => String(e?.name || ""));
    if (!names.includes("sonicSimilarity")) return /* @__PURE__ */ new Set();
    const res = await optionalRequest("getSimilarSongs2", { id: seed, count: 40 }, { timeoutMs: 8e3 });
    return new Set(list(res?.similarSongs2?.song).map((s) => String(s.id)));
  });
}
function scoreCandidate(song, profile, seed, sonicIds, recentCutoff) {
  let score = 0;
  if (sonicIds && sonicIds.has(song.id)) score += 0.25;
  score += 0.55 * (profile.artistWeights.get(song.artistId) || 0);
  score += 0.2 * (profile.genreWeights.get(normalizeGenre(song.genre)) || 0);
  score += 0.1 * (profile.decadeWeights.get(decadeOf(song.year)) || 0);
  if (profile.starredArtistIds.has(song.artistId)) score += 0.1;
  if (song.playCount === 0) score += 0.08;
  else score -= 0.25 * Math.min(1, song.playCount / 5);
  if (isRecent(song, recentCutoff)) score -= 1;
  if (FILLER_PATTERN.test(song.track.name)) score -= 0.3;
  if (song.track.duration > 0 && song.track.duration < 6e4) score -= 0.2;
  score += jitter(song.id, seed);
  return score;
}
function selectTop(candidates, profile, { limit, seed, sonicIds = null, onlyArtists = null, excludeArtists = null, excludeIds = null }) {
  const recentCutoff = Date.now() - RECENT_DAYS * 864e5;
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
  const perArtist = /* @__PURE__ */ new Map();
  const perAlbum = /* @__PURE__ */ new Map();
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
function forgottenFavourites(profile, limit) {
  const cutoff = Date.now() - FORGOTTEN_DAYS * 864e5;
  return profile.starredSongs.filter((s) => {
    const ts = Date.parse(s.playDate || "");
    return !Number.isFinite(ts) || ts < cutoff;
  }).slice(0, limit);
}
function recommend({ batch = 0 } = {}) {
  const daySeed = Math.floor(Date.now() / 864e5);
  return cached(`rec:result:${daySeed}:${batch}`, RESULT_TTL, () => buildRecommendation(daySeed, batch));
}
async function buildRecommendation(daySeed, batch) {
  const profile = await buildProfile();
  if (!profile.hasHistory) {
    return { profile, main: [], artistDeep: [], explore: [], forgotten: [], fallback: true };
  }
  const [candidates, sonicIds] = await Promise.all([
    gatherCandidates(profile, batch),
    sonicNeighbours(profile).catch(() => /* @__PURE__ */ new Set())
  ]);
  const seed = daySeed + batch * 7919;
  const topArtistIds = new Set(profile.topArtists.map((a) => a.id));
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
    fallback: false
  };
}
async function fallbackTracks(limit) {
  const starred = await optionalRequest("getStarred2");
  const liked2 = list(starred?.starred2?.song);
  let similars = [];
  if (liked2.length) {
    const seed = liked2[Math.floor(Date.now() / 864e5) % liked2.length];
    const sim = await optionalRequest("getSimilarSongs2", { id: seed.id, count: limit + 20 });
    similars = list(sim?.similarSongs2?.song);
  }
  const rand = await optionalRequest("getRandomSongs", { size: 80 });
  const pool = [...similars, ...liked2, ...list(rand?.randomSongs?.song)];
  const seen = /* @__PURE__ */ new Set();
  const out = [];
  for (const s of pool) {
    if (!s || !s.id || seen.has(String(s.id))) continue;
    seen.add(String(s.id));
    out.push(toTrack(s));
    if (out.length >= limit) break;
  }
  return out;
}
async function dailyPicks(limit = 20) {
  const result = await recommend({ batch: 0 });
  if (result.main.length) return result.main.slice(0, limit).map((s) => s.track);
  return fallbackTracks(limit);
}
function profileSubtitle(profile) {
  if (!profile.hasHistory) return "";
  const parts = [];
  if (profile.albumCount) parts.push(`${t("Based on", "\u57FA\u4E8E")} ${profile.albumCount} ${t("frequently played albums", "\u5F20\u5E38\u542C\u4E13\u8F91")}`);
  const names = profile.topArtists.slice(0, 3).map((a) => a.name).filter(Boolean);
  if (names.length) parts.push(names.join(" \xB7 "));
  return parts.join(" \xB7 ");
}
async function recommendPage({ batch = 0 } = {}) {
  const result = await recommend({ batch });
  const { profile } = result;
  if (result.fallback) {
    const tracks = await fallbackTracks(20);
    return {
      title: t("Recommendations", "\u63A8\u8350"),
      subtitle: t("Native Navidrome stats unavailable for this sign-in mode.", "\u5F53\u524D\u767B\u5F55\u65B9\u5F0F\u65E0\u6CD5\u8BFB\u53D6\u64AD\u653E\u7EDF\u8BA1\uFF08\u9700\u8D26\u53F7\u5BC6\u7801\u767B\u5F55\uFF09\u3002"),
      sections: [{ tracks, empty: t("Nothing to recommend yet.", "\u6682\u65F6\u6CA1\u6709\u53EF\u63A8\u8350\u7684\u5185\u5BB9\u3002") }]
    };
  }
  const sections = [];
  if (result.main.length) {
    sections.push({
      title: t("Made for You", "\u4E3A\u4F60\u63A8\u8350"),
      subtitle: profileSubtitle(profile),
      tracks: result.main.map((s) => s.track),
      morePage: "recommend-more"
    });
  }
  if (result.artistDeep.length) {
    sections.push({
      title: t("More from Artists You Play", "\u540C\u827A\u4EBA\u6DF1\u6316"),
      subtitle: t("Unplayed tracks from the artists you listen to most", "\u4F60\u6700\u5E38\u542C\u7684\u827A\u4EBA\u91CC\uFF0C\u4F60\u8FD8\u6CA1\u542C\u8FC7\u7684\u6B4C"),
      tracks: result.artistDeep.map((s) => s.track)
    });
  }
  if (result.explore.length) {
    sections.push({
      title: t("Same Vibe, New Names", "\u6362\u4E2A\u53E3\u5473"),
      subtitle: t("Matches your genres and eras, but different artists", "\u540C\u6D41\u6D3E\u3001\u540C\u5E74\u4EE3\uFF0C\u4F46\u6362\u4E00\u6279\u827A\u4EBA"),
      tracks: result.explore.map((s) => s.track)
    });
  }
  if (result.forgotten.length) {
    sections.push({
      title: t("Forgotten Favourites", "\u9057\u5FD8\u7684\u6536\u85CF"),
      subtitle: t("Saved but not played in a while", "\u6536\u85CF\u8FC7\uFF0C\u4F46\u5F88\u4E45\u6CA1\u542C\u4E86"),
      tracks: result.forgotten.map((s) => s.track)
    });
  }
  if (!sections.length) {
    sections.push({ tracks: [], empty: t("Nothing to recommend yet. Play a few songs first.", "\u6682\u65F6\u6CA1\u6709\u53EF\u63A8\u8350\u7684\u5185\u5BB9\uFF0C\u5148\u542C\u51E0\u9996\u6B4C\u5427\u3002") });
  }
  sections.push({
    links: [
      { title: t("Shuffle a new batch", "\u6362\u4E00\u6279"), page: `recommend:${batch + 1}` },
      { title: t("Full recommendation list", "\u5B8C\u6574\u63A8\u8350\u5217\u8868"), page: "recommend-more" }
    ]
  });
  return { title: t("Recommendations", "\u63A8\u8350"), subtitle: profileSubtitle(profile), sections };
}
async function recommendMorePage({ batch = 0 } = {}) {
  const result = await recommend({ batch });
  const tracks = (result.full || result.main || []).map((s) => s.track);
  return {
    title: t("Full recommendation list", "\u5B8C\u6574\u63A8\u8350\u5217\u8868"),
    subtitle: profileSubtitle(result.profile),
    sections: [
      { tracks, empty: t("Nothing to recommend yet.", "\u6682\u65F6\u6CA1\u6709\u53EF\u63A8\u8350\u7684\u5185\u5BB9\u3002") },
      { links: [{ title: t("Shuffle a new batch", "\u6362\u4E00\u6279"), page: `recommend-more:${batch + 1}` }] }
    ]
  };
}

// src/browse.js
function pageLinks(offset, hasMore, prefix) {
  const links = [];
  if (offset > 0) {
    const prevOffset = Math.max(0, offset - PAGE_SIZE);
    links.push({ title: t("Previous page", "\u4E0A\u4E00\u9875"), page: prevOffset === 0 ? prefix : `${prefix}:${prevOffset}` });
  }
  if (hasMore) {
    links.push({ title: t("Next page", "\u4E0B\u4E00\u9875"), page: `${prefix}:${offset + PAGE_SIZE}` });
  }
  return links;
}
function home() {
  return cached("page:home", 60 * 1e3, async () => {
    const [newest, recentAlbums, frequent, starred, allPlaylists, dailyTracks] = await Promise.all([
      request("getAlbumList2", { type: "newest", size: 18 }),
      request("getAlbumList2", { type: "recent", size: 18 }),
      request("getAlbumList2", { type: "frequent", size: 18 }),
      request("getAlbumList2", { type: "starred", size: 12 }),
      fetchPlaylists(),
      dailyPicks(20)
    ]);
    const sections = [];
    if (dailyTracks.length) {
      sections.push({
        title: t("Daily Picks", "\u6BCF\u65E5\u63A8\u8350"),
        pageTitle: t("Daily Picks", "\u6BCF\u65E5\u63A8\u8350"),
        subtitle: t("Ranked by the artists, genres and eras you actually play", "\u6309\u4F60\u771F\u6B63\u5728\u542C\u7684\u827A\u4EBA\u3001\u6D41\u6D3E\u4E0E\u5E74\u4EE3\u6392\u5E8F"),
        tracks: dailyTracks,
        morePage: "recommend"
      });
    }
    sections.push(
      { title: t("Recently Played", "\u6700\u8FD1\u64AD\u653E"), albums: list(recentAlbums.albumList2?.album).map(toAlbum), morePage: "recent-albums" },
      { title: t("Recently Added", "\u6700\u8FD1\u6DFB\u52A0"), albums: list(newest.albumList2?.album).map(toAlbum), morePage: "newest-albums" },
      { title: t("Most Played", "\u6700\u591A\u64AD\u653E"), albums: list(frequent.albumList2?.album).map(toAlbum), morePage: "frequent-albums" },
      { title: t("Favorite Albums", "\u6211\u559C\u6B22\u7684\u4E13\u8F91"), albums: list(starred.albumList2?.album).map(toAlbum) },
      { title: t("My Playlists", "\u6211\u7684\u6B4C\u5355"), playlists: allPlaylists.filter((p) => p.mine).slice(0, 12) }
    );
    return { title: t("Discover", "\u53D1\u73B0\u97F3\u4E50"), sections };
  });
}
async function loadArtistsPage(offset) {
  const index = await cached("artists:index", 5 * 60 * 1e3, async () => {
    const d = await request("getArtists", {});
    const out = [];
    for (const idx of list(d.artists?.index)) {
      for (const ar of list(idx.artist)) {
        out.push({ id: String(ar.id), name: ar.name, coverArt: ar.coverArt, imageAbsent: ar.imageAbsent, starred: ar.starred });
      }
    }
    out.sort((a, b) => a.name.localeCompare(b.name, "zh-Hans-CN", { sensitivity: "base" }));
    return out;
  });
  const slice = index.slice(offset, offset + PAGE_SIZE);
  const likedIds = await getLikedArtistIds();
  return {
    artists: slice.map((a) => toArtist({ ...a, starred: a.starred || likedIds.has(a.id) })),
    more: offset + PAGE_SIZE < index.length,
    total: index.length
  };
}
async function albumListPage(pageKey, type, title, offset = 0, extraParams = {}) {
  const d = await request("getAlbumList2", { type, size: PAGE_SIZE + 1, offset, ...extraParams });
  const items = list(d.albumList2?.album);
  const hasMore = items.length > PAGE_SIZE;
  const links = pageLinks(offset, hasMore, pageKey);
  return {
    title,
    subtitle: offset ? `${t("Page", "\u7B2C")} ${Math.floor(offset / PAGE_SIZE) + 1} ${t("page", "\u9875")}` : "",
    sections: [
      { albums: items.slice(0, PAGE_SIZE).map(toAlbum), empty: t("No albums here.", "\u6682\u65E0\u4E13\u8F91\u3002") },
      ...links.length ? [{ links }] : []
    ]
  };
}
function browse({ page = "" } = {}) {
  return cached(`page:${page}`, 60 * 1e3, () => buildBrowse(page));
}
async function buildBrowse(page) {
  if (!page) return home();
  if (page === "albums" || /^albums:\d+$/.test(page)) {
    const offset = page === "albums" ? 0 : Number(page.split(":")[1]) || 0;
    return albumListPage("albums", "alphabeticalByName", t("Albums", "\u4E13\u8F91"), offset);
  }
  if (page === "recent-albums" || /^recent-albums:\d+$/.test(page)) {
    const offset = page === "recent-albums" ? 0 : Number(page.split(":")[1]) || 0;
    return albumListPage("recent-albums", "recent", t("Recently Played", "\u6700\u8FD1\u64AD\u653E"), offset);
  }
  if (page === "newest-albums" || /^newest-albums:\d+$/.test(page)) {
    const offset = page === "newest-albums" ? 0 : Number(page.split(":")[1]) || 0;
    return albumListPage("newest-albums", "newest", t("Recently Added", "\u6700\u8FD1\u6DFB\u52A0"), offset);
  }
  if (page === "frequent-albums" || /^frequent-albums:\d+$/.test(page)) {
    const offset = page === "frequent-albums" ? 0 : Number(page.split(":")[1]) || 0;
    return albumListPage("frequent-albums", "frequent", t("Most Played", "\u6700\u591A\u64AD\u653E"), offset);
  }
  if (page === "recommend" || /^recommend:\d+$/.test(page)) {
    const batch = page === "recommend" ? 0 : Number(page.split(":")[1]) || 0;
    return recommendPage({ batch });
  }
  if (page === "recommend-more" || /^recommend-more:\d+$/.test(page)) {
    const batch = page === "recommend-more" ? 0 : Number(page.split(":")[1]) || 0;
    return recommendMorePage({ batch });
  }
  if (page === "daily") {
    return recommendPage({ batch: 0 });
  }
  if (page === "artists" || /^artists:\d+$/.test(page)) {
    const offset = page === "artists" ? 0 : Number(page.split(":")[1]) || 0;
    const res = await loadArtistsPage(offset);
    const links = pageLinks(offset, res.more, "artists");
    return {
      title: t("Artists", "\u827A\u4EBA"),
      subtitle: res.total ? `${res.total} ${t("artists", "\u4F4D\u827A\u4EBA")}` : "",
      sections: [
        { artists: res.artists, empty: t("No artists in the library.", "\u66F2\u5E93\u4E2D\u6CA1\u6709\u827A\u4EBA\u3002") },
        ...links.length ? [{ links }] : []
      ]
    };
  }
  if (page === "liked-artists") {
    const s = await cached("starred:artists", 60 * 1e3, async () => list((await request("getStarred2")).starred2?.artist));
    return { title: t("Favorite Artists", "\u6211\u559C\u6B22\u7684\u827A\u4EBA"), sections: [{ artists: s.map(toArtist), empty: t("You haven't liked any artists yet.", "\u8FD8\u6CA1\u6709\u6536\u85CF\u827A\u4EBA\u3002") }] };
  }
  if (page === "genres") {
    const d = await request("getGenres");
    const genres = list(d.genres?.genre).filter((g) => g.value).sort((a, b) => (b.songCount || 0) - (a.songCount || 0));
    return {
      title: t("Genres", "\u6D41\u6D3E"),
      sections: [{
        links: genres.map((g) => ({
          title: g.value,
          subtitle: g.songCount ? `${g.songCount} ${t("songs", "\u9996\u6B4C\u66F2")}` : "",
          page: `genre:${encodeURIComponent(g.value)}:0`
        })),
        empty: t("No genres tagged in the library.", "\u66F2\u5E93\u8FD8\u6CA1\u6709\u6807\u8BB0\u6D41\u6D3E\u6807\u7B7E\u3002")
      }]
    };
  }
  if (page.startsWith("genre:")) {
    const parts = page.split(":");
    const genre = decodeURIComponent(parts[1] || "");
    const offset = Math.max(0, Number(parts[2]) || 0);
    const [songs, albums] = await Promise.all([
      request("getSongsByGenre", { genre, count: PAGE_SIZE + 1, offset }),
      request("getAlbumList2", { type: "byGenre", genre, size: 18, offset: 0 })
    ]);
    const listSongs = list(songs.songsByGenre?.song);
    const links = pageLinks(offset, listSongs.length > PAGE_SIZE, `genre:${parts[1]}`);
    return {
      title: genre,
      sections: [
        { title: t("Songs", "\u6B4C\u66F2"), tracks: listSongs.slice(0, PAGE_SIZE).map(toTrack), empty: t("No songs in this genre.", "\u8BE5\u6D41\u6D3E\u4E0B\u6682\u65E0\u6B4C\u66F2\u3002") },
        { title: t("Albums", "\u4E13\u8F91"), albums: list(albums.albumList2?.album).map(toAlbum) },
        ...links.length ? [{ links }] : []
      ]
    };
  }
  if (page === "playlists-page") {
    const all = await fetchPlaylists();
    const mine = all.filter((p) => p.mine);
    const others = all.filter((p) => !p.mine);
    return {
      title: t("Playlists", "\u6B4C\u5355"),
      sections: [
        { title: t("My Playlists", "\u6211\u7684\u6B4C\u5355"), playlists: mine, empty: t("No playlists created yet.", "\u8FD8\u6CA1\u6709\u521B\u5EFA\u6B4C\u5355\u3002") },
        ...others.length ? [{ title: t("Other Playlists", "\u5176\u4ED6\u6B4C\u5355"), playlists: others }] : []
      ]
    };
  }
  if (page === "hires") {
    const [overview, hiresPage, flacPage] = await Promise.all([
      libraryOverview().catch(() => null),
      hiresTracks(0).catch(() => null),
      losslessFlacTracks(0).catch(() => null)
    ]);
    const subParts = [];
    if (overview) subParts.push(`${overview.hires} ${t("24-bit+ tracks in library", "\u9996 24bit+ \u9AD8\u89E3\u6790\u97F3\u9891")}`, `${overview.flac} ${t("FLAC tracks", "\u9996 FLAC \u65E0\u635F")}`);
    return {
      title: t("Hi-Res Library", "Hi-Res \u9AD8\u89E3\u6790"),
      subtitle: subParts.join(" \xB7 "),
      sections: [
        ...hiresPage ? [{ title: t("24-bit Hi-Res Tracks", "24bit \u9AD8\u89E3\u6790\u5355\u66F2"), tracks: hiresPage.tracks.slice(0, 20), morePage: "hires-songs" }] : [],
        ...flacPage ? [{ title: t("Recently Added FLAC", "\u6700\u65B0\u5165\u5E93\u65E0\u635F FLAC"), tracks: flacPage.tracks.slice(0, 20), morePage: "flac-songs" }] : []
      ]
    };
  }
  if (page === "hires-songs" || page.startsWith("hires-songs:")) {
    const offset = Number(page.split(":")[1]) || 0;
    const res = await hiresTracks(offset);
    return tracksPage(t("24-bit Hi-Res Tracks", "24bit \u9AD8\u89E3\u6790\u5355\u66F2"), res, "hires-songs", offset);
  }
  if (page === "flac-songs" || page.startsWith("flac-songs:")) {
    const offset = Number(page.split(":")[1]) || 0;
    const res = await losslessFlacTracks(offset);
    return tracksPage(t("FLAC Lossless Tracks", "FLAC \u65E0\u635F\u5355\u66F2"), res, "flac-songs", offset);
  }
  if (page === "stats") {
    const [overview, top, recentPlays, unplayed, topArts] = await Promise.all([
      libraryOverview().catch(() => null),
      topSongsByPlays(0).catch(() => null),
      recentSongPlays(0).catch(() => null),
      unplayedGems(0).catch(() => null),
      topArtistsBySize(0).catch(() => null)
    ]);
    const descLines = [];
    if (overview) {
      descLines.push(`${t("Library scale", "\u66F2\u5E93\u89C4\u6A21")}: ${overview.songs} ${t("songs", "\u9996\u6B4C\u66F2")} \xB7 ${overview.albums} ${t("albums", "\u5F20\u4E13\u8F91")} \xB7 ${overview.artists} ${t("artists", "\u4F4D\u827A\u4EBA")}`);
      descLines.push(`${t("Formats", "\u97F3\u9891\u89C4\u683C")}: FLAC ${overview.flac} (${Math.round(overview.flac / Math.max(1, overview.songs) * 100)}%) \xB7 24bit+ ${overview.hires} (${Math.round(overview.hires / Math.max(1, overview.songs) * 100)}%)`);
    } else {
      descLines.push(t("Native Navidrome stats unavailable for this sign-in mode.", "\u5F53\u524D\u767B\u5F55\u65B9\u5F0F\u65E0\u6CD5\u8BFB\u53D6\u66F2\u5E93\u7EDF\u8BA1\uFF08\u9700\u8D26\u53F7\u5BC6\u7801\u767B\u5F55\uFF09\u3002"));
    }
    return {
      title: t("Listening & Library Stats", "\u542C\u6B4C\u6570\u636E"),
      description: descLines.join("\n"),
      sections: [
        ...top ? [{ title: t("Your Most Played Songs", "\u6211\u6700\u5E38\u542C\u7684\u5355\u66F2"), tracks: top.tracks.slice(0, 20), morePage: "top-songs" }] : [],
        ...unplayed ? [{ title: t("Unplayed Treasures", "\u4ECE\u672A\u64AD\u653E\u8FC7\u7684\u5B9D\u85CF"), subtitle: t("Songs in your library with zero plays", "\u66F2\u5E93\u91CC\u8FD8\u6CA1\u6709\u88AB\u64AD\u653E\u8FC7\u7684\u51B7\u95E8\u6B4C\u66F2"), tracks: unplayed.tracks.slice(0, 20), morePage: "unplayed-songs" }] : [],
        ...recentPlays ? [{ title: t("Recent Track Plays", "\u6700\u8FD1\u5355\u66F2\u64AD\u653E\u8BB0\u5F55"), tracks: recentPlays.tracks.slice(0, 15), morePage: "recent-songs" }] : [],
        ...topArts ? [{ title: t("Artists with Most Songs", "\u66F2\u5E93\u4F5C\u54C1\u6700\u591A\u7684\u827A\u4EBA"), artists: topArts.artists.slice(0, 30), morePage: "top-artists" }] : []
      ]
    };
  }
  if (page === "top-songs" || page.startsWith("top-songs:")) {
    const offset = Number(page.split(":")[1]) || 0;
    return tracksPage(t("Your Most Played Songs", "\u6211\u6700\u5E38\u542C\u7684\u5355\u66F2"), await topSongsByPlays(offset), "top-songs", offset);
  }
  if (page === "unplayed-songs" || page.startsWith("unplayed-songs:")) {
    const offset = Number(page.split(":")[1]) || 0;
    return tracksPage(t("Unplayed Treasures", "\u4ECE\u672A\u64AD\u653E\u8FC7\u7684\u5B9D\u85CF"), await unplayedGems(offset), "unplayed-songs", offset);
  }
  if (page === "recent-songs" || page.startsWith("recent-songs:")) {
    const offset = Number(page.split(":")[1]) || 0;
    return tracksPage(t("Recent Track Plays", "\u6700\u8FD1\u5355\u66F2\u64AD\u653E\u8BB0\u5F55"), await recentSongPlays(offset), "recent-songs", offset);
  }
  if (page === "top-artists" || page.startsWith("top-artists:")) {
    const offset = Number(page.split(":")[1]) || 0;
    const res = await topArtistsBySize(offset);
    if (!res) return { title: t("Top Artists", "\u827A\u4EBA\u6392\u884C"), sections: [{ empty: t("Unavailable", "\u6682\u4E0D\u53EF\u7528") }] };
    const links = pageLinks(offset, res.more, "top-artists");
    return {
      title: t("Artists with Most Songs", "\u66F2\u5E93\u4F5C\u54C1\u6700\u591A\u7684\u827A\u4EBA"),
      sections: [
        { artists: res.artists },
        ...links.length ? [{ links }] : []
      ]
    };
  }
  if (page === "discover") {
    const slot = Math.floor(Date.now() / (5 * 60 * 1e3));
    return cached(`discover:${slot}`, 5 * 60 * 1e3, async () => {
      const [randAlbums, randSongs] = await Promise.all([
        request("getAlbumList2", { type: "random", size: 24 }),
        request("getRandomSongs", { size: 40 })
      ]);
      return {
        title: t("Random Mix", "\u968F\u673A\u6F2B\u6E38"),
        sections: [
          { title: t("Random Songs", "\u968F\u673A\u6B4C\u66F2"), tracks: list(randSongs.randomSongs?.song).map(toTrack) },
          { title: t("Random Albums", "\u968F\u673A\u4E13\u8F91"), albums: list(randAlbums.albumList2?.album).map(toAlbum) }
        ]
      };
    });
  }
  if (page === "me") {
    const [accountRes, recentAlbums, frequentAlbums, starred, allPlaylists] = await Promise.all([
      request("getUser", {}).catch(() => null),
      request("getAlbumList2", { type: "recent", size: 12 }),
      request("getAlbumList2", { type: "frequent", size: 12 }),
      request("getStarred2"),
      fetchPlaylists()
    ]);
    const user = accountRes?.user || {};
    const st = starred.starred2 || {};
    return {
      title: user.username || t("My Page", "\u6211\u7684\u97F3\u4E50"),
      imageUrl: avatarUrl(user.username || "", 300),
      description: [user.email].filter(Boolean).join("\n"),
      sections: [
        { title: t("Recently Played", "\u6700\u8FD1\u64AD\u653E"), albums: list(recentAlbums.albumList2?.album).map(toAlbum) },
        { title: t("Most Played", "\u6700\u591A\u64AD\u653E"), albums: list(frequentAlbums.albumList2?.album).map(toAlbum) },
        { title: t("Liked Songs", "\u559C\u6B22\u7684\u97F3\u4E50"), tracks: list(st.song).slice(0, 20).map(toTrack) },
        { title: t("Favorite Albums", "\u559C\u6B22\u7684\u4E13\u8F91"), albums: list(st.album).slice(0, 20).map(toAlbum) },
        { title: t("Favorite Artists", "\u559C\u6B22\u7684\u827A\u4EBA"), artists: list(st.artist).slice(0, 20).map(toArtist), morePage: "liked-artists" },
        { title: t("My Playlists", "\u6211\u7684\u6B4C\u5355"), playlists: allPlaylists.filter((p) => p.mine) }
      ]
    };
  }
  const err = new Error(t("Page not found.", "\u9875\u9762\u4E0D\u5B58\u5728\u3002"));
  err.code = "unavailable";
  throw err;
}
function tracksPage(title, res, basePage, offset = 0) {
  if (!res) {
    return {
      title,
      sections: [{ empty: t("This view requires username and password sign-in on Navidrome.", "\u6B64\u5217\u8868\u9700\u8981\u4F7F\u7528\u8D26\u53F7\u5BC6\u7801\u767B\u5F55 Navidrome \u540E\u67E5\u770B\u3002") }]
    };
  }
  const links = pageLinks(offset, res.more, basePage);
  const subParts = [];
  if (res.total !== void 0) subParts.push(`${t("Total", "\u5171")} ${res.total} ${t("tracks", "\u9996")}`);
  if (offset) subParts.push(`${t("Page", "\u7B2C")} ${Math.floor(offset / PAGE_SIZE) + 1} ${t("page", "\u9875")}`);
  return {
    title,
    subtitle: subParts.join(" \xB7 "),
    sections: [
      { tracks: res.tracks, empty: t("No tracks found.", "\u6CA1\u6709\u627E\u5230\u6B4C\u66F2\u3002") },
      ...links.length ? [{ links }] : []
    ]
  };
}
function album({ id }) {
  return cached(`album:${id}`, 120 * 1e3, async () => {
    const d = await request("getAlbum", { id });
    const al = d.album;
    if (!al) {
      const err = new Error(t("Album not found.", "\u4E13\u8F91\u4E0D\u5B58\u5728\u3002"));
      err.code = "unavailable";
      throw err;
    }
    const songs = list(al.song);
    return {
      album: toAlbum(al),
      tracks: songs.sort((a, b) => (Number(a.discNumber) || 1) - (Number(b.discNumber) || 1) || (Number(a.track) || 0) - (Number(b.track) || 0)).map(toTrack)
    };
  });
}
async function artistTopTracks(artistId, artistName, limit = 30) {
  const name = artistName || await request("getArtist", { id: artistId }).then((r) => r.artist?.name).catch(() => "");
  const top = await optionalRequest("getTopSongs", { artist: name, count: limit });
  const topSongs = list(top?.topSongs?.song);
  if (topSongs.length) return topSongs.slice(0, limit).map(toTrack);
  const d = await request("getArtist", { id: artistId });
  const albums = list(d.artist?.album).slice(0, 5);
  const pages = await Promise.all(albums.map((a) => request("getAlbum", { id: a.id }, { timeoutMs: 6e3 }).catch(() => null)));
  const tracks = pages.flatMap((p) => list(p?.album?.song));
  const seen = /* @__PURE__ */ new Set();
  const out = [];
  for (const s of tracks) {
    if (!seen.has(String(s.id))) {
      seen.add(String(s.id));
      out.push(toTrack(s));
    }
    if (out.length >= limit) break;
  }
  return out;
}
function artist({ id }) {
  return cached(`artist:${id}`, 120 * 1e3, async () => {
    const [d, starred] = await Promise.all([
      request("getArtist", { id }),
      request("getStarred2").catch(() => null)
    ]);
    const ar = d.artist;
    if (!ar) {
      const err = new Error(t("Artist not found.", "\u827A\u4EBA\u4E0D\u5B58\u5728\u3002"));
      err.code = "unavailable";
      throw err;
    }
    const likedArtists = list(starred?.starred2?.artist).map((a) => String(a.id));
    const artistObj = toArtist({ id: ar.id, name: ar.name, starred: ar.starred || likedArtists.includes(String(id)), imageAbsent: true });
    if (list(ar.album)[0]?.coverArt) {
      artistObj.imageUrl = coverUrl(list(ar.album)[0].coverArt);
    }
    const tracks = await artistTopTracks(id, ar.name, 30);
    const albums = list(ar.album).map(toAlbum).sort((a, b) => String(b.released || "").localeCompare(String(a.released || ""))).slice(0, 60);
    return { artist: artistObj, tracks, albums };
  });
}

// src/search.js
async function search({ query = "", kind = "tracks", offset = 0 } = {}) {
  const q = String(query || "").trim();
  const start = Math.max(0, Number(offset) || 0);
  if (!q) {
    const key = ["tracks", "albums", "artists", "playlists"].includes(kind) ? kind : "tracks";
    return { [key]: [], more: false };
  }
  if (kind === "playlists") {
    const all = await fetchPlaylists();
    const ql = q.toLowerCase();
    const matches = all.filter(
      (p) => (p.name || "").toLowerCase().includes(ql) || (p.owner || "").toLowerCase().includes(ql) || (p.description || "").toLowerCase().includes(ql)
    );
    return { playlists: matches.slice(start, start + PAGE_SIZE), more: start + PAGE_SIZE < matches.length };
  }
  const spec = {
    tracks: { countKey: "songCount", offsetKey: "songOffset", field: "song", convert: toTrack },
    albums: { countKey: "albumCount", offsetKey: "albumOffset", field: "album", convert: toAlbum },
    artists: { countKey: "artistCount", offsetKey: "artistOffset", field: "artist", convert: toArtist }
  }[kind];
  if (!spec) return { [kind || "tracks"]: [], more: false };
  const params = { query: q, songCount: 0, albumCount: 0, artistCount: 0 };
  params[spec.countKey] = PAGE_SIZE + 1;
  params[spec.offsetKey] = start;
  const res = await request("search3", params);
  const items = list(res.searchResult3?.[spec.field]);
  return {
    [kind]: items.slice(0, PAGE_SIZE).map(spec.convert),
    more: items.length > PAGE_SIZE
  };
}
async function suggest({ query = "" } = {}) {
  const q = String(query || "").trim();
  if (!q) return [];
  const res = await request("search3", { query: q, songCount: 12, albumCount: 6, artistCount: 6 }).catch(() => null);
  if (!res) return [];
  const r = res.searchResult3 || {};
  const names = [
    ...list(r.song).map((s) => s.title),
    ...list(r.album).map((a) => a.name),
    ...list(r.artist).map((a) => a.name)
  ].filter(Boolean);
  return [...new Set(names)].slice(0, 10);
}

// src/lyrics.js
function parseClock(value) {
  const m = /^(\d+):(\d{1,2})(?:[.:](\d{1,3}))?$/.exec(String(value || "").trim());
  if (!m) return null;
  const min = Number(m[1]);
  const sec = Number(m[2]);
  let ms = m[3] || "0";
  if (ms.length === 1) ms += "00";
  else if (ms.length === 2) ms += "0";
  return min * 6e4 + sec * 1e3 + Number(ms.slice(0, 3));
}
function parseEnhancedLine(value) {
  const text = String(value || "");
  const words = [];
  if (/<\d+:\d{1,2}(?:[.:]\d+)?>/.test(text)) {
    const tokens = text.split(/(<\d+:\d{1,2}(?:[.:]\d+)?>)/);
    let currentStart = null;
    let acc = "";
    const flush = (nextStart) => {
      if (currentStart !== null && acc) {
        words.push({ start: currentStart, end: nextStart || currentStart + 500, text: acc });
      }
      acc = "";
    };
    for (const tok of tokens) {
      if (!tok) continue;
      if (tok.startsWith("<") && tok.endsWith(">")) {
        const ts = parseClock(tok.slice(1, -1));
        flush(ts);
        currentStart = ts;
      } else {
        acc += tok;
      }
    }
    flush(null);
    if (words.length > 1) {
      const cleanText = words.map((w) => w.text).join("").replace(/\s+/g, " ").trim();
      return { words, cleanText };
    }
  }
  return null;
}
function structuredToLines(items) {
  const arr = list(items);
  const primary = arr.find((x) => x.kind === "main") || arr[0];
  if (!primary || !list(primary.line).length) return null;
  if (primary.synced === false) return null;
  const rows = list(primary.line);
  const lines = [];
  let hasWordTiming = false;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const nextStart = rows[i + 1] ? Number(rows[i + 1].start) : void 0;
    if (row.start === void 0 || row.start === null) continue;
    const start = Math.round(Number(row.start));
    let line = { start, text: String(row.value || "").trim(), end: nextStart !== void 0 ? nextStart : start + 4e3 };
    if (row.value && /<[\d:.]+>/.test(String(row.value))) {
      const parsed = parseEnhancedLine(String(row.value));
      if (parsed) {
        line.text = parsed.cleanText || line.text;
        line.words = parsed.words.map((w) => ({ ...w, start: w.start, end: w.end > w.start ? w.end : w.start + 300 }));
        hasWordTiming = true;
      }
    }
    if (!line.words && Array.isArray(row.words) && row.words.length) {
      line.words = row.words.map((w) => ({ start: Math.round(Number(w.start) || start), end: Math.round(Number(w.end) || start + 500), text: String(w.value || w.text || "") }));
      hasWordTiming = true;
    }
    if (line.text) lines.push(line);
  }
  return lines.length ? { lines, primary, rest: arr.filter((x) => x !== primary), hasWordTiming } : null;
}
function lrcTime(ms) {
  const totalCs = Math.max(0, Math.round(ms / 10));
  const min = Math.floor(totalCs / 6e3);
  const sec = Math.floor(totalCs % 6e3 / 100);
  const cs = totalCs % 100;
  return `[${String(min).padStart(2, "0")}:${String(sec).padStart(2, "0")}.${String(cs).padStart(2, "0")}]`;
}
function pairTranslations(base, otherItems, separator) {
  const others = list(otherItems).filter((o) => o !== base.primary && o.synced !== false && list(o.line).length);
  if (base.rest && base.rest.length) others.unshift(...base.rest);
  const transLines = [];
  if (others.length) {
    const cand = others.map((o) => list(o.line).filter((l) => l.start !== void 0 && String(l.value || "").trim()));
    for (const line of base.lines) {
      let bestText = "";
      for (const rows of cand) {
        const hit = rows.find((r) => Math.abs(Number(r.start) - line.start) < 450);
        if (hit) {
          bestText = String(hit.value).trim();
          break;
        }
      }
      if (bestText) transLines.push({ start: line.start, text: bestText });
    }
  }
  if (base.lines.length && transLines.length >= Math.min(3, base.lines.length)) {
    for (const line of base.lines) {
      const tHit = transLines.find((tl) => Math.abs(tl.start - line.start) < 450);
      if (tHit && tHit.text !== line.text) line.translation = tHit.text;
    }
  }
  const processed = applySeparatorToLines(base.lines, separator);
  const cleanLines = processed.map(({ end, ...rest }) => rest);
  return { lines: cleanLines };
}
function applySeparatorToLines(lines, separator) {
  if (!separator) return lines;
  return lines.map((line) => {
    if (line.translation) return line;
    const idx = String(line.text || "").indexOf(separator);
    if (idx <= 0) return line;
    const orig = line.text.slice(0, idx).trim();
    const trans = line.text.slice(idx + separator.length).trim();
    if (!orig || !trans) return line;
    const next = { ...line, text: orig, translation: trans };
    if (next.words && next.words.map((w) => w.text).join("").replace(/\s+/g, " ").trim() !== orig) {
      delete next.words;
    }
    return next;
  });
}
function lrcLinesFromText(lrc) {
  const out = [];
  for (const row of String(lrc || "").split(/\r?\n/)) {
    const m = /^\s*((?:\[\d+:\d{1,2}(?:[.:]\d+)?\])+)\s*(.*)$/.exec(row);
    if (!m) continue;
    const stamps = [...m[1].matchAll(/\[(\d+:\d{1,2}(?:[.:]\d+)?)\]/g)].map((x) => parseClock(x[1])).filter((x) => x !== null);
    const text = m[2].trim();
    for (const s of stamps) out.push({ start: s, text });
  }
  out.sort((a, b) => a.start - b.start);
  for (let i = 0; i < out.length; i++) {
    out[i].end = out[i + 1] ? out[i + 1].start : out[i].start + 4e3;
  }
  return out;
}
function mergeLrcAndTranslation(lrcText, transText, separator) {
  const orig = lrcLinesFromText(lrcText);
  const trans = lrcLinesFromText(transText);
  if (!orig.length) return { lrc: lrcText };
  for (const line of orig) {
    const hit = trans.find((tl) => Math.abs(tl.start - line.start) < 450);
    if (hit && hit.text !== line.text) line.translation = hit.text;
  }
  const processed = applySeparatorToLines(orig, separator);
  if (processed.some((l) => l.translation)) {
    return { lines: processed.map(({ end, ...rest }) => rest) };
  }
  return { lrc: lrcText };
}
function applySeparatorToLrc(lrc, separator) {
  if (!separator || !lrc) return { lrc };
  const translations = [];
  const body = lrc.split("\n").map((line) => {
    const m = /^(\s*(?:\[\d+:\d+(?:[.:]\d+)?\])+)(.*)$/.exec(line);
    if (!m) return line;
    const text = m[2];
    const idx = text.indexOf(separator);
    if (idx <= 0) return line;
    const orig = text.slice(0, idx).trim();
    const trans = text.slice(idx + separator.length).trim();
    if (!orig || !trans) return line;
    translations.push(`${m[1]}${trans}`);
    return `${m[1]}${orig}`;
  }).join("\n");
  return translations.length ? { lrc: body, translation: translations.join("\n") } : { lrc };
}
async function externalLyrics(song) {
  if (!externalLyricsEnabled()) return null;
  try {
    const u = new URL("https://lrclib.net/api/get");
    u.searchParams.set("track_name", song.title || "");
    u.searchParams.set("artist_name", song.artist || "");
    if (song.album) u.searchParams.set("album_name", song.album);
    if (song.duration) u.searchParams.set("duration", String(Math.round(Number(song.duration))));
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8e3);
    try {
      const res = await fetch(u.toString(), { signal: controller.signal });
      clearTimeout(timer);
      if (!res.ok) return null;
      const data = await res.json();
      if (!data) return null;
      if (data.syncedLyrics) {
        return mergeLrcAndTranslation(data.syncedLyrics, "", "");
      }
      if (data.plainLyrics) {
        return { lrc: data.plainLyrics };
      }
    } finally {
      clearTimeout(timer);
    }
  } catch {
  }
  return null;
}
async function lyrics({ id }) {
  const sep = "";
  try {
    const data = await optionalRequest("getLyricsBySongId", { id, enhanced: true });
    const structured = data?.lyricsList?.structuredLyrics;
    const parsed = structuredToLines(structured);
    if (parsed && parsed.lines.length) {
      return pairTranslations(parsed, list(structured), sep);
    }
    const arr = list(structured);
    const plain = arr.find((x) => list(x.line).some((l) => String(l.value || "").trim()));
    if (plain) {
      const rawLrc = list(plain.line).map((l) => l.start !== void 0 ? `${lrcTime(Number(l.start))}${l.value || ""}` : String(l.value || "")).join("\n");
      const others = arr.filter((x) => x !== plain).map((x) => list(x.line).map((l) => l.start !== void 0 ? `${lrcTime(Number(l.start))}${l.value || ""}` : String(l.value || "")).join("\n")).filter(Boolean);
      if (others.length) return mergeLrcAndTranslation(rawLrc, others[0], sep);
      return applySeparatorToLrc(rawLrc, sep);
    }
  } catch (err) {
    if (err?.code === "setup") throw err;
  }
  const songRes = await request("getSong", { id }).catch(() => null);
  const song = songRes?.song;
  if (!song) return { lrc: "" };
  try {
    const legacy = await request("getLyrics", { artist: song.artist || "", title: song.title || "" });
    const value = legacy.lyrics?.value || "";
    if (value.trim()) return applySeparatorToLrc(value, sep);
  } catch {
  }
  const ext = await externalLyrics(song);
  if (ext) return ext;
  return { lrc: "" };
}

// src/stream.js
function normalizeQuality(q) {
  const s = String(q || "").toLowerCase();
  if (s === "lossless" || s === "hires") return "lossless";
  if (s === "high" || s === "higher" || s === "exhigh") return "high";
  return "standard";
}
function streamTypeForSuffix(suffix) {
  const s = String(suffix || "").toLowerCase().replace(/^\./, "");
  const map = {
    mp3: { type: "mp3", nativeLossless: false, supported: true },
    flac: { type: "flac", nativeLossless: true, supported: true },
    ogg: { type: "ogg", nativeLossless: false, supported: true },
    oga: { type: "ogg", nativeLossless: false, supported: true },
    opus: { type: "ogg", nativeLossless: false, supported: true },
    wav: { type: "wav", nativeLossless: true, supported: true },
    m4a: { type: "m4a", nativeLossless: true, supported: true },
    mp4: { type: "m4a", nativeLossless: true, supported: true },
    aac: { type: "aac", nativeLossless: false, supported: true }
  };
  if (map[s]) return map[s];
  return { type: "mp3", nativeLossless: false, supported: false };
}
function parseReplayGain(song) {
  const rg = song.replayGain || {};
  let gain = 0;
  let peak = 0;
  if (rg.trackGain !== void 0 && rg.trackGain !== null && rg.trackGain !== "") {
    const num = parseFloat(String(rg.trackGain).replace(/dB/gi, "").trim());
    if (!Number.isNaN(num)) gain = num;
  }
  if (rg.trackPeak !== void 0 && rg.trackPeak !== null && rg.trackPeak !== "") {
    const num = parseFloat(String(rg.trackPeak));
    if (!Number.isNaN(num)) peak = num;
  }
  return { gain, peak };
}
async function stream({ id, quality = "high" }) {
  const songRes = await request("getSong", { id }).catch(() => null);
  const song = songRes?.song;
  if (!song || song.missing) {
    throw fail("unavailable", t("This song is unavailable on Navidrome.", "\u8BE5\u6B4C\u66F2\u5728 Navidrome \u4E0A\u4E0D\u53EF\u7528\u3002"));
  }
  const q = normalizeQuality(quality);
  const info = streamTypeForSuffix(song.suffix);
  const rg = parseReplayGain(song);
  if (q === "lossless") {
    if (info.nativeLossless || info.supported) {
      return {
        url: buildUrl("stream", { id, format: "raw" }),
        type: info.type,
        quality: info.nativeLossless ? "lossless" : "high",
        bitRate: Number(song.bitRate) || void 0,
        size: Number(song.size) || void 0,
        gain: rg.gain || void 0,
        peak: rg.peak || void 0
      };
    }
    return {
      url: buildUrl("stream", { id, format: "flac" }),
      type: "flac",
      quality: "lossless"
    };
  }
  const maxBitRate = q === "standard" ? 128 : 320;
  if (song.suffix === "mp3" && song.bitRate && Number(song.bitRate) <= maxBitRate) {
    return {
      url: buildUrl("stream", { id, format: "raw" }),
      type: "mp3",
      quality: q === "standard" ? "standard" : "high",
      bitRate: Number(song.bitRate),
      size: Number(song.size) || void 0,
      gain: rg.gain || void 0,
      peak: rg.peak || void 0
    };
  }
  return {
    url: buildUrl("stream", { id, format: "mp3", maxBitRate }),
    type: "mp3",
    quality: q === "standard" ? "standard" : "high",
    bitRate: maxBitRate
  };
}

// src/index.js
function publicAccount(a) {
  if (!a) return null;
  return { id: a.id, name: a.name, ...a.imageUrl ? { imageUrl: a.imageUrl } : {}, page: "me" };
}
async function signIn() {
  const res = await request("ping");
  if (res.status !== "ok") throw fail("setup", t("Connection to Navidrome failed.", "\u8FDE\u63A5 Navidrome \u5931\u8D25\u3002"));
  const cfg = getConfig();
  const name = cfg.username || t("Navidrome User", "Navidrome \u7528\u6237");
  const acc = {
    id: name,
    name,
    server: cfg.server,
    page: "me"
  };
  if (cfg.username) acc.imageUrl = avatarUrl(cfg.username, 200);
  host.storage.set("account", acc);
  host.storage.remove("signedOut");
  return publicAccount(acc);
}
var autoLoginAt = 0;
async function account() {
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
  if (host.storage.get("signedOut")) return null;
  const now = Date.now();
  if (now - autoLoginAt < 5e3) return null;
  autoLoginAt = now;
  try {
    await request("ping", {}, { timeoutMs: 8e3 });
  } catch {
    return null;
  }
  const name = cfg.username || "Navidrome";
  const acc = { id: name, name, server: cfg.server };
  if (cfg.username) acc.imageUrl = avatarUrl(cfg.username, 200);
  host.storage.set("account", acc);
  return publicAccount(acc);
}
function signOut() {
  host.storage.remove("account");
  host.storage.set("signedOut", true);
  invalidate("");
}
function setSetting({ key } = {}) {
  if (["server", "username", "password"].includes(key)) {
    invalidate("");
    host.storage.remove("account");
    host.storage.remove("signedOut");
    autoLoginAt = 0;
  } else {
    invalidate(key);
  }
}
export {
  account,
  addToPlaylist,
  album,
  artist,
  browse,
  createPlaylist,
  deletePlaylist,
  followArtist,
  home,
  isLiked,
  like,
  liked,
  lyrics,
  movePlaylistTrack,
  played,
  getPlaylist as playlist,
  getPlaylists as playlists,
  recent,
  removeFromPlaylist,
  renamePlaylist,
  saveAlbum,
  savedAlbums,
  search,
  setSetting,
  signIn,
  signOut,
  stream,
  suggest
};
