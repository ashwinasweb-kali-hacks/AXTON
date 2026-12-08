import React, { useState } from 'react';
import { LibraryGridIcon, MicIcon, StoreBagIcon } from '../Icons';
import { getGameMirrors, getSizedCoverUrl, type Game } from '../../data/catalog';
import { gateGame, type Capabilities } from '../../lib/capability';
import { getCachedMirror } from '../../lib/frameable';
import { startVoiceSearch, type ConnectedGamepadInfo, type MicStatus } from '../../lib/devices';
import { openInAppWebView, type NetworkTelemetry } from '../../lib/network';
import { tierLabel, type QualityPreference, type QualityTier } from '../../lib/quality';
import {
  ALL_CONTROL_SHORTCUTS,
  DEFAULT_REMAP,
  type ActionName,
  type AppSettings,
  type AutoSaveCadence,
  type ControlShortcutId,
  type UserProfile,
} from '../../lib/settings';
import { ProfileAvatar } from './Ps5Primitives';
import { VirtualKeyboard } from './VirtualKeyboard';

/* ============================================================================
   1. USER SELECTION SCREEN
============================================================================ */
export const UserSelectionScreen: React.FC<{
  profiles: UserProfile[];
  activeId: string;
  focusedId: string | null;
  onFocusId: (id: string) => void;
  onSelectProfile: (id: string) => void;
  onAddUser: (name: string) => void;
}> = ({ profiles, activeId, focusedId, onFocusId, onSelectProfile, onAddUser }) => {
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState('');

  return (
    <div style={{ minHeight: '80vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 32 }}>
      <h1 style={{ margin: 0, fontSize: 32, fontWeight: 500 }}>Who&apos;s playing?</h1>

      <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', justifyContent: 'center' }}>
        {profiles.map((p) => {
          const fid = `user-card-${p.id}`;
          const selected = focusedId === fid || activeId === p.id;
          return (
            <button
              key={p.id}
              type="button"
              className={`ps-card ${focusedId === fid ? 'is-focused' : ''}`}
              style={{
                width: selected ? 196 : 168,
                alignItems: 'center',
                padding: 24,
                transition: 'width 180ms ease, transform 150ms ease',
              }}
              data-ax-focus="true"
              data-ax-id={fid}
              onFocus={() => onFocusId(fid)}
              onClick={() => onSelectProfile(p.id)}
            >
              <ProfileAvatar profile={p} size={76} />
              <div style={{ fontSize: 18, fontWeight: 500 }}>{p.name}</div>
              <div className="ax-muted">{p.isGuest ? 'Temporary session' : 'Local profile'}</div>
            </button>
          );
        })}

        <button
          type="button"
          className={`ps-card ${focusedId === 'user-add-btn' ? 'is-focused' : ''}`}
          style={{ width: 168, alignItems: 'center', justifyContent: 'center', padding: 24 }}
          data-ax-focus="true"
          data-ax-id="user-add-btn"
          onFocus={() => onFocusId('user-add-btn')}
          onClick={() => setAdding(true)}
        >
          <div style={{ fontSize: 32 }}>+</div>
          <div style={{ fontSize: 16 }}>Add User</div>
        </button>
      </div>

      {adding && (
        <div className="ax-card" style={{ width: 'min(420px, 90vw)' }}>
          <input
            className="ax-input"
            placeholder="Profile name…"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            autoFocus
          />
          <div style={{ display: 'flex', gap: 10 }}>
            <button
              type="button"
              className="ps-pill-btn ps-pill-btn--primary"
              onClick={() => {
                if (newName.trim()) {
                  onAddUser(newName.trim());
                  setAdding(false);
                  setNewName('');
                }
              }}
            >
              Create
            </button>
            <button type="button" className="ps-pill-btn" onClick={() => setAdding(false)}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

/* ============================================================================
   2. GAMES HOME (PS5 Horizontal Rail + Contextual Game Hub + Welcome Hub)
============================================================================ */
type HomeCategory = 'all' | 'open-world' | 'racing' | 'action' | 'retro';

const HOME_CATEGORIES: Array<{ id: HomeCategory; label: string }> = [
  { id: 'all', label: 'All Games' },
  { id: 'open-world', label: 'Open World & GTA' },
  { id: 'racing', label: 'Racing' },
  { id: 'action', label: 'Action, Fighting & Sports' },
  { id: 'retro', label: 'Classic Retro' },
];

function matchesHomeCat(g: Game, cat: HomeCategory): boolean {
  if (cat === 'all') return true;
  if (cat === 'retro') return g.class === 'retro';
  if (cat === 'open-world') return g.genre === 'Open World' || g.genre === 'GTA-Likes';
  if (cat === 'racing') return g.genre === 'Racing';
  return g.genre === 'FPS' || g.genre === 'Fighting' || g.genre === 'Horror' || g.genre === 'Sports' || g.genre === 'Action' || g.genre === 'RPG';
}

export const GamesHomeScreen: React.FC<{
  games: Game[];
  selectedSlug: string;
  online: boolean;
  capabilities: Capabilities;
  settings: AppSettings;
  qualityTier: QualityTier;
  network: NetworkTelemetry;
  focusedId: string | null;
  onFocusId: (id: string) => void;
  onSelectGame: (slug: string) => void;
  onPlayGame: (game: Game, focusId: string) => void;
  onOpenStore: () => void;
  onOpenLibrary: () => void;
  onOpenDetails: (game: Game) => void;
  onOpenRetroSaves: (game: Game) => void;
  onUpdateSettings: (next: AppSettings) => void;
}> = ({
  games,
  selectedSlug,
  online,
  capabilities,
  qualityTier,
  network,
  focusedId,
  onFocusId,
  onSelectGame,
  onPlayGame,
  onOpenStore,
  onOpenLibrary,
  onOpenDetails,
  onOpenRetroSaves,
}) => {
  const [cat, setCat] = useState<HomeCategory>('all');
  const filteredGames = games.filter((g) => matchesHomeCat(g, cat));
  const visibleGames = filteredGames.length > 0 ? filteredGames : games;
  const selectedGame = games.find((g) => g.slug === selectedSlug) ?? visibleGames[0] ?? games[0];
  const gate = gateGame(selectedGame, capabilities, online);
  const activeMirror = getCachedMirror(selectedGame.slug);
  const hostName = (() => {
    try {
      return new URL(activeMirror || selectedGame.embedUrl || selectedGame.handoffUrl || 'https://axton.local').hostname;
    } catch {
      return selectedGame.engineTag || 'Port';
    }
  })();

  const quickPicks = visibleGames.filter((g) => g.slug !== selectedGame.slug).slice(0, 4);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Sleek Category Tabs */}
      <div className="ps-cat-strip" role="tablist" aria-label="Game categories">
        {HOME_CATEGORIES.map((c) => {
          const fid = `home-cat-${c.id}`;
          return (
            <button
              key={c.id}
              type="button"
              role="tab"
              aria-selected={cat === c.id}
              className={`ps-cat-pill ${cat === c.id ? 'is-active' : ''} ${
                focusedId === fid ? 'is-focused' : ''
              }`}
              data-ax-focus="true"
              data-ax-id={fid}
              onFocus={() => onFocusId(fid)}
              onClick={() => {
                setCat(c.id);
                const first = games.find((g) => matchesHomeCat(g, c.id));
                if (first) onSelectGame(first.slug);
              }}
            >
              {c.label}
            </button>
          );
        })}
      </div>

      {/* Horizontal Console Game Rail (Clean Full-Bleed Box Art) */}
      <div className="ps-rail-wrap" role="list" aria-label="Games Rail">
        <button
          type="button"
          className={`ps-tile ps-tile--sys ${focusedId === 'rail-store' ? 'is-focused' : ''}`}
          data-ax-focus="true"
          data-ax-id="rail-store"
          onFocus={() => onFocusId('rail-store')}
          onClick={onOpenStore}
        >
          <div className="ps-tile-sys">
            <StoreBagIcon size={24} />
            <span>Discover</span>
          </div>
        </button>

        {visibleGames.map((g) => {
          const fid = `rail-game-${g.slug}`;
          const isSelected = g.slug === selectedGame.slug;
          const gGate = gateGame(g, capabilities, online);
          const isFocused = focusedId === fid;
          return (
            <button
              key={g.slug}
              type="button"
              className={`ps-tile ${isSelected ? 'is-selected' : ''} ${
                isFocused ? 'is-focused' : ''
              } ${!gGate.allowed ? 'is-blocked' : ''}`}
              data-ax-focus="true"
              data-ax-id={fid}
              aria-label={g.title}
              onFocus={() => {
                onFocusId(fid);
                onSelectGame(g.slug);
              }}
              onClick={() => {
                if (selectedGame.slug === g.slug) {
                  onPlayGame(g, fid);
                } else {
                  onSelectGame(g.slug);
                  onFocusId(fid);
                }
              }}
            >
              <img
                src={getSizedCoverUrl(g.img, qualityTier, true)}
                alt={g.title}
                className="ps-tile-img"
                loading="lazy"
                decoding="async"
                onError={(e) => {
                  const el = e.currentTarget;
                  if (g.fallbackImg && el.src !== g.fallbackImg) el.src = g.fallbackImg;
                }}
              />
              <span className="ps-tile-caption">
                <span>{g.title}</span>
              </span>
              {!gGate.allowed && (
                <span className="ps-tile-label-pill">{gGate.reason}</span>
              )}
            </button>
          );
        })}

        <button
          type="button"
          className={`ps-tile ps-tile--sys ${focusedId === 'rail-library' ? 'is-focused' : ''}`}
          data-ax-focus="true"
          data-ax-id="rail-library"
          onFocus={() => onFocusId('rail-library')}
          onClick={onOpenLibrary}
        >
          <div className="ps-tile-sys">
            <LibraryGridIcon size={22} />
            <span>All ({games.length})</span>
          </div>
        </button>
      </div>

      {/* Selected Game Cinematic Hero Hub */}
      <section className="ps-hub" aria-label="Selected Game Hub">
        <div className="ps-hub-header">
          <div className="ps-hub-kicker">
            <span className="ps-kicker-tag">{selectedGame.genre}</span>
            {selectedGame.rating && <span className="ps-kicker-tag">★ {selectedGame.rating}</span>}
            <span>{selectedGame.engineTag ?? selectedGame.embedType}</span>
            <span>•</span>
            <span>{tierLabel(qualityTier)}</span>
            {selectedGame.offline && <span>• Offline Saves</span>}
          </div>

          <h1 className="ps-hub-title">{selectedGame.title}</h1>

          <p className="ps-hub-sub">
            Ready on <strong>{hostName}</strong> • {selectedGame.controls.replace('|', ' & ')} supported • {network.online ? `Connected (${network.rttMs}ms)` : 'Offline Mode'}
          </p>

          <div className="ps-hub-actions">
            <button
              type="button"
              className={`ps-pill-btn ps-pill-btn--primary ${
                focusedId === 'hub-play-btn' ? 'is-focused' : ''
              }`}
              data-ax-focus="true"
              data-ax-id="hub-play-btn"
              onFocus={() => onFocusId('hub-play-btn')}
              onClick={() => onPlayGame(selectedGame, 'hub-play-btn')}
            >
              {gate.allowed ? '▶  Play Now' : gate.reason}
            </button>

            <button
              type="button"
              className={`ps-pill-btn ${focusedId === 'hub-more-btn' ? 'is-focused' : ''}`}
              data-ax-focus="true"
              data-ax-id="hub-more-btn"
              onFocus={() => onFocusId('hub-more-btn')}
              onClick={() => onOpenDetails(selectedGame)}
            >
              Mirrors &amp; Info
            </button>

            {selectedGame.saveType === 'state' && (
              <button
                type="button"
                className={`ps-pill-btn ${focusedId === 'hub-saves-btn' ? 'is-focused' : ''}`}
                data-ax-focus="true"
                data-ax-id="hub-saves-btn"
                onFocus={() => onFocusId('hub-saves-btn')}
                onClick={() => onOpenRetroSaves(selectedGame)}
              >
                Save Slots
              </button>
            )}
          </div>
        </div>

        {/* Sleek Visual Quick Picks Row */}
        <div className="ps-quick-row">
          {quickPicks.map((q) => {
            const qfid = `quick-pick-${q.slug}`;
            return (
              <button
                key={q.slug}
                type="button"
                className={`ps-quick-card ${focusedId === qfid ? 'is-focused' : ''}`}
                data-ax-focus="true"
                data-ax-id={qfid}
                onFocus={() => onFocusId(qfid)}
                onClick={() => {
                  onSelectGame(q.slug);
                  onPlayGame(q, qfid);
                }}
              >
                <img src={getSizedCoverUrl(q.img, qualityTier, true)} alt="" loading="lazy" />
                <div className="ps-quick-meta">
                  <div className="ps-quick-title">{q.title}</div>
                  <div className="ax-muted">{q.genre}</div>
                </div>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
};

/* ============================================================================
   3. MEDIA HOME
============================================================================ */
const MEDIA_APPS = [
  { id: 'youtube', title: 'YouTube', desc: 'Streaming video in AXTON Player', url: 'https://www.youtube.com' },
  { id: 'twitch', title: 'Twitch', desc: 'Live gaming streams', url: 'https://www.twitch.tv' },
  { id: 'spotify', title: 'Spotify Web', desc: 'Music player', url: 'https://open.spotify.com' },
  { id: 'plex', title: 'Plex Web', desc: 'Personal media library', url: 'https://app.plex.tv' },
];

export const MediaHomeScreen: React.FC<{
  focusedId: string | null;
  onFocusId: (id: string) => void;
  onOpenCaptures: () => void;
  onNotify: (msg: string) => void;
}> = ({ focusedId, onFocusId, onOpenCaptures, onNotify }) => {
  const launchMedia = (url: string) => {
    if (!openInAppWebView(url)) {
      onNotify('Opening media app in current view');
      window.location.assign(url);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
      <h1 style={{ margin: 0, fontSize: 28, fontWeight: 500 }}>Media</h1>
      <div className="ps-cards-row">
        {MEDIA_APPS.map((m) => {
          const fid = `media-${m.id}`;
          return (
            <button
              key={m.id}
              type="button"
              className={`ps-card ${focusedId === fid ? 'is-focused' : ''}`}
              data-ax-focus="true"
              data-ax-id={fid}
              onFocus={() => onFocusId(fid)}
              onClick={() => launchMedia(m.url)}
            >
              <span className="ps-card-kicker">Media App</span>
              <h3 className="ps-card-title">{m.title}</h3>
              <p className="ps-card-body">{m.desc}</p>
            </button>
          );
        })}

        <button
          type="button"
          className={`ps-card ${focusedId === 'media-gallery' ? 'is-focused' : ''}`}
          data-ax-focus="true"
          data-ax-id="media-gallery"
          onFocus={() => onFocusId('media-gallery')}
          onClick={onOpenCaptures}
        >
          <span className="ps-card-kicker">Local Storage</span>
          <h3 className="ps-card-title">Media Gallery</h3>
          <p className="ps-card-body">View &amp; manage local captures</p>
        </button>
      </div>
    </div>
  );
};

/* ============================================================================
   4. GAME LIBRARY
============================================================================ */
export const GameLibraryScreen: React.FC<{
  games: Game[];
  online: boolean;
  capabilities: Capabilities;
  qualityTier: QualityTier;
  focusedId: string | null;
  onFocusId: (id: string) => void;
  onSelectDetails: (g: Game) => void;
}> = ({ games, online, capabilities, qualityTier, focusedId, onFocusId, onSelectDetails }) => {
  const [tab, setTab] = useState<'all' | 'offline' | 'mobile'>('all');
  const [sortAz, setSortAz] = useState(false);

  let items = games.filter((g) => {
    if (tab === 'offline') return Boolean(g.offline);
    if (tab === 'mobile') return Boolean(g.mobileFallback || g.offline);
    return true;
  });
  if (sortAz) items = [...items].sort((a, b) => a.title.localeCompare(b.title));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <h1 style={{ margin: '0 auto 0 0', fontSize: 28, fontWeight: 500 }}>Game Library</h1>
        {(['all', 'offline', 'mobile'] as const).map((t) => {
          const fid = `lib-tab-${t}`;
          return (
            <button
              key={t}
              type="button"
              className={`ps-pill-btn ${tab === t ? 'ps-pill-btn--primary' : ''} ${
                focusedId === fid ? 'is-focused' : ''
              }`}
              data-ax-focus="true"
              data-ax-id={fid}
              onFocus={() => onFocusId(fid)}
              onClick={() => setTab(t)}
            >
              {t === 'all' ? 'Your Collection' : t === 'offline' ? 'Offline / Retro' : 'Mobile Fast'}
            </button>
          );
        })}
        <button
          type="button"
          className={`ps-pill-btn ${focusedId === 'lib-sort' ? 'is-focused' : ''}`}
          data-ax-focus="true"
          data-ax-id="lib-sort"
          onFocus={() => onFocusId('lib-sort')}
          onClick={() => setSortAz((v) => !v)}
        >
          Sort: {sortAz ? 'A–Z' : 'Default'}
        </button>
      </div>

      <div className="ps-cover-grid">
        {items.map((g) => {
          const fid = `lib-card-${g.slug}`;
          const gate = gateGame(g, capabilities, online);
          return (
            <button
              key={g.slug}
              type="button"
              className={`ps-cover-card ${focusedId === fid ? 'is-focused' : ''} ${
                !gate.allowed ? 'is-blocked' : ''
              }`}
              data-ax-focus="true"
              data-ax-id={fid}
              onFocus={() => onFocusId(fid)}
              onClick={() => onSelectDetails(g)}
            >
              <div className="ps-cover-thumb">
                <img src={getSizedCoverUrl(g.img, qualityTier, true)} alt="" loading="lazy" decoding="async" />
              </div>
              <div className="ps-cover-meta">
                <div style={{ fontWeight: 500 }}>{g.title}</div>
                <div className="ax-muted">{g.genre} • {g.engineTag ?? g.embedType}</div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};

/* ============================================================================
   5. GAME DETAILS (With Mirror / Version Selector)
============================================================================ */
export const GameDetailsScreen: React.FC<{
  game: Game;
  online: boolean;
  capabilities: Capabilities;
  wishlisted: boolean;
  focusedId: string | null;
  onFocusId: (id: string) => void;
  onPlay: (game: Game, mirrorUrl?: string) => void;
  onToggleWishlist: (slug: string) => void;
  onOpenRetroSaves: (game: Game) => void;
  onBack: () => void;
}> = ({
  game,
  online,
  capabilities,
  wishlisted,
  focusedId,
  onFocusId,
  onPlay,
  onToggleWishlist,
  onOpenRetroSaves,
  onBack,
}) => {
  const mirrors = getGameMirrors(game);
  const [chosenMirror, setChosenMirror] = useState(mirrors[0] ?? '');
  const gate = gateGame(game, capabilities, online);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20, maxWidth: 860 }}>
      <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
        <button
          type="button"
          className={`ps-pill-btn ${focusedId === 'det-back' ? 'is-focused' : ''}`}
          data-ax-focus="true"
          data-ax-id="det-back"
          onFocus={() => onFocusId('det-back')}
          onClick={onBack}
        >
          ← Back
        </button>
        <span className="ax-muted">{game.genre} • {game.engineTag ?? game.embedType}</span>
      </div>

      <h1 style={{ margin: 0, fontSize: 38, fontWeight: 500 }}>{game.title}</h1>

      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
        <button
          type="button"
          className={`ps-pill-btn ps-pill-btn--primary ${focusedId === 'det-play' ? 'is-focused' : ''}`}
          data-ax-focus="true"
          data-ax-id="det-play"
          onFocus={() => onFocusId('det-play')}
          onClick={() => onPlay(game, chosenMirror)}
        >
          {gate.allowed ? 'Play Game' : gate.reason}
        </button>

        <button
          type="button"
          className={`ps-pill-btn ${focusedId === 'det-wish' ? 'is-focused' : ''}`}
          data-ax-focus="true"
          data-ax-id="det-wish"
          onFocus={() => onFocusId('det-wish')}
          onClick={() => onToggleWishlist(game.slug)}
        >
          {wishlisted ? 'Wishlisted ✓' : '+ Wishlist'}
        </button>

        {game.saveType === 'state' && (
          <button
            type="button"
            className={`ps-pill-btn ${focusedId === 'det-saves' ? 'is-focused' : ''}`}
            data-ax-focus="true"
            data-ax-id="det-saves"
            onFocus={() => onFocusId('det-saves')}
            onClick={() => onOpenRetroSaves(game)}
          >
            10-Slot Saves
          </button>
        )}

        {game.modsLink && (
          <button
            type="button"
            className={`ps-pill-btn ${focusedId === 'det-mods' ? 'is-focused' : ''}`}
            data-ax-focus="true"
            data-ax-id="det-mods"
            onFocus={() => onFocusId('det-mods')}
            onClick={() => openInAppWebView(game.modsLink)}
          >
            Add-ons / MODs
          </button>
        )}
      </div>

      {/* Mirror / Version Selector */}
      <div className="ax-card">
        <div className="ax-card-title"><span>Version / Mirror Selector</span></div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {mirrors.map((m, idx) => {
            const fid = `det-mir-${idx}`;
            return (
              <button
                key={m}
                type="button"
                className={`ps-pill-btn ${chosenMirror === m ? 'ps-pill-btn--accent' : ''} ${
                  focusedId === fid ? 'is-focused' : ''
                }`}
                style={{ minHeight: 40, fontSize: 13 }}
                data-ax-focus="true"
                data-ax-id={fid}
                onFocus={() => onFocusId(fid)}
                onClick={() => setChosenMirror(m)}
              >
                {new URL(m).hostname}
              </button>
            );
          })}
        </div>
      </div>

      <div className="ax-card">
        <div className="ax-card-title"><span>Save &amp; Trophy Status</span></div>
        <p className="ps-card-body">
          {game.saveType === 'state'
            ? 'Local IndexedDB 10-slot saves enabled.'
            : 'Progress saves directly inside the port itself. Cloud trophies are not simulated without a PSN host.'}
        </p>
      </div>
    </div>
  );
};

/* ============================================================================
   6. STORE SCREEN (Honest Browser-Port Directory + Wishlist)
============================================================================ */
export const StoreScreen: React.FC<{
  games: Game[];
  wishlist: string[];
  focusedId: string | null;
  onFocusId: (id: string) => void;
  onOpenDetails: (g: Game) => void;
  onBack: () => void;
}> = ({ games, wishlist, focusedId, onFocusId, onOpenDetails, onBack }) => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
      <button
        type="button"
        className={`ps-pill-btn ${focusedId === 'store-back' ? 'is-focused' : ''}`}
        data-ax-focus="true"
        data-ax-id="store-back"
        onFocus={() => onFocusId('store-back')}
        onClick={onBack}
      >
        ← Home
      </button>
      <h1 style={{ margin: 0, fontSize: 28, fontWeight: 500 }}>Discover Ports</h1>
      <span className="ax-muted">Free browser-ported directory (no simulated purchases)</span>
    </div>

    {wishlist.length > 0 && (
      <div className="ax-card">
        <div className="ax-card-title"><span>Wishlist ({wishlist.length})</span></div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {wishlist.map((slug) => {
            const g = games.find((x) => x.slug === slug);
            if (!g) return null;
            return (
              <button key={slug} type="button" className="ax-btn" onClick={() => onOpenDetails(g)}>
                {g.title}
              </button>
            );
          })}
        </div>
      </div>
    )}

    <div className="ps-cover-grid">
      {games.map((g) => {
        const fid = `store-card-${g.slug}`;
        return (
          <button
            key={g.slug}
            type="button"
            className={`ps-cover-card ${focusedId === fid ? 'is-focused' : ''}`}
            data-ax-focus="true"
            data-ax-id={fid}
            onFocus={() => onFocusId(fid)}
            onClick={() => onOpenDetails(g)}
          >
            <div className="ps-cover-thumb">
              <img src={g.img} alt="" loading="lazy" decoding="async" />
            </div>
            <div className="ps-cover-meta">
              <div style={{ fontWeight: 500 }}>{g.title}</div>
              <div className="ax-muted">{g.genre} • Free Web Port</div>
            </div>
          </button>
        );
      })}
    </div>
  </div>
);

/* ============================================================================
   7. SEARCH SCREEN (Controller VirtualKeyboard + Categorized Results)
============================================================================ */
export const SearchScreen: React.FC<{
  games: Game[];
  recentSearches: string[];
  focusedId: string | null;
  onFocusId: (id: string) => void;
  onCommitSearch: (q: string) => void;
  onOpenDetails: (g: Game) => void;
  onNotify: (msg: string) => void;
  onBack: () => void;
}> = ({ games, recentSearches, focusedId, onFocusId, onCommitSearch, onOpenDetails, onNotify, onBack }) => {
  const [query, setQuery] = useState('');
  const [listening, setListening] = useState(false);
  const q = query.trim().toLowerCase();
  const matches = q
    ? games.filter(
        (g) =>
          g.title.toLowerCase().includes(q) ||
          g.genre.toLowerCase().includes(q) ||
          (g.engineTag?.toLowerCase().includes(q) ?? false)
      )
    : games.slice(0, 8);

  const handleVoiceSearch = () => {
    setListening(true);
    const ok = startVoiceSearch(
      (text) => {
        setQuery(text);
        onCommitSearch(text);
        onNotify(`Heard: "${text}"`);
      },
      (err) => {
        setListening(false);
        if (err) onNotify(err);
      }
    );
    if (!ok) setListening(false);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
        <button
          type="button"
          className={`ps-pill-btn ${focusedId === 'srch-back' ? 'is-focused' : ''}`}
          data-ax-focus="true"
          data-ax-id="srch-back"
          onFocus={() => onFocusId('srch-back')}
          onClick={onBack}
        >
          ← Back
        </button>
        <input
          className="ax-input"
          placeholder="Search games or genres…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {query && (
          <button
            type="button"
            className="ps-pill-btn"
            style={{ minHeight: 46, padding: '0 16px' }}
            onClick={() => setQuery('')}
          >
            Clear
          </button>
        )}
        <button
          type="button"
          className={`ps-pill-btn ${listening ? 'ps-pill-btn--accent' : ''} ${
            focusedId === 'srch-voice' ? 'is-focused' : ''
          }`}
          style={{ minHeight: 46, padding: '0 18px' }}
          data-ax-focus="true"
          data-ax-id="srch-voice"
          onFocus={() => onFocusId('srch-voice')}
          onClick={handleVoiceSearch}
        >
          <MicIcon size={18} />
          <span>{listening ? 'Listening…' : 'Voice'}</span>
        </button>
      </div>

      <VirtualKeyboard
        value={query}
        suggestions={recentSearches}
        focusedId={focusedId}
        onFocusId={onFocusId}
        onChange={setQuery}
        onDone={() => onCommitSearch(query)}
      />

      <div className="ps-cover-grid">
        {matches.map((g) => {
          const fid = `srch-res-${g.slug}`;
          return (
            <button
              key={g.slug}
              type="button"
              className={`ps-cover-card ${focusedId === fid ? 'is-focused' : ''}`}
              data-ax-focus="true"
              data-ax-id={fid}
              onFocus={() => onFocusId(fid)}
              onClick={() => {
                onCommitSearch(query || g.title);
                onOpenDetails(g);
              }}
            >
              <div className="ps-cover-thumb">
                <img src={g.img} alt="" loading="lazy" />
              </div>
              <div className="ps-cover-meta">
                <div style={{ fontWeight: 500 }}>{g.title}</div>
                <div className="ax-muted">{g.genre}</div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};

/* ============================================================================
   8. PS5 SETTINGS HIERARCHY (2-Pane Category List + Explanatory Text)
============================================================================ */
type SettingsCategory =
  | 'guide'
  | 'accessibility'
  | 'network'
  | 'users'
  | 'system'
  | 'storage'
  | 'sound'
  | 'video'
  | 'accessories'
  | 'saves'
  | 'theme';

const SETTINGS_CATS: Array<{ id: SettingsCategory; label: string; desc: string }> = [
  { id: 'guide', label: "User's Guide & Info", desc: 'AXTON Pure Black Console Shell documentation & honest host capability notes.' },
  { id: 'accessibility', label: 'Accessibility', desc: 'Controller remapping, reduced motion, high contrast, and text scaling.' },
  { id: 'network', label: 'Network', desc: 'Live connection status, latency diagnostics, and Android Wi-Fi scan.' },
  { id: 'users', label: 'Users and Accounts', desc: 'Manage local player profiles or switch to Guest session.' },
  { id: 'system', label: 'System', desc: 'Device RAM, CPU cores, WebGPU availability, and orientation preferences.' },
  { id: 'storage', label: 'Storage', desc: 'IndexedDB save usage, .axtonsave bundle export/import, and cleanup.' },
  { id: 'sound', label: 'Sound', desc: 'Original Web Audio UI navigation sounds and audio mute controls.' },
  { id: 'video', label: 'Screen and Video', desc: 'No Heat 1080p vs 4K Best Mode, 1080p cap, and 720p low-RAM lock.' },
  { id: 'accessories', label: 'Accessories', desc: 'Connected gamepads, virtual stick layout, gyro sensitivity, and haptics.' },
  { id: 'saves', label: 'Saved Data & App Settings', desc: 'Retro autosave cadence and Data Saver prefetch toggle.' },
  { id: 'theme', label: 'Theme: Pure Black Edition', desc: 'Strict OLED pure black mode, background artwork dimming, and shortcuts.' },
];

export const SettingsScreen: React.FC<{
  settings: AppSettings;
  capabilities: Capabilities;
  qualityTier: QualityTier;
  network: NetworkTelemetry;
  gamepads: ConnectedGamepadInfo[];
  micStatus: MicStatus;
  focusedId: string | null;
  onFocusId: (id: string) => void;
  onUpdateSettings: (next: AppSettings) => void;
  onOptimizeWifi: () => void;
  onOpenUserSelect: () => void;
  onOpenSavesModal: () => void;
  onBack: () => void;
  onNotify: (msg: string) => void;
}> = ({
  settings,
  capabilities,
  qualityTier,
  network,
  gamepads,
  micStatus,
  focusedId,
  onFocusId,
  onUpdateSettings,
  onOptimizeWifi,
  onOpenUserSelect,
  onOpenSavesModal,
  onBack,
  onNotify,
}) => {
  const [cat, setCat] = useState<SettingsCategory>('theme');
  const [capturing, setCapturing] = useState<ActionName | null>(null);
  const activeMeta = SETTINGS_CATS.find((c) => c.id === cat)!;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
        <button
          type="button"
          className={`ps-pill-btn ${focusedId === 'set-back' ? 'is-focused' : ''}`}
          data-ax-focus="true"
          data-ax-id="set-back"
          onFocus={() => onFocusId('set-back')}
          onClick={onBack}
        >
          ← Back
        </button>
        <h1 style={{ margin: 0, fontSize: 28, fontWeight: 500 }}>Settings</h1>
      </div>

      <div className="ps-settings-layout">
        <div className="ps-settings-list" role="listbox" aria-label="Settings Categories">
          {SETTINGS_CATS.map((c) => {
            const fid = `set-cat-${c.id}`;
            return (
              <button
                key={c.id}
                type="button"
                className={`ps-settings-row ${cat === c.id ? 'is-active' : ''} ${
                  focusedId === fid ? 'is-focused' : ''
                }`}
                data-ax-focus="true"
                data-ax-id={fid}
                onFocus={() => {
                  onFocusId(fid);
                  setCat(c.id);
                }}
                onClick={() => setCat(c.id)}
              >
                <span>{c.label}</span>
                <span className="ax-muted">›</span>
              </button>
            );
          })}
        </div>

        <div className="ps-settings-pane">
          <h2 style={{ margin: 0, fontSize: 22, fontWeight: 500 }}>{activeMeta.label}</h2>
          <p className="ps-card-body">{activeMeta.desc}</p>

          {cat === 'guide' && (
            <div className="ax-muted" style={{ lineHeight: 1.6 }}>
              • D-pad / Left Stick or Touch moves focus; Cross / Enter or tap opens.<br />
              • L1 / R1 switches Games and Media tabs; M or ≡ opens Control Center.<br />
              • AXTON Game Engine runs all AAA &amp; Retro web ports in full-screen hardware acceleration inside the app.
            </div>
          )}

          {cat === 'accessibility' && (
            <>
              <div className="ax-stepper-row">
                <span>Reduced Motion</span>
                <button
                  type="button"
                  className={`ax-btn ${settings.reducedMotionOverride ? 'ax-btn--primary' : ''}`}
                  onClick={() => onUpdateSettings({ ...settings, reducedMotionOverride: !settings.reducedMotionOverride })}
                >
                  {settings.reducedMotionOverride ? 'ON' : 'OFF'}
                </button>
              </div>
              <div className="ax-stepper-row">
                <span>High Contrast Borders</span>
                <button
                  type="button"
                  className={`ax-btn ${settings.highContrast ? 'ax-btn--primary' : ''}`}
                  onClick={() => onUpdateSettings({ ...settings, highContrast: !settings.highContrast })}
                >
                  {settings.highContrast ? 'ON' : 'OFF'}
                </button>
              </div>
              <div className="ax-stepper-row">
                <span>Larger Text</span>
                <button
                  type="button"
                  className={`ax-btn ${settings.largeText ? 'ax-btn--primary' : ''}`}
                  onClick={() => onUpdateSettings({ ...settings, largeText: !settings.largeText })}
                >
                  {settings.largeText ? 'ON' : 'OFF'}
                </button>
              </div>
              <div className="ax-card-title" style={{ marginTop: 8 }}>
                <span>Controller Remapping</span>
                <button
                  type="button"
                  className="ax-btn"
                  onClick={() => {
                    onUpdateSettings({ ...settings, remap: { ...DEFAULT_REMAP } });
                    onNotify('Restored default key bindings');
                  }}
                >
                  Reset
                </button>
              </div>
              {(Object.keys(DEFAULT_REMAP) as ActionName[]).map((act) => (
                <div key={act} className="ax-stepper-row">
                  <span>{act.toUpperCase()}</span>
                  <button
                    type="button"
                    className={`ax-btn ${capturing === act ? 'ax-btn--primary' : ''}`}
                    onClick={() => setCapturing(act)}
                    onKeyDown={(e) => {
                      if (capturing !== act) return;
                      e.preventDefault();
                      onUpdateSettings({ ...settings, remap: { ...settings.remap, [act]: e.code } });
                      setCapturing(null);
                    }}
                  >
                    {capturing === act ? 'Press key…' : settings.remap[act]}
                  </button>
                </div>
              ))}
            </>
          )}

          {cat === 'network' && (
            <>
              <div className="ax-muted">
                Status: {network.online ? 'Online' : 'Offline'} • Type: {network.effectiveType} • RTT: {network.rttMs} ms • Downlink: {network.downlinkMbps} Mbps
              </div>
              <button type="button" className="ps-pill-btn ps-pill-btn--primary" onClick={onOptimizeWifi}>
                Test &amp; Optimize Connection
              </button>
              <div className="ax-muted">{network.wifiScanNote}</div>
              {network.wifiNetworks.slice(0, 5).map((w, i) => (
                <div key={i} className="ax-chip">{w.ssid || '(hidden)'} · {w.levelDbm} dBm</div>
              ))}
            </>
          )}

          {cat === 'users' && (
            <>
              <p className="ps-card-body">Local profiles store preferences separately without simulating PSN login.</p>
              <button type="button" className="ps-pill-btn ps-pill-btn--primary" onClick={onOpenUserSelect}>
                Switch User / Add Profile
              </button>
            </>
          )}

          {cat === 'system' && (
            <>
              <div className="ax-muted">
                RAM: {capabilities.deviceMemory} GB • CPU Cores: {capabilities.cores} • WebGPU: {capabilities.webgpu ? 'Available' : 'Unavailable'}
              </div>
              <div className="ax-stepper-row">
                <span>Force Landscape</span>
                <button
                  type="button"
                  className={`ax-btn ${settings.forceLandscape ? 'ax-btn--primary' : ''}`}
                  onClick={() => onUpdateSettings({ ...settings, forceLandscape: !settings.forceLandscape })}
                >
                  {settings.forceLandscape ? 'ON' : 'OFF'}
                </button>
              </div>
            </>
          )}

          {cat === 'storage' && (
            <button type="button" className="ps-pill-btn ps-pill-btn--primary" onClick={onOpenSavesModal}>
              Open 10-Slot Retro Save Manager &amp; .axtonsave Export
            </button>
          )}

          {cat === 'sound' && (
            <>
              <div className="ax-stepper-row">
                <span>Navigation Sounds (Original WebAudio)</span>
                <button
                  type="button"
                  className={`ax-btn ${settings.uiSounds ? 'ax-btn--primary' : ''}`}
                  onClick={() => onUpdateSettings({ ...settings, uiSounds: !settings.uiSounds })}
                >
                  {settings.uiSounds ? 'ON' : 'OFF'}
                </button>
              </div>
              <div className="ax-stepper-row">
                <span>Mute Audio</span>
                <button
                  type="button"
                  className={`ax-btn ${settings.muteAudio ? 'ax-btn--primary' : ''}`}
                  onClick={() => onUpdateSettings({ ...settings, muteAudio: !settings.muteAudio })}
                >
                  {settings.muteAudio ? 'Muted' : 'Active'}
                </button>
              </div>
            </>
          )}

          {cat === 'video' && (
            <>
              <div className="ax-muted">Active Tier: {tierLabel(qualityTier)} {capabilities.lowRam ? '(Low-RAM 720p Locked)' : ''}</div>
              <div className="ax-stepper-row">
                <span>Thermal Profile</span>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    className={`ax-btn ${settings.thermalMode === 'no-heat-1080' ? 'ax-btn--primary' : ''}`}
                    onClick={() => onUpdateSettings({ ...settings, thermalMode: 'no-heat-1080', cap1080: true, qualityOverride: 'auto' })}
                  >
                    No Heat 1080p
                  </button>
                  <button
                    type="button"
                    className={`ax-btn ${settings.thermalMode === '4k-best' ? 'ax-btn--primary' : ''}`}
                    onClick={() => onUpdateSettings({ ...settings, thermalMode: '4k-best', cap1080: false, qualityOverride: 2160 })}
                  >
                    4K Best
                  </button>
                </div>
              </div>
              <div className="ax-stepper-row">
                <span>Quality Override</span>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {(['auto', 720, 1080, 2048, 2160] as QualityPreference[]).map((q) => (
                    <button
                      key={String(q)}
                      type="button"
                      className={`ax-btn ${settings.qualityOverride === q ? 'ax-btn--primary' : ''}`}
                      onClick={() => onUpdateSettings({ ...settings, qualityOverride: q })}
                    >
                      {q === 'auto' ? 'Auto' : tierLabel(q)}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          {cat === 'accessories' && (
            <>
              <div className="ax-muted">
                Connected Gamepads: {gamepads.length > 0 ? gamepads.map((g) => g.shortName).join(', ') : 'None (pair Bluetooth/USB or use touch overlay)'} • Mic: {micStatus.toUpperCase()}
              </div>
              <div className="ax-stepper-row">
                <span>Haptics (Touch Vibration)</span>
                <button
                  type="button"
                  className={`ax-btn ${!settings.hapticsOff ? 'ax-btn--primary' : ''}`}
                  onClick={() => onUpdateSettings({ ...settings, hapticsOff: !settings.hapticsOff })}
                >
                  {!settings.hapticsOff ? 'ON' : 'OFF'}
                </button>
              </div>
              <div className="ax-stepper-row">
                <span>Gyro Sensitivity ({settings.gyroSensitivity.toFixed(2)}x)</span>
                <input
                  type="range"
                  min={0.5}
                  max={3}
                  step={0.25}
                  value={settings.gyroSensitivity}
                  onChange={(e) => onUpdateSettings({ ...settings, gyroSensitivity: Number(e.target.value) })}
                />
              </div>
              <div className="ax-stepper-row">
                <span>Invert Gyro Y</span>
                <button
                  type="button"
                  className={`ax-btn ${settings.gyroInvert ? 'ax-btn--primary' : ''}`}
                  onClick={() => onUpdateSettings({ ...settings, gyroInvert: !settings.gyroInvert })}
                >
                  {settings.gyroInvert ? 'ON' : 'OFF'}
                </button>
              </div>
            </>
          )}

          {cat === 'saves' && (
            <>
              <div className="ax-stepper-row">
                <span>Retro Autosave Cadence</span>
                <div style={{ display: 'flex', gap: 6 }}>
                  {([0, 5, 10, 30] as AutoSaveCadence[]).map((m) => (
                    <button
                      key={m}
                      type="button"
                      className={`ax-btn ${settings.autoSaveMinutes === m ? 'ax-btn--primary' : ''}`}
                      onClick={() => onUpdateSettings({ ...settings, autoSaveMinutes: m })}
                    >
                      {m === 0 ? 'Off' : `${m}m`}
                    </button>
                  ))}
                </div>
              </div>
              <div className="ax-stepper-row">
                <span>Data Saver (Kill Prefetch)</span>
                <button
                  type="button"
                  className={`ax-btn ${settings.dataSaver ? 'ax-btn--primary' : ''}`}
                  onClick={() => onUpdateSettings({ ...settings, dataSaver: !settings.dataSaver })}
                >
                  {settings.dataSaver ? 'ON' : 'OFF'}
                </button>
              </div>
            </>
          )}

          {cat === 'theme' && (
            <>
              <div className="ax-stepper-row">
                <span>Strict OLED Pure Black (Hide Background Art)</span>
                <button
                  type="button"
                  className={`ax-btn ${settings.strictOled ? 'ax-btn--primary' : ''}`}
                  onClick={() => onUpdateSettings({ ...settings, strictOled: !settings.strictOled })}
                >
                  {settings.strictOled ? 'ON' : 'OFF'}
                </button>
              </div>
              <div className="ax-stepper-row">
                <span>Background Artwork Opacity ({Math.round(settings.bgDimming * 100)}%)</span>
                <input
                  type="range"
                  min={0.15}
                  max={0.8}
                  step={0.05}
                  value={settings.bgDimming}
                  onChange={(e) => onUpdateSettings({ ...settings, bgDimming: Number(e.target.value) })}
                />
              </div>
              <div className="ax-card-title" style={{ marginTop: 8 }}><span>Control Center Shortcuts</span></div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {ALL_CONTROL_SHORTCUTS.map((sc) => {
                  const enabled = settings.pinnedShortcuts.includes(sc);
                  return (
                    <button
                      key={sc}
                      type="button"
                      className={`ax-btn ${enabled ? 'ax-btn--primary' : ''}`}
                      onClick={() => {
                        const next: ControlShortcutId[] = enabled
                          ? settings.pinnedShortcuts.filter((x) => x !== sc)
                          : [...settings.pinnedShortcuts, sc];
                        if (next.length > 0) {
                          onUpdateSettings({ ...settings, pinnedShortcuts: next });
                        }
                      }}
                    >
                      {sc}
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

