import { lazy, Suspense, useEffect, useState } from 'react';
import { assetUrl, worldAssets } from '../config/assets';
import { useDispatch, useMe } from '../state/RoomContext';
import { ProceduralCampfire } from './CampfireWorld';
import { HearthWorld } from './HearthWorld';

const HIROBA = worldAssets.campfire.scenes?.hiroba;
/** 3Dの焚き火（three.js）は、選んだ人だけ読みこむ */
const Hearth3DWorld = lazy(() => import('./hearth3d/Hearth3DWorld'));
const KEY = 'taiwa:hearth3d';

/** 森の広場の絵が置かれていればそれを舞台に、無ければコードで描いた焚き火にする。3Dは、ためしに切りかえられる */
export function CampfireWorld() {
  const me = useMe();
  const dispatch = useDispatch();
  const [ok, setOk] = useState<boolean | null>(HIROBA ? null : false);
  const [three, setThree] = useState(() => {
    try {
      return localStorage.getItem(KEY) === '1';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (!HIROBA) return;
    const img = new Image();
    img.onload = () => setOk(true);
    img.onerror = () => setOk(false);
    img.src = assetUrl(HIROBA);
  }, []);

  const toggle = () => {
    setThree((t) => {
      try {
        localStorage.setItem(KEY, t ? '0' : '1');
      } catch {
        /* 保存できなくても切りかえはする */
      }
      return !t;
    });
  };

  if (ok === null) return <div className="world world--campfire" />;
  return (
    <>
      {three ? (
        <Suspense fallback={<div className="world world--campfire" />}>
          <Hearth3DWorld />
        </Suspense>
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
        <button className="chip hearth3d-toggle" onClick={toggle}>
          <span aria-hidden>{three ? '🖼️' : '🧊'}</span> {three ? '絵で見る' : '3Dで見る（ためし）'}
        </button>
      </div>
    </>
  );
}
