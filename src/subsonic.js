// Subsonic / OpenSubsonic transport with timeout, error mapping and Navidrome native helpers.

import { API_VERSION, CLIENT_NAME, fail, getConfig, list, setting, t } from "./config.js";

function randomSalt() {
  return Math.random().toString(36).slice(2, 12) + Date.now().toString(36);
}

// fetch with an explicit timeout using AbortController + timers (works on moejs).
async function fetchTimeout(url, init = {}, timeoutMs = 20000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err) {
    if (err && (err.name === "AbortError" || /abort/i.test(String(err.message || "")))) {
      throw fail("unavailable", t("Request to Navidrome timed out.", "连接 Navidrome 请求超时，请检查网络或服务器状态。"));
    }
    throw fail("unavailable", t(`Cannot reach Navidrome: ${err?.message || err}`, `无法连接 Navidrome：${err?.message || err}`));
  } finally {
    clearTimeout(timer);
  }
}

export function buildUrl(method, params = {}, cfg = getConfig()) {
  const cleanMethod = method.endsWith(".view") ? method : `${method}.view`;
  const url = new URL(`${cfg.server}/rest/${cleanMethod}`);
  const base = { v: API_VERSION, c: CLIENT_NAME, f: "json" };
  if (cfg.mode === "apiKey") {
    base.apiKey = cfg.apiKey;
    if (cfg.username) base.u = cfg.username;
  } else {
    base.u = cfg.username;
    if (cfg.mode === "password" || !cfg.password) {
      // Legacy password auth is only used when explicitly selected.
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
    if (value === undefined || value === null) continue;
    for (const item of Array.isArray(value) ? value : [value]) {
      if (item === undefined || item === null) continue;
      url.searchParams.append(key, String(item));
    }
  }
  return url.toString();
}

export function coverUrl(coverId, fixedSize) {
  if (!coverId) return "";
  // Use {size} placeholder when no fixed size is requested; MyGo (>=0.1.20) and MusicPipe fill it in.
  const params = fixedSize ? { id: coverId, size: fixedSize } : { id: coverId, size: "{size}" };
  return buildUrl("getCoverArt", params);
}

export function avatarUrl(username, fixedSize) {
  if (!username) return "";
  return buildUrl("getAvatar", { username, ...(fixedSize ? { size: fixedSize } : {}) });
}

export async function request(method, params = {}, options = {}) {
  const cfg = getConfig();
  const url = buildUrl(method, params, cfg);
  const response = await fetchTimeout(url, { method: "GET" }, options.timeoutMs || 20000);
  if (response.status === 401 || response.status === 403) {
    throw fail("setup", t("Authentication failed (HTTP " + response.status + "). Check username, password or API key.", `认证失败（HTTP ${response.status}），请检查用户名、密码或 API Key。`));
  }
  if (!response.ok) {
    throw fail("unavailable", t(`Navidrome request failed (HTTP ${response.status}) for ${method}`, `Navidrome 请求 ${method} 失败（HTTP ${response.status}）`));
  }
  let body;
  try {
    body = await response.json();
  } catch {
    throw fail("unavailable", t("Navidrome returned an invalid JSON response.", "Navidrome 返回了无法解析的响应。"));
  }
  const data = body && body["subsonic-response"];
  if (!data || data.status !== "ok") {
    const e = data && data.error;
    const code = e && Number(e.code);
    if (code === 40 || code === 41 || code === 44) {
      throw fail("setup", (e && e.message) || t("Navidrome rejected our credentials.", "Navidrome 拒绝了当前凭据，请检查账号密码。"));
    }
    if (code === 0 || code === 10) {
      throw new Error((e && e.message) || "missing required parameter");
    }
    throw fail("unavailable", (e && e.message) || t("Navidrome returned an error.", "Navidrome 返回了未知错误。"));
  }
  return data;
}

// Probe optional endpoints once per runtime; remember failures so pages stay fast.
const unsupportedMethods = new Set();
export async function optionalRequest(method, params = {}, options = {}) {
  if (unsupportedMethods.has(method) && !options.force) return null;
  try {
    return await request(method, params, { timeoutMs: options.timeoutMs || 12000 });
  } catch (err) {
    // HTTP 404 (route absent) or Subsonic error 70/unknown endpoint -> remember unsupported.
    const msg = String(err?.message || "");
    if (/HTTP 404|not found|unknown.*(method|endpoint)|unsupported|404/i.test(msg) || err?.code === "unavailable" && /404/.test(msg)) {
      unsupportedMethods.add(method);
    }
    return null;
  }
}

// Navidrome native Web UI API (/auth/login + /api/...), used for paginated artist lists and library stats.
let nativeSession = null;
let loginInFlight = null;

export async function nativeFetch(path, params = {}, options = {}) {
  const cfg = getConfig();
  // Native session requires username + password; skip cleanly when only API key is configured.
  if (!cfg.username || !cfg.password) return null;
  const sessionKey = `${cfg.server}\n${cfg.username}\n${cfg.password}`;
  async function login() {
    // Single-flight: concurrent nativeFetch calls share one /auth/login request so we never trip login rate limits.
    if (loginInFlight && loginInFlight.key === sessionKey) return loginInFlight.promise;
    const promise = (async () => {
      try {
        const response = await fetchTimeout(`${cfg.server}/auth/login`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "Accept": "application/json" },
          body: JSON.stringify({ username: cfg.username, password: cfg.password }),
        }, 15000);
        if (!response.ok) return null;
        const data = await response.json().catch(() => null);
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
  let session = nativeSession && nativeSession.key === sessionKey ? nativeSession : await login();
  if (!session) return null;

  const url = new URL(`${cfg.server}${path}`);
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null) url.searchParams.set(k, String(v));
  }
  async function call(s) {
    return fetchTimeout(url.toString(), { headers: { "X-ND-Authorization": `Bearer ${s.token}`, "Accept": "application/json" } }, options.timeoutMs || 20000);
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
  return { data, total: Number(response.headers.get("x-total-count")) || undefined };
}

export function withStarredCache(force = false) {
  return request("getStarred2").then((d) => d.starred2 || {});
}

// Native POST helper (e.g. POST /api/playlist to create Smart Playlists like Feishin does).
export async function nativePost(path, body) {
  const cfg = getConfig();
  if (!cfg.username || !cfg.password) return null;
  const sessionKey = `${cfg.server}\n${cfg.username}\n${cfg.password}`;
  async function doLogin() {
    if (loginInFlight && loginInFlight.key === sessionKey) return loginInFlight.promise;
    const promise = (async () => {
      try {
        const response = await fetchTimeout(`${cfg.server}/auth/login`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "Accept": "application/json" },
          body: JSON.stringify({ username: cfg.username, password: cfg.password }),
        }, 15000);
        if (!response.ok) return null;
        const data = await response.json().catch(() => null);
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
      body: JSON.stringify(body),
    }, 25000);
  }
  let response = await call(session);
  if (response.status === 401) {
    session = await doLogin();
    if (!session) return null;
    response = await call(session);
  }
  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw fail("unavailable", t(`Failed to create playlist (HTTP ${response.status}) ${text.slice(0, 120)}`, `创建歌单失败（HTTP ${response.status}）${text.slice(0, 120)}`));
  }
  return response.json().catch(() => ({}));
}

export { list };
