import type { QualityTier } from './quality';
import { resolveMirror } from './frameable';

export interface WifiScanEntry {
  ssid: string;
  bssid?: string;
  levelDbm: number;
  frequencyMhz: number;
  security?: string;
}

export interface AxtonBridgeApi {
  scanWifi?: () => string;
  openInApp?: (url: string) => void;
  setFullscreen?: (enabled: boolean) => void;
  setOrientation?: (mode: 'landscape' | 'portrait' | 'unspecified') => void;
  getDeviceInfo?: () => string;
  hasMicPermission?: () => boolean;
  requestMicPermission?: () => void;
  getConnectedGamepads?: () => string;
  exitApp?: () => void;
}

declare global {
  interface Window {
    AxtonBridge?: AxtonBridgeApi;
  }
}

export interface NetworkTelemetry {
  online: boolean;
  effectiveType: string;
  downlinkMbps: number;
  rttMs: number;
  saveData: boolean;
  slowConnection: boolean;
  highLatency: boolean;
  constrained: boolean;
  bridgeAvailable: boolean;
  wifiNetworks: WifiScanEntry[];
  wifiScanNote: string;
}

interface NetworkInformationLike {
  effectiveType?: string;
  downlink?: number;
  rtt?: number;
  saveData?: boolean;
}

export function readConnectionInfo(): Omit<
  NetworkTelemetry,
  'bridgeAvailable' | 'wifiNetworks' | 'wifiScanNote'
> {
  const nav = typeof navigator !== 'undefined'
    ? (navigator as Navigator & { connection?: NetworkInformationLike })
    : undefined;
  const conn = nav?.connection;
  const online = typeof navigator === 'undefined' || navigator.onLine !== false;
  const effectiveType = conn?.effectiveType ?? (online ? '4g' : 'offline');
  const downlinkMbps = typeof conn?.downlink === 'number' ? conn.downlink : 25;
  const rttMs = typeof conn?.rtt === 'number' ? conn.rtt : 42;
  const saveData = Boolean(conn?.saveData);

  const slowConnection =
    !online || effectiveType === 'slow-2g' || effectiveType === '2g' || saveData;
  const highLatency = rttMs > 150;
  const constrained =
    slowConnection || effectiveType === '3g' || highLatency || downlinkMbps < 2.5;

  return {
    online,
    effectiveType,
    downlinkMbps,
    rttMs,
    saveData,
    slowConnection,
    highLatency,
    constrained,
  };
}

export function scanNativeWifi(): { available: boolean; networks: WifiScanEntry[]; note: string } {
  const bridge = typeof window !== 'undefined' ? window.AxtonBridge : undefined;
  if (!bridge || typeof bridge.scanWifi !== 'function') {
    return {
      available: false,
      networks: [],
      note: 'Native Wi-Fi scan unavailable in browser (requires AXTON Android APK bridge).',
    };
  }

  try {
    const raw = bridge.scanWifi();
    const parsed = JSON.parse(raw) as { networks?: WifiScanEntry[]; error?: string; permissionMissing?: boolean };
    if (parsed.permissionMissing) {
      return {
        available: true,
        networks: [],
        note: 'Location / Wi-Fi permission required on Android to list nearby SSIDs.',
      };
    }
    if (parsed.error) {
      return {
        available: true,
        networks: [],
        note: parsed.error,
      };
    }
    const networks = Array.isArray(parsed.networks) ? parsed.networks : [];
    return {
      available: true,
      networks,
      note: networks.length > 0
        ? `Scanned ${networks.length} nearby Wi-Fi network${networks.length === 1 ? '' : 's'}.`
        : 'Scan complete; no nearby SSIDs reported.',
    };
  } catch {
    return {
      available: true,
      networks: [],
      note: 'Native Wi-Fi scan returned unreadable telemetry.',
    };
  }
}

export function optimizeConnection(currentTier: QualityTier): {
  telemetry: NetworkTelemetry;
  recommendedTier: QualityTier;
  downscaled: boolean;
  summary: string;
} {
  const base = readConnectionInfo();
  const wifi = scanNativeWifi();
  const telemetry: NetworkTelemetry = {
    ...base,
    bridgeAvailable: wifi.available,
    wifiNetworks: wifi.networks,
    wifiScanNote: wifi.note,
  };

  let recommendedTier: QualityTier = currentTier;
  let downscaled = false;

  if (base.slowConnection && currentTier > 720) {
    recommendedTier = 720;
    downscaled = true;
  } else if (base.highLatency && currentTier > 1080) {
    recommendedTier = 1080;
    downscaled = true;
  } else if (base.constrained && currentTier > 720) {
    recommendedTier = 720;
    downscaled = true;
  }

  const summary = downscaled
    ? `Auto-downscaled to ${recommendedTier}p (${base.effectiveType}, ${base.rttMs}ms RTT).`
    : `Connection optimal (${base.effectiveType}, ${base.rttMs}ms RTT, ${base.downlinkMbps} Mbps).`;

  return { telemetry, recommendedTier, downscaled, summary };
}

const preloadedImages = new Set<string>();

/**
 * Focus warm-up: preloads cover art + resolves first working mirror into 5-min cache.
 * Skipped when dataSaver, saveData, 2g/slow-2g, or lowRam is active.
 */
export async function warmFocusTarget(
  slug: string,
  coverUrl: string,
  mirrors: string[],
  skipPrefetch: boolean
): Promise<void> {
  if (skipPrefetch || (typeof navigator !== 'undefined' && navigator.onLine === false)) return;

  if (coverUrl && typeof Image !== 'undefined' && !preloadedImages.has(coverUrl)) {
    preloadedImages.add(coverUrl);
    const img = new Image();
    img.src = coverUrl;
  }

  if (mirrors.length > 0) {
    await resolveMirror(slug, mirrors, 4000);
  }
}

/**
 * Opens an external HTTPS URL inside AXTON's native in-app WebViewActivity when available.
 */
export function openInAppWebView(url?: string): boolean {
  if (!url || !url.startsWith('https://')) return false;
  const bridge = typeof window !== 'undefined' ? window.AxtonBridge : undefined;
  if (bridge && typeof bridge.openInApp === 'function') {
    bridge.openInApp(url);
    return true;
  }
  return false;
}
