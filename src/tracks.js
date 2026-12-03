// Track shapes. A track is a list of paths, each { points: [[x, y], ...], color },
// in a 1000 × 1000 world centred on the origin with y growing downward. The
// ship rides the straight segments between consecutive points, and can turn
// wherever two segments pass within a few units of each other.

import { pick, range, int } from "./rng.js";

const TAU = Math.PI * 2;
const { sin, cos, PI, sqrt } = Math;

export const PALETTES = {
  grid: ["#3ae0ff", "#4d8bff", "#8a7bff", "#2fffc3"],
  garden: ["#5bff9d", "#2ee6c5", "#c4ff5b", "#3ac7ff"],
  forge: ["#ffb43a", "#ff7a3a", "#ffe45b", "#ff5b8a"],
  wave: ["#ff5bd6", "#b45bff", "#5b8aff", "#ff8ad8"],
  maze: ["#f2f2ff", "#ff5b6e", "#ffd15b", "#9ad0ff"],
};

// ── Primitive shapes (each returns one list of points) ────────────────────────

export function curve(fn, steps, t0 = 0, t1 = TAU) {
  const pts = [];
  for (let i = 0; i <= steps; i++) pts.push(fn(t0 + ((t1 - t0) * i) / steps));
  return pts;
}

export const line = (x1, y1, x2, y2) => [
  [x1, y1],
  [x2, y2],
];

export function poly(n, r, rot = -PI / 2, cx = 0, cy = 0) {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const a = rot + (TAU * i) / n;
    pts.push([cx + r * cos(a), cy + r * sin(a)]);
  }
  return pts;
}

export function star(n, R, r, rot = -PI / 2, cx = 0, cy = 0) {
  const pts = [];
  for (let i = 0; i <= 2 * n; i++) {
    const a = rot + (PI * i) / n;
    const d = i % 2 === 0 ? R : r;
    pts.push([cx + d * cos(a), cy + d * sin(a)]);
  }
  return pts;
}

// A star drawn as one continuous stroke that crosses itself ({n/k} star polygon).
export function starPolygon(n, k, r, rot = -PI / 2, cx = 0, cy = 0) {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const a = rot + (TAU * ((i * k) % n)) / n;
    pts.push([cx + r * cos(a), cy + r * sin(a)]);
  }
  return pts;
}

export const circle = (r, cx = 0, cy = 0, steps = Math.max(20, Math.round(r / 7))) =>
  curve((t) => [cx + r * cos(t), cy + r * sin(t)], steps);

export const spiral = (turns, r0, r1, rot = 0) =>
  curve(
    (t) => {
      const r = r0 + ((r1 - r0) * t) / (turns * TAU);
      return [r * cos(t + rot), r * sin(t + rot)];
    },
    Math.round(turns * 48),
    0,
    turns * TAU,
  );

export const rose = (k, r, rot = 0) =>
  curve(
    (t) => [r * cos(k * t) * cos(t + rot), r * cos(k * t) * sin(t + rot)],
    Math.round(60 * k),
    0,
    k % 2 === 1 ? PI : TAU,
  );

export const lissajous = (a, b, phase, rx, ry) =>
  curve((t) => [rx * sin(a * t + phase), ry * sin(b * t)], 90 * Math.max(a, b));

export const lemniscate = (r) =>
  curve((t) => {
    const d = 1 + sin(t) ** 2;
    return [(r * cos(t)) / d, (r * sin(t) * cos(t)) / d];
  }, 120);

function gcd(a, b) {
  return b === 0 ? a : gcd(b, a % b);
}

// A spirograph curve (hypotrochoid), scaled to fit inside `size`.
export function spirograph(R, r, d, size) {
  const k = size / (R - r + d);
  const turns = r / gcd(R, r);
  return curve(
    (t) => [k * ((R - r) * cos(t) + d * cos(((R - r) / r) * t)), k * ((R - r) * sin(t) - d * sin(((R - r) / r) * t))],
    Math.round(turns * 90),
    0,
    turns * TAU,
  );
}

export const heart = (s, cx = 0, cy = 0) =>
  curve(
    (t) => [
      cx + (s * 16 * sin(t) ** 3) / 17,
      cy - (s * (13 * cos(t) - 5 * cos(2 * t) - 2 * cos(3 * t) - cos(4 * t))) / 17,
    ],
    96,
  );

// A sine wave across the field. horizontal: runs left to right at y = offset.
export function sine(horizontal, offset, amp, waves, half = 430, phase = 0) {
  return curve(
    (u) => {
      const v = offset + amp * sin(phase + (waves * TAU * (u + half)) / (2 * half));
      return horizontal ? [u, v] : [v, u];
    },
    Math.round(36 * waves + 20),
    -half,
    half,
  );
}

// ── Composite shapes (each returns a list of point lists) ─────────────────────

export function grid(n, half, m = n) {
  const out = [];
  for (let i = 0; i <= n; i++) {
    const x = -half + (2 * half * i) / n;
    out.push(line(x, -half, x, half));
  }
  for (let j = 0; j <= m; j++) {
    const y = -half + (2 * half * j) / m;
    out.push(line(-half, y, half, y));
  }
  return out;
}

export function rings(count, rMax, rMin = rMax / count) {
  const out = [];
  for (let i = 0; i < count; i++) out.push(circle(rMin + ((rMax - rMin) * i) / Math.max(1, count - 1)));
  return out;
}

export function spokes(n, r0, r1, rot = 0) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = rot + (TAU * i) / n;
    out.push(line(r0 * cos(a), r0 * sin(a), r1 * cos(a), r1 * sin(a)));
  }
  return out;
}

// A spider web: polygon rings joined by spokes.
export function web(ringCount, spokeCount, R, rot = -PI / 2) {
  const out = spokes(spokeCount, 0, R, rot);
  for (let i = 1; i <= ringCount; i++) out.push(poly(spokeCount, (R * i) / ringCount, rot));
  return out;
}

export function hexGrid(radius, size) {
  const out = [];
  for (let q = -radius; q <= radius; q++) {
    for (let r = Math.max(-radius, -q - radius); r <= Math.min(radius, -q + radius); r++) {
      const cx = size * 1.5 * q;
      const cy = size * sqrt(3) * (r + q / 2);
      out.push(poly(6, size, 0, cx, cy));
    }
  }
  return out;
}

export function sierpinski(depth, size) {
  const out = [];
  const tri = (ax, ay, bx, by, cx, cy, d) => {
    if (d === 0) {
      out.push([
        [ax, ay],
        [bx, by],
        [cx, cy],
        [ax, ay],
      ]);
      return;
    }
    const abx = (ax + bx) / 2,
      aby = (ay + by) / 2,
      bcx = (bx + cx) / 2,
      bcy = (by + cy) / 2,
      cax = (cx + ax) / 2,
      cay = (cy + ay) / 2;
    tri(ax, ay, abx, aby, cax, cay, d - 1);
    tri(abx, aby, bx, by, bcx, bcy, d - 1);
    tri(cax, cay, bcx, bcy, cx, cy, d - 1);
  };
  const h = (size * sqrt(3)) / 2;
  tri(0, -h * 0.62, size / 2, h * 0.38, -size / 2, h * 0.38, depth);
  return out;
}

// The corridors of a random maze (a spanning tree over a grid of cells), with a
// few extra passages knocked through so there are loops to escape along.
export function maze(cols, rows, half, rng, extra = 0.12) {
  const cx = (c) => -half + (2 * half * c) / (cols - 1);
  const cy = (r) => -half + (2 * half * r) / (rows - 1);
  const seen = new Set();
  const edges = new Set();
  const key = (c, r) => c * 100 + r;
  const stack = [[int(rng, 0, cols - 1), int(rng, 0, rows - 1)]];
  seen.add(key(...stack[0]));
  while (stack.length) {
    const [c, r] = stack[stack.length - 1];
    const next = [
      [c + 1, r],
      [c - 1, r],
      [c, r + 1],
      [c, r - 1],
    ].filter(([a, b]) => a >= 0 && b >= 0 && a < cols && b < rows && !seen.has(key(a, b)));
    if (next.length === 0) {
      stack.pop();
      continue;
    }
    const [a, b] = pick(rng, next);
    seen.add(key(a, b));
    edges.add(`${Math.min(key(c, r), key(a, b))}-${Math.max(key(c, r), key(a, b))}`);
    stack.push([a, b]);
  }
  for (let c = 0; c < cols; c++) {
    for (let r = 0; r < rows; r++) {
      if (c + 1 < cols && rng() < extra) edges.add(`${key(c, r)}-${key(c + 1, r)}`);
      if (r + 1 < rows && rng() < extra) edges.add(`${key(c, r)}-${key(c, r + 1)}`);
    }
  }
  const out = [];
  for (const e of edges) {
    const [p, q] = e.split("-").map(Number);
    out.push(line(cx(Math.floor(p / 100)), cy(p % 100), cx(Math.floor(q / 100)), cy(q % 100)));
  }
  return out;
}

export function transform(lists, { rot = 0, scale = 1, dx = 0, dy = 0 } = {}) {
  const c = cos(rot),
    s = sin(rot);
  return lists.map((pts) => pts.map(([x, y]) => [dx + scale * (x * c - y * s), dy + scale * (x * s + y * c)]));
}

// Give each list of points a colour from the palette, in turn.
export function colorize(lists, palette, width = 4) {
  return lists.map((points, i) => ({ points, color: palette[i % palette.length], width }));
}

// ── Procedural tracks for Endless and the Daily Challenge ─────────────────────

const GENERATORS = [
  (rng) => grid(int(rng, 3, 6), 400),
  (rng) => transform(grid(int(rng, 3, 5), 300), { rot: PI / 4 }),
  (rng) => [...rings(int(rng, 2, 4), 410, 140), ...spokes(int(rng, 3, 8), 0, 410, rng() * TAU)],
  (rng) => web(int(rng, 3, 5), int(rng, 5, 9), 420),
  (rng) => [rose(pick(rng, [3, 4, 5, 6, 7]), 420, rng() * TAU), circle(int(rng, 150, 300))],
  (rng) => [spiral(range(rng, 2.5, 4), 40, 420, rng() * TAU), ...spokes(int(rng, 2, 4), 0, 430, rng() * TAU)],
  (rng) => [lissajous(int(rng, 1, 4), int(rng, 1, 4), rng() * PI, 410, 410), circle(200)],
  (rng) => {
    const n = pick(rng, [5, 7, 8, 9]);
    return [starPolygon(n, Math.floor(n / 2) - (n === 8 ? 1 : 0), 420), poly(n, 420), poly(n, 170)];
  },
  (rng) => hexGrid(int(rng, 2, 3), int(rng, 70, 95)),
  (rng) => maze(int(rng, 4, 7), int(rng, 4, 7), 400, rng, 0.15),
  (rng) => {
    const out = [];
    const n = int(rng, 3, 5);
    for (let i = 0; i < n; i++) {
      out.push(sine(true, -360 + (720 * i) / (n - 1), int(rng, 30, 70), int(rng, 1, 4), 430, rng() * TAU));
      out.push(sine(false, -360 + (720 * i) / (n - 1), int(rng, 30, 70), int(rng, 1, 4), 430, rng() * TAU));
    }
    return out;
  },
  (rng) => [spirograph(pick(rng, [5, 7, 8]), pick(rng, [2, 3]), int(rng, 2, 4), 420), circle(120)],
  (rng) => sierpinski(int(rng, 2, 3), 820),
  (rng) => [heart(400, 0, 20), lemniscate(420), line(-430, 0, 430, 0)],
];

export function randomTrack(rng) {
  const lists = pick(rng, GENERATORS)(rng);
  return colorize(lists, pick(rng, Object.values(PALETTES)));
}
