// boot.js — Lantern Maze entry point. Wires the state, renderer, input and
// sound together. Two modes:
//   - live play: requestAnimationFrame loop driven by performance.now().
//   - ?shot=start|play|goal|end&seed=N: one frozen frame at a fixed clock,
//     for the screenshots (deterministic: same seed, same pixels).

import { createGame, startRun, stagePlay, stageGoal, stageEnd, settleWalk, tickParticles, retarget, parMs } from './state.js';
import { draw, W, H } from './draw.js';
import { attachInput } from './input.js';
import { createSound } from './sound.js';

const params = new URLSearchParams(location.search);
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isFinite(seedParam) ? seedParam : (Math.random() * 0x7fffffff) | 0;
const shot = params.get('shot');
const diffId = params.get('diff') || 'classic';

const canvas = document.getElementById('game');
canvas.width = W;
canvas.height = H;
const ctx = canvas.getContext('2d');

const BEST_KEY = (id) => `lantern-maze-best-${id}`;
function loadBest(id) {
  try {
    const v = Number.parseInt(localStorage.getItem(BEST_KEY(id)) ?? '', 10);
    return Number.isFinite(v) && v > 0 ? v : null;
  } catch {
    return null;
  }
}
function saveBest(game) {
  try {
    const prev = loadBest(game.difficulty.id);
    if (game.elapsedMs > 0 && (prev === null || game.elapsedMs < prev)) {
      localStorage.setItem(BEST_KEY(game.difficulty.id), String(game.elapsedMs));
      game.bestMs = game.elapsedMs;
    }
  } catch {
    // storage unavailable: best time just does not persist
  }
}

const sound = createSound();
let game = createGame({ seed, difficultyId: diffId });
game.bestMs = loadBest(diffId);
// Debug handle for live play-testing (read-only inspection from the console).
window.__lantern = game;

if (shot) {
  // Frozen frame: no loop, no input, no sound, fixed clock.
  if (shot === 'play') stagePlay(game);
  else if (shot === 'goal') stageGoal(game);
  else if (shot === 'end') stageEnd(game);
  // The frozen clock is the staged run time, so the panel's live timer
  // agrees with the results (the menu shot just needs any fixed clock).
  const frozenNow = shot === 'start' ? 1200 : game.elapsedMs;
  game.bestMs = Math.round(parMs(game.path.length) * 0.8);
  game.startedAtMs = 0;
  draw(ctx, game, frozenNow);
} else {
  const input = attachInput(canvas, game, {
    now: () => performance.now(),
    sound,
    onSelect() {},
    setDifficulty(id) {
      retarget(game, (Math.random() * 0x7fffffff) | 0, id);
      game.bestMs = loadBest(id);
    },
    toMenu() {
      game.screen = 'menu';
    },
    newMaze() {
      retarget(game, (Math.random() * 0x7fffffff) | 0, game.difficulty.id);
      game.bestMs = loadBest(game.difficulty.id);
      startRun(game, performance.now());
    },
  });

  let last = performance.now();
  let lastCoins = 0;
  let lastScreen = game.screen;
  function frame(now) {
    input.act(now);
    settleWalk(game, now);
    if (game.coinsCollected > lastCoins) {
      sound.coin();
      lastCoins = game.coinsCollected;
    }
    if (game.screen === 'won' && lastScreen !== 'won') {
      sound.win();
      saveBest(game);
    }
    lastScreen = game.screen;
    tickParticles(game, Math.min(100, now - last));
    last = now;
    draw(ctx, game, now);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
