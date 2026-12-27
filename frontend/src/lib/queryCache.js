const cache = new Map();

export function getCached(key) {
  return cache.has(key) ? cache.get(key) : null;
}

export function setCached(key, value) {
  cache.set(key, value);
}

export function deleteCached(key) {
  cache.delete(key);
}

export function clearQueryCache() {
  cache.clear();
}
