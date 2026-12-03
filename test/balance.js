// Difficulty report: plays each campaign level over several seeds with the
// planning bot (test/bot.js) and prints win rate, lives lost and time.
//
//   node test/balance.js                 every level, 10 seeds, plus Endless and Orb Rush
//   node test/balance.js --seeds 20      more seeds
//   node test/balance.js 2-3 4           only these levels (ids, or world numbers)
//   node test/balance.js --modes         only Endless and Orb Rush
//
// Levels are spread over worker threads, one per CPU core.

import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { availableParallelism } from "node:os";
import { Game } from "../src/engine.js";
import { LEVELS, MODES } from "../src/levels.js";
import { Bot } from "./bot.js";

const DT = 1 / 60;

function play(cfg, seed, maxTime = 400) {
  const game = new Game(cfg, seed);
  const bot = new Bot({ seed: seed * 7 + 1 });
  while (!game.over && game.elapsed < maxTime) {
    game.update(DT, bot.act(game));
    game.events.length = 0;
  }
  return {
    status: game.status,
    reason: game.result?.reason ?? "timeout",
    livesLost: game.livesLost,
    elapsed: game.elapsed,
    stars: game.stars,
    orbs: game.orbs,
  };
}

// A job is [kind, key, seed]: kind "level" (key = index) or "mode" (key = name).
if (!isMainThread) {
  for (const [kind, key, seed] of workerData) {
    const cfg = kind === "level" ? LEVELS[key] : MODES[key];
    parentPort.postMessage({ kind, key, seed, r: play(cfg, seed) });
  }
} else {
  const args = process.argv.slice(2);
  let seeds = 10;
  const only = [];
  let modesOnly = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--seeds") seeds = Number(args[++i]);
    else if (args[i] === "--modes") modesOnly = true;
    else only.push(args[i]);
  }
  const jobs = [];
  const levels = modesOnly ? [] : LEVELS.filter((l) => !only.length || only.some((o) => o === l.id || o === String(l.world + 1)));
  for (const l of levels) for (let s = 1; s <= seeds; s++) jobs.push(["level", l.index, 1000 + s]);
  const modes = modesOnly || !only.length ? Object.keys(MODES) : [];
  for (const m of modes) for (let s = 1; s <= seeds; s++) jobs.push(["mode", m, 2000 + s]);
  // Long rounds first so the workers finish together.
  jobs.sort((a, b) => (b[0] === "mode") - (a[0] === "mode"));

  const n = Math.max(1, Math.min(availableParallelism() - 1, jobs.length));
  const results = new Map();
  await Promise.all(
    Array.from({ length: n }, (_, w) => {
      const mine = jobs.filter((_, i) => i % n === w);
      return new Promise((resolve, reject) => {
        const worker = new Worker(new URL(import.meta.url), { workerData: mine });
        worker.on("message", (m) => {
          const k = `${m.kind}:${m.key}`;
          if (!results.has(k)) results.set(k, []);
          results.get(k).push(m.r);
        });
        worker.on("error", reject);
        worker.on("exit", resolve);
      });
    }),
  );

  const pct = (x) => `${Math.round(x * 100)}%`;
  const avg = (xs) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);

  if (levels.length) {
    const rows = [];
    const worldWins = {};
    for (const l of levels) {
      const games = results.get(`level:${l.index}`) || [];
      const wins = games.filter((g) => g.status === "won").length;
      const why = {};
      for (const g of games) if (g.status !== "won") why[g.reason] = (why[g.reason] || 0) + 1;
      (worldWins[l.world + 1] ||= []).push(wins / games.length);
      rows.push({
        level: `${l.id} ${l.name}`,
        goal: l.goal.type,
        win: pct(wins / games.length),
        lives_lost: avg(games.map((g) => g.livesLost)).toFixed(2),
        time: avg(games.map((g) => g.elapsed)).toFixed(1),
        stars: avg(games.map((g) => g.stars)).toFixed(2),
        losses: Object.entries(why).map(([k, v]) => `${v}x ${k}`).join(", "),
      });
    }
    console.table(rows);
    console.table(Object.entries(worldWins).map(([w, xs]) => ({ world: w, win: pct(avg(xs)), min: pct(Math.min(...xs)) })));
  }
  if (modes.length) {
    console.table(
      modes.map((m) => {
        const games = results.get(`mode:${m}`) || [];
        return {
          mode: m,
          time: avg(games.map((g) => g.elapsed)).toFixed(1),
          min_time: Math.min(...games.map((g) => g.elapsed)).toFixed(1),
          max_time: Math.max(...games.map((g) => g.elapsed)).toFixed(1),
          orbs: avg(games.map((g) => g.orbs)).toFixed(1),
          hits: avg(games.map((g) => g.livesLost)).toFixed(1),
        };
      }),
    );
  }
}
