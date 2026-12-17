// Game simulation. No rendering or DOM in here, so it can be unit-tested.
// The world is a side-on slice: x is across the pool, y is up, the brine
// surface is at y = 0 and the brine fills the bowl below it.

import { Body } from './body';
import { Rival } from './rival';
import { CFG, clamp, groundY, smoothstep } from './world';

export { CFG, groundY } from './world';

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
  | { type: 'recover' }
  /** A rival eel got to a carcass first. */
  | { type: 'stolen'; value: number };

export class Sim {
  phase: Phase = 'title';
  endReason: EndReason = null;
  time: number = CFG.runSeconds;
  clock = 0;
  score = 0;
  /** Food eaten this dive, not yet banked. */
  haul = 0;
  /** Carcasses in the haul: each one raises the multiplier when banked. */
  bites = 0;
  combo = 1;
  tox = 0;
  shocked = false;
  /** 0..1 progress of wriggling out of shock. */
  recover = 0;
  /** How long the eel has lain on the floor in shock. */
  private floorTime = 0;
  /** Seconds spent fully recovered; the multiplier survives a short spell of it. */
  clean = 0;
  /** Shocks so far this run. */
  shocks = 0;
  head = { x: 0, y: 0, vx: 0, vy: 0 };
  heading = 0;
  body = new Body(groundY);
  private thrust = 0;
  foods: Food[] = [];
  rivals: Rival[] = [];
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
    this.clean = 0;
    this.shocks = 0;
    this.score = 0;
    this.haul = 0;
    this.bites = 0;
    this.combo = 1;
    this.tox = 0;
    this.shocked = false;
    this.recover = 0;
    this.floorTime = 0;
    this.head = { x: -12, y: 5.5, vx: 0, vy: 0 };
    this.heading = 0;
    this.thrust = 0;
    this.body.reset(this.head.x, this.head.y);
    this.foods = CFG.foodValues.map((value) => {
      const f: Food = { x: 0, y: 0, value, respawn: 0 };
      this.placeFood(f);
      return f;
    });
    this.rivals = CFG.rivalHomes.map((home) => new Rival(this.rng, home));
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

  /** Keep the body alive on the title screen, where nothing else moves. */
  idle(dt: number): void {
    if (this.phase === 'title') this.updateBody(dt);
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
      // Fully recovered: the chain of dips breaks unless the eel dives again soon.
      this.tox = 0;
      this.clean += dt;
      if (this.clean > CFG.comboGrace) this.combo = 1;
    } else {
      this.clean = 0;
    }
    if (this.tox >= 100) {
      this.tox = 100;
      if (!this.shocked) {
        this.shocked = true;
        this.shocks++;
        this.recover = 0;
        this.floorTime = 0;
        this.events.push({ type: 'shock', lost: this.haul });
        this.haul = 0;
        this.bites = 0;
        this.combo = 1;
      }
    }

    let ax = 0;
    let ay = 0;
    this.thrust = this.shocked ? 0 : Math.min(1, Math.hypot(input.x, input.y));
    if (this.shocked) {
      // No steering. The body goes limp and sinks until the player wriggles free.
      this.recover = Math.max(0, this.recover - CFG.wriggleDecay * dt);
      // Every shock leaves the eel weaker: the first is counted, so it costs nothing extra.
      if (input.wriggle) this.recover += CFG.wriggleGain * CFG.shockFatigue ** (this.shocks - 1);
      if (this.recover >= 1) {
        this.shocked = false;
        this.recover = 0;
        this.floorTime = 0;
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
        // Settling on the bottom is fatal, but not instantly: there is a
        // moment to wriggle free first.
        this.floorTime += dt;
        if (this.floorTime > CFG.floorGrace) {
          this.end('pickled');
          return;
        }
      }
    }

    const speed = Math.hypot(h.vx, h.vy);
    if (speed > 0.5 && !this.shocked) {
      const target = Math.atan2(h.vy, h.vx);
      const diff = Math.atan2(Math.sin(target - this.heading), Math.cos(target - this.heading));
      this.heading += diff * (1 - Math.exp(-12 * dt));
    }

    this.updateBody(dt);

    for (const rival of this.rivals) {
      const claimed = this.rivals.filter((r) => r !== rival).map((r) => r.target);
      const eaten = rival.step(dt, this.foods, claimed);
      if (eaten) this.events.push({ type: 'stolen', value: eaten.value });
    }

    for (const f of this.foods) {
      if (f.respawn > 0) {
        f.respawn -= dt;
        if (f.respawn <= 0) {
          f.respawn = 0;
          this.placeFood(f);
        }
      } else if (!this.shocked && Math.hypot(f.x - h.x, f.y - h.y) < CFG.eatRadius) {
        this.haul += f.value;
        this.bites++;
        f.respawn = CFG.respawnSeconds;
        this.events.push({ type: 'eat', value: f.value });
      }
    }

    if (this.haul > 0 && h.y > CFG.bankHeight) {
      const value = this.haul * this.combo;
      this.score += value;
      this.events.push({ type: 'bank', value, combo: this.combo });
      this.combo = Math.min(this.combo + this.bites, CFG.maxCombo);
      this.haul = 0;
      this.bites = 0;
    }
  }

  private updateBody(dt: number): void {
    const h = this.head;
    this.body.update(dt, {
      x: h.x,
      y: h.y,
      heading: this.heading,
      speed: Math.hypot(h.vx, h.vy),
      thrust: this.thrust,
      shocked: this.shocked,
      recover: this.recover,
      stress: smoothstep(CFG.impairFrom, 100, this.tox),
    });
  }
}
