// Subtle original Web Audio API UI feedback sounds (no proprietary Sony audio).

let audioCtx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!audioCtx) {
    try {
      audioCtx = new Ctor();
    } catch {
      return null;
    }
  }
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume().catch(() => undefined);
  }
  return audioCtx;
}

function playTone(freq: number, durationSec: number, gainPeak = 0.035): void {
  const ctx = getCtx();
  if (!ctx) return;
  try {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, ctx.currentTime);
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(gainPeak, ctx.currentTime + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + durationSec);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + durationSec + 0.01);
  } catch {
    // ignore audio block
  }
}

export function playNavTick(enabled: boolean): void {
  if (!enabled) return;
  playTone(520, 0.045, 0.025);
}

export function playConfirmTone(enabled: boolean): void {
  if (!enabled) return;
  playTone(680, 0.075, 0.035);
}

export function playBackTone(enabled: boolean): void {
  if (!enabled) return;
  playTone(360, 0.07, 0.03);
}

