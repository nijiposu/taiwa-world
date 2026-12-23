import { useEffect, useRef, useState } from 'react';
import { sound } from '../../audio/sound';
import { assetUrl, worldAssets } from '../../config/assets';
import { REACTION_BY_ID } from '../../data/reactions';
import { SEATS, displayName } from '../../data/seats';
import { useActionEffect, useDispatch, useMe, useOnline, useSession } from '../../state/RoomContext';
import type { ReactionEvent, SeatId } from '../../state/types';
import { Avatar } from '../../ui/Avatar';
import { ReactionIcon } from '../../ui/ReactionIcon';
import { useVoice } from '../../voice/VoiceContext';
import { useReactionEffects } from '../useReactionEffects';
import { HearthScene3D } from './HearthScene3D';

const IMG = worldAssets.campfire.scenes ?? {};

/** 本物の3Dで見る「樹の下の焚き火」（ためし） */
export default function Hearth3DWorld() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const labelRefs = useRef<Partial<Record<SeatId, HTMLDivElement | null>>>({});
  const [scene, setScene] = useState<HearthScene3D | null>(null);
  const [failed, setFailed] = useState(false);
  const dispatch = useDispatch();
  const me = useMe();
  const participants = useSession((s) => s.participants);
  const reactions = useSession((s) => s.reactions);
  const queue = useSession((s) => s.speakQueue);
  const online = useOnline();
  const { speaking } = useVoice();
  const [now, setNow] = useState(Date.now());
  useReactionEffects('campfire', scene);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let s: HearthScene3D;
    try {
      s = new HearthScene3D(canvas, { backdrop: IMG.hiroba && assetUrl(IMG.hiroba), sprout: IMG.sit && assetUrl(IMG.sit) });
    } catch {
      setFailed(true);
      return;
    }
    s.start();
    setScene(s);
    const ro = new ResizeObserver(() => s.resize());
    ro.observe(canvas);
    // 名札を、芽の子の頭の上に合わせて動かす
    s.onFrame = () => {
      for (const seat of s.seats.values()) {
        const el = labelRefs.current[seat.key as SeatId];
        if (!el) continue;
        el.style.transform = `translate(${seat.screen.x}px, ${seat.screen.y}px) translate(-50%, -100%)`;
        el.style.opacity = seat.screen.visible ? '1' : '0';
      }
    };
    return () => {
      ro.disconnect();
      s.destroy();
    };
  }, []);

  const seatKeys = SEATS.filter((x) => participants[x.seat]).map((x) => x.seat);
  useEffect(() => scene?.setSeats(seatKeys), [scene, seatKeys.join(',')]);
  useEffect(() => scene?.setSpeaking(speaking), [scene, speaking.join(',')]);

  // ふきだしを消すための時計
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);

  useEffect(() => {
    if (!scene) return;
    scene.onFireTap = () => dispatch({ type: 'fx', world: 'campfire', fx: 'poke', value: 2 });
    scene.onSeatTap = (key) => {
      scene.hop(key);
      sound.sample('campfire', 'tap', 0.5);
    };
  }, [scene, dispatch]);

  useActionEffect((action) => {
    if (!scene || action.type !== 'fx' || action.world !== 'campfire') return;
    if (action.fx === 'poke') {
      scene.poke(action.value ?? 0);
      sound.sample('campfire', 'fire', Math.min(1, 0.5 + (action.value ?? 0) * 0.1)) || sound.pop(0.7);
    }
  });

  const lastOf = (seat: SeatId): ReactionEvent | undefined => {
    for (let i = reactions.length - 1; i >= 0; i--) if (reactions[i].seat === seat) return reactions[i];
    return undefined;
  };

  return (
    <div className="world world--campfire hearth3d">
      <canvas ref={canvasRef} className="hearth3d__canvas" />
      {failed && <p className="hearth3d__fail">この端末では3Dを表示できませんでした。「絵で見る」に戻してください。</p>}
      {SEATS.filter((s) => participants[s.seat]).map((s) => {
        const p = participants[s.seat]!;
        const last = lastOf(s.seat);
        const bubble = last && now - last.at < 4500 ? REACTION_BY_ID[last.reaction] : null;
        const waiting = queue.some((q) => q.seat === s.seat);
        return (
          <div
            key={s.seat}
            ref={(el) => (labelRefs.current[s.seat] = el)}
            className={`hearth3d__label ${online.includes(s.seat) ? '' : 'is-away'} ${s.seat === me.seat ? 'is-me' : ''} ${speaking.includes(s.seat) ? 'is-speaking' : ''}`}
          >
            {bubble && (
              <span key={last!.id} className="hearth3d__bubble" style={{ ['--c' as string]: bubble.color }}>
                <ReactionIcon reaction={last!.reaction} world="campfire" />
              </span>
            )}
            <span className="hearth3d__name">
              <Avatar value={p.avatar} className="sprout-seat__face" />
              {displayName(p.name, s.seat)}
              {waiting && <b aria-label="話したい">✋</b>}
            </span>
          </div>
        );
      })}
    </div>
  );
}
