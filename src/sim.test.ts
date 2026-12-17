import { describe, expect, it } from 'vitest';
import { BODY } from './body';
import { CFG, Sim, groundY, type Input } from './sim';

const DT = 1 / 120;
const idle: Input = { x: 0, y: 0, wriggle: false };
const down: Input = { x: 0, y: -1, wriggle: false };
const up: Input = { x: 0, y: 1, wriggle: false };

function seeded(): () => number {
  let s = 1;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

function playing(): Sim {
  const sim = new Sim(seeded());
  sim.start();
  sim.foods.forEach((f) => (f.respawn = 1e9)); // keep food out of the way
  return sim;
}

function run(sim: Sim, seconds: number, input: Input): void {
  for (let i = 0; i < seconds / DT; i++) sim.step(DT, input);
}

function putInBrine(sim: Sim, depth: number): void {
  sim.head.x = 0;
  sim.head.y = -depth;
  sim.head.vx = sim.head.vy = 0;
}

describe('brine', () => {
  it('poisons the eel faster the deeper it is', () => {
    const shallow = playing();
    putInBrine(shallow, 0.5);
    shallow.step(DT, idle);
    const deep = playing();
    putInBrine(deep, 6);
    deep.step(DT, idle);
    expect(shallow.tox).toBeGreaterThan(0);
    expect(deep.tox).toBeGreaterThan(shallow.tox * 1.5);
  });

  it('floats an idle eel back out, and clear water cures it', () => {
    const sim = playing();
    putInBrine(sim, 2);
    run(sim, 4, idle);
    expect(sim.head.y).toBeGreaterThan(-0.5);
    sim.head.y = 3;
    sim.tox = 40;
    run(sim, 3, idle);
    expect(sim.tox).toBe(0);
  });

  it('keeps the eel above the floor of the bowl', () => {
    const sim = playing();
    putInBrine(sim, 3);
    run(sim, 1.5, down);
    expect(sim.head.y).toBeGreaterThanOrEqual(groundY(0) + CFG.headRadius - 1e-9);
  });
});

describe('scoring', () => {
  it('banks the haul on leaving the brine and grows the multiplier', () => {
    const sim = playing();
    putInBrine(sim, 1);
    Object.assign(sim.foods[0], { x: 0, y: -1, respawn: 0, value: 3 });
    sim.step(DT, idle);
    expect(sim.haul).toBe(3);
    expect(sim.score).toBe(0);
    for (let i = 0; i < 240 && sim.score === 0; i++) sim.step(DT, up);
    expect(sim.score).toBe(3);
    expect(sim.haul).toBe(0);
    expect(sim.combo).toBe(2);
  });

  it('raises the multiplier once for every carcass in the haul', () => {
    const sim = playing();
    putInBrine(sim, 1);
    Object.assign(sim.foods[0], { x: 0, y: -1, respawn: 0, value: 3 });
    Object.assign(sim.foods[1], { x: 0.2, y: -1, respawn: 0, value: 1 });
    sim.step(DT, idle);
    expect(sim.haul).toBe(4);
    for (let i = 0; i < 240 && sim.score === 0; i++) sim.step(DT, up);
    expect(sim.score).toBe(4);
    expect(sim.combo).toBe(3);
  });

  it('keeps the multiplier through a short spell at zero toxicity, then resets it', () => {
    const sim = playing();
    sim.combo = 4;
    sim.tox = 5;
    run(sim, 1, idle);
    expect(sim.tox).toBe(0);
    expect(sim.combo).toBe(4);
    run(sim, 1.5, idle);
    expect(sim.combo).toBe(1);
  });
});

describe('toxic shock', () => {
  function shocked(depth: number): Sim {
    const sim = playing();
    putInBrine(sim, depth);
    sim.haul = 9;
    sim.tox = 99.95;
    sim.step(DT, idle);
    return sim;
  }

  it('drops the haul and the multiplier', () => {
    const sim = shocked(1);
    expect(sim.shocked).toBe(true);
    expect(sim.haul).toBe(0);
    expect(sim.combo).toBe(1);
  });

  it('ignores steering and sinks to a pickled end', () => {
    const sim = shocked(1);
    run(sim, 15, up);
    expect(sim.phase).toBe('over');
    expect(sim.endReason).toBe('pickled');
  });

  it('gives a moment on the pool floor before the run ends', () => {
    const sim = shocked(6.7);
    run(sim, CFG.floorGrace * 0.6, idle);
    expect(sim.phase).toBe('playing');
    for (let i = 0; i < 12 && sim.shocked; i++) {
      sim.step(DT, { x: 0, y: 0, wriggle: true });
      run(sim, 0.03, idle);
    }
    expect(sim.shocked).toBe(false);
    expect(sim.phase).toBe('playing');
  });

  it('lets the player wriggle free', () => {
    const sim = shocked(1);
    for (let i = 0; i < 12 && sim.shocked; i++) {
      sim.step(DT, { x: 0, y: 0, wriggle: true });
      run(sim, 0.1, idle);
    }
    expect(sim.shocked).toBe(false);
    expect(sim.tox).toBeLessThan(100);
    expect(sim.phase).toBe('playing');
  });

  it('takes more wriggling to escape each later shock', () => {
    const presses = (earlier: number): number => {
      const sim = playing();
      sim.shocks = earlier;
      putInBrine(sim, 1);
      sim.tox = 99.95;
      sim.step(DT, idle);
      let n = 0;
      while (sim.shocked && n < 100) {
        sim.step(DT, { x: 0, y: 0, wriggle: true });
        n++;
      }
      return n;
    };
    expect(presses(2)).toBeGreaterThan(presses(0));
  });
});

describe('run', () => {
  it('ends when the clock runs out', () => {
    const sim = playing();
    run(sim, CFG.runSeconds + 1, idle);
    expect(sim.phase).toBe('over');
    expect(sim.endReason).toBe('time');
  });
});

describe('body', () => {
  const links = (sim: Sim) =>
    sim.body.spine.slice(1).map((p, i) => {
      const q = sim.body.spine[i];
      return Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);
    });
  const spread = (sim: Sim) =>
    Math.max(...sim.body.spine.map((p) => Math.hypot(p.x - sim.head.x, p.y - sim.head.y, p.z)));

  it('keeps its length and stays above the seafloor while swimming', () => {
    const sim = playing();
    run(sim, 2, { x: 1, y: -0.4, wriggle: false });
    run(sim, 2, { x: -1, y: -1, wriggle: false });
    for (const d of links(sim)) expect(d).toBeCloseTo(BODY.length / (BODY.points - 1), 2);
    for (const p of sim.body.spine) expect(p.y).toBeGreaterThanOrEqual(groundY(p.x));
    for (const p of sim.body.spine) expect(Math.abs(p.z)).toBeLessThan(0.01);
  });

  it('ties into a tight knot in shock and comes undone afterwards', () => {
    const sim = playing();
    run(sim, 1.5, { x: 1, y: 0, wriggle: false });
    expect(spread(sim)).toBeGreaterThan(BODY.length * 0.8);
    putInBrine(sim, 1);
    sim.tox = 99.95;
    run(sim, 1.5, idle);
    expect(sim.shocked).toBe(true);
    expect(spread(sim)).toBeLessThan(BODY.length * 0.3);
    // A real knot uses depth, not just a flat coil.
    expect(Math.max(...sim.body.spine.map((p) => Math.abs(p.z)))).toBeGreaterThan(0.2);
    while (sim.shocked) {
      sim.step(DT, { x: 0, y: 0, wriggle: true });
      run(sim, 0.05, idle);
    }
    run(sim, 2.5, up);
    expect(spread(sim)).toBeGreaterThan(BODY.length * 0.8);
  });
});

describe('rivals', () => {
  it('dive for carcasses, eat some, and always make it back to clear water', () => {
    const sim = new Sim(seeded());
    sim.start();
    const stolen: number[] = [];
    let shocks = 0;
    let wasShocked = false;
    for (let i = 0; i < 70 / DT; i++) {
      sim.step(DT, idle);
      for (const e of sim.events) if (e.type === 'stolen') stolen.push(e.value);
      sim.events.length = 0;
      const now = sim.rivals.some((r) => r.shocked);
      if (now && !wasShocked) shocks++;
      wasShocked = now;
      for (const r of sim.rivals) {
        expect(r.head.y).toBeGreaterThanOrEqual(groundY(r.head.x));
        expect(Math.abs(r.head.x)).toBeLessThanOrEqual(CFG.halfWidth);
      }
    }
    expect(stolen.length).toBeGreaterThan(4);
    // They are cautious: shock is the exception, not the routine.
    expect(shocks).toBeLessThan(stolen.length);
    // Left alone at the end, nobody stays stuck in the brine.
    sim.time = 1e9;
    sim.foods.forEach((f) => (f.respawn = 1e9));
    run(sim, 12, idle);
    for (const r of sim.rivals) expect(r.head.y).toBeGreaterThan(0);
  });

  it('never go for the same carcass at once', () => {
    const sim = new Sim(seeded());
    sim.start();
    for (let i = 0; i < 60 / DT; i++) {
      sim.step(DT, idle);
      const [a, b] = sim.rivals;
      if (a.target) expect(a.target).not.toBe(b.target);
    }
  });
});
