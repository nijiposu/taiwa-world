import { useEffect, useState } from 'react';
import { useMe } from '../state/RoomContext';
import { safeStorage } from '../state/util';
import type { VoiceErrorKind } from '../voice/VoiceChat';
import { useVoice } from '../voice/VoiceContext';

const SEEN_KEY = 'taiwa:guide:v2';

interface Step {
  /** 照らす場所（CSS セレクタ） */
  target: string;
  title: string;
  text: string;
}

/** 声で入ったあとの、ボタンの短い紹介。最初は「声が届いているか」の確かめ */
const TOUR: Step[] = [
  { target: '.person.is-me', title: 'つながりました', text: 'なにか話してみてください。あなたのアイコンが緑に光れば、声が届いています。' },
  { target: '.reactions', title: '気持ちを送る', text: '話を聞いて心が動いたら、ここから気持ちを送れます。' },
  { target: '.reaction:nth-child(3)', title: '私も話したい', text: '話したくなったら ✋。順番に、ホストが声をかけます。' },
  { target: '.tool--sound', title: '音の大きさ', text: 'BGM・効果音・みんなの声の大きさは、ここで変えられます。' },
];

const VOICE_STEP: Step = {
  target: '.tool--voice',
  title: 'まずは、声で参加',
  text: 'ここを押すと、この画面のまま声で話せます。顔出しはいりません（マイクの許可が出たら「許可」を）。',
};

const IN_LINE = typeof navigator !== 'undefined' && / Line\//i.test(navigator.userAgent);
const IS_IOS = typeof navigator !== 'undefined' && /iPhone|iPad|iPod/.test(navigator.userAgent);

/** うまくいかなかったときに、次に何をすればいいか */
function errorHelp(kind: VoiceErrorKind): { title: string; text: string } {
  if (kind === 'unsupported' || (IN_LINE && kind === 'denied')) {
    return {
      title: 'このままでは声が使えません',
      text: IN_LINE
        ? 'LINE の中で開いていると、マイクが使えないことがあります。右上のメニューから「ブラウザで開く」を選んで、開き直してください。'
        : 'このブラウザでは声の通話が使えません。Chrome か Safari で開き直してください。',
    };
  }
  if (kind === 'denied') {
    return {
      title: 'マイクが「許可しない」になっています',
      text: IS_IOS
        ? 'アドレスバーの「ぁあ」→「Webサイトの設定」→「マイク」を「許可」にして、もう一度押してください。'
        : 'アドレスバーの左にある 🔒 のマークから、マイクを「許可」にして、もう一度押してください。',
    };
  }
  if (kind === 'nomic') {
    return { title: 'マイクが見つかりませんでした', text: 'イヤホンマイクをつなぐか、マイクのある端末で開いてから、もう一度押してください。' };
  }
  return {
    title: 'マイクが使えませんでした',
    text: 'ほかのアプリ（Zoom など）がマイクを使っているかもしれません。そちらを閉じてから、もう一度押してください。',
  };
}

/**
 * はじめて入った人への案内。まわりを暗くして「声で参加」だけを照らし、
 * 声で入ったら、ほかのボタンを1つずつ短く紹介する。そのブラウザで最初の1回だけ。
 */
export function VoiceGuide() {
  const { voice, joined, joining, errorKind, speaking } = useVoice();
  const me = useMe();
  const [closedError, setClosedError] = useState<VoiceErrorKind | null>(null);
  const [done, setDone] = useState(() => safeStorage.get('local', SEEN_KEY) === '1');
  const [tour, setTour] = useState(-1);
  const [rect, setRect] = useState<DOMRect | null>(null);

  // 声で入ったら、紹介へ進む。
  // （声の機能は入室直後の一瞬だけ準備中なので、それを「声が使えない」と取りちがえない）
  useEffect(() => {
    if (done) return;
    if (joined && tour < 0) setTour(0);
  }, [joined, done, tour]);

  // うまくいかなかったときは、案内を見終えた人にも理由と次の一手を出す（閉じるまで）
  const failed = errorKind && !joined && !joining && closedError !== errorKind ? errorKind : null;
  useEffect(() => {
    if (!errorKind) setClosedError(null);
  }, [errorKind]);

  const step: Step | null = failed
    ? { target: '.tool--voice', ...errorHelp(failed) }
    : done
      ? null
      : tour >= 0
        ? TOUR[tour]
        : VOICE_STEP;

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
  const hearing = tour === 0 && speaking.includes(me.seat);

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
      {hole ? (
        <div className={`guide__hole ${failed ? 'is-error' : tour < 0 ? 'is-voice' : ''} ${hearing ? 'is-hearing' : ''}`} style={hole} />
      ) : (
        <div className="guide__dim" />
      )}
      <div className={`guide__bubble ${failed ? 'is-error' : ''}`} style={{ top: bubbleTop, bottom: bubbleBottom, left: Math.max(16, bubbleLeft) }}>
        <strong>{step.title}</strong>
        <p>{step.text}</p>
        {tour === 0 && !failed && (
          <p className={`guide__meter ${hearing ? 'is-on' : ''}`} role="status">
            <i aria-hidden /> {hearing ? '声が届いています' : '声を待っています…'}
          </p>
        )}
        <div className="guide__actions">
          {failed ? (
            <>
              <button className="chip" onClick={() => setClosedError(failed)}>
                とじる
              </button>
              {failed !== 'unsupported' && voice && (
                <button className="chip is-on" onClick={() => void voice.join()}>
                  もう一度ためす
                </button>
              )}
            </>
          ) : tour < 0 ? (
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
