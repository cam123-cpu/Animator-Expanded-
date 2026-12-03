// Path Rider: menus, scene flow, saving, and the main loop.

import { Game } from "./engine.js";
import { LEVELS, WORLDS, MODES, dailyConfig, todayKey, goalText } from "./levels.js";
import { Renderer, formatTime } from "./render.js";
import { poll, onInput, setInputActive, attachTouch } from "./input.js";
import { sfx, unlockAudio, setMuted, isMuted } from "./audio.js";
import { loadSave, writeSave } from "./storage.js";
import { randomTrack } from "./tracks.js";
import { Editor } from "./editor.js";

const $ = (sel) => document.querySelector(sel);
const canvas = $("#game");
const renderer = new Renderer(canvas);
attachTouch(canvas);

const save = loadSave();
setMuted(save.muted);

let scene = "menu"; // "menu", "play" or "edit" (Draw Mode)
let game = null;
let current = null; // what's being played: { kind: "campaign", index } | { kind: "endless" | "rush" | "daily" }
let paused = false;
let endTimer = 0;
let resultsShown = false;
let selectedWorld = 0;

// A slow, enemy-free ride behind the menus.
function makeDemo() {
  return new Game({
    mode: "demo",
    name: "demo",
    track: (rng) => randomTrack(rng),
    goal: { type: "endless" },
    lives: Infinity,
    orbs: 3,
    powerups: false,
    enemies: { mix: { chaser: 1 }, speed: [0, 0], interval: [9999, 9999], ramp: 1 },
    morph: { every: 12, track: (rng) => randomTrack(rng) },
  });
}
let demo = makeDemo();
demo.spawnTimer = Infinity;

// Draw Mode's editor. It draws itself on the canvas while scene is "edit".
const editor = new Editor({
  canvas,
  renderer,
  save,
  persist: () => writeSave(save),
  click: () => sfx.click(),
  isActive: () => scene === "edit",
  onPlay: (cfg) => start({ kind: "custom", cfg }),
  onBack: showTitle,
});

function showEditor() {
  scene = "edit";
  setInputActive(false);
  editor.open();
  show("screen-edit");
}

// ── Screens ───────────────────────────────────────────────────────────────────

function show(id) {
  document.querySelectorAll(".screen").forEach((el) => el.classList.toggle("hidden", el.id !== id));
  $("#hud-buttons").classList.toggle("hidden", scene !== "play" || id !== null);
}

function updateMuteButtons() {
  document.querySelectorAll("[data-mute]").forEach((b) => {
    b.textContent = isMuted() ? "🔇" : "🔊";
    b.setAttribute("aria-label", isMuted() ? "Unmute" : "Mute");
  });
}

function toggleMute() {
  setMuted(!isMuted());
  save.muted = isMuted();
  writeSave(save);
  updateMuteButtons();
}

function totalStars() {
  return LEVELS.reduce((n, l) => n + (save.levels[l.id]?.stars || 0), 0);
}

function isUnlocked(index) {
  return index === 0 || (save.levels[LEVELS[index - 1].id]?.stars || 0) > 0;
}

function showTitle() {
  scene = "menu";
  setInputActive(false);
  $("#title-stars").textContent = `★ ${totalStars()} / ${LEVELS.length * 3}`;
  $("#best-endless").textContent = save.endlessBest ? `Best ${save.endlessBest}` : "";
  $("#best-rush").textContent = save.rushBest ? `Best ${save.rushBest}` : "";
  const d = save.daily[todayKey()];
  $("#best-daily").textContent = d ? `Today ${d}` : "New today!";
  show("screen-title");
}

function showLevels(world = selectedWorld) {
  scene = "menu";
  setInputActive(false);
  selectedWorld = world;
  const tabs = $("#world-tabs");
  tabs.innerHTML = "";
  WORLDS.forEach((w, wi) => {
    const b = document.createElement("button");
    const open = isUnlocked(wi * 6);
    b.className = "tab" + (wi === world ? " active" : "") + (open ? "" : " locked");
    b.textContent = open ? `${wi + 1}` : "🔒";
    b.title = w.name;
    b.onclick = () => {
      sfx.click();
      showLevels(wi);
    };
    tabs.appendChild(b);
  });
  const w = WORLDS[world];
  $("#world-name").textContent = `World ${world + 1}: ${w.name}`;
  $("#world-blurb").textContent = w.blurb;
  $("#world-name").dataset.palette = w.palette;
  const grid = $("#level-grid");
  grid.innerHTML = "";
  LEVELS.filter((l) => l.world === world).forEach((l) => {
    const b = document.createElement("button");
    const open = isUnlocked(l.index);
    const rec = save.levels[l.id];
    b.className = "level" + (open ? "" : " locked");
    b.disabled = !open;
    b.innerHTML = `<span class="lv-id">${l.id}</span><span class="lv-name">${open ? l.name : "Locked"}</span>
      <span class="lv-goal">${open ? goalText(l) : ""}</span>
      <span class="lv-stars">${starString(rec?.stars || 0)}</span>`;
    if (open)
      b.onclick = () => {
        sfx.click();
        start({ kind: "campaign", index: l.index });
      };
    grid.appendChild(b);
  });
  show("screen-levels");
}

const starString = (n) => "★".repeat(n) + "☆".repeat(3 - n);

// ── Playing ───────────────────────────────────────────────────────────────────

function configFor(desc) {
  if (desc.kind === "campaign") return LEVELS[desc.index];
  if (desc.kind === "daily") return dailyConfig();
  if (desc.kind === "custom") return desc.cfg;
  return MODES[desc.kind];
}

function start(desc) {
  unlockAudio();
  current = desc;
  const cfg = configFor(desc);
  game = new Game(cfg, cfg.seed);
  renderer.clearEffects();
  scene = "play";
  paused = false;
  endTimer = 0;
  resultsShown = false;
  setInputActive(true);
  show(null);
}

function pause() {
  if (scene !== "play" || game.over || resultsShown) return;
  paused = true;
  setInputActive(false);
  $("#pause-title").textContent = game.cfg.id ? `${game.cfg.id} ${game.cfg.name}` : game.cfg.name;
  $("#pause-goal").textContent = goalText(game.cfg);
  show("screen-pause");
}

function resume() {
  paused = false;
  setInputActive(true);
  show(null);
}

function quitToMenu() {
  if (current && current.kind === "campaign") showLevels(LEVELS[current.index].world);
  else if (current && current.kind === "custom") showEditor();
  else showTitle();
}

onInput({
  pause: () => (paused ? resume() : pause()),
  restart: () => {
    if (scene === "play" && current) start(current);
  },
  any: unlockAudio,
});

document.addEventListener("visibilitychange", () => {
  if (document.hidden) pause();
});

function showResults() {
  resultsShown = true;
  setInputActive(false);
  const cfg = game.cfg;
  const score = game.score;
  let title;
  let best = null;
  let isRecord = false;
  const lines = [];

  if (current.kind === "campaign") {
    const won = game.status === "won";
    title = won ? "Level clear!" : "Try again";
    const rec = save.levels[cfg.id] || { stars: 0, best: 0 };
    if (won) {
      isRecord = score > rec.best;
      rec.stars = Math.max(rec.stars, game.stars);
      rec.best = Math.max(rec.best, score);
      save.levels[cfg.id] = rec;
    }
    best = rec.best;
    $("#results-stars").textContent = won ? starString(game.stars) : "";
    $("#results-stars").title = "★ clear   ★ lose at most one life   ★ flawless";
  } else if (current.kind === "custom") {
    title = game.status === "won" ? "You did it!" : game.status === "lost" ? "Try again" : "Game over";
    $("#results-stars").textContent = "";
  } else {
    title = current.kind === "rush" ? "Time's up!" : "Game over";
    $("#results-stars").textContent = "";
    if (current.kind === "endless") {
      isRecord = score > save.endlessBest;
      save.endlessBest = Math.max(save.endlessBest, score);
      best = save.endlessBest;
    } else if (current.kind === "rush") {
      isRecord = score > save.rushBest;
      save.rushBest = Math.max(save.rushBest, score);
      best = save.rushBest;
    } else {
      const k = todayKey();
      isRecord = score > (save.daily[k] || 0);
      save.daily[k] = Math.max(save.daily[k] || 0, score);
      best = save.daily[k];
    }
  }
  writeSave(save);

  lines.push(game.result?.reason || "");
  const bits = [`Time ${formatTime(game.elapsed)}`, `Orbs ${game.orbs}`, `Distance ${Math.round(game.distance)}`];
  if (game.bestCombo > 1) bits.push(`Best combo x${game.bestCombo}`);
  lines.push(bits.join(" · "));

  $("#results-title").textContent = title;
  $("#results-title").className = game.status === "lost" ? "lost" : game.status === "over" ? "over" : "won";
  $("#results-score").textContent = score;
  $("#results-best").textContent = isRecord ? "★ New best! ★" : best !== null ? `Best ${best}` : "";
  $("#results-best").classList.toggle("record", isRecord);
  $("#results-lines").innerHTML = lines.map((l) => `<div>${l}</div>`).join("");

  const next = current.kind === "campaign" && game.status === "won" && current.index + 1 < LEVELS.length;
  $("#btn-next").classList.toggle("hidden", !next);
  $("#btn-retry").textContent = current.kind === "campaign" && game.status === "won" ? "Replay" : "Retry";
  $("#btn-results-menu").textContent = current.kind === "custom" ? "Edit track" : "Menu";
  if (current.kind === "campaign" && game.status === "won" && current.index + 1 === LEVELS.length) {
    $("#results-lines").innerHTML += `<div class="finale">You beat the campaign! Try Endless and the Daily Challenge.</div>`;
  }
  show("screen-results");
  (next ? $("#btn-next") : $("#btn-retry")).focus();
}

// ── Buttons ───────────────────────────────────────────────────────────────────

function on(id, fn) {
  $(id).addEventListener("click", () => {
    unlockAudio();
    sfx.click();
    fn();
  });
}

on("#btn-campaign", () => {
  // Open on the furthest world reached.
  let w = 0;
  for (let i = 0; i < WORLDS.length; i++) if (isUnlocked(i * 6)) w = i;
  showLevels(w);
});
on("#btn-endless", () => start({ kind: "endless" }));
on("#btn-rush", () => start({ kind: "rush" }));
on("#btn-daily", () => start({ kind: "daily" }));
on("#btn-draw", showEditor);
on("#btn-help", () => show("screen-help"));
on("#btn-help-back", () => {
  save.seenHelp = true;
  writeSave(save);
  showTitle();
});
on("#btn-levels-back", showTitle);
on("#btn-resume", resume);
on("#btn-restart", () => start(current));
on("#btn-quit", quitToMenu);
on("#btn-next", () => start({ kind: "campaign", index: current.index + 1 }));
on("#btn-retry", () => start(current));
on("#btn-results-menu", quitToMenu);
on("#btn-pause", pause);
document.querySelectorAll("[data-mute]").forEach((b) => b.addEventListener("click", toggleMute));
updateMuteButtons();

// Keep the in-game buttons in the field's top-right corner.
function placeHud() {
  const hb = $("#hud-buttons");
  // The renderer decides where they fit clear of the HUD (see layoutHud).
  hb.style.top = `${renderer.hudButtons.top}px`;
  hb.style.right = `${renderer.hudButtons.right}px`;
}
window.addEventListener("resize", placeHud);
placeHud();

// ── Loop ──────────────────────────────────────────────────────────────────────

const SOUND = { orb: (e) => sfx.orb(e.combo) };

let last = performance.now();
function frame(now) {
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;
  if (scene === "play") {
    if (!paused && !resultsShown) {
      const input = poll();
      game.update(dt, input);
      for (const e of game.events) (SOUND[e.type] || sfx[e.type] || (() => {}))(e);
      renderer.consume(game.events);
      game.events.length = 0;
      if (game.over) {
        endTimer += dt;
        if (endTimer > 1.1) showResults();
      }
    }
    if (!paused) renderer.stepEffects(dt);
    renderer.draw(game, { showTouch: !resultsShown });
  } else if (scene === "edit") {
    editor.draw(now);
  } else {
    const t = now / 1000;
    demo.update(dt, { dx: Math.cos(t * 0.37) + 0.4 * Math.sin(t * 1.3), dy: Math.sin(t * 0.29), jump: Math.random() < 0.004 });
    renderer.consume(demo.events);
    demo.events.length = 0;
    renderer.stepEffects(dt);
    renderer.draw(demo, { demo: true });
  }
  requestAnimationFrame(frame);
}

if (!save.seenHelp) {
  scene = "menu";
  show("screen-help");
} else showTitle();
requestAnimationFrame(frame);
