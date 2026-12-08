import React, { useEffect, useState } from 'react';
import type { Game } from '../../data/catalog';
import type { MicStatus } from '../../lib/devices';
import type { UserProfile } from '../../lib/settings';
import { GamepadIcon, MicIcon, MicOffIcon, SearchIcon, SlidersIcon } from '../Icons';

export interface HardwareEventBanner {
  id: number;
  kind: 'gamepad-on' | 'gamepad-off' | 'mic-on' | 'mic-muted';
  title: string;
  subtitle: string;
}

const BOOT_STEPS = [
  'Initializing Pure Black Console Shell',
  'Scanning Bluetooth & USB Controllers',
  'Calibrating Microphone & Audio Engine',
  'Syncing Game Ports & IndexedDB Saves',
];

export const StartupBootScreen: React.FC<{
  gamepadCount: number;
  ramGb: number;
  catalogCount: number;
  reducedMotion?: boolean;
  onSkip: () => void;
}> = ({ gamepadCount, ramGb, catalogCount, reducedMotion, onSkip }) => {
  const [stepIdx, setStepIdx] = useState(0);
  const [pct, setPct] = useState(18);
  const [closing, setClosing] = useState(false);

  useEffect(() => {
    const scale = reducedMotion ? 0.35 : 1;
    const t1 = window.setTimeout(() => {
      setStepIdx(1);
      setPct(44);
    }, Math.round(320 * scale));
    const t2 = window.setTimeout(() => {
      setStepIdx(2);
      setPct(72);
    }, Math.round(680 * scale));
    const t3 = window.setTimeout(() => {
      setStepIdx(3);
      setPct(100);
    }, Math.round(1050 * scale));
    const tFade = window.setTimeout(() => setClosing(true), Math.round(1380 * scale));
    const tDone = window.setTimeout(onSkip, Math.round(1720 * scale));
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
      window.clearTimeout(tFade);
      window.clearTimeout(tDone);
    };
  }, [reducedMotion, onSkip]);

  return (
    <div
      className={`ps-startup ${closing ? 'is-closing' : ''}`}
      role="status"
      aria-label="Booting AXTON"
      onClick={() => {
        if (pct >= 40) onSkip();
      }}
    >
      <div className="ps-startup-stage">
        <div className="ps-boot-orbit" aria-hidden="true">
          <div className="ps-boot-ring ps-boot-ring--outer" />
          <div className="ps-boot-ring ps-boot-ring--inner" />
          <svg className="ps-boot-emblem" width="44" height="44" viewBox="0 0 48 48" fill="none">
            <polygon
              points="24,6 42,38 6,38"
              stroke="#FFFFFF"
              strokeWidth="2.5"
              strokeLinejoin="round"
            />
            <circle cx="24" cy="27" r="4.5" fill="#0070D1" />
          </svg>
        </div>

        <div className="ps-startup-word">AXTON</div>
        <div className="ps-boot-step">{BOOT_STEPS[stepIdx]}</div>

        <div className="ps-boot-bar-track" aria-hidden="true">
          <div className="ps-boot-bar-fill" style={{ width: `${pct}%` }} />
        </div>

        <div className="ps-boot-pills">
          <span className="ps-boot-pill is-ready">{ramGb} GB RAM</span>
          <span className={`ps-boot-pill ${stepIdx >= 1 ? 'is-ready' : ''}`}>
            {gamepadCount > 0 ? `${gamepadCount} Pad Connected` : 'Touch + Gamepad Ready'}
          </span>
          <span className={`ps-boot-pill ${stepIdx >= 2 ? 'is-ready' : ''}`}>Mic &amp; Audio Engine</span>
          <span className={`ps-boot-pill ${stepIdx >= 3 ? 'is-ready' : ''}`}>{catalogCount} Games</span>
        </div>
      </div>
    </div>
  );
};

export const HardwareBanner: React.FC<{ banner: HardwareEventBanner | null }> = ({ banner }) => {
  if (!banner) return null;
  const isGamepad = banner.kind === 'gamepad-on' || banner.kind === 'gamepad-off';
  const isActive = banner.kind === 'gamepad-on' || banner.kind === 'mic-on';
  return (
    <div
      key={banner.id}
      className={`ps-hw-banner ${isActive ? 'is-active' : 'is-muted'}`}
      role="status"
      aria-live="polite"
    >
      <div className="ps-hw-icon-wrap" aria-hidden="true">
        {isGamepad ? <GamepadIcon size={22} /> : isActive ? <MicIcon size={22} /> : <MicOffIcon size={22} />}
        {isActive && <span className="ps-hw-pulse" />}
      </div>
      <div className="ps-hw-text">
        <div className="ps-hw-title">{banner.title}</div>
        <div className="ps-hw-sub">{banner.subtitle}</div>
      </div>
      {banner.kind === 'mic-on' && (
        <div className="ps-eq-bars" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
      )}
    </div>
  );
};

export const GameLaunchOverlay: React.FC<{ game: Game | null; mirrorHost?: string }> = ({
  game,
  mirrorHost,
}) => {
  if (!game) return null;
  return (
    <div className="ps-launch-overlay" role="status" aria-live="polite">
      <img src={game.img} alt="" className="ps-launch-bg" />
      <div className="ps-launch-scrim" />
      <div className="ps-launch-card">
        <div className="ps-boot-orbit" style={{ width: 84, height: 84 }} aria-hidden="true">
          <div className="ps-boot-ring ps-boot-ring--outer" />
          <div className="ps-boot-ring ps-boot-ring--inner" />
        </div>
        <div className="ps-card-kicker">AXTON Game Engine</div>
        <h2 style={{ margin: 0, fontSize: 28, fontWeight: 500 }}>Starting {game.title}…</h2>
        <div className="ax-muted">
          {mirrorHost ? `Connecting in-app player (${mirrorHost})` : 'Preparing full-screen viewport'}
        </div>
      </div>
    </div>
  );
};

export const ProfileAvatar: React.FC<{ profile: UserProfile; size?: number }> = ({
  profile,
  size = 44,
}) => (
  <div
    className="ps-avatar"
    style={{ width: size, height: size, fontSize: Math.round(size * 0.34) }}
    aria-hidden="true"
  >
    {profile.initials}
  </div>
);

export const ProgressBar: React.FC<{ valuePct: number }> = ({ valuePct }) => (
  <div className="ps-progress" role="progressbar" aria-valuenow={valuePct} aria-valuemin={0} aria-valuemax={100}>
    <div className="ps-progress-fill" style={{ width: `${Math.max(0, Math.min(100, valuePct))}%` }} />
  </div>
);

export const EmptyState: React.FC<{ title: string; body: string; action?: React.ReactNode }> = ({
  title,
  body,
  action,
}) => (
  <div className="ax-card" style={{ maxWidth: 520 }}>
    <h3 className="ps-card-title">{title}</h3>
    <p className="ps-card-body">{body}</p>
    {action}
  </div>
);

export const LoadingSkeleton: React.FC<{ count?: number }> = ({ count = 4 }) => (
  <div className="ps-cover-grid" aria-busy="true">
    {Array.from({ length: count }).map((_, i) => (
      <div
        key={i}
        style={{
          height: 160,
          borderRadius: 12,
          background: '#101010',
          border: '1px solid rgba(255,255,255,0.08)',
        }}
      />
    ))}
  </div>
);

export const Toast: React.FC<{ message: string | null }> = ({ message }) => {
  if (!message) return null;
  return (
    <div className="ax-toast" role="status" aria-live="polite">
      {message}
    </div>
  );
};

export const Modal: React.FC<{
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}> = ({ title, onClose, children }) => (
  <div className="ps-modal-backdrop" role="dialog" aria-modal="true" aria-label={title}>
    <div className="ps-modal">
      <div className="ax-card-title">
        <span style={{ fontSize: 20 }}>{title}</span>
        <button
          type="button"
          className="ps-pill-btn"
          style={{ minHeight: 40, padding: '0 16px' }}
          data-ax-focus="true"
          data-ax-id="modal-close-btn"
          onClick={onClose}
        >
          Close (○)
        </button>
      </div>
      {children}
    </div>
  </div>
);

export const SelectDialog: React.FC<{
  title: string;
  description: string;
  primaryLabel: string;
  cancelLabel?: string;
  onPrimary: () => void;
  onCancel: () => void;
}> = ({ title, description, primaryLabel, cancelLabel = 'Cancel', onPrimary, onCancel }) => (
  <Modal title={title} onClose={onCancel}>
    <p className="ps-card-body">{description}</p>
    <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
      <button
        type="button"
        className="ps-pill-btn ps-pill-btn--primary"
        data-ax-focus="true"
        data-ax-id="dialog-primary-btn"
        onClick={onPrimary}
      >
        {primaryLabel}
      </button>
      <button
        type="button"
        className="ps-pill-btn"
        data-ax-focus="true"
        data-ax-id="dialog-cancel-btn"
        onClick={onCancel}
      >
        {cancelLabel}
      </button>
    </div>
  </Modal>
);

export const HeroBackground: React.FC<{
  imageUrl?: string;
  strictOled: boolean;
  dimming: number;
}> = ({ imageUrl, strictOled, dimming }) => {
  if (strictOled || !imageUrl) {
    return <div className="ps-hero-bg" aria-hidden="true" />;
  }
  return (
    <div className="ps-hero-bg" aria-hidden="true">
      <img
        className="ps-hero-bg-img"
        src={imageUrl}
        alt=""
        style={{ opacity: Math.max(0.15, Math.min(0.8, dimming)) }}
      />
      <div className="ps-hero-bg-scrim" />
    </div>
  );
};

interface TopNavigationProps {
  activeTopTab: 'games' | 'media';
  profile: UserProfile;
  focusedId: string | null;
  unreadCount: number;
  micStatus: MicStatus;
  gamepadCount: number;
  onFocusId: (id: string) => void;
  onSelectTopTab: (tab: 'games' | 'media') => void;
  onOpenSearch: () => void;
  onOpenSettings: () => void;
  onToggleMic: () => void;
  onOpenDevices: () => void;
  onOpenProfile: () => void;
  onOpenControlCenter: () => void;
}

export const TopNavigation: React.FC<TopNavigationProps> = ({
  activeTopTab,
  profile,
  focusedId,
  unreadCount,
  micStatus,
  gamepadCount,
  onFocusId,
  onSelectTopTab,
  onOpenSearch,
  onOpenSettings,
  onToggleMic,
  onOpenDevices,
  onOpenProfile,
  onOpenControlCenter,
}) => {
  const [clock, setClock] = useState(() =>
    new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  );

  useEffect(() => {
    const t = window.setInterval(() => {
      setClock(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    }, 15000);
    return () => window.clearInterval(t);
  }, []);

  return (
    <header className="ps-topbar">
      <div className="ps-topbar-left">
        <button
          type="button"
          className={`ps-tab-link ${activeTopTab === 'games' ? 'is-active' : ''} ${
            focusedId === 'top-games' ? 'is-focused' : ''
          }`}
          data-ax-focus="true"
          data-ax-id="top-games"
          onFocus={() => onFocusId('top-games')}
          onClick={() => onSelectTopTab('games')}
        >
          Games
        </button>

        <button
          type="button"
          className={`ps-tab-link ${activeTopTab === 'media' ? 'is-active' : ''} ${
            focusedId === 'top-media' ? 'is-focused' : ''
          }`}
          data-ax-focus="true"
          data-ax-id="top-media"
          onFocus={() => onFocusId('top-media')}
          onClick={() => onSelectTopTab('media')}
        >
          Media
        </button>
      </div>

      <div className="ps-topbar-right">
        {gamepadCount > 0 && (
          <button
            type="button"
            className={`ps-status-chip is-connected ${focusedId === 'top-pad' ? 'is-focused' : ''}`}
            aria-label={`${gamepadCount} controller connected`}
            title="Controllers & Devices"
            data-ax-focus="true"
            data-ax-id="top-pad"
            onFocus={() => onFocusId('top-pad')}
            onClick={onOpenDevices}
          >
            <GamepadIcon size={16} />
            <span>P{gamepadCount}</span>
          </button>
        )}

        <button
          type="button"
          className={`ps-icon-btn ${micStatus === 'live' ? 'is-live' : ''} ${
            focusedId === 'top-mic' ? 'is-focused' : ''
          }`}
          aria-label={micStatus === 'live' ? 'Mute microphone' : 'Connect or unmute microphone'}
          title={micStatus === 'live' ? 'Mic Live (tap to mute)' : 'Connect / Unmute Microphone'}
          data-ax-focus="true"
          data-ax-id="top-mic"
          onFocus={() => onFocusId('top-mic')}
          onClick={onToggleMic}
        >
          {micStatus === 'live' ? (
            <div className="ps-eq-bars" aria-hidden="true">
              <span />
              <span />
              <span />
            </div>
          ) : micStatus === 'muted' ? (
            <MicOffIcon size={18} />
          ) : (
            <MicIcon size={18} />
          )}
        </button>

        <button
          type="button"
          className={`ps-icon-btn ${focusedId === 'top-search' ? 'is-focused' : ''}`}
          aria-label="Search"
          title="Search (△)"
          data-ax-focus="true"
          data-ax-id="top-search"
          onFocus={() => onFocusId('top-search')}
          onClick={onOpenSearch}
        >
          <SearchIcon size={18} />
        </button>

        <button
          type="button"
          className={`ps-icon-btn ${focusedId === 'top-settings' ? 'is-focused' : ''}`}
          aria-label="Settings"
          title="Settings"
          data-ax-focus="true"
          data-ax-id="top-settings"
          onFocus={() => onFocusId('top-settings')}
          onClick={onOpenSettings}
        >
          <SlidersIcon size={18} />
        </button>

        <button
          type="button"
          className={`ps-icon-btn ${focusedId === 'top-cc' ? 'is-focused' : ''}`}
          aria-label="Control Center"
          title="Control Center (M)"
          data-ax-focus="true"
          data-ax-id="top-cc"
          onFocus={() => onFocusId('top-cc')}
          onClick={onOpenControlCenter}
          style={{ position: 'relative' }}
        >
          <span style={{ fontSize: 16 }}>≡</span>
          {unreadCount > 0 && (
            <span
              style={{
                position: 'absolute',
                top: 6,
                right: 6,
                width: 8,
                height: 8,
                borderRadius: 999,
                background: 'var(--ps-accent)',
              }}
            />
          )}
        </button>

        <button
          type="button"
          className={`ps-icon-btn ${focusedId === 'top-profile' ? 'is-focused' : ''}`}
          style={{ background: 'transparent', padding: 0 }}
          aria-label={`Profile ${profile.name}`}
          title={profile.name}
          data-ax-focus="true"
          data-ax-id="top-profile"
          onFocus={() => onFocusId('top-profile')}
          onClick={onOpenProfile}
        >
          <ProfileAvatar profile={profile} size={42} />
        </button>

        <span className="ps-clock" aria-label="System clock">
          {clock}
        </span>
      </div>
    </header>
  );
};

export const ButtonHints: React.FC<{ hints: Array<{ key: string; label: string }> }> = ({
  hints,
}) => (
  <footer className="ps-hints" aria-label="Controller hints">
    {hints.map((h) => (
      <span key={`${h.key}-${h.label}`} className="ps-hint-item">
        <span className="ps-hint-key">{h.key}</span>
        <span>{h.label}</span>
      </span>
    ))}
  </footer>
);

export const AppShell: React.FC<{
  className?: string;
  children: React.ReactNode;
}> = ({ className = '', children }) => <div className={`ps-shell ${className}`}>{children}</div>;

