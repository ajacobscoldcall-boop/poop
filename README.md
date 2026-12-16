# Brine Pool

A game about a cutthroat eel scavenging in a deep-sea brine pool. Dive into
the brine to eat, and get back out before the salt sends you into toxic shock.

The game rules are in place and the eel is modelled: a simulated body that
swims with a travelling wave, ties itself into a knot in shock, and has wet,
counter-shaded skin. The pool, food and lighting are still grey-box stand-ins.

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
- `src/body.ts` simulates the eel's body: the trailing chain, the swimming wave and the knot.
- `src/eel.ts` builds the eel's mesh and skin around that body each frame.
- `src/render.ts` draws the scene with Three.js and aims the camera.
- `src/main.ts` wires up input, the HUD and the game loop.
