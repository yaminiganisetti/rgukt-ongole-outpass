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

export function estimateDataUrlKB(dataUrl) {
  if (!dataUrl) return 0;
  const base64 = dataUrl.split(',')[1] || '';
  return Math.max(1, Math.round((base64.length * 0.75) / 1024));
}
