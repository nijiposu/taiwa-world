import { useEffect, useRef } from 'react';
import { assetUrl } from '../config/assets';

/**
 * 一枚の絵に奥行きをつけて描く（2.5D）。
 * 消失点（参道の奥）から遠いところほど「手前」とみなし、傾きやマウスに合わせて大きくずらす。
 * 手前の風鈴や灯籠は大きく、奥の鳥居はほとんど動かないので、窓からのぞいているように見える。
 * WebGL が使えない端末では何も描かず、下の <img> がそのまま見える。
 */

/** 絵の中の位置（0..1）が、どれだけ手前か（0 = 奥、1 = 手前） */
export function nearness(x: number, y: number, vp: [number, number], aspect: number) {
  const d = Math.hypot((x - vp[0]) * aspect, y - vp[1]);
  const t = Math.min(1, Math.max(0, (d - 0.04) / (0.9 - 0.04)));
  return t * t * (3 - 2 * t);
}

/** いちばん手前が動く量（絵の幅に対する割合） */
const AMP = 0.016;

// ── 傾き（-1..1）。マウス・端末の傾き・何もしないときのゆらぎ ──
const tilt = { x: 0, y: 0, lastInput: 0, base: null as null | { b: number; g: number } };
let listening = 0;
const onPointer = (e: PointerEvent) => {
  if (e.pointerType === 'touch') return;
  tilt.x = (e.clientX / window.innerWidth) * 2 - 1;
  tilt.y = (e.clientY / window.innerHeight) * 2 - 1;
  tilt.lastInput = performance.now();
};
const onOrient = (e: DeviceOrientationEvent) => {
  if (e.beta == null || e.gamma == null) return;
  // 持ったときの角度を基準にする（ゆっくり追いかけて、持ちかえても戻る）
  if (!tilt.base) tilt.base = { b: e.beta, g: e.gamma };
  tilt.base.b += (e.beta - tilt.base.b) * 0.01;
  tilt.base.g += (e.gamma - tilt.base.g) * 0.01;
  const angle = screen.orientation?.angle ?? Number((window as unknown as { orientation?: number }).orientation ?? 0);
  const db = e.beta - tilt.base.b;
  const dg = e.gamma - tilt.base.g;
  // 画面の向きに合わせて、左右・上下の傾きを読みかえる
  const sx = angle === 90 ? db : angle === 270 || angle === -90 ? -db : angle === 180 ? -dg : dg;
  const sy = angle === 90 ? -dg : angle === 270 || angle === -90 ? dg : angle === 180 ? -db : db;
  tilt.x = Math.max(-1, Math.min(1, sx / 18));
  tilt.y = Math.max(-1, Math.min(1, sy / 18));
  tilt.lastInput = performance.now();
};
function listen() {
  if (listening++ > 0) return;
  window.addEventListener('pointermove', onPointer, { passive: true });
  window.addEventListener('deviceorientation', onOrient, { passive: true });
}
function unlisten() {
  if (--listening > 0) return;
  window.removeEventListener('pointermove', onPointer);
  window.removeEventListener('deviceorientation', onOrient);
  tilt.base = null;
}

/** iPhone では、傾きを使うのに一度だけ許可がいる。必要なら true */
export function tiltNeedsPermission() {
  const D = window.DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> } | undefined;
  const touch = window.matchMedia('(pointer: coarse)').matches;
  return touch && typeof D?.requestPermission === 'function' && localStorage.getItem('taiwa:tilt') !== 'granted';
}
export async function askTiltPermission() {
  const D = window.DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> } | undefined;
  try {
    const r = await D?.requestPermission?.();
    if (r === 'granted') localStorage.setItem('taiwa:tilt', 'granted');
    return r === 'granted';
  } catch {
    return false;
  }
}

const VERT = `
attribute vec2 p;
varying vec2 uv;
void main() { uv = vec2(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5); gl_Position = vec4(p, 0.0, 1.0); }`;
const FRAG = `
precision mediump float;
uniform sampler2D img;
uniform vec2 vp;
uniform vec2 off;
uniform float aspect;
varying vec2 uv;
void main() {
  float d = length(vec2((uv.x - vp.x) * aspect, uv.y - vp.y));
  float n = smoothstep(0.04, 0.9, d);
  vec2 q = uv + off * n;
  gl_FragColor = texture2D(img, q);
}`;

export function DepthPicture({ src, vp, aspect }: { src: string; vp: [number, number]; aspect: number }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const box = canvas?.parentElement;
    if (!canvas || !box) return;
    const gl = canvas.getContext('webgl', { alpha: true, antialias: false, premultipliedAlpha: false });
    if (!gl) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const shader = (type: number, code: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, code);
      gl.compileShader(s);
      return s;
    };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, shader(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return;
    gl.useProgram(prog);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'p');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const u = (n: string) => gl.getUniformLocation(prog, n);
    gl.uniform2f(u('vp'), vp[0], vp[1]);
    gl.uniform1f(u('aspect'), aspect);
    const uOff = u('off');

    let ready = false;
    let raf = 0;
    let alive = true;
    const cur = { x: 0, y: 0 };
    const img = new Image();
    img.onload = () => {
      if (!alive) return;
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      ready = true;
      canvas.classList.add('is-ready');
    };
    img.src = assetUrl(src);

    let w = 0;
    let h = 0;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      if (!ready) return;
      const bw = box.clientWidth;
      const bh = box.clientHeight;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (bw * dpr !== w || bh * dpr !== h) {
        w = canvas.width = Math.round(bw * dpr);
        h = canvas.height = Math.round(bh * dpr);
        gl.viewport(0, 0, w, h);
      }
      // しばらく触れていないときは、息をするように小さくゆらぐ
      const idle = now - tilt.lastInput > 2500;
      const tx = reduce ? 0 : idle ? Math.sin(now / 3100) * 0.35 : tilt.x;
      const ty = reduce ? 0 : idle ? Math.sin(now / 4300) * 0.2 : tilt.y;
      cur.x += (tx - cur.x) * 0.06;
      cur.y += (ty - cur.y) * 0.06;
      const ox = cur.x * AMP;
      const oy = cur.y * AMP * aspect;
      gl.uniform2f(uOff, ox, oy);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      // 絵の上に置いた短冊なども、同じだけずらす（--d は各要素の手前さ）
      box.style.setProperty('--px', `${(-ox * bw).toFixed(2)}px`);
      box.style.setProperty('--py', `${(-oy * bh).toFixed(2)}px`);
    };
    raf = requestAnimationFrame(frame);
    listen();
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      unlisten();
      // 同じ canvas を作り直すことがある（開発時の二重実行など）ので、文脈は捨てずに中身だけ消す
      gl.deleteProgram(prog);
      gl.deleteBuffer(buf);
    };
  }, [src, vp, aspect]);

  return <canvas ref={ref} className="depth-picture" aria-hidden />;
}
