import type { HazardDef, PlatformDef, StarDef, Vec3 } from './level.ts';

/** One platform of a spiral climb, described by how hard it is to reach. */
export interface Step extends Omit<PlatformDef, 'top' | 'size' | 'motion'> {
  /** Length along the direction of travel, height, and width across it. */
  size: Vec3;
  /** Empty space to jump over; for moving platforms, at their closest approach. */
  gap: number;
  rise: number;
  /** Distance from the centre of the world. Defaults to the previous one. */
  radius?: number;
  motion?: { direction: 'along' | 'across'; amplitude: number; period: number };
  /** Hazard placed on the platform, or in the gap before it for yoyos. */
  guard?: 'hammer' | 'yoyo' | 'sweeper';
  /** Adds a star on a small perch this far out from the platform. */
  starGap?: number;
}

export interface Climb {
  route: PlatformDef[];
  hazards: HazardDef[];
  stars: StarDef[];
}

interface Footprint {
  x: number;
  z: number;
  halfX: number;
  halfZ: number;
  round: boolean;
}

function footprint(def: PlatformDef): Footprint {
  const reach = (axis: 'x' | 'z'): number => (def.motion?.axis === axis ? def.motion.amplitude : 0);
  return {
    x: def.top[0], z: def.top[2], round: def.round === true,
    halfX: def.size[0] / 2 + reach('x'), halfZ: def.size[2] / 2 + reach('z'),
  };
}

/** Horizontal distance between the closest points of two platforms. */
export function gapBetween(a: PlatformDef, b: PlatformDef): number {
  const p = footprint(a);
  const q = footprint(b);
  const dx = Math.abs(p.x - q.x) - (p.round ? 0 : p.halfX) - (q.round ? 0 : q.halfX);
  const dz = Math.abs(p.z - q.z) - (p.round ? 0 : p.halfZ) - (q.round ? 0 : q.halfZ);
  const radii = (p.round ? p.halfX : 0) + (q.round ? q.halfX : 0);
  return Math.max(0, Math.hypot(Math.max(0, dx), Math.max(0, dz)) - radii);
}

/** Lays steps out along a spiral around the world's centre, solving for the exact gaps. */
export function climb(start: PlatformDef, steps: Step[]): Climb {
  const result: Climb = { route: [], hazards: [], stars: [] };
  let previous = start;
  let angle = Math.atan2(start.top[2], start.top[0]);
  let radius = Math.hypot(start.top[0], start.top[2]);

  steps.forEach((step, i) => {
    radius = step.radius ?? radius;
    const place = (at: number): PlatformDef => {
      const { size, gap: _gap, rise, radius: _radius, motion, guard: _guard, starGap: _star, ...rest } = step;
      const alongX = Math.abs(Math.sin(at)) > Math.abs(Math.cos(at));
      const def: PlatformDef = {
        ...rest,
        top: [Math.cos(at) * radius, previous.top[1] + rise, Math.sin(at) * radius],
        size: alongX || step.round ? size : [size[2], size[1], size[0]],
      };
      if (motion) {
        const axis = (motion.direction === 'along') === alongX ? 'x' : 'z';
        def.motion = { axis, amplitude: motion.amplitude, period: motion.period };
      }
      return def;
    };
    let next = angle;
    while (gapBetween(previous, place(next)) < step.gap) {
      next += 0.002;
      if (next > angle + Math.PI) throw new Error(`step ${i}: gap ${step.gap} is impossible at radius ${radius}`);
    }
    angle = next;
    const def = place(angle);
    if (step.guard) result.hazards.push(guardFor(step.guard, previous, def));
    if (step.starGap) {
      def.id ??= `star-${start.id}-${i}`;
      result.stars.push(perchFor(def, angle, step.starGap));
    }
    result.route.push(def);
    previous = def;
  });
  return result;
}

function guardFor(kind: 'hammer' | 'yoyo' | 'sweeper', from: PlatformDef, def: PlatformDef): HazardDef {
  const [x, y, z] = def.top;
  if (kind === 'sweeper') {
    return { kind, center: def.top, length: def.size[0] / 2 - 0.1, radius: 0.15, speed: 1.6, heights: [0.3, 3.25] };
  }
  const alongX = Math.abs(x - from.top[0]) > Math.abs(z - from.top[2]);
  const axis = alongX ? 'z' : 'x';
  if (kind === 'hammer') {
    return { kind, pivot: [x, y + 7, z], length: 6.15, radius: 0.7, axis, swing: 1.05, period: 3 };
  }
  const middle: Vec3 = [(x + from.top[0]) / 2, y + 10, (z + from.top[2]) / 2];
  return { kind, pivot: middle, length: 8.6, radius: 0.8, axis, swing: 0.45, period: 2.9 };
}

function perchFor(from: PlatformDef, angle: number, gap: number): StarDef {
  const y = from.top[1] + 1.2;
  let perch: PlatformDef;
  let out = 0;
  do {
    out += 0.05;
    const radius = Math.hypot(from.top[0], from.top[2]) + out;
    perch = {
      kind: 'cube', top: [Math.cos(angle) * radius, y, Math.sin(angle) * radius],
      size: [1.5, 1.5, 1.5], color: 0xf6ae2d, label: '★', balloons: true,
    };
  } while (gapBetween(from, perch) < gap);
  return { pos: [perch.top[0], y + 1.1, perch.top[2]], from: from.id!, perch };
}
