// Client-side OCR phone number extractor using lazy-loaded Tesseract.js.
// Runs in the browser so the Render backend stays lightweight.

let workerPromise = null;

async function getOcrWorker() {
  if (!workerPromise) {
    workerPromise = (async () => {
      const { createWorker } = await import('tesseract.js');
      return createWorker('eng');
    })();
  }
  try {
    return await workerPromise;
  } catch (err) {
    workerPromise = null;
    throw err;
  }
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.readAsDataURL(file);
  });
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode image for scanning.'));
    img.src = src;
  });
}

/**
 * Prepares a higher-contrast grayscale canvas so printed and neat handwritten
 * phone digits on ID cards and undertaking letters read cleanly.
 */
async function prepareOcrCanvas(source) {
  const src = typeof source === 'string' ? source : await readFileAsDataUrl(source);
  const img = await loadImage(src);

  const origW = img.naturalWidth || img.width;
  const origH = img.naturalHeight || img.height;
  // Upscale small ID crops gently, cap large photos at 1800px for speed
  let scale = 1;
  if (origW < 1000) scale = Math.min(2, 1200 / origW);
  else if (Math.max(origW, origH) > 1800) scale = 1800 / Math.max(origW, origH);

  const width = Math.max(1, Math.round(origW * scale));
  const height = Math.max(1, Math.round(origH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  try {
    const imageData = ctx.getImageData(0, 0, width, height);
    const d = imageData.data;
    const contrast = 1.35;
    for (let i = 0; i < d.length; i += 4) {
      const gray = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      const boosted = Math.max(0, Math.min(255, (gray - 128) * contrast + 128));
      d[i] = boosted;
      d[i + 1] = boosted;
      d[i + 2] = boosted;
    }
    ctx.putImageData(imageData, 0, 0);
  } catch {
    // Proceed with unmodified canvas if pixel read is unavailable
  }

  return canvas;
}

/**
 * Extracts all unique valid Indian 10-digit mobile numbers from OCR text.
 * Ignores 12-digit Aadhaar numbers and alphanumeric roll numbers.
 */
export function extractIndianPhonesFromText(rawText) {
  if (!rawText) return [];
  const text = String(rawText)
    // Normalize unicode dashes and non-breaking spaces
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/\u00A0/g, ' ');

  const found = [];
  const seen = new Set();

  // Match optional +91/91/0 prefix + 10 digits with optional spaces/dashes/dots/parens
  const pattern =
    /(?<![A-Za-z0-9])(?:\+?91[\s\-./]?)?0?([6-9](?:[\s\-./()]*\d){9})(?![0-9])/g;

  let match;
  while ((match = pattern.exec(text)) !== null) {
    const rawCore = match[1].replace(/\D/g, '');
    if (rawCore.length !== 10) continue;
    if (!/^[6-9]\d{9}$/.test(rawCore)) continue;
    // Skip implausible repeated-digit noise like 9999999999
    if (/^(\d)\1{9}$/.test(rawCore)) continue;
    if (!seen.has(rawCore)) {
      seen.add(rawCore);
      found.push(rawCore);
      if (found.length >= 20) break;
    }
  }

  return found;
}

/**
 * Runs OCR on a File or data URL image and returns extracted 10-digit phone numbers.
 */
export async function extractPhonesFromImage(source) {
  if (!source) return [];
  const canvas = await prepareOcrCanvas(source);
  const worker = await getOcrWorker();
  const result = await worker.recognize(canvas);
  const text = result?.data?.text || '';
  return extractIndianPhonesFromText(text);
}

/**
 * Normalizes and deduplicates a list of phone strings into clean 10-digit Indian numbers.
 */
export function normalizePhoneList(list) {
  const seen = new Set();
  const out = [];
  for (const raw of list || []) {
    const digits = String(raw || '').replace(/\D/g, '');
    const normalized = digits.length > 10 && digits.startsWith('91')
      ? digits.slice(-10)
      : digits.length === 11 && digits.startsWith('0')
        ? digits.slice(1)
        : digits;
    if (/^[6-9]\d{9}$/.test(normalized) && !seen.has(normalized)) {
      seen.add(normalized);
      out.push(normalized);
      if (out.length >= 20) break;
    }
  }
  return out;
}

export function formatPhoneDisplay(phone) {
  const d = String(phone || '').replace(/\D/g, '');
  if (d.length === 10) return `${d.slice(0, 5)} ${d.slice(5)}`;
  return phone || '';
}
