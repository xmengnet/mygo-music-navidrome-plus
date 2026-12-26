// Configuration, localization and small runtime helpers shared across the plugin.

export const CLIENT_NAME = "mygo-music-navidrome-plus";
export const API_VERSION = "1.16.1";
export const PAGE_SIZE = 50;
export const LIKED_PLAYLIST_ID = "navidrome-plus:liked";

export function fail(code, message) {
  const err = new Error(message || "");
  err.code = code;
  return err;
}

export function t(en, zh) {
  const lang = typeof host.language === "function" ? host.language() : "en";
  return lang && lang.toLowerCase().startsWith("zh") ? (zh || en) : en;
}

export function list(value) {
  if (Array.isArray(value)) return value;
  return value ? [value] : [];
}

export function setting(key, fallback = "") {
  const raw = host.setting(key);
  if (raw === undefined || raw === null || raw === "") return fallback;
  return String(raw);
}

export function externalLyricsEnabled() {
  // MyGo stores "true"/"false" for boolean settings and leaves unset until toggled.
  const raw = (host.setting("externalLyrics") || "").toString().trim().toLowerCase();
  if (raw === "") return true; // default on
  return raw === "true" || raw === "1" || raw === "yes";
}

export function getConfig() {
  const rawServer = setting("server").trim();
  if (!rawServer) throw fail("setup", t("Enter your Navidrome server URL in plugin settings.", "请在插件设置中填写 Navidrome 服务器地址。"));
  let u;
  try {
    u = new URL(rawServer);
  } catch {
    throw fail("setup", t("Server URL is invalid. Include http:// or https://", "服务器地址无效，请填写完整的 HTTP 或 HTTPS 地址。"));
  }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password || u.search || u.hash) {
    throw fail("setup", t("Server URL must be HTTP(S) without embedded credentials, query or fragment.", "服务器地址须为不含内嵌凭据、查询参数或锚点的 HTTP/HTTPS 地址。"));
  }
  const server = rawServer.replace(/\/+$/, "");
  const username = setting("username").trim();
  const password = host.setting("password") || "";
  if (!username) throw fail("setup", t("Enter your username in plugin settings.", "请在插件设置中填写用户名。"));
  if (!password) throw fail("setup", t("Enter your password in plugin settings.", "请在插件设置中填写密码。"));
  return { server, username, password, mode: "token" };
}

// Simple in-memory TTL cache (lives inside the plugin VM; bounded size).
const cache = new Map();
export function cached(key, ttlMs, producer) {
  const now = Date.now();
  const hit = cache.get(key);
  if (hit && hit.expires > now) return Promise.resolve(hit.value);
  return Promise.resolve().then(producer).then((value) => {
    cache.set(key, { value, expires: Date.now() + ttlMs });
    // Keep cache bounded so we never approach the VM memory limit.
    if (cache.size > 600) {
      const oldest = [...cache.entries()].sort((a, b) => a[1].expires - b[1].expires);
      for (const [k] of oldest.slice(0, 150)) cache.delete(k);
    }
    return value;
  });
}
export function invalidate(prefix) {
  for (const key of cache.keys()) {
    if (key.startsWith(prefix)) cache.delete(key);
  }
}
