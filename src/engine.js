// The Path Rider simulation: a ship that can only travel along the lines of a
// track, enemies that hunt it, and pickups to grab along the way. Nothing here
// touches the DOM, so it runs the same in the browser and in tests.
//
// Everything is in world units: a 1000 × 1000 box centred on the origin, with
// y growing downward.

import { mulberry32, randomSeed, weighted, range } from "./rng.js";

// ── Tuning ────────────────────────────────────────────────────────────────────

export const T = {
  SHIP_SPEED: 300, // world units per second along a segment
  SHIP_RADIUS: 11,
  // Hits are judged on a slightly smaller ship than the one drawn, so a graze
  // that only clips a wing doesn't count.
  HIT_RADIUS: 7,
  SWITCH_RADIUS: 30, // how close another segment must pass to turn onto it
  SWITCH_COOLDOWN: 0.12, // seconds between turns, so the ship doesn't flicker
  // The ship only moves along a direction that points at least this much the
  // way the player asks (a cosine: 0.25 is within about 75°).
  MIN_ALIGNMENT: 0.25,
  TURN_BIAS: 0.1, // turning onto another line must beat staying by this much
  END_EPSILON: 0.01,
  HIT_INVULNERABLE: 2.0,
  SAFE_RADIUS: 180, // enemies near the ship are cleared when it's hit
  JUMP_RANGE: 160,
  JUMP_COOLDOWN: 1.2,
  JUMP_INVULNERABLE: 0.3,
  SPAWN_MARGIN: 60, // enemies appear this far outside the box
  MIN_SEGMENT: 1,
  PICKUP_RADIUS: 24,
  COMBO_WINDOW: 2.5, // seconds between orbs to keep a combo going
  POWER_SECONDS: 5, // how long slow-mo and boost last
  WAVE_SECONDS: 10,
};

export const ENEMY_RADIUS = { chaser: 8, mini: 6, drifter: 9, dasher: 10, splitter: 15, rider: 9 };

// ── Track ─────────────────────────────────────────────────────────────────────

const EMPTY = [];

export class Track {
  constructor(paths) {
    this.paths = paths;
    this.segs = [];
    for (const p of paths) {
      const pts = p.points;
      for (let i = 0; i + 1 < pts.length; i++) {
        const [ax, ay] = pts[i];
        const [bx, by] = pts[i + 1];
        const len = Math.hypot(bx - ax, by - ay);
        if (len < T.MIN_SEGMENT) continue;
        this.segs.push({ ax, ay, bx, by, len, ux: (bx - ax) / len, uy: (by - ay) / len, color: p.color, width: p.width || 4 });
      }
    }
    this.total = this.segs.reduce((n, g) => n + g.len, 0);
    // A coarse spatial index: each cell lists every segment passing within
    // SWITCH_RADIUS of it, so "what's near the ship" doesn't scan the track.
    this.cell = 64;
    this.grid = new Map();
    const r = T.SWITCH_RADIUS + 2;
    this.segs.forEach((g, i) => {
      const x0 = Math.floor((Math.min(g.ax, g.bx) - r) / this.cell);
      const x1 = Math.floor((Math.max(g.ax, g.bx) + r) / this.cell);
      const y0 = Math.floor((Math.min(g.ay, g.by) - r) / this.cell);
      const y1 = Math.floor((Math.max(g.ay, g.by) + r) / this.cell);
      for (let cx = x0; cx <= x1; cx++) {
        for (let cy = y0; cy <= y1; cy++) {
          const k = this.key(cx, cy);
          let list = this.grid.get(k);
          if (!list) this.grid.set(k, (list = []));
          list.push(i);
        }
      }
    });
  }

  key(cx, cy) {
    return (cx + 512) * 4096 + (cy + 512);
  }

  // Indices of every segment that might pass within SWITCH_RADIUS of (x, y).
  near(x, y) {
    return this.grid.get(this.key(Math.floor(x / this.cell), Math.floor(y / this.cell))) || EMPTY;
  }

  // The distance along segment i of its point closest to (x, y), and how far
  // away that point is.
  closest(i, x, y) {
    const g = this.segs[i];
    const t = clamp(((x - g.ax) * (g.bx - g.ax) + (y - g.ay) * (g.by - g.ay)) / (g.len * g.len), 0, 1);
    const px = g.ax + (g.bx - g.ax) * t;
    const py = g.ay + (g.by - g.ay) * t;
    return { s: t * g.len, dist: Math.hypot(x - px, y - py), x: px, y: py };
  }

  pos(i, s) {
    const g = this.segs[i];
    const t = s / g.len;
    return { x: g.ax + (g.bx - g.ax) * t, y: g.ay + (g.by - g.ay) * t };
  }

  // A random point on the track, every unit of length equally likely.
  randomPoint(rng) {
    let t = rng() * this.total;
    for (let i = 0; i < this.segs.length; i++) {
      const g = this.segs[i];
      if (t <= g.len) return { seg: i, s: t, ...this.pos(i, t) };
      t -= g.len;
    }
    const last = this.segs.length - 1;
    return { seg: last, s: 0, ...this.pos(last, 0) };
  }

  // A random point at least minDist from (x, y), if one turns up quickly.
  randomPointAway(rng, x, y, minDist) {
    let best = null;
    for (let tries = 0; tries < 12; tries++) {
      const p = this.randomPoint(rng);
      const d = Math.hypot(p.x - x, p.y - y);
      if (d >= minDist) return p;
      if (!best || d > best.d) best = { ...p, d };
    }
    return best;
  }

  nearest(x, y) {
    let best = null;
    for (let i = 0; i < this.segs.length; i++) {
      const c = this.closest(i, x, y);
      if (!best || c.dist < best.dist) best = { seg: i, s: c.s, dist: c.dist };
    }
    return best;
  }
}

// ── Game ──────────────────────────────────────────────────────────────────────
//
// A config describes one round:
//   { mode, name, track: rng => paths, lives, goal, enemies, orbs, powerups, morph }
// goal:    { type: "survive", seconds } | { type: "collect", count, time? }
//          | { type: "distance", units, time? } | { type: "endless" } | { type: "rush", time }
// enemies: { mix: { chaser: 3, ... }, unlock?: { type: seconds }, speed: [from, to],
//            interval: [from, to], ramp: seconds to go from "from" to "to" }
// morph:   { every: seconds, track: (rng, n) => paths } swaps the track on a timer.

export class Game {
  constructor(cfg, seed = randomSeed()) {
    this.cfg = cfg;
    this.rng = mulberry32(seed);
    this.track = new Track(cfg.track(this.rng, 0));
    this.events = []; // { type, x?, y?, ... } for sound and effects to pick up
    this.status = this.track.segs.length ? "ready" : "empty"; // then playing, won, lost, over
    this.result = null; // { title, reason } once the round ends
    this.elapsed = 0;
    this.lives = cfg.lives ?? 3;
    this.maxLives = this.lives;
    this.livesLost = 0;
    const [sx, sy] = cfg.start || [0, 0]; // start on the track nearest this point
    const start = this.track.nearest(sx, sy) || { seg: 0, s: 0 };
    this.seg = start.seg;
    this.s = start.s;
    this.facing = 1;
    this.distance = 0;
    this.invulnerable = 0;
    this.switchCooldown = 0;
    this.jumpCooldown = 0;
    this.jumpTrail = null;
    this.enemies = [];
    this.spawnTimer = 1.5; // the first enemy arrives after a moment's grace
    this.wave = 1;
    this.waveBanner = 0;
    this.hitFlash = 0;
    this.pickups = [];
    this.orbs = 0;
    this.combo = 0;
    this.comboTimer = 0;
    this.bestCombo = 0;
    this.bonus = 0;
    this.shield = false;
    this.slow = 0; // seconds of slow-mo left
    this.boost = 0; // seconds of speed boost left
    this.powerTimer = range(this.rng, 7, 10);
    this.morphCount = 0;
    this.morphTimer = cfg.morph ? cfg.morph.every : Infinity;
    this.nextTrack = null; // the track about to replace this one, shown as a preview
    this.penalty = 0; // Orb Rush: seconds lost to hits
    this.kills = 0;
    if (this.status === "ready") this.fillOrbs();
  }

  get score() {
    return Math.floor(this.elapsed * 10 + this.distance / 10) + this.bonus;
  }

  get over() {
    return this.status === "won" || this.status === "lost" || this.status === "over";
  }

  // How far through its difficulty ramp the round is: 0 at the start, 1 at
  // the end of the ramp. Endless rounds keep climbing a little past 1.
  get difficulty() {
    const e = this.cfg.enemies;
    const d = this.elapsed / (e.ramp || 30);
    return this.cfg.goal.type === "endless" ? Math.min(d, 1.6) : Math.min(d, 1);
  }

  // Seconds left on the clock for goals that have one, else null.
  get timeLeft() {
    const g = this.cfg.goal;
    if (g.type === "survive") return Math.max(0, g.seconds - this.elapsed);
    if (g.type === "rush") return Math.max(0, g.time - this.elapsed - this.penalty);
    if (g.time) return Math.max(0, g.time - this.elapsed);
    return null;
  }

  shipPos() {
    return this.track.pos(this.seg, this.s);
  }

  emit(type, extra = {}) {
    this.events.push({ type, ...extra });
  }

  // ── Steering (from Path Rider in the Animator) ──

  switchCandidates() {
    if (this.status !== "playing" && this.status !== "ready") return EMPTY;
    const p = this.shipPos();
    return this.track.near(p.x, p.y).filter((i) => i !== this.seg && this.track.closest(i, p.x, p.y).dist <= T.SWITCH_RADIUS);
  }

  // The ways the ship can go from where it is, as [{ seg, s, dir, ux, uy }]:
  // either way along its own segment, or along any segment passing close by.
  moveOptions() {
    const out = [];
    const add = (seg, s) => {
      const g = this.track.segs[seg];
      if (s < g.len - T.END_EPSILON) out.push({ seg, s, dir: 1, ux: g.ux, uy: g.uy });
      if (s > T.END_EPSILON) out.push({ seg, s, dir: -1, ux: -g.ux, uy: -g.uy });
    };
    add(this.seg, this.s);
    // Balance fix: at the very end of its segment the ship may always carry on
    // onto a segment that starts right there, even during the switch cooldown.
    // Curves are made of many short segments, and without this the cooldown
    // set by each hop stalled the ship at every joint, so it crawled along
    // curves at a fraction of its speed.
    const g = this.track.segs[this.seg];
    const atEnd = this.s <= T.END_EPSILON || this.s >= g.len - T.END_EPSILON;
    if (this.switchCooldown === 0 || atEnd) {
      const p = this.shipPos();
      for (const i of this.switchCandidates()) {
        const c = this.track.closest(i, p.x, p.y);
        if (this.switchCooldown > 0) {
          const h = this.track.segs[i];
          if (c.dist > 1 || (c.s > T.END_EPSILON && c.s < h.len - T.END_EPSILON)) continue;
        }
        add(i, c.s);
      }
    }
    return out;
  }

  // The option heading most nearly along (dx, dy), a unit vector. Staying on
  // the current line wins near-ties, so the ship only turns when it's clearly
  // better.
  chooseMove(dx, dy) {
    let best = null;
    let bestScore = T.MIN_ALIGNMENT;
    for (const o of this.moveOptions()) {
      const score = o.ux * dx + o.uy * dy - (o.seg === this.seg ? 0 : T.TURN_BIAS);
      if (score >= bestScore) {
        best = o;
        bestScore = score;
      }
    }
    return best;
  }

  // Jump to the nearest other line in the direction asked (or the way the
  // ship faces), within JUMP_RANGE.
  tryJump(dx, dy) {
    if (this.status !== "playing" || this.jumpCooldown > 0) return;
    const g0 = this.track.segs[this.seg];
    if (dx === 0 && dy === 0) {
      dx = g0.ux * this.facing;
      dy = g0.uy * this.facing;
    }
    const n = Math.hypot(dx, dy);
    dx /= n;
    dy /= n;
    const p = this.shipPos();
    // Aim a little ahead, and land on the closest point of each line to that.
    const ax = p.x + dx * T.JUMP_RANGE * 0.5;
    const ay = p.y + dy * T.JUMP_RANGE * 0.5;
    let best = null;
    this.track.segs.forEach((g, i) => {
      if (i === this.seg) return;
      const c = this.track.closest(i, ax, ay);
      const vx = c.x - p.x;
      const vy = c.y - p.y;
      const d = Math.hypot(vx, vy);
      if (d < 1 || d > T.JUMP_RANGE) return;
      if ((vx * dx + vy * dy) / d < 0.3) return; // not the way we're heading
      if (!best || c.dist < best.dist) best = { seg: i, s: c.s, dist: c.dist, x: c.x, y: c.y, d };
    });
    if (!best) {
      this.emit("nojump", { x: p.x, y: p.y });
      return;
    }
    this.jumpTrail = { x1: p.x, y1: p.y, x2: best.x, y2: best.y, t: 0.3 };
    this.seg = best.seg;
    this.s = best.s;
    this.distance += best.d;
    this.jumpCooldown = T.JUMP_COOLDOWN * (this.boost > 0 ? 0.5 : 1);
    this.switchCooldown = T.SWITCH_COOLDOWN;
    this.invulnerable = Math.max(this.invulnerable, T.JUMP_INVULNERABLE);
    this.emit("jump", { x: best.x, y: best.y });
  }

  // ── Simulation ──

  // input: { dx, dy, jump } where (dx, dy) is the direction the player is
  // pressing (any length; zero for none) and jump is true on the frame Space
  // (or the jump button) went down.
  update(dt, input) {
    if (this.status === "ready") {
      if (input.dx || input.dy || input.jump) {
        this.status = "playing";
        this.emit("start");
      } else return;
    }
    if (this.status !== "playing") return;

    this.elapsed += dt;
    this.invulnerable = Math.max(0, this.invulnerable - dt);
    this.switchCooldown = Math.max(0, this.switchCooldown - dt);
    this.waveBanner = Math.max(0, this.waveBanner - dt);
    this.hitFlash = Math.max(0, this.hitFlash - dt);
    this.jumpCooldown = Math.max(0, this.jumpCooldown - dt);
    this.slow = Math.max(0, this.slow - dt);
    this.boost = Math.max(0, this.boost - dt);
    this.comboTimer = Math.max(0, this.comboTimer - dt);
    if (this.comboTimer === 0) this.combo = 0;
    if (this.jumpTrail && (this.jumpTrail.t -= dt) <= 0) this.jumpTrail = null;

    const wave = Math.floor(this.elapsed / T.WAVE_SECONDS) + 1;
    if (wave > this.wave) {
      this.wave = wave;
      this.waveBanner = 1.4;
      this.emit("wave", { wave });
    }

    if (input.jump) this.tryJump(input.dx, input.dy);
    this.steer(dt, input.dx, input.dy);
    this.updateMorph(dt);
    this.spawn(dt);
    this.moveEnemies(dt);
    this.collect();
    this.checkHits();
    this.checkGoal();
  }

  steer(dt, dx, dy) {
    if (!dx && !dy) return;
    const n = Math.hypot(dx, dy);
    const move = this.chooseMove(dx / n, dy / n);
    if (!move) return;
    if (move.seg !== this.seg) {
      this.seg = move.seg;
      this.switchCooldown = T.SWITCH_COOLDOWN;
    }
    const g = this.track.segs[this.seg];
    const speed = T.SHIP_SPEED * (this.boost > 0 ? 1.6 : 1);
    this.s = clamp(move.s + move.dir * speed * dt, 0, g.len);
    this.distance += Math.abs(this.s - move.s);
    this.facing = move.dir;
  }

  updateMorph(dt) {
    const m = this.cfg.morph;
    if (!m) return;
    this.morphTimer -= dt;
    if (this.morphTimer <= 2.5 && !this.nextTrack) {
      this.nextTrack = new Track(m.track(this.rng, this.morphCount + 1));
      this.emit("shiftwarn");
    }
    if (this.morphTimer <= 0 && this.nextTrack) {
      const p = this.shipPos();
      this.track = this.nextTrack;
      this.nextTrack = null;
      this.morphCount++;
      this.morphTimer = m.every;
      const near = this.track.nearest(p.x, p.y);
      this.seg = near.seg;
      this.s = near.s;
      this.switchCooldown = T.SWITCH_COOLDOWN;
      this.invulnerable = Math.max(this.invulnerable, 0.8);
      this.enemies = this.enemies.filter((e) => e.type !== "rider");
      this.pickups = this.pickups.filter((k) => k.kind !== "orb");
      this.pickups.forEach((k) => {
        const q = this.track.nearest(k.x, k.y);
        Object.assign(k, this.track.pos(q.seg, q.s));
      });
      this.fillOrbs();
      const q = this.shipPos();
      this.emit("shift", { x: q.x, y: q.y });
    }
  }

  spawn(dt) {
    const e = this.cfg.enemies;
    const d = this.difficulty;
    const interval = Math.max(0.3, lerp(e.interval[0], e.interval[1], Math.min(d, 1)) / (1 + Math.max(0, d - 1)));
    this.spawnTimer -= dt;
    while (this.spawnTimer <= 0) {
      this.spawnEnemy();
      this.spawnTimer += interval;
    }

    // Power-ups now and then, one at a time.
    if (this.cfg.powerups !== false) {
      this.powerTimer -= dt;
      if (this.powerTimer <= 0) {
        this.powerTimer = range(this.rng, 9, 14);
        if (!this.pickups.some((k) => k.kind !== "orb")) {
          const p = this.shipPos();
          const at = this.track.randomPointAway(this.rng, p.x, p.y, 200);
          const kind = weighted(this.rng, { shield: 3, slow: 3, bomb: 2, boost: 3, ...(this.cfg.powerupMix || {}) });
          this.pickups.push({ kind, x: at.x, y: at.y, age: 0, life: 10 });
          this.emit("powerspawn", { x: at.x, y: at.y });
        }
      }
    }
    for (const k of this.pickups) k.age += dt;
    this.pickups = this.pickups.filter((k) => k.kind === "orb" || k.age < k.life);
  }

  enemySpeed() {
    const e = this.cfg.enemies;
    const d = this.difficulty;
    return lerp(e.speed[0], e.speed[1], Math.min(d, 1)) * (1 + 0.25 * Math.max(0, d - 1));
  }

  spawnEnemy() {
    const e = this.cfg.enemies;
    const mix = {};
    for (const k in e.mix) if (!e.unlock || !(k in e.unlock) || this.elapsed >= e.unlock[k]) mix[k] = e.mix[k];
    const type = weighted(this.rng, mix);
    const p = this.shipPos();
    const sp = this.enemySpeed();
    if (type === "rider") {
      const at = this.track.randomPointAway(this.rng, p.x, p.y, 350);
      this.enemies.push({ type, x: at.x, y: at.y, seg: at.seg, s: at.s, dir: this.rng() < 0.5 ? 1 : -1, age: 0, r: ENEMY_RADIUS.rider, sp: Math.min(240, sp * 1.5) });
      this.emit("riderspawn", { x: at.x, y: at.y });
      return;
    }
    const edge = 500 + T.SPAWN_MARGIN;
    const along = this.rng() * 1000 - 500;
    const side = Math.floor(this.rng() * 4);
    const x = side === 0 ? along : side === 1 ? edge : side === 2 ? along : -edge;
    const y = side === 0 ? -edge : side === 1 ? along : side === 2 ? edge : along;
    const en = { type, x, y, age: 0, r: ENEMY_RADIUS[type], sp };
    if (type === "drifter") {
      // Straight across the field, aimed roughly where the ship is now.
      const tx = p.x + range(this.rng, -90, 90) - x;
      const ty = p.y + range(this.rng, -90, 90) - y;
      const n = Math.hypot(tx, ty) || 1;
      en.vx = (tx / n) * sp * 1.8;
      en.vy = (ty / n) * sp * 1.8;
    } else if (type === "dasher") {
      en.state = "approach";
      en.timer = range(this.rng, 1.2, 2.2);
    }
    this.enemies.push(en);
  }

  moveEnemies(dt) {
    const p = this.shipPos();
    const edt = dt * (this.slow > 0 ? 0.4 : 1);
    const born = [];
    for (const e of this.enemies) {
      e.age += edt;
      const dx = p.x - e.x;
      const dy = p.y - e.y;
      const d = Math.hypot(dx, dy) || 1;
      switch (e.type) {
        case "chaser":
        case "mini":
          e.x += (dx / d) * e.sp * edt;
          e.y += (dy / d) * e.sp * edt;
          break;
        case "splitter":
          e.x += (dx / d) * e.sp * 0.7 * edt;
          e.y += (dy / d) * e.sp * 0.7 * edt;
          if (d < 230 && e.age > 1.5) {
            e.dead = true;
            const base = Math.atan2(dy, dx);
            for (const off of [-0.7, 0, 0.7]) {
              const a = base + off;
              born.push({ type: "mini", x: e.x + Math.cos(a) * 14, y: e.y + Math.sin(a) * 14, age: 0, r: ENEMY_RADIUS.mini, sp: e.sp * 1.3 });
            }
            this.emit("split", { x: e.x, y: e.y });
          }
          break;
        case "drifter":
          e.x += e.vx * edt;
          e.y += e.vy * edt;
          if (Math.abs(e.x) > 640 || Math.abs(e.y) > 640) e.dead = true;
          break;
        case "dasher":
          e.timer -= edt;
          if (e.state === "approach") {
            e.x += (dx / d) * e.sp * 0.6 * edt;
            e.y += (dy / d) * e.sp * 0.6 * edt;
            e.ax = dx / d;
            e.ay = dy / d;
            if (e.timer <= 0) {
              e.state = "aim";
              e.timer = 0.7;
              this.emit("aim", { x: e.x, y: e.y });
            }
          } else if (e.state === "aim") {
            // Lock on during the first half of the wind-up, then commit.
            if (e.timer > 0.35) {
              e.ax = dx / d;
              e.ay = dy / d;
            }
            if (e.timer <= 0) {
              e.state = "dash";
              e.timer = 0.9;
              this.emit("dash", { x: e.x, y: e.y });
            }
          } else {
            e.x += e.ax * 560 * edt;
            e.y += e.ay * 560 * edt;
            if (e.timer <= 0) {
              e.state = "approach";
              e.timer = range(this.rng, 1.4, 2.4);
            }
            if (Math.abs(e.x) > 700 || Math.abs(e.y) > 700) e.dead = true;
          }
          break;
        case "rider":
          this.moveRider(e, edt, p);
          if (e.age > 14) e.dead = true;
          break;
      }
    }
    this.enemies = this.enemies.filter((e) => !e.dead).concat(born);
  }

  // Riders travel the track like the ship does, picking turns that head
  // toward the ship more often than not.
  moveRider(e, dt, ship) {
    const tr = this.track;
    if (e.seg >= tr.segs.length) {
      e.dead = true;
      return;
    }
    e.s += e.dir * e.sp * dt;
    let g = tr.segs[e.seg];
    for (let hops = 0; hops < 3 && (e.s < 0 || e.s > g.len); hops++) {
      const over = e.s < 0 ? -e.s : e.s - g.len;
      const end = e.s < 0 ? { x: g.ax, y: g.ay } : { x: g.bx, y: g.by };
      const opts = [];
      for (const i of tr.near(end.x, end.y)) {
        if (i === e.seg) continue;
        const c = tr.closest(i, end.x, end.y);
        if (c.dist > 6) continue;
        const h = tr.segs[i];
        if (c.s < h.len - 1) opts.push({ seg: i, s: c.s, dir: 1, ux: h.ux, uy: h.uy });
        if (c.s > 1) opts.push({ seg: i, s: c.s, dir: -1, ux: -h.ux, uy: -h.uy });
      }
      if (opts.length === 0) {
        e.dir = -e.dir;
        e.s = e.s < 0 ? over : g.len - over;
      } else {
        let o;
        if (this.rng() < 0.65) {
          const tx = ship.x - end.x;
          const ty = ship.y - end.y;
          o = opts.reduce((a, b) => (b.ux * tx + b.uy * ty > a.ux * tx + a.uy * ty ? b : a));
        } else {
          o = opts[Math.floor(this.rng() * opts.length)];
        }
        e.seg = o.seg;
        e.dir = o.dir;
        e.s = o.s + o.dir * over;
        g = tr.segs[e.seg];
      }
      e.s = clamp(e.s, -g.len, 2 * g.len);
    }
    e.s = clamp(e.s, 0, g.len);
    const q = tr.pos(e.seg, e.s);
    e.x = q.x;
    e.y = q.y;
  }

  // Keep the configured number of orbs on the track.
  fillOrbs() {
    const want = this.cfg.orbs ?? 2;
    const p = this.shipPos();
    while (this.pickups.filter((k) => k.kind === "orb").length < want) {
      const at = this.track.randomPointAway(this.rng, p.x, p.y, 180);
      this.pickups.push({ kind: "orb", x: at.x, y: at.y, age: 0, life: Infinity });
    }
  }

  collect() {
    const p = this.shipPos();
    let gotOrb = false;
    this.pickups = this.pickups.filter((k) => {
      if (Math.hypot(k.x - p.x, k.y - p.y) > T.PICKUP_RADIUS) return true;
      if (k.kind === "orb") {
        this.orbs++;
        this.combo = this.comboTimer > 0 ? Math.min(this.combo + 1, 5) : 1;
        this.comboTimer = T.COMBO_WINDOW;
        this.bestCombo = Math.max(this.bestCombo, this.combo);
        const pts = 50 * this.combo;
        this.bonus += pts;
        gotOrb = true;
        this.emit("orb", { x: k.x, y: k.y, combo: this.combo, points: pts });
      } else {
        this.applyPower(k.kind, p);
      }
      return false;
    });
    if (gotOrb) this.fillOrbs();
  }

  applyPower(kind, p) {
    if (kind === "shield") this.shield = true;
    else if (kind === "slow") this.slow = T.POWER_SECONDS;
    else if (kind === "boost") this.boost = T.POWER_SECONDS;
    else if (kind === "bomb") {
      const n = this.enemies.length;
      for (const e of this.enemies) this.emit("pop", { x: e.x, y: e.y, enemy: e.type });
      this.enemies = [];
      this.kills += n;
      this.bonus += 20 * n;
      this.emit("bomb", { x: p.x, y: p.y, count: n });
    }
    this.bonus += 25;
    this.emit("power", { kind, x: p.x, y: p.y });
  }

  checkHits() {
    if (this.invulnerable > 0) return;
    const p = this.shipPos();
    const hit = this.enemies.find((e) => Math.hypot(e.x - p.x, e.y - p.y) < T.HIT_RADIUS + e.r);
    if (!hit) return;
    // Clear the crowd around the ship so it isn't hit again the moment its
    // safety wears off.
    this.enemies = this.enemies.filter((e) => {
      const keep = Math.hypot(e.x - p.x, e.y - p.y) > T.SAFE_RADIUS;
      if (!keep) this.emit("pop", { x: e.x, y: e.y, enemy: e.type });
      return keep;
    });
    if (this.shield) {
      this.shield = false;
      this.invulnerable = 1;
      this.emit("shieldbreak", { x: p.x, y: p.y });
      return;
    }
    this.combo = 0;
    this.comboTimer = 0;
    this.hitFlash = 0.4;
    this.livesLost++;
    if (this.cfg.goal.type === "rush") {
      this.penalty += 5;
      this.invulnerable = 1.5;
      this.emit("hit", { x: p.x, y: p.y, penalty: 5 });
      return;
    }
    this.lives--;
    this.emit("hit", { x: p.x, y: p.y });
    if (this.lives <= 0) this.finish("lost", "Out of lives");
    else this.invulnerable = T.HIT_INVULNERABLE;
  }

  checkGoal() {
    if (this.status !== "playing") return;
    const g = this.cfg.goal;
    const left = this.timeLeft;
    if (g.type === "survive" && left === 0) this.finish("won", `Survived ${g.seconds} seconds`);
    else if (g.type === "collect" && this.orbs >= g.count) this.finish("won", `Collected ${g.count} orbs`);
    else if (g.type === "distance" && this.distance >= g.units) this.finish("won", `Rode ${g.units} units`);
    else if (g.type === "rush" && left === 0) this.finish("over", `${this.orbs} orbs in ${g.time} seconds`);
    else if ((g.type === "collect" || g.type === "distance") && left === 0) this.finish("lost", "Out of time");
  }

  finish(status, reason) {
    this.status = status;
    if (status === "lost" && this.cfg.goal.type === "endless") this.status = "over";
    this.result = { reason };
    this.emit(this.status === "won" ? "win" : this.status === "over" ? "over" : "lose");
  }

  // Campaign stars: one for clearing, one for losing at most one life, one
  // for a flawless run.
  get stars() {
    if (this.status !== "won") return 0;
    return 1 + (this.livesLost <= 1 ? 1 : 0) + (this.livesLost === 0 ? 1 : 0);
  }
}

export function clamp(x, lo, hi) {
  return x < lo ? lo : x > hi ? hi : x;
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}
