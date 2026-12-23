import { useEffect, useRef, useState } from 'react';
import { Camera, Check, RefreshCw, Upload, X } from 'lucide-react';
import { Spinner } from './Primitives';

/**
 * Live in-browser camera capture modal for ID cards and undertaking letters.
 * Works on both mobile rear cameras and laptop webcams, with a native camera
 * input fallback if getUserMedia is unavailable in an in-app browser.
 */
export function CameraCaptureModal({
  open,
  title = 'Take Photo',
  aspectClass = 'aspect-[16/10]',
  onCapture,
  onClose,
}) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const activeRef = useRef(false);
  const [loading, setLoading] = useState(false);
  const [videoReady, setVideoReady] = useState(false);
  const [error, setError] = useState('');
  const [previewUrl, setPreviewUrl] = useState('');
  const [capturedFile, setCapturedFile] = useState(null);

  function stopStream() {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // ignore
        }
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setVideoReady(false);
  }

  async function startCamera() {
    setError('');
    setLoading(true);
    setVideoReady(false);
    stopStream();

    if (!navigator?.mediaDevices?.getUserMedia) {
      setError('Live camera preview is unavailable in this browser. Tap "Phone Camera" below.');
      setLoading(false);
      return;
    }

    const attempts = [
      { video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false },
      { video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false },
      { video: true, audio: false },
    ];

    let stream = null;
    let lastErr = null;
    for (const constraints of attempts) {
      try {
        stream = await navigator.mediaDevices.getUserMedia(constraints);
        break;
      } catch (err) {
        lastErr = err;
        if (err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError') {
          break;
        }
      }
    }

    if (!activeRef.current) {
      stream?.getTracks?.().forEach((t) => t.stop());
      return;
    }

    if (!stream) {
      const name = lastErr?.name || '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setError('Camera permission denied. Allow access in browser settings or use "Phone Camera" below.');
      } else if (name === 'NotFoundError') {
        setError('No camera detected on this device. Use File instead.');
      } else if (name === 'NotReadableError') {
        setError('Camera is busy in another app or tab. Close it and try again.');
      } else {
        setError('Unable to open live camera. Use "Phone Camera" below.');
      }
      setLoading(false);
      return;
    }

    streamRef.current = stream;
    const video = videoRef.current;
    if (video) {
      video.srcObject = stream;
      try {
        await video.play();
      } catch {
        // play may resolve once metadata arrives
      }
      if (video.videoWidth > 0 && video.videoHeight > 0) {
        setVideoReady(true);
      }
    }
    setLoading(false);
  }

  useEffect(() => {
    activeRef.current = open;
    if (!open) {
      stopStream();
      setPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return '';
      });
      setCapturedFile(null);
      setError('');
      return undefined;
    }
    startCamera();
    return () => {
      activeRef.current = false;
      stopStream();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  function handleSnap() {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const file = new File([blob], `camera-capture-${Date.now()}.jpg`, { type: 'image/jpeg' });
        const url = URL.createObjectURL(blob);
        setCapturedFile(file);
        setPreviewUrl(url);
        stopStream();
      },
      'image/jpeg',
      0.95
    );
  }

  function handleFallbackFile(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    stopStream();
    onCapture(file);
  }

  function handleRetake() {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl('');
    setCapturedFile(null);
    startCamera();
  }

  function handleUsePhoto() {
    if (!capturedFile) return;
    const file = capturedFile;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl('');
    setCapturedFile(null);
    stopStream();
    onCapture(file);
  }

  function handleClose() {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl('');
    setCapturedFile(null);
    stopStream();
    onClose();
  }

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/80 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={handleClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl bg-white shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-surface-border">
          <div className="flex items-center gap-2">
            <Camera className="h-4 w-4 text-brand-700" />
            <h3 className="text-sm font-bold text-slate-900">{title}</h3>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            aria-label="Close camera"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="relative bg-slate-950 flex items-center justify-center min-h-[260px]">
          {previewUrl ? (
            <img src={previewUrl} alt="Captured preview" className="max-h-[60vh] w-full object-contain" />
          ) : (
            <>
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                onLoadedMetadata={() => setVideoReady(true)}
                onCanPlay={() => setVideoReady(true)}
                className="max-h-[60vh] w-full object-contain"
              />
              {videoReady && !loading && !error && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
                  <div
                    className={`w-full max-w-[92%] ${aspectClass} rounded-xl border-2 border-white/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.28)]`}
                  />
                </div>
              )}
              {(loading || (!videoReady && !error)) && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-950/80 text-white">
                  <Spinner className="border-white border-r-transparent" />
                  <span className="text-xs">Opening camera...</span>
                </div>
              )}
              {error && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-slate-950/95 p-6 text-center">
                  <p className="text-xs text-white/90 max-w-xs">{error}</p>
                  <label className="btn-primary py-2 px-4 text-xs cursor-pointer">
                    <Upload className="h-3.5 w-3.5" />
                    <span>Phone Camera</span>
                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      className="sr-only"
                      onChange={handleFallbackFile}
                    />
                  </label>
                </div>
              )}
            </>
          )}
        </div>

        <div className="flex items-center justify-center gap-3 px-4 py-3.5 bg-surface-bg border-t border-surface-border">
          {previewUrl ? (
            <>
              <button type="button" onClick={handleRetake} className="btn-secondary py-2 px-4 text-xs">
                <RefreshCw className="h-4 w-4" />
                <span>Retake</span>
              </button>
              <button type="button" onClick={handleUsePhoto} className="btn-primary py-2 px-5 text-xs">
                <Check className="h-4 w-4" />
                <span>Use Photo</span>
              </button>
            </>
          ) : (
            <>
              <button type="button" onClick={handleClose} className="btn-secondary py-2 px-4 text-xs">
                Cancel
              </button>
              <button
                type="button"
                disabled={loading || Boolean(error) || !videoReady}
                onClick={handleSnap}
                className="btn-primary py-2 px-5 text-xs"
              >
                <Camera className="h-4 w-4" />
                <span>{videoReady ? 'Capture' : 'Loading...'}</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
