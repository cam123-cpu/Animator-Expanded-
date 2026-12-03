// Plays every level and mode headlessly with a simple bot, checking that
// nothing throws, positions stay finite, and tracks are well formed.
// Run with: npm test

import { Game, Track, T } from "../src/engine.js";
import { LEVELS, MODES, dailyConfig } from "../src/levels.js";

const DT = 1 / 60;
let failures = 0;

// Groups of segments joined by turn points (where the ship can switch lines).
function components(track) {
  const n = track.segs.length;
  const parent = [...Array(n).keys()];
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  track.segs.forEach((g, i) => {
    // Sample along the segment so lines that cross mid-way count as joined.
    const steps = Math.max(1, Math.ceil(g.len / 15));
    for (let k = 0; k <= steps; k++) {
      const x = g.ax + ((g.bx - g.ax) * k) / steps, y = g.ay + ((g.by - g.ay) * k) / steps;
      for (const j of track.near(x, y)) {
        if (j !== i && track.closest(j, x, y).dist <= T.SWITCH_RADIUS) parent[find(i)] = find(j);
      }
    }
  });
  return new Set(parent.map(find)).size;
}

// Head for the nearest orb, but swerve away from any enemy that's close, and
// jump when one is very close.
function bot(game) {
  const p = game.shipPos();
  let dx = 0, dy = 0;
  const orb = game.pickups.reduce((a, k) => (!a || Math.hypot(k.x - p.x, k.y - p.y) < Math.hypot(a.x - p.x, a.y - p.y) ? k : a), null);
  if (orb) { const d = Math.hypot(orb.x - p.x, orb.y - p.y) || 1; dx += (orb.x - p.x) / d; dy += (orb.y - p.y) / d; }
  let jump = false;
  for (const e of game.enemies) {
    const d = Math.hypot(e.x - p.x, e.y - p.y) || 1;
    if (d < 160) { dx -= ((e.x - p.x) / d) * (200 / d); dy -= ((e.y - p.y) / d) * (200 / d); }
    if (d < 45) jump = true;
  }
  if (!dx && !dy) dx = 1;
  return { dx, dy, jump };
}

function run(cfg, label, seed = 1) {
  const game = new Game(cfg, cfg.seed ?? seed);
  const segs = game.track.segs.length;
  const comps = components(game.track);
  let t = 0;
  try {
    game.update(DT, { dx: 1, dy: 0, jump: false });
    while (!game.over && t < 150) {
      game.update(DT, bot(game));
      game.events.length = 0;
      t += DT;
      const p = game.shipPos();
      if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) throw new Error("ship position is not finite");
      for (const e of game.enemies) if (!Number.isFinite(e.x) || !Number.isFinite(e.y)) throw new Error(`${e.type} position is not finite`);
    }
  } catch (err) {
    failures++;
    console.log(`FAIL ${label}: ${err.stack}`);
    return null;
  }
  return { label, segs, comps, status: game.status, time: game.elapsed.toFixed(1), score: game.score, orbs: game.orbs, lost: game.livesLost, dist: Math.round(game.distance) };
}

const rows = [];
for (const l of LEVELS) {
  if (l.track().length === 0) { failures++; console.log(`FAIL ${l.id}: empty track`); }
  for (const p of l.track()) for (const [x, y] of p.points) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) { failures++; console.log(`FAIL ${l.id}: bad point`); }
    if (Math.abs(x) > 470 || Math.abs(y) > 470) { failures++; console.log(`FAIL ${l.id}: point off the field (${x.toFixed(0)}, ${y.toFixed(0)})`); break; }
  }
  // Several seeds, to see how the bot fares on average.
  const results = [1, 2, 3].map((s) => run(l, `${l.id} ${l.name}`, s)).filter(Boolean);
  const wins = results.filter((r) => r.status === "won").length;
  rows.push({ ...results[0], bot_wins: `${wins}/3` });
}
for (const [k, cfg] of Object.entries(MODES)) for (const s of [1, 2, 3]) rows.push(run(cfg, `${k} #${s}`, s));
rows.push(run(dailyConfig("2026-12-02"), "daily"));
rows.push(run(dailyConfig("2026-12-03"), "daily+1"));
console.table(rows.filter(Boolean));

// Determinism: the daily track is the same for everyone.
const a = new Game(dailyConfig("2026-12-02"), dailyConfig("2026-12-02").seed).track.segs;
const b = new Game(dailyConfig("2026-12-02"), dailyConfig("2026-12-02").seed).track.segs;
if (a.length !== b.length || a[0].ax !== b[0].ax) { failures++; console.log("FAIL daily track not deterministic"); }

console.log(failures ? `${failures} failure(s)` : "All levels and modes ran cleanly.");
process.exit(failures ? 1 : 0);
