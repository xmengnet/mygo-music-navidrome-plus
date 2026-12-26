// Home, sidebar pages, browse pages and album/artist detail pages.

import { PAGE_SIZE, cached, list, setting, t } from "./config.js";
import { genreRadioId, stationNext } from "./radio.js";
import { toAlbum, toArtist, toTrack } from "./mappers.js";
import { fetchPlaylists, getLikedArtistIds } from "./playlists.js";
import { avatarUrl, coverUrl, optionalRequest, request } from "./subsonic.js";

const ALBUM_SORTS = [
  { key: "newest", label: () => t("Recently Added", "最近添加") },
  { key: "recent", label: () => t("Recently Played", "最近播放") },
  { key: "frequent", label: () => t("Most Played", "最多播放") },
  { key: "alphabeticalByName", label: () => t("Name", "按名称") },
  { key: "random", label: () => t("Random", "随机发现") },
  { key: "starred", label: () => t("Favorites", "我喜欢的") },
];

function pageLinks(offset, hasMore, prefix, prevLabel = t("Previous", "上一页"), nextLabel = t("Next", "下一页")) {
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

export async function home() {
  const [newest, recentAlbums, frequent, starred, random, allPlaylists, dailyTracks] = await Promise.all([
    request("getAlbumList2", { type: "newest", size: 18 }),
    request("getAlbumList2", { type: "recent", size: 18 }),
    request("getAlbumList2", { type: "frequent", size: 18 }),
    request("getAlbumList2", { type: "starred", size: 12 }),
    request("getAlbumList2", { type: "random", size: 18 }),
    fetchPlaylists(),
    dailyPicksTracks(20),
  ]);
  const favAlbums = list(starred.albumList2?.album).map(toAlbum);
  const myPlaylists = allPlaylists.filter((p) => p.mine).slice(0, 12);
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
    { title: t("Recently Played", "最近播放"), albums: list(recentAlbums.albumList2?.album).map(toAlbum), morePage: "albums:recent" },
    { title: t("Recently Added", "最近添加"), albums: list(newest.albumList2?.album).map(toAlbum), morePage: "albums:newest" },
    { title: t("Most Played", "最多播放"), albums: list(frequent.albumList2?.album).map(toAlbum), morePage: "albums:frequent" },
    { title: t("Random Discovery", "随机发现"), albums: list(random.albumList2?.album).map(toAlbum), morePage: "discover" },
    { title: t("Favorite Albums", "我喜欢的专辑"), albums: favAlbums },
    { title: t("My Playlists", "我的歌单"), playlists: myPlaylists },
    {
      title: t("Explore", "探索音乐库"),
      links: [
        { title: t("All Albums", "全部专辑"), subtitle: t("Browse sorted albums", "按不同排序浏览专辑"), page: "albums" },
        { title: t("Artists", "艺人"), subtitle: t("All artists in your library", "浏览库内全部艺人"), page: "artists" },
        { title: t("Genres", "流派"), subtitle: t("Browse music by genre", "按音乐流派浏览"), page: "genres" },
        { title: t("Decades", "年代"), subtitle: t("From the 60s to today", "从上世纪 60 年代到当代"), page: "decades" },
        { title: t("Playlists", "歌单"), subtitle: t("All playlists on the server", "服务器上的所有歌单"), page: "playlists-page" },
      ],
    },
  );
  return { title: t("Discover", "发现音乐"), sections };
}

async function dailyPicksTracks(limit = 30) {
  try {
    const starred = (await request("getStarred2")).starred2 || {};
    const likedSongs = list(starred.song);
    const daySeed = Math.floor(Date.now() / 86400000);
    let similars = [];
    if (likedSongs.length) {
      const seed = likedSongs[daySeed % likedSongs.length];
      const sim = await optionalRequest("getSimilarSongs2", { id: seed.id, count: limit + 10 });
      similars = list(sim?.similarSongs2?.song);
    }
    const rand = await request("getRandomSongs", { size: 40 });
    const pool = [...similars, ...list(starred.song).slice(daySeed % 20, (daySeed % 20) + 10), ...list(rand.randomSongs?.song)];
    const seen = new Set();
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

// Artists listing: prefer Subsonic getArtists (ID3 index, paginated cleanly) over fetching 13k artists via native API.
async function loadArtistsPage({ offset = 0, sort = "name" } = {}) {
  // getArtists supports alphabetical ID3 grouping with album artists; paginate via getAlbumList2 for non-alpha sorts.
  if (sort === "frequent" || sort === "random") {
    const type = sort === "frequent" ? "frequent" : "random";
    const albums = await request("getAlbumList2", { type, size: 100, offset });
    const seen = new Set();
    const artists = [];
    for (const al of list(albums.albumList2?.album)) {
      for (const a of (al.artists?.length ? al.artists : [{ id: al.artistId, name: al.artist }])) {
        if (a.id && !seen.has(String(a.id))) { seen.add(String(a.id)); artists.push({ id: String(a.id), name: a.name }); }
      }
    }
    return { artists, more: false };
  }
  // Subsonic getArtists returns full index (can be large); cache it in memory for fast paging.
  const index = await cached("artists:index", 5 * 60 * 1000, async () => {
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
    total: index.length,
  };
}

export async function browse({ page = "" } = {}) {
  if (!page) return home();

  if (page === "albums" || page.startsWith("albums:")) {
    // Support albums, albums:<offset>, albums:<sort>, albums:<sort>:<offset>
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
    if (sort === "byYear") { params.fromYear = 1900; params.toYear = 2100; }
    const d = await request("getAlbumList2", params);
    const items = list(d.albumList2?.album);
    const hasMore = items.length > PAGE_SIZE && sort !== "starred";
    const albums = items.slice(0, PAGE_SIZE).map(toAlbum);
    const sortLinks = ALBUM_SORTS.map((s) => ({ title: s.label(), page: s.key === "newest" ? "albums" : `albums:${s.key}` }));
    const links = pageLinks(offset, hasMore, sort === "newest" ? "albums" : `albums:${sort}`);
    return {
      title: t("Albums", "专辑"),
      subtitle: `${sortMeta.label()}${offset ? ` · ${t("Page", "第")} ${Math.floor(offset / PAGE_SIZE) + 1} ${t("page", "页")}` : ""}`,
      sections: [
        { title: t("Sort", "排序方式"), links: sortLinks },
        { albums, empty: t("No albums here.", "暂无专辑。") },
        ...(links.length ? [{ links }] : []),
      ],
    };
  }

  if (page === "daily") {
    return { title: t("Daily Picks", "每日推荐"), sections: [{ tracks: await dailyPicksTracks(50), empty: t("No recommendations today.", "暂无推荐。") }] };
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
      title: t("Artists", "艺人"),
      subtitle: `${t("Page", "第")} ${Math.floor(offset / PAGE_SIZE) + 1} ${t("page", "页")}${res.total ? ` · ${res.total} ${t("artists", "位艺人")}` : ""}`,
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
          page: `genre:${encodeURIComponent(g.value)}`,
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
      request("getAlbumList2", { type: "byGenre", genre, size: 24, offset: 0 }),
    ]);
    const listSongs = list(songs.songsByGenre?.song);
    const links = pageLinks(offset, listSongs.length > PAGE_SIZE, `genre:${parts[1]}`);
    return {
      title: genre,
      subtitle: t("Genre", "流派"),
      sections: [
        { title: t("Albums", "专辑"), albums: list(albums.albumList2?.album).map(toAlbum) },
        { title: t("Songs", "歌曲"), tracks: listSongs.slice(0, PAGE_SIZE).map(toTrack), empty: t("No songs in this genre.", "该流派下暂无歌曲。") },
        ...(links.length ? [{ links }] : []),
        { links: [{ title: t("Play genre on radio", "收听该流派电台"), page: `radio-info:${encodeURIComponent(genreRadioId(genre))}` }] },
      ],
    };
  }

  if (page === "decades") {
    const decades = [2020, 2010, 2000, 1990, 1980, 1970, 1960];
    return {
      title: t("Decades", "年代"),
      sections: [{
        links: decades.map((y) => ({ title: `${y}s`, subtitle: `${y} - ${y + 9}`, page: `decade:${y}` })),
      }],
    };
  }
  if (page.startsWith("decade:")) {
    const startYear = Number(page.split(":")[1]) || 2000;
    const offset = Math.max(0, Number(page.split(":")[2]) || 0);
    const d = await request("getAlbumList2", { type: "byYear", fromYear: startYear, toYear: startYear + 9, size: PAGE_SIZE + 1, offset });
    const items = list(d.albumList2?.album);
    const links = pageLinks(offset, items.length > PAGE_SIZE, `decade:${startYear}`);
    return {
      title: `${startYear}s`,
      sections: [
        { albums: items.slice(0, PAGE_SIZE).map(toAlbum), empty: t("No albums from this decade.", "该年代暂无专辑。") },
        ...(links.length ? [{ links }] : []),
      ],
    };
  }

  if (page === "playlists-page") {
    const all = await fetchPlaylists();
    const mine = all.filter((p) => p.mine);
    const others = all.filter((p) => !p.mine);
    return {
      title: t("Playlists", "歌单"),
      sections: [
        { title: t("My Playlists", "我的歌单"), playlists: mine, empty: t("No playlists created yet.", "还没有创建歌单。") },
        ...(others.length ? [{ title: t("Other Playlists", "其他歌单"), playlists: others }] : []),
      ],
    };
  }

  if (page === "discover") {
    const [randAlbums, randSongs] = await Promise.all([
      request("getAlbumList2", { type: "random", size: 30 }),
      request("getRandomSongs", { size: 40 }),
    ]);
    return {
      title: t("Discover", "随机发现"),
      sections: [
        { title: t("Random Albums", "随机专辑"), albums: list(randAlbums.albumList2?.album).map(toAlbum), morePage: "discover" },
        { title: t("Random Songs", "随机歌曲"), tracks: list(randSongs.randomSongs?.song).map(toTrack) },
      ],
    };
  }

  // My Page (opened from account menu).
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
    const sections = [
      { title: t("Recently Played", "最近播放"), albums: list(recentAlbums.albumList2?.album).map(toAlbum) },
      { title: t("Most Played", "最多播放"), albums: list(frequentAlbums.albumList2?.album).map(toAlbum) },
      { title: t("Liked Songs", "喜欢的音乐"), tracks: list(st.song).slice(0, 20).map(toTrack) },
      { title: t("Favorite Albums", "喜欢的专辑"), albums: list(st.album).slice(0, 20).map(toAlbum) },
      { title: t("Favorite Artists", "喜欢的艺人"), artists: list(st.artist).slice(0, 20).map(toArtist), morePage: "liked-artists" },
      { title: t("My Playlists", "我的歌单"), playlists: allPlaylists.filter((p) => p.mine) },
    ];
    return {
      title: user.username || setting("username") || t("My Page", "我的音乐"),
      imageUrl: avatarUrl(user.username || setting("username"), 300),
      description: [user.email, user.scrobbleEnabled ? t("Scrobbling enabled", "已开启播放上报") : ""].filter(Boolean).join("\n"),
      sections,
    };
  }

  // Radio detail info page.
  if (page.startsWith("radio-info:")) {
    const radioId = decodeURIComponent(page.slice("radio-info:".length));
    const tracks = await stationNext({ id: radioId });
    return {
      title: t("Station", "电台"),
      sections: [{ tracks: tracks.slice(0, 30) }],
    };
  }

  // Artist songs sorted pages / similar artists page.
  if (page.startsWith("artist-top:")) {
    const artistId = decodeURIComponent(page.slice("artist-top:".length));
    const songs = await artistTopTracks(artistId);
    return { title: t("Top Songs", "热门单曲"), sections: [{ tracks: songs }] };
  }

  throw failPage();
}

function failPage() {
  const err = new Error(t("Page not found.", "页面不存在。"));
  err.code = "unavailable";
  return err;
}

export async function album({ id }) {
  const d = await request("getAlbum", { id });
  const al = d.album;
  if (!al) {
    const err = new Error(t("Album not found.", "专辑不存在。"));
    err.code = "unavailable";
    throw err;
  }
  const songs = list(al.song);
  const albumObj = toAlbum(al);
  return {
    album: albumObj,
    tracks: songs.sort((a, b) => (Number(a.discNumber) || 1) - (Number(b.discNumber) || 1) || (Number(a.track) || 0) - (Number(b.track) || 0)).map(toTrack),
  };
}

async function artistTopTracks(artistId, artistName, limit = 30) {
  // Try getTopSongs (Subsonic standard endpoint takes artist name).
  const name = artistName || (await request("getArtist", { id: artistId }).then((r) => r.artist?.name).catch(() => ""));
  const top = await optionalRequest("getTopSongs", { artist: name, count: limit });
  const topSongs = list(top?.topSongs?.song);
  if (topSongs.length) return topSongs.slice(0, limit).map(toTrack);

  // Fallback: tracks from artist's recent/most popular albums (parallel with timeout cap).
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

export async function artist({ id }) {
  const [d, info, starred] = await Promise.all([
    request("getArtist", { id }),
    optionalRequest("getArtistInfo2", { id }),
    request("getStarred2").catch(() => null),
  ]);
  const ar = d.artist;
  if (!ar) {
    const err = new Error(t("Artist not found.", "艺人不存在。"));
    err.code = "unavailable";
    throw err;
  }
  const likedArtists = list(starred?.starred2?.artist).map((a) => String(a.id));
  const artistObj = toArtist({ ...ar, starred: ar.starred || likedArtists.includes(String(id)) });
  // Artist image: prefer Navidrome's artist image coverArt ar-<id> only when image exists, else first album's cover.
  const infoData = info?.artistInfo2 || {};
  if (!artistObj.imageUrl && list(ar.album)[0]?.coverArt) {
    artistObj.imageUrl = coverUrl(list(ar.album)[0].coverArt);
  }
  const tracks = await artistTopTracks(id, ar.name, 30);
  // Return first 50 albums sorted by year desc for the album shelf.
  const albums = list(ar.album)
    .map(toAlbum)
    .sort((a, b) => String(b.released || "").localeCompare(String(a.released || "")))
    .slice(0, 60);
  return { artist: artistObj, tracks, albums, ...(infoData.biography ? {} : {}) };
}
