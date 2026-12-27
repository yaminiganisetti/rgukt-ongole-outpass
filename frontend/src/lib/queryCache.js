const STORAGE_PREFIX = 'cp_qcache_v1:';
const cache = new Map();

function readFromSession(key) {
  try {
    const raw = window.sessionStorage.getItem(STORAGE_PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    cache.set(key, parsed);
    return parsed;
  } catch {
    return null;
  }
}

export function getCached(key) {
  if (cache.has(key)) return cache.get(key);
  return readFromSession(key);
}

export function setCached(key, value) {
  cache.set(key, value);
  try {
    window.sessionStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
}

export function deleteCached(key) {
  cache.delete(key);
  try {
    window.sessionStorage.removeItem(STORAGE_PREFIX + key);
  } catch {
    // Ignore storage errors
  }
}

export function clearQueryCache() {
  cache.clear();
  try {
    const keys = [];
    for (let i = 0; i < window.sessionStorage.length; i += 1) {
      const k = window.sessionStorage.key(i);
      if (k && k.startsWith(STORAGE_PREFIX)) keys.push(k);
    }
    keys.forEach((k) => window.sessionStorage.removeItem(k));
  } catch {
    // Ignore storage errors
  }
}
