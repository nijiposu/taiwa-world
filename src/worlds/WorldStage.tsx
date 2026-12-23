import { FilmOverlay } from '../ui/FilmOverlay';
import { NightSky } from '../ui/NightSky';
import { useEffect, useRef, useState } from 'react';
import { sound } from '../audio/sound';
import { getPan, setPan } from '../engine/cover';
import { assetUrl, worldAssets } from '../config/assets';
import { WORLDS } from '../data/worlds';
import { worldPicture } from '../ui/recordCard';
import { useSession } from '../state/RoomContext';
import type { WorldId } from '../state/types';
import { BbqWorld } from './BbqWorld';
import { CampfireWorld } from './CampfireSwitch';
import { FestivalWorld as LanternWorld } from './FestivalWorld';
import { MinasokoWorld } from './MinasokoWorld';
import { VillageWorld } from './VillageWorld';
import { TownWorld } from './TownWorld';
import { ToriiWorld } from './ToriiWorld';
import { FurinWorld } from './FurinWorld';
import { SakamichiWorld, ConicoWorld } from './ConicoWorld';

const VIEWS: Record<WorldId, () => JSX.Element> = {
  campfire: CampfireWorld,
  furin: FurinWorld,
  torii: ToriiWorld,
  lantern: LanternWorld,
  nagori: VillageWorld,
  minasoko: MinasokoWorld,
  bbq: BbqWorld,
  town: TownWorld,
  sakamichi: SakamichiWorld,
  conico: ConicoWorld,
};

/** 縦長の画面で最初に見せる位置（0 = 絵の左端 … 1 = 右端）。主役がまん中にいない絵だけ書く */
const FOCUS: Partial<Record<WorldId, number>> = { torii: 0.8, sakamichi: 0.4, conico: 0.385 };

/** 絵の左右が、画面からどれだけはみ出しているか（px） */
function overflowOf(stage: HTMLElement) {
  const box = stage.querySelector<HTMLElement>('.cover__box');
  return box ? box.offsetWidth - stage.clientWidth : 0;
}

/** この道すじで移動するときは、ベールのかわりに映像を流す（全員の画面で） */
const ROUTE_FILMS: { from: WorldId; to: WorldId; src: string; poster: string }[] = [
  { from: 'campfire', to: 'nagori', src: 'assets/nagori/look-up.mp4', poster: 'assets/nagori/look-up-poster.jpg' },
];

const FADE_OUT = 900;
const HOLD = 1600;

type Phase = 'idle' | 'leaving' | 'arriving';

/**
 * ワールド間の移動。
 * ベールが降りきってから次の世界に切り替え、題字を見せてからゆっくり明ける。
 */
export function WorldStage() {
  const world = useSession((s) => s.world);
  const [shown, setShown] = useState<WorldId>(world);
  const [phase, setPhase] = useState<Phase>('idle');
  const [target, setTarget] = useState<WorldId>(world);
  const timers = useRef<number[]>([]);
  const [film, setFilm] = useState<(typeof ROUTE_FILMS)[number] | null>(null);

  const stageRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; pan: number; overflow: number; moved: boolean } | null>(null);
  const [hint, setHint] = useState(false);

  useEffect(() => {
    sound.setWorld(shown);
    setPan(FOCUS[shown] ?? 0.5);
    // 縦長で絵が大きくはみ出すときだけ、「左右に見渡せる」と知らせる
    const t1 = window.setTimeout(() => {
      const el = stageRef.current;
      if (el && overflowOf(el) > el.clientWidth * 0.4) setHint(true);
    }, FADE_OUT + HOLD + 1400);
    const t2 = window.setTimeout(() => setHint(false), FADE_OUT + HOLD + 6400);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      setHint(false);
    };
  }, [shown]);

  // 指（またはマウス）で左右にドラッグすると、絵を見渡せる。少し動かしただけならふつうのタップ
  const onPointerDown = (e: React.PointerEvent) => {
    const el = stageRef.current;
    if (!el || !e.isPrimary) return;
    const overflow = overflowOf(el);
    if (overflow < 20) return;
    drag.current = { x: e.clientX, y: e.clientY, pan: getPan(), overflow, moved: false };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    if (!d.moved && (Math.abs(dx) < 10 || Math.abs(dx) < Math.abs(e.clientY - d.y))) return;
    d.moved = true;
    setHint(false);
    setPan(d.pan - dx / d.overflow);
  };
  const onPointerUp = () => {
    const d = drag.current;
    drag.current = null;
    if (!d?.moved) return;
    // 見渡したあとの指を離した瞬間は、ボタンを押したことにしない
    const swallow = (ev: Event) => {
      ev.stopPropagation();
      ev.preventDefault();
    };
    window.addEventListener('click', swallow, { capture: true, once: true });
    window.setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 50);
  };

  useEffect(() => {
    if (world === shown && phase === 'idle') return;
    timers.current.forEach(clearTimeout);
    const route = ROUTE_FILMS.find((r) => r.from === shown && r.to === world);
    if (route) setFilm(route);
    setTarget(world);
    setPhase('leaving');
    sound.whoosh();
    timers.current = [
      window.setTimeout(() => {
        setShown(world);
        setPhase('arriving');
      }, FADE_OUT),
      window.setTimeout(() => setPhase('idle'), FADE_OUT + HOLD + 1200),
    ];
    return () => timers.current.forEach(clearTimeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [world]);

  const View = VIEWS[shown];
  const info = WORLDS[target];
  const logo = worldAssets[target].logo;

  return (
    <div
      ref={stageRef}
      className="stage"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => (drag.current = null)}
    >
      <View key={shown} />
      <NightSky world={shown} />
      {film && <FilmOverlay key={film.src} src={film.src} poster={film.poster} onDone={() => setFilm(null)} maxMs={11000} />}
      {hint && (
        <div className="pan-hint" aria-hidden>
          <span>←</span> 左右にスワイプして、見渡せます <span>→</span>
        </div>
      )}
      <div
        className={`veil veil--${phase}`}
        style={{ ['--veil' as string]: info.veil, ['--accent' as string]: info.accent }}
        aria-hidden={phase === 'idle'}
      >
        {worldPicture(target) && <img key={target} className="veil__picture" src={assetUrl(worldPicture(target)!)} alt="" />}
        <div className="veil__title">
          {info.host && <small>{info.host}</small>}
          {logo ? <img src={assetUrl(logo)} alt={info.name} /> : <h2>{info.name}</h2>}
          <p>{info.subtitle}</p>
        </div>
      </div>
    </div>
  );
}
