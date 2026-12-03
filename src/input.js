// Keyboard and touch input, boiled down to what the game needs each frame: a
// direction to steer in and whether jump was just pressed.
//
// Keyboard: arrows or WASD steer, Space jumps.
// Touch: drag anywhere on the left side to steer with a floating stick; tap
// the jump button (bottom right) to jump.

const keys = { left: false, right: false, up: false, down: false };
let jumpQueued = false;

export const touch = {
  enabled: false, // shown once the player has touched the screen
  stick: null, // { id, ox, oy, x, y } while a finger steers
  jumpId: null,
  jumpFlash: 0,
};

const handlers = { pause: () => {}, restart: () => {}, any: () => {} };
let active = false; // only steer while a round is on screen

export function setInputActive(on) {
  active = on;
  releaseAll();
}

export function onInput(h) {
  Object.assign(handlers, h);
}

const KEYMAP = {
  ArrowLeft: "left",
  a: "left",
  A: "left",
  ArrowRight: "right",
  d: "right",
  D: "right",
  ArrowUp: "up",
  w: "up",
  W: "up",
  ArrowDown: "down",
  s: "down",
  S: "down",
};

window.addEventListener("keydown", (e) => {
  handlers.any();
  if (e.target && (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA")) return;
  // Keep arrows and Space from scrolling the page the game is embedded in.
  if (e.key.startsWith("Arrow") || e.key === " ") e.preventDefault();
  if (!active) return;
  const k = KEYMAP[e.key];
  if (k) keys[k] = true;
  else if (e.key === " " && !e.repeat) jumpQueued = true;
  else if (e.key === "Escape" || e.key === "p" || e.key === "P") handlers.pause();
  else if (e.key === "r" || e.key === "R") handlers.restart();
});

window.addEventListener("keyup", (e) => {
  const k = KEYMAP[e.key];
  if (k) keys[k] = false;
});

window.addEventListener("blur", releaseAll);

function releaseAll() {
  keys.left = keys.right = keys.up = keys.down = false;
  jumpQueued = false;
  touch.stick = null;
  touch.jumpId = null;
}

// The jump button's centre and radius, in CSS pixels.
export function jumpButton(w, h) {
  const r = Math.max(42, Math.min(70, Math.min(w, h) * 0.09));
  return { x: w - r - 24, y: h - r - 24, r };
}

export function attachTouch(canvas) {
  const rect = () => canvas.getBoundingClientRect();
  canvas.addEventListener("pointerdown", (e) => {
    handlers.any();
    if (e.pointerType === "mouse" || !active) return;
    touch.enabled = true;
    const b = rect();
    const x = e.clientX - b.left;
    const y = e.clientY - b.top;
    const jb = jumpButton(b.width, b.height);
    if (Math.hypot(x - jb.x, y - jb.y) < jb.r * 1.4 || (x > b.width * 0.6 && !touch.stick)) {
      jumpQueued = true;
      touch.jumpId = e.pointerId;
      touch.jumpFlash = 0.15;
    } else if (!touch.stick) {
      touch.stick = { id: e.pointerId, ox: x, oy: y, x, y };
    }
    canvas.setPointerCapture?.(e.pointerId);
    e.preventDefault();
  });
  canvas.addEventListener("pointermove", (e) => {
    if (touch.stick && e.pointerId === touch.stick.id) {
      const b = rect();
      touch.stick.x = e.clientX - b.left;
      touch.stick.y = e.clientY - b.top;
      // Let the stick's base follow a finger that drags far away.
      const dx = touch.stick.x - touch.stick.ox;
      const dy = touch.stick.y - touch.stick.oy;
      const d = Math.hypot(dx, dy);
      const max = 70;
      if (d > max) {
        touch.stick.ox = touch.stick.x - (dx / d) * max;
        touch.stick.oy = touch.stick.y - (dy / d) * max;
      }
    }
  });
  const end = (e) => {
    if (touch.stick && e.pointerId === touch.stick.id) touch.stick = null;
    if (e.pointerId === touch.jumpId) touch.jumpId = null;
  };
  canvas.addEventListener("pointerup", end);
  canvas.addEventListener("pointercancel", end);
}

// This frame's input: { dx, dy, jump }.
export function poll() {
  let dx = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
  let dy = (keys.down ? 1 : 0) - (keys.up ? 1 : 0);
  if (touch.stick) {
    const sx = touch.stick.x - touch.stick.ox;
    const sy = touch.stick.y - touch.stick.oy;
    if (Math.hypot(sx, sy) > 12) {
      dx = sx;
      dy = sy;
    }
  }
  const jump = jumpQueued;
  jumpQueued = false;
  return { dx, dy, jump };
}
