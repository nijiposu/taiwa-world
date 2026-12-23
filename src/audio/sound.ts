import { assetUrl, worldAssets } from '../config/assets';
import type { WorldId } from '../state/types';

/**
 * 効果音と環境音。素材がない間は Web Audio で合成する。
 * worldAssets に ambient を指定すると、そのワールドではループ音源を流す。
 * ブラウザの自動再生制限があるため、最初の操作で enable() されるまで鳴らさない。
 */
const PREF_KEY = 'taiwa:sound';

class SoundEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private ambient: { stop: () => void } | null = null;
  private world: WorldId = 'campfire';
  private missing = new Set<string>();
  private music: GainNode | null = null;
  private bgm: HTMLAudioElement | null = null;
  enabled = readPref();
  /** BGM と効果音の音量（0..1）。人ごとに覚えておく */
  musicVolume = readNum('taiwa:vol:music', 0.1);
  sfxVolume = readNum('taiwa:vol:sfx', 0.1);

  setMusicVolume(v: number) {
    this.musicVolume = v;
    writeNum('taiwa:vol:music', v);
    if (this.music) this.music.gain.value = v;
    if (this.bgm) this.bgm.volume = BGM_LEVEL * v;
  }

  setSfxVolume(v: number) {
    this.sfxVolume = v;
    writeNum('taiwa:vol:sfx', v);
    if (this.master) this.master.gain.value = 0.5 * v;
  }

  constructor() {
    // 前回「音あり」だった人は、最初に画面に触れた瞬間から鳴らす（自動再生の制限のため）
    if (this.enabled && typeof window !== 'undefined') {
      const wake = () => {
        window.removeEventListener('pointerdown', wake);
        void this.ensure()?.resume();
        this.startAmbient(this.world);
      };
      window.addEventListener('pointerdown', wake);
    }
  }

  /**
   * 素材の効果音を鳴らす。無ければ false を返すので、呼び出し側で合成音に切りかえる。
   */
  sample(world: WorldId, name: string, volume = 0.7): boolean {
    if (!this.enabled) return true;
    const file = worldAssets[world].sfx?.[name];
    if (!file || this.missing.has(file)) return false;
    const audio = new Audio(assetUrl(file));
    audio.volume = Math.min(1, volume * this.sfxVolume);
    audio.addEventListener('error', () => this.missing.add(file));
    void audio.play().catch(() => undefined);
    return true;
  }

  private ensure() {
    if (this.ctx) return this.ctx;
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    this.ctx = new Ctor();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.5 * this.sfxVolume;
    this.master.connect(this.ctx.destination);
    // 合成の環境音は BGM の音量に従う
    this.music = this.ctx.createGain();
    this.music.gain.value = this.musicVolume;
    this.music.connect(this.ctx.destination);
    return this.ctx;
  }

  setEnabled(on: boolean) {
    this.enabled = on;
    try {
      localStorage.setItem(PREF_KEY, on ? '1' : '0');
    } catch {
      /* 保存できなくても鳴らす */
    }
    if (on) {
      void this.ensure()?.resume();
      this.startAmbient(this.world);
    } else {
      this.ambient?.stop();
      this.ambient = null;
    }
  }

  setWorld(world: WorldId) {
    this.world = world;
    if (this.enabled) this.startAmbient(world);
  }

  private noise(ctx: AudioContext, seconds: number) {
    const buf = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    return buf;
  }

  private startAmbient(world: WorldId) {
    this.ambient?.stop();
    this.ambient = null;
    const file = worldAssets[world].ambient;
    if (file) {
      const audio = new Audio(assetUrl(file));
      audio.loop = true;
      audio.volume = 0;
      // 素材が置かれていなければ、合成音に切りかえる
      audio.addEventListener('error', () => {
        if (this.world === world && this.enabled) this.startSynth(world);
      });
      void audio.play().catch(() => undefined);
      // ふわっと入って、ふわっと消える
      this.bgm = audio;
      const fadeIn = fade(audio, BGM_LEVEL * this.musicVolume, 1800);
      this.ambient = {
        stop: () => {
          if (this.bgm === audio) this.bgm = null;
          fadeIn();
          fade(audio, 0, 900, () => audio.pause());
        },
      };
      return;
    }
    this.startSynth(world);
  }

  private startSynth(world: WorldId) {
    this.ambient?.stop();
    const ctx = this.ensure();
    if (!ctx || !this.music) return;
    const out = ctx.createGain();
    out.gain.setValueAtTime(0, ctx.currentTime);
    out.gain.linearRampToValueAtTime(0.5, ctx.currentTime + 2);
    out.connect(this.music);

    const src = ctx.createBufferSource();
    src.buffer = this.noise(ctx, 4);
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    const bed = ctx.createGain();
    if (world === 'campfire' || world === 'bbq') {
      filter.type = 'lowpass';
      filter.frequency.value = 500;
      bed.gain.value = 0.05;
    } else if (world === 'furin') {
      // 夜風のさわさわ
      filter.type = 'bandpass';
      filter.frequency.value = 700;
      filter.Q.value = 0.5;
      bed.gain.value = 0.04;
    } else if (world === 'sakamichi') {
      // 坂の上の夕風
      filter.type = 'bandpass';
      filter.frequency.value = 520;
      filter.Q.value = 0.5;
      bed.gain.value = 0.035;
    } else if (world === 'conico') {
      // 店内の、こもったざわめき
      filter.type = 'lowpass';
      filter.frequency.value = 320;
      bed.gain.value = 0.05;
    } else if (world === 'lantern') {
      filter.type = 'bandpass';
      filter.frequency.value = 900;
      filter.Q.value = 0.6;
      bed.gain.value = 0.035;
    } else {
      filter.type = 'bandpass';
      filter.frequency.value = 400;
      filter.Q.value = 0.4;
      bed.gain.value = 0.06;
    }
    src.connect(filter).connect(bed).connect(out);
    src.start();

    // 焚き火のパチパチ、虫の声、風のうねり
    const timer = window.setInterval(() => {
      if ((world === 'campfire' || world === 'bbq') && Math.random() < 0.7) this.crackle(out);
      if (world === 'nagori' || world === 'minasoko' || world === 'town') {
        const t = ctx.currentTime;
        bed.gain.linearRampToValueAtTime(0.03 + Math.random() * 0.06, t + 1.5);
        if (Math.random() < 0.08) this.tone(out, 2400 + Math.random() * 800, 0.08, 0.03, 'sine');
      }
      // 風鈴の小道：風がうねり、どこかの風鈴がときどき鳴る
      if (world === 'furin') {
        const t = ctx.currentTime;
        bed.gain.linearRampToValueAtTime(0.025 + Math.random() * 0.05, t + 1.2);
        if (Math.random() < 0.07) {
          const n = Math.random() < 0.3 ? 3 : 1;
          {
            // どこか一か所のまわりで鳴る（すぐそば〜参道の奥）
            const pan = Math.random() * 2 - 1;
            const far = Math.random();
            for (let i = 0; i < n; i++)
              this.glassNote(out, FURIN_SCALE[Math.floor(Math.random() * FURIN_SCALE.length)], 0.5, pan + (Math.random() - 0.5) * 0.3, i * (0.12 + Math.random() * 0.2), far, Math.random());
          }
        }
      }
      // 坂の上：遠くで鳥と、ときどき時計台の鐘
      if (world === 'sakamichi') {
        const t = ctx.currentTime;
        bed.gain.linearRampToValueAtTime(0.02 + Math.random() * 0.04, t + 1.5);
        if (Math.random() < 0.012) this.tone(out, 2600 + Math.random() * 900, 0.12, 0.012, 'sine');
      }
      // 店内：ときどき氷の音と、だれかが弾くピアノの一音
      if (world === 'conico') {
        if (Math.random() < 0.025) this.clinkInto(out, 0.35);
        if (Math.random() < 0.03) this.pianoNote(out, PIANO[Math.floor(Math.random() * PIANO.length)], 0.25, 0);
      }
      // 灯籠祭は、湖の水音と遠くの虫の声だけ（ちえさんの作品の音はネタバレになるので使わない）
      if (world === 'lantern' && Math.random() < 0.05) this.tone(out, 3200 + Math.random() * 600, 0.06, 0.02, 'sine');
    }, 260);

    this.ambient = {
      stop: () => {
        window.clearInterval(timer);
        const t = ctx.currentTime;
        out.gain.cancelScheduledValues(t);
        out.gain.setValueAtTime(out.gain.value, t);
        out.gain.linearRampToValueAtTime(0, t + 0.8);
        src.stop(t + 0.9);
      },
    };
  }

  private crackle(out: AudioNode) {
    const ctx = this.ctx!;
    const t = ctx.currentTime + Math.random() * 0.2;
    const src = ctx.createBufferSource();
    src.buffer = this.noise(ctx, 0.05);
    const f = ctx.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = 1500 + Math.random() * 2500;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.15 * Math.random(), t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.04);
    src.connect(f).connect(g).connect(out);
    src.start(t);
  }

  private tone(out: AudioNode, freq: number, dur: number, vol: number, type: OscillatorType = 'sine', at = 0) {
    const ctx = this.ctx!;
    const t = ctx.currentTime + at;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  /** 風鈴。番号ごとに音の高さが違う */
  chime(index = 0, out?: AudioNode, volume = 1) {
    if (!this.enabled || !this.ensure() || !this.master) return;
    const base = [1568, 1760, 2093, 2349][index % 4];
    const dest = out ?? this.master;
    this.tone(dest, base, 2.6, 0.12 * volume);
    this.tone(dest, base * 2.76, 1.4, 0.04 * volume);
    this.tone(dest, base * 5.4, 0.6, 0.015 * volume);
  }

  /** 風鈴の小道の響き（トンネルの奥へ返っていく、短いこだま）。遠い音ほど多く送る */
  private halls = new WeakMap<AudioNode, GainNode>();
  private hallFor(out: AudioNode) {
    const ctx = this.ctx!;
    const have = this.halls.get(out);
    if (have) return have;
    const input = ctx.createGain();
    const d1 = ctx.createDelay(1);
    const d2 = ctx.createDelay(1);
    d1.delayTime.value = 0.137;
    d2.delayTime.value = 0.211;
    const fb = ctx.createGain();
    fb.gain.value = 0.42;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2600;
    input.connect(d1);
    input.connect(d2);
    d1.connect(lp);
    d2.connect(lp);
    lp.connect(fb);
    fb.connect(d1);
    const wet = ctx.createGain();
    wet.gain.value = 0.55;
    lp.connect(wet).connect(out);
    this.halls.set(out, input);
    return input;
  }

  /**
   * ガラスの風鈴の一音。高い倍音が少しずれて、長く残る。
   * pan は左右（-1..1）、far は遠さ（0 = すぐそば、1 = 参道の奥）、up は頭上の高さ（0..1）。
   * イヤホンで聞くと、音がまわりの決まった場所から鳴る（HRTF）。
   */
  private glassNote(out: AudioNode, freq: number, volume: number, pan = 0, at = 0, far = 0.3, up = 0.6) {
    const ctx = this.ctx!;
    const p = Math.max(-1, Math.min(1, pan));
    // 遠い音は、こもって小さく、響きが多い
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 12000 - far * 8500;
    if (ctx.createPanner) {
      const s = ctx.createPanner();
      s.panningModel = 'HRTF';
      s.distanceModel = 'inverse';
      s.refDistance = 1;
      s.rolloffFactor = 0.9;
      const z = -(0.4 + far * 7);
      const x = p * (2.2 - far * 1.6);
      const y = 0.3 + up * 1.6 * (1 - far * 0.7);
      if (s.positionX) {
        s.positionX.value = x;
        s.positionY.value = y;
        s.positionZ.value = z;
      } else {
        s.setPosition(x, y, z);
      }
      s.connect(out);
      lp.connect(s);
    } else if (ctx.createStereoPanner) {
      const s = ctx.createStereoPanner();
      s.pan.value = p * (1 - far * 0.7);
      s.connect(out);
      lp.connect(s);
    } else {
      lp.connect(out);
    }
    const send = ctx.createGain();
    send.gain.value = 0.12 + far * 0.5;
    send.connect(this.hallFor(out));
    lp.connect(send);
    const dest = lp;
    // 近い音は少し大きく（距離の減衰を足し引きして、近すぎても遠すぎても聞こえるように）
    volume *= 1.6 + far * 1.6;
    this.tone(dest, freq, 3.2, 0.1 * volume, 'sine', at);
    this.tone(dest, freq * 1.006, 2.4, 0.05 * volume, 'sine', at);
    this.tone(dest, freq * 2.92, 1.1, 0.03 * volume, 'sine', at);
    this.tone(dest, freq * 5.1, 0.35, 0.02 * volume, 'triangle', at);
  }

  /** 風鈴をひとつ鳴らす。u（0..1、絵の左右）で音の高さと左右、far で遠さ、v（絵の上下）で高さが決まる */
  glass(u = 0.5, volume = 1, far = 0.3, v = 0.3) {
    if (!this.enabled || !this.ensure() || !this.master) return;
    const i = Math.min(FURIN_SCALE.length - 1, Math.floor(u * FURIN_SCALE.length));
    const jitter = Math.random() < 0.5 ? 0 : 1;
    this.glassNote(this.master, FURIN_SCALE[Math.max(0, i - jitter)], volume, u * 2 - 1, 0, far, 1 - Math.min(1, v / 0.6));
  }

  /** 風がふきぬける：手前から奥へ、たくさんの風鈴が少しずつずれて鳴る */
  breeze(count = 12, seconds = 2.6, volume = 0.7) {
    if (!this.enabled || !this.ensure() || !this.master) return;
    const ctx = this.ctx!;
    // 風の音
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise(ctx, seconds + 1);
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 0.7;
    f.frequency.setValueAtTime(400, t);
    f.frequency.linearRampToValueAtTime(1100, t + seconds * 0.5);
    f.frequency.linearRampToValueAtTime(500, t + seconds + 0.8);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.07 * volume, t + seconds * 0.4);
    g.gain.linearRampToValueAtTime(0.0001, t + seconds + 0.9);
    src.connect(f).connect(g).connect(this.master);
    src.start(t);
    for (let i = 0; i < count; i++) {
      const k = i / count;
      const at = k * seconds + Math.random() * 0.25;
      // 手前（大きく、左右に広い）から奥（小さく、まん中）へ
      const pan = (Math.random() < 0.5 ? -1 : 1) * (0.4 + Math.random() * 0.6);
      this.glassNote(this.master, FURIN_SCALE[Math.floor(Math.random() * FURIN_SCALE.length)], volume * (1 - k * 0.4), pan, at, k * 0.95, Math.random());
    }
  }

  /** グラスの「チン」。高い倍音がすこしずれる */
  private clinkInto(out: AudioNode, volume = 1, at = 0) {
    const f = 2600 + Math.random() * 900;
    this.tone(out, f, 0.9, 0.06 * volume, 'sine', at);
    this.tone(out, f * 1.52, 0.6, 0.035 * volume, 'sine', at);
    this.tone(out, f * 2.71, 0.25, 0.02 * volume, 'triangle', at);
  }
  clink(volume = 1, times = 1) {
    if (!this.enabled || !this.ensure() || !this.master) return;
    for (let i = 0; i < times; i++) this.clinkInto(this.master, volume * (1 - i * 0.12), i * (0.05 + Math.random() * 0.09));
  }

  /** ドリンクを注ぐ：とくとく、しゅわっ */
  pour(seconds = 1.4) {
    if (!this.enabled || !this.ensure() || !this.master) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    for (let i = 0; i < 7; i++) {
      const at = t + (i / 7) * seconds;
      const src = ctx.createBufferSource();
      src.buffer = this.noise(ctx, 0.12);
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.Q.value = 6;
      f.frequency.setValueAtTime(380 + i * 60, at);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, at);
      g.gain.linearRampToValueAtTime(0.12, at + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, at + 0.11);
      src.connect(f).connect(g).connect(this.master);
      src.start(at);
    }
    // 泡
    const fizz = ctx.createBufferSource();
    fizz.buffer = this.noise(ctx, seconds + 1.2);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 5000;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t + seconds * 0.6);
    g.gain.linearRampToValueAtTime(0.02, t + seconds);
    g.gain.linearRampToValueAtTime(0.0001, t + seconds + 1.1);
    fizz.connect(hp).connect(g).connect(this.master);
    fizz.start(t);
  }

  /** ピアノの一音（倍音つきで、ゆっくり消える） */
  private pianoNote(out: AudioNode, freq: number, volume: number, at: number) {
    this.tone(out, freq, 2.4, 0.09 * volume, 'triangle', at);
    this.tone(out, freq * 2, 1.2, 0.03 * volume, 'sine', at);
    this.tone(out, freq * 3.01, 0.5, 0.012 * volume, 'sine', at);
  }
  /** 店のピアノで、短いフレーズ */
  piano(phrase = Math.floor(Math.random() * PIANO_PHRASES.length)) {
    if (!this.enabled || !this.ensure() || !this.master) return;
    const notes = PIANO_PHRASES[phrase % PIANO_PHRASES.length];
    notes.forEach(([n, at]) => this.pianoNote(this.master!, PIANO[n], 0.9, at));
  }

  /** 扉のベル：カランコロン */
  doorBell() {
    if (!this.enabled || !this.ensure() || !this.master) return;
    [0, 0.13, 0.3, 0.42, 0.62].forEach((at, i) => {
      const f = i % 2 ? 1760 : 2217;
      this.tone(this.master!, f, 0.7, 0.05 * (1 - i * 0.12), 'sine', at);
      this.tone(this.master!, f * 2.4, 0.3, 0.02 * (1 - i * 0.12), 'sine', at);
    });
  }

  /** 時計台の鐘（遠くで、ゴーン） */
  clockBell(times = 2) {
    if (!this.enabled || !this.ensure() || !this.master) return;
    for (let i = 0; i < times; i++) {
      const at = i * 1.6;
      this.tone(this.master, 196, 4, 0.07, 'sine', at);
      this.tone(this.master, 392 * 1.2, 2.6, 0.03, 'sine', at);
      this.tone(this.master, 196 * 2.76, 1.6, 0.02, 'sine', at);
    }
  }

  /** やわらかい鈴の音（お題が変わったとき） */
  bell() {
    if (!this.enabled || !this.ensure() || !this.master) return;
    this.tone(this.master, 880, 1.6, 0.08);
    this.tone(this.master, 1320, 1.2, 0.04, 'sine', 0.08);
  }

  /** ぽん、という小さな音（リアクション） */
  pop(pitch = 1) {
    if (!this.enabled || !this.ensure() || !this.master) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(520 * pitch, t);
    o.frequency.exponentialRampToValueAtTime(980 * pitch, t + 0.08);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.1, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + 0.3);
  }

  /** リアクションの音。どのワールドでも同じ（灯籠祭の音にそろえる） */
  reaction(id: 'empathy' | 'more' | 'speak' | 'other') {
    this.pop(id === 'speak' ? 1.3 : 1);
  }

  /** 遠くの花火 */
  boom() {
    if (!this.enabled || !this.ensure() || !this.master) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime + 0.25;
    const src = ctx.createBufferSource();
    src.buffer = this.noise(ctx, 1.2);
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(600, t);
    f.frequency.exponentialRampToValueAtTime(80, t + 1);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.25, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.1);
    src.connect(f).connect(g).connect(this.master);
    src.start(t);
  }

  /**
   * 銀河鉄道の汽車の音。汽笛を鳴らして、シュッシュッと遠くから近づき、また遠ざかる。
   * seconds は走る長さ、elapsed は途中から聞き始めるときの経過秒。止める関数を返す。
   */
  train(seconds: number, elapsed = 0): () => void {
    if (!this.enabled || !this.ensure() || !this.master) return () => undefined;
    const ctx = this.ctx!;
    const t0 = ctx.currentTime + 0.05 - elapsed;
    const end = t0 + seconds;
    const now = ctx.currentTime + 0.05;
    const out = ctx.createGain();
    const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    // 近づいて、遠ざかる
    const env = (t: number) => {
      const k = (t - t0) / seconds;
      return Math.max(0.0001, Math.sin(Math.PI * Math.min(1, Math.max(0, k * 0.85 + 0.08))) * 0.9);
    };
    out.gain.setValueAtTime(0.0001, now);
    for (let t = Math.max(now, t0); t <= end; t += 0.5) out.gain.linearRampToValueAtTime(env(t), t);
    out.gain.linearRampToValueAtTime(0.0001, end + 0.5);
    if (pan) {
      pan.pan.setValueAtTime(-0.7 + 1.4 * Math.max(0, (now - t0) / seconds), now);
      pan.pan.linearRampToValueAtTime(0.7, end);
      out.connect(pan).connect(this.master);
    } else out.connect(this.master);
    const nodes: AudioScheduledSourceNode[] = [];
    const noise = this.noise(ctx, 1);
    const burst = (t: number, freq: number, q: number, vol: number, len: number) => {
      const src = ctx.createBufferSource();
      src.buffer = noise;
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = freq;
      f.Q.value = q;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + len);
      src.connect(f).connect(g).connect(out);
      src.start(t, Math.random() * 0.5, len + 0.05);
      nodes.push(src);
    };
    // 汽笛（ポーッ）：最初と、半ばあたりで
    const whistle = (t: number, len: number, vol: number) => {
      if (t < now) return;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + 0.15);
      g.gain.setValueAtTime(vol, t + len - 0.3);
      g.gain.exponentialRampToValueAtTime(0.0001, t + len);
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 2200;
      f.connect(g).connect(out);
      for (const [hz, type] of [[587, 'triangle'], [740, 'triangle'], [880, 'sine']] as const) {
        const o = ctx.createOscillator();
        o.type = type;
        o.frequency.setValueAtTime(hz * 0.97, t);
        o.frequency.linearRampToValueAtTime(hz, t + 0.25);
        const og = ctx.createGain();
        og.gain.value = 0.33;
        o.connect(og).connect(f);
        o.start(t);
        o.stop(t + len + 0.05);
        nodes.push(o);
      }
    };
    whistle(t0 + 0.3, 1.6, 0.12);
    whistle(t0 + seconds * 0.55, 0.7, 0.08);
    whistle(t0 + seconds * 0.55 + 0.9, 1.1, 0.08);
    // シュッシュッ（はじめはゆっくり、だんだん速く）
    let t = t0 + 1.2;
    let i = 0;
    while (t < end - 0.3) {
      const k = Math.min(1, (t - t0) / 8);
      if (t >= now) burst(t, i % 2 ? 1400 : 950, 0.9, i % 4 === 0 ? 0.22 : 0.13, 0.22 - 0.08 * k);
      t += 0.55 - 0.3 * k;
      i++;
    }
    // ガタン、ゴトン
    for (let r = t0 + 2; r < end - 0.5; r += 1.15) {
      if (r < now) continue;
      burst(r, 180, 1.5, 0.3, 0.12);
      burst(r + 0.16, 140, 1.5, 0.25, 0.12);
    }
    let stopped = false;
    return () => {
      if (stopped) return;
      stopped = true;
      const s = ctx.currentTime;
      out.gain.cancelScheduledValues(s);
      out.gain.setValueAtTime(out.gain.value, s);
      out.gain.linearRampToValueAtTime(0.0001, s + 0.6);
      for (const n of nodes) {
        try {
          n.stop(s + 0.7);
        } catch {
          /* もう止まっている */
        }
      }
    };
  }

  /** 移動のときの、すっと吸い込まれる音 */
  whoosh() {
    if (!this.enabled || !this.ensure() || !this.master) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise(ctx, 1.6);
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 1.2;
    f.frequency.setValueAtTime(300, t);
    f.frequency.exponentialRampToValueAtTime(2200, t + 1.4);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.12, t + 0.6);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.5);
    src.connect(f).connect(g).connect(this.master);
    src.start(t);
  }
}

/** 音量をなめらかに変える。止める関数を返す */
function fade(audio: HTMLAudioElement, to: number, ms: number, done?: () => void) {
  const from = audio.volume;
  const start = performance.now();
  let stopped = false;
  const step = (now: number) => {
    if (stopped) return;
    const k = Math.max(0, Math.min(1, (now - start) / ms));
    audio.volume = Math.max(0, Math.min(1, from + (to - from) * k));
    if (k < 1) requestAnimationFrame(step);
    else done?.();
  };
  requestAnimationFrame(step);
  return () => {
    stopped = true;
  };
}

const BGM_LEVEL = 0.55;

/** 風鈴の音の高さ（五音音階で、どれが重なってもにごらない） */
/** 店のピアノ（C メジャーのやさしい音） */
const PIANO = [261.6, 293.7, 329.6, 392.0, 440.0, 523.3, 587.3, 659.3, 784.0];
/** [音の番号, 鳴らす時刻(秒)] */
const PIANO_PHRASES: [number, number][][] = [
  [[2, 0], [4, 0.35], [5, 0.7], [7, 1.05], [5, 1.6]],
  [[5, 0], [4, 0.4], [3, 0.8], [2, 1.2], [0, 1.6], [3, 1.6]],
  [[3, 0], [5, 0.3], [7, 0.6], [8, 0.9], [7, 1.5], [5, 1.9]],
  [[0, 0], [2, 0.3], [4, 0.6], [3, 1.0], [2, 1.4], [0, 1.9]],
];
const FURIN_SCALE = [1568, 1760, 2093, 2349, 2637, 3136, 3520];

function readNum(key: string, fallback: number) {
  try {
    const v = Number(localStorage.getItem(key));
    return localStorage.getItem(key) !== null && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : fallback;
  } catch {
    return fallback;
  }
}

function writeNum(key: string, v: number) {
  try {
    localStorage.setItem(key, String(v));
  } catch {
    /* 覚えられなくても音量は変わる */
  }
}

function readPref() {
  try {
    return localStorage.getItem(PREF_KEY) === '1';
  } catch {
    return false;
  }
}

export const sound = new SoundEngine();
