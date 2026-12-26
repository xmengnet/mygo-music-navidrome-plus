// Audio stream URL resolution: quality mapping, transcode format selection, ReplayGain and headers.

import { fail, setting, t } from "./config.js";
import { buildUrl, request } from "./subsonic.js";
import { streamForStation } from "./radio.js";

// MyGo qualities: standard | high | lossless. Also accept MusicPipe's standard/higher/exhigh/lossless/hires.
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
  // Unknown or unsupported raw container (ape, wma, wv, dsf...): must transcode on the server.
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
  // Internet radio pseudo-track: id encodes internet radio station.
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

  // Allow overriding transcode behavior via plugin settings.
  const losslessFormat = setting("losslessFormat", "raw").toLowerCase(); // raw | mp3 | flac | alac
  const transcodeFormat = setting("transcodeFormat", "mp3").toLowerCase(); // mp3 | aac | opus

  if (q === "lossless") {
    if (losslessFormat === "raw" || losslessFormat === "") {
      // Raw is great when the player can decode it; otherwise fall back to FLAC transcode.
      if (info.supported) {
        const direct = buildUrl("stream", { id, format: "raw" });
        return {
          url: direct,
          type: info.type,
          quality: info.nativeLossless ? "lossless" : "high",
          bitRate: Number(song.bitRate) || undefined,
          size: Number(song.size) || undefined,
          gain: rg.gain || undefined,
          peak: rg.peak || undefined,
        };
      }
      // Unsupported raw container (e.g. wma/ape): ask server for FLAC or MP3.
      const flacUrl = buildUrl("stream", { id, format: "flac", maxBitRate: 0 });
      return { url: flacUrl, type: "flac", quality: "lossless", bitRate: Number(song.bitRate) || undefined };
    }
    if (losslessFormat === "flac") {
      return { url: buildUrl("stream", { id, format: "flac", maxBitRate: 0 }), type: "flac", quality: "lossless" };
    }
    // Lossy fallback requested explicitly by user setting
  }

  // Standard / High (and fallback transcodes)
  let format = transcodeFormat;
  if (!["mp3", "aac", "opus"].includes(format)) format = "mp3";
  const maxBitRate = q === "standard"
    ? Number(setting("standardBitrate", "128")) || 128
    : Number(setting("highBitrate", "320")) || 320;

  // If source is already MP3/AAC at or below the requested bitrate, format=raw avoids server transcoding.
  if (song.suffix === "mp3" && format === "mp3" && song.bitRate && Number(song.bitRate) <= maxBitRate) {
    return {
      url: buildUrl("stream", { id, format: "raw" }),
      type: "mp3",
      quality: "high",
      bitRate: Number(song.bitRate),
      size: Number(song.size) || undefined,
      gain: rg.gain || undefined,
      peak: rg.peak || undefined,
    };
  }

  const url = buildUrl("stream", { id, format, maxBitRate });
  const outType = format === "opus" ? "ogg" : format === "aac" ? "aac" : format;
  return {
    url,
    type: outType,
    quality: q === "standard" ? "standard" : "high",
    bitRate: maxBitRate,
  };
}
