# Brine Pool

A game about a cutthroat eel scavenging in a deep-sea brine pool. Dive into
the brine to eat, and get back out before the salt sends you into toxic shock.

The game is made to look like footage from a deep-sea ROV. The camera sits
inside the basin and its two lamps are the only light. Around the pool are
mussel beds, bacterial mats and carbonate rocks; in it, the pickled carcasses
the eel has come to eat. The picture is finished with lens distortion, colour
fringing, bloom, vignette and sensor grain, under a telemetry overlay.

Still to come: sound, a second source of pressure, and tuning.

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
- `src/lamps.ts` is the ROV's lamps, shared by the standard materials and the custom shaders.
- `src/terrain.ts` shapes the seafloor basin; on the swim plane it matches the collision profile.
- `src/brine.ts` is the brine surface and its ripple simulation.
- `src/water.ts` is the lit haze and the marine snow.
- `src/mussels.ts` places the mussel beds and rocks around the shoreline.
- `src/carcass.ts` models the three kinds of food.
- `src/post.ts` is the camera treatment applied to the finished picture.
- `src/render.ts` puts the scene together and aims the camera.
- `src/main.ts` wires up input, the HUD and the game loop.
