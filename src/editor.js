// Draw Mode: players sketch their own track with mouse or finger, then ride it.
//
// The editor draws onto the game's canvas (main.js calls editor.draw() each
// frame while the "edit" scene is up) and wires up the toolbar in
// #screen-edit. Strokes are kept as track paths, { points, color, width }, in
// the same 1000 × 1000 world the engine uses.

import { Track } from "./engine.js";
import { curve, line, circle, poly, star, PALETTES } from "./tracks.js";

export const LIMIT = 460; // strokes stay inside ±LIMIT
export const MIN_GAP = 12; // simplified strokes keep points at least this far apart
export const SNAP = 25; // stroke ends this close to a line snap onto it
export const MIN_TOTAL = 900; // world units of line needed before you can play
const MAX_PATHS = 80;
const MAX_POINTS = 400;
const SLOTS = 3;
const { PI, cos, sin, hypot, min, max, abs } = Math;

export const COLORS = ["#3ae0ff", "#ff5bd6", "#5bff9d", "#ffb43a", "#b45bff", "#ffe45b", "#ff5b6e", "#f2f2ff"];

export const GOALS = [
  { key: "survive", label: "Survive 30s", goal: { type: "survive", seconds: 30 } },
  { key: "collect", label: "Collect 10 orbs", goal: { type: "collect", count: 10 } },
  { key: "endless", label: "Endless", goal: { type: "endless" } },
];

const TOOLS = ["draw", "line", "circle", "square", "star"];

// ── Geometry ──────────────────────────────────────────────────────────────────

const clampV = (v) => (v < -LIMIT ? -LIMIT : v > LIMIT ? LIMIT : v);
const round1 = (v) => Math.round(v * 10) / 10;
export const clampPoint = ([x, y]) => [round1(clampV(x)), round1(clampV(y))];

function segDist(p, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const L = dx * dx + dy * dy;
  const t = L ? max(0, min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)) : 0;
  const q = [a[0] + dx * t, a[1] + dy * t];
  return { d: hypot(p[0] - q[0], p[1] - q[1]), q };
}

// Ramer–Douglas–Peucker: drop points that sit within eps of the line through
// their neighbours.
export function rdp(pts, eps) {
  if (pts.length < 3) return pts.slice();
  let best = -1;
  let bi = 0;
  const a = pts[0];
  const b = pts[pts.length - 1];
  for (let i = 1; i < pts.length - 1; i++) {
    const d = segDist(pts[i], a, b).d;
    if (d > best) {
      best = d;
      bi = i;
    }
  }
  if (best <= eps) return [a, b];
  const left = rdp(pts.slice(0, bi + 1), eps);
  return left.slice(0, -1).concat(rdp(pts.slice(bi), eps));
}

// Clamp, smooth out jitter, and keep points at least MIN_GAP apart (the first
// and last points always stay).
export function simplify(raw) {
  const pts = rdp(raw.map(clampPoint), 2.5);
  if (pts.length < 2) return pts;
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i];
    const lastKept = out[out.length - 1];
    if (i === pts.length - 1) {
      if (hypot(p[0] - lastKept[0], p[1] - lastKept[1]) < MIN_GAP && out.length > 1) out[out.length - 1] = p;
      else out.push(p);
    } else if (hypot(p[0] - lastKept[0], p[1] - lastKept[1]) >= MIN_GAP) out.push(p);
  }
  if (out.length > MAX_POINTS) return out.filter((_, i) => i % Math.ceil(out.length / MAX_POINTS) === 0 || i === out.length - 1);
  return out;
}

export const pathLength = (pts) => pts.reduce((n, p, i) => (i ? n + hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0), 0);

// The closest point on any path within `radius` of p, preferring another
// line's end so strokes join up neatly. Returns [x, y] or null.
export function snapPoint(paths, p, radius = SNAP) {
  let best = null;
  let bestD = radius;
  for (const path of paths) {
    const pts = path.points;
    for (const e of [pts[0], pts[pts.length - 1]]) {
      const d = hypot(e[0] - p[0], e[1] - p[1]);
      if (d < bestD) {
        bestD = d;
        best = e;
      }
    }
  }
  if (best) return [best[0], best[1]];
  bestD = radius;
  for (const path of paths) {
    const pts = path.points;
    for (let i = 0; i + 1 < pts.length; i++) {
      const { d, q } = segDist(p, pts[i], pts[i + 1]);
      if (d < bestD) {
        bestD = d;
        best = q;
      }
    }
  }
  return best ? [round1(best[0]), round1(best[1])] : null;
}

// A shape stamp centred on (cx, cy), shrunk or nudged to stay inside the box.
export function stampShape(kind, cx, cy, r) {
  r = max(30, min(r, 440));
  cx = max(-LIMIT + r, min(LIMIT - r, cx));
  cy = max(-LIMIT + r, min(LIMIT - r, cy));
  let pts;
  if (kind === "circle") pts = circle(r, cx, cy);
  else if (kind === "square") pts = poly(4, r, PI / 4, cx, cy);
  else pts = star(5, r, r * 0.45, -PI / 2, cx, cy);
  return pts.map(clampPoint);
}

// ── Example drawings ──────────────────────────────────────────────────────────

const arc = (cx, cy, r, a0, a1, steps = 24) => curve((t) => [cx + r * cos(t), cy + r * sin(t)], steps, a0, a1);

function stadium(r) {
  return [...arc(200, 0, r, -PI / 2, PI / 2), ...arc(-200, 0, r, PI / 2, (3 * PI) / 2), [200, -r]];
}

export const EXAMPLES = [
  {
    name: "Flower",
    make: () => {
      const pal = PALETTES.garden;
      const out = [{ points: circle(110), color: pal[2] }];
      for (let i = 0; i < 6; i++) {
        const a = (i * PI) / 3 - PI / 2;
        out.push({ points: circle(150, 270 * cos(a), 270 * sin(a)), color: pal[i % 2 === 0 ? 0 : 3] });
      }
      return out;
    },
  },
  {
    name: "House",
    make: () => {
      const pal = PALETTES.forge;
      return [
        { points: [[-260, -40], [260, -40], [260, 380], [-260, 380], [-260, -40]], color: pal[0] },
        { points: [[-320, -40], [0, -400], [320, -40]], color: pal[3] },
        { points: [[150, -231], [150, -320], [220, -320], [220, -152]], color: pal[1] },
        { points: [[-60, 380], [-60, 200], [60, 200], [60, 380]], color: pal[2] },
        { points: [[-210, 40], [-90, 40], [-90, 160], [-210, 160], [-210, 40]], color: "#3ae0ff" },
        { points: [[90, 40], [210, 40], [210, 160], [90, 160], [90, 40]], color: "#3ae0ff" },
        { points: line(-260, 100, 260, 100), color: pal[1] },
      ];
    },
  },
  {
    name: "Racetrack",
    make: () => {
      const pal = PALETTES.wave;
      return [
        { points: stadium(250), color: pal[0] },
        { points: stadium(110), color: pal[2] },
        { points: line(0, -250, 0, -110), color: pal[1] },
        { points: line(0, 110, 0, 250), color: pal[1] },
        { points: line(-450, 0, -310, 0), color: pal[3] },
        { points: line(310, 0, 450, 0), color: pal[3] },
      ];
    },
  },
].map((ex) => ({ ...ex, paths: () => ex.make().map((p) => ({ points: p.points.map(clampPoint), color: p.color, width: 4 })) }));

// ── Configs and saving ────────────────────────────────────────────────────────

const copyPaths = (paths) => paths.map((p) => ({ points: p.points.map((q) => [q[0], q[1]]), color: p.color, width: 4 }));

export function customConfig(paths, goalKey = "survive") {
  const g = GOALS.find((x) => x.key === goalKey) || GOALS[0];
  const snapshot = copyPaths(paths);
  const endless = g.key === "endless";
  return {
    mode: "custom",
    name: "My Track",
    tip: "You drew it, now ride it!",
    track: () => copyPaths(snapshot),
    goal: { ...g.goal },
    goalKey: g.key,
    lives: 3,
    orbs: g.key === "collect" ? 3 : 2,
    enemies: endless
      ? { mix: { chaser: 3, drifter: 2, rider: 1, dasher: 1 }, speed: [45, 110], interval: [2, 0.8], ramp: 90, unlock: { rider: 15, dasher: 35 } }
      : { mix: { chaser: 3, drifter: 2, rider: 1 }, speed: [45, 90], interval: [2, 1.1], ramp: 40, unlock: { rider: 12 } },
  };
}

// Compact form for localStorage: integer coordinates.
function packDrawing(paths, goalKey) {
  return { goal: goalKey, t: Date.now(), paths: paths.map((p) => ({ c: p.color, p: p.points.map(([x, y]) => [Math.round(x), Math.round(y)]) })) };
}

function unpackDrawing(d) {
  if (!d || !Array.isArray(d.paths)) return null;
  const paths = [];
  for (const p of d.paths.slice(0, MAX_PATHS)) {
    if (!p || !Array.isArray(p.p)) continue;
    const pts = p.p.filter((q) => Array.isArray(q) && Number.isFinite(q[0]) && Number.isFinite(q[1])).map(clampPoint);
    if (pts.length >= 2) paths.push({ points: pts, color: typeof p.c === "string" ? p.c : COLORS[0], width: 4 });
  }
  return { paths, goal: GOALS.some((g) => g.key === d.goal) ? d.goal : "survive" };
}

// ── Editor ────────────────────────────────────────────────────────────────────

const $ = (sel) => document.querySelector(sel);

export class Editor {
  // opts: { canvas, renderer, save, persist(), click(), isActive(), onPlay(cfg), onBack() }
  constructor(opts) {
    Object.assign(this, opts);
    if (!Array.isArray(this.save.drawings)) this.save.drawings = [];
    this.paths = [];
    this.history = [];
    this.tool = "draw";
    this.colorIndex = 0;
    this.goalKey = "survive";
    this.drag = null;
    this.snapHint = null;
    this.track = null; // engine Track of the drawing, for length and start point
    this.start = null;
    this.toastTimer = 0;
    this.confirmSlot = -1;
    this.changed();
    this.bindPointer();
    this.bindUI();
  }

  // ── State ──

  changed() {
    this.track = new Track(this.paths);
    const n = this.track.segs.length ? this.track.nearest(0, 0) : null;
    if (n) {
      const g = this.track.segs[n.seg];
      this.start = { ...this.track.pos(n.seg, n.s), ux: g.ux, uy: g.uy };
    } else this.start = null;
    this.updateMeter();
  }

  remember() {
    this.history.push(JSON.stringify(this.paths));
    if (this.history.length > 60) this.history.shift();
    this.updateUndo();
  }

  setPaths(paths) {
    this.remember();
    this.paths = paths;
    this.changed();
  }

  addPath(points) {
    if (this.paths.length >= MAX_PATHS) {
      this.toast("That's a lot of lines! Undo or clear some first.");
      return;
    }
    this.remember();
    this.paths.push({ points, color: COLORS[this.colorIndex], width: 4 });
    this.changed();
  }

  undo() {
    if (!this.history.length) return;
    this.paths = JSON.parse(this.history.pop());
    this.changed();
    this.updateUndo();
  }

  clear() {
    if (!this.paths.length) return;
    this.setPaths([]);
    this.toast("Cleared. Undo brings it back.");
  }

  // ── Opening and playing ──

  open() {
    this.drag = null;
    this.snapHint = null;
    this.closeTracks();
    this.updateGoal();
    this.updateUndo();
    this.updateMeter();
    // Start new players off with something to look at.
    if (!this.paths.length && !this.history.length && !this.save.drawings.some(Boolean)) this.paths = EXAMPLES[0].paths();
    this.changed();
  }

  play() {
    const total = this.track.total;
    if (total < MIN_TOTAL) {
      const pct = Math.floor((100 * total) / MIN_TOTAL);
      this.toast(total < 1 ? "Draw some lines first, then press Play!" : `Your track is a bit short. Draw some more! (${pct}%)`);
      return;
    }
    this.onPlay(customConfig(this.paths, this.goalKey));
  }

  // ── Pointer drawing ──

  toWorld(e) {
    const b = this.canvas.getBoundingClientRect();
    const r = this.renderer;
    return [(e.clientX - b.left - r.fx - r.F / 2) / r.k, (e.clientY - b.top - r.fy - r.F / 2) / r.k];
  }

  bindPointer() {
    const c = this.canvas;
    c.addEventListener("pointerdown", (e) => {
      if (!this.isActive() || this.drag || this.tracksOpen) return;
      if (e.pointerType === "mouse" && e.button !== 0) return;
      const w = this.toWorld(e);
      if (abs(w[0]) > LIMIT + 70 || abs(w[1]) > LIMIT + 70) return; // well outside the field
      const p = clampPoint(w);
      e.preventDefault();
      c.setPointerCapture?.(e.pointerId);
      const t = this.tool;
      if (t === "draw") this.drag = { tool: t, id: e.pointerId, raw: [p] };
      else if (t === "line") this.drag = { tool: t, id: e.pointerId, a: p, b: p };
      else this.drag = { tool: t, id: e.pointerId, c: p, r: 0 };
      this.updateSnapHint(p);
    });
    c.addEventListener("pointermove", (e) => {
      const d = this.drag;
      if (!d || e.pointerId !== d.id) return;
      const p = clampPoint(this.toWorld(e));
      if (d.tool === "draw") {
        const last = d.raw[d.raw.length - 1];
        if (hypot(p[0] - last[0], p[1] - last[1]) >= 3) d.raw.push(p);
      } else if (d.tool === "line") d.b = p;
      else d.r = hypot(p[0] - d.c[0], p[1] - d.c[1]);
      this.updateSnapHint(p);
    });
    const end = (e) => {
      const d = this.drag;
      if (!d || e.pointerId !== d.id) return;
      this.drag = null;
      this.snapHint = null;
      if (e.type === "pointercancel") return;
      this.commit(d);
    };
    c.addEventListener("pointerup", end);
    c.addEventListener("pointercancel", end);
    window.addEventListener("keydown", (e) => {
      if (!this.isActive()) return;
      if ((e.ctrlKey || e.metaKey) && (e.key === "z" || e.key === "Z")) {
        e.preventDefault();
        this.undo();
      }
    });
  }

  updateSnapHint(p) {
    const d = this.drag;
    this.snapHint = d && (d.tool === "draw" || d.tool === "line") ? snapPoint(this.paths, p) : null;
  }

  commit(d) {
    if (d.tool === "draw") {
      let pts = simplify(d.raw);
      if (pts.length < 2 || pathLength(pts) < 15) return;
      const s = snapPoint(this.paths, pts[0]);
      if (s) pts[0] = s;
      const first = pts[0];
      const last = pts[pts.length - 1];
      if (pathLength(pts) > 120 && hypot(last[0] - first[0], last[1] - first[1]) < SNAP) pts[pts.length - 1] = [first[0], first[1]];
      else {
        const t = snapPoint(this.paths, last);
        if (t) pts[pts.length - 1] = t;
      }
      // Snapping can squeeze the last two points together.
      if (pts.length > 2 && hypot(pts[pts.length - 1][0] - pts[pts.length - 2][0], pts[pts.length - 1][1] - pts[pts.length - 2][1]) < 4) pts.splice(pts.length - 2, 1);
      this.addPath(pts);
    } else if (d.tool === "line") {
      const a = snapPoint(this.paths, d.a) || d.a;
      const b = snapPoint(this.paths, d.b) || d.b;
      if (hypot(b[0] - a[0], b[1] - a[1]) < 20) return;
      this.addPath([a, b]);
    } else {
      this.addPath(stampShape(d.tool, d.c[0], d.c[1], d.r < 15 ? 110 : d.r));
    }
    this.click?.();
  }

  // The stroke being drawn, as points.
  previewPoints() {
    const d = this.drag;
    if (!d) return null;
    if (d.tool === "draw") return d.raw;
    if (d.tool === "line") return [d.a, d.b];
    return stampShape(d.tool, d.c[0], d.c[1], d.r < 15 ? 110 : d.r);
  }

  // ── Drawing ──

  draw(now) {
    const { ctx, dpr, W, H, F, fx, fy, k } = this.renderer;
    const t = now / 1000;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.fillStyle = "#03030a";
    ctx.fillRect(0, 0, W, H);
    ctx.save();
    ctx.beginPath();
    ctx.rect(fx, fy, F, F);
    ctx.clip();
    ctx.fillStyle = "#07070f";
    ctx.fillRect(fx, fy, F, F);
    ctx.setTransform(dpr * k, 0, 0, dpr * k, dpr * (fx + F / 2), dpr * (fy + F / 2));
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    // Grid: faint every 50, a little brighter every 250, and the edge of the drawable box.
    ctx.lineWidth = 1.5;
    for (const [step, alpha] of [
      [50, 0.05],
      [250, 0.1],
    ]) {
      ctx.strokeStyle = `rgba(110, 130, 255, ${alpha})`;
      ctx.beginPath();
      for (let v = -450; v <= 450; v += step) {
        ctx.moveTo(v, -LIMIT);
        ctx.lineTo(v, LIMIT);
        ctx.moveTo(-LIMIT, v);
        ctx.lineTo(LIMIT, v);
      }
      ctx.stroke();
    }
    ctx.setLineDash([10, 10]);
    ctx.strokeStyle = "rgba(140, 160, 255, 0.28)";
    ctx.strokeRect(-LIMIT, -LIMIT, 2 * LIMIT, 2 * LIMIT);
    ctx.setLineDash([]);

    if (!this.paths.length && !this.drag) {
      ctx.fillStyle = "rgba(200, 210, 255, 0.35)";
      ctx.font = "600 34px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("Draw your track here!", 0, -20);
      ctx.font = "24px system-ui, sans-serif";
      ctx.fillText("Lines that cross let your ship turn", 0, 24);
    }

    for (const p of this.paths) strokePath(ctx, p.points, p.color, 1);

    const prev = this.previewPoints();
    if (prev && prev.length > 1) strokePath(ctx, prev, COLORS[this.colorIndex], 0.75 + 0.2 * sin(t * 8));

    if (this.snapHint) {
      ctx.globalAlpha = 0.9;
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(this.snapHint[0], this.snapHint[1], 12 + 2 * sin(t * 10), 0, PI * 2);
      ctx.stroke();
    }

    // Where the ship will start: the point on the track nearest the centre.
    if (this.start) {
      const s = this.start;
      const a = Math.atan2(s.uy, s.ux);
      ctx.globalAlpha = 0.35 + 0.25 * sin(t * 4);
      ctx.strokeStyle = "#7fe7ff";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(s.x, s.y, 24, 0, PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.rotate(a);
      ctx.fillStyle = "#e8fbff";
      ctx.shadowColor = "#3ae0ff";
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.moveTo(14, 0);
      ctx.lineTo(-9, -9);
      ctx.lineTo(-4, 0);
      ctx.lineTo(-9, 9);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      ctx.fillStyle = "rgba(127, 231, 255, 0.85)";
      ctx.font = "700 18px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      ctx.fillText("START", s.x, s.y - 30);
    }
    ctx.globalAlpha = 1;
    ctx.restore();

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.strokeStyle = "rgba(120, 140, 255, 0.18)";
    ctx.lineWidth = 1;
    ctx.strokeRect(fx + 0.5, fy + 0.5, F - 1, F - 1);
  }

  // ── Toolbar ──

  bindUI() {
    const tap = (sel, fn) =>
      $(sel).addEventListener("click", () => {
        this.click?.();
        fn();
      });
    document.querySelectorAll("[data-tool]").forEach((b) =>
      b.addEventListener("click", () => {
        this.click?.();
        this.tool = b.dataset.tool;
        this.updateTools();
      }),
    );
    tap("#ed-color", () => {
      this.colorIndex = (this.colorIndex + 1) % COLORS.length;
      this.updateTools();
    });
    tap("#ed-undo", () => this.undo());
    tap("#ed-clear", () => this.clear());
    tap("#ed-goal", () => {
      const i = GOALS.findIndex((g) => g.key === this.goalKey);
      this.goalKey = GOALS[(i + 1) % GOALS.length].key;
      this.updateGoal();
    });
    tap("#ed-play", () => this.play());
    tap("#ed-back", () => this.onBack());
    tap("#ed-tracks", () => this.openTracks());
    tap("#ed-tracks-close", () => this.closeTracks());
    this.updateTools();
  }

  updateTools() {
    document.querySelectorAll("[data-tool]").forEach((b) => {
      const on = b.dataset.tool === this.tool;
      b.classList.toggle("active", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });
    const c = $("#ed-color");
    c.style.setProperty("--swatch", COLORS[this.colorIndex]);
  }

  updateUndo() {
    $("#ed-undo").disabled = !this.history.length;
  }

  updateGoal() {
    $("#ed-goal").textContent = GOALS.find((g) => g.key === this.goalKey).label;
  }

  updateMeter() {
    const el = $("#ed-meter");
    if (!el || !this.track) return;
    const pct = min(100, Math.floor((100 * this.track.total) / MIN_TOTAL));
    el.style.setProperty("--fill", `${pct}%`);
    el.classList.toggle("ready", pct >= 100);
    el.title = pct >= 100 ? "Ready to ride!" : `Track length ${pct}%`;
    const play = $("#ed-play");
    if (play) play.classList.toggle("dim", pct < 100);
  }

  toast(msg) {
    const el = $("#ed-toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
  }

  // ── Saved tracks and examples ──

  get tracksOpen() {
    return !$("#ed-modal").classList.contains("hidden");
  }

  openTracks() {
    this.confirmSlot = -1;
    this.renderTracks();
    $("#ed-modal").classList.remove("hidden");
  }

  closeTracks() {
    $("#ed-modal").classList.add("hidden");
  }

  renderTracks() {
    const slots = $("#ed-slots");
    slots.innerHTML = "";
    for (let i = 0; i < SLOTS; i++) {
      const d = unpackDrawing(this.save.drawings[i]);
      const row = document.createElement("div");
      row.className = "ed-slot";
      const thumb = document.createElement("canvas");
      drawThumb(thumb, d ? d.paths : []);
      const label = document.createElement("div");
      label.className = "ed-slot-label";
      label.innerHTML = d ? `<b>Slot ${i + 1}</b><small>${GOALS.find((g) => g.key === d.goal).label}</small>` : `<b>Slot ${i + 1}</b><small>Empty</small>`;
      const saveBtn = document.createElement("button");
      saveBtn.textContent = this.confirmSlot === i ? "Sure?" : d ? "Overwrite" : "Save";
      if (this.confirmSlot === i) saveBtn.classList.add("warn");
      saveBtn.onclick = () => {
        this.click?.();
        if (!this.paths.length) return this.toast("Draw something to save first!");
        if (d && this.confirmSlot !== i) {
          this.confirmSlot = i;
          return this.renderTracks();
        }
        this.save.drawings[i] = packDrawing(this.paths, this.goalKey);
        this.persist();
        this.confirmSlot = -1;
        this.renderTracks();
        this.toast(`Saved to slot ${i + 1}!`);
      };
      const loadBtn = document.createElement("button");
      loadBtn.textContent = "Load";
      loadBtn.disabled = !d || !d.paths.length;
      loadBtn.onclick = () => {
        this.click?.();
        this.setPaths(d.paths);
        this.goalKey = d.goal;
        this.updateGoal();
        this.closeTracks();
        this.toast(`Loaded slot ${i + 1}`);
      };
      row.append(thumb, label, saveBtn, loadBtn);
      slots.appendChild(row);
    }
    const ex = $("#ed-examples");
    ex.innerHTML = "";
    for (const e of EXAMPLES) {
      const b = document.createElement("button");
      b.className = "ed-example";
      const thumb = document.createElement("canvas");
      drawThumb(thumb, e.paths());
      const name = document.createElement("span");
      name.textContent = e.name;
      b.append(thumb, name);
      b.onclick = () => {
        this.click?.();
        this.setPaths(e.paths());
        this.closeTracks();
        this.toast(`${e.name} loaded. Change it however you like!`);
      };
      ex.appendChild(b);
    }
  }
}

function strokePath(ctx, pts, color, alpha) {
  ctx.strokeStyle = color;
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.globalAlpha = 0.12 * alpha;
  ctx.lineWidth = 14;
  ctx.stroke();
  ctx.globalAlpha = 0.9 * alpha;
  ctx.lineWidth = 4.5;
  ctx.stroke();
  ctx.globalAlpha = 1;
}

function drawThumb(canvas, paths, size = 64) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = size * dpr;
  canvas.height = size * dpr;
  canvas.className = "ed-thumb";
  const ctx = canvas.getContext("2d");
  const s = (size * dpr) / 1000;
  ctx.setTransform(s, 0, 0, s, (size * dpr) / 2, (size * dpr) / 2);
  ctx.fillStyle = "#07070f";
  ctx.fillRect(-500, -500, 1000, 1000);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const p of paths) {
    ctx.strokeStyle = p.color;
    ctx.lineWidth = 22;
    ctx.beginPath();
    ctx.moveTo(p.points[0][0], p.points[0][1]);
    for (const q of p.points) ctx.lineTo(q[0], q[1]);
    ctx.stroke();
  }
}
