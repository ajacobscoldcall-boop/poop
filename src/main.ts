import { Sound } from './audio';
import { Renderer } from './render';
import { CFG, Sim, groundY, type Input } from './sim';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const sim = new Sim();
const renderer = new Renderer($<HTMLCanvasElement>('view'));
const sound = new Sound();
// Handy for poking at the game from the browser console.
Object.assign(window, { sim, view: renderer });

const BEST_KEY = 'brine-pool-best';
let best = 0;
try {
  best = Number(localStorage.getItem(BEST_KEY)) || 0;
} catch {
  // Storage can be unavailable (private mode, sandboxed frames); play without it.
}

// ---- input ---------------------------------------------------------------

const keys = new Set<string>();
/** Wriggle presses not yet fed to the game. Counted, so fast mashing is never lost. */
let wrigglePresses = 0;
let pointer: { x: number; y: number } | null = null;

let overAt: number | null = null;

function press(): void {
  sound.start(); // browsers only allow sound to begin from a key press or click
  if (sim.phase === 'playing') {
    wrigglePresses++;
    if (sim.shocked) sound.cue('wriggle', sim.recover);
  }
  // Mashing through a shock must not skip straight past the game-over screen.
  else if (overAt === null || performance.now() - overAt > 900) sim.start();
}

window.addEventListener('keydown', (e) => {
  if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
  if (e.repeat) return;
  keys.add(e.code);
  if (e.code === 'Space' || e.code === 'Enter') press();
  if (e.code === 'KeyM') pop(sound.toggleMute() ? 'Sound off' : 'Sound on', 'good');
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => keys.clear());

window.addEventListener('pointerdown', (e) => {
  pointer = { x: e.clientX, y: e.clientY };
  press();
});
window.addEventListener('pointermove', (e) => {
  if (pointer) pointer = { x: e.clientX, y: e.clientY };
});
window.addEventListener('pointerup', () => (pointer = null));
window.addEventListener('pointercancel', () => (pointer = null));
window.addEventListener('resize', () => renderer.resize());
document.addEventListener('visibilitychange', () => sound.setActive(!document.hidden));

function readInput(): Input {
  const down = (...codes: string[]) => codes.some((c) => keys.has(c));
  let x = (down('ArrowRight', 'KeyD') ? 1 : 0) - (down('ArrowLeft', 'KeyA') ? 1 : 0);
  let y = (down('ArrowUp', 'KeyW') ? 1 : 0) - (down('ArrowDown', 'KeyS') ? 1 : 0);
  if (pointer && x === 0 && y === 0) {
    // Holding the mouse or a finger down steers the eel towards it.
    const head = renderer.project(sim.head.x, sim.head.y);
    const dx = pointer.x - head.x;
    const dy = head.y - pointer.y;
    const d = Math.hypot(dx, dy);
    if (d > 12) {
      x = dx / d;
      y = dy / d;
    }
  }
  return { x, y, wriggle: false };
}

// ---- HUD -----------------------------------------------------------------

const hud = {
  score: $('score'),
  haul: $('haul'),
  combo: $('combo'),
  time: $('time'),
  clock: $('tele-clock'),
  depth: $('tele-depth'),
  alt: $('tele-alt'),
  hdg: $('tele-hdg'),
  sal: $('tele-sal'),
  temp: $('tele-temp'),
  toxFill: $('tox-fill'),
  tox: $('tox'),
  message: $('message'),
  pop: $('pop'),
};

function pop(text: string, cls: string): void {
  hud.pop.textContent = text;
  hud.pop.className = '';
  void hud.pop.offsetWidth; // restart the animation
  hud.pop.className = `show ${cls}`;
}

let wasInBrine = false;

/** What happened this run, for the summary at the end. */
const run = { dives: 0, carcasses: 0, peak: 1, shocks: 0, stolen: 0, newBest: false };

function handleEvents(): void {
  for (const e of sim.events) {
    if (e.type === 'bank') {
      pop(`+${e.value}${e.combo > 1 ? `  (×${e.combo})` : ''}`, 'good');
      sound.cue('bank', e.combo);
      run.dives++;
      run.peak = Math.max(run.peak, sim.combo);
    } else if (e.type === 'shock') {
      pop(e.lost > 0 ? `SHOCK  −${e.lost} haul lost` : 'SHOCK', 'bad');
      sound.cue('shock');
      run.shocks++;
      renderer.kick(0.35);
    } else if (e.type === 'recover') {
      pop('Free! Get out!', 'good');
      sound.cue('recover');
    } else if (e.type === 'eat') {
      sound.cue('eat');
      run.carcasses++;
      renderer.kick(0.04);
    } else if (e.type === 'stolen') {
      if (e.value >= 3) pop(`A rival took the ${e.value >= 6 ? 'crab' : 'fish'}`, 'bad');
      sound.cue('stolen');
      run.stolen++;
    }
  }
  sim.events.length = 0;
  // Crossing the surface, either way, makes a splash.
  const inBrine = sim.phase === 'playing' && sim.inBrine;
  if (inBrine !== wasInBrine && sim.phase === 'playing') sound.cue('splash');
  wasInBrine = inBrine;
  if (sim.phase === 'over' && overAt === null) {
    overAt = performance.now();
    sound.cue(sim.endReason === 'pickled' ? 'pickled' : 'timeup');
  }
  if (sim.phase === 'playing') {
    if (overAt !== null) Object.assign(run, { dives: 0, carcasses: 0, peak: 1, shocks: 0, stolen: 0, newBest: false });
    overAt = null;
  }
  if (sim.phase === 'over' && sim.score > best) {
    best = sim.score;
    run.newBest = true;
    try {
      localStorage.setItem(BEST_KEY, String(best));
    } catch {
      // Best score just won't persist.
    }
  }
}

/** Metres per world unit: the eel is a little under a metre long. */
const METRES = 0.12;
const SURFACE_DEPTH = 1021.4;

/** Readouts as an ROV would show them, taken at the eel's head. */
function drawTelemetry(): void {
  const { x, y } = sim.head;
  // Salt and heat jump across the interface, then keep rising towards the floor.
  const inBrine = Math.max(0, Math.min(1, -y / 0.5));
  const salinity = 35 + inBrine * (180 + 65 * sim.depthFrac);
  const temperature = 4.4 + inBrine * (11.5 + 3.2 * sim.depthFrac);
  hud.clock.textContent = new Date().toISOString().slice(0, 19).replace('T', ' ') + ' UTC';
  hud.depth.textContent = `${(SURFACE_DEPTH - y * METRES).toFixed(2)} m`;
  hud.alt.textContent = `${Math.max(0, (y - groundY(x)) * METRES).toFixed(2)} m`;
  hud.hdg.textContent = `${(((274 + x * 0.9) % 360) + 360) % 360 | 0}°`.padStart(4, '0');
  hud.sal.textContent = `${salinity.toFixed(0)} psu`;
  hud.temp.textContent = `${temperature.toFixed(1)} °C`;
}

function drawHud(): void {
  hud.score.textContent = String(sim.score);
  hud.haul.textContent = String(sim.haul);
  hud.combo.textContent = `×${sim.combo}`;
  // The multiplier blinks while it is about to reset.
  hud.combo.classList.toggle('fading', sim.phase === 'playing' && sim.combo > 1 && sim.clean > 0);
  hud.time.textContent = sim.time.toFixed(0);
  drawTelemetry();
  hud.toxFill.style.width = `${sim.tox}%`;
  hud.tox.classList.toggle('warn', sim.tox >= CFG.impairFrom);
  hud.tox.classList.toggle('shock', sim.shocked);

  let html = '';
  if (sim.phase === 'title') {
    html =
      `<h1>BRINE POOL</h1>` +
      `<p>Dive into the brine, eat, and get back out to bank it.<br>` +
      `Deeper food is worth more, but the brine poisons you faster.<br>` +
      `Every carcass you bring out raises your multiplier.<br>` +
      `Rest too long and it resets.<br>` +
      `You are not the only eel here.</p>` +
      `<p class="keys">Move: WASD / arrows, or hold the mouse<br>In shock: mash SPACE or click<br>Sound on or off: M</p>` +
      `<p class="go">Press SPACE or click to start</p>`;
  } else if (sim.phase === 'over') {
    html =
      `<h1>${sim.endReason === 'pickled' ? 'PICKLED' : "TIME'S UP"}</h1>` +
      `<p>Score ${sim.score} &nbsp;·&nbsp; ${run.newBest ? 'New best' : `Best ${best}`}</p>` +
      `<p class="keys">${run.carcasses} carcasses in ${run.dives} dives &nbsp;·&nbsp; peak ×${run.peak}<br>` +
      `${run.shocks} ${run.shocks === 1 ? 'shock' : 'shocks'} &nbsp;·&nbsp; ${run.stolen} taken by rivals</p>` +
      `<p class="go">Press SPACE or click to dive again</p>`;
  } else if (sim.shocked) {
    html =
      `<h2>TOXIC SHOCK${sim.shocks > 1 ? ` ×${sim.shocks}` : ''}</h2>` +
      `<p>Mash SPACE to wriggle free before you settle on the bottom${sim.shocks > 1 ? '<br>You are weaker each time' : ''}</p>` +
      `<div class="bar"><div style="width:${Math.min(100, sim.recover * 100)}%"></div></div>`;
  }
  if (hud.message.innerHTML !== html) hud.message.innerHTML = html;
  hud.message.classList.toggle('hidden', html === '');
}

// ---- loop ----------------------------------------------------------------

const STEP = 1 / 120;
let last = performance.now();
let acc = 0;

function frame(now: number): void {
  const dt = Math.min(0.1, (now - last) / 1000);
  acc += dt;
  last = now;
  sim.idle(dt);
  if (sim.phase !== 'playing') wrigglePresses = 0;
  if (acc >= STEP) {
    const input = readInput();
    while (acc >= STEP) {
      // Each press goes to one sub-step of its own, however slow the frame was.
      input.wriggle = wrigglePresses > 0;
      if (input.wriggle) wrigglePresses--;
      sim.step(STEP, input);
      acc -= STEP;
    }
  }
  handleEvents();
  drawHud();
  sound.update({
    playing: sim.phase === 'playing',
    inBrine: sim.inBrine,
    tox: sim.tox,
    shocked: sim.shocked,
    speed: Math.hypot(sim.head.vx, sim.head.vy),
  });
  renderer.draw(sim, dt);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
