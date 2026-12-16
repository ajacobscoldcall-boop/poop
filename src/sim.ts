// Game simulation. No rendering or DOM in here, so it can be unit-tested.
// The world is a side-on slice: x is across the pool, y is up, the brine
// surface is at y = 0 and the brine fills the bowl below it.

export interface Vec2 {
  x: number;
  y: number;
}

export interface Food {
  x: number;
  y: number;
  value: number;
  /** Seconds until it reappears; 0 means it is there to eat. */
  respawn: number;
}

export interface Input {
  /** Steering, each axis in -1..1. */
  x: number;
  y: number;
  /** True on the frame the wriggle button was pressed. */
  wriggle: boolean;
}

export type Phase = 'title' | 'playing' | 'over';
export type EndReason = 'time' | 'pickled' | null;
export type SimEvent =
  | { type: 'eat'; value: number }
  | { type: 'bank'; value: number; combo: number }
  | { type: 'shock'; lost: number }
  | { type: 'recover' };

export const CFG = {
  halfWidth: 16,
  top: 9,
  poolHalfWidth: 11,
  poolDepth: 7,
  runSeconds: 75,

  segments: 22,
  spacing: 0.28,
  headRadius: 0.24,

  accel: 28,
  drag: 4,
  brineDrag: 5.5,
  /** Brine is far denser than seawater, so it pushes the eel back up. */
  buoyancy: 6,

  /** Toxicity per second at the surface of the brine, and extra at the bottom. */
  toxBase: 10,
  toxDeep: 22,
  toxRecover: 22,
  /** Steering starts to go wrong above this toxicity. */
  impairFrom: 50,
  maxWobble: 0.9,
  tremor: 9,

  wriggleGain: 0.13,
  wriggleDecay: 0.18,
  shockSink: 5,
  recoverTox: 60,
  recoverKick: 6,

  eatRadius: 0.9,
  respawnSeconds: 2.5,
  bankHeight: 0.4,
  maxCombo: 8,
  /** Value of each food slot; higher values sit deeper. */
  foodValues: [1, 1, 1, 3, 3, 6, 6],
} as const;

/** Height of the seafloor at x: a flat-bottomed bowl with a low shore either side. */
export function groundY(x: number): number {
  const ax = Math.abs(x);
  if (ax >= CFG.poolHalfWidth) return Math.min(0.5, (ax - CFG.poolHalfWidth) * 0.5);
  return -CFG.poolDepth * (1 - (ax / CFG.poolHalfWidth) ** 4);
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

function smoothstep(lo: number, hi: number, v: number): number {
  const t = clamp((v - lo) / (hi - lo), 0, 1);
  return t * t * (3 - 2 * t);
}

export class Sim {
  phase: Phase = 'title';
  endReason: EndReason = null;
  time: number = CFG.runSeconds;
  clock = 0;
  score = 0;
  /** Food eaten this dive, not yet banked. */
  haul = 0;
  combo = 1;
  tox = 0;
  shocked = false;
  /** 0..1 progress of wriggling out of shock. */
  recover = 0;
  head = { x: 0, y: 0, vx: 0, vy: 0 };
  heading = 0;
  segs: Vec2[] = [];
  foods: Food[] = [];
  /** Things that happened since the caller last cleared this. */
  events: SimEvent[] = [];

  constructor(private rng: () => number = Math.random) {
    this.reset();
  }

  get inBrine(): boolean {
    return this.head.y < 0;
  }

  get depthFrac(): number {
    return clamp(-this.head.y / CFG.poolDepth, 0, 1);
  }

  reset(): void {
    this.endReason = null;
    this.time = CFG.runSeconds;
    this.clock = 0;
    this.score = 0;
    this.haul = 0;
    this.combo = 1;
    this.tox = 0;
    this.shocked = false;
    this.recover = 0;
    this.head = { x: -13, y: 3, vx: 0, vy: 0 };
    this.heading = 0;
    this.segs = [];
    for (let i = 0; i < CFG.segments; i++) {
      this.segs.push({ x: this.head.x - (i + 1) * CFG.spacing, y: this.head.y });
    }
    this.foods = CFG.foodValues.map((value) => {
      const f: Food = { x: 0, y: 0, value, respawn: 0 };
      this.placeFood(f);
      return f;
    });
    this.events = [];
  }

  start(): void {
    this.reset();
    this.phase = 'playing';
  }

  private placeFood(f: Food): void {
    const r = () => this.rng() * 2 - 1;
    if (f.value >= 6) {
      // Pickled on the floor of the bowl.
      f.x = r() * 7;
      f.y = groundY(f.x) + 0.35;
    } else {
      f.x = r() * (CFG.poolHalfWidth - 2);
      const y = f.value >= 3 ? -2.8 - this.rng() * 1.7 : -0.8 - this.rng() * 1.4;
      f.y = Math.max(y, groundY(f.x) + 0.5);
    }
  }

  private end(reason: EndReason): void {
    this.phase = 'over';
    this.endReason = reason;
  }

  step(dt: number, input: Input): void {
    if (this.phase !== 'playing') return;
    this.clock += dt;
    this.time -= dt;
    if (this.time <= 0) {
      this.time = 0;
      this.end('time');
      return;
    }

    const h = this.head;
    const brine = this.inBrine;

    if (brine) {
      this.tox += (CFG.toxBase + CFG.toxDeep * this.depthFrac) * dt;
    } else {
      this.tox -= CFG.toxRecover * dt;
    }
    if (this.tox <= 0) {
      // Fully recovered: the chain of dips is broken.
      this.tox = 0;
      this.combo = 1;
    }
    if (this.tox >= 100) {
      this.tox = 100;
      if (!this.shocked) {
        this.shocked = true;
        this.recover = 0;
        this.events.push({ type: 'shock', lost: this.haul });
        this.haul = 0;
        this.combo = 1;
      }
    }

    let ax = 0;
    let ay = 0;
    if (this.shocked) {
      // No steering. The body goes limp and sinks until the player wriggles free.
      this.recover = Math.max(0, this.recover - CFG.wriggleDecay * dt);
      if (input.wriggle) this.recover += CFG.wriggleGain;
      if (this.recover >= 1) {
        this.shocked = false;
        this.recover = 0;
        this.tox = CFG.recoverTox;
        h.vy = CFG.recoverKick;
        this.events.push({ type: 'recover' });
      } else {
        ay -= CFG.shockSink;
      }
    } else {
      let ix = input.x;
      let iy = input.y;
      const len = Math.hypot(ix, iy);
      if (len > 1) {
        ix /= len;
        iy /= len;
      }
      const impair = smoothstep(CFG.impairFrom, 100, this.tox);
      if (impair > 0) {
        // Steering drifts off to one side and back, and the body twitches.
        const t = this.clock;
        const ang =
          impair * CFG.maxWobble * (Math.sin(t * 7.3) + 0.5 * Math.sin(t * 12.1 + 1.7));
        const c = Math.cos(ang);
        const s = Math.sin(ang);
        [ix, iy] = [ix * c - iy * s, ix * s + iy * c];
        ax += impair * CFG.tremor * Math.sin(t * 23);
        ay += impair * CFG.tremor * Math.cos(t * 19);
      }
      ax += ix * CFG.accel;
      ay += iy * CFG.accel;
      if (brine) ay += CFG.buoyancy;
    }

    const damp = Math.exp(-(brine ? CFG.brineDrag : CFG.drag) * dt);
    h.vx = (h.vx + ax * dt) * damp;
    h.vy = (h.vy + ay * dt) * damp;
    h.x += h.vx * dt;
    h.y += h.vy * dt;

    if (Math.abs(h.x) > CFG.halfWidth) {
      h.x = Math.sign(h.x) * CFG.halfWidth;
      h.vx = 0;
    }
    if (h.y > CFG.top) {
      h.y = CFG.top;
      h.vy = 0;
    }
    const floor = groundY(h.x) + CFG.headRadius;
    if (h.y < floor) {
      h.y = floor;
      if (h.vy < 0) h.vy = 0;
      if (this.shocked) {
        this.end('pickled');
        return;
      }
    }

    const speed = Math.hypot(h.vx, h.vy);
    if (speed > 0.5 && !this.shocked) {
      const target = Math.atan2(h.vy, h.vx);
      const diff = Math.atan2(Math.sin(target - this.heading), Math.cos(target - this.heading));
      this.heading += diff * (1 - Math.exp(-12 * dt));
    }

    this.updateBody(dt);

    for (const f of this.foods) {
      if (f.respawn > 0) {
        f.respawn -= dt;
        if (f.respawn <= 0) {
          f.respawn = 0;
          this.placeFood(f);
        }
      } else if (!this.shocked && Math.hypot(f.x - h.x, f.y - h.y) < CFG.eatRadius) {
        this.haul += f.value;
        f.respawn = CFG.respawnSeconds;
        this.events.push({ type: 'eat', value: f.value });
      }
    }

    if (this.haul > 0 && h.y > CFG.bankHeight) {
      const value = this.haul * this.combo;
      this.score += value;
      this.events.push({ type: 'bank', value, combo: this.combo });
      this.haul = 0;
      this.combo = Math.min(this.combo + 1, CFG.maxCombo);
    }
  }

  /** Each segment trails the one in front; in shock the body winds into a coil. */
  private updateBody(dt: number): void {
    let px = this.head.x;
    let py = this.head.y;
    for (const s of this.segs) {
      const dx = s.x - px;
      const dy = s.y - py;
      const d = Math.hypot(dx, dy) || 1e-6;
      s.x = px + (dx / d) * CFG.spacing;
      s.y = py + (dy / d) * CFG.spacing;
      px = s.x;
      py = s.y;
    }
    if (!this.shocked) return;
    const k = 1 - Math.exp(-5 * dt);
    let cx = this.head.x;
    let cy = this.head.y;
    let ang = this.heading + Math.PI;
    for (const s of this.segs) {
      ang += 0.45;
      cx += Math.cos(ang) * CFG.spacing;
      cy += Math.sin(ang) * CFG.spacing;
      s.x += (cx - s.x) * k;
      s.y += (cy - s.y) * k;
    }
  }
}
