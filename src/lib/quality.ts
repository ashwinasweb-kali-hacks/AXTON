import type { Capabilities } from './capability';
import type { AppSettings, QualityPreference } from './settings';

export type QualityTier = 720 | 1080 | 2048 | 2160;

export const QUALITY_TIERS: QualityTier[] = [720, 1080, 2048, 2160];

export function tierLabel(tier: QualityTier): string {
  switch (tier) {
    case 720:
      return '720p';
    case 1080:
      return '1080p';
    case 2048:
      return '2K';
    case 2160:
      return '4K';
  }
}

export function stepDownTier(tier: QualityTier): QualityTier {
  const idx = QUALITY_TIERS.indexOf(tier);
  return idx > 0 ? QUALITY_TIERS[idx - 1] : 720;
}

export function stepUpTier(tier: QualityTier, maxTier: QualityTier): QualityTier {
  const idx = QUALITY_TIERS.indexOf(tier);
  const next = idx < QUALITY_TIERS.length - 1 ? QUALITY_TIERS[idx + 1] : tier;
  return next <= maxTier ? next : maxTier;
}

/**
 * Computes optimal quality tier:
 * - lowRam or TV heuristic -> force 720p
 * - thermalMode 'no-heat-1080' -> 1080p sweet spot (zero thermal throttling/heat)
 * - thermalMode '4k-best' -> scales to 2K/4K when GPU/RAM/display allow (or 2160 if explicitly forced)
 */
export function computeBaseTier(
  cap: Capabilities,
  settings: Pick<AppSettings, 'fpsPriority' | 'cap1080' | 'qualityOverride' | 'thermalMode'>,
  screenWidth = typeof window !== 'undefined' ? window.screen.width : 1280,
  dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
  networkSlowOrSaveData = false,
  highLatency = false,
  batteryLow = false
): QualityTier {
  if (cap.lowRam || cap.isTvHeuristic || networkSlowOrSaveData) {
    return 720;
  }

  let tier: QualityTier = 1080;
  const effectivePixels = screenWidth * Math.min(dpr, cap.coarsePointer ? 2 : 3);

  if (settings.thermalMode === '4k-best' && !highLatency && !batteryLow) {
    if (cap.deviceMemory >= 8 && cap.webgpu && dpr >= 2 && effectivePixels >= 3840) {
      tier = 2160;
    } else if (cap.deviceMemory >= 8 && cap.webgpu && dpr >= 2 && effectivePixels >= 2560) {
      tier = 2048;
    } else if (cap.webgpu && cap.deviceMemory >= 8) {
      tier = 2160;
    }
  } else if (effectivePixels < 1100) {
    tier = 720;
  }

  if (settings.qualityOverride !== 'auto') {
    tier = settings.qualityOverride as QualityTier;
  }

  if ((settings.cap1080 || highLatency || batteryLow) && tier > 1080) {
    tier = 1080;
  }

  if (settings.fpsPriority && tier > 720 && settings.qualityOverride === 'auto') {
    tier = stepDownTier(tier);
  }

  return tier;
}

export function getEffectiveDpr(cap: Capabilities): number {
  const raw = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  return cap.coarsePointer ? Math.min(raw, 2) : raw;
}

export function getMaxAllowedTier(cap: Capabilities, settings: AppSettings): QualityTier {
  if (cap.lowRam || cap.isTvHeuristic) return 720;
  if (settings.cap1080) return 1080;
  if (settings.thermalMode === 'no-heat-1080' && settings.qualityOverride === 'auto') {
    return 1080;
  }
  if (settings.qualityOverride !== 'auto') return settings.qualityOverride;
  return computeBaseTier(cap, { ...settings, qualityOverride: 'auto' });
}

export function getTierResolution(tier: QualityTier): { width: number; height: number } {
  switch (tier) {
    case 720:
      return { width: 1280, height: 720 };
    case 1080:
      return { width: 1920, height: 1080 };
    case 2048:
      return { width: 2560, height: 1440 };
    case 2160:
      return { width: 3840, height: 2160 };
  }
}

export interface AdaptiveMonitorCallbacks {
  onTierChange: (newTier: QualityTier, reason: 'drop' | 'headroom') => void;
}

export class AdaptiveFrameMonitor {
  private frames: number[] = [];
  private lastTs = 0;
  private rafId = 0;
  private headroomSince = 0;
  private currentTier: QualityTier;
  private maxTier: QualityTier;
  private locked: boolean;
  private cb: AdaptiveMonitorCallbacks;

  constructor(
    initialTier: QualityTier,
    maxTier: QualityTier,
    locked: boolean,
    cb: AdaptiveMonitorCallbacks
  ) {
    this.currentTier = initialTier;
    this.maxTier = maxTier;
    this.locked = locked;
    this.cb = cb;
  }

  updateBounds(currentTier: QualityTier, maxTier: QualityTier, locked: boolean): void {
    this.currentTier = currentTier;
    this.maxTier = maxTier;
    this.locked = locked;
  }

  start(): void {
    if (this.rafId) return;
    this.lastTs = performance.now();
    const tick = (now: number) => {
      const dt = now - this.lastTs;
      this.lastTs = now;
      if (dt > 0 && dt < 250) {
        this.frames.push(dt);
        if (this.frames.length > 120) this.frames.shift();

        if (!this.locked && this.frames.length === 120) {
          const avg = this.frames.reduce((a, b) => a + b, 0) / 120;
          if (avg > 16.6 && this.currentTier > 720) {
            this.currentTier = stepDownTier(this.currentTier);
            this.frames = [];
            this.headroomSince = 0;
            this.cb.onTierChange(this.currentTier, 'drop');
          } else if (avg < 12.0 && this.currentTier < this.maxTier) {
            if (this.headroomSince === 0) {
              this.headroomSince = now;
            } else if (now - this.headroomSince >= 5000) {
              this.currentTier = stepUpTier(this.currentTier, this.maxTier);
              this.frames = [];
              this.headroomSince = 0;
              this.cb.onTierChange(this.currentTier, 'headroom');
            }
          } else {
            this.headroomSince = 0;
          }
        }
      }
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  stop(): void {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
  }
}

export type { QualityPreference };
