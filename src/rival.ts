// Other eels working the same pool. They loiter in clear water, dive for a
// carcass, and come back up. They are cautious, but not always cautious
// enough, and can be seen going into shock themselves.

import { Body } from './body';
import type { Food } from './sim';
import { CFG, clamp, groundY } from './world';

export type RivalMode = 'loiter' | 'dive' | 'return' | 'shock';

const ACCEL = 21;
/** A rival turns back for clear water once it is this poisoned. */
const ABORT_TOX = 86;

export class Rival {
  head = { x: 0, y: 0, vx: 0, vy: 0 };
  heading = 0;
  body = new Body(groundY);
  tox = 0;
  mode: RivalMode = 'loiter';
  /** The carcass this rival is going for, if any. */
  target: Food | null = null;
  private timer = 0;
  private goal = { x: 0, y: 0 };

  constructor(
    private rng: () => number,
    private home: number,
  ) {
    this.head.x = home + (rng() - 0.5) * 4;
    this.head.y = 3 + rng() * 2;
    this.heading = home < 0 ? 0 : Math.PI;
    this.body.reset(this.head.x, this.head.y);
    this.timer = 3 + rng() * 5;
    this.wander();
  }

  get shocked(): boolean {
    return this.mode === 'shock';
  }

  private wander(): void {
    this.goal.x = clamp(this.home + (this.rng() - 0.5) * 12, -10, 10);
    this.goal.y = 1.6 + this.rng() * 3.2;
  }

  /** Pick something to eat, favouring the safer, shallower carcasses. */
  private choose(foods: Food[], claimed: (Food | null)[]): Food | null {
    const open = foods.filter((f) => f.respawn <= 0 && !claimed.includes(f));
    const weight = (f: Food) => (f.value >= 6 ? 1 : f.value >= 3 ? 2 : 3);
    let pick = this.rng() * open.reduce((sum, f) => sum + weight(f), 0);
    for (const f of open) {
      pick -= weight(f);
      if (pick <= 0) return f;
    }
    return null;
  }

  /** Advance one step. Returns the carcass eaten this step, if any. */
  step(dt: number, foods: Food[], claimed: (Food | null)[]): Food | null {
    const h = this.head;
    const brine = h.y < 0;
    const depth = clamp(-h.y / CFG.poolDepth, 0, 1);
    this.tox = clamp(
      this.tox + (brine ? CFG.toxBase + CFG.toxDeep * depth : -CFG.toxRecover) * dt,
      0,
      100,
    );
    if (this.tox >= 100 && this.mode !== 'shock') {
      this.mode = 'shock';
      this.target = null;
      this.timer = 2.4 + this.rng() * 1.6;
    }

    let eaten: Food | null = null;
    let thrust = 1;
    if (this.mode === 'loiter') {
      this.timer -= dt;
      thrust = 0.45;
      if (Math.hypot(this.goal.x - h.x, this.goal.y - h.y) < 0.8) this.wander();
      if (this.timer <= 0 && this.tox < 15) {
        this.target = this.choose(foods, claimed);
        if (this.target) this.mode = 'dive';
        else this.timer = 1;
      }
    } else if (this.mode === 'dive') {
      const t = this.target;
      if (!t || t.respawn > 0 || this.tox > ABORT_TOX) {
        this.mode = 'return';
      } else {
        this.goal.x = t.x;
        this.goal.y = t.y;
        if (Math.hypot(t.x - h.x, t.y - h.y) < CFG.eatRadius) {
          t.respawn = CFG.respawnSeconds;
          eaten = t;
          this.mode = 'return';
        }
      }
      if (this.mode === 'return') {
        this.target = null;
        this.goal.x = clamp(h.x * 0.7 + this.home * 0.3, -10, 10);
        this.goal.y = 2.5;
      }
    } else if (this.mode === 'return') {
      if (h.y > 1) {
        this.mode = 'loiter';
        this.timer = 3 + this.rng() * 5;
        this.wander();
      }
    } else {
      // In shock: limp and sinking until it comes round by itself.
      this.timer -= dt;
      thrust = 0;
      if (this.timer <= 0) {
        this.mode = 'return';
        this.tox = CFG.recoverTox;
        h.vy = CFG.recoverKick;
        this.goal.x = clamp(h.x * 0.7 + this.home * 0.3, -10, 10);
        this.goal.y = 2.5;
      }
    }

    let ax = 0;
    let ay = 0;
    if (this.mode === 'shock') {
      ay = -CFG.shockSink;
    } else {
      const dx = this.goal.x - h.x;
      const dy = this.goal.y - h.y;
      const d = Math.hypot(dx, dy) || 1;
      ax = (dx / d) * ACCEL * thrust;
      ay = (dy / d) * ACCEL * thrust + (brine ? CFG.buoyancy : 0);
    }
    const damp = Math.exp(-(brine ? CFG.brineDrag : CFG.drag) * dt);
    h.vx = (h.vx + ax * dt) * damp;
    h.vy = (h.vy + ay * dt) * damp;
    h.x = clamp(h.x + h.vx * dt, -CFG.halfWidth, CFG.halfWidth);
    h.y = Math.min(CFG.top, h.y + h.vy * dt);
    const floor = groundY(h.x) + CFG.headRadius;
    if (h.y < floor) {
      h.y = floor;
      h.vy = Math.max(0, h.vy);
    }

    const speed = Math.hypot(h.vx, h.vy);
    if (speed > 0.5 && this.mode !== 'shock') {
      const want = Math.atan2(h.vy, h.vx);
      const diff = Math.atan2(Math.sin(want - this.heading), Math.cos(want - this.heading));
      this.heading += diff * (1 - Math.exp(-8 * dt));
    }
    this.body.update(dt, {
      x: h.x,
      y: h.y,
      heading: this.heading,
      speed,
      thrust,
      shocked: this.mode === 'shock',
      recover: 0,
      stress: clamp((this.tox - CFG.impairFrom) / (100 - CFG.impairFrom), 0, 1),
    });
    return eaten;
  }
}
