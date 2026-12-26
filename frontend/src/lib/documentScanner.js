import { api } from './api';
import { prepareHighResScanImages } from './imageUtils';
import { verifyAndScanIdCard, verifyAndScanUndertaking } from './phoneOcr';

const REMOTE_SCAN_TIMEOUT_MS = 38000;

/**
 * Verifies an RGUKT ID card photo (Front or Back) and extracts the parent mobile number
 * on the Back side. Sends high-resolution original + sharpened/contrast-enhanced images
 * to backend Gemini Vision (multi-pass digit consensus) and falls back to local OCR.
 */
export async function scanIdCardSmart(
  file,
  dataUrl,
  side,
  expectedRollNumber = '',
  expectedFullName = ''
) {
  if (dataUrl || file) {
    try {
      const scanImgs = await prepareHighResScanImages(file, dataUrl);

      const res = await api.post(
        '/auth/scan-document',
        {
          imageDataUrl: scanImgs.originalDataUrl || dataUrl,
          ...(scanImgs.enhancedDataUrl ? { enhancedImageDataUrl: scanImgs.enhancedDataUrl } : {}),
          side,
          expectedRollNumber: expectedRollNumber || '',
          expectedFullName: expectedFullName || '',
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
          cardRollNumber: data.cardRollNumber || '',
          cardStudentName: data.cardStudentName || '',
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
    cardRollNumber: '',
    cardStudentName: '',
    source: 'local',
  };
}

/**
 * Verifies an uploaded undertaking letter photo and extracts ONLY parent/guardian
 * 10-digit Indian mobile numbers (excluding student numbers).
 * Sends high-resolution original + sharpened/contrast-enhanced images to Gemini Vision.
 */
export async function scanUndertakingSmart(file, dataUrl) {
  if (dataUrl || file) {
    try {
      const scanImgs = await prepareHighResScanImages(file, dataUrl);
      const res = await api.post(
        '/auth/scan-document',
        {
          imageDataUrl: scanImgs.originalDataUrl || dataUrl,
          ...(scanImgs.enhancedDataUrl ? { enhancedImageDataUrl: scanImgs.enhancedDataUrl } : {}),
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
