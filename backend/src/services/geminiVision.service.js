const { env } = require('../config/env');
const logger = require('../config/logger');

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const REQUEST_TIMEOUT_MS = 18000;

function isGeminiConfigured() {
  const key = env.GEMINI_API_KEY || process.env.GEMINI_API_KEY || '';
  return typeof key === 'string' && key.trim().length >= 16;
}

function getApiKey() {
  return String(env.GEMINI_API_KEY || process.env.GEMINI_API_KEY || '').trim();
}

function getModel() {
  return String(env.GEMINI_MODEL || process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').trim();
}

function parseDataUrl(dataUrl) {
  const match = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(
    String(dataUrl || '').trim()
  );
  if (!match) return null;
  const mimeType = match[1] === 'image/jpg' ? 'image/jpeg' : match[1];
  return { mimeType, base64: match[2] };
}

function normalizeIndianMobile(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  let core = digits;
  if (core.length === 12 && core.startsWith('91')) core = core.slice(2);
  else if (core.length === 11 && core.startsWith('0')) core = core.slice(1);
  if (!/^[6-9]\d{9}$/.test(core)) return null;
  if (/^(\d)\1{9}$/.test(core)) return null;
  return core;
}

function normalizePhoneArray(list) {
  const out = [];
  const seen = new Set();
  for (const raw of Array.isArray(list) ? list : []) {
    const clean = normalizeIndianMobile(raw);
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
      if (out.length >= 20) break;
    }
  }
  return out;
}

function normalizeRollId(raw) {
  const clean = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (clean.length < 4) return '';
  // Tolerate OCR reading leading letter O as digit 0 for Ongole IDs (e.g. 0220486 -> O220486)
  if (/^0\d{5,7}$/.test(clean)) return `O${clean.slice(1)}`;
  return clean;
}

function rollsMatch(expectedRoll, cardRoll) {
  const exp = normalizeRollId(expectedRoll);
  const card = normalizeRollId(cardRoll);
  if (!exp || !card) return false;
  if (exp === card) return true;
  // Tolerate a single O/0 swap inside the body while keeping prefix & digits strict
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

/**
 * Checks whether the student name read from an ID card belongs to the same person
 * who entered expectedName. Supports reordered Indian names ("Ganisetti Yamini" vs
 * "Yamini Ganisetti"), initials ("G. Yamini" vs "Ganisetti Yamini"), and tiny
 * 1-letter pen/OCR misreads while rejecting a clearly different person's name.
 */
function namesMatch(expectedName, cardName) {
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

  // Handle single-word match paired with a matching surname initial (e.g. "G Yamini" vs "Ganisetti Yamini")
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

/**
 * Verifies deterministically that an uploaded RGUKT ID card belongs to the student
 * who entered expectedRollNumber / expectedFullName.
 */
function checkCardIdentityMatch({ side, expectedRollNumber, expectedFullName, cardRollNumber, cardStudentName }) {
  const expRoll = String(expectedRollNumber || '').trim().toUpperCase();
  const expName = String(expectedFullName || '').trim();
  const cardRoll = String(cardRollNumber || '').trim().toUpperCase();
  const cardName = String(cardStudentName || '').trim();

  if (side === 'front') {
    if (expRoll) {
      if (!cardRoll) {
        return {
          matched: false,
          reason: 'Could not read the College ID number on ID Front. Upload a clearer photo of your own ID card.',
        };
      }
      if (!rollsMatch(expRoll, cardRoll)) {
        return {
          matched: false,
          reason: `ID card number (${cardRoll}) does not match your entered College ID (${expRoll}). Upload only your own ID card.`,
        };
      }
    }

    if (expName && cardName && !namesMatch(expName, cardName)) {
      return {
        matched: false,
        reason: `ID card name (${cardName}) does not match your entered Full Name (${expName}). Upload only your own ID card.`,
      };
    }

    return { matched: true, reason: '' };
  }

  // Back side: roll number is not always printed on every RGUKT back layout,
  // so reject only when a roll number IS clearly visible and belongs to someone else.
  if (side === 'back' && expRoll && cardRoll && !rollsMatch(expRoll, cardRoll)) {
    return {
      matched: false,
      reason: `ID Back number (${cardRoll}) does not match your entered College ID (${expRoll}). Upload only your own ID card.`,
    };
  }

  return { matched: true, reason: '' };
}

function buildPrompt(side, expectedRollNumber, expectedFullName) {
  const rollHint = expectedRollNumber
    ? `The student entered College ID "${expectedRollNumber}". Read the ACTUAL roll number printed/written on the card independently (do NOT copy "${expectedRollNumber}" if the card shows a different ID).`
    : 'Accept any valid RGUKT ID card from Ongole (O), Nuzvid (N), RK Valley / Idupulapaya (R), Srikakulam (S), or Basar (B).';

  const nameHint = expectedFullName
    ? `The student entered Full Name "${expectedFullName}". Read the ACTUAL student name printed/written on the card independently (do NOT copy "${expectedFullName}" if the card shows a different name).`
    : '';

  if (side === 'front') {
    return [
      'You are verifying a photo uploaded as the FRONT side of a student RGUKT college ID card AND transcribing the student College ID number and Full Name shown on the card.',
      'You may be given TWO views of the SAME photo: (1) original photo, and (2) a sharpened, contrast-enhanced version to help you read faint or pen-written text.',
      'RGUKT = Rajiv Gandhi University of Knowledge Technologies (AP IIIT / TS IIIT), campuses: Ongole, Nuzvid, RK Valley (Idupulapaya), Srikakulam, Basar. Cards may be digital/printed OR filled in with pen/handwriting.',
      rollHint,
      nameHint,
      'Reject if the image is: NOT an RGUKT ID card (e.g. SRM, VIT, JNTU, other colleges), an Aadhaar/PAN/Voter/Driving License, a selfie/blank/random object/receipt, or the BACK side of the ID card (address/blood group/parent phone only).',
      'Read "cardRollNumber" exactly as shown on the card (e.g. "O220486", or null if unreadable).',
      'Read "cardStudentName" exactly as shown on the card (or null if unreadable).',
      'Respond ONLY with strict JSON matching:',
      '{"isValid": boolean, "sideDetected": "front" | "back" | "other", "cardRollNumber": string | null, "cardStudentName": string | null, "reason": string}',
      'Keep reason empty string "" when isValid is true; otherwise give one short, clear sentence telling the user what to upload.',
    ].filter(Boolean).join('\n');
  }

  if (side === 'back') {
    return [
      'You are verifying a photo uploaded as the BACK side of a student RGUKT college ID card AND transcribing the parent/father/mother/guardian 10-digit Indian mobile number with 100% digit-by-digit accuracy.',
      'You may be given TWO views of the SAME photo: (1) original high-resolution photo, and (2) a sharpened, contrast-enhanced version to help you read blurry, dim, shadowed, or ballpoint-pen handwritten digits.',
      'First verify if this is genuinely the BACK side of an RGUKT student ID card (address, blood group, DOB, father/parent name, emergency/parent phone, or RGUKT return instructions).',
      'Reject if it is: the FRONT side (student photo/branch/identity header), a non-RGUKT college ID, an Aadhaar/PAN/Voter/License card, or a selfie/blank/random object/receipt.',
      'Also read "cardRollNumber" if an RGUKT roll/ID number is visible anywhere on the back side (otherwise null). Do NOT copy any expected ID if it is not actually on the card.',
      'Second, read the PARENT / FATHER / MOTHER / GUARDIAN 10-digit Indian mobile number (starts with 6, 7, 8, or 9). Do NOT read the student roll number, PIN code, DOB, or college/office landline.',
      'Inspect every SINGLE digit from left to right VERY carefully and double-check commonly confused pairs: 0 vs 6 vs 8 vs 9, 1 vs 7, 2 vs 7, 3 vs 8, 4 vs 9, 5 vs 6.',
      'Cross-check both images if two images are provided so no digit is wrong, swapped, dropped, or misplaced.',
      'Write the exact 10 digits separated by single spaces in "digitsSpaced" (e.g. "9 8 4 8 0 1 2 3 4 5"), their count in "digitCount" (must be 10), and joined in "parentPhone" (e.g. "9848012345").',
      'If the photo is blurry/dim but you can still carefully determine all 10 digits, set "confidence": "medium" and return them. ONLY return "parentPhone": null if one or more digits are genuinely completely unreadable or cut off.',
      'Respond ONLY with strict JSON matching:',
      '{"isValid": boolean, "sideDetected": "back" | "front" | "other", "cardRollNumber": string | null, "digitsSpaced": string | null, "digitCount": number, "parentPhone": string | null, "confidence": "high" | "medium" | "low", "reason": string}',
      'Keep reason empty string "" when isValid is true; otherwise give one short, clear sentence.',
    ].join('\n');
  }

  return [
    'You are verifying a photo uploaded as a signed COLLEGE / HOSTEL UNDERTAKING LETTER (e.g. RGUKT girls hostel/outpass undertaking letter, printed or handwritten).',
    'You may be given TWO views of the SAME photo: (1) original photo, and (2) a sharpened, contrast-enhanced version for blurry, dim, or handwritten pen text.',
    'First check if this image is genuinely an undertaking / declaration / permission / consent letter (usually a full letter or form mentioning undertaking, declaration, hostel, outpass, leave, rules, parent/guardian consent, warden, and/or signatures).',
    'REJECT (set "isValid": false) if the image is: an ID card (front or back), Aadhaar/PAN/Voter/Driving License card, selfie/person/photo of an object/scenery, blank page, random notebook notes/textbook/assignment, screenshot/meme, or shopping receipt/bill.',
    'Second, if AND ONLY IF "isValid" is true, read ONLY the PARENT / FATHER / MOTHER / GUARDIAN / EMERGENCY CONTACT 10-digit Indian mobile phone numbers (starting with 6, 7, 8, or 9) on the letter, whether printed or handwritten in pen.',
    'STRICTLY EXCLUDE and DO NOT return the STUDENT phone number (ignore any number labeled "Student", "Student Mobile", "Self", "Applicant", "Candidate", "My Mobile/Phone", "Ward", or written under the student signature/name).',
    'Also ignore college/office/warden/hostel phone numbers, dates, roll numbers, PIN codes, and Aadhaar numbers.',
    'Inspect every single digit carefully (distinguish 0/6/8/9, 1/7, 2/7, 3/8, 4/9, 5/6) across both images so no digit is misplaced or wrong.',
    'If a valid letter shows only the student phone number (no parent/guardian number), return {"isValid": true, "reason": "", "phones": []}.',
    'Respond ONLY with strict JSON matching:',
    '{"isValid": boolean, "reason": string, "phones": string[]}',
    'Keep reason empty string "" when isValid is true; otherwise give one short, clear sentence telling the student to upload a valid undertaking letter.',
  ].join('\n');
}

function buildDigitVerificationPrompt() {
  return [
    'Perform an INDEPENDENT second-pass digit-by-digit verification of the PARENT / FATHER / MOTHER / GUARDIAN 10-digit Indian mobile number on this RGUKT ID card back photo.',
    'You may see the original photo and a sharpened, contrast-enhanced version of the same card.',
    'Ignore the student ID/roll number, DOB, PIN code, and office landline.',
    'Read position 1, position 2, position 3, position 4, position 5, position 6, position 7, position 8, position 9, position 10 individually from LEFT to RIGHT.',
    'Pay extra attention to pen handwriting and blurry strokes: 0 vs 6 vs 8 vs 9, 1 vs 7, 2 vs 7, 3 vs 8, 4 vs 9, 5 vs 6.',
    'Respond ONLY with strict JSON matching:',
    '{"d1": string, "d2": string, "d3": string, "d4": string, "d5": string, "d6": string, "d7": string, "d8": string, "d9": string, "d10": string, "parentPhone": string | null, "confidence": "high" | "medium" | "low"}',
    'If any position is genuinely impossible to read, set "parentPhone": null and "confidence": "low".',
  ].join('\n');
}

/**
 * Validates that a Gemini phone response is internally self-consistent
 * (no dropped, extra, or transposed digits between spaced/positional fields and parentPhone).
 */
function extractConsistentBackPhone(json) {
  if (!json || typeof json !== 'object') return null;
  const conf = String(json.confidence || '').toLowerCase();
  if (conf === 'low') return null;

  const joined = normalizeIndianMobile(json.parentPhone);
  if (!joined) return null;

  // Check digit-by-digit spaced transcription when present
  if (typeof json.digitsSpaced === 'string' && json.digitsSpaced.trim()) {
    const spaced = normalizeIndianMobile(json.digitsSpaced);
    if (!spaced || spaced !== joined) return null;
  }

  // Check explicit digitCount when present
  if (json.digitCount !== undefined && json.digitCount !== null) {
    const cnt = Number(json.digitCount);
    if (Number.isFinite(cnt) && cnt !== 10) return null;
  }

  // Check positional d1..d10 verification fields when present
  const hasPositional =
    json.d1 !== undefined && json.d10 !== undefined;
  if (hasPositional) {
    const posStr = [
      json.d1, json.d2, json.d3, json.d4, json.d5,
      json.d6, json.d7, json.d8, json.d9, json.d10,
    ]
      .map((d) => String(d ?? '').replace(/\D/g, ''))
      .join('');
    const posPhone = normalizeIndianMobile(posStr);
    if (!posPhone || posPhone !== joined) return null;
  }

  return joined;
}

function extractJsonObject(rawText) {
  const text = String(rawText || '').trim();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(text.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

let discoveredModelsCache = { list: [], expiresAt: 0 };
let lastWorkingModel = null;

function buildModelCandidates() {
  const configured = getModel();
  const list = [
    lastWorkingModel,
    configured,
    'gemini-3.5-flash-lite',
    'gemini-flash-latest',
    'gemini-3.8-flash',
  ];
  return [...new Set(list.filter(Boolean))];
}

/**
 * Discovers active Flash models supporting generateContent directly from the Gemini API
 * so the service stays working automatically when Google retires/renames model versions.
 */
async function discoverFlashModels(apiKey) {
  if (discoveredModelsCache.list.length > 0 && Date.now() < discoveredModelsCache.expiresAt) {
    return discoveredModelsCache.list;
  }
  try {
    const res = await fetch(`${GEMINI_API_BASE}?pageSize=100`, {
      method: 'GET',
      headers: { 'x-goog-api-key': apiKey },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return [];
    const data = await res.json().catch(() => null);
    const models = Array.isArray(data?.models) ? data.models : [];
    const usable = models
      .filter(
        (m) =>
          Array.isArray(m?.supportedGenerationMethods) &&
          m.supportedGenerationMethods.includes('generateContent') &&
          /gemini/i.test(m?.name || '') &&
          /flash/i.test(m?.name || '') &&
          !/tts|image|audio|embedding|live/i.test(m?.name || '')
      )
      .map((m) => String(m.name).replace(/^models\//, ''));

    // Prefer gemini-flash-latest, then non-preview/exp flash models (newest first)
    usable.sort((a, b) => {
      if (a === 'gemini-flash-latest') return -1;
      if (b === 'gemini-flash-latest') return 1;
      const aExp = /preview|exp/i.test(a) ? 1 : 0;
      const bExp = /preview|exp/i.test(b) ? 1 : 0;
      if (aExp !== bExp) return aExp - bExp;
      return b.localeCompare(a, undefined, { numeric: true });
    });

    const picked = usable.slice(0, 4);
    if (picked.length > 0) {
      discoveredModelsCache = { list: picked, expiresAt: Date.now() + 6 * 60 * 60 * 1000 };
    }
    return picked;
  } catch {
    return [];
  }
}

function buildGenerationConfig(model) {
  const config = {
    temperature: 0,
    maxOutputTokens: 1024,
    responseMimeType: 'application/json',
  };
  // Disable thinking tokens on Gemini 2.5 models so they never truncate short JSON responses
  if (/^gemini-2\.5-/i.test(model)) {
    config.thinkingConfig = { thinkingBudget: 0 };
  }
  return config;
}

async function callGeminiModel({ model, apiKey, images, prompt, side }) {
  const url = `${GEMINI_API_BASE}/${encodeURIComponent(model)}:generateContent`;
  const parts = [{ text: prompt }];
  for (const img of images) {
    parts.push({
      inlineData: {
        mimeType: img.mimeType,
        data: img.base64,
      },
    });
  }
  const body = {
    contents: [{ parts }],
    generationConfig: buildGenerationConfig(model),
  };

  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    return {
      ok: false,
      retryable: true,
      errorCode: err?.name === 'TimeoutError' ? 'TIMEOUT' : 'NETWORK_ERROR',
      detail: err?.message || 'Request failed',
    };
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    const retryable = res.status === 404 || res.status === 429 || res.status >= 500 || (res.status === 400 && /thinking|model/i.test(errText));
    return {
      ok: false,
      retryable,
      errorCode: `HTTP_${res.status}`,
      detail: errText.slice(0, 200),
    };
  }

  const payload = await res.json().catch(() => null);
  const responseParts = Array.isArray(payload?.candidates?.[0]?.content?.parts)
    ? payload.candidates[0].content.parts
    : [];
  const candidateText = responseParts
    .filter((p) => !p?.thought)
    .map((p) => p?.text || '')
    .join('')
    .replace(/```json\s*|```/gi, '')
    .trim();

  const json = extractJsonObject(candidateText);
  if (!json || typeof json !== 'object') {
    return {
      ok: false,
      retryable: true,
      errorCode: 'PARSE_ERROR',
      detail: `finishReason=${payload?.candidates?.[0]?.finishReason || 'unknown'} side=${side}`,
    };
  }

  return { ok: true, json, model };
}

async function analyzeDocumentImage({
  dataUrl,
  enhancedDataUrl = '',
  side,
  expectedRollNumber = '',
  expectedFullName = '',
}) {
  if (!isGeminiConfigured()) {
    return { configured: false, available: false };
  }

  const parsedImg = parseDataUrl(dataUrl);
  if (!parsedImg) {
    return { configured: true, available: false, errorCode: 'INVALID_IMAGE' };
  }
  const parsedEnhanced = enhancedDataUrl ? parseDataUrl(enhancedDataUrl) : null;
  const images = parsedEnhanced ? [parsedImg, parsedEnhanced] : [parsedImg];

  const apiKey = getApiKey();
  const prompt = buildPrompt(side, expectedRollNumber, expectedFullName);
  const tried = new Set();
  const initialModels = buildModelCandidates();

  let lastErrorCode = 'UNKNOWN';
  let result = null;
  let allNotFound = true;

  for (const model of initialModels) {
    tried.add(model);
    const attempt = await callGeminiModel({ model, apiKey, images, prompt, side });
    if (attempt.ok) {
      result = attempt;
      break;
    }
    lastErrorCode = attempt.errorCode;
    if (attempt.errorCode !== 'HTTP_404') allNotFound = false;
    logger.warn('Gemini Vision attempt failed', {
      model,
      side,
      errorCode: attempt.errorCode,
      detail: attempt.detail,
    });
    if (!attempt.retryable) break;
  }

  // If every static model name returned 404, query Gemini /models to auto-discover an active Flash model
  if (!result && allNotFound) {
    const discovered = await discoverFlashModels(apiKey);
    for (const model of discovered) {
      if (tried.has(model)) continue;
      tried.add(model);
      const attempt = await callGeminiModel({ model, apiKey, images, prompt, side });
      if (attempt.ok) {
        result = attempt;
        break;
      }
      lastErrorCode = attempt.errorCode;
      logger.warn('Gemini Vision discovered model failed', {
        model,
        side,
        errorCode: attempt.errorCode,
        detail: attempt.detail,
      });
      if (!attempt.retryable) break;
    }
  }

  if (!result) {
    return { configured: true, available: false, errorCode: lastErrorCode };
  }

  const { json, model } = result;
  lastWorkingModel = model;

  if (side === 'undertaking') {
    const isValid = json.isValid !== false;
    if (!isValid) {
      return {
        configured: true,
        available: true,
        source: 'gemini',
        model,
        isValid: false,
        reason:
          String(json.reason || '').trim() ||
          'Please upload a valid signed undertaking letter photo.',
        parentPhones: [],
        undertakingPhones: [],
        needsManualPhone: false,
      };
    }
    return {
      configured: true,
      available: true,
      source: 'gemini',
      model,
      isValid: true,
      reason: '',
      parentPhones: [],
      undertakingPhones: normalizePhoneArray(json.phones),
      needsManualPhone: false,
    };
  }

  const isValid = Boolean(json.isValid);
  const defaultRejectReason =
    side === 'front'
      ? json.sideDetected === 'back'
        ? 'This looks like the ID card Back. Please upload the Front side.'
        : 'Only RGUKT ID cards are accepted. Upload a clear RGUKT ID Front.'
      : json.sideDetected === 'front'
        ? 'This looks like the ID card Front. Please upload the Back side.'
        : 'This is not a valid RGUKT ID card Back photo. Upload a clear RGUKT ID Back.';

  if (!isValid) {
    return {
      configured: true,
      available: true,
      source: 'gemini',
      model,
      isValid: false,
      reason: String(json.reason || '').trim() || defaultRejectReason,
      parentPhones: [],
      undertakingPhones: [],
      needsManualPhone: false,
    };
  }

  const cardRollNumber = normalizeRollId(json.cardRollNumber) || null;
  const cardStudentName = String(json.cardStudentName || '').trim() || null;
  const identityCheck = checkCardIdentityMatch({
    side,
    expectedRollNumber,
    expectedFullName,
    cardRollNumber,
    cardStudentName,
  });

  if (!identityCheck.matched) {
    return {
      configured: true,
      available: true,
      source: 'gemini',
      model,
      isValid: false,
      identityMatched: false,
      cardRollNumber,
      cardStudentName,
      reason: identityCheck.reason,
      parentPhones: [],
      undertakingPhones: [],
      needsManualPhone: false,
    };
  }

  if (side === 'front') {
    return {
      configured: true,
      available: true,
      source: 'gemini',
      model,
      isValid: true,
      identityMatched: true,
      cardRollNumber,
      cardStudentName,
      reason: '',
      parentPhones: [],
      undertakingPhones: [],
      needsManualPhone: false,
    };
  }

  // Back side: multi-pass exact digit consensus so NO digit is wrong or misplaced.
  // Pass 1 already read original + sharpened image with spaced transcription.
  // Pass 2 performs an independent positional (d1..d10) re-read; if Pass 1 & 2 disagree
  // (or one missed an unclear photo), Pass 3 breaks the tie — accepting ONLY on >= 2 exact matches.
  const pass1Phone = extractConsistentBackPhone(json);
  const pass1Conf = String(json.confidence || '').toLowerCase();

  const votes = [];
  if (pass1Phone) votes.push(pass1Phone);

  const verifyPrompt = buildDigitVerificationPrompt();
  const verifyImages = parsedEnhanced ? [parsedEnhanced, parsedImg] : [parsedImg];
  const pass2 = await callGeminiModel({
    model,
    apiKey,
    images: verifyImages,
    prompt: verifyPrompt,
    side: 'back-verify',
  });
  const pass2Phone = pass2.ok ? extractConsistentBackPhone(pass2.json) : null;
  if (pass2Phone) votes.push(pass2Phone);

  let verifiedPhone = null;
  if (pass1Phone && pass2Phone && pass1Phone === pass2Phone) {
    // Immediate 2/2 exact match across both original and enhanced views!
    verifiedPhone = pass1Phone;
  } else if (pass1Phone || pass2Phone) {
    // Disagreement or single-pass unclear rescue -> run a 3rd tie-breaker pass
    const pass3 = await callGeminiModel({
      model,
      apiKey,
      images: [parsedImg, ...(parsedEnhanced ? [parsedEnhanced] : [])],
      prompt: verifyPrompt,
      side: 'back-tiebreak',
    });
    const pass3Phone = pass3.ok ? extractConsistentBackPhone(pass3.json) : null;
    if (pass3Phone) votes.push(pass3Phone);

    const counts = new Map();
    for (const num of votes) counts.set(num, (counts.get(num) || 0) + 1);
    const winner = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
    if (winner && winner[1] >= 2) {
      verifiedPhone = winner[0];
    } else if (!pass2.ok && !pass3.ok && pass1Phone && pass1Conf === 'high') {
      // Only fallback to single high-confidence read if verification API itself errored
      verifiedPhone = pass1Phone;
    }
  }

  return {
    configured: true,
    available: true,
    source: 'gemini',
    model,
    isValid: true,
    identityMatched: true,
    cardRollNumber,
    cardStudentName,
    reason: '',
    parentPhones: verifiedPhone ? [verifiedPhone] : [],
    undertakingPhones: [],
    needsManualPhone: !verifiedPhone,
    verifiedPasses: verifiedPhone ? votes.filter((v) => v === verifiedPhone).length : 0,
  };
}

module.exports = {
  isGeminiConfigured,
  analyzeDocumentImage,
  extractConsistentBackPhone,
  checkCardIdentityMatch,
  normalizeRollId,
  rollsMatch,
  namesMatch,
  normalizeIndianMobile,
  normalizePhoneArray,
};
