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
async function nativePost(path, body) {
  const cfg = getConfig();
  if (!cfg.username || !cfg.password) return null;
  const sessionKey = `${cfg.server}
${cfg.username}
${cfg.password}`;
  async function doLogin() {
    if (loginInFlight && loginInFlight.key === sessionKey) return loginInFlight.promise;
    const promise = (async () => {
      try {
        const response2 = await fetchTimeout(`${cfg.server}/auth/login`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "Accept": "application/json" },
          body: JSON.stringify({ username: cfg.username, password: cfg.password })
        }, 15e3);
        if (!response2.ok) return null;
        const data = await response2.json().catch(() => null);
        if (!data || !data.token) return null;
        nativeSession = { key: sessionKey, token: data.token };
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
  let session = nativeSession && nativeSession.key === sessionKey ? nativeSession : await doLogin();
  if (!session) return null;
  const url = `${cfg.server}${path}`;
  async function call(s) {
    return fetchTimeout(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Accept": "application/json", "X-ND-Authorization": `Bearer ${s.token}` },
      body: JSON.stringify(body)
    }, 25e3);
  }
  let response = await call(session);
  if (response.status === 401) {
    session = await doLogin();
    if (!session) return null;
    response = await call(session);
  }
  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw fail("unavailable", t(`Failed to create playlist (HTTP ${response.status}) ${text.slice(0, 120)}`, `\u521B\u5EFA\u6B4C\u5355\u5931\u8D25\uFF08HTTP ${response.status}\uFF09${text.slice(0, 120)}`));
  }
  return response.json().catch(() => ({}));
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

// src/radio.js
var RADIO_SHUFFLE = "navidrome-plus:radio:shuffle";
var RADIO_STARRED = "navidrome-plus:radio:starred";
var RADIO_DAILY = "navidrome-plus:radio:daily";
var PREFIX = "navidrome-plus:radio:";
var INTERENT_PREFIX = `${PREFIX}internet:`;
var ARTIST_PREFIX = `${PREFIX}artist:`;
var GENRE_PREFIX = `${PREFIX}genre:`;
var DECADE_PREFIX = `${PREFIX}decade:`;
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
  const [radios, genres] = await Promise.all([
    optionalRequest("getInternetRadioStations"),
    optionalRequest("getGenres")
  ]);
  const net = list(radios?.internetRadioStations?.internetRadioStation).filter((r) => r.streamUrl).map((r) => ({
    id: `${INTERENT_PREFIX}${encodePart(r.id)}`,
    name: r.name || t("Radio", "\u7F51\u7EDC\u7535\u53F0"),
    description: r.homePageUrl || r.streamUrl || "",
    imageUrl: r.imageUrl || void 0
  }));
  const topGenres = list(genres?.genres?.genre).filter((g) => g.value).sort((a, b) => (b.songCount || 0) - (a.songCount || 0)).slice(0, 3);
  const genreRadios = topGenres.map((g) => ({
    id: genreRadioId(g.value),
    name: `${g.value} \xB7 ${t("Shuffle", "\u968F\u673A\u6F2B\u6E38")}`,
    description: g.songCount ? `${t("Library mix \xB7", "\u66F2\u5E93\u968F\u673A\u9009\u66F2 \xB7")} ${g.songCount} ${t("tracks", "\u9996\u8BE5\u6D41\u6D3E\u6B4C\u66F2")}` : t("Random picks from this genre", "\u8BE5\u6D41\u6D3E\u968F\u673A\u9009\u66F2")
  }));
  const decadeRadios = [2010, 2e3].map((y) => ({
    id: `${DECADE_PREFIX}${y}`,
    name: `${y}s \xB7 ${t("Shuffle", "\u5E74\u4EE3\u968F\u673A")}`,
    description: `${t("Library mix", "\u66F2\u5E93\u968F\u673A\u9009\u66F2")} \xB7 ${y}-${y + 9}`
  }));
  return [
    { id: RADIO_DAILY, name: t("Daily Mix", "\u6BCF\u65E5\u63A8\u8350"), description: t("Library mix \xB7 picked daily from favourites and your library", "\u66F2\u5E93\u6BCF\u65E5\u6DF7\u97F3 \xB7 \u6BCF\u5929\u6839\u636E\u4F60\u7684\u559C\u597D\u66F4\u65B0") },
    { id: RADIO_SHUFFLE, name: t("Library Shuffle", "\u66F2\u5E93\u968F\u673A\u6F2B\u6E38"), description: t("Library mix \xB7 endless shuffle from all tracks, avoiding recent repeats", "\u66F2\u5E93\u968F\u673A\u9009\u66F2 \xB7 \u5168\u66F2\u5E93\u65E0\u9650\u968F\u673A\u64AD\u653E\u5E76\u5C3D\u91CF\u907F\u514D\u91CD\u590D") },
    { id: RADIO_STARRED, name: t("Liked Mix", "\u6536\u85CF\u6B4C\u66F2\u6F2B\u6E38"), description: t("Library mix \xB7 your liked songs mixed with similar tracks", "\u66F2\u5E93\u968F\u673A\u9009\u66F2 \xB7 \u4F60\u7684\u6536\u85CF\u6DF7\u5408\u76F8\u4F3C\u6B4C\u66F2\u63A8\u8350") },
    ...genreRadios,
    ...decadeRadios,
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
    const r = await request("getRandomSongs", { size: 40, genre });
    let tracks = dedupeTracks(list(r.randomSongs?.song), 30);
    if (!tracks.length) {
      const d = await request("getSongsByGenre", { genre, count: 80, offset: Math.floor(Math.random() * 5) * 20 });
      tracks = dedupeTracks(shuffleArray(list(d.songsByGenre?.song)), 30);
    }
    return tracks;
  }
  if (s.startsWith(DECADE_PREFIX)) {
    const startYear = Number(s.slice(DECADE_PREFIX.length)) || 2e3;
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
    const r = await queryNativeSongs({ offset, sort: "lastPlayed", order: "DESC" });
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
function fetchNativePlaylistsMeta() {
  return cached("native:playlists:meta", 60 * 1e3, async () => {
    const res = await nativeFetch("/api/playlist", { _start: 0, _end: 500, _sort: "name", _order: "ASC" }, { timeoutMs: 15e3 });
    if (!res || !Array.isArray(res.data)) return null;
    const map = /* @__PURE__ */ new Map();
    for (const p of res.data) {
      map.set(String(p.id), {
        isSmart: Boolean(p.rules && Object.keys(p.rules).length),
        rules: p.rules || null,
        ownerName: p.ownerName || "",
        publicFlag: Boolean(p.public)
      });
    }
    return map;
  });
}
function describeCondition(cond) {
  if (!cond || typeof cond !== "object") return "";
  const k = Object.keys(cond)[0];
  const val = cond[k];
  if (!val || typeof val !== "object") return "";
  const [field, expected] = Object.entries(val)[0] || [];
  const fieldNames = {
    loved: t("Liked", "\u559C\u6B22"),
    rating: t("Rating", "\u8BC4\u5206"),
    playcount: t("Play count", "\u64AD\u653E\u6B21\u6570"),
    albumplaycount: t("Album plays", "\u4E13\u8F91\u64AD\u653E\u6B21\u6570"),
    year: t("Year", "\u5E74\u4EFD"),
    genre: t("Genre", "\u6D41\u6D3E"),
    artist: t("Artist", "\u827A\u4EBA"),
    albumartist: t("Album artist", "\u4E13\u8F91\u827A\u4EBA"),
    lastplayed: t("Last played", "\u6700\u8FD1\u64AD\u653E"),
    dateloved: t("Date liked", "\u6536\u85CF\u65E5\u671F"),
    bpm: t("BPM", "\u8282\u594F"),
    duration: t("Duration", "\u65F6\u957F"),
    bitdepth: t("Bit depth", "\u4F4D\u6DF1"),
    dateadded: t("Date added", "\u5165\u5E93\u65E5\u671F")
  };
  const ops = { is: "=", isnot: "\u2260", gt: ">", lt: "<", contains: t("contains", "\u5305\u542B"), notcontains: t("not contains", "\u4E0D\u542B"), inTheLast: t("in last (days):", "\u6700\u8FD1\u5929\u6570:"), inTheRange: t("range:", "\u533A\u95F4:") };
  const fname = fieldNames[String(field).toLowerCase()] || field || "";
  if (k === "inTheRange" && Array.isArray(expected)) return `${fname} ${expected[0]}\u2013${expected[1]}`;
  if (k === "inTheLast") return `${t("In the last", "\u6700\u8FD1")} ${expected} ${t("days", "\u5929")}`;
  const op = ops[k] || k;
  let valText = String(expected);
  if (expected === true) valText = "\u2713";
  if (expected === false) valText = "\u2717";
  return `${fname} ${op} ${valText}`.trim();
}
function describeSmartRules(rules) {
  if (!rules || typeof rules !== "object") return "";
  const parts = [];
  if (Array.isArray(rules.all) && rules.all.length) {
    const conds = rules.all.map(describeCondition).filter(Boolean);
    if (conds.length) parts.push(`${t("Match all", "\u6EE1\u8DB3\u5168\u90E8")}: ${conds.join("\uFF0C")}`);
  }
  if (Array.isArray(rules.any) && rules.any.length) {
    const conds = rules.any.map(describeCondition).filter(Boolean);
    if (conds.length) parts.push(`${t("Match any", "\u6EE1\u8DB3\u4EFB\u4E00")}: ${conds.join("\uFF0C")}`);
  }
  if (rules.sort) {
    const rawSort = String(rules.sort);
    const s = rawSort.replace(/^[+-]/, "");
    const hasDir = rawSort.startsWith("-");
    parts.push(s === "random" ? t("Shuffled", "\u968F\u673A\u6392\u5E8F") : `${t("Sort by", "\u6392\u5E8F")} ${s}${hasDir ? ` (${t("descending", "\u964D\u5E8F")})` : ""}`);
  }
  if (rules.limit) parts.push(`${t("Limit", "\u4E0A\u9650")} ${rules.limit} ${t("songs", "\u9996")}`);
  return parts.join(" \xB7 ");
}

// src/playlists.js
function mergePlaylistMeta(pl, metaMap, readonlyFlag) {
  const extra = metaMap ? metaMap.get(String(pl.id)) : null;
  const isSmart = Boolean(readonlyFlag) || Boolean(extra && extra.isSmart);
  if (isSmart) {
    if (pl.trackCount === 0) delete pl.trackCount;
    const notes = [t("Smart playlist (auto-updated by rules)", "\u667A\u80FD\u6B4C\u5355\uFF08\u6309\u89C4\u5219\u81EA\u52A8\u66F4\u65B0\uFF09")];
    const ruleText = extra ? describeSmartRules(extra.rules) : "";
    if (ruleText) notes.push(ruleText);
    const existing = String(pl.description || "");
    if (!existing.includes("Smart Playlist") && !existing.includes("\u667A\u80FD\u6B4C\u5355")) {
      pl.description = [...notes, existing].filter(Boolean).join(" \xB7 ");
    } else {
      const cleanComment = existing.replace(/^Smart Playlist · |^智能歌单 · /, "");
      pl.description = [...notes.slice(0, 1), cleanComment].filter(Boolean).join(" \xB7 ");
    }
    return pl;
  }
  if (extra) {
    const ruleText = describeSmartRules(extra.rules);
    if (ruleText) pl.description = [pl.description, ruleText].filter(Boolean).join(" \xB7 ");
  }
  return pl;
}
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
    const [data, metaMap] = await Promise.all([
      request("getPlaylists"),
      fetchNativePlaylistsMeta().catch(() => null)
    ]);
    return list(data.playlists?.playlist).map((p) => mergePlaylistMeta(toPlaylist(p, me), metaMap, p.readonly));
  });
}
function fetchPlaylistEntries(id) {
  return cached(`playlists:entries:${id}`, 60 * 1e3, async () => {
    const [data, metaMap] = await Promise.all([
      request("getPlaylist", { id }),
      fetchNativePlaylistsMeta().catch(() => null)
    ]);
    const p = data.playlist;
    if (!p) throw fail("unavailable", t("Playlist not found or inaccessible.", "\u6B4C\u5355\u4E0D\u5B58\u5728\u6216\u65E0\u6743\u8BBF\u95EE\u3002"));
    const me = await currentUsername();
    return { meta: mergePlaylistMeta(toPlaylist(p, me), metaMap, p.readonly), songs: list(p.entry) };
  });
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
    const starred = await starredData();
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
  const smartMatch = matchSmartTemplate(clean);
  if (smartMatch) {
    const createdId = await createSmartPlaylistByRules(smartMatch.name, smartMatch.rules);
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
async function renamePlaylist({ id, name }) {
  if (id === LIKED_PLAYLIST_ID) throw fail("unavailable", t("Liked Songs cannot be renamed.", "\u300C\u559C\u6B22\u7684\u97F3\u4E50\u300D\u4E0D\u652F\u6301\u91CD\u547D\u540D\u3002"));
  await request("updatePlaylist", { playlistId: id, name: String(name || "").trim() });
  invalidatePlaylists(id);
}
async function deletePlaylist({ id }) {
  if (id === LIKED_PLAYLIST_ID) throw fail("unavailable", t("Liked Songs cannot be deleted.", "\u300C\u559C\u6B22\u7684\u97F3\u4E50\u300D\u4E0D\u652F\u6301\u5220\u9664\u3002"));
  await request("deletePlaylist", { id });
  invalidatePlaylists(id);
}
async function assertEditablePlaylist(id) {
  try {
    const metaMap = await fetchNativePlaylistsMeta().catch(() => null);
    if (metaMap && metaMap.get(String(id))?.isSmart) {
      throw fail("unavailable", t("Smart playlists are updated automatically by their rules; add/remove is not supported.", "\u667A\u80FD\u6B4C\u5355\u7531\u89C4\u5219\u81EA\u52A8\u66F4\u65B0\uFF0C\u4E0D\u652F\u6301\u624B\u52A8\u6DFB\u52A0\u6216\u79FB\u9664\u6B4C\u66F2\u3002"));
    }
  } catch (e) {
    if (e && e.code) throw e;
  }
}
async function addToPlaylist({ id, trackIds }) {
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
async function removeFromPlaylist({ id, trackIds }) {
  if (id === LIKED_PLAYLIST_ID) {
    for (const tid of list(trackIds)) await like({ id: tid, on: false });
    return;
  }
  await assertEditablePlaylist(id);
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
  await assertEditablePlaylist(id);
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

// src/smart.js
var SMART_TEMPLATES = [
  {
    key: "unplayed",
    title: t("Unplayed Treasures", "\u51B7\u95E8\u5B9D\u85CF"),
    aliases: ["unplayed", "\u51B7\u95E8", "\u51B7\u95E8\u5B9D\u85CF", "\u672A\u64AD\u653E"],
    desc: t("Tracks never played, shuffled (limit 100)", "\u4ECE\u672A\u64AD\u653E\u8FC7\u7684\u6B4C\u66F2\u968F\u673A\u6392\u5E8F\uFF08\u4E0A\u9650 100 \u9996\uFF09"),
    rules: { all: [{ is: { playcount: 0 } }], sort: "random", limit: 100 }
  },
  {
    key: "loved-underplayed",
    title: t("Loved but Rarely Played", "\u559C\u6B22\u4F46\u5C11\u542C"),
    aliases: ["underplayed", "\u559C\u6B22\u4F46\u5C11\u542C", "\u559C\u6B22\u672A\u542C"],
    desc: t("Liked tracks with fewer than 3 plays (limit 100)", "\u5DF2\u559C\u6B22\u3001\u4F46\u64AD\u653E\u6B21\u6570\u5C11\u4E8E 3 \u6B21\u7684\u6B4C\u66F2\uFF08\u4E0A\u9650 100 \u9996\uFF09"),
    rules: { all: [{ is: { loved: true } }, { lt: { playcount: 3 } }], sort: "-dateloved", limit: 100 }
  },
  {
    key: "recently-added",
    title: t("Recently Added Mix", "\u65B0\u5165\u5E93\u7CBE\u9009"),
    aliases: ["recent", "\u6700\u8FD1\u6DFB\u52A0", "\u65B0\u5165\u5E93"],
    desc: t("Tracks added in the last 30 days, shuffled (limit 100)", "\u6700\u8FD1 30 \u5929\u5165\u5E93\u7684\u6B4C\u66F2\u968F\u673A\u6392\u5E8F\uFF08\u4E0A\u9650 100 \u9996\uFF09"),
    rules: { all: [{ inTheLast: { dateadded: 30 } }], sort: "random", limit: 100 }
  },
  {
    key: "80s",
    title: t("1980s Mix", "1980s \u5E74\u4EE3\u7CBE\u9009"),
    aliases: ["80s", "1980s"],
    desc: t("Songs from 1980\u20131989, shuffled (limit 100)", "1980\u20131989 \u5E74\u6B4C\u66F2\u968F\u673A\u6392\u5E8F\uFF08\u4E0A\u9650 100 \u9996\uFF09"),
    rules: { all: [{ inTheRange: { year: [1980, 1989] } }], sort: "random", limit: 100 }
  },
  {
    key: "90s",
    title: t("1990s Mix", "1990s \u5E74\u4EE3\u7CBE\u9009"),
    aliases: ["90s", "1990s"],
    desc: t("Songs from 1990\u20131999, shuffled (limit 100)", "1990\u20131999 \u5E74\u6B4C\u66F2\u968F\u673A\u6392\u5E8F\uFF08\u4E0A\u9650 100 \u9996\uFF09"),
    rules: { all: [{ inTheRange: { year: [1990, 1999] } }], sort: "random", limit: 100 }
  },
  {
    key: "2000s",
    title: t("2000s Mix", "2000s \u5E74\u4EE3\u7CBE\u9009"),
    aliases: ["2000s"],
    desc: t("Songs from 2000\u20132009, shuffled (limit 100)", "2000\u20132009 \u5E74\u6B4C\u66F2\u968F\u673A\u6392\u5E8F\uFF08\u4E0A\u9650 100 \u9996\uFF09"),
    rules: { all: [{ inTheRange: { year: [2e3, 2009] } }], sort: "random", limit: 100 }
  },
  {
    key: "2010s",
    title: t("2010s Mix", "2010s \u5E74\u4EE3\u7CBE\u9009"),
    aliases: ["2010s"],
    desc: t("Songs from 2010\u20132019, shuffled (limit 100)", "2010\u20132019 \u5E74\u6B4C\u66F2\u968F\u673A\u6392\u5E8F\uFF08\u4E0A\u9650 100 \u9996\uFF09"),
    rules: { all: [{ inTheRange: { year: [2010, 2019] } }], sort: "random", limit: 100 }
  },
  {
    key: "hires-random",
    title: t("Hi-Res Random Mix", "\u9AD8\u89E3\u6790\u968F\u673A\u7CBE\u9009"),
    aliases: ["hires-random", "\u9AD8\u89E3\u6790\u968F\u673A", "hifi-random"],
    desc: t("24-bit and higher tracks in random order (limit 100)", "24bit \u53CA\u4EE5\u4E0A\u9AD8\u89E3\u6790\u66F2\u76EE\u968F\u673A\u6392\u5E8F\uFF08\u4E0A\u9650 100 \u9996\uFF09"),
    rules: { all: [{ gt: { bitdepth: 23 } }], sort: "random", limit: 100 }
  }
];
function matchSmartTemplate(rawName) {
  const raw = String(rawName || "").trim();
  if (!raw) return null;
  const m = /^(?:sp|智能)[:：]\s*(.+)$/i.exec(raw);
  if (m) {
    const arg = m[1].trim();
    const lower2 = arg.toLowerCase();
    const byKey = SMART_TEMPLATES.find(
      (tpl) => tpl.key.toLowerCase() === lower2 || tpl.aliases.some((a) => a.toLowerCase() === lower2)
    );
    if (byKey) return { name: byKey.title, rules: byKey.rules, template: byKey };
    const byRange2 = matchYearRange(arg);
    if (byRange2) return byRange2;
    return null;
  }
  const byRange = matchYearRange(raw);
  if (byRange) return byRange;
  const lower = raw.toLowerCase();
  const exact = SMART_TEMPLATES.find(
    (tpl) => tpl.key.toLowerCase() === lower || tpl.title.toLowerCase() === lower || tpl.aliases.some((a) => a.toLowerCase() === lower)
  );
  return exact ? { name: exact.title, rules: exact.rules, template: exact } : null;
}
function matchYearRange(text) {
  const m = /^(\d{4})\s*[-~～—到]\s*(\d{4})$/.exec(text);
  if (!m) return null;
  const a = Number(m[1]);
  const b = Number(m[2]);
  if (a < 1900 || b > 2100 || a > b) return null;
  return {
    name: `${a}-${b} ${t("Mix", "\u7CBE\u9009")}`,
    rules: { all: [{ inTheRange: { year: [a, b] } }], sort: "random", limit: 100 },
    yearRange: [a, b]
  };
}
function summarizeRules(rules) {
  if (!rules) return "";
  const parts = [];
  for (const item of list(rules.all || rules.any)) {
    const [op, obj] = Object.entries(item)[0] || [];
    const [field, val] = Object.entries(obj || {})[0] || [];
    if (!field) continue;
    if (op === "isMissing" && val) parts.push(t(`${field} missing/unplayed`, `${field} \u672A\u64AD\u653E`));
    else if (op === "is") parts.push(`${field} = ${val === true ? "\u2713" : val === false ? "\u2717" : val}`);
    else if (op === "lt") parts.push(`${field} < ${val}`);
    else if (op === "gt") parts.push(`${field} > ${val}`);
    else if (op === "inTheLast") parts.push(t(`in last ${val} days`, `\u6700\u8FD1 ${val} \u5929`));
    else if (op === "inTheRange" && Array.isArray(val)) parts.push(`${val[0]}\u2013${val[1]}`);
  }
  if (rules.limit) parts.push(t(`limit ${rules.limit}`, `\u4E0A\u9650 ${rules.limit} \u9996`));
  return parts.join(" \xB7 ");
}
async function createSmartPlaylistByRules(name, rules) {
  const res = await nativePost("/api/playlist", {
    name: String(name || "Smart Playlist").trim(),
    comment: `${t("Smart Playlist", "\u667A\u80FD\u6B4C\u5355")} \xB7 ${summarizeRules(rules)}`,
    public: false,
    rules
  });
  if (!res || !res.id) {
    throw fail("unavailable", t("Could not create Smart Playlist (username & password login required).", "\u521B\u5EFA\u667A\u80FD\u6B4C\u5355\u5931\u8D25\uFF08\u9700\u8D26\u53F7\u5BC6\u7801\u767B\u5F55 Navidrome\uFF09\u3002"));
  }
  invalidatePlaylists();
  return res.id;
}
async function previewSmartTemplate(key) {
  const tpl = SMART_TEMPLATES.find((x) => x.key === key);
  if (!tpl) throw fail("unavailable", t("Template not found.", "\u6A21\u677F\u4E0D\u5B58\u5728\u3002"));
  const tracks = await previewTracks(tpl);
  const sampleInput = /[a-z]/i.test(tpl.aliases[0]) && /^[a-z0-9-]+$/i.test(tpl.aliases[0]) ? tpl.aliases[0] : tpl.title;
  return {
    title: `${t("Preview", "\u9884\u89C8")} \xB7 ${tpl.title}`,
    subtitle: summarizeRules(tpl.rules),
    description: [
      t("Below are matching songs you can play right now.", "\u4E0B\u65B9\u662F\u7B26\u5408\u8BE5\u89C4\u5219\u7684\u5B9E\u65F6\u5339\u914D\u6B4C\u66F2\uFF0C\u53EF\u4EE5\u76F4\u63A5\u64AD\u653E\u8BD5\u542C\u3002"),
      t("To create it permanently on your server: click + next to Playlists in the sidebar, type this name and press Enter:", "\u60F3\u4FDD\u5B58\u4E3A\u670D\u52A1\u5668\u4E0A\u7684\u6C38\u4E45\u667A\u80FD\u6B4C\u5355\uFF1A\u70B9\u51FB\u5DE6\u4FA7\u300C\u6211\u7684\u6B4C\u5355\u300D\u65C1\u7684 + \uFF0C\u8F93\u5165\u4E0B\u9762\u7684\u540D\u79F0\u540E\u56DE\u8F66\uFF1A"),
      `\u300C${sampleInput}\u300D${sampleInput !== tpl.title ? `  ${t("or", "\u6216")} \u300C${tpl.title}\u300D` : ""}`,
      t("Custom year range tip: entering a range like 1985-1995 as the playlist name creates a smart playlist for those years.", "\u81EA\u5B9A\u4E49\u5E74\u4EFD\u6280\u5DE7\uFF1A\u5728\u65B0\u5EFA\u6B4C\u5355\u540D\u91CC\u76F4\u63A5\u8F93\u5165 1985-1995 \u8FD9\u6837\u7684\u5E74\u4EFD\u533A\u95F4\uFF0C\u4E5F\u80FD\u521B\u5EFA\u5BF9\u5E94\u5E74\u4EE3\u7684\u667A\u80FD\u6B4C\u5355\u3002")
    ].join("\n"),
    sections: [{ title: t("Matching Tracks", "\u5339\u914D\u6B4C\u66F2"), tracks, empty: t("No matching tracks found.", "\u6682\u65F6\u6CA1\u6709\u5339\u914D\u7684\u6B4C\u66F2\u3002") }]
  };
}
function smartGuidePage() {
  return {
    title: t("Smart Playlist Studio", "\u667A\u80FD\u6B4C\u5355\u5DE5\u574A"),
    subtitle: t("Powered by Navidrome native Smart Playlists", "\u57FA\u4E8E Navidrome \u539F\u751F\u667A\u80FD\u6B4C\u5355\uFF08\u4E0E Feishin \u540C\u6E90\uFF09"),
    description: [
      t("Navidrome Smart Playlists live on your server, update automatically as you listen, and appear in every client (Feishin, web UI, MyGo).", "\u667A\u80FD\u6B4C\u5355\u4FDD\u5B58\u5728 Navidrome \u670D\u52A1\u5668\u6570\u636E\u5E93\u4E2D\uFF0C\u968F\u542C\u6B4C\u884C\u4E3A\u81EA\u52A8\u66F4\u65B0\uFF0C\u5728\u7F51\u9875\u7AEF\u3001Feishin \u548C MyGo \u91CC\u90FD\u80FD\u540C\u6B65\u770B\u5230\u3002"),
      t("How to create one: browse a template below to preview songs, then click + next to Playlists in the sidebar and type the template's short name (like unplayed or \u51B7\u95E8\u5B9D\u85CF, or 80s).", "\u600E\u4E48\u521B\u5EFA\uFF1A\u5148\u70B9\u51FB\u4E0B\u65B9\u6A21\u677F\u9884\u89C8\u6B4C\u66F2\uFF1B\u786E\u8BA4\u559C\u6B22\u540E\uFF0C\u70B9\u5DE6\u4FA7\u300C\u6211\u7684\u6B4C\u5355\u300D\u53F3\u8FB9\u7684 + \u6309\u94AE\uFF0C\u8F93\u5165\u6A21\u677F\u77ED\u540D\u79F0\uFF08\u4F8B\u5982 unplayed\u3001\u51B7\u95E8\u5B9D\u85CF \u6216 80s\uFF09\u56DE\u8F66\u5373\u53EF\u521B\u5EFA\u5230\u670D\u52A1\u5668\u3002"),
      t("Custom year range: type any range like 1985-1995 directly as the new playlist name for a custom year-based smart playlist.", "\u81EA\u5B9A\u4E49\u5E74\u4EFD\uFF1A\u65B0\u5EFA\u6B4C\u5355\u65F6\u76F4\u63A5\u8F93\u5165 1985-1995 \u683C\u5F0F\u7684\u5E74\u4EFD\u533A\u95F4\uFF0C\u5373\u53EF\u751F\u6210\u8BE5\u533A\u95F4\u5E74\u4EFD\u7684\u667A\u80FD\u6B4C\u5355\u3002")
    ].join("\n"),
    sections: [{
      title: t("Templates", "\u9884\u8BBE\u6A21\u677F\uFF08\u70B9\u51FB\u9884\u89C8\uFF09"),
      links: SMART_TEMPLATES.map((tpl) => ({
        title: tpl.title,
        subtitle: `${summarizeRules(tpl.rules)} \xB7 ${tpl.aliases[0]}`,
        page: `smart-preview:${tpl.key}`
      }))
    }]
  };
}
async function previewTracks(tpl) {
  const key = tpl.key;
  try {
    if (key === "unplayed") {
      const r = await queryNativeSongs({ offset: 0, sort: "playCount", order: "ASC" });
      if (r && r.tracks.length) return r.tracks.slice(0, 50);
    }
    if (key === "loved-underplayed") {
      const st = await request("getStarred2");
      return list(st.starred2?.song).slice(0, 50).map(toTrack);
    }
    const range = tpl.rules.all.find((c) => c.inTheRange?.year)?.inTheRange?.year;
    if (range) {
      const [y1, y2] = range;
      const years = [y1, Math.round(y1 + (y2 - y1) / 4), Math.round(y1 + (y2 - y1) / 2), Math.round(y1 + 3 * (y2 - y1) / 4), y2];
      const pages = await Promise.all(years.map((y) => nativeFetch("/api/song", { _start: 0, _end: 15, year: y }, { timeoutMs: 1e4 })));
      const merged = pages.filter(Boolean).flatMap((p) => p.data || []);
      if (merged.length) return mapNativeSongs(merged).slice(0, 50);
    }
    if (key === "hires-random") {
      const r = await queryNativeSongs({ offset: 0, sort: "sample_rate", order: "DESC", filters: { bit_depth: 24 } });
      if (r) return r.tracks.slice(0, 50);
    }
    if (key === "recently-added") {
      const r = await queryNativeSongs({ offset: 0, sort: "createdAt", order: "DESC" });
      if (r) return r.tracks.slice(0, 50);
    }
  } catch {
  }
  const d = await request("getRandomSongs", { size: 40 });
  return list(d.randomSongs?.song).slice(0, 50).map(toTrack);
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
      dailyPicksTracks(20)
    ]);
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
      { title: t("Recently Played", "\u6700\u8FD1\u64AD\u653E"), albums: list(recentAlbums.albumList2?.album).map(toAlbum), morePage: "recent-albums" },
      { title: t("Recently Added", "\u6700\u8FD1\u6DFB\u52A0"), albums: list(newest.albumList2?.album).map(toAlbum), morePage: "newest-albums" },
      { title: t("Most Played", "\u6700\u591A\u64AD\u653E"), albums: list(frequent.albumList2?.album).map(toAlbum), morePage: "frequent-albums" },
      { title: t("Favorite Albums", "\u6211\u559C\u6B22\u7684\u4E13\u8F91"), albums: list(starred.albumList2?.album).map(toAlbum) },
      { title: t("My Playlists", "\u6211\u7684\u6B4C\u5355"), playlists: allPlaylists.filter((p) => p.mine).slice(0, 12) }
    );
    return { title: t("Discover", "\u53D1\u73B0\u97F3\u4E50"), sections };
  });
}
function seededRandom(seed) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = s * 16807 % 2147483647;
    return (s - 1) / 2147483646;
  };
}
function pickBySeed(arr, seed, count) {
  const rand = seededRandom(seed);
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, count);
}
function dailyPicksTracks(limit = 30) {
  const daySeed = Math.floor(Date.now() / 864e5);
  return cached(`daily:${daySeed}:${limit}`, 30 * 60 * 1e3, async () => {
    try {
      const starred = (await request("getStarred2")).starred2 || {};
      const likedSongs = list(starred.song);
      let similars = [];
      if (likedSongs.length) {
        const seedTrack = likedSongs[daySeed % likedSongs.length];
        const sim = await optionalRequest("getSimilarSongs2", { id: seedTrack.id, count: limit + 20 });
        similars = list(sim?.similarSongs2?.song);
      }
      const rand = await request("getRandomSongs", { size: 80 });
      const pool = [...similars, ...likedSongs, ...list(rand.randomSongs?.song)];
      const picked = pickBySeed(pool, daySeed, limit * 2);
      const seen = /* @__PURE__ */ new Set();
      const out = [];
      for (const s of picked) {
        if (!s || !s.id || seen.has(String(s.id))) continue;
        seen.add(String(s.id));
        out.push(toTrack(s));
        if (out.length >= limit) break;
      }
      return out;
    } catch {
      return [];
    }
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
  if (page === "daily") {
    return { title: t("Daily Picks", "\u6BCF\u65E5\u63A8\u8350"), sections: [{ tracks: await dailyPicksTracks(20) }] };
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
    const [all, metaMap] = await Promise.all([fetchPlaylists(), fetchNativePlaylistsMeta().catch(() => null)]);
    const smart = metaMap ? all.filter((p) => metaMap.get(String(p.id))?.isSmart) : [];
    const smartIds = new Set(smart.map((p) => String(p.id)));
    const mine = all.filter((p) => p.mine && !smartIds.has(String(p.id)));
    const others = all.filter((p) => !p.mine && !smartIds.has(String(p.id)));
    return {
      title: t("Playlists", "\u6B4C\u5355"),
      sections: [
        ...smart.length ? [{ title: t("Smart Playlists", "\u667A\u80FD\u6B4C\u5355"), playlists: smart, morePage: "smart-guide" }] : [{ title: t("Smart Playlists", "\u667A\u80FD\u6B4C\u5355"), morePage: "smart-guide", empty: t("Create automatic rule-based playlists", "\u521B\u5EFA\u7531\u89C4\u5219\u81EA\u52A8\u66F4\u65B0\u7684\u667A\u80FD\u6B4C\u5355") }],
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
  if (page === "smart-guide") {
    return smartGuidePage();
  }
  if (page.startsWith("smart-preview:")) {
    return previewSmartTemplate(page.slice("smart-preview:".length));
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
  stationNext,
  stations,
  stream,
  suggest
};
