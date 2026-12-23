import type { HazardDef, Pendulum, Vec3 } from './level.ts';

export interface Segment {
  from: Vec3;
  to: Vec3;
}

export function pendulumAngle(def: Pendulum, clock: number): number {
  return def.swing * Math.sin((clock / def.period) * Math.PI * 2);
}

/** The parts that hurt, as segments to be thickened by the hazard's radius. */
export function hazardSegments(def: HazardDef, clock: number): Segment[] {
  if (def.kind === 'sweeper') {
    const [x, y, z] = def.center;
    const dx = Math.cos(clock * def.speed) * def.length;
    const dz = -Math.sin(clock * def.speed) * def.length;
    return def.heights.map((height) => ({
      from: [x - dx, y + height, z - dz], to: [x + dx, y + height, z + dz],
    }));
  }
  const angle = pendulumAngle(def, clock);
  const head: Vec3 = [...def.pivot];
  head[def.axis === 'x' ? 0 : 2] += Math.sin(angle) * def.length;
  head[1] -= Math.cos(angle) * def.length;
  return [{ from: head, to: head }];
}

/**
 * Tests the hazard against the upright player capsule. Returns the horizontal unit
 * direction to knock the player towards, or null when they do not touch.
 */
export function hitHazard(
  def: HazardDef, clock: number, step: number, low: Vec3, high: Vec3, radius: number,
): [number, number] | null {
  const before = hazardSegments(def, clock - step);
  for (const [i, segment] of hazardSegments(def, clock).entries()) {
    // Hazard segments are points or horizontal bars, so both axes can be clamped separately.
    const t = closestAlong(segment, low);
    const point = along(segment, t);
    const y = Math.max(low[1], Math.min(high[1], point[1]));
    const dx = low[0] - point[0];
    const dz = low[2] - point[2];
    if (Math.hypot(dx, y - point[1], dz) > def.radius + radius) continue;

    const previous = along(before[i]!, t);
    const mx = point[0] - previous[0];
    const mz = point[2] - previous[2];
    const speed = Math.hypot(mx, mz) / step;
    if (speed > 1) return [mx / step / speed, mz / step / speed];
    const distance = Math.hypot(dx, dz);
    return distance > 0.001 ? [dx / distance, dz / distance] : [1, 0];
  }
  return null;
}

function closestAlong({ from, to }: Segment, point: Vec3): number {
  const dx = to[0] - from[0];
  const dz = to[2] - from[2];
  const lengthSquared = dx * dx + dz * dz;
  if (lengthSquared === 0) return 0;
  const t = ((point[0] - from[0]) * dx + (point[2] - from[2]) * dz) / lengthSquared;
  return Math.max(0, Math.min(1, t));
}

function along({ from, to }: Segment, t: number): Vec3 {
  return [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t, from[2] + (to[2] - from[2]) * t];
}
