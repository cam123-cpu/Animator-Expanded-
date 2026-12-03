// Small seeded random number helpers, so the Daily Challenge and procedural
// tracks come out the same for everyone who plays them on the same day.

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashString(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function randomSeed() {
  return (Math.random() * 4294967296) >>> 0;
}

export const pick = (rng, list) => list[Math.floor(rng() * list.length)];
export const range = (rng, lo, hi) => lo + (hi - lo) * rng();
export const int = (rng, lo, hi) => lo + Math.floor(rng() * (hi - lo + 1));

// Choose a key of a { key: weight } object at random, by weight.
export function weighted(rng, weights) {
  let total = 0;
  for (const k in weights) total += weights[k];
  let r = rng() * total;
  for (const k in weights) {
    r -= weights[k];
    if (r <= 0) return k;
  }
  return Object.keys(weights)[0];
}
