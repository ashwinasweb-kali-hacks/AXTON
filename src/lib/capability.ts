import type { Game } from '../data/catalog';

export interface Capabilities {
  webgpu: boolean;
  deviceMemory: number;
  cores: number;
  lowRam: boolean;
  coarsePointer: boolean;
  reducedMotion: boolean;
  isTvHeuristic: boolean;
}

export interface GateResult {
  allowed: boolean;
  forceHandoff?: boolean;
  warn?: boolean;
  reason?: string;
}

let cachedWebGPU: boolean | null = null;

export async function detectWebGPU(): Promise<boolean> {
  if (cachedWebGPU !== null) return cachedWebGPU;
  try {
    const nav = navigator as Navigator & { gpu?: { requestAdapter: () => Promise<unknown> } };
    if (!nav.gpu || typeof nav.gpu.requestAdapter !== 'function') {
      cachedWebGPU = false;
      return false;
    }
    const adapter = await Promise.race([
      nav.gpu.requestAdapter(),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 500)),
    ]);
    cachedWebGPU = Boolean(adapter);
  } catch {
    cachedWebGPU = false;
  }
  return cachedWebGPU;
}

export function deviceMemory(): number {
  if (typeof navigator === 'undefined') return 4;
  const nav = navigator as Navigator & { deviceMemory?: number };
  if (typeof nav.deviceMemory === 'number' && nav.deviceMemory > 0) {
    return nav.deviceMemory;
  }
  return 4;
}

export function hardwareCores(): number {
  if (typeof navigator === 'undefined') return 4;
  return typeof navigator.hardwareConcurrency === 'number' && navigator.hardwareConcurrency > 0
    ? navigator.hardwareConcurrency
    : 4;
}

export function lowRam(mem = deviceMemory(), cores = hardwareCores()): boolean {
  return mem <= 2 || cores <= 2;
}

export function coarsePointer(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(pointer: coarse)').matches;
}

export function reducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function isAndroidTvHeuristic(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent.toLowerCase();
  return ua.includes('aft') || ua.includes('bravia') || ua.includes('android tv') || ua.includes('googletv');
}

export function getSyncCapabilities(): Capabilities {
  const mem = deviceMemory();
  const cores = hardwareCores();
  return {
    webgpu: cachedWebGPU ?? false,
    deviceMemory: mem,
    cores,
    lowRam: lowRam(mem, cores),
    coarsePointer: coarsePointer(),
    reducedMotion: reducedMotion(),
    isTvHeuristic: isAndroidTvHeuristic(),
  };
}

export async function probeCapabilities(): Promise<Capabilities> {
  const webgpu = await detectWebGPU();
  const mem = deviceMemory();
  const cores = hardwareCores();
  return {
    webgpu,
    deviceMemory: mem,
    cores,
    lowRam: lowRam(mem, cores),
    coarsePointer: coarsePointer(),
    reducedMotion: reducedMotion(),
    isTvHeuristic: isAndroidTvHeuristic(),
  };
}

/**
 * Mobile-safe gate evaluation:
 * - offline + remote-only (!g.offline) -> blocked ("Needs connection")
 * - lowRam (<=2GB/2 cores) -> blocks heavy AAA (gate.webgpu or minMem >= 8);
 *   warns & allows retro/emulator or mobileFallback light games
 * - 4-6GB phone or missing WebGPU on heavy WebGPU AAA -> forceHandoff ("Desktop-class GPU needed"), never frames
 * - handoff -> allowed
 */
export function gateGame(g: Game, cap: Capabilities, online = true): GateResult {
  if (!online && !g.offline) {
    return { allowed: false, reason: 'Needs connection' };
  }

  const isHeavyWebGpuAaa = Boolean(g.gate.webgpu || (g.gate.minMem ?? 0) >= 8);

  if (cap.lowRam) {
    if (isHeavyWebGpuAaa) {
      return { allowed: false, reason: 'Desktop GPU & 8GB+ RAM required' };
    }
    if (g.embedType === 'emulator' || g.embedType === 'ruffle') {
      return {
        allowed: true,
        warn: true,
        reason: 'Low-RAM mode: 720p cap',
      };
    }
    if (g.class === 'aaa' && !g.mobileFallback) {
      return { allowed: false, reason: 'Low-RAM: use Mobile GTA-Likes or Retro' };
    }
    return { allowed: true };
  }

  if (g.embedType === 'handoff') {
    return { allowed: true };
  }

  // 4-6GB phone or no WebGPU on heavy WebGPU AAA -> handoff ("Desktop-class GPU needed"), do not frame
  if (isHeavyWebGpuAaa && (!cap.webgpu || cap.deviceMemory < (g.gate.minMem ?? 8))) {
    return {
      allowed: true,
      forceHandoff: true,
      warn: true,
      reason: 'Desktop-class GPU needed',
    };
  }

  return { allowed: true };
}
