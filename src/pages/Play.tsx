import React, { useEffect, useRef, useState } from 'react';
import {
  getGameMirrors,
  getSizedCoverUrl,
  getTileAccentBackdrop,
  type Game,
} from '../data/catalog';
import { gateGame, type Capabilities } from '../lib/capability';
import { getCachedMirror, getCachedProbe, resolveMirror } from '../lib/frameable';
import { openInAppWebView } from '../lib/network';
import {
  AdaptiveFrameMonitor,
  getEffectiveDpr,
  getMaxAllowedTier,
  getTierResolution,
  tierLabel,
  type QualityTier,
} from '../lib/quality';
import { AUTOSAVE_SLOT, writeSaveSlot } from '../lib/saves';
import { addPlaytimeSeconds, getPlaytimeSeconds, type AppSettings } from '../lib/settings';
import { MobileControls } from '../components/MobileControls';
import { SaveManagerModal } from '../components/SaveManagerModal';
import { ExternalIcon, SaveIcon } from '../components/Icons';

interface PlayProps {
  game: Game;
  online: boolean;
  capabilities: Capabilities;
  settings: AppSettings;
  qualityTier: QualityTier;
  onUpdateSettings: (next: AppSettings) => void;
  onTierChange: (tier: QualityTier, reason: 'drop' | 'headroom') => void;
  onExit: () => void;
  onNotify: (msg: string) => void;
}

type PlayerState = 'play' | 'blocked' | 'offline' | 'gpu-handoff';

const PHASES_BY_TYPE: Record<'embed' | 'emulator' | 'ruffle', string[]> = {
  emulator: [
    'Probing capability & quality tier',
    'Mounting sandboxed DOS/WASM core',
    'Connecting runtime stream',
    'Binding gamepad, audio & 10-slot saves',
  ],
  ruffle: [
    'Probing capability & quality tier',
    'Initializing Ruffle Flash sandbox',
    'Fetching SWF stage runtime',
    'Binding pointer & state storage',
  ],
  embed: [
    'Resolving active mirror',
    'Preparing isolated HTTPS sandbox',
    'Handshaking inline port player',
    'Syncing virtual stick & gyro bus',
  ],
};

function hasConnectedGamepad(): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') return false;
  return Array.from(navigator.getGamepads()).some((gp) => Boolean(gp && gp.connected));
}

export const Play: React.FC<PlayProps> = ({
  game,
  online,
  capabilities,
  settings,
  qualityTier,
  onUpdateSettings,
  onTierChange,
  onExit,
  onNotify,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const gate = gateGame(game, capabilities, online);
  const mirrors = getGameMirrors(game);

  const [activeMirror, setActiveMirror] = useState<string | null>(
    () => getCachedMirror(game.slug) ?? mirrors[0] ?? null
  );
  const [hudVisible, setHudVisible] = useState(true);
  const [playerState, setPlayerState] = useState<PlayerState>(() => {
    if (!online && !game.offline) return 'offline';
    if (gate.forceHandoff) return 'gpu-handoff';
    const cached = getCachedProbe(game.slug);
    if (cached === 'blocked') return 'blocked';
    if (cached === 'offline' && !game.offline) return 'offline';
    return 'play';
  });
  const [shimmerPhase, setShimmerPhase] = useState(true);
  const [phaseIdx, setPhaseIdx] = useState(0);
  const [progress, setProgress] = useState(14);
  const [frameReady, setFrameReady] = useState(false);
  const [retrySeq, setRetrySeq] = useState(0);
  const [showSaves, setShowSaves] = useState(false);
  const [showTouchPad, setShowTouchPad] = useState(
    () => capabilities.coarsePointer && !hasConnectedGamepad()
  );

  const openNativeInApp = (url?: string) => {
    if (!url) return;
    const launchedNative = openInAppWebView(url);
    if (!launchedNative) {
      onNotify('Opening in current AXTON view (native WebView active in APK)');
      window.location.assign(url);
    }
  };

  useEffect(() => {
    const onPadConnect = () => setShowTouchPad(false);
    const onPadDisconnect = () => {
      if (capabilities.coarsePointer && !hasConnectedGamepad()) {
        setShowTouchPad(true);
      }
    };
    window.addEventListener('gamepadconnected', onPadConnect);
    window.addEventListener('gamepaddisconnected', onPadDisconnect);
    return () => {
      window.removeEventListener('gamepadconnected', onPadConnect);
      window.removeEventListener('gamepaddisconnected', onPadDisconnect);
    };
  }, [capabilities.coarsePointer]);

  useEffect(() => {
    const shouldLockLandscape = capabilities.coarsePointer || settings.forceLandscape;
    const bridge = window.AxtonBridge;

    if (shouldLockLandscape) {
      bridge?.setFullscreen?.(true);
      bridge?.setOrientation?.('landscape');
      const el = containerRef.current;
      if (el && typeof el.requestFullscreen === 'function') {
        void el.requestFullscreen().catch(() => undefined);
      }
      const orient = screen.orientation as ScreenOrientation & {
        lock?: (o: string) => Promise<void>;
        unlock?: () => void;
      };
      if (orient && typeof orient.lock === 'function') {
        void orient.lock('landscape').catch(() => undefined);
      }
    }

    return () => {
      bridge?.setFullscreen?.(false);
      bridge?.setOrientation?.('unspecified');
      if (document.fullscreenElement && typeof document.exitFullscreen === 'function') {
        void document.exitFullscreen().catch(() => undefined);
      }
      const orient = screen.orientation as ScreenOrientation & { unlock?: () => void };
      try {
        orient?.unlock?.();
      } catch {
        // ignore
      }
    };
  }, [capabilities.coarsePointer, settings.forceLandscape]);

  useEffect(() => {
    if (playerState !== 'play' || game.embedType === 'handoff') return;
    const maxTier = getMaxAllowedTier(capabilities, settings);
    const locked =
      capabilities.lowRam ||
      capabilities.isTvHeuristic ||
      settings.qualityOverride !== 'auto';

    const monitor = new AdaptiveFrameMonitor(qualityTier, maxTier, locked, {
      onTierChange,
    });
    monitor.start();
    return () => monitor.stop();
  }, [playerState, game.embedType, capabilities, settings, qualityTier, onTierChange]);

  // Playtime + Autosave ONLY for retro/emulator ('state' saveType)
  useEffect(() => {
    if (playerState !== 'play') return;
    const playTimer = window.setInterval(() => {
      addPlaytimeSeconds(game.slug, 15);
    }, 15000);

    let autoTimer = 0;
    if (game.saveType === 'state' && settings.autoSaveMinutes > 0) {
      autoTimer = window.setInterval(() => {
        void writeSaveSlot({
          slug: game.slug,
          title: game.title,
          slot: AUTOSAVE_SLOT,
          label: 'Autosave',
          playtime: getPlaytimeSeconds(game.slug),
        }).then(() => {
          onNotify(`Autosaved ${game.title}`);
        });
      }, settings.autoSaveMinutes * 60 * 1000);
    }

    return () => {
      window.clearInterval(playTimer);
      if (autoTimer) window.clearInterval(autoTimer);
    };
  }, [playerState, game.slug, game.title, game.saveType, settings.autoSaveMinutes, onNotify]);

  useEffect(() => {
    let idleTimer = 0;
    const reveal = () => {
      setHudVisible(true);
      if (idleTimer) window.clearTimeout(idleTimer);
      idleTimer = window.setTimeout(() => {
        if (!showSaves) setHudVisible(false);
      }, 2000);
    };

    reveal();
    window.addEventListener('pointermove', reveal);
    window.addEventListener('pointerdown', reveal);
    window.addEventListener('keydown', reveal);

    return () => {
      if (idleTimer) window.clearTimeout(idleTimer);
      window.removeEventListener('pointermove', reveal);
      window.removeEventListener('pointerdown', reveal);
      window.removeEventListener('keydown', reveal);
    };
  }, [showSaves]);

  // Mirror resolution + 12s frame watchdog
  useEffect(() => {
    if (game.embedType === 'handoff' || gate.forceHandoff) return;

    if (!navigator.onLine && !game.offline) {
      setPlayerState('offline');
      return;
    }

    setPlayerState('play');
    setShimmerPhase(true);
    setFrameReady(false);
    setPhaseIdx(0);
    setProgress(16);

    let loaded = false;
    let cancelled = false;

    void resolveMirror(game.slug, mirrors, 5500).then((res) => {
      if (cancelled) return;
      if (res.status === 'offline' && !game.offline) {
        setPlayerState('offline');
        return;
      }
      if (res.url) {
        setActiveMirror(res.url);
      } else if (mirrors[0]) {
        // Fallback to primary mirror even if HEAD probe was rejected by host
        setActiveMirror(mirrors[0]);
      } else {
        setPlayerState('blocked');
      }
    });

    const tShimmer = window.setTimeout(() => setShimmerPhase(false), 320);
    const tP1 = window.setTimeout(() => {
      setPhaseIdx(1);
      setProgress(45);
    }, 450);
    const tP2 = window.setTimeout(() => {
      setPhaseIdx(2);
      setProgress(74);
    }, 950);
    const tP3 = window.setTimeout(() => {
      setPhaseIdx(3);
      setProgress(92);
    }, 1500);

    const watchdog = window.setTimeout(() => {
      if (!loaded) {
        if (!navigator.onLine && !game.offline) setPlayerState('offline');
        else setPlayerState('blocked');
      }
    }, 12000);

    (containerRef as React.MutableRefObject<HTMLDivElement | null> & { __markLoaded?: () => void }).__markLoaded =
      () => {
        loaded = true;
        window.clearTimeout(watchdog);
      };

    return () => {
      cancelled = true;
      window.clearTimeout(tShimmer);
      window.clearTimeout(tP1);
      window.clearTimeout(tP2);
      window.clearTimeout(tP3);
      window.clearTimeout(watchdog);
      if (iframeRef.current) {
        try {
          iframeRef.current.src = 'about:blank';
        } catch {
          // ignore
        }
      }
    };
  }, [game.slug, game.embedType, game.offline, gate.forceHandoff, retrySeq]);

  const coverArt = getSizedCoverUrl(game.fallbackImg ?? game.img, qualityTier, true);
  const fallbackUrl = activeMirror ?? game.handoffUrl ?? game.embedUrl;

  // ---------- State: Offline ----------
  if (playerState === 'offline') {
    return (
      <div ref={containerRef} className="ax-player" role="region" aria-label={game.title}>
        <header className="ax-player-hud">
          <button
            type="button"
            className="ax-btn"
            data-ax-focus="true"
            data-ax-id="player-back-btn"
            onClick={onExit}
          >
            ← Back (Esc / B)
          </button>
          <span className="ax-pill ax-pill--warn">Offline</span>
        </header>

        <div className="ax-blocked">
          <h2>Needs connection</h2>
          <p>
            <strong>{game.title}</strong> streams assets online. Offline-marked Retro titles and Mobile GTA-Likes remain available.
          </p>
          <button
            type="button"
            className="ax-btn ax-btn--primary"
            data-ax-focus="true"
            data-ax-id="offline-retry-btn"
            onClick={() => {
              if (!navigator.onLine) {
                onNotify('Still offline — reconnect to launch remote titles');
                return;
              }
              setPlayerState('play');
              setRetrySeq((s) => s + 1);
            }}
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  // ---------- State: Desktop-class GPU Handoff (4-6GB phone / no WebGPU on heavy AAA) ----------
  if (playerState === 'gpu-handoff') {
    return (
      <div ref={containerRef} className="ax-player" role="region" aria-label={game.title}>
        <header className="ax-player-hud">
          <button
            type="button"
            className="ax-btn"
            data-ax-focus="true"
            data-ax-id="player-back-btn"
            onClick={onExit}
          >
            ← Back (Esc / B)
          </button>
          <span className="ax-pill ax-pill--warn">Desktop-class GPU needed</span>
        </header>

        <div className="ax-handoff-panel">
          <div
            className="ax-hero-art"
            style={{
              minHeight: 200,
              backgroundImage: `url("${coverArt}"), ${getTileAccentBackdrop(game.slug)}`,
              backgroundSize: 'cover',
              backgroundPosition: 'center',
            }}
          />

          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <span className="ax-pill ax-pill--warn" style={{ alignSelf: 'flex-start' }}>
              Desktop-class GPU needed (8GB+ &amp; WebGPU)
            </span>
            <h1 style={{ margin: 0, fontSize: 26 }}>{game.title}</h1>
            <p className="ax-muted" style={{ margin: 0 }}>
              This WebGPU port uses ~1 GB VRAM and is not framed on 4–6 GB phones to avoid out-of-memory crashes. Launch directly in the dedicated app player or try Mobile GTA-Likes.
            </p>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 6 }}>
              <button
                type="button"
                className="ax-btn ax-btn--primary"
                data-ax-focus="true"
                data-ax-id="gpu-handoff-btn"
                onClick={() => openNativeInApp(fallbackUrl)}
              >
                <ExternalIcon />
                Open in App Player
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ---------- State: All Mirrors Blocked / DMCA Watchdog ----------
  if (playerState === 'blocked') {
    return (
      <div ref={containerRef} className="ax-player" role="region" aria-label={game.title}>
        <header className="ax-player-hud">
          <button
            type="button"
            className="ax-btn"
            data-ax-focus="true"
            data-ax-id="player-back-btn"
            onClick={onExit}
          >
            ← Back (Esc / B)
          </button>
          <span className="ax-pill ax-pill--warn">Port down — open in player</span>
        </header>

        <div className="ax-blocked">
          <h2>Frame blocked — launch in Built-in Chrome</h2>
          <p>
            This host blocks embedded frames or timed out in inline mode. Launch <strong>{game.title}</strong> directly inside AXTON&apos;s Built-in Chrome engine for full speed &amp; audio.
          </p>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 6 }}>
            <button
              type="button"
              className="ax-btn ax-btn--primary"
              data-ax-focus="true"
              data-ax-id="blocked-open-app-btn"
              onClick={() => openNativeInApp(fallbackUrl)}
            >
              <ExternalIcon />
              Open in Built-in Chrome
            </button>
            <button
              type="button"
              className="ax-btn"
              data-ax-focus="true"
              data-ax-id="blocked-retry-btn"
              onClick={() => {
                setPlayerState('play');
                setRetrySeq((s) => s + 1);
              }}
            >
              Retry Inline
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ---------- Branch: Handoff ----------
  if (game.embedType === 'handoff') {
    return (
      <div ref={containerRef} className="ax-player" role="region" aria-label={game.title}>
        <header className="ax-player-hud">
          <button
            type="button"
            className="ax-btn"
            data-ax-focus="true"
            data-ax-id="player-back-btn"
            onClick={onExit}
          >
            ← Back (Esc / B)
          </button>
          <span className="ax-pill ax-pill--accent">Runs in app player</span>
        </header>

        <div className="ax-handoff-panel">
          <div
            className="ax-hero-art"
            style={{
              minHeight: 200,
              backgroundImage: `url("${coverArt}"), ${getTileAccentBackdrop(game.slug)}`,
              backgroundSize: 'cover',
              backgroundPosition: 'center',
            }}
          />

          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <span className="ax-pill ax-pill--accent" style={{ alignSelf: 'flex-start' }}>
              Runs in app player
            </span>
            <h1 style={{ margin: 0, fontSize: 28 }}>{game.title}</h1>
            <p className="ax-muted" style={{ margin: 0 }}>
              Launches directly inside AXTON&apos;s native full-screen app player. Progress saves in the port itself.
            </p>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 6 }}>
              <button
                type="button"
                className="ax-btn ax-btn--primary"
                data-ax-focus="true"
                data-ax-id="handoff-open-btn"
                onClick={() => openNativeInApp(fallbackUrl)}
              >
                <ExternalIcon />
                Play in app player
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ---------- State: Play (One Active Sandboxed Iframe) ----------
  const phases = PHASES_BY_TYPE[game.embedType];
  const res = getTierResolution(qualityTier);
  const effectiveDpr = getEffectiveDpr(capabilities);
  const ringCircumference = 2 * Math.PI * 34;
  const ringOffset = ringCircumference * (1 - progress / 100);

  return (
    <div ref={containerRef} className="ax-player" role="region" aria-label={game.title}>
      <header className={`ax-player-hud ${hudVisible ? '' : 'ax-player-hud--hidden'}`}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="ax-btn"
            data-ax-focus="true"
            data-ax-id="player-back-btn"
            onClick={onExit}
          >
            ← Back (Esc / B)
          </button>
          <div>
            <div style={{ fontWeight: 800, fontSize: 15 }}>{game.title}</div>
            <div className="ax-muted" style={{ fontSize: 11 }}>
              {game.engineTag ?? game.embedType.toUpperCase()} • {tierLabel(qualityTier)} ({res.width}×{res.height} @ {effectiveDpr}x)
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          {game.saveType === 'state' ? (
            <button
              type="button"
              className="ax-btn"
              data-ax-focus="true"
              data-ax-id="player-saves-btn"
              onClick={() => setShowSaves(true)}
            >
              <SaveIcon />
              Saves (10 Slots)
            </button>
          ) : (
            <span className="ax-pill">Progress saves in the port itself</span>
          )}

          <button
            type="button"
            className="ax-btn"
            data-ax-focus="true"
            data-ax-id="player-touch-btn"
            onClick={() => setShowTouchPad((v) => !v)}
          >
            {showTouchPad ? 'Hide Pad' : 'Touch Pad'}
          </button>
          {fallbackUrl && (
            <button
              type="button"
              className="ax-btn"
              data-ax-focus="true"
              data-ax-id="player-ext-btn"
              onClick={() => openNativeInApp(fallbackUrl)}
            >
              <ExternalIcon />
              App Player
            </button>
          )}
        </div>
      </header>

      <div className="ax-player-stage">
        <div
          className="ax-player-frame-wrap"
          style={{
            backgroundImage: `url("${coverArt}"), ${getTileAccentBackdrop(game.slug)}`,
            backgroundSize: 'cover',
            backgroundPosition: 'center',
          }}
        >
          {activeMirror && (
            <iframe
              ref={iframeRef}
              key={`${game.slug}-${retrySeq}-${activeMirror}`}
              title={game.title}
              src={activeMirror}
              className="ax-player-iframe"
              loading="lazy"
              allow="gamepad;fullscreen;accelerometer;gyroscope;autoplay;clipboard-write;encrypted-media"
              sandbox="allow-scripts allow-same-origin allow-pointer-lock allow-orientation-lock allow-fullscreen allow-downloads allow-popups allow-forms allow-modals"
              referrerPolicy="no-referrer"
              onLoad={() => {
                (
                  containerRef as React.MutableRefObject<HTMLDivElement | null> & {
                    __markLoaded?: () => void;
                  }
                ).__markLoaded?.();
                setProgress(100);
                setFrameReady(true);
              }}
              onError={() => {
                setPlayerState(navigator.onLine || game.offline ? 'blocked' : 'offline');
              }}
            />
          )}

          {!frameReady && (
            <div className="ax-compile-overlay" aria-live="polite">
              {shimmerPhase ? (
                <>
                  <div className="ax-shimmer-bar" />
                  <div className="ax-muted">Warming {game.embedType} viewport…</div>
                </>
              ) : (
                <>
                  <svg className="ax-progress-ring" viewBox="0 0 80 80" aria-hidden="true">
                    <circle
                      cx="40"
                      cy="40"
                      r="34"
                      fill="none"
                      stroke="rgba(255,255,255,0.12)"
                      strokeWidth="6"
                    />
                    <circle
                      cx="40"
                      cy="40"
                      r="34"
                      fill="none"
                      stroke="#0070d1"
                      strokeWidth="6"
                      strokeLinecap="round"
                      strokeDasharray={ringCircumference}
                      strokeDashoffset={ringOffset}
                    />
                  </svg>
                  <div style={{ fontWeight: 700, fontSize: 16 }}>{phases[phaseIdx]}</div>
                  <div className="ax-muted">
                    {progress}% • {tierLabel(qualityTier)}
                  </div>
                </>
              )}
            </div>
          )}
        </div>

        {showTouchPad && (
          <MobileControls
            hapticsOff={settings.hapticsOff}
            remap={settings.remap}
            layout={settings.padLayout}
            gyroSensitivity={settings.gyroSensitivity}
            gyroInvert={settings.gyroInvert}
            tiltSteer={settings.tiltSteer}
            iframeRef={iframeRef}
            onChangeLayout={(padLayout) => onUpdateSettings({ ...settings, padLayout })}
            onChangeGyro={(patch) =>
              onUpdateSettings({
                ...settings,
                ...(patch.sensitivity !== undefined ? { gyroSensitivity: patch.sensitivity } : {}),
                ...(patch.invert !== undefined ? { gyroInvert: patch.invert } : {}),
                ...(patch.tiltSteer !== undefined ? { tiltSteer: patch.tiltSteer } : {}),
              })
            }
            onVirtualAction={(act) => {
              if (act === 'back') onExit();
            }}
          />
        )}
      </div>

      {showSaves && game.saveType === 'state' && (
        <SaveManagerModal
          game={game}
          onClose={() => setShowSaves(false)}
          onNotify={onNotify}
        />
      )}
    </div>
  );
};
