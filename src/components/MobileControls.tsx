import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { ActionName, RemapTable } from '../lib/settings';

export type PadLayout = 'full' | 'left' | 'right';

export interface VirtualGamepadPacket {
  type: 'axton-input';
  stick: { x: number; y: number };
  gyro: { yaw: number; pitch: number; tiltSteer: boolean };
  buttons: Record<string, boolean>;
}

interface MobileControlsProps {
  hapticsOff: boolean;
  remap: RemapTable;
  layout: PadLayout;
  gyroSensitivity: number;
  gyroInvert: boolean;
  tiltSteer: boolean;
  iframeRef: React.RefObject<HTMLIFrameElement | null>;
  onChangeLayout: (next: PadLayout) => void;
  onChangeGyro: (patch: { sensitivity?: number; invert?: boolean; tiltSteer?: boolean }) => void;
  onVirtualAction: (action: ActionName | 'start' | 'select', detail?: string) => void;
}

const DEADZONE = 0.16;
const MAX_RADIUS = 38;

export const MobileControls: React.FC<MobileControlsProps> = ({
  hapticsOff,
  remap,
  layout,
  gyroSensitivity,
  gyroInvert,
  tiltSteer,
  iframeRef,
  onChangeLayout,
  onChangeGyro,
  onVirtualAction,
}) => {
  const stickRef = useRef<HTMLDivElement | null>(null);
  const [stickOffset, setStickOffset] = useState({ px: 0, py: 0, nx: 0, ny: 0 });
  const [sensorsEnabled, setSensorsEnabled] = useState(false);
  const [gyroReadout, setGyroReadout] = useState({ yaw: 0, pitch: 0 });
  const [heldButtons, setHeldButtons] = useState<Record<string, boolean>>({});

  const activeDirKeysRef = useRef<Set<ActionName>>(new Set());
  const pulseTimerRef = useRef<number>(0);
  const lastZoneRef = useRef<boolean>(false);

  const vibrateTick = useCallback(
    (ms = 12) => {
      if (!hapticsOff && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(ms);
      }
    },
    [hapticsOff]
  );

  const postToIframe = useCallback(
    (packet: VirtualGamepadPacket) => {
      try {
        iframeRef.current?.contentWindow?.postMessage(packet, '*');
      } catch {
        // cross-origin safe ignore
      }
      window.dispatchEvent(new CustomEvent('axton-virtual-input', { detail: packet }));
    },
    [iframeRef]
  );

  const emitPacket = useCallback(
    (nx: number, ny: number, yaw: number, pitch: number, buttons: Record<string, boolean>) => {
      postToIframe({
        type: 'axton-input',
        stick: { x: nx, y: ny },
        gyro: { yaw, pitch, tiltSteer },
        buttons,
      });
    },
    [postToIframe, tiltSteer]
  );

  const syncStickDirections = useCallback(
    (nx: number, ny: number) => {
      const nextDirs = new Set<ActionName>();
      if (ny < -0.38) nextDirs.add('up');
      if (ny > 0.38) nextDirs.add('down');
      if (nx < -0.38) nextDirs.add('left');
      if (nx > 0.38) nextDirs.add('right');

      for (const prev of activeDirKeysRef.current) {
        if (!nextDirs.has(prev)) {
          const code = remap[prev];
          window.dispatchEvent(new KeyboardEvent('keyup', { code, key: code, bubbles: true }));
        }
      }
      for (const cur of nextDirs) {
        if (!activeDirKeysRef.current.has(cur)) {
          const code = remap[cur];
          window.dispatchEvent(new KeyboardEvent('keydown', { code, key: code, bubbles: true }));
        }
      }
      activeDirKeysRef.current = nextDirs;
    },
    [remap]
  );

  const updateStickFromPointer = (clientX: number, clientY: number) => {
    const el = stickRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > MAX_RADIUS) {
      const scale = MAX_RADIUS / dist;
      dx *= scale;
      dy *= scale;
    }

    let nx = Number((dx / MAX_RADIUS).toFixed(2));
    let ny = Number((dy / MAX_RADIUS).toFixed(2));
    const mag = Math.hypot(nx, ny);
    const outsideDeadzone = mag >= DEADZONE;

    if (!outsideDeadzone) {
      nx = 0;
      ny = 0;
    }

    if (outsideDeadzone && !lastZoneRef.current) {
      vibrateTick(10);
    }
    lastZoneRef.current = outsideDeadzone;

    setStickOffset({ px: Math.round(dx), py: Math.round(dy), nx, ny });
    syncStickDirections(nx, ny);
    emitPacket(nx, ny, gyroReadout.yaw, gyroReadout.pitch, heldButtons);
  };

  const resetStick = () => {
    lastZoneRef.current = false;
    setStickOffset({ px: 0, py: 0, nx: 0, ny: 0 });
    syncStickDirections(0, 0);
    emitPacket(0, 0, gyroReadout.yaw, gyroReadout.pitch, heldButtons);
  };

  const pressButton = (btnId: string, action?: ActionName | 'start' | 'select') => {
    vibrateTick(14);
    const nextHeld = { ...heldButtons, [btnId]: true };
    setHeldButtons(nextHeld);
    emitPacket(stickOffset.nx, stickOffset.ny, gyroReadout.yaw, gyroReadout.pitch, nextHeld);

    if (action) {
      onVirtualAction(action, btnId);
      if (action !== 'start' && action !== 'select') {
        const code = remap[action];
        window.dispatchEvent(new KeyboardEvent('keydown', { code, key: code, bubbles: true }));
      }
    }

    // Held button pulse haptics
    if (pulseTimerRef.current) window.clearInterval(pulseTimerRef.current);
    if (!hapticsOff && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      pulseTimerRef.current = window.setInterval(() => {
        navigator.vibrate([10, 50]);
      }, 140);
    }
  };

  const releaseButton = (btnId: string, action?: ActionName | 'start' | 'select') => {
    if (pulseTimerRef.current) {
      window.clearInterval(pulseTimerRef.current);
      pulseTimerRef.current = 0;
    }
    const nextHeld = { ...heldButtons, [btnId]: false };
    setHeldButtons(nextHeld);
    emitPacket(stickOffset.nx, stickOffset.ny, gyroReadout.yaw, gyroReadout.pitch, nextHeld);

    if (action && action !== 'start' && action !== 'select') {
      const code = remap[action];
      window.dispatchEvent(new KeyboardEvent('keyup', { code, key: code, bubbles: true }));
    }
  };

  useEffect(() => {
    return () => {
      if (pulseTimerRef.current) window.clearInterval(pulseTimerRef.current);
    };
  }, []);

  // DeviceOrientation gyro / tilt-steer listener
  useEffect(() => {
    if (!sensorsEnabled) return;
    const onTilt = (e: DeviceOrientationEvent) => {
      const rawGamma = e.gamma ?? 0; // left-right tilt (-90..90)
      const rawBeta = e.beta ?? 0; // front-back tilt (-180..180)
      const inv = gyroInvert ? -1 : 1;
      const yaw = Number(Math.max(-1, Math.min(1, (rawGamma / 45) * gyroSensitivity)).toFixed(2));
      const pitch = Number(
        Math.max(-1, Math.min(1, ((rawBeta - 35) / 45) * gyroSensitivity * inv)).toFixed(2)
      );
      setGyroReadout({ yaw, pitch });
      emitPacket(
        tiltSteer ? yaw : stickOffset.nx,
        stickOffset.ny,
        yaw,
        pitch,
        heldButtons
      );
    };

    window.addEventListener('deviceorientation', onTilt, { passive: true });
    return () => window.removeEventListener('deviceorientation', onTilt);
  }, [
    sensorsEnabled,
    gyroSensitivity,
    gyroInvert,
    tiltSteer,
    stickOffset.nx,
    stickOffset.ny,
    heldButtons,
    emitPacket,
  ]);

  const enableSensors = async () => {
    vibrateTick(15);
    try {
      const doe = DeviceOrientationEvent as unknown as {
        requestPermission?: () => Promise<'granted' | 'denied'>;
      };
      if (typeof doe?.requestPermission === 'function') {
        const res = await doe.requestPermission();
        if (res !== 'granted') return;
      }
      setSensorsEnabled((s) => !s);
    } catch {
      setSensorsEnabled((s) => !s);
    }
  };

  const showLeft = layout === 'full' || layout === 'left';
  const showRight = layout === 'full' || layout === 'right';

  return (
    <div className="ax-mobile-controls" aria-label="Virtual Gamepad and Sensors">
      {/* Top Row: L2/L1, Select/Start, Sensor Bar, R1/R2 */}
      <div className="ax-shoulder-row">
        <div className="ax-shoulder-group">
          {showLeft && (
            <>
              <button
                type="button"
                className={`ax-pad-btn ${heldButtons.L2 ? 'is-active' : ''}`}
                onPointerDown={() => pressButton('L2')}
                onPointerUp={() => releaseButton('L2')}
                onPointerCancel={() => releaseButton('L2')}
              >
                L2
              </button>
              <button
                type="button"
                className={`ax-pad-btn ${heldButtons.L1 ? 'is-active' : ''}`}
                onPointerDown={() => pressButton('L1')}
                onPointerUp={() => releaseButton('L1')}
                onPointerCancel={() => releaseButton('L1')}
              >
                L1
              </button>
            </>
          )}
          <button
            type="button"
            className="ax-pad-btn"
            onPointerDown={() => pressButton('Select', 'select')}
            onPointerUp={() => releaseButton('Select', 'select')}
          >
            SEL
          </button>
          <button
            type="button"
            className="ax-pad-btn"
            onPointerDown={() => pressButton('Start', 'start')}
            onPointerUp={() => releaseButton('Start', 'start')}
          >
            START
          </button>
        </div>

        {/* Sensor + Layout Bar */}
        <div className="ax-sensor-bar">
          <button
            type="button"
            className="ax-chip"
            style={{
              cursor: 'pointer',
              minHeight: 36,
              background: sensorsEnabled ? 'var(--ax-accent)' : undefined,
              color: sensorsEnabled ? '#000' : undefined,
            }}
            onClick={() => void enableSensors()}
          >
            {sensorsEnabled ? `Gyro ON (${gyroReadout.yaw}, ${gyroReadout.pitch})` : 'Enable Gyro'}
          </button>

          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            Sens
            <input
              type="range"
              min="0.5"
              max="3"
              step="0.25"
              value={gyroSensitivity}
              onChange={(e) => onChangeGyro({ sensitivity: Number(e.target.value) })}
              style={{ width: 64 }}
            />
          </label>

          <button
            type="button"
            className="ax-chip"
            style={{ cursor: 'pointer', minHeight: 36 }}
            onClick={() => onChangeGyro({ invert: !gyroInvert })}
          >
            {gyroInvert ? 'Inv:Y' : 'Inv:N'}
          </button>

          <button
            type="button"
            className="ax-chip"
            style={{
              cursor: 'pointer',
              minHeight: 36,
              background: tiltSteer ? '#22c55e' : undefined,
              color: tiltSteer ? '#000' : undefined,
            }}
            onClick={() => onChangeGyro({ tiltSteer: !tiltSteer })}
          >
            {tiltSteer ? 'Tilt Steer ON' : 'Tilt Steer'}
          </button>

          <button
            type="button"
            className="ax-chip"
            style={{ cursor: 'pointer', minHeight: 36 }}
            onClick={() =>
              onChangeLayout(layout === 'full' ? 'left' : layout === 'left' ? 'right' : 'full')
            }
          >
            Pad: {layout.toUpperCase()}
          </button>
        </div>

        {showRight && (
          <div className="ax-shoulder-group">
            <button
              type="button"
              className={`ax-pad-btn ${heldButtons.R1 ? 'is-active' : ''}`}
              onPointerDown={() => pressButton('R1')}
              onPointerUp={() => releaseButton('R1')}
              onPointerCancel={() => releaseButton('R1')}
            >
              R1
            </button>
            <button
              type="button"
              className={`ax-pad-btn ${heldButtons.R2 ? 'is-active' : ''}`}
              onPointerDown={() => pressButton('R2')}
              onPointerUp={() => releaseButton('R2')}
              onPointerCancel={() => releaseButton('R2')}
            >
              R2
            </button>
          </div>
        )}
      </div>

      {/* Bottom Row: Analog Stick + Face ABXY Cluster */}
      <div className="ax-pad-bottom">
        {showLeft ? (
          <div
            ref={stickRef}
            className="ax-stick-base"
            aria-label="Analog Thumbstick"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              updateStickFromPointer(e.clientX, e.clientY);
            }}
            onPointerMove={(e) => {
              if (e.buttons === 0 && e.pointerType === 'mouse') return;
              if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                updateStickFromPointer(e.clientX, e.clientY);
              }
            }}
            onPointerUp={resetStick}
            onPointerCancel={resetStick}
          >
            <div
              className="ax-stick-thumb"
              style={{
                transform: `translate3d(${stickOffset.px}px, ${stickOffset.py}px, 0)`,
              }}
            />
          </div>
        ) : (
          <div />
        )}

        {showRight ? (
          <div className="ax-mobile-right">
            <div className="ax-abxy">
              <button
                type="button"
                className={`ax-pad-btn ${heldButtons.X ? 'is-active' : ''}`}
                aria-label="Button X"
                onPointerDown={() => pressButton('X', 'actionX')}
                onPointerUp={() => releaseButton('X', 'actionX')}
                onPointerCancel={() => releaseButton('X', 'actionX')}
              >
                X
              </button>
              <button
                type="button"
                className={`ax-pad-btn ${heldButtons.Y ? 'is-active' : ''}`}
                aria-label="Button Y"
                onPointerDown={() => pressButton('Y', 'actionY')}
                onPointerUp={() => releaseButton('Y', 'actionY')}
                onPointerCancel={() => releaseButton('Y', 'actionY')}
              >
                Y
              </button>
              <button
                type="button"
                className={`ax-pad-btn ${heldButtons.A ? 'is-active' : ''}`}
                aria-label="Button A Confirm"
                style={{ borderColor: 'rgba(76, 194, 255, 0.55)' }}
                onPointerDown={() => pressButton('A', 'confirm')}
                onPointerUp={() => releaseButton('A', 'confirm')}
                onPointerCancel={() => releaseButton('A', 'confirm')}
              >
                A
              </button>
              <button
                type="button"
                className={`ax-pad-btn ${heldButtons.B ? 'is-active' : ''}`}
                aria-label="Button B Back"
                onPointerDown={() => pressButton('B', 'back')}
                onPointerUp={() => releaseButton('B', 'back')}
                onPointerCancel={() => releaseButton('B', 'back')}
              >
                B
              </button>
            </div>
          </div>
        ) : (
          <div />
        )}
      </div>
    </div>
  );
};
