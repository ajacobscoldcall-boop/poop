// Sound, all synthesized: what a hydrophone on the ROV might pick up, plus
// the cues the game needs. Nothing plays until the player first presses a
// key or clicks, because browsers require that.

export interface SoundState {
  playing: boolean;
  inBrine: boolean;
  /** Toxicity, 0..100. */
  tox: number;
  shocked: boolean;
  speed: number;
}

export type Cue =
  | 'eat'
  | 'bank'
  | 'shock'
  | 'wriggle'
  | 'recover'
  | 'splash'
  | 'stolen'
  | 'pickled'
  | 'timeup';

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  /** Everything passes through this; it closes down inside the brine. */
  private muffle!: BiquadFilterNode;
  private noise!: AudioBuffer;
  private swish!: GainNode;
  private drone!: GainNode;
  private droneOsc: OscillatorNode[] = [];
  private nextBeat = 0;
  private nextPing = 0;
  muted = false;

  /** Call from a key press or click. Safe to call repeatedly. */
  start(): void {
    if (this.ctx) {
      void this.ctx.resume().catch(() => {});
      return;
    }
    try {
      this.ctx = new AudioContext();
      this.build(this.ctx);
    } catch {
      this.ctx = null; // no audio here; the game plays on in silence
    }
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.6, this.ctx.currentTime, 0.05);
    return this.muted;
  }

  /** Stop when the tab is hidden, pick up again when it returns. */
  setActive(active: boolean): void {
    if (!this.ctx) return;
    void (active ? this.ctx.resume() : this.ctx.suspend()).catch(() => {});
  }

  private build(ctx: AudioContext): void {
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.6;
    this.master.connect(ctx.destination);
    this.muffle = ctx.createBiquadFilter();
    this.muffle.type = 'lowpass';
    this.muffle.frequency.value = 2600;
    this.muffle.connect(this.master);

    // Brown noise: the raw material for rumble, swishes and splashes.
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    let last = 0;
    for (let i = 0; i < data.length; i++) {
      last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
      data[i] = last * 3.5;
    }

    // The deep's own rumble.
    this.loop(ctx, 'lowpass', 130, 0.55);
    // Water moving past the eel; louder the faster it swims.
    this.swish = this.loop(ctx, 'bandpass', 700, 0);
    // The ROV's thrusters holding station.
    const hum = ctx.createGain();
    hum.gain.value = 0.035;
    const humFilter = ctx.createBiquadFilter();
    humFilter.type = 'lowpass';
    humFilter.frequency.value = 210;
    hum.connect(humFilter).connect(this.muffle);
    for (const f of [47, 47.6, 94.3]) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = f;
      osc.connect(hum);
      osc.start();
    }
    // A tone that creeps in and climbs as the poison builds.
    this.drone = ctx.createGain();
    this.drone.gain.value = 0;
    this.drone.connect(this.muffle);
    for (let i = 0; i < 2; i++) {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.connect(this.drone);
      osc.start();
      this.droneOsc.push(osc);
    }
    this.nextPing = ctx.currentTime + 2;
  }

  private loop(ctx: AudioContext, type: BiquadFilterType, freq: number, gain: number): GainNode {
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.value = gain;
    src.connect(filter).connect(g).connect(this.muffle);
    src.start();
    return g;
  }

  /** A pitched blip that slides from one frequency to another and dies away. */
  private tone(
    from: number,
    to: number,
    seconds: number,
    gain: number,
    type: OscillatorType = 'sine',
    delay = 0,
  ): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(from, t);
    osc.frequency.exponentialRampToValueAtTime(to, t + seconds);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    osc.connect(g).connect(this.muffle);
    osc.start(t);
    osc.stop(t + seconds + 0.05);
  }

  /** A burst of filtered noise whose filter sweeps as it fades. */
  private burst(from: number, to: number, seconds: number, gain: number): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 0.8;
    filter.frequency.setValueAtTime(from, t);
    filter.frequency.exponentialRampToValueAtTime(to, t + seconds);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    src.connect(filter).connect(g).connect(this.muffle);
    src.start(t, Math.random() * 3);
    src.stop(t + seconds + 0.05);
  }

  /** One-off sounds. `level` is the multiplier for a bank, or wriggle progress. */
  cue(name: Cue, level = 0): void {
    if (!this.ctx || this.ctx.state !== 'running') return;
    switch (name) {
      case 'eat':
        this.burst(1900, 500, 0.12, 0.9);
        this.tone(320, 150, 0.1, 0.25);
        break;
      case 'bank': {
        // Two rising notes, a step higher for each multiplier.
        const base = 392 * 2 ** ((Math.min(level, 8) * 2) / 12);
        this.tone(base, base, 0.35, 0.16);
        this.tone(base * 1.5, base * 1.5, 0.5, 0.14, 'sine', 0.09);
        break;
      }
      case 'shock':
        this.tone(420, 45, 0.8, 0.3, 'sawtooth');
        this.burst(2400, 200, 0.5, 1.2);
        break;
      case 'wriggle':
        this.tone(130 + 90 * level, 70, 0.09, 0.3);
        break;
      case 'recover':
        this.tone(180, 620, 0.3, 0.22);
        break;
      case 'splash':
        this.burst(1300, 260, 0.4, 0.8);
        break;
      case 'stolen':
        this.tone(190, 110, 0.18, 0.14, 'triangle');
        break;
      case 'pickled':
        this.tone(110, 36, 1.8, 0.4, 'sawtooth');
        break;
      case 'timeup':
        for (let i = 0; i < 3; i++) this.tone(660, 660, 0.18, 0.12, 'sine', i * 0.25);
        break;
    }
  }

  /** Call every frame to keep the continuous sounds following the game. */
  update(s: SoundState): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    const stress = s.playing ? clamp01((s.tox - 50) / 50) : 0;

    // Sound is duller inside the brine, and duller still in shock.
    const cutoff = s.shocked ? 380 : s.playing && s.inBrine ? 800 : 2600;
    this.muffle.frequency.setTargetAtTime(cutoff, t, 0.12);
    this.swish.gain.setTargetAtTime(s.playing ? 0.5 * clamp01(s.speed / 7) ** 2 : 0, t, 0.1);

    this.drone.gain.setTargetAtTime(0.09 * stress ** 1.5, t, 0.2);
    const pitch = 82 + 60 * stress;
    this.droneOsc[0].frequency.setTargetAtTime(pitch, t, 0.2);
    // The two tones drift apart, so the beating between them quickens.
    this.droneOsc[1].frequency.setTargetAtTime(pitch * (1.01 + 0.05 * stress), t, 0.2);

    // A heartbeat that starts once the poison is affecting the eel, and races.
    if (stress > 0 && t >= this.nextBeat) {
      const level = 0.25 + 0.35 * stress;
      this.tone(64, 38, 0.16, level);
      this.tone(58, 36, 0.14, level * 0.7, 'sine', 0.13);
      this.nextBeat = t + 0.95 - 0.55 * stress;
    }

    // A sonar ping now and then, with an echo.
    if (t >= this.nextPing) {
      this.tone(1480, 1460, 1.1, 0.035);
      this.tone(1480, 1460, 0.9, 0.012, 'sine', 0.42);
      this.nextPing = t + 8 + Math.random() * 5;
    }
  }
}
