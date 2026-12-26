// Navidrome Plus for MyGo Music — bundled from src/ by scripts/build.mjs. Do not edit index.js directly.


// src/config.js
var CLIENT_NAME = "mygo-music-navidrome-plus";
var API_VERSION = "1.16.1";
var PAGE_SIZE = 50;
var LIKED_PLAYLIST_ID = "navidrome-plus:liked";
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
  const apiKey = setting("apiKey").trim();
  const authMode = setting("authMode", "auto");
  if (authMode === "apiKey" && !apiKey) {
    throw fail("setup", t("Enter an API key or switch sign-in method to password/token.", "\u8BF7\u586B\u5199 API Key\uFF0C\u6216\u5C06\u8BA4\u8BC1\u65B9\u5F0F\u6539\u4E3A\u4EE4\u724C/\u5BC6\u7801\u3002"));
  }
  if (!username && authMode !== "apiKey") {
    throw fail("setup", t("Enter your username in plugin settings.", "\u8BF7\u5728\u63D2\u4EF6\u8BBE\u7F6E\u4E2D\u586B\u5199\u7528\u6237\u540D\u3002"));
  }
  if (authMode !== "apiKey" && !apiKey && !password) {
    throw fail("setup", t("Enter your password or API key in plugin settings.", "\u8BF7\u5728\u63D2\u4EF6\u8BBE\u7F6E\u4E2D\u586B\u5199\u5BC6\u7801\u6216 API Key\u3002"));
  }
  if ((authMode === "auto" || authMode === "apiKey") && apiKey) {
    return { server, username, password, apiKey, mode: "apiKey" };
  }
  const mode = authMode === "password" ? "password" : "token";
  return { server, username, password, apiKey, mode };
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
function withStarredCache(force = false) {
  return request("getStarred2").then((d) => d.starred2 || {});
}

// src/mappers.js
function configSafe() {
  try {
    return getConfig();
  } catch {
    return null;
  }
}
function toArtist(a) {
  if (!a) return { id: "", name: "" };
  const coverId = a.coverArt || (a.id && !a.imageAbsent && a.imageUrl !== null ? `ar-${a.id}` : "");
  const out = {
    id: String(a.id || ""),
    name: a.name || a.artist || ""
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
function toAlbum(a) {
  if (!a) return { id: "", name: "" };
  const artists = list(a.artists).length ? list(a.artists).map(toArtist) : a.artist ? [{ id: String(a.artistId || ""), name: a.artist }] : [];
  const out = {
    id: String(a.id || ""),
    name: a.name || a.title || "",
    artists
  };
  if (a.coverArt) out.imageUrl = coverUrl(a.coverArt);
  if (a.year) out.released = a.releaseDate ? String(a.releaseDate).slice(0, 10) : String(a.year);
  else if (a.releaseDate) out.released = String(a.releaseDate).slice(0, 10);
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
    id: String(s.id),
    name: s.title || s.name || "",
    artists: mapArtists(s),
    album: album2,
    duration: Math.round((Number(s.duration) || 0) * 1e3)
  };
  const cfg = configSafe();
  if (cfg) out.url = `${cfg.server}/app/#/song/${encodeURIComponent(String(s.id))}/show`;
  if (s.missing || s.unavailable) out.unavailable = true;
  return out;
}
function toPlaylist(p, currentUsername2 = "") {
  const mine = Boolean(p.owner) && p.owner === currentUsername2;
  const out = {
    id: String(p.id),
    name: p.name || "",
    owner: p.owner || currentUsername2 || "",
    trackCount: Number(p.songCount) || 0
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

// src/radio.js
var RADIO_SHUFFLE = "navidrome-plus:radio:shuffle";
var RADIO_STARRED = "navidrome-plus:radio:starred";
var RADIO_DAILY = "navidrome-plus:radio:daily";
var PREFIX = "navidrome-plus:radio:";
var INTERENT_PREFIX = `${PREFIX}internet:`;
var ARTIST_PREFIX = `${PREFIX}artist:`;
var GENRE_PREFIX = `${PREFIX}genre:`;
var TRACK_PREFIX = `${PREFIX}track:`;
var encodePart = (v) => encodeURIComponent(String(v));
function genreRadioId(genre) {
  return `${GENRE_PREFIX}${encodePart(genre)}`;
}
function dedupeTracks(tracks, limit = 50) {
  const seen = /* @__PURE__ */ new Set();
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
async function stations() {
  const radios = await optionalRequest("getInternetRadioStations");
  const net = list(radios?.internetRadioStations?.internetRadioStation).filter((r) => r.streamUrl).map((r) => ({
    id: `${INTERENT_PREFIX}${encodePart(r.id)}`,
    name: r.name || t("Radio", "\u7F51\u7EDC\u7535\u53F0"),
    description: r.homePageUrl || r.streamUrl || "",
    imageUrl: r.imageUrl || void 0
  }));
  return [
    { id: RADIO_DAILY, name: t("Daily Mix", "\u6BCF\u65E5\u63A8\u8350"), description: t("A fresh mix from your library and favourites", "\u6839\u636E\u66F2\u5E93\u4E0E\u6536\u85CF\u4E3A\u4F60\u6BCF\u65E5\u6DF7\u97F3\u63A8\u8350") },
    { id: RADIO_SHUFFLE, name: t("Library Radio", "\u66F2\u5E93\u6F2B\u6E38\u7535\u53F0"), description: t("Endless shuffle from your whole library, avoiding recent repeats", "\u5168\u66F2\u5E93\u968F\u673A\u64AD\u653E\u5E76\u5C3D\u91CF\u907F\u514D\u91CD\u590D") },
    { id: RADIO_STARRED, name: t("Favourites Radio", "\u6536\u85CF\u6B4C\u66F2\u7535\u53F0"), description: t("Your liked songs mixed with similar tracks", "\u4F60\u7684\u6536\u85CF\u6B4C\u66F2\u6DF7\u5408\u76F8\u4F3C\u63A8\u8350") },
    ...net
  ];
}
function internetId(id) {
  const s = String(id || "");
  if (!s.startsWith(INTERENT_PREFIX)) return null;
  try {
    return decodeURIComponent(s.slice(INTERENT_PREFIX.length));
  } catch {
    return s.slice(INTERENT_PREFIX.length);
  }
}
function findInternetStation(id) {
  return optionalRequest("getInternetRadioStations").then((r) => {
    const target = internetId(id);
    return list(r?.internetRadioStations?.internetRadioStation).find((x) => String(x.id) === String(target));
  });
}
async function stationNext({ id } = {}) {
  if (id === RADIO_SHUFFLE) {
    const res = await request("getRandomSongs", { size: 100 });
    const songs = list(res.randomSongs?.song);
    let recent2 = [];
    try {
      recent2 = host.storage.get("radioRecent") || [];
    } catch {
      recent2 = [];
    }
    let picked = songs.filter((s2) => !recent2.includes(String(s2.id)));
    if (picked.length < 10) {
      picked = songs;
      recent2 = [];
    }
    const tracks = dedupeTracks(shuffleArray(picked), 20);
    const nextRecent = [...recent2, ...tracks.map((tr) => tr.id)].slice(-300);
    try {
      host.storage.set("radioRecent", nextRecent);
    } catch {
    }
    return tracks;
  }
  if (id === RADIO_STARRED) {
    const starred = (await request("getStarred2")).starred2 || {};
    const likedSongs = list(starred.song);
    if (!likedSongs.length) return stationNext({ id: RADIO_SHUFFLE });
    const seeds = shuffleArray(likedSongs).slice(0, 4);
    const similars = await Promise.all(seeds.map(
      (s2) => optionalRequest("getSimilarSongs2", { id: s2.id, count: 40 }).then((r) => list(r?.similarSongs2?.song))
    ));
    const merged = shuffleArray([...seeds, ...similars.flat()]);
    return dedupeTracks(merged, 30);
  }
  if (id === RADIO_DAILY) {
    const daySeed = Math.floor(Date.now() / 864e5);
    const starred = (await request("getStarred2")).starred2 || {};
    const [rand1, rand2] = await Promise.all([
      request("getRandomSongs", { size: 60 }),
      optionalRequest("getSimilarSongs2", { id: starred.song?.[daySeed % (starred.song?.length || 1)]?.id || "", count: 30 })
    ]);
    return dedupeTracks(shuffleArray([
      ...list(starred.song).slice(daySeed % 10).slice(0, 20),
      ...list(rand1?.randomSongs?.song),
      ...list(rand2?.similarSongs2?.song)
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
      Promise.all(similarArtists.slice(0, 3).map(
        (a) => optionalRequest("getTopSongs", { artist: a.name, count: 10 }).then((r) => list(r?.topSongs?.song))
      ))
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
    const d = await request("getArtist", { id: artistId });
    const firstAlbums = list(d.artist?.album).slice(0, 4);
    const albumPages = await Promise.all(firstAlbums.map((a) => request("getAlbum", { id: a.id }).catch(() => null)));
    return dedupeTracks(albumPages.flatMap((p) => list(p?.album?.song)), 30);
  }
  if (s.startsWith(GENRE_PREFIX)) {
    const genre = decodeURIComponent(s.slice(GENRE_PREFIX.length));
    const d = await request("getSongsByGenre", { genre, count: 80, offset: Math.floor(Math.random() * 5) * 20 });
    return dedupeTracks(shuffleArray(list(d.songsByGenre?.song)), 30);
  }
  if (s.startsWith(TRACK_PREFIX)) {
    const trackId = decodeURIComponent(s.slice(TRACK_PREFIX.length));
    const sim = await optionalRequest("getSimilarSongs2", { id: trackId, count: 40 });
    return dedupeTracks(list(sim?.similarSongs2?.song), 30);
  }
  if (internetId(s) !== null) {
    const st = await findInternetStation(s);
    if (!st) return [];
    return [{ id: String(s), name: st.name || "Radio", artists: [], album: { id: String(s), name: t("Radio", "\u7F51\u7EDC\u7535\u53F0") }, duration: 0 }];
  }
  return stationNext({ id: RADIO_SHUFFLE });
}
async function streamForStation({ id }) {
  const s = String(id || "");
  if (internetId(s) !== null) {
    const st = await findInternetStation(s);
    if (!st || !st.streamUrl) return null;
    return st;
  }
  return null;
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
async function fetchPlaylists() {
  const me = await currentUsername();
  const data = await request("getPlaylists");
  const all = list(data.playlists?.playlist).map((p) => toPlaylist(p, me));
  return all;
}
async function fetchPlaylistEntries(id) {
  const data = await request("getPlaylist", { id });
  const p = data.playlist;
  if (!p) throw fail("unavailable", t("Playlist not found or inaccessible.", "\u6B4C\u5355\u4E0D\u5B58\u5728\u6216\u65E0\u6743\u8BBF\u95EE\u3002"));
  const me = await currentUsername();
  return { meta: toPlaylist(p, me), songs: list(p.entry) };
}
async function getPlaylists() {
  const all = await fetchPlaylists();
  return [
    {
      id: LIKED_PLAYLIST_ID,
      name: t("Liked Songs", "\u559C\u6B22\u7684\u97F3\u4E50"),
      owner: await currentUsername(),
      mine: true,
      saved: true,
      fixed: true
    },
    ...all
  ];
}
async function getPlaylist({ id }) {
  if (id === LIKED_PLAYLIST_ID) {
    const me = await currentUsername();
    const starred = await withStarredCache(true);
    const tracks = list(starred.song).map(toTrack);
    return {
      id: LIKED_PLAYLIST_ID,
      name: t("Liked Songs", "\u559C\u6B22\u7684\u97F3\u4E50"),
      owner: me,
      trackCount: tracks.length,
      mine: true,
      saved: true,
      fixed: true,
      tracks
    };
  }
  const { meta, songs } = await fetchPlaylistEntries(id);
  return { ...meta, trackCount: songs.length, tracks: songs.map(toTrack) };
}
async function createPlaylist({ name }) {
  const clean = String(name || "").trim() || t("New Playlist", "\u65B0\u5EFA\u6B4C\u5355");
  const res = await request("createPlaylist", { name: clean });
  invalidate("playlists");
  if (res.playlist) {
    const me = await currentUsername();
    return toPlaylist(res.playlist, me);
  }
  const all = await fetchPlaylists();
  const found = all.find((p) => p.name === clean && p.mine);
  return found || { id: "", name: clean, mine: true, saved: true, trackCount: 0 };
}
async function renamePlaylist({ id, name }) {
  if (id === LIKED_PLAYLIST_ID) throw fail("unavailable", t("Liked Songs cannot be renamed.", "\u300C\u559C\u6B22\u7684\u97F3\u4E50\u300D\u4E0D\u652F\u6301\u91CD\u547D\u540D\u3002"));
  await request("updatePlaylist", { playlistId: id, name: String(name || "").trim() });
}
async function deletePlaylist({ id }) {
  if (id === LIKED_PLAYLIST_ID) throw fail("unavailable", t("Liked Songs cannot be deleted.", "\u300C\u559C\u6B22\u7684\u97F3\u4E50\u300D\u4E0D\u652F\u6301\u5220\u9664\u3002"));
  await request("deletePlaylist", { id });
}
async function savePlaylist({ id, on }) {
  if (id === LIKED_PLAYLIST_ID) return;
}
async function addToPlaylist({ id, trackIds }) {
  if (id === LIKED_PLAYLIST_ID) {
    for (const tid of list(trackIds)) await like({ id: tid, on: true });
    return;
  }
  const ids = list(trackIds).map(String).filter(Boolean);
  for (let i = 0; i < ids.length; i += 200) {
    await request("updatePlaylist", { playlistId: id, songIdToAdd: ids.slice(i, i + 200) });
  }
}
async function removeFromPlaylist({ id, trackIds }) {
  if (id === LIKED_PLAYLIST_ID) {
    for (const tid of list(trackIds)) await like({ id: tid, on: false });
    return;
  }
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
}
async function starredData(force = false) {
  return withStarredCache(force);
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
async function like({ id, on }) {
  await request(on ? "star" : "unstar", { id });
}
async function saveAlbum({ id, on }) {
  await request(on ? "star" : "unstar", { albumId: id });
}
async function followArtist({ id, on }) {
  await request(on ? "star" : "unstar", { artistId: id });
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

// src/browse.js
var ALBUM_SORTS = [
  { key: "newest", label: () => t("Recently Added", "\u6700\u8FD1\u6DFB\u52A0") },
  { key: "recent", label: () => t("Recently Played", "\u6700\u8FD1\u64AD\u653E") },
  { key: "frequent", label: () => t("Most Played", "\u6700\u591A\u64AD\u653E") },
  { key: "alphabeticalByName", label: () => t("Name", "\u6309\u540D\u79F0") },
  { key: "random", label: () => t("Random", "\u968F\u673A\u53D1\u73B0") },
  { key: "starred", label: () => t("Favorites", "\u6211\u559C\u6B22\u7684") }
];
function pageLinks(offset, hasMore, prefix, prevLabel = t("Previous", "\u4E0A\u4E00\u9875"), nextLabel = t("Next", "\u4E0B\u4E00\u9875")) {
  const links = [];
  if (offset > 0) {
    const prevOffset = Math.max(0, offset - PAGE_SIZE);
    links.push({ title: prevLabel, page: prevOffset === 0 ? prefix : `${prefix}:${prevOffset}` });
  }
  if (hasMore) {
    links.push({ title: nextLabel, page: `${prefix}:${offset + PAGE_SIZE}` });
  }
  return links;
}
async function home() {
  const [newest, recentAlbums, frequent, starred, random, allPlaylists, dailyTracks] = await Promise.all([
    request("getAlbumList2", { type: "newest", size: 18 }),
    request("getAlbumList2", { type: "recent", size: 18 }),
    request("getAlbumList2", { type: "frequent", size: 18 }),
    request("getAlbumList2", { type: "starred", size: 12 }),
    request("getAlbumList2", { type: "random", size: 18 }),
    fetchPlaylists(),
    dailyPicksTracks(20)
  ]);
  const favAlbums = list(starred.albumList2?.album).map(toAlbum);
  const myPlaylists = allPlaylists.filter((p) => p.mine).slice(0, 12);
  const sections = [];
  if (dailyTracks.length) {
    sections.push({
      title: t("Daily Picks", "\u6BCF\u65E5\u63A8\u8350"),
      pageTitle: t("Daily Picks", "\u6BCF\u65E5\u63A8\u8350"),
      subtitle: t("Picked from your favourites and library", "\u4ECE\u4F60\u7684\u559C\u597D\u4E0E\u66F2\u5E93\u4E2D\u7CBE\u9009"),
      tracks: dailyTracks,
      morePage: "daily"
    });
  }
  sections.push(
    { title: t("Recently Played", "\u6700\u8FD1\u64AD\u653E"), albums: list(recentAlbums.albumList2?.album).map(toAlbum), morePage: "albums:recent" },
    { title: t("Recently Added", "\u6700\u8FD1\u6DFB\u52A0"), albums: list(newest.albumList2?.album).map(toAlbum), morePage: "albums:newest" },
    { title: t("Most Played", "\u6700\u591A\u64AD\u653E"), albums: list(frequent.albumList2?.album).map(toAlbum), morePage: "albums:frequent" },
    { title: t("Random Discovery", "\u968F\u673A\u53D1\u73B0"), albums: list(random.albumList2?.album).map(toAlbum), morePage: "discover" },
    { title: t("Favorite Albums", "\u6211\u559C\u6B22\u7684\u4E13\u8F91"), albums: favAlbums },
    { title: t("My Playlists", "\u6211\u7684\u6B4C\u5355"), playlists: myPlaylists },
    {
      title: t("Explore", "\u63A2\u7D22\u97F3\u4E50\u5E93"),
      links: [
        { title: t("All Albums", "\u5168\u90E8\u4E13\u8F91"), subtitle: t("Browse sorted albums", "\u6309\u4E0D\u540C\u6392\u5E8F\u6D4F\u89C8\u4E13\u8F91"), page: "albums" },
        { title: t("Artists", "\u827A\u4EBA"), subtitle: t("All artists in your library", "\u6D4F\u89C8\u5E93\u5185\u5168\u90E8\u827A\u4EBA"), page: "artists" },
        { title: t("Genres", "\u6D41\u6D3E"), subtitle: t("Browse music by genre", "\u6309\u97F3\u4E50\u6D41\u6D3E\u6D4F\u89C8"), page: "genres" },
        { title: t("Decades", "\u5E74\u4EE3"), subtitle: t("From the 60s to today", "\u4ECE\u4E0A\u4E16\u7EAA 60 \u5E74\u4EE3\u5230\u5F53\u4EE3"), page: "decades" },
        { title: t("Playlists", "\u6B4C\u5355"), subtitle: t("All playlists on the server", "\u670D\u52A1\u5668\u4E0A\u7684\u6240\u6709\u6B4C\u5355"), page: "playlists-page" }
      ]
    }
  );
  return { title: t("Discover", "\u53D1\u73B0\u97F3\u4E50"), sections };
}
async function dailyPicksTracks(limit = 30) {
  try {
    const starred = (await request("getStarred2")).starred2 || {};
    const likedSongs = list(starred.song);
    const daySeed = Math.floor(Date.now() / 864e5);
    let similars = [];
    if (likedSongs.length) {
      const seed = likedSongs[daySeed % likedSongs.length];
      const sim = await optionalRequest("getSimilarSongs2", { id: seed.id, count: limit + 10 });
      similars = list(sim?.similarSongs2?.song);
    }
    const rand = await request("getRandomSongs", { size: 40 });
    const pool = [...similars, ...list(starred.song).slice(daySeed % 20, daySeed % 20 + 10), ...list(rand.randomSongs?.song)];
    const seen = /* @__PURE__ */ new Set();
    const out = [];
    for (const s of pool) {
      if (!s || !s.id || seen.has(String(s.id))) continue;
      seen.add(String(s.id));
      out.push(toTrack(s));
      if (out.length >= limit) break;
    }
    return out;
  } catch {
    return [];
  }
}
async function loadArtistsPage({ offset = 0, sort = "name" } = {}) {
  if (sort === "frequent" || sort === "random") {
    const type = sort === "frequent" ? "frequent" : "random";
    const albums = await request("getAlbumList2", { type, size: 100, offset });
    const seen = /* @__PURE__ */ new Set();
    const artists = [];
    for (const al of list(albums.albumList2?.album)) {
      for (const a of al.artists?.length ? al.artists : [{ id: al.artistId, name: al.artist }]) {
        if (a.id && !seen.has(String(a.id))) {
          seen.add(String(a.id));
          artists.push({ id: String(a.id), name: a.name });
        }
      }
    }
    return { artists, more: false };
  }
  const index = await cached("artists:index", 5 * 60 * 1e3, async () => {
    const d = await request("getArtists", {});
    const out = [];
    for (const idx of list(d.artists?.index)) {
      for (const ar of list(idx.artist)) out.push({ id: String(ar.id), name: ar.name, coverArt: ar.coverArt, imageAbsent: ar.imageAbsent, albumCount: ar.albumCount, starred: ar.starred });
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
async function browse({ page = "" } = {}) {
  if (!page) return home();
  if (page === "albums" || page.startsWith("albums:")) {
    const parts = page.split(":");
    let sort = "newest";
    let offset = 0;
    if (parts.length === 2) {
      const n = Number(parts[1]);
      if (Number.isInteger(n) && n >= 0) offset = n;
      else if (ALBUM_SORTS.some((s) => s.key === parts[1])) sort = parts[1];
    } else if (parts.length >= 3) {
      if (ALBUM_SORTS.some((s) => s.key === parts[1])) sort = parts[1];
      offset = Math.max(0, Number(parts[2]) || 0);
    }
    const sortMeta = ALBUM_SORTS.find((s) => s.key === sort) || ALBUM_SORTS[0];
    const params = { type: sort, size: PAGE_SIZE + 1, offset };
    if (sort === "byYear") {
      params.fromYear = 1900;
      params.toYear = 2100;
    }
    const d = await request("getAlbumList2", params);
    const items = list(d.albumList2?.album);
    const hasMore = items.length > PAGE_SIZE && sort !== "starred";
    const albums = items.slice(0, PAGE_SIZE).map(toAlbum);
    const sortLinks = ALBUM_SORTS.map((s) => ({ title: s.label(), page: s.key === "newest" ? "albums" : `albums:${s.key}` }));
    const links = pageLinks(offset, hasMore, sort === "newest" ? "albums" : `albums:${sort}`);
    return {
      title: t("Albums", "\u4E13\u8F91"),
      subtitle: `${sortMeta.label()}${offset ? ` \xB7 ${t("Page", "\u7B2C")} ${Math.floor(offset / PAGE_SIZE) + 1} ${t("page", "\u9875")}` : ""}`,
      sections: [
        { title: t("Sort", "\u6392\u5E8F\u65B9\u5F0F"), links: sortLinks },
        { albums, empty: t("No albums here.", "\u6682\u65E0\u4E13\u8F91\u3002") },
        ...links.length ? [{ links }] : []
      ]
    };
  }
  if (page === "daily") {
    return { title: t("Daily Picks", "\u6BCF\u65E5\u63A8\u8350"), sections: [{ tracks: await dailyPicksTracks(50), empty: t("No recommendations today.", "\u6682\u65E0\u63A8\u8350\u3002") }] };
  }
  if (page === "artists" || page.startsWith("artists:")) {
    const parts = page.split(":");
    let sort = "name";
    let offset = 0;
    if (parts[1]) {
      const n = Number(parts[1]);
      if (Number.isInteger(n) && n >= 0) offset = n;
      else sort = parts[1];
    }
    if (parts[2]) offset = Math.max(0, Number(parts[2]) || 0);
    const res = await loadArtistsPage({ offset, sort });
    const links = pageLinks(offset, res.more, "artists");
    return {
      title: t("Artists", "\u827A\u4EBA"),
      subtitle: `${t("Page", "\u7B2C")} ${Math.floor(offset / PAGE_SIZE) + 1} ${t("page", "\u9875")}${res.total ? ` \xB7 ${res.total} ${t("artists", "\u4F4D\u827A\u4EBA")}` : ""}`,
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
          page: `genre:${encodeURIComponent(g.value)}`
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
      request("getAlbumList2", { type: "byGenre", genre, size: 24, offset: 0 })
    ]);
    const listSongs = list(songs.songsByGenre?.song);
    const links = pageLinks(offset, listSongs.length > PAGE_SIZE, `genre:${parts[1]}`);
    return {
      title: genre,
      subtitle: t("Genre", "\u6D41\u6D3E"),
      sections: [
        { title: t("Albums", "\u4E13\u8F91"), albums: list(albums.albumList2?.album).map(toAlbum) },
        { title: t("Songs", "\u6B4C\u66F2"), tracks: listSongs.slice(0, PAGE_SIZE).map(toTrack), empty: t("No songs in this genre.", "\u8BE5\u6D41\u6D3E\u4E0B\u6682\u65E0\u6B4C\u66F2\u3002") },
        ...links.length ? [{ links }] : [],
        { links: [{ title: t("Play genre on radio", "\u6536\u542C\u8BE5\u6D41\u6D3E\u7535\u53F0"), page: `radio-info:${encodeURIComponent(genreRadioId(genre))}` }] }
      ]
    };
  }
  if (page === "decades") {
    const decades = [2020, 2010, 2e3, 1990, 1980, 1970, 1960];
    return {
      title: t("Decades", "\u5E74\u4EE3"),
      sections: [{
        links: decades.map((y) => ({ title: `${y}s`, subtitle: `${y} - ${y + 9}`, page: `decade:${y}` }))
      }]
    };
  }
  if (page.startsWith("decade:")) {
    const startYear = Number(page.split(":")[1]) || 2e3;
    const offset = Math.max(0, Number(page.split(":")[2]) || 0);
    const d = await request("getAlbumList2", { type: "byYear", fromYear: startYear, toYear: startYear + 9, size: PAGE_SIZE + 1, offset });
    const items = list(d.albumList2?.album);
    const links = pageLinks(offset, items.length > PAGE_SIZE, `decade:${startYear}`);
    return {
      title: `${startYear}s`,
      sections: [
        { albums: items.slice(0, PAGE_SIZE).map(toAlbum), empty: t("No albums from this decade.", "\u8BE5\u5E74\u4EE3\u6682\u65E0\u4E13\u8F91\u3002") },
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
  if (page === "discover") {
    const [randAlbums, randSongs] = await Promise.all([
      request("getAlbumList2", { type: "random", size: 30 }),
      request("getRandomSongs", { size: 40 })
    ]);
    return {
      title: t("Discover", "\u968F\u673A\u53D1\u73B0"),
      sections: [
        { title: t("Random Albums", "\u968F\u673A\u4E13\u8F91"), albums: list(randAlbums.albumList2?.album).map(toAlbum), morePage: "discover" },
        { title: t("Random Songs", "\u968F\u673A\u6B4C\u66F2"), tracks: list(randSongs.randomSongs?.song).map(toTrack) }
      ]
    };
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
    const sections = [
      { title: t("Recently Played", "\u6700\u8FD1\u64AD\u653E"), albums: list(recentAlbums.albumList2?.album).map(toAlbum) },
      { title: t("Most Played", "\u6700\u591A\u64AD\u653E"), albums: list(frequentAlbums.albumList2?.album).map(toAlbum) },
      { title: t("Liked Songs", "\u559C\u6B22\u7684\u97F3\u4E50"), tracks: list(st.song).slice(0, 20).map(toTrack) },
      { title: t("Favorite Albums", "\u559C\u6B22\u7684\u4E13\u8F91"), albums: list(st.album).slice(0, 20).map(toAlbum) },
      { title: t("Favorite Artists", "\u559C\u6B22\u7684\u827A\u4EBA"), artists: list(st.artist).slice(0, 20).map(toArtist), morePage: "liked-artists" },
      { title: t("My Playlists", "\u6211\u7684\u6B4C\u5355"), playlists: allPlaylists.filter((p) => p.mine) }
    ];
    return {
      title: user.username || setting("username") || t("My Page", "\u6211\u7684\u97F3\u4E50"),
      imageUrl: avatarUrl(user.username || setting("username"), 300),
      description: [user.email, user.scrobbleEnabled ? t("Scrobbling enabled", "\u5DF2\u5F00\u542F\u64AD\u653E\u4E0A\u62A5") : ""].filter(Boolean).join("\n"),
      sections
    };
  }
  if (page.startsWith("radio-info:")) {
    const radioId = decodeURIComponent(page.slice("radio-info:".length));
    const tracks = await stationNext({ id: radioId });
    return {
      title: t("Station", "\u7535\u53F0"),
      sections: [{ tracks: tracks.slice(0, 30) }]
    };
  }
  if (page.startsWith("artist-top:")) {
    const artistId = decodeURIComponent(page.slice("artist-top:".length));
    const songs = await artistTopTracks(artistId);
    return { title: t("Top Songs", "\u70ED\u95E8\u5355\u66F2"), sections: [{ tracks: songs }] };
  }
  throw failPage();
}
function failPage() {
  const err = new Error(t("Page not found.", "\u9875\u9762\u4E0D\u5B58\u5728\u3002"));
  err.code = "unavailable";
  return err;
}
async function album({ id }) {
  const d = await request("getAlbum", { id });
  const al = d.album;
  if (!al) {
    const err = new Error(t("Album not found.", "\u4E13\u8F91\u4E0D\u5B58\u5728\u3002"));
    err.code = "unavailable";
    throw err;
  }
  const songs = list(al.song);
  const albumObj = toAlbum(al);
  return {
    album: albumObj,
    tracks: songs.sort((a, b) => (Number(a.discNumber) || 1) - (Number(b.discNumber) || 1) || (Number(a.track) || 0) - (Number(b.track) || 0)).map(toTrack)
  };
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
async function artist({ id }) {
  const [d, info, starred] = await Promise.all([
    request("getArtist", { id }),
    optionalRequest("getArtistInfo2", { id }),
    request("getStarred2").catch(() => null)
  ]);
  const ar = d.artist;
  if (!ar) {
    const err = new Error(t("Artist not found.", "\u827A\u4EBA\u4E0D\u5B58\u5728\u3002"));
    err.code = "unavailable";
    throw err;
  }
  const likedArtists = list(starred?.starred2?.artist).map((a) => String(a.id));
  const artistObj = toArtist({ ...ar, starred: ar.starred || likedArtists.includes(String(id)) });
  const infoData = info?.artistInfo2 || {};
  if (!artistObj.imageUrl && list(ar.album)[0]?.coverArt) {
    artistObj.imageUrl = coverUrl(list(ar.album)[0].coverArt);
  }
  const tracks = await artistTopTracks(id, ar.name, 30);
  const albums = list(ar.album).map(toAlbum).sort((a, b) => String(b.released || "").localeCompare(String(a.released || ""))).slice(0, 60);
  return { artist: artistObj, tracks, albums, ...infoData.biography ? {} : {} };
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
  const provider = setting("externalLyrics", "lrclib").toLowerCase();
  if (provider === "off" || provider === "none") return null;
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
        return mergeLrcAndTranslation(data.syncedLyrics, "", setting("lyricsSeparator"));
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
  const sep = setting("lyricsSeparator");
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
  const stStation = await streamForStation({ id });
  if (stStation) {
    const u = new URL(stStation.streamUrl);
    const path = u.pathname.toLowerCase();
    const type = /\.ogg$/.test(path) ? "ogg" : /\.aac$/.test(path) ? "aac" : /\.flac$/.test(path) ? "flac" : "mp3";
    return { url: stStation.streamUrl, type, quality: "high" };
  }
  const songRes = await request("getSong", { id }).catch(() => null);
  const song = songRes?.song;
  if (!song || song.missing) {
    throw fail("unavailable", t("This song is unavailable on Navidrome.", "\u8BE5\u6B4C\u66F2\u5728 Navidrome \u4E0A\u4E0D\u53EF\u7528\u3002"));
  }
  const q = normalizeQuality(quality);
  const info = streamTypeForSuffix(song.suffix);
  const rg = parseReplayGain(song);
  const losslessFormat = setting("losslessFormat", "raw").toLowerCase();
  const transcodeFormat = setting("transcodeFormat", "mp3").toLowerCase();
  if (q === "lossless") {
    if (losslessFormat === "raw" || losslessFormat === "") {
      if (info.supported) {
        const direct = buildUrl("stream", { id, format: "raw" });
        return {
          url: direct,
          type: info.type,
          quality: info.nativeLossless ? "lossless" : "high",
          bitRate: Number(song.bitRate) || void 0,
          size: Number(song.size) || void 0,
          gain: rg.gain || void 0,
          peak: rg.peak || void 0
        };
      }
      const flacUrl = buildUrl("stream", { id, format: "flac", maxBitRate: 0 });
      return { url: flacUrl, type: "flac", quality: "lossless", bitRate: Number(song.bitRate) || void 0 };
    }
    if (losslessFormat === "flac") {
      return { url: buildUrl("stream", { id, format: "flac", maxBitRate: 0 }), type: "flac", quality: "lossless" };
    }
  }
  let format = transcodeFormat;
  if (!["mp3", "aac", "opus"].includes(format)) format = "mp3";
  const maxBitRate = q === "standard" ? Number(setting("standardBitrate", "128")) || 128 : Number(setting("highBitrate", "320")) || 320;
  if (song.suffix === "mp3" && format === "mp3" && song.bitRate && Number(song.bitRate) <= maxBitRate) {
    return {
      url: buildUrl("stream", { id, format: "raw" }),
      type: "mp3",
      quality: "high",
      bitRate: Number(song.bitRate),
      size: Number(song.size) || void 0,
      gain: rg.gain || void 0,
      peak: rg.peak || void 0
    };
  }
  const url = buildUrl("stream", { id, format, maxBitRate });
  const outType = format === "opus" ? "ogg" : format === "aac" ? "aac" : format;
  return {
    url,
    type: outType,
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
  if (["server", "username", "password", "apiKey", "authMode"].includes(key)) {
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
  savePlaylist,
  savedAlbums,
  search,
  setSetting,
  signIn,
  signOut,
  stationNext,
  stations,
  stream,
  suggest
};
