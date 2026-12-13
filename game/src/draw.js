// draw.js — all canvas drawing for Lantern Maze. No game logic here: it
// reads the state and paints it. Every animation phase derives from the
// `nowMs` clock the caller passes, so a frozen clock renders a frozen frame
// (that is how the screenshots stay deterministic).

import { keyOf, isOpen } from './maze.js';
import { formatTime, exploredCount, totalOpen, parMs } from './state.js';

export const W = 1280;
export const H = 800;

const PANEL = { x: 800, y: 32, w: 448, h: 736 };
const MAZE_BOX = { x: 32, y: 32, w: 752, h: 736 };

/** Pixel layout of the maze for the current size. */
export function layout(game) {
  const { cols, rows } = game.maze;
  const cell = Math.max(18, Math.floor(Math.min(MAZE_BOX.w / cols, MAZE_BOX.h / rows)));
  const px = cols * cell;
  const py = rows * cell;
  return {
    cell,
    ox: MAZE_BOX.x + Math.floor((MAZE_BOX.w - px) / 2),
    oy: MAZE_BOX.y + Math.floor((MAZE_BOX.h - py) / 2),
    px,
    py,
  };
}

const cellCenter = (l, x, y) => ({ x: l.ox + (x + 0.5) * l.cell, y: l.oy + (y + 0.5) * l.cell });

/** Player pixel position, interpolating a walk in progress. */
export function playerPixel(game, nowMs) {
  const l = layout(game);
  const w = game.walk;
  if (!w) return cellCenter(l, game.player.x, game.player.y);
  const t = Math.min(1, Math.max(0, (nowMs - w.startMs) / 150));
  const e = t * t * (3 - 2 * t); // smoothstep
  const a = cellCenter(l, w.from.x, w.from.y);
  const b = cellCenter(l, w.to.x, w.to.y);
  return { x: a.x + (b.x - a.x) * e, y: a.y + (b.y - a.y) * e };
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// Static background dust, same dots every run (fixed seed baked in).
const DUST = (() => {
  let s = 123456789;
  const next = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const out = [];
  for (let i = 0; i < 70; i++) {
    out.push({ x: next() * W, y: next() * H, r: 0.6 + next() * 1.4, a: 0.12 + next() * 0.25 });
  }
  return out;
})();

function drawBackground(ctx) {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#0d1122');
  g.addColorStop(1, '#080a14');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  for (const d of DUST) {
    ctx.fillStyle = `rgba(180, 195, 255, ${d.a})`;
    ctx.beginPath();
    ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawMaze(ctx, game, nowMs) {
  const l = layout(game);
  const { maze } = game;
  const menuPreview = game.screen === 'menu';
  const explored = (x, y) => menuPreview || game.visited.has(keyOf(x, y));

  // Board backdrop.
  ctx.fillStyle = '#05060c';
  roundRect(ctx, l.ox - 6, l.oy - 6, l.px + 12, l.py + 12, 10);
  ctx.fill();

  for (let y = 0; y < maze.rows; y++) {
    for (let x = 0; x < maze.cols; x++) {
      const px = l.ox + x * l.cell;
      const py = l.oy + y * l.cell;
      const open = maze.walls[y * maze.cols + x] === 0;
      if (open) {
        if (!explored(x, y)) continue; // stays board-dark
        const checker = (x + y) % 2 === 0;
        ctx.fillStyle = menuPreview
          ? 'rgba(42, 47, 69, 0.72)'
          : checker
            ? '#2b3049'
            : '#272c42';
        ctx.fillRect(px, py, l.cell, l.cell);
        if (!menuPreview) {
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.045)';
          ctx.lineWidth = 1;
          ctx.strokeRect(px + 0.5, py + 0.5, l.cell - 1, l.cell - 1);
        }
      } else {
        // A wall shows once any neighbour is explored, so the maze unfolds.
        const near =
          explored(x, y) ||
          (x > 0 && explored(x - 1, y)) ||
          (x < maze.cols - 1 && explored(x + 1, y)) ||
          (y > 0 && explored(x, y - 1)) ||
          (y < maze.rows - 1 && explored(x, y + 1));
        if (!near) continue;
        ctx.fillStyle = menuPreview ? 'rgba(61, 70, 102, 0.68)' : '#3d4666';
        ctx.fillRect(px, py, l.cell, l.cell);
        ctx.fillStyle = menuPreview ? 'rgba(85, 97, 140, 0.55)' : '#55618c';
        ctx.fillRect(px, py, l.cell, 3);
      }
    }
  }

  // The gate's light pillar: visible through the dark, so the way out is marked.
  const gate = cellCenter(l, maze.exit.x, maze.exit.y);
  const pulse = 0.10 + 0.05 * Math.sin(nowMs / 600);
  const pillar = ctx.createLinearGradient(gate.x, l.oy - 6, gate.x, l.oy + l.py + 6);
  pillar.addColorStop(0, `rgba(245, 197, 66, ${pulse + 0.10})`);
  pillar.addColorStop(1, `rgba(245, 197, 66, ${pulse * 0.4})`);
  ctx.fillStyle = pillar;
  ctx.fillRect(gate.x - l.cell * 0.32, l.oy - 6, l.cell * 0.64, l.py + 12);

  // Coins on explored cells.
  for (const c of game.coins) {
    if (c.taken || !explored(c.x, c.y) || menuPreview) continue;
    const p = cellCenter(l, c.x, c.y);
    const r = l.cell * 0.22;
    ctx.fillStyle = '#8a6d1f';
    ctx.beginPath();
    ctx.arc(p.x, p.y + 1.5, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffd166';
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff3b0';
    ctx.beginPath();
    ctx.arc(p.x - r * 0.3, p.y - r * 0.3, r * 0.35, 0, Math.PI * 2);
    ctx.fill();
  }

  // The gate itself, once its cell is explored.
  if (explored(maze.exit.x, maze.exit.y) && !menuPreview) {
    const r = l.cell * 0.42;
    const glow = ctx.createRadialGradient(gate.x, gate.y, 2, gate.x, gate.y, r * 2.2);
    glow.addColorStop(0, 'rgba(245, 197, 66, 0.55)');
    glow.addColorStop(1, 'rgba(245, 197, 66, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(gate.x, gate.y, r * 2.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f5c542';
    ctx.beginPath();
    ctx.arc(gate.x, gate.y, r, 0, Math.PI, true);
    ctx.fill();
    ctx.fillRect(gate.x - r, gate.y - r * 0.4, r * 2, r * 0.4);
    ctx.fillStyle = '#7a5c10';
    ctx.font = `bold ${Math.max(9, Math.floor(l.cell * 0.24))}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('EXIT', gate.x, gate.y + l.cell * 0.42);
  }

  // Start marker.
  if (!menuPreview) {
    const s = cellCenter(l, maze.start.x, maze.start.y);
    ctx.strokeStyle = 'rgba(45, 212, 191, 0.65)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(s.x, s.y, l.cell * 0.3, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Win sparks.
  for (const p of game.particles) {
    const alpha = Math.max(0, 1 - p.age / p.life);
    const px = l.ox + (p.x + 0.5) * l.cell;
    const py = l.oy + (p.y + 0.5) * l.cell;
    ctx.fillStyle = p.color;
    ctx.globalAlpha = alpha;
    ctx.fillRect(px - p.size / 2, py - p.size / 2, p.size, p.size);
  }
  ctx.globalAlpha = 1;

  // The wanderer, unless we are on the menu.
  if (!menuPreview) drawPlayer(ctx, game, nowMs);
}

function drawPlayer(ctx, game, nowMs) {
  const p = playerPixel(game, nowMs);
  const l = layout(game);
  const bob = game.screen === 'playing' ? Math.sin(nowMs / 280) * l.cell * 0.03 : 0;
  const y = p.y + bob;

  // Lantern glow.
  const glow = ctx.createRadialGradient(p.x, y, 4, p.x, y, l.cell * 3.1);
  glow.addColorStop(0, 'rgba(255, 209, 102, 0.20)');
  glow.addColorStop(0.5, 'rgba(255, 209, 102, 0.07)');
  glow.addColorStop(1, 'rgba(255, 209, 102, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(p.x, y, l.cell * 3.1, 0, Math.PI * 2);
  ctx.fill();

  // Shadow.
  ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
  ctx.beginPath();
  ctx.ellipse(p.x, p.y + l.cell * 0.34, l.cell * 0.26, l.cell * 0.09, 0, 0, Math.PI * 2);
  ctx.fill();

  // Cloak.
  const r = l.cell * 0.30;
  ctx.fillStyle = '#14b8a6';
  ctx.beginPath();
  ctx.arc(p.x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#0f766e';
  ctx.beginPath();
  ctx.moveTo(p.x - r, y + r * 0.2);
  ctx.lineTo(p.x, y + r * 1.05);
  ctx.lineTo(p.x + r, y + r * 0.2);
  ctx.closePath();
  ctx.fill();

  // Hood + face.
  ctx.fillStyle = '#0d9488';
  ctx.beginPath();
  ctx.arc(p.x, y - r * 0.28, r * 0.62, Math.PI, 0);
  ctx.fill();
  ctx.fillStyle = '#fef3c7';
  ctx.beginPath();
  ctx.arc(p.x, y - r * 0.18, r * 0.34, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#134e4a';
  ctx.beginPath();
  ctx.arc(p.x - r * 0.12, y - r * 0.2, r * 0.055, 0, Math.PI * 2);
  ctx.arc(p.x + r * 0.12, y - r * 0.2, r * 0.055, 0, Math.PI * 2);
  ctx.fill();

  // The lantern itself, swinging gently at the wanderer's side.
  const swing = Math.sin(nowMs / 420) * l.cell * 0.05;
  const lx = p.x + r * 0.95 + swing;
  const ly = y + r * 0.25;
  ctx.strokeStyle = '#8a6d1f';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(p.x + r * 0.6, y + r * 0.1);
  ctx.lineTo(lx, ly - r * 0.28);
  ctx.stroke();
  ctx.fillStyle = '#ffd166';
  roundRect(ctx, lx - r * 0.16, ly - r * 0.28, r * 0.32, r * 0.44, 3);
  ctx.fill();
}

function drawPanel(ctx, game, nowMs) {
  ctx.fillStyle = '#141828';
  roundRect(ctx, PANEL.x, PANEL.y, PANEL.w, PANEL.h, 14);
  ctx.fill();
  ctx.strokeStyle = '#2a2f45';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  let y = PANEL.y + 44;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#e8eaf2';
  ctx.font = 'bold 26px system-ui, sans-serif';
  ctx.fillText('LANTERN MAZE', PANEL.x + 28, y);
  ctx.fillStyle = '#9aa3c0';
  ctx.font = '15px system-ui, sans-serif';
  ctx.fillText(`Level ${game.level} · ${game.difficulty.label} ${game.maze.cols}×${game.maze.rows}`, PANEL.x + 28, y + 26);

  const liveMs = game.timerRunning ? nowMs - (game.startedAtMs ?? nowMs) : game.elapsedMs;
  const rows = [
    ['TIME', formatTime(liveMs), '34px ui-monospace, monospace'],
    ['MOVES', String(game.moves), '30px ui-monospace, monospace'],
    ['COINS', `${game.coinsCollected} / ${game.coins.length}`, '30px ui-monospace, monospace'],
    ['EXPLORED', `${Math.round((exploredCount(game) / totalOpen(game)) * 100)}%`, '30px ui-monospace, monospace'],
    ['SCORE', String(game.score), '30px ui-monospace, monospace'],
  ];
  y += 78;
  for (const [label, value, font] of rows) {
    ctx.fillStyle = '#9aa3c0';
    ctx.font = '13px system-ui, sans-serif';
    ctx.fillText(label, PANEL.x + 28, y);
    ctx.fillStyle = '#e8eaf2';
    ctx.font = font;
    ctx.textAlign = 'right';
    ctx.fillText(value, PANEL.x + PANEL.w - 28, y);
    ctx.textAlign = 'left';
    y += 52;
  }

  ctx.strokeStyle = '#232842';
  ctx.beginPath();
  ctx.moveTo(PANEL.x + 28, y - 8);
  ctx.lineTo(PANEL.x + PANEL.w - 28, y - 8);
  ctx.stroke();

  y += 26;
  ctx.fillStyle = '#9aa3c0';
  ctx.font = 'bold 13px system-ui, sans-serif';
  ctx.fillText('BEST TIME', PANEL.x + 28, y);
  ctx.fillStyle = '#e8eaf2';
  ctx.font = '20px ui-monospace, monospace';
  ctx.textAlign = 'right';
  ctx.fillText(game.bestMs ? formatTime(game.bestMs) : '—', PANEL.x + PANEL.w - 28, y);
  ctx.textAlign = 'left';

  y += 44;
  ctx.fillStyle = '#9aa3c0';
  ctx.font = 'bold 13px system-ui, sans-serif';
  ctx.fillText('PAR', PANEL.x + 28, y);
  ctx.fillStyle = '#e8eaf2';
  ctx.font = '20px ui-monospace, monospace';
  ctx.textAlign = 'right';
  ctx.fillText(formatTime(parMs(game.path.length)), PANEL.x + PANEL.w - 28, y);
  ctx.textAlign = 'left';

  y += 52;
  ctx.fillStyle = '#7c86a8';
  ctx.font = '14px system-ui, sans-serif';
  const help = [
    'WASD / Arrows — walk',
    'R — restart level    N — new maze',
    'P — pause    M — sound',
    'Click a button or press Enter',
  ];
  for (const line of help) {
    ctx.fillText(line, PANEL.x + 28, y);
    y += 24;
  }
  ctx.fillStyle = '#5b637f';
  ctx.font = '12px ui-monospace, monospace';
  ctx.fillText(`Seed ${game.seed}`, PANEL.x + 28, PANEL.y + PANEL.h - 20);
}

function drawToast(ctx, game, nowMs) {
  if (!game.message || nowMs > game.message.untilMs) return;
  ctx.font = '15px system-ui, sans-serif';
  const w = ctx.measureText(game.message.text).width + 36;
  const cx = MAZE_BOX.x + MAZE_BOX.w / 2; // centred on the maze, clear of the panel
  const x = cx - w / 2;
  const y = H - 56;
  ctx.fillStyle = 'rgba(20, 24, 40, 0.92)';
  roundRect(ctx, x, y, w, 36, 18);
  ctx.fill();
  ctx.strokeStyle = '#2a2f45';
  ctx.stroke();
  ctx.fillStyle = '#e8eaf2';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(game.message.text, cx, y + 19);
}

function drawBanner(ctx, game, nowMs) {
  if (game.screen !== 'won' || !game.bannerUntilMs || nowMs >= game.bannerUntilMs) return;
  const w = 460;
  const h = 84;
  const cx = MAZE_BOX.x + MAZE_BOX.w / 2; // centred on the maze, clear of the panel
  const x = cx - w / 2;
  const y = 96;
  ctx.fillStyle = 'rgba(245, 197, 66, 0.95)';
  roundRect(ctx, x, y, w, h, 12);
  ctx.fill();
  ctx.fillStyle = '#3a2c05';
  ctx.font = 'bold 34px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('LEVEL CLEAR!', cx, y + 34);
  ctx.font = '16px system-ui, sans-serif';
  ctx.fillText('The gate opens. Well wandered.', cx, y + 64);
}

// --- overlays -----------------------------------------------------------

function overlayCard(ctx, w, h) {
  ctx.fillStyle = 'rgba(5, 6, 12, 0.78)';
  ctx.fillRect(0, 0, W, H);
  const x = W / 2 - w / 2;
  const y = H / 2 - h / 2;
  ctx.fillStyle = '#141828';
  roundRect(ctx, x, y, w, h, 16);
  ctx.fill();
  ctx.strokeStyle = '#2a2f45';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  return { x, y, w, h };
}

export function menuButtons() {
  const card = { x: W / 2 - 320, y: H / 2 - 250, w: 640, h: 500 };
  const bw = 170;
  const gap = 20;
  const total = bw * 3 + gap * 2;
  const bx = W / 2 - total / 2;
  const by = card.y + 250;
  return [
    { id: 'diff-cozy', x: bx, y: by, w: bw, h: 92 },
    { id: 'diff-classic', x: bx + bw + gap, y: by, w: bw, h: 92 },
    { id: 'diff-grand', x: bx + (bw + gap) * 2, y: by, w: bw, h: 92 },
    { id: 'start', x: W / 2 - 150, y: card.y + 386, w: 300, h: 56 },
  ];
}

export function wonButtons() {
  const card = { x: W / 2 - 300, y: H / 2 - 230, w: 600, h: 460 };
  return [
    { id: 'next', x: W / 2 - 150, y: card.y + 356, w: 300, h: 52 },
    { id: 'replay', x: W / 2 - 150, y: card.y + 356, w: 0, h: 0 }, // keyboard only
  ];
}

/** Which action id (if any) a click at (x, y) hits for the current screen. */
export function hitButton(game, x, y) {
  const list = game.screen === 'menu' ? menuButtons() : game.screen === 'won' ? wonButtons() : [];
  for (const b of list) {
    if (b.w > 0 && x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return b.id;
  }
  return null;
}

function drawLanternIcon(ctx, x, y, lit, size = 30) {
  ctx.save();
  ctx.translate(x, y);
  if (lit) {
    const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, size);
    glow.addColorStop(0, 'rgba(245, 197, 66, 0.5)');
    glow.addColorStop(1, 'rgba(245, 197, 66, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 0, size, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = lit ? '#ffd166' : '#3a3f55';
  roundRect(ctx, -size * 0.32, -size * 0.42, size * 0.64, size * 0.84, 5);
  ctx.fill();
  ctx.fillStyle = lit ? '#fff3b0' : '#565d78';
  ctx.fillRect(-size * 0.18, -size * 0.2, size * 0.36, size * 0.4);
  ctx.fillStyle = lit ? '#8a6d1f' : '#2c3040';
  ctx.fillRect(-size * 0.38, -size * 0.52, size * 0.76, size * 0.12);
  ctx.fillRect(-size * 0.38, size * 0.42, size * 0.76, size * 0.12);
  ctx.restore();
}

function drawMenu(ctx, game) {
  const card = overlayCard(ctx, 640, 500);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#ffd166';
  ctx.font = 'bold 46px system-ui, sans-serif';
  ctx.fillText('LANTERN MAZE', W / 2, card.y + 78);
  ctx.fillStyle = '#c6cde6';
  ctx.font = '17px system-ui, sans-serif';
  ctx.fillText('Wander the dark. Find the golden gate.', W / 2, card.y + 112);
  ctx.fillStyle = '#9aa3c0';
  ctx.font = '14px system-ui, sans-serif';
  ctx.fillText('The map fills in as you walk — every step lights a little more.', W / 2, card.y + 138);

  ctx.fillStyle = '#e8eaf2';
  ctx.font = 'bold 13px system-ui, sans-serif';
  ctx.fillText('CHOOSE YOUR MAZE', W / 2, card.y + 196);

  for (const b of menuButtons().slice(0, 3)) {
    const diff = b.id.replace('diff-', '');
    const active = game.difficulty.id === diff;
    ctx.fillStyle = active ? '#2a3352' : '#1b2036';
    roundRect(ctx, b.x, b.y, b.w, b.h, 10);
    ctx.fill();
    ctx.strokeStyle = active ? '#ffd166' : '#2a2f45';
    ctx.lineWidth = active ? 2 : 1.5;
    ctx.stroke();
    const d = game.difficulty.id === diff ? game.difficulty : null;
    const label = { cozy: 'Cozy', classic: 'Classic', grand: 'Grand' }[diff];
    const size = { cozy: '11 × 11', classic: '17 × 17', grand: '25 × 25' }[diff];
    const hint = { cozy: 'A gentle warm-up', classic: 'The intended maze', grand: 'For patient wanderers' }[diff];
    ctx.fillStyle = '#e8eaf2';
    ctx.font = 'bold 19px system-ui, sans-serif';
    ctx.fillText(label, b.x + b.w / 2, b.y + 34);
    ctx.fillStyle = '#9aa3c0';
    ctx.font = '15px ui-monospace, monospace';
    ctx.fillText(size, b.x + b.w / 2, b.y + 60);
    ctx.font = '12px system-ui, sans-serif';
    ctx.fillText(hint, b.x + b.w / 2, b.y + 80);
    void d;
  }

  const start = menuButtons()[3];
  ctx.fillStyle = '#f5c542';
  roundRect(ctx, start.x, start.y, start.w, start.h, 12);
  ctx.fill();
  ctx.fillStyle = '#3a2c05';
  ctx.font = 'bold 20px system-ui, sans-serif';
  ctx.fillText('Light the lantern  ⏎', W / 2, start.y + 36);

  ctx.fillStyle = '#7c86a8';
  ctx.font = '13px system-ui, sans-serif';
  ctx.fillText('WASD / Arrows to walk · R restart · N new maze · P pause · M sound', W / 2, card.y + 470);
}

function drawWon(ctx, game, nowMs) {
  if (game.bannerUntilMs && nowMs < game.bannerUntilMs) return; // banner still up
  const card = overlayCard(ctx, 600, 460);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#ffd166';
  ctx.font = 'bold 38px system-ui, sans-serif';
  ctx.fillText('LEVEL CLEAR!', W / 2, card.y + 66);

  for (let i = 0; i < 3; i++) {
    drawLanternIcon(ctx, W / 2 + (i - 1) * 56, card.y + 122, i < game.lanterns, 30);
  }
  ctx.fillStyle = '#9aa3c0';
  ctx.font = '14px system-ui, sans-serif';
  const par = parMs(game.path.length);
  ctx.fillText(
    game.lanterns === 3
      ? 'Three lanterns — quicker than par!'
      : game.lanterns === 2
        ? 'Two lanterns — a steady wander.'
        : 'One lantern — the gate still opened.',
    W / 2,
    card.y + 168,
  );

  const rows = [
    ['TIME', formatTime(game.elapsedMs)],
    ['MOVES', String(game.moves)],
    ['COINS', `${game.coinsCollected} / ${game.coins.length}`],
    ['SCORE', String(game.score)],
    ['PAR', formatTime(par)],
  ];
  let y = card.y + 216;
  ctx.font = '17px system-ui, sans-serif';
  for (const [label, value] of rows) {
    ctx.fillStyle = '#9aa3c0';
    ctx.textAlign = 'left';
    ctx.fillText(label, W / 2 - 130, y);
    ctx.fillStyle = '#e8eaf2';
    ctx.font = '19px ui-monospace, monospace';
    ctx.textAlign = 'right';
    ctx.fillText(value, W / 2 + 130, y);
    ctx.font = '17px system-ui, sans-serif';
    y += 34;
  }

  const next = wonButtons()[0];
  ctx.fillStyle = '#f5c542';
  roundRect(ctx, next.x, next.y, next.w, next.h, 12);
  ctx.fill();
  ctx.fillStyle = '#3a2c05';
  ctx.font = 'bold 19px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('Next level  ⏎', W / 2, next.y + 34);
}

function drawPaused(ctx) {
  const card = overlayCard(ctx, 420, 200);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#e8eaf2';
  ctx.font = 'bold 34px system-ui, sans-serif';
  ctx.fillText('PAUSED', W / 2, card.y + 88);
  ctx.fillStyle = '#9aa3c0';
  ctx.font = '16px system-ui, sans-serif';
  ctx.fillText('Press P or Esc to keep wandering', W / 2, card.y + 128);
}

/** Paint one frame. `nowMs` is the animation clock; freeze it to freeze the frame. */
export function draw(ctx, game, nowMs) {
  drawBackground(ctx);
  drawMaze(ctx, game, nowMs);
  drawPanel(ctx, game, nowMs);
  drawToast(ctx, game, nowMs);
  drawBanner(ctx, game, nowMs);
  if (game.screen === 'menu') drawMenu(ctx, game);
  else if (game.screen === 'paused') drawPaused(ctx);
  else if (game.screen === 'won') drawWon(ctx, game, nowMs);
}
