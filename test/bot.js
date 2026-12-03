// A planning bot for balance testing. It plays roughly like a competent human:
// it reacts after a short delay, re-plans a few times a second, and looks about
// one second ahead. Each decision it tries every two-step input plan (a
// direction, optionally with a jump, then a follow-up direction), simulates the
// ship's exact movement along the track with the engine's own steering code,
// predicts where each enemy will be, and picks the plan with the best mix of
// safety and progress toward the goal.

import { Game, T } from "../src/engine.js";
import { mulberry32 } from "../src/rng.js";

const DIRS = [];
for (let i = 0; i < 8; i++) DIRS.push([Math.cos((i * Math.PI) / 4), Math.sin((i * Math.PI) / 4)]);
const noop = () => {};

// ── Track graph: geodesic distance to targets ─────────────────────────────────

const SPACING = 20;

class TrackGraph {
  constructor(track) {
    this.track = track;
    this.base = []; // first node index of each segment
    this.count = []; // node intervals per segment
    const xs = [], ys = [], segOf = [];
    track.segs.forEach((g, i) => {
      const n = Math.max(1, Math.round(g.len / SPACING));
      this.base.push(xs.length);
      this.count.push(n);
      for (let k = 0; k <= n; k++) {
        xs.push(g.ax + ((g.bx - g.ax) * k) / n);
        ys.push(g.ay + ((g.by - g.ay) * k) / n);
        segOf.push(i);
      }
    });
    this.xs = xs;
    this.ys = ys;
    const N = xs.length;
    this.N = N;
    const adj = Array.from({ length: N }, () => []);
    // Along each segment.
    track.segs.forEach((g, i) => {
      const step = g.len / this.count[i];
      for (let k = 0; k < this.count[i]; k++) {
        const a = this.base[i] + k;
        adj[a].push(a + 1, step);
        adj[a + 1].push(a, step);
      }
    });
    // Turn points: from each node, to the closest node on any segment within
    // the switch radius.
    const parent = [...Array(N).keys()];
    const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
    track.segs.forEach((g, i) => {
      for (let k = 0; k < this.count[i]; k++) parent[find(this.base[i] + k)] = find(this.base[i] + k + 1);
    });
    for (let a = 0; a < N; a++) {
      for (const j of track.near(xs[a], ys[a])) {
        if (j === segOf[a]) continue;
        const c = track.closest(j, xs[a], ys[a]);
        if (c.dist > T.SWITCH_RADIUS * 0.8) continue;
        const b = this.base[j] + Math.round((c.s / track.segs[j].len) * this.count[j]);
        const d = Math.hypot(xs[b] - xs[a], ys[b] - ys[a]);
        adj[a].push(b, d);
        adj[b].push(a, d);
        parent[find(a)] = find(b);
      }
    }
    // Jumps between pieces of track that don't touch.
    const roots = new Set();
    for (let a = 0; a < N; a++) roots.add(find(a));
    this.components = roots.size;
    if (roots.size > 1) {
      const R = T.JUMP_RANGE - 5;
      for (let a = 0; a < N; a += 2) {
        for (let b = 0; b < N; b += 2) {
          if (find(a) === find(b)) continue;
          const d = Math.hypot(xs[b] - xs[a], ys[b] - ys[a]);
          if (d < R) adj[a].push(b, d + 120);
        }
      }
    }
    this.adj = adj;
  }

  node(seg, s) {
    return this.base[seg] + Math.round((s / this.track.segs[seg].len) * this.count[seg]);
  }

  // Multi-source Dijkstra from the track points nearest each target.
  field(targets) {
    const D = new Float64Array(this.N).fill(Infinity);
    const heap = [];
    const push = (n, d) => {
      heap.push([d, n]);
      let i = heap.length - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (heap[p][0] <= heap[i][0]) break;
        [heap[p], heap[i]] = [heap[i], heap[p]];
        i = p;
      }
    };
    const pop = () => {
      const top = heap[0];
      const last = heap.pop();
      if (heap.length) {
        heap[0] = last;
        let i = 0;
        for (;;) {
          const l = 2 * i + 1, r = l + 1;
          let m = i;
          if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
          if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
          if (m === i) break;
          [heap[m], heap[i]] = [heap[i], heap[m]];
          i = m;
        }
      }
      return top;
    };
    for (const t of targets) {
      const q = this.track.nearest(t.x, t.y);
      if (!q) continue;
      const n = this.node(q.seg, q.s);
      const d = q.dist;
      if (d < D[n]) {
        D[n] = d;
        push(n, d);
      }
    }
    while (heap.length) {
      const [d, n] = pop();
      if (d > D[n]) continue;
      const a = this.adj[n];
      for (let k = 0; k < a.length; k += 2) {
        const nd = d + a[k + 1];
        if (nd < D[a[k]]) {
          D[a[k]] = nd;
          push(a[k], nd);
        }
      }
    }
    return D;
  }
}

const graphs = new WeakMap();
function graphFor(track) {
  let g = graphs.get(track);
  if (!g) graphs.set(track, (g = new TrackGraph(track)));
  return g;
}

// ── Enemy prediction ──────────────────────────────────────────────────────────

// Rider positions over the horizon, following every branch it might take
// (capped), since riders pick turns partly at random.
function predictRider(track, e, steps, h, slowUntil) {
  let hyps = [{ seg: e.seg, s: e.s, dir: e.dir }];
  const out = [];
  for (let k = 1; k <= steps; k++) {
    const dt = h * (k * h <= slowUntil ? 0.4 : 1);
    const next = [];
    for (const r of hyps) {
      let g = track.segs[r.seg];
      if (!g) continue;
      let s = r.s + r.dir * e.sp * dt;
      if (s >= 0 && s <= g.len) {
        next.push({ seg: r.seg, s, dir: r.dir });
        continue;
      }
      const over = s < 0 ? -s : s - g.len;
      const end = s < 0 ? { x: g.ax, y: g.ay } : { x: g.bx, y: g.by };
      const opts = [];
      for (const i of track.near(end.x, end.y)) {
        if (i === r.seg) continue;
        const c = track.closest(i, end.x, end.y);
        if (c.dist > 6) continue;
        const hh = track.segs[i];
        if (c.s < hh.len - 1) opts.push({ seg: i, s: Math.min(hh.len, c.s + over), dir: 1 });
        if (c.s > 1) opts.push({ seg: i, s: Math.max(0, c.s - over), dir: -1 });
      }
      if (!opts.length) next.push({ seg: r.seg, s: s < 0 ? over : g.len - over, dir: -r.dir });
      else next.push(...opts);
    }
    hyps = next.slice(0, 6);
    out.push(hyps.map((r) => track.pos(r.seg, r.s)));
  }
  return out;
}

// ── The bot ───────────────────────────────────────────────────────────────────

export class Bot {
  // skill options:
  //   decideEvery: frames between plans (60 fps)
  //   delay: frames between seeing the world and the input taking effect
  //   noise: chance per plan of picking a merely decent plan instead of the best
  //   focus: how many of the most pressing enemies it keeps track of
  //   lapse: chance per second of a brief lapse in attention (no new plans)
  // The defaults aim at a competent human: ~200 ms reaction time, a handful of
  // threats tracked at once, the odd misjudgement.
  constructor(opts = {}) {
    this.decideEvery = opts.decideEvery ?? 6;
    this.delay = opts.delay ?? 12;
    this.noise = opts.noise ?? 0.12;
    this.focus = opts.focus ?? 6;
    this.lapse = opts.lapse ?? 0.25;
    this.lapseFrames = 0;
    this.rng = mulberry32(opts.seed ?? 12345);
    this.frame = 0;
    this.queue = []; // [frameDue, input]
    this.current = { dx: 1, dy: 0, jump: false };
    this.fieldKey = "";
    this.orbField = null;
    this.powerField = null;
    this.H1 = 0.3; // seconds of the first step of a plan
    this.H2 = 0.6; // seconds of the follow-up step
    this.h = 0.05; // prediction time step
  }

  act(game) {
    if (this.lapseFrames > 0) this.lapseFrames--;
    else if (this.rng() < this.lapse / 60) this.lapseFrames = 24;
    else if (this.frame % this.decideEvery === 0) {
      this.queue.push([this.frame + this.delay, this.plan(game)]);
    }
    let jump = false;
    while (this.queue.length && this.queue[0][0] <= this.frame) {
      const inp = this.queue.shift()[1];
      this.current = { dx: inp.dx, dy: inp.dy };
      if (inp.jump) jump = true;
    }
    this.frame++;
    return { dx: this.current.dx, dy: this.current.dy, jump };
  }

  updateFields(game) {
    const graph = graphFor(game.track);
    const orbs = game.pickups.filter((k) => k.kind === "orb");
    const powers = game.pickups.filter((k) => k.kind !== "orb");
    const key = game.pickups.map((k) => `${k.kind}${Math.round(k.x)},${Math.round(k.y)}`).join("|") + "#" + graph.N;
    if (key !== this.fieldKey || this.graph !== graph) {
      this.fieldKey = key;
      this.graph = graph;
      this.orbField = orbs.length ? graph.field(orbs) : null;
      this.powerField = powers.length ? graph.field(powers) : null;
    }
    return graph;
  }

  shipState(game) {
    const o = Object.create(Game.prototype);
    o.status = "playing";
    o.track = game.track;
    o.seg = game.seg;
    o.s = game.s;
    o.facing = game.facing;
    o.switchCooldown = game.switchCooldown;
    o.jumpCooldown = game.jumpCooldown;
    o.boost = game.boost;
    o.invulnerable = game.invulnerable;
    o.distance = 0;
    o.emit = noop;
    return o;
  }

  cloneShip(o) {
    const c = Object.create(Game.prototype);
    c.status = "playing";
    c.track = o.track;
    c.seg = o.seg;
    c.s = o.s;
    c.facing = o.facing;
    c.switchCooldown = o.switchCooldown;
    c.jumpCooldown = o.jumpCooldown;
    c.boost = o.boost;
    c.invulnerable = o.invulnerable;
    c.distance = o.distance;
    c.emit = noop;
    return c;
  }

  plan(game) {
    if (game.status !== "playing" && game.status !== "ready") return { dx: 1, dy: 0, jump: false };
    const graph = this.updateFields(game);
    const h = this.h;
    const n1 = Math.round(this.H1 / h);
    const n2 = Math.round(this.H2 / h);
    const steps = n1 + n2;
    const p0 = game.shipPos();
    const slowUntil = game.slow;

    // Enemies that could matter within the horizon.
    const horizon = this.H1 + this.H2;
    const reach = 300 * horizon * 1.6 + 40;
    const rel = [];
    for (const e of game.enemies) {
      const d = Math.hypot(e.x - p0.x, e.y - p0.y);
      let speed = e.sp;
      if (e.type === "drifter") speed = Math.hypot(e.vx, e.vy);
      if (e.type === "dasher") speed = 560;
      if (e.type === "splitter") speed = e.sp * 1.3;
      if (d - speed * horizon > reach) continue;
      e._urgency = d - speed * 0.6;
      rel.push(e);
    }
    // Only the most pressing few get the bot's full attention.
    rel.sort((a, b) => a._urgency - b._urgency);
    rel.length = Math.min(rel.length, this.focus);
    // Ship-independent predictions: drifters (straight lines) and riders.
    const fixed = []; // per enemy: array of positions per step (arrays of hyps)
    const homing = [];
    for (const e of rel) {
      if (e.type === "drifter") {
        const path = [];
        let x = e.x, y = e.y;
        for (let k = 1; k <= steps; k++) {
          const dt = h * (k * h <= slowUntil ? 0.4 : 1);
          x += e.vx * dt;
          y += e.vy * dt;
          path.push([{ x, y }]);
        }
        fixed.push({ r: e.r, path, unc: 0 });
      } else if (e.type === "rider") {
        fixed.push({ r: e.r, path: predictRider(game.track, e, steps, h, slowUntil), unc: 4 });
      } else if (e.type === "dasher" && e.state === "dash") {
        const path = [];
        let x = e.x, y = e.y, timer = e.timer;
        for (let k = 1; k <= steps; k++) {
          const dt = h * (k * h <= slowUntil ? 0.4 : 1);
          if (timer > 0) {
            x += e.ax * 560 * dt;
            y += e.ay * 560 * dt;
            timer -= dt;
          }
          path.push([{ x, y }]);
        }
        fixed.push({ r: e.r, path, unc: 0 });
      } else homing.push(e);
    }

    // Candidate first steps: each direction, with and without a jump, and
    // letting go of the keys.
    const firsts = [{ dx: 0, dy: 0, jump: false }];
    for (const [dx, dy] of DIRS) firsts.push({ dx, dy, jump: false });
    if (game.jumpCooldown <= this.delay / 60 && game.status === "playing") {
      for (const [dx, dy] of DIRS) firsts.push({ dx, dy, jump: true });
    }

    const goal = game.cfg.goal.type;
    const wantsOrbs = goal === "collect" || goal === "rush";
    const orbW = wantsOrbs ? 1.6 : 0.15;
    const D = this.orbField;
    const P = this.powerField;
    const startNode = graph.node(game.seg, game.s);
    const d0 = D ? D[startNode] : 0;
    const pw0 = P ? P[startNode] : Infinity;
    const orbs = game.pickups.filter((k) => k.kind === "orb");
    const powers = game.pickups.filter((k) => k.kind !== "orb");
    const invulnUntil = game.invulnerable;
    const shield = game.shield;

    const results = [];
    for (const f of firsts) {
      const base = this.shipState(game);
      let jumped = false;
      if (f.jump) {
        const before = base.seg;
        const bs = base.s;
        base.jumpCooldown = 0; // it will have cooled down by the time the input lands
        base.tryJump(f.dx, f.dy);
        if (base.seg === before && base.s === bs) continue; // no line to jump to
        jumped = true;
      }
      // First step trajectory.
      const traj1 = [];
      for (let k = 0; k < n1; k++) {
        if (f.dx || f.dy) base.steer(h, f.dx, f.dy);
        base.switchCooldown = Math.max(0, base.switchCooldown - h);
        base.jumpCooldown = Math.max(0, base.jumpCooldown - h);
        traj1.push(base.shipPos());
      }
      for (const [sx, sy] of DIRS) {
        const ship = this.cloneShip(base);
        const traj = traj1.slice();
        for (let k = 0; k < n2; k++) {
          ship.steer(h, sx, sy);
          ship.switchCooldown = Math.max(0, ship.switchCooldown - h);
          traj.push(ship.shipPos());
        }
        const invEnd = Math.max(invulnUntil, jumped ? T.JUMP_INVULNERABLE : 0);
        const score = this.evaluate(traj, ship, game, homing, fixed, invEnd, shield, slowUntil, {
          D, P, d0, pw0, orbs, powers, orbW, goal, graph, jumped,
        });
        results.push({ score, input: { dx: f.dx, dy: f.dy, jump: f.jump } });
      }
    }
    if (!results.length) return { dx: 1, dy: 0, jump: false };
    // Best of all follow-ups for each first step.
    const byFirst = new Map();
    for (const r of results) {
      const k = `${r.input.dx.toFixed(2)},${r.input.dy.toFixed(2)},${r.input.jump}`;
      if (!byFirst.has(k) || byFirst.get(k).score < r.score) byFirst.set(k, r);
    }
    const ranked = [...byFirst.values()].sort((a, b) => b.score - a.score);
    let choice = ranked[0];
    // Now and then settle for the runner-up, as long as it isn't a lot worse.
    if (ranked.length > 1 && this.rng() < this.noise && ranked[1].score > ranked[0].score - 150) choice = ranked[1];
    if (!choice.input.dx && !choice.input.dy && !choice.input.jump && game.status === "ready") return { dx: 1, dy: 0, jump: false };
    return choice.input;
  }

  evaluate(traj, ship, game, homing, fixed, invUntil, shield, slowUntil, ctx) {
    const h = this.h;
    const steps = traj.length;
    let danger = 0;
    let hitAt = -1;
    // Homing enemies follow the predicted ship.
    const hs = homing.map((e) => ({
      x: e.x, y: e.y, r: e.r, sp: e.sp, type: e.type, state: e.state, timer: e.timer, ax: e.ax, ay: e.ay, age: e.age, split: false,
    }));
    let minGap = Infinity;
    for (let k = 0; k < steps; k++) {
      const t = (k + 1) * h;
      const dt = h * (t <= slowUntil ? 0.4 : 1);
      const p = traj[k];
      const w = 1 - (0.5 * k) / steps; // nearer future counts more
      const unc = 3 + 25 * t; // our predictions get worse the further out
      for (const e of hs) {
        const dx = p.x - e.x, dy = p.y - e.y;
        const d = Math.hypot(dx, dy) || 1;
        if (e.type === "chaser" || e.type === "mini") {
          e.x += (dx / d) * e.sp * dt;
          e.y += (dy / d) * e.sp * dt;
        } else if (e.type === "splitter") {
          if (!e.split && d < 230 && e.age > 1.5) {
            e.split = true;
            e.sp *= 1.3;
            e.r = 6 + 10;
          }
          const s = e.split ? e.sp : e.sp * 0.7;
          e.x += (dx / d) * s * dt;
          e.y += (dy / d) * s * dt;
          e.age += dt;
        } else if (e.type === "dasher") {
          e.timer -= dt;
          if (e.state === "approach") {
            e.x += (dx / d) * e.sp * 0.6 * dt;
            e.y += (dy / d) * e.sp * 0.6 * dt;
            e.ax = dx / d;
            e.ay = dy / d;
            if (e.timer <= 0) {
              e.state = "aim";
              e.timer = 0.7;
            }
          } else if (e.state === "aim") {
            if (e.timer > 0.35) {
              e.ax = dx / d;
              e.ay = dy / d;
            }
            if (e.timer <= 0) {
              e.state = "dash";
              e.timer = 0.9;
            }
          } else if (e.timer > 0) {
            e.x += e.ax * 560 * dt;
            e.y += e.ay * 560 * dt;
          }
        }
        const gap = Math.hypot(p.x - e.x, p.y - e.y) - T.HIT_RADIUS - e.r;
        if (gap < minGap) minGap = gap;
        if (t > invUntil) {
          if (gap < 2 && hitAt < 0) hitAt = k;
          danger += w * 40 * Math.exp(-Math.max(0, gap - unc * 0.5) / 22);
        }
      }
      for (const f of fixed) {
        let best = Infinity;
        for (const q of f.path[k]) {
          const g = Math.hypot(p.x - q.x, p.y - q.y);
          if (g < best) best = g;
        }
        const gap = best - T.HIT_RADIUS - f.r - f.unc;
        if (gap < minGap) minGap = gap;
        if (t > invUntil) {
          if (gap < 2 && hitAt < 0) hitAt = k;
          danger += w * 40 * Math.exp(-Math.max(0, gap - unc * 0.3) / 18);
        }
      }
    }
    let score = 0;
    if (hitAt >= 0) score -= (shield ? 500 : 2500) * (1 - (0.4 * hitAt) / steps);
    score -= danger / steps * 8;

    // Long-range comfort: stay away from the crowd at the end of the plan.
    const pe = traj[steps - 1];
    let crowd = 0;
    for (const e of game.enemies) {
      const d = Math.hypot(e.x - pe.x, e.y - pe.y);
      if (d < 320) crowd += (320 - d) / 320;
    }
    score -= crowd * 18;

    // Progress.
    const endNode = ctx.graph.node(ship.seg, ship.s);
    if (ctx.D) {
      let got = -1;
      for (let k = 0; k < steps && got < 0; k++) {
        for (const o of ctx.orbs) if (Math.hypot(o.x - traj[k].x, o.y - traj[k].y) < T.PICKUP_RADIUS) got = k;
      }
      const dEnd = Math.min(ctx.D[endNode], ctx.d0 + 600);
      if (got >= 0) score += ctx.orbW * (300 + 200 * (1 - got / steps));
      else if (Number.isFinite(ctx.d0)) score += ctx.orbW * (ctx.d0 - dEnd);
    }
    if (ctx.P && ctx.pw0 < 450) {
      let got = false;
      for (let k = 0; k < steps && !got; k++) {
        for (const o of ctx.powers) if (Math.hypot(o.x - traj[k].x, o.y - traj[k].y) < T.PICKUP_RADIUS) got = true;
      }
      if (got) score += 250;
      else score += 0.5 * (ctx.pw0 - Math.min(ctx.P[endNode], ctx.pw0 + 600));
    }
    if (ctx.goal === "distance") score += ship.distance * 1.2;
    else score += ship.distance * 0.05; // keep moving rather than sit still
    if (ctx.jumped) score -= 15;
    return score;
  }
}
