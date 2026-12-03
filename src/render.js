// Drawing: the field, track, pickups, enemies, ship, effects and HUD, all on
// one canvas. The 1000 × 1000 world is shown in the largest square that fits,
// with a little margin so the HUD sits clear of the track.

import { T } from "./engine.js";
import { goalText } from "./levels.js";
import { touch, jumpButton } from "./input.js";

const VIEW = 1080; // world units across the visible square
const MONO = "ui-monospace, Menlo, Consolas, monospace";
const SANS = "system-ui, -apple-system, Segoe UI, Roboto, sans-serif";

const ENEMY_COLOR = { chaser: "#ff4d6d", mini: "#ff4d6d", drifter: "#ff9f43", dasher: "#b06bff", splitter: "#5dff8f", rider: "#ffe14d" };
const POWER = {
  shield: { color: "#5bd8ff", label: "SHIELD" },
  slow: { color: "#b48aff", label: "SLOW-MO" },
  bomb: { color: "#ff6b4d", label: "BOMB" },
  boost: { color: "#7bff6b", label: "BOOST" },
};

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.particles = [];
    this.rings = [];
    this.floaters = [];
    this.shake = 0;
    this.time = 0;
    this.resize();
    window.addEventListener("resize", () => this.resize());
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.W = this.canvas.clientWidth || window.innerWidth;
    this.H = this.canvas.clientHeight || window.innerHeight;
    this.canvas.width = Math.round(this.W * dpr);
    this.canvas.height = Math.round(this.H * dpr);
    this.dpr = dpr;
    this.F = Math.min(this.W, this.H);
    this.fx = (this.W - this.F) / 2;
    this.fy = (this.H - this.F) / 2;
    this.k = this.F / VIEW;
  }

  clearEffects() {
    this.particles = [];
    this.rings = [];
    this.floaters = [];
    this.shake = 0;
  }

  // Turn the game's events into particles and shake.
  consume(events) {
    for (const e of events) {
      switch (e.type) {
        case "orb":
          this.burst(e.x, e.y, "#ffd166", 14, 160);
          this.floaters.push({ x: e.x, y: e.y, text: e.combo > 1 ? `+${e.points} x${e.combo}` : `+${e.points}`, life: 0.9, color: "#ffd166" });
          break;
        case "hit":
          this.burst(e.x, e.y, "#ff4d6d", 30, 260);
          this.rings.push({ x: e.x, y: e.y, r: 10, vr: 600, life: 0.4, max: 0.4, color: "#ff4d6d" });
          this.shake = 0.35;
          if (e.penalty) this.floaters.push({ x: e.x, y: e.y - 20, text: `-${e.penalty}s`, life: 1, color: "#ff6b81" });
          break;
        case "pop":
          this.burst(e.x, e.y, ENEMY_COLOR[e.enemy] || "#fff", 8, 180);
          break;
        case "bomb":
          this.rings.push({ x: e.x, y: e.y, r: 10, vr: 1400, life: 0.6, max: 0.6, color: "#ff8a4d" });
          this.shake = 0.3;
          break;
        case "power":
          this.rings.push({ x: e.x, y: e.y, r: 8, vr: 300, life: 0.4, max: 0.4, color: POWER[e.kind].color });
          this.floaters.push({ x: e.x, y: e.y - 16, text: POWER[e.kind].label, life: 1.1, color: POWER[e.kind].color });
          break;
        case "shieldbreak":
          this.rings.push({ x: e.x, y: e.y, r: 18, vr: 500, life: 0.4, max: 0.4, color: "#5bd8ff" });
          this.burst(e.x, e.y, "#5bd8ff", 20, 220);
          this.shake = 0.15;
          break;
        case "jump":
          this.burst(e.x, e.y, "#7fe7ff", 10, 120);
          break;
        case "split":
          this.burst(e.x, e.y, "#5dff8f", 12, 160);
          break;
        case "shift":
          this.rings.push({ x: e.x, y: e.y, r: 10, vr: 1600, life: 0.7, max: 0.7, color: "#ffffff" });
          break;
        case "riderspawn":
          this.rings.push({ x: e.x, y: e.y, r: 40, vr: -50, life: 0.5, max: 0.5, color: "#ffe14d" });
          break;
      }
    }
  }

  burst(x, y, color, n, speed) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.3 + Math.random() * 0.7);
      this.particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.5 + Math.random() * 0.3, max: 0.8, color, size: 2 + Math.random() * 3 });
    }
    if (this.particles.length > 600) this.particles.splice(0, this.particles.length - 600);
  }

  stepEffects(dt) {
    this.time += dt;
    this.shake = Math.max(0, this.shake - dt);
    touch.jumpFlash = Math.max(0, touch.jumpFlash - dt);
    for (const p of this.particles) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.92;
      p.vy *= 0.92;
      p.life -= dt;
    }
    this.particles = this.particles.filter((p) => p.life > 0);
    for (const r of this.rings) {
      r.r = Math.max(0, r.r + r.vr * dt);
      r.life -= dt;
    }
    this.rings = this.rings.filter((r) => r.life > 0);
    for (const f of this.floaters) {
      f.y -= 40 * dt;
      f.life -= dt;
    }
    this.floaters = this.floaters.filter((f) => f.life > 0);
  }

  // opts: { demo, showTouch }
  draw(game, opts = {}) {
    const { ctx, dpr, W, H, F, fx, fy, k } = this;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#03030a";
    ctx.fillRect(0, 0, W, H);

    ctx.save();
    ctx.beginPath();
    ctx.rect(fx, fy, F, F);
    ctx.clip();
    ctx.fillStyle = "#07070f";
    ctx.fillRect(fx, fy, F, F);
    if (game.hitFlash > 0) {
      ctx.fillStyle = `rgba(255, 60, 80, ${game.hitFlash * 0.45})`;
      ctx.fillRect(fx, fy, F, F);
    }
    if (game.slow > 0) {
      ctx.fillStyle = `rgba(120, 80, 255, ${0.08 * Math.min(1, game.slow)})`;
      ctx.fillRect(fx, fy, F, F);
    }

    // World coordinates from here on.
    const sx = this.shake > 0 ? (Math.random() - 0.5) * 24 * this.shake : 0;
    const sy = this.shake > 0 ? (Math.random() - 0.5) * 24 * this.shake : 0;
    ctx.setTransform(dpr * k, 0, 0, dpr * k, dpr * (fx + F / 2 + sx), dpr * (fy + F / 2 + sy));
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    this.drawBackdrop();
    this.drawTrack(game);
    if (game.status !== "empty") {
      this.drawPickups(game);
      this.drawEnemies(game);
      this.drawShip(game);
    }
    this.drawEffects();
    ctx.restore();

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.strokeStyle = "rgba(120, 140, 255, 0.18)";
    ctx.lineWidth = 1;
    ctx.strokeRect(fx + 0.5, fy + 0.5, F - 1, F - 1);
    if (!opts.demo) {
      ctx.save();
      ctx.translate(fx, fy);
      this.drawHud(game);
      ctx.restore();
      if (opts.showTouch && touch.enabled) this.drawTouch(game);
    }
  }

  drawBackdrop() {
    const ctx = this.ctx;
    ctx.strokeStyle = "rgba(100, 120, 255, 0.05)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let v = -500; v <= 500; v += 100) {
      ctx.moveTo(v, -540);
      ctx.lineTo(v, 540);
      ctx.moveTo(-540, v);
      ctx.lineTo(540, v);
    }
    ctx.stroke();
  }

  drawTrack(game) {
    const ctx = this.ctx;
    const segs = game.track.segs;
    const cands = new Set(game.switchCandidates());
    // Unlit segments, batched by colour: a soft wide glow, then the line.
    const byColor = new Map();
    segs.forEach((g, i) => {
      if (i === game.seg || cands.has(i)) return;
      let list = byColor.get(g.color);
      if (!list) byColor.set(g.color, (list = []));
      list.push(g);
    });
    for (const [color, list] of byColor) {
      ctx.strokeStyle = color;
      for (const [width, alpha] of [
        [12, 0.08],
        [4, 0.6],
      ]) {
        ctx.globalAlpha = alpha;
        ctx.lineWidth = width;
        ctx.beginPath();
        for (const g of list) {
          ctx.moveTo(g.ax, g.ay);
          ctx.lineTo(g.bx, g.by);
        }
        ctx.stroke();
      }
    }
    // The ship's segment, and the ones it could turn onto, light up.
    const lit = (g, current) => {
      ctx.strokeStyle = current ? g.color : "#ffffff";
      ctx.globalAlpha = current ? 0.25 : 0.12;
      ctx.lineWidth = 16;
      ctx.beginPath();
      ctx.moveTo(g.ax, g.ay);
      ctx.lineTo(g.bx, g.by);
      ctx.stroke();
      ctx.strokeStyle = g.color;
      ctx.globalAlpha = 1;
      ctx.lineWidth = current ? 6 : 4.5;
      ctx.stroke();
    };
    for (const i of cands) lit(segs[i], false);
    if (game.status !== "empty" && segs[game.seg]) lit(segs[game.seg], true);
    ctx.globalAlpha = 1;

    if (game.nextTrack) {
      const pulse = 0.25 + 0.2 * Math.sin(this.time * 14);
      ctx.globalAlpha = pulse;
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 3;
      ctx.setLineDash([10, 12]);
      ctx.beginPath();
      for (const g of game.nextTrack.segs) {
        ctx.moveTo(g.ax, g.ay);
        ctx.lineTo(g.bx, g.by);
      }
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    }
  }

  drawPickups(game) {
    const ctx = this.ctx;
    const t = this.time;
    for (const p of game.pickups) {
      if (p.kind !== "orb" && p.life - p.age < 3 && Math.floor(t * 8) % 2 === 0) continue;
      const pulse = 1 + 0.15 * Math.sin(t * 6 + p.x);
      if (p.kind === "orb") {
        ctx.fillStyle = "rgba(255, 209, 102, 0.18)";
        ctx.beginPath();
        ctx.arc(p.x, p.y, 18 * pulse, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#ffd166";
        ctx.beginPath();
        ctx.arc(p.x, p.y, 8, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#fff6d8";
        ctx.beginPath();
        ctx.arc(p.x - 2.5, p.y - 2.5, 3, 0, Math.PI * 2);
        ctx.fill();
        continue;
      }
      const c = POWER[p.kind].color;
      ctx.fillStyle = "rgba(10, 10, 25, 0.85)";
      ctx.strokeStyle = c;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 15 * pulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.globalAlpha = 0.2;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 24 * pulse, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
      this.powerGlyph(p.kind, p.x, p.y, 1);
    }
  }

  powerGlyph(kind, x, y, s) {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);
    ctx.strokeStyle = ctx.fillStyle = POWER[kind].color;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    if (kind === "shield") {
      ctx.moveTo(0, -8);
      ctx.lineTo(7, -5);
      ctx.lineTo(6, 3);
      ctx.lineTo(0, 8);
      ctx.lineTo(-6, 3);
      ctx.lineTo(-7, -5);
      ctx.closePath();
      ctx.stroke();
    } else if (kind === "slow") {
      ctx.arc(0, 0, 7, 0, Math.PI * 2);
      ctx.moveTo(0, 0);
      ctx.lineTo(0, -5);
      ctx.moveTo(0, 0);
      ctx.lineTo(4, 2);
      ctx.stroke();
    } else if (kind === "bomb") {
      ctx.arc(0, 2, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(3, -3);
      ctx.lineTo(7, -8);
      ctx.stroke();
    } else {
      ctx.moveTo(-6, -6);
      ctx.lineTo(0, 0);
      ctx.lineTo(-6, 6);
      ctx.moveTo(1, -6);
      ctx.lineTo(7, 0);
      ctx.lineTo(1, 6);
      ctx.stroke();
    }
    ctx.restore();
  }

  drawEnemies(game) {
    const ctx = this.ctx;
    const t = this.time;
    for (const e of game.enemies) {
      const c = ENEMY_COLOR[e.type];
      ctx.fillStyle = c;
      ctx.strokeStyle = c;
      if (e.type === "dasher" && e.state === "aim") {
        ctx.globalAlpha = 0.35 + 0.35 * Math.sin(t * 30);
        ctx.lineWidth = 3;
        ctx.setLineDash([12, 10]);
        ctx.beginPath();
        ctx.moveTo(e.x, e.y);
        ctx.lineTo(e.x + e.ax * 520, e.y + e.ay * 520);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;
      }
      // A soft halo behind every enemy.
      ctx.globalAlpha = 0.18;
      ctx.beginPath();
      ctx.arc(e.x, e.y, e.r * 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = e.type === "rider" && e.age > 12 ? (Math.floor(t * 10) % 2 ? 0.3 : 1) : 1;
      ctx.beginPath();
      switch (e.type) {
        case "chaser":
        case "mini": {
          const r = e.r;
          ctx.moveTo(e.x, e.y - r * 1.3);
          ctx.lineTo(e.x + r, e.y);
          ctx.lineTo(e.x, e.y + r * 1.3);
          ctx.lineTo(e.x - r, e.y);
          ctx.closePath();
          ctx.fill();
          break;
        }
        case "drifter": {
          const n = Math.hypot(e.vx, e.vy) || 1;
          ctx.globalAlpha = 0.35;
          ctx.lineWidth = e.r * 1.2;
          ctx.moveTo(e.x, e.y);
          ctx.lineTo(e.x - (e.vx / n) * 40, e.y - (e.vy / n) * 40);
          ctx.stroke();
          ctx.globalAlpha = 1;
          ctx.beginPath();
          ctx.arc(e.x, e.y, e.r, 0, Math.PI * 2);
          ctx.fill();
          break;
        }
        case "dasher": {
          const a = Math.atan2(e.ay || 0, e.ax || 1);
          const r = e.r * (e.state === "aim" ? 1.25 : 1);
          ctx.moveTo(e.x + Math.cos(a) * r * 1.5, e.y + Math.sin(a) * r * 1.5);
          ctx.lineTo(e.x + Math.cos(a + 2.4) * r, e.y + Math.sin(a + 2.4) * r);
          ctx.lineTo(e.x + Math.cos(a - 2.4) * r, e.y + Math.sin(a - 2.4) * r);
          ctx.closePath();
          ctx.fill();
          break;
        }
        case "splitter": {
          const rot = t * 2;
          for (let i = 0; i <= 6; i++) {
            const a = rot + (i * Math.PI) / 3;
            ctx.lineTo(e.x + Math.cos(a) * e.r, e.y + Math.sin(a) * e.r);
          }
          ctx.fill();
          ctx.fillStyle = "#07070f";
          ctx.beginPath();
          ctx.arc(e.x, e.y, e.r * 0.35, 0, Math.PI * 2);
          ctx.fill();
          break;
        }
        case "rider": {
          const r = e.r;
          ctx.rect(e.x - r, e.y - r, r * 2, r * 2);
          ctx.fill();
          ctx.fillStyle = "#07070f";
          ctx.fillRect(e.x - r * 0.4, e.y - r * 0.4, r * 0.8, r * 0.8);
          break;
        }
      }
      ctx.globalAlpha = 1;
    }
  }

  drawShip(game) {
    const ctx = this.ctx;
    if (game.jumpTrail) {
      const j = game.jumpTrail;
      ctx.globalAlpha = j.t / 0.3;
      ctx.strokeStyle = "#7fe7ff";
      ctx.lineWidth = 6;
      ctx.setLineDash([10, 8]);
      ctx.beginPath();
      ctx.moveTo(j.x1, j.y1);
      ctx.lineTo(j.x2, j.y2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    }
    const p = game.shipPos();
    const g = game.track.segs[game.seg];
    const angle = Math.atan2(g.uy, g.ux) + (game.facing < 0 ? Math.PI : 0);
    if (game.shield) {
      ctx.strokeStyle = "#5bd8ff";
      ctx.lineWidth = 2.5;
      ctx.globalAlpha = 0.6 + 0.3 * Math.sin(this.time * 6);
      ctx.beginPath();
      ctx.arc(p.x, p.y, 22, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    // Blink after a hit (a jump's brief safety doesn't blink).
    if (game.invulnerable > T.JUMP_INVULNERABLE && Math.floor(game.invulnerable * 10) % 2 === 0) return;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(angle);
    if (game.boost > 0) {
      ctx.fillStyle = "rgba(123, 255, 107, 0.5)";
      ctx.beginPath();
      ctx.moveTo(-T.SHIP_RADIUS * 0.6, -5);
      ctx.lineTo(-T.SHIP_RADIUS * (2.2 + Math.random()), 0);
      ctx.lineTo(-T.SHIP_RADIUS * 0.6, 5);
      ctx.fill();
    }
    const R = T.SHIP_RADIUS;
    ctx.fillStyle = "rgba(127, 231, 255, 0.2)";
    ctx.beginPath();
    ctx.arc(0, 0, R * 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(R * 1.4, 0);
    ctx.lineTo(-R, R * 0.9);
    ctx.lineTo(-R * 0.5, 0);
    ctx.lineTo(-R, -R * 0.9);
    ctx.closePath();
    ctx.fillStyle = "#e8fbff";
    ctx.fill();
    ctx.restore();
  }

  drawEffects() {
    const ctx = this.ctx;
    for (const p of this.particles) {
      ctx.globalAlpha = Math.max(0, p.life / p.max);
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    for (const r of this.rings) {
      ctx.globalAlpha = Math.max(0, r.life / r.max);
      ctx.strokeStyle = r.color;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `bold 22px ${SANS}`;
    for (const f of this.floaters) {
      ctx.globalAlpha = Math.min(1, f.life * 2);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x, f.y - 20);
    }
    ctx.globalAlpha = 1;
  }

  // HUD in field pixels: (0, 0) is the field's top-left corner.
  drawHud(game) {
    const ctx = this.ctx;
    const F = this.F;
    const u = F / 1000;
    const pad = 16 * u;
    const cfg = game.cfg;
    const g = cfg.goal;
    ctx.textBaseline = "top";

    if (game.status !== "empty") {
      // Top left: the goal's progress.
      ctx.font = `bold ${26 * u}px ${MONO}`;
      ctx.fillStyle = "#e8d8b0";
      ctx.textAlign = "left";
      let main;
      const left = game.timeLeft;
      if (g.type === "survive" || g.type === "rush") main = `TIME ${left.toFixed(1)}`;
      else if (g.type === "collect") main = `ORBS ${game.orbs}/${g.count}`;
      else if (g.type === "distance") main = `RIDE ${Math.floor(game.distance)}/${g.units}`;
      else main = `TIME ${formatTime(game.elapsed)}`;
      ctx.fillText(main, pad, pad);
      ctx.font = `${18 * u}px ${MONO}`;
      let row = pad + 34 * u;
      if ((g.type === "collect" || g.type === "distance") && left !== null) {
        ctx.fillStyle = left < 10 ? "#ff6b81" : "#c8b890";
        ctx.fillText(`TIME ${left.toFixed(1)}`, pad, row);
        row += 26 * u;
      }
      if (g.type === "rush") {
        ctx.fillStyle = "#ffd166";
        ctx.fillText(`ORBS ${game.orbs}`, pad, row);
        row += 26 * u;
      }
      ctx.fillStyle = game.jumpCooldown === 0 ? "#7fe7ff" : "#5a5a7a";
      ctx.fillText(game.jumpCooldown === 0 ? "JUMP READY" : `JUMP ${game.jumpCooldown.toFixed(1)}`, pad, row);

      // Top centre: lives.
      if (Number.isFinite(game.maxLives)) {
        ctx.textAlign = "center";
        ctx.font = `bold ${28 * u}px ${SANS}`;
        ctx.fillStyle = "#ff6b81";
        const l = Math.max(0, game.lives);
        ctx.fillText("♥".repeat(l) + "♡".repeat(game.maxLives - l), F / 2, pad - 2 * u);
      }

      // Top right: score, wave and combo.
      ctx.textAlign = "right";
      ctx.font = `bold ${26 * u}px ${MONO}`;
      ctx.fillStyle = "#e8d8b0";
      ctx.fillText(`SCORE ${game.score}`, F - pad - 52 * u, pad);
      ctx.font = `${18 * u}px ${MONO}`;
      ctx.fillStyle = "#8a8aca";
      ctx.fillText(`WAVE ${game.wave}`, F - pad - 52 * u, pad + 34 * u);
      if (game.combo > 1) {
        ctx.fillStyle = "#ffd166";
        ctx.fillText(`COMBO x${game.combo}`, F - pad - 52 * u, pad + 60 * u);
      }

      // Bottom left: active power-ups.
      const active = [];
      if (game.shield) active.push(["shield", null]);
      if (game.slow > 0) active.push(["slow", game.slow]);
      if (game.boost > 0) active.push(["boost", game.boost]);
      active.forEach(([kind, t], i) => {
        const x = pad + 20 * u + i * 110 * u;
        const y = F - pad - 20 * u;
        ctx.save();
        ctx.translate(x, y);
        ctx.scale(u * 1.4, u * 1.4);
        this.powerGlyph(kind, 0, 0, 1);
        ctx.restore();
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillStyle = POWER[kind].color;
        ctx.font = `${17 * u}px ${MONO}`;
        ctx.fillText(t === null ? "ON" : t.toFixed(1), x + 18 * u, y);
        ctx.textBaseline = "top";
      });
    }

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    if (game.status === "playing" && game.waveBanner > 0) {
      ctx.globalAlpha = Math.min(1, game.waveBanner);
      ctx.fillStyle = "#ffd166";
      ctx.font = `bold ${44 * u}px ${SANS}`;
      ctx.fillText(`WAVE ${game.wave}`, F / 2, F * 0.28);
      ctx.globalAlpha = 1;
    }
    if (game.status === "playing" && game.nextTrack) {
      ctx.fillStyle = Math.floor(this.time * 6) % 2 ? "#ffffff" : "#7fe7ff";
      ctx.font = `bold ${36 * u}px ${SANS}`;
      ctx.fillText("TRACK SHIFT!", F / 2, F * 0.2);
    }

    if (game.status === "ready") {
      ctx.fillStyle = "rgba(5, 5, 15, 0.6)";
      ctx.fillRect(0, F * 0.33, F, F * 0.34);
      ctx.fillStyle = "#8a8aca";
      ctx.font = `bold ${20 * u}px ${MONO}`;
      ctx.fillText(cfg.id ? `LEVEL ${cfg.id}` : cfg.name.toUpperCase(), F / 2, F * 0.38);
      ctx.fillStyle = "#ffffff";
      ctx.font = `bold ${46 * u}px ${SANS}`;
      ctx.fillText(cfg.id ? cfg.name : goalText(cfg), F / 2, F * 0.44);
      ctx.fillStyle = "#ffd166";
      ctx.font = `${24 * u}px ${SANS}`;
      ctx.fillText(cfg.id ? goalText(cfg) : "", F / 2, F * 0.505);
      ctx.fillStyle = "#b8b8e0";
      ctx.font = `${19 * u}px ${SANS}`;
      wrap(ctx, cfg.tip || "", F / 2, F * 0.555, F * 0.8, 24 * u);
      ctx.fillStyle = Math.floor(this.time * 2) % 2 ? "#7fe7ff" : "#ffffff";
      ctx.font = `bold ${22 * u}px ${SANS}`;
      ctx.fillText(touch.enabled ? "Drag to move and start" : "Press an arrow key to start", F / 2, F * 0.635);
    }

    if (game.status === "empty") {
      ctx.fillStyle = "#e8d8b0";
      ctx.font = `bold ${40 * u}px ${SANS}`;
      ctx.fillText("Nothing to ride", F / 2, F / 2);
    }
  }

  drawTouch(game) {
    const ctx = this.ctx;
    const jb = jumpButton(this.W, this.H);
    const ready = game.jumpCooldown === 0;
    ctx.globalAlpha = touch.jumpFlash > 0 ? 0.9 : 0.5;
    ctx.fillStyle = "rgba(20, 30, 60, 0.6)";
    ctx.strokeStyle = ready ? "#7fe7ff" : "#5a5a7a";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(jb.x, jb.y, jb.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = ready ? "#7fe7ff" : "#5a5a7a";
    ctx.font = `bold ${jb.r * 0.38}px ${SANS}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("JUMP", jb.x, jb.y);
    const s = touch.stick;
    if (s) {
      ctx.globalAlpha = 0.4;
      ctx.strokeStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(s.ox, s.oy, 70, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 0.6;
      ctx.fillStyle = "#7fe7ff";
      ctx.beginPath();
      ctx.arc(s.x, s.y, 28, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
}

function wrap(ctx, text, x, y, maxWidth, lineHeight) {
  const words = text.split(" ");
  let line = "";
  const lines = [];
  for (const w of words) {
    const test = line ? line + " " + w : w;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = w;
    } else line = test;
  }
  if (line) lines.push(line);
  lines.forEach((l, i) => ctx.fillText(l, x, y + i * lineHeight));
}

export function formatTime(s) {
  const m = Math.floor(s / 60);
  const r = s - m * 60;
  return `${m}:${r < 10 ? "0" : ""}${r.toFixed(1)}`;
}
