import { climb, type Step } from '../climb.ts';
import { PROPS, ROOF_SLABS, type PlatformDef, type Vec3 } from '../level.ts';

export const COURSE_SPAWN: Vec3 = [2, 0, 18];

const COLORS = [0xe4572e, 0x2e86ab, 0xf6ae2d, 0x5fad56, 0x8e6bbf];
const WORD = 'RIMBALZA';

let painted = 0;
const cube = (size: number, gap: number, rise: number, radius?: number): Step => {
  const i = painted++;
  return {
    kind: 'cube', size: [size, Math.min(size, 2.4), size], gap, rise, hung: true,
    color: COLORS[i % COLORS.length]!, label: WORD[i % WORD.length]!,
    ...(radius ? { radius } : {}),
  };
};
/** Wide and round: a place to stop, breathe and build a new chain. */
const rest = (gap: number, rise: number, radius?: number): Step =>
  ({ kind: 'vinyl', size: [5.5, 0.5, 5.5], round: true, gap, rise, hung: true, ...(radius ? { radius } : {}) });
const outside = (step: Step): Step => {
  const { hung: _hung, ...others } = step;
  return { ...others, balloons: true };
};

const START: PlatformDef = {
  kind: 'cube', top: [9, 1, 13], size: [3.6, 1, 3.6], color: COLORS[0]!, label: 'P',
};

const spiral = climb(START, [
  // Rhythm: low steps, wide targets.
  cube(3.4, 1.5, 1.2, 16),
  cube(3.4, 1.8, 1.4),
  cube(3.2, 2, 1.6),
  rest(2, 1.6),
  // Height: each step needs a couple of timed bounces first.
  cube(3, 2.2, 2),
  cube(3, 2.4, 2.2),
  cube(2.8, 2.4, 2.4),
  rest(2.4, 2.2),
  // Distance: lower steps, wider gaps.
  cube(3, 3.4, 1.4, 17),
  cube(2.8, 3.8, 1.4),
  cube(2.8, 4.2, 1.5),
  rest(3.6, 1.8),
  // Both at once, on smaller targets.
  cube(2.6, 3, 2.4),
  cube(2.4, 3.2, 2.4),
  cube(2.4, 3.4, 2.4),
  rest(3.2, 2.2),
  cube(2.4, 3.2, 2.6, 13),
  cube(2.4, 3.2, 2.4, 8.5),
  cube(2.4, 3.2, 2.4, 5),
  // Up through the skylight.
  cube(2.4, 3, 2.4),
  cube(2.4, 2.8, 2.4),
  outside(cube(2.4, 3, 2.4)),
  outside(rest(2, 2.4, 5)),
  outside(cube(2.4, 2.6, 2.6, 6)),
  outside(cube(2.2, 3.2, 2.6, 8)),
  outside(cube(2, 3.4, 2.6, 11)),
  outside(cube(2, 3.8, 2.6)),
  outside(cube(1.8, 3.8, 2.6)),
  outside(cube(1.8, 3.6, 2.6)),
  { kind: 'moon', size: [10, 4, 10], round: true, gap: 3.6, rise: 2.4, finish: true },
]);

export const COURSE: PlatformDef[] = [START, ...spiral.route];
export const COURSE_PIECES: PlatformDef[] = [...COURSE, ...ROOF_SLABS, ...PROPS];
export const COURSE_SUMMIT = COURSE[COURSE.length - 1]!.top[1];
