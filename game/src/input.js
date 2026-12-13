// input.js — keyboard and mouse for Lantern Maze. Movement keys queue one
// step at a time: while the wanderer is mid-step the newest direction is
// remembered and tried again on the next frame, so holding a key walks on.

import { tryMove, restartLevel, nextLevel, startRun } from './state.js';
import { hitButton } from './draw.js';

const DIRS = {
  ArrowUp: [0, -1],
  KeyW: [0, -1],
  ArrowDown: [0, 1],
  KeyS: [0, 1],
  ArrowLeft: [-1, 0],
  KeyA: [-1, 0],
  ArrowRight: [1, 0],
  KeyD: [1, 0],
};

export function attachInput(canvas, game, hooks) {
  // hooks: { now(), onMove(), onCoin(), onWin(), onSelect(), setDifficulty(id), toMenu(), sound }
  let queued = null;

  const act = (nowMs) => {
    if (queued && game.screen === 'playing') {
      const [dx, dy] = queued;
      if (tryMove(game, dx, dy, nowMs)) {
        queued = null;
        hooks.sound?.step();
      } else if (game.message && game.message.untilMs - nowMs > 800) {
        // A wall just answered: one soft thud, then keep the queued step.
        hooks.sound?.blocked();
        queued = null;
      }
    }
  };

  window.addEventListener('keydown', (e) => {
    const nowMs = hooks.now();
    if (e.code === 'KeyM') {
      hooks.sound?.toggle();
      return;
    }
    if (game.screen === 'menu') {
      if (e.code === 'Digit1' || e.code === 'Numpad1') hooks.setDifficulty('cozy');
      else if (e.code === 'Digit2' || e.code === 'Numpad2') hooks.setDifficulty('classic');
      else if (e.code === 'Digit3' || e.code === 'Numpad3') hooks.setDifficulty('grand');
      else if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        hooks.sound?.unlock();
        startRun(game, nowMs);
        hooks.onSelect();
      }
      return;
    }
    if (game.screen === 'won') {
      if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        nextLevel(game);
        game.startedAtMs = nowMs;
        hooks.onSelect();
      } else if (e.code === 'KeyR') {
        restartLevel(game);
        game.startedAtMs = nowMs;
      } else if (e.code === 'Escape') {
        hooks.toMenu();
      }
      return;
    }
    if (e.code === 'KeyP' || e.code === 'Escape') {
      if (game.screen === 'playing') game.screen = 'paused';
      else if (game.screen === 'paused') game.screen = 'playing';
      return;
    }
    if (game.screen !== 'playing') return;
    if (DIRS[e.code]) {
      e.preventDefault();
      hooks.sound?.unlock();
      queued = DIRS[e.code];
      act(nowMs);
      return;
    }
    if (e.code === 'KeyR') {
      restartLevel(game);
      game.startedAtMs = nowMs;
    } else if (e.code === 'KeyN') {
      hooks.newMaze();
    }
  });

  canvas.addEventListener('click', (e) => {
    const nowMs = hooks.now();
    const rect = canvas.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * canvas.width;
    const y = ((e.clientY - rect.top) / rect.height) * canvas.height;
    const hit = hitButton(game, x, y);
    if (!hit) return;
    hooks.sound?.unlock();
    if (hit === 'start') {
      startRun(game, nowMs);
      hooks.onSelect();
    } else if (hit === 'next') {
      nextLevel(game);
      game.startedAtMs = nowMs;
      hooks.onSelect();
    } else if (hit.startsWith('diff-')) {
      hooks.setDifficulty(hit.slice(5));
    }
  });

  return { act, clearQueue: () => (queued = null) };
}
