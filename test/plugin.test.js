import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";

// Mock global host before importing the plugin bundle.
const settingsStore = new Map();
const storageStore = new Map();
let language = "zh-CN";

globalThis.host = {
  platform: "linux",
  arch: "amd64",
  dir: "/tmp",
  dataDir: "/tmp",
  isMyGoMusic: true,
  setting: (k) => settingsStore.get(k) || "",
  language: () => language,
  t: (text) => (language === "zh-CN" ? zhMap[text] || text : text),
  storage: {
    get: (k) => storageStore.get(k),
    set: (k, v) => storageStore.set(k, JSON.parse(JSON.stringify(v))),
    remove: (k) => storageStore.delete(k),
  },
  crypto: {
    md5: (s) => {
      // Simple non-crypto stub replaced by node:crypto below in setup
      return s;
    },
  },
  openURL: () => {},
};
import crypto from "node:crypto";
globalThis.host.crypto.md5 = (s) => crypto.createHash("md5").update(s).digest("hex");

import { readFile } from "node:fs/promises";
const zhMap = JSON.parse(await readFile(new URL("../locales/zh-CN.json", import.meta.url), "utf8"));

// In-memory fake Subsonic server state.
let playlists = [
  { id: "pl1", name: "我的收藏", owner: "liyp", songCount: 4, comment: "demo list", entry: ["s1", "s2", "s1", "s3"] },
  { id: "pl2", name: "共享歌单", owner: "other", songCount: 1, entry: ["s4"] },
];
let stars = { song: ["s1"], album: ["al1"], artist: ["ar1"] };
let requests = [];
let loginCount = 0;

const songs = {
  s1: { id: "s1", title: "青花瓷", artist: "周杰伦", artistId: "ar1", artists: [{ id: "ar1", name: "周杰伦" }], album: "我很忙", albumId: "al1", coverArt: "al1", duration: 239, suffix: "flac", bitRate: 2120, size: 30530864, year: 2007, replayGain: { trackGain: -5.2, trackPeak: 0.98 } },
  s2: { id: "s2", title: "晴天", artist: "周杰伦", artistId: "ar1", album: "叶惠美", albumId: "al2", coverArt: "al2", duration: 269, suffix: "m4a", bitRate: 1411, size: 40000000 },
  s3: { id: "s3", title: "成都", artist: "赵雷", artistId: "ar2", album: "成都", albumId: "al3", coverArt: "al3", duration: 328, suffix: "mp3", bitRate: 320, size: 13000000 },
  s4: { id: "s4", title: "富士山下", artist: "陈奕迅", artistId: "ar3", album: "What's Going On...?", albumId: "al4", coverArt: "al4", duration: 258, suffix: "ape", bitRate: 900, size: 20000000 },
};

function handleApi(method, q) {
  if (method === "ping") return {};
  if (method === "getUser") return { user: { username: q.u || "liyp", email: "test@example.com", scrobbleEnabled: true } };
  if (method === "search3") {
    return {
      searchResult3: {
        song: q.songCount > 0 ? [songs.s1, songs.s3].slice(0, Math.min(Number(q.songCount), 2)) : [],
        album: q.albumCount > 0 ? [{ id: "al1", name: "我很忙", artist: "周杰伦", artistId: "ar1", year: 2007, coverArt: "al1" }] : [],
        artist: q.artistCount > 0 ? [{ id: "ar1", name: "周杰伦" }] : [],
      },
    };
  }
  if (method === "getAlbumList2") {
    const type = q.type || "newest";
    const list = ["al1", "al2", "al3"].map((id, i) => ({ id, name: `专辑${i + 1}`, artist: "周杰伦", artistId: "ar1", coverArt: id, year: 2000 + i, releaseDate: {} }));
    return { albumList2: { album: type === "byGenre" ? list.slice(0, 1) : list } };
  }
  if (method === "getAlbum") return { album: { id: q.id || "al1", name: "我很忙", artist: "周杰伦", artistId: "ar1", coverArt: "al1", year: 2007, song: [songs.s2, { ...songs.s1, track: 2 }, songs.s1].map((s, i) => ({ ...s, id: ["s2", "s3", "s1"][i] })) } };
  if (method === "getArtists") return { artists: { index: [{ name: "Z", artist: [{ id: "ar1", name: "周杰伦" }] }, { name: "Z2", artist: [{ id: "ar2", name: "赵雷" }] }] } };
  if (method === "getArtist") return { artist: { id: q.id || "ar1", name: "周杰伦", starred: true, album: [{ id: "al1", name: "我很忙", year: 2007, coverArt: "al1" }, { id: "al2", name: "叶惠美", year: 2003, coverArt: "al2" }] } };
  if (method === "getArtistInfo2") return { artistInfo2: { biography: "华语歌手", similarArtist: [{ id: "ar3", name: "林俊杰" }] } };
  if (method === "getTopSongs") return { topSongs: { song: [songs.s1, songs.s3] } };
  if (method === "getGenres") return { genres: { genre: [{ value: "流行", songCount: 100 }, { value: "摇滚", songCount: 50 }] } };
  if (method === "getSongsByGenre") return { songsByGenre: { song: [songs.s1, songs.s3] } };
  if (method === "getPlaylists") return { playlists: { playlist: playlists.map(({ entry, ...p }) => ({ ...p, songCount: entry.length, ...(p.rules ? { readonly: true, songCount: 0 } : {}) })) } };
  if (method === "getPlaylist") {
    const p = playlists.find((x) => x.id === q.id);
    if (!p) return null;
    return { playlist: { ...p, entry: p.entry.map((id) => songs[id]) } };
  }
  if (method === "createPlaylist") {
    if (q.playlistId) {
      const p = playlists.find((x) => x.id === q.playlistId);
      if (p && q.songId !== undefined) {
        p.entry = [].concat(q.songId);
      }
      return {};
    }
    const id = "pl" + (playlists.length + 10);
    playlists.push({ id, name: q.name, owner: "liyp", songCount: 0, entry: [].concat(q.songId || []) });
    return { playlist: { id, name: q.name, owner: "liyp", songCount: playlists.at(-1).entry.length } };
  }
  if (method === "updatePlaylist") {
    const p = playlists.find((x) => x.id === q.playlistId);
    if (!p) throw new Error("playlist not found");
    if (q.name) p.name = q.name;
    if (q.songIdToAdd) {
      for (const id of [].concat(q.songIdToAdd)) p.entry.push(id);
    }
    if (q.songIndexToRemove !== undefined) {
      const indices = [].concat(q.songIndexToRemove).map(Number).sort((a, b) => b - a);
      for (const idx of indices) p.entry.splice(idx, 1);
    }
    return {};
  }
  if (method === "deletePlaylist") {
    playlists = playlists.filter((x) => x.id !== q.id);
    return {};
  }
  if (method === "getStarred2") {
    return { starred2: { song: stars.song.map((id) => songs[id]), album: [{ id: "al1", name: "我很忙", artist: "周杰伦", artistId: "ar1" }], artist: [{ id: "ar1", name: "周杰伦" }] } };
  }
  if (method === "star" || method === "unstar") {
    const on = method === "star";
    if (q.id) stars.song = on ? [...new Set([...stars.song, q.id])] : stars.song.filter((x) => x !== q.id);
    return {};
  }
  if (method === "scrobble" || method === "getInternetRadioStations") {
    if (method === "getInternetRadioStations") return { internetRadioStations: { internetRadioStation: [{ id: "ir1", name: "测试电台", streamUrl: "https://radio.example.com/stream.mp3" }] } };
    return {};
  }
  if (method === "getRandomSongs") return { randomSongs: { song: [songs.s1, songs.s2, songs.s3, songs.s4] } };
  if (method === "getSimilarSongs2") return { similarSongs2: { song: [songs.s2, songs.s3] } };
  if (method === "getSong") return { song: songs[q.id] };
  if (method === "getLyricsBySongId") {
    return {
      lyricsList: {
        structuredLyrics: [
          { kind: "main", lang: "zh", synced: true, line: [{ start: 1000, value: "素胚勾勒出青花笔锋浓转淡" }, { start: 4000, value: "瓶身描绘的牡丹一如你初妆" }] },
          { kind: "translation", lang: "en", synced: true, line: [{ start: 1010, value: "White embryo outlines blue" }, { start: 4020, value: "Peony painted on the vase" }] },
        ],
      },
    };
  }
  throw new Error("Unhandled method " + method);
}

function toMultiQuery(searchParams) {
  const out = {};
  for (const [k, v] of searchParams.entries()) {
    if (out[k] === undefined) out[k] = v;
    else if (Array.isArray(out[k])) out[k].push(v);
    else out[k] = [out[k], v];
  }
  return out;
}

const server = http.createServer((req, res) => {
  const u = new URL(req.url, "http://127.0.0.1");
  const q = toMultiQuery(u.searchParams);
  requests.push({ method: u.pathname, query: q, rawQuery: u.search });
  if (u.pathname === "/auth/login") {
    loginCount++;
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ token: "fake-native-jwt-token" }));
    return;
  }
  if (u.pathname === "/api/song") {
    res.setHeader("content-type", "application/json");
    res.setHeader("X-Total-Count", "1234");
    res.end(JSON.stringify([{ id: "s1", title: "青花瓷", artist: "周杰伦", artistId: "ar1", album: "我很忙", albumId: "al1", duration: 239, bitDepth: 24, sampleRate: 96000, year: 2007 }]));
    return;
  }
  if (u.pathname === "/api/album") {
    res.setHeader("content-type", "application/json");
    res.setHeader("X-Total-Count", "88");
    res.end(JSON.stringify([{ id: "al1", name: "我很忙", albumArtist: "周杰伦", albumArtistId: "ar1", maxYear: 2007 }]));
    return;
  }
  if (u.pathname === "/api/artist") {
    res.setHeader("content-type", "application/json");
    res.setHeader("X-Total-Count", "42");
    res.end(JSON.stringify([{ id: "ar1", name: "周杰伦", songCount: 128 }]));
    return;
  }
  if (u.pathname === "/api/playlist" && req.method === "POST") {
    let body = "";
    req.on("data", (c) => { body += c; });
    req.on("end", () => {
      const parsed = JSON.parse(body);
      playlists.push({ id: "sp_new_" + (playlists.length + 100), name: parsed.name, owner: "liyp", comment: parsed.comment || "", rules: parsed.rules, songCount: 3, entry: ["s1", "s2", "s3"] });
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ id: playlists.at(-1).id }));
    });
    return;
  }
  if (u.pathname === "/api/playlist") {
    res.setHeader("content-type", "application/json");
    res.setHeader("X-Total-Count", "1");
    res.end(JSON.stringify(playlists.filter((p) => Boolean(p.rules)).map((p) => ({ id: p.id, name: p.name, songCount: 3, rules: p.rules }))));
    return;
  }
  if (!u.pathname.startsWith("/rest/")) {
    res.statusCode = 404;
    res.end("not found");
    return;
  }
  const method = u.pathname.slice("/rest/".length).replace(/\.view$/, "");
  let out;
  try {
    out = handleApi(method, q);
  } catch (e) {
    out = null;
  }
  if (!out) {
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ "subsonic-response": { status: "failed", error: { code: 70, message: "not found" } } }));
    return;
  }
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify({ "subsonic-response": { status: "ok", version: "1.16.1", openSubsonic: true, ...out } }));
});

await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const baseUrl = `http://127.0.0.1:${server.address().port}`;

function setupSettings(extra = {}) {
  settingsStore.clear();
  settingsStore.set("server", baseUrl);
  settingsStore.set("username", "liyp");
  settingsStore.set("password", "secret");
  for (const [k, v] of Object.entries(extra)) settingsStore.set(k, String(v));
  storageStore.clear();
  plugin.setSetting({ key: "server", value: baseUrl });
}

const plugin = await import("../index.js");

test("setup error thrown when server missing", async () => {
  settingsStore.clear();
  await assert.rejects(() => plugin.search({ query: "青花瓷", kind: "tracks" }), (e) => e.code === "setup");
});

test("token auth signs requests with t and s, not plaintext password", async () => {
  setupSettings();
  await plugin.search({ query: "青花瓷", kind: "tracks" });
  const req = requests.at(-1);
  assert.ok(req.rawQuery.includes("t="));
  assert.ok(req.rawQuery.includes("s="));
  assert.ok(!req.rawQuery.includes("secret"));
});

test("album mapping never produces [object Object] when releaseDate is an object", async () => {
  setupSettings();
  const homePage = await plugin.home();
  const albumSection = homePage.sections.find((s) => s.albums && s.albums.length);
  assert.ok(albumSection, "home should have album sections");
  for (const al of albumSection.albums) {
    if (al.released !== undefined) {
      assert.match(al.released, /^\d{4}/, `bad released: ${al.released}`);
    }
    for (const ar of al.artists) {
      assert.equal(typeof ar.name, "string");
    }
  }
});

test("search supports tracks, albums, artists, playlists and pagination", async () => {
  setupSettings();
  const a = await plugin.search({ query: "周杰伦", kind: "albums", offset: 0 });
  assert.equal(a.albums[0].name, "我很忙");
  assert.ok(a.albums[0].imageUrl.includes("size=%7Bsize%7D") || a.albums[0].imageUrl.includes("{size}"));
  const p = await plugin.search({ query: "收藏", kind: "playlists" });
  assert.equal(p.playlists.length, 1);
  assert.equal(p.playlists[0].mine, true);
});

test("signIn and account lifecycle (plus auto-connect after setup)", async () => {
  setupSettings();
  assert.equal((await plugin.account()).id, "liyp"); // auto-connects on first account() call
  const acc = await plugin.signIn();
  assert.equal(acc.id, "liyp");
  assert.equal((await plugin.account()).page, "me");
  plugin.signOut();
  assert.equal(await plugin.account(), null); // explicit signOut prevents auto-login until settings change
  // Changing settings clears signedOut so auto-login kicks in again.
  plugin.setSetting({ key: "server", value: baseUrl });
  assert.equal((await plugin.account()).id, "liyp");
});

test("playlists CRUD, fixed liked playlist, remove and move by index", async () => {
  setupSettings();
  playlists = [{ id: "pl1", name: "我的收藏", owner: "liyp", songCount: 4, comment: "demo list", entry: ["s1", "s2", "s1", "s3"] }];
  const pls = await plugin.playlists();
  assert.equal(pls[0].fixed, true);
  assert.equal(pls[1].mine, true);
  assert.equal(pls[1].saved, true);

  const detail = await plugin.playlist({ id: "pl1" });
  assert.equal(detail.tracks.length, 4);

  // Move index 0 ("s1") to index 2 -> ["s2", "s1", "s1", "s3"]
  await plugin.movePlaylistTrack({ id: "pl1", from: 0, to: 2 });
  assert.deepEqual(playlists[0].entry, ["s2", "s1", "s1", "s3"]);

  // Remove by index works with duplicate tracks by clearing specific indices in mock order
  await plugin.removeFromPlaylist({ id: "pl1", trackIds: ["s2"] });
  assert.deepEqual(playlists[0].entry, ["s1", "s1", "s3"]);

  const created = await plugin.createPlaylist({ name: "新单" });
  assert.equal(created.name, "新单");
  await plugin.addToPlaylist({ id: created.id, trackIds: ["s1", "s2"] });
  assert.equal(playlists.find((p) => p.id === created.id).entry.length, 2);
  await plugin.renamePlaylist({ id: created.id, name: "改名后" });
  assert.equal(playlists.find((p) => p.id === created.id).name, "改名后");
  await plugin.deletePlaylist({ id: created.id });
  assert.equal(playlists.find((p) => p.id === created.id), undefined);
});

test("likes and liked pagination", async () => {
  setupSettings();
  stars.song = ["s1"];
  await plugin.like({ id: "s3", on: true });
  assert.equal(stars.song.includes("s3"), true);
  const likedMap = await plugin.isLiked({ ids: ["s1", "s3", "s2"] });
  assert.deepEqual(likedMap, { s1: true, s3: true, s2: false });
  const p = await plugin.liked({ offset: 0 });
  assert.ok(p.tracks.length >= 2);
});

test("stream quality mapping for lossless, high, standard and unsupported formats", async () => {
  setupSettings();
  const lossless = await plugin.stream({ id: "s1", quality: "lossless" });
  assert.equal(lossless.type, "flac");
  assert.equal(lossless.quality, "lossless");
  assert.ok(lossless.url.includes("format=raw"));
  assert.equal(lossless.gain, -5.2);

  const high = await plugin.stream({ id: "s1", quality: "high" });
  assert.equal(high.type, "mp3");
  assert.ok(high.url.includes("maxBitRate=320"));

  const standard = await plugin.stream({ id: "s1", quality: "standard" });
  assert.ok(standard.url.includes("maxBitRate=128"));

  // Unsupported raw format (ape) in lossless falls back to FLAC transcode instead of returning APE bytes
  const apeLossless = await plugin.stream({ id: "s4", quality: "lossless" });
  assert.equal(apeLossless.type, "flac");
  assert.ok(apeLossless.url.includes("format=flac"));
});

test("lyrics pairs translation lines and returns line timings", async () => {
  setupSettings({ externalLyrics: "off" });
  const res = await plugin.lyrics({ id: "s1" });
  assert.ok(Array.isArray(res.lines));
  assert.equal(res.lines.length, 2);
  assert.equal(res.lines[0].translation, "White embryo outlines blue");
});

test("browse pages return valid Browse shapes and home first section has tracks", async () => {
  setupSettings();
  const h = await plugin.home();
  assert.ok(h.sections[0].tracks.length > 0);

  for (const p of ["albums", "recent-albums", "newest-albums:50", "frequent-albums", "artists", "genres", "playlists-page", "discover", "me", "liked-artists", "genre:" + encodeURIComponent("流行") + ":0", "daily"]) {
    const b = await plugin.browse({ page: p });
    assert.ok(b.title !== undefined, `missing title for ${p}`);
    assert.ok(Array.isArray(b.sections), `missing sections for ${p}`);
  }

  const al = await plugin.album({ id: "al1" });
  assert.equal(al.album.name, "我很忙");
  assert.equal(al.tracks.length, 3);

  const ar = await plugin.artist({ id: "ar1" });
  assert.equal(ar.artist.name, "周杰伦");
  assert.ok(ar.albums.length >= 2);
  assert.ok(ar.tracks.length >= 1);
});

test("stations and stationNext work for built-in radios and internet radio stream", async () => {
  setupSettings();
  const st = await plugin.stations();
  assert.ok(st.length >= 4);
  const next = await plugin.stationNext({ id: st[1].id });
  assert.ok(next.length > 0);

  const netSt = st.find((s) => s.name === "测试电台");
  assert.ok(netSt);
  const stream = await plugin.stream({ id: netSt.id, quality: "high" });
  assert.equal(stream.url, "https://radio.example.com/stream.mp3");
  assert.equal(stream.type, "mp3");
});

test("browse caching avoids repeat network requests and invalidates on playlist writes", async () => {
  setupSettings();
  await plugin.browse({ page: "albums" });
  const countAfterFirst = requests.filter((r) => r.method.includes("getAlbumList2")).length;
  await plugin.browse({ page: "albums" });
  const countAfterSecond = requests.filter((r) => r.method.includes("getAlbumList2")).length;
  assert.equal(countAfterSecond, countAfterFirst, "second browse within TTL should hit memory cache");

  const beforePlaylistReqs = requests.filter((r) => r.method.includes("getPlaylists")).length;
  await plugin.playlists();
  await plugin.playlists();
  assert.equal(requests.filter((r) => r.method.includes("getPlaylists")).length - beforePlaylistReqs, 1, "playlists cached within TTL");

  await plugin.createPlaylist({ name: "缓存失效测试" });
  await plugin.playlists();
  assert.ok(requests.filter((r) => r.method.includes("getPlaylists")).length - beforePlaylistReqs >= 2, "createPlaylist invalidates playlists cache");
});

test("exclusive Navidrome pages (Hi-Res, Stats, Smart Playlists) and single-flight login", async () => {
  setupSettings();
  playlists.push({ id: "smart_pl_fixed", name: "智能固定测试", owner: "liyp", songCount: 2, entry: ["s1"], rules: { all: [{ gt: { playcount: 3 } }] } });
  loginCount = 0;
  const beforeLogins = loginCount;

  const hires = await plugin.browse({ page: "hires" });
  assert.ok(hires.sections.length >= 1);
  assert.ok(hires.sections[0].tracks.length > 0);
  assert.equal(typeof hires.sections[0].tracks[0].duration, "number");

  const stats = await plugin.browse({ page: "stats" });
  assert.ok(stats.description.length > 0);
  assert.ok(stats.sections.length >= 4);
  assert.equal(stats.sections.find((s) => s.artists)?.artists[0].name, "周杰伦");

  // Switch password so nativeSession key changes: concurrent nativeFetch calls share ONE /auth/login request.
  settingsStore.set("password", "secret2");
  plugin.setSetting({ key: "password", value: "secret2" });
  loginCount = 0;
  await Promise.all([plugin.browse({ page: "hires" }), plugin.browse({ page: "stats" })]);
  assert.equal(loginCount, 1, `concurrent native calls should login once, got ${loginCount}`);
  settingsStore.set("password", "secret");

  const plPage = await plugin.browse({ page: "playlists-page" });
  const smartSec = plPage.sections.find((s) => s.title === "智能歌单" || s.title === "Smart Playlists");
  assert.ok(smartSec, "smart playlists section should be present");
  const detail = await plugin.playlist({ id: "pl1" });
  const smartDetail = await plugin.playlist({ id: "smart_pl_fixed" });
  assert.ok(smartDetail.description.includes("Smart") || smartDetail.description.includes("智能"));

  // Genre & decade radio stations exist and next batch uses genre/year filters
  const sts = await plugin.stations();
  const gr = sts.find((x) => x.id.includes(":genre:"));
  assert.ok(gr);
  const gTracks = await plugin.stationNext({ id: gr.id });
  assert.ok(Array.isArray(gTracks));
  assert.ok(requests.some((r) => r.query.genre && r.query.genre === "流行"));

  // Cache hit: second call to stats within TTL shouldn't re-fetch native data
  const beforeReqs = requests.length;
  await plugin.browse({ page: "stats" });
  assert.equal(requests.length, beforeReqs, "second stats browse should hit cache");
});

test("createPlaylist supports Smart Playlist templates & custom year ranges via native API", async () => {
  setupSettings();
  playlists = [{ id: "pl1", name: "普通歌单", owner: "liyp", songCount: 1, entry: ["s1"] }];

  // Template keyword (unplayed) creates a real smart playlist via POST /api/playlist
  const created = await plugin.createPlaylist({ name: "unplayed" });
  assert.ok(created.id.startsWith("sp_new_"), "should return native smart playlist id");
  assert.equal(created.name, "冷门宝藏");
  const stored = playlists.find((p) => p.id === created.id);
  assert.equal(stored.rules.all[0].is.playcount, 0);

  // Custom year range 1985-1995
  const yr = await plugin.createPlaylist({ name: "1985-1995" });
  const yrStored = playlists.find((p) => p.id === yr.id);
  assert.deepEqual(yrStored.rules.all[0].inTheRange.year, [1985, 1995]);

  // Normal name still creates a normal Subsonic playlist (no rules)
  const normal = await plugin.createPlaylist({ name: "我的日常跑步" });
  assert.ok(normal.id.startsWith("pl"), "normal playlist goes through Subsonic createPlaylist");
  const nStored = playlists.find((p) => p.id === normal.id);
  assert.equal(nStored.rules, undefined);

  // Adding tracks to a smart playlist should throw a friendly unavailable error
  await assert.rejects(() => plugin.addToPlaylist({ id: created.id, trackIds: ["s1"] }), (e) => e.code === "unavailable");

  // Smart guide and template preview pages render cleanly
  const guide = await plugin.browse({ page: "smart-guide" });
  assert.ok(guide.sections[0].links.length >= 8);
  const prev = await plugin.browse({ page: "smart-preview:80s" });
  assert.ok(Array.isArray(prev.sections[0].tracks));

  // Radio naming no longer claims to be server broadcast stations
  const sts = await plugin.stations();
  assert.ok(sts.some((st) => st.description.includes("曲库随机")));
});

test.after(() => {
  server.close();
});
