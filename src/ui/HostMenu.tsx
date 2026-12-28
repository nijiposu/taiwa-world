import { useState } from 'react';
import { NARRATIONS, fillName } from '../data/torii';
import { useDispatch, useSession } from '../state/RoomContext';
import { youtubeText } from './RecordSheet';
import { Modal } from './Modal';
import { useGuestNames } from './Narration';

export function HostMenu({ onClose, onPick }: { onClose: () => void; onPick: () => void }) {
  const theme = useSession((s) => s.theme);
  const startedAt = useSession((s) => s.startedAt);
  const dispatch = useDispatch();
  const [draft, setDraft] = useState(theme);
  const [confirmReset, setConfirmReset] = useState(false);
  const world = useSession((s) => s.world);
  const guests = useGuestNames();
  const [narration, setNarration] = useState(NARRATIONS[0]);
  const state = useSession((s) => s);
  const [ytOffset, setYtOffset] = useState(0);
  const [ytCopied, setYtCopied] = useState(false);

  return (
    <Modal title="進行メニュー" onClose={onClose}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          dispatch({ type: 'setTheme', theme: draft.trim() });
          onClose();
        }}
      >
        <label className="label" htmlFor="theme">
          今日のテーマ
        </label>
        <div className="form-row">
          <input id="theme" className="field" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="例：何度でも戻ってしまう場所" maxLength={40} />
          <button className="btn btn--primary">決める</button>
        </div>
      </form>
      <div className="stack">
        <span className="label">対話の時間</span>
        <div className="form-row">
          <button
            className="btn"
            onClick={() => {
              dispatch({ type: 'start', at: Date.now() });
              onClose();
            }}
          >
            {startedAt ? '時計を0分に戻す' : 'いま開始する'}
          </button>
          <button
            className="btn"
            onClick={() => {
              onClose();
              onPick();
            }}
          >
            困ったときのお題（ホストだけに見える）
          </button>
        </div>
      </div>
      <div className="stack">
        <span className="label">ナレーション（全員の画面が暗くなり、文が浮かびます）</span>
        <div className="chips">
          {NARRATIONS.map((n, i) => (
            <button key={i} type="button" className={`chip ${narration === n ? 'is-on' : ''}`} onClick={() => setNarration(n)}>
              {n.split('\n')[0].replaceAll('{なまえ}', '〇〇').slice(0, 14)}…
            </button>
          ))}
        </div>
        <textarea
          className="field narration-draft"
          value={narration}
          onChange={(e) => setNarration(e.target.value)}
          rows={4}
          maxLength={300}
          aria-label="ナレーションの文"
        />
        <div className="form-row">
          <span className="muted">
            改行ごとに一行ずつ出ます。{'{なまえ}'} は「{guests.length ? guests.join('と') : 'そなた'}」になります。
          </span>
          <button
            className="btn btn--primary"
            disabled={!narration.trim()}
            onClick={() => {
              dispatch({ type: 'fx', world, fx: 'narrate', text: fillName(narration.trim(), guests).slice(0, 300) });
              onClose();
            }}
          >
            流す
          </button>
        </div>
      </div>
      <div className="stack">
        <span className="label">YouTubeの固定コメント（道のり・問い・ことばを、時刻つきで。ゲストの名前は入りません）</span>
        <div className="form-row record__yt">
          <button
            className="btn"
            onClick={async () => {
              const t = youtubeText(state, ytOffset);
              try {
                await navigator.clipboard.writeText(t);
                setYtCopied(true);
                window.setTimeout(() => setYtCopied(false), 1800);
              } catch {
                window.prompt('コピーしてください', t);
              }
            }}
          >
            {ytCopied ? 'コピーしました' : '固定コメント用にコピー'}
          </button>
          <label>
            配信は会の
            <input type="number" min={0} max={60} value={ytOffset} onChange={(e) => setYtOffset(Math.max(0, Number(e.target.value) || 0))} />
            分前から
          </label>
        </div>
      </div>
      <div className="stack">
        <span className="label">新しい回をはじめる</span>
        {confirmReset ? (
          <div className="form-row">
            <span className="muted">お題・葉・灯籠・記録がすべて消えます。</span>
            <button
              className="btn btn--danger"
              onClick={() => {
                dispatch({ type: 'reset', at: Date.now() });
                onClose();
              }}
            >
              リセットする
            </button>
          </div>
        ) : (
          <button className="btn btn--ghost" onClick={() => setConfirmReset(true)}>
            この回の記録を消して、まっさらにする
          </button>
        )}
      </div>
    </Modal>
  );
}
