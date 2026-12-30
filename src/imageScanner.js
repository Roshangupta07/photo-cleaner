const IMAGE_EXTENSIONS = /\.(jpe?g|png|webp|gif|bmp|avif|heic|tiff?)$/i;
const VIDEO_EXTENSIONS = /\.(mp4|mov|m4v|webm|ogv|ogg|avi|mkv)$/i;

export function isImageFile(file) {
  return file.type.startsWith("image/") || IMAGE_EXTENSIONS.test(file.name);
}

export function isVideoFile(file) {
  return file.type.startsWith("video/") || VIDEO_EXTENSIONS.test(file.name);
}

export async function sha256(file) {
  const buffer = await file.arrayBuffer();
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0")
  ).join("");
}

async function loadImage(file) {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return image;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function hashCanvasFrame(source) {
  const canvas = document.createElement("canvas");
  canvas.width = 9;
  canvas.height = 8;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context.drawImage(source, 0, 0, 9, 8);
  const pixels = context.getImageData(0, 0, 9, 8).data;
  let bits = "";
  for (let y = 0; y < 8; y += 1) {
    for (let x = 0; x < 8; x += 1) {
      const left = (y * 9 + x) * 4;
      const right = left + 4;
      const leftGray = pixels[left] * 0.299 + pixels[left + 1] * 0.587 + pixels[left + 2] * 0.114;
      const rightGray = pixels[right] * 0.299 + pixels[right + 1] * 0.587 + pixels[right + 2] * 0.114;
      bits += leftGray > rightGray ? "1" : "0";
    }
  }
  return bits;
}

export async function differenceHash(file) {
  return hashCanvasFrame(await loadImage(file));
}

function waitFor(target, eventName) {
  return new Promise((resolve, reject) => {
    const onReady = () => { cleanup(); resolve(); };
    const onError = () => { cleanup(); reject(new Error("Unable to read video")); };
    const cleanup = () => {
      target.removeEventListener(eventName, onReady);
      target.removeEventListener("error", onError);
    };
    target.addEventListener(eventName, onReady, { once: true });
    target.addEventListener("error", onError, { once: true });
  });
}

async function videoFrameHash(video, time) {
  const seeked = waitFor(video, "seeked");
  video.currentTime = time;
  await seeked;
  return hashCanvasFrame(video);
}

export async function videoDifferenceHash(file) {
  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.preload = "auto";
  video.muted = true;
  video.playsInline = true;
  video.src = url;
  try {
    await waitFor(video, "loadedmetadata");
    const duration = Number.isFinite(video.duration) ? video.duration : 0;
    const points = duration > 0.2
      ? [0.08, 0.28, 0.5, 0.72, 0.92].map((p) =>
          Math.min(Math.max(0.01, duration * p), Math.max(0.01, duration - 0.01)))
      : [0];
    const hashes = [];
    for (const point of points) hashes.push(await videoFrameHash(video, point));
    return hashes;
  } finally {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  }
}

function hammingDistance(a, b) {
  let distance = 0;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) distance += 1;
  }
  return distance;
}

function visualDistance(a, b) {
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return Infinity;
    return a.reduce((sum, hash, index) => sum + hammingDistance(hash, b[index]), 0) / a.length;
  }
  return hammingDistance(a, b);
}

function makeGroups(items, predicate, type) {
  const parent = items.map((_, index) => index);
  const find = (value) => {
    while (parent[value] !== value) {
      parent[value] = parent[parent[value]];
      value = parent[value];
    }
    return value;
  };
  const union = (a, b) => {
    const rootA = find(a);
    const rootB = find(b);
    if (rootA !== rootB) parent[rootB] = rootA;
  };

  for (let i = 0; i < items.length; i += 1) {
    for (let j = i + 1; j < items.length; j += 1) {
      if (predicate(items[i], items[j])) union(i, j);
    }
  }

  const groups = new Map();
  items.forEach((item, index) => {
    const root = find(index);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(item);
  });

  return Array.from(groups.values())
    .filter((group) => group.length > 1)
    .map((media, index) => ({
      id: type + "-" + index + "-" + media.map((item) => item.id).join("-"),
      type,
      photos: media,
    }));
}

export function findDuplicateGroups(items, similarityThreshold = 8) {
  const exact = makeGroups(
    items.filter((item) => item.hash),
    (a, b) => a.isVideo === b.isVideo && a.hash === b.hash,
    "exact"
  );
  const similar = makeGroups(
    items.filter((item) => item.perceptualHash),
    (a, b) =>
      a.isVideo === b.isVideo &&
      a.id !== b.id &&
      a.hash !== b.hash &&
      visualDistance(a.perceptualHash, b.perceptualHash) <= similarityThreshold,
    "similar"
  );
  return [...exact, ...similar];
}

export async function scanDirectory(directoryHandle, onProgress) {
  const files = [];

  async function walk(handle, folderPath = "") {
    for await (const [name, entry] of handle.entries()) {
      if (entry.kind === "directory") {
        await walk(entry, folderPath ? folderPath + "/" + name : name);
      } else if (entry.kind === "file") {
        const file = await entry.getFile();
        if (isImageFile(file) || isVideoFile(file)) {
          files.push({
            id: folderPath ? folderPath + "/" + name : name,
            name,
            path: folderPath ? folderPath + "/" + name : name,
            file,
            isVideo: isVideoFile(file),
            handle: entry,
            parentHandle: handle,
            entryName: name,
            size: file.size,
            lastModified: file.lastModified,
          });
          onProgress?.(files.length);
        }
      }
    }
  }

  await walk(directoryHandle);
  return files;
}

export async function analysePhotos(photos, onProgress) {
  const results = [];
  for (let index = 0; index < photos.length; index += 1) {
    const photo = photos[index];
    try {
      const [hash, perceptualHash] = await Promise.all([
        sha256(photo.file),
        photo.isVideo ? videoDifferenceHash(photo.file) : differenceHash(photo.file),
      ]);
      results.push({ ...photo, hash, perceptualHash });
    } catch (error) {
      results.push({ ...photo, hash: null, perceptualHash: null, analysisError: true });
    }
    onProgress?.(index + 1, photos.length);
  }
  return results;
}

export function formatBytes(bytes) {
  if (!bytes) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const index = Math.min(
    Math.floor(Math.log(bytes) / Math.log(1024)),
    units.length - 1
  );
  return (bytes / 1024 ** index).toFixed(index === 0 ? 0 : 1) + " " + units[index];
}