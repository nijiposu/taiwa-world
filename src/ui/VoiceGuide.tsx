import { useEffect, useState } from 'react';
import { safeStorage } from '../state/util';
import { useVoice } from '../voice/VoiceContext';

const SEEN_KEY = 'taiwa:guide:v2';

interface Step {
  /** 照らす場所（CSS セレクタ） */
  target: string;
  title: string;
  text: string;
}

/** 声で入ったあとの、ボタンの短い紹介 */
const TOUR: Step[] = [
  { target: '.reactions', title: '気持ちを送る', text: '話を聞いて心が動いたら、ここから気持ちを送れます。' },
  { target: '.reaction:nth-child(3)', title: '私も話したい', text: '話したくなったら ✋。順番に、ホストが声をかけます。' },
  { target: '.tool--sound', title: '音の大きさ', text: 'BGM・効果音・みんなの声の大きさは、ここで変えられます。' },
];

const VOICE_STEP: Step = {
  target: '.tool--voice',
  title: 'まずは、声で参加',
  text: 'ここを押すと、この画面のまま声で話せます。顔出しはいりません（マイクの許可が出たら「許可」を）。',
};

/**
 * はじめて入った人への案内。まわりを暗くして「声で参加」だけを照らし、
 * 声で入ったら、ほかのボタンを1つずつ短く紹介する。そのブラウザで最初の1回だけ。
 */
export function VoiceGuide() {
  const { joined } = useVoice();
  const [done, setDone] = useState(() => safeStorage.get('local', SEEN_KEY) === '1');
  const [tour, setTour] = useState(-1);
  const [rect, setRect] = useState<DOMRect | null>(null);

  // 声で入ったら、紹介へ進む。
  // （声の機能は入室直後の一瞬だけ準備中なので、それを「声が使えない」と取りちがえない）
  useEffect(() => {
    if (done) return;
    if (joined && tour < 0) setTour(0);
  }, [joined, done, tour]);

  const step = done ? null : tour >= 0 ? TOUR[tour] : VOICE_STEP;

  // 照らす場所を追いかける（画面の大きさが変わっても合うように）
  useEffect(() => {
    if (!step) return;
    const find = () => {
      const el = document.querySelector(step.target);
      const r = el?.getBoundingClientRect() ?? null;
      setRect((prev) => (prev && r && prev.x === r.x && prev.y === r.y && prev.width === r.width && prev.height === r.height ? prev : r));
    };
    find();
    const id = window.setInterval(find, 300);
    return () => window.clearInterval(id);
  }, [step]);

  if (!step) return null;

  const finish = () => {
    safeStorage.set('local', SEEN_KEY, '1');
    setDone(true);
  };
  const next = () => (tour >= TOUR.length - 1 ? finish() : setTour(tour + 1));

  const pad = 8;
  const hole = rect
    ? { left: rect.left - pad, top: rect.top - pad, width: rect.width + pad * 2, height: rect.height + pad * 2 }
    : null;
  // 吹き出しは、照らした場所の上か下の、空いているほうに出す
  const below = !rect || rect.top < window.innerHeight / 2;
  const bubbleTop = rect ? (below ? rect.bottom + pad + 14 : undefined) : window.innerHeight / 2 - 80;
  const bubbleBottom = rect && !below ? window.innerHeight - rect.top + pad + 14 : undefined;
  const bubbleLeft = rect ? Math.min(Math.max(16, rect.left + rect.width / 2 - 160), window.innerWidth - 336) : window.innerWidth / 2 - 160;

  return (
    <div className="guide" aria-live="polite">
      {hole ? <div className={`guide__hole ${tour < 0 ? 'is-voice' : ''}`} style={hole} /> : <div className="guide__dim" />}
      <div className="guide__bubble" style={{ top: bubbleTop, bottom: bubbleBottom, left: Math.max(16, bubbleLeft) }}>
        <strong>{step.title}</strong>
        <p>{step.text}</p>
        <div className="guide__actions">
          {tour < 0 ? (
            <button className="chip" onClick={() => setTour(0)}>
              あとで
            </button>
          ) : (
            <>
              <button className="chip" onClick={finish}>
                とばす
              </button>
              <button className="chip is-on" onClick={next}>
                {tour >= TOUR.length - 1 ? 'はじめる' : `つぎへ（${tour + 1}/${TOUR.length}）`}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
