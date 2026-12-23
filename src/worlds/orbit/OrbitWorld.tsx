import { useEffect, useRef, useState } from 'react';
import { sound } from '../../audio/sound';
import { assetUrl, worldAssets } from '../../config/assets';
import { REACTION_BY_ID } from '../../data/reactions';
import { SEATS, displayName } from '../../data/seats';
import { useActionEffect, useDispatch, useMe, useOnline, useSession } from '../../state/RoomContext';
import type { ReactionEvent, SeatId } from '../../state/types';
import { track as trackEvent } from '../../analytics';
import { Avatar } from '../../ui/Avatar';
import { ReactionIcon } from '../../ui/ReactionIcon';
import { useVoice } from '../../voice/VoiceContext';
import { MarshmallowIcon, MugIcon, SparklerIcon } from '../HearthWorld';
import { ORBIT_TRACK } from './track';

const IMG = worldAssets.campfire.scenes ?? {};
const FILM = 'assets/campfire/orbit.mp4';
const POSTER = 'assets/campfire/orbit-poster.jpg';
/** 映像の長さ（秒）＝ちょうど一周 */
const LAP = 20;
/** 焚き火の位置を調べたコマの数（1秒あたり） */
const TRACK_FPS = 8;
/** 画面の幅ぶんドラッグしたときに進む映像の秒数（3秒 ≒ 54°）。大きくすると酔いやすい */
const DRAG_SECONDS = 3;
/** 火のまわりの席（度）。270° が映像の最初のカメラ側 */
const SEAT_DEG: Record<SeatId, number> = { host1: 160, host2: 20, guest1: 215, guest2: 325 };

const T = ORBIT_TRACK;

/** 映像の時刻での、焚き火の位置（映像の中の 0〜1）と大きさ、見えているか */
function fireAt(t: number) {
  const f = (((t % LAP) + LAP) % LAP) * TRACK_FPS;
  const i = Math.floor(f) % T.length;
  const j = (i + 1) % T.length;
  const k = f - Math.floor(f);
  const a = T[i];
  const b = T[j];
  return { x: a[0] + (b[0] - a[0]) * k, y: a[1] + (b[1] - a[1]) * k, s: a[2] + (b[2] - a[2]) * k, v: a[3] + (b[3] - a[3]) * k };
}

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  age: number;
  color: string;
  size: number;
  fall?: boolean;
}

/**
 * 焚き火のまわりを、ぐるっと見まわせる広場（作ってもらった一周の映像を、ドラッグでコマ送りする）。
 * 芽の子は、映像の中の焚き火を追いかけて、火のまわりに座る。
 */
export default function OrbitWorld() {
  const rootRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const seatRefs = useRef<Partial<Record<SeatId, HTMLDivElement | null>>>({});
  const glowRef = useRef<HTMLDivElement>(null);
  const dispatch = useDispatch();
  const me = useMe();
  const participants = useSession((s) => s.participants);
  const reactions = useSession((s) => s.reactions);
  const queue = useSession((s) => s.speakQueue);
  const online = useOnline();
  const { speaking } = useVoice();
  const [now, setNow] = useState(Date.now());
  const [hops, setHops] = useState<Partial<Record<SeatId, number>>>({});
  const [toast, setToast] = useState(0);
  const playCool = useRef(0);
  const [hint, setHint] = useState(true);

  // 毎フレーム使う値
  const sparks = useRef<Spark[]>([]);
  const flare = useRef(0);
  const fx = useRef<{ kind: 'mallow' | 'sparkler'; seat: SeatId; age: number; dur: number; burnt?: boolean }[]>([]);
  const layout = useRef({ fireX: 0, fireY: 0, rx: 0, size: 1, seat: {} as Partial<Record<SeatId, { x: number; y: number; h: number; front: boolean }>> });
  const drag = useRef<{ x: number; t: number; moved: boolean } | null>(null);
  const seekWant = useRef<number | null>(null);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    const h = window.setTimeout(() => setHint(false), 6000);
    return () => {
      window.clearInterval(id);
      window.clearTimeout(h);
    };
  }, []);

  // 勝手には回らない。ドラッグしたときだけ、なめらかに追いかけて動く
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    v.muted = true;
    v.pause();
  }, []);

  // 位置の計算と、火の粉などの描画
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const root = rootRef.current;
      const v = videoRef.current;
      const cv = canvasRef.current;
      if (!root || !v || !cv) return;
      const nowMs = performance.now();
      const dt = Math.min(0.05, (nowMs - last) / 1000);
      last = nowMs;
      const W = root.clientWidth;
      const H = root.clientHeight;
      if (cv.width !== W || cv.height !== H) {
        cv.width = W;
        cv.height = H;
      }
      // 映像（16:9）を画面いっぱいに敷いたときの位置
      const scale = Math.max(W / 1280, H / 720);
      const bw = 1280 * scale;
      const bh = 720 * scale;
      const ox = (W - bw) / 2;
      const oy = (H - bh) / 2;
      // 目標の角度へ、ゆっくり寄せる（急に動かないように）
      const want = seekWant.current;
      if (want !== null && !v.seeking && v.readyState >= 2) {
        let diff = want - v.currentTime;
        if (diff > LAP / 2) diff -= LAP;
        if (diff < -LAP / 2) diff += LAP;
        if (Math.abs(diff) < 0.03) seekWant.current = null;
        else v.currentTime = (((v.currentTime + diff * 0.22) % LAP) + LAP) % LAP;
      }
      const t = v.currentTime || 0;
      const f = fireAt(t);
      const fireX = ox + f.x * bw;
      const fireY = oy + f.y * bh;
      // 炎のまん中より少し下が、石の輪の地面
      const groundY = fireY + bh * 0.035 * f.s;
      // 席の輪の大きさ：縦長の画面でも、みんなが画面に入るように
      const rx = Math.min(bw * 0.2 * f.s, W * (W < H ? 0.33 : 0.4));
      const ry = rx * 0.3;
      const size = Math.min(bh * 0.14 * f.s, rx * 0.62);
      const theta = (t / LAP) * Math.PI * 2;
      const L = layout.current;
      L.fireX = fireX;
      L.fireY = fireY;
      L.rx = rx;
      L.size = size;
      const vis = Math.max(0, Math.min(1, f.v));
      for (const s of SEATS) {
        const el = seatRefs.current[s.seat];
        const b = (SEAT_DEG[s.seat] * Math.PI) / 180 + theta;
        const x = fireX + Math.cos(b) * rx;
        const depth = -Math.sin(b); // 1 = 手前、-1 = 奥
        const y = groundY + depth * ry;
        const h = size * (1 + depth * 0.22);
        L.seat[s.seat] = { x, y, h, front: depth > 0 };
        if (!el) continue;
        el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`;
        el.style.setProperty('--h', `${h}px`);
        el.style.zIndex = String(depth > 0 ? 4 : 2);
        el.style.opacity = String(vis);
        // 奥の子は、少し暗く（夜の霧の向こう）
        el.style.setProperty('--dim', String(0.78 + (depth + 1) * 0.11));
        // 火のほうを向く（火の右にいれば左向き）
        el.classList.toggle('is-flip', x < fireX);
      }
      const glow = glowRef.current;
      if (glow) {
        flare.current = Math.max(0, flare.current - dt * 0.9);
        glow.style.transform = `translate(${fireX}px, ${fireY}px) translate(-50%, -60%) scale(${(0.8 + flare.current * 0.6) * f.s})`;
        const flick = 0.32 + Math.sin(nowMs / 90) * 0.05 + Math.sin(nowMs / 37) * 0.04 + Math.random() * 0.05;
        glow.style.opacity = String(vis * Math.min(1, flick + flare.current * 0.6));
        glow.style.width = glow.style.height = `${bh * 0.32}px`;
      }

      // 火の粉・花火・マシュマロ
      const g = cv.getContext('2d')!;
      g.clearRect(0, 0, W, H);
      for (let i = fx.current.length - 1; i >= 0; i--) {
        const e = fx.current[i];
        e.age += dt;
        if (e.age > e.dur) {
          fx.current.splice(i, 1);
          continue;
        }
        const p = L.seat[e.seat];
        if (!p) continue;
        const handX = p.x + (fireX - p.x) * 0.18;
        const handY = p.y - p.h * 0.32;
        if (e.kind === 'mallow') {
          const tipX = p.x + (fireX - p.x) * 0.72;
          const tipY = fireY - size * 0.25;
          g.strokeStyle = '#8a5a32';
          g.lineWidth = Math.max(1.5, size * 0.02);
          g.beginPath();
          g.moveTo(handX, handY);
          g.lineTo(tipX, tipY);
          g.stroke();
          const k = Math.min(1, e.age / (e.dur * 0.6));
          const from = [255, 248, 238];
          const to = e.burnt ? [42, 26, 18] : [216, 144, 58];
          const c = from.map((v, n) => Math.round(v + (to[n] - v) * k));
          g.fillStyle = `rgb(${c.join(',')})`;
          g.beginPath();
          g.ellipse(tipX, tipY, size * 0.06, size * 0.05, 0, 0, Math.PI * 2);
          g.fill();
        } else {
          const tipX = handX + (fireX - p.x) * 0.1;
          const tipY = handY - size * 0.3;
          g.strokeStyle = '#9a9090';
          g.lineWidth = Math.max(1, size * 0.012);
          g.beginPath();
          g.moveTo(handX, handY);
          g.lineTo(tipX, tipY);
          g.stroke();
          for (let n = 0; n < 4; n++) {
            const a = Math.random() * Math.PI * 2;
            const sp = size * (0.6 + Math.random() * 1.2);
            sparks.current.push({ x: tipX, y: tipY, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - size * 0.2, life: 0.3 + Math.random() * 0.3, age: 0, color: Math.random() < 0.5 ? '#fff2b0' : '#ffb850', size: Math.max(1.2, size * 0.012), fall: true });
          }
        }
      }
      // ふだんもときどき火の粉
      if (vis > 0.5 && Math.random() < dt * (3 + flare.current * 20)) {
        sparks.current.push({ x: fireX + (Math.random() - 0.5) * size * 0.2, y: fireY - size * 0.3, vx: (Math.random() - 0.5) * size * 0.3, vy: -size * (0.8 + Math.random()), life: 1.2 + Math.random(), age: 0, color: '#ffc070', size: Math.max(1.2, size * 0.014) });
      }
      g.globalCompositeOperation = 'lighter';
      for (let i = sparks.current.length - 1; i >= 0; i--) {
        const s = sparks.current[i];
        s.age += dt;
        if (s.age > s.life) {
          sparks.current.splice(i, 1);
          continue;
        }
        if (s.fall) s.vy += size * 2.4 * dt;
        else s.vx += Math.sin(nowMs / 300 + i) * size * 0.4 * dt;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        const k = 1 - s.age / s.life;
        g.globalAlpha = k;
        g.fillStyle = s.color;
        g.beginPath();
        g.arc(s.x, s.y, s.size * (0.5 + k * 0.5), 0, Math.PI * 2);
        g.fill();
      }
      g.globalAlpha = 1;
      g.globalCompositeOperation = 'source-over';
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  const burst = (color: string, n: number, power = 1) => {
    const L = layout.current;
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * 1.6;
      const sp = L.size * (1 + Math.random() * 1.6) * power;
      sparks.current.push({ x: L.fireX, y: L.fireY - L.size * 0.25, vx: Math.cos(a) * sp * 0.5, vy: Math.sin(a) * sp, life: 1 + Math.random() * 1.2, age: 0, color, size: Math.max(1.5, L.size * 0.02) });
    }
  };

  useActionEffect((action) => {
    if (action.type === 'react' && action.event.world === 'campfire') {
      burst(REACTION_BY_ID[action.event.reaction].color, 26, 1.2);
      flare.current = Math.min(1.5, flare.current + 0.5);
      setHops((h) => ({ ...h, [action.event.seat]: Date.now() }));
      sound.reaction(action.event.reaction);
    }
    if (action.type === 'drawTopic' && action.drawn.world === 'campfire') {
      burst('#ffe6a0', 50, 1.6);
      flare.current = 1.5;
      sound.sample('campfire', 'insight', 0.6) || sound.bell();
    }
    if (action.type !== 'fx' || action.world !== 'campfire') return;
    if (action.fx === 'poke') {
      burst('#ffcf7a', 18 + (action.value ?? 0) * 6);
      flare.current = Math.min(1.5, flare.current + 0.6);
      sound.sample('campfire', 'fire', Math.min(1, 0.5 + (action.value ?? 0) * 0.1)) || sound.pop(0.7);
    }
    const seat = SEATS[action.value ?? 0]?.seat;
    if (seat && (action.fx === 'marshmallow' || action.fx === 'marshmallow-burn')) {
      fx.current.push({ kind: 'mallow', seat, age: 0, dur: 5.5, burnt: action.fx === 'marshmallow-burn' });
      setHops((h) => ({ ...h, [seat]: Date.now() }));
      sound.sample('campfire', 'tap', 0.4);
    }
    if (seat && action.fx === 'sparkler') {
      fx.current.push({ kind: 'sparkler', seat, age: 0, dur: 3.6 });
      setHops((h) => ({ ...h, [seat]: Date.now() }));
      sound.sample('campfire', 'fire', 0.3);
    }
    if (action.fx === 'toast') {
      const t = Date.now();
      setToast(t);
      window.setTimeout(() => setToast((c) => (c === t ? 0 : c)), 3000);
      setHops(Object.fromEntries(SEATS.map((s) => [s.seat, t])));
      sound.chime(2, undefined, 0.6);
      window.setTimeout(() => sound.chime(3, undefined, 0.5), 700);
      window.setTimeout(() => sound.chime(1, undefined, 0.4), 760);
    }
  });

  // ドラッグで見まわす（少しだけなら、タップ）
  const onDown = (e: React.PointerEvent) => {
    const v = videoRef.current;
    if (!v || !e.isPrimary) return;
    drag.current = { x: e.clientX, t: seekWant.current ?? v.currentTime, moved: false };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    const v = videoRef.current;
    if (!d || !v) return;
    const dx = e.clientX - d.x;
    if (!d.moved && Math.abs(dx) < 8) return;
    if (!d.moved) {
      d.moved = true;
      setHint(false);
    }
    const w = rootRef.current?.clientWidth || 1;
    seekWant.current = (((d.t - (dx / w) * DRAG_SECONDS) % LAP) + LAP) % LAP;
  };
  const onUp = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    const v = videoRef.current;
    if (!d || !v) return;
    if (d.moved) return;
    // タップ：火の近くなら火をつつく
    const r = rootRef.current!.getBoundingClientRect();
    const L = layout.current;
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    if (Math.hypot(x - L.fireX, (y - (L.fireY - L.size * 0.2)) * 1.4) < L.size * 0.45) {
      dispatch({ type: 'fx', world: 'campfire', fx: 'poke', value: 2 });
    }
  };

  const play = (kind: 'marshmallow' | 'sparkler' | 'toast', label: string) => {
    const t = Date.now();
    if (t - playCool.current < 1500) return;
    playCool.current = t;
    trackEvent('play', label);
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
    <div ref={rootRef} className="world world--campfire orbit" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => (drag.current = null)}>
      <video
        ref={videoRef}
        className="orbit__film"
        src={assetUrl(FILM)}
        poster={assetUrl(POSTER)}
        muted
        playsInline
        preload="auto"
        onLoadedData={(e) => {
          // 止めたままでも、最初のコマを出す（iPhone 対策）
          if (e.currentTarget.currentTime === 0) e.currentTarget.currentTime = 0.01;
        }}
        aria-hidden
      />
      <div ref={glowRef} className="orbit__glow" aria-hidden />
      <canvas ref={canvasRef} className="orbit__fx" aria-hidden />
      {SEATS.filter((s) => participants[s.seat]).map((s) => {
        const p = participants[s.seat]!;
        const last = lastOf(s.seat);
        const bubble = last && now - last.at < 4500 ? REACTION_BY_ID[last.reaction] : null;
        const waiting = queue.some((q) => q.seat === s.seat);
        return (
          <div
            key={s.seat}
            ref={(el) => (seatRefs.current[s.seat] = el)}
            className={`orbit-seat ${online.includes(s.seat) ? '' : 'is-away'} ${s.seat === me.seat ? 'is-me' : ''} ${speaking.includes(s.seat) ? 'is-speaking' : ''}`}
          >
            <div className="orbit-seat__top">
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
            <button
              className="orbit-seat__body"
              key={hops[s.seat] ?? 0}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => {
                setHops((h) => ({ ...h, [s.seat]: Date.now() }));
                sound.sample('campfire', 'tap', 0.5);
              }}
              aria-label={displayName(p.name, s.seat)}
            >
              {IMG.sit ? <img src={assetUrl(IMG.sit)} alt="" draggable={false} /> : <i>🌱</i>}
            </button>
          </div>
        );
      })}
      {hint && <p className="orbit__hint">ドラッグすると、焚き火のまわりを見まわせます</p>}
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
