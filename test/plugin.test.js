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

// 原生 /api/song 的假数据：带播放统计，供推荐引擎与统计页使用。
// 播放时间用相对当前时刻的偏移，避免测试随真实日期漂移。
const daysAgo = (n) => new Date(Date.now() - n * 86400000).toISOString();
const nativeSongs = [
  { id: "s1", title: "青花瓷", artist: "周杰伦", artistId: "ar1", album: "我很忙", albumId: "al1", duration: 239, bitDepth: 24, sampleRate: 96000, year: 2007, genre: "国语流行乐", playCount: 12, playDate: daysAgo(60) },
  { id: "s2", title: "晴天", artist: "周杰伦", artistId: "ar1", album: "叶惠美", albumId: "al2", duration: 269, bitDepth: 16, sampleRate: 44100, year: 2003, genre: "国语流行乐", playCount: 5, playDate: daysAgo(2) },
  { id: "s3", title: "成都", artist: "赵雷", artistId: "ar2", album: "成都", albumId: "al3", duration: 328, bitDepth: 16, sampleRate: 44100, year: 2016, genre: "民谣", playCount: 0 },
  { id: "s4", title: "富士山下", artist: "陈奕迅", artistId: "ar3", album: "What's Going On...?", albumId: "al4", duration: 258, bitDepth: 16, sampleRate: 44100, year: 2006, genre: "粤语流行", playCount: 0 },
];

// 推荐引擎测试数据：常听艺人（ar1 周杰伦 / ar4 林俊杰）与其他艺人（ar3 陈奕迅 / ar5 王菲）
// 各补 8 首同流派曲目，保证「为你推荐」「同艺人深挖」「换个口味」三个区块都有足够候选。
function makeSong(id, artist, artistId, i) {
  return {
    id, title: `${artist}曲${i}`, artist, artistId,
    album: `${artist}专辑${i}`, albumId: `al-${id}`,
    duration: 240, bitDepth: 16, sampleRate: 44100,
    year: 2000 + i, genre: "国语流行乐", playCount: 0,
  };
}
for (let i = 0; i < 8; i++) {
  nativeSongs.push(makeSong(`j${i}`, "周杰伦", "ar1", i));
  nativeSongs.push(makeSong(`l${i}`, "林俊杰", "ar4", i));
  nativeSongs.push(makeSong(`e${i}`, "陈奕迅", "ar3", i));
  nativeSongs.push(makeSong(`w${i}`, "王菲", "ar5", i));
}

// 复刻 Navidrome 原生 /api/song 的筛选、排序与分页语义（含 playCount 升序把未播放排最前）。
function nativeSongList(q) {
  let rows = nativeSongs.slice();
  if (q.artist_id) rows = rows.filter((s) => s.artistId === q.artist_id);
  if (q.album_id) rows = rows.filter((s) => s.albumId === q.album_id);
  if (q.genre) rows = rows.filter((s) => s.genre === q.genre);
  if (q.year) rows = rows.filter((s) => String(s.year) === String(q.year));
  if (q.bit_depth) rows = rows.filter((s) => String(s.bitDepth) === String(q.bit_depth));
  if (q.suffix) rows = rows.filter((s) => s.suffix === q.suffix);
  if (q.starred === "true") rows = rows.filter((s) => stars.song.includes(s.id));
  const sort = q._sort || "";
  const dir = String(q._order || "ASC").toUpperCase() === "DESC" ? -1 : 1;
  const key = (s) => {
    if (sort === "playCount") return s.playCount || 0;
    if (sort === "playDate") return s.playDate ? Date.parse(s.playDate) : 0;
    if (sort === "starred") return stars.song.includes(s.id) ? 1 : 0;
    if (sort === "sample_rate") return s.sampleRate || 0;
    return 0;
  };
  if (sort && sort !== "random") rows.sort((a, b) => (key(a) - key(b)) * dir);
  return rows;
}

// 把原生假数据转成 Subsonic Child 形状（推荐引擎会从 Subsonic 侧读取播放统计）。
function toSubsonicSong(n) {
  return {
    id: n.id, title: n.title, artist: n.artist, artistId: n.artistId,
    album: n.album, albumId: n.albumId, coverArt: n.albumId,
    duration: n.duration, year: n.year, genre: n.genre,
    playCount: n.playCount, played: n.playDate,
  };
}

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
    if (type === "frequent") {
      // 常听专辑：带播放次数、流派与年代，推荐引擎据此构建品味画像
      const frequent = [
        { id: "al1", name: "我很忙", artist: "周杰伦", artistId: "ar1", coverArt: "al1", year: 2007, genre: "国语流行乐", playCount: 12 },
        { id: "al2", name: "叶惠美", artist: "周杰伦", artistId: "ar1", coverArt: "al2", year: 2003, genre: "国语流行乐", playCount: 5 },
        { id: "al7", name: "第二天堂", artist: "林俊杰", artistId: "ar4", coverArt: "al7", year: 2004, genre: "国语流行乐", playCount: 3 },
      ];
      return { albumList2: { album: frequent } };
    }
    return { albumList2: { album: type === "byGenre" ? list.slice(0, 1) : list } };
  }
  if (method === "getAlbum") return { album: { id: q.id || "al1", name: "我很忙", artist: "周杰伦", artistId: "ar1", coverArt: "al1", year: 2007, song: [songs.s2, { ...songs.s1, track: 2 }, songs.s1].map((s, i) => ({ ...s, id: ["s2", "s3", "s1"][i] })) } };
  if (method === "getArtists") return { artists: { index: [{ name: "Z", artist: [{ id: "ar1", name: "周杰伦" }] }, { name: "Z2", artist: [{ id: "ar2", name: "赵雷" }] }] } };
  if (method === "getArtist") return { artist: { id: q.id || "ar1", name: "周杰伦", starred: true, album: [{ id: "al1", name: "我很忙", year: 2007, coverArt: "al1" }, { id: "al2", name: "叶惠美", year: 2003, coverArt: "al2" }] } };
  if (method === "getArtistInfo2") return { artistInfo2: { biography: "华语歌手", similarArtist: [{ id: "ar3", name: "林俊杰" }] } };
  if (method === "getTopSongs") return { topSongs: { song: [songs.s1, songs.s3] } };
  if (method === "getGenres") return { genres: { genre: [{ value: "流行", songCount: 100 }, { value: "摇滚", songCount: 50 }] } };
  if (method === "getSongsByGenre") {
    const offset = Number(q.offset) || 0;
    const count = Number(q.count) || 20;
    const rows = nativeSongs.filter((s) => s.genre === q.genre).slice(offset, offset + count);
    return { songsByGenre: { song: rows.map(toSubsonicSong) } };
  }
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
    const starredSongs = stars.song.map((id) => {
      const n = nativeSongs.find((x) => x.id === id);
      return n ? toSubsonicSong(n) : songs[id];
    });
    return { starred2: { song: starredSongs, album: [{ id: "al1", name: "我很忙", artist: "周杰伦", artistId: "ar1" }], artist: [{ id: "ar1", name: "周杰伦" }] } };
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

function handleRequest(req, res) {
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
    const rows = nativeSongList(q);
    const start = Number(q._start) || 0;
    const end = q._end === undefined ? rows.length : Number(q._end);
    res.setHeader("content-type", "application/json");
    res.setHeader("X-Total-Count", String(rows.length));
    res.end(JSON.stringify(rows.slice(start, end)));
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
}

// 包一层 try/catch：假服务器里任何未处理的异常都会让请求一直挂到客户端超时，
// 直接返回 500 能让测试立刻失败并打印原因。
const server = http.createServer((req, res) => {
  try {
    handleRequest(req, res);
  } catch (e) {
    console.error("fake server error:", req.url, e);
    res.statusCode = 500;
    res.end("error");
  }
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
  assert.equal(pls.length, 1, "playlists() must ONLY contain real playlists from server");
  assert.equal(pls[0].name, "我的收藏");
  assert.equal(pls[0].mine, true);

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

test("exclusive Navidrome pages (Hi-Res, Stats) and single-flight login", async () => {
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
  assert.ok(plPage.sections.some((sec) => sec.playlists && sec.playlists.length > 0));

  // Plugin must NOT export stations (sidebar radio page removed)
  assert.equal(plugin.stations, undefined);
  assert.equal(plugin.stationNext, undefined);

  // Cache hit: second call to stats within TTL shouldn't re-fetch native data
  const beforeReqs = requests.length;
  await plugin.browse({ page: "stats" });
  assert.equal(requests.length, beforeReqs, "second stats browse should hit cache");
});

test("manifest navigation has no Radio/Playlists-smart items and createPlaylist only creates normal playlists", async () => {
  setupSettings();
  const manifest = JSON.parse(await readFile(new URL("../plugin.json", import.meta.url), "utf8"));
  assert.equal(manifest.navigation.some((n) => n.builtin === "stations"), false);

  playlists = [{ id: "pl1", name: "普通歌单", owner: "liyp", songCount: 1, entry: ["s1"] }];
  const created = await plugin.createPlaylist({ name: "unplayed" });
  assert.ok(created.id.startsWith("pl"), "createPlaylist always creates a normal server playlist");
  const stored = playlists.find((p) => p.id === created.id);
  assert.equal(stored.rules, undefined);
  assert.equal(stored.name, "unplayed");

  // Playlists listing matches exact server playlists (no extra virtual "Liked Songs")
  const list = await plugin.playlists();
  assert.equal(list.length, playlists.length);
  assert.ok(!list.some((p) => p.fixed));
});

test("recommendation engine ranks by artist affinity and skips recently played tracks", async () => {
  setupSettings();
  stars.song = ["s1"];

  const page = await plugin.browse({ page: "recommend" });
  assert.equal(page.title, "推荐");

  const main = page.sections.find((s) => s.title === "为你推荐");
  assert.ok(main, "missing main recommendation section");
  const ids = main.tracks.map((t) => t.id);
  // 最近 14 天播放过的 s2 必须被排除
  assert.ok(!ids.includes("s2"), "recently played track must be excluded");
  // 常听艺人（周杰伦）的未播放曲目应排在最前
  assert.equal(main.tracks[0].artists[0].name, "周杰伦", `expected the top-played artist first, got ${main.tracks[0].artists[0].name}`);
  assert.ok(!["s1", "s2"].includes(ids[0]), "already-played tracks must not lead the list");

  // 同艺人深挖只包含常听艺人（周杰伦、林俊杰）的曲目
  const topNames = ["周杰伦", "林俊杰"];
  const deep = page.sections.find((s) => s.title === "同艺人深挖");
  assert.ok(deep && deep.tracks.length > 0, "missing artist deep-dive section");
  assert.ok(deep.tracks.every((t) => t.artists.some((a) => topNames.includes(a.name))));

  // 换个口味不包含常听艺人
  const explore = page.sections.find((s) => s.title === "换个口味");
  assert.ok(explore && explore.tracks.length > 0, "missing explore section");
  assert.ok(explore.tracks.every((t) => !t.artists.some((a) => topNames.includes(a.name))));

  // 收藏但 30 天以上没听 → 遗忘的收藏
  const forgotten = page.sections.find((s) => s.title === "遗忘的收藏");
  assert.ok(forgotten && forgotten.tracks.some((t) => t.id === "s1"));

  // 换一批链接存在
  const links = page.sections.find((s) => s.links);
  assert.ok(links.links.some((l) => l.page === "recommend:1"));
});

test("home daily picks use the recommendation engine and legacy daily page still resolves", async () => {
  setupSettings();
  stars.song = ["s1"];

  const h = await plugin.home();
  const daily = h.sections[0];
  assert.equal(daily.title, "每日推荐");
  assert.ok(daily.tracks.length > 0);
  assert.equal(daily.morePage, "recommend");

  // 旧链接 daily 重定向到新推荐页
  const legacy = await plugin.browse({ page: "daily" });
  assert.equal(legacy.title, "推荐");

  const more = await plugin.browse({ page: "recommend-more" });
  assert.equal(more.title, "完整推荐列表");
  assert.ok(more.sections[0].tracks.length > 0);
});

test.after(() => {
  server.close();
});
