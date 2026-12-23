import RAPIER from '@dimforge/rapier3d-compat';
import { Quaternion, Vector3 } from 'three';
import { ROOM, shell, type Vec3 } from '../level.ts';
import type { GymPiece } from './gym.ts';

export const STEP = 1 / 60;
/** Distance from the centre of mass to the tip with the spring at rest. */
export const REST_LENGTH = 1;
/** Offset of the body's middle above the centre of mass, along the pogo. */
export const BODY_OFFSET = 0.25;

const SUBSTEPS = 4;
const TIP_RADIUS = 0.07;
const BODY_RADIUS = 0.3;
const BODY_BALLS = [-0.2, 0.25, 0.7];
const MAX_SPEED = 40;
const MAX_COMPRESSION = 0.42;
/** Below this launch speed the spring just settles. */
const SETTLE_SPEED = 2;
const PASSIVE_RETURN = 0.35;
const GOOD_QUALITY = 0.8;
/** Speed kept by a bounce that was only held or badly timed; it never drops below a hop. */
const HELD_RETURN = 0.55;
/** Presses closer together than this are mashing and do not count as timed. */
const MASH_TIME = 0.3;
/** Falls higher than this need a timed press, or the player tumbles. */
const SAFE_FALL = 8;
const SLIDE_KEPT = 0.25;
const GROUND_STIFFNESS = 90;
const AIR_STIFFNESS = 60;
const AIR_TOP_SPEED = 7;
/** Landing angle, in degrees, past which the player tumbles. */
const FLOOR_GRIP = 55;
/** On walls the rubber tip holds at steeper angles, or kicks would never gain height. */
const WALL_GRIP = 74;
/** Lowest launch speed of a timed wall kick, enough to gain height at each one. */
const WALL_KICK = 10;
const WALL_SENSE = 1.5;
const WALL_GRAB_SPEED = 1.2;
/** How far below an edge the tip can be and still catch it. */
const LEDGE_REACH = 0.35;
const RISE_TIME = 0.45;

/** Feel parameters, adjustable live from the gym page. */
export const DEFAULT_TUNING = {
  gravity: 24,
  /** Launch speed of a hop from standstill. */
  hop: 7.6,
  /** Launch speed added by a perfectly timed press. */
  kick: 5.6,
  /** Share of the impact speed returned by a perfectly timed press. */
  momentum: 0.62,
  /** Lean while a direction is held, in degrees. Releasing it stands back up. */
  lean: 28,
  /** Sideways acceleration in the air: enough to correct a jump, not to redo it. */
  airControl: 7,
  /** Width of the perfect timing window, in milliseconds. */
  window: 200,
};

export type Tuning = typeof DEFAULT_TUNING;
export type Phase = 'air' | 'spring' | 'rest' | 'tumble' | 'rising';

export interface PogoInput {
  /** World-space direction, length 0..1. */
  x: number;
  z: number;
  jump: boolean;
  /** Keeps bouncing low without any timing. */
  hold: boolean;
}

export type Grade = 'perfect' | 'good' | 'early';

export type PogoEvent =
  | { type: 'land'; speed: number }
  | { type: 'press'; grade: Grade }
  | { type: 'launch'; quality: number }
  | { type: 'apex'; height: number }
  | { type: 'tumble' | 'bump' };

interface Contact {
  t: number;
  normal: Vector3;
}

const UP = new Vector3(0, 1, 0);

/** 0 for ordinary bounces, 1 for the hardest falls. */
const hardness = (impact: number): number => Math.min(1, Math.max(0, (impact - 12) / 18));

const isWall = (normal: Vector3): boolean => Math.abs(normal.y) < 0.5;

export class PogoSim {
  tuning: Tuning = { ...DEFAULT_TUNING };
  phase: Phase = 'air';
  com = new Vector3();
  prevCom = new Vector3();
  vel = new Vector3();
  /** Unit vector from the tip towards the head. */
  up = new Vector3(0, 1, 0);
  prevUp = new Vector3(0, 1, 0);
  omega = new Vector3();
  compression = 0;
  /** 0..1, how compressed the spring is within the current landing. */
  charge = 0;
  chain = 0;

  private readonly world = new RAPIER.World({ x: 0, y: -DEFAULT_TUNING.gravity, z: 0 });
  private readonly ragdoll: RAPIER.RigidBody;
  private readonly balls = new Map<number, RAPIER.Ball>();
  private tip = new Vector3();
  private normal = new Vector3(0, 1, 0);
  private slide = new Vector3();
  private time = 0;
  private duration = 0;
  private impact = 0;
  private quality = -1;
  private fromRest = false;
  private sincePress = Infinity;
  private pressValid = false;
  private launchY = 0;
  private rising = false;
  private riseFrom = new Vector3();
  private riseUp = new Vector3();

  static async create(pieces: GymPiece[], spawn: Vec3): Promise<PogoSim> {
    await RAPIER.init();
    return new PogoSim(pieces, spawn);
  }

  private constructor(pieces: GymPiece[], spawn: Vec3) {
    this.world.timestep = STEP;
    for (const { centre, size } of shell()) {
      this.world.createCollider(
        RAPIER.ColliderDesc.cuboid(size[0] / 2, size[1] / 2, size[2] / 2).setTranslation(...centre).setFriction(0.8),
      );
    }
    for (const piece of pieces) {
      const [w, h, d] = piece.size;
      const tilt = piece.tilt ?? 0;
      this.world.createCollider(
        (piece.round ? RAPIER.ColliderDesc.cylinder(h / 2, w / 2) : RAPIER.ColliderDesc.cuboid(w / 2, h / 2, d / 2))
          .setTranslation(piece.top[0], piece.top[1] - h / 2, piece.top[2])
          .setRotation({ x: 0, y: 0, z: Math.sin(tilt / 2), w: Math.cos(tilt / 2) })
          .setFriction(0.8),
      );
    }
    this.ragdoll = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic().setCcdEnabled(true).setAngularDamping(1.6).setLinearDamping(0.15),
    );
    this.world.createCollider(
      RAPIER.ColliderDesc.capsule(0.45, BODY_RADIUS).setRestitution(0.25).setFriction(0.7), this.ragdoll,
    );
    this.ragdoll.setEnabled(false);
    this.world.step();
    this.teleport(spawn);
  }

  teleport(feet: Vec3): void {
    this.ragdoll.setEnabled(false);
    this.up.copy(UP);
    this.omega.set(0, 0, 0);
    this.vel.set(0, 0, 0);
    this.slide.set(0, 0, 0);
    this.normal.copy(UP);
    this.tip.set(feet[0], feet[1] + TIP_RADIUS, feet[2]);
    this.chain = 0;
    this.sincePress = Infinity;
    this.settle();
    this.placeOnTip();
    this.prevCom.copy(this.com);
    this.prevUp.copy(this.up);
  }

  /** Height of the tip when the pogo is upright: what the altimeter shows. */
  get height(): number {
    return this.com.y - REST_LENGTH;
  }

  step(input: PogoInput): PogoEvent[] {
    const events: PogoEvent[] = [];
    this.prevCom.copy(this.com);
    this.prevUp.copy(this.up);
    this.sincePress += STEP;
    if (input.jump) {
      this.pressValid = this.sincePress > MASH_TIME;
      this.sincePress = 0;
    }
    if (this.phase === 'tumble') this.tumble();
    else {
      const dt = STEP / SUBSTEPS;
      for (let i = 0; i < SUBSTEPS; i++) {
        if (this.phase === 'air') this.fly(input, dt, events);
        else if (this.phase === 'spring') this.spring(input, dt, events);
        else if (this.phase === 'rest') this.rest(input, dt, events);
        else if (this.phase === 'rising') this.rise(dt);
      }
    }
    return events;
  }

  /** What the timing ring shows: seconds to touchdown, and whether a press now is perfect. */
  get landing(): { time: number; perfect: boolean } | null {
    if (this.phase === 'spring') return { time: 0, perfect: this.time <= this.perfectHalf(this.impact) };
    if (this.phase !== 'air' || this.vel.y > 0) return null;
    const { gravity } = this.tuning;
    const tipDepth = REST_LENGTH * this.up.y + TIP_RADIUS;
    const drop = Math.max(0, this.castDistance(this.com, new Vector3(0, -1, 0), ROOM.height) - tipDepth);
    const speed = Math.sqrt(this.vel.y ** 2 + 2 * gravity * drop);
    const time = (speed + this.vel.y) / gravity;
    return { time, perfect: time <= this.perfectHalf(speed) };
  }

  castDistance(from: Vector3, dir: Vector3, max: number): number {
    const hit = this.world.castRay(
      new RAPIER.Ray(from, dir), max, true, undefined, undefined, undefined, this.ragdoll,
    );
    return hit ? hit.timeOfImpact : max;
  }

  private fly(input: PogoInput, dt: number, events: PogoEvent[]): void {
    const from = this.com.clone();
    const fromUp = this.up.clone();
    const wasRising = this.rising;
    this.vel.y -= this.tuning.gravity * dt;
    this.vel.clampLength(0, MAX_SPEED);
    this.rising = this.vel.y > 0;
    if (wasRising && !this.rising) events.push({ type: 'apex', height: this.com.y - this.launchY });

    this.nudge(input, dt);
    this.turn(this.wallAhead() ?? input, AIR_STIFFNESS, 1, dt);
    this.com.addScaledVector(this.vel, dt);

    const tipHit = this.sweep(-REST_LENGTH, from, fromUp, TIP_RADIUS);
    let bodyHit: Contact | null = null;
    let bodyBall = 0;
    for (const offset of BODY_BALLS) {
      const hit = this.sweep(offset, from, fromUp, BODY_RADIUS);
      if (hit && (!bodyHit || hit.t < bodyHit.t)) {
        bodyHit = hit;
        bodyBall = offset;
      }
    }
    const tipFirst = tipHit !== null && (!bodyHit || tipHit.t <= bodyHit.t);
    const first = tipFirst ? tipHit : bodyHit;
    if (first && this.meetWall(first, from, events)) return;
    if (tipFirst && tipHit) this.touchTip(tipHit, from, events);
    else if (bodyHit) this.bump(bodyHit, bodyBall, from, events);
  }

  private touchTip(hit: Contact, from: Vector3, events: PogoEvent[]): void {
    const contact = this.catchLedge(hit, from) ?? hit;
    const { normal } = contact;
    const impact = -this.vel.dot(normal);
    if (this.angleTo(normal) > this.gripAngle(normal) || impact <= 0) {
      this.bump(hit, -REST_LENGTH, from, events);
      return;
    }
    if (contact === hit) {
      this.com.lerpVectors(from, this.com, hit.t);
      this.tip.copy(this.com).addScaledVector(this.up, -REST_LENGTH);
    }
    this.compress(normal, impact, events);
  }

  /** Plants the spring on a tall wall whatever part touched it, so kicks only need timing. */
  private meetWall(hit: Contact, from: Vector3, events: PogoEvent[]): boolean {
    const impact = -this.vel.dot(hit.normal);
    if (!isWall(hit.normal) || impact < WALL_GRAB_SPEED || this.up.y < 0.5) return false;
    const com = from.clone().lerp(this.com, hit.t);
    const into = hit.normal.clone().setY(0).normalize().negate();
    const overhead = com.clone().setY(com.y + 1.4);
    const reach = Math.max(this.castDistance(com, into, 1.5), this.castDistance(overhead, into, 1.5));
    if (reach >= 1.5) return false;
    const lean = (this.tuning.lean * Math.PI) / 180;
    this.up.copy(UP).multiplyScalar(Math.cos(lean)).addScaledVector(into, -Math.sin(lean));
    this.omega.set(0, 0, 0);
    this.tip.copy(com).addScaledVector(into, reach - TIP_RADIUS);
    this.tip.y -= Math.cos(lean) * REST_LENGTH;
    this.compress(hit.normal, impact, events);
    return true;
  }

  private compress(normal: Vector3, impact: number, events: PogoEvent[]): void {
    this.normal.copy(normal);
    this.slide.copy(this.vel).addScaledVector(normal, impact).multiplyScalar(SLIDE_KEPT);
    if (isWall(normal)) this.slide.y = Math.max(0, this.slide.y);
    this.phase = 'spring';
    this.time = 0;
    this.impact = impact;
    this.fromRest = false;
    this.quality = -1;
    this.duration = 0.24 - 0.08 * hardness(impact);
    events.push({ type: 'land', speed: impact });
    if (!this.pressValid) return;
    const half = this.perfectHalf(impact);
    if (this.sincePress <= half) this.press(1, 'perfect', events);
    else if (this.sincePress <= half * 2) this.press(GOOD_QUALITY, 'good', events);
    else if (this.sincePress <= half * 4) this.press(0, 'early', events);
  }

  /** Moves a tip that hit just below an edge onto it, so near misses are not punished. */
  private catchLedge(hit: Contact, from: Vector3): Contact | null {
    if (!isWall(hit.normal) || this.vel.y > 0) return null;
    const com = from.clone().lerp(this.com, hit.t);
    const over = com.clone().addScaledVector(this.up, -REST_LENGTH).addScaledVector(hit.normal, -TIP_RADIUS * 2.5);
    const tipY = over.y;
    over.y += LEDGE_REACH;
    const depth = this.castDistance(over, new Vector3(0, -1, 0), LEDGE_REACH);
    if (depth <= 0.001 || depth >= LEDGE_REACH) return null;
    this.tip.set(over.x, tipY + LEDGE_REACH - depth + TIP_RADIUS, over.z);
    return { t: hit.t, normal: UP.clone() };
  }

  /** Half of the perfect window. Hard landings narrow it, so big saves stay special. */
  private perfectHalf(impact: number): number {
    return (this.tuning.window / 2000) * (1 - 0.4 * hardness(impact));
  }

  private spring(input: PogoInput, dt: number, events: PogoEvent[]): void {
    this.time += dt;
    this.charge = Math.max(0, Math.sin((Math.PI * this.time) / this.duration));
    this.compression = Math.min(MAX_COMPRESSION, 0.08 + this.impact * 0.035) * this.charge;
    if (this.quality < 0 && this.pressValid && this.sincePress === 0) {
      const perfect = this.time <= this.perfectHalf(this.impact);
      this.press(perfect ? 1 : GOOD_QUALITY, perfect ? 'perfect' : 'good', events);
    }
    if (!this.leanOnTip(input, dt)) return this.startTumble(events);
    if (this.time >= this.duration) this.launch(input, events);
  }

  private press(quality: number, grade: Grade, events: PogoEvent[]): void {
    this.quality = quality;
    events.push({ type: 'press', grade });
  }

  private launch(input: PogoInput, events: PogoEvent[]): void {
    const { gravity, hop, kick, momentum } = this.tuning;
    const timed = this.quality > 0;
    if (!timed && !this.fromRest && this.impact ** 2 / (2 * gravity) > SAFE_FALL) {
      this.vel.copy(this.slide).addScaledVector(this.normal, this.impact * 0.25);
      return this.startTumble(events);
    }
    let speed = this.impact * PASSIVE_RETURN;
    if (this.fromRest) speed = hop;
    else if (timed) speed = Math.max(hop, this.impact * (HELD_RETURN + (momentum - HELD_RETURN) * this.quality) + kick * this.quality);
    else if (this.quality === 0 || input.hold) speed = Math.max(hop, this.impact * HELD_RETURN);
    if (timed && isWall(this.normal)) speed = Math.max(speed, WALL_KICK);
    const quality = Math.max(0, this.quality);
    this.chain = timed ? this.chain + 1 : 0;
    if (speed < SETTLE_SPEED) {
      this.settle();
      return;
    }
    this.compression = 0;
    this.charge = 0;
    this.placeOnTip();
    this.com.addScaledVector(this.normal, 0.02);
    this.vel.copy(this.slide).addScaledVector(this.up, speed);
    this.omega.multiplyScalar(0.3);
    this.launchY = this.com.y;
    this.rising = this.vel.y > 0;
    this.phase = 'air';
    events.push({ type: 'launch', quality });
  }

  private settle(): void {
    // A spring can hold on the floor but not on a wall.
    if (isWall(this.normal)) {
      this.vel.copy(this.normal).multiplyScalar(1.5);
      this.compression = 0;
      this.phase = 'air';
      return;
    }
    this.phase = 'rest';
    this.compression = 0.05;
    this.charge = 0;
    this.slide.set(0, 0, 0);
  }

  private rest(input: PogoInput, dt: number, events: PogoEvent[]): void {
    if (!this.leanOnTip(input, dt)) return this.startTumble(events);
    if (this.sincePress > 0 && !input.hold) return;
    this.phase = 'spring';
    this.fromRest = true;
    this.impact = 5;
    this.time = 0;
    this.duration = 0.13;
    this.quality = 1;
  }

  /** Turns the body around the planted tip. Returns false when it has tipped over. */
  private leanOnTip(input: PogoInput, dt: number): boolean {
    const from = this.com.clone();
    const fromUp = this.up.clone();
    // Standing on something is what rights the pogo, so walls give no help.
    this.turn(input, GROUND_STIFFNESS, Math.max(0, this.normal.y), dt);
    this.placeOnTip();
    if (BODY_BALLS.some((offset) => this.sweep(offset, from, fromUp, BODY_RADIUS))) {
      this.up.copy(fromUp);
      this.omega.multiplyScalar(-0.2);
      this.placeOnTip();
    }
    return this.angleTo(this.normal) < this.gripAngle(this.normal) + 12;
  }

  /** Near a tall wall the pogo points its tip at it by itself: this is the lean for that. */
  private wallAhead(): PogoInput | null {
    const heading = new Vector3(this.vel.x, 0, this.vel.z);
    if (heading.length() < 1) return null;
    heading.normalize();
    // Checking above the head too leaves cubes the player is jumping onto alone.
    const overhead = this.com.clone().setY(this.com.y + 1.4);
    const tall = [this.com, overhead].every((from) => this.castDistance(from, heading, WALL_SENSE) < WALL_SENSE);
    return tall ? { x: -heading.x, z: -heading.z, jump: false, hold: false } : null;
  }

  /** Small mid-air correction that can steer or brake, but never exceed running pace. */
  private nudge(input: PogoInput, dt: number): void {
    const length = Math.hypot(input.x, input.z);
    if (length === 0) return;
    const x = input.x / length;
    const z = input.z / length;
    const along = this.vel.x * x + this.vel.z * z;
    const gain = Math.min(this.tuning.airControl * dt, Math.max(0, AIR_TOP_SPEED - along));
    this.vel.x += x * gain;
    this.vel.z += z * gain;
  }

  /** Damped spring towards the held lean, so holding a key is always stable. */
  private turn(input: PogoInput, stiffness: number, righting: number, dt: number): void {
    const length = Math.max(1, Math.hypot(input.x, input.z));
    const reach = stiffness * Math.sin((this.tuning.lean * Math.PI) / 180);
    const push = new Vector3(input.z / length, 0, -input.x / length).multiplyScalar(reach * righting);
    push.addScaledVector(new Vector3().crossVectors(this.up, UP), stiffness * righting);
    push.addScaledVector(this.omega, -2 * Math.sqrt(stiffness));
    this.omega.addScaledVector(push, dt);
    // Spin around the pogo's own axis is meaningless here and would only leak energy.
    this.omega.addScaledVector(this.up, -this.omega.dot(this.up));
    const speed = this.omega.length();
    if (speed > 0) this.up.applyAxisAngle(this.omega.clone().divideScalar(speed), speed * dt).normalize();
  }

  private bump(hit: Contact, offset: number, from: Vector3, events: PogoEvent[]): void {
    this.com.lerpVectors(from, this.com, hit.t).addScaledVector(hit.normal, 0.01);
    const into = -this.vel.dot(hit.normal);
    this.vel.addScaledVector(hit.normal, into * 1.35);
    if (hit.normal.y > 0.5) {
      this.startTumble(events);
      return;
    }
    const arm = this.up.clone().multiplyScalar(offset);
    this.omega.addScaledVector(arm.cross(hit.normal), Math.min(3, into * 0.3));
    if (into > 1.5) events.push({ type: 'bump' });
  }

  private startTumble(events: PogoEvent[]): void {
    const centre = this.com.clone().addScaledVector(this.up, BODY_OFFSET);
    const rolling = new Vector3().crossVectors(UP, this.vel).multiplyScalar(0.8);
    this.ragdoll.setEnabled(true);
    this.ragdoll.setTranslation(centre, true);
    this.ragdoll.setRotation(new Quaternion().setFromUnitVectors(UP, this.up), true);
    this.ragdoll.setLinvel(this.vel, true);
    this.ragdoll.setAngvel(rolling.add(this.omega), true);
    this.world.gravity = { x: 0, y: -this.tuning.gravity, z: 0 };
    this.phase = 'tumble';
    this.time = 0;
    this.compression = 0;
    this.charge = 0;
    this.chain = 0;
    events.push({ type: 'tumble' });
  }

  private tumble(): void {
    this.world.step();
    this.time += STEP;
    const centre = new Vector3().copy(this.ragdoll.translation());
    this.up.copy(UP).applyQuaternion(new Quaternion().copy(this.ragdoll.rotation()));
    this.com.copy(centre).addScaledVector(this.up, -BODY_OFFSET);
    this.vel.copy(this.ragdoll.linvel());
    const still = this.vel.length() < 0.8 && Math.abs(this.vel.y) < 0.3;
    if (this.time < 0.8 || (!still && this.time < 4)) return;

    const ray = new RAPIER.Ray(centre, { x: 0, y: -1, z: 0 });
    const ground = this.world.castRayAndGetNormal(
      ray, 1.2, true, undefined, undefined, undefined, this.ragdoll,
    );
    if (!ground || ground.normal.y < 0.7) {
      // Wedged between objects or still falling: shake loose and try again.
      if (still) this.ragdoll.setLinvel({ x: this.up.x * 2, y: 4, z: this.up.z * 2 }, true);
      return;
    }
    this.ragdoll.setEnabled(false);
    this.tip.set(centre.x, centre.y - ground.timeOfImpact + TIP_RADIUS, centre.z);
    this.normal.copy(ground.normal);
    this.riseFrom.copy(this.com);
    this.riseUp.copy(this.up);
    this.omega.set(0, 0, 0);
    this.vel.set(0, 0, 0);
    this.time = 0;
    this.phase = 'rising';
  }

  private rise(dt: number): void {
    this.time += dt;
    const k = Math.min(1, this.time / RISE_TIME);
    const eased = k * k * (3 - 2 * k);
    const turn = new Quaternion().setFromUnitVectors(this.riseUp, UP);
    this.up.copy(this.riseUp).applyQuaternion(new Quaternion().slerp(turn, eased)).normalize();
    const standing = this.tip.clone().addScaledVector(UP, REST_LENGTH);
    this.com.lerpVectors(this.riseFrom, standing, eased);
    if (k === 1) {
      this.up.copy(UP);
      this.settle();
      this.placeOnTip();
    }
  }

  private placeOnTip(): void {
    this.com.copy(this.tip).addScaledVector(this.up, REST_LENGTH - this.compression);
  }

  private gripAngle(normal: Vector3): number {
    return isWall(normal) ? WALL_GRIP : FLOOR_GRIP;
  }

  private angleTo(normal: Vector3): number {
    return (this.up.angleTo(normal) * 180) / Math.PI;
  }

  /** Sweeps a ball fixed on the pogo's axis from its previous pose to the current one. */
  private sweep(offset: number, from: Vector3, fromUp: Vector3, radius: number): Contact | null {
    const start = from.clone().addScaledVector(fromUp, offset);
    const move = this.com.clone().addScaledVector(this.up, offset).sub(start);
    if (move.lengthSq() === 0) return null;
    let ball = this.balls.get(radius);
    if (!ball) this.balls.set(radius, (ball = new RAPIER.Ball(radius)));
    const hit = this.world.castShape(
      start, { x: 0, y: 0, z: 0, w: 1 }, move, ball, 0, 1, false,
      undefined, undefined, undefined, this.ragdoll,
    );
    if (!hit) return null;
    const centre = start.addScaledVector(move, hit.time_of_impact);
    const surface = hit.collider.projectPoint(centre, true);
    if (!surface) return null;
    const normal = centre.clone().sub(new Vector3().copy(surface.point));
    if (surface.isInside) normal.negate();
    if (normal.lengthSq() < 1e-10) return null;
    normal.normalize();
    return move.dot(normal) < 0 ? { t: hit.time_of_impact, normal } : null;
  }
}
