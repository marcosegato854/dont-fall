import { climb, type Step } from './climb.ts';

export type Vec3 = [number, number, number];

export type PlatformKind =
  | 'books'
  | 'cube'
  | 'pencil'
  | 'drum'
  | 'shelf'
  | 'wagon'
  | 'pillow'
  | 'vinyl'
  | 'cookie'
  | 'bed'
  | 'headboard'
  | 'wardrobe'
  | 'teddy'
  | 'roof'
  | 'chimney'
  | 'tank'
  | 'crate'
  | 'plank'
  | 'awning'
  | 'cloud'
  | 'asteroid'
  | 'saucer'
  | 'panel'
  | 'moon';

export interface PlatformDef {
  /** Only needed by platforms that shortcuts and stars refer to. */
  id?: string;
  kind: PlatformKind;
  /** Centre of the walkable top surface, so heights read directly as altitude. */
  top: Vec3;
  /** Full width, height and depth. Round platforms use width as diameter. */
  size: Vec3;
  round?: boolean;
  color?: number;
  label?: string;
  /** Drawn hanging from the ceiling. */
  hung?: boolean;
  /** Drawn held up by balloons, where there is no ceiling to hang from. */
  balloons?: boolean;
  motion?: { axis: 'x' | 'z'; amplitude: number; period: number };
  /** Rotation speed around the vertical axis, in radians per second. */
  spin?: number;
  /** Launch speed given to the player on landing. */
  bounce?: number;
  /** Seconds it holds after being stepped on. */
  crumbles?: number;
  finish?: boolean;
}

/** Swings from a pivot like a pendulum and knocks the player away. */
export interface Pendulum {
  kind: 'hammer' | 'yoyo';
  pivot: Vec3;
  length: number;
  radius: number;
  axis: 'x' | 'z';
  /** Maximum angle from vertical, in radians. */
  swing: number;
  period: number;
}

/** Bars turning around a post: hop over the low one without touching the high one. */
export interface Sweeper {
  kind: 'sweeper';
  center: Vec3;
  length: number;
  radius: number;
  speed: number;
  heights: number[];
}

export type HazardDef = Pendulum | Sweeper;

export interface Shortcut {
  from: string;
  via: PlatformDef[];
  to: string;
}

export interface StarDef {
  pos: Vec3;
  /** Platform the star is meant to be reached from. */
  from: string;
  perch?: PlatformDef;
}

export const ROOM = { half: 28, height: 52 };
/** The ceiling has a square skylight; its upper side is the roof of the second zone. */
export const ROOF = { top: 54, half: 34, hole: 9 };
/** Above this height gravity fades: jumps go further and last longer. */
export const SPACE = { from: 112, gravity: 0.6 };

export interface Box {
  centre: Vec3;
  size: Vec3;
}

export function zoneAt(y: number): string {
  if (y < ROOM.height) return 'Cameretta';
  if (y < 97) return 'Tetti';
  return y < SPACE.from ? 'Nuvole' : 'Spazio';
}

/** Solid shell of the world, shared by both physics engines. */
export function shell(): Box[] {
  const { half, height } = ROOM;
  const boxes: Box[] = [{ centre: [0, -1, 0], size: [half * 2 + 4, 2, half * 2 + 4] }];
  for (const side of [-1, 1]) {
    boxes.push(
      { centre: [side * (half + 1), height / 2, 0], size: [2, height, half * 2 + 4] },
      { centre: [0, height / 2, side * (half + 1)], size: [half * 2 + 4, height, 2] },
    );
  }
  return boxes;
}

/** Falling off the house ends in the garden, and the climb starts again from the rug. */
export function isInGarden([x, y, z]: Vec3): boolean {
  return y < ROOM.height - 4 && Math.max(Math.abs(x), Math.abs(z)) > ROOM.half + 2;
}

export const SPAWN: Vec3 = [0, 0, 18];

const RED = 0xe4572e;
const BLUE = 0x2e86ab;
const YELLOW = 0xf6ae2d;
const GREEN = 0x5fad56;
const PURPLE = 0x8e6bbf;
const PINK = 0xf7a1c4;
/** Reserved for shortcuts, so players learn to spot them. */
const SHORTCUT = 0xd6249f;

/**
 * First zone: nothing moves. Going up 1.4 m, a running jump clears about 4.5 m and a sprinting
 * one about 6.5 m; gaps stay near 75% of that so mistakes hurt but every jump is fair.
 */
const BEDROOM: PlatformDef[] = [
  { kind: 'books', top: [0, 1.2, 12], size: [5, 1.2, 4], color: BLUE },
  { kind: 'cube', top: [4.5, 2.8, 8], size: [2.6, 2.8, 2.6], color: RED, label: 'D' },
  { kind: 'cube', top: [9, 4.5, 5.5], size: [2.4, 4.5, 2.4], color: YELLOW, label: 'O' },
  { kind: 'cube', top: [13.5, 6.2, 3], size: [2.4, 6.2, 2.4], color: GREEN, label: 'N' },
  { kind: 'pencil', top: [14, 6.9, -5], size: [0.9, 0.9, 9], color: YELLOW, hung: true },
  { id: 'drum', kind: 'drum', top: [14, 8.2, -14], size: [4.4, 8.2, 4.4], round: true, color: RED },

  { kind: 'books', top: [8.5, 9.7, -17], size: [2.6, 9.7, 2.4], color: PURPLE },
  { kind: 'shelf', top: [2, 11.3, -23], size: [5, 0.6, 10] },
  { kind: 'books', top: [0.5, 12.8, -21], size: [2, 1.5, 3], color: GREEN },
  { kind: 'books', top: [-6.7, 14.1, -20], size: [2.6, 14.1, 2.6], color: RED },
  { id: 'library', kind: 'shelf', top: [-14, 15.4, -24], size: [6, 0.6, 8] },

  { id: 'left-cube', kind: 'cube', top: [-20, 16.8, -15.2], size: [2.2, 2.2, 2.2], color: RED, label: 'R', hung: true },
  { kind: 'cube', top: [-22, 18, -8.2], size: [1.8, 1.8, 1.8], color: YELLOW, label: 'E', hung: true },
  { kind: 'shelf', top: [-22, 18.2, 2], size: [12, 0.6, 9] },
  { id: 'pillow', kind: 'pillow', top: [-18, 19.2, 4.2], size: [3.4, 1, 3.4], color: PINK, bounce: 20 },
  { id: 'over-bed', kind: 'shelf', top: [-21, 25, 11.7], size: [14, 0.6, 5] },

  { kind: 'cube', top: [-10.5, 26.5, 17.5], size: [1.8, 1.8, 1.8], color: BLUE, label: 'T', hung: true },
  { id: 'cube-f', kind: 'cube', top: [-5, 28, 20.5], size: [1.8, 1.8, 1.8], color: PURPLE, label: 'F', hung: true },
  { kind: 'vinyl', top: [3.5, 29, 19.5], size: [8, 0.4, 8], round: true, spin: 0.5, hung: true },
  { kind: 'pencil', top: [12.7, 30.2, 17.5], size: [7, 0.9, 0.9], color: GREEN, hung: true },
  { id: 'high-shelf', kind: 'shelf', top: [23.5, 31.6, 14.5], size: [9, 0.6, 3.4] },

  { kind: 'cookie', top: [20, 33, 8], size: [2.8, 0.5, 2.8], round: true, crumbles: 0.9, hung: true },
  { id: 'cookie-2', kind: 'cookie', top: [15.5, 34.4, 4], size: [2.8, 0.5, 2.8], round: true, crumbles: 0.9, hung: true },
  { kind: 'cookie', top: [19.5, 35.8, -0.5], size: [2.8, 0.5, 2.8], round: true, crumbles: 0.9, hung: true },
  { kind: 'shelf', top: [23.5, 37.2, -7], size: [9, 0.6, 3.4] },

  { kind: 'cube', top: [13, 38.4, -9.5], size: [1.8, 1.8, 1.8], color: BLUE, label: 'G', hung: true },
  { kind: 'cube', top: [7, 39.2, -12], size: [1.6, 1.6, 1.6], color: GREEN, label: 'I', hung: true },
  { id: 'cube-a', kind: 'cube', top: [1, 39.9, -11], size: [2, 2, 2], color: YELLOW, label: 'A', hung: true },
  { kind: 'cube', top: [-5.2, 41.2, -14.2], size: [1.8, 1.8, 1.8], color: RED, label: 'L', hung: true },
  { kind: 'shelf', top: [-3, 42.6, -24], size: [14, 0.8, 8] },

  { kind: 'books', top: [2, 44, -25], size: [2, 1.4, 2], color: BLUE },
  { kind: 'cube', top: [7.5, 45.4, -21.5], size: [1.8, 1.8, 1.8], color: PURPLE, label: 'C', hung: true },
  { kind: 'cube', top: [11.5, 46.8, -17], size: [1.6, 1.6, 1.6], color: GREEN, label: 'I', hung: true },
  { kind: 'pencil', top: [12, 48, -9.5], size: [0.9, 0.9, 6], color: RED, hung: true },
  { kind: 'cube', top: [6.5, 49.4, -4], size: [1.8, 1.8, 1.8], color: YELLOW, label: 'E', balloons: true },
  { kind: 'cube', top: [1, 50.8, -1], size: [1.6, 1.6, 1.6], color: BLUE, label: 'L', balloons: true },
  { kind: 'cube', top: [-4, 52.5, 1], size: [1.6, 1.6, 1.6], color: RED, label: 'O', balloons: true },
];

/** Optional lines that skip part of the climb, always over a long drop. */
export const SHORTCUTS: Shortcut[] = [
  {
    from: 'drum',
    via: [
      { kind: 'pillow', top: [6, 9.2, -9.5], size: [1.8, 0.7, 1.8], color: SHORTCUT, bounce: 24, hung: true },
      { id: 'short-1', kind: 'cube', top: [-7, 15.2, -12], size: [2, 2, 2], color: SHORTCUT, label: '!', hung: true },
      { kind: 'cube', top: [-12.6, 16.2, -11], size: [1.6, 1.6, 1.6], color: SHORTCUT, label: '!', hung: true },
    ],
    to: 'left-cube',
  },
  {
    from: 'over-bed',
    via: [
      { kind: 'pillow', top: [-10, 26, 9.5], size: [1.8, 0.7, 1.8], color: SHORTCUT, bounce: 24, hung: true },
      { id: 'short-2', kind: 'cube', top: [2, 32, 6.5], size: [2, 2, 2], color: SHORTCUT, label: '!', hung: true },
      { kind: 'cube', top: [8.3, 33.2, 5], size: [1.6, 1.6, 1.6], color: SHORTCUT, label: '!', hung: true },
    ],
    to: 'cookie-2',
  },
];

const perch = (x: number, y: number, z: number): PlatformDef =>
  ({ kind: 'cube', top: [x, y, z], size: [1.4, 1.4, 1.4], color: YELLOW, label: '★', hung: true });

const BEDROOM_STARS: StarDef[] = [
  { pos: [21, 9, -21], from: 'drum' },
  { pos: [-7, 16.3, -12], from: 'short-1' },
  { pos: [-14, 17.9, -14.5], from: 'library', perch: perch(-14, 16.8, -14.5) },
  { pos: [-15.5, 26.4, 7.5], from: 'pillow' },
  { pos: [-12, 30.3, 22.5], from: 'cube-f', perch: perch(-12, 29.2, 22.5) },
  { pos: [2, 33.1, 6.5], from: 'short-2' },
  { pos: [26, 34.1, 7.5], from: 'high-shelf', perch: perch(26, 33, 7.5) },
  { pos: [0.5, 42.3, -5.2], from: 'cube-a', perch: perch(0.5, 41.2, -5.2) },
];

const ROOFS_START: PlatformDef = { id: 'roofs', kind: 'crate', top: [-20, 55.4, 0], size: [2.4, 1.4, 2.4] };

const chimney = (gap: number, rise: number, size = 2): Step => ({ kind: 'chimney', size: [size, 0, size], gap, rise });
const crate = (gap: number, rise: number, size = 1.8): Step =>
  ({ kind: 'crate', size: [size, size, size], gap, rise, balloons: true });
const rest = (gap: number, rise: number): Step =>
  ({ kind: 'tank', size: [4.4, 2.2, 4.4], round: true, gap, rise, balloons: true });
const basket = (gap: number, rise: number, direction: 'along' | 'across', period = 8): Step =>
  ({ kind: 'wagon', size: [3, 1.4, 2.4], gap, rise, color: RED, balloons: true, motion: { direction, amplitude: 4, period } });
const plank = (gap: number, rise: number): Step =>
  ({ kind: 'plank', size: [6.5, 0.5, 0.9], gap, rise, balloons: true, guard: 'hammer' });
const tile = (gap: number, rise: number): Step =>
  ({ kind: 'cookie', size: [2.4, 0.5, 2.4], round: true, gap, rise, crumbles: 0.8, balloons: true });

/** Second zone: the first moving parts, one kind at a time and then in pairs. */
const ROOFTOPS = climb(ROOFS_START, [
  chimney(3.6, 1.4, 2.2),
  chimney(3.8, 1.5),
  { ...chimney(4.6, 1.3), starGap: 4.8 },
  plank(3.4, 1.2),
  { ...rest(3.4, 1.2), id: 'first-tank' },
  basket(3, 1.3, 'along'),
  crate(3.2, 1.4),
  basket(3, 1.3, 'across'),
  crate(3.2, 1.4),
  { kind: 'awning', size: [3.2, 0.6, 3.2], gap: 3.4, rise: 1, color: RED, bounce: 20, balloons: true },
  { ...rest(4, 5.6), radius: 22 },
  crate(5, 1.3),
  crate(5.2, 1.3, 1.6),
  crate(5, 1.4, 1.6),
  { ...rest(3.6, 1.3), size: [8, 0.8, 8], guard: 'sweeper' },
  crate(3.8, 1.3),
  plank(3.4, 1.2),
  { ...crate(3.6, 1.4), starGap: 5 },
  plank(3.6, 1.2),
  rest(3.6, 1.3),
  basket(3.2, 1.3, 'along', 6.5),
  crate(3.4, 1.4, 1.4),
  basket(3.2, 1.3, 'across', 6.5),
  crate(3.4, 1.4, 1.4),
  tile(3.6, 1.3),
  tile(3.8, 1.4),
  tile(3.6, 1.4),
  rest(3.8, 1.3),
  { ...crate(4.9, 1.3), guard: 'yoyo' },
  { ...crate(4.9, 1.3), guard: 'yoyo' },
  { kind: 'awning', size: [2.6, 0.6, 2.6], gap: 3.8, rise: 1, color: RED, bounce: 20, balloons: true },
  { ...rest(4.4, 5.6), id: 'roofs-end' },
]);

const cloud = (gap: number, rise: number, crumbles?: number): Step => ({
  kind: 'cloud', size: crumbles ? [2.6, 1, 2.6] : [5, 1.4, 5], round: true, gap, rise,
  ...(crumbles ? { crumbles, color: 0xf7b7d2 } : {}),
});
const asteroid = (gap: number, rise: number, size = 1.8): Step =>
  ({ kind: 'asteroid', size: [size, size * 0.8, size], round: true, gap, rise });
const saucer = (gap: number, rise: number, direction: 'along' | 'across', period = 6): Step =>
  ({ kind: 'saucer', size: [3, 0.8, 3], round: true, gap, rise, motion: { direction, amplitude: 4.5, period } });
const panel = (gap: number, rise: number): Step =>
  ({ kind: 'panel', size: [7, 0.4, 0.9], gap, rise, guard: 'hammer' });

/** Third zone: everything at once, partly right above the skylight. */
const SKY = climb(ROOFTOPS.route[ROOFTOPS.route.length - 1]!, [
  { ...cloud(4.8, 1.4), radius: 20 },
  // Four jumps without rest: stamina allows them only if most are made without sprinting.
  cloud(3.8, 1.3, 0.6),
  cloud(3.8, 1.3, 0.6),
  cloud(3.8, 1.4, 0.6),
  { ...cloud(4, 1.4), starGap: 5.2 },
  { ...cloud(5.2, 1.4, 0.6), radius: 16 },
  asteroid(4.4, 1.3, 2),
  saucer(3.4, 1.3, 'across'),
  cloud(3.6, 1.4, 0.6),
  { ...cloud(5, 1.3), radius: 14 },
  { ...asteroid(5.2, 1.4), radius: 11 },
  { ...asteroid(7, 2.2), radius: 9 },
  asteroid(8.5, 2.2, 1.6),
  { ...cloud(8, 2), radius: 13 },
  panel(6, 2),
  { ...asteroid(7, 2.2, 1.6), starGap: 8 },
  panel(6, 2),
  { ...asteroid(6.5, 2.2, 8), size: [8, 1, 8], guard: 'sweeper' },
  asteroid(6.5, 2, 2),
  saucer(5.5, 2, 'along', 5.5),
  asteroid(5.5, 2.2, 1.4),
  saucer(5.5, 2, 'across', 5.5),
  { ...cloud(6, 2), radius: 15 },
  { ...asteroid(9, 2.2, 1.6), radius: 12 },
  { ...asteroid(9, 2.2, 1.4), guard: 'yoyo' },
  { ...asteroid(9, 2.2, 1.4), guard: 'yoyo' },
  { kind: 'moon', size: [16, 6, 16], round: true, gap: 9, rise: 2, radius: 14, finish: true },
]);

export const HAZARDS: HazardDef[] = [...ROOFTOPS.hazards, ...SKY.hazards];

const { top: ROOF_TOP, half: ROOF_HALF, hole: HOLE } = ROOF;
const ROOF_DEPTH = ROOF_HALF - HOLE;
const ROOF_THICKNESS = ROOF_TOP - ROOM.height;
/** Four slabs around the skylight. */
export const ROOF_SLABS: PlatformDef[] = [
  { kind: 'roof', top: [-(HOLE + ROOF_DEPTH / 2), ROOF_TOP, 0], size: [ROOF_DEPTH, ROOF_THICKNESS, ROOF_HALF * 2] },
  { kind: 'roof', top: [HOLE + ROOF_DEPTH / 2, ROOF_TOP, 0], size: [ROOF_DEPTH, ROOF_THICKNESS, ROOF_HALF * 2] },
  { kind: 'roof', top: [0, ROOF_TOP, -(HOLE + ROOF_DEPTH / 2)], size: [HOLE * 2, ROOF_THICKNESS, ROOF_DEPTH] },
  { kind: 'roof', top: [0, ROOF_TOP, HOLE + ROOF_DEPTH / 2], size: [HOLE * 2, ROOF_THICKNESS, ROOF_DEPTH] },
];

/** The whole climb on foot, in order. */
export const ROUTE: PlatformDef[] = [
  ...BEDROOM, ROOF_SLABS[0]!, ROOFS_START, ...ROOFTOPS.route, ...SKY.route,
];

// Chimneys stand on the roof, so their height follows from where they end.
for (const def of ROUTE) if (def.kind === 'chimney') def.size[1] = def.top[1] - ROOF_TOP;

/** Furniture that breaks falls but is not part of the climb. */
export const PROPS: PlatformDef[] = [
  { kind: 'bed', top: [-18, 5, 15], size: [16, 5, 22], color: BLUE },
  { kind: 'headboard', top: [-18, 9, 26.5], size: [16, 9, 1] },
  { kind: 'wardrobe', top: [24, 22, 4], size: [8, 22, 10] },
  { kind: 'teddy', top: [21, 8, -21], size: [6, 8, 5] },
];

export const STARS: StarDef[] = [...BEDROOM_STARS, ...ROOFTOPS.stars, ...SKY.stars];

export const PLATFORMS: PlatformDef[] = [
  ...ROUTE,
  ...ROOF_SLABS.slice(1),
  ...SHORTCUTS.flatMap((shortcut) => shortcut.via),
  ...STARS.flatMap((star) => star.perch ?? []),
  ...PROPS,
];

export const SUMMIT = ROUTE[ROUTE.length - 1]!.top[1];
