import { useEffect, useId, useRef, useState } from 'react';
import { sound } from '../audio/sound';
import { assetUrl, worldAssets } from '../config/assets';
import { SEATS, displayName } from '../data/seats';
import { useActionEffect, useDispatch, useMe, useSession } from '../state/RoomContext';
import type { Drink } from '../state/types';
import { uid } from '../state/util';
import { ImageWorld } from './ImageWorld';

/**
 * 「まだ勇者じゃない夜」のエリア。
 * - 夕暮れの坂道（集合場所）：みんながそろったら、ホストがスナックの扉をあける
 * - スナックの店内：メニューから一杯を選ぶ／自分だけの一杯をつくる／乾杯する
 */

const SAKAMICHI = worldAssets.sakamichi.scenes?.path;
const INSIDE = worldAssets.conico.scenes?.path;
const STOREFRONT = 'assets/conico/storefront.webp';
export const SAKAMICHI_ASPECT = 1536 / 1024;
export const INSIDE_ASPECT = 1536 / 1024;
/** 店先の絵（扉が開いている）で、扉の位置（%）。ここへ吸いこまれて店に入る */
const DOOR_AT = '76% 56%';
/** 扉をあけて店に入るまでの時間（映像が流せなかったときの演出） */
const ENTER_MS = 3600;
/** ドアノブに手をかけて、扉をあけて店に入る映像（10秒）。終わりの場面が店内の絵につながる */
const DOOR_FILM = 'assets/conico/door.mp4';
const DOOR_POSTER = 'assets/conico/door-poster.jpg';
/** 映像の中で扉がひらく時刻（秒）。ここでベルを鳴らす */
const DOOR_OPENS_AT = 3.15;
/** 映像が詰まっても、これだけたったら店に入る */
const FILM_MAX_MS = 12_000;

type Glass = Drink['glass'];

/** カウンターの中の店員さん・コニコ（全身の絵を、カウンターの奥の線で切って、上半身だけ見せる） */
const STAFF = 'assets/conico/staff.webp';
/** 話しかけたときのことば */
const STAFF_LINES = [
  'いらっしゃいませ。一杯目をお選びください。',
  '今の自分に必要そうな一杯でも、ほんとはこうなりたい一杯でも大丈夫ですよ。',
  'どの一杯を選んでも、夜はちゃんと進みます。',
  '名前で選んでも、なんとなくでも大丈夫。',
  'まだ勇者じゃなくても、ここではみんな常連さんです。',
  'ここで言ったことは、朝には少し夢みたいになりますよ。',
  '今日もおつかれさま。よくここまで来ましたね。',
  'メニューにない一杯も、おつくりしますよ。',
  'ゆっくりしていってくださいね。',
];

/** 扉のベル（素材の音。無ければ合成のカランコロン） */
function doorBell() {
  // 効果音の音量設定（ふだん 0.1）に合わせつつ、扉の場面ではしっかり聞こえるように大きめに
  if (!sound.sample('conico', 'door', 6)) sound.doorBell();
}

/** 黒板のメニュー（絵に書かれている5つ） */
export const MENU: { name: string; note: string; color: string; glass: Glass; garnish: string }[] = [
  { name: '勇気のハイボール', note: 'ちゃんと始めたい夜に。', color: '#e9a640', glass: 'rock', garnish: '🍋' },
  { name: 'なんとかなるカクテル', note: '肩の力を、少し抜きたい夜に。', color: '#8a64d0', glass: 'rock', garnish: '🍊' },
  { name: '怖がりレモンサワー', note: '怖いまま、少し進みたい夜に。', color: '#f2d36a', glass: 'rock', garnish: '🍋' },
  { name: 'まあいっか梅酒', note: '自分を少し許したい夜に。', color: '#c9822e', glass: 'rock', garnish: '' },
  { name: '捨て札ジントニック', note: '持ちすぎたものを、少し置きたい夜に。', color: '#cfe4ea', glass: 'high', garnish: '🍋' },
  { name: '手にするモヒート', note: '明日の小さな一歩を持ちたい夜に。', color: '#8fc56e', glass: 'high', garnish: '🌿' },
  { name: '一年後のシャンメリー', note: '未来の自分に、少し会いたい夜に。', color: '#f0a8c0', glass: 'flute', garnish: '🌿' },
  { name: 'ちいさな花灯ソーダ', note: 'ありがとうを、小さな灯りにする夜に。', color: '#b394e0', glass: 'high', garnish: '🌸' },
];
/** メニュー表の絵（8つの枠を押して頼める）。枠の位置は絵の %（左, 上, 幅, 高さ） */
const MENU_ART = 'assets/conico/menu.webp';
const MENU_CELLS = MENU.map((_, i) => [3 + (i % 4) * 23.9, 31 + Math.floor(i / 4) * 26.8, 23, 25.5] as const);
/** コニコのところで使うスタンプ */
const STICKER = (n: string) => assetUrl(`assets/conico-ui/${n}.webp`);
const COLORS = ['#f2c14e', '#f08a6c', '#e46a8c', '#b98ae6', '#7fb6f0', '#a9d8e8', '#9fdc9a', '#f5ede0'];
const GLASSES: { id: Glass; label: string }[] = [
  { id: 'high', label: 'ロング' },
  { id: 'rock', label: 'ロック' },
  { id: 'cocktail', label: 'カクテル' },
  { id: 'flute', label: 'フルート' },
];
const GARNISHES = ['', '🍋', '🍊', '🍒', '🌿', '🍓', '🌸', '⭐'];

/** カウンターの上の、席ごとのグラスの置き場（店内の絵の %）。カウンターは右へ下がっている。
 * 縦長の携帯でも全部が見えるよう、まん中に寄せる（ランタンのところはあける） */
const SLOT_X = [41, 45.5, 50, 54.5];
function slotOf(seatIndex: number) {
  const x = SLOT_X[seatIndex % SLOT_X.length];
  return { left: x, top: 52.6 + (x - 30) * 0.24 };
}

/** かざり（絵文字で保存しているので、その絵文字ごとに絵を描く） */
function Garnish({ kind, glass, top }: { kind: string; glass: Glass; top: number }) {
  // かざりを置く位置：グラスのふちの右上
  const rimX = glass === 'cocktail' ? 47 : glass === 'flute' ? 37 : glass === 'rock' ? 47 : 44;
  const rimY = top;
  switch (kind) {
    case '🍋':
    case '🍊': {
      const peel = kind === '🍋' ? '#f4d03f' : '#f0922e';
      const flesh = kind === '🍋' ? '#fff3a0' : '#ffc46a';
      return (
        <g transform={`translate(${rimX} ${rimY}) rotate(-18)`}>
          <circle r="9" fill={peel} />
          <circle r="7.4" fill={flesh} />
          {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
            <path key={i} d="M0 0 L6.6 -1.4 A6.8 6.8 0 0 1 6.6 1.4 Z" transform={`rotate(${i * 45})`} fill={peel} opacity=".35" />
          ))}
          <circle r="1.2" fill="#fff8d8" />
          <path d="M-6 -4 A8 8 0 0 1 3 -8" stroke="#fff" strokeWidth="1" fill="none" opacity=".7" />
        </g>
      );
    }
    case '🍒':
      return (
        <g transform={`translate(${rimX - 6} ${rimY - 2})`}>
          <path d="M2 -2 Q6 -14 14 -18" stroke="#5a7a2a" strokeWidth="1.3" fill="none" />
          <circle cx="1" cy="1" r="5" fill="#c81e3c" />
          <circle cx="-0.8" cy="-0.8" r="1.6" fill="#fff" opacity=".7" />
        </g>
      );
    case '🍓':
      return (
        <g transform={`translate(${rimX} ${rimY}) rotate(20)`}>
          <path d="M0 -7 Q7 -6 6 1 Q4 8 0 10 Q-4 8 -6 1 Q-7 -6 0 -7 Z" fill="#e23a4e" />
          <path d="M-5 -6 L-1 -4 L0 -9 L1 -4 L5 -6 L2 -3 Z" fill="#4e8a2e" />
          {[[-2, -1], [2, 0], [0, 3], [-3, 4], [3, 4]].map(([x, y], i) => (
            <circle key={i} cx={x} cy={y} r=".6" fill="#ffe08a" />
          ))}
        </g>
      );
    case '🌿':
      return (
        <g transform={`translate(${rimX - 14} ${rimY + 4})`}>
          <path d="M2 10 Q3 -6 10 -20" stroke="#4f7a32" strokeWidth="1.4" fill="none" />
          {[
            [4, 0, -40],
            [7, -8, 30],
            [6, -12, -50],
            [9, -18, 20],
          ].map(([x, y, r], i) => (
            <path key={i} d="M0 0 Q5 -4 10 0 Q5 4 0 0 Z" transform={`translate(${x} ${y}) rotate(${r})`} fill={i % 2 ? '#7cc25a' : '#5aa040'} />
          ))}
        </g>
      );
    case '🌸':
      return (
        <g transform={`translate(${rimX - 14} ${rimY + 2})`}>
          {[0, 1, 2, 3, 4].map((i) => (
            <ellipse key={i} cx="0" cy="-4" rx="3" ry="4.4" fill="#f7c4da" stroke="#e48fb4" strokeWidth=".5" transform={`rotate(${i * 72})`} />
          ))}
          <circle r="2" fill="#ffd86a" />
        </g>
      );
    case '⭐':
      return (
        <g transform={`translate(${rimX - 4} ${rimY - 6})`}>
          <path d="M0 -8 L2.4 -2.4 L8 -2 L3.6 1.8 L5 7.6 L0 4.4 L-5 7.6 L-3.6 1.8 L-8 -2 L-2.4 -2.4 Z" fill="#ffd86a" stroke="#e0a83a" strokeWidth=".8" />
          <circle cx="-1.5" cy="-2" r="1" fill="#fff" opacity=".8" />
        </g>
      );
    default:
      return null;
  }
}

/** かざりだけの小さな絵（つくる画面の選択肢） */
function GarnishIcon({ kind }: { kind: string }) {
  // かざりごとの中心（Garnish の描く位置）
  const c = ({ '🍒': [44, -8], '🍓': [44, 1], '🌿': [37, -2], '🌸': [30, 2], '⭐': [40, -6] } as Record<string, number[]>)[kind] ?? [44, 0];
  return (
    <svg className="conico-garnish-icon" viewBox={`${c[0] - 12} ${c[1] - 14} 24 28`} aria-hidden>
      <Garnish kind={kind} glass="high" top={0} />
    </svg>
  );
}

/** グラスの絵（ガラスの光・氷・泡・かざり） */
export function GlassArt({ glass, color, garnish, pouring = false }: { glass: Glass; color: string; garnish: string; pouring?: boolean }) {
  const id = useId().replace(/:/g, '');
  const liquid = pouring ? 'conico-liquid is-pouring' : 'conico-liquid';
  const rim = 'rgba(255,250,238,.85)';
  // グラスの形：外形・中身・ふちの高さ
  const shape = {
    high: { body: 'M12 22 L15 93 Q30 97 45 93 L48 22', fill: 'M14 36 L16.4 91 Q30 94.5 43.6 91 L46 36 Z', surf: [30, 36, 16], rimY: 22, rimRx: 18 },
    rock: { body: 'M7 48 L10 92 Q30 97 50 92 L53 48', fill: 'M9 60 L11 90 Q30 94 49 90 L51 60 Z', surf: [30, 60, 21], rimY: 48, rimRx: 23 },
    cocktail: { body: 'M5 36 Q30 76 55 36', fill: 'M9 42 Q30 70 51 42 Z', surf: [30, 42, 21], rimY: 36, rimRx: 25 },
    flute: { body: 'M21 12 L39 12 L37 58 Q30 66 23 58 Z', fill: 'M22 24 L38 24 L36.4 57 Q30 63 23.6 57 Z', surf: [30, 24, 8], rimY: 12, rimRx: 9 },
  }[glass];
  const [sx, sy, srx] = shape.surf;
  return (
    <svg className="conico-glass-art" viewBox="0 0 60 100" aria-hidden>
      <defs>
        <linearGradient id={`l${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={color} stopOpacity=".75" />
          <stop offset=".55" stopColor={color} stopOpacity=".92" />
          <stop offset="1" stopColor={color} stopOpacity="1" />
        </linearGradient>
        <radialGradient id={`g${id}`} cx=".5" cy=".7" r=".6">
          <stop offset="0" stopColor="#fff6d8" stopOpacity=".55" />
          <stop offset="1" stopColor="#fff6d8" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`s${id}`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#fff" stopOpacity=".28" />
          <stop offset=".25" stopColor="#fff" stopOpacity=".06" />
          <stop offset=".8" stopColor="#fff" stopOpacity=".04" />
          <stop offset="1" stopColor="#fff" stopOpacity=".22" />
        </linearGradient>
      </defs>
      {/* 置いたところの影と、グラスごしの色の映りこみ */}
      <ellipse cx="30" cy="97" rx="19" ry="2.6" fill="rgba(0,0,0,.35)" />
      <ellipse cx="30" cy="97" rx="12" ry="1.6" fill={color} opacity=".35" />

      {/* 中身（注ぐと下から満ちる） */}
      <g className={liquid}>
        <path d={shape.fill} fill={`url(#l${id})`} />
        <path d={shape.fill} fill={`url(#g${id})`} />
        {(glass === 'high' || glass === 'rock') && (
          <>
            <rect x={glass === 'rock' ? 15 : 17} y={shape.surf[1] - 4} width="12" height="12" rx="2.5" fill="rgba(255,255,255,.38)" stroke="rgba(255,255,255,.75)" strokeWidth=".8" transform={`rotate(-10 ${glass === 'rock' ? 21 : 23} ${shape.surf[1] + 2})`} />
            <rect x={glass === 'rock' ? 30 : 29} y={shape.surf[1] + 3} width="11" height="11" rx="2.5" fill="rgba(255,255,255,.3)" stroke="rgba(255,255,255,.65)" strokeWidth=".8" transform={`rotate(12 ${glass === 'rock' ? 35 : 34} ${shape.surf[1] + 8})`} />
            {glass === 'high' && <rect x="20" y={shape.surf[1] + 16} width="10" height="10" rx="2.5" fill="rgba(255,255,255,.22)" stroke="rgba(255,255,255,.5)" strokeWidth=".7" transform={`rotate(6 25 ${shape.surf[1] + 21})`} />}
          </>
        )}
        {/* 泡 */}
        {glass !== 'cocktail' &&
          [0, 1, 2, 3].map((i) => (
            <circle key={i} className="conico-bubble" cx={22 + i * 5} cy={glass === 'flute' ? 54 : 86} r={i % 2 ? 0.9 : 1.2} fill="rgba(255,255,255,.85)" style={{ animationDelay: `${i * 0.55}s` }} />
          ))}
        <ellipse cx={sx} cy={sy} rx={srx} ry={glass === 'flute' ? 1.4 : 2.4} fill="#fff" opacity=".35" />
      </g>

      {/* ガラス */}
      <path d={glass === 'cocktail' ? 'M5 36 Q30 76 55 36 Z' : shape.body + ' Z'} fill={`url(#s${id})`} />
      <path d={shape.body} fill="none" stroke={rim} strokeWidth="1.3" strokeLinejoin="round" />
      <ellipse cx="30" cy={shape.rimY} rx={shape.rimRx} ry={glass === 'flute' ? 1.6 : 2.6} fill="rgba(255,255,255,.08)" stroke={rim} strokeWidth="1.1" />
      {/* 脚 */}
      {(glass === 'cocktail' || glass === 'flute') && (
        <>
          <path d={glass === 'cocktail' ? 'M30 56 L30 92' : 'M30 63 L30 92'} stroke={rim} strokeWidth="1.6" />
          <ellipse cx="30" cy="93.5" rx="12" ry="2.6" fill="rgba(255,255,255,.12)" stroke={rim} strokeWidth="1.1" />
        </>
      )}
      {/* 厚い底 */}
      {(glass === 'high' || glass === 'rock') && <path d={glass === 'rock' ? 'M10.4 88 Q30 92 49.6 88' : 'M15.6 88 Q30 91.5 44.4 88'} stroke="rgba(255,255,255,.45)" strokeWidth="2.4" fill="none" />}
      {/* 光の筋 */}
      <path
        d={glass === 'cocktail' ? 'M12 40 Q18 50 24 55' : glass === 'flute' ? 'M24 16 L24.6 50' : glass === 'rock' ? 'M12 53 L13.6 86' : 'M16.5 27 L18.4 86'}
        stroke="#fff"
        strokeWidth="1.8"
        strokeLinecap="round"
        opacity=".55"
      />

      <Garnish kind={garnish} glass={glass} top={shape.rimY} />

      {/* きらめき */}
      <path className="conico-twinkle" d="M54 30 l1.2 3.2 l3.2 1.2 l-3.2 1.2 l-1.2 3.2 l-1.2 -3.2 l-3.2 -1.2 l3.2 -1.2 Z" fill="#fff4c8" />
      <path className="conico-twinkle conico-twinkle--2" d="M6 66 l.9 2.4 l2.4 .9 l-2.4 .9 l-.9 2.4 l-.9 -2.4 l-2.4 -.9 l2.4 -.9 Z" fill="#fff4c8" />
    </svg>
  );
}

// ─────────────────────────── 夕暮れの坂道（集合場所） ───────────────────────────

export function SakamichiWorld() {
  const me = useMe();
  const dispatch = useDispatch();
  const [entering, setEntering] = useState(false);
  const [film, setFilm] = useState(false);
  const filmRef = useRef<HTMLVideoElement>(null);
  const belled = useRef(false);
  const [bell, setBell] = useState(0);
  const [hint, setHint] = useState(false);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  // 扉のベルは映像に合わせて鳴らすので、先に読みこんでおく
  useEffect(() => {
    const file = worldAssets.conico.sfx?.door;
    if (file) void fetch(assetUrl(file)).catch(() => undefined);
  }, []);

  useActionEffect((action) => {
    if (action.type !== 'fx' || action.world !== 'sakamichi') return;
    if (action.fx === 'bell') {
      setBell(Date.now());
      sound.clockBell(2);
    }
    if (action.fx === 'enter') void openDoor();
  });

  const arrive = (delay: number) => {
    if (me.role !== 'host') return;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => dispatch({ type: 'travel', world: 'conico', at: Date.now() }), delay);
  };

  // 映像が流せないときは、店先の絵へ吸いこまれる演出
  const zoomIn = () => {
    setFilm(false);
    setEntering(true);
    window.setTimeout(() => doorBell(), 1100);
    window.setTimeout(() => sound.whoosh(), 2300);
    arrive(ENTER_MS);
  };

  const openDoor = async () => {
    const v = filmRef.current;
    if (!v) return zoomIn();
    belled.current = false;
    v.currentTime = 0;
    // 映像の音は、はじめの「ぎぃぃ」だけ（後半は消してある）。効果音の音量設定に合わせて大きめに
    v.volume = Math.min(1, 0.25 + sound.sfxVolume * 5);
    v.muted = !sound.enabled;
    setEntering(true);
    setFilm(true);
    arrive(FILM_MAX_MS);
    try {
      await v.play();
    } catch {
      try {
        v.muted = true;
        await v.play();
      } catch {
        zoomIn();
      }
    }
  };

  const enter = () => {
    if (entering) return;
    if (me.role !== 'host') {
      setHint(true);
      window.setTimeout(() => setHint(false), 3200);
      return;
    }
    dispatch({ type: 'fx', world: 'sakamichi', fx: 'enter' });
  };

  const stage = (
    <>
      {/* 灯りのゆらぎ */}
      {[
        [8.5, 19, 1],
        [90, 30, 1.3],
        [73, 57, 0.8],
        [19, 32, 1.1],
      ].map(([x, y, s], i) => (
        <span key={i} className="conico-lamp" style={{ left: `${x}%`, top: `${y}%`, ['--s' as string]: String(s), animationDelay: `${i * 0.7}s` }} aria-hidden />
      ))}
      {/* 町の上を、紙ひこうきがゆっくり飛んでいく */}
      {[0, 1, 2].map((i) => (
        <span key={i} className={`conico-plane conico-plane--${i}`} aria-hidden>
          <svg viewBox="0 0 24 14">
            <path d="M0 7 L24 0 L10 9 Z" fill="#fbf4ea" />
            <path d="M10 9 L24 0 L13 14 Z" fill="#d9cbe6" />
          </svg>
        </span>
      ))}
      {/* お店（窓と、扉へつづく石段） */}
      <button className="hotspot conico-shop" style={{ left: '19%', top: '42%', width: '24%', height: '44%' }} onClick={enter} aria-label="スナックの扉をあける" />
      {/* 時計台：触れると、鐘が鳴る（みんなの画面で） */}
      <button
        className="hotspot conico-clock"
        style={{ left: '78.5%', top: '30%', width: '7%', height: '30%' }}
        onClick={() => dispatch({ type: 'fx', world: 'sakamichi', fx: 'bell' })}
        aria-label="時計台の鐘を鳴らす"
      />
      {bell > 0 && <span key={bell} className="conico-bell-glow" style={{ left: '79%', top: '31%' }} aria-hidden />}
    </>
  );

  return (
    <ImageWorld
      world="sakamichi"
      kind="town"
      src={SAKAMICHI}
      aspect={SAKAMICHI_ASPECT}
      fallback="linear-gradient(#3a2a5e, #a0607a 55%, #1a1224)"
      stage={stage}
    >
      <p className="world-hint world-hint--top">みんながそろったら、お店の扉をあけよう</p>
      {hint && <p className="world-hint">お店へは、ホストがみんなを案内します</p>}
      {me.role === 'host' && !entering && (
        <button className="world-action world-action--torii" onClick={enter}>
          <span aria-hidden>🚪</span> お店に入る
        </button>
      )}
      {/* ドアノブに手をかけて、扉をあける映像。坂道に来たときから読みこんでおく */}
      <video
        ref={filmRef}
        className={`furin-film ${film ? 'is-playing' : ''}`}
        src={assetUrl(DOOR_FILM)}
        poster={assetUrl(DOOR_POSTER)}
        preload="auto"
        playsInline
        aria-hidden
        onTimeUpdate={(e) => {
          if (!belled.current && e.currentTarget.currentTime > DOOR_OPENS_AT) {
            belled.current = true;
            doorBell();
          }
        }}
        onEnded={() => arrive(0)}
        onError={() => {
          if (film) zoomIn();
        }}
      />
      {/* 扉をあけて、店へ吸いこまれる（映像が流せなかったとき） */}
      {entering && !film && (
        <div className="conico-enter" aria-hidden>
          <div className="conico-enter__front" style={{ backgroundImage: `url(${assetUrl(STOREFRONT)})`, transformOrigin: DOOR_AT }} />
          <div className="conico-enter__warm" />
        </div>
      )}
    </ImageWorld>
  );
}

// ─────────────────────────── スナックの店内 ───────────────────────────

type Panel = null | 'menu' | 'make';

export function ConicoWorld() {
  const me = useMe();
  const dispatch = useDispatch();
  const participants = useSession((s) => s.participants);
  const drinks = useSession((s) => s.drinks ?? []);
  const [panel, setPanel] = useState<Panel>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [cheers, setCheers] = useState(0);
  const [piano, setPiano] = useState(0);
  // 店員さんのふきだし
  const [say, setSay] = useState<{ key: number; text: string; sticker?: string } | null>(null);
  const sayTimer = useRef(0);
  const speak = (text: string, ms = 5200, sticker?: string) => {
    const key = Date.now();
    setSay({ key, text, sticker });
    window.clearTimeout(sayTimer.current);
    sayTimer.current = window.setTimeout(() => setSay(null), ms);
  };
  useEffect(() => {
    // 店に入ったら、ひとこと
    const t = window.setTimeout(() => speak(STAFF_LINES[0], 6000, 'flowers'), 1600);
    return () => {
      window.clearTimeout(t);
      window.clearTimeout(sayTimer.current);
    };
  }, []);
  // オリジナルの一杯
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const [color, setColor] = useState(COLORS[3]);
  const [glass, setGlass] = useState<Glass>('cocktail');
  const [garnish, setGarnish] = useState('⭐');

  // 席ごとに、いちばん新しい一杯をカウンターに置く
  const latest = SEATS.map((s) => [...drinks].reverse().find((d) => d.seat === s.seat)).map((d, i) => (d ? { d, i } : null)).filter(Boolean) as {
    d: Drink;
    i: number;
  }[];

  // 新しい一杯がきたら、注ぐ音と、名札をしばらく見せる
  const seen = useRef<Set<string> | null>(null);
  const [pouring, setPouring] = useState<string | null>(null);
  useEffect(() => {
    if (seen.current === null) {
      seen.current = new Set(drinks.map((d) => d.id));
      return;
    }
    const fresh = drinks.filter((d) => !seen.current!.has(d.id));
    fresh.forEach((d) => seen.current!.add(d.id));
    const last = fresh[fresh.length - 1];
    if (!last) return;
    setOpen(last.id);
    setPouring(last.id);
    window.setTimeout(() => speak(`「${last.name}」、お待たせしました。`, 5200, last.menu === 7 ? 'flowers' : undefined), 3700);
    // 氷を入れて → カクテルはかき混ぜる／ほかは炭酸を注ぐ → 最後にグラスが鳴る
    if (!sound.sample('conico', 'ice', 0.9)) sound.clink(0.5, 3);
    const t0 = window.setTimeout(() => {
      const ok = last.glass === 'cocktail' ? sound.sample('conico', 'stir', 0.9) : sound.sample('conico', 'soda', 0.9);
      if (!ok) sound.pour(1.3);
    }, 1100);
    const t3 = window.setTimeout(() => sound.clink(0.6), 3600);
    const t1 = window.setTimeout(() => setPouring((p) => (p === last.id ? null : p)), 3500);
    const t2 = window.setTimeout(() => setOpen((cur) => (cur === last.id ? null : cur)), 6000);
    return () => {
      window.clearTimeout(t0);
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
    };
  }, [drinks]);

  useActionEffect((action) => {
    if (action.type !== 'fx' || action.world !== 'conico') return;
    if (action.fx === 'cheers') {
      const at = Date.now();
      setCheers(at);
      window.setTimeout(() => setCheers((c) => (c === at ? 0 : c)), 1900);
      window.setTimeout(() => sound.clink(1, Math.max(2, latest.length)), 450);
    }
    if (action.fx === 'staff') {
      speak(STAFF_LINES[(action.value ?? 0) % STAFF_LINES.length]);
      sound.bell();
    }
    if (action.fx === 'piano') {
      setPiano(Date.now());
      sound.piano(action.value ?? 0);
    }
  });

  const order = (d: Omit<Drink, 'id' | 'seat' | 'at'>) => {
    dispatch({ type: 'orderDrink', drink: { ...d, id: uid(), seat: me.seat, at: Date.now() } });
    setPanel(null);
  };

  const make = () => {
    const n = name.trim();
    if (!n) return;
    order({ menu: -1, name: n.slice(0, 16), note: note.trim().slice(0, 30), color, glass, garnish });
    setName('');
    setNote('');
  };

  const stage = (
    <>
      {/* 黒板のメニュー・本日のおすすめ */}
      <button className="hotspot conico-board" style={{ left: '71.5%', top: '19%', width: '15%', height: '20%' }} onClick={() => setPanel('menu')} aria-label="メニューを見る" />
      <button className="hotspot conico-board" style={{ left: '5.5%', top: '63%', width: '11%', height: '22%' }} onClick={() => setPanel('menu')} aria-label="本日のおすすめ" />
      {/* 店員さん：話しかけると、ひとこと（みんなの画面で） */}
      <button
        className="conico-staff conico-staff--full"
        style={{ left: '25%', top: '35%', width: '13.8%' }}
        onClick={() => dispatch({ type: 'fx', world: 'conico', fx: 'staff', value: 1 + Math.floor(Math.random() * (STAFF_LINES.length - 1)) })}
        aria-label="コニコに話しかける"
      >
        <img src={assetUrl(STAFF)} alt="" draggable={false} />
      </button>
      {say && (
        <span key={say.key} className="conico-say" style={{ left: '31.5%', top: '40%' }} role="status">
          {say.sticker && <img className="conico-say__sticker" src={STICKER(say.sticker)} alt="" aria-hidden />}
          <small>コニコ</small>
          {say.text}
        </span>
      )}
      {/* ピアノ：触れると、短いフレーズが流れる（みんなの画面で） */}
      <button
        className="hotspot conico-piano"
        style={{ left: '47%', top: '47%', width: '13%', height: '10%' }}
        onClick={() => dispatch({ type: 'fx', world: 'conico', fx: 'piano', value: Math.floor(Math.random() * 4) })}
        aria-label="ピアノを弾く"
      />
      {piano > 0 &&
        [0, 1, 2].map((i) => (
          <span key={`${piano}-${i}`} className="conico-note" style={{ left: `${46 + i * 3}%`, top: '45%', animationDelay: `${i * 0.35}s` }} aria-hidden>
            {i % 2 ? '♪' : '♫'}
          </span>
        ))}
      {/* 灯りのゆらぎ */}
      {[
        [30, 9, 1],
        [38.5, 18, 1],
        [54, 15, 1.2],
        [52.5, 54, 0.9],
        [80, 37, 1],
        [71.5, 85, 1.1],
        [13.5, 85, 1],
      ].map(([x, y, s], i) => (
        <span key={i} className="conico-lamp conico-lamp--warm" style={{ left: `${x}%`, top: `${y}%`, ['--s' as string]: String(s), animationDelay: `${i * 0.5}s` }} aria-hidden />
      ))}

      {/* カウンターの上のグラス */}
      {latest.map(({ d, i }) => {
        const p = slotOf(i);
        const who = displayName(participants[d.seat]?.name, d.seat);
        return (
          <button
            key={d.seat}
            className={`conico-glass ${p.left > 50 ? 'is-right' : 'is-left'} ${open === d.id ? 'is-open' : ''} ${cheers ? 'is-cheers' : ''}`}
            style={{ left: `${p.left}%`, top: `${p.top}%`, ['--dir' as string]: String(i < 2 ? 1 : -1) }}
            onClick={() => setOpen((cur) => (cur === d.id ? null : d.id))}
            aria-label={`${who}さんの「${d.name}」`}
          >
            <span key={cheers} className="conico-glass__lift">
              <GlassArt glass={d.glass} color={d.color} garnish={d.garnish} pouring={pouring === d.id} />
            </span>
            {open === d.id && (
              <span className="conico-glass__card" role="status">
                <small>{who}さんの一杯</small>
                <b>{d.name}</b>
                {d.note && <span>{d.note}</span>}
              </span>
            )}
          </button>
        );
      })}
      {cheers > 0 && <span key={`c-${cheers}`} className="conico-cheers" style={{ left: '54%', top: '50%' }} aria-hidden />}
      {cheers > 0 && <img key={`cs-${cheers}`} className="conico-sticker-pop" src={STICKER('cheers')} style={{ left: '50%', top: '40%' }} alt="" aria-hidden />}
    </>
  );

  return (
    <ImageWorld
      world="conico"
      kind="dust"
      src={INSIDE}
      aspect={INSIDE_ASPECT}
      fallback="linear-gradient(#2a1a14, #4a2e22 55%, #140c0a)"
      stage={stage}
    >
      <div className="furin-tools conico-tools">
        <button className={`chip ${panel === 'menu' ? 'is-on' : ''}`} onClick={() => setPanel((p) => (p === 'menu' ? null : 'menu'))}>
          <span aria-hidden>🍹</span> メニューを見る
        </button>
        <button className={`chip ${panel === 'make' ? 'is-on' : ''}`} onClick={() => setPanel((p) => (p === 'make' ? null : 'make'))}>
          <span aria-hidden>🍸</span> 一杯をつくる
        </button>
        <button className="chip" onClick={() => dispatch({ type: 'fx', world: 'conico', fx: 'cheers' })} disabled={latest.length === 0}>
          <img className="conico-chip-icon" src={STICKER('cheers')} alt="" aria-hidden /> 乾杯
        </button>
      </div>

      {panel === 'menu' && (
        <div className="conico-panel conico-panel--menu" role="dialog" aria-label="今夜のドリンク">
          <header>
            <b>今夜のドリンク</b>
            <button className="conico-panel__close" onClick={() => setPanel(null)} aria-label="とじる">
              ×
            </button>
          </header>
          {/* 広い画面：メニュー表の絵をそのまま。枠を押すと頼める */}
          <div className="conico-menu-art">
            <img src={assetUrl(MENU_ART)} alt="酒場《Conico》今夜のドリンク" draggable={false} />
            {MENU.map((m, i) => (
              <button
                key={m.name}
                className="conico-menu-art__cell"
                style={{ left: `${MENU_CELLS[i][0]}%`, top: `${MENU_CELLS[i][1]}%`, width: `${MENU_CELLS[i][2]}%`, height: `${MENU_CELLS[i][3]}%` }}
                onClick={() => order({ menu: i, ...m })}
                aria-label={m.name}
              />
            ))}
          </div>
          {/* せまい画面：文字のリスト */}
          <ul className="conico-menu">
            {MENU.map((m, i) => (
              <li key={m.name}>
                <button onClick={() => order({ menu: i, ...m })}>
                  <span className="conico-menu__glass">
                    <GlassArt glass={m.glass} color={m.color} garnish={m.garnish} />
                  </span>
                  <span className="conico-menu__text">
                    <b>
                      <em>{String(i + 1).padStart(2, '0')}</em> {m.name}
                    </b>
                    <small>{m.note}</small>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <div className="conico-panel__row">
            <button className="conico-panel__switch" onClick={() => { const i = Math.floor(Math.random() * MENU.length); order({ menu: i, ...MENU[i] }); }}>
              なんとなく、おまかせで
            </button>
            <button className="conico-panel__switch" onClick={() => setPanel('make')}>
              メニューにない一杯を、つくる →
            </button>
          </div>
        </div>
      )}

      {panel === 'make' && (
        <form
          className="conico-panel conico-make"
          onSubmit={(e) => {
            e.preventDefault();
            make();
          }}
        >
          <header>
            <b>自分だけの一杯</b>
            <button type="button" className="conico-panel__close" onClick={() => setPanel(null)} aria-label="とじる">
              ×
            </button>
          </header>
          <div className="conico-make__body">
            <span className="conico-make__preview">
              <GlassArt glass={glass} color={color} garnish={garnish} />
            </span>
            <div className="conico-make__fields">
              <label>
                <small>グラス</small>
                <span className="conico-pick">
                  {GLASSES.map((g) => (
                    <button type="button" key={g.id} className={glass === g.id ? 'is-on' : ''} onClick={() => setGlass(g.id)}>
                      {g.label}
                    </button>
                  ))}
                </span>
              </label>
              <label>
                <small>色</small>
                <span className="conico-pick">
                  {COLORS.map((c) => (
                    <button type="button" key={c} className={`conico-swatch ${color === c ? 'is-on' : ''}`} style={{ background: c }} onClick={() => setColor(c)} aria-label={c} />
                  ))}
                </span>
              </label>
              <label>
                <small>かざり</small>
                <span className="conico-pick">
                  {GARNISHES.map((g) => (
                    <button type="button" key={g || 'none'} className={garnish === g ? 'is-on' : ''} onClick={() => setGarnish(g)}>
                      {g ? <GarnishIcon kind={g} /> : 'なし'}
                    </button>
                  ))}
                </span>
              </label>
            </div>
          </div>
          <input className="field" value={name} onChange={(e) => setName(e.target.value)} placeholder="名前（例：明日もがんばれるソーダ）" maxLength={16} />
          <input className="field" value={note} onChange={(e) => setNote(e.target.value)} placeholder="ひとこと（何に乾杯する？）" maxLength={30} />
          <button className="btn btn--primary" disabled={!name.trim()}>
            カウンターに置く
          </button>
        </form>
      )}
    </ImageWorld>
  );
}
