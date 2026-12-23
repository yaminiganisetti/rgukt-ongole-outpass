// High-accuracy client-side OCR phone extractor using lazy-loaded Tesseract.js.
// Uses dual-pass preprocessing (contrast grayscale + Otsu binarization) and
// cross-pass consensus scoring so parent numbers on ID backs and mobile numbers
// on undertaking letters are extracted cleanly without misreads.

let workerPromise = null;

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
 * Generates two preprocessed canvases from the source image:
 *  - 'contrast': upscaled grayscale with gentle contrast boost (ideal for crisp print)
 *  - 'binary': Otsu thresholded black-on-white (ideal for shadows, glare & ink)
 */
async function prepareOcrCanvases(source) {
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
    return [contrastCanvas];
  }

  return [contrastCanvas, binaryCanvas];
}

const PARENT_LABEL_REGEX =
  /\b(parent|parents|father|mother|guardian|emer|emergency|f\/m|p\.?\s*no|parent'?s?\s*(no|num|mob|ph|cell|contact)?)\b/i;

const GENERIC_PHONE_LABEL_REGEX =
  /\b(mob|mobile|cell|ph|phone|contact|tel|call|no\.?|number)\b/i;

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
 * Repairs common single-character OCR lookalikes (O->0, l/I->1, S->5, B->8, Z->2, G->6)
 * strictly inside numeric-looking runs on labeled phone lines so printed/handwritten
 * mobile numbers recover cleanly without inventing digits.
 */
function repairPhoneLineText(lineText) {
  if (!PARENT_LABEL_REGEX.test(lineText) && !GENERIC_PHONE_LABEL_REGEX.test(lineText)) {
    return lineText;
  }
  return lineText.replace(/(?<!\w)[\dOlISBZqG][\dOlISBZqG\s\-./()]{8,16}(?!\w)/g, (run) => {
    const digitCount = (run.match(/\d/g) || []).length;
    const repaired = run
      .replace(/[Oo]/g, '0')
      .replace(/[lI|]/g, '1')
      .replace(/[Ss]/g, '5')
      .replace(/B/g, '8')
      .replace(/Z/g, '2')
      .replace(/G/g, '6')
      .replace(/q/g, '9');
    const cleanDigits = repaired.replace(/\D/g, '');
    // Only apply repair when most characters were already real digits (>= 7) and final length is 10-12
    if (digitCount >= 7 && cleanDigits.length >= 10 && cleanDigits.length <= 12) {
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
  const text = normalizeTextForPhoneScan(rawText);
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
 * Extracts scored candidates per line from Tesseract recognition output.
 */
function extractLineCandidates(ocrData, passIndex) {
  const candidates = [];
  const lines = Array.isArray(ocrData?.lines) && ocrData.lines.length > 0
    ? ocrData.lines.map((l) => ({ text: l.text || '', confidence: Number(l.confidence) || 0 }))
    : String(ocrData?.text || '')
        .split(/\r?\n/)
        .map((text) => ({ text, confidence: Number(ocrData?.confidence) || 0 }));

  for (let idx = 0; idx < lines.length; idx += 1) {
    const lineText = repairPhoneLineText(normalizeTextForPhoneScan(lines[idx].text));
    const prevText = idx > 0 ? normalizeTextForPhoneScan(lines[idx - 1].text) : '';
    const conf = lines[idx].confidence;

    PHONE_PATTERN.lastIndex = 0;
    let match;
    while ((match = PHONE_PATTERN.exec(lineText)) !== null) {
      const core = match[1].replace(/\D/g, '');
      if (core.length !== 10 || !isValidIndianMobile(core)) continue;

      const isParentLine = PARENT_LABEL_REGEX.test(lineText) || PARENT_LABEL_REGEX.test(prevText);
      const isPhoneLine = GENERIC_PHONE_LABEL_REGEX.test(lineText) || GENERIC_PHONE_LABEL_REGEX.test(prevText);
      const isExcludedLine = EXCLUDE_LINE_REGEX.test(lineText) && !PARENT_LABEL_REGEX.test(lineText);

      candidates.push({
        phone: core,
        confidence: conf,
        passIndex,
        isParentLine,
        isPhoneLine,
        isExcludedLine,
      });
    }
  }
  return candidates;
}

/**
 * Aggregates candidates across OCR passes using consensus scoring and
 * prunes 1-digit OCR error twins when a higher-confidence match exists.
 */
function rankAndDedupeCandidates(allCandidates, { parentOnly = false } = {}) {
  const map = new Map();

  for (const c of allCandidates) {
    const entry = map.get(c.phone) || {
      phone: c.phone,
      passes: new Set(),
      maxConf: 0,
      confSum: 0,
      count: 0,
      parentHits: 0,
      phoneHits: 0,
      excludedHits: 0,
    };
    entry.passes.add(c.passIndex);
    entry.maxConf = Math.max(entry.maxConf, c.confidence);
    entry.confSum += c.confidence;
    entry.count += 1;
    if (c.isParentLine) entry.parentHits += 1;
    if (c.isPhoneLine) entry.phoneHits += 1;
    if (c.isExcludedLine) entry.excludedHits += 1;
    map.set(c.phone, entry);
  }

  let items = [...map.values()].map((e) => {
    const avgConf = e.confSum / e.count;
    let score = avgConf;
    // Huge consensus bonus when both OCR passes agree on the exact same 10 digits
    if (e.passes.size >= 2) score += 80;
    if (e.parentHits > 0) score += 120;
    else if (e.phoneHits > 0) score += 45;
    if (e.excludedHits > 0 && e.parentHits === 0) score -= 70;
    return { ...e, avgConf, score };
  });

  // Sort best first
  items.sort((a, b) => b.score - a.score || b.passes.size - a.passes.size || b.maxConf - a.maxConf);

  // Prune 1-digit OCR corruption twins: if a candidate differs by only 1 digit
  // from a strictly stronger/consensus candidate, discard the noisy copy.
  const pruned = [];
  for (const cand of items) {
    const hasStrongerTwin = pruned.some(
      (kept) =>
        hammingDistance(kept.phone, cand.phone) === 1 &&
        (kept.passes.size > cand.passes.size || kept.score > cand.score + 10)
    );
    if (!hasStrongerTwin) {
      pruned.push(cand);
    }
  }

  if (parentOnly) {
    // Prefer explicitly parent-labeled or non-excluded mobile numbers on ID back
    const nonExcluded = pruned.filter((c) => c.excludedHits === 0 || c.parentHits > 0);
    const chosen = nonExcluded[0] || pruned[0];
    return chosen ? [chosen.phone] : [];
  }

  // Undertaking letter: return all verified unique mobile numbers (max 20)
  return pruned.map((c) => c.phone).slice(0, 20);
}

const AADHAAR_DOC_REGEX = /\b(government\s+of\s+india|unique\s+identification|uidai|mera\s+aadhaar|aadhaar\s+no|aadhar\s+no)\b/i;

const ID_FRONT_KEYWORDS = [
  /\brgukt\b/i,
  /\brajiv\s+gandhi\b/i,
  /\bongole\b/i,
  /\biiit\b/i,
  /\buniversity\b/i,
  /\bknowledge\b/i,
  /\btechnolog/i,
  /\bstudent\b/i,
  /\bidentity\b/i,
  /\bid\s*card\b/i,
  /\bbranch\b/i,
  /\bb\.?\s*tech\b/i,
  /\bpuc\b/i,
  /\b(cse|ece|eee|mech|civil|chem|mme)\b/i,
  /\bbatch\b/i,
  /\bvalid\b/i,
  /\bsignature\b/i,
];

const ID_BACK_KEYWORDS = [
  /\bparent/i,
  /\bfather/i,
  /\bmother/i,
  /\bguardian/i,
  /\baddress\b/i,
  /\bblood\b/i,
  /\bdob\b/i,
  /\bbirth\b/i,
  /\bemergency\b/i,
  /\bcontact\b/i,
  /\bphone\b/i,
  /\bmobile\b/i,
  /\bmob\.?\b/i,
  /\bcell\b/i,
  /\bph\.?\s*no/i,
  /\bpin\s*code|\bpincode|\bpin\b/i,
  /\bdist\.?\b|\bdistrict\b/i,
  /\bmandal\b/i,
  /\bvillage\b/i,
  /\bandhra\b|\bprakasam\b/i,
  /\breturn\b|\bif\s+found\b/i,
  /\bhostel\b|\bcampus\b/i,
  /\bprincipal\b|\bregistrar\b|\boffice\b|\bdirector\b/i,
];

const BLOOD_GROUP_REGEX = /\b(A|B|AB|O)\s*[+\-\u2212]\b/;
const RGUKT_ROLL_REGEX = /\b[osrn][0o\d]{2}[a-z0-9]{3,6}\b/i;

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
 * Verifies whether extracted OCR text looks like a real RGUKT / College ID card side.
 * Rejects selfies, blank images, random photos, memes, and Aadhaar cards.
 */
export function verifyIdCardText(rawText, side = 'front', expectedRollNumber = '') {
  const text = normalizeTextForPhoneScan(rawText).trim();
  const compactLen = text.replace(/\s+/g, '').length;

  if (compactLen < 12) {
    return {
      isValid: false,
      reason: `No readable ID card text found. Upload a clear photo of your ID ${side === 'front' ? 'Front' : 'Back'}.`,
    };
  }

  if (AADHAAR_DOC_REGEX.test(text)) {
    return {
      isValid: false,
      reason: 'Please upload your college ID card, not an Aadhaar card.',
    };
  }

  const frontScore = ID_FRONT_KEYWORDS.filter((re) => re.test(text)).length;
  const backScore = ID_BACK_KEYWORDS.filter((re) => re.test(text)).length;
  const hasRguktRoll = RGUKT_ROLL_REGEX.test(text) || rollMatchesText(expectedRollNumber, text);
  const hasPhone = extractIndianPhonesFromText(text).length > 0;
  const hasBloodGroup = BLOOD_GROUP_REGEX.test(text);

  if (side === 'front') {
    const looksStrongFront =
      (frontScore >= 2) ||
      (hasRguktRoll && frontScore >= 1) ||
      (rollMatchesText(expectedRollNumber, text));

    if (!looksStrongFront) {
      if (backScore >= 3 && frontScore === 0) {
        return {
          isValid: false,
          reason: 'This looks like the ID card Back. Please upload the Front side.',
        };
      }
      return {
        isValid: false,
        reason: 'This is not a valid college ID card Front photo. Upload a clear RGUKT ID Front.',
      };
    }

    return { isValid: true, reason: '' };
  }

  // side === 'back'
  const looksStrongBack =
    backScore >= 2 ||
    (backScore >= 1 && (hasPhone || hasBloodGroup || hasRguktRoll)) ||
    (hasPhone && hasBloodGroup);

  if (!looksStrongBack) {
    if (frontScore >= 3 && !hasPhone && !hasBloodGroup && backScore === 0) {
      return {
        isValid: false,
        reason: 'This looks like the ID card Front. Please upload the Back side.',
      };
    }
    return {
      isValid: false,
      reason: 'This is not a valid college ID card Back photo. Upload a clear RGUKT ID Back.',
    };
  }

  return { isValid: true, reason: '' };
}

/**
 * Verifies an uploaded College ID card photo (Front or Back) via OCR.
 * For Back side, also returns the extracted parent mobile number in the same pass.
 */
export async function verifyAndScanIdCard(source, side = 'front', expectedRollNumber = '') {
  if (!source) {
    return { isValid: false, reason: 'No image selected.', parentPhones: [] };
  }

  const canvases = await prepareOcrCanvases(source);
  const worker = await getOcrWorker();
  const texts = [];
  const candidates = [];

  for (let i = 0; i < canvases.length; i += 1) {
    const result = await worker.recognize(canvases[i]);
    const text = result?.data?.text || '';
    texts.push(text);
    if (side === 'back') {
      candidates.push(...extractLineCandidates(result?.data, i));
    }
  }

  const combinedText = texts.join('\n');
  const check = verifyIdCardText(combinedText, side, expectedRollNumber);
  const parentPhones =
    side === 'back' && check.isValid
      ? rankAndDedupeCandidates(candidates, { parentOnly: true })
      : [];

  return {
    isValid: check.isValid,
    reason: check.reason,
    parentPhones,
  };
}

/**
 * Extracts ONLY the parent mobile number from the backside of the College ID card.
 * Runs two-pass OCR (contrast grayscale + Otsu threshold) with parent-keyword scoring
 * and cross-pass consensus so the returned number is as accurate as possible.
 */
export async function extractParentPhoneFromIdBack(source) {
  if (!source) return [];
  const canvases = await prepareOcrCanvases(source);
  const worker = await getOcrWorker();
  const candidates = [];

  for (let i = 0; i < canvases.length; i += 1) {
    const result = await worker.recognize(canvases[i]);
    candidates.push(...extractLineCandidates(result?.data, i));
  }

  return rankAndDedupeCandidates(candidates, { parentOnly: true });
}

/**
 * Extracts ALL unique Indian 10-digit mobile numbers from an Undertaking Letter.
 * Runs two-pass OCR with consensus scoring and 1-digit twin pruning.
 */
export async function extractUndertakingPhones(source) {
  if (!source) return [];
  const canvases = await prepareOcrCanvases(source);
  const worker = await getOcrWorker();
  const candidates = [];

  for (let i = 0; i < canvases.length; i += 1) {
    const result = await worker.recognize(canvases[i]);
    candidates.push(...extractLineCandidates(result?.data, i));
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
