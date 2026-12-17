// The shape of the world and the numbers that tune the game.

export const CFG = {
  halfWidth: 16,
  top: 9,
  poolHalfWidth: 11,
  poolDepth: 7,
  runSeconds: 75,

  headRadius: 0.24,

  accel: 28,
  drag: 4,
  brineDrag: 5.5,
  /** Brine is far denser than seawater, so it pushes the eel back up. */
  buoyancy: 6,

  /** Toxicity per second at the surface of the brine, and extra at the bottom. */
  toxBase: 10,
  toxDeep: 13,
  toxRecover: 22,
  /** Steering starts to go wrong above this toxicity. */
  impairFrom: 50,
  maxWobble: 0.9,
  tremor: 9,

  wriggleGain: 0.13,
  wriggleDecay: 0.18,
  /** Each earlier shock in a run multiplies what a wriggle is worth by this. */
  shockFatigue: 0.8,
  shockSink: 8,
  /** Seconds an eel in shock can lie on the pool floor before it is pickled. */
  floorGrace: 2,
  recoverTox: 60,
  recoverKick: 6,

  eatRadius: 0.9,
  respawnSeconds: 4,
  bankHeight: 0.4,
  /** Seconds at zero toxicity before the multiplier resets. */
  comboGrace: 1.5,
  maxCombo: 8,
  /** Value of each food slot; higher values sit deeper. */
  foodValues: [1, 1, 1, 3, 3, 6, 6],
  /** Where each rival eel loiters, as an x position above the pool. */
  rivalHomes: [-6, 7],
} as const;

/** Height of the seafloor at x: a flat-bottomed bowl with a low shore either side. */
export function groundY(x: number): number {
  const ax = Math.abs(x);
  if (ax >= CFG.poolHalfWidth) return Math.min(0.5, (ax - CFG.poolHalfWidth) * 0.5);
  return -CFG.poolDepth * (1 - (ax / CFG.poolHalfWidth) ** 4);
}

export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export function smoothstep(lo: number, hi: number, v: number): number {
  const t = clamp((v - lo) / (hi - lo), 0, 1);
  return t * t * (3 - 2 * t);
}
