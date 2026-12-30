/**
 * Shared client-side media helper for Chedps AI (/) and Community Group (/group).
 * Supports Voice Notes (MediaRecorder), Pictures (auto-compressed JPEG),
 * short Videos, and Documents (.json, .txt, .pdf, .log, .md, .zip, .cxmod, etc.).
 */

export const MEDIA_LIMITS = {
  imageMaxBytes: 380 * 1024,      // After JPEG canvas compression
  imageMaxRawBytes: 12 * 1024 * 1024,
  audioMaxBytes: 900 * 1024,      // ~35-50s voice note
  videoMaxBytes: 2.5 * 1024 * 1024,
  docMaxBytes: 900 * 1024
};

export function formatBytes(bytes) {
  const n = Number(bytes || 0);
  if (!n) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

export function sanitizeFileName(name, fallback = "file") {
  const clean = String(name || fallback).replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 72);
  return clean || fallback;
}

export function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Could not read file."));
    reader.readAsDataURL(file);
  });
}

export async function compressImageFile(file, maxDim = 960, targetMaxBytes = MEDIA_LIMITS.imageMaxBytes) {
  if (!file || !file.type.startsWith("image/")) {
    throw new Error("Selected file is not an image.");
  }
  if (file.size > MEDIA_LIMITS.imageMaxRawBytes) {
    throw new Error("Image file is too large (max 12 MB original).");
  }
  const origUrl = await readFileAsDataUrl(file);
  const img = await new Promise((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("Could not decode image."));
    el.src = origUrl;
  });

  let width = img.naturalWidth || img.width;
  let height = img.naturalHeight || img.height;
  if (width > maxDim || height > maxDim) {
    const scale = maxDim / Math.max(width, height);
    width = Math.max(1, Math.round(width * scale));
    height = Math.max(1, Math.round(height * scale));
  }

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#0a0c0e";
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  let quality = 0.78;
  let dataUrl = canvas.toDataURL("image/jpeg", quality);
  while (dataUrl.length * 0.75 > targetMaxBytes && quality > 0.35) {
    quality -= 0.1;
    dataUrl = canvas.toDataURL("image/jpeg", quality);
  }
  if (dataUrl.length * 0.75 > targetMaxBytes) {
    const scale2 = 0.72;
    canvas.width = Math.max(1, Math.round(width * scale2));
    canvas.height = Math.max(1, Math.round(height * scale2));
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    dataUrl = canvas.toDataURL("image/jpeg", 0.65);
  }
  const approxBytes = Math.round((dataUrl.split(",")[1] || "").length * 0.75);
  if (approxBytes > targetMaxBytes * 1.15) {
    throw new Error("Compressed image is still too large. Please pick a smaller screenshot.");
  }
  const baseName = sanitizeFileName(file.name, "photo.jpg").replace(/\.[^.]+$/, "");
  return {
    type: "image",
    mime: "image/jpeg",
    name: `${baseName}.jpg`,
    size: approxBytes,
    dataUrl
  };
}

export async function prepareMediaFromFile(file, kindHint = "auto", options = {}) {
  if (!file) throw new Error("No file selected.");
  const mime = String(file.type || "").toLowerCase();
  const name = sanitizeFileName(file.name, "attachment");
  const maxVideo = options.videoMaxBytes || MEDIA_LIMITS.videoMaxBytes;
  const maxAudio = options.audioMaxBytes || MEDIA_LIMITS.audioMaxBytes;
  const maxDoc = options.docMaxBytes || MEDIA_LIMITS.docMaxBytes;
  const maxImg = options.imageMaxBytes || MEDIA_LIMITS.imageMaxBytes;

  let kind = kindHint;
  if (kind === "auto") {
    if (mime.startsWith("image/")) kind = "image";
    else if (mime.startsWith("video/")) kind = "video";
    else if (mime.startsWith("audio/")) kind = "audio";
    else kind = "document";
  }

  if (kind === "image") {
    return compressImageFile(file, options.imageMaxDim || 960, maxImg);
  }
  if (kind === "video") {
    if (!mime.startsWith("video/")) throw new Error("Please select a valid video file.");
    if (file.size > maxVideo) {
      throw new Error(`Video is too large (${formatBytes(file.size)}). Max ${formatBytes(maxVideo)} — send a shorter clip.`);
    }
    const dataUrl = await readFileAsDataUrl(file);
    return {
      type: "video",
      mime: mime.split(";")[0] || "video/mp4",
      name,
      size: file.size,
      dataUrl
    };
  }
  if (kind === "audio") {
    if (!mime.startsWith("audio/") && !/\.(mp3|m4a|ogg|opus|wav|webm)$/i.test(name)) {
      throw new Error("Please select a valid audio file.");
    }
    if (file.size > maxAudio) {
      throw new Error(`Audio is too large (${formatBytes(file.size)}). Max ${formatBytes(maxAudio)}.`);
    }
    const dataUrl = await readFileAsDataUrl(file);
    return {
      type: "audio",
      mime: (mime.startsWith("audio/") ? mime : "audio/webm").split(";")[0],
      name,
      size: file.size,
      dataUrl
    };
  }

  // Document
  if (file.size > maxDoc) {
    throw new Error(`Document is too large (${formatBytes(file.size)}). Max ${formatBytes(maxDoc)}.`);
  }
  const dataUrl = await readFileAsDataUrl(file);
  const safeMime = mime || (name.endsWith(".json") ? "application/json" : name.endsWith(".pdf") ? "application/pdf" : "text/plain");
  return {
    type: "document",
    mime: safeMime.split(";")[0],
    name,
    size: file.size,
    dataUrl
  };
}

export function triggerDownload(name, dataUrl) {
  const a = document.createElement("a");
  a.href = dataUrl;
  a.download = sanitizeFileName(name, "download");
  a.click();
}

export function createVoiceRecorder({ maxSeconds = 45, onTick, onStop, onError }) {
  let recorder = null;
  let stream = null;
  let chunks = [];
  let timer = null;
  let startedAt = 0;

  function isSupported() {
    return Boolean(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);
  }

  async function start() {
    if (!isSupported()) {
      onError?.("Voice recording is not supported in this browser. Attach an audio file instead.");
      return false;
    }
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferredTypes = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"];
      const mimeType = preferredTypes.find((t) => MediaRecorder.isTypeSupported?.(t)) || "";
      recorder = mimeType ? new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 32000 }) : new MediaRecorder(stream);
      chunks = [];
      startedAt = Date.now();

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };
      recorder.onstop = async () => {
        clearInterval(timer);
        timer = null;
        if (stream) {
          stream.getTracks().forEach((tr) => tr.stop());
          stream = null;
        }
        try {
          const finalMime = (recorder?.mimeType || mimeType || "audio/webm").split(";")[0];
          const ext = finalMime.includes("mp4") ? "m4a" : finalMime.includes("ogg") ? "ogg" : "webm";
          const blob = new Blob(chunks, { type: finalMime });
          if (blob.size < 300) {
            onError?.("Voice note was too short.");
            return;
          }
          if (blob.size > MEDIA_LIMITS.audioMaxBytes) {
            onError?.(`Voice note too large (${formatBytes(blob.size)}). Keep it under ${maxSeconds}s.`);
            return;
          }
          const dataUrl = await readFileAsDataUrl(blob);
          const secs = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
          onStop?.({
            type: "audio",
            mime: finalMime,
            name: `voice_${secs}s.${ext}`,
            size: blob.size,
            dataUrl
          });
        } catch (err) {
          onError?.(err.message || "Could not finalize voice note.");
        } finally {
          recorder = null;
        }
      };

      recorder.start(250);
      timer = setInterval(() => {
        const secs = Math.floor((Date.now() - startedAt) / 1000);
        onTick?.(secs);
        if (secs >= maxSeconds && recorder && recorder.state === "recording") {
          recorder.stop();
        }
      }, 400);
      return true;
    } catch {
      onError?.("Microphone permission denied or unavailable.");
      return false;
    }
  }

  function stop() {
    if (recorder && recorder.state === "recording") {
      recorder.stop();
    }
  }

  function isRecording() {
    return Boolean(recorder && recorder.state === "recording");
  }

  return { isSupported, start, stop, isRecording };
}
