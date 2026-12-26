// Lyrics: OpenSubsonic enhanced/structured lyrics (word timing when present), legacy LRC,
// translation alignment, custom translation separator, and optional LRCLIB fallback.

import { list, setting, t } from "./config.js";
import { optionalRequest, request } from "./subsonic.js";

function xmlDecode(s) {
  return String(s || "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function parseClock(value) {
  const m = /^(\d+):(\d{1,2})(?:[.:](\d{1,3}))?$/.exec(String(value || "").trim());
  if (!m) return null;
  const min = Number(m[1]);
  const sec = Number(m[2]);
  let ms = m[3] || "0";
  if (ms.length === 1) ms += "00";
  else if (ms.length === 2) ms += "0";
  return min * 60000 + sec * 1000 + Number(ms.slice(0, 3));
}

// Parse TTML into MyGo timed lines with word timings when spans exist.
export function parseTtml(ttml) {
  const lines = [];
  const re = /<p\b([^>]*)>([\s\S]*?)<\/p>/g;
  let m;
  while ((m = re.exec(String(ttml || "")))) {
    const attrs = m[1];
    const inner = m[2];
    const begin = /begin="([^"]+)"/.exec(attrs)?.[1];
    const endAttr = /end="([^"]+)"/.exec(attrs)?.[1];
    const start = begin ? ((parseClock(begin) ?? Number(begin)) || 0) : null;
    if (start === null) continue;
    const words = [];
    const spanRe = /<span\b([^>]*)>([\s\S]*?)<\/span>/g;
    let sm;
    while ((sm = spanRe.exec(inner))) {
      const sa = sm[1];
      const sb = /begin="([^"]+)"/.exec(sa)?.[1];
      const se = /end="([^"]+)"/.exec(sa)?.[1];
      const text = xmlDecode(sm[2]);
      if (sb !== undefined) {
        const ws = parseClock(sb) ?? Number(sb);
        const we = se !== undefined ? (parseClock(se) ?? Number(se)) : ws;
        if (!Number.isNaN(ws)) words.push({ start: Math.round(ws), end: Math.round(we || ws), text });
      }
    }
    const plainText = xmlDecode(inner.replace(/<[^>]+>/g, "")).trim();
    const endMs = endAttr ? (parseClock(endAttr) ?? Number(endAttr)) : undefined;
    const line = { start: Math.round(start), text: plainText };
    if (endMs !== undefined && !Number.isNaN(endMs)) line.end = Math.round(endMs);
    if (words.length > 1) line.words = words;
    if (line.text || line.words) lines.push(line);
  }
  if (lines.length) {
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].end === undefined) lines[i].end = lines[i + 1] ? lines[i + 1].start : lines[i].start + 4000;
    }
  }
  return lines;
}

// Parse enhanced LRC lines like "[00:01.00]Hello <00:01.50>world <00:02.00>again" or "(123,456)".
function parseEnhancedLine(value) {
  const text = String(value || "");
  const words = [];
  // Format A: <mm:ss.xx>word fragments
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
  // Prefer language-agnostic main lyrics (usually first), or kind === "main".
  const primary = arr.find((x) => x.kind === "main") || arr[0];
  if (!primary || !list(primary.line).length) return null;
  if (primary.synced === false) return null;
  const rows = list(primary.line);
  const lines = [];
  let hasWordTiming = false;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const nextStart = rows[i + 1] ? Number(rows[i + 1].start) : undefined;
    if (row.start === undefined || row.start === null) continue;
    const start = Math.round(Number(row.start));
    let line = { start, text: String(row.value || "").trim(), end: nextStart !== undefined ? nextStart : start + 4000 };
    // Enhanced value may embed <mm:ss.xx> word tags.
    if (row.value && /<[\d:.]+>/.test(String(row.value))) {
      const parsed = parseEnhancedLine(String(row.value));
      if (parsed) {
        line.text = parsed.cleanText || line.text;
        line.words = parsed.words.map((w) => ({ ...w, start: w.start, end: w.end > w.start ? w.end : w.start + 300 }));
        hasWordTiming = true;
      }
    }
    // Some servers return value as an array of {start, end, value} word items or row.value with props.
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
  const min = Math.floor(totalCs / 6000);
  const sec = Math.floor((totalCs % 6000) / 100);
  const cs = totalCs % 100;
  return `[${String(min).padStart(2, "0")}:${String(sec).padStart(2, "0")}.${String(cs).padStart(2, "0")}]`;
}

// Pair lines with a second structuredLyrics entry (often Chinese translation).
function pairTranslations(base, otherItems, separator) {
  const others = list(otherItems).filter((o) => o !== base.primary && o.synced !== false && list(o.line).length);
  if (base.rest && base.rest.length) others.unshift(...base.rest);
  const transLines = [];
  if (others.length) {
    const cand = others.map((o) => list(o.line).filter((l) => l.start !== undefined && String(l.value || "").trim()));
    for (const line of base.lines) {
      let bestText = "";
      for (const rows of cand) {
        const hit = rows.find((r) => Math.abs(Number(r.start) - line.start) < 450);
        if (hit) { bestText = String(hit.value).trim(); break; }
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
  // Strip trailing end estimates so MyGo computes line durations from timestamps naturally.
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
    out[i].end = out[i + 1] ? out[i + 1].start : out[i].start + 4000;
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
    const timer = setTimeout(() => controller.abort(), 8000);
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
  } catch { /* External lyrics are best-effort. */ }
  return null;
}

export async function lyrics({ id }) {
  const sep = setting("lyricsSeparator");
  try {
    const data = await optionalRequest("getLyricsBySongId", { id, enhanced: true });
    const structured = data?.lyricsList?.structuredLyrics;
    const parsed = structuredToLines(structured);
    if (parsed && parsed.lines.length) {
      return pairTranslations(parsed, list(structured), sep);
    }
    // Sometimes plain structured items without synced flag exist.
    const arr = list(structured);
    const plain = arr.find((x) => list(x.line).some((l) => String(l.value || "").trim()));
    if (plain) {
      const rawLrc = list(plain.line).map((l) => (l.start !== undefined ? `${lrcTime(Number(l.start))}${l.value || ""}` : String(l.value || ""))).join("\n");
      const others = arr.filter((x) => x !== plain).map((x) => list(x.line).map((l) => (l.start !== undefined ? `${lrcTime(Number(l.start))}${l.value || ""}` : String(l.value || ""))).join("\n")).filter(Boolean);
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
  } catch { /* fall through */ }

  const ext = await externalLyrics(song);
  if (ext) return ext;
  return { lrc: "" };
}
