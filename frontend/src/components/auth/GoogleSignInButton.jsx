import { useEffect, useRef, useState } from 'react';
import { api } from '../../lib/api';

let cachedClientIdPromise = null;
let gsiScriptPromise = null;

function isEmbeddedWebView() {
  if (typeof window === 'undefined') return false;
  if (window.Capacitor?.isNativePlatform?.()) return true;
  const ua = navigator.userAgent || '';
  return (
    /; wv\)/i.test(ua) ||
    (/Android/i.test(ua) && /Version\/[\d.]+/i.test(ua) && !/Chrome\/[\d.]+\s+Mobile\s+Safari/i.test(ua))
  );
}

function getNativeGooglePlugin() {
  if (typeof window === 'undefined') return null;
  const plugin = window.Capacitor?.Plugins?.NativeGoogleAuth;
  return plugin && typeof plugin.signIn === 'function' ? plugin : null;
}

function getGoogleRedirectUri() {
  const configuredBase = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
  const base = configuredBase || `${window.location.origin}/api`;
  return `${base}/auth/google-redirect`;
}

function loadGoogleClientId() {
  const envClientId = (import.meta.env.VITE_GOOGLE_CLIENT_ID || '').trim();
  if (envClientId) return Promise.resolve(envClientId);

  if (!cachedClientIdPromise) {
    cachedClientIdPromise = api
      .get('/auth/google-config', { _skipRefresh: true })
      .then((res) => (res.data?.data?.enabled ? res.data.data.clientId : null))
      .catch(() => null);
  }
  return cachedClientIdPromise;
}

function loadGsiScript() {
  if (window.google?.accounts?.id) return Promise.resolve(true);
  if (!gsiScriptPromise) {
    gsiScriptPromise = new Promise((resolve) => {
      const existing = document.querySelector('script[src="https://accounts.google.com/gsi/client"]');
      if (existing) {
        existing.addEventListener('load', () => resolve(true), { once: true });
        existing.addEventListener('error', () => resolve(false), { once: true });
        return;
      }
      const script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.defer = true;
      script.onload = () => resolve(true);
      script.onerror = () => resolve(false);
      document.head.appendChild(script);
    });
  }
  return gsiScriptPromise;
}

function GoogleMark() {
  return (
    <svg className="h-[18px] w-[18px] shrink-0" viewBox="0 0 48 48" aria-hidden="true">
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  );
}

export function GoogleSignInButton({
  portalRole = 'STUDENT',
  disabled = false,
  onNativeCredential,
  onError,
}) {
  const containerRef = useRef(null);
  const [ready, setReady] = useState(false);
  const [nativeClientId, setNativeClientId] = useState(null);
  const [nativeBusy, setNativeBusy] = useState(false);
  const inWebView = isEmbeddedWebView();
  const hasNativePlugin = Boolean(getNativeGooglePlugin());

  useEffect(() => {
    try {
      window.sessionStorage.setItem('cp_google_portal_role', portalRole);
    } catch {
      // Ignore storage errors
    }
  }, [portalRole]);

  useEffect(() => {
    let active = true;
    async function init() {
      const clientId = await loadGoogleClientId();
      if (!active || !clientId) return;

      if (hasNativePlugin) {
        setNativeClientId(clientId);
        return;
      }

      // Embedded Android WebViews without the native bridge cannot run Google web OAuth safely.
      if (inWebView) return;

      const loaded = await loadGsiScript();
      if (!active || !loaded || !window.google?.accounts?.id || !containerRef.current) return;

      window.google.accounts.id.initialize({
        client_id: clientId,
        ux_mode: 'redirect',
        login_uri: getGoogleRedirectUri(),
        use_fedcm_for_prompt: false,
        auto_select: false,
      });

      const parentWidth = containerRef.current.parentElement?.clientWidth || 320;
      const width = Math.max(240, Math.min(360, parentWidth));
      containerRef.current.innerHTML = '';
      window.google.accounts.id.renderButton(containerRef.current, {
        type: 'standard',
        theme: 'outline',
        size: 'large',
        text: 'signin_with',
        shape: 'rectangular',
        logo_alignment: 'left',
        width,
      });
      setReady(true);
    }
    init();
    return () => {
      active = false;
    };
  }, [inWebView, hasNativePlugin]);

  async function handleNativeSignIn() {
    const plugin = getNativeGooglePlugin();
    if (!plugin || !nativeClientId || disabled || nativeBusy) return;
    setNativeBusy(true);
    try {
      const res = await plugin.signIn({ serverClientId: nativeClientId });
      if (res?.idToken && typeof onNativeCredential === 'function') {
        await onNativeCredential(res.idToken);
      } else if (typeof onError === 'function') {
        onError('Google sign-in did not return a valid token.');
      }
    } catch (err) {
      const code = err?.code || '';
      const msg = err?.message || '';
      if (code !== 'CANCELLED' && !/cancel/i.test(msg) && typeof onError === 'function') {
        onError(msg || 'Unable to sign in with Google.');
      }
    } finally {
      setNativeBusy(false);
    }
  }

  if (hasNativePlugin) {
    if (!nativeClientId) return null;
    return (
      <div className="mt-4">
        <div className="relative mb-3.5 flex items-center justify-center">
          <div className="w-full border-t border-surface-border" />
          <span className="absolute bg-white px-3 text-[11px] font-medium uppercase tracking-wider text-surface-muted">
            or
          </span>
        </div>
        <button
          type="button"
          disabled={disabled || nativeBusy}
          onClick={handleNativeSignIn}
          className="w-full min-h-[44px] flex items-center justify-center gap-2.5 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 hover:bg-slate-50 active:bg-slate-100 transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
        >
          <GoogleMark />
          <span>{nativeBusy ? 'Opening Google...' : 'Sign in with Google'}</span>
        </button>
      </div>
    );
  }

  if (inWebView) {
    return null;
  }

  return (
    <div className={ready ? 'mt-4' : 'opacity-0 pointer-events-none h-0 overflow-hidden'}>
      <div className="relative mb-3.5 flex items-center justify-center">
        <div className="w-full border-t border-surface-border" />
        <span className="absolute bg-white px-3 text-[11px] font-medium uppercase tracking-wider text-surface-muted">
          or
        </span>
      </div>
      <div className={`flex justify-center ${disabled ? 'pointer-events-none opacity-60' : ''}`}>
        <div ref={containerRef} className="w-full flex justify-center min-h-[44px]" />
      </div>
    </div>
  );
}
