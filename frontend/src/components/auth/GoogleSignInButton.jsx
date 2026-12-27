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

export function GoogleSignInButton({ portalRole = 'STUDENT', disabled = false }) {
  const containerRef = useRef(null);
  const [ready, setReady] = useState(false);
  const inWebView = isEmbeddedWebView();

  useEffect(() => {
    try {
      window.sessionStorage.setItem('cp_google_portal_role', portalRole);
    } catch {
      // Ignore storage errors
    }
  }, [portalRole]);

  useEffect(() => {
    // Embedded Android WebViews are blocked by Google OAuth policy (disallowed_useragent).
    if (inWebView) return undefined;

    let active = true;
    async function init() {
      const clientId = await loadGoogleClientId();
      if (!active || !clientId) return;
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
  }, [inWebView]);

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
