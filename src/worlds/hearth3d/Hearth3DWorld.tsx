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
import { pick } from '../../state/util';
import { track } from '../../analytics';
import { MarshmallowIcon, MugIcon, SparklerIcon } from '../HearthWorld';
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
  const warmth = useSession((s) => s.reactionCount.campfire);
  const [toast, setToast] = useState(0);
  const playCool = useRef(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let s: HearthScene3D;
    try {
      s = new HearthScene3D(canvas, {
        backdrop: assetUrl('assets/campfire/forest3d.webp'),
        sprout: IMG.sit && assetUrl(IMG.sit),
        sleep: IMG.sleep && assetUrl(IMG.sleep),
        peek: IMG.peek && assetUrl(IMG.peek),
        walk: IMG.walk && assetUrl(IMG.walk),
      });
    } catch {
      setFailed(true);
      return;
    }
    s.start();
    setScene(s);
    if (import.meta.env.DEV) (window as unknown as { __h3d: HearthScene3D }).__h3d = s;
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
  useEffect(() => scene?.setWarmth(warmth), [scene, warmth]);

  // ぼんやり眺めていても、ときどき何かが起きる（自分の画面だけ）
  useEffect(() => {
    if (!scene) return;
    let timer = 0;
    const next = () => {
      timer = window.setTimeout(() => {
        const ev = pick(['walk', 'peek', 'pop', 'gust', 'peek'] as const);
        if (ev === 'walk') scene.walk();
        if (ev === 'peek') scene.peek();
        if (ev === 'pop') {
          scene.pop();
          sound.sample('campfire', 'fire', 0.35);
        }
        if (ev === 'gust') scene.gust();
        next();
      }, 7000 + Math.random() * 9000);
    };
    next();
    return () => window.clearTimeout(timer);
  }, [scene]);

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
    scene.onNpcTap = (who) => (who === 'peek' ? sound.pop(1.6) : sound.sample('campfire', 'tap', 0.5));
  }, [scene, dispatch]);

  useActionEffect((action) => {
    if (!scene) return;
    if (action.type === 'react' && action.event.world === 'campfire') {
      scene.reaction(action.event.reaction);
      scene.hop(action.event.seat);
      sound.reaction(action.event.reaction);
    }
    if (action.type === 'drawTopic' && action.drawn.world === 'campfire') {
      scene.spiral();
      sound.sample('campfire', 'insight', 0.6) || sound.bell();
    }
    if (action.type !== 'fx' || action.world !== 'campfire') return;
    if (action.fx === 'poke') {
      scene.poke(action.value ?? 0);
      sound.sample('campfire', 'fire', Math.min(1, 0.5 + (action.value ?? 0) * 0.1)) || sound.pop(0.7);
    }
    const seat = SEATS[action.value ?? 0]?.seat;
    if (seat && (action.fx === 'marshmallow' || action.fx === 'marshmallow-burn')) {
      scene.marshmallow(seat, action.fx === 'marshmallow-burn');
      sound.sample('campfire', 'tap', 0.4);
    }
    if (seat && action.fx === 'sparkler') {
      scene.sparkler(seat);
      sound.sample('campfire', 'fire', 0.3);
    }
    if (action.fx === 'toast') {
      scene.toast();
      const t = Date.now();
      setToast(t);
      window.setTimeout(() => setToast((cur) => (cur === t ? 0 : cur)), 3000);
      sound.chime(2, undefined, 0.6);
      window.setTimeout(() => sound.chime(3, undefined, 0.5), 700);
      window.setTimeout(() => sound.chime(1, undefined, 0.4), 760);
    }
  });

  const play = (kind: 'marshmallow' | 'sparkler' | 'toast', label: string) => {
    const t = Date.now();
    if (t - playCool.current < 1500) return;
    playCool.current = t;
    track('play', label);
    const seatNo = SEATS.findIndex((s) => s.seat === me.seat);
    if (kind === 'marshmallow') dispatch({ type: 'fx', world: 'campfire', fx: Math.random() < 0.3 ? 'marshmallow-burn' : 'marshmallow', value: seatNo });
    else if (kind === 'sparkler') dispatch({ type: 'fx', world: 'campfire', fx: 'sparkler', value: seatNo });
    else dispatch({ type: 'fx', world: 'campfire', fx: 'toast' });
  };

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
            {toast > 0 && (
              <span key={toast} className="hearth3d__mug" aria-hidden>
                <MugIcon />
              </span>
            )}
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
      {/* 焚き火あそび（絵の焚き火と同じ道具） */}
      <div className="campfire-play" onPointerDown={(e) => e.stopPropagation()}>
        {(
          [
            ['marshmallow', 'マシュマロを焼く', <MarshmallowIcon key="m" />],
            ['sparkler', '手持ち花火', <SparklerIcon key="s" />],
            ['toast', 'みんなで乾杯', <MugIcon key="t" />],
          ] as const
        ).map(([kind, label, icon]) => (
          <button key={kind} className="campfire-play__item" aria-label={label} title={label} onClick={() => play(kind, label)}>
            {icon}
          </button>
        ))}
      </div>
    </div>
  );
}
