import { useEffect, useState } from 'react';
import { useSession } from '../state/RoomContext';
import type { WorldId } from '../state/types';

/** 屋内の部屋には、夜の色をかけない */
const INDOOR: WorldId[] = ['conico'];

/**
 * 60分のあいだに、夜が少しずつ深くなり、最後の数分だけ空の端が白んでくる。
 * 「もうすぐおわり」が、時計を見なくても伝わるように。
 */
export function NightSky({ world }: { world: WorldId }) {
  const startedAt = useSession((s) => s.startedAt);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 20000);
    return () => window.clearInterval(id);
  }, []);
  if (!startedAt || INDOOR.includes(world)) return null;
  const min = (now - startedAt) / 60000;
  // 15分から50分にかけて、夜が深くなる
  const night = Math.max(0, Math.min(1, (min - 15) / 35));
  // 52分から60分にかけて、空の上の端がほんのり白む
  const dawn = Math.max(0, Math.min(1, (min - 52) / 8));
  if (night <= 0 && dawn <= 0) return null;
  return (
    <div className="night-sky" aria-hidden>
      <div className="night-sky__deep" style={{ opacity: night * (1 - dawn * 0.5) * 0.42 }} />
      <div className="night-sky__dawn" style={{ opacity: dawn * 0.55 }} />
    </div>
  );
}
