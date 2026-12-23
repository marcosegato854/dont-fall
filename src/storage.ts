import type { SavedRun } from './sim.ts';

export type Mode = 'walk' | 'pogo';

export interface Records {
  height: number;
  time: number | null;
  stars: number;
}

/** Bump when a route changes, so old times and positions are not mixed with new ones. */
const VERSION = 3;

function read<T>(key: string): Partial<T> {
  try {
    return JSON.parse(localStorage.getItem(`dont-fall:v${VERSION}:${key}`) ?? '{}') as Partial<T>;
  } catch {
    return {};
  }
}

function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(`dont-fall:v${VERSION}:${key}`, JSON.stringify(value));
  } catch {
    // Storage can be blocked by the browser; the game works without it.
  }
}

export function loadRecords(mode: Mode): Records {
  const saved = read<Records>(mode);
  return { height: saved.height ?? 0, time: saved.time ?? null, stars: saved.stars ?? 0 };
}

/** Merges a run into the records. Pass the time only for a completed climb. */
export function recordRun(mode: Mode, run: SavedRun, time: number | null): { isRecord: boolean; best: number | null } {
  const old = loadRecords(mode);
  const isRecord = time !== null && (old.time === null || time < old.time);
  const best = isRecord ? time : old.time;
  write(mode, {
    height: Math.max(old.height, run.maxHeight), time: best,
    stars: time === null ? old.stars : Math.max(old.stars, run.stars.length),
  });
  return { isRecord, best };
}

export function loadRun(mode: Mode): SavedRun | null {
  const run = read<SavedRun>(`${mode}:run`);
  const valid = Array.isArray(run.pos) && run.pos.length === 3 && run.pos.every(Number.isFinite) && Array.isArray(run.stars);
  return valid && Number.isFinite(run.time) ? (run as SavedRun) : null;
}

export function saveRun(mode: Mode, run: SavedRun | null): void {
  write(`${mode}:run`, run ?? {});
}

export function formatTime(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${(seconds % 60).toFixed(1).padStart(4, '0')}`;
}

/** One line for the menu: an open climb first, then the best result. */
export function describe(mode: Mode): string {
  const run = loadRun(mode);
  if (run) return `Continua da ${Math.max(0, run.pos[1]).toFixed(0)} m`;
  const { height, time } = loadRecords(mode);
  if (time !== null) return `Record: ${formatTime(time)}`;
  return height > 1 ? `Record: ${height.toFixed(0)} m` : 'Ancora da provare';
}
