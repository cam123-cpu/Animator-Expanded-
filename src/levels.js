// The campaign (five worlds of six levels) and the other game modes.

import * as S from "./tracks.js";
import { PALETTES, colorize, randomTrack } from "./tracks.js";
import { hashString, mulberry32 } from "./rng.js";

const { PI } = Math;

// enemies(mix, [speed from, to], [spawn interval from, to], ramp seconds)
const E = (mix, speed, interval, ramp, unlock) => ({ mix, speed, interval, ramp, unlock });

const survive = (seconds) => ({ type: "survive", seconds });
const collect = (count, time) => ({ type: "collect", count, time });
const distance = (units, time) => ({ type: "distance", units, time });

function world(name, palette, blurb, levels) {
  return { name, palette, blurb, levels: levels.map((l) => ({ ...l, track: () => colorize(l.shape(), PALETTES[palette]) })) };
}

export const WORLDS = [
  world("Neon Grid", "grid", "Straight lines and sharp corners.", [
    {
      name: "First Ride",
      tip: "Arrows or WASD move you along the lines. Hold two for diagonals.",
      shape: () => [S.poly(4, 380, PI / 4), S.line(-400, 0, 400, 0), S.line(0, -400, 0, 400)],
      goal: survive(20),
      enemies: E({ chaser: 1 }, [40, 60], [2.2, 1.6], 20),
      powerups: false,
    },
    {
      name: "Tic-Tac",
      tip: "Lines that cross let you turn. Steer around the red chasers.",
      shape: () => S.grid(3, 360),
      start: [120, 120], // on a crossing, so any arrow key moves the ship
      goal: survive(25),
      enemies: E({ chaser: 1 }, [45, 75], [2, 1.2], 25),
      powerups: false,
    },
    {
      name: "Orb Hunt",
      tip: "Grab the gold orbs. Grab them quickly for a combo bonus.",
      shape: () => S.grid(4, 380),
      goal: collect(8),
      enemies: E({ chaser: 1 }, [45, 75], [2, 1.3], 30),
      orbs: 2,
    },
    {
      name: "Boxed In",
      tip: "Orange drifters fly straight. Glowing pickups give you power-ups.",
      shape: () => [S.poly(4, 400, PI / 4), S.poly(4, 270, PI / 4), S.poly(4, 140, PI / 4), S.line(-400, -400, 400, 400), S.line(400, -400, -400, 400)],
      goal: survive(30),
      enemies: E({ chaser: 3, drifter: 2 }, [50, 85], [1.8, 1.0], 30),
    },
    {
      name: "Mind the Gap",
      tip: "These lines never touch. Press Space to jump to a nearby line.",
      shape: () => {
        const out = [];
        for (let i = 0; i < 6; i++) out.push(S.line(-400 + (i % 2) * 60, -375 + i * 150, 340 + (i % 2) * 60, -375 + i * 150));
        return out;
      },
      goal: collect(10),
      enemies: E({ chaser: 2, drifter: 1 }, [45, 80], [2, 1.3], 40),
      orbs: 2,
    },
    {
      name: "Grid Lock",
      tip: "The world's final test. Hold out for 40 seconds.",
      shape: () => S.grid(6, 420),
      goal: survive(40),
      enemies: E({ chaser: 3, drifter: 2 }, [55, 105], [1.6, 0.6], 40),
    },
  ]),

  world("Orbit Gardens", "garden", "Curves, spirals, and riders on the rails.", [
    {
      name: "Ring Road",
      tip: "Curves need you to steer around with them.",
      shape: () => [...S.rings(3, 400, 160), ...S.spokes(4, 0, 400, PI / 4)],
      goal: survive(30),
      enemies: E({ chaser: 3, drifter: 1 }, [65, 105], [1.6, 0.85], 30),
    },
    {
      name: "Unwind",
      tip: "Ride a long way. Distance is the goal here.",
      shape: () => [S.spiral(3.5, 40, 420), S.line(-430, 0, 430, 0), S.line(0, -430, 0, 430)],
      goal: distance(6500),
      enemies: E({ chaser: 3, drifter: 2 }, [70, 110], [1.5, 0.85], 30),
    },
    {
      name: "Clover",
      tip: "Yellow riders travel the lines just like you. Jump over them!",
      shape: () => [S.rose(2, 420, PI / 4), S.circle(220)],
      goal: collect(14),
      enemies: E({ chaser: 2, rider: 2 }, [60, 95], [1.8, 1.1], 35),
      orbs: 2,
    },
    {
      name: "Infinity",
      tip: "Loops within loops.",
      shape: () => [S.lemniscate(430), S.circle(150), S.circle(330)],
      goal: survive(35),
      enemies: E({ chaser: 2, drifter: 1, rider: 2 }, [60, 100], [1.6, 0.85], 35),
    },
    {
      name: "Petals",
      tip: "Fifteen orbs before the clock runs out.",
      shape: () => [S.rose(5, 420), S.circle(140), S.circle(300)],
      goal: collect(15, 50),
      enemies: E({ chaser: 3, drifter: 1, rider: 2 }, [60, 100], [1.7, 0.9], 40),
      orbs: 3,
    },
    {
      name: "Spirograph",
      tip: "Survive the garden's tangle.",
      shape: () => [S.spirograph(7, 3, 3, 420), S.circle(90)],
      goal: survive(40),
      enemies: E({ chaser: 3, drifter: 1, rider: 1 }, [50, 90], [1.8, 0.85], 40),
    },
  ]),

  world("Star Forge", "forge", "Sharp points and dashers that charge.", [
    {
      name: "Pentagram",
      tip: "Purple dashers stop, aim, then charge. Watch for their line!",
      shape: () => [S.starPolygon(5, 2, 410), S.poly(5, 410)],
      goal: survive(30),
      enemies: E({ chaser: 2, dasher: 2 }, [60, 100], [1.8, 1.0], 30),
    },
    {
      name: "Twin Stars",
      tip: "Two stars, one ship.",
      shape: () => [S.star(5, 260, 110, -PI / 2, -190, 0), S.star(5, 260, 110, PI / 2, 190, 0), S.line(-430, 0, 430, 0)],
      goal: collect(14),
      enemies: E({ chaser: 2, dasher: 2, drifter: 1 }, [55, 95], [1.8, 1.0], 35),
      orbs: 2,
    },
    {
      name: "Hex Hive",
      tip: "Every cell connects to its neighbours.",
      shape: () => S.hexGrid(2, 95),
      goal: collect(20),
      enemies: E({ chaser: 2, dasher: 2, rider: 1 }, [70, 110], [1.7, 0.9], 40),
      orbs: 2,
    },
    {
      name: "Shards",
      tip: "Ride 9500 units in 40 seconds. Boosts help!",
      shape: () => [...S.spokes(8, 60, 430), S.poly(8, 430, PI / 8), S.poly(8, 250, 0), S.poly(8, 110, PI / 8)],
      goal: distance(9500, 40),
      enemies: E({ chaser: 2, dasher: 2, drifter: 2 }, [70, 115], [1.4, 0.65], 40),
      powerupMix: { boost: 6 },
    },
    {
      name: "Nova",
      tip: "An eight-point star in full flare.",
      shape: () => [S.starPolygon(8, 3, 420), S.circle(420), S.circle(170)],
      goal: survive(40),
      enemies: E({ chaser: 3, dasher: 3, rider: 1 }, [60, 105], [1.6, 0.8], 40),
    },
    {
      name: "Forge Core",
      tip: "The heart of the forge. 50 seconds.",
      shape: () => [S.starPolygon(7, 3, 420), S.starPolygon(7, 2, 420, PI / 2), S.poly(7, 420), S.poly(7, 150, PI / 2)],
      goal: survive(50),
      enemies: E({ chaser: 3, dasher: 3, drifter: 2, rider: 1 }, [65, 120], [1.5, 0.55], 50),
    },
  ]),

  world("Wave Lab", "wave", "Ripples, rhythms, and splitters.", [
    {
      name: "Ripples",
      tip: "Green splitters burst into three when they get close.",
      shape: () => [S.sine(true, -250, 50, 2), S.sine(true, 0, 50, 2, 430, PI), S.sine(true, 250, 50, 2), S.line(-300, -430, -300, 430), S.line(300, -430, 300, 430), S.line(0, -430, 0, 430)],
      goal: survive(30),
      enemies: E({ chaser: 2, splitter: 3 }, [65, 110], [1.9, 1.0], 30),
    },
    {
      name: "Lissajous",
      tip: "A curve that crosses itself everywhere.",
      shape: () => [S.lissajous(3, 2, PI / 2, 420, 420)],
      goal: collect(14),
      enemies: E({ chaser: 2, splitter: 1, drifter: 1 }, [60, 100], [1.8, 1.1], 35),
      orbs: 2,
    },
    {
      name: "Cross Current",
      tip: "Waves both ways make a woven net.",
      shape: () => {
        const out = [];
        for (const o of [-280, 0, 280]) {
          out.push(S.sine(true, o, 60, 3, 430, o / 100));
          out.push(S.sine(false, o, 60, 3, 430, o / 100 + 1));
        }
        return out;
      },
      goal: survive(35),
      enemies: E({ chaser: 2, splitter: 2, rider: 2 }, [60, 100], [1.8, 1.0], 35),
    },
    {
      name: "Heartbeat",
      tip: "Keep the pulse going: ride 9000 units.",
      shape: () => [
        S.heart(330, 0, 30),
        [[-430, 60], [-200, 60], [-160, -120], [-110, 200], [-60, 60], [60, 60], [100, -200], [150, 220], [200, 60], [430, 60]],
        S.line(0, -330, 0, 380),
      ],
      goal: distance(9000),
      enemies: E({ chaser: 2, splitter: 2, dasher: 1 }, [75, 120], [1.5, 0.85], 40),
    },
    {
      name: "Interference",
      tip: "16 orbs in 55 seconds.",
      shape: () => [S.lissajous(1, 2, 0, 420, 420), S.lissajous(2, 1, 0, 420, 420), S.circle(250)],
      goal: collect(16, 55),
      enemies: E({ chaser: 2, splitter: 1, drifter: 1, rider: 1 }, [60, 105], [1.7, 0.9], 45),
      orbs: 3,
    },
    {
      name: "Resonance",
      tip: "Everything at once. 50 seconds.",
      shape: () => [S.lissajous(5, 4, PI / 2, 420, 420), S.circle(420)],
      goal: survive(50),
      enemies: E({ chaser: 2, splitter: 2, drifter: 2, dasher: 1, rider: 1 }, [65, 115], [1.6, 0.6], 50),
    },
  ]),

  world("The Labyrinth", "maze", "Corridors, webs, and a final ride.", [
    {
      name: "Corridors",
      tip: "Find your way through the maze. Dead ends are deadly: jump!",
      shape: () => S.maze(5, 5, 400, mulberry32(11), 0.15),
      goal: survive(35),
      enemies: E({ chaser: 3, rider: 2, drifter: 1 }, [75, 120], [1.3, 0.65], 35),
    },
    {
      name: "Twisty Passages",
      tip: "All alike. Collect 14 orbs.",
      shape: () => S.maze(7, 7, 420, mulberry32(29), 0.12),
      goal: collect(14),
      enemies: E({ chaser: 3, rider: 2, dasher: 1 }, [60, 100], [1.7, 0.9], 40),
      orbs: 2,
    },
    {
      name: "Spider Web",
      tip: "Don't get caught. 45 seconds.",
      shape: () => S.web(5, 9, 430),
      goal: survive(45),
      enemies: E({ chaser: 2, rider: 3, splitter: 1, dasher: 1 }, [70, 120], [1.5, 0.65], 45),
    },
    {
      name: "Fractal",
      tip: "Triangles inside triangles. 24 orbs.",
      shape: () => S.sierpinski(3, 820),
      goal: collect(24),
      enemies: E({ chaser: 2, drifter: 2, splitter: 1, rider: 1 }, [70, 115], [1.5, 0.75], 45),
      orbs: 3,
    },
    {
      name: "Overload",
      tip: "Every enemy type, faster than ever. 55 seconds.",
      shape: () => [...S.hexGrid(2, 90), S.circle(375)], // r=375 touches the hive's outer corners, so it all connects
      goal: survive(55),
      enemies: E({ chaser: 3, drifter: 2, dasher: 2, splitter: 2, rider: 2 }, [65, 120], [1.6, 0.55], 55),
    },
    {
      name: "Final Ride",
      tip: "The track shifts every 12 seconds. Survive one minute!",
      shape: () => S.grid(4, 400),
      goal: survive(60),
      enemies: E({ chaser: 3, drifter: 2, dasher: 2, splitter: 2, rider: 1 }, [70, 125], [1.6, 0.6], 60),
      morph: {
        every: 12,
        track: (rng, n) => {
          const shapes = [
            () => [S.rose(4, 420), S.circle(220)],
            () => S.hexGrid(2, 95),
            () => [S.starPolygon(7, 3, 420), S.poly(7, 420)],
            () => S.web(4, 8, 420),
            () => [S.lissajous(3, 2, PI / 2, 420, 420)],
          ];
          return colorize(shapes[(n - 1) % shapes.length](), Object.values(PALETTES)[n % 5]);
        },
      },
    },
  ]),
];

// Every campaign level in order, with its world and number filled in.
export const LEVELS = WORLDS.flatMap((w, wi) =>
  w.levels.map((l, li) => ({ ...l, id: `${wi + 1}-${li + 1}`, world: wi, index: wi * 6 + li, mode: "campaign", lives: 3 })),
);

// ── Other modes ───────────────────────────────────────────────────────────────

export const MODES = {
  endless: {
    mode: "endless",
    name: "Endless",
    tip: "How long can you last? The track shifts every 30 seconds.",
    track: (rng) => randomTrack(rng),
    goal: { type: "endless" },
    lives: 3,
    orbs: 2,
    enemies: E({ chaser: 4, drifter: 2, rider: 2, dasher: 2, splitter: 2 }, [50, 130], [1.7, 0.5], 120, { drifter: 15, rider: 30, dasher: 45, splitter: 60 }),
    morph: { every: 30, track: (rng) => randomTrack(rng) },
  },
  rush: {
    mode: "rush",
    name: "Orb Rush",
    tip: "Grab as many orbs as you can in 60 seconds. Hits cost 5 seconds.",
    track: (rng) => randomTrack(rng),
    goal: { type: "rush", time: 60 },
    lives: Infinity,
    orbs: 4,
    enemies: E({ chaser: 3, drifter: 2, rider: 1 }, [55, 105], [1.6, 0.8], 60),
    powerupMix: { boost: 5, bomb: 1 },
  },
};

export function todayKey(date = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
}

// Today's Daily Challenge: the same tracks and seed for everyone, one life.
export function dailyConfig(key = todayKey()) {
  const seed = hashString("path-rider:" + key);
  return {
    mode: "daily",
    name: `Daily ${key}`,
    tip: "One life. Same tracks for everyone today. Go for the high score!",
    seed,
    track: (rng) => randomTrack(mulberry32(seed)),
    goal: { type: "endless" },
    lives: 1,
    orbs: 3,
    enemies: E({ chaser: 4, drifter: 2, rider: 2, dasher: 2, splitter: 1 }, [55, 135], [1.5, 0.45], 90, { rider: 10, dasher: 20, splitter: 35 }),
    morph: { every: 20, track: (rng, n) => randomTrack(mulberry32(seed + n * 7919)) },
  };
}

export function goalText(cfg) {
  const g = cfg.goal;
  switch (g.type) {
    case "survive":
      return `Survive ${g.seconds} seconds`;
    case "collect":
      return `Collect ${g.count} orbs${g.time ? ` in ${g.time} seconds` : ""}`;
    case "distance":
      return `Ride ${g.units} units${g.time ? ` in ${g.time} seconds` : ""}`;
    case "rush":
      return `Collect orbs for ${g.time} seconds`;
    default:
      return "Survive as long as you can";
  }
}
