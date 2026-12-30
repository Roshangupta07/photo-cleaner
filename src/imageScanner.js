const IMAGE_EXTENSIONS = /\.(jpe?g|png|webp|gif|bmp|avif|heic|tiff?)$/i;

export function isImageFile(file) {
  return file.type.startsWith("image/") || IMAGE_EXTENSIONS.test(file.name);
}

const VIDEO_EXTENSIONS = /\\.(mp4|mov|m4v|webm|ogv|ogg|avi|mkv)$/i;\n\nexport function isVideoFile(file) {\n  return file.type.startsWith("video/") || VIDEO_EXTENSIONS.test(file.name);\n}\n\nexport async function sha256(file) {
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
    // The image is decoded before the URL is released.
    URL.revokeObjectURL(url);
  }
}

// Difference hash: resize to 9x8 grayscale pixels and compare neighbours.
export async function differenceHash(file) {
  const image = await loadImage(file);
  const canvas = document.createElement("canvas");
  canvas.width = 9;
  canvas.height = 8;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context.drawImage(image, 0, 0, 9, 8);
  const pixels = context.getImageData(0, 0, 9, 8).data;
  let bits = "";
  for (let y = 0; y < 8; y += 1) {
    for (let x = 0; x < 8; x += 1) {
      const left = (y * 9 + x) * 4;
      const right = left + 4;
      const leftGray =
        pixels[left] * 0.299 +
        pixels[left + 1] * 0.587 +
        pixels[left + 2] * 0.114;
      const rightGray =
        pixels[right] * 0.299 +
        pixels[right + 1] * 0.587 +
        pixels[right + 2] * 0.114;
      bits += leftGray > rightGray ? "1" : "0";
    }
  }
  return bits;
}

function hammingDistance(a, b) {
  let distance = 0;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) distance += 1;
  }
  return distance;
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
    .map((photos, index) => ({
      id: `${type}-${index}-${photos.map((photo) => photo.id).join("-")}`,
      type,
      photos,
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
      a.id !== b.id &&
      a.hash !== b.hash &&
      hammingDistance(a.perceptualHash, b.perceptualHash) <=
        similarityThreshold,
    "similar"
  );
  return [...exact, ...similar];
}

export async function scanDirectory(directoryHandle, onProgress) {
  const files = [];

  async function walk(handle, folderPath = "", parentHandle = null) {
    for await (const [name, entry] of handle.entries()) {
      if (entry.kind === "directory") {
        await walk(entry, folderPath ? `${folderPath}/${name}` : name, handle);
      } else if (entry.kind === "file") {
        const file = await entry.getFile();
        if (isImageFile(file)) {
          files.push({
            id: `${folderPath}/${name}`,
            name,
            path: folderPath ? `${folderPath}/${name}` : name,
            file,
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
  return `${(bytes / 1024 ** index).toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
}