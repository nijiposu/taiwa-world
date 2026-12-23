import { useEffect, useState } from 'react';
import { assetUrl, worldAssets } from '../config/assets';
import { useDispatch, useMe } from '../state/RoomContext';
import { ProceduralCampfire } from './CampfireWorld';
import { HearthWorld } from './HearthWorld';

const HIROBA = worldAssets.campfire.scenes?.hiroba;

/** 森の広場の絵が置かれていればそれを舞台に、無ければコードで描いた焚き火にする */
export function CampfireWorld() {
  const me = useMe();
  const dispatch = useDispatch();
  const [ok, setOk] = useState<boolean | null>(HIROBA ? null : false);

  useEffect(() => {
    if (!HIROBA) return;
    const img = new Image();
    img.onload = () => setOk(true);
    img.onerror = () => setOk(false);
    img.src = assetUrl(HIROBA);
  }, []);

  if (ok === null) return <div className="world world--campfire" />;
  return (
    <>
      {ok ? <HearthWorld /> : <ProceduralCampfire />}
      {me.role === 'host' && (
        <div className="campfire-left" onPointerDown={(e) => e.stopPropagation()}>
          {/* 焚き火の上へ、樹を見上げてのぼっていく映像のあと、ナゴリの樹に着く（映像は WorldStage が流す） */}
          <button className="chip campfire-go" onClick={() => dispatch({ type: 'travel', world: 'nagori', at: Date.now() })}>
            <span aria-hidden>🌳</span> ナゴリの樹へ、みんなで行く
          </button>
        </div>
      )}
    </>
  );
}
