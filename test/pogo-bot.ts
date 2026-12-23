import { Vector3 } from 'three';
import type { GymPiece } from '../src/pogo/gym.ts';
import { REST_LENGTH, STEP, type PogoEvent, type PogoInput, type PogoSim } from '../src/pogo/sim.ts';

/** Repeatable normally distributed timing errors, in seconds. */
export function shakyHand(spread: number, seed = 1): () => number {
  let state = seed;
  const random = (): number => {
    state = (state * 48271) % 2147483647;
    return state / 2147483647;
  };
  return () => spread * Math.sqrt(-2 * Math.log(random())) * Math.cos(2 * Math.PI * random());
}

/** A person with imperfect timing, who holds direction keys and corrects by eye. */
export class Player {
  readonly events: PogoEvent[] = [];
  private error: number;
  private pressed = false;
  private springTime = 0;
  private committed = false;
  private readonly sim: PogoSim;
  private readonly hand: () => number;

  constructor(sim: PogoSim, hand: () => number) {
    this.sim = sim;
    this.hand = hand;
    this.error = hand();
  }

  step(x = 0, z = 0): PogoEvent[] {
    const { sim } = this;
    this.springTime = sim.phase === 'spring' ? this.springTime + STEP : 0;
    let jump = sim.phase === 'rest';
    if (!this.pressed) {
      const landing = sim.landing;
      if (sim.phase === 'spring') jump = this.springTime >= this.error;
      else if (landing && this.error < 0) jump = landing.time <= -this.error;
    }
    this.pressed ||= jump;
    const input: PogoInput = { x, z, jump, hold: false };
    const events = sim.step(input);
    if (events.some((event) => event.type === 'launch')) {
      this.pressed = false;
      this.error = this.hand();
    }
    this.events.push(...events);
    return events;
  }

  /** Bounces to the piece, building height first. Returns the seconds taken, or null. */
  goTo(piece: GymPiece, maxSeconds: number, from?: GymPiece): number | null {
    const { sim } = this;
    const [x, y, z] = piece.top;
    for (let t = 0; t < maxSeconds; t += STEP) {
      const inside = Math.abs(sim.com.x - x) < piece.size[0] / 2 && Math.abs(sim.com.z - z) < piece.size[2] / 2;
      if (inside && (sim.phase === 'spring' || sim.phase === 'rest') && Math.abs(sim.height - y) < 0.6) return t;
      const { gravity } = sim.tuning;
      const airborne = sim.phase === 'air';
      const leaving = from && Math.abs(sim.height - from.top[1]) < 1.5 && !this.committed ? from : undefined;
      if (!airborne) this.committed = !leaving || this.canReach(piece, from!);
      const goal = this.committed || !from ? new Vector3(x, y, z) : nearestSpot(from, piece);
      const drop = sim.vel.y ** 2 + 2 * gravity * (sim.com.y - goal.y - REST_LENGTH);
      let aim = new Vector3(goal.x - sim.com.x, 0, goal.z - sim.com.z);
      if (airborne) {
        const fall = drop > 0 ? (sim.vel.y + Math.sqrt(drop)) / gravity : 0;
        if (drop > 0) aim.sub(new Vector3(sim.vel.x * fall, 0, sim.vel.z * fall));
      }
      if (aim.length() < 0.25) aim = new Vector3();
      this.step(aim.x && aim.x / aim.length(), aim.z && aim.z / aim.length());
    }
    return null;
  }

  /** Whether the current bounce is high enough, and the player close enough, to go for it. */
  private canReach(piece: GymPiece, from: GymPiece): boolean {
    const last = this.events.findLast((event) => event.type === 'apex');
    const height = last?.type === 'apex' ? last.height : 0;
    const spare = height - (piece.top[1] - from.top[1]) - 0.4;
    if (spare <= 0) return false;
    const { gravity } = this.sim.tuning;
    const seconds = Math.sqrt((2 * height) / gravity) + Math.sqrt((2 * spare) / gravity);
    const [x, , z] = piece.top;
    const reach = Math.hypot(x - this.sim.com.x, z - this.sim.com.z) - Math.min(piece.size[0], piece.size[2]) / 2 + 0.4;
    // Launch lean plus the steady push of mid-air steering.
    return reach < seconds * 3.8 + 3 * seconds ** 2;
  }

}

/** Where to bounce on `from` while getting ready to jump to `to`. */
function nearestSpot(from: GymPiece, to: GymPiece): Vector3 {
  const dx = to.top[0] - from.top[0];
  const dz = to.top[2] - from.top[2];
  const reach = Math.max(0, Math.min(from.size[0], from.size[2]) / 2 - 0.7);
  const length = Math.hypot(dx, dz);
  return new Vector3(from.top[0] + (dx / length) * reach, from.top[1], from.top[2] + (dz / length) * reach);
}
