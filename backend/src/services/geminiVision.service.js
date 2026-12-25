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

function buildPrompt(side, expectedRollNumber) {
  const rollHint = expectedRollNumber
    ? `The student entered roll number "${expectedRollNumber}" (for cross-check only; accept any valid RGUKT ID card).`
    : 'Accept any valid RGUKT ID card from Ongole (O), Nuzvid (N), RK Valley / Idupulapaya (R), Srikakulam (S), or Basar (B).';

  if (side === 'front') {
    return [
      'You are verifying a photo uploaded as the FRONT side of a student RGUKT college ID card.',
      'RGUKT = Rajiv Gandhi University of Knowledge Technologies (AP IIIT / TS IIIT), campuses: Ongole, Nuzvid, RK Valley (Idupulapaya), Srikakulam, Basar. Cards may be digital/printed OR filled in with pen/handwriting.',
      rollHint,
      'Reject if the image is: NOT an RGUKT ID card (e.g. SRM, VIT, JNTU, other colleges), an Aadhaar/PAN/Voter/Driving License, a selfie/blank/random object/receipt, or the BACK side of the ID card (address/blood group/parent phone only).',
      'Respond ONLY with strict JSON matching:',
      '{"isValid": boolean, "sideDetected": "front" | "back" | "other", "reason": string}',
      'Keep reason empty string "" when isValid is true; otherwise give one short, clear sentence telling the user what to upload.',
    ].join('\n');
  }

  if (side === 'back') {
    return [
      'You are verifying a photo uploaded as the BACK side of a student RGUKT college ID card AND reading the parent/father/mother/guardian mobile number with 100% precision.',
      'RGUKT cards may be digital/printed OR filled in by hand with blue/black ballpoint pen.',
      'First verify if this is genuinely the BACK side of an RGUKT student ID card (typically has address, blood group, DOB, father/parent name, emergency/parent phone, or RGUKT return instructions).',
      'Reject if it is: the FRONT side (student photo/branch/identity header), a non-RGUKT college ID, an Aadhaar/PAN/Voter/License card, or a selfie/blank/random object/receipt.',
      'Second, carefully read the PARENT / FATHER / MOTHER / GUARDIAN 10-digit Indian mobile number (starts with 6, 7, 8, or 9).',
      'Look very closely at every single handwritten or printed digit (distinguish 0/6/8/9, 1/7, 3/8, 2/7, 4/9, 5/6). Do NOT read the student roll number, PIN code, DOB, or office/college landline.',
      'If ALL 10 digits are clearly legible, return them in "parentPhone" (digits only, e.g. "9848012345").',
      'If ANY single digit is smudged, obscured, cut off, or ambiguous, return "parentPhone": null rather than guessing!',
      'Respond ONLY with strict JSON matching:',
      '{"isValid": boolean, "sideDetected": "back" | "front" | "other", "parentPhone": string | null, "confidence": "high" | "medium" | "low", "reason": string}',
      'Keep reason empty string "" when isValid is true; otherwise give one short, clear sentence.',
    ].join('\n');
  }

  return [
    'You are verifying a photo uploaded as a signed COLLEGE / HOSTEL UNDERTAKING LETTER (e.g. RGUKT girls hostel/outpass undertaking letter, printed or handwritten).',
    'First check if this image is genuinely an undertaking / declaration / permission / consent letter (usually a full letter or form mentioning undertaking, declaration, hostel, outpass, leave, rules, parent/guardian consent, warden, and/or signatures).',
    'REJECT (set "isValid": false) if the image is: an ID card (front or back), Aadhaar/PAN/Voter/Driving License card, selfie/person/photo of an object/scenery, blank page, random notebook notes/textbook/assignment, screenshot/meme, or shopping receipt/bill.',
    'Second, if AND ONLY IF "isValid" is true, read ONLY the PARENT / FATHER / MOTHER / GUARDIAN / EMERGENCY CONTACT 10-digit Indian mobile phone numbers (starting with 6, 7, 8, or 9) on the letter, whether printed or handwritten in pen.',
    'STRICTLY EXCLUDE and DO NOT return the STUDENT phone number (ignore any number labeled "Student", "Student Mobile", "Self", "Applicant", "Candidate", "My Mobile/Phone", "Ward", or written under the student signature/name).',
    'Also ignore college/office/warden/hostel phone numbers, dates, roll numbers, PIN codes, and Aadhaar numbers.',
    'If a valid letter shows only the student phone number (no parent/guardian number), return {"isValid": true, "reason": "", "phones": []}.',
    'Only include numbers where all 10 digits are clearly legible — do NOT guess blurry digits.',
    'Respond ONLY with strict JSON matching:',
    '{"isValid": boolean, "reason": string, "phones": string[]}',
    'Keep reason empty string "" when isValid is true; otherwise give one short, clear sentence telling the student to upload a valid undertaking letter.',
  ].join('\n');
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

async function callGeminiModel({ model, apiKey, parsedImg, prompt, side }) {
  const url = `${GEMINI_API_BASE}/${encodeURIComponent(model)}:generateContent`;
  const body = {
    contents: [
      {
        parts: [
          { text: prompt },
          {
            inlineData: {
              mimeType: parsedImg.mimeType,
              data: parsedImg.base64,
            },
          },
        ],
      },
    ],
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
  const parts = Array.isArray(payload?.candidates?.[0]?.content?.parts)
    ? payload.candidates[0].content.parts
    : [];
  const candidateText = parts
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

async function analyzeDocumentImage({ dataUrl, side, expectedRollNumber = '' }) {
  if (!isGeminiConfigured()) {
    return { configured: false, available: false };
  }

  const parsedImg = parseDataUrl(dataUrl);
  if (!parsedImg) {
    return { configured: true, available: false, errorCode: 'INVALID_IMAGE' };
  }

  const apiKey = getApiKey();
  const prompt = buildPrompt(side, expectedRollNumber);
  const tried = new Set();
  const initialModels = buildModelCandidates();

  let lastErrorCode = 'UNKNOWN';
  let result = null;
  let allNotFound = true;

  for (const model of initialModels) {
    tried.add(model);
    const attempt = await callGeminiModel({ model, apiKey, parsedImg, prompt, side });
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
      const attempt = await callGeminiModel({ model, apiKey, parsedImg, prompt, side });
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

  if (side === 'front') {
    return {
      configured: true,
      available: true,
      source: 'gemini',
      model,
      isValid: true,
      reason: '',
      parentPhones: [],
      undertakingPhones: [],
      needsManualPhone: false,
    };
  }

  // Back side: accept phone only when Gemini returned a valid 10-digit mobile with high/medium confidence
  const confidence = String(json.confidence || '').toLowerCase();
  const normalizedParent =
    confidence === 'low' ? null : normalizeIndianMobile(json.parentPhone);

  return {
    configured: true,
    available: true,
    source: 'gemini',
    model,
    isValid: true,
    reason: '',
    parentPhones: normalizedParent ? [normalizedParent] : [],
    undertakingPhones: [],
    needsManualPhone: !normalizedParent,
  };
}

module.exports = {
  isGeminiConfigured,
  analyzeDocumentImage,
  normalizeIndianMobile,
  normalizePhoneArray,
};
