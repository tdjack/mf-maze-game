// maze.js — maze generation and solving for Lantern Maze.
// A perfect maze (exactly one route between any two open cells) carved by an
// iterative recursive backtracker over a seeded RNG, plus a BFS solver used
// for the par time, coin placement and the staged screenshot walks.

/** Build a maze. cols and rows must be odd and at least 5. */
export function generateMaze(cols, rows, rng) {
  if (cols % 2 === 0 || rows % 2 === 0 || cols < 5 || rows < 5) {
    throw new Error('maze size must be odd and at least 5');
  }
  const walls = new Uint8Array(cols * rows).fill(1);
  const at = (x, y) => y * cols + x;
  const cellCols = (cols - 1) / 2;
  const cellRows = (rows - 1) / 2;

  // Carve passages between cells; grid cell (cx, cy) lives at (2*cx+1, 2*cy+1).
  const seen = new Uint8Array(cellCols * cellRows);
  const stack = [[0, 0]];
  seen[0] = 1;
  walls[at(1, 1)] = 0;
  while (stack.length > 0) {
    const [cx, cy] = stack[stack.length - 1];
    const neighbours = [];
    if (cx > 0 && !seen[cy * cellCols + (cx - 1)]) neighbours.push([cx - 1, cy, -1, 0]);
    if (cx < cellCols - 1 && !seen[cy * cellCols + (cx + 1)]) neighbours.push([cx + 1, cy, 1, 0]);
    if (cy > 0 && !seen[(cy - 1) * cellCols + cx]) neighbours.push([cx, cy - 1, 0, -1]);
    if (cy < cellRows - 1 && !seen[(cy + 1) * cellCols + cx]) neighbours.push([cx, cy + 1, 0, 1]);
    if (neighbours.length === 0) {
      stack.pop();
      continue;
    }
    const [nx, ny, dx, dy] = rng.pick(neighbours);
    walls[at(2 * cx + 1 + dx, 2 * cy + 1 + dy)] = 0;
    walls[at(2 * nx + 1, 2 * ny + 1)] = 0;
    seen[ny * cellCols + nx] = 1;
    stack.push([nx, ny]);
  }

  const start = { x: 1, y: 1 };
  const exit = { x: cols - 2, y: rows - 2 };
  return { cols, rows, walls, start, exit };
}

export const keyOf = (x, y) => `${x},${y}`;
export const isOpen = (maze, x, y) =>
  x >= 0 && y >= 0 && x < maze.cols && y < maze.rows && maze.walls[y * maze.cols + x] === 0;

/** All open cells, in reading order. */
export function openCells(maze) {
  const out = [];
  for (let y = 0; y < maze.rows; y++) {
    for (let x = 0; x < maze.cols; x++) {
      if (maze.walls[y * maze.cols + x] === 0) out.push({ x, y });
    }
  }
  return out;
}

/** BFS shortest path from start to exit (inclusive of both ends). */
export function solveMaze(maze) {
  const prev = new Map();
  const queue = [maze.start];
  prev.set(keyOf(maze.start.x, maze.start.y), null);
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  while (queue.length > 0) {
    const cur = queue.shift();
    if (cur.x === maze.exit.x && cur.y === maze.exit.y) break;
    for (const [dx, dy] of dirs) {
      const nx = cur.x + dx;
      const ny = cur.y + dy;
      if (!isOpen(maze, nx, ny)) continue;
      const k = keyOf(nx, ny);
      if (prev.has(k)) continue;
      prev.set(k, cur);
      queue.push({ x: nx, y: ny });
    }
  }
  const path = [];
  let cur = maze.exit;
  while (cur) {
    path.unshift(cur);
    cur = prev.get(keyOf(cur.x, cur.y));
  }
  return path;
}

/** BFS distance from `from` to every reachable cell. */
export function distancesFrom(maze, from) {
  const dist = new Map([[keyOf(from.x, from.y), 0]]);
  const queue = [from];
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  while (queue.length > 0) {
    const cur = queue.shift();
    const d = dist.get(keyOf(cur.x, cur.y));
    for (const [dx, dy] of dirs) {
      const nx = cur.x + dx;
      const ny = cur.y + dy;
      if (!isOpen(maze, nx, ny)) continue;
      const k = keyOf(nx, ny);
      if (dist.has(k)) continue;
      dist.set(k, d + 1);
      queue.push({ x: nx, y: ny });
    }
  }
  return dist;
}

/**
 * Pick coin spots: open cells away from the start and off the solution path,
 * so collecting them rewards exploring instead of just following the route.
 */
export function placeCoins(maze, path, rng, count) {
  const onPath = new Set(path.map((c) => keyOf(c.x, c.y)));
  const dist = distancesFrom(maze, maze.start);
  const spots = openCells(maze).filter((c) => {
    if (onPath.has(keyOf(c.x, c.y))) return false;
    if (c.x === maze.exit.x && c.y === maze.exit.y) return false;
    return (dist.get(keyOf(c.x, c.y)) ?? 0) >= 8;
  });
  const picked = rng.shuffle(spots).slice(0, count);
  // Fallback: if the maze is small, relax the distance rule.
  if (picked.length < count) {
    const rest = openCells(maze).filter(
      (c) =>
        !onPath.has(keyOf(c.x, c.y)) &&
        !(c.x === maze.exit.x && c.y === maze.exit.y) &&
        !picked.some((p) => p.x === c.x && p.y === c.y),
    );
    picked.push(...rng.shuffle(rest).slice(0, count - picked.length));
  }
  return picked.map((c) => ({ x: c.x, y: c.y, taken: false }));
}
