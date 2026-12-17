# Brine Pool

A game about a cutthroat eel scavenging in a deep-sea brine pool. Dive into
the brine to eat, and get back out before the salt sends you into toxic shock.

The game is made to look like footage from a deep-sea ROV. The camera sits
inside the basin and its two lamps are the only light. Around the pool are
mussel beds, bacterial mats and carbonate rocks; in it, the pickled carcasses
the eel has come to eat. The picture is finished with lens distortion, colour
fringing, bloom, vignette and sensor grain, under a telemetry overlay.

Two rival eels work the same pool and will take carcasses before you do. As
the eel is poisoned its body twitches and the video feed itself degrades. All
sound is synthesized in the browser.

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
- Banking a haul raises your multiplier by one for each carcass in it. It resets
  after 1.5 seconds at zero toxicity, so dive again soon after you recover.
- Above half toxicity your steering starts to drift and twitch.
- Rival eels dive for the same food. Sometimes they overstay and go into shock themselves.
- Press M to turn sound on or off.
- At full toxicity you go into shock: you lose your haul and sink. Mash Space
  (or click) to wriggle free. Each shock in a run takes more wriggling than the last.
  Lie on the bottom in shock for more than 2 seconds and the run ends.

## Layout

- `src/world.ts` holds the shape of the pool and the tuning numbers (`CFG`).
- `src/sim.ts` holds the game rules, with no rendering.
- `src/rival.ts` is the rival eels' behaviour.
- `src/audio.ts` synthesizes all sound.
- `src/body.ts` simulates the eel's body: the trailing chain, the swimming wave and the knot.
- `src/eel.ts` builds the eel's mesh and skin around that body each frame.
- `src/lamps.ts` is the ROV's lamps, shared by the standard materials and the custom shaders.
- `src/terrain.ts` shapes the seafloor basin; on the swim plane it matches the collision profile.
- `src/brine.ts` is the brine surface and its ripple simulation.
- `src/mirror.ts` renders the mirrored view that the brine surface reflects.
- `src/water.ts` is the lit haze and the marine snow.
- `src/mussels.ts` places the mussel beds and rocks around the shoreline.
- `src/carcass.ts` models the three kinds of food.
- `src/post.ts` is the camera treatment applied to the finished picture.
- `src/render.ts` puts the scene together and aims the camera.
- `src/main.ts` wires up input, the HUD and the game loop.
