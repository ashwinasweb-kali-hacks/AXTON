export type QualityPreference = 'auto' | 720 | 1080 | 2048 | 2160;
export type AutoSaveCadence = 0 | 5 | 10 | 30;
export type ThermalMode = 'no-heat-1080' | '4k-best';

export type ActionName = 'up' | 'down' | 'left' | 'right' | 'confirm' | 'back' | 'actionX' | 'actionY';
export type RemapTable = Record<ActionName, string>;

export interface UserProfile {
  id: string;
  name: string;
  initials: string;
  isGuest?: boolean;
}

export interface AppNotification {
  id: string;
  title: string;
  detail: string;
  ts: number;
  read: boolean;
}

export interface MediaCapture {
  id: string;
  title: string;
  ts: number;
  dataUrl: string;
}

export type ControlShortcutId =
  | 'home'
  | 'switcher'
  | 'notifications'
  | 'gamebase'
  | 'downloads'
  | 'sound'
  | 'mic'
  | 'accessories'
  | 'captures'
  | 'profile'
  | 'power';

export const ALL_CONTROL_SHORTCUTS: ControlShortcutId[] = [
  'home',
  'switcher',
  'notifications',
  'gamebase',
  'downloads',
  'sound',
  'mic',
  'accessories',
  'captures',
  'profile',
  'power',
];

export interface AppSettings {
  fpsPriority: boolean;
  forceLandscape: boolean;
  hapticsOff: boolean;
  cap1080: boolean;
  dataSaver: boolean;
  qualityOverride: QualityPreference;
  thermalMode: ThermalMode;
  autoSaveMinutes: AutoSaveCadence;
  gyroSensitivity: number;
  gyroInvert: boolean;
  tiltSteer: boolean;
  padLayout: 'full' | 'left' | 'right';
  strictOled: boolean;
  bgDimming: number;
  largeText: boolean;
  highContrast: boolean;
  reducedMotionOverride: boolean;
  uiSounds: boolean;
  muteAudio: boolean;
  volumePct: number;
  micMuted: boolean;
  micLevelPct: number;
  pinnedShortcuts: ControlShortcutId[];
  welcomeWidgets: {
    storage: boolean;
    battery: boolean;
    network: boolean;
    device: boolean;
  };
  remap: RemapTable;
}

export const DEFAULT_REMAP: RemapTable = {
  up: 'ArrowUp',
  down: 'ArrowDown',
  left: 'ArrowLeft',
  right: 'ArrowRight',
  confirm: 'Enter',
  back: 'Escape',
  actionX: 'KeyX',
  actionY: 'KeyY',
};

export const DEFAULT_SETTINGS: AppSettings = {
  fpsPriority: false,
  forceLandscape: false,
  hapticsOff: false,
  cap1080: false,
  dataSaver: false,
  qualityOverride: 'auto',
  thermalMode: 'no-heat-1080',
  autoSaveMinutes: 5,
  gyroSensitivity: 1.2,
  gyroInvert: false,
  tiltSteer: false,
  padLayout: 'full',
  strictOled: false,
  bgDimming: 0.52,
  largeText: false,
  highContrast: false,
  reducedMotionOverride: false,
  uiSounds: true,
  muteAudio: false,
  volumePct: 80,
  micMuted: false,
  micLevelPct: 75,
  pinnedShortcuts: [...ALL_CONTROL_SHORTCUTS],
  welcomeWidgets: {
    storage: true,
    battery: true,
    network: true,
    device: true,
  },
  remap: { ...DEFAULT_REMAP },
};

const SETTINGS_KEY = 'axton.settings.v3';
const LAST_PLAYED_KEY = 'lastPlayed';
const RECENT_KEY = 'axton.recent.v1';
const FIRST_LOAD_KEY = 'axton.seenSlugs.v1';
const PLAYTIME_KEY = 'axton.playtime.v1';
const PROFILES_KEY = 'axton.profiles.v1';
const ACTIVE_PROFILE_KEY = 'axton.activeProfile.v1';
const WISHLIST_KEY = 'axton.wishlist.v1';
const RECENT_SEARCH_KEY = 'axton.recentSearches.v1';
const NOTIF_KEY = 'axton.notifications.v1';
const CAPTURES_KEY = 'axton.captures.v1';

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS, remap: { ...DEFAULT_REMAP } };
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      welcomeWidgets: { ...DEFAULT_SETTINGS.welcomeWidgets, ...(parsed.welcomeWidgets ?? {}) },
      remap: { ...DEFAULT_REMAP, ...(parsed.remap ?? {}) },
    };
  } catch {
    return { ...DEFAULT_SETTINGS, remap: { ...DEFAULT_REMAP } };
  }
}

export function saveSettings(settings: AppSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage quota errors
  }
}

export interface LastPlayedRecord {
  slug: string;
  timestamp: number;
}

export function getLastPlayed(): LastPlayedRecord | null {
  try {
    const raw = localStorage.getItem(LAST_PLAYED_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LastPlayedRecord;
    return parsed?.slug ? parsed : null;
  } catch {
    return null;
  }
}

export function setLastPlayed(slug: string): void {
  try {
    const record: LastPlayedRecord = { slug, timestamp: Date.now() };
    localStorage.setItem(LAST_PLAYED_KEY, JSON.stringify(record));
    const recent = getRecentSlugs().filter((s) => s !== slug);
    recent.unshift(slug);
    localStorage.setItem(RECENT_KEY, JSON.stringify(recent.slice(0, 12)));
  } catch {
    // ignore
  }
}

export function getRecentSlugs(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    if (!raw) return ['gta-v', 'nfs-most-wanted', 'tekken-5', 'taipei-rush'];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0
      ? parsed
      : ['gta-v', 'nfs-most-wanted', 'tekken-5', 'taipei-rush'];
  } catch {
    return ['gta-v', 'nfs-most-wanted', 'tekken-5', 'taipei-rush'];
  }
}

export function removeRecentSlug(slug: string): string[] {
  const next = getRecentSlugs().filter((s) => s !== slug);
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export function getSeenSlugs(): Set<string> {
  try {
    const raw = localStorage.getItem(FIRST_LOAD_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr) : new Set();
  } catch {
    return new Set();
  }
}

export function markSlugLoaded(slug: string): void {
  try {
    const seen = getSeenSlugs();
    seen.add(slug);
    localStorage.setItem(FIRST_LOAD_KEY, JSON.stringify(Array.from(seen)));
  } catch {
    // ignore
  }
}

export function getPlaytimeSeconds(slug: string): number {
  try {
    const raw = localStorage.getItem(PLAYTIME_KEY);
    if (!raw) return 0;
    const map = JSON.parse(raw) as Record<string, number>;
    return typeof map[slug] === 'number' ? map[slug] : 0;
  } catch {
    return 0;
  }
}

export function addPlaytimeSeconds(slug: string, deltaSec: number): number {
  try {
    const raw = localStorage.getItem(PLAYTIME_KEY);
    const map: Record<string, number> = raw ? (JSON.parse(raw) as Record<string, number>) : {};
    const next = (map[slug] ?? 0) + Math.max(0, Math.round(deltaSec));
    map[slug] = next;
    localStorage.setItem(PLAYTIME_KEY, JSON.stringify(map));
    return next;
  } catch {
    return 0;
  }
}

export function loadProfiles(): UserProfile[] {
  try {
    const raw = localStorage.getItem(PROFILES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as UserProfile[];
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    // ignore
  }
  return [
    { id: 'player-1', name: 'Player 1', initials: 'P1' },
    { id: 'guest', name: 'Guest', initials: 'G', isGuest: true },
  ];
}

export function saveProfiles(profiles: UserProfile[]): void {
  try {
    localStorage.setItem(PROFILES_KEY, JSON.stringify(profiles));
  } catch {
    // ignore
  }
}

export function getActiveProfileId(): string {
  try {
    return localStorage.getItem(ACTIVE_PROFILE_KEY) || 'player-1';
  } catch {
    return 'player-1';
  }
}

export function setActiveProfileId(id: string): void {
  try {
    localStorage.setItem(ACTIVE_PROFILE_KEY, id);
  } catch {
    // ignore
  }
}

export function loadWishlist(): string[] {
  try {
    const raw = localStorage.getItem(WISHLIST_KEY);
    const parsed = raw ? (JSON.parse(raw) as string[]) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function toggleWishlistSlug(slug: string): string[] {
  const cur = loadWishlist();
  const next = cur.includes(slug) ? cur.filter((s) => s !== slug) : [slug, ...cur];
  try {
    localStorage.setItem(WISHLIST_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export function loadRecentSearches(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_SEARCH_KEY);
    const parsed = raw ? (JSON.parse(raw) as string[]) : [];
    return Array.isArray(parsed) ? parsed : ['GTA V', 'DOOM', 'Tekken 5'];
  } catch {
    return ['GTA V', 'DOOM', 'Tekken 5'];
  }
}

export function pushRecentSearch(term: string): string[] {
  const t = term.trim();
  if (!t) return loadRecentSearches();
  const next = [t, ...loadRecentSearches().filter((x) => x.toLowerCase() !== t.toLowerCase())].slice(0, 8);
  try {
    localStorage.setItem(RECENT_SEARCH_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export function loadNotifications(): AppNotification[] {
  try {
    const raw = localStorage.getItem(NOTIF_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as AppNotification[];
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore
  }
  return [
    {
      id: 'welcome-1',
      title: 'AXTON Pure Black Console Ready',
      detail: 'Controller navigation, In-Built Chrome player, and 10-slot retro saves active.',
      ts: Date.now(),
      read: false,
    },
  ];
}

export function saveNotifications(items: AppNotification[]): void {
  try {
    localStorage.setItem(NOTIF_KEY, JSON.stringify(items.slice(0, 30)));
  } catch {
    // ignore
  }
}

export function loadCaptures(): MediaCapture[] {
  try {
    const raw = localStorage.getItem(CAPTURES_KEY);
    const parsed = raw ? (JSON.parse(raw) as MediaCapture[]) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCaptures(items: MediaCapture[]): void {
  try {
    localStorage.setItem(CAPTURES_KEY, JSON.stringify(items.slice(0, 16)));
  } catch {
    // ignore
  }
}
