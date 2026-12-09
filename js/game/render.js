// Draws the game in a flat, sharp-edged arcade style: solid colours, bevelled edges,
// square corners, hard drop-shadows. Reads game state; never changes it.
// Every colour comes from `T` in themes.js.
import * as C from './constants.js';
import { POWERUPS } from './powerups.js';
import { T, color } from './themes.js';
import { font } from './fonts.js';

const { W, H, FIELD, HUD_H, PADDLE_Y, PADDLE_H, BALL_R } = C;

// The scoreboard: a row of labels, then a row of big values; the files start at HUD_FILES_X.
const HUD_LY = 15;
const HUD_VY = 39;
const HUD_FILES_X = 512;

// Falling capsules: drawn at this share of the area that catches them, with labels this size.
const PILL_DRAWN = 0.85;
const PILL_TEXT = 10;

// The title screen's falling bits: the width of a column and the distance from one bit to the next.
const RAIN_W = 12;
const RAIN_STEP = 11;

export class Renderer {
  constructor(canvas, pages) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.pages = pages;
    this.scale = 1;
    this.cache = new Map();
    this.bg = null;
    this.dark = null;
    this.reducedMotion = false;
    this.touch = false; // true on phones and tablets: the on-screen instructions say "tap", not "press Space"
    this.rain = makeRain();
  }

  resize(cssW, cssH, dpr) {
    const w = Math.max(1, Math.round(cssW * dpr));
    const h = Math.max(1, Math.round(cssH * dpr));
    // Same size as before: keep the canvas and every cached sprite. Returns whether anything changed.
    if (this.canvas.width === w && this.canvas.height === h) return false;
    this.canvas.width = w;
    this.canvas.height = h;
    this.scale = w / W;
    this.cache.clear();
    this.bg = this.dark = null;
    return true;
  }

  // Offscreen canvas at device resolution, drawn in game coordinates.
  layer(w, h, draw) {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.ceil(w * this.scale));
    c.height = Math.max(1, Math.ceil(h * this.scale));
    const x = c.getContext('2d');
    x.scale(c.width / w, c.height / h);
    draw(x);
    return c;
  }

  // Where something that moves is this frame: `alpha` of the way from where it was before the last
  // game step to where it is now (see Game.keepPrevious). The game moves in fixed steps but the
  // screen refreshes on its own schedule; drawing in between makes things move evenly.
  at(prev, cur) {
    return prev === undefined ? cur : prev + (cur - prev) * this.alpha;
  }

  // The same, plus `off`, snapped to a whole screen pixel: for crisp shapes like the paddle and the
  // capsules. Screen pixels rather than game pixels (each about 2-3 screen pixels), so they glide.
  pos(prev, cur, off = 0) {
    return Math.round((this.at(prev, cur) + off) * this.scale) / this.scale;
  }

  // alpha: how far the screen is between the last two game steps (0 to 1), for smooth movement.
  draw(g, alpha = 1) {
    this.alpha = alpha;
    const ctx = this.ctx;
    ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    ctx.imageSmoothingEnabled = false;
    if (!this.bg) this.bg = this.layer(W, H, (x) => drawBackground(x));
    ctx.drawImage(this.bg, 0, 0, W, H);
    if (g.mode === 'title' || g.mode === 'win') this.drawRain(this.reducedMotion ? 0 : g.t); // reduced motion: the rain stands still

    ctx.save();
    if (!this.reducedMotion && g.fx.shake > 0 && !g.paused) {
      ctx.translate(Math.round((Math.random() - 0.5) * g.fx.shake), Math.round((Math.random() - 0.5) * g.fx.shake));
    }
    if (g.mode === 'play' || g.mode === 'clear' || g.mode === 'over') {
      this.drawBricks(g);
      if (g.effects.backup) this.drawNet(g);
      this.drawPills(g);
      this.drawLasers(g);
      this.drawPaddle(g);
      this.drawBalls(g);
      if (g.level.dark && g.mode !== 'over') this.drawDarkness(g);
      this.drawBursts(g);
      this.drawTexts(g);
    }
    ctx.restore();

    this.drawWalls();
    this.drawHud(g);
    if (g.fx.flash > 0 && !this.reducedMotion) {
      ctx.fillStyle = `rgba(255,255,255,${(g.fx.flash * 0.45).toFixed(3)})`;
      ctx.fillRect(FIELD.x, FIELD.y, FIELD.w, FIELD.h);
    }

    if (g.mode === 'title') this.drawTitle(g);
    else if (g.mode === 'over') this.drawGameOver(g);
    else if (g.mode === 'win') this.drawWin(g);
    else if (g.banner) this.drawBanner(g, g.banner);
    if (g.paused) this.drawPaused(g);
  }

  // ------------------------------------------------------------ playfield

  drawBricks(g) {
    const ctx = this.ctx;
    for (const br of g.bricks) {
      if (!br.alive) continue;
      const fill = br.steel || br.mystery || br.bad || br.fixedColor || br.maxHp === 1 ? br.color : T.hp[br.hp];
      const key = `b|${br.w.toFixed(2)}|${br.h}|${fill}|${br.steel ? 's' : br.mystery ? 'm' : br.bad ? 'x' : 'n'}`;
      let spr = this.cache.get(key);
      if (!spr) {
        spr = this.layer(br.w, br.h, (x) => drawBrickSprite(x, br.w, br.h, fill, br));
        this.cache.set(key, spr);
      }
      ctx.drawImage(spr, br.x, br.y, br.w, br.h);
      if (!br.steel && br.hp < br.maxHp) drawCracks(ctx, br);
      if (br.flash > 0) {
        ctx.fillStyle = `rgba(255,255,255,${Math.min(0.8, br.flash * 5).toFixed(3)})`;
        ctx.fillRect(br.x + 1, br.y + 1, br.w - 2, br.h - 2);
      }
    }
  }

  drawNet(g) {
    const ctx = this.ctx;
    ctx.fillStyle = T.net.on;
    ctx.fillRect(FIELD.x, C.NET_Y - 1, FIELD.w, 4);
    ctx.fillStyle = T.net.top;
    ctx.fillRect(FIELD.x, C.NET_Y - 1, FIELD.w, 1);
    text(ctx, 'BACKUP', FIELD.x + 6, C.NET_Y - 10, 10, T.net.label, 'left', true);
  }

  drawPaddle(g) {
    const ctx = this.ctx;
    const p = g.paddle;
    const e = g.effects;
    const w = Math.round(p.w);
    const x = this.pos(p.px, p.x, -w / 2);
    const y = PADDLE_Y;
    const h = PADDLE_H;
    const rot = e.width === 'rot';
    ctx.fillStyle = T.ink;
    ctx.fillRect(x - 1, y - 1, w + 2, h + 2);
    const pc = rot ? T.paddleRot : T.paddle;
    bevelRect(ctx, x, y, w, h, pc.base, pc.hi, pc.lo, 2);
    const capColor = e.scan > 0 ? T.laser : T.paddleCap;
    const cap = Math.min(14, Math.floor(w / 4));
    for (const cx of [x, x + w - cap]) {
      bevelRect(ctx, cx, y, cap, h, capColor, lighten(capColor, 0.5), darken(capColor, 0.45), 2);
    }
    ctx.fillStyle = T.ink;
    ctx.fillRect(x + cap, y, 1, h);
    ctx.fillRect(x + w - cap - 1, y, 1, h);
    if (e.ingest > 0) {
      ctx.fillStyle = T.gold;
      ctx.fillRect(x + cap + 2, y - 3, w - cap * 2 - 4, 3);
    }
    if (e.scan > 0) {
      ctx.fillStyle = T.ink;
      ctx.fillRect(x + 3, y - 7, 6, 7);
      ctx.fillRect(x + w - 9, y - 7, 6, 7);
      ctx.fillStyle = T.laser;
      ctx.fillRect(x + 4, y - 6, 4, 6);
      ctx.fillRect(x + w - 8, y - 6, 4, 6);
    }
  }

  drawBalls(g) {
    const ctx = this.ctx;
    const bs = g.effects.crawl > 0 ? T.ballCrawl : T.ball;
    ctx.globalAlpha = g.effects.linkrot > 0 ? 0.18 : 1; // link rot: the ball fades to a faint ghost while it lasts
    // Exactly where it is, not snapped to a pixel: it moves the same distance every frame.
    for (const b of g.balls) drawBall(ctx, this.at(b.px, b.x), this.at(b.py, b.y), bs.face, bs.shade);
    ctx.globalAlpha = 1;
  }

  // Capsules are drawn at PILL_DRAWN of the area that catches them (p.w x p.h), centred on it, so
  // they look a little smaller while catching them stays exactly as easy.
  drawPills(g) {
    const ctx = this.ctx;
    for (const p of g.pills) {
      const w = Math.round(p.w * PILL_DRAWN);
      const h = Math.round(p.h * PILL_DRAWN);
      const x = this.pos(p.px, p.x, -w / 2);
      const y = this.pos(p.py, p.y, -h / 2);
      const cx = x + w / 2;
      const cy = y + h / 2;
      if (p.file) {
        // A hidden file: the same size and outline as a power-up, in manila "paper", with a small
        // page icon and its short name. Easy to spot if you look, but it doesn't shout.
        const page = this.pages.find((q) => q.id === p.file);
        const col = color('paper');
        drawPill(ctx, x, y, w, h, col, lighten(col, 0.55), darken(col, 0.45), T.ink, 1);
        const iw = Math.round(h * 0.42);
        const ih = Math.round(h * 0.6);
        drawDocIcon(ctx, x + Math.round(h * 0.5), y + Math.round((h - ih) / 2), iw, ih, T.text);
        text(ctx, page ? page.pill : 'FILE', cx + (iw + 4) / 2, cy + 0.5, PILL_TEXT, T.ink);
      } else {
        const def = POWERUPS[p.kind];
        const col = color(def.good ? def.color : 'danger');
        drawPill(ctx, x, y, w, h, col, lighten(col, 0.55), darken(col, 0.45), T.ink, 1);
        text(ctx, def.label, cx, cy + 0.5, PILL_TEXT, !def.good || isDark(col) ? T.text : T.ink);
      }
    }
  }

  drawLasers(g) {
    const ctx = this.ctx;
    for (const z of g.lasers) {
      const x = this.pos(z.px, z.x);
      const y = this.pos(z.py, z.y);
      ctx.fillStyle = T.laser;
      ctx.fillRect(x - 1, y - 10, 3, 12);
      ctx.fillStyle = T.laserCore;
      ctx.fillRect(x, y - 10, 1, 12);
    }
  }

  // Explosions and "file detected" bursts: expanding square outlines.
  drawBursts(g) {
    if (this.reducedMotion) return;
    const ctx = this.ctx;
    for (const f of g.fx.flares) {
      const k = f.t / f.life;
      const r = Math.round(8 + 70 * k);
      ctx.strokeStyle = hexA(color(f.color), 1 - k);
      ctx.lineWidth = 3;
      ctx.strokeRect(Math.round(f.x) - r, Math.round(f.y) - r, r * 2, r * 2);
      if (k < 0.5) {
        const s = Math.round(r * 0.5);
        ctx.strokeStyle = hexA('#ffffff', 1 - k * 2);
        ctx.lineWidth = 2;
        ctx.strokeRect(Math.round(f.x) - s, Math.round(f.y) - s, s * 2, s * 2);
      }
    }
  }

  drawTexts(g) {
    const ctx = this.ctx;
    for (const q of g.fx.texts) {
      ctx.globalAlpha = Math.max(0, Math.min(1, (q.life - q.t) / 0.3));
      text(ctx, q.str, Math.round(q.x), Math.round(q.y), 12, color(q.color), 'center', true);
    }
    ctx.globalAlpha = 1;
  }

  // Level 12: the lights are low. Only the area around the balls and paddle is lit.
  drawDarkness(g) {
    if (!this.dark) {
      this.dark = document.createElement('canvas');
      this.dark.width = this.canvas.width;
      this.dark.height = this.canvas.height;
    }
    const d = this.dark.getContext('2d');
    d.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    d.globalCompositeOperation = 'source-over';
    d.clearRect(0, 0, W, H);
    d.fillStyle = T.darkness;
    d.fillRect(FIELD.x, FIELD.y, FIELD.w, FIELD.h);
    d.globalCompositeOperation = 'destination-out';
    // The lights follow the same in-between positions as the things they light (see at).
    const lights = g.balls.map((b) => [this.at(b.px, b.x), this.at(b.py, b.y), 120]);
    lights.push([this.at(g.paddle.px, g.paddle.x), PADDLE_Y, 90]);
    for (const p of g.pills) lights.push([this.at(p.px, p.x), this.at(p.py, p.y), 40]);
    for (const [x, y, r] of lights) {
      const grd = d.createRadialGradient(x, y, 0, x, y, r);
      grd.addColorStop(0, 'rgba(0,0,0,1)');
      grd.addColorStop(0.8, 'rgba(0,0,0,0.9)');
      grd.addColorStop(1, 'rgba(0,0,0,0)');
      d.fillStyle = grd;
      d.fillRect(x - r, y - r, r * 2, r * 2);
    }
    this.ctx.drawImage(this.dark, 0, 0, W, H);
  }

  // The falling bits behind the title. Each column is drawn once and kept as a picture, then
  // moved down the screen: 26 pictures a frame instead of a few hundred separate characters.
  drawRain(t) {
    const ctx = this.ctx;
    ctx.save();
    ctx.beginPath();
    ctx.rect(FIELD.x, FIELD.y, FIELD.w, FIELD.h);
    ctx.clip();
    for (let i = 0; i < this.rain.length; i++) {
      const col = this.rain[i];
      const tall = (col.bits.length - 1) * RAIN_STEP + RAIN_W;
      const bottom = Math.round(((t * col.speed + col.offset) % (H + 200)) - 100) + RAIN_W / 2; // under the lowest bit
      if (bottom < FIELD.y || bottom - tall > H) continue;
      let spr = this.cache.get(`rain|${i}`);
      if (!spr) {
        spr = this.layer(RAIN_W, tall, (x) => drawRainColumn(x, col, tall));
        this.cache.set(`rain|${i}`, spr);
      }
      ctx.drawImage(spr, col.x - RAIN_W / 2, bottom - tall, RAIN_W, tall);
    }
    ctx.restore();
  }

  // The walls are three thin strips around the playfield, so only those strips are copied
  // (pixel for pixel) from the walls picture, not the whole, mostly empty, thing.
  drawWalls() {
    let spr = this.cache.get('walls');
    if (!spr) {
      spr = this.layer(W, H, (x) => drawWallsSprite(x));
      this.cache.set('walls', spr);
    }
    const ctx = this.ctx;
    const s = this.scale;
    const top = Math.floor(HUD_H * s);
    const inner = Math.ceil(FIELD.y * s);
    const left = Math.ceil(FIELD.x * s);
    const right = Math.floor((FIELD.x + FIELD.w) * s);
    const strip = (x, y, w, h) => { if (w > 0 && h > 0) ctx.drawImage(spr, x, y, w, h, x, y, w, h); };
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    strip(0, top, spr.width, inner - top);
    strip(0, inner, left, spr.height - inner);
    strip(right, inner, spr.width - right, spr.height - inner);
    ctx.restore();
  }

  // ------------------------------------------------------------ HUD + screens

  // Two rows: labels on top, big values underneath, in left-aligned groups.
  drawHud(g) {
    const ctx = this.ctx;
    const LY = HUD_LY;
    const VY = HUD_VY;
    label(ctx, 'SCORE', 20, LY);
    text(ctx, String(g.score).padStart(7, '0'), 20, VY, 20, T.text, 'left');
    label(ctx, 'HI', 150, LY);
    text(ctx, String(Math.max(g.hi, g.score)).padStart(7, '0'), 150, VY, 20, T.gold, 'left');
    label(ctx, 'LEVEL', 280, LY);
    const lvl = g.mode === 'title' ? '--/12' : `${String(g.levelIndex + 1).padStart(2, '0')}/12`;
    text(ctx, lvl, 280, VY, 20, T.accent, 'left');
    label(ctx, 'LIVES', 384, LY);
    const lives = g.mode === 'title' ? C.START_LIVES : g.lives;
    const shown = Math.min(lives, 4);
    for (let i = 0; i < shown; i++) drawMiniPaddle(ctx, 384 + i * 25, VY);
    if (lives > shown) text(ctx, `+${lives - shown}`, 384 + shown * 25, VY, 12, T.text, 'left');
    label(ctx, 'FILES', HUD_FILES_X, LY);
    for (const { page, x, y } of this.hudFiles()) {
      const on = g.found.has(page.id);
      drawDocIcon(ctx, x, y, 12, 16, on ? T.gold : T.fileOff);
      text(ctx, page.hud, x + 16, VY, 12, on ? T.gold : T.fileOffText, 'left');
    }
  }

  // Where each file sits in the scoreboard: the box around its icon and name, in game
  // coordinates. main.js puts a link over each file that has been found.
  hudFiles() {
    let spots = this.cache.get('hudFiles'); // measured once; the cache is cleared when the size or font changes
    if (spots) return spots;
    const ctx = this.ctx;
    ctx.font = font(12);
    let x = HUD_FILES_X;
    spots = this.pages.map((page) => {
      const w = 16 + ctx.measureText(page.hud).width; // icon, gap, name
      const spot = { page, x, y: HUD_VY - 8, w, h: 16 };
      x += w + 11;
      return spot;
    });
    this.cache.set('hudFiles', spots);
    return spots;
  }

  dim(a = 0.6) {
    this.ctx.fillStyle = `rgba(${T.overlay},${a})`;
    this.ctx.fillRect(FIELD.x, FIELD.y, FIELD.w, FIELD.h);
  }

  drawTitle(g) {
    const ctx = this.ctx;
    this.dim(0.3);
    bigText(ctx, 'BITSTREAM', W / 2, 150, 66, T.accent);
    text(ctx, 'A DIGITAL PRESERVATION BRICK-BREAKER', W / 2, 212, 16, T.text, 'center', true);
    text(ctx, '4 FILES ARE HIDDEN IN THE BRICKS.', W / 2, 252, 18, T.gold, 'center', true);
    text(ctx, 'RECOVER THEM.', W / 2, 278, 18, T.gold, 'center', true);
    text(ctx, this.touch ? 'TAP TO START' : 'PRESS SPACE OR CLICK TO START', W / 2, 330, 22, T.text, 'center', true);
    if (g.maxLevel > 1) { // input.js treats a tap or click on this line as "continue"
      const words = this.touch ? `TAP HERE TO CONTINUE FROM LEVEL ${String(g.maxLevel).padStart(2, '0')}` : `PRESS C OR CLICK HERE TO CONTINUE FROM LEVEL ${String(g.maxLevel).padStart(2, '0')}`;
      text(ctx, `[ ${words} ]`, W / 2, C.CONTINUE_Y, 16, T.accent, 'center', true);
    }
    const rows = this.touch ? [
      ['DRAG', 'MOVE'],
      ['TAP', 'LAUNCH + FIRE'],
      ['PAUSE BUTTON', 'PAUSE'],
      ['SOUND BUTTON', 'SOUND ON/OFF'],
    ] : [
      ['ARROWS / A D', 'MOVE'],
      ['SPACE / CLICK', 'LAUNCH + FIRE'],
      ['P', 'PAUSE'],
      ['M', 'SOUND ON/OFF'],
    ];
    panel(ctx, 175, 396, 450, 156);
    rows.forEach(([k, v], i) => {
      text(ctx, k, 384, 425 + i * 33, 16, T.accent, 'right');
      text(ctx, v, 408, 425 + i * 33, 16, T.text, 'left');
    });
  }

  drawBanner(g, b) {
    const ctx = this.ctx;
    ctx.globalAlpha = Math.max(0, Math.min(1, (b.life - b.t) / 0.3)); // fade out at the end
    if (b.kind === 'level') {
      const y = 362;
      panel(ctx, 130, y - 66, 540, 132);
      text(ctx, b.title, W / 2, y - 40, 16, T.accent, 'center', true);
      bigText(ctx, b.sub, W / 2, y - 3, 28, T.text, 496);
      text(ctx, this.touch ? 'TAP TO LAUNCH' : 'SPACE / CLICK TO LAUNCH', W / 2, y + 40, 14, T.soft, 'center', true);
    } else if (b.kind === 'clear') {
      bigText(ctx, b.title, W / 2, 326, 34, T.gold);
      text(ctx, b.sub, W / 2, 374, 18, T.text, 'center', true);
    } else if (b.kind === 'life') {
      text(ctx, b.title, W / 2, 396, 22, T.lifeText, 'center', true);
      text(ctx, this.touch ? 'TAP TO LAUNCH' : b.sub, W / 2, 428, 14, T.softer, 'center', true);
    } else if (b.kind === 'pill') {
      text(ctx, b.title, W / 2, 464, 16, color(b.color), 'center', true);
      text(ctx, this.touch ? b.sub.replace('SPACE', 'TAP') : b.sub, W / 2, 490, 14, T.text, 'center', true); // "SPACE TO FIRE" is "TAP TO FIRE" on a phone
    }
    ctx.globalAlpha = 1;
  }

  drawPaused(g) {
    this.dim(g.pauseReason === 'file' ? 0.75 : 0.62);
    if (g.pauseReason === 'file') return; // the "file recovered" dialog sits on top
    bigText(this.ctx, 'PAUSED', W / 2, 286, 48, T.text);
    text(this.ctx, this.touch ? 'TAP THE RESUME BUTTON' : 'PRESS SPACE TO RESUME', W / 2, 346, 20, T.accent, 'center', true);
  }

  drawGameOver(g) {
    const ctx = this.ctx;
    this.dim(0.72);
    bigText(ctx, 'CHECKSUM MISMATCH', W / 2, 236, 36, T.danger);
    text(ctx, 'GAME OVER', W / 2, 288, 18, T.dangerSoft, 'center', true);
    text(ctx, `SCORE ${g.score}`, W / 2, 330, 20, T.text, 'center', true);
    text(ctx, `${this.touch ? 'TAP' : 'SPACE / CLICK'}: CONTINUE FROM LEVEL ${String(g.levelIndex + 1).padStart(2, '0')}`, W / 2, 392, 16, T.accent, 'center', true);
    text(ctx, '(YOUR SCORE STARTS OVER)', W / 2, 422, 14, T.soft, 'center', true);
  }

  drawWin(g) {
    const ctx = this.ctx;
    this.dim(0.45);
    bigText(ctx, 'ARCHIVE PRESERVED', W / 2, 222, 40, T.gold);
    text(ctx, 'ALL 12 LEVELS CLEARED.', W / 2, 276, 18, T.text, 'center', true);
    text(ctx, 'EVERY BIT ACCOUNTED FOR.', W / 2, 302, 18, T.text, 'center', true);
    text(ctx, `FINAL SCORE ${g.score}`, W / 2, 346, 22, T.accent, 'center', true);
    text(ctx, this.touch ? 'TAP TO PLAY AGAIN' : 'SPACE / CLICK TO PLAY AGAIN', W / 2, 404, 18, T.text, 'center', true);
  }
}

// ------------------------------------------------------------ drawing helpers

function makeRain() {
  const cols = [];
  let seed = 7;
  const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 26; i++) {
    const len = 6 + Math.floor(r() * 14);
    cols.push({ x: Math.round(30 + i * 29.5 + r() * 10), speed: 30 + r() * 60, offset: r() * 800, bits: Array.from({ length: len }, () => (r() < 0.5 ? '0' : '1')) });
  }
  return cols;
}

// One column of falling bits, brightest at the bottom and fading out towards the top.
function drawRainColumn(ctx, col, tall) {
  ctx.font = font(8);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let i = 0; i < col.bits.length; i++) {
    ctx.fillStyle = `rgba(${T.rain},${(0.2 * (1 - i / col.bits.length)).toFixed(3)})`;
    ctx.fillText(col.bits[i], RAIN_W / 2, tall - RAIN_W / 2 - i * RAIN_STEP);
  }
}

// Small pixel-font text. `shadow` adds a hard 1px drop-shadow.
function text(ctx, str, x, y, size, color, align = 'center', shadow = false) {
  ctx.font = font(size);
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  if (shadow) {
    ctx.fillStyle = T.ink;
    ctx.fillText(str, x + 1, y + 1);
  }
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
}

function label(ctx, str, x, y, align = 'left') {
  text(ctx, str, x, y, 12, T.label, align);
}

// Big headline: flat face colour, dark outline, hard offset shadow.
function bigText(ctx, str, x, y, size, face, maxW = W - 90) {
  ctx.save();
  ctx.font = font(size);
  const wide = ctx.measureText(str).width;
  if (wide > maxW) {
    size = Math.floor((size * maxW) / wide);
    ctx.font = font(size);
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'miter';
  const off = Math.max(2, Math.round(size / 14));
  ctx.lineWidth = Math.max(3, size / 9);
  ctx.strokeStyle = T.ink;
  ctx.fillStyle = face === T.gold ? T.goldShadow : face === T.danger ? T.dangerShadow : T.shadow;
  ctx.strokeText(str, x + off, y + off);
  ctx.fillText(str, x + off, y + off);
  ctx.strokeText(str, x, y);
  ctx.fillStyle = face;
  ctx.fillText(str, x, y);
  ctx.restore();
}

// Flat panel with a double border and square corners.
function panel(ctx, x, y, w, h) {
  ctx.fillStyle = T.panelBg;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = T.text;
  ctx.fillRect(x, y, w, 2);
  ctx.fillRect(x, y + h - 2, w, 2);
  ctx.fillRect(x, y, 2, h);
  ctx.fillRect(x + w - 2, y, 2, h);
  ctx.strokeStyle = T.accent;
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 4.5, y + 4.5, w - 9, h - 9);
}

// Capsule outline: a rectangle whose ends are half-circles.
function pillPath(ctx, x, y, w, h) {
  const r = h / 2;
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.arc(x + w - r, y + r, r, -Math.PI / 2, Math.PI / 2);
  ctx.lineTo(x + r, y + h);
  ctx.arc(x + r, y + r, r, Math.PI / 2, (Math.PI * 3) / 2);
  ctx.closePath();
}

// A power-up capsule in the flat style: solid colour, a light band along the top and a dark band
// along the bottom (the same bevel as the bricks, following the rounded ends), and a small shine.
function drawPill(ctx, x, y, w, h, base, hi, lo, edge, edgeW) {
  pillPath(ctx, x - edgeW, y - edgeW, w + edgeW * 2, h + edgeW * 2);
  ctx.fillStyle = edge;
  ctx.fill();
  ctx.save();
  pillPath(ctx, x, y, w, h);
  ctx.clip();
  ctx.fillStyle = base;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = hi;
  ctx.fillRect(x, y, w, 3);
  ctx.fillStyle = lo;
  ctx.fillRect(x, y + h - 3, w, 3);
  ctx.fillStyle = 'rgba(255,255,255,0.6)';
  pillPath(ctx, x + h * 0.4, y + 1, Math.min(16, w * 0.22), 2.5);
  ctx.fill();
  ctx.restore();
}

// Rectangle with a light top/left edge and a dark bottom/right edge.
function bevelRect(ctx, x, y, w, h, base, hi, lo, e) {
  ctx.fillStyle = base;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = hi;
  ctx.fillRect(x, y, w, e);
  ctx.fillRect(x, y, e, h);
  ctx.fillStyle = lo;
  ctx.fillRect(x, y + h - e, w, e);
  ctx.fillRect(x + w - e, y, e, h);
}

function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function hexA(hex, a) {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${Math.max(0, a).toFixed(3)})`;
}

function mix(hex, target, amt) {
  const [r, g, b] = hexToRgb(hex);
  const m = (c) => Math.round(c + (target - c) * amt);
  return `rgb(${m(r)},${m(g)},${m(b)})`;
}

const lighten = (hex, amt) => mix(hex, 255, amt);
const darken = (hex, amt) => mix(hex, 0, amt);

function isDark(hex) {
  const [r, g, b] = hexToRgb(hex);
  return r * 0.299 + g * 0.587 + b * 0.114 < 140;
}

function drawBackground(ctx) {
  ctx.fillStyle = T.bg;
  ctx.fillRect(0, 0, W, H);
  // faint checkerboard tiles
  ctx.fillStyle = T.tile;
  const s = 32;
  for (let y = FIELD.y; y < H; y += s) {
    for (let x = FIELD.x; x < FIELD.x + FIELD.w; x += s) {
      if (((x - FIELD.x) / s + (y - FIELD.y) / s) % 2 === 0) ctx.fillRect(x, y, s, s);
    }
  }
  // HUD bar
  ctx.fillStyle = T.hudBg;
  ctx.fillRect(0, 0, W, HUD_H);
  ctx.fillStyle = T.hudLine;
  ctx.fillRect(0, HUD_H - 2, W, 2);
}

function drawWallsSprite(ctx) {
  const { base, hi, lo } = T.wall;
  // side walls in blocks
  for (const x0 of [0, W - C.WALL]) {
    for (let y = HUD_H; y < H; y += 46) {
      bevelRect(ctx, x0, y, C.WALL, Math.min(46, H - y), base, hi, lo, 2);
      ctx.fillStyle = T.ink;
      ctx.fillRect(x0, y, C.WALL, 1);
    }
  }
  // top wall in blocks
  for (let x = 0; x < W; x += 50) {
    bevelRect(ctx, x, HUD_H, Math.min(50, W - x), FIELD.y - HUD_H, base, hi, lo, 2);
    ctx.fillStyle = T.ink;
    ctx.fillRect(x, HUD_H, 1, FIELD.y - HUD_H);
  }
  // dark line along the inside of the walls
  ctx.fillStyle = T.ink;
  ctx.fillRect(FIELD.x - 1, FIELD.y, 1, H - FIELD.y);
  ctx.fillRect(FIELD.x + FIELD.w, FIELD.y, 1, H - FIELD.y);
  ctx.fillRect(FIELD.x - 1, FIELD.y - 1, FIELD.w + 2, 1);
}

function drawBrickSprite(ctx, w, h, fill, br) {
  // 1px gap on every side shows the background between bricks.
  const x = 1, y = 1, bw = w - 2, bh = h - 2;
  const e = Math.max(2, Math.min(3, Math.round(bh / 7)));
  if (br.steel) {
    bevelRect(ctx, x, y, bw, bh, T.steel.base, T.steel.hi, T.steel.lo, e);
    ctx.fillStyle = T.steel.lo;
    if (bw > 16) {
      ctx.fillRect(x + e + 2, y + bh / 2 - 1.5, 3, 3);
      ctx.fillRect(x + bw - e - 5, y + bh / 2 - 1.5, 3, 3);
    }
    return;
  }
  const base = br.bad ? T.bad : fill;
  bevelRect(ctx, x, y, bw, bh, base, lighten(base, 0.45), darken(base, 0.45), e);
  if (br.bad) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(x + e, y + e, bw - 2 * e, bh - 2 * e);
    ctx.clip();
    ctx.fillStyle = T.badHatch;
    for (let k = -bh; k < bw; k += 8) {
      ctx.beginPath();
      ctx.moveTo(x + k, y + bh);
      ctx.lineTo(x + k + bh, y);
      ctx.lineTo(x + k + bh + 3, y);
      ctx.lineTo(x + k + 3, y + bh);
      ctx.fill();
    }
    ctx.restore();
    ctx.font = font(Math.min(10, bh - 6));
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = T.badText;
    ctx.fillText('ERR', w / 2, h / 2 + 1);
  }
  if (br.mystery) {
    ctx.font = font(Math.min(16, bh - 4));
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = T.ink;
    ctx.fillText('?', w / 2, h / 2 + 1);
  }
}

function drawCracks(ctx, br) {
  const dmg = 1 - br.hp / br.maxHp;
  const n = Math.ceil(dmg * 3);
  ctx.save();
  ctx.strokeStyle = T.crack;
  ctx.lineWidth = 1.5;
  ctx.lineJoin = 'miter';
  let s = br.seed + 1;
  const r = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  for (let i = 0; i < n; i++) {
    let x = br.x + br.w * (0.2 + r() * 0.6);
    let y = br.y + 3;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let k = 0; k < 3; k++) {
      x += (r() - 0.5) * br.w * 0.25;
      y += (br.h - 6) / 3;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.restore();
}

function drawDocIcon(ctx, x, y, w, h, color) {
  const f = Math.min(3, Math.floor(w * 0.35));
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + w - f, y);
  ctx.lineTo(x + w, y + f);
  ctx.lineTo(x + w, y + h);
  ctx.lineTo(x, y + h);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = T.docLines;
  for (let i = 0; i < 3; i++) ctx.fillRect(x + 2, y + f + 1 + i * 2, w - 4, 1);
}

function drawMiniPaddle(ctx, x, y) {
  ctx.fillStyle = T.paddle.base;
  ctx.fillRect(x, y - 4, 20, 8);
  ctx.fillStyle = T.paddleCap;
  ctx.fillRect(x, y - 4, 5, 8);
  ctx.fillRect(x + 15, y - 4, 5, 8);
}

// The ball, centred on (x, y): a 1px dark outline, then the shade colour with the face drawn over
// it slightly up and to the left, leaving a shaded crescent on the lower right. Smooth circles at
// the exact position (not snapped to pixels), so the ball looks the same wherever it is between
// pixels and moves evenly.
function drawBall(ctx, x, y, face, shade) {
  ctx.fillStyle = T.ink;
  ctx.beginPath();
  ctx.arc(x, y, BALL_R + 1, 0, Math.PI * 2);
  ctx.fill();
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, BALL_R, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = shade;
  ctx.fill();
  ctx.fillStyle = face;
  ctx.beginPath();
  ctx.arc(x - 1.2, y - 1.2, BALL_R - 0.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}
