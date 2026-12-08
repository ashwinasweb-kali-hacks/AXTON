import React, { useState } from 'react';

interface VirtualKeyboardProps {
  value: string;
  suggestions: string[];
  focusedId: string | null;
  onFocusId: (id: string) => void;
  onChange: (next: string) => void;
  onDone: () => void;
}

const LETTERS_ROWS = [
  ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],
  ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l'],
  ['z', 'x', 'c', 'v', 'b', 'n', 'm'],
];

const SYMBOLS_ROWS = [
  ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
  ['-', '_', ':', '/', '.', '!', '?', '&', '+'],
  ['(', ')', '[', ']', '#', '@', '*'],
];

export const VirtualKeyboard: React.FC<VirtualKeyboardProps> = ({
  value,
  suggestions,
  focusedId,
  onFocusId,
  onChange,
  onDone,
}) => {
  const [shift, setShift] = useState(false);
  const [symbols, setSymbols] = useState(false);

  const rows = symbols ? SYMBOLS_ROWS : LETTERS_ROWS;

  return (
    <div className="ps-kbd" aria-label="On-screen keyboard">
      {suggestions.length > 0 && (
        <div className="ps-kbd-row" style={{ justifyContent: 'flex-start' }}>
          {suggestions.slice(0, 5).map((s) => {
            const fid = `vk-sug-${s}`;
            return (
              <button
                key={fid}
                type="button"
                className={`ps-kbd-key ${focusedId === fid ? 'is-focused' : ''}`}
                data-ax-focus="true"
                data-ax-id={fid}
                onFocus={() => onFocusId(fid)}
                onClick={() => onChange(s)}
              >
                {s}
              </button>
            );
          })}
        </div>
      )}

      {rows.map((row, rIdx) => (
        <div key={rIdx} className="ps-kbd-row">
          {row.map((ch) => {
            const out = shift && !symbols ? ch.toUpperCase() : ch;
            const fid = `vk-key-${ch}`;
            return (
              <button
                key={fid}
                type="button"
                className={`ps-kbd-key ${focusedId === fid ? 'is-focused' : ''}`}
                data-ax-focus="true"
                data-ax-id={fid}
                onFocus={() => onFocusId(fid)}
                onClick={() => onChange(value + out)}
              >
                {out}
              </button>
            );
          })}
        </div>
      ))}

      <div className="ps-kbd-row">
        <button
          type="button"
          className={`ps-kbd-key ${focusedId === 'vk-shift' ? 'is-focused' : ''}`}
          data-ax-focus="true"
          data-ax-id="vk-shift"
          onFocus={() => onFocusId('vk-shift')}
          onClick={() => setShift((v) => !v)}
        >
          {shift ? 'SHIFT ON' : 'Shift'}
        </button>

        <button
          type="button"
          className={`ps-kbd-key ${focusedId === 'vk-sym' ? 'is-focused' : ''}`}
          data-ax-focus="true"
          data-ax-id="vk-sym"
          onFocus={() => onFocusId('vk-sym')}
          onClick={() => setSymbols((v) => !v)}
        >
          {symbols ? 'ABC' : '123 / #'}
        </button>

        <button
          type="button"
          className={`ps-kbd-key ${focusedId === 'vk-space' ? 'is-focused' : ''}`}
          style={{ minWidth: 140 }}
          data-ax-focus="true"
          data-ax-id="vk-space"
          onFocus={() => onFocusId('vk-space')}
          onClick={() => onChange(value + ' ')}
        >
          Space
        </button>

        <button
          type="button"
          className={`ps-kbd-key ${focusedId === 'vk-del' ? 'is-focused' : ''}`}
          data-ax-focus="true"
          data-ax-id="vk-del"
          onFocus={() => onFocusId('vk-del')}
          onClick={() => onChange(value.slice(0, -1))}
        >
          Delete
        </button>

        <button
          type="button"
          className={`ps-kbd-key ${focusedId === 'vk-done' ? 'is-focused' : ''}`}
          style={{ background: '#ffffff', color: '#000000', padding: '0 16px' }}
          data-ax-focus="true"
          data-ax-id="vk-done"
          onFocus={() => onFocusId('vk-done')}
          onClick={onDone}
        >
          Done
        </button>
      </div>
    </div>
  );
};

