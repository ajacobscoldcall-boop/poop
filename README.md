# Brine Pool

A game about a cutthroat eel scavenging in a deep-sea brine pool. Dive into
the brine to eat, and get back out before the salt sends you into toxic shock.

This is the grey-box prototype: plain shapes, built to test whether the dive
loop is fun before any work goes into visuals.

## Run

```bash
npm install
```

```bash
npm run dev
```

`npm test` runs the simulation tests and `npm run build` makes a production build.

## How to play

- Move with WASD or the arrow keys, or hold the mouse (or a finger) to steer towards it.
- Food eaten in the brine is your haul. It only scores once you swim back out.
- Deeper food is worth more, but toxicity climbs faster the deeper you go.
- Banking a haul raises your multiplier. It resets if toxicity drops to zero,
  so dive again before you have fully recovered.
- Above half toxicity your steering starts to drift and twitch.
- At full toxicity you go into shock: you lose your haul and sink. Mash Space
  (or click) to wriggle free. Touch the bottom while in shock and the run ends.

## Layout

- `src/sim.ts` holds the game rules and tuning numbers (`CFG`), with no rendering.
- `src/render.ts` draws the scene with Three.js.
- `src/main.ts` wires up input, the HUD and the game loop.
