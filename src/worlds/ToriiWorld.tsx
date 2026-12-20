import { useEffect, useRef, useState } from 'react';
import { sound } from '../audio/sound';
import { worldAssets } from '../config/assets';
import { displayName } from '../data/seats';
import { AIZUCHI, KAZAGURUMA, MIRAI_LINES, MIRAI_SCRIPT, MIRAI_WORDS, TORII_FORTUNES, decodeOmikuji, encodeOmikuji, fillName } from '../data/torii';
import { useVoice } from '../voice/VoiceContext';
import { keepsake } from '../state/actions';
import { useGuestNames } from '../ui/Narration';
import { useActionEffect, useDispatch, useMe, useSession } from '../state/RoomContext';
import type { SeatId } from '../state/types';
import { renderOmikujiCard, shareOrDownload } from '../ui/omikujiCard';
import { useSpeech } from '../ui/Speech';
import type { AmbientScene } from './AmbientScene';
import { ImageWorld } from './ImageWorld';

const GATE = worldAssets.torii.scenes?.gate;
export const TORII_ASPECT = 2000 / 1145;

interface Slip {
  kind: 'omikuji' | 'kazaguruma';
  seat: SeatId;
  fortune: string;
  word: string;
  /** 運勢・風車の色の番号 */
  index: number;
  color?: string;
  at: number;
  key: number;
}

/** 看板の三か条（絵の中の位置。left/top は中心、%）。icon は行の頭の印（桜・ハート・灯籠）の位置 */
const RULES: { left: number; top: number; width: number; height: number; icon?: [number, number] }[] = [
  { left: 25.5, top: 25.8, width: 31, height: 8 },
  { left: 25.8, top: 43, width: 33, height: 10, icon: [11.7, 41] },
  { left: 25.8, top: 60.3, width: 33, height: 10, icon: [11.7, 58.8] },
  { left: 25.8, top: 77.7, width: 33, height: 10, icon: [11.7, 77.5] },
];

/** 看板の上のランプ（絵の中の位置、%） */
const LAMP: [number, number] = [24.85, 12.6];

/** 移動の幕（WorldStage）が明けきるまでの時間。看板はそのあとで灯す */
const ARRIVE_MS = 3200;

/** おみくじ掛け（看板と灯籠のあいだに立てる）。結んだおみくじは3本の縄に順に並ぶ */
const RACK = { left: 49.5, top: 77, width: 10, height: 22 };
const RACK_ROWS = [34, 58, 82];

/** 風車（くるくる回る） */
export function Pinwheel({ color, size = 40, spin = true }: { color: string; size?: number; spin?: boolean }) {
  return (
    <svg className={`pinwheel ${spin ? 'is-spinning' : ''}`} width={size} height={size} viewBox="-20 -20 40 40" aria-hidden>
      {[0, 90, 180, 270].map((r, i) => (
        <path key={r} d="M0 0 L0 -18 Q10 -14 10 -4 Z" fill={i % 2 ? color : '#fff4e6'} stroke={color} strokeWidth="1" transform={`rotate(${r})`} />
      ))}
      <circle r="2.4" fill="#c99a3c" />
    </svg>
  );
}

/**
 * ほどきへの鳥居（ちえさんの絵）。灯籠祭のひとつ手前の部屋。
 * 狐面の巫女・未来が話を聞いてくれる。話し終えたら、おみくじを引いて記念に持ち帰れる。
 */
export function ToriiWorld() {
  const me = useMe();
  const dispatch = useDispatch();
  const participants = useSession((s) => s.participants);
  const mirai = useSpeech(MIRAI_LINES);
  const [scene, setScene] = useState<AmbientScene | null>(null);
  const [slip, setSlip] = useState<Slip | null>(null);
  const [shaking, setShaking] = useState(false);
  const [saving, setSaving] = useState(false);
  // ホストが台本から出した、全員に見える未来のセリフ
  const [shared, setShared] = useState<{ text: string; key: number } | null>(null);
  const sharedTimer = useRef(0);
  const [scriptOpen, setScriptOpen] = useState(false);
  const [freeLine, setFreeLine] = useState('');
  const [passing, setPassing] = useState(false);
  const guests = useGuestNames();
  const knots = useSession((s) => s.knots ?? []);
  const [tied, setTied] = useState<number | null>(null);
  const [wheelOpen, setWheelOpen] = useState(false);
  // C：着いたら、三か条が一行ずつ灯る。だれかが触れた行は、みんなの画面で光る
  const [lit, setLit] = useState(0);
  const [ping, setPing] = useState<{ i: number; key: number } | null>(null);
  // D：だれかが話しているあいだ、未来がときどき相づちを打つ
  const { speaking } = useVoice();
  const [aizuchi, setAizuchi] = useState<{ text: string; key: number; x: number } | null>(null);
  const talking = speaking.length > 0;
  useEffect(() => () => window.clearTimeout(sharedTimer.current), []);

  useEffect(() => {
    const ts = RULES.map((_, i) =>
      window.setTimeout(() => {
        setLit(i + 1);
        sound.chime(i % 4, undefined, 0.18);
      }, ARRIVE_MS + i * 1300),
    );
    return () => ts.forEach(clearTimeout);
  }, []);

  useEffect(() => {
    if (!talking) return;
    let alive = true;
    const tick = () => {
      if (!alive) return;
      const next = { text: AIZUCHI[Math.floor(Math.random() * AIZUCHI.length)], key: Date.now(), x: 78 + Math.random() * 8 };
      setAizuchi(next);
      window.setTimeout(() => setAizuchi((cur) => (cur?.key === next.key ? null : cur)), 1800);
      timer = window.setTimeout(tick, 3200 + Math.random() * 2600);
    };
    // 話しはじめてすぐではなく、少し聞いてから
    let timer = window.setTimeout(tick, 1600);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [talking]);

  // だれかがおみくじを引いたら、みんなの画面に同じ紙がひらく
  useActionEffect((action) => {
    if (action.type !== 'fx' || action.world !== 'torii') return;
    if (action.fx === 'omikuji' && action.by && action.value !== undefined) {
      setShaking(true);
      sound.chime(0, undefined, 0.5);
      window.setTimeout(() => {
        setShaking(false);
        setSlip({ kind: 'omikuji', seat: action.by!, ...decodeOmikuji(action.value!), index: Math.floor(action.value! / 100), at: Date.now(), key: Date.now() });
        scene?.burst(0.8, 0.55, 20, 40);
        sound.chime(2, undefined, 0.45);
      }, 1100);
    }
    if (action.fx === 'kazaguruma' && action.by && action.value !== undefined) {
      const c = KAZAGURUMA[Math.floor(action.value / 100)] ?? KAZAGURUMA[0];
      const word = (MIRAI_WORDS[action.value % 100] ?? MIRAI_WORDS[0]).text;
      setSlip({ kind: 'kazaguruma', seat: action.by, fortune: c.name, color: c.color, word, index: Math.floor(action.value / 100), at: Date.now(), key: Date.now() });
      scene?.burst(0.1, 0.7, 30, 40);
      sound.chime(1, undefined, 0.4);
      window.setTimeout(() => sound.chime(3, undefined, 0.3), 200);
    }
    if (action.fx === 'rule' && action.value !== undefined) {
      setPing({ i: action.value, key: Date.now() });
      sound.chime(action.value % 4, undefined, 0.35);
    }
    if (action.fx === 'mirai' && action.text) {
      const next = { text: action.text, key: Date.now() };
      setShared(next);
      sound.chime(4, undefined, 0.25);
      // 長いセリフほど、長く出しておく
      window.clearTimeout(sharedTimer.current);
      sharedTimer.current = window.setTimeout(() => setShared((cur) => (cur?.key === next.key ? null : cur)), 6000 + action.text.length * 120);
    }
    if (action.fx === 'pass') {
      // 鳥居の奥へ吸いこまれていく（移動はホストの画面から少しあとに起こす）
      setPassing(true);
      sound.whoosh();
      sound.chime(0, undefined, 0.5);
    }
    if (action.fx === 'bell') {
      scene?.burst(0.74, 0.2, 40, 30);
      sound.chime(1, undefined, 0.5);
    }
  });

  const draw = () => {
    if (shaking) return;
    const value = encodeOmikuji(Math.floor(Math.random() * TORII_FORTUNES.length), Math.floor(Math.random() * MIRAI_WORDS.length));
    dispatch({ type: 'fx', world: 'torii', fx: 'omikuji', value, by: me.seat });
  };

  const spinWheel = (i: number) => {
    setWheelOpen(false);
    dispatch({ type: 'fx', world: 'torii', fx: 'kazaguruma', value: encodeOmikuji(i, Math.floor(Math.random() * MIRAI_WORDS.length)), by: me.seat });
  };

  const save = async () => {
    if (!slip) return;
    setSaving(true);
    const name = displayName(participants[slip.seat]?.name, slip.seat);
    const label = slip.kind === 'kazaguruma' ? 'ほどきへの鳥居　風車' : 'ほどきへの鳥居　おみくじ';
    const blob = await renderOmikujiCard({ name, fortune: slip.fortune, word: slip.word, at: slip.at, label, color: slip.color });
    setSaving(false);
    if (blob) await shareOrDownload(blob, `${slip.kind === 'kazaguruma' ? '風車' : 'おみくじ'}_${name}.png`);
  };

  // E：引いたおみくじを、おみくじ掛けに結ぶ（みんなの画面に残り、今日の記録にも載る）
  const tie = () => {
    if (!slip || slip.kind !== 'omikuji' || tied === slip.key) return;
    const k = keepsake(me.seat, '', 0.12 + Math.random() * 0.76, slip.index);
    dispatch({ type: 'tieOmikuji', knot: { ...k, text: slip.word } });
    setTied(slip.key);
    sound.chime(2, undefined, 0.4);
  };

  const say = (text: string) => {
    const t = fillName(text.trim(), guests).slice(0, 200);
    if (t) dispatch({ type: 'fx', world: 'torii', fx: 'mirai', text: t });
  };

  const travel = () => {
    if (passing) return;
    dispatch({ type: 'fx', world: 'torii', fx: 'pass' });
    window.setTimeout(() => dispatch({ type: 'travel', world: 'lantern', at: Date.now() }), 2400);
  };

  const stage = (
    <>
      {/* 鳥居の鈴（しめ縄）に触れると、みんなの画面で鳴る */}
      <button
        className="hotspot"
        style={{ left: '74.5%', top: '27%', width: '30%', height: '14%' }}
        onClick={() => dispatch({ type: 'fx', world: 'torii', fx: 'bell' })}
        aria-label="鳥居のしめ縄に触れる"
      />
      <button className="hotspot torii-mirai" style={{ left: '82%', top: '66%', width: '14%', height: '60%' }} onClick={mirai.say} aria-label="未来に話しかける" />
      {/* 三か条：一行ずつ灯る。触れると、みんなの画面でその行が光る */}
      {RULES.map((r, i) => (
        <button
          key={`${i}-${ping?.i === i ? ping.key : 0}`}
          className={`torii-rule ${i < lit ? 'is-lit' : ''} ${ping?.i === i ? 'is-ping' : ''}`}
          style={{ left: `${r.left}%`, top: `${r.top}%`, width: `${r.width}%`, height: `${r.height}%` }}
          onClick={() => dispatch({ type: 'fx', world: 'torii', fx: 'rule', value: i })}
          aria-label={i === 0 ? '灯籠祭の三か条' : `三か条の${i}つめ`}
        />
      ))}
      {/* 行の頭の印が、灯ったときにふわっと光る */}
      {RULES.map((r, i) =>
        r.icon ? (
          <span
            key={`icon-${i}-${ping?.i === i ? ping.key : 0}`}
            className={`torii-rule__icon ${i < lit ? 'is-lit' : ''} ${ping?.i === i ? 'is-ping' : ''}`}
            style={{ left: `${r.icon[0]}%`, top: `${r.icon[1]}%` }}
            aria-hidden
          />
        ) : null,
      )}
      {/* 看板のランプ：着いたら、ちらちらと灯る */}
      <span className={`torii-lamp ${lit > 0 ? 'is-on' : ''}`} style={{ left: `${LAMP[0]}%`, top: `${LAMP[1]}%` }} aria-hidden />
      {/* 未来のまわりの灯り（だれかが話していると、聞いているように明るくなる） */}
      <span className={`torii-listen ${talking ? 'is-on' : ''}`} style={{ left: '82%', top: '58%' }} aria-hidden />
      {aizuchi && (
        <span key={aizuchi.key} className="torii-aizuchi" style={{ left: `${aizuchi.x}%`, top: '34%' }} aria-hidden>
          {aizuchi.text}
        </span>
      )}
      {/* おみくじ掛け：結んだおみくじが、縄に順に並ぶ */}
      <div className="omikuji-rack" style={{ left: `${RACK.left}%`, top: `${RACK.top}%`, width: `${RACK.width}%`, height: `${RACK.height}%` }}>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
          <path d="M-4 12 L50 2 L104 12 L104 16 L-4 16 Z" fill="#3b2418" />
          <rect x="6" y="14" width="7" height="86" fill="#4a2c1c" />
          <rect x="87" y="14" width="7" height="86" fill="#4a2c1c" />
          {RACK_ROWS.map((y) => (
            <path key={y} d={`M9 ${y - 4} Q50 ${y + 3} 91 ${y - 4}`} stroke="#c9a46a" strokeWidth="1.6" fill="none" />
          ))}
        </svg>
        {knots.slice(-24).map((k, i) => {
          const row = i % RACK_ROWS.length;
          const t = (k.x - 0.12) / 0.76;
          return (
            <span
              key={k.id}
              className="torii-knot"
              style={{ left: `${16 + t * 68}%`, top: `${RACK_ROWS[row] - 3 + Math.sin(Math.PI * t) * 3}%` }}
              title={`${TORII_FORTUNES[k.y] ?? ''}：${k.text}`}
            >
              <i />
            </span>
          );
        })}
      </div>
    </>
  );

  return (
    <ImageWorld
      world="torii"
      kind="fireflies"
      src={GATE}
      aspect={TORII_ASPECT}
      fallback="linear-gradient(#1a0f3a, #6a2240 55%, #1a0c16)"
      stage={stage}
      stageClass={`torii__stage ${passing ? 'is-passing' : ''}`}
      onScene={(s) => {
        s.setSource(0.8, 0.6);
        setScene(s);
      }}
    >
      {shared ? (
        <p key={shared.key} className="npc-line npc-line--torii is-shared" onClick={() => setShared(null)}>
          <small>巫女・未来</small>
          {shared.text}
        </p>
      ) : (
        mirai.line && (
          <p key={mirai.lineKey} className="npc-line npc-line--torii">
            <small>巫女・未来</small>
            {mirai.line}
          </p>
        )
      )}
      {passing && <div className="torii-pass" aria-hidden />}

      <div className="omikuji omikuji--torii">
        <button className={`omikuji__box ${shaking ? 'is-shaking' : ''}`} onClick={draw} disabled={shaking} aria-label="おみくじを引く">
          <span className="omikuji__stick" aria-hidden />
          <span className="omikuji__label">おみくじ</span>
        </button>
        <button className={`kazaguruma-btn ${wheelOpen ? 'is-on' : ''}`} onClick={() => setWheelOpen((o) => !o)} aria-label="風車を選ぶ" aria-expanded={wheelOpen}>
          <Pinwheel color="#e2463a" size={34} />
          <small>風車</small>
        </button>
        {wheelOpen && (
          <div className="kazaguruma-pick" role="dialog" aria-label="風車を選ぶ">
            <small>気になる色を、ひとつ</small>
            <div>
              {KAZAGURUMA.map((c, i) => (
                <button key={c.name} onClick={() => spinWheel(i)} aria-label={c.name} title={c.name}>
                  <Pinwheel color={c.color} size={44} />
                </button>
              ))}
            </div>
          </div>
        )}
        {slip && (
          <div key={slip.key} className="omikuji__slip" role="status">
            <small>
              {displayName(participants[slip.seat]?.name, slip.seat)}さんの{slip.kind === 'kazaguruma' ? '風車' : 'おみくじ'}
            </small>
            <span className="omikuji__fortune" style={slip.color ? { color: slip.color } : undefined}>
              {slip.kind === 'kazaguruma' && <Pinwheel color={slip.color!} size={30} />} {slip.fortune}
            </span>
            <span className="omikuji__q">{slip.word}</span>
            <small>── 奏音のことばより</small>
            <span className="omikuji__actions">
              {slip.kind === 'omikuji' && slip.seat === me.seat && (
                <button className="chip" onClick={tie} disabled={tied === slip.key}>
                  {tied === slip.key ? '結びました' : 'おみくじ掛けに結ぶ'}
                </button>
              )}
              {(slip.seat === me.seat || me.role === 'host') && (
                <button className="chip" onClick={save} disabled={saving}>
                  {saving ? 'つくっています…' : '記念に保存する'}
                </button>
              )}
              <button className="chip" onClick={() => setSlip(null)}>
                とじる
              </button>
            </span>
          </div>
        )}
      </div>

      {me.role === 'host' && (
        <>
          {scriptOpen && (
            <div className="mirai-script" role="dialog" aria-label="未来の台本">
              <header>
                <strong>未来の台本</strong>
                <small>選ぶと、全員の画面に未来のセリフとして出ます</small>
              </header>
              {MIRAI_SCRIPT.map((g) => (
                <section key={g.scene}>
                  <h4>{g.scene}</h4>
                  {g.lines.map((l) => (
                    <button key={l} className="mirai-script__line" onClick={() => say(l)}>
                      {fillName(l, guests)}
                    </button>
                  ))}
                </section>
              ))}
              <form
                className="mirai-script__free"
                onSubmit={(e) => {
                  e.preventDefault();
                  say(freeLine);
                  setFreeLine('');
                }}
              >
                <input className="field" value={freeLine} onChange={(e) => setFreeLine(e.target.value)} placeholder="その場でしゃべらせる" maxLength={200} />
                <button className="btn btn--primary" disabled={!freeLine.trim()}>
                  言う
                </button>
              </form>
            </div>
          )}
          <div className="torii-host">
            <button className={`chip ${scriptOpen ? 'is-on' : ''}`} onClick={() => setScriptOpen((o) => !o)}>
              📜 未来の台本
            </button>
            <button className="world-action world-action--torii" onClick={travel} disabled={passing}>
              <span aria-hidden>⛩️</span> 鳥居をくぐる（灯籠祭へ）
            </button>
          </div>
        </>
      )}
    </ImageWorld>
  );
}
