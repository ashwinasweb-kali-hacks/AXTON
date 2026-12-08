import type { ActionName, RemapTable } from './settings';

export type NavDirection = 'up' | 'down' | 'left' | 'right';

export interface InputCallbacks {
  onMove: (dir: NavDirection) => void;
  onConfirm: () => void;
  onBack: () => void;
  onTabPrev?: () => void;
  onTabNext?: () => void;
  onSearchTriangle?: () => void;
  onSecondarySquare?: () => void;
  onOptions?: () => void;
  onControlCenter?: () => void;
  onAnyInput: () => void;
}

const DIRECTION_BY_WASD: Record<string, NavDirection> = {
  KeyW: 'up',
  KeyS: 'down',
  KeyA: 'left',
  KeyD: 'right',
};

export function findNextFocusable(
  currentEl: HTMLElement | null,
  dir: NavDirection,
  container: ParentNode = document
): HTMLElement | null {
  const candidates = Array.from(container.querySelectorAll<HTMLElement>('[data-ax-focus]')).filter(
    (el) => {
      if ((el as HTMLButtonElement).disabled) return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    }
  );

  if (candidates.length === 0) return null;
  if (!currentEl || !candidates.includes(currentEl)) return candidates[0];

  const cur = currentEl.getBoundingClientRect();
  const cx = cur.left + cur.width / 2;
  const cy = cur.top + cur.height / 2;

  let best: HTMLElement | null = null;
  let bestScore = Infinity;

  for (const el of candidates) {
    if (el === currentEl) continue;
    const r = el.getBoundingClientRect();
    const tx = r.left + r.width / 2;
    const ty = r.top + r.height / 2;
    const dx = tx - cx;
    const dy = ty - cy;

    let inCone = false;
    let primary = 0;
    let secondary = 0;

    if (dir === 'right') {
      inCone = dx > 8;
      primary = dx;
      secondary = Math.abs(dy);
    } else if (dir === 'left') {
      inCone = dx < -8;
      primary = -dx;
      secondary = Math.abs(dy);
    } else if (dir === 'down') {
      inCone = dy > 8;
      primary = dy;
      secondary = Math.abs(dx);
    } else {
      inCone = dy < -8;
      primary = -dy;
      secondary = Math.abs(dx);
    }

    if (!inCone) continue;

    const score = primary + secondary * 2.4;
    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }

  return best;
}

export function attachUnifiedInput(
  remapRef: { current: RemapTable },
  pausedRef: { current: boolean },
  cb: InputCallbacks
): () => void {
  const matchAction = (code: string, key: string): ActionName | null => {
    const r = remapRef.current;
    if (code === r.up || key === r.up || code === 'ArrowUp') return 'up';
    if (code === r.down || key === r.down || code === 'ArrowDown') return 'down';
    if (code === r.left || key === r.left || code === 'ArrowLeft') return 'left';
    if (code === r.right || key === r.right || code === 'ArrowRight') return 'right';
    if (code === r.confirm || key === r.confirm || code === 'Enter') return 'confirm';
    if (code === r.back || key === r.back || code === 'Escape' || code === 'Backspace') return 'back';
    return DIRECTION_BY_WASD[code] ?? null;
  };

  const onKeyDown = (e: KeyboardEvent) => {
    cb.onAnyInput();
    if (pausedRef.current) return;

    const target = e.target as HTMLElement | null;
    const isTyping =
      target &&
      (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT') &&
      (target as HTMLInputElement).type !== 'button';

    if (isTyping) {
      if (e.code === 'Escape') {
        e.preventDefault();
        target.blur();
        cb.onBack();
      }
      return;
    }

    if (e.code === 'Tab') {
      e.preventDefault();
      cb.onMove(e.shiftKey ? 'left' : 'right');
      return;
    }

    if (e.code === 'BracketLeft') {
      e.preventDefault();
      cb.onTabPrev?.();
      return;
    }
    if (e.code === 'BracketRight') {
      e.preventDefault();
      cb.onTabNext?.();
      return;
    }
    if (e.code === 'KeyM' || e.code === 'F1') {
      e.preventDefault();
      cb.onControlCenter?.();
      return;
    }
    if (e.code === 'F3') {
      e.preventDefault();
      cb.onSearchTriangle?.();
      return;
    }
    if (e.code === 'KeyO') {
      e.preventDefault();
      cb.onOptions?.();
      return;
    }

    const action = matchAction(e.code, e.key);
    if (!action) return;

    if (action === 'up' || action === 'down' || action === 'left' || action === 'right') {
      e.preventDefault();
      cb.onMove(action);
    } else if (action === 'confirm') {
      e.preventDefault();
      cb.onConfirm();
    } else if (action === 'back') {
      e.preventDefault();
      cb.onBack();
    }
  };

  window.addEventListener('keydown', onKeyDown);

  let rafId = 0;
  let lastRepeat = 0;
  const prevButtons = new Map<number, boolean[]>();

  const pollGamepad = (now: number) => {
    if (!pausedRef.current && typeof navigator.getGamepads === 'function') {
      const pads = navigator.getGamepads();
      for (let pi = 0; pi < pads.length; pi++) {
        const gp = pads[pi];
        if (!gp) continue;

        const prev = prevButtons.get(pi) ?? [];
        const pressed = gp.buttons.map((b) => b.pressed);
        const justPressed = (idx: number) => Boolean(pressed[idx] && !prev[idx]);

        if (justPressed(12)) {
          cb.onAnyInput();
          cb.onMove('up');
          lastRepeat = now;
        } else if (justPressed(13)) {
          cb.onAnyInput();
          cb.onMove('down');
          lastRepeat = now;
        } else if (justPressed(14)) {
          cb.onAnyInput();
          cb.onMove('left');
          lastRepeat = now;
        } else if (justPressed(15)) {
          cb.onAnyInput();
          cb.onMove('right');
          lastRepeat = now;
        } else if (gp.axes.length >= 2 && now - lastRepeat > 190) {
          const ax = gp.axes[0];
          const ay = gp.axes[1];
          if (ay < -0.65) {
            cb.onAnyInput();
            cb.onMove('up');
            lastRepeat = now;
          } else if (ay > 0.65) {
            cb.onAnyInput();
            cb.onMove('down');
            lastRepeat = now;
          } else if (ax < -0.65) {
            cb.onAnyInput();
            cb.onMove('left');
            lastRepeat = now;
          } else if (ax > 0.65) {
            cb.onAnyInput();
            cb.onMove('right');
            lastRepeat = now;
          }
        }

        // Cross=0, Circle=1, Square=2, Triangle=3, L1=4, R1=5, Options=9, Home/PS=16
        if (justPressed(0)) {
          cb.onAnyInput();
          cb.onConfirm();
        }
        if (justPressed(1)) {
          cb.onAnyInput();
          cb.onBack();
        }
        if (justPressed(2)) {
          cb.onAnyInput();
          cb.onSecondarySquare?.();
        }
        if (justPressed(3)) {
          cb.onAnyInput();
          cb.onSearchTriangle?.();
        }
        if (justPressed(4)) {
          cb.onAnyInput();
          cb.onTabPrev?.();
        }
        if (justPressed(5)) {
          cb.onAnyInput();
          cb.onTabNext?.();
        }
        if (justPressed(9)) {
          cb.onAnyInput();
          cb.onOptions?.();
        }
        if (justPressed(16)) {
          cb.onAnyInput();
          cb.onControlCenter?.();
        }

        prevButtons.set(pi, pressed);
      }
    }
    rafId = requestAnimationFrame(pollGamepad);
  };

  rafId = requestAnimationFrame(pollGamepad);

  return () => {
    window.removeEventListener('keydown', onKeyDown);
    if (rafId) cancelAnimationFrame(rafId);
  };
}
