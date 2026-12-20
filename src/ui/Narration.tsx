import { useEffect, useRef, useState } from 'react';
import { sound } from '../audio/sound';
import { SEATS, displayName } from '../data/seats';
import { useActionEffect, useSession } from '../state/RoomContext';

const LINE_MS = 2200;
const HOLD_MS = 3500;

/** いま部屋にいるゲストの名前（ナレーションや台本の {なまえ} に入れる） */
export function useGuestNames() {
  const participants = useSession((s) => s.participants);
  return SEATS.filter((s) => s.role === 'guest' && participants[s.seat]).map((s) => displayName(participants[s.seat]?.name, s.seat));
}

/**
 * ナレーション。ホストが流すと、全員の画面が暗くなり、文が一行ずつ浮かぶ。
 * 読み終えたら自然に明ける（ホストが途中で閉じることもできる）。
 */
export function Narration() {
  const [shown, setShown] = useState<{ lines: string[]; key: number } | null>(null);
  const [count, setCount] = useState(0);
  const [leaving, setLeaving] = useState(false);
  const timers = useRef<number[]>([]);

  const clear = () => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
  };
  useEffect(() => clear, []);

  const close = () => {
    clear();
    setLeaving(true);
    timers.current.push(window.setTimeout(() => (setShown(null), setLeaving(false)), 1400));
  };

  useActionEffect((action) => {
    if (action.type !== 'fx') return;
    if (action.fx === 'narrateEnd') {
      if (shown) close();
      return;
    }
    if (action.fx !== 'narrate' || !action.text) return;
    clear();
    const lines = action.text.split('\n').map((l) => l.trim()).filter(Boolean);
    setShown({ lines, key: Date.now() });
    setLeaving(false);
    setCount(0);
    sound.chime(3, undefined, 0.35);
    // 暗くなってから、一行ずつ
    lines.forEach((_, i) => timers.current.push(window.setTimeout(() => setCount(i + 1), 1300 + i * LINE_MS)));
    timers.current.push(window.setTimeout(close, 1300 + lines.length * LINE_MS + HOLD_MS));
  });

  if (!shown) return null;
  return (
    <div key={shown.key} className={`narration ${leaving ? 'is-leaving' : ''}`} role="status" aria-live="polite">
      <div className="narration__text">
        {shown.lines.map((l, i) => (
          <p key={i} className={i < count ? 'is-on' : ''}>
            {l}
          </p>
        ))}
      </div>
    </div>
  );
}
