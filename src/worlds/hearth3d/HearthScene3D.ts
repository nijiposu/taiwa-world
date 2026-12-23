import * as THREE from 'three';
import type { ReactionId } from '../../state/types';
import { REACTION_BY_ID } from '../../data/reactions';

/** やわらかい丸い光（炎・火の粉・蛍に使う） */
function glowTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, 'rgba(255,255,255,1)');
  r.addColorStop(0.25, 'rgba(255,255,255,.75)');
  r.addColorStop(0.6, 'rgba(255,255,255,.18)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** 苔と土の地面 */
function groundTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d')!;
  g.fillStyle = '#3b3220';
  g.fillRect(0, 0, 512, 512);
  const blot = (n: number, colors: string[], min: number, max: number, a: number) => {
    for (let i = 0; i < n; i++) {
      const x = Math.random() * 512;
      const y = Math.random() * 512;
      const r = min + Math.random() * (max - min);
      g.globalAlpha = a * (0.4 + Math.random() * 0.6);
      g.fillStyle = colors[i % colors.length];
      g.beginPath();
      g.ellipse(x, y, r, r * (0.5 + Math.random() * 0.5), Math.random() * 3, 0, Math.PI * 2);
      g.fill();
    }
  };
  blot(160, ['#4c5a26', '#3d4a1f', '#5d6a2c'], 10, 46, 0.55);
  blot(220, ['#5a4630', '#6b5438', '#2e2618'], 3, 14, 0.5);
  blot(500, ['#8a9a48', '#a8b25a', '#d8d0a0'], 0.6, 2.2, 0.6);
  g.globalAlpha = 1;
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(7, 7);
  t.anisotropy = 4;
  return t;
}

/** 樹皮 */
function barkTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 512;
  const g = c.getContext('2d')!;
  g.fillStyle = '#4a3324';
  g.fillRect(0, 0, 256, 512);
  for (let i = 0; i < 90; i++) {
    const x = Math.random() * 256;
    g.strokeStyle = Math.random() < 0.5 ? 'rgba(30,18,10,.7)' : 'rgba(120,90,60,.45)';
    g.lineWidth = 1 + Math.random() * 5;
    g.beginPath();
    g.moveTo(x, 0);
    for (let y = 0; y <= 512; y += 32) g.lineTo(x + Math.sin(y * 0.02 + i) * 6, y);
    g.stroke();
  }
  for (let i = 0; i < 40; i++) {
    g.fillStyle = 'rgba(80,110,40,.45)';
    g.beginPath();
    g.ellipse(Math.random() * 256, 380 + Math.random() * 132, 10 + Math.random() * 30, 6 + Math.random() * 12, 0, 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

interface Particle {
  sprite: THREE.Sprite;
  life: number;
  age: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
}

export interface Seat3D {
  key: string;
  flip: boolean;
  /** 世界の中の位置 */
  pos: THREE.Vector3;
  /** 名札などを置く、画面上の位置（毎フレーム更新） */
  screen: { x: number; y: number; visible: boolean };
  sprite: THREE.Sprite;
  hop: number;
  glow: number;
}

const FIRE_COLORS = [new THREE.Color('#fff4d0'), new THREE.Color('#ffc15a'), new THREE.Color('#ff7a2a'), new THREE.Color('#b8321a')];

/** 焚き火を囲む席の角度（火を中心に。手前がカメラ側） */
export const SEAT_ANGLE: Record<string, number> = {
  host1: 160,
  host2: 20,
  guest1: 218,
  guest2: -38,
};

/**
 * 本物の3Dの「樹の下の焚き火」。
 * 奥の森は今の絵（hiroba）を大きな弧にして立て、手前の地面・石・薪・炎・芽の子は3Dで置く。
 * ドラッグで見まわせて、放っておくとカメラがゆっくり揺れる。
 */
export class HearthScene3D {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(42, 1, 0.1, 120);
  private last = performance.now();
  private elapsed = 0;
  private raf = 0;
  private glow = glowTexture();
  private flames: Particle[] = [];
  private sparks: Particle[] = [];
  private smoke: Particle[] = [];
  private flies: { sprite: THREE.Sprite; base: THREE.Vector3; phase: number; speed: number }[] = [];
  private fireLight: THREE.PointLight;
  private fireGlow: THREE.Sprite;
  private groundGlow: THREE.Mesh;
  private fireHit: THREE.Mesh;
  private flare = 0;
  private yaw = 0;
  private pitch = 0;
  private targetYaw = 0;
  private targetPitch = 0;
  private dragging: { x: number; y: number; yaw: number; pitch: number; moved: boolean } | null = null;
  private lastInput = 0;
  private sproutTex: THREE.Texture | null = null;
  private sproutAspect = 0.567;
  readonly seats = new Map<string, Seat3D>();
  private raycaster = new THREE.Raycaster();
  onFrame: (() => void) | null = null;
  onFireTap: (() => void) | null = null;
  onSeatTap: ((key: string) => void) | null = null;

  constructor(
    private canvas: HTMLCanvasElement,
    opts: { backdrop?: string; sprout?: string },
  ) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.scene.background = new THREE.Color('#140f22');
    this.scene.fog = new THREE.FogExp2('#1a1430', 0.028);

    // 光：夜空のほのかな紫と、焚き火の橙
    this.scene.add(new THREE.HemisphereLight('#7a68a8', '#4a3018', 1.4));
    this.fireLight = new THREE.PointLight('#ff9a48', 22, 0, 1.6);
    this.fireLight.position.set(0, 0.75, 0);
    this.scene.add(this.fireLight);
    const moon = new THREE.DirectionalLight('#9aa8ff', 0.35);
    moon.position.set(-6, 10, -4);
    this.scene.add(moon);

    this.buildGround();
    this.buildBackdrop(opts.backdrop);
    this.buildTrees();
    this.buildHearth();
    this.buildFlies();

    // 炎のまわりの大きな光
    this.fireGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, color: '#ff8a3a', blending: THREE.AdditiveBlending, transparent: true, opacity: 0.55, depthWrite: false }));
    this.fireGlow.scale.set(3.4, 3.4, 1);
    this.fireGlow.position.set(0, 0.6, 0);
    this.scene.add(this.fireGlow);
    this.groundGlow = new THREE.Mesh(
      new THREE.PlaneGeometry(7, 7),
      new THREE.MeshBasicMaterial({ map: this.glow, color: '#ff7a30', blending: THREE.AdditiveBlending, transparent: true, opacity: 0.5, depthWrite: false }),
    );
    this.groundGlow.rotation.x = -Math.PI / 2;
    this.groundGlow.position.y = 0.02;
    this.scene.add(this.groundGlow);
    // 火を押せる、見えない玉
    this.fireHit = new THREE.Mesh(new THREE.SphereGeometry(0.75, 12, 8), new THREE.MeshBasicMaterial({ visible: false }));
    this.fireHit.position.set(0, 0.5, 0);
    this.scene.add(this.fireHit);

    if (opts.sprout) {
      new THREE.TextureLoader().load(opts.sprout, (t) => {
        t.colorSpace = THREE.SRGBColorSpace;
        this.sproutTex = t;
        this.sproutAspect = t.image.width / t.image.height;
        this.seats.forEach((s) => this.dressSeat(s));
      });
    }

    canvas.addEventListener('pointerdown', this.onDown);
    window.addEventListener('pointermove', this.onMove);
    window.addEventListener('pointerup', this.onUp);
    document.addEventListener('visibilitychange', this.onVisibility);
  }

  private buildGround() {
    const ground = new THREE.Mesh(new THREE.CircleGeometry(40, 64), new THREE.MeshStandardMaterial({ map: groundTexture(), roughness: 1 }));
    ground.rotation.x = -Math.PI / 2;
    this.scene.add(ground);
    // 苔のふくらみと、白い小花
    const moss = new THREE.MeshStandardMaterial({ color: '#4d5e28', roughness: 1, flatShading: true });
    for (let i = 0; i < 34; i++) {
      // カメラの手前には置かない（大きく見えすぎるので）
      const a = Math.PI + Math.random() * Math.PI * 1.1 - 0.05;
      const r = 4.2 + Math.random() * 7;
      const m = new THREE.Mesh(new THREE.IcosahedronGeometry(0.3 + Math.random() * 0.7, 1), moss);
      m.position.set(Math.cos(a) * r, -0.05, Math.sin(a) * r);
      m.scale.set(1.6, 0.45 + Math.random() * 0.3, 1.2);
      m.rotation.y = Math.random() * 3;
      this.scene.add(m);
    }
    const flower = new THREE.SpriteMaterial({ map: this.glow, color: '#fff2d8', transparent: true, opacity: 0.9, depthWrite: false });
    for (let i = 0; i < 90; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 2.6 + Math.random() * 9;
      const s = new THREE.Sprite(flower);
      s.position.set(Math.cos(a) * r, 0.06, Math.sin(a) * r);
      s.scale.setScalar(0.08 + Math.random() * 0.06);
      this.scene.add(s);
    }
  }

  /** 奥の森：今の絵の上の方を、大きな弧にして立てる */
  private buildBackdrop(src?: string) {
    if (!src) return;
    new THREE.TextureLoader().load(src, (t) => {
      t.colorSpace = THREE.SRGBColorSpace;
      const keep = 0.5; // 絵の上半分（森と灯り）だけ使う。下の地面と火は3Dで置く
      t.repeat.set(-1, keep);
      t.offset.set(1, 1 - keep);
      t.wrapS = THREE.RepeatWrapping;
      const aspect = (t.image.width / (t.image.height * keep)) || 2.8;
      const R = 30;
      const L = 2.5;
      const H = (R * L) / aspect;
      const geo = new THREE.CylinderGeometry(R, R, H, 80, 1, true, Math.PI - L / 2, L);
      const mat = new THREE.MeshBasicMaterial({ map: t, side: THREE.BackSide, color: '#d8ccd8', fog: true });
      const wall = new THREE.Mesh(geo, mat);
      wall.position.y = H / 2 - 2.5;
      this.scene.add(wall);
    });
  }

  /** 手前と横に、本物の太い幹（見まわすと奥の絵とずれて、奥行きが出る） */
  private buildTrees() {
    const bark = barkTexture();
    const mat = new THREE.MeshStandardMaterial({ map: bark, roughness: 0.95, color: '#a08070' });
    const spots: [number, number, number][] = [
      [-8.5, -6, 1.5],
      [9.5, -7, 1.8],
      [-12, 1, 1.3],
      [12.5, 2.5, 1.2],
      [-5, -12, 1.1],
      [6, -13, 1.0],
    ];
    for (const [x, z, r] of spots) {
      const g = new THREE.CylinderGeometry(r * 0.8, r * 1.35, 26, 14, 4, true);
      // 少しゆがめて、まっすぐすぎない幹に
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const y = p.getY(i);
        p.setX(i, p.getX(i) + Math.sin(y * 0.25 + x) * 0.35);
        p.setZ(i, p.getZ(i) + Math.cos(y * 0.2 + z) * 0.3);
      }
      g.computeVertexNormals();
      bark.repeat.set(2, 4);
      const m = new THREE.Mesh(g, mat);
      m.position.set(x, 12, z);
      this.scene.add(m);
      // 根
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2 + x;
        const root = new THREE.Mesh(new THREE.CylinderGeometry(0.12, r * 0.45, 3.2, 8), mat);
        root.position.set(x + Math.cos(a) * r * 1.3, 0.2, z + Math.sin(a) * r * 1.3);
        root.rotation.z = Math.cos(a) * 1.25;
        root.rotation.x = -Math.sin(a) * 1.25;
        this.scene.add(root);
      }
      // 吊るされた灯り
      const lamp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, color: '#ffc46a', blending: THREE.AdditiveBlending, transparent: true, opacity: 0.9, depthWrite: false }));
      lamp.position.set(x + (x < 0 ? 1.6 : -1.6), 3.4 + Math.random() * 1.6, z + 1);
      lamp.scale.setScalar(0.9);
      this.scene.add(lamp);
      const l = new THREE.PointLight('#ffb050', 3, 6, 1.8);
      l.position.copy(lamp.position);
      this.scene.add(l);
    }
  }

  /** 石の輪と、組んだ薪 */
  private buildHearth() {
    const stone = new THREE.MeshStandardMaterial({ color: '#b8aa9a', roughness: 0.85 });
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const s = new THREE.Mesh(new THREE.IcosahedronGeometry(0.17 + Math.random() * 0.05, 2), stone);
      s.position.set(Math.cos(a) * 0.74, 0.07, Math.sin(a) * 0.74);
      s.scale.set(1.25, 0.65, 1);
      s.rotation.set(Math.random(), Math.random() * 3, Math.random());
      this.scene.add(s);
    }
    const wood = new THREE.MeshStandardMaterial({ color: '#7a5236', emissive: '#3a1408', roughness: 0.9 });
    const ember = new THREE.MeshStandardMaterial({ color: '#5a2a14', emissive: '#ff6a24', emissiveIntensity: 1.4, roughness: 1 });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.3;
      const log = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.065, 0.8, 8), i % 2 ? wood : ember);
      // 根もとを外に、先を真ん中に寄せて立てかける
      const base = new THREE.Vector3(Math.cos(a) * 0.42, 0.04, Math.sin(a) * 0.42);
      const tip = new THREE.Vector3(Math.cos(a) * 0.05, 0.62, Math.sin(a) * 0.05);
      log.position.copy(base).add(tip).multiplyScalar(0.5);
      log.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), tip.clone().sub(base).normalize());
      this.scene.add(log);
    }
    const coals = new THREE.Mesh(new THREE.CircleGeometry(0.45, 20), new THREE.MeshBasicMaterial({ color: '#ff6a20', transparent: true, opacity: 0.9 }));
    coals.rotation.x = -Math.PI / 2;
    coals.position.y = 0.03;
    this.scene.add(coals);
    // 丸太の腰かけ
    const bark = barkTexture();
    bark.repeat.set(3, 1);
    const seatWood = new THREE.MeshStandardMaterial({ map: bark, color: '#c8a888', roughness: 0.95 });
    for (const deg of [160, 20, 218, -38, 110, 70]) {
      const a = (deg * Math.PI) / 180;
      const log = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.22, 1.2, 14), seatWood);
      log.position.set(Math.cos(a) * 2.55, 0.18, -Math.sin(a) * 2.55);
      log.rotation.z = Math.PI / 2;
      log.rotation.y = a + Math.PI / 2;
      this.scene.add(log);
    }
  }

  private buildFlies() {
    const mat = new THREE.SpriteMaterial({ map: this.glow, color: '#e8ff9a', blending: THREE.AdditiveBlending, transparent: true, depthWrite: false });
    for (let i = 0; i < 46; i++) {
      const s = new THREE.Sprite(mat.clone());
      const a = Math.random() * Math.PI * 2;
      const r = 3 + Math.random() * 10;
      const base = new THREE.Vector3(Math.cos(a) * r, 0.6 + Math.random() * 4, Math.sin(a) * r - 2);
      s.position.copy(base);
      s.scale.setScalar(0.14);
      this.scene.add(s);
      this.flies.push({ sprite: s, base, phase: Math.random() * 10, speed: 0.3 + Math.random() * 0.5 });
    }
  }

  // ── 席（芽の子） ──
  setSeats(keys: string[]) {
    for (const [k, s] of this.seats) {
      if (!keys.includes(k)) {
        this.scene.remove(s.sprite);
        this.seats.delete(k);
      }
    }
    for (const k of keys) {
      if (this.seats.has(k)) continue;
      const a = ((SEAT_ANGLE[k] ?? 90) * Math.PI) / 180;
      const pos = new THREE.Vector3(Math.cos(a) * 2.1, 0, -Math.sin(a) * 2.1);
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, alphaTest: 0.1 }));
      sprite.center.set(0.5, 0);
      this.scene.add(sprite);
      const seat: Seat3D = { key: k, flip: pos.x < 0, pos, screen: { x: 0, y: 0, visible: false }, sprite, hop: 0, glow: 0 };
      this.seats.set(k, seat);
      this.dressSeat(seat);
    }
  }

  private dressSeat(s: Seat3D) {
    if (!this.sproutTex) return;
    const mat = s.sprite.material;
    mat.map = s.flip ? this.flipped() : this.sproutTex;
    mat.needsUpdate = true;
    const h = 1.05;
    s.sprite.scale.set(h * this.sproutAspect, h, 1);
  }

  private flippedTex: THREE.Texture | null = null;
  private flipped() {
    if (!this.flippedTex && this.sproutTex) {
      this.flippedTex = this.sproutTex.clone();
      this.flippedTex.wrapS = THREE.RepeatWrapping;
      this.flippedTex.repeat.x = -1;
      this.flippedTex.offset.x = 1;
      this.flippedTex.needsUpdate = true;
    }
    return this.flippedTex!;
  }

  hop(key: string) {
    const s = this.seats.get(key);
    if (s) s.hop = 1;
  }

  setSpeaking(keys: string[]) {
    this.seats.forEach((s) => (s.glow = keys.includes(s.key) ? 1 : 0));
  }

  // ── できごと ──
  poke(power = 1) {
    this.flare = Math.min(2.2, this.flare + 0.6 + power * 0.15);
    for (let i = 0; i < 18 + power * 6; i++) this.spawnSpark(new THREE.Color('#ffcf7a'), 1.4);
  }

  reaction(id: ReactionId) {
    const c = new THREE.Color(REACTION_BY_ID[id].color);
    for (let i = 0; i < 26; i++) this.spawnSpark(c, 1.8);
    this.flare = Math.min(2, this.flare + 0.35);
  }

  // ── 粒 ──
  private spawnFlame() {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
    const a = Math.random() * Math.PI * 2;
    const r = Math.random() * 0.22;
    sprite.position.set(Math.cos(a) * r, 0.18, Math.sin(a) * r);
    this.scene.add(sprite);
    const size = 0.6 + Math.random() * 0.45;
    this.flames.push({ sprite, life: 0.55 + Math.random() * 0.45, age: 0, vx: -Math.cos(a) * r * 0.6, vy: 0.9 + Math.random() * 0.6, vz: -Math.sin(a) * r * 0.6, size });
  }

  private spawnSpark(color: THREE.Color, speed = 1) {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, color, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
    sprite.position.set((Math.random() - 0.5) * 0.3, 0.5, (Math.random() - 0.5) * 0.3);
    this.scene.add(sprite);
    const a = Math.random() * Math.PI * 2;
    const h = (0.2 + Math.random() * 0.6) * speed;
    this.sparks.push({ sprite, life: 1.2 + Math.random() * 1.4, age: 0, vx: Math.cos(a) * h, vy: (1.2 + Math.random() * 1.6) * speed, vz: Math.sin(a) * h, size: 0.05 + Math.random() * 0.05 });
  }

  private spawnSmoke() {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, color: '#8a7a90', transparent: true, opacity: 0, depthWrite: false }));
    sprite.position.set((Math.random() - 0.5) * 0.2, 1.3, (Math.random() - 0.5) * 0.2);
    this.scene.add(sprite);
    this.smoke.push({ sprite, life: 4 + Math.random() * 2, age: 0, vx: 0.1 + Math.random() * 0.15, vy: 0.45, vz: -0.05, size: 0.5 });
  }

  private step(list: Particle[], dt: number, fn: (p: Particle, t: number) => void) {
    for (let i = list.length - 1; i >= 0; i--) {
      const p = list[i];
      p.age += dt;
      const t = p.age / p.life;
      if (t >= 1) {
        this.scene.remove(p.sprite);
        p.sprite.material.dispose();
        list.splice(i, 1);
        continue;
      }
      p.sprite.position.x += p.vx * dt;
      p.sprite.position.y += p.vy * dt;
      p.sprite.position.z += p.vz * dt;
      fn(p, t);
    }
  }

  // ── 操作 ──
  private onDown = (e: PointerEvent) => {
    this.dragging = { x: e.clientX, y: e.clientY, yaw: this.targetYaw, pitch: this.targetPitch, moved: false };
    this.lastInput = performance.now();
  };
  private onMove = (e: PointerEvent) => {
    const d = this.dragging;
    if (!d) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (Math.abs(dx) + Math.abs(dy) > 6) d.moved = true;
    const w = this.canvas.clientWidth || 1;
    this.targetYaw = THREE.MathUtils.clamp(d.yaw - (dx / w) * 1.6, -0.6, 0.6);
    this.targetPitch = THREE.MathUtils.clamp(d.pitch + (dy / w) * 0.8, -0.12, 0.22);
    this.lastInput = performance.now();
  };
  private onUp = (e: PointerEvent) => {
    const d = this.dragging;
    this.dragging = null;
    if (!d || d.moved) return;
    // タップ：火か、芽の子か
    const r = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const sprites = [...this.seats.values()].map((s) => s.sprite);
    const hit = this.raycaster.intersectObjects([this.fireHit, ...sprites], false)[0];
    if (!hit) return;
    if (hit.object === this.fireHit) this.onFireTap?.();
    else {
      const seat = [...this.seats.values()].find((s) => s.sprite === hit.object);
      if (seat) this.onSeatTap?.(seat.key);
    }
  };
  private onVisibility = () => {
    if (document.hidden) cancelAnimationFrame(this.raf);
    else {
      this.last = performance.now();
      this.loop();
    }
  };

  resize() {
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // 縦長の画面では、少し引いて火とみんなが入るように
    this.camera.fov = w / h < 1 ? 58 : 42;
    this.camera.updateProjectionMatrix();
  }

  start() {
    this.resize();
    for (let i = 0; i < 30; i++) this.spawnFlame();
    this.loop();
  }

  private flameAcc = 0;
  private smokeAcc = 0;
  private loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    const nowMs = performance.now();
    const dt = Math.min(0.05, (nowMs - this.last) / 1000);
    this.last = nowMs;
    this.elapsed += dt;
    const time = this.elapsed;

    // カメラ：放っておくと、ゆっくり見まわす
    if (performance.now() - this.lastInput > 4000 && !this.dragging) {
      this.targetYaw = Math.sin(time * 0.07) * 0.28;
      this.targetPitch = 0.04 + Math.sin(time * 0.05) * 0.03;
    }
    this.yaw += (this.targetYaw - this.yaw) * Math.min(1, dt * 3);
    this.pitch += (this.targetPitch - this.pitch) * Math.min(1, dt * 3);
    const narrow = this.camera.aspect < 1;
    const dist = narrow ? 9.6 : 6.6;
    this.camera.position.set(Math.sin(this.yaw) * dist, (narrow ? 2.7 : 2.1) + this.pitch * 8, Math.cos(this.yaw) * dist);
    this.camera.lookAt(0, 0.75, 0);

    // 炎
    this.flare = Math.max(0, this.flare - dt * 0.8);
    const rate = 70 * (1 + this.flare * 0.8);
    this.flameAcc += dt * rate;
    while (this.flameAcc > 1) {
      this.flameAcc -= 1;
      this.spawnFlame();
    }
    const boost = 1 + this.flare * 0.45;
    this.step(this.flames, dt, (p, t) => {
      const s = p.size * boost * (t < 0.15 ? t / 0.15 : 1 - (t - 0.15) * 0.95);
      p.sprite.scale.set(s * 0.8, s * 1.25, 1);
      const seg = Math.min(2.999, t * 3);
      const i = Math.floor(seg);
      p.sprite.material.color.copy(FIRE_COLORS[i]).lerp(FIRE_COLORS[i + 1], seg - i);
      p.sprite.material.opacity = (1 - t) * 0.85;
      p.vx *= 0.96;
      p.vz *= 0.96;
      p.sprite.position.x += Math.sin(time * 6 + p.size * 20) * dt * 0.15;
    });
    if (Math.random() < dt * (4 + this.flare * 10)) this.spawnSpark(new THREE.Color('#ffb860'));
    this.step(this.sparks, dt, (p, t) => {
      p.sprite.scale.setScalar(p.size * (1 - t * 0.6));
      p.sprite.material.opacity = 1 - t;
      p.vx += Math.sin(time * 3 + p.size * 90) * dt * 0.6;
      p.vy *= 0.985;
    });
    this.smokeAcc += dt * 1.6;
    while (this.smokeAcc > 1) {
      this.smokeAcc -= 1;
      this.spawnSmoke();
    }
    this.step(this.smoke, dt, (p, t) => {
      p.sprite.scale.setScalar(0.5 + t * 2.4);
      p.sprite.material.opacity = Math.sin(t * Math.PI) * 0.09;
    });

    const flick = 0.85 + Math.sin(time * 11) * 0.06 + Math.sin(time * 17.3) * 0.05 + Math.random() * 0.06;
    this.fireLight.intensity = 22 * flick * (1 + this.flare * 0.5);
    this.fireGlow.material.opacity = 0.45 * flick * (1 + this.flare * 0.3);
    this.fireGlow.scale.setScalar(3.2 * (1 + this.flare * 0.15));
    (this.groundGlow.material as THREE.MeshBasicMaterial).opacity = 0.42 * flick;

    // 蛍
    for (const f of this.flies) {
      const k = time * f.speed + f.phase;
      f.sprite.position.set(f.base.x + Math.sin(k) * 0.8, f.base.y + Math.sin(k * 1.7) * 0.35, f.base.z + Math.cos(k * 0.8) * 0.8);
      f.sprite.material.opacity = 0.35 + 0.65 * Math.max(0, Math.sin(k * 2.3));
    }

    // 芽の子：火に照らされて、ゆらゆら。話している子は少し明るく
    const tmp = new THREE.Vector3();
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    for (const s of this.seats.values()) {
      s.hop = Math.max(0, s.hop - dt * 2.2);
      const jump = Math.sin(s.hop * Math.PI) * 0.35;
      s.sprite.position.set(s.pos.x, s.pos.y + jump, s.pos.z);
      const warm = 0.82 + flick * 0.12 + s.glow * 0.25;
      s.sprite.material.color.setRGB(warm * 1.05, warm * 0.9, warm * 0.8);
      tmp.set(s.pos.x, s.pos.y + jump + 1.12, s.pos.z).project(this.camera);
      s.screen.visible = tmp.z < 1;
      s.screen.x = (tmp.x * 0.5 + 0.5) * w;
      s.screen.y = (-tmp.y * 0.5 + 0.5) * h;
    }

    this.renderer.render(this.scene, this.camera);
    this.onFrame?.();
  };

  destroy() {
    cancelAnimationFrame(this.raf);
    this.canvas.removeEventListener('pointerdown', this.onDown);
    window.removeEventListener('pointermove', this.onMove);
    window.removeEventListener('pointerup', this.onUp);
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
      else mat?.dispose();
    });
    this.renderer.dispose();
  }
}
