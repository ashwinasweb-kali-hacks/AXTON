import { useCallback, useEffect, useRef, useState } from 'react';
import { catalog, type Game } from './data/catalog';
import { gateGame, getSyncCapabilities, probeCapabilities, type Capabilities } from './lib/capability';
import {
  MicController,
  shortGamepadName,
  snapshotGamepads,
  type ConnectedGamepadInfo,
  type MicStatus,
} from './lib/devices';
import { getCachedMirror } from './lib/frameable';
import { attachUnifiedInput, findNextFocusable } from './lib/input';
import { optimizeConnection, readConnectionInfo, scanNativeWifi, type NetworkTelemetry } from './lib/network';
import { computeBaseTier, tierLabel, type QualityTier } from './lib/quality';
import {
  getActiveProfileId,
  getLastPlayed,
  getRecentSlugs,
  loadCaptures,
  loadNotifications,
  loadProfiles,
  loadRecentSearches,
  loadSettings,
  loadWishlist,
  markSlugLoaded,
  pushRecentSearch,
  removeRecentSlug,
  saveCaptures,
  saveNotifications,
  saveProfiles,
  saveSettings,
  setActiveProfileId,
  setLastPlayed,
  toggleWishlistSlug,
  type AppNotification,
  type AppSettings,
  type ControlShortcutId,
  type MediaCapture,
  type UserProfile,
} from './lib/settings';
import { playBackTone, playConfirmTone, playNavTick } from './lib/sound';
import { SaveManagerModal } from './components/SaveManagerModal';
import { ControlCenter } from './components/ps5/ControlCenter';
import {
  AppShell,
  ButtonHints,
  GameLaunchOverlay,
  HardwareBanner,
  HeroBackground,
  StartupBootScreen,
  Toast,
  TopNavigation,
  type HardwareEventBanner,
} from './components/ps5/Ps5Primitives';
import {
  GameDetailsScreen,
  GameLibraryScreen,
  GamesHomeScreen,
  MediaHomeScreen,
  SearchScreen,
  SettingsScreen,
  StoreScreen,
  UserSelectionScreen,
} from './components/ps5/Ps5Screens';
import { Play } from './pages/Play';

type RouteScreen =
  | { name: 'games' }
  | { name: 'media' }
  | { name: 'users' }
  | { name: 'library' }
  | { name: 'store' }
  | { name: 'search' }
  | { name: 'settings' }
  | { name: 'details'; game: Game };

export function App() {
  const [showStartup, setShowStartup] = useState(true);
  const [screen, setScreen] = useState<RouteScreen>({ name: 'games' });
  const [controlCenterOpen, setControlCenterOpen] = useState(false);
  const [ccInitialPanel, setCcInitialPanel] = useState<ControlShortcutId>('switcher');
  const [savesModalGame, setSavesModalGame] = useState<Game | null>(null);
  const [launchingState, setLaunchingState] = useState<{ game: Game; mirrorHost?: string } | null>(null);
  const [gamepads, setGamepads] = useState<ConnectedGamepadInfo[]>(() => snapshotGamepads());
  const [micStatus, setMicStatus] = useState<MicStatus>('idle');
  const [micLevels, setMicLevels] = useState<number[]>([0.14, 0.14, 0.14, 0.14, 0.14]);
  const [hwBanner, setHwBanner] = useState<HardwareEventBanner | null>(null);
  const micCtrlRef = useRef<MicController | null>(null);
  const [online, setOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' || navigator.onLine !== false
  );
  const [batteryLow, setBatteryLow] = useState(false);
  const [capabilities, setCapabilities] = useState<Capabilities>(() => getSyncCapabilities());
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [profiles, setProfiles] = useState<UserProfile[]>(() => loadProfiles());
  const [activeProfileId, setActiveProfileState] = useState<string>(() => getActiveProfileId());
  const [recentSlugs, setRecentSlugs] = useState<string[]>(() => getRecentSlugs());
  const [selectedSlug, setSelectedSlug] = useState<string>(
    () => getLastPlayed()?.slug ?? catalog[0].slug
  );
  const [wishlist, setWishlist] = useState<string[]>(() => loadWishlist());
  const [recentSearches, setRecentSearches] = useState<string[]>(() => loadRecentSearches());
  const [notifications, setNotifications] = useState<AppNotification[]>(() => loadNotifications());
  const [captures, setCaptures] = useState<MediaCapture[]>(() => loadCaptures());
  const [activeGame, setActiveGame] = useState<Game | null>(null);
  const [focusedId, setFocusedId] = useState<string | null>(`rail-game-${getLastPlayed()?.slug ?? catalog[0].slug}`);
  const restoreFocusRef = useRef<string>(`rail-game-${getLastPlayed()?.slug ?? catalog[0].slug}`);
  const ccRestoreFocusRef = useRef<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [network, setNetwork] = useState<NetworkTelemetry>(() => {
    const base = readConnectionInfo();
    const wifi = scanNativeWifi();
    return {
      ...base,
      bridgeAvailable: wifi.available,
      wifiNetworks: wifi.networks,
      wifiScanNote: wifi.note,
    };
  });

  const [qualityTier, setQualityTier] = useState<QualityTier>(() =>
    computeBaseTier(
      getSyncCapabilities(),
      loadSettings(),
      undefined,
      undefined,
      readConnectionInfo().slowConnection,
      readConnectionInfo().highLatency,
      false
    )
  );

  const pushAlert = useCallback((title: string, detail: string) => {
    setNotifications((prev) => {
      const next: AppNotification[] = [
        { id: `n-${Date.now()}`, title, detail, ts: Date.now(), read: false },
        ...prev,
      ].slice(0, 30);
      saveNotifications(next);
      return next;
    });
  }, []);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  const showHardwareBanner = useCallback(
    (kind: HardwareEventBanner['kind'], title: string, subtitle: string) => {
      setHwBanner({ id: Date.now(), kind, title, subtitle });
    },
    []
  );

  useEffect(() => {
    if (!hwBanner) return;
    const t = window.setTimeout(() => setHwBanner(null), 3200);
    return () => window.clearTimeout(t);
  }, [hwBanner]);

  useEffect(() => {
    const ctrl = new MicController((status) => {
      setMicStatus(status);
    });
    micCtrlRef.current = ctrl;
    return () => {
      ctrl.dispose();
      micCtrlRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!controlCenterOpen || micStatus !== 'live') return;
    const t = window.setInterval(() => {
      if (micCtrlRef.current) {
        setMicLevels(micCtrlRef.current.readLevels(5));
      }
    }, 65);
    return () => window.clearInterval(t);
  }, [controlCenterOpen, micStatus]);

  useEffect(() => {
    const onPadConnect = (ev: GamepadEvent) => {
      setGamepads(snapshotGamepads());
      const name = shortGamepadName(ev.gamepad?.id || 'Wireless Controller');
      playConfirmTone(settings.uiSounds && !settings.muteAudio);
      showHardwareBanner('gamepad-on', `${name} Connected`, `Assigned Player ${ev.gamepad.index + 1}`);
      pushAlert('Controller Connected', name);
    };
    const onPadDisconnect = (ev: GamepadEvent) => {
      setGamepads(snapshotGamepads());
      const name = shortGamepadName(ev.gamepad?.id || 'Controller');
      playBackTone(settings.uiSounds && !settings.muteAudio);
      showHardwareBanner('gamepad-off', `${name} Disconnected`, 'Touch & keyboard remain active');
    };
    const w = window as Window & {
      __axtonOnNativeGamepad?: (kind: string, name: string) => void;
    };
    w.__axtonOnNativeGamepad = (kind: string, name: string) => {
      setGamepads(snapshotGamepads());
      const short = shortGamepadName(name || 'Controller');
      if (kind === 'connected') {
        playConfirmTone(settings.uiSounds && !settings.muteAudio);
        showHardwareBanner('gamepad-on', `${short} Connected`, 'Press any button to steer');
      } else if (kind === 'disconnected') {
        showHardwareBanner('gamepad-off', `${short} Disconnected`, 'Touch & keyboard active');
      }
    };

    window.addEventListener('gamepadconnected', onPadConnect);
    window.addEventListener('gamepaddisconnected', onPadDisconnect);
    return () => {
      delete w.__axtonOnNativeGamepad;
      window.removeEventListener('gamepadconnected', onPadConnect);
      window.removeEventListener('gamepaddisconnected', onPadDisconnect);
    };
  }, [pushAlert, settings.muteAudio, settings.uiSounds, showHardwareBanner]);

  useEffect(() => {
    if (!controlCenterOpen) return;
    const t = window.setInterval(() => {
      setGamepads(snapshotGamepads());
    }, 55);
    return () => window.clearInterval(t);
  }, [controlCenterOpen]);

  useEffect(() => {
    const clearLaunch = () => setLaunchingState(null);
    window.addEventListener('focus', clearLaunch);
    const onVis = () => {
      if (document.visibilityState === 'visible') clearLaunch();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.removeEventListener('focus', clearLaunch);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 2600);
    return () => window.clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    const nav = navigator as Navigator & {
      getBattery?: () => Promise<{ level: number; charging: boolean; addEventListener: (e: string, cb: () => void) => void }>;
    };
    if (typeof nav.getBattery !== 'function') return;
    void nav.getBattery().then((bat) => {
      const syncBat = () => setBatteryLow(!bat.charging && bat.level <= 0.2);
      syncBat();
      bat.addEventListener('levelchange', syncBat);
      bat.addEventListener('chargingchange', syncBat);
    });
  }, []);

  useEffect(() => {
    const goOnline = () => {
      setOnline(true);
      showToast('Network connected');
      pushAlert('Online', 'Connection restored');
    };
    const goOffline = () => {
      setOnline(false);
      showToast('Offline — cached titles only');
      pushAlert('Offline', 'Showing offline-capable titles');
    };
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, [showToast, pushAlert]);

  useEffect(() => {
    void probeCapabilities().then(setCapabilities);
  }, []);

  useEffect(() => {
    setQualityTier(
      computeBaseTier(
        capabilities,
        settings,
        undefined,
        undefined,
        network.slowConnection,
        network.highLatency,
        batteryLow
      )
    );
  }, [capabilities, settings, network.slowConnection, network.highLatency, batteryLow]);

  const handleUpdateSettings = (next: AppSettings) => {
    setSettings(next);
    saveSettings(next);
  };

  const handleToggleMic = useCallback(async () => {
    const ctrl = micCtrlRef.current;
    if (!ctrl) return;
    const cur = ctrl.getStatus();
    if (cur === 'live') {
      ctrl.setMuted(true);
      handleUpdateSettings({ ...settings, micMuted: true });
      showHardwareBanner('mic-muted', 'Microphone Muted', 'Audio input paused');
      return;
    }
    if (cur === 'muted') {
      ctrl.setMuted(false);
      handleUpdateSettings({ ...settings, micMuted: false });
      showHardwareBanner('mic-on', 'Microphone Live', 'Capturing audio input');
      return;
    }
    const ok = await ctrl.connect(false);
    if (ok) {
      handleUpdateSettings({ ...settings, micMuted: false });
      showHardwareBanner('mic-on', 'Microphone Connected', 'Audio input live & ready');
    } else {
      showToast('Allow Microphone permission to enable voice & chat');
    }
  }, [settings, showHardwareBanner, showToast]);

  const handleConnectMic = useCallback(async () => {
    const ctrl = micCtrlRef.current;
    if (!ctrl) return;
    const ok = await ctrl.connect(false);
    if (ok) {
      handleUpdateSettings({ ...settings, micMuted: false });
      showHardwareBanner('mic-on', 'Microphone Connected', 'Level meter calibrated');
    } else {
      showToast('Microphone permission denied or absent');
    }
  }, [settings, showHardwareBanner, showToast]);

  const handleLaunchGame = useCallback(
    (game: Game, focusId: string, explicitMirror?: string) => {
      const gate = gateGame(game, capabilities, online);
      if (!gate.allowed) {
        showToast(gate.reason ?? 'Unavailable on this device');
        return;
      }

      playConfirmTone(settings.uiSounds && !settings.muteAudio);
      restoreFocusRef.current = focusId;
      setSelectedSlug(game.slug);
      setLastPlayed(game.slug);
      markSlugLoaded(game.slug);
      setRecentSlugs(getRecentSlugs());

      const targetUrl = explicitMirror || getCachedMirror(game.slug) || game.handoffUrl || game.embedUrl;
      if (
        typeof window.AxtonBridge?.openInApp === 'function' &&
        Boolean(targetUrl)
      ) {
        let host = '';
        try {
          host = new URL(targetUrl!).hostname;
        } catch {
          host = '';
        }
        setLaunchingState({ game, mirrorHost: host });
        window.setTimeout(() => {
          window.AxtonBridge?.openInApp?.(targetUrl!);
          window.setTimeout(() => setLaunchingState(null), 1600);
        }, 280);
        return;
      }

      setActiveGame(game);
      setFocusedId('player-back-btn');
    },
    [capabilities, online, settings.uiSounds, settings.muteAudio, showToast]
  );

  const handleExitPlayer = useCallback(() => {
    playBackTone(settings.uiSounds && !settings.muteAudio);
    const restoreId = restoreFocusRef.current || `rail-game-${selectedSlug}`;
    setActiveGame(null);
    setFocusedId(restoreId);
    window.requestAnimationFrame(() => {
      const el = document.querySelector<HTMLElement>(`[data-ax-id="${CSS.escape(restoreId)}"]`);
      el?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
  }, [selectedSlug, settings.uiSounds, settings.muteAudio]);

  const handleOptimizeWifi = useCallback(() => {
    const res = optimizeConnection(qualityTier);
    setNetwork(res.telemetry);
    if (res.downscaled) setQualityTier(res.recommendedTier);
    showToast(res.summary);
  }, [qualityTier, showToast]);

  const handleTierChange = useCallback(
    (newTier: QualityTier, reason: 'drop' | 'headroom') => {
      setQualityTier(newTier);
      if (reason === 'drop') {
        showToast(`Reduced quality to ${tierLabel(newTier)}`);
        pushAlert('Quality Adjusted', `Stepped down to ${tierLabel(newTier)} for smooth 60fps`);
      }
    },
    [showToast, pushAlert]
  );

  const openControlCenter = useCallback(
    (panel: ControlShortcutId = 'switcher') => {
      setControlCenterOpen((wasOpen) => {
        if (!wasOpen) {
          setCcInitialPanel(panel);
          ccRestoreFocusRef.current = focusedId;
          setFocusedId(`cc-btn-${panel}`);
        } else if (ccRestoreFocusRef.current) {
          setFocusedId(ccRestoreFocusRef.current);
        }
        return !wasOpen;
      });
    },
    [focusedId]
  );

  const dismissControlCenter = useCallback(() => {
    setControlCenterOpen(false);
    if (ccRestoreFocusRef.current) {
      setFocusedId(ccRestoreFocusRef.current);
    }
  }, []);

  const handleCaptureScreen = useCallback(() => {
    const g = catalog.find((x) => x.slug === selectedSlug) ?? catalog[0];
    const canvas = document.createElement('canvas');
    canvas.width = 480;
    canvas.height = 270;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, 480, 270);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.strokeRect(8, 8, 464, 254);
      ctx.fillStyle = '#ffffff';
      ctx.font = '600 22px system-ui, sans-serif';
      ctx.fillText(g.title, 28, 120);
      ctx.fillStyle = '#b5b5b5';
      ctx.font = '14px system-ui, sans-serif';
      ctx.fillText(`AXTON Capture • ${new Date().toLocaleString()}`, 28, 155);
    }
    const next: MediaCapture[] = [
      { id: `cap-${Date.now()}`, title: g.title, ts: Date.now(), dataUrl: canvas.toDataURL('image/png') },
      ...captures,
    ].slice(0, 16);
    setCaptures(next);
    saveCaptures(next);
    showToast(`Captured ${g.title} snapshot`);
  }, [selectedSlug, captures, showToast]);

  // Unified Controller + Keyboard Input
  const remapRef = useRef(settings.remap);
  remapRef.current = settings.remap;
  const pausedRef = useRef(false);
  const focusedIdRef = useRef(focusedId);
  focusedIdRef.current = focusedId;
  const activeGameRef = useRef(activeGame);
  activeGameRef.current = activeGame;
  const screenRef = useRef(screen);
  screenRef.current = screen;
  const ccOpenRef = useRef(controlCenterOpen);
  ccOpenRef.current = controlCenterOpen;

  useEffect(() => {
    return attachUnifiedInput(remapRef, pausedRef, {
      onAnyInput: () => undefined,
      onMove: (dir) => {
        const currentEl = focusedIdRef.current
          ? document.querySelector<HTMLElement>(`[data-ax-id="${CSS.escape(focusedIdRef.current)}"]`)
          : null;
        const next = findNextFocusable(currentEl, dir);
        if (next) {
          const nextId = next.getAttribute('data-ax-id');
          if (nextId) {
            playNavTick(settings.uiSounds && !settings.muteAudio);
            setFocusedId(nextId);
            next.scrollIntoView({ block: 'nearest', inline: 'nearest' });
          }
        }
      },
      onConfirm: () => {
        if (!focusedIdRef.current) return;
        const el = document.querySelector<HTMLElement>(
          `[data-ax-id="${CSS.escape(focusedIdRef.current)}"]`
        );
        el?.click();
      },
      onBack: () => {
        playBackTone(settings.uiSounds && !settings.muteAudio);
        if (savesModalGame) {
          setSavesModalGame(null);
          return;
        }
        if (ccOpenRef.current) {
          dismissControlCenter();
          return;
        }
        if (activeGameRef.current) {
          handleExitPlayer();
          return;
        }
        if (screenRef.current.name !== 'games') {
          setScreen({ name: 'games' });
          setFocusedId(restoreFocusRef.current || `rail-game-${selectedSlug}`);
        }
      },
      onTabPrev: () => {
        if (!activeGameRef.current && !ccOpenRef.current) {
          setScreen({ name: 'games' });
          setFocusedId('top-games');
        }
      },
      onTabNext: () => {
        if (!activeGameRef.current && !ccOpenRef.current) {
          setScreen({ name: 'media' });
          setFocusedId('top-media');
        }
      },
      onSearchTriangle: () => {
        if (!activeGameRef.current) {
          setControlCenterOpen(false);
          setScreen({ name: 'search' });
          setFocusedId('srch-back');
        }
      },
      onOptions: () => {
        const cur = catalog.find((g) => g.slug === selectedSlug);
        if (cur && !activeGameRef.current) {
          setScreen({ name: 'details', game: cur });
          setFocusedId('det-play');
        }
      },
      onControlCenter: openControlCenter,
    });
  }, [
    handleExitPlayer,
    dismissControlCenter,
    openControlCenter,
    savesModalGame,
    selectedSlug,
    settings.uiSounds,
    settings.muteAudio,
  ]);

  const lastBackExitAttemptRef = useRef(0);

  useEffect(() => {
    const win = window as Window & { __axtonHandleBack?: () => string };
    win.__axtonHandleBack = () => {
      if (savesModalGame) {
        setSavesModalGame(null);
        return 'handled';
      }
      if (controlCenterOpen) {
        dismissControlCenter();
        return 'handled';
      }
      if (activeGameRef.current) {
        handleExitPlayer();
        return 'handled';
      }
      if (screenRef.current.name !== 'games') {
        setScreen({ name: 'games' });
        setFocusedId(restoreFocusRef.current || `rail-game-${selectedSlug}`);
        return 'handled';
      }
      const now = Date.now();
      if (now - lastBackExitAttemptRef.current > 2200) {
        lastBackExitAttemptRef.current = now;
        showToast('Press Back again to exit AXTON');
        return 'handled';
      }
      return 'exit';
    };
    return () => {
      delete win.__axtonHandleBack;
    };
  }, [handleExitPlayer, dismissControlCenter, controlCenterOpen, savesModalGame, selectedSlug, showToast]);

  const activeProfile = profiles.find((p) => p.id === activeProfileId) ?? profiles[0];
  const selectedGame = catalog.find((g) => g.slug === selectedSlug) ?? catalog[0];
  const recentGames = recentSlugs
    .map((slug) => catalog.find((g) => g.slug === slug))
    .filter((g): g is Game => Boolean(g));
  const unreadCount = notifications.filter((n) => !n.read).length;

  const shellClasses = [
    settings.reducedMotionOverride || capabilities.reducedMotion ? 'ps-reduced-motion' : '',
    settings.highContrast ? 'ps-high-contrast' : '',
    settings.largeText ? 'ps-text-lg' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const heroArtUrl =
    screen.name === 'details'
      ? screen.game.img
      : screen.name === 'games'
        ? selectedGame.img
        : undefined;

  return (
    <>
      {showStartup && (
        <StartupBootScreen
          gamepadCount={gamepads.length}
          ramGb={capabilities.deviceMemory}
          catalogCount={catalog.length}
          reducedMotion={settings.reducedMotionOverride || capabilities.reducedMotion}
          onSkip={() => setShowStartup(false)}
        />
      )}

      <AppShell className={shellClasses}>
        <HeroBackground
          imageUrl={heroArtUrl}
          strictOled={settings.strictOled}
          dimming={settings.bgDimming}
        />

        {!activeGame && (
          <TopNavigation
            activeTopTab={screen.name === 'media' ? 'media' : 'games'}
            profile={activeProfile}
            focusedId={focusedId}
            unreadCount={unreadCount}
            micStatus={micStatus}
            gamepadCount={gamepads.length}
            onFocusId={setFocusedId}
            onSelectTopTab={(t) => {
              setScreen(t === 'games' ? { name: 'games' } : { name: 'media' });
              setFocusedId(t === 'games' ? `rail-game-${selectedSlug}` : 'media-youtube');
            }}
            onOpenSearch={() => {
              restoreFocusRef.current = focusedId || `rail-game-${selectedSlug}`;
              setScreen({ name: 'search' });
              setFocusedId('srch-back');
            }}
            onOpenSettings={() => {
              restoreFocusRef.current = focusedId || `rail-game-${selectedSlug}`;
              setScreen({ name: 'settings' });
              setFocusedId('set-cat-theme');
            }}
            onToggleMic={() => void handleToggleMic()}
            onOpenDevices={() => openControlCenter('accessories')}
            onOpenProfile={() => {
              restoreFocusRef.current = focusedId || `rail-game-${selectedSlug}`;
              setScreen({ name: 'users' });
              setFocusedId(`user-card-${activeProfile.id}`);
            }}
            onOpenControlCenter={() => openControlCenter('switcher')}
          />
        )}

        {!online && (
          <div className="ax-offline-banner" role="status" style={{ position: 'relative', zIndex: 10, marginBottom: 14, borderRadius: 10 }}>
            Offline — cached retro titles remain playable.
          </div>
        )}

        <main className="ps-stage">
          {!activeGame && screen.name === 'games' && (
            <GamesHomeScreen
              games={catalog}
              selectedSlug={selectedSlug}
              online={online}
              capabilities={capabilities}
              settings={settings}
              qualityTier={qualityTier}
              network={network}
              focusedId={focusedId}
              onFocusId={setFocusedId}
              onSelectGame={setSelectedSlug}
              onPlayGame={handleLaunchGame}
              onOpenStore={() => {
                setScreen({ name: 'store' });
                setFocusedId('store-back');
              }}
              onOpenLibrary={() => {
                setScreen({ name: 'library' });
                setFocusedId('lib-tab-all');
              }}
              onOpenDetails={(g) => {
                setScreen({ name: 'details', game: g });
                setFocusedId('det-play');
              }}
              onOpenRetroSaves={(g) => setSavesModalGame(g)}
              onUpdateSettings={handleUpdateSettings}
            />
          )}

          {!activeGame && screen.name === 'media' && (
            <MediaHomeScreen
              focusedId={focusedId}
              onFocusId={setFocusedId}
              onOpenCaptures={() => {
                setControlCenterOpen(true);
                setFocusedId('cc-btn-captures');
              }}
              onNotify={showToast}
            />
          )}

          {!activeGame && screen.name === 'users' && (
            <UserSelectionScreen
              profiles={profiles}
              activeId={activeProfile.id}
              focusedId={focusedId}
              onFocusId={setFocusedId}
              onSelectProfile={(id) => {
                setActiveProfileId(id);
                setActiveProfileState(id);
                setScreen({ name: 'games' });
                setFocusedId(`rail-game-${selectedSlug}`);
                showToast(`Signed in as ${profiles.find((p) => p.id === id)?.name}`);
              }}
              onAddUser={(name) => {
                const initials = name
                  .split(/\s+/)
                  .slice(0, 2)
                  .map((w) => w[0]?.toUpperCase() ?? '')
                  .join('');
                const nextProfile: UserProfile = {
                  id: `user-${Date.now()}`,
                  name,
                  initials: initials || 'U',
                };
                const nextList = [...profiles, nextProfile];
                setProfiles(nextList);
                saveProfiles(nextList);
                setActiveProfileId(nextProfile.id);
                setActiveProfileState(nextProfile.id);
                setScreen({ name: 'games' });
              }}
            />
          )}

          {!activeGame && screen.name === 'library' && (
            <GameLibraryScreen
              games={catalog}
              online={online}
              capabilities={capabilities}
              qualityTier={qualityTier}
              focusedId={focusedId}
              onFocusId={setFocusedId}
              onSelectDetails={(g) => {
                setScreen({ name: 'details', game: g });
                setFocusedId('det-play');
              }}
            />
          )}

          {!activeGame && screen.name === 'details' && (
            <GameDetailsScreen
              game={screen.game}
              online={online}
              capabilities={capabilities}
              wishlisted={wishlist.includes(screen.game.slug)}
              focusedId={focusedId}
              onFocusId={setFocusedId}
              onPlay={(g, mirrorUrl) => handleLaunchGame(g, 'det-play', mirrorUrl)}
              onToggleWishlist={(slug) => setWishlist(toggleWishlistSlug(slug))}
              onOpenRetroSaves={(g) => setSavesModalGame(g)}
              onBack={() => {
                setScreen({ name: 'games' });
                setFocusedId(`rail-game-${screen.game.slug}`);
              }}
            />
          )}

          {!activeGame && screen.name === 'store' && (
            <StoreScreen
              games={catalog}
              wishlist={wishlist}
              focusedId={focusedId}
              onFocusId={setFocusedId}
              onOpenDetails={(g) => {
                setScreen({ name: 'details', game: g });
                setFocusedId('det-play');
              }}
              onBack={() => {
                setScreen({ name: 'games' });
                setFocusedId('rail-store');
              }}
            />
          )}

          {!activeGame && screen.name === 'search' && (
            <SearchScreen
              games={catalog}
              recentSearches={recentSearches}
              focusedId={focusedId}
              onFocusId={setFocusedId}
              onCommitSearch={(q) => setRecentSearches(pushRecentSearch(q))}
              onOpenDetails={(g) => {
                setScreen({ name: 'details', game: g });
                setFocusedId('det-play');
              }}
              onNotify={showToast}
              onBack={() => {
                setScreen({ name: 'games' });
                setFocusedId(`rail-game-${selectedSlug}`);
              }}
            />
          )}

          {!activeGame && screen.name === 'settings' && (
            <SettingsScreen
              settings={settings}
              capabilities={capabilities}
              qualityTier={qualityTier}
              network={network}
              gamepads={gamepads}
              micStatus={micStatus}
              focusedId={focusedId}
              onFocusId={setFocusedId}
              onUpdateSettings={handleUpdateSettings}
              onOptimizeWifi={handleOptimizeWifi}
              onOpenUserSelect={() => {
                setScreen({ name: 'users' });
                setFocusedId(`user-card-${activeProfile.id}`);
              }}
              onOpenSavesModal={() =>
                setSavesModalGame(catalog.find((g) => g.saveType === 'state') ?? catalog[0])
              }
              onBack={() => {
                setScreen({ name: 'games' });
                setFocusedId(`rail-game-${selectedSlug}`);
              }}
              onNotify={showToast}
            />
          )}
        </main>

        {!activeGame && (
          <ButtonHints
            hints={[
              { key: '✕ / Enter', label: 'Select' },
              { key: '○ / Esc', label: 'Back' },
              { key: '△', label: 'Search' },
              { key: 'L1 / R1', label: 'Games / Media' },
              { key: '≡ / M', label: 'Control Center' },
            ]}
          />
        )}

        {controlCenterOpen && (
          <ControlCenter
            settings={settings}
            profile={activeProfile}
            capabilities={capabilities}
            network={network}
            recentGames={recentGames}
            notifications={notifications}
            captures={captures}
            initialPanel={ccInitialPanel}
            gamepads={gamepads}
            micStatus={micStatus}
            micLevels={micLevels}
            focusedId={focusedId}
            onFocusId={setFocusedId}
            onUpdateSettings={handleUpdateSettings}
            onToggleMic={() => void handleToggleMic()}
            onConnectMic={() => void handleConnectMic()}
            onClose={dismissControlCenter}
            onGoHome={() => {
              setScreen({ name: 'games' });
              setFocusedId(`rail-game-${selectedSlug}`);
            }}
            onLaunchGame={handleLaunchGame}
            onRemoveRecent={(slug) => setRecentSlugs(removeRecentSlug(slug))}
            onClearNotifications={() => {
              setNotifications([]);
              saveNotifications([]);
            }}
            onMarkAllRead={() => {
              const next = notifications.map((n) => ({ ...n, read: true }));
              setNotifications(next);
              saveNotifications(next);
            }}
            onSwitchUserScreen={() => {
              dismissControlCenter();
              setScreen({ name: 'users' });
            }}
            onCaptureScreen={handleCaptureScreen}
            onDeleteCapture={(id) => {
              const next = captures.filter((c) => c.id !== id);
              setCaptures(next);
              saveCaptures(next);
            }}
            onOpenRetroSaves={() => {
              dismissControlCenter();
              setSavesModalGame(catalog.find((g) => g.saveType === 'state') ?? catalog[0]);
            }}
            onNotify={showToast}
          />
        )}

        {activeGame && (
          <Play
            game={activeGame}
            online={online}
            capabilities={capabilities}
            settings={settings}
            qualityTier={qualityTier}
            onUpdateSettings={handleUpdateSettings}
            onTierChange={handleTierChange}
            onExit={handleExitPlayer}
            onNotify={showToast}
          />
        )}

        {savesModalGame && (
          <SaveManagerModal
            game={savesModalGame}
            onClose={() => setSavesModalGame(null)}
            onNotify={showToast}
          />
        )}

        {launchingState && (
          <GameLaunchOverlay game={launchingState.game} mirrorHost={launchingState.mirrorHost} />
        )}

        <HardwareBanner banner={hwBanner} />

        <Toast message={toast} />
      </AppShell>
    </>
  );
}

export default App;
