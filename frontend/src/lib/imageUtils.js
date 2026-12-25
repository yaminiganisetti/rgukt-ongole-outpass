const MAX_RAW_FILE_BYTES = 15 * 1024 * 1024; // 15 MB before compression
const MAX_DIMENSION = 1100; // Keeps printed phone numbers sharp while shrinking payload
const JPEG_QUALITY = 0.8;
const ALLOWED_EXT_REGEX = /\.(jpe?g|png|webp|bmp|heic|heif)$/i;

function isSupportedImageFile(file) {
  const mime = String(file?.type || '').toLowerCase();
  if (mime.startsWith('image/')) return true;
  if (!mime && ALLOWED_EXT_REGEX.test(file?.name || '')) return true;
  return false;
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read the selected image file.'));
    reader.readAsDataURL(file);
  });
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Invalid or corrupted image file.'));
    img.src = src;
  });
}

/**
 * Validates and compresses a College ID card photo on the client so both
 * Front & Back stay sharp for reading parent phone numbers while remaining compact.
 */
export async function compressIdCardImage(file) {
  if (!file) throw new Error('No file selected.');
  if (!isSupportedImageFile(file)) {
    throw new Error('Please select a valid image file (JPG, PNG, WebP).');
  }
  if (file.size > MAX_RAW_FILE_BYTES) {
    throw new Error('Image is too large (max 15 MB).');
  }

  const rawDataUrl = await readFileAsDataUrl(file);
  const img = await loadImage(rawDataUrl);

  let width = img.naturalWidth || img.width;
  let height = img.naturalHeight || img.height;
  const maxSide = Math.max(width, height);
  if (maxSide > MAX_DIMENSION) {
    const scale = MAX_DIMENSION / maxSide;
    width = Math.round(width * scale);
    height = Math.round(height * scale);
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  const dataUrl = canvas.toDataURL('image/jpeg', JPEG_QUALITY);
  if (dataUrl.length > 1_150_000) {
    const tighterUrl = canvas.toDataURL('image/jpeg', 0.6);
    if (tighterUrl.length > 1_150_000) {
      throw new Error('Compressed image is still too large. Please take a closer, clearer photo.');
    }
    return tighterUrl;
  }
  return dataUrl;
}

/**
 * Applies a subtle 3x3 unsharp mask + 1%-99% contrast stretch to rescue blurry,
 * shadowed, low-light, or faint ballpoint pen photos before OCR / Gemini Vision.
 */
function enhanceCanvasForOcr(canvas) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const { width, height } = canvas;
  const imgData = ctx.getImageData(0, 0, width, height);
  const src = imgData.data;
  const total = width * height;

  // Compute luminance histogram for gentle auto-levels (preserves ink colors)
  const hist = new Uint32Array(256);
  const luma = new Uint8Array(total);
  for (let i = 0, p = 0; i < src.length; i += 4, p += 1) {
    const y = Math.round(0.299 * src[i] + 0.587 * src[i + 1] + 0.114 * src[i + 2]);
    luma[p] = y;
    hist[y] += 1;
  }

  let cum = 0;
  let lo = 0;
  let hi = 255;
  for (let v = 0; v < 256; v += 1) {
    cum += hist[v];
    if (cum >= total * 0.01) {
      lo = v;
      break;
    }
  }
  cum = 0;
  for (let v = 255; v >= 0; v -= 1) {
    cum += hist[v];
    if (total - cum <= total * 0.99) {
      hi = v;
      break;
    }
  }
  const gain = hi - lo >= 24 ? 255 / (hi - lo) : 1;

  // Pre-stretch RGB so dark pen strokes pop against hazy paper backgrounds
  const stretched = new Uint8ClampedArray(src.length);
  for (let i = 0; i < src.length; i += 4) {
    stretched[i] = (src[i] - lo) * gain;
    stretched[i + 1] = (src[i + 1] - lo) * gain;
    stretched[i + 2] = (src[i + 2] - lo) * gain;
    stretched[i + 3] = 255;
  }

  // 3x3 unsharp mask: sharpened = center * (1 + 4*k) - neighbors * k
  const out = imgData.data;
  const k = 0.55;
  const centerW = 1 + 4 * k;
  for (let y = 1; y < height - 1; y += 1) {
    const rowOff = y * width;
    for (let x = 1; x < width - 1; x += 1) {
      const i = (rowOff + x) * 4;
      const top = i - width * 4;
      const bot = i + width * 4;
      const left = i - 4;
      const right = i + 4;
      out[i] = stretched[i] * centerW - (stretched[top] + stretched[bot] + stretched[left] + stretched[right]) * k;
      out[i + 1] = stretched[i + 1] * centerW - (stretched[top + 1] + stretched[bot + 1] + stretched[left + 1] + stretched[right + 1]) * k;
      out[i + 2] = stretched[i + 2] * centerW - (stretched[top + 2] + stretched[bot + 2] + stretched[left + 2] + stretched[right + 2]) * k;
      out[i + 3] = 255;
    }
  }

  ctx.putImageData(imgData, 0, 0);
}

/**
 * Generates high-resolution (up to 1920px) original + sharpened/contrast-enhanced
 * images specifically for backend Gemini Vision scanning so even blurry, dim, or
 * pen-written photos retain sharp digit strokes. Never used for DB storage.
 */
export async function prepareHighResScanImages(file, fallbackDataUrl = '') {
  if (!file || !isSupportedImageFile(file)) {
    return { originalDataUrl: fallbackDataUrl, enhancedDataUrl: '' };
  }
  try {
    const rawDataUrl = await readFileAsDataUrl(file);
    const img = await loadImage(rawDataUrl);

    let width = img.naturalWidth || img.width;
    let height = img.naturalHeight || img.height;
    const maxScanSide = 1850;
    const maxSide = Math.max(width, height);
    if (maxSide > maxScanSide) {
      const scale = maxScanSide / maxSide;
      width = Math.round(width * scale);
      height = Math.round(height * scale);
    }

    const encodeWithBudget = (canvas, maxLen = 1_800_000) => {
      for (const q of [0.9, 0.8, 0.68, 0.56]) {
        const url = canvas.toDataURL('image/jpeg', q);
        if (url.length <= maxLen) return url;
      }
      return canvas.toDataURL('image/jpeg', 0.45);
    };

    const origCanvas = document.createElement('canvas');
    origCanvas.width = width;
    origCanvas.height = height;
    const oCtx = origCanvas.getContext('2d');
    oCtx.fillStyle = '#FFFFFF';
    oCtx.fillRect(0, 0, width, height);
    oCtx.imageSmoothingEnabled = true;
    oCtx.imageSmoothingQuality = 'high';
    oCtx.drawImage(img, 0, 0, width, height);
    const originalDataUrl = encodeWithBudget(origCanvas);

    const enhCanvas = document.createElement('canvas');
    enhCanvas.width = width;
    enhCanvas.height = height;
    const eCtx = enhCanvas.getContext('2d', { willReadFrequently: true });
    eCtx.fillStyle = '#FFFFFF';
    eCtx.fillRect(0, 0, width, height);
    eCtx.drawImage(origCanvas, 0, 0);
    enhanceCanvasForOcr(enhCanvas);
    const enhancedDataUrl = encodeWithBudget(enhCanvas, 1_500_000);

    return { originalDataUrl, enhancedDataUrl };
  } catch {
    return { originalDataUrl: fallbackDataUrl, enhancedDataUrl: '' };
  }
}

export function estimateDataUrlKB(dataUrl) {
  if (!dataUrl) return 0;
  const base64 = dataUrl.split(',')[1] || '';
  return Math.max(1, Math.round((base64.length * 0.75) / 1024));
}
