export type ProbeStatus = 'ok' | 'blocked' | 'offline';

interface CachedProbe {
  status: ProbeStatus;
  expiresAt: number;
}

interface CachedMirror {
  url: string;
  expiresAt: number;
}

const PROBE_TTL_MS = 10 * 60 * 1000;
const MIRROR_TTL_MS = 5 * 60 * 1000; // Last working mirror cached 5 min
const MAX_CONCURRENT_PROBES = 3;

const probeCacheBySlug = new Map<string, CachedProbe>();
const resolvedMirrorBySlug = new Map<string, CachedMirror>();
const inflightByUrl = new Map<string, Promise<ProbeStatus>>();

let activeProbes = 0;
const queue: Array<() => void> = [];

function acquireProbeSlot(): Promise<void> {
  if (activeProbes < MAX_CONCURRENT_PROBES) {
    activeProbes += 1;
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    queue.push(() => {
      activeProbes += 1;
      resolve();
    });
  });
}

function releaseProbeSlot(): void {
  activeProbes = Math.max(0, activeProbes - 1);
  const next = queue.shift();
  if (next) next();
}

export function getCachedProbe(slug: string): ProbeStatus | undefined {
  const entry = probeCacheBySlug.get(slug);
  if (!entry) return undefined;
  if (Date.now() > entry.expiresAt) {
    probeCacheBySlug.delete(slug);
    return undefined;
  }
  return entry.status;
}

export function setCachedProbe(slug: string, status: ProbeStatus): void {
  probeCacheBySlug.set(slug, { status, expiresAt: Date.now() + PROBE_TTL_MS });
}

export function getCachedMirror(slug: string): string | undefined {
  const entry = resolvedMirrorBySlug.get(slug);
  if (!entry) return undefined;
  if (Date.now() > entry.expiresAt) {
    resolvedMirrorBySlug.delete(slug);
    return undefined;
  }
  return entry.url;
}

export function setCachedMirror(slug: string, url: string): void {
  resolvedMirrorBySlug.set(slug, { url, expiresAt: Date.now() + MIRROR_TTL_MS });
}

export function clearProbeCache(): void {
  probeCacheBySlug.clear();
  resolvedMirrorBySlug.clear();
}

function isOnline(): boolean {
  return typeof navigator === 'undefined' || navigator.onLine !== false;
}

/**
 * Lightweight zero-DOM-iframe reachability probe capped at 3 concurrent requests.
 */
export function probeFrame(
  url: string,
  ms = 4000,
  slug?: string
): Promise<ProbeStatus> {
  if (!isOnline()) {
    if (slug) setCachedProbe(slug, 'offline');
    return Promise.resolve('offline');
  }

  if (!url || !url.startsWith('https://')) {
    return Promise.resolve('blocked');
  }

  if (typeof fetch !== 'function') {
    return Promise.resolve('ok');
  }

  const inflight = inflightByUrl.get(url);
  if (inflight) return inflight;

  const run = async (): Promise<ProbeStatus> => {
    await acquireProbeSlot();
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), ms);
    try {
      await fetch(url, {
        method: 'HEAD',
        mode: 'no-cors',
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
        signal: controller.signal,
      });
      if (slug) setCachedProbe(slug, 'ok');
      return 'ok';
    } catch {
      const status: ProbeStatus = !isOnline() ? 'offline' : 'blocked';
      return status;
    } finally {
      clearTimeout(t);
      releaseProbeSlot();
      inflightByUrl.delete(url);
    }
  };

  const promise = run();
  inflightByUrl.set(url, promise);
  return promise;
}

/**
 * Resolves the first working mirror for a game, caching the last working URL for 5 minutes.
 * If all mirrors fail/block, sets slug cache to 'blocked' (or 'offline') and returns url: null.
 */
export async function resolveMirror(
  slug: string,
  mirrors: string[],
  ms = 4000
): Promise<{ url: string | null; status: ProbeStatus }> {
  if (!isOnline()) {
    setCachedProbe(slug, 'offline');
    return { url: null, status: 'offline' };
  }

  const cachedUrl = getCachedMirror(slug);
  if (cachedUrl) {
    setCachedProbe(slug, 'ok');
    return { url: cachedUrl, status: 'ok' };
  }

  const unique = Array.from(new Set(mirrors.filter((u) => u && u.startsWith('https://'))));
  if (unique.length === 0) {
    setCachedProbe(slug, 'blocked');
    return { url: null, status: 'blocked' };
  }

  for (const candidate of unique) {
    const res = await probeFrame(candidate, ms);
    if (res === 'ok') {
      setCachedMirror(slug, candidate);
      setCachedProbe(slug, 'ok');
      return { url: candidate, status: 'ok' };
    }
    if (res === 'offline') {
      setCachedProbe(slug, 'offline');
      return { url: null, status: 'offline' };
    }
  }

  setCachedProbe(slug, 'blocked');
  return { url: null, status: 'blocked' };
}
