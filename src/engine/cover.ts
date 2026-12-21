/**
 * object-fit: cover と同じ計算で、絵が画面のどこに置かれるかを求める。
 *
 * 縦長のスマホでは絵の左右がはみ出すので、指で左右に見渡せるようにしている（pan）。
 * 絵の上に置くもの（ボタン・演出）は、すべてこの計算を通るので、見渡しても絵とずれない。
 */
const view = { panX: 0.5 };
const listeners = new Set<() => void>();

/** 横方向の見渡し位置（0 = 絵の左端、0.5 = まん中、1 = 右端） */
export function getPan() {
  return view.panX;
}

export function setPan(x: number) {
  const next = Math.min(1, Math.max(0, x));
  if (next === view.panX) return;
  view.panX = next;
  listeners.forEach((l) => l());
}

export function onPan(cb: () => void) {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export function coverRect(w: number, h: number, aspect: number) {
  const scale = Math.max(w / aspect, h);
  const iw = scale * aspect;
  const ih = scale;
  return { x: (w - iw) * view.panX, y: (h - ih) / 2, w: iw, h: ih };
}

/** 絵の中の位置（0..1）を、画面上の px に変える */
export function coverPoint(w: number, h: number, aspect: number, u: number, v: number) {
  const r = coverRect(w, h, aspect);
  return { x: r.x + u * r.w, y: r.y + v * r.h };
}

/** 画面上の px を、絵の中の位置（0..1）に戻す */
export function coverUV(w: number, h: number, aspect: number, x: number, y: number) {
  const r = coverRect(w, h, aspect);
  return { u: (x - r.x) / r.w, v: (y - r.y) / r.h };
}
