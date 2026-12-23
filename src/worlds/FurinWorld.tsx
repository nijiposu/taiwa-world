import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { sound } from '../audio/sound';
import { assetUrl, worldAssets } from '../config/assets';
import { displayName } from '../data/seats';
import { keepsake } from '../state/actions';
import { useActionEffect, useDispatch, useMe, useSession } from '../state/RoomContext';
import type { AmbientScene } from './AmbientScene';
import { DepthPicture, askTiltPermission, gustPicture, nearness, tiltNeedsPermission } from './DepthPicture';
import { ImageWorld } from './ImageWorld';

const PATH = worldAssets.furin.scenes?.path;
/** 奥の鳥居へ歩いていく映像（10秒）。終わったら、ほどきへの鳥居に着く */
const WALK_FILM = 'assets/furin/walk.mp4';
const WALK_POSTER = 'assets/furin/walk-poster.jpg';
/** 映像が詰まっても、これだけたったら移動する */
const FILM_MAX_MS = 12_000;
export const FURIN_ASPECT = 1672 / 941;

/** 参道の奥の鳥居（絵の中の位置、%）。風はここへ吸いこまれていく */
const GATE: [number, number] = [49.4, 66];
/** 奥行きの中心（参道の消失点、0..1） */
const VP: [number, number] = [0.494, 0.63];
/** 絵の中の位置（%）の手前さ。奥行きのずれと、音の遠さに使う */
const near = (x: number, y: number) => nearness(x / 100, y / 100, VP, FURIN_ASPECT);

/** 絵の中の風鈴のおおよその位置（%）。風がふくと、手前から奥へ順にきらめく */
const CHIMES: [number, number][] = [
  [5, 9], [16.5, 16], [24, 12], [32, 11], [44, 15], [48, 7], [59, 9], [65, 16], [70, 6], [73, 18], [79, 9], [86, 20], [94, 9], [21.5, 28],
  [27, 24], [36, 22], [56, 20], [62, 26], [33, 35], [67, 33], [40, 30], [60, 33], [30, 44], [70, 42],
  [42, 42], [58, 42], [45, 50], [55, 50], [49.4, 56],
];
const MAX_D = Math.hypot(50, 60);
/** 鳥居から遠い（手前の）風鈴ほど 0、奥ほど 1 */
const depthOf = ([x, y]: [number, number]) => 1 - Math.min(1, Math.hypot(x - GATE[0], (y - GATE[1]) * 1.4) / MAX_D);

/** 短冊の色（絵の短冊に合わせた、淡い和の色） */
const TANZAKU_COLORS = ['#f2a7b5', '#9fd3c7', '#f6d48b', '#b9a7e6', '#8fc0ea', '#f3b48a'];

/** 一つめのアーチの下に、短冊が並ぶ（x に合わせて、アーチの曲がりにそって下がる） */
function stripPos(x: number) {
  const left = 24 + x * 52;
  const top = 27 + ((left - 50) / 28) ** 2 * 18;
  return { left, top };
}

interface Ring {
  key: number;
  u: number;
  v: number;
  hue: number;
}

/**
 * 風鈴の小道。夜の参道に、ガラスの風鈴がどこまでも吊るされている。
 * - 風鈴に触れると、その一つが鳴って光る（みんなの画面で）
 * - 「風をおくる」と、手前から奥の鳥居へ、風鈴が順に鳴っていく
 * - 短冊にひとこと書いて吊るせる。今日の記録にも残る
 * - 奥の鳥居をくぐると、ほどきへの鳥居へ
 */
export function FurinWorld() {
  const me = useMe();
  const dispatch = useDispatch();
  const participants = useSession((s) => s.participants);
  const strips = useSession((s) => s.tanzaku ?? []);
  const [scene, setScene] = useState<AmbientScene | null>(null);
  const [rings, setRings] = useState<Ring[]>([]);
  // iPhone は、傾けて奥行きを見るのに一度だけ許可がいる
  const [needTilt, setNeedTilt] = useState(() => tiltNeedsPermission());
  const [wind, setWind] = useState<{ key: number; strength: number } | null>(null);
  const [writing, setWriting] = useState(false);
  const [text, setText] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [walking, setWalking] = useState(false);
  // 映像で歩いていく（流せなかったら、絵をズームする演出にかえる）
  const [film, setFilm] = useState<'idle' | 'playing' | 'ending'>('idle');
  const filmRef = useRef<HTMLVideoElement>(null);
  const travelTimer = useRef(0);
  useEffect(() => () => window.clearTimeout(travelTimer.current), []);
  const [hint, setHint] = useState(false);
  const sceneRef = useRef<AmbientScene | null>(null);
  sceneRef.current = scene;

  // 新しく吊るされた短冊は、少しのあいだ文字を見せる
  const seen = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (seen.current === null) {
      seen.current = new Set(strips.map((s) => s.id));
      return;
    }
    const fresh = strips.filter((s) => !seen.current!.has(s.id));
    fresh.forEach((s) => seen.current!.add(s.id));
    const last = fresh[fresh.length - 1];
    if (!last) return;
    setOpen(last.id);
    sound.glass(0.5, 0.5, 0.1, 0.3);
    const t = window.setTimeout(() => setOpen((cur) => (cur === last.id ? null : cur)), 6000);
    return () => window.clearTimeout(t);
  }, [strips]);

  const blow = (strength: number, notes: number, seconds: number, volume: number) => {
    setWind({ key: Date.now(), strength });
    sceneRef.current?.gust(strength);
    gustPicture(strength);
    sound.breeze(notes, seconds, volume);
  };

  // 着いたら、ひと吹き。そのあとも、ときどき自分の画面だけにそよ風がふく
  useEffect(() => {
    let timer = window.setTimeout(function tick() {
      blow(0.5, 6, 2.2, 0.45);
      timer = window.setTimeout(tick, 40_000 + Math.random() * 30_000);
    }, 3400);
    return () => window.clearTimeout(timer);
  }, []);

  useActionEffect((action) => {
    if (action.type !== 'fx' || action.world !== 'furin') return;
    if (action.fx === 'ring' && action.u !== undefined && action.v !== undefined) {
      const ring = { key: Date.now() + Math.random(), u: action.u, v: action.v, hue: Math.floor(Math.random() * 360) };
      setRings((rs) => [...rs.slice(-7), ring]);
      window.setTimeout(() => setRings((rs) => rs.filter((r) => r.key !== ring.key)), 1700);
      sceneRef.current?.burst(action.u, action.v, ring.hue, 14, 0.5);
      sound.glass(action.u, 0.9, 1 - nearness(action.u, action.v, VP, FURIN_ASPECT), action.v);
    }
    if (action.fx === 'wind') blow(1, 14, 2.8, 0.75);
    if (action.fx === 'walk') void playFilm();
  });

  // ホストの画面で、着いたら全員を移動させる
  const arrive = () => {
    if (me.role !== 'host') return;
    window.clearTimeout(travelTimer.current);
    travelTimer.current = window.setTimeout(() => dispatch({ type: 'travel', world: 'torii', at: Date.now() }), 0);
  };

  const fallbackWalk = () => {
    setFilm('idle');
    setWalking(true);
    sound.whoosh();
    sound.breeze(10, 2.2, 0.5);
    if (me.role === 'host') {
      window.clearTimeout(travelTimer.current);
      travelTimer.current = window.setTimeout(arrive, 2400);
    }
  };

  const playFilm = async () => {
    const v = filmRef.current;
    if (!v) return fallbackWalk();
    v.currentTime = 0;
    v.volume = Math.min(1, 0.25 + sound.musicVolume * 2);
    v.muted = !sound.enabled;
    setFilm('playing');
    sound.breeze(8, 2, 0.35);
    if (me.role === 'host') {
      window.clearTimeout(travelTimer.current);
      travelTimer.current = window.setTimeout(arrive, FILM_MAX_MS);
    }
    try {
      await v.play();
    } catch {
      // 音つきで流せない端末（自動再生の制限）は、音なしで流す
      try {
        v.muted = true;
        await v.play();
      } catch {
        fallbackWalk();
      }
    }
  };

  const ring = (e: MouseEvent<HTMLButtonElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const u = (e.clientX - r.left) / r.width;
    const v = ((e.clientY - r.top) / r.height) * 0.6;
    dispatch({ type: 'fx', world: 'furin', fx: 'ring', u, v });
  };

  const hang = () => {
    const t = text.trim();
    if (!t) return;
    const strip = keepsake(me.seat, t, Math.random(), Math.floor(Math.random() * TANZAKU_COLORS.length));
    dispatch({ type: 'hangTanzaku', strip });
    setText('');
    setWriting(false);
  };

  const walk = () => {
    if (walking || film !== 'idle') return;
    if (me.role !== 'host') {
      setHint(true);
      window.setTimeout(() => setHint(false), 3200);
      return;
    }
    dispatch({ type: 'fx', world: 'furin', fx: 'walk' });
  };

  const stage = (
    <>
      {PATH && <DepthPicture src={PATH} vp={VP} aspect={FURIN_ASPECT} swayTop={0.5} />}
      {/* 風鈴の天井：どこに触れても、そこの風鈴が鳴る */}
      <button className="furin-sky" onClick={ring} aria-label="風鈴に触れる" />
      {/* 奥の鳥居 */}
      <button className="hotspot furin-gate" style={{ left: `${GATE[0]}%`, top: `${GATE[1]}%`, width: '9%', height: '14%' }} onClick={walk} aria-label="奥の鳥居へすすむ" />

      {/* 風がふくと、光の波が手前から奥の鳥居へ吸いこまれ、風鈴が順にきらめく */}
      {wind && <span key={`sweep-${wind.key}`} className="furin-sweep" aria-hidden />}
      {wind &&
        CHIMES.map((c, i) => (
          <span
            key={`${wind.key}-${i}`}
            className="furin-glint"
            style={{
              left: `${c[0]}%`,
              top: `${c[1]}%`,
              ['--d' as string]: near(c[0], c[1]).toFixed(2),
              animationDelay: `${depthOf(c) * 2.2 + Math.random() * 0.25}s`,
              ['--s' as string]: String(1 - depthOf(c) * 0.6),
              ['--a' as string]: String(Math.min(1, 0.5 + wind.strength * 0.5)),
            }}
            aria-hidden
          />
        ))}
      {rings.map((r) => (
        <span key={r.key} className="furin-ring" style={{ left: `${r.u * 100}%`, top: `${r.v * 100}%`, ['--h' as string]: String(r.hue), ['--d' as string]: near(r.u * 100, r.v * 100).toFixed(2) }} aria-hidden />
      ))}

      {/* 吊るされた短冊 */}
      {strips.slice(-30).map((s) => {
        const p = stripPos(s.x);
        const name = displayName(participants[s.seat]?.name, s.seat);
        return (
          <button
            key={s.id}
            className={`furin-strip ${open === s.id ? 'is-open' : ''} ${wind ? 'is-windy' : ''}`}
            style={{ left: `${p.left}%`, top: `${p.top}%`, ['--d' as string]: near(p.left, p.top).toFixed(2), ['--c' as string]: TANZAKU_COLORS[s.y % TANZAKU_COLORS.length], animationDelay: `${(s.x * 7) % 3}s` }}
            onClick={() => setOpen((cur) => (cur === s.id ? null : s.id))}
            aria-label={`${name}さんの短冊`}
          >
            <i />
            {open === s.id && (
              <span className="furin-strip__text" role="status">
                <small>{name}さんの短冊</small>
                {s.text}
              </span>
            )}
          </button>
        );
      })}
    </>
  );

  return (
    <ImageWorld
      world="furin"
      kind="petals"
      src={PATH}
      aspect={FURIN_ASPECT}
      fallback="linear-gradient(#141432, #3a2a4a 55%, #120c16)"
      stage={stage}
      stageClass={`furin__stage ${walking ? 'is-walking' : ''}`}
      onScene={setScene}
    >
      {walking && <div className="torii-pass furin-pass" aria-hidden />}
      {/* 奥の鳥居へ歩いていく映像。部屋に来たときから読みこんでおく */}
      <video
        ref={filmRef}
        className={`furin-film is-${film}`}
        src={assetUrl(WALK_FILM)}
        poster={assetUrl(WALK_POSTER)}
        preload="auto"
        playsInline
        aria-hidden
        onTimeUpdate={(e) => {
          const v = e.currentTarget;
          if (film === 'playing' && v.duration && v.currentTime > v.duration - 1.1) setFilm('ending');
        }}
        onEnded={() => {
          setFilm('ending');
          arrive();
        }}
        onError={() => {
          if (film !== 'idle') fallbackWalk();
        }}
      />

      <div className="furin-tools">
        <button className="chip furin-tools__wind" onClick={() => dispatch({ type: 'fx', world: 'furin', fx: 'wind' })}>
          <span aria-hidden>🎐</span> 風をおくる
        </button>
        {needTilt && (
          <button className="chip" onClick={() => void askTiltPermission().then(() => setNeedTilt(false))}>
            <span aria-hidden>📱</span> 傾けて見る
          </button>
        )}
        <button className={`chip ${writing ? 'is-on' : ''}`} onClick={() => setWriting((w) => !w)} aria-expanded={writing}>
          <span aria-hidden>🏷️</span> 短冊を吊るす
        </button>
        {writing && (
          <form
            className="furin-write"
            onSubmit={(e) => {
              e.preventDefault();
              hang();
            }}
          >
            <small>いまの気持ちや、ねがいごとを、ひとこと</small>
            <input className="field" value={text} onChange={(e) => setText(e.target.value)} placeholder="例：ゆっくりでいい" maxLength={40} autoFocus />
            <button className="btn btn--primary" disabled={!text.trim()}>
              吊るす
            </button>
          </form>
        )}
      </div>

      {hint && <p className="world-hint furin-hint">奥の鳥居へは、ホストがみんなを案内します</p>}

      {me.role === 'host' && (
        <button className="world-action world-action--torii furin-walk" onClick={walk} disabled={walking || film !== 'idle'}>
          <span aria-hidden>⛩️</span> 奥の鳥居へすすむ
        </button>
      )}
    </ImageWorld>
  );
}
