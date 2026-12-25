import { api } from './api';
import { verifyAndScanIdCard, verifyAndScanUndertaking } from './phoneOcr';

const REMOTE_SCAN_TIMEOUT_MS = 30000;

/**
 * Verifies an RGUKT ID card photo (Front or Back) and extracts the parent mobile number
 * on the Back side. Uses backend Gemini Vision first (accurate on pen/handwritten cards)
 * and seamlessly falls back to local Tesseract OCR if unconfigured or unavailable.
 */
export async function scanIdCardSmart(file, dataUrl, side, expectedRollNumber = '') {
  if (dataUrl) {
    try {
      const res = await api.post(
        '/auth/scan-document',
        {
          imageDataUrl: dataUrl,
          side,
          expectedRollNumber: expectedRollNumber || '',
        },
        {
          _skipRefresh: true,
          timeout: REMOTE_SCAN_TIMEOUT_MS,
        }
      );
      const data = res?.data?.data;
      if (data && data.available) {
        return {
          isValid: Boolean(data.isValid),
          reason: data.reason || '',
          parentPhones: Array.isArray(data.parentPhones) ? data.parentPhones : [],
          suggestedPhone: '',
          needsManualPhone: Boolean(data.needsManualPhone),
          source: data.source || 'gemini',
        };
      }
    } catch {
      // Backend unreachable, rate-limited, or Gemini unconfigured -> fall back to local OCR
    }
  }

  const localResult = await verifyAndScanIdCard(file, side, expectedRollNumber);
  return {
    ...localResult,
    source: 'local',
  };
}

/**
 * Verifies an uploaded undertaking letter photo and extracts ONLY parent/guardian
 * 10-digit Indian mobile numbers (excluding student numbers).
 * Uses backend Gemini Vision first and seamlessly falls back to local OCR.
 */
export async function scanUndertakingSmart(file, dataUrl) {
  if (dataUrl) {
    try {
      const res = await api.post(
        '/auth/scan-document',
        {
          imageDataUrl: dataUrl,
          side: 'undertaking',
        },
        {
          _skipRefresh: true,
          timeout: REMOTE_SCAN_TIMEOUT_MS,
        }
      );
      const data = res?.data?.data;
      if (data && data.available) {
        return {
          isValid: Boolean(data.isValid),
          reason: data.reason || '',
          phones: Array.isArray(data.undertakingPhones) ? data.undertakingPhones : [],
          source: data.source || 'gemini',
        };
      }
    } catch {
      // Fall back to local OCR
    }
  }

  const localResult = await verifyAndScanUndertaking(file);
  return {
    ...localResult,
    source: 'local',
  };
}
