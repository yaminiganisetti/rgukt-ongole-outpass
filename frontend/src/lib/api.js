import axios from 'axios';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api';
let accessToken = null;
let onUnauthorizedCallback = null;
let refreshPromise = null;

export function setAccessToken(token) {
  accessToken = token || null;
}

export function setOnUnauthorized(cb) {
  onUnauthorizedCallback = cb;
}

export const api = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true,
  headers: { 'Content-Type': 'application/json' },
  timeout: 35000,
});

api.interceptors.request.use((config) => {
  if (accessToken && !config.headers.Authorization) {
    config.headers.Authorization = `Bearer ${accessToken}`;
  }
  return config;
});

const AUTH_SKIP_REFRESH_PATHS = [
  '/auth/login',
  '/auth/refresh',
  '/auth/logout',
  '/auth/forgot-password',
  '/auth/verify-reset-otp',
  '/auth/reset-password',
];

async function refreshAccessToken() {
  if (!refreshPromise) {
    refreshPromise = api
      .post('/auth/refresh', {}, { _skipRefresh: true })
      .then((res) => {
        const nextToken = res.data?.data?.accessToken || null;
        setAccessToken(nextToken);
        return res.data?.data || null;
      })
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config || {};
    const status = error.response?.status;
    const url = originalRequest.url || '';
    const shouldSkip =
      originalRequest._skipRefresh ||
      originalRequest._retry ||
      AUTH_SKIP_REFRESH_PATHS.some((p) => url.includes(p));

    if (status === 401 && !shouldSkip) {
      originalRequest._retry = true;
      try {
        const refreshed = await refreshAccessToken();
        if (refreshed?.accessToken) {
          originalRequest.headers = originalRequest.headers || {};
          originalRequest.headers.Authorization = `Bearer ${refreshed.accessToken}`;
          return api(originalRequest);
        }
      } catch {
        setAccessToken(null);
        if (typeof onUnauthorizedCallback === 'function') onUnauthorizedCallback();
      }
    }
    return Promise.reject(error);
  }
);

export function extractApiError(err, fallback = 'Something went wrong. Please try again.') {
  const apiErr = err?.response?.data?.error;
  if (apiErr?.message) return apiErr.message;
  if (err?.code === 'ECONNABORTED' || err?.message?.toLowerCase?.().includes('timeout')) {
    return 'The server took too long to respond (database may be waking up). Please try again.';
  }
  if (err?.message === 'Network Error') {
    return 'Unable to reach the CampusPass server. Please check your connection.';
  }
  if (err?.response?.status >= 500) {
    return `Server error (HTTP ${err.response.status}). Make sure the backend API is running on port 5000.`;
  }
  return fallback;
}
