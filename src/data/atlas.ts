import { OPEN_WORLDS } from '../config/app';
import type { WorldId } from '../state/types';

/**
 * 世界地図のエリア。x, y は地図（1600×1000）の中の位置。
 * worlds が空のエリアは「準備中」として霧がかかる。
 */
export interface AtlasRegion {
  id: string;
  name: string;
  /** そのエリアの作り手・由来 */
  note: string;
  x: number;
  y: number;
  /** 島の大きさ */
  r: number;
  color: [string, string];
  worlds: WorldId[];
  comingSoon?: string;
}

const ALL_REGIONS: AtlasRegion[] = [
  { id: 'tree', name: '樹のエリア', note: '', x: 800, y: 520, r: 190, color: ['#3f8a5e', '#16402c'], worlds: ['campfire', 'nagori'] },
  { id: 'wa', name: '倭のエリア', note: '', x: 330, y: 270, r: 150, color: ['#c0584a', '#4a1a26'], worlds: ['furin', 'torii', 'lantern'] },
  { id: 'yorimichi', name: 'よりみちのエリア', note: '', x: 1450, y: 390, r: 110, color: ['#b07ac8', '#3a2048'], worlds: ['sakamichi', 'conico'] },
  { id: 'moon', name: '月のエリア', note: '', x: 800, y: 150, r: 120, color: ['#8c86c8', '#2a2856'], worlds: [], comingSoon: 'ちえさんの作品がここに来る予定です' },
  { id: 'town', name: '町のエリア', note: '', x: 1270, y: 280, r: 150, color: ['#8a6ab8', '#2e2048'], worlds: ['town'] },
  { id: 'water', name: '水のエリア', note: '', x: 330, y: 770, r: 160, color: ['#3a78c0', '#0e2448'], worlds: ['minasoko'] },
  { id: 'bbq', name: 'BBQ広場', note: '', x: 1270, y: 770, r: 150, color: ['#c88a3e', '#4a2a14'], worlds: ['bbq'] },
];

/** 地図に出すのは、開いているワールドがあるエリアだけ（準備中の霧のエリアも出さない） */
export const ATLAS: AtlasRegion[] = ALL_REGIONS.map((r) => ({ ...r, worlds: r.worlds.filter((w) => OPEN_WORLDS.includes(w)) })).filter(
  (r) => r.worlds.length > 0,
);

/** エリアの中で、各ワールドの入口を置く位置（エリア中心からのずれ） */
export const SPOT_OFFSET: Partial<Record<WorldId, [number, number]>> = {
  campfire: [-110, 80],
  nagori: [120, -20],
  furin: [-20, 100],
  sakamichi: [-40, 20],
  conico: [40, 40],
  torii: [-70, 40],
  lantern: [70, 70],
  town: [0, 56],
  minasoko: [0, 56],
  bbq: [0, 56],
};

/** 世界地図の絵（1600×1000）の上での、行き先の位置。絵があるときはこちらを使う */
export const MAP_IMAGE = 'assets/atlas/map.webp';
export const MAP_SPOTS: Partial<Record<WorldId, [number, number]>> = {
  campfire: [905, 572],
  nagori: [870, 300],
  furin: [405, 235],
  sakamichi: [1365, 345],
  conico: [1465, 440],
  torii: [330, 290],
  lantern: [215, 215],
};
/** 地図のピンに入れる小さな絵（各場所の絵を丸く切りぬいたもの） */
export const MAP_PINS: Partial<Record<WorldId, string>> = Object.fromEntries(
  (['campfire', 'nagori', 'furin', 'torii', 'lantern', 'sakamichi', 'conico'] as WorldId[]).map((w) => [w, `assets/atlas/pin-${w}.webp`]),
);
/** エリア名の札を置く位置（絵の上） */
export const MAP_LABELS: Record<string, [number, number]> = {
  tree: [880, 712],
  wa: [270, 352],
  yorimichi: [1460, 525],
};
