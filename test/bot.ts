import { hitHazard } from '../src/hazards.ts';
import { HAZARDS, type PlatformDef, type Vec3 } from '../src/level.ts';
import { gravityScale, motionAt, STEP, type Input, type Platform, type Simulation } from '../src/sim.ts';

type Point = [number, number];

const RUN = 7;
const SPRINT = 10;
const TIME_LIMIT = 900;
const AIR_ACCEL = 28;
const JUMPABLE_WITHOUT_SPRINT = 3.9;

function centreAt(def: PlatformDef, clock: number): Point {
  const x = def.motion?.axis === 'x' ? motionAt(def, clock) : def.top[0];
  const z = def.motion?.axis === 'z' ? motionAt(def, clock) : def.top[2];
  return [x, z];
}

/** Closest point to `from` on the platform's top, kept `inset` away from the edge. */
function closest(def: PlatformDef, clock: number, from: Point, inset: number): Point {
  const [cx, cz] = centreAt(def, clock);
  const dx = from[0] - cx;
  const dz = from[1] - cz;
  if (def.round) {
    const scale = Math.min(1, (def.size[0] / 2 - inset) / Math.max(0.001, Math.hypot(dx, dz)));
    return [cx + dx * scale, cz + dz * scale];
  }
  const clamp = (value: number, size: number): number => {
    const limit = Math.max(0, size / 2 - inset);
    return Math.max(-limit, Math.min(limit, value));
  };
  return [cx + clamp(dx, def.size[0]), cz + clamp(dz, def.size[2])];
}

function facingEdges(here: PlatformDef, target: PlatformDef, leave: number, arrive: number): [Point, Point] {
  let a = centreAt(here, leave);
  let b = centreAt(target, arrive);
  for (let i = 0; i < 12; i++) {
    a = closest(here, leave, b, 0);
    b = closest(target, arrive, a, 0);
  }
  return [a, b];
}

const distance = (a: Point, b: Point): number => Math.hypot(a[0] - b[0], a[1] - b[1]);

const isSwept = (def: PlatformDef): boolean =>
  HAZARDS.some((hazard) => hazard.kind === 'sweeper' && hazard.center === def.top);

function gapBetween(here: PlatformDef, target: PlatformDef, clock: number): number {
  return distance(...facingEdges(here, target, clock + 0.4, clock + 1));
}

function smallestGap(here: PlatformDef, target: PlatformDef): number {
  const period = here.motion?.period ?? target.motion?.period ?? 0;
  let best = Infinity;
  for (let i = 0; i < 80; i++) best = Math.min(best, gapBetween(here, target, (i / 80) * period));
  return best;
}

function isHit(clock: number, [x, z]: Point, feet: number, margin: number): boolean {
  const low: Vec3 = [x, feet + 0.35, z];
  const high: Vec3 = [x, feet + 1.25, z];
  return HAZARDS.some((hazard) => hitHazard(hazard, clock, STEP, low, high, 0.35 + margin) !== null);
}

/** Looks ahead along a walk, or along a walk followed by a full jump. */
function pathIsSafe(sim: Simulation, to: Point, speed: number, seconds: number, jumpAt = Infinity): boolean {
  const from: Point = [sim.pos[0], sim.pos[2]];
  const length = Math.max(0.001, distance(from, to));
  let feet = sim.pos[1];
  let rise = 11;
  for (let t = 0; t < seconds; t += STEP) {
    if (t > jumpAt) {
      rise -= (rise > 0 ? 26 : 34) * gravityScale(feet) * STEP;
      feet += rise * STEP;
    }
    const k = Math.min(1, (speed * t) / length);
    const at: Point = [from[0] + (to[0] - from[0]) * k, from[1] + (to[1] - from[1]) * k];
    // Real take-offs are never exactly on time, so jumps need some slack.
    const slack = jumpAt === Infinity ? [0] : [-0.05, 0.05, 0.15];
    if (slack.some((late) => isHit(sim.clock + t + late, at, feet, 0.2))) return false;
  }
  return true;
}

export interface Trip {
  ok: boolean;
  /** Index in the path of the last platform reached. */
  reached: number;
  seconds: number;
  lowestStamina: number;
}

/**
 * Plays with the inputs a person has: take a run-up, wait for movers and stamina,
 * jump at the edge, hop over the bar. Starts from the floor when `fromFloor` is set.
 */
export function travel(
  sim: Simulation, defs: PlatformDef[], options: { fromFloor?: boolean; through?: Vec3; bouncing?: boolean } = {},
): Trip {
  const path = defs.map((def) => sim.platforms.find((platform) => platform.def === def)!);
  // A bounce pad counts as reached when it launches the player.
  let reached = options.fromFloor || options.bouncing ? -1 : 0;
  let running = false;
  let hopping = false;
  let hop = 0;
  let hopAim: Point = [0, 0];
  let lowestStamina = 100;
  let steps = 0;

  const act = (to: Point, extra: Partial<Input>): void => {
    const dx = to[0] - sim.pos[0];
    const dz = to[1] - sim.pos[2];
    const length = Math.hypot(dx, dz);
    const scale = length > 0.15 ? 1 / length : 0;
    const events = sim.step({ x: dx * scale, z: dz * scale, jumpPressed: false, jumpHeld: false, sprint: false, ...extra });
    if (events.some((event) => event.type === 'bounce')) reached++;
    lowestStamina = Math.min(lowestStamina, sim.stamina);
  };
  const result = (ok: boolean): Trip => ({ ok, reached, seconds: steps * STEP, lowestStamina });

  for (; steps < TIME_LIMIT / STEP; steps++) {
    const me: Point = [sim.pos[0], sim.pos[2]];
    if (sim.grounded) {
      const index = sim.ground ? path.indexOf(sim.ground as Platform) : -1;
      if (index < reached) return result(false);
      if (index > reached) running = false;
      reached = index;
      hopping = false;
    }
    const target = path[reached + 1];
    if (!target) return result(true);
    const here = path[reached];

    if (!sim.grounded) {
      running = false;
      if (hopping) {
        act(hopAim, { jumpHeld: hop-- > 0 });
        continue;
      }
      const next = path[reached + 2];
      const longBounce = target.def.bounce && next && gapBetween(target.def, next.def, sim.clock) > 7;
      const star = here?.def.bounce && sim.stars.size === 0 ? options.through : undefined;
      if (star) {
        act([star[0], star[2]], { jumpHeld: true });
        continue;
      }
      // Aim short by the braking distance, so fast jumps do not overshoot small targets.
      const goal = closest(target.def, sim.clock + 0.2, me, 0.6);
      const brake = Math.hypot(sim.vel[0], sim.vel[2]) / (2 * AIR_ACCEL);
      const aim: Point = [goal[0] - sim.vel[0] * brake, goal[1] - sim.vel[2] * brake];
      act(aim, { jumpHeld: true, sprint: Boolean(longBounce || options.through) });
      continue;
    }

    if (!here) {
      const goal = closest(target.def, sim.clock, me, 0.6);
      act(goal, { jumpPressed: distance(me, goal) < 2.5, jumpHeld: true });
      continue;
    }

    const [edge, landing] = facingEdges(here.def, target.def, sim.clock, sim.clock);
    const gap = distance(edge, landing);
    if (gap < 0.1 && distance(me, closest(target.def, sim.clock, me, 0)) < 0.8) {
      act(closest(target.def, sim.clock, me, 0.6), { jumpPressed: true, jumpHeld: true });
      continue;
    }
    const takeoff = closest(here.def, sim.clock, gap < 0.1 ? closest(target.def, sim.clock, me, 0) : landing, 0.25);
    const goal = closest(target.def, sim.clock + 0.8, takeoff, 0.6);
    const sprint = gap > JUMPABLE_WITHOUT_SPRINT / gravityScale(sim.pos[1]);
    const speed = sprint ? SPRINT : RUN;

    if (!running) {
      const runUp = sprint ? 2.2 : 1;
      const away = Math.max(0.001, distance(goal, takeoff));
      const start = closest(here.def, sim.clock, [
        takeoff[0] - ((goal[0] - takeoff[0]) / away) * runUp,
        takeoff[1] - ((goal[1] - takeoff[1]) / away) * runUp,
      ], 0.35);
      const hurried = here.def.crumbles !== undefined || isSwept(here.def);
      const jumpAt = distance(me, takeoff) / speed;
      const flight = jumpAt + distance(takeoff, goal) / speed + 0.3;
      const moving = here.def.motion ?? target.def.motion;
      const aligned = !moving || gapBetween(here.def, target.def, sim.clock) < smallestGap(here.def, target.def) + 0.5;
      running =
        (here.def.crumbles !== undefined || distance(me, start) < 0.25) &&
        (hurried || sim.stamina > 95) && aligned && pathIsSafe(sim, goal, speed, flight, jumpAt);
      if (!running) {
        if (isSwept(here.def)) {
          const clear = pathIsSafe(sim, start, RUN, 0.14);
          hopping = !clear;
          hop = 3;
          hopAim = start;
          act(start, { jumpPressed: !clear, jumpHeld: !clear });
        } else {
          act(pathIsSafe(sim, start, RUN, 0.5) ? start : me, {});
        }
        continue;
      }
    }
    if (distance(me, takeoff) < 0.3) act(goal, { jumpPressed: true, jumpHeld: true, sprint });
    else act(takeoff, { sprint });
  }
  return result(false);
}
