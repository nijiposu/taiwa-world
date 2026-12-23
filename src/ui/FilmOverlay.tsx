import { useEffect, useRef, useState } from 'react';
import { sound } from '../audio/sound';
import { assetUrl } from '../config/assets';

/**
 * 画面いっぱいに短い映像を流して、終わったらふわっと消える。
 * 音つきで流せない端末は音なしで、映像が出せなければすぐ閉じる。
 */
export function FilmOverlay({ src, poster, onDone, skip = false, maxMs = 15000 }: { src: string; poster?: string; onDone: () => void; skip?: boolean; maxMs?: number }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [ending, setEnding] = useState(false);
  const done = useRef(false);
  const finish = () => {
    if (done.current) return;
    done.current = true;
    setEnding(true);
    window.setTimeout(onDone, 900);
  };

  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    v.volume = Math.min(1, 0.3 + sound.musicVolume * 2);
    v.muted = !sound.enabled;
    v.play().catch(() => {
      v.muted = true;
      v.play().catch(finish);
    });
    const t = window.setTimeout(finish, maxMs);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className={`film-overlay ${ending ? 'is-ending' : ''}`}>
      <video
        ref={ref}
        src={assetUrl(src)}
        poster={poster && assetUrl(poster)}
        playsInline
        preload="auto"
        onTimeUpdate={(e) => {
          const v = e.currentTarget;
          if (v.duration && v.currentTime > v.duration - 0.9) finish();
        }}
        onEnded={finish}
        onError={finish}
      />
      {skip && !ending && (
        <button className="film-overlay__skip" onClick={finish}>
          スキップ
        </button>
      )}
    </div>
  );
}
