# Path Rider

**Ride the lines. Dodge the swarm.**

▶ **[Play it here](https://cam123-cpu.github.io/Animator-Expanded-/)**

Path Rider is a neon arcade game. Your ship can only travel along the lines of a
track. Steer through crossings, jump between lines, grab orbs, and stay away from
the enemies that hunt you.

It began as the Path Rider game mode of my CS 61A *Animator* project
([cam123-cpu/animator](https://github.com/cam123-cpu/animator)), where every
drawing you coded became a level. This repo turns it into a standalone game with
much more to do.

## What's in it

- **Campaign:** 30 hand-built levels across 5 worlds (Neon Grid, Orbit
  Gardens, Star Forge, Wave Lab, The Labyrinth). Goals vary: survive, collect
  orbs, or ride a set distance, some against the clock. Each level earns up to 3
  stars: clear it, lose at most one life, or take no hits at all.
- **Endless:** random tracks that shift every 30 seconds, with new enemy types
  joining as you last longer.
- **Orb Rush:** 60 seconds to grab as many orbs as you can. Chain them quickly
  for a combo. A hit costs 5 seconds.
- **Daily Challenge:** one life, and the same tracks for everyone that day.
- **Draw Mode:** draw your own track with a mouse or finger, then ride it.
  Tools include freehand, straight lines, shape stamps and undo. Line ends snap
  onto nearby lines, there are 3 save slots, and example tracks to start from.
  This brings back the Animator idea of turning any drawing into a level.
- **5 enemy types:** Chasers home in on you. Drifters fly straight across.
  Dashers aim, then charge. Splitters burst into three. Riders travel the track
  just like you.
- **4 power-ups:** Shield, Slow-mo, Bomb, Boost.
- Keyboard and touch controls, sound effects built with Web Audio (no audio
  files), and progress saved in the browser.

## Controls

| Action  | Keyboard            | Touch                        |
| ------- | ------------------- | ---------------------------- |
| Move    | Arrow keys or WASD  | Drag on the left side        |
| Jump    | Space               | JUMP button (bottom right)   |
| Pause   | P or Esc            | ❚❚ button                    |
| Restart | R                   | Pause menu                   |

## Running it

There is no build step and nothing to install. The game uses ES modules, so serve
the folder over HTTP rather than opening `index.html` directly:

```sh
python -m http.server 8000
# then open http://localhost:8000
```

## Tests

```sh
npm test
```

This plays every level and mode headlessly with a planning bot (`test/bot.js`)
that plays like a competent human, reaction delay included. It checks that
nothing throws, that positions stay finite, that tracks stay on the field, and
that the Daily Challenge comes out the same every time. It takes about a minute
and a half.

To check the difficulty curve, run `node test/balance.js`. It prints the bot's
win rate, lives lost and stars for each level over many seeds. Add
`--seeds 40` for steadier numbers, list level ids or world numbers to run only
those, or pass `--modes` for just Endless and Orb Rush.

## Layout

| File             | What it does                                                 |
| ---------------- | ------------------------------------------------------------ |
| `src/engine.js`  | The simulation: track geometry, steering, enemies, pickups, goals (no DOM) |
| `src/levels.js`  | Campaign worlds and levels, Endless, Orb Rush, Daily         |
| `src/tracks.js`  | Track shape generators (grids, roses, spirals, mazes…)       |
| `src/render.js`  | Canvas drawing, effects, HUD                                 |
| `src/main.js`    | Menus, scene flow, saving, the main loop                     |
| `src/editor.js`  | Draw Mode: the track editor, save slots, example tracks      |
| `src/input.js`   | Keyboard and touch input                                     |
| `src/audio.js`   | Synthesized sound effects                                    |
| `src/storage.js` | Progress saved in localStorage                               |
