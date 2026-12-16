// The eel's body: a chain of points trailing the head, in 3D so that it can
// tie itself into a real knot during toxic shock. No rendering in here.

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface BodyDrive {
  /** Head position on the swim plane. */
  x: number;
  y: number;
  heading: number;
  speed: number;
  /** How hard the player is steering, 0..1. */
  thrust: number;
  shocked: boolean;
  /** 0..1 progress of wriggling free; loosens the knot. */
  recover: number;
  /** 0..1: how badly poisoned. A poisoned eel twitches as it swims. */
  stress?: number;
}

export const BODY = {
  points: 48,
  length: 6.6,
  /** Largest bend between neighbouring links, in radians, so the body never kinks. */
  maxBend: 0.3,
  /** Tail swing at full effort, in world units. */
  waveAmp: 0.36,
  /** Number of waves along the body. Eels carry more than one. */
  waves: 1.6,
  /** How far the body rolls to show its flank when swimming level. */
  roll: 0.6,
  /** Clearance kept between the spine and the seafloor. */
  floorGap: 0.12,
} as const;

const SPACING = BODY.length / (BODY.points - 1);

/**
 * An open trefoil (an overhand knot), as points one link apart starting at
 * the origin. The body is pulled onto this shape when the eel goes into shock.
 */
function knotShape(): Vec3[] {
  const raw: Vec3[] = [];
  const samples = 2000;
  for (let i = 0; i <= samples; i++) {
    const t = 0.35 + (i / samples) * Math.PI * 2 * 0.93;
    raw.push({
      x: Math.sin(t) + 2 * Math.sin(2 * t),
      y: Math.cos(t) - 2 * Math.cos(2 * t),
      // Exaggerated depth keeps the strands from passing through each other.
      z: -1.7 * Math.sin(3 * t),
    });
  }
  const cum = [0];
  for (let i = 1; i < raw.length; i++) {
    const a = raw[i - 1];
    const b = raw[i];
    cum.push(cum[i - 1] + Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z));
  }
  const scale = BODY.length / cum[cum.length - 1];
  const out: Vec3[] = [];
  let j = 0;
  for (let i = 0; i < BODY.points; i++) {
    const want = (i * SPACING) / scale;
    while (j < cum.length - 2 && cum[j + 1] < want) j++;
    const f = (want - cum[j]) / (cum[j + 1] - cum[j] || 1);
    const a = raw[j];
    const b = raw[Math.min(j + 1, raw.length - 1)];
    out.push({
      x: (a.x + (b.x - a.x) * f) * scale,
      y: (a.y + (b.y - a.y) * f) * scale,
      z: (a.z + (b.z - a.z) * f) * scale,
    });
  }
  const o = { ...out[0] };
  for (const p of out) {
    p.x -= o.x;
    p.y -= o.y;
    p.z -= o.z;
  }
  return out;
}

const KNOT = knotShape();

export class Body {
  /** The chain itself: evenly spaced, before the swimming wave is added. */
  spine: Vec3[] = [];
  /** The body's centreline as it should be drawn, swimming wave included. */
  centre: Vec3[] = [];
  /** Roll about the body's length; positive shows the left flank to the camera. */
  roll = 0;
  /** 0 = swimming freely, 1 = fully knotted. */
  knot = 0;
  private phase = 0;
  private effort = 0;
  private tumble = 0;
  /** 0..1: how much of the swimming wave is allowed. Returns slowly after a knot. */
  private swim = 1;
  private stress = 0;

  constructor(private floor: (x: number) => number) {
    this.reset(0, 0);
  }

  reset(x: number, y: number): void {
    this.spine = [];
    this.centre = [];
    for (let i = 0; i < BODY.points; i++) {
      this.spine.push({ x: x - i * SPACING, y, z: 0 });
      this.centre.push({ x: x - i * SPACING, y, z: 0 });
    }
    this.roll = BODY.roll;
    this.knot = 0;
    this.phase = 0;
    this.effort = 0;
    this.tumble = 0;
    this.swim = 1;
  }

  update(dt: number, d: BodyDrive): void {
    const ease = (rate: number) => 1 - Math.exp(-rate * dt);

    const wantEffort = d.shocked ? 0 : Math.min(1, (d.speed / 6) * 0.7 + d.thrust * 0.3);
    this.effort += (wantEffort - this.effort) * ease(4);
    this.phase += dt * (2.2 + 10 * this.effort);
    this.roll += (BODY.roll * Math.cos(d.heading) - this.roll) * ease(3);
    const wantKnot = d.shocked ? 1 - 0.5 * d.recover : 0;
    this.knot += (wantKnot - this.knot) * ease(d.shocked ? 3 : 6);
    // Waving a body that is still coiled crumples it, so let it straighten out first.
    this.swim = d.shocked ? 0 : this.swim + (1 - this.swim) * ease(1.3);

    this.stress = d.stress ?? 0;
    this.follow(dt, d);
    if (this.knot > 0.001) this.tie(dt, d);
    this.addWave();
  }

  /** Drag the chain behind the head, keeping the links one spacing apart. */
  private follow(dt: number, d: BodyDrive): void {
    const s = this.spine;
    s[0].x = d.x;
    s[0].y = d.y;
    s[0].z = 0;
    // A knotted body has to bend tightly; a swimming one must not kink.
    const maxBend = BODY.maxBend + (Math.PI - BODY.maxBend) * this.knot;
    const flatten = d.shocked ? 1 : Math.exp(-2 * dt);
    let pdx = Math.cos(d.heading + Math.PI);
    let pdy = Math.sin(d.heading + Math.PI);
    let pdz = 0;
    for (let i = 1; i < s.length; i++) {
      const a = s[i - 1];
      const b = s[i];
      b.z *= flatten; // back onto the swim plane once free
      let dx = b.x - a.x;
      let dy = b.y - a.y;
      let dz = b.z - a.z;
      let len = Math.hypot(dx, dy, dz) || 1e-6;
      dx /= len;
      dy /= len;
      dz /= len;
      if (i > 1) {
        const cos = Math.max(-1, Math.min(1, dx * pdx + dy * pdy + dz * pdz));
        const ang = Math.acos(cos);
        if (ang > maxBend) {
          // Swing the link back towards the previous one until the bend is allowed.
          const f = maxBend / ang;
          const sinA = Math.sin(ang) || 1e-6;
          const w0 = Math.sin((1 - f) * ang) / sinA;
          const w1 = Math.sin(f * ang) / sinA;
          dx = pdx * w0 + dx * w1;
          dy = pdy * w0 + dy * w1;
          dz = pdz * w0 + dz * w1;
          len = Math.hypot(dx, dy, dz) || 1e-6;
          dx /= len;
          dy /= len;
          dz /= len;
        }
      }
      b.x = a.x + dx * SPACING;
      b.y = a.y + dy * SPACING;
      b.z = a.z + dz * SPACING;
      const min = this.floor(b.x) + BODY.floorGap;
      if (b.y < min) b.y = min;
      pdx = dx;
      pdy = dy;
      pdz = dz;
    }
  }

  /** Pull the body onto the knot, which tumbles slowly and loosens as the player wriggles. */
  private tie(dt: number, d: BodyDrive): void {
    this.tumble += dt * 0.6;
    const spasm = 0.05 * Math.sin(this.phase * 5);
    const size = 1 + 0.6 * d.recover + spasm;
    const spin = d.heading + this.tumble;
    const cs = Math.cos(spin);
    const sn = Math.sin(spin);
    const ct = Math.cos(0.55);
    const st = Math.sin(0.55);
    const k = (1 - Math.exp(-8 * dt)) * this.knot;
    const head = this.spine[0];
    for (let i = 1; i < this.spine.length; i++) {
      const q = KNOT[i];
      // Spin about the view axis, then tip the knot so its depth shows.
      const x = (q.x * cs - q.y * sn) * size;
      const y0 = (q.x * sn + q.y * cs) * size;
      const z0 = q.z * size;
      const y = y0 * ct - z0 * st;
      const z = y0 * st + z0 * ct;
      const p = this.spine[i];
      p.x += (head.x + x - p.x) * k;
      p.y += (head.y + y - p.y) * k;
      p.z += (z - p.z) * k;
      const min = this.floor(p.x) + BODY.floorGap;
      if (p.y < min) p.y = min;
    }
  }

  /**
   * Eels swim by passing a wave down the body that grows towards the tail.
   * It is laid over the chain rather than simulated, so it stays stable.
   */
  private addWave(): void {
    const s = this.spine;
    const n = s.length;
    const amp = BODY.waveAmp * (0.3 + 0.7 * this.effort) * this.swim ** 2;
    const cr = Math.cos(this.roll);
    const sr = Math.sin(this.roll);
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      const a = s[Math.max(0, i - 1)];
      const b = s[Math.min(n - 1, i + 1)];
      // Tangent runs head to tail; the wave pushes sideways across it.
      const tx = a.x - b.x;
      const ty = a.y - b.y;
      const tl = Math.hypot(tx, ty) || 1;
      const twitch = this.stress * this.swim * 0.06 * t * Math.sin(this.phase * 5.1 + i * 0.45) * Math.sin(this.phase * 1.7);
      const off =
        amp * (0.1 + 0.9 * t ** 1.6) * Math.sin(this.phase - Math.PI * 2 * BODY.waves * t) + twitch;
      const c = this.centre[i];
      c.x = s[i].x + (-ty / tl) * cr * off;
      c.y = s[i].y + (tx / tl) * cr * off;
      c.z = s[i].z - sr * off;
    }
  }
}
