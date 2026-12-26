// Home, sidebar pages, browse pages and album/artist detail pages.
// All pages are served from a bounded in-memory TTL cache to avoid redundant requests and flicker.

import { PAGE_SIZE, cached, list, t } from "./config.js";
import { stationNext } from "./radio.js";
import { previewSmartTemplate, smartGuidePage } from "./smart.js";
import { toAlbum, toArtist, toTrack } from "./mappers.js";
import { fetchPlaylists, getLikedArtistIds } from "./playlists.js";
import { fetchNativePlaylistsMeta, hiresTracks, losslessFlacTracks, libraryOverview, recentSongPlays, topArtistsBySize, topSongsByPlays, unplayedGems } from "./navidrome.js";
import { avatarUrl, coverUrl, optionalRequest, request } from "./subsonic.js";

function pageLinks(offset, hasMore, prefix) {
  const links = [];
  if (offset > 0) {
    const prevOffset = Math.max(0, offset - PAGE_SIZE);
    links.push({ title: t("Previous page", "上一页"), page: prevOffset === 0 ? prefix : `${prefix}:${prevOffset}` });
  }
  if (hasMore) {
    links.push({ title: t("Next page", "下一页"), page: `${prefix}:${offset + PAGE_SIZE}` });
  }
  return links;
}

export function home() {
  return cached("page:home", 60 * 1000, async () => {
    const [newest, recentAlbums, frequent, starred, allPlaylists, dailyTracks] = await Promise.all([
      request("getAlbumList2", { type: "newest", size: 18 }),
      request("getAlbumList2", { type: "recent", size: 18 }),
      request("getAlbumList2", { type: "frequent", size: 18 }),
      request("getAlbumList2", { type: "starred", size: 12 }),
      fetchPlaylists(),
      dailyPicksTracks(20),
    ]);
    const sections = [];
    if (dailyTracks.length) {
      sections.push({
        title: t("Daily Picks", "每日推荐"),
        pageTitle: t("Daily Picks", "每日推荐"),
        subtitle: t("Picked from your favourites and library", "从你的喜好与曲库中精选"),
        tracks: dailyTracks,
        morePage: "daily",
      });
    }
    sections.push(
      { title: t("Recently Played", "最近播放"), albums: list(recentAlbums.albumList2?.album).map(toAlbum), morePage: "recent-albums" },
      { title: t("Recently Added", "最近添加"), albums: list(newest.albumList2?.album).map(toAlbum), morePage: "newest-albums" },
      { title: t("Most Played", "最多播放"), albums: list(frequent.albumList2?.album).map(toAlbum), morePage: "frequent-albums" },
      { title: t("Favorite Albums", "我喜欢的专辑"), albums: list(starred.albumList2?.album).map(toAlbum) },
      { title: t("My Playlists", "我的歌单"), playlists: allPlaylists.filter((p) => p.mine).slice(0, 12) },
    );
    return { title: t("Discover", "发现音乐"), sections };
  });
}

// Deterministic per-day seed so Daily Picks doesn't change on every visit or page switch.
function seededRandom(seed) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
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
  const daySeed = Math.floor(Date.now() / 86400000);
  return cached(`daily:${daySeed}:${limit}`, 30 * 60 * 1000, async () => {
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
      const seen = new Set();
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
  const index = await cached("artists:index", 5 * 60 * 1000, async () => {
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
    total: index.length,
  };
}

async function albumListPage(pageKey, type, title, offset = 0, extraParams = {}) {
  const d = await request("getAlbumList2", { type, size: PAGE_SIZE + 1, offset, ...extraParams });
  const items = list(d.albumList2?.album);
  const hasMore = items.length > PAGE_SIZE;
  const links = pageLinks(offset, hasMore, pageKey);
  return {
    title,
    subtitle: offset ? `${t("Page", "第")} ${Math.floor(offset / PAGE_SIZE) + 1} ${t("page", "页")}` : "",
    sections: [
      { albums: items.slice(0, PAGE_SIZE).map(toAlbum), empty: t("No albums here.", "暂无专辑。") },
      ...(links.length ? [{ links }] : []),
    ],
  };
}

export function browse({ page = "" } = {}) {
  return cached(`page:${page}`, 60 * 1000, () => buildBrowse(page));
}

async function buildBrowse(page) {
  if (!page) return home();

  // Clean album grids (no link cards for sorting).
  if (page === "albums" || /^albums:\d+$/.test(page)) {
    const offset = page === "albums" ? 0 : Number(page.split(":")[1]) || 0;
    return albumListPage("albums", "alphabeticalByName", t("Albums", "专辑"), offset);
  }
  if (page === "recent-albums" || /^recent-albums:\d+$/.test(page)) {
    const offset = page === "recent-albums" ? 0 : Number(page.split(":")[1]) || 0;
    return albumListPage("recent-albums", "recent", t("Recently Played", "最近播放"), offset);
  }
  if (page === "newest-albums" || /^newest-albums:\d+$/.test(page)) {
    const offset = page === "newest-albums" ? 0 : Number(page.split(":")[1]) || 0;
    return albumListPage("newest-albums", "newest", t("Recently Added", "最近添加"), offset);
  }
  if (page === "frequent-albums" || /^frequent-albums:\d+$/.test(page)) {
    const offset = page === "frequent-albums" ? 0 : Number(page.split(":")[1]) || 0;
    return albumListPage("frequent-albums", "frequent", t("Most Played", "最多播放"), offset);
  }

  if (page === "daily") {
    return { title: t("Daily Picks", "每日推荐"), sections: [{ tracks: await dailyPicksTracks(20) }] };
  }

  if (page === "artists" || /^artists:\d+$/.test(page)) {
    const offset = page === "artists" ? 0 : Number(page.split(":")[1]) || 0;
    const res = await loadArtistsPage(offset);
    const links = pageLinks(offset, res.more, "artists");
    return {
      title: t("Artists", "艺人"),
      subtitle: res.total ? `${res.total} ${t("artists", "位艺人")}` : "",
      sections: [
        { artists: res.artists, empty: t("No artists in the library.", "曲库中没有艺人。") },
        ...(links.length ? [{ links }] : []),
      ],
    };
  }

  if (page === "liked-artists") {
    const s = await cached("starred:artists", 60 * 1000, async () => list((await request("getStarred2")).starred2?.artist));
    return { title: t("Favorite Artists", "我喜欢的艺人"), sections: [{ artists: s.map(toArtist), empty: t("You haven't liked any artists yet.", "还没有收藏艺人。") }] };
  }

  if (page === "genres") {
    const d = await request("getGenres");
    const genres = list(d.genres?.genre).filter((g) => g.value).sort((a, b) => (b.songCount || 0) - (a.songCount || 0));
    return {
      title: t("Genres", "流派"),
      sections: [{
        links: genres.map((g) => ({
          title: g.value,
          subtitle: g.songCount ? `${g.songCount} ${t("songs", "首歌曲")}` : "",
          page: `genre:${encodeURIComponent(g.value)}:0`,
        })),
        empty: t("No genres tagged in the library.", "曲库还没有标记流派标签。"),
      }],
    };
  }

  if (page.startsWith("genre:")) {
    const parts = page.split(":");
    const genre = decodeURIComponent(parts[1] || "");
    const offset = Math.max(0, Number(parts[2]) || 0);
    const [songs, albums] = await Promise.all([
      request("getSongsByGenre", { genre, count: PAGE_SIZE + 1, offset }),
      request("getAlbumList2", { type: "byGenre", genre, size: 18, offset: 0 }),
    ]);
    const listSongs = list(songs.songsByGenre?.song);
    const links = pageLinks(offset, listSongs.length > PAGE_SIZE, `genre:${parts[1]}`);
    return {
      title: genre,
      sections: [
        { title: t("Songs", "歌曲"), tracks: listSongs.slice(0, PAGE_SIZE).map(toTrack), empty: t("No songs in this genre.", "该流派下暂无歌曲。") },
        { title: t("Albums", "专辑"), albums: list(albums.albumList2?.album).map(toAlbum) },
        ...(links.length ? [{ links }] : []),
      ],
    };
  }

  if (page === "playlists-page") {
    const [all, metaMap] = await Promise.all([fetchPlaylists(), fetchNativePlaylistsMeta().catch(() => null)]);
    const smart = metaMap ? all.filter((p) => metaMap.get(String(p.id))?.isSmart) : [];
    const smartIds = new Set(smart.map((p) => String(p.id)));
    const mine = all.filter((p) => p.mine && !smartIds.has(String(p.id)));
    const others = all.filter((p) => !p.mine && !smartIds.has(String(p.id)));
    return {
      title: t("Playlists", "歌单"),
      sections: [
        ...(smart.length ? [{ title: t("Smart Playlists", "智能歌单"), playlists: smart, morePage: "smart-guide" }] : [{ title: t("Smart Playlists", "智能歌单"), morePage: "smart-guide", empty: t("Create automatic rule-based playlists", "创建由规则自动更新的智能歌单") }]),
        { title: t("My Playlists", "我的歌单"), playlists: mine, empty: t("No playlists created yet.", "还没有创建歌单。") },
        ...(others.length ? [{ title: t("Other Playlists", "其他歌单"), playlists: others }] : []),
      ],
    };
  }

  // --- Navidrome-exclusive pages (with graceful Subsonic fallbacks) ---

  if (page === "hires") {
    const [overview, hiresPage, flacPage] = await Promise.all([
      libraryOverview().catch(() => null),
      hiresTracks(0).catch(() => null),
      losslessFlacTracks(0).catch(() => null),
    ]);
    const subParts = [];
    if (overview) subParts.push(`${overview.hires} ${t("24-bit+ tracks in library", "首 24bit+ 高解析音频")}`, `${overview.flac} ${t("FLAC tracks", "首 FLAC 无损")}`);
    return {
      title: t("Hi-Res Library", "Hi-Res 高解析"),
      subtitle: subParts.join(" · "),
      sections: [
        ...(hiresPage ? [{ title: t("24-bit Hi-Res Tracks", "24bit 高解析单曲"), tracks: hiresPage.tracks.slice(0, 20), morePage: "hires-songs" }] : []),
        ...(flacPage ? [{ title: t("Recently Added FLAC", "最新入库无损 FLAC"), tracks: flacPage.tracks.slice(0, 20), morePage: "flac-songs" }] : []),
      ],
    };
  }

  if (page === "hires-songs" || page.startsWith("hires-songs:")) {
    const offset = Number(page.split(":")[1]) || 0;
    const res = await hiresTracks(offset);
    return tracksPage(t("24-bit Hi-Res Tracks", "24bit 高解析单曲"), res, "hires-songs", offset);
  }

  if (page === "flac-songs" || page.startsWith("flac-songs:")) {
    const offset = Number(page.split(":")[1]) || 0;
    const res = await losslessFlacTracks(offset);
    return tracksPage(t("FLAC Lossless Tracks", "FLAC 无损单曲"), res, "flac-songs", offset);
  }

  if (page === "stats") {
    const [overview, top, recentPlays, unplayed, topArts] = await Promise.all([
      libraryOverview().catch(() => null),
      topSongsByPlays(0).catch(() => null),
      recentSongPlays(0).catch(() => null),
      unplayedGems(0).catch(() => null),
      topArtistsBySize(0).catch(() => null),
    ]);
    const descLines = [];
    if (overview) {
      descLines.push(`${t("Library scale", "曲库规模")}: ${overview.songs} ${t("songs", "首歌曲")} · ${overview.albums} ${t("albums", "张专辑")} · ${overview.artists} ${t("artists", "位艺人")}`);
      descLines.push(`${t("Formats", "音频规格")}: FLAC ${overview.flac} (${Math.round((overview.flac / Math.max(1, overview.songs)) * 100)}%) · 24bit+ ${overview.hires} (${Math.round((overview.hires / Math.max(1, overview.songs)) * 100)}%)`);
    } else {
      descLines.push(t("Native Navidrome stats unavailable for this sign-in mode.", "当前登录方式无法读取曲库统计（需账号密码登录）。"));
    }
    return {
      title: t("Listening & Library Stats", "听歌数据"),
      description: descLines.join("\n"),
      sections: [
        ...(top ? [{ title: t("Your Most Played Songs", "我最常听的单曲"), tracks: top.tracks.slice(0, 20), morePage: "top-songs" }] : []),
        ...(unplayed ? [{ title: t("Unplayed Treasures", "从未播放过的宝藏"), subtitle: t("Songs in your library with zero plays", "曲库里还没有被播放过的冷门歌曲"), tracks: unplayed.tracks.slice(0, 20), morePage: "unplayed-songs" }] : []),
        ...(recentPlays ? [{ title: t("Recent Track Plays", "最近单曲播放记录"), tracks: recentPlays.tracks.slice(0, 15), morePage: "recent-songs" }] : []),
        ...(topArts ? [{ title: t("Artists with Most Songs", "曲库作品最多的艺人"), artists: topArts.artists.slice(0, 30), morePage: "top-artists" }] : []),
      ],
    };
  }

  if (page === "top-songs" || page.startsWith("top-songs:")) {
    const offset = Number(page.split(":")[1]) || 0;
    return tracksPage(t("Your Most Played Songs", "我最常听的单曲"), await topSongsByPlays(offset), "top-songs", offset);
  }
  if (page === "unplayed-songs" || page.startsWith("unplayed-songs:")) {
    const offset = Number(page.split(":")[1]) || 0;
    return tracksPage(t("Unplayed Treasures", "从未播放过的宝藏"), await unplayedGems(offset), "unplayed-songs", offset);
  }
  if (page === "recent-songs" || page.startsWith("recent-songs:")) {
    const offset = Number(page.split(":")[1]) || 0;
    return tracksPage(t("Recent Track Plays", "最近单曲播放记录"), await recentSongPlays(offset), "recent-songs", offset);
  }
  if (page === "top-artists" || page.startsWith("top-artists:")) {
    const offset = Number(page.split(":")[1]) || 0;
    const res = await topArtistsBySize(offset);
    if (!res) return { title: t("Top Artists", "艺人排行"), sections: [{ empty: t("Unavailable", "暂不可用") }] };
    const links = pageLinks(offset, res.more, "top-artists");
    return {
      title: t("Artists with Most Songs", "曲库作品最多的艺人"),
      sections: [
        { artists: res.artists },
        ...(links.length ? [{ links }] : []),
      ],
    };
  }

  if (page === "smart-guide") {
    return smartGuidePage();
  }
  if (page.startsWith("smart-preview:")) {
    return previewSmartTemplate(page.slice("smart-preview:".length));
  }

  if (page === "discover") {
    // Cache random mix per 5-minute slot so revisiting within a session doesn't reshuffle every time.
    const slot = Math.floor(Date.now() / (5 * 60 * 1000));
    return cached(`discover:${slot}`, 5 * 60 * 1000, async () => {
      const [randAlbums, randSongs] = await Promise.all([
        request("getAlbumList2", { type: "random", size: 24 }),
        request("getRandomSongs", { size: 40 }),
      ]);
      return {
        title: t("Random Mix", "随机漫游"),
        sections: [
          { title: t("Random Songs", "随机歌曲"), tracks: list(randSongs.randomSongs?.song).map(toTrack) },
          { title: t("Random Albums", "随机专辑"), albums: list(randAlbums.albumList2?.album).map(toAlbum) },
        ],
      };
    });
  }

  if (page === "me") {
    const [accountRes, recentAlbums, frequentAlbums, starred, allPlaylists] = await Promise.all([
      request("getUser", {}).catch(() => null),
      request("getAlbumList2", { type: "recent", size: 12 }),
      request("getAlbumList2", { type: "frequent", size: 12 }),
      request("getStarred2"),
      fetchPlaylists(),
    ]);
    const user = accountRes?.user || {};
    const st = starred.starred2 || {};
    return {
      title: user.username || t("My Page", "我的音乐"),
      imageUrl: avatarUrl(user.username || "", 300),
      description: [user.email].filter(Boolean).join("\n"),
      sections: [
        { title: t("Recently Played", "最近播放"), albums: list(recentAlbums.albumList2?.album).map(toAlbum) },
        { title: t("Most Played", "最多播放"), albums: list(frequentAlbums.albumList2?.album).map(toAlbum) },
        { title: t("Liked Songs", "喜欢的音乐"), tracks: list(st.song).slice(0, 20).map(toTrack) },
        { title: t("Favorite Albums", "喜欢的专辑"), albums: list(st.album).slice(0, 20).map(toAlbum) },
        { title: t("Favorite Artists", "喜欢的艺人"), artists: list(st.artist).slice(0, 20).map(toArtist), morePage: "liked-artists" },
        { title: t("My Playlists", "我的歌单"), playlists: allPlaylists.filter((p) => p.mine) },
      ],
    };
  }

  const err = new Error(t("Page not found.", "页面不存在。"));
  err.code = "unavailable";
  throw err;
}

function tracksPage(title, res, basePage, offset = 0) {
  if (!res) {
    return {
      title,
      sections: [{ empty: t("This view requires username and password sign-in on Navidrome.", "此列表需要使用账号密码登录 Navidrome 后查看。") }],
    };
  }
  const links = pageLinks(offset, res.more, basePage);
  const subParts = [];
  if (res.total !== undefined) subParts.push(`${t("Total", "共")} ${res.total} ${t("tracks", "首")}`);
  if (offset) subParts.push(`${t("Page", "第")} ${Math.floor(offset / PAGE_SIZE) + 1} ${t("page", "页")}`);
  return {
    title,
    subtitle: subParts.join(" · "),
    sections: [
      { tracks: res.tracks, empty: t("No tracks found.", "没有找到歌曲。") },
      ...(links.length ? [{ links }] : []),
    ],
  };
}

export function album({ id }) {
  return cached(`album:${id}`, 120 * 1000, async () => {
    const d = await request("getAlbum", { id });
    const al = d.album;
    if (!al) {
      const err = new Error(t("Album not found.", "专辑不存在。"));
      err.code = "unavailable";
      throw err;
    }
    const songs = list(al.song);
    return {
      album: toAlbum(al),
      tracks: songs.sort((a, b) => (Number(a.discNumber) || 1) - (Number(b.discNumber) || 1) || (Number(a.track) || 0) - (Number(b.track) || 0)).map(toTrack),
    };
  });
}

async function artistTopTracks(artistId, artistName, limit = 30) {
  const name = artistName || (await request("getArtist", { id: artistId }).then((r) => r.artist?.name).catch(() => ""));
  const top = await optionalRequest("getTopSongs", { artist: name, count: limit });
  const topSongs = list(top?.topSongs?.song);
  if (topSongs.length) return topSongs.slice(0, limit).map(toTrack);

  const d = await request("getArtist", { id: artistId });
  const albums = list(d.artist?.album).slice(0, 5);
  const pages = await Promise.all(albums.map((a) => request("getAlbum", { id: a.id }, { timeoutMs: 6000 }).catch(() => null)));
  const tracks = pages.flatMap((p) => list(p?.album?.song));
  const seen = new Set();
  const out = [];
  for (const s of tracks) {
    if (!seen.has(String(s.id))) { seen.add(String(s.id)); out.push(toTrack(s)); }
    if (out.length >= limit) break;
  }
  return out;
}

export function artist({ id }) {
  return cached(`artist:${id}`, 120 * 1000, async () => {
    const [d, starred] = await Promise.all([
      request("getArtist", { id }),
      request("getStarred2").catch(() => null),
    ]);
    const ar = d.artist;
    if (!ar) {
      const err = new Error(t("Artist not found.", "艺人不存在。"));
      err.code = "unavailable";
      throw err;
    }
    const likedArtists = list(starred?.starred2?.artist).map((a) => String(a.id));
    const artistObj = toArtist({ id: ar.id, name: ar.name, starred: ar.starred || likedArtists.includes(String(id)), imageAbsent: true });
    if (list(ar.album)[0]?.coverArt) {
      artistObj.imageUrl = coverUrl(list(ar.album)[0].coverArt);
    }
    const tracks = await artistTopTracks(id, ar.name, 30);
    const albums = list(ar.album)
      .map(toAlbum)
      .sort((a, b) => String(b.released || "").localeCompare(String(a.released || "")))
      .slice(0, 60);
    return { artist: artistObj, tracks, albums };
  });
}
