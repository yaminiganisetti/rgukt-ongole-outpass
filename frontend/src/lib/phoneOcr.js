// High-accuracy client-side OCR phone extractor using lazy-loaded Tesseract.js.
// Uses dual-pass preprocessing (contrast grayscale + Otsu binarization) and
// cross-pass consensus scoring so parent numbers on ID backs and mobile numbers
// on undertaking letters are extracted cleanly without misreads.

let workerPromise = null;
let digitWorkerPromise = null;

async function getOcrWorker() {
  if (!workerPromise) {
    workerPromise = (async () => {
      const { createWorker } = await import('tesseract.js');
      const worker = await createWorker('eng');
      await worker.setParameters({
        preserve_interword_spaces: '1',
      });
      return worker;
    })();
  }
  try {
    return await workerPromise;
  } catch (err) {
    workerPromise = null;
    throw err;
  }
}

/**
 * Dedicated numeric-only Tesseract worker (PSM 7 = single line, digits/+/- only).
 * Used to re-read cropped phone line bounding boxes so letters never replace digits.
 */
async function getDigitWorker() {
  if (!digitWorkerPromise) {
    digitWorkerPromise = (async () => {
      const { createWorker } = await import('tesseract.js');
      const worker = await createWorker('eng');
      await worker.setParameters({
        tessedit_char_whitelist: '0123456789+- ',
        tessedit_pageseg_mode: '7',
        preserve_interword_spaces: '1',
      });
      return worker;
    })();
  }
  try {
    return await digitWorkerPromise;
  } catch (err) {
    digitWorkerPromise = null;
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

/** Computes Otsu threshold (0-255) for crisp black-on-white text binarization. */
function computeOtsuThreshold(grayValues) {
  const hist = new Uint32Array(256);
  for (let i = 0; i < grayValues.length; i += 1) {
    hist[grayValues[i]] += 1;
  }
  const total = grayValues.length;
  let sum = 0;
  for (let i = 0; i < 256; i += 1) sum += i * hist[i];

  let sumB = 0;
  let wB = 0;
  let maxVar = -1;
  let threshold = 128;

  for (let t = 0; t < 256; t += 1) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > maxVar) {
      maxVar = between;
      threshold = t;
    }
  }
  return threshold;
}

/**
 * Stretches grayscale contrast using 2nd-98th percentiles on a cropped region
 * (default bottom 70%) so dark headers/photos don't wash out small printed phone numbers.
 */
function buildCroppedStretchCanvas(img, cropTopRatio = 0.25) {
  const origW = img.naturalWidth || img.width;
  const origH = img.naturalHeight || img.height;
  const sy = Math.max(0, Math.floor(origH * cropTopRatio));
  const sh = Math.max(1, origH - sy);

  let scale = 1;
  const maxDim = Math.max(origW, sh);
  if (maxDim < 1600) scale = Math.min(2.8, 1800 / maxDim);
  else if (maxDim > 2200) scale = 2200 / maxDim;

  const width = Math.max(1, Math.round(origW * scale));
  const height = Math.max(1, Math.round(sh * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, sy, origW, sh, 0, 0, width, height);

  try {
    const imgData = ctx.getImageData(0, 0, width, height);
    const d = imgData.data;
    const hist = new Uint32Array(256);
    const total = width * height;
    const gray = new Uint8Array(total);
    for (let i = 0, p = 0; i < d.length; i += 4, p += 1) {
      const g = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
      gray[p] = g;
      hist[g] += 1;
    }

    const lowTarget = total * 0.02;
    const highTarget = total * 0.98;
    let cum = 0;
    let lo = 0;
    let hi = 255;
    for (let v = 0; v < 256; v += 1) {
      cum += hist[v];
      if (cum >= lowTarget) {
        lo = v;
        break;
      }
    }
    cum = 0;
    for (let v = 255; v >= 0; v -= 1) {
      cum += hist[v];
      if (total - cum <= highTarget) {
        hi = v;
        break;
      }
    }
    const span = Math.max(20, hi - lo);
    for (let i = 0, p = 0; i < d.length; i += 4, p += 1) {
      const stretched = Math.max(0, Math.min(255, Math.round(((gray[p] - lo) * 255) / span)));
      d[i] = stretched;
      d[i + 1] = stretched;
      d[i + 2] = stretched;
    }
    ctx.putImageData(imgData, 0, 0);
  } catch {
    // Keep unstretched canvas if pixel read fails
  }

  return canvas;
}

/**
 * Generates preprocessed canvases from the source image:
 *  - 'contrast': upscaled grayscale with gentle contrast boost (ideal for crisp print)
 *  - 'binary': Otsu thresholded black-on-white (ideal for shadows, glare & ink)
 *  - 'img': decoded HTMLImageElement for optional bottom-crop rescue pass
 */
async function prepareOcrBundle(source) {
  const src = typeof source === 'string' ? source : await readFileAsDataUrl(source);
  const img = await loadImage(src);

  const origW = img.naturalWidth || img.width;
  const origH = img.naturalHeight || img.height;
  const maxOrig = Math.max(origW, origH);

  // Upscale smaller ID card images for sharper thin digits; cap giant photos at 2000px
  let scale = 1;
  if (maxOrig < 1200) scale = Math.min(2.5, 1600 / maxOrig);
  else if (maxOrig > 2000) scale = 2000 / maxOrig;

  const width = Math.max(1, Math.round(origW * scale));
  const height = Math.max(1, Math.round(origH * scale));

  const contrastCanvas = document.createElement('canvas');
  contrastCanvas.width = width;
  contrastCanvas.height = height;
  const cCtx = contrastCanvas.getContext('2d', { willReadFrequently: true });
  cCtx.fillStyle = '#FFFFFF';
  cCtx.fillRect(0, 0, width, height);
  cCtx.drawImage(img, 0, 0, width, height);

  const binaryCanvas = document.createElement('canvas');
  binaryCanvas.width = width;
  binaryCanvas.height = height;
  const bCtx = binaryCanvas.getContext('2d', { willReadFrequently: true });
  bCtx.fillStyle = '#FFFFFF';
  bCtx.fillRect(0, 0, width, height);

  try {
    const imgData = cCtx.getImageData(0, 0, width, height);
    const d = imgData.data;
    const grayArr = new Uint8Array(width * height);
    const binData = bCtx.createImageData(width, height);
    const bd = binData.data;

    for (let i = 0, p = 0; i < d.length; i += 4, p += 1) {
      const g = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
      grayArr[p] = g;
      const boosted = Math.max(0, Math.min(255, Math.round((g - 128) * 1.45 + 128)));
      d[i] = boosted;
      d[i + 1] = boosted;
      d[i + 2] = boosted;
    }
    cCtx.putImageData(imgData, 0, 0);

    const threshold = computeOtsuThreshold(grayArr);
    for (let i = 0, p = 0; i < bd.length; i += 4, p += 1) {
      const v = grayArr[p] > threshold ? 255 : 0;
      bd[i] = v;
      bd[i + 1] = v;
      bd[i + 2] = v;
      bd[i + 3] = 255;
    }
    bCtx.putImageData(binData, 0, 0);
  } catch {
    return { canvases: [contrastCanvas], img };
  }

  return { canvases: [contrastCanvas, binaryCanvas], img };
}

async function prepareOcrCanvases(source) {
  const { canvases } = await prepareOcrBundle(source);
  return canvases;
}

const PARENT_LABEL_REGEX =
  /\b(parent|parents|father|mother|guardian|emer|emergency|emg|f\s*\/\s*m|f\.?\s*no|m\.?\s*no|g\.?\s*no|p\.?\s*no|parent'?s?\s*(no|num|mob|ph|cell|contact)?|father'?s?\s*(no|num|mob|ph|cell|contact)?|mother'?s?\s*(no|num|mob|ph|cell|contact)?)\b/i;

const GENERIC_PHONE_LABEL_REGEX =
  /\b(mob|mobile|cell|ph\.?\s*no?|phone|contact|tel|call|no\.?|number)\b/i;

const EXCLUDE_LINE_REGEX =
  /\b(student|self|college|office|campus|university|rgukt|principal|dean|warden|hostel|aadhaar|aadhar|uid|roll|reg|id\s*no|dob|birth|pin|pincode|zip|fax|landline|website|email)\b/i;

const PHONE_PATTERN =
  /(?<![A-Za-z0-9])(?:\+?91[\s\-./]?)?0?([6-9](?:[\s\-./()]*\d){9})(?![0-9])/g;

function normalizeTextForPhoneScan(rawText) {
  return String(rawText || '')
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/\u00A0/g, ' ');
}

/**
 * Masks 12-digit Aadhaar numbers, dates, and 11+ digit non-Indian runs so no
 * 10-digit slice is ever mistakenly extracted from inside another identifier.
 */
function maskNonPhoneNumbers(text) {
  return String(text || '')
    // 12-digit Aadhaar patterns like 1234 5678 9012 or 1234-5678-9012
    .replace(/(?<![0-9])\d{4}[\s\-]+\d{4}[\s\-]+\d{4}(?![0-9])/g, (m) => ' '.repeat(m.length))
    // Dates like 12/05/2006 or 12-05-2006
    .replace(/(?<![0-9])\d{1,2}[/-]\d{1,2}[/-]\d{2,4}(?![0-9])/g, (m) => ' '.repeat(m.length))
    // Contiguous 13+ digit runs (bank/ticket/account numbers)
    .replace(/(?<![0-9])\d{13,}(?![0-9])/g, (m) => ' '.repeat(m.length));
}

/**
 * Repairs common single-character OCR lookalikes (O->0, l/I->1, S->5, B->8, Z->2, G->6)
 * strictly inside numeric-looking runs on labeled phone lines when at least 8 real digits
 * are already present, preventing aggressive guessing or misplaced digits.
 */
function repairPhoneLineText(lineText) {
  if (!PARENT_LABEL_REGEX.test(lineText) && !GENERIC_PHONE_LABEL_REGEX.test(lineText)) {
    return lineText;
  }
  return lineText.replace(/(?<!\w)[\dOlISBZ|G][\dOlISBZ|G\s\-./()]{8,16}(?!\w)/g, (run) => {
    const digitCount = (run.match(/\d/g) || []).length;
    const repaired = run
      .replace(/[Oo]/g, '0')
      .replace(/[lI|]/g, '1')
      .replace(/[Ss]/g, '5')
      .replace(/B/g, '8')
      .replace(/Z/g, '2')
      .replace(/G/g, '6');
    const cleanDigits = repaired.replace(/\D/g, '');
    if (digitCount >= 8 && cleanDigits.length >= 10 && cleanDigits.length <= 12) {
      return repaired;
    }
    return run;
  });
}

function isValidIndianMobile(digits) {
  if (!/^[6-9]\d{9}$/.test(digits)) return false;
  // Reject repeated-digit noise like 9999999999
  if (/^(\d)\1{9}$/.test(digits)) return false;
  return true;
}

/** Counts differing digits between two 10-digit strings. */
function hammingDistance(a, b) {
  if (a.length !== b.length) return 99;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) diff += 1;
  }
  return diff;
}

/**
 * Extracts all unique valid Indian 10-digit mobile numbers from OCR text.
 * Ignores 12-digit Aadhaar numbers, landlines, and alphanumeric roll numbers.
 */
export function extractIndianPhonesFromText(rawText) {
  if (!rawText) return [];
  const text = maskNonPhoneNumbers(normalizeTextForPhoneScan(rawText));
  const found = [];
  const seen = new Set();

  PHONE_PATTERN.lastIndex = 0;
  let match;
  while ((match = PHONE_PATTERN.exec(text)) !== null) {
    const core = match[1].replace(/\D/g, '');
    if (core.length !== 10 || !isValidIndianMobile(core)) continue;
    if (!seen.has(core)) {
      seen.add(core);
      found.push(core);
      if (found.length >= 20) break;
    }
  }
  return found;
}

/**
 * Extracts scored candidates per line from Tesseract recognition output,
 * returning both candidate matches and bounding boxes for digit-only re-reads.
 */
function extractLineCandidates(ocrData, passIndex, { canvasSize = null, origSize = null, cropOffsetY = 0 } = {}) {
  const candidates = [];
  const lineBoxes = [];
  const lines = Array.isArray(ocrData?.lines) && ocrData.lines.length > 0
    ? ocrData.lines.map((l) => ({
        text: l.text || '',
        confidence: Number(l.confidence) || 0,
        bbox: l.bbox || null,
        words: Array.isArray(l.words) ? l.words : [],
      }))
    : String(ocrData?.text || '')
        .split(/\r?\n/)
        .map((text) => ({ text, confidence: Number(ocrData?.confidence) || 0, bbox: null, words: [] }));

  for (let idx = 0; idx < lines.length; idx += 1) {
    const rawLine = normalizeTextForPhoneScan(lines[idx].text);
    const lineText = maskNonPhoneNumbers(repairPhoneLineText(rawLine));
    const prev1 = idx > 0 ? normalizeTextForPhoneScan(lines[idx - 1].text) : '';
    const prev2 = idx > 1 ? normalizeTextForPhoneScan(lines[idx - 2].text) : '';
    const conf = lines[idx].confidence;

    const isParentLine =
      PARENT_LABEL_REGEX.test(rawLine) ||
      PARENT_LABEL_REGEX.test(prev1) ||
      PARENT_LABEL_REGEX.test(prev2);
    const isPhoneLine =
      GENERIC_PHONE_LABEL_REGEX.test(rawLine) ||
      GENERIC_PHONE_LABEL_REGEX.test(prev1);
    const isExcludedLine = EXCLUDE_LINE_REGEX.test(rawLine) && !PARENT_LABEL_REGEX.test(rawLine);

    PHONE_PATTERN.lastIndex = 0;
    let match;
    let foundInLine = false;
    while ((match = PHONE_PATTERN.exec(lineText)) !== null) {
      const core = match[1].replace(/\D/g, '');
      if (core.length !== 10 || !isValidIndianMobile(core)) continue;
      foundInLine = true;
      candidates.push({
        phone: core,
        confidence: conf,
        passIndex,
        isDigitPass: false,
        orderIndex: idx,
        boxKey: `L${idx}`,
        isParentLine,
        isPhoneLine,
        isExcludedLine,
      });
    }

    // Also queue lines with a valid bbox that either matched a phone OR look like a
    // labeled phone line with >= 7 digits so the digit-only worker can verify/rescue them.
    const rawDigits = (rawLine.match(/\d/g) || []).length;
    const shouldCrop =
      lines[idx].bbox &&
      canvasSize &&
      origSize &&
      (foundInLine || ((isParentLine || isPhoneLine) && !isExcludedLine && rawDigits >= 7));

    if (shouldCrop) {
      // Tighten bbox around numeric words when available so labels don't confuse digit-only OCR
      let targetBox = lines[idx].bbox;
      const numericWords = lines[idx].words.filter((w) => {
        const t = String(w?.text || '');
        return w?.bbox && (/[\d+]/.test(t) && ((t.match(/\d/g) || []).length >= 2 || t.includes('+')));
      });
      if (numericWords.length > 0) {
        const nx0 = Math.min(...numericWords.map((w) => w.bbox.x0));
        const ny0 = Math.min(...numericWords.map((w) => w.bbox.y0));
        const nx1 = Math.max(...numericWords.map((w) => w.bbox.x1));
        const ny1 = Math.max(...numericWords.map((w) => w.bbox.y1));
        const joinedDigits = numericWords.map((w) => (w.text || '').replace(/\D/g, '')).join('');
        if (joinedDigits.length >= 8 && joinedDigits.length <= 15 && nx1 > nx0 && ny1 > ny0) {
          targetBox = { x0: nx0, y0: ny0, x1: nx1, y1: ny1 };
        }
      }

      const sx = origSize.width / canvasSize.width;
      const sy = origSize.height / canvasSize.height;
      const mapped = {
        x0: Math.max(0, Math.floor(targetBox.x0 * sx)),
        y0: Math.max(0, Math.floor(cropOffsetY + targetBox.y0 * sy)),
        x1: Math.min(origSize.width, Math.ceil(targetBox.x1 * sx)),
        y1: Math.min(origSize.height, Math.ceil(cropOffsetY + targetBox.y1 * sy)),
      };
      if (mapped.x1 - mapped.x0 >= 24 && mapped.y1 - mapped.y0 >= 8) {
        lineBoxes.push({
          bbox: mapped,
          orderIndex: idx,
          isParentLine,
          isPhoneLine,
          isExcludedLine,
        });
      }
    }
  }
  return { candidates, lineBoxes };
}

/**
 * Generates 3 crisp cropped variants of a phone line region from the original image:
 *   0: grayscale contrast-stretched
 *   1: Otsu binary (black-on-white)
 *   2: gamma-darkened grayscale (sharpens thin/faint digits)
 */
function buildDigitCropCanvases(img, bbox) {
  const origW = img.naturalWidth || img.width;
  const origH = img.naturalHeight || img.height;
  const rawW = bbox.x1 - bbox.x0;
  const rawH = bbox.y1 - bbox.y0;
  const padX = Math.max(12, Math.round(rawH * 0.7));
  const padY = Math.max(8, Math.round(rawH * 0.45));

  const sx = Math.max(0, bbox.x0 - padX);
  const sy = Math.max(0, bbox.y0 - padY);
  const ex = Math.min(origW, bbox.x1 + padX);
  const ey = Math.min(origH, bbox.y1 + padY);
  const sw = Math.max(1, ex - sx);
  const sh = Math.max(1, ey - sy);

  // Target ~84px text line height for Tesseract single-line digit recognition
  const scale = Math.max(1, Math.min(4, 84 / Math.max(10, rawH)));
  const w = Math.max(1, Math.round(sw * scale));
  const h = Math.max(1, Math.round(sh * scale));

  const makeBase = () => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
    return { c, ctx };
  };

  const stretch = makeBase();
  const binary = makeBase();
  const gamma = makeBase();

  try {
    const imgData = stretch.ctx.getImageData(0, 0, w, h);
    const d = imgData.data;
    const total = w * h;
    const gray = new Uint8Array(total);
    const hist = new Uint32Array(256);

    for (let i = 0, p = 0; i < d.length; i += 4, p += 1) {
      const g = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
      gray[p] = g;
      hist[g] += 1;
    }

    let cum = 0;
    let lo = 0;
    let hi = 255;
    for (let v = 0; v < 256; v += 1) {
      cum += hist[v];
      if (cum >= total * 0.02) { lo = v; break; }
    }
    cum = 0;
    for (let v = 255; v >= 0; v -= 1) {
      cum += hist[v];
      if (total - cum <= total * 0.98) { hi = v; break; }
    }
    const span = Math.max(20, hi - lo);
    const threshold = computeOtsuThreshold(gray);

    const bData = binary.ctx.createImageData(w, h);
    const gData = gamma.ctx.createImageData(w, h);
    for (let i = 0, p = 0; i < d.length; i += 4, p += 1) {
      const st = Math.max(0, Math.min(255, Math.round(((gray[p] - lo) * 255) / span)));
      d[i] = st; d[i + 1] = st; d[i + 2] = st;

      const bw = gray[p] > threshold ? 255 : 0;
      bData.data[i] = bw; bData.data[i + 1] = bw; bData.data[i + 2] = bw; bData.data[i + 3] = 255;

      const gm = Math.max(0, Math.min(255, Math.round(Math.pow(st / 255, 1.5) * 255)));
      gData.data[i] = gm; gData.data[i + 1] = gm; gData.data[i + 2] = gm; gData.data[i + 3] = 255;
    }
    stretch.ctx.putImageData(imgData, 0, 0);
    binary.ctx.putImageData(bData, 0, 0);
    gamma.ctx.putImageData(gData, 0, 0);
  } catch {
    return [stretch.c];
  }

  return [stretch.c, binary.c, gamma.c];
}

/** Deduplicates overlapping bounding boxes from multiple full-page passes. */
function dedupeLineBoxes(boxes) {
  const unique = [];
  for (const box of boxes) {
    const overlap = unique.find((u) => {
      const xO = Math.max(0, Math.min(u.bbox.x1, box.bbox.x1) - Math.max(u.bbox.x0, box.bbox.x0));
      const yO = Math.max(0, Math.min(u.bbox.y1, box.bbox.y1) - Math.max(u.bbox.y0, box.bbox.y0));
      const areaMin = Math.min(
        (u.bbox.x1 - u.bbox.x0) * (u.bbox.y1 - u.bbox.y0),
        (box.bbox.x1 - box.bbox.x0) * (box.bbox.y1 - box.bbox.y0)
      );
      return areaMin > 0 && (xO * yO) / areaMin > 0.45;
    });
    if (overlap) {
      overlap.isParentLine = overlap.isParentLine || box.isParentLine;
      overlap.isPhoneLine = overlap.isPhoneLine || box.isPhoneLine;
      overlap.isExcludedLine = overlap.isExcludedLine && box.isExcludedLine;
    } else {
      unique.push({ ...box });
    }
  }
  // Prefer parent-labeled lines first and cap to 10 crops so scanning stays fast
  return unique
    .sort((a, b) => Number(b.isParentLine) - Number(a.isParentLine) || a.orderIndex - b.orderIndex)
    .slice(0, 10);
}

/**
 * Re-reads every detected phone line bounding box using the digit-only Tesseract worker
 * across 3 independent preprocessed crops to lock in exact digits without letter misreads.
 */
async function verifyBoxesWithDigitWorker(img, rawBoxes, startPassIndex = 10) {
  const boxes = dedupeLineBoxes(rawBoxes);
  if (!img || boxes.length === 0) return [];

  let digitWorker = null;
  try {
    digitWorker = await getDigitWorker();
  } catch {
    return [];
  }

  const verifiedCandidates = [];
  for (let bIdx = 0; bIdx < boxes.length; bIdx += 1) {
    const box = boxes[bIdx];
    const crops = buildDigitCropCanvases(img, box.bbox);
    for (let cIdx = 0; cIdx < crops.length; cIdx += 1) {
      try {
        const res = await digitWorker.recognize(crops[cIdx]);
        const text = maskNonPhoneNumbers(normalizeTextForPhoneScan(res?.data?.text || ''));
        const conf = Number(res?.data?.confidence) || 0;
        const found = extractIndianPhonesFromText(text);
        for (const phone of found) {
          verifiedCandidates.push({
            phone,
            confidence: conf,
            passIndex: startPassIndex + cIdx,
            isDigitPass: true,
            orderIndex: box.orderIndex,
            boxKey: `B${bIdx}`,
            isParentLine: box.isParentLine,
            isPhoneLine: box.isPhoneLine,
            isExcludedLine: box.isExcludedLine,
          });
        }
      } catch {
        // Skip failed single crop
      }
    }
  }
  return verifiedCandidates;
}

/**
 * Aggregates candidates across full-page & digit-only cropped OCR passes using
 * weighted consensus scoring, same-box deduplication, and 1-digit twin pruning.
 */
function rankAndDedupeCandidates(allCandidates, { parentOnly = false, minSinglePassConf = 0 } = {}) {
  const map = new Map();

  for (const c of allCandidates) {
    const entry = map.get(c.phone) || {
      phone: c.phone,
      fullPasses: new Set(),
      digitPasses: new Set(),
      allPasses: new Set(),
      boxKeys: new Set(),
      maxConf: 0,
      confSum: 0,
      count: 0,
      minOrderIndex: c.orderIndex ?? 999,
      parentHits: 0,
      phoneHits: 0,
      excludedHits: 0,
    };
    entry.allPasses.add(c.passIndex);
    if (c.isDigitPass) entry.digitPasses.add(c.passIndex);
    else entry.fullPasses.add(c.passIndex);
    if (c.boxKey) entry.boxKeys.add(c.boxKey);
    entry.maxConf = Math.max(entry.maxConf, c.confidence);
    entry.confSum += c.confidence;
    entry.count += 1;
    if (c.orderIndex !== undefined) entry.minOrderIndex = Math.min(entry.minOrderIndex, c.orderIndex);
    if (c.isParentLine) entry.parentHits += 1;
    if (c.isPhoneLine) entry.phoneHits += 1;
    if (c.isExcludedLine) entry.excludedHits += 1;
    map.set(c.phone, entry);
  }

  const items = [...map.values()].map((e) => {
    const avgConf = e.confSum / e.count;
    let score = avgConf;
    // Strong bonus when multiple full-page passes agree
    if (e.fullPasses.size >= 2) score += 80;
    // Even stronger bonus for agreeing digit-only cropped reads (no letter-substitution errors)
    score += e.digitPasses.size * 55;
    if (e.parentHits > 0) score += 120;
    else if (e.phoneHits > 0) score += 45;
    if (e.excludedHits > 0 && e.parentHits === 0) score -= 80;
    return { ...e, avgConf, score };
  });

  // Sort best consensus first
  items.sort(
    (a, b) =>
      b.score - a.score ||
      b.digitPasses.size - a.digitPasses.size ||
      b.allPasses.size - a.allPasses.size ||
      b.maxConf - a.maxConf
  );

  // Prune weaker 1-digit OCR error twins and weaker reads from the exact same cropped box
  const pruned = [];
  for (const cand of items) {
    const hasStrongerTwin = pruned.some((kept) => {
      const dist = hammingDistance(kept.phone, cand.phone);
      const sharesDigitBox =
        cand.digitPasses.size > 0 &&
        kept.digitPasses.size > 0 &&
        [...cand.boxKeys].some((k) => k.startsWith('B') && kept.boxKeys.has(k));
      if (dist === 1 && (kept.allPasses.size >= cand.allPasses.size || kept.score > cand.score + 5)) {
        return true;
      }
      if (sharesDigitBox && dist <= 3 && kept.score >= cand.score) {
        return true;
      }
      return false;
    });
    if (!hasStrongerTwin) {
      pruned.push(cand);
    }
  }

  if (parentOnly) {
    const nonExcluded = pruned.filter((c) => c.excludedHits === 0 || c.parentHits > 0);
    const chosen = nonExcluded[0] || pruned[0];
    if (!chosen) return [];
    // Refuse low-confidence single-pass guesses so a wrong digit is never stored
    if (minSinglePassConf > 0 && chosen.allPasses.size === 1 && chosen.maxConf < minSinglePassConf) {
      return [];
    }
    return [chosen.phone];
  }

  // Undertaking letter: keep verified unique numbers in top-to-bottom reading order
  const selected = pruned.slice(0, 20);
  selected.sort((a, b) => a.minOrderIndex - b.minOrderIndex);
  return selected.map((c) => c.phone);
}

const AADHAAR_DOC_REGEX = /\b(government\s+of\s+india|unique\s+identification|uidai|mera\s+aadhaar|aadhaar\s+no|aadhar\s+no)\b/i;
const OTHER_GOVT_ID_REGEX = /\b(income\s+tax\s+department|permanent\s+account\s+number|election\s+commission\s+of\s+india|elector'?s?\s+photo|driving\s+licen[cs]e|motor\s+vehicles?)\b/i;

// Strict RGUKT identity markers covering ALL campuses & ID card styles
// (Ongole, Nuzvid, RK Valley/Idupulapaya, Srikakulam, Basar; PUC, B.Tech, M.Tech, old/new layouts)
const STRICT_RGUKT_REGEX =
  /\b(r\.?\s*g\.?\s*u\.?\s*k\.?\s*t|rajiv\s+gandhi|knowledge\s+technolog|rgukt[a-z]*\.ac\.in|rgukt\.in|ap\s*iiit|ongole|nuzvid|nuzividu|idupulapaya|r\.?\s*k\.?\s*valley|srikakulam|etcherla|basar|iiit[\s\-]*(ong|nuz|rkv|sklm|basar))\b/i;

// Common non-RGUKT universities/colleges to reject if uploaded without RGUKT branding
const NON_RGUKT_INSTITUTION_REGEX =
  /\b(jntu|jntuh|jntuk|jntua|srm\s+(university|institute)|vit\s+university|vellore\s+institute|andhra\s+university|osmania\s+university|gitam|kl\s+university|klu|vignan|amrita|manipal|narayana\s+engineering|chaitanya\s+bharathi|cbit|bits\s+pilani|nit\s+|iit\s+(bombay|delhi|madras|kanpur|kharagpur|roorkee|guwahati|hyderabad|tirupati))\b/i;

// Words shared on Front header (rarely present as main body of Back)
const ID_UNIVERSITY_KEYWORDS = [
  /\br\.?\s*g\.?\s*u\.?\s*k\.?\s*t\b/i,
  /\brajiv\s+gandhi\b/i,
  /\bongole\b/i,
  /\bnuzvid\b|\bnuzividu\b/i,
  /\bidupulapaya\b|\br\.?\s*k\.?\s*valley\b/i,
  /\bsrikakulam\b|\betcherla\b/i,
  /\bbasar\b/i,
  /\biiit\b/i,
  /\buniversity\b/i,
  /\bknowledge\b/i,
  /\btechnolog/i,
  /\brgukt[a-z]*\.ac\.in\b|\brgukt\.in\b/i,
];

// Distinctive Front-side keywords across all RGUKT ID formats (PUC, E1-E4, M.Tech, old/new)
const ID_FRONT_STRONG_KEYWORDS = [
  /\bidentity\b/i,
  /\bid\s*card\b/i,
  /\bid\s*no\.?\b/i,
  /\bbranch\b/i,
  /\bb\.?\s*tech\b/i,
  /\bm\.?\s*tech\b|\bmtech\b/i,
  /\bpuc\b|\bpuc[\s\-]*[12]\b|\bp[12]\b/i,
  /\be[1-4]\b/i,
  /\b(cse|ece|eee|mech|mechanical|civil|chem|chemical|mme|metallurg|it|ai|ds)\b/i,
  /\bbatch\b/i,
  /\bvalid\b|\bvalidity\b|\bvalid\s*(upto|thru|till)\b/i,
  /\bdepartment\b|\bdept\.?\b/i,
  /\bacademic\b/i,
  /\bprogramme?\b|\bcourse\b/i,
];

// Distinctive Back-side keywords (excluding shared header words like rgukt/ongole/campus/principal)
const ID_BACK_STRONG_KEYWORDS = [
  /\bparent/i,
  /\bfather/i,
  /\bmother/i,
  /\bguardian/i,
  /\baddress\b/i,
  /\bblood\b/i,
  /\bdob\b/i,
  /\bdate\s+of\s+birth\b|\bbirth\b/i,
  /\bemergency\b|\bemg\b/i,
  /\bcontact\b/i,
  /\bphone\b/i,
  /\bmobile\b|\bmob\.?\b/i,
  /\bcell\b/i,
  /\bph\.?\s*no/i,
  /\bpin\s*code|\bpincode|\bpin\b/i,
  /\bdist\.?\b|\bdistrict\b/i,
  /\bmandal\b/i,
  /\bvillage\b/i,
  /\bandhra\b|\bprakasam\b|\btelangana\b|\bkrishna\b|\bguntur\b|\bkadapa\b|\bnirmal\b|\badilabad\b/i,
  /\bif\s+found\b|\breturn\s+to\b|\bin\s+case\s+of\b/i,
];

const BLOOD_GROUP_REGEX = /\b(A|B|AB|O)\s*[+\-\u2212]\b/;
// Matches any RGUKT campus roll number format (O=Ongole, S=Srikakulam, R=RK Valley, N=Nuzvid, B=Basar)
const RGUKT_ROLL_REGEX = /\b[osrnb][0o\d]{2}[a-z0-9]{3,6}\b/i;

function normalizeRollLike(str) {
  return String(str || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function rollMatchesText(expectedRoll, text) {
  const cleanRoll = normalizeRollLike(expectedRoll);
  if (cleanRoll.length < 5) return false;
  const normalizedText = String(text || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (normalizedText.includes(cleanRoll)) return true;
  // Tolerate single O/0 confusion inside the roll number
  const fuzzyRoll = cleanRoll.replace(/0/g, 'O');
  const fuzzyText = normalizedText.replace(/0/g, 'O');
  return fuzzyText.includes(fuzzyRoll);
}

/**
 * Verifies whether extracted OCR text looks like a real RGUKT ID card side
 * (accepts ALL RGUKT campuses & card formats: Ongole, Nuzvid, RK Valley, Srikakulam, Basar;
 * PUC, B.Tech, M.Tech, old/new horizontal/vertical layouts).
 * Rejects non-RGUKT college IDs, selfies, blank images, govt IDs, and swapped Front/Back uploads.
 */
export function verifyIdCardText(rawText, side = 'front', expectedRollNumber = '') {
  const text = normalizeTextForPhoneScan(rawText).trim();
  const compactLen = text.replace(/\s+/g, '').length;

  if (compactLen < 12) {
    return {
      isValid: false,
      reason: `No readable ID card text found. Upload a clear photo of your RGUKT ID ${side === 'front' ? 'Front' : 'Back'}.`,
    };
  }

  if (AADHAAR_DOC_REGEX.test(text)) {
    return {
      isValid: false,
      reason: 'Please upload your RGUKT ID card, not an Aadhaar card.',
    };
  }

  if (OTHER_GOVT_ID_REGEX.test(text)) {
    return {
      isValid: false,
      reason: 'Please upload your RGUKT ID card, not a PAN, Voter ID, or License.',
    };
  }

  const hasRguktBrand = STRICT_RGUKT_REGEX.test(text);
  const hasOtherInstitution = NON_RGUKT_INSTITUTION_REGEX.test(text) && !hasRguktBrand;
  const univScore = ID_UNIVERSITY_KEYWORDS.filter((re) => re.test(text)).length;
  const frontStrongScore = ID_FRONT_STRONG_KEYWORDS.filter((re) => re.test(text)).length;
  const backStrongScore = ID_BACK_STRONG_KEYWORDS.filter((re) => re.test(text)).length;
  const hasRguktRoll = RGUKT_ROLL_REGEX.test(text) || rollMatchesText(expectedRollNumber, text);
  const hasExpectedRoll = rollMatchesText(expectedRollNumber, text);
  const hasPhone = extractIndianPhonesFromText(text).length > 0;
  const hasBloodGroup = BLOOD_GROUP_REGEX.test(text);

  if (hasOtherInstitution) {
    return {
      isValid: false,
      reason: 'Only RGUKT ID cards are accepted. Please upload your RGUKT ID card.',
    };
  }

  if (side === 'front') {
    // Reject if the uploaded image clearly looks like the ID Back side
    const clearlyBack =
      (backStrongScore >= 3 && frontStrongScore <= 1 && !hasExpectedRoll) ||
      (backStrongScore >= 2 && (hasPhone || hasBloodGroup) && frontStrongScore === 0 && univScore <= 1);

    if (clearlyBack) {
      return {
        isValid: false,
        reason: 'This looks like the ID card Back. Please upload the Front side.',
      };
    }

    // Must have an authentic RGUKT marker (university/campus name OR RGUKT roll number)
    const hasAuthenticRguktSignal = hasRguktBrand || hasRguktRoll || hasExpectedRoll;
    if (!hasAuthenticRguktSignal) {
      if (backStrongScore >= 2) {
        return {
          isValid: false,
          reason: 'This looks like the ID card Back. Please upload the Front side.',
        };
      }
      return {
        isValid: false,
        reason: 'Only RGUKT ID cards are accepted. Upload a clear RGUKT ID Front.',
      };
    }

    const totalFront = frontStrongScore + univScore;
    const looksStrongFront =
      (univScore >= 2 && backStrongScore < 4) ||
      (frontStrongScore >= 1 && hasRguktBrand && backStrongScore < 4) ||
      (hasRguktRoll && totalFront >= 1) ||
      hasExpectedRoll;

    if (!looksStrongFront) {
      if (backStrongScore >= 2) {
        return {
          isValid: false,
          reason: 'This looks like the ID card Back. Please upload the Front side.',
        };
      }
      return {
        isValid: false,
        reason: 'This is not a valid RGUKT ID card Front photo. Upload a clear RGUKT ID Front.',
      };
    }

    return { isValid: true, reason: '' };
  }

  // side === 'back'
  // Reject if the uploaded image clearly looks like the ID Front side
  const clearlyFront =
    (frontStrongScore + univScore >= 3 && backStrongScore === 0 && !hasPhone && !hasBloodGroup) ||
    (frontStrongScore >= 2 && backStrongScore <= 1 && !hasPhone && !hasBloodGroup);

  if (clearlyFront) {
    return {
      isValid: false,
      reason: 'This looks like the ID card Front. Please upload the Back side.',
    };
  }

  const looksStrongBack =
    backStrongScore >= 2 ||
    (backStrongScore >= 1 && (hasPhone || hasBloodGroup)) ||
    (hasPhone && hasBloodGroup);

  if (!looksStrongBack) {
    if (frontStrongScore >= 1 || univScore >= 2 || hasRguktRoll) {
      return {
        isValid: false,
        reason: 'This looks like the ID card Front. Please upload the Back side.',
      };
    }
    return {
      isValid: false,
      reason: 'This is not a valid RGUKT ID card Back photo. Upload a clear RGUKT ID Back.',
    };
  }

  return { isValid: true, reason: '' };
}

/**
 * Verifies an uploaded College ID card photo (Front or Back) via OCR.
 * For Back side, strictly requires extracting a valid parent mobile number,
 * and runs a cropped contrast-stretched rescue pass if the first two passes miss it.
 */
export async function verifyAndScanIdCard(source, side = 'front', expectedRollNumber = '') {
  if (!source) {
    return { isValid: false, reason: 'No image selected.', parentPhones: [] };
  }

  const { canvases, img } = await prepareOcrBundle(source);
  const origSize = img ? { width: img.naturalWidth || img.width, height: img.naturalHeight || img.height } : null;
  const worker = await getOcrWorker();
  const texts = [];
  const candidates = [];
  const lineBoxes = [];

  for (let i = 0; i < canvases.length; i += 1) {
    const result = await worker.recognize(canvases[i]);
    const text = result?.data?.text || '';
    texts.push(text);
    if (side === 'back') {
      const extracted = extractLineCandidates(result?.data, i, {
        canvasSize: { width: canvases[i].width, height: canvases[i].height },
        origSize,
        cropOffsetY: 0,
      });
      candidates.push(...extracted.candidates);
      lineBoxes.push(...extracted.lineBoxes);
    }
  }

  let combinedText = texts.join('\n');
  let check = verifyIdCardText(combinedText, side, expectedRollNumber);

  // Rescue pass for ID Back when dark header/glare hides the small printed parent mobile number
  if (side === 'back' && lineBoxes.length === 0 && candidates.length === 0 && img) {
    try {
      const cropRatio = 0.2;
      const cropOffsetY = Math.max(0, Math.floor((origSize?.height || 0) * cropRatio));
      const rescueCanvas = buildCroppedStretchCanvas(img, cropRatio);
      const rescueResult = await worker.recognize(rescueCanvas);
      const rescueText = rescueResult?.data?.text || '';
      if (rescueText) {
        texts.push(rescueText);
        combinedText = texts.join('\n');
        const extracted = extractLineCandidates(rescueResult?.data, canvases.length, {
          canvasSize: { width: rescueCanvas.width, height: rescueCanvas.height },
          origSize: origSize ? { width: origSize.width, height: origSize.height - cropOffsetY } : null,
          cropOffsetY,
        });
        candidates.push(...extracted.candidates);
        lineBoxes.push(...extracted.lineBoxes);
        check = verifyIdCardText(combinedText, side, expectedRollNumber);
      }
    } catch {
      // Non-fatal: fall through to strict missing-phone check below
    }
  }

  // Digit-only cropped re-reads on every detected candidate line for exact accuracy
  if (side === 'back' && img && lineBoxes.length > 0) {
    const digitVerified = await verifyBoxesWithDigitWorker(img, lineBoxes, 10);
    candidates.push(...digitVerified);
  }

  const parentPhones =
    side === 'back'
      ? rankAndDedupeCandidates(candidates, { parentOnly: true, minSinglePassConf: 55 })
      : [];

  if (side === 'back' && !check.isValid) {
    return { isValid: false, reason: check.reason, parentPhones: [] };
  }

  if (side === 'back' && parentPhones.length === 0) {
    return {
      isValid: false,
      reason: 'Could not read parent mobile number clearly from ID Back. Upload a clearer, well-lit photo.',
      parentPhones: [],
    };
  }

  return {
    isValid: check.isValid,
    reason: check.reason,
    parentPhones,
  };
}

/**
 * Compares two 16x16 grayscale arrays using both Mean Absolute Difference (MAD)
 * and Pearson correlation (invariant to brightness/exposure shifts).
 */
function compareGray16(gA, gB) {
  let diffSum = 0;
  let sumA = 0;
  let sumB = 0;
  for (let i = 0; i < 256; i += 1) {
    diffSum += Math.abs(gA[i] - gB[i]);
    sumA += gA[i];
    sumB += gB[i];
  }
  const mad = diffSum / 256;
  const meanA = sumA / 256;
  const meanB = sumB / 256;
  let num = 0;
  let denA = 0;
  let denB = 0;
  for (let i = 0; i < 256; i += 1) {
    const dA = gA[i] - meanA;
    const dB = gB[i] - meanB;
    num += dA * dB;
    denA += dA * dA;
    denB += dB * dB;
  }
  const denom = Math.sqrt(denA * denB);
  const corr = denom > 1e-6 ? num / denom : 0;
  return mad < 12 || (corr > 0.92 && mad < 32);
}

/** Rotates a 16x16 grid clockwise by `turns` * 90 degrees (1, 2, or 3). */
function rotateGray16(src, turns) {
  const out = new Uint8Array(256);
  for (let y = 0; y < 16; y += 1) {
    for (let x = 0; x < 16; x += 1) {
      let nx = x;
      let ny = y;
      if (turns === 1) { nx = 15 - y; ny = x; }
      else if (turns === 2) { nx = 15 - x; ny = 15 - y; }
      else if (turns === 3) { nx = y; ny = 15 - x; }
      out[ny * 16 + nx] = src[y * 16 + x];
    }
  }
  return out;
}

/**
 * Perceptual comparison to block uploading the exact same photo as both
 * ID Front and ID Back — including re-snaps with different lighting or rotation (90/180/270 deg).
 */
export async function areImagesLikelySame(dataUrlA, dataUrlB) {
  if (!dataUrlA || !dataUrlB) return false;
  if (dataUrlA === dataUrlB) return true;
  try {
    const [imgA, imgB] = await Promise.all([loadImage(dataUrlA), loadImage(dataUrlB)]);
    const sample = (img) => {
      const c = document.createElement('canvas');
      c.width = 16;
      c.height = 16;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0, 16, 16);
      const data = ctx.getImageData(0, 0, 16, 16).data;
      const gray = new Uint8Array(256);
      for (let i = 0, p = 0; i < data.length; i += 4, p += 1) {
        gray[p] = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
      }
      return gray;
    };
    const gA = sample(imgA);
    const gB = sample(imgB);
    if (compareGray16(gA, gB)) return true;
    for (let turns = 1; turns <= 3; turns += 1) {
      if (compareGray16(gA, rotateGray16(gB, turns))) return true;
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Extracts ONLY the parent mobile number from the backside of the College ID card.
 * Runs two-pass OCR (contrast grayscale + Otsu threshold) with parent-keyword scoring
 * and cross-pass consensus so the returned number is as accurate as possible.
 */
export async function extractParentPhoneFromIdBack(source) {
  if (!source) return [];
  const { canvases, img } = await prepareOcrBundle(source);
  const origSize = img ? { width: img.naturalWidth || img.width, height: img.naturalHeight || img.height } : null;
  const worker = await getOcrWorker();
  const candidates = [];
  const lineBoxes = [];

  for (let i = 0; i < canvases.length; i += 1) {
    const result = await worker.recognize(canvases[i]);
    const extracted = extractLineCandidates(result?.data, i, {
      canvasSize: { width: canvases[i].width, height: canvases[i].height },
      origSize,
      cropOffsetY: 0,
    });
    candidates.push(...extracted.candidates);
    lineBoxes.push(...extracted.lineBoxes);
  }

  if (img && lineBoxes.length > 0) {
    const digitVerified = await verifyBoxesWithDigitWorker(img, lineBoxes, 10);
    candidates.push(...digitVerified);
  }

  return rankAndDedupeCandidates(candidates, { parentOnly: true, minSinglePassConf: 55 });
}

/**
 * Extracts ALL unique Indian 10-digit mobile numbers from an Undertaking Letter.
 * Runs two-pass full-page OCR plus digit-only cropped re-reads with consensus
 * scoring and reading-order preservation.
 */
export async function extractUndertakingPhones(source) {
  if (!source) return [];
  const { canvases, img } = await prepareOcrBundle(source);
  const origSize = img ? { width: img.naturalWidth || img.width, height: img.naturalHeight || img.height } : null;
  const worker = await getOcrWorker();
  const candidates = [];
  const lineBoxes = [];

  for (let i = 0; i < canvases.length; i += 1) {
    const result = await worker.recognize(canvases[i]);
    const extracted = extractLineCandidates(result?.data, i, {
      canvasSize: { width: canvases[i].width, height: canvases[i].height },
      origSize,
      cropOffsetY: 0,
    });
    candidates.push(...extracted.candidates);
    lineBoxes.push(...extracted.lineBoxes);
  }

  if (img && lineBoxes.length > 0) {
    const digitVerified = await verifyBoxesWithDigitWorker(img, lineBoxes, 10);
    candidates.push(...digitVerified);
  }

  return rankAndDedupeCandidates(candidates, { parentOnly: false });
}

// Backward-compatible alias used by StudentProfilePage
export const extractPhonesFromImage = extractUndertakingPhones;

/**
 * Normalizes and deduplicates a list of phone strings into clean 10-digit Indian numbers.
 */
export function normalizePhoneList(list) {
  const seen = new Set();
  const out = [];
  for (const raw of list || []) {
    const digits = String(raw || '').replace(/\D/g, '');
    const normalized =
      digits.length > 10 && digits.startsWith('91')
        ? digits.slice(-10)
        : digits.length === 11 && digits.startsWith('0')
          ? digits.slice(1)
          : digits;
    if (isValidIndianMobile(normalized) && !seen.has(normalized)) {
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
