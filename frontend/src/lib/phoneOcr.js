// High-accuracy client-side OCR phone extractor using lazy-loaded Tesseract.js.
// Uses dual-pass preprocessing (contrast grayscale + Otsu binarization) and
// cross-pass consensus scoring so parent numbers on ID backs and mobile numbers
// on undertaking letters are extracted cleanly without misreads.

let workerPromise = null;
let digitWorkerPromise = null;
let sparseWorkerPromise = null;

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
 * Sparse-text Tesseract worker (PSM 11) for finding isolated printed/pen-written
 * phone numbers on busy physical ID cards surrounded by background graphics.
 */
async function getSparseWorker() {
  if (!sparseWorkerPromise) {
    sparseWorkerPromise = (async () => {
      const { createWorker } = await import('tesseract.js');
      const worker = await createWorker('eng');
      await worker.setParameters({
        tessedit_pageseg_mode: '11',
        preserve_interword_spaces: '1',
      });
      return worker;
    })();
  }
  try {
    return await sparseWorkerPromise;
  } catch (err) {
    sparseWorkerPromise = null;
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
 * Extracts an ink-darkness grayscale value (0=dark ink, 255=paper background)
 * using min(R, G, B) so blue, black, purple, green, and red ballpoint pen ink
 * all stand out strongly instead of fading in standard luma conversion.
 */
function inkGrayFromRgb(r, g, b) {
  return Math.min(r, g, b);
}

/**
 * Integral-image local adaptive thresholding (O(W*H)).
 * Keeps thin pen-written digits crisp even under shadows, glare, or uneven lighting.
 */
function applyAdaptiveThreshold(gray, width, height, radius, offset = 12) {
  const stride = width + 1;
  const sat = new Uint32Array(stride * (height + 1));

  for (let y = 0; y < height; y += 1) {
    let rowSum = 0;
    const rowOff = y * width;
    const satRow = (y + 1) * stride;
    const prevSatRow = y * stride;
    for (let x = 0; x < width; x += 1) {
      rowSum += gray[rowOff + x];
      sat[satRow + x + 1] = sat[prevSatRow + x + 1] + rowSum;
    }
  }

  const out = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(height - 1, y + radius);
    const topOff = y0 * stride;
    const botOff = (y1 + 1) * stride;
    const rowOff = y * width;
    for (let x = 0; x < width; x += 1) {
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(width - 1, x + radius);
      const count = (x1 - x0 + 1) * (y1 - y0 + 1);
      const sum =
        sat[botOff + x1 + 1] -
        sat[topOff + x1 + 1] -
        sat[botOff + x0] +
        sat[topOff + x0];
      const mean = sum / count;
      out[rowOff + x] = gray[rowOff + x] < mean - offset ? 0 : 255;
    }
  }
  return out;
}

/**
 * Subtle 4-connected dark-ink dilation to reconnect broken thin ballpoint pen strokes
 * without closing the loops inside digits like 0, 6, 8, or 9.
 */
function dilateDarkInkCross(bin, width, height) {
  const out = new Uint8Array(bin);
  for (let y = 1; y < height - 1; y += 1) {
    const rowOff = y * width;
    for (let x = 1; x < width - 1; x += 1) {
      const idx = rowOff + x;
      if (bin[idx] === 0) continue;
      if (
        bin[idx - 1] === 0 ||
        bin[idx + 1] === 0 ||
        bin[idx - width] === 0 ||
        bin[idx + width] === 0
      ) {
        out[idx] = 0;
      }
    }
  }
  return out;
}

/**
 * Builds a full-page (or bottom-cropped) blue/black pen-ink adaptive canvas.
 * Rescues handwritten/pen-filled ID cards where global Otsu washes out ink.
 */
function buildInkAdaptiveCanvas(img, cropTopRatio = 0) {
  const origW = img.naturalWidth || img.width;
  const origH = img.naturalHeight || img.height;
  const sy = Math.max(0, Math.floor(origH * cropTopRatio));
  const sh = Math.max(1, origH - sy);

  let scale = 1;
  const maxDim = Math.max(origW, sh);
  if (maxDim < 1400) scale = Math.min(2.6, 1750 / maxDim);
  else if (maxDim > 2100) scale = 2100 / maxDim;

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
    const total = width * height;
    const ink = new Uint8Array(total);
    for (let i = 0, p = 0; i < d.length; i += 4, p += 1) {
      ink[p] = inkGrayFromRgb(d[i], d[i + 1], d[i + 2]);
    }
    const radius = Math.max(12, Math.round(Math.min(width, height) / 28));
    const bin = applyAdaptiveThreshold(ink, width, height, radius, 14);
    for (let i = 0, p = 0; i < d.length; i += 4, p += 1) {
      const v = bin[p];
      d[i] = v;
      d[i + 1] = v;
      d[i + 2] = v;
      d[i + 3] = 255;
    }
    ctx.putImageData(imgData, 0, 0);
  } catch {
    // Keep drawn canvas if pixel read fails
  }

  return canvas;
}

/**
 * Stretches ink-channel contrast using 2nd-98th percentiles on a cropped region
 * (default bottom 75%) so dark headers/photos don't wash out printed or pen-written phone numbers.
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
      const g = inkGrayFromRgb(d[i], d[i + 1], d[i + 2]);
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
  /\b(student|self|applicant|candidate|ward'?s?|my\s*(mob|mobile|ph|phone|cell|no|number)|yours?\s+faithfully|signature\s+of\s+(the\s+)?student|college|office|campus|university|rgukt|principal|dean|warden|hostel|aadhaar|aadhar|uid|roll|reg|id\s*no|dob|birth|pin|pincode|zip|fax|landline|website|email)\b/i;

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
 * Repairs only unambiguous single-character OCR lookalikes (O->0, l/I/|->1)
 * strictly inside numeric runs on labeled phone lines when >= 9 real digits
 * are already present. Refuses risky letter guesses (S/B/Z/G) so wrong digits
 * are never invented.
 */
function repairPhoneLineText(lineText) {
  if (!PARENT_LABEL_REGEX.test(lineText) && !GENERIC_PHONE_LABEL_REGEX.test(lineText)) {
    return lineText;
  }
  return lineText.replace(/(?<!\w)[\dOlI|][\dOlI|\s\-./()]{9,16}(?!\w)/g, (run) => {
    const digitCount = (run.match(/\d/g) || []).length;
    const repaired = run
      .replace(/[Oo]/g, '0')
      .replace(/[lI|]/g, '1');
    const cleanDigits = repaired.replace(/\D/g, '');
    if (digitCount >= 9 && cleanDigits.length >= 10 && cleanDigits.length <= 12) {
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
    const isExcludedLine =
      (EXCLUDE_LINE_REGEX.test(rawLine) || EXCLUDE_LINE_REGEX.test(prev1)) &&
      !PARENT_LABEL_REGEX.test(rawLine);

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

    // Queue lines with a valid bbox that either matched a phone OR look like a
    // labeled parent/phone line (even if 0 handwritten digits were read in the general pass!)
    // so the digit-only ink-enhanced worker can verify or rescue pen-written numbers.
    const isLabeledPhoneLine = (isParentLine || isPhoneLine) && !isExcludedLine;
    const shouldCrop =
      lines[idx].bbox &&
      canvasSize &&
      origSize &&
      (foundInLine || isLabeledPhoneLine);

    if (shouldCrop) {
      // Tighten bbox around numeric words ONLY when a full number was already found;
      // otherwise extend the crop rightward so faint pen-written digits after the label are included.
      let targetBox = lines[idx].bbox;
      let expandRight = false;
      const numericWords = lines[idx].words.filter((w) => {
        const t = String(w?.text || '');
        return w?.bbox && (/[\d+]/.test(t) && ((t.match(/\d/g) || []).length >= 2 || t.includes('+')));
      });
      if (foundInLine && numericWords.length > 0) {
        const nx0 = Math.min(...numericWords.map((w) => w.bbox.x0));
        const ny0 = Math.min(...numericWords.map((w) => w.bbox.y0));
        const nx1 = Math.max(...numericWords.map((w) => w.bbox.x1));
        const ny1 = Math.max(...numericWords.map((w) => w.bbox.y1));
        const joinedDigits = numericWords.map((w) => (w.text || '').replace(/\D/g, '')).join('');
        if (joinedDigits.length >= 8 && joinedDigits.length <= 15 && nx1 > nx0 && ny1 > ny0) {
          targetBox = { x0: nx0, y0: ny0, x1: nx1, y1: ny1 };
        }
      } else if (!foundInLine && isLabeledPhoneLine) {
        expandRight = true;
        // Start crop just after printed label words (e.g. "Parent Ph:") so letters/colons
        // never leak into the digit-only worker when reading pen-written numbers beside it.
        const labelWords = lines[idx].words.filter((w) => {
          const t = String(w?.text || '');
          return w?.bbox && (PARENT_LABEL_REGEX.test(t) || GENERIC_PHONE_LABEL_REGEX.test(t) || /:$/.test(t));
        });
        if (labelWords.length > 0) {
          const afterLabelX = Math.max(...labelWords.map((w) => w.bbox.x1));
          if (canvasSize.width - afterLabelX >= Math.max(40, canvasSize.width * 0.2)) {
            targetBox = {
              x0: Math.max(targetBox.x0, afterLabelX - 2),
              y0: targetBox.y0,
              x1: targetBox.x1,
              y1: targetBox.y1,
            };
          }
        }
      }

      const sx = origSize.width / canvasSize.width;
      const sy = origSize.height / canvasSize.height;
      const lineH = Math.max(8, Math.round((targetBox.y1 - targetBox.y0) * sy));
      const mapped = {
        x0: Math.max(0, Math.floor(targetBox.x0 * sx)),
        y0: Math.max(0, Math.floor(cropOffsetY + targetBox.y0 * sy - (expandRight ? lineH * 0.25 : 0))),
        x1: expandRight
          ? origSize.width
          : Math.min(origSize.width, Math.ceil(targetBox.x1 * sx)),
        y1: Math.min(origSize.height, Math.ceil(cropOffsetY + targetBox.y1 * sy + (expandRight ? lineH * 0.35 : 0))),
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
 * Removes thin horizontal fill-in underlines ("Parent Phone: __________") that
 * glue the bottoms of pen-written digits together when binarized.
 * Only clears rows belonging to long, thin horizontal segments so digit strokes stay intact.
 */
function suppressLongHorizontalLines(bin, width, height) {
  const out = new Uint8Array(bin);
  const minRun = Math.max(40, Math.round(width * 0.35));

  for (let y = 1; y < height - 1; y += 1) {
    const rowOff = y * width;
    let runStart = -1;
    for (let x = 0; x <= width; x += 1) {
      const isBlack = x < width && bin[rowOff + x] === 0;
      if (isBlack && runStart === -1) {
        runStart = x;
      } else if (!isBlack && runStart !== -1) {
        const runLen = x - runStart;
        if (runLen >= minRun) {
          // Verify segment is mostly thin (not a tall dark box or thick digit body)
          let supportedPixels = 0;
          for (let rx = runStart; rx < x; rx += 1) {
            const hasAbove = bin[(y - 1) * width + rx] === 0 && y >= 2 && bin[(y - 2) * width + rx] === 0;
            const hasBelow = bin[(y + 1) * width + rx] === 0 && y + 2 < height && bin[(y + 2) * width + rx] === 0;
            if (hasAbove && hasBelow) supportedPixels += 1;
          }
          if (supportedPixels < runLen * 0.45) {
            for (let rx = runStart; rx < x; rx += 1) {
              // Keep pixels where a vertical stroke crosses straight through the line
              const crossesVertically =
                y >= 2 &&
                y + 2 < height &&
                bin[(y - 2) * width + rx] === 0 &&
                bin[(y + 2) * width + rx] === 0;
              if (!crossesVertically) out[rowOff + rx] = 255;
            }
          }
        }
        runStart = -1;
      }
    }
  }
  return out;
}

/**
 * Generates 4 cropped variants of a phone line region from the original image:
 *   0: ink-channel (min RGB) contrast-stretched grayscale (boosts blue/black/red pen)
 *   1: Otsu binary (razor-sharp for printed/digital ID cards)
 *   2: local adaptive threshold on ink channel (handles shadows & faint ballpoint ink)
 *   3: slightly boldened adaptive ink (reconnects broken thin pen strokes)
 */
function buildDigitCropCanvases(img, bbox) {
  const origW = img.naturalWidth || img.width;
  const origH = img.naturalHeight || img.height;
  const rawW = bbox.x1 - bbox.x0;
  const rawH = bbox.y1 - bbox.y0;
  const padX = Math.max(12, Math.round(rawH * 0.7));
  const padY = Math.max(8, Math.round(rawH * 0.5));

  const sx = Math.max(0, bbox.x0 - padX);
  const sy = Math.max(0, bbox.y0 - padY);
  const ex = Math.min(origW, bbox.x1 + padX);
  const ey = Math.min(origH, bbox.y1 + padY);
  const sw = Math.max(1, ex - sx);
  const sh = Math.max(1, ey - sy);

  // Target ~88px text line height for Tesseract single-line digit recognition
  const scale = Math.max(1, Math.min(4, 88 / Math.max(10, rawH)));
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
  const adaptive = makeBase();
  const bold = makeBase();

  try {
    const imgData = stretch.ctx.getImageData(0, 0, w, h);
    const d = imgData.data;
    const total = w * h;
    const ink = new Uint8Array(total);
    const hist = new Uint32Array(256);

    for (let i = 0, p = 0; i < d.length; i += 4, p += 1) {
      const g = inkGrayFromRgb(d[i], d[i + 1], d[i + 2]);
      ink[p] = g;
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
    const threshold = computeOtsuThreshold(ink);
    const adaptiveRadius = Math.max(10, Math.round(h / 2.6));
    const rawAdapBin = applyAdaptiveThreshold(ink, w, h, adaptiveRadius, 11);
    const adapBin = suppressLongHorizontalLines(rawAdapBin, w, h);
    const boldBin = dilateDarkInkCross(adapBin, w, h);

    const bData = binary.ctx.createImageData(w, h);
    const aData = adaptive.ctx.createImageData(w, h);
    const bdData = bold.ctx.createImageData(w, h);
    for (let i = 0, p = 0; i < d.length; i += 4, p += 1) {
      const st = Math.max(0, Math.min(255, Math.round(((ink[p] - lo) * 255) / span)));
      d[i] = st; d[i + 1] = st; d[i + 2] = st;

      const bw = ink[p] > threshold ? 255 : 0;
      bData.data[i] = bw; bData.data[i + 1] = bw; bData.data[i + 2] = bw; bData.data[i + 3] = 255;

      const ab = adapBin[p];
      aData.data[i] = ab; aData.data[i + 1] = ab; aData.data[i + 2] = ab; aData.data[i + 3] = 255;

      const bb = boldBin[p];
      bdData.data[i] = bb; bdData.data[i + 1] = bb; bdData.data[i + 2] = bb; bdData.data[i + 3] = 255;
    }
    stretch.ctx.putImageData(imgData, 0, 0);
    binary.ctx.putImageData(bData, 0, 0);
    adaptive.ctx.putImageData(aData, 0, 0);
    bold.ctx.putImageData(bdData, 0, 0);
  } catch {
    return [stretch.c];
  }

  return [stretch.c, binary.c, adaptive.c, bold.c];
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
        // Inspect per-digit confidence so 1 blurry digit inside a 10-digit number
        // cannot hide behind a high average line confidence.
        const digitSymbols = Array.isArray(res?.data?.symbols)
          ? res.data.symbols.filter((s) => /\d/.test(String(s?.text || '')))
          : [];
        const minDigitConf =
          digitSymbols.length >= 10
            ? Math.min(...digitSymbols.map((s) => Number(s?.confidence) || 0))
            : conf;
        const found = extractIndianPhonesFromText(text);
        for (const phone of found) {
          verifiedCandidates.push({
            phone,
            confidence: conf,
            minDigitConf,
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
function rankAndDedupeCandidates(
  allCandidates,
  { parentOnly = false, minSinglePassConf = 0, strictAgreement = false } = {}
) {
  const map = new Map();

  for (const c of allCandidates) {
    const entry = map.get(c.phone) || {
      phone: c.phone,
      fullPasses: new Set(),
      digitPasses: new Set(),
      allPasses: new Set(),
      boxKeys: new Set(),
      maxConf: 0,
      bestMinDigitConf: 0,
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
    entry.bestMinDigitConf = Math.max(entry.bestMinDigitConf, c.minDigitConf ?? c.confidence);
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

    // Strict anti-misread gate: NEVER return a guessed or conflicting digit!
    if (strictAgreement) {
      // Single-pass reads must have very high overall AND per-digit confidence.
      if (chosen.allPasses.size < 2 && (chosen.maxConf < 78 || chosen.bestMinDigitConf < 55)) {
        return [];
      }
      // If another near-twin candidate (differs by 1-2 digits) appeared in raw reads
      // and the winner does NOT have a clear >= 2 pass lead, refuse to guess.
      const conflictingTwin = items.find(
        (other) =>
          other.phone !== chosen.phone &&
          hammingDistance(other.phone, chosen.phone) <= 2 &&
          other.allPasses.size >= 1 &&
          chosen.allPasses.size - other.allPasses.size < 2
      );
      if (conflictingTwin) {
        return [];
      }
      // Reject if even the best digit-verified read still had a very blurry digit.
      if (chosen.digitPasses.size > 0 && chosen.bestMinDigitConf < 40 && chosen.allPasses.size < 3) {
        return [];
      }
    } else if (minSinglePassConf > 0 && chosen.allPasses.size === 1 && chosen.maxConf < minSinglePassConf) {
      return [];
    }

    return [chosen.phone];
  }

  // Undertaking letter: keep ONLY non-excluded (non-student) parent/guardian numbers
  // in top-to-bottom reading order.
  const selected = pruned
    .filter((c) => c.excludedHits === 0 || c.parentHits > 0)
    .slice(0, 20);
  selected.sort((a, b) => a.minOrderIndex - b.minOrderIndex);
  return selected.map((c) => c.phone);
}

const AADHAAR_DOC_REGEX = /\b(government\s+of\s+india|unique\s+identification|uidai|mera\s+aadhaar|aadhaar\s+no|aadhar\s+no)\b/i;
const OTHER_GOVT_ID_REGEX = /\b(income\s+tax\s+department|permanent\s+account\s+number|election\s+commission\s+of\s+india|elector'?s?\s+photo|driving\s+licen[cs]e|motor\s+vehicles?)\b/i;

// Strict RGUKT identity markers covering ALL campuses & ID card styles
// (Ongole, Nuzvid, RK Valley/Idupulapaya, Srikakulam, Basar; PUC, B.Tech, M.Tech, old/new layouts)
// with light OCR-typo tolerance for blurry or pen-filled physical cards.
const STRICT_RGUKT_REGEX =
  /\b(r\.?\s*g\.?\s*u\.?\s*[khx]?\s*[t7]|raj[i1l]v\s+gandh[i1l]|kn[o0]wledge\s+techn[o0]l|rgukt[a-z]*\.ac\.in|rgukt\.in|ap\s*iiit|[0o]ng[o0]le|nuzv[i1l]d|nuz[i1l]v[i1l]du|[i1l]dupulapaya|r\.?\s*k\.?\s*valley|sr[i1l]kakula[mn]|etcherla|basar|iiit[\s\-]*([o0]ng|nuz|rkv|sklm|basar))\b/i;

// Common non-RGUKT universities/colleges to reject if uploaded without RGUKT branding
const NON_RGUKT_INSTITUTION_REGEX =
  /\b(jntu|jntuh|jntuk|jntua|srm\s+(university|institute)|vit\s+university|vellore\s+institute|andhra\s+university|osmania\s+university|gitam|kl\s+university|klu|vignan|amrita|manipal|narayana\s+engineering|chaitanya\s+bharathi|cbit|bits\s+pilani|nit\s+|iit\s+(bombay|delhi|madras|kanpur|kharagpur|roorkee|guwahati|hyderabad|tirupati))\b/i;

// Words shared on Front header (rarely present as main body of Back)
const ID_UNIVERSITY_KEYWORDS = [
  /\br\.?\s*g\.?\s*u\.?\s*[khx]?\s*[t7]\b/i,
  /\braj[i1l]v\s+gandh[i1l]\b/i,
  /\b[0o]ng[o0]le\b/i,
  /\bnuzv[i1l]d\b|\bnuz[i1l]v[i1l]du\b/i,
  /\b[i1l]dupulapaya\b|\br\.?\s*k\.?\s*valley\b/i,
  /\bsr[i1l]kakula[mn]\b|\betcherla\b/i,
  /\bbasar\b/i,
  /\biiit\b/i,
  /\buniversity\b/i,
  /\bkn[o0]wledge\b/i,
  /\btechn[o0]l/i,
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
// Matches real RGUKT campus roll numbers (O=Ongole, S=Srikakulam, R=RK Valley, N=Nuzvid, B=Basar;
// also tolerates OCR reading leading O as 0 or internal 0 as O) while blocking words like BOOK123/SOON123.
const RGUKT_ROLL_REGEX = /\b[osrnb0][0123][0-9o][0-9o]{3,5}\b/i;

function normalizeRollLike(str) {
  const clean = String(str || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (clean.length < 4) return '';
  if (/^0\d{5,7}$/.test(clean)) return `O${clean.slice(1)}`;
  return clean;
}

export function rollsMatch(expectedRoll, cardRoll) {
  const exp = normalizeRollLike(expectedRoll);
  const card = normalizeRollLike(cardRoll);
  if (!exp || !card) return false;
  if (exp === card) return true;
  return exp.replace(/0/g, 'O') === card.replace(/0/g, 'O');
}

function levenshtein(a, b) {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  let prev = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= m; i += 1) {
    const curr = [i];
    for (let j = 1; j <= n; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    prev = curr;
  }
  return prev[n];
}

function nameTokens(raw) {
  return String(raw || '')
    .toLowerCase()
    .replace(/[^a-z\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !['mr', 'ms', 'mrs', 'kumari', 'sri', 'smt', 'miss', 'name', 'student'].includes(t));
}

function nameInitials(raw) {
  return String(raw || '')
    .toLowerCase()
    .replace(/[^a-z\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length === 1);
}

function tokensClose(a, b) {
  if (a === b) return true;
  const minLen = Math.min(a.length, b.length);
  if (minLen >= 4 && levenshtein(a, b) <= 1) return true;
  if (minLen >= 7 && levenshtein(a, b) <= 2) return true;
  return false;
}

export function namesMatch(expectedName, cardName) {
  const expTokens = nameTokens(expectedName);
  const cardTokens = nameTokens(cardName);
  if (expTokens.length === 0 || cardTokens.length === 0) return true;

  let matchedExp = 0;
  for (const et of expTokens) {
    if (cardTokens.some((ct) => tokensClose(et, ct))) matchedExp += 1;
  }
  let matchedCard = 0;
  for (const ct of cardTokens) {
    if (expTokens.some((et) => tokensClose(et, ct))) matchedCard += 1;
  }
  if (matchedExp >= 2 || matchedCard >= 2) return true;

  if (matchedExp === 1 && matchedCard === 1) {
    const expInit = nameInitials(expectedName);
    const cardInit = nameInitials(cardName);
    const hasInitialBridge =
      expInit.some((ch) => cardTokens.some((ct) => ct.startsWith(ch))) ||
      cardInit.some((ch) => expTokens.some((et) => et.startsWith(ch))) ||
      expTokens.length === 1 ||
      cardTokens.length === 1;
    if (hasInitialBridge) return true;
  }
  return false;
}

function extractDetectedRollsFromText(text) {
  const matches = String(text || '').toUpperCase().match(/\b[OSRNB0][0123][0-9O][0-9O]{3,5}\b/g) || [];
  const seen = new Set();
  const out = [];
  for (const m of matches) {
    const norm = normalizeRollLike(m);
    if (norm && !seen.has(norm)) {
      seen.add(norm);
      out.push(norm);
    }
  }
  return out;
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
 * When expectedRollNumber is provided, also rejects cards showing a different RGUKT ID.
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

    // Reject if the student entered a College ID and the Front card shows a different RGUKT ID
    const cleanExpRoll = normalizeRollLike(expectedRollNumber);
    if (cleanExpRoll.length >= 5) {
      const detectedRolls = extractDetectedRollsFromText(text);
      if (!hasExpectedRoll && detectedRolls.length > 0) {
        return {
          isValid: false,
          reason: `ID card number (${detectedRolls[0]}) does not match your entered College ID (${cleanExpRoll}). Upload only your own ID card.`,
        };
      }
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

  const cleanExpRollBack = normalizeRollLike(expectedRollNumber);
  if (cleanExpRollBack.length >= 5) {
    const detectedRolls = extractDetectedRollsFromText(text);
    if (!rollMatchesText(cleanExpRollBack, text) && detectedRolls.length > 0) {
      return {
        isValid: false,
        reason: `ID Back number (${detectedRolls[0]}) does not match your entered College ID (${cleanExpRollBack}). Upload only your own ID card.`,
      };
    }
  }

  return { isValid: true, reason: '' };
}

/**
 * Builds a zoomed center-cropped pen-ink adaptive canvas (drops noisy outer borders
 * when a physical ID card is photographed sitting on a patterned table or poster).
 */
function buildCenterZoomInkCanvas(img, marginRatio = 0.14) {
  const origW = img.naturalWidth || img.width;
  const origH = img.naturalHeight || img.height;
  const sx = Math.max(0, Math.floor(origW * marginRatio));
  const sy = Math.max(0, Math.floor(origH * marginRatio));
  const sw = Math.max(1, origW - sx * 2);
  const sh = Math.max(1, origH - sy * 2);

  let scale = 1;
  const maxDim = Math.max(sw, sh);
  if (maxDim < 1500) scale = Math.min(2.8, 1850 / maxDim);
  else if (maxDim > 2100) scale = 2100 / maxDim;

  const width = Math.max(1, Math.round(sw * scale));
  const height = Math.max(1, Math.round(sh * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, width, height);

  try {
    const imgData = ctx.getImageData(0, 0, width, height);
    const d = imgData.data;
    const ink = new Uint8Array(width * height);
    for (let i = 0, p = 0; i < d.length; i += 4, p += 1) {
      ink[p] = inkGrayFromRgb(d[i], d[i + 1], d[i + 2]);
    }
    const radius = Math.max(12, Math.round(Math.min(width, height) / 28));
    const bin = applyAdaptiveThreshold(ink, width, height, radius, 13);
    for (let i = 0, p = 0; i < d.length; i += 4, p += 1) {
      const v = bin[p];
      d[i] = v;
      d[i + 1] = v;
      d[i + 2] = v;
      d[i + 3] = 255;
    }
    ctx.putImageData(imgData, 0, 0);
  } catch {
    // Keep drawn canvas if pixel read fails
  }

  return { canvas, offsetX: sx, offsetY: sy, cropSize: { width: sw, height: sh } };
}

/**
 * Verifies an uploaded College ID card photo (Front or Back) via OCR.
 * For Back side, runs multi-pass + center-zoom + sparse-text + digit-only OCR
 * to extract parent mobile numbers (both digital/printed and pen-written).
 * If the card IS verified as a real RGUKT ID Back but pen-written digits are
 * still unreadable by OCR, returns { isValid: true, needsManualPhone: true }
 * instead of blocking the student from uploading a valid physical card.
 */
export async function verifyAndScanIdCard(source, side = 'front', expectedRollNumber = '') {
  if (!source) {
    return { isValid: false, reason: 'No image selected.', parentPhones: [], needsManualPhone: false };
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

  // Full-page pen-ink adaptive rescue pass (recovers blue/black/red pen details & faint cards)
  if (img && ((side === 'front' && !check.isValid) || (side === 'back' && (!check.isValid || candidates.length === 0)))) {
    try {
      const inkCanvas = buildInkAdaptiveCanvas(img, 0);
      const inkResult = await worker.recognize(inkCanvas);
      const inkText = inkResult?.data?.text || '';
      if (inkText) {
        texts.push(inkText);
        combinedText = texts.join('\n');
        check = verifyIdCardText(combinedText, side, expectedRollNumber);
        if (side === 'back') {
          const extracted = extractLineCandidates(inkResult?.data, canvases.length, {
            canvasSize: { width: inkCanvas.width, height: inkCanvas.height },
            origSize,
            cropOffsetY: 0,
          });
          candidates.push(...extracted.candidates);
          lineBoxes.push(...extracted.lineBoxes);
        }
      }
    } catch {
      // Non-fatal
    }
  }

  // Center-card zoomed sparse-text (PSM 11) rescue pass for small physical ID cards
  // photographed on busy tables/posters where default layout analysis loses pen text.
  if (img && side === 'back' && candidates.length === 0) {
    try {
      const sparseWorker = await getSparseWorker();
      const { canvas: zoomCanvas, offsetX, offsetY, cropSize } = buildCenterZoomInkCanvas(img, 0.14);
      const zoomRes = await sparseWorker.recognize(zoomCanvas);
      const zoomText = zoomRes?.data?.text || '';
      if (zoomText) {
        texts.push(zoomText);
        combinedText = texts.join('\n');
        check = verifyIdCardText(combinedText, side, expectedRollNumber);
        const extracted = extractLineCandidates(zoomRes?.data, canvases.length + 2, {
          canvasSize: { width: zoomCanvas.width, height: zoomCanvas.height },
          origSize: cropSize,
          cropOffsetY: offsetY,
        });
        // Adjust horizontal bbox back into original image coordinates
        for (const box of extracted.lineBoxes) {
          box.bbox.x0 = Math.min(origSize.width, box.bbox.x0 + offsetX);
          box.bbox.x1 = Math.min(origSize.width, box.bbox.x1 + offsetX);
          lineBoxes.push(box);
        }
        candidates.push(...extracted.candidates);
      }
    } catch {
      // Non-fatal
    }
  }

  // Bottom-crop ink-stretch rescue pass when dark headers/glare still hide phone numbers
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
        const extracted = extractLineCandidates(rescueResult?.data, canvases.length + 1, {
          canvasSize: { width: rescueCanvas.width, height: rescueCanvas.height },
          origSize: origSize ? { width: origSize.width, height: origSize.height - cropOffsetY } : null,
          cropOffsetY,
        });
        candidates.push(...extracted.candidates);
        lineBoxes.push(...extracted.lineBoxes);
        check = verifyIdCardText(combinedText, side, expectedRollNumber);
      }
    } catch {
      // Non-fatal
    }
  }

  // Digit-only ink-enhanced cropped re-reads on every detected candidate line
  if (side === 'back' && img && lineBoxes.length > 0) {
    const digitVerified = await verifyBoxesWithDigitWorker(img, lineBoxes, 10);
    candidates.push(...digitVerified);
  }

  if (side === 'back' && !check.isValid) {
    return { isValid: false, reason: check.reason, parentPhones: [], needsManualPhone: false };
  }

  // Strict verified parent phone extraction: requires multi-pass agreement
  // (or very high per-digit confidence) and refuses to guess between conflicting digits.
  const parentPhones =
    side === 'back'
      ? rankAndDedupeCandidates(candidates, { parentOnly: true, strictAgreement: true })
      : [];

  // Never prefill an unverified low-confidence guess into Parent Phone!
  if (side === 'back' && parentPhones.length === 0) {
    return {
      isValid: true,
      reason: '',
      parentPhones: [],
      suggestedPhone: '',
      needsManualPhone: true,
    };
  }

  return {
    isValid: check.isValid,
    reason: check.reason,
    parentPhones,
    suggestedPhone: '',
    needsManualPhone: false,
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
 * ID Front and ID Back - including re-snaps with different lighting or rotation (90/180/270 deg).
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

  if (img && candidates.length === 0) {
    try {
      const inkCanvas = buildInkAdaptiveCanvas(img, 0);
      const inkResult = await worker.recognize(inkCanvas);
      const extracted = extractLineCandidates(inkResult?.data, canvases.length, {
        canvasSize: { width: inkCanvas.width, height: inkCanvas.height },
        origSize,
        cropOffsetY: 0,
      });
      candidates.push(...extracted.candidates);
      lineBoxes.push(...extracted.lineBoxes);
    } catch {
      // Non-fatal
    }
  }

  if (img && lineBoxes.length > 0) {
    const digitVerified = await verifyBoxesWithDigitWorker(img, lineBoxes, 10);
    candidates.push(...digitVerified);
  }

  return rankAndDedupeCandidates(candidates, { parentOnly: true, strictAgreement: true });
}

/**
 * Extracts ALL unique Indian 10-digit mobile numbers from an Undertaking Letter.
 * Runs two-pass full-page OCR plus pen-ink adaptive rescue and digit-only cropped
 * re-reads with consensus scoring and reading-order preservation.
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

  // Always run the blue/black pen-ink adaptive pass on undertaking letters when
  // standard passes miss handwritten numbers.
  if (img && (candidates.length === 0 || lineBoxes.length === 0)) {
    try {
      const inkCanvas = buildInkAdaptiveCanvas(img, 0);
      const inkResult = await worker.recognize(inkCanvas);
      const extracted = extractLineCandidates(inkResult?.data, canvases.length, {
        canvasSize: { width: inkCanvas.width, height: inkCanvas.height },
        origSize,
        cropOffsetY: 0,
      });
      candidates.push(...extracted.candidates);
      lineBoxes.push(...extracted.lineBoxes);
    } catch {
      // Non-fatal
    }
  }

  if (img && lineBoxes.length > 0) {
    const digitVerified = await verifyBoxesWithDigitWorker(img, lineBoxes, 10);
    candidates.push(...digitVerified);
  }

  return rankAndDedupeCandidates(candidates, { parentOnly: false });
}

const UNDERTAKING_STRONG_KEYWORDS = [
  /\bundertaking\b/i,
  /\bundertake\b/i,
  /\bdeclaration\b/i,
  /\bdeclare\b/i,
  /\bhereby\b/i,
  /\babide\b/i,
  /\brules\b/i,
  /\bregulations\b/i,
  /\bpermission\b/i,
  /\bout\s*pass\b/i,
  /\bwarden\b/i,
  /\bconsent\b/i,
  /\baffidavit\b/i,
  /\bsignature\b/i,
  /\bfath?fully\b|\bfaithfully\b/i,
  /\bobedient\b/i,
  /\bsincerely\b/i,
  /\brespected\b/i,
];

const UNDERTAKING_CONTEXT_KEYWORDS = [
  /\bhostel\b/i,
  /\bleave\b/i,
  /\bparent/i,
  /\bfather/i,
  /\bmother/i,
  /\bguardian/i,
  /\bstudent\b/i,
  /\br\.?\s*g\.?\s*u\.?\s*[khx]?\s*[t7]\b/i,
  /\bongole\b|\bnuzvid\b|\bsrikakulam\b|\bvalley\b|\bbasar\b/i,
  /\bcampus\b/i,
  /\bprincipal\b|\bdean\b|\bdirector\b/i,
  /\bresponsible\b|\bresponsibility\b|\bliab/i,
  /\bdate\b/i,
  /\bsubmit\b/i,
  /\bagree\b/i,
  /\bsir\b|\bmadam\b/i,
];

/**
 * Verifies whether extracted OCR text looks like a genuine college/hostel undertaking letter.
 * Rejects blank images, selfies, govt IDs, receipts, random notes, and college ID cards.
 */
export function verifyUndertakingText(rawText) {
  const text = normalizeTextForPhoneScan(rawText).trim();
  const compactLen = text.replace(/\s+/g, '').length;

  if (compactLen < 20) {
    return {
      isValid: false,
      reason: 'No readable text found. Upload a clear photo of your signed undertaking letter.',
    };
  }

  if (AADHAAR_DOC_REGEX.test(text) || OTHER_GOVT_ID_REGEX.test(text)) {
    return {
      isValid: false,
      reason: 'Please upload your signed undertaking letter, not a government ID card.',
    };
  }

  const strongCount = UNDERTAKING_STRONG_KEYWORDS.filter((re) => re.test(text)).length;
  const contextCount = UNDERTAKING_CONTEXT_KEYWORDS.filter((re) => re.test(text)).length;

  // Reject clear ID cards uploaded into the undertaking slot
  const looksLikeIdCard =
    /\bidentity\s*card\b|\bid\s*card\b/i.test(text) && strongCount === 0;
  if (looksLikeIdCard) {
    return {
      isValid: false,
      reason: 'This looks like an ID card. Please upload your signed undertaking letter.',
    };
  }

  const isValid =
    strongCount >= 2 ||
    (strongCount >= 1 && contextCount >= 2) ||
    (contextCount >= 4 && compactLen >= 80);

  if (!isValid) {
    return {
      isValid: false,
      reason: 'This does not look like an undertaking letter. Upload a clear signed undertaking letter.',
    };
  }

  return { isValid: true, reason: '' };
}

/**
 * Verifies an uploaded Undertaking Letter via OCR and extracts ONLY parent/guardian
 * mobile numbers (excluding student numbers).
 */
export async function verifyAndScanUndertaking(source) {
  if (!source) {
    return { isValid: false, reason: 'No image selected.', phones: [] };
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
    const extracted = extractLineCandidates(result?.data, i, {
      canvasSize: { width: canvases[i].width, height: canvases[i].height },
      origSize,
      cropOffsetY: 0,
    });
    candidates.push(...extracted.candidates);
    lineBoxes.push(...extracted.lineBoxes);
  }

  let check = verifyUndertakingText(texts.join('\n'));

  // Pen-ink adaptive rescue pass for handwritten undertaking letters
  if (img && (!check.isValid || candidates.length === 0)) {
    try {
      const inkCanvas = buildInkAdaptiveCanvas(img, 0);
      const inkResult = await worker.recognize(inkCanvas);
      const inkText = inkResult?.data?.text || '';
      if (inkText) {
        texts.push(inkText);
        check = verifyUndertakingText(texts.join('\n'));
        const extracted = extractLineCandidates(inkResult?.data, canvases.length, {
          canvasSize: { width: inkCanvas.width, height: inkCanvas.height },
          origSize,
          cropOffsetY: 0,
        });
        candidates.push(...extracted.candidates);
        lineBoxes.push(...extracted.lineBoxes);
      }
    } catch {
      // Non-fatal
    }
  }

  if (!check.isValid) {
    return { isValid: false, reason: check.reason, phones: [] };
  }

  if (img && lineBoxes.length > 0) {
    const digitVerified = await verifyBoxesWithDigitWorker(img, lineBoxes, 10);
    candidates.push(...digitVerified);
  }

  return {
    isValid: true,
    reason: '',
    phones: rankAndDedupeCandidates(candidates, { parentOnly: false }),
  };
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
