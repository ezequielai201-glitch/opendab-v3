import { extractApiErrorMessage, toError } from './error-utils';

interface CacheEntry<T> {
  data: T;
  expiresAt: number;
}

const cache = new Map<string, CacheEntry<unknown>>();
const DEFAULT_TTL_MS = 60_000;

function getCacheKey(url: string, options?: RequestInit): string {
  const method = options?.method || 'GET';
  const body = options?.body ? JSON.stringify(options.body) : '';
  return `${method}:${url}:${body}`;
}

function isCacheValid(entry: CacheEntry<unknown>): boolean {
  return Date.now() < entry.expiresAt;
}

export async function fetchWithRetry<T>(
  url: string,
  options: RequestInit & { ttlMs?: number; maxRetries?: number; timeoutMs?: number } = {}
): Promise<T> {
  const {
    ttlMs = DEFAULT_TTL_MS,
    maxRetries = 3,
    timeoutMs = 8000,
    ...fetchOptions
  } = options;

  const cacheKey = getCacheKey(url, fetchOptions);
  const cached = cache.get(cacheKey);

  if (cached && isCacheValid(cached)) {
    return cached.data as T;
  }

  let lastError: Error | null = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(url, {
        ...fetchOptions,
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      if (response.status === 429 || (response.status >= 500 && response.status < 600)) {
        const retryAfter = response.headers.get('Retry-After');
        const delayMs = retryAfter
          ? parseInt(retryAfter, 10) * 1000
          : Math.min(1000 * 2 ** attempt, 10000);

        if (attempt < maxRetries) {
          await new Promise((resolve) => setTimeout(resolve, delayMs));
          continue;
        }
      }

      if (!response.ok) {
        const contentType = response.headers.get('content-type') || '';
        let errorMessage = `HTTP ${response.status}: ${response.statusText}`;
        if (contentType.includes('application/json')) {
          try {
            const errorData = await response.json();
            const extracted = extractApiErrorMessage(errorData);
            if (extracted) errorMessage = extracted;
          } catch {
            // Ignore JSON parse error, use status text
          }
        }
        throw new Error(errorMessage);
      }

      const contentType = response.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        const text = await response.text();
        throw new Error(`Respuesta no-JSON (${contentType || 'sin content-type'}): ${text.slice(0, 200)}`);
      }

      const data = (await response.json()) as T;

      cache.set(cacheKey, {
        data,
        expiresAt: Date.now() + ttlMs,
      });

      return data;
    } catch (error) {
      clearTimeout(timeoutId);
      lastError = toError(error);

      if (attempt < maxRetries && lastError.name !== 'AbortError') {
        const delayMs = Math.min(1000 * 2 ** attempt, 10000);
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }
  }

  throw lastError;
}

export function clearCache(): void {
  cache.clear();
}

export function invalidateCache(url: string, options?: RequestInit): void {
  const cacheKey = getCacheKey(url, options);
  cache.delete(cacheKey);
}