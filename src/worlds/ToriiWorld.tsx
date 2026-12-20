import { useEffect, useRef, useState } from 'react';
import { sound } from '../audio/sound';
import { worldAssets } from '../config/assets';
import { displayName } from '../data/seats';
import { MIRAI_LINES, MIRAI_SCRIPT, MIRAI_WORDS, TORII_FORTUNES, decodeOmikuji, encodeOmikuji, fillName } from '../data/torii';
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
  seat: SeatId;
  fortune: string;
  word: string;
  at: number;
  key: number;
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
  useEffect(() => () => window.clearTimeout(sharedTimer.current), []);

  // だれかがおみくじを引いたら、みんなの画面に同じ紙がひらく
  useActionEffect((action) => {
    if (action.type !== 'fx' || action.world !== 'torii') return;
    if (action.fx === 'omikuji' && action.by && action.value !== undefined) {
      setShaking(true);
      sound.chime(0, undefined, 0.5);
      window.setTimeout(() => {
        setShaking(false);
        setSlip({ seat: action.by!, ...decodeOmikuji(action.value!), at: Date.now(), key: Date.now() });
        scene?.burst(0.8, 0.55, 20, 40);
        sound.chime(2, undefined, 0.45);
      }, 1100);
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

  const save = async () => {
    if (!slip) return;
    setSaving(true);
    const name = displayName(participants[slip.seat]?.name, slip.seat);
    const blob = await renderOmikujiCard({ name, fortune: slip.fortune, word: slip.word, at: slip.at });
    setSaving(false);
    if (blob) await shareOrDownload(blob, `おみくじ_${name}.png`);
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
        style={{ left: '66%', top: '20%', width: '20%', height: '16%' }}
        onClick={() => dispatch({ type: 'fx', world: 'torii', fx: 'bell' })}
        aria-label="鳥居のしめ縄に触れる"
      />
      <button className="hotspot torii-mirai" style={{ left: '76%', top: '36%', width: '14%', height: '60%' }} onClick={mirai.say} aria-label="未来に話しかける" />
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
        {slip && (
          <div key={slip.key} className="omikuji__slip" role="status">
            <small>{displayName(participants[slip.seat]?.name, slip.seat)}さんのおみくじ</small>
            <span className="omikuji__fortune">{slip.fortune}</span>
            <span className="omikuji__q">{slip.word}</span>
            <small>── 奏音のことばより</small>
            <span className="omikuji__actions">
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
