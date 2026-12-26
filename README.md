# ORBITAL LINES (space-probe-game-next)

A browser game about slingshots. You launch from Earth, skim past planets to steal some of their speed, and try to leave the solar system before radio contact runs out. Built with Next.js, React and Three.js. The interface is in English and Japanese; it follows the browser and can be changed in the settings.

## Getting started

```bash
npm install
npm run dev        # http://localhost:3000
```

| Command | What it does |
|---|---|
| `npm run dev` | Development server |
| `npm run build` | Production build |
| `npm start` | Serve the production build |
| `npm run build:itch` | ZIP for itch.io: `dist/itch/orbital-lines.zip` |
| `npx vitest run` | Unit tests, once (`npm test` keeps watching) |
| `npm run lint` | ESLint, configured in `eslint.config.mjs` |

## How to play

**Grand Tour** is the scored mode. Cross the boundary at 36 AU to win.

- The glowing line is your real future path. Steer it past a planet: the closer you pass, the better the rating (GOOD, GREAT, PERFECT) and the bigger the push.
- Radio contact starts at 60 seconds. The first visit to each planet adds up to 30, with a maximum of 90.
- Orbs and gates give fuel and build a combo of up to ×8. Rocks cost shield, unless you are boosting: then they shatter.
- Points become credits, and credits buy upgrades in the hangar. There are 22 missions, six ranks, and a ghost of your best run to race against.

**Free Flight** is a sandbox: endless fuel, no damage, no clock, and adjustable physics.

| Key | Action |
|---|---|
| ← → or A D | Turn |
| ↑ ↓ or W S | Accelerate, brake |
| Shift, Z or X | Boost |
| C | Change the view (chase, cockpit, top, free) |
| T or Tab | Change the target |
| F | Speed up time (Free Flight only) |
| Space, P or Esc | Pause |
| R | Restart |
| M | Mute |

Phones and tablets get on-screen buttons.

## Project structure

```
src/
  app/         Page, layout, global styles
  game/        Rules: flight, scoring, upgrades, save file. No DOM, no three.js
  lib/         Physics, planet positions and path prediction, small helpers
  engine/      Runs the game loop and connects rules, picture, sound and interface
  scene/       Everything drawn with three.js
  audio/       Playback of sound effects and music
  components/  React interface
  data/        Mission list
tools/blender/ Scripts that build the PATHFINDER model and render the hangar pictures
tools/audio/   Script that builds the sound effects
tools/itch/    Script that packs the game for itch.io
public/        Models, textures, sounds, music
```

Good places to start:

- `src/game/tuning.ts` holds the numbers that shape how the game feels.
- `src/data/missions.ts` holds the missions.
- `src/game/sim.ts` is one complete flight. It runs in plain Node, so rules can be tested without a browser.

More detail, in Japanese: `SPEC.md` (start with the version 3.0 section) and `SOUND_EFFECTS_SETUP.md`.

## Rebuilding the Blender assets

Only needed if you change the model. Made with Blender 5.3.

```bash
blender -b --factory-startup -P tools/blender/build_pathfinder.py -- public/models/pathfinder.glb
blender -b --factory-startup -P tools/blender/render_thumbnails.py -- public/models/pathfinder.glb
```

## Licences

The code is under the MIT License (text in `SPEC.md`, appendix B). The assets have their own terms:

| Asset | Licence |
|---|---|
| PATHFINDER model, sound effects (`public/sounds/fx`) | Made for this project |
| [Space Fighter](https://sketchfab.com/3d-models/space-fighter-e766136d4871441289d37d44a4bbcd3b) by Comrade1280 | CC BY 4.0 |
| Planet textures by [Solar System Scope](https://www.solarsystemscope.com/textures/) | CC BY 4.0 |
| Space Mono, IBM Plex Sans JP | SIL Open Font License 1.1 |
| Music: Cinematic, Study Buddy | By yosihitoyasuda, according to the tags in the files |
| Music: the other eight tracks, from [Only In The Milky Way](https://freemusicarchive.org/music/holiznacc0/only-in-the-milky-way-part-1) by HoliznaCC0 | CC0 1.0 |
| Engine loop: Satellite Approaching An Unknown Planet 02 by Mattias "MATTIX" Lahoud | Creative Commons Attribution, according to the tags in the file |
