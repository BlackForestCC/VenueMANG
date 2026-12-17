// Simple in-memory rate limiter. Counts attempts per key in a time window.
// One server process holds the counts. A restart clears them.

type Bucket = { count: number; resetAt: number };

const store = globalThis as unknown as { __rateLimits?: Map<string, Bucket> };
const buckets: Map<string, Bucket> = store.__rateLimits ?? (store.__rateLimits = new Map());

function prune(now: number): void {
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(key);
  }
}

export function tooManyAttempts(key: string, limit: number): boolean {
  const bucket = buckets.get(key);
  if (!bucket) return false;
  if (bucket.resetAt <= Date.now()) {
    buckets.delete(key);
    return false;
  }
  return bucket.count >= limit;
}

export function recordAttempt(key: string, windowMs: number): void {
  const now = Date.now();
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    if (buckets.size > 5000) prune(now);
    buckets.set(key, { count: 1, resetAt: now + windowMs });
  } else {
    bucket.count += 1;
  }
}

export function clearAttempts(key: string): void {
  buckets.delete(key);
}

export function minutesUntilReset(key: string): number {
  const bucket = buckets.get(key);
  if (!bucket) return 0;
  return Math.max(1, Math.ceil((bucket.resetAt - Date.now()) / 60000));
}
