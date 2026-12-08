import React, { useEffect, useState } from 'react';
import type { Game } from '../../data/catalog';
import type { Capabilities } from '../../lib/capability';
import type { ConnectedGamepadInfo, MicStatus } from '../../lib/devices';
import type { NetworkTelemetry } from '../../lib/network';
import { getSavesStorageQuota } from '../../lib/saves';
import {
  type AppNotification,
  type AppSettings,
  type ControlShortcutId,
  type MediaCapture,
  type UserProfile,
} from '../../lib/settings';
import { GamepadIcon, MicIcon, MicOffIcon } from '../Icons';
import { ProgressBar } from './Ps5Primitives';

interface ControlCenterProps {
  settings: AppSettings;
  profile: UserProfile;
  capabilities: Capabilities;
  network: NetworkTelemetry;
  recentGames: Game[];
  notifications: AppNotification[];
  captures: MediaCapture[];
  initialPanel?: ControlShortcutId;
  gamepads: ConnectedGamepadInfo[];
  micStatus: MicStatus;
  micLevels: number[];
  focusedId: string | null;
  onFocusId: (id: string) => void;
  onUpdateSettings: (next: AppSettings) => void;
  onToggleMic: () => void;
  onConnectMic: () => void;
  onClose: () => void;
  onGoHome: () => void;
  onLaunchGame: (game: Game, focusId: string) => void;
  onRemoveRecent: (slug: string) => void;
  onClearNotifications: () => void;
  onMarkAllRead: () => void;
  onSwitchUserScreen: () => void;
  onCaptureScreen: () => void;
  onDeleteCapture: (id: string) => void;
  onOpenRetroSaves: () => void;
  onNotify: (msg: string) => void;
}

const SHORTCUT_LABELS: Record<ControlShortcutId, { label: string; icon: string }> = {
  home: { label: 'Home', icon: '⌂' },
  switcher: { label: 'Switcher', icon: '⧉' },
  notifications: { label: 'Alerts', icon: '🔔' },
  gamebase: { label: 'Game Base', icon: '👥' },
  downloads: { label: 'Storage', icon: '↓' },
  sound: { label: 'Sound', icon: '🔊' },
  mic: { label: 'Mic', icon: '🎙' },
  accessories: { label: 'Devices', icon: '🎮' },
  captures: { label: 'Captures', icon: '📷' },
  profile: { label: 'Profile', icon: '👤' },
  power: { label: 'Power', icon: '⏻' },
};

export const ControlCenter: React.FC<ControlCenterProps> = ({
  settings,
  profile,
  capabilities,
  network,
  recentGames,
  notifications,
  captures,
  initialPanel = 'switcher',
  gamepads,
  micStatus,
  micLevels,
  focusedId,
  onFocusId,
  onUpdateSettings,
  onToggleMic,
  onConnectMic,
  onClose,
  onGoHome,
  onLaunchGame,
  onRemoveRecent,
  onClearNotifications,
  onMarkAllRead,
  onSwitchUserScreen,
  onCaptureScreen,
  onDeleteCapture,
  onOpenRetroSaves,
  onNotify,
}) => {
  const [activePanel, setActivePanel] = useState<ControlShortcutId>(initialPanel);
  const [quota, setQuota] = useState({ usedBytes: 0, quotaBytes: 50 * 1024 * 1024, savesBytes: 0 });

  useEffect(() => {
    setActivePanel(initialPanel);
  }, [initialPanel]);

  useEffect(() => {
    void getSavesStorageQuota().then(setQuota);
  }, []);

  const unread = notifications.filter((n) => !n.read).length;
  const quotaPct = Math.min(100, Math.round((quota.usedBytes / Math.max(1, quota.quotaBytes)) * 100));

  return (
    <div className="ps-cc-backdrop" role="dialog" aria-modal="true" aria-label="Control Center">
      {/* Contextual Cards Above Dock */}
      <div className="ps-cc-cards">
        {activePanel === 'switcher' && (
          <div className="ax-card" style={{ gridColumn: '1 / -1' }}>
            <div className="ax-card-title">
              <span>Switcher — Recent Sessions</span>
              <span className="ax-muted">{recentGames.length} recent</span>
            </div>
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
              {recentGames.slice(0, 5).map((g) => (
                <div
                  key={g.slug}
                  style={{
                    background: 'var(--ps-elevated)',
                    borderRadius: 12,
                    padding: 12,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    minWidth: 240,
                  }}
                >
                  <img
                    src={g.img}
                    alt=""
                    style={{ width: 64, height: 36, objectFit: 'cover', borderRadius: 6 }}
                  />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {g.title}
                    </div>
                    <div className="ax-muted" style={{ fontSize: 11 }}>{g.genre}</div>
                  </div>
                  <button
                    type="button"
                    className="ps-pill-btn ps-pill-btn--primary"
                    style={{ minHeight: 36, padding: '0 12px', fontSize: 12 }}
                    onClick={() => {
                      onClose();
                      onLaunchGame(g, `cc-sw-${g.slug}`);
                    }}
                  >
                    Open
                  </button>
                  <button
                    type="button"
                    className="ps-pill-btn"
                    style={{ minHeight: 36, padding: '0 10px', fontSize: 12 }}
                    onClick={() => onRemoveRecent(g.slug)}
                  >
                    ✕
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {activePanel === 'notifications' && (
          <div className="ax-card" style={{ gridColumn: '1 / -1' }}>
            <div className="ax-card-title">
              <span>Notifications ({unread} unread)</span>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" className="ax-btn" onClick={onMarkAllRead}>Mark Read</button>
                <button type="button" className="ax-btn ax-btn--danger" onClick={onClearNotifications}>Clear</button>
              </div>
            </div>
            {notifications.length === 0 ? (
              <div className="ax-muted">No notifications.</div>
            ) : (
              notifications.slice(0, 6).map((n) => (
                <div key={n.id} className="ax-stepper-row">
                  <div>
                    <div style={{ fontWeight: 500 }}>{!n.read ? '• ' : ''}{n.title}</div>
                    <div className="ax-muted">{n.detail}</div>
                  </div>
                  <span className="ax-muted">{new Date(n.ts).toLocaleTimeString()}</span>
                </div>
              ))
            )}
          </div>
        )}

        {activePanel === 'gamebase' && (
          <div className="ax-card" style={{ gridColumn: '1 / -1' }}>
            <div className="ax-card-title">
              <span>Game Base &amp; Trophies</span>
              <span className="ax-chip">Local Shell</span>
            </div>
            <p className="ps-card-body">
              PSN Friends, Party Voice Chat, and Cloud Trophies require an official Sony PSN host integration and are intentionally not simulated here.
            </p>
          </div>
        )}

        {activePanel === 'downloads' && (
          <div className="ax-card" style={{ gridColumn: '1 / -1' }}>
            <div className="ax-card-title">
              <span>Storage &amp; Offline Retro Saves</span>
              <button type="button" className="ax-btn ax-btn--primary" onClick={onOpenRetroSaves}>
                Manage 10-Slot Saves
              </button>
            </div>
            <div className="ax-muted">
              Used {Math.round(quota.savesBytes / 1024)} KB saves ({quotaPct}% of browser quota) • Network {network.online ? `${network.effectiveType} (${network.rttMs}ms)` : 'Offline'}
            </div>
            <ProgressBar valuePct={Math.max(2, quotaPct)} />
          </div>
        )}

        {activePanel === 'sound' && (
          <div className="ax-card" style={{ gridColumn: '1 / -1' }}>
            <div className="ax-card-title"><span>Sound &amp; UI Audio</span></div>
            <div className="ax-stepper-row">
              <span>Master Audio Mute</span>
              <button
                type="button"
                className={`ax-btn ${settings.muteAudio ? 'ax-btn--primary' : ''}`}
                onClick={() => onUpdateSettings({ ...settings, muteAudio: !settings.muteAudio })}
              >
                {settings.muteAudio ? 'Muted' : 'Active'}
              </button>
            </div>
            <div className="ax-stepper-row">
              <span>Original Navigation Sounds</span>
              <button
                type="button"
                className={`ax-btn ${settings.uiSounds ? 'ax-btn--primary' : ''}`}
                onClick={() => onUpdateSettings({ ...settings, uiSounds: !settings.uiSounds })}
              >
                {settings.uiSounds ? 'ON' : 'OFF'}
              </button>
            </div>
            <div className="ax-stepper-row" style={{ borderBottom: 0 }}>
              <span>UI Sound Level ({settings.volumePct}%)</span>
              <input
                type="range"
                min={0}
                max={100}
                value={settings.volumePct}
                onChange={(e) => onUpdateSettings({ ...settings, volumePct: Number(e.target.value) })}
              />
            </div>
          </div>
        )}

        {activePanel === 'mic' && (
          <div className="ax-card" style={{ gridColumn: '1 / -1' }}>
            <div className="ax-card-title">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
                {micStatus === 'live' ? <MicIcon size={18} /> : <MicOffIcon size={18} />}
                Microphone ({micStatus.toUpperCase()})
              </span>
              <button type="button" className="ax-btn" onClick={onConnectMic}>
                {micStatus === 'live' || micStatus === 'muted' ? 'Recalibrate Mic' : 'Connect Mic'}
              </button>
            </div>
            <div className="ps-mic-meter-row">
              <div className="ps-mic-wave" aria-label="Live microphone level">
                {micLevels.map((lvl, idx) => (
                  <span
                    key={idx}
                    className={`ps-mic-bar ${micStatus === 'live' ? 'is-live' : ''}`}
                    style={{ height: `${Math.round(lvl * 100)}%` }}
                  />
                ))}
              </div>
              <button
                type="button"
                className={`ax-btn ${micStatus === 'live' ? 'ax-btn--primary' : micStatus === 'muted' ? 'ax-btn--danger' : ''}`}
                onClick={onToggleMic}
              >
                {micStatus === 'live' ? 'Mute Mic' : micStatus === 'muted' ? 'Unmute Mic' : 'Enable Live Mic'}
              </button>
            </div>
            <div className="ax-muted">
              {micStatus === 'denied'
                ? 'Microphone permission denied — allow Audio permission in Android Settings or retry Connect Mic.'
                : micStatus === 'unavailable'
                  ? 'Microphone input unavailable on this host.'
                  : 'Used for live audio level monitoring, Web Speech voice search, and browser game voice chat.'}
            </div>
          </div>
        )}

        {activePanel === 'accessories' && (
          <div className="ax-card" style={{ gridColumn: '1 / -1' }}>
            <div className="ax-card-title">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
                <GamepadIcon size={18} />
                Connected Controllers &amp; Devices
              </span>
              <button
                type="button"
                className="ax-btn"
                onClick={() => {
                  if (typeof navigator.vibrate === 'function') {
                    navigator.vibrate([25, 40, 55]);
                  }
                  const pad = navigator.getGamepads?.()[0] as
                    | (Gamepad & { vibrationActuator?: { playEffect?: (t: string, opts: Record<string, number>) => Promise<void> } })
                    | undefined;
                  void pad?.vibrationActuator?.playEffect?.('dual-rumble', {
                    duration: 180,
                    strongMagnitude: 0.7,
                    weakMagnitude: 0.4,
                  }).catch(() => undefined);
                  onNotify('Sent controller & haptic pulse');
                }}
              >
                Test Haptics
              </button>
            </div>
            <div className="ax-muted">
              Pointer: {capabilities.coarsePointer ? 'Touchscreen' : 'Mouse / Focus'} • Physical Gamepads: {gamepads.length}
            </div>
            {gamepads.length === 0 ? (
              <div className="ps-pad-empty">
                No physical Bluetooth/USB gamepad detected yet — pair a DualSense/Xbox controller or press any button on your controller to animate live input.
              </div>
            ) : (
              <div className="ps-pad-list">
                {gamepads.map((gp) => (
                  <div key={gp.index} className="ps-pad-card">
                    <div className="ps-pad-card-top">
                      <span className="ps-hw-dot" />
                      <strong>P{gp.index + 1}: {gp.shortName}</strong>
                      <span className="ax-chip">{gp.source === 'native' ? 'Wake via any btn' : 'Active'}</span>
                    </div>
                    <div className="ps-pad-telemetry">
                      <div className="ps-stick-mini" title="Left Stick">
                        <span
                          className="ps-stick-mini-dot"
                          style={{ transform: `translate(${gp.lx * 10}px, ${gp.ly * 10}px)` }}
                        />
                      </div>
                      <div className="ps-stick-mini" title="Right Stick">
                        <span
                          className="ps-stick-mini-dot"
                          style={{ transform: `translate(${gp.rx * 10}px, ${gp.ry * 10}px)` }}
                        />
                      </div>
                      <div className="ps-pad-buttons">
                        {gp.pressedLabels.length > 0 ? (
                          gp.pressedLabels.map((lbl) => (
                            <span key={lbl} className="ps-hint-key">{lbl}</span>
                          ))
                        ) : (
                          <span className="ax-muted">Press buttons to test</span>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {activePanel === 'captures' && (
          <div className="ax-card" style={{ gridColumn: '1 / -1' }}>
            <div className="ax-card-title">
              <span>Media Gallery &amp; Capture ({captures.length})</span>
              <button type="button" className="ax-btn ax-btn--primary" onClick={onCaptureScreen}>
                Capture UI Snapshot
              </button>
            </div>
            <div className="ax-muted">
              Note: Cross-origin game iframes restrict pixel readback by browser security; snapshots capture local AXTON frames/hubs.
            </div>
            {captures.length > 0 && (
              <div style={{ display: 'flex', gap: 10, overflowX: 'auto' }}>
                {captures.map((c) => (
                  <div key={c.id} style={{ flex: '0 0 180px', background: 'var(--ps-elevated)', borderRadius: 10, padding: 8 }}>
                    <img src={c.dataUrl} alt={c.title} style={{ width: '100%', height: 90, objectFit: 'cover', borderRadius: 6 }} />
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 6, fontSize: 11 }}>
                      <span>{c.title.slice(0, 14)}</span>
                      <button type="button" onClick={() => onDeleteCapture(c.id)} style={{ background: 'none', border: 0, color: '#ff6262', cursor: 'pointer' }}>
                        Del
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {activePanel === 'profile' && (
          <div className="ax-card" style={{ gridColumn: '1 / -1' }}>
            <div className="ax-card-title">
              <span>Profile — {profile.name}</span>
              <button type="button" className="ax-btn ax-btn--primary" onClick={onSwitchUserScreen}>
                Switch User
              </button>
            </div>
            <div className="ax-muted">
              Local profile active ({profile.isGuest ? 'Guest session' : 'Persistent local profile'}).
            </div>
          </div>
        )}

        {activePanel === 'power' && (
          <div className="ax-card" style={{ gridColumn: '1 / -1' }}>
            <div className="ax-card-title"><span>Power &amp; Session</span></div>
            <p className="ps-card-body">
              Host OS sleep/shutdown is controlled by Android/OS power buttons. You can exit AXTON cleanly or reload the console shell.
            </p>
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="ax-btn ax-btn--primary"
                onClick={() => {
                  const bridge = window.AxtonBridge as { exitApp?: () => void } | undefined;
                  if (typeof bridge?.exitApp === 'function') {
                    bridge.exitApp();
                  } else {
                    onNotify('Browser tab cannot force OS exit — close tab to exit');
                  }
                }}
              >
                Exit AXTON App
              </button>
              <button type="button" className="ax-btn" onClick={() => window.location.reload()}>
                Restart Shell
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Bottom Horizontal Shortcut Strip */}
      <nav className="ps-cc-dock" aria-label="Control Center Shortcuts">
        {settings.pinnedShortcuts.map((id) => {
          const item = SHORTCUT_LABELS[id];
          const fid = `cc-btn-${id}`;
          return (
            <button
              key={id}
              type="button"
              className={`ps-cc-shortcut ${activePanel === id ? 'is-active' : ''} ${
                focusedId === fid ? 'is-focused' : ''
              }`}
              data-ax-focus="true"
              data-ax-id={fid}
              onFocus={() => onFocusId(fid)}
              onClick={() => {
                if (id === 'home') {
                  onClose();
                  onGoHome();
                  return;
                }
                setActivePanel(id);
              }}
            >
              <span style={{ fontSize: 18 }}>{item.icon}</span>
              <span>{item.label}</span>
            </button>
          );
        })}
        <button
          type="button"
          className={`ps-cc-shortcut ${focusedId === 'cc-close' ? 'is-focused' : ''}`}
          data-ax-focus="true"
          data-ax-id="cc-close"
          onFocus={() => onFocusId('cc-close')}
          onClick={onClose}
        >
          <span style={{ fontSize: 18 }}>○</span>
          <span>Close</span>
        </button>
      </nav>
    </div>
  );
};

