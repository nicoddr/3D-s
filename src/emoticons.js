export const FALLBACK_EMOTICONS = [
  { file: '06abf8bf-5df1-400f-ba92-5a5c27b55425.png', label: 'Prism Vision' },
  { file: '158c45e8-0013-4555-ba45-65e13a8e6f57.png', label: 'If You Say So' },
  { file: '1c634f20-2c50-4a2e-a40d-1397cbb71b49.png', label: 'Cozy Hug' },
  { file: '2ab0cc48-9d72-436f-867d-bc515978b1aa.png', label: 'Little Buddy' },
  { file: '52769eda-9f40-4e68-9d6e-8a6a785b7704.png', label: 'Unibrow' },
  { file: '71e3a3e4-27d1-4ba9-aff5-d05790a3436f.png', label: 'Heart Eyes' },
  { file: 'aa559818-4c4b-47d5-b215-b6cf4f8b1d73.png', label: 'Agent Mode' },
  { file: 'b60d4454-0cc9-424c-9730-ae23451cc9a1.png', label: 'Wide Stare' },
  { file: 'c5c1e165-9403-4249-9c71-3e7d16c1d4af.png', label: 'Snowman' },
];

const SCAN_SIZE = 128;

/**
 * Computes a tight non-transparent bounding box on an image so stickers with
 * tall or wide proportions stay balanced and centered on die faces and pips.
 */
function computeAlphaBounds(img) {
  const natW = img.naturalWidth || img.width || 512;
  const natH = img.naturalHeight || img.height || 512;

  const canvas = document.createElement('canvas');
  canvas.width = SCAN_SIZE;
  canvas.height = SCAN_SIZE;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    return { sx: 0, sy: 0, sw: natW, sh: natH };
  }

  try {
    ctx.clearRect(0, 0, SCAN_SIZE, SCAN_SIZE);
    ctx.drawImage(img, 0, 0, SCAN_SIZE, SCAN_SIZE);
    const { data } = ctx.getImageData(0, 0, SCAN_SIZE, SCAN_SIZE);

    let minX = SCAN_SIZE;
    let minY = SCAN_SIZE;
    let maxX = -1;
    let maxY = -1;

    for (let y = 0; y < SCAN_SIZE; y++) {
      const rowOffset = y * SCAN_SIZE;
      for (let x = 0; x < SCAN_SIZE; x++) {
        const alpha = data[(rowOffset + x) * 4 + 3];
        if (alpha > 14) {
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
        }
      }
    }

    if (maxX < minX || maxY < minY) {
      return { sx: 0, sy: 0, sw: natW, sh: natH };
    }

    const scaleX = natW / SCAN_SIZE;
    const scaleY = natH / SCAN_SIZE;
    const rawX = minX * scaleX;
    const rawY = minY * scaleY;
    const rawW = (maxX - minX + 1) * scaleX;
    const rawH = (maxY - minY + 1) * scaleY;

    const padX = rawW * 0.02;
    const padY = rawH * 0.02;

    const sx = Math.max(0, Math.floor(rawX - padX));
    const sy = Math.max(0, Math.floor(rawY - padY));
    const ex = Math.min(natW, Math.ceil(rawX + rawW + padX));
    const ey = Math.min(natH, Math.ceil(rawY + rawH + padY));

    return {
      sx,
      sy,
      sw: Math.max(1, ex - sx),
      sh: Math.max(1, ey - sy),
    };
  } catch {
    return { sx: 0, sy: 0, sw: natW, sh: natH };
  }
}

function loadSingleImage(url) {
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

function formatFileLabel(filename) {
  const stem = filename.replace(/\.[^.]+$/, '');
  const cleaned = stem.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!cleaned) return 'Custom';
  return cleaned.replace(/\b\w/g, (ch) => ch.toUpperCase());
}

/**
 * Loads a local image File via FileReader data URI so it stays clean (non-tainted)
 * for Canvas2D alpha bounds and WebGL texture uploads even under file://.
 */
export function loadEmoticonFromFile(file) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) {
        resolve(null);
        return;
      }
      const image = await loadSingleImage(dataUrl);
      if (!image) {
        resolve(null);
        return;
      }
      const uniqueId = `custom:${Date.now()}-${Math.random().toString(36).slice(2, 7)}:${file.name}`;
      resolve({
        id: uniqueId,
        file: file.name,
        label: formatFileLabel(file.name),
        url: dataUrl,
        image,
        bounds: computeAlphaBounds(image),
      });
    };
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(file);
  });
}

async function fetchManifestEntries() {
  try {
    const res = await fetch('./Emot/manifest.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const list = Array.isArray(data?.emoticons) ? data.emoticons : [];
    const valid = list.filter((item) => item && typeof item.file === 'string' && item.file.trim().length > 0);
    return valid.length > 0 ? valid : FALLBACK_EMOTICONS;
  } catch {
    return FALLBACK_EMOTICONS;
  }
}

export async function loadEmoticonLibrary() {
  // Standalone serverless mode: load directly from inline base64 Data URIs (zero fetch, zero CORS)
  if (typeof window !== 'undefined' && Array.isArray(window.__EMBEDDED_EMOTICONS__) && window.__EMBEDDED_EMOTICONS__.length > 0) {
    const loaded = await Promise.all(
      window.__EMBEDDED_EMOTICONS__.map(async (entry) => {
        if (!entry?.dataUrl) return null;
        const image = await loadSingleImage(entry.dataUrl);
        if (!image) return null;
        return {
          id: entry.file,
          file: entry.file,
          label: (entry.label || entry.file).trim(),
          url: entry.dataUrl,
          image,
          bounds: computeAlphaBounds(image),
        };
      }),
    );
    return loaded.filter(Boolean);
  }

  // Dev server fallback: fetch ./Emot/manifest.json and relative ./Emot/* files
  const entries = await fetchManifestEntries();
  const loaded = await Promise.all(
    entries.map(async (entry) => {
      const file = entry.file.trim();
      const url = `./Emot/${encodeURIComponent(file)}`;
      const image = await loadSingleImage(url);
      if (!image) return null;
      return {
        id: file,
        file,
        label: (entry.label || file).trim(),
        url,
        image,
        bounds: computeAlphaBounds(image),
      };
    }),
  );

  return loaded.filter(Boolean);
}
