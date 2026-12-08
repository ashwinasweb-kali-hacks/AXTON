export interface ConnectedGamepadInfo {
  index: number;
  id: string;
  shortName: string;
  lx: number;
  ly: number;
  rx: number;
  ry: number;
  pressedLabels: string[];
  source: 'web' | 'native';
}

export type MicStatus =
  | 'idle'
  | 'requesting'
  | 'live'
  | 'muted'
  | 'denied'
  | 'unavailable';

const BUTTON_LABELS = [
  '✕',
  '○',
  '□',
  '△',
  'L1',
  'R1',
  'L2',
  'R2',
  'Share',
  'Options',
  'L3',
  'R3',
  'Up',
  'Down',
  'Left',
  'Right',
  'PS',
];

export function shortGamepadName(rawId: string): string {
  const lower = rawId.toLowerCase();
  if (lower.includes('054c') && lower.includes('0ce6')) return 'DualSense Controller';
  if (lower.includes('054c') && (lower.includes('05c4') || lower.includes('09cc'))) {
    return 'DualShock 4';
  }
  if (lower.includes('045e') || lower.includes('xbox')) return 'Xbox Controller';
  if (lower.includes('nintendo') || lower.includes('057e')) return 'Switch Pro Controller';
  if (lower.includes('8bitdo')) return '8BitDo Controller';
  const cleaned = rawId.replace(/\s*\(.*?\)/g, '').trim();
  return cleaned.length > 0 ? cleaned.slice(0, 26) : 'Wireless Controller';
}

export function snapshotGamepads(): ConnectedGamepadInfo[] {
  const result: ConnectedGamepadInfo[] = [];
  if (typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function') {
    const pads = navigator.getGamepads();
    for (let i = 0; i < pads.length; i += 1) {
      const g = pads[i];
      if (!g || !g.connected) continue;
      const pressedLabels: string[] = [];
      for (let b = 0; b < Math.min(g.buttons.length, BUTTON_LABELS.length); b += 1) {
        if (g.buttons[b]?.pressed) pressedLabels.push(BUTTON_LABELS[b]);
      }
      result.push({
        index: g.index,
        id: g.id,
        shortName: shortGamepadName(g.id),
        lx: Math.round((g.axes[0] ?? 0) * 100) / 100,
        ly: Math.round((g.axes[1] ?? 0) * 100) / 100,
        rx: Math.round((g.axes[2] ?? 0) * 100) / 100,
        ry: Math.round((g.axes[3] ?? 0) * 100) / 100,
        pressedLabels,
        source: 'web',
      });
    }
  }

  // Also include Android InputManager native controllers if WebView hasn't woken them yet
  if (typeof window !== 'undefined' && typeof window.AxtonBridge?.getConnectedGamepads === 'function') {
    try {
      const raw = window.AxtonBridge.getConnectedGamepads();
      const parsed = JSON.parse(raw) as Array<{ id: number; name?: string }>;
      for (const np of parsed) {
        const name = np.name || 'Bluetooth Controller';
        const already = result.some(
          (p) => p.id.toLowerCase().includes(name.toLowerCase()) || p.shortName === shortGamepadName(name)
        );
        if (!already) {
          result.push({
            index: result.length,
            id: name,
            shortName: shortGamepadName(name),
            lx: 0,
            ly: 0,
            rx: 0,
            ry: 0,
            pressedLabels: [],
            source: 'native',
          });
        }
      }
    } catch {
      // ignore malformed JSON
    }
  }

  return result;
}

export class MicController {
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private freqBins: Uint8Array<ArrayBuffer> | null = null;
  private status: MicStatus = 'idle';
  private onStatus: (s: MicStatus) => void;

  constructor(onStatus: (s: MicStatus) => void) {
    this.onStatus = onStatus;
  }

  getStatus(): MicStatus {
    return this.status;
  }

  private setStatus(s: MicStatus) {
    this.status = s;
    this.onStatus(s);
  }

  private ensureAndroidPermission(): Promise<boolean> {
    if (typeof window === 'undefined') return Promise.resolve(true);
    const bridge = window.AxtonBridge;
    if (!bridge?.requestMicPermission) return Promise.resolve(true);
    if (bridge.hasMicPermission?.()) return Promise.resolve(true);

    return new Promise((resolve) => {
      const w = window as Window & { __axtonOnMicPermission?: (granted: boolean) => void };
      const timer = window.setTimeout(() => {
        delete w.__axtonOnMicPermission;
        resolve(Boolean(bridge.hasMicPermission?.()));
      }, 15000);
      w.__axtonOnMicPermission = (granted: boolean) => {
        window.clearTimeout(timer);
        delete w.__axtonOnMicPermission;
        resolve(granted);
      };
      bridge.requestMicPermission?.();
    });
  }

  async connect(startMuted = false): Promise<boolean> {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      this.setStatus('unavailable');
      return false;
    }
    this.setStatus('requesting');
    const androidOk = await this.ensureAndroidPermission();
    if (!androidOk) {
      this.setStatus('denied');
      return false;
    }

    try {
      this.stopStreamOnly();
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      this.stream = stream;
      stream.getAudioTracks().forEach((tr) => {
        tr.enabled = !startMuted;
      });

      const AudioCtx =
        window.AudioContext ||
        (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        if (ctx.state === 'suspended') {
          await ctx.resume().catch(() => undefined);
        }
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 64;
        analyser.smoothingTimeConstant = 0.72;
        source.connect(analyser);
        this.ctx = ctx;
        this.analyser = analyser;
        this.freqBins = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
      }

      this.setStatus(startMuted ? 'muted' : 'live');
      return true;
    } catch {
      this.setStatus('denied');
      return false;
    }
  }

  setMuted(muted: boolean): void {
    if (this.stream) {
      this.stream.getAudioTracks().forEach((tr) => {
        tr.enabled = !muted;
      });
      this.setStatus(muted ? 'muted' : 'live');
    } else if (!muted) {
      void this.connect(false);
    } else {
      this.setStatus('muted');
    }
  }

  readLevels(bars = 5): number[] {
    if (this.status !== 'live' || !this.analyser || !this.freqBins) {
      return Array.from({ length: bars }, () => 0.14);
    }
    this.analyser.getByteFrequencyData(this.freqBins);
    const out: number[] = [];
    const step = Math.max(1, Math.floor(this.freqBins.length / (bars * 2)));
    for (let i = 0; i < bars; i += 1) {
      const v = this.freqBins[i * step] ?? 0;
      out.push(Math.max(0.18, Math.min(1, v / 190)));
    }
    return out;
  }

  private stopStreamOnly(): void {
    if (this.stream) {
      this.stream.getTracks().forEach((tr) => tr.stop());
      this.stream = null;
    }
    if (this.ctx) {
      void this.ctx.close().catch(() => undefined);
      this.ctx = null;
    }
    this.analyser = null;
    this.freqBins = null;
  }

  dispose(): void {
    this.stopStreamOnly();
    this.setStatus('idle');
  }
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionInstanceLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
}

export function startVoiceSearch(
  onTranscript: (text: string) => void,
  onDone: (errMsg?: string) => void
): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as Window & {
    SpeechRecognition?: new () => SpeechRecognitionInstanceLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionInstanceLike;
  };
  const Rec = w.SpeechRecognition || w.webkitSpeechRecognition;
  if (!Rec) {
    onDone('Voice recognition unavailable on this WebView — type or use Virtual Keyboard');
    return false;
  }
  try {
    const rec = new Rec();
    rec.lang = 'en-US';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    let handled = false;
    rec.onresult = (ev) => {
      handled = true;
      const text = ev.results[0]?.[0]?.transcript?.trim() ?? '';
      if (text) onTranscript(text);
      onDone();
    };
    rec.onerror = () => {
      if (!handled) onDone('Voice capture timed out or permission needed');
    };
    rec.onend = () => {
      if (!handled) onDone();
    };
    rec.start();
    return true;
  } catch {
    onDone('Could not start voice search');
    return false;
  }
}

