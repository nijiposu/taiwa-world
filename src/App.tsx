import { FilmOverlay } from './ui/FilmOverlay';
import { track, source } from './analytics';
import { TRIAL } from './config/app';
import { WORLDS } from './data/worlds';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { sound } from './audio/sound';
import { assetUrl, worldAssets } from './config/assets';
import { useScene } from './engine/useScene';
import { RoomProvider } from './state/RoomContext';
import { RoomStore } from './state/store';
import type { Participant } from './state/types';
import { safeStorage } from './state/util';
import { Entry } from './ui/Entry';
import { Help } from './ui/Help';
import { HostMenu } from './ui/HostMenu';
import { Participants } from './ui/Participants';
import { ReactionBar } from './ui/ReactionBar';
import { ReactionFloat } from './ui/ReactionFloat';
import { RecordSheet } from './ui/RecordSheet';
import { SpeakQueue } from './ui/SpeakQueue';
import { PanelProvider, type Panel } from './ui/PanelContext';
import { TopBar } from './ui/TopBar';
import { TopicPicker } from './ui/TopicPicker';
import { WorldAtlas } from './ui/WorldAtlas';
import { AmbientScene } from './worlds/AmbientScene';
import { CampfireScene } from './worlds/CampfireScene';
import { CoverStage } from './worlds/CoverStage';
import { VoiceProvider } from './voice/VoiceContext';
import { VoiceGuide } from './ui/VoiceGuide';
import { Narration } from './ui/Narration';
import { WorldStage } from './worlds/WorldStage';

/** イラストが主役のワールドでは、お題カードを右に寄せて絵を隠さない */
const SIDE_CARD_WORLDS = new Set(['minasoko', 'bbq', 'town']);

/** ?seat=host1 / host2 / guest で、入室画面に出す席を絞る */
/**
 * お試しモード（?try）：開いた人ごとに、自分だけの部屋ができる。
 * 知らない人と鉢合わせず、ひとりで全部の世界を歩ける（ホストの席で入る）。
 */

function trialRoom() {
  const key = 'taiwa:trial-room';
  let id = safeStorage.get('session', key);
  if (!id) {
    id = `try-${Math.random().toString(36).slice(2, 10)}`;
    safeStorage.set('session', key, id);
  }
  return id;
}

function seatFromUrl(): 'host1' | 'host2' | 'guest1' | 'guest2' | 'guest' | 'try' | null {
  if (TRIAL) return 'try';
  const v = new URLSearchParams(location.search).get('seat');
  return v === 'host1' || v === 'host2' || v === 'guest1' || v === 'guest2' || v === 'guest' ? v : null;
}

function roomFromUrl() {
  if (TRIAL) return trialRoom();
  const id = new URLSearchParams(location.search).get('room');
  return (id && id.replace(/[^\w-]/g, '').slice(0, 32)) || 'demo';
}

function loadMe(roomId: string): Participant | null {
  const raw = safeStorage.get('session', `taiwa:me:${roomId}`);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as Participant;
  } catch {
    return null;
  }
}

const GATE = worldAssets.campfire.scenes?.gate;

/** 入室画面の背景：ナゴリの樹を外から見た夕暮れ。絵が無ければコードで描いた焚き火 */
function ProceduralBackdrop() {
  const { canvasRef } = useScene((c) => new CampfireScene(c), { backdrop: true });
  return <canvas ref={canvasRef} className="world__canvas entry__backdrop" />;
}

function EntryBackdrop() {
  const [failed, setFailed] = useState(!GATE);
  const fxRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (failed || !fxRef.current) return;
    const s = new AmbientScene(fxRef.current, 'fireflies', 1600 / 900);
    s.start();
    return () => s.destroy();
  }, [failed]);
  if (failed) return <ProceduralBackdrop />;
  return (
    <>
      <CoverStage src={GATE} aspect={1600 / 900} fallback="#0b0a16" className="entry__gate">
        <img src={assetUrl(GATE!)} alt="" style={{ display: 'none' }} onError={() => setFailed(true)} />
      </CoverStage>
      <canvas ref={fxRef} className="world__canvas world__canvas--fx" />
    </>
  );
}

export function App() {
  const roomId = useMemo(roomFromUrl, []);
  const only = useMemo(seatFromUrl, []);
  const store = useMemo(() => new RoomStore(roomId), [roomId]);
  const state = useSyncExternalStore(store.subscribe, store.getState);
  const online = useSyncExternalStore(store.subscribe, store.getOnline);
  const [me, setMe] = useState<Participant | null>(() => loadMe(roomId));
  const [entered, setEntered] = useState(false);
  const [panel, setPanel] = useState<Panel>(null);
  // 入室ボタンを押して焚き火に入るときは、根のトンネルをくぐる映像から（自分の画面だけ）
  const [intro, setIntro] = useState(false);

  const enter = (p: Participant, fromClick = false) => {
    // 入室ボタンを押した瞬間から、焚き火の音を鳴らす（音はいつでも消せる）
    // 音が鳴らせない環境（アプリの中のブラウザなど）でも、入室は止めない
    try {
      if (fromClick && !sound.enabled) sound.setEnabled(true);
    } catch {
      /* 音なしで入る */
    }
    safeStorage.set('session', `taiwa:me:${roomId}`, JSON.stringify(p));
    store.setSeat(p.seat);
    store.dispatch({ type: 'join', participant: p });
    if (fromClick) track(TRIAL ? 'trial' : 'enter', TRIAL ? source() : p.role === 'host' ? 'ホスト' : 'ゲスト');
    if (p.role === 'host' && !store.getState().startedAt) store.dispatch({ type: 'start', at: Date.now() });
    setMe(p);
    setEntered(true);
    if (fromClick) {
      // ホストがひとりで入ってきて、前の会の場所のままなら、焚き火の広場から始める
      const others = store.getOnline().filter((x) => x !== p.seat);
      // ホストがひとりで入ったら、前の会のゲスト（もういない人）の名前は片づける
      if (p.role === 'host' && others.length === 0) {
        for (const g of ['guest1', 'guest2'] as const) if (store.getState().participants[g]) store.dispatch({ type: 'leave', seat: g });
      }
      const fresh = p.role === 'host' && others.length === 0 && store.getState().world !== 'campfire';
      if (fresh) store.dispatch({ type: 'travel', world: 'campfire', at: Date.now() });
      if (fresh || store.getState().world === 'campfire') setIntro(true);
    }
  };

  // 開いた数と、どこから来たか
  useEffect(() => {
    track('visit', `${source()}${TRIAL ? '（お試し）' : ''}`);
    // 自分が起こした移動だけ数える（ほかの人の画面で二重に数えない）
    return store.onAction((a, remote) => {
      if (!remote && a.type === 'travel') track('travel', WORLDS[a.world].name);
    });
  }, [store]);

  // 同じタブで再読み込みしたときは、そのまま席に戻る
  useEffect(() => {
    if (me && !entered) enter(me);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!me || !entered) {
    return (
      <div className="app">
        <EntryBackdrop />
        <Entry roomId={roomId} state={state} online={online} initial={me} only={only} onEnter={(p) => enter(p, true)} />
      </div>
    );
  }

  const close = () => setPanel(null);

  return (
    <RoomProvider value={{ store, me }}>
      <PanelProvider value={setPanel}>
      <VoiceProvider>
      <div className={`app room ${SIDE_CARD_WORLDS.has(state.world) ? 'room--side' : ''}`}>
        <WorldStage />
        <div className="hud">
          <TopBar open={setPanel} />
          <Participants />
          <div className="hud__right">
            <SpeakQueue />
          </div>
          <ReactionFloat />
          <ReactionBar />
        </div>
        <Narration />
        {intro && <FilmOverlay src="assets/campfire/arrive.mp4" poster="assets/campfire/arrive-poster.jpg" onDone={() => setIntro(false)} skip maxMs={15000} />}
        {!TRIAL && <VoiceGuide />}
        {panel === 'map' && <WorldAtlas onClose={close} />}
        {panel === 'record' && <RecordSheet onClose={close} />}
        {panel === 'host' && <HostMenu onClose={close} onPick={() => setPanel('pick')} />}
        {panel === 'pick' && <TopicPicker onClose={close} />}
        {panel === 'help' && (
          <Help
            onClose={close}
            roomId={roomId}
            onChangeSeat={() => {
              store.dispatch({ type: 'leave', seat: me.seat });
              store.setSeat(null);
              safeStorage.remove('session', `taiwa:me:${roomId}`);
              setEntered(false);
              close();
            }}
          />
        )}
      </div>
      </VoiceProvider>
      </PanelProvider>
    </RoomProvider>
  );
}
