// Sound effects synthesized with Web Audio, so the game ships with no audio
// files. The context starts on the first click or key press, as browsers ask.

let ctx = null;
let master = null;
let muted = false;

export function unlockAudio() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.5;
    master.connect(ctx.destination);
  }
  if (ctx.state === "suspended") ctx.resume();
}

export function setMuted(m) {
  muted = m;
  if (master) master.gain.value = m ? 0 : 0.5;
}

export const isMuted = () => muted;

function tone(freq, dur, { type = "square", vol = 0.12, slide = null, delay = 0 } = {}) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (slide) osc.frequency.exponentialRampToValueAtTime(slide, t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(g).connect(master);
  osc.start(t);
  osc.stop(t + dur + 0.02);
}

function noise(dur, vol = 0.2, delay = 0) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + delay;
  const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const g = ctx.createGain();
  g.gain.value = vol;
  src.connect(g).connect(master);
  src.start(t);
}

export const sfx = {
  click: () => tone(660, 0.06, { type: "triangle", vol: 0.08 }),
  start: () => tone(440, 0.12, { type: "triangle", slide: 880 }),
  orb: (combo = 1) => {
    const f = 520 * Math.pow(1.122, combo - 1);
    tone(f, 0.09, { type: "triangle", vol: 0.12 });
    tone(f * 1.5, 0.12, { type: "triangle", vol: 0.1, delay: 0.05 });
  },
  jump: () => tone(300, 0.15, { type: "sine", vol: 0.15, slide: 900 }),
  nojump: () => tone(140, 0.08, { type: "square", vol: 0.05 }),
  hit: () => {
    noise(0.3, 0.25);
    tone(200, 0.3, { type: "sawtooth", vol: 0.12, slide: 60 });
  },
  pop: () => tone(900, 0.05, { type: "square", vol: 0.04, slide: 300 }),
  power: () => [0, 0.06, 0.12].forEach((d, i) => tone(500 * (1 + i * 0.26), 0.1, { type: "triangle", delay: d })),
  bomb: () => {
    noise(0.5, 0.3);
    tone(120, 0.5, { type: "sine", vol: 0.3, slide: 40 });
  },
  shieldbreak: () => tone(1200, 0.25, { type: "sine", vol: 0.12, slide: 300 }),
  wave: () => [0, 0.08].forEach((d) => tone(330, 0.1, { type: "square", vol: 0.06, delay: d })),
  split: () => tone(400, 0.12, { type: "square", vol: 0.05, slide: 800 }),
  dash: () => tone(180, 0.2, { type: "sawtooth", vol: 0.06, slide: 500 }),
  shiftwarn: () => [0, 0.25, 0.5].forEach((d) => tone(700, 0.1, { type: "sine", vol: 0.08, delay: d })),
  shift: () => tone(200, 0.4, { type: "sine", vol: 0.15, slide: 1000 }),
  win: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.18, { type: "triangle", vol: 0.12, delay: i * 0.11 })),
  over: () => [784, 659, 523].forEach((f, i) => tone(f, 0.2, { type: "triangle", vol: 0.1, delay: i * 0.12 })),
  lose: () => [392, 330, 262, 196].forEach((f, i) => tone(f, 0.22, { type: "square", vol: 0.07, delay: i * 0.14 })),
};
