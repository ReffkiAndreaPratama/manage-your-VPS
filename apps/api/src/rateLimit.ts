import type { FastifyReply, FastifyRequest } from 'fastify';

// In-memory fixed-window rate limiter. NOTE: per-process. For multi-instance
// production, back this with Redis. Keys are namespaced + per-IP + per-user.

interface Bucket { count: number; resetAt: number }

const buckets = new Map<string, Bucket>();
const MAX_BUCKETS = 50_000;

export interface RateLimitOptions {
  /** Max requests per window. */
  max: number;
  /** Window length in ms. */
  windowMs: number;
  /** Namespace for this limiter. */
  name: string;
}

function sweep(now: number): void {
  if (buckets.size < MAX_BUCKETS) return;
  for (const [k, v] of buckets) if (v.resetAt <= now) buckets.delete(k);
}

export function rateLimit(opts: RateLimitOptions) {
  return async function (req: FastifyRequest, reply: FastifyReply): Promise<void> {
    const now = Date.now();
    sweep(now);
    const ip = req.ip ?? 'unknown';
    const userPart = req.user?.id ? `u:${req.user.id}` : 'anon';
    const key = `${opts.name}:${ip}:${userPart}`;

    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + opts.windowMs };
      buckets.set(key, bucket);
    }
    bucket.count += 1;

    const remaining = Math.max(0, opts.max - bucket.count);
    const resetSeconds = Math.ceil((bucket.resetAt - now) / 1000);
    reply.header('X-RateLimit-Limit', String(opts.max));
    reply.header('X-RateLimit-Remaining', String(remaining));
    reply.header('X-RateLimit-Reset', String(Math.ceil(bucket.resetAt / 1000)));

    if (bucket.count > opts.max) {
      reply.header('Retry-After', String(resetSeconds));
      await reply.code(429).send({ error: 'rate limit exceeded', retryAfterSeconds: resetSeconds });
      return;
    }
  };
}

/** For tests. */
export function resetRateLimits(): void {
  buckets.clear();
}
