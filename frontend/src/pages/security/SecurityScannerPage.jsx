import { useEffect, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import {
  Camera,
  CameraOff,
  LogIn,
  LogOut,
  Search,
  ShieldAlert,
  User,
  WifiOff,
  RotateCcw,
} from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { Alert, Badge, Spinner } from '../../components/ui/Primitives';
import { api, extractApiError } from '../../lib/api';
import { formatCategoryLabel, formatDateTimeIST, getStatusMeta } from '../../lib/format';

const SCANNER_REGION_ID = 'campuspass-qr-reader';

export function SecurityScannerPage() {
  const scannerRef = useRef(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [manualToken, setManualToken] = useState('');
  const [activeToken, setActiveToken] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [scanningAction, setScanningAction] = useState(null);
  const [verified, setVerified] = useState(null);
  const [resultMsg, setResultMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [offlineError, setOfflineError] = useState(false);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      stopCamera();
    };
  }, []);

  async function stopCamera() {
    const instance = scannerRef.current;
    if (instance) {
      try {
        if (instance.isScanning) {
          await instance.stop();
        }
        await instance.clear();
      } catch {
        // Ignore teardown errors
      }
      scannerRef.current = null;
    }
    setCameraActive(false);
  }

  async function startCamera() {
    setErrorMsg('');
    setOfflineError(false);
    try {
      await stopCamera();
      const instance = new Html5Qrcode(SCANNER_REGION_ID);
      scannerRef.current = instance;
      await instance.start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 240, height: 240 } },
        async (decodedText) => {
          await stopCamera();
          setManualToken(decodedText);
          verifyToken(decodedText);
        },
        () => {
          // Ignore per-frame decode misses
        }
      );
      setCameraActive(true);
    } catch {
      setErrorMsg('Unable to start camera scanner. Allow camera permission or paste the gate token manually.');
      setCameraActive(false);
    }
  }

  async function verifyToken(rawToken) {
    const token = (rawToken || '').trim();
    if (!token) return;
    setErrorMsg('');
    setResultMsg('');
    setVerified(null);
    setOfflineError(false);

    if (!navigator.onLine) {
      setOfflineError(true);
      setErrorMsg('No internet connection. Pass CANNOT be verified offline.');
      return;
    }

    setVerifying(true);
    setActiveToken(token);
    try {
      const res = await api.post('/security/verify', { qrToken: token });
      setVerified(res.data?.data || null);
    } catch (err) {
      if (err?.message === 'Network Error' || !err?.response) {
        setOfflineError(true);
        setErrorMsg('Server unreachable. Pass CANNOT be verified without backend confirmation.');
      } else {
        setErrorMsg(extractApiError(err, 'Invalid or unrecognized QR code.'));
      }
    } finally {
      setVerifying(false);
    }
  }

  async function confirmMovement(movementType) {
    if (!activeToken) return;
    setErrorMsg('');
    setResultMsg('');
    setOfflineError(false);

    if (!navigator.onLine) {
      setOfflineError(true);
      setErrorMsg('Offline: cannot record EXIT/ENTRY without authoritative backend confirmation.');
      return;
    }

    setScanningAction(movementType);
    try {
      const res = await api.post('/security/scan', {
        qrToken: activeToken,
        movementType,
      });
      setVerified(res.data?.data || null);
      setResultMsg(
        movementType === 'EXIT'
          ? `EXIT recorded at ${res.data?.data?.gate?.name || 'gate'}. Student marked OUTSIDE CAMPUS.`
          : `ENTRY recorded at ${res.data?.data?.gate?.name || 'gate'}. Outpass COMPLETED.`
      );
    } catch (err) {
      if (err?.message === 'Network Error' || !err?.response) {
        setOfflineError(true);
        setErrorMsg('Network failure during scan. Do NOT assume pass was processed — verify connectivity and retry.');
      } else {
        setErrorMsg(extractApiError(err, `Failed to record ${movementType}.`));
      }
    } finally {
      setScanningAction(null);
    }
  }

  function resetScanner() {
    setVerified(null);
    setManualToken('');
    setActiveToken('');
    setResultMsg('');
    setErrorMsg('');
    setOfflineError(false);
  }

  const outpassMeta = getStatusMeta(verified?.outpass?.status);

  return (
    <AppShell
      title="Gate QR Scanner"
      subtitle="Verify student identity and record authoritative EXIT or ENTRY scans"
    >
      {(!isOnline || offlineError) && (
        <Alert tone="error" title="OFFLINE — PASS NOT VERIFIED" className="mb-5">
          <div className="flex items-start gap-2">
            <WifiOff className="h-5 w-5 shrink-0 mt-0.5" />
            <div>
              <p>
                Live backend verification is unavailable. <strong>Never allow passage solely based on a screenshot or offline display.</strong>
              </p>
              <p className="mt-1 text-xs">
                Manual contingency procedure: Confirm student college ID card, record Roll Number, Pass Code, Gate, Time, and Officer Employee Code in the gate register, and reconcile with the hostel warden once connectivity resumes.
              </p>
            </div>
          </div>
        </Alert>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Scanner & Manual Token Input */}
        <section className="card-panel p-6 space-y-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-slate-900">Scan or enter gate pass</h2>
            {cameraActive ? (
              <button type="button" onClick={stopCamera} className="btn-secondary py-1.5 px-3 text-xs text-red-700">
                <CameraOff className="h-4 w-4" />
                <span>Stop camera</span>
              </button>
            ) : (
              <button type="button" onClick={startCamera} className="btn-primary py-1.5 px-3 text-xs">
                <Camera className="h-4 w-4" />
                <span>Start camera</span>
              </button>
            )}
          </div>

          <div
            id={SCANNER_REGION_ID}
            className="w-full min-h-[240px] rounded-xl border border-dashed border-slate-300 bg-slate-50 flex items-center justify-center overflow-hidden"
          >
            {!cameraActive && (
              <div className="text-center p-6 text-surface-muted">
                <Camera className="h-8 w-8 mx-auto mb-2 text-slate-400" />
                <p className="text-sm font-medium text-slate-700">Camera inactive</p>
                <p className="text-xs mt-1">Tap “Start camera” to scan a student QR pass.</p>
              </div>
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              verifyToken(manualToken);
            }}
            className="pt-3 border-t border-surface-border space-y-3"
          >
            <label htmlFor="manualToken" className="block text-xs font-semibold uppercase tracking-wide text-surface-muted">
              Manual token fallback
            </label>
            <div className="flex gap-2">
              <input
                id="manualToken"
                type="text"
                value={manualToken}
                onChange={(e) => setManualToken(e.target.value)}
                placeholder="Paste opaque cp1.... token"
                className="input-field font-mono text-xs"
              />
              <button type="submit" disabled={verifying || !manualToken.trim()} className="btn-primary py-2 px-4 shrink-0">
                {verifying ? <Spinner size="sm" className="border-white border-r-transparent" /> : <Search className="h-4 w-4" />}
                <span>Verify</span>
              </button>
            </div>
          </form>
        </section>

        {/* Identity Verification & EXIT/ENTRY Controls */}
        <section className="card-panel p-6 space-y-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-slate-900">Verification result</h2>
            {(verified || errorMsg || resultMsg) && (
              <button type="button" onClick={resetScanner} className="btn-secondary py-1.5 px-3 text-xs">
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Next scan</span>
              </button>
            )}
          </div>

          {errorMsg && (
            <Alert tone="error">
              <span className="inline-flex items-start gap-2">
                <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </span>
            </Alert>
          )}
          {resultMsg && <Alert tone="success">{resultMsg}</Alert>}

          {verifying ? (
            <div className="py-12 flex justify-center">
              <Spinner size="lg" />
            </div>
          ) : verified ? (
            <div className="space-y-5">
              <div className="flex items-start gap-4 p-4 rounded-xl bg-slate-50 border border-surface-border">
                <div className="h-16 w-16 rounded-full bg-brand-100 text-brand-800 flex items-center justify-center shrink-0 overflow-hidden">
                  {verified.student.photoUrl ? (
                    <img
                      src={verified.student.photoUrl}
                      alt={verified.student.fullName}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <User className="h-8 w-8" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-bold text-slate-900">{verified.student.fullName}</h3>
                    <Badge tone={verified.qrType === 'IN' ? 'warning' : 'success'}>
                      {verified.qrType === 'IN' ? 'IN QR (ENTRY)' : 'OUT QR (EXIT)'}
                    </Badge>
                    <Badge tone={verified.passStatus === 'ACTIVE' ? 'info' : 'danger'}>
                      Pass {verified.passStatus}
                    </Badge>
                  </div>
                  <p className="text-sm font-medium text-brand-800">{verified.student.rollNumber}</p>
                  <p className="text-xs text-surface-muted mt-0.5">
                    {verified.student.hostelBlock || '—'} · Room {verified.student.roomNumber || '—'} ·{' '}
                    {verified.student.departmentName}
                  </p>
                </div>
              </div>

              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                <div>
                  <dt className="text-xs text-surface-muted">Pass Code</dt>
                  <dd className="font-mono font-semibold text-slate-900">{verified.passCode}</dd>
                </div>
                <div>
                  <dt className="text-xs text-surface-muted">Outpass Status</dt>
                  <dd className="mt-0.5"><Badge tone={outpassMeta.tone}>{outpassMeta.label}</Badge></dd>
                </div>
                <div>
                  <dt className="text-xs text-surface-muted">Destination</dt>
                  <dd className="font-medium text-slate-900">{verified.outpass.destination}</dd>
                </div>
                <div>
                  <dt className="text-xs text-surface-muted">Category</dt>
                  <dd className="font-medium text-slate-900">{formatCategoryLabel(verified.outpass.category)}</dd>
                </div>
                <div>
                  <dt className="text-xs text-surface-muted">Approved Departure (IST)</dt>
                  <dd className="font-medium text-slate-900">{formatDateTimeIST(verified.outpass.departureAt)}</dd>
                </div>
                <div>
                  <dt className="text-xs text-surface-muted">Approved Return (IST)</dt>
                  <dd className="font-medium text-slate-900">{formatDateTimeIST(verified.outpass.expectedReturnAt)}</dd>
                </div>
                <div>
                  <dt className="text-xs text-surface-muted">Actual Exit (IST)</dt>
                  <dd className="font-medium text-slate-900">{formatDateTimeIST(verified.exitedAt)}</dd>
                </div>
                <div>
                  <dt className="text-xs text-surface-muted">Actual Return (IST)</dt>
                  <dd className="font-medium text-slate-900">{formatDateTimeIST(verified.enteredAt)}</dd>
                </div>
              </dl>

              {(verified.isExpired || verified.isRevoked || verified.isUsed) && (
                <Alert tone="error">
                  This pass is <strong>{verified.isRevoked ? 'REVOKED' : verified.isUsed ? 'ALREADY USED' : 'EXPIRED'}</strong>. Do not permit exit.
                </Alert>
              )}

              <div className="pt-2 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  disabled={
                    Boolean(scanningAction) ||
                    verified.qrType !== 'OUT' ||
                    verified.passStatus !== 'ACTIVE' ||
                    Boolean(verified.exitedAt)
                  }
                  onClick={() => confirmMovement('EXIT')}
                  className="btn-primary py-3 text-sm"
                >
                  <LogOut className="h-4 w-4" />
                  <span>{scanningAction === 'EXIT' ? 'Recording...' : 'Confirm EXIT (OUT QR)'}</span>
                </button>

                <button
                  type="button"
                  disabled={
                    Boolean(scanningAction) ||
                    verified.qrType !== 'IN' ||
                    !verified.exitedAt ||
                    Boolean(verified.enteredAt)
                  }
                  onClick={() => confirmMovement('ENTRY')}
                  className="btn-secondary py-3 text-sm border-brand-700 text-brand-800 hover:bg-brand-50"
                >
                  <LogIn className="h-4 w-4" />
                  <span>{scanningAction === 'ENTRY' ? 'Recording...' : 'Confirm ENTRY (IN QR)'}</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="py-12 text-center text-surface-muted">
              <ShieldAlert className="h-8 w-8 mx-auto mb-2 text-slate-300" />
              <p className="text-sm font-medium text-slate-700">No pass scanned yet</p>
              <p className="text-xs mt-1">
                Student identity and approved travel details will appear here after scanning.
              </p>
            </div>
          )}
        </section>
      </div>
    </AppShell>
  );
}
