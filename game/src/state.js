// state.js — the Lantern Maze game state: pure logic, no DOM, no clock.
// The browser shell (boot.js) owns the animation clock and localStorage;
// this module only moves the player, reveals the map, counts the run and
// stages deterministic states for the screenshots.

import { generateMaze, solveMaze, placeCoins, isOpen, keyOf, openCells } from './maze.js';
import { makeRng } from './rng.js';

export const DIFFICULTIES = [
  { id: 'cozy', label: 'Cozy', cols: 11, rows: 11, hint: 'A gentle warm-up' },
  { id: 'classic', label: 'Classic', cols: 17, rows: 17, hint: 'The intended maze' },
  { id: 'grand', label: 'Grand', cols: 25, rows: 25, hint: 'For patient wanderers' },
];

export const COIN_COUNT = 5;
export const STEP_MS = 150; // one cell of walking, animated
export const COIN_POINTS = 100;

/** Par time in ms for a maze: the shortest route at a brisk walking pace. */
export function parMs(pathLength) {
  return Math.round(pathLength * 450 + 12000);
}

/** Lanterns earned (1-3) for finishing a level in `elapsedMs`. */
export function lanternsFor(elapsedMs, pathLength) {
  const par = parMs(pathLength);
  if (elapsedMs <= par) return 3;
  if (elapsedMs <= par * 1.6) return 2;
  return 1;
}

export function createGame({ seed, difficultyId = 'classic' }) {
  const diff = DIFFICULTIES.find((d) => d.id === difficultyId) ?? DIFFICULTIES[1];
  const rng = makeRng(seed);
  const maze = generateMaze(diff.cols, diff.rows, rng);
  const path = solveMaze(maze);
  const coins = placeCoins(maze, path, rng, COIN_COUNT);
  const game = {
    seed,
    difficulty: diff,
    level: 1,
    maze,
    path,
    coins,
    screen: 'menu', // menu | playing | paused | won
    player: { x: maze.start.x, y: maze.start.y },
    // Smooth walk: from -> to over STEP_MS starting at moveStart (ms clock).
    walk: null,
    visited: new Set(),
    moves: 0,
    coinsCollected: 0,
    score: 0,
    elapsedMs: 0,
    timerRunning: false,
    wonAtMs: null,
    lanterns: 0,
    particles: [],
    bannerUntilMs: null, // 'LEVEL CLEAR!' ribbon while the win settles
    message: null, // transient toast, e.g. 'That way is walled off'
  };
  reveal(game, maze.start.x, maze.start.y);
  return game;
}

/** Mark a cell and its open neighbours as explored. */
export function reveal(game, x, y) {
  const { maze } = game;
  game.visited.add(keyOf(x, y));
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    if (isOpen(maze, x + dx, y + dy)) game.visited.add(keyOf(x + dx, y + dy));
  }
}

export function exploredCount(game) {
  return game.visited.size;
}

export function totalOpen(game) {
  return openCells(game.maze).length;
}

/** Start the run (from the menu) and start the clock on the first step. */
export function startRun(game, nowMs) {
  game.screen = 'playing';
  game.timerRunning = false;
  game.elapsedMs = 0;
  game.moves = 0;
  game.coinsCollected = 0;
  game.score = 0;
  game.wonAtMs = null;
  game.lanterns = 0;
  game.bannerUntilMs = null;
  game.walk = null;
  game.particles = [];
  game.startedAtMs = nowMs;
}

/** Queue one step. Returns false when the step is impossible right now. */
export function tryMove(game, dx, dy, nowMs) {
  if (game.screen !== 'playing' || game.walk) return false;
  const nx = game.player.x + dx;
  const ny = game.player.y + dy;
  if (!isOpen(game.maze, nx, ny)) {
    game.message = { text: 'A wall. The lantern shows another way.', untilMs: nowMs + 900 };
    return false;
  }
  if (!game.timerRunning) {
    game.timerRunning = true;
    game.startedAtMs = nowMs;
  }
  game.walk = { from: { ...game.player }, to: { x: nx, y: ny }, startMs: nowMs };
  return true;
}

/** Finish a step once its animation window has passed. */
export function settleWalk(game, nowMs) {
  if (!game.walk) return;
  if (nowMs - game.walk.startMs < STEP_MS) return;
  const { to } = game.walk;
  game.player = { ...to };
  game.walk = null;
  game.moves += 1;
  reveal(game, to.x, to.y);
  const coin = game.coins.find((c) => !c.taken && c.x === to.x && c.y === to.y);
  if (coin) {
    coin.taken = true;
    game.coinsCollected += 1;
    game.score += COIN_POINTS;
  }
  if (to.x === game.maze.exit.x && to.y === game.maze.exit.y) {
    winLevel(game, nowMs);
  }
}

function winLevel(game, nowMs) {
  game.screen = 'won';
  game.timerRunning = false;
  game.elapsedMs = nowMs - (game.startedAtMs ?? nowMs);
  game.wonAtMs = nowMs;
  game.bannerUntilMs = nowMs + 1400;
  game.lanterns = lanternsFor(game.elapsedMs, game.path.length);
  const timeBonus = Math.max(0, Math.round((parMs(game.path.length) - game.elapsedMs) / 100));
  game.score += timeBonus;
  spawnBurst(game);
}

/** Gold sparks from the gate when a level is cleared. */
export function spawnBurst(game) {
  const rng = makeRng(game.seed + game.level * 7919);
  game.particles = [];
  for (let i = 0; i < 90; i++) {
    const angle = rng.next() * Math.PI * 2;
    const speed = 60 + rng.next() * 260;
    game.particles.push({
      x: game.maze.exit.x,
      y: game.maze.exit.y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 60,
      life: 0.9 + rng.next() * 0.9,
      age: 0,
      size: 2 + rng.next() * 3,
      color: rng.pick(['#ffd166', '#f5c542', '#fff3b0', '#ff9f43']),
    });
  }
}

/** Advance particles; `dtMs` is real elapsed time since the last tick. */
export function tickParticles(game, dtMs) {
  const dt = dtMs / 1000;
  for (const p of game.particles) {
    p.age += dt;
    p.x += (p.vx * dt) / 40;
    p.y += (p.vy * dt) / 40;
    p.vy += 260 * dt;
  }
  game.particles = game.particles.filter((p) => p.age < p.life);
}

/** Next level: a bigger maze, same lantern, fresh coins. */
export function nextLevel(game) {
  const rng = makeRng(game.seed + game.level * 104729);
  const cols = Math.min(31, game.maze.cols + 2);
  const rows = Math.min(31, game.maze.rows + 2);
  game.maze = generateMaze(cols, rows, rng);
  game.path = solveMaze(game.maze);
  game.coins = placeCoins(game.maze, game.path, rng, COIN_COUNT);
  game.level += 1;
  game.player = { ...game.maze.start };
  game.visited = new Set();
  game.walk = null;
  game.particles = [];
  reveal(game, game.maze.start.x, game.maze.start.y);
  game.screen = 'playing';
  game.timerRunning = false;
  game.elapsedMs = 0;
  game.moves = 0;
  game.coinsCollected = 0;
  game.score = 0;
  game.wonAtMs = null;
  game.lanterns = 0;
  game.bannerUntilMs = null;
  game.startedAtMs = 0;
}

/** Restart the current maze from the entrance, keeping the same layout. */
export function restartLevel(game) {
  const keep = { maze: game.maze, path: game.path, coins: game.coins };
  game.player = { ...keep.maze.start };
  game.visited = new Set();
  game.walk = null;
  game.particles = [];
  reveal(game, keep.maze.start.x, keep.maze.start.y);
  for (const c of keep.coins) c.taken = false;
  game.screen = 'playing';
  game.timerRunning = false;
  game.elapsedMs = 0;
  game.moves = 0;
  game.coinsCollected = 0;
  game.score = 0;
  game.wonAtMs = null;
  game.lanterns = 0;
  game.bannerUntilMs = null;
  game.startedAtMs = 0;
}

/**
 * Rebuild the game in place with a new seed and/or difficulty (menu picks,
 * N for a new maze). Keeps the same object so input handlers stay wired.
 */
export function retarget(game, seed, difficultyId) {
  const diff = DIFFICULTIES.find((d) => d.id === difficultyId) ?? DIFFICULTIES[1];
  const rng = makeRng(seed);
  game.seed = seed;
  game.difficulty = diff;
  game.level = 1;
  game.maze = generateMaze(diff.cols, diff.rows, rng);
  game.path = solveMaze(game.maze);
  game.coins = placeCoins(game.maze, game.path, rng, COIN_COUNT);
  game.screen = 'menu';
  game.player = { ...game.maze.start };
  game.walk = null;
  game.visited = new Set();
  game.moves = 0;
  game.coinsCollected = 0;
  game.score = 0;
  game.elapsedMs = 0;
  game.timerRunning = false;
  game.wonAtMs = null;
  game.lanterns = 0;
  game.particles = [];
  game.bannerUntilMs = null;
  game.message = null;
  game.startedAtMs = 0;
  reveal(game, game.maze.start.x, game.maze.start.y);
}

// ------------------------------------------------------------ staged states
// Screenshot staging walks the real solution path, so every staged frame is
// a state the game can genuinely reach. Times and counts are fixed so two
// screenshot runs render byte-identical frames.

const stagedMs = (game) => Math.round(parMs(game.path.length) * 0.8); // quicker than par: three lanterns

function walkPath(game, uptoIndex) {
  for (let i = 1; i <= uptoIndex && i < game.path.length; i++) {
    const cell = game.path[i];
    game.player = { ...cell };
    reveal(game, cell.x, cell.y);
    const coin = game.coins.find((c) => !c.taken && c.x === cell.x && c.y === cell.y);
    if (coin) {
      coin.taken = true;
      game.coinsCollected += 1;
      game.score += COIN_POINTS;
    }
  }
  game.moves = uptoIndex;
}

/** Mid-run: partway through the maze, lantern lit, map half revealed. */
export function stagePlay(game) {
  startRun(game, 0);
  const upto = Math.floor(game.path.length * 0.45);
  walkPath(game, upto);
  game.elapsedMs = stagedMs(game);
  game.timerRunning = true;
  game.screen = 'playing';
  return game;
}

/** The arrival: standing in the gate as it opens, sparks in the air. */
export function stageGoal(game) {
  startRun(game, 0);
  walkPath(game, game.path.length - 1);
  game.elapsedMs = stagedMs(game);
  game.timerRunning = false;
  game.screen = 'won';
  game.wonAtMs = game.elapsedMs;
  game.bannerUntilMs = Number.POSITIVE_INFINITY; // frozen mid-celebration
  game.lanterns = lanternsFor(game.elapsedMs, game.path.length);
  game.score += Math.max(0, Math.round((parMs(game.path.length) - game.elapsedMs) / 100));
  spawnBurst(game);
  // Freeze the burst mid-flight for a deterministic frame.
  for (const p of game.particles) {
    p.age = 0.45;
    p.x += (p.vx * 0.45) / 40;
    p.y += (p.vy * 0.45) / 40;
  }
  return game;
}

/** The results panel: time, moves, coins and lanterns after the win. */
export function stageEnd(game) {
  stageGoal(game);
  game.bannerUntilMs = 0; // banner gone, results panel up
  return game;
}

/** Format ms as m:ss.d */
export function formatTime(ms) {
  const total = Math.max(0, Math.floor(ms / 100));
  const d = total % 10;
  const s = Math.floor(total / 10) % 60;
  const m = Math.floor(total / 600);
  return `${m}:${String(s).padStart(2, '0')}.${d}`;
}
