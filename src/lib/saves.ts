import { buildZipBlob, hexChecksum, parseZipBytes } from './zip';

export interface SaveVersion {
  ts: number;
  sizeBytes: number;
  checksum: string;
  blob: Blob;
}

export interface SaveSlot {
  id: string;
  slug: string;
  slot: number; // 0 = Autosave (locked on top), 1..10 = User slots
  label: string;
  ts: number;
  thumb: string;
  playtime: number; // seconds
  versions: SaveVersion[]; // up to 3 most recent versions
}

export interface BundlePreview {
  kind: 'bundle' | 'profile' | 'single';
  fileName: string;
  checksum: string;
  totalBytes: number;
  slots: Array<{
    slug?: string;
    slot: number;
    label: string;
    ts: number;
    playtime: number;
    data: Uint8Array;
  }>;
}

export const AUTOSAVE_SLOT = 0;
export const MAX_USER_SLOTS = 10;
export const MAX_VERSIONS_PER_SLOT = 3;

const DB_NAME = 'axton-saves-db-v2';
const DB_VERSION = 1;
const STORE_NAME = 'slots';

function openSavesDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('by_slug', 'slug', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open saves DB'));
  });
}

export function makeSlotId(slug: string, slot: number): string {
  return `${slug}:slot-${slot}`;
}

export function formatPlaytime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`;
  return `${String(m).padStart(2, '0')}m ${String(rem).padStart(2, '0')}s`;
}

export function createPlayerThumbnail(title: string, slot: number, label: string): string {
  if (typeof document === 'undefined') return '';
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 144;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const grad = ctx.createLinearGradient(0, 0, 256, 144);
  grad.addColorStop(0, '#141418');
  grad.addColorStop(1, slot === AUTOSAVE_SLOT ? '#103248' : '#1b2234');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 144);

  ctx.strokeStyle = '#4cc2ff';
  ctx.lineWidth = 2;
  ctx.strokeRect(4, 4, 248, 136);

  ctx.fillStyle = '#4cc2ff';
  ctx.font = 'bold 13px system-ui, sans-serif';
  ctx.fillText(slot === AUTOSAVE_SLOT ? 'AUTOSAVE (LOCKED)' : `SLOT ${slot}`, 14, 28);

  ctx.fillStyle = '#f2f2f5';
  ctx.font = '700 15px system-ui, sans-serif';
  ctx.fillText(title.slice(0, 24), 14, 62);

  ctx.fillStyle = '#cbd5e1';
  ctx.font = '12px system-ui, sans-serif';
  ctx.fillText(label.slice(0, 28), 14, 88);

  ctx.fillStyle = '#98a0b0';
  ctx.font = '11px system-ui, sans-serif';
  ctx.fillText(new Date().toLocaleString(), 14, 120);

  return canvas.toDataURL('image/png');
}

async function computeBlobChecksum(blob: Blob): Promise<string> {
  const buf = await blob.arrayBuffer();
  return hexChecksum(new Uint8Array(buf));
}

export async function listGameSaves(slug: string): Promise<{
  autosave: SaveSlot | null;
  slots: Array<SaveSlot | null>;
}> {
  const slots: Array<SaveSlot | null> = Array(MAX_USER_SLOTS).fill(null);
  let autosave: SaveSlot | null = null;

  try {
    const db = await openSavesDb();
    const tx = db.transaction(STORE_NAME, 'readonly');
    const index = tx.objectStore(STORE_NAME).index('by_slug');
    const records = await new Promise<SaveSlot[]>((resolve, reject) => {
      const req = index.getAll(slug);
      req.onsuccess = () => resolve((req.result as SaveSlot[]) ?? []);
      req.onerror = () => reject(req.error);
    });
    db.close();

    for (const rec of records) {
      if (rec.slot === AUTOSAVE_SLOT) {
        autosave = rec;
      } else if (rec.slot >= 1 && rec.slot <= MAX_USER_SLOTS) {
        slots[rec.slot - 1] = rec;
      }
    }
  } catch {
    // Graceful fallback if IndexedDB restricted
  }

  return { autosave, slots };
}

export async function getSaveSlot(slug: string, slot: number): Promise<SaveSlot | null> {
  try {
    const db = await openSavesDb();
    const tx = db.transaction(STORE_NAME, 'readonly');
    const rec = await new Promise<SaveSlot | undefined>((resolve, reject) => {
      const req = tx.objectStore(STORE_NAME).get(makeSlotId(slug, slot));
      req.onsuccess = () => resolve(req.result as SaveSlot | undefined);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return rec ?? null;
  } catch {
    return null;
  }
}

export async function writeSaveSlot(params: {
  slug: string;
  title: string;
  slot: number;
  label?: string;
  playtime?: number;
  customBytes?: Uint8Array;
}): Promise<SaveSlot> {
  const { slug, title, slot, label, playtime = 0, customBytes } = params;
  const existing = await getSaveSlot(slug, slot);
  const ts = Date.now();
  const resolvedLabel =
    slot === AUTOSAVE_SLOT
      ? 'Autosave'
      : label?.trim() || existing?.label || `Save Slot ${slot}`;

  const rawBytes =
    customBytes ??
    new TextEncoder().encode(
      JSON.stringify({
        magic: 'AXTON_SAV_V2',
        slug,
        slot,
        label: resolvedLabel,
        playtime,
        ts,
      })
    );
  const copy = new Uint8Array(rawBytes.byteLength);
  copy.set(rawBytes);
  const blob = new Blob([copy.buffer], { type: 'application/octet-stream' });
  const checksum = hexChecksum(copy);

  const newVersion: SaveVersion = {
    ts,
    sizeBytes: blob.size,
    checksum,
    blob,
  };

  const prevVersions = existing?.versions ?? [];
  const versions = [newVersion, ...prevVersions].slice(0, MAX_VERSIONS_PER_SLOT);

  const record: SaveSlot = {
    id: makeSlotId(slug, slot),
    slug,
    slot,
    label: resolvedLabel,
    ts,
    thumb: createPlayerThumbnail(title, slot, resolvedLabel),
    playtime,
    versions,
  };

  const db = await openSavesDb();
  const tx = db.transaction(STORE_NAME, 'readwrite');
  await new Promise<void>((resolve, reject) => {
    const req = tx.objectStore(STORE_NAME).put(record);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
  db.close();
  return record;
}

export async function restoreSlotSnapshot(snapshot: SaveSlot): Promise<void> {
  const db = await openSavesDb();
  const tx = db.transaction(STORE_NAME, 'readwrite');
  await new Promise<void>((resolve, reject) => {
    const req = tx.objectStore(STORE_NAME).put(snapshot);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
  db.close();
}

export async function rollbackSlotVersion(
  slug: string,
  slot: number,
  versionIndex: number
): Promise<SaveSlot | null> {
  const existing = await getSaveSlot(slug, slot);
  if (!existing || !existing.versions[versionIndex]) return null;
  const chosen = existing.versions[versionIndex];
  const rest = existing.versions.filter((_, idx) => idx !== versionIndex);
  const updated: SaveSlot = {
    ...existing,
    ts: chosen.ts,
    versions: [chosen, ...rest].slice(0, MAX_VERSIONS_PER_SLOT),
  };
  await restoreSlotSnapshot(updated);
  return updated;
}

export async function deleteSaveSlot(slug: string, slot: number): Promise<void> {
  if (slot === AUTOSAVE_SLOT) {
    throw new Error('Autosave slot is locked and cannot be deleted');
  }
  const db = await openSavesDb();
  const tx = db.transaction(STORE_NAME, 'readwrite');
  await new Promise<void>((resolve, reject) => {
    const req = tx.objectStore(STORE_NAME).delete(makeSlotId(slug, slot));
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
  db.close();
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Cloud-ready stub: builds and returns the .axtonsave ZIP Blob containing all slots + manifest checksum.
 */
export async function exportBundle(slug: string): Promise<{
  blob: Blob;
  filename: string;
  checksum: string;
  slotCount: number;
}> {
  const { autosave, slots } = await listGameSaves(slug);
  const allSlots = [autosave, ...slots].filter((s): s is SaveSlot => Boolean(s));
  const enc = new TextEncoder();

  const entries: Array<{ name: string; data: Uint8Array }> = [];
  const manifestSlots: Array<{
    slot: number;
    label: string;
    ts: number;
    playtime: number;
    checksum: string;
    file: string;
  }> = [];

  for (const s of allSlots) {
    const latest = s.versions[0];
    if (!latest) continue;
    const bytes = new Uint8Array(await latest.blob.arrayBuffer());
    const file = `slot-${s.slot}.sav`;
    const csum = latest.checksum || (await computeBlobChecksum(latest.blob));
    entries.push({ name: file, data: bytes });
    manifestSlots.push({
      slot: s.slot,
      label: s.label,
      ts: s.ts,
      playtime: s.playtime,
      checksum: csum,
      file,
    });
  }

  const manifestBytes = enc.encode(
    JSON.stringify(
      {
        format: 'axtonsave-v2',
        slug,
        exportedAt: Date.now(),
        slots: manifestSlots,
      },
      null,
      2
    )
  );
  entries.unshift({ name: 'manifest.json', data: manifestBytes });

  const blob = buildZipBlob(entries);
  const fullBytes = new Uint8Array(await blob.arrayBuffer());
  const checksum = hexChecksum(fullBytes);
  return {
    blob,
    filename: `${slug}-bundle.axtonsave`,
    checksum,
    slotCount: manifestSlots.length,
  };
}

/**
 * Exports ALL games' save slots across the entire AXTON profile as one .axtonsave ZIP bundle.
 */
export async function exportFullProfileBundle(): Promise<{
  blob: Blob;
  filename: string;
  checksum: string;
  slotCount: number;
}> {
  let allRecords: SaveSlot[] = [];
  try {
    const db = await openSavesDb();
    const tx = db.transaction(STORE_NAME, 'readonly');
    allRecords = await new Promise<SaveSlot[]>((resolve) => {
      const r = tx.objectStore(STORE_NAME).getAll();
      r.onsuccess = () => resolve((r.result as SaveSlot[]) ?? []);
      r.onerror = () => resolve([]);
    });
    db.close();
  } catch {
    allRecords = [];
  }

  const enc = new TextEncoder();
  const entries: Array<{ name: string; data: Uint8Array }> = [];
  const manifestSlots: Array<{
    slug: string;
    slot: number;
    label: string;
    ts: number;
    playtime: number;
    checksum: string;
    file: string;
  }> = [];

  for (const s of allRecords) {
    const latest = s.versions?.[0];
    if (!latest) continue;
    const bytes = new Uint8Array(await latest.blob.arrayBuffer());
    const file = `${s.slug}/slot-${s.slot}.sav`;
    const csum = latest.checksum || (await computeBlobChecksum(latest.blob));
    entries.push({ name: file, data: bytes });
    manifestSlots.push({
      slug: s.slug,
      slot: s.slot,
      label: s.label,
      ts: s.ts,
      playtime: s.playtime,
      checksum: csum,
      file,
    });
  }

  const manifestBytes = enc.encode(
    JSON.stringify(
      {
        format: 'axtonsave-profile-v3',
        exportedAt: Date.now(),
        slots: manifestSlots,
      },
      null,
      2
    )
  );
  entries.unshift({ name: 'manifest.json', data: manifestBytes });

  const blob = buildZipBlob(entries);
  const fullBytes = new Uint8Array(await blob.arrayBuffer());
  const checksum = hexChecksum(fullBytes);
  return {
    blob,
    filename: `axton-profile-${new Date().toISOString().slice(0, 10)}.axtonsave`,
    checksum,
    slotCount: manifestSlots.length,
  };
}

export async function inspectSaveFile(file: File): Promise<BundlePreview> {
  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);
  const fileChecksum = hexChecksum(bytes);

  // Check PKZIP magic (PK\x03\x04)
  if (bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) {
    const entries = parseZipBytes(bytes);
    const manifestEntry = entries.find((e) => e.name === 'manifest.json');
    const parsedManifest = manifestEntry
      ? (JSON.parse(new TextDecoder().decode(manifestEntry.data)) as {
          format?: string;
          slots?: Array<{ slug?: string; slot: number; label: string; ts: number; playtime: number; file: string }>;
        })
      : { slots: [] };

    const slots: BundlePreview['slots'] = [];
    for (const meta of parsedManifest.slots ?? []) {
      const dataEntry = entries.find((e) => e.name === meta.file);
      if (dataEntry) {
        slots.push({
          slug: meta.slug,
          slot: meta.slot,
          label: meta.label,
          ts: meta.ts,
          playtime: meta.playtime,
          data: dataEntry.data,
        });
      }
    }

    return {
      kind: parsedManifest.format === 'axtonsave-profile-v3' ? 'profile' : 'bundle',
      fileName: file.name,
      checksum: fileChecksum,
      totalBytes: bytes.length,
      slots,
    };
  }

  return {
    kind: 'single',
    fileName: file.name,
    checksum: fileChecksum,
    totalBytes: bytes.length,
    slots: [
      {
        slot: 1,
        label: file.name.replace(/\.(sav|axtonsave)$/i, ''),
        ts: Date.now(),
        playtime: 0,
        data: bytes,
      },
    ],
  };
}

export async function getSavesStorageQuota(): Promise<{
  usedBytes: number;
  quotaBytes: number;
  savesBytes: number;
}> {
  let savesBytes = 0;
  try {
    const db = await openSavesDb();
    const tx = db.transaction(STORE_NAME, 'readonly');
    const all = await new Promise<SaveSlot[]>((resolve) => {
      const r = tx.objectStore(STORE_NAME).getAll();
      r.onsuccess = () => resolve((r.result as SaveSlot[]) ?? []);
      r.onerror = () => resolve([]);
    });
    db.close();
    for (const rec of all) {
      for (const v of rec.versions ?? []) {
        savesBytes += v.sizeBytes || 0;
      }
    }
  } catch {
    // ignore
  }

  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      return {
        usedBytes: est.usage ?? savesBytes,
        quotaBytes: est.quota ?? 50 * 1024 * 1024,
        savesBytes,
      };
    }
  } catch {
    // ignore
  }

  return {
    usedBytes: savesBytes,
    quotaBytes: 50 * 1024 * 1024,
    savesBytes,
  };
}

/**
 * Cleans old version history (>1 per slot) across all games while preserving latest state & locked Autosave.
 */
export async function cleanOldSaves(): Promise<number> {
  let trimmedCount = 0;
  try {
    const db = await openSavesDb();
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const all = await new Promise<SaveSlot[]>((resolve) => {
      const r = store.getAll();
      r.onsuccess = () => resolve((r.result as SaveSlot[]) ?? []);
      r.onerror = () => resolve([]);
    });

    for (const rec of all) {
      if (rec.versions && rec.versions.length > 1) {
        trimmedCount += rec.versions.length - 1;
        store.put({ ...rec, versions: [rec.versions[0]] });
      }
    }

    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }
  return trimmedCount;
}
