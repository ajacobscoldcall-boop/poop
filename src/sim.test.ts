import { describe, expect, it } from 'vitest';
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
    expect(deep.tox).toBeGreaterThan(shallow.tox * 2);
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

  it('resets the multiplier once toxicity reaches zero', () => {
    const sim = playing();
    sim.combo = 4;
    sim.tox = 5;
    run(sim, 1, idle);
    expect(sim.combo).toBe(1);
  });
});

describe('toxic shock', () => {
  function shocked(depth: number): Sim {
    const sim = playing();
    putInBrine(sim, depth);
    sim.haul = 9;
    sim.tox = 99.9;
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
});

describe('run', () => {
  it('ends when the clock runs out', () => {
    const sim = playing();
    run(sim, CFG.runSeconds + 1, idle);
    expect(sim.phase).toBe('over');
    expect(sim.endReason).toBe('time');
  });
});
