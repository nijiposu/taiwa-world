import { lazy, Suspense, useEffect, useState } from 'react';
import { assetUrl, worldAssets } from '../config/assets';
import { useDispatch, useMe } from '../state/RoomContext';
import { ProceduralCampfire } from './CampfireWorld';
import { HearthWorld } from './HearthWorld';

const HIROBA = worldAssets.campfire.scenes?.hiroba;
/** 3Dの焚き火（three.js）は、選んだ人だけ読みこむ */
const Hearth3DWorld = lazy(() => import('./hearth3d/Hearth3DWorld'));
/** 一周の映像で見まわす広場 */
const OrbitWorld = lazy(() => import('./orbit/OrbitWorld'));
const KEY = 'taiwa:campfire-view';
type View = 'picture' | 'orbit' | '3d';

/** 森の広場の絵が置かれていればそれを舞台に、無ければコードで描いた焚き火にする。3Dは、ためしに切りかえられる */
export function CampfireWorld() {
  const me = useMe();
  const dispatch = useDispatch();
  const [ok, setOk] = useState<boolean | null>(HIROBA ? null : false);
  const [view, setView] = useState<View>(() => {
    try {
      const v = localStorage.getItem(KEY);
      return v === 'orbit' || v === '3d' ? v : 'picture';
    } catch {
      return 'picture';
    }
  });

  useEffect(() => {
    if (!HIROBA) return;
    const img = new Image();
    img.onload = () => setOk(true);
    img.onerror = () => setOk(false);
    img.src = assetUrl(HIROBA);
  }, []);

  const choose = (v: View) => {
    setView(v);
    try {
      localStorage.setItem(KEY, v);
    } catch {
      /* 保存できなくても切りかえはする */
    }
  };

  if (ok === null) return <div className="world world--campfire" />;
  return (
    <>
      {view !== 'picture' ? (
        <Suspense fallback={<div className="world world--campfire" />}>{view === 'orbit' ? <OrbitWorld /> : <Hearth3DWorld />}</Suspense>
      ) : ok ? (
        <HearthWorld />
      ) : (
        <ProceduralCampfire />
      )}
      <div className="campfire-left" onPointerDown={(e) => e.stopPropagation()}>
        {/* 焚き火の上へ、樹を見上げてのぼっていく映像のあと、ナゴリの樹に着く（映像は WorldStage が流す） */}
        {me.role === 'host' && (
          <button className="chip campfire-go" onClick={() => dispatch({ type: 'travel', world: 'nagori', at: Date.now() })}>
            <span aria-hidden>🌳</span> ナゴリの樹へ、みんなで行く
          </button>
        )}
        {view === 'picture' ? (
          <>
            <button className="chip" onClick={() => choose('orbit')}>
              <span aria-hidden>🎥</span> 見まわす（ためし）
            </button>
            <button className="chip" onClick={() => choose('3d')}>
              <span aria-hidden>🧊</span> 3D（ためし）
            </button>
          </>
        ) : (
          <button className="chip" onClick={() => choose('picture')}>
            <span aria-hidden>🖼️</span> 絵で見る
          </button>
        )}
      </div>
    </>
  );
}
