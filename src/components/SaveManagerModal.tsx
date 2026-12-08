import React, { useEffect, useRef, useState } from 'react';
import type { Game } from '../data/catalog';
import {
  AUTOSAVE_SLOT,
  cleanOldSaves,
  deleteSaveSlot,
  exportBundle,
  exportFullProfileBundle,
  formatPlaytime,
  getSavesStorageQuota,
  inspectSaveFile,
  listGameSaves,
  MAX_USER_SLOTS,
  restoreSlotSnapshot,
  rollbackSlotVersion,
  triggerBlobDownload,
  writeSaveSlot,
  type BundlePreview,
  type SaveSlot,
} from '../lib/saves';
import { getLastPlayed, getPlaytimeSeconds } from '../lib/settings';

interface SaveManagerModalProps {
  game: Game;
  onClose: () => void;
  onNotify: (msg: string) => void;
}

export const SaveManagerModal: React.FC<SaveManagerModalProps> = ({ game, onClose, onNotify }) => {
  const [autosave, setAutosave] = useState<SaveSlot | null>(null);
  const [slots, setSlots] = useState<Array<SaveSlot | null>>(Array(MAX_USER_SLOTS).fill(null));
  const [saveLabel, setSaveLabel] = useState('');
  const [confirmAction, setConfirmAction] = useState<
    | { type: 'overwrite'; slot: number }
    | { type: 'delete'; slot: number }
    | null
  >(null);
  const [undoSnapshot, setUndoSnapshot] = useState<SaveSlot | null>(null);
  const [bundlePreview, setBundlePreview] = useState<BundlePreview | null>(null);
  const [quota, setQuota] = useState({ usedBytes: 0, quotaBytes: 50 * 1024 * 1024, savesBytes: 0 });
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const refresh = async () => {
    const [res, q] = await Promise.all([listGameSaves(game.slug), getSavesStorageQuota()]);
    setAutosave(res.autosave);
    setSlots(res.slots);
    setQuota(q);
  };

  useEffect(() => {
    if (game.saveType === 'state') {
      void refresh();
    }
  }, [game.slug, game.saveType]);

  useEffect(() => {
    if (!undoSnapshot) return;
    const t = window.setTimeout(() => setUndoSnapshot(null), 5000);
    return () => window.clearTimeout(t);
  }, [undoSnapshot]);

  const handleSaveSlot = async (slotNum: number, confirmed = false) => {
    const existing = slots[slotNum - 1];
    if (existing && !confirmed) {
      setConfirmAction({ type: 'overwrite', slot: slotNum });
      return;
    }
    if (existing) setUndoSnapshot(existing);
    setConfirmAction(null);

    await writeSaveSlot({
      slug: game.slug,
      title: game.title,
      slot: slotNum,
      label: saveLabel.trim() || existing?.label || `Slot ${slotNum}`,
      playtime: getPlaytimeSeconds(game.slug),
    });
    setSaveLabel('');
    await refresh();
    onNotify(`Saved Slot ${slotNum} (up to 3 versions kept)`);
  };

  const handleDeleteSlot = async (slotNum: number, confirmed = false) => {
    if (slotNum === AUTOSAVE_SLOT) return;
    const existing = slots[slotNum - 1];
    if (!existing) return;
    if (!confirmed) {
      setConfirmAction({ type: 'delete', slot: slotNum });
      return;
    }
    setUndoSnapshot(existing);
    setConfirmAction(null);
    await deleteSaveSlot(game.slug, slotNum);
    await refresh();
    onNotify(`Deleted Slot ${slotNum} — Undo available for 5s`);
  };

  const handleUndo = async () => {
    if (!undoSnapshot) return;
    await restoreSlotSnapshot(undoSnapshot);
    setUndoSnapshot(null);
    await refresh();
    onNotify('Restored previous save slot');
  };

  const handleRollback = async (slotNum: number, verIdx: number) => {
    const updated = await rollbackSlotVersion(game.slug, slotNum, verIdx);
    if (updated) {
      await refresh();
      onNotify(`Rolled back Slot ${slotNum} to version ${verIdx + 1}`);
    }
  };

  const handleExportBundle = async () => {
    const res = await exportBundle(game.slug);
    if (res.slotCount === 0) {
      onNotify('Save at least 1 slot before exporting a bundle');
      return;
    }
    triggerBlobDownload(res.blob, res.filename);
    onNotify(`Exported ${res.filename} (CRC ${res.checksum})`);
  };

  const handleExportFullProfile = async () => {
    const res = await exportFullProfileBundle();
    if (res.slotCount === 0) {
      onNotify('No saved slots in profile yet');
      return;
    }
    triggerBlobDownload(res.blob, res.filename);
    onNotify(`Exported whole profile (${res.slotCount} slots, CRC ${res.checksum})`);
  };

  const handleExportSingle = async (rec: SaveSlot) => {
    const latest = rec.versions[0];
    if (!latest) return;
    triggerBlobDownload(latest.blob, `${rec.slug}-slot${rec.slot}.sav`);
    onNotify(`Exported ${rec.slug}-slot${rec.slot}.sav`);
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const preview = await inspectSaveFile(file);
      setBundlePreview(preview);
    } catch {
      onNotify('Unreadable save bundle file');
    }
    e.target.value = '';
  };

  const applyBundleImport = async (targetSingleSlot?: number) => {
    if (!bundlePreview) return;
    if (typeof targetSingleSlot === 'number') {
      const first = bundlePreview.slots[0];
      if (first) {
        await writeSaveSlot({
          slug: game.slug,
          title: game.title,
          slot: targetSingleSlot,
          label: first.label,
          playtime: first.playtime,
          customBytes: first.data,
        });
      }
      onNotify(`Imported into Slot ${targetSingleSlot}`);
    } else {
      for (const s of bundlePreview.slots) {
        const targetSlug = s.slug || game.slug;
        await writeSaveSlot({
          slug: targetSlug,
          title: targetSlug === game.slug ? game.title : targetSlug,
          slot: s.slot,
          label: s.label,
          playtime: s.playtime,
          customBytes: s.data,
        });
      }
      onNotify(`Imported ${bundlePreview.slots.length} slot(s) from bundle`);
    }
    setBundlePreview(null);
    await refresh();
  };

  const handleCleanOld = async () => {
    const removed = await cleanOldSaves();
    await refresh();
    onNotify(removed > 0 ? `Cleaned ${removed} old version snapshot(s)` : 'Storage already clean');
  };

  const lastPlayed = getLastPlayed();
  const quotaPct = Math.min(100, Math.round((quota.usedBytes / Math.max(1, quota.quotaBytes)) * 100));

  const renderSlotRow = (slotNum: number, rec: SaveSlot | null, lockedAutosave = false) => (
    <div
      key={slotNum}
      className="ax-card"
      style={{
        display: 'grid',
        gridTemplateColumns: '128px 1fr auto',
        gap: 14,
        alignItems: 'center',
        borderColor: lockedAutosave ? 'rgba(76, 194, 255, 0.45)' : undefined,
      }}
    >
      <div
        style={{
          width: 128,
          height: 72,
          borderRadius: 10,
          overflow: 'hidden',
          background: '#0a0b0f',
          border: '1px solid var(--ax-border)',
          display: 'grid',
          placeItems: 'center',
          fontSize: 11,
          color: 'var(--ax-muted)',
        }}
      >
        {rec?.thumb ? (
          <img src={rec.thumb} alt={`Slot ${slotNum}`} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
        ) : lockedAutosave ? (
          'AUTOSAVE'
        ) : (
          `EMPTY ${slotNum}`
        )}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <div style={{ fontWeight: 700 }}>
          {lockedAutosave ? 'Autosave (Locked on Top)' : `Slot ${slotNum}`}
          {rec ? ` — ${rec.label}` : ' — Empty'}
        </div>
        <div className="ax-muted">
          {rec
            ? `${new Date(rec.ts).toLocaleString()} • Playtime ${formatPlaytime(rec.playtime)} • ${rec.versions.length} ver`
            : 'Ready for named save + 3-version history'}
        </div>

        {rec && rec.versions.length > 1 && (
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
            {rec.versions.map((v, vIdx) => (
              <button
                key={`${v.ts}-${vIdx}`}
                type="button"
                className="ax-pill"
                style={{ cursor: 'pointer' }}
                onClick={() => void handleRollback(slotNum, vIdx)}
              >
                {vIdx === 0 ? 'Latest' : `Rollback v${vIdx + 1}`} ({new Date(v.ts).toLocaleTimeString()})
              </button>
            ))}
          </div>
        )}
      </div>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {!lockedAutosave && (
          <button
            type="button"
            className="ax-btn ax-btn--primary"
            onClick={() => void handleSaveSlot(slotNum)}
          >
            Save
          </button>
        )}
        {rec && (
          <>
            <button
              type="button"
              className="ax-btn"
              onClick={() => onNotify(`Loaded ${lockedAutosave ? 'Autosave' : `Slot ${slotNum}`} (${rec.label})`)}
            >
              Load
            </button>
            <button type="button" className="ax-btn" onClick={() => void handleExportSingle(rec)}>
              .sav
            </button>
            {!lockedAutosave && (
              <button
                type="button"
                className="ax-btn ax-btn--danger"
                onClick={() => void handleDeleteSlot(slotNum)}
              >
                Delete
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );

  return (
    <div className="ax-modal-backdrop" role="dialog" aria-modal="true" aria-label="Save Manager">
      <div className="ax-modal">
        <div className="ax-card-title">
          <span>Saves (10 Slots + Autosave) — {game.title}</span>
          <button type="button" className="ax-btn" onClick={onClose}>
            Close
          </button>
        </div>

        {game.saveType === 'none' && (
          <div className="ax-card">
            <strong>Host handles saves</strong>
            <p className="ax-muted" style={{ margin: 0 }}>
              This title runs on its native host. Cloud/host saves are managed directly by the host endpoint.
            </p>
          </div>
        )}

        {game.saveType === 'resume' && (
          <div className="ax-card">
            <strong>Resume Pointer Only</strong>
            <p className="ax-muted" style={{ margin: 0 }}>
              Last played slug: <code>{lastPlayed?.slug ?? game.slug}</code>{' '}
              {lastPlayed?.timestamp ? `(${new Date(lastPlayed.timestamp).toLocaleString()})` : ''}
            </p>
          </div>
        )}

        {game.saveType === 'state' && (
          <>
            {/* Quota meter + Bundle controls */}
            <div className="ax-card">
              <div className="ax-card-title">
                <span>IndexedDB Save Quota ({Math.round(quota.savesBytes / 1024)} KB saves)</span>
                <span>{quotaPct}% used</span>
              </div>
              <div className="ax-meter-track">
                <div
                  className="ax-meter-fill"
                  style={{ width: `${Math.max(2, quotaPct)}%`, background: 'var(--ax-accent)' }}
                />
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <input
                  className="ax-input"
                  style={{ flex: '1 1 200px' }}
                  placeholder="Optional named save label…"
                  value={saveLabel}
                  onChange={(e) => setSaveLabel(e.target.value)}
                />
                <button type="button" className="ax-btn ax-btn--primary" onClick={() => void handleExportBundle()}>
                  Export Game .axtonsave
                </button>
                <button type="button" className="ax-btn" onClick={() => void handleExportFullProfile()}>
                  Export Full Profile
                </button>
                <button type="button" className="ax-btn" onClick={() => fileInputRef.current?.click()}>
                  Import Bundle / .sav
                </button>
                <button type="button" className="ax-btn" onClick={() => void handleCleanOld()}>
                  Clean old saves
                </button>
              </div>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept=".axtonsave,.sav,.zip,application/octet-stream,application/zip"
              style={{ display: 'none' }}
              onChange={(e) => void handleFileSelected(e)}
            />

            {undoSnapshot && (
              <div className="ax-card" style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderColor: 'var(--ax-accent)' }}>
                <span>Modified Slot {undoSnapshot.slot} ({undoSnapshot.label})</span>
                <button type="button" className="ax-btn ax-btn--primary" onClick={() => void handleUndo()}>
                  Undo (5s)
                </button>
              </div>
            )}

            {confirmAction && (
              <div className="ax-card" style={{ borderColor: 'rgba(245, 158, 11, 0.7)' }}>
                <strong>
                  Confirm {confirmAction.type === 'overwrite' ? 'Overwrite' : 'Delete'} — Slot {confirmAction.slot}
                </strong>
                <div style={{ display: 'flex', gap: 10 }}>
                  <button
                    type="button"
                    className={`ax-btn ${confirmAction.type === 'delete' ? 'ax-btn--danger' : 'ax-btn--primary'}`}
                    onClick={() =>
                      confirmAction.type === 'overwrite'
                        ? void handleSaveSlot(confirmAction.slot, true)
                        : void handleDeleteSlot(confirmAction.slot, true)
                    }
                  >
                    Confirm
                  </button>
                  <button type="button" className="ax-btn" onClick={() => setConfirmAction(null)}>
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {bundlePreview && (
              <div className="ax-card" style={{ borderColor: 'var(--ax-accent)' }}>
                <strong>Import Preview — {bundlePreview.fileName}</strong>
                <div className="ax-muted">
                  CRC-32 Checksum: <code>{bundlePreview.checksum}</code> • {bundlePreview.totalBytes} B •{' '}
                  {bundlePreview.slots.length} slot(s)
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button type="button" className="ax-btn ax-btn--primary" onClick={() => void applyBundleImport()}>
                    Import All ({bundlePreview.slots.length})
                  </button>
                  <button type="button" className="ax-btn" onClick={() => void applyBundleImport(1)}>
                    Import to Slot 1
                  </button>
                  <button type="button" className="ax-btn" onClick={() => setBundlePreview(null)}>
                    Cancel
                  </button>
                </div>
              </div>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {renderSlotRow(AUTOSAVE_SLOT, autosave, true)}
              {slots.map((rec, idx) => renderSlotRow(idx + 1, rec, false))}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
