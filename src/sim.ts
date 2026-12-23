import RAPIER from '@dimforge/rapier3d-compat';
import { hitHazard } from './hazards.ts';
import { HAZARDS, PLATFORMS, SPACE, SPAWN, STARS, isInGarden, shell, type PlatformDef, type Vec3 } from './level.ts';

export const STEP = 1 / 60;
export const PLAYER_HEIGHT = 1.6;
export const MAX_STAMINA = 100;

const RADIUS = 0.35;
/** Gap the character controller keeps between the player and every surface. */
const SKIN = 0.02;
const GROUND_PROBE = 0.1;
const RUN_SPEED = 7;
const SPRINT_SPEED = 10;
const GROUND_ACCEL = 70;
/** Weaker grip above running speed: sprinting makes landings slide. */
const SPRINT_BRAKE = 38;
const AIR_ACCEL = 28;
const JUMP_SPEED = 11;
const RISE_GRAVITY = 26;
/** Falling faster than rising makes the jump feel snappy instead of floaty. */
const FALL_GRAVITY = 34;
/** Extra gravity while rising with jump released, giving variable jump height. */
const CUT_GRAVITY = 75;
const MAX_FALL_SPEED = 40;
const COYOTE_TIME = 0.12;
const JUMP_BUFFER = 0.13;
const CRUMBLE_RESPAWN = 3;
const REPORTED_FALL = 4;

const SPRINT_COST = 22;
/** A jump costs this much up front, then more for as long as it is held while rising. */
const JUMP_COST = 6;
const HOLD_COST = 38;
const WALK_RECOVERY = 30;
const REST_RECOVERY = 55;
const RECOVERY_DELAY = 0.2;
/** Once empty, sprints and full jumps are locked until stamina is back to this. */
const EXHAUSTED_UNTIL = 30;

const KNOCK_SPEED = 8;
const KNOCK_LIFT = 5;
const STUN_TIME = 0.4;
const HIT_COOLDOWN = 0.8;
const STAR_REACH = 1.2;

/** Everything needed to pick a climb up again after closing the page. */
export interface SavedRun {
  pos: Vec3;
  time: number;
  falls: number;
  maxHeight: number;
  stars: number[];
}

export interface Input {
  /** World-space direction, length 0..1. */
  x: number;
  z: number;
  jumpPressed: boolean;
  jumpHeld: boolean;
  sprint: boolean;
}

export type SimEvent =
  | { type: 'jump' | 'bounce' | 'win' | 'garden' | 'hit' | 'star' | 'exhausted' }
  | { type: 'land'; speed: number }
  | { type: 'fall'; height: number };

export interface Platform {
  def: PlatformDef;
  collider: RAPIER.Collider;
  /** Centre of the body, not of the top surface. */
  pos: Vec3;
  prevPos: Vec3;
  angle: number;
  prevAngle: number;
  /** Seconds since the player first stepped on it, or null when intact. */
  crumbleTime: number | null;
  broken: boolean;
}

export class Simulation {
  readonly platforms: Platform[];
  readonly world: RAPIER.World;
  /** Feet position. */
  pos: Vec3 = [...SPAWN];
  prevPos: Vec3 = [...SPAWN];
  vel: Vec3 = [0, 0, 0];
  grounded = false;
  ground: Platform | null = null;
  runTime = 0;
  started = false;
  won = false;
  falls = 0;
  maxHeight = 0;
  stamina = MAX_STAMINA;
  exhausted = false;
  sprinting = false;
  /** Indices into STARS. */
  readonly stars = new Set<number>();
  /** Drives every moving part, so their pose is a pure function of it. */
  clock = 0;

  private readonly player: RAPIER.Collider;
  private readonly controller: RAPIER.KinematicCharacterController;
  private readonly footShape = new RAPIER.Ball(RADIUS * 0.98);
  private readonly byHandle = new Map<number, Platform>();
  /** Platform momentum kept while airborne. */
  private drift: [number, number] = [0, 0];
  private coyote = 0;
  private buffer = 0;
  private cutJump = false;
  private pushing = false;
  private airSpeed = RUN_SPEED;
  private recoveryDelay = 0;
  private stun = 0;
  private hitCooldown = 0;
  private lastGroundY = 0;

  static async create(): Promise<Simulation> {
    await RAPIER.init();
    return new Simulation();
  }

  private constructor() {
    this.world = new RAPIER.World({ x: 0, y: 0, z: 0 });
    this.world.timestep = STEP;
    this.addRoom();
    this.platforms = PLATFORMS.map((def) => this.addPlatform(def));
    this.player = this.world.createCollider(
      RAPIER.ColliderDesc.capsule(PLAYER_HEIGHT / 2 - RADIUS, RADIUS),
    );
    this.controller = this.world.createCharacterController(SKIN);
    this.controller.enableSnapToGround(0.15);
    this.controller.setSlideEnabled(true);
    this.reset();
  }

  reset(): void {
    this.runTime = 0;
    this.started = false;
    this.won = false;
    this.falls = 0;
    this.maxHeight = 0;
    this.stars.clear();
    for (const platform of this.platforms) this.restore(platform);
    this.teleport(SPAWN);
  }

  save(): SavedRun {
    const { pos, runTime: time, falls, maxHeight, stars } = this;
    return { pos: [...pos], time, falls, maxHeight, stars: [...stars] };
  }

  load(run: SavedRun): void {
    this.reset();
    this.runTime = run.time;
    this.falls = run.falls;
    this.maxHeight = run.maxHeight;
    for (const star of run.stars) this.stars.add(star);
    this.teleport(run.pos);
  }

  teleport(target: Vec3): void {
    this.pos = [target[0], target[1] + 0.05, target[2]];
    this.prevPos = [...this.pos];
    this.vel = [0, 0, 0];
    this.drift = [0, 0];
    this.grounded = false;
    this.ground = null;
    this.coyote = 0;
    this.buffer = 0;
    this.stun = 0;
    this.hitCooldown = 0;
    this.airSpeed = RUN_SPEED;
    this.sprinting = false;
    this.stamina = MAX_STAMINA;
    this.exhausted = false;
    this.lastGroundY = target[1];
    this.syncPlayer();
  }

  step(input: Input): SimEvent[] {
    const events: SimEvent[] = [];
    this.prevPos = [...this.pos];
    this.clock += STEP;
    this.movePlatforms();
    this.world.step();
    this.pushOutOfMovers();

    const moving = Math.hypot(input.x, input.z) > 0.01;
    if (moving || input.jumpPressed) this.started = true;
    if (this.started && !this.won) this.runTime += STEP;

    const wasExhausted = this.exhausted;
    this.updateStamina(input, moving);
    this.steer(input);
    const carry = this.carry();
    this.jump(input, carry, events);
    this.applyGravity(input);
    this.move(carry);
    this.touchGround(input, events);
    this.touchHazards(events);
    this.collectStars(events);
    if (this.exhausted && !wasExhausted) events.push({ type: 'exhausted' });

    this.maxHeight = Math.max(this.maxHeight, this.pos[1]);
    if (isInGarden(this.pos)) {
      this.falls++;
      this.teleport(SPAWN);
      events.push({ type: 'garden' });
    }
    return events;
  }

  /** Distance from `from` to the first obstacle along a unit direction, up to `max`. */
  castDistance(from: Vec3, dir: Vec3, max: number): number {
    const ray = new RAPIER.Ray(toVector(from), toVector(dir));
    const hit = this.world.castRay(ray, max, true, undefined, undefined, this.player);
    return hit ? hit.timeOfImpact : max;
  }

  private addRoom(): void {
    for (const { centre, size } of shell()) {
      this.world.createCollider(
        RAPIER.ColliderDesc.cuboid(size[0] / 2, size[1] / 2, size[2] / 2).setTranslation(...centre),
      );
    }
  }

  private addPlatform(def: PlatformDef): Platform {
    const [w, h, d] = def.size;
    const pos: Vec3 = [def.top[0], def.top[1] - h / 2, def.top[2]];
    const desc = def.round
      ? RAPIER.ColliderDesc.cylinder(h / 2, w / 2)
      : RAPIER.ColliderDesc.cuboid(w / 2, h / 2, d / 2);
    const collider = this.world.createCollider(desc.setTranslation(...pos));
    const platform: Platform = {
      def, collider, pos, prevPos: [...pos], angle: 0, prevAngle: 0, crumbleTime: null, broken: false,
    };
    this.byHandle.set(collider.handle, platform);
    return platform;
  }

  private movePlatforms(): void {
    for (const platform of this.platforms) {
      const { def } = platform;
      platform.prevPos = [...platform.pos];
      platform.prevAngle = platform.angle;
      if (def.motion) {
        platform.pos[def.motion.axis === 'x' ? 0 : 2] = motionAt(def, this.clock);
        platform.collider.setTranslation(toVector(platform.pos));
      }
      // Spinning platforms are round, so their collider never needs to rotate.
      if (def.spin) platform.angle += def.spin * STEP;
      if (platform.crumbleTime !== null) {
        platform.crumbleTime += STEP;
        const holds = def.crumbles ?? 0;
        if (platform.crumbleTime > holds + CRUMBLE_RESPAWN) this.restore(platform);
        else if (platform.crumbleTime > holds && !platform.broken) {
          platform.broken = true;
          platform.collider.setEnabled(false);
        }
      }
    }
  }

  private restore(platform: Platform): void {
    platform.crumbleTime = null;
    platform.broken = false;
    platform.collider.setEnabled(true);
  }

  /** The character controller only resolves its own movement, not things moving into it. */
  private pushOutOfMovers(): void {
    for (const platform of this.platforms) {
      if (!platform.def.motion) continue;
      const contact = this.player.contactCollider(platform.collider, 0);
      if (!contact || contact.distance >= 0) continue;
      this.pos[0] += contact.normal1.x * contact.distance;
      this.pos[1] += contact.normal1.y * contact.distance;
      this.pos[2] += contact.normal1.z * contact.distance;
      this.syncPlayer();
    }
  }

  private updateStamina(input: Input, moving: boolean): void {
    this.sprinting = this.grounded && moving && input.sprint && !this.exhausted;
    if (this.sprinting) {
      this.spend(SPRINT_COST * STEP);
    } else if (this.grounded) {
      this.recoveryDelay = Math.max(0, this.recoveryDelay - STEP);
      if (this.recoveryDelay === 0) {
        this.stamina = Math.min(MAX_STAMINA, this.stamina + (moving ? WALK_RECOVERY : REST_RECOVERY) * STEP);
      }
      if (this.stamina >= EXHAUSTED_UNTIL) this.exhausted = false;
    }
  }

  private spend(amount: number): void {
    this.stamina = Math.max(0, this.stamina - amount);
    this.recoveryDelay = RECOVERY_DELAY;
    if (this.stamina === 0) this.exhausted = true;
  }

  private steer(input: Input): void {
    this.stun = Math.max(0, this.stun - STEP);
    if (this.stun > 0) return;
    if (this.grounded) this.airSpeed = this.sprinting ? SPRINT_SPEED : RUN_SPEED;
    const length = Math.max(1, Math.hypot(input.x, input.z));
    const dx = (input.x / length) * this.airSpeed - this.vel[0];
    const dz = (input.z / length) * this.airSpeed - this.vel[2];
    const distance = Math.hypot(dx, dz);
    if (distance === 0) return;
    const sliding = !this.sprinting && Math.hypot(this.vel[0], this.vel[2]) > RUN_SPEED + 0.1;
    const accel = !this.grounded ? AIR_ACCEL : sliding ? SPRINT_BRAKE : GROUND_ACCEL;
    const change = Math.min(1, (accel * STEP) / distance);
    this.vel[0] += dx * change;
    this.vel[2] += dz * change;
  }

  /** Displacement the current ground applies to the player this step. */
  private carry(): [number, number] {
    const ground = this.grounded ? this.ground : null;
    if (!ground) return [this.drift[0] * STEP, this.drift[1] * STEP];
    const x = ground.pos[0] - ground.prevPos[0];
    const z = ground.pos[2] - ground.prevPos[2];
    const turn = ground.angle - ground.prevAngle;
    if (turn === 0) return [x, z];
    const rx = this.pos[0] - ground.pos[0];
    const rz = this.pos[2] - ground.pos[2];
    const cos = Math.cos(turn);
    const sin = Math.sin(turn);
    return [x + rx * cos + rz * sin - rx, z - rx * sin + rz * cos - rz];
  }

  private jump(input: Input, carry: [number, number], events: SimEvent[]): void {
    this.coyote = this.grounded ? COYOTE_TIME : Math.max(0, this.coyote - STEP);
    this.buffer = input.jumpPressed ? JUMP_BUFFER : Math.max(0, this.buffer - STEP);
    if (this.buffer === 0 || this.coyote === 0) return;
    this.vel[1] = JUMP_SPEED;
    this.drift = [carry[0] / STEP, carry[1] / STEP];
    this.cutJump = true;
    this.pushing = true;
    this.leaveGround();
    if (!this.exhausted) this.spend(JUMP_COST);
    events.push({ type: 'jump' });
  }

  private leaveGround(): void {
    this.grounded = false;
    this.ground = null;
    this.coyote = 0;
    this.buffer = 0;
  }

  private applyGravity(input: Input): void {
    if (this.grounded) {
      this.vel[1] = -1;
      return;
    }
    const rising = this.vel[1] > 0;
    // Letting go ends the push for good: pressing again mid-air must not resume it.
    if (!input.jumpHeld || this.exhausted) this.pushing = false;
    const powered = rising && this.pushing;
    const scale = gravityScale(this.pos[1]);
    if (powered) this.spend(HOLD_COST * STEP * scale);
    const cut = rising && this.cutJump && !powered;
    const gravity = cut ? CUT_GRAVITY : rising ? RISE_GRAVITY * scale : FALL_GRAVITY * scale;
    this.vel[1] = Math.max(-MAX_FALL_SPEED, this.vel[1] - gravity * STEP);
  }

  private move(carry: [number, number]): void {
    if (this.vel[1] > 0) this.controller.disableSnapToGround();
    else this.controller.enableSnapToGround(0.15);
    const wanted = {
      x: this.vel[0] * STEP + carry[0],
      y: this.vel[1] * STEP,
      z: this.vel[2] * STEP + carry[1],
    };
    this.controller.computeColliderMovement(
      this.player, wanted, undefined, undefined, (other) => other.handle !== this.player.handle,
    );
    const actual = this.controller.computedMovement();
    this.pos[0] += actual.x;
    this.pos[1] += actual.y;
    this.pos[2] += actual.z;
    if (this.vel[1] > 0 && actual.y < wanted.y * 0.5) this.vel[1] = 0;
    this.syncPlayer();
  }

  private touchGround(input: Input, events: SimEvent[]): void {
    const wasGrounded = this.grounded;
    const impact = -this.vel[1];
    this.grounded = this.vel[1] <= 0 && this.controller.computedGrounded();
    if (!this.grounded) {
      if (wasGrounded && this.ground) {
        this.drift = [
          (this.ground.pos[0] - this.ground.prevPos[0]) / STEP,
          (this.ground.pos[2] - this.ground.prevPos[2]) / STEP,
        ];
      }
      this.ground = null;
      return;
    }

    this.ground = this.settleOnGround();
    this.drift = [0, 0];
    this.vel[1] = 0;
    if (!wasGrounded) {
      events.push({ type: 'land', speed: impact });
      const drop = this.lastGroundY - this.pos[1];
      if (drop > REPORTED_FALL) {
        this.falls++;
        events.push({ type: 'fall', height: drop });
      }
    }
    this.lastGroundY = this.pos[1];
    if (this.ground) this.standOn(this.ground, input, events);
  }

  private standOn(platform: Platform, input: Input, events: SimEvent[]): void {
    const { def } = platform;
    if (def.crumbles) platform.crumbleTime ??= 0;
    if (def.finish && !this.won) {
      this.won = true;
      events.push({ type: 'win' });
    }
    if (def.bounce) {
      this.vel[1] = def.bounce;
      this.cutJump = false;
      this.pushing = false;
      this.airSpeed = input.sprint && !this.exhausted ? SPRINT_SPEED : RUN_SPEED;
      this.leaveGround();
      events.push({ type: 'bounce' });
    }
  }

  private touchHazards(events: SimEvent[]): void {
    this.hitCooldown = Math.max(0, this.hitCooldown - STEP);
    if (this.hitCooldown > 0 || this.won) return;
    const low: Vec3 = [this.pos[0], this.pos[1] + RADIUS, this.pos[2]];
    const high: Vec3 = [this.pos[0], this.pos[1] + PLAYER_HEIGHT - RADIUS, this.pos[2]];
    for (const hazard of HAZARDS) {
      const push = hitHazard(hazard, this.clock, STEP, low, high, RADIUS);
      if (!push) continue;
      this.vel = [push[0] * KNOCK_SPEED, KNOCK_LIFT, push[1] * KNOCK_SPEED];
      this.drift = [0, 0];
      this.cutJump = false;
      this.pushing = false;
      this.airSpeed = RUN_SPEED;
      this.stun = STUN_TIME;
      this.hitCooldown = HIT_COOLDOWN;
      this.leaveGround();
      events.push({ type: 'hit' });
      return;
    }
  }

  private collectStars(events: SimEvent[]): void {
    STARS.forEach(({ pos }, i) => {
      if (this.stars.has(i)) return;
      const dy = pos[1] - this.pos[1] - PLAYER_HEIGHT / 2;
      if (Math.hypot(pos[0] - this.pos[0], dy, pos[2] - this.pos[2]) > STAR_REACH) return;
      this.stars.add(i);
      events.push({ type: 'star' });
    });
  }

  /**
   * Finds what the player stands on and lifts the feet back to skin distance:
   * the controller never undoes penetration, so without this the player slowly sinks.
   */
  private settleOnGround(): Platform | null {
    const start = { x: this.pos[0], y: this.pos[1] + RADIUS + GROUND_PROBE, z: this.pos[2] };
    const hit = this.world.castShape(
      start, { x: 0, y: 0, z: 0, w: 1 }, { x: 0, y: -1, z: 0 }, this.footShape,
      0, GROUND_PROBE + 0.3, false, undefined, undefined, this.player,
    );
    if (!hit) return null;
    const gap = hit.time_of_impact - GROUND_PROBE - RADIUS * 0.02;
    if (gap < SKIN) {
      this.pos[1] += SKIN - gap;
      this.syncPlayer();
    }
    return this.byHandle.get(hit.collider.handle) ?? null;
  }
  private syncPlayer(): void {
    this.player.setTranslation({
      x: this.pos[0], y: this.pos[1] + PLAYER_HEIGHT / 2, z: this.pos[2],
    });
  }
}

/** Share of normal gravity at a given height. */
export function gravityScale(y: number): number {
  return y > SPACE.from ? SPACE.gravity : 1;
}

/** Coordinate of a moving platform along its axis at a given clock time. */
export function motionAt(def: PlatformDef, clock: number): number {
  const { axis, amplitude, period } = def.motion!;
  return def.top[axis === 'x' ? 0 : 2] + Math.sin((clock / period) * Math.PI * 2) * amplitude;
}

function toVector([x, y, z]: Vec3): { x: number; y: number; z: number } {
  return { x, y, z };
}
