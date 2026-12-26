// Audio stream URL resolution: follows MyGo's system audio quality setting
// (standard -> 128k MP3, high -> 320k MP3, lossless -> original raw stream).

import { fail, t } from "./config.js";
import { buildUrl, request } from "./subsonic.js";
import { streamForStation } from "./radio.js";

export function normalizeQuality(q) {
  const s = String(q || "").toLowerCase();
  if (s === "lossless" || s === "hires") return "lossless";
  if (s === "high" || s === "higher" || s === "exhigh") return "high";
  return "standard";
}

export function streamTypeForSuffix(suffix) {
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
    aac: { type: "aac", nativeLossless: false, supported: true },
  };
  if (map[s]) return map[s];
  return { type: "mp3", nativeLossless: false, supported: false };
}

function parseReplayGain(song) {
  const rg = song.replayGain || {};
  let gain = 0;
  let peak = 0;
  if (rg.trackGain !== undefined && rg.trackGain !== null && rg.trackGain !== "") {
    const num = parseFloat(String(rg.trackGain).replace(/dB/gi, "").trim());
    if (!Number.isNaN(num)) gain = num;
  }
  if (rg.trackPeak !== undefined && rg.trackPeak !== null && rg.trackPeak !== "") {
    const num = parseFloat(String(rg.trackPeak));
    if (!Number.isNaN(num)) peak = num;
  }
  return { gain, peak };
}

export async function stream({ id, quality = "high" }) {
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
    throw fail("unavailable", t("This song is unavailable on Navidrome.", "该歌曲在 Navidrome 上不可用。"));
  }

  const q = normalizeQuality(quality);
  const info = streamTypeForSuffix(song.suffix);
  const rg = parseReplayGain(song);

  // Lossless follows the original file (flac, wav, alac/m4a...), falling back to FLAC transcode
  // only for containers MyGo cannot decode or formats not natively lossless.
  if (q === "lossless") {
    if (info.nativeLossless || info.supported) {
      return {
        url: buildUrl("stream", { id, format: "raw" }),
        type: info.type,
        quality: info.nativeLossless ? "lossless" : "high",
        bitRate: Number(song.bitRate) || undefined,
        size: Number(song.size) || undefined,
        gain: rg.gain || undefined,
        peak: rg.peak || undefined,
      };
    }
    return {
      url: buildUrl("stream", { id, format: "flac" }),
      type: "flac",
      quality: "lossless",
    };
  }

  // Standard -> max 128 kbps, High -> max 320 kbps MP3.
  const maxBitRate = q === "standard" ? 128 : 320;
  if (song.suffix === "mp3" && song.bitRate && Number(song.bitRate) <= maxBitRate) {
    return {
      url: buildUrl("stream", { id, format: "raw" }),
      type: "mp3",
      quality: q === "standard" ? "standard" : "high",
      bitRate: Number(song.bitRate),
      size: Number(song.size) || undefined,
      gain: rg.gain || undefined,
      peak: rg.peak || undefined,
    };
  }
  return {
    url: buildUrl("stream", { id, format: "mp3", maxBitRate }),
    type: "mp3",
    quality: q === "standard" ? "standard" : "high",
    bitRate: maxBitRate,
  };
}
