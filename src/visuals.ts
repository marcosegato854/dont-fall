import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { ROOM, type HazardDef, type Pendulum, type PlatformDef } from './level.ts';

const WOOD = 0xc98f55;
const WHITE = 0xfff4e0;
/** Shared by everything that knocks the player away. */
const DANGER = 0xd7263d;
const STRING = new THREE.LineBasicMaterial({ color: 0xd8d2c4, transparent: true, opacity: 0.55 });

/** Builds the visual for a platform, with the origin at the centre of its collider. */
export function buildPlatform(def: PlatformDef): THREE.Group {
  const group = new THREE.Group();
  const [w, h, d] = def.size;
  const color = def.color ?? WOOD;

  switch (def.kind) {
    case 'books': addBooks(group, w, h, d, color); break;
    case 'cube': addCubes(group, w, h, d, color, def.label ?? '?'); break;
    case 'pencil': addPencil(group, w, h, d, color); break;
    case 'drum': addDrum(group, w / 2, h, color); break;
    case 'shelf': addShelf(group, w, h, d, def.finish ? WHITE : WOOD); break;
    case 'wagon': addWagon(group, w, h, d, color); break;
    case 'pillow': group.add(mesh(new RoundedBoxGeometry(w, h, d, 6, 0.45), color)); break;
    case 'vinyl': addVinyl(group, w / 2, h); break;
    case 'cookie': addCookie(group, w / 2, h); break;
    case 'bed': addBed(group, w, h, d, color); break;
    case 'headboard': group.add(mesh(new RoundedBoxGeometry(w, h, d, 4, 0.4), WOOD)); break;
    case 'wardrobe': addWardrobe(group, w, h, d); break;
    case 'teddy': addTeddy(group); break;
    case 'roof': addRoofSlab(group, w, h, d); break;
    case 'chimney': addChimney(group, w, h, d); break;
    case 'tank': addTank(group, w / 2, h); break;
    case 'crate': addCrate(group, w, h, d); break;
    case 'plank': addShelf(group, w, h, d, WOOD); break;
    case 'awning': addAwning(group, w, h, d, color); break;
    case 'cloud': addCloud(group, w / 2, h, def.color ?? 0xffffff); break;
    case 'asteroid': addAsteroid(group, w / 2, h); break;
    case 'saucer': addSaucer(group, w / 2, h); break;
    case 'panel': addPanel(group, w, h, d); break;
    case 'moon': addMoon(group, w / 2, h); break;
  }
  if (def.hung) addStrings(group, def);
  if (def.balloons) addBalloons(group, def);

  group.traverse((object) => {
    if (object instanceof THREE.Mesh) {
      // The roof would put the whole bedroom in the dark.
      object.castShadow = def.kind !== 'roof';
      object.receiveShadow = true;
    }
  });
  return group;
}

/** Origin at the pivot (or post); the caller only has to rotate the returned group. */
export function buildHazard(def: HazardDef): THREE.Group {
  const group = new THREE.Group();
  if (def.kind === 'sweeper') {
    const top = Math.max(...def.heights) + 0.3;
    group.add(at(mesh(new THREE.CylinderGeometry(0.18, 0.18, top, 14), 0x3b3b4f), 0, top / 2, 0));
    for (const height of def.heights) {
      const bar = new THREE.CapsuleGeometry(def.radius, def.length * 2, 6, 14).rotateZ(Math.PI / 2);
      group.add(at(mesh(bar, DANGER), 0, height, 0));
    }
  } else if (def.kind === 'hammer') addHammer(group, def);
  else addYoyo(group, def);
  group.traverse((object) => {
    if (object instanceof THREE.Mesh) object.castShadow = true;
  });
  return group;
}

/** What holds a hammer's pivot: a string indoors, a balloon outdoors. */
export function buildPivot(def: Pendulum): THREE.Object3D {
  const [x, y, z] = def.pivot;
  if (y > ROOM.height) return at(balloon(1.1, 0xf6ae2d), x, y + 1, z);
  const points = [new THREE.Vector3(x, y, z), new THREE.Vector3(x, ROOM.height, z)];
  return new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(points), STRING);
}

export function buildStar(): THREE.Mesh {
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const radius = i % 2 ? 0.22 : 0.48;
    const angle = (i * Math.PI) / 5 + Math.PI / 2;
    shape.lineTo(Math.cos(angle) * radius, Math.sin(angle) * radius);
  }
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: 0.12, bevelEnabled: true, bevelSize: 0.05, bevelThickness: 0.05, bevelSegments: 2,
  }).center();
  return new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
    color: 0xffd23f, emissive: 0xffa600, emissiveIntensity: 0.55, roughness: 0.3,
  }));
}

export function buildRoom(): THREE.Group {
  const room = new THREE.Group();
  const { half, height } = ROOM;
  const size = half * 2;

  const floor = plane(size, size, { map: repeat(plankTexture(), 5, 5) });
  floor.rotation.x = -Math.PI / 2;
  room.add(floor);

  const rug = new THREE.Mesh(
    new THREE.CircleGeometry(9, 48),
    new THREE.MeshStandardMaterial({ map: rugTexture(), roughness: 1 }),
  );
  rug.rotation.x = -Math.PI / 2;
  rug.position.set(2, 0.02, 14);
  rug.receiveShadow = true;
  room.add(rug);

  const paper = repeat(wallpaperTexture(), 7, 6.5);
  for (let i = 0; i < 4; i++) {
    const wall = plane(size, height, { map: paper });
    const angle = (i * Math.PI) / 2;
    wall.position.set(-Math.sin(angle) * half, height / 2, -Math.cos(angle) * half);
    wall.rotation.y = angle;
    room.add(wall);
    const skirting = mesh(new THREE.BoxGeometry(size, 1.4, 0.3), WHITE);
    skirting.position.set(-Math.sin(angle) * (half - 0.15), 0.7, -Math.cos(angle) * (half - 0.15));
    skirting.rotation.y = angle;
    room.add(skirting);
  }
  room.add(buildWindow(), buildDoor());
  return room;
}

/** Everything beyond the bedroom walls: house front, garden and city. */
export function buildOutside(): THREE.Group {
  const outside = new THREE.Group();
  const garden = plane(900, 900, { color: 0x2c4a3a });
  garden.rotation.x = -Math.PI / 2;
  garden.position.y = -0.5;
  outside.add(garden);

  const reach = ROOM.half + 2;
  const brick = repeat(brickTexture(), 12, 11);
  for (let i = 0; i < 4; i++) {
    const angle = (i * Math.PI) / 2;
    const front = plane(reach * 2, ROOM.height, { map: brick });
    front.position.set(Math.sin(angle) * reach, ROOM.height / 2, Math.cos(angle) * reach);
    front.rotation.y = angle;
    outside.add(front);
  }

  const facades = [0, 1, 2].map((seed) => new THREE.MeshBasicMaterial({ map: facadeTexture(seed) }));
  for (let i = 0; i < 46; i++) {
    const angle = i * 2.39996;
    const distance = 85 + ((i * 53) % 130);
    const height = 18 + ((i * 29) % 40);
    const width = 14 + ((i * 17) % 14);
    const building = new THREE.Mesh(new THREE.BoxGeometry(width, height, width), facades[i % 3]);
    building.rotation.y = (i % 4) * 0.2;
    outside.add(at(building, Math.cos(angle) * distance, height / 2 - 0.5, Math.sin(angle) * distance));
  }
  return outside;
}

/** Toy astronaut with the origin at its feet, facing +Z. Limbs are named for animation. */
export function buildPlayer(): THREE.Group {
  const player = new THREE.Group();
  const body = new THREE.Group();
  body.name = 'body';
  player.add(body);

  body.add(at(mesh(new THREE.CapsuleGeometry(0.27, 0.25, 6, 16), 0xf5f5f5), 0, 0.72, 0));
  body.add(at(mesh(new THREE.SphereGeometry(0.33, 24, 18), 0xffffff), 0, 1.27, 0));
  const visor = new THREE.Mesh(
    new THREE.SphereGeometry(0.27, 24, 18),
    new THREE.MeshStandardMaterial({ color: 0xf6ae2d, roughness: 0.15, metalness: 0.7 }),
  );
  visor.scale.set(1, 0.78, 0.7);
  body.add(at(visor, 0, 1.28, 0.17));
  body.add(at(mesh(new RoundedBoxGeometry(0.42, 0.5, 0.22, 3, 0.07), 0xe4572e), 0, 0.82, -0.3));
  body.add(at(mesh(new RoundedBoxGeometry(0.22, 0.14, 0.06, 2, 0.02), 0x2e86ab), 0, 0.8, 0.27));

  for (const side of [-1, 1]) {
    const name = side < 0 ? 'left' : 'right';
    body.add(limb(`${name}Arm`, side * 0.33, 0.9, 0.09, 0.26, 0xe4572e));
    body.add(limb(`${name}Leg`, side * 0.14, 0.5, 0.11, 0.24, 0x2e86ab));
  }
  player.traverse((object) => {
    if (object instanceof THREE.Mesh) object.castShadow = true;
  });
  return player;
}

function limb(name: string, x: number, y: number, radius: number, length: number, tip: number): THREE.Group {
  const pivot = new THREE.Group();
  pivot.name = name;
  pivot.position.set(x, y, 0);
  pivot.add(at(mesh(new THREE.CapsuleGeometry(radius, length, 4, 10), 0xf5f5f5), 0, -length / 2, 0));
  pivot.add(at(mesh(new THREE.SphereGeometry(radius * 1.2, 12, 10), tip), 0, -length - radius * 0.3, 0.02));
  return pivot;
}

function addHammer(group: THREE.Group, def: Pendulum): void {
  const { length, radius } = def;
  group.add(at(mesh(new THREE.CylinderGeometry(0.12, 0.12, length, 12), WOOD), 0, -length / 2, 0));
  const head = new THREE.Group();
  head.add(mesh(new THREE.CylinderGeometry(radius * 0.8, radius * 0.8, radius * 1.5, 24).rotateZ(Math.PI / 2), DANGER));
  for (const side of [-1, 1]) {
    const cap = new THREE.CylinderGeometry(radius * 0.92, radius * 0.92, radius * 0.35, 24).rotateZ(Math.PI / 2);
    head.add(at(mesh(cap, 0xf6ae2d), side * radius * 0.85, 0, 0));
  }
  if (def.axis === 'z') head.rotation.y = Math.PI / 2;
  group.add(at(head, 0, -length, 0));
}

function addYoyo(group: THREE.Group, def: Pendulum): void {
  const { length, radius } = def;
  const points = [new THREE.Vector3(), new THREE.Vector3(0, -length, 0)];
  group.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(points), STRING));
  const yoyo = new THREE.Group();
  for (const side of [-1, 1]) {
    const half = new THREE.SphereGeometry(radius, 28, 18).scale(1, 1, 0.42);
    yoyo.add(at(mesh(half, DANGER), 0, 0, side * radius * 0.42));
    const badge = new THREE.CylinderGeometry(radius * 0.4, radius * 0.4, 0.08, 24).rotateX(Math.PI / 2);
    yoyo.add(at(mesh(badge, 0xf6ae2d), 0, 0, side * radius * 0.82));
  }
  group.add(at(yoyo, 0, -length, 0));
}

function addBooks(group: THREE.Group, w: number, h: number, d: number, color: number): void {
  const count = Math.max(1, Math.round(h / 0.75));
  const thickness = h / count;
  const base = new THREE.Color(color);
  for (let i = 0; i < count; i++) {
    const top = i === count - 1;
    const inset = top ? 0 : ((i * 7) % 4) * 0.05;
    const cover = base.clone().offsetHSL(top ? 0 : ((i * 0.23) % 1), 0, top ? 0 : -0.04).getHex();
    const y = -h / 2 + thickness * (i + 0.5);
    const board = Math.min(0.1, thickness * 0.15);
    const bw = w - inset;
    const bd = d - inset;
    for (const side of [-1, 1]) {
      group.add(at(mesh(new THREE.BoxGeometry(bw, board, bd), cover), 0, y + side * (thickness - board) / 2, 0));
    }
    group.add(at(mesh(new THREE.BoxGeometry(bw - 0.25, thickness - board * 2, bd - 0.2), WHITE), 0.05, y, 0));
    group.add(at(mesh(new THREE.BoxGeometry(0.1, thickness, bd), cover), -bw / 2 + 0.05, y, 0));
  }
}

function addCubes(group: THREE.Group, w: number, h: number, d: number, color: number, label: string): void {
  const count = Math.max(1, Math.ceil(h / 3 - 0.2));
  const side = h / count;
  const base = new THREE.Color(color);
  for (let i = 0; i < count; i++) {
    const top = i === count - 1;
    const tint = top ? base : base.clone().offsetHSL(0.35, 0, 0);
    const letter = top ? label : String.fromCharCode(65 + ((label.charCodeAt(0) + i * 5) % 26));
    const material = new THREE.MeshStandardMaterial({ map: letterTexture(letter, tint), roughness: 0.6 });
    const cube = new THREE.Mesh(new RoundedBoxGeometry(w, side, d, 4, 0.12), material);
    group.add(at(cube, 0, -h / 2 + side * (i + 0.5), 0));
  }
}

function addPencil(group: THREE.Group, w: number, h: number, d: number, color: number): void {
  const length = Math.max(w, d);
  const radius = h / Math.sqrt(3);
  const pencil = new THREE.Group();
  const part = (from: number, to: number, tint: number, tipRadius = radius) => {
    const geometry = new THREE.CylinderGeometry(tipRadius, radius, to - from, 6);
    // A flat face has to point up to match the box collider.
    geometry.rotateY(Math.PI / 6).rotateX(Math.PI / 2).translate(0, 0, (from + to) / 2);
    pencil.add(mesh(geometry, tint, true));
  };
  const end = length / 2;
  part(-end, -end + 0.6, 0xf28fa5);
  part(-end + 0.6, -end + 1, 0xc0c7cf);
  part(-end + 1, end - 0.7, color);
  part(end - 0.7, end - 0.2, 0xeecb9a, radius * 0.45);
  const lead = new THREE.ConeGeometry(radius * 0.45, 0.4, 6).rotateX(Math.PI / 2);
  pencil.add(at(mesh(lead, 0x333333), 0, 0, end));
  if (w > d) pencil.rotation.y = Math.PI / 2;
  group.add(pencil);
}

function addDrum(group: THREE.Group, radius: number, h: number, color: number): void {
  group.add(mesh(new THREE.CylinderGeometry(radius * 0.97, radius * 0.97, h - 0.1, 40), color));
  group.add(at(mesh(new THREE.CylinderGeometry(radius * 0.94, radius * 0.94, 0.1, 40), WHITE), 0, h / 2 - 0.05, 0));
  for (const y of [-h / 2 + 0.35, h / 2 - 0.35]) {
    group.add(at(mesh(new THREE.CylinderGeometry(radius, radius, 0.6, 40), 0xf6ae2d), 0, y, 0));
  }
  const count = 14;
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2;
    const cord = mesh(new THREE.CylinderGeometry(0.05, 0.05, h - 1, 6), WHITE);
    cord.position.set(Math.sin(angle) * radius * 0.98, 0, Math.cos(angle) * radius * 0.98);
    cord.rotation.set(0, angle, i % 2 ? 0.13 : -0.13, 'YXZ');
    group.add(cord);
  }
}

function addShelf(group: THREE.Group, w: number, h: number, d: number, color: number): void {
  const material = color === WOOD
    ? new THREE.MeshStandardMaterial({ map: repeat(plankTexture(), w / 12, d / 12), roughness: 0.7 })
    : new THREE.MeshStandardMaterial({ color, roughness: 0.7 });
  group.add(new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, 0.08), material));
}

function addWagon(group: THREE.Group, w: number, h: number, d: number, color: number): void {
  group.add(mesh(new RoundedBoxGeometry(w, h, d, 4, 0.15), color));
  group.add(mesh(new THREE.BoxGeometry(w + 0.04, 0.22, d + 0.04), 0xf6ae2d));
  const alongX = w > d;
  for (const a of [-1, 1]) {
    for (const b of [-1, 1]) {
      const wheel = mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.25, 20), 0x3b3b4f);
      if (alongX) wheel.rotation.x = Math.PI / 2;
      else wheel.rotation.z = Math.PI / 2;
      const x = alongX ? a * w * 0.28 : a * (w / 2 - 0.05);
      const z = alongX ? b * (d / 2 - 0.05) : b * d * 0.28;
      group.add(at(wheel, x, -h / 2, z));
    }
  }
}

function addVinyl(group: THREE.Group, radius: number, h: number): void {
  group.add(mesh(new THREE.CylinderGeometry(radius, radius, h, 64), 0x23232e));
  for (let r = radius * 0.45; r < radius * 0.95; r += 0.35) {
    const groove = mesh(new THREE.TorusGeometry(r, 0.02, 4, 64).rotateX(Math.PI / 2), 0x4a4a5e);
    group.add(at(groove, 0, h / 2, 0));
  }
  group.add(at(mesh(new THREE.CylinderGeometry(radius * 0.35, radius * 0.35, 0.02, 32), 0xe4572e), 0, h / 2 + 0.01, 0));
  group.add(at(mesh(new THREE.BoxGeometry(radius * 0.4, 0.02, 0.2), WHITE), 0, h / 2 + 0.025, 0.7));
}

function addCookie(group: THREE.Group, radius: number, h: number): void {
  group.add(mesh(new THREE.CylinderGeometry(radius, radius * 0.94, h, 28), 0xd49a55));
  for (let i = 0; i < 9; i++) {
    const angle = i * 2.4;
    const r = radius * 0.85 * Math.sqrt((i + 0.5) / 9);
    const chip = mesh(new THREE.SphereGeometry(0.17, 10, 8), 0x4a2c1a);
    chip.scale.y = 0.4;
    group.add(at(chip, Math.cos(angle) * r, h / 2, Math.sin(angle) * r));
  }
}

function addBed(group: THREE.Group, w: number, h: number, d: number, color: number): void {
  group.add(at(mesh(new RoundedBoxGeometry(w, 2, d, 3, 0.2), WOOD), 0, -h / 2 + 1.6, 0));
  group.add(at(mesh(new RoundedBoxGeometry(w - 0.4, 2.4, d - 0.4, 5, 0.5), color), 0, h / 2 - 1.2, 0));
  group.add(at(mesh(new RoundedBoxGeometry(w - 0.3, 0.5, 3, 4, 0.2), WHITE), 0, h / 2 - 0.23, d / 2 - 8));
  for (const x of [-1, 1]) {
    for (const z of [-1, 1]) {
      group.add(at(mesh(new THREE.CylinderGeometry(0.5, 0.4, 1), WOOD), x * (w / 2 - 1), -h / 2 + 0.4, z * (d / 2 - 1)));
    }
  }
}

function addWardrobe(group: THREE.Group, w: number, h: number, d: number): void {
  group.add(mesh(new RoundedBoxGeometry(w, h, d, 3, 0.2), 0x8fb8a8));
  for (const side of [-1, 1]) {
    group.add(at(mesh(new RoundedBoxGeometry(0.2, h - 2, d / 2 - 0.6, 2, 0.08), 0xa9cfc0), -w / 2, 0, side * d / 4));
    group.add(at(mesh(new THREE.SphereGeometry(0.3, 14, 12), 0xf6ae2d), -w / 2 - 0.3, -1, side * 0.6));
  }
}

function addTeddy(group: THREE.Group): void {
  const fur = 0xa9744f;
  const cream = 0xe8c79a;
  const ball = (r: number, x: number, y: number, z: number, color = fur) =>
    group.add(at(mesh(new THREE.SphereGeometry(r, 24, 18), color), x, y, z));
  ball(2.4, 0, -1.7, -0.3);
  ball(1.6, 0, -1.6, 0.75, cream);
  ball(1.75, 0, 1.7, 0);
  ball(0.75, 0, 1.3, 1.45, cream);
  ball(0.25, 0, 1.6, 2.15, 0x33241a);
  for (const side of [-1, 1]) {
    ball(0.7, side * 1.3, 3.2, 0);
    ball(0.2, side * 0.65, 2.15, 1.5, 0x33241a);
    ball(0.9, side * 2.1, -0.8, 0.7);
    ball(1.05, side * 1.6, -3, 1.4);
  }
  group.rotation.y = -Math.PI / 4;
}

function addRoofSlab(group: THREE.Group, w: number, h: number, d: number): void {
  const plain = new THREE.MeshStandardMaterial({ color: 0x27355f, roughness: 0.9 });
  const tiles = new THREE.MeshStandardMaterial({ map: repeat(tileTexture(), w / 6, d / 6), roughness: 0.85 });
  group.add(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), [plain, plain, tiles, plain, plain, plain]));
}

function addChimney(group: THREE.Group, w: number, h: number, d: number): void {
  const map = repeat(brickTexture(), w / 3, h / 3);
  group.add(at(new THREE.Mesh(
    new THREE.BoxGeometry(w * 0.84, h - 0.4, d * 0.84), new THREE.MeshStandardMaterial({ map, roughness: 0.9 }),
  ), 0, -0.2, 0));
  group.add(at(mesh(new RoundedBoxGeometry(w, 0.5, d, 2, 0.08), 0xd9cbb8), 0, h / 2 - 0.25, 0));
}

function addTank(group: THREE.Group, radius: number, h: number): void {
  group.add(mesh(new THREE.CylinderGeometry(radius * 0.96, radius * 0.96, h, 36), 0x6fa3b8));
  for (const y of [h / 2 - 0.15, -h / 2 + 0.15]) {
    group.add(at(mesh(new THREE.CylinderGeometry(radius, radius, 0.3, 36), 0xd9cbb8), 0, y, 0));
  }
}

function addCrate(group: THREE.Group, w: number, h: number, d: number): void {
  group.add(mesh(new THREE.BoxGeometry(w * 0.94, h * 0.94, d * 0.94), 0xb98350));
  const beam = Math.min(0.22, w * 0.14);
  for (const y of [-1, 1]) {
    for (const side of [-1, 1]) {
      group.add(at(mesh(new THREE.BoxGeometry(w, beam, beam), WHITE), 0, (y * (h - beam)) / 2, (side * (d - beam)) / 2));
      group.add(at(mesh(new THREE.BoxGeometry(beam, beam, d), WHITE), (side * (w - beam)) / 2, (y * (h - beam)) / 2, 0));
    }
  }
  group.add(at(mesh(new THREE.BoxGeometry(w * 0.94, 0.04, d * 0.94), 0xcf9a63), 0, h / 2 - 0.05, 0));
}

function addAwning(group: THREE.Group, w: number, h: number, d: number, color: number): void {
  const stripes = 6;
  for (let i = 0; i < stripes; i++) {
    const strip = mesh(new RoundedBoxGeometry(w / stripes, h, d, 2, 0.08), i % 2 ? WHITE : color);
    group.add(at(strip, -w / 2 + (w / stripes) * (i + 0.5), 0, 0));
  }
}

function addCloud(group: THREE.Group, radius: number, h: number, color: number): void {
  const material = new THREE.MeshStandardMaterial({ color, roughness: 1, emissive: color, emissiveIntensity: 0.18 });
  const top = new THREE.CylinderGeometry(radius, radius * 0.9, h * 0.5, 28);
  group.add(at(new THREE.Mesh(top, material), 0, h * 0.25, 0));
  const puffs = Math.round(radius * 5);
  for (let i = 0; i < puffs; i++) {
    const angle = (i / puffs) * Math.PI * 2;
    const size = radius * (0.3 + ((i * 7) % 4) * 0.035);
    const puff = new THREE.Mesh(new THREE.SphereGeometry(size, 14, 10), material);
    group.add(at(puff, Math.cos(angle) * radius * 0.82, h / 2 - size, Math.sin(angle) * radius * 0.82));
  }
}

function addAsteroid(group: THREE.Group, radius: number, h: number): void {
  const material = new THREE.MeshStandardMaterial({ color: 0x9a8f9f, roughness: 1, flatShading: true });
  group.add(at(new THREE.Mesh(new THREE.CylinderGeometry(radius, radius * 0.92, h * 0.35, 11), material), 0, h * 0.325, 0));
  const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(radius * 0.9, 0), material);
  rock.scale.y = Math.min(1, (h * 0.75) / (radius * 0.9));
  group.add(at(rock, 0, h / 2 - radius * 0.9 * rock.scale.y - 0.05, 0));
  for (let i = 0; i < 3; i++) {
    const crater = mesh(new THREE.CylinderGeometry(radius * 0.18, radius * 0.18, 0.03, 14), 0x7d7383);
    const angle = i * 2.2 + 0.4;
    group.add(at(crater, Math.cos(angle) * radius * 0.55, h / 2, Math.sin(angle) * radius * 0.55));
  }
}

function addSaucer(group: THREE.Group, radius: number, h: number): void {
  group.add(at(mesh(new THREE.CylinderGeometry(radius, radius * 0.75, h * 0.5, 36), 0xb9c4d6), 0, h * 0.25, 0));
  group.add(at(mesh(new THREE.CylinderGeometry(radius * 0.72, radius * 0.4, h * 0.5, 30), 0x6d7b94), 0, -h * 0.25, 0));
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2;
    const light = new THREE.Mesh(
      new THREE.SphereGeometry(0.13, 10, 8), new THREE.MeshBasicMaterial({ color: i % 2 ? 0x8fe37a : 0xffd23f }),
    );
    group.add(at(light, Math.cos(angle) * radius * 0.9, h * 0.2, Math.sin(angle) * radius * 0.9));
  }
}

function addPanel(group: THREE.Group, w: number, h: number, d: number): void {
  group.add(mesh(new THREE.BoxGeometry(w, h, d), 0x24407a));
  const alongX = w > d;
  const length = Math.max(w, d);
  for (let i = 0; i <= 7; i++) {
    const offset = -length / 2 + (length / 7) * i;
    const rib = mesh(new THREE.BoxGeometry(alongX ? 0.06 : w + 0.04, h + 0.03, alongX ? d + 0.04 : 0.06), 0xcfd8e6);
    group.add(at(rib, alongX ? offset : 0, 0, alongX ? 0 : offset));
  }
}

function addMoon(group: THREE.Group, radius: number, h: number): void {
  const material = new THREE.MeshStandardMaterial({
    color: 0xf3ecd2, roughness: 1, emissive: 0xf3e3a8, emissiveIntensity: 0.35,
  });
  group.add(at(new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, 0.6, 56), material), 0, h / 2 - 0.3, 0));
  const belly = new THREE.SphereGeometry(radius, 48, 20, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2);
  const half = new THREE.Mesh(belly, material);
  half.scale.y = (h - 0.6) / radius;
  group.add(at(half, 0, h / 2 - 0.6, 0));
  for (let i = 0; i < 6; i++) {
    const size = radius * (0.09 + (i % 3) * 0.04);
    const crater = mesh(new THREE.CylinderGeometry(size, size, 0.04, 24), 0xd6cba6);
    const distance = radius * (0.45 + (i % 2) * 0.28);
    group.add(at(crater, Math.cos(i * 1.9) * distance, h / 2, Math.sin(i * 1.9) * distance));
  }
  group.add(at(mesh(new THREE.CylinderGeometry(0.06, 0.06, 3.4), WHITE), 0, h / 2 + 1.7, 0));
  group.add(at(mesh(new THREE.BoxGeometry(1.6, 1, 0.06), 0xe4572e), 0.8, h / 2 + 2.9, 0));
}

function balloon(radius: number, color: number): THREE.Mesh {
  const result = mesh(new THREE.SphereGeometry(radius, 18, 14).scale(1, 1.18, 1), color);
  result.castShadow = true;
  return result;
}

function addBalloons(group: THREE.Group, def: PlatformDef): void {
  const [w, h, d] = def.size;
  const colors = [0xe4572e, 0xf6ae2d, 0x2e86ab, 0x5fad56];
  const spread = def.round ? 0.35 : 0.47;
  [[-1, -1], [1, 1]].forEach(([sx, sz], i) => {
    const x = sx! * w * spread;
    const z = sz! * d * spread;
    const height = h / 2 + 3.6 + i * 0.8;
    const string = [new THREE.Vector3(x, h / 2 - 0.1, z), new THREE.Vector3(x * 1.25, height, z * 1.25)];
    group.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(string), STRING));
    const color = colors[Math.abs(Math.round(def.top[0] * 3 + i)) % colors.length]!;
    group.add(at(balloon(0.55, color), x * 1.25, height + 0.55, z * 1.25));
  });
}

function addStrings(group: THREE.Group, def: PlatformDef): void {
  const [w, h, d] = def.size;
  const length = ROOM.height - def.top[1];
  const corners: [number, number][] = def.round
    ? [0, 1, 2].map((i) => {
        const angle = (i * Math.PI * 2) / 3;
        return [Math.sin(angle) * w * 0.48, Math.cos(angle) * w * 0.48];
      })
    : [[-w, -d], [w, -d], [-w, d], [w, d]].map(([x, z]) => [x! * 0.47, z! * 0.47]);
  const points = corners.flatMap(([x, z]) => [
    new THREE.Vector3(x, h / 2 - 0.1, z), new THREE.Vector3(x, h / 2 + length, z),
  ]);
  group.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(points), STRING));
}

function buildWindow(): THREE.Group {
  const group = new THREE.Group();
  const w = 12;
  const h = 8;
  const sky = new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    new THREE.MeshBasicMaterial({ map: skyTexture(), toneMapped: false }),
  );
  group.add(sky);
  const bar = (bw: number, bh: number, x: number, y: number) =>
    group.add(at(mesh(new THREE.BoxGeometry(bw, bh, 0.5), WHITE), x, y, 0.1));
  for (const side of [-1, 1]) {
    bar(0.6, h + 0.6, (side * w) / 2, 0);
    bar(w + 0.6, 0.6, 0, (side * h) / 2);
    const curtain = mesh(new RoundedBoxGeometry(2, h + 1.6, 0.4, 3, 0.15), 0xe4572e);
    group.add(at(curtain, side * (w / 2 + 1.1), 0.2, 0.5));
  }
  bar(0.3, h, 0, 0);
  bar(w, 0.3, 0, 0);
  group.position.set(-3, 47, -ROOM.half + 0.1);
  return group;
}

function buildDoor(): THREE.Group {
  const group = new THREE.Group();
  group.add(mesh(new THREE.BoxGeometry(12, 24, 0.4), WHITE));
  group.add(at(mesh(new THREE.BoxGeometry(10.4, 23, 0.6), 0x7fa7c9), 0, -0.4, 0));
  group.add(at(mesh(new THREE.SphereGeometry(0.6, 18, 14), 0xf6ae2d), 4.2, -1, 0.7));
  group.position.set(6, 12, ROOM.half - 0.2);
  group.rotation.y = Math.PI;
  return group;
}

function mesh(geometry: THREE.BufferGeometry, color: number, flatShading = false): THREE.Mesh {
  return new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color, roughness: 0.7, flatShading }));
}

function at<T extends THREE.Object3D>(object: T, x: number, y: number, z: number): T {
  object.position.set(x, y, z);
  return object;
}

function plane(w: number, h: number, params: THREE.MeshStandardMaterialParameters): THREE.Mesh {
  const result = new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    new THREE.MeshStandardMaterial({ roughness: 0.85, ...params }),
  );
  result.receiveShadow = true;
  return result;
}

function repeat(texture: THREE.Texture, x: number, y: number): THREE.Texture {
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(x, y);
  return texture;
}

function paint(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext('2d')!);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

function letterTexture(letter: string, color: THREE.Color): THREE.Texture {
  return paint(256, 256, (ctx) => {
    ctx.fillStyle = `#${color.getHexString()}`;
    ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = '#fff4e0';
    ctx.fillRect(26, 26, 204, 204);
    ctx.fillStyle = `#${color.getHexString()}`;
    ctx.font = '900 170px "Trebuchet MS", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(letter, 128, 138);
  });
}

function plankTexture(): THREE.Texture {
  return paint(512, 512, (ctx) => {
    for (let row = 0; row < 4; row++) {
      ctx.fillStyle = ['#c08a5a', '#b88253', '#c79263', '#b57e4e'][row]!;
      ctx.fillRect(0, row * 128, 512, 128);
      ctx.strokeStyle = 'rgba(90,50,20,0.13)';
      ctx.lineWidth = 2;
      for (let line = 0; line < 7; line++) {
        const y = row * 128 + 12 + line * 17;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.bezierCurveTo(170, y + 6, 340, y - 6, 512, y);
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(60,30,10,0.45)';
      ctx.fillRect(0, row * 128, 512, 3);
      ctx.fillRect((row * 190) % 512, row * 128, 3, 128);
    }
  });
}

function brickTexture(): THREE.Texture {
  return paint(256, 256, (ctx) => {
    ctx.fillStyle = '#c9b7a3';
    ctx.fillRect(0, 0, 256, 256);
    for (let row = 0; row < 8; row++) {
      for (let column = -1; column < 4; column++) {
        ctx.fillStyle = ['#a4533c', '#b05f45', '#984a35'][(row * 2 + column + 3) % 3]!;
        ctx.fillRect(column * 64 + (row % 2) * 32 + 2, row * 32 + 2, 60, 28);
      }
    }
  });
}

function tileTexture(): THREE.Texture {
  return paint(256, 256, (ctx) => {
    ctx.fillStyle = '#7d3a31';
    ctx.fillRect(0, 0, 256, 256);
    for (let row = 0; row < 4; row++) {
      for (let column = -1; column < 5; column++) {
        ctx.fillStyle = ['#b4584a', '#a94f43', '#bd6352'][(row + column + 3) % 3]!;
        ctx.beginPath();
        ctx.roundRect(column * 64 + (row % 2) * 32 + 2, row * 64 - 8, 60, 68, [0, 0, 28, 28]);
        ctx.fill();
      }
    }
  });
}

function facadeTexture(seed: number): THREE.Texture {
  return paint(128, 256, (ctx) => {
    ctx.fillStyle = ['#1c2550', '#232b57', '#182046'][seed]!;
    ctx.fillRect(0, 0, 128, 256);
    for (let row = 0; row < 12; row++) {
      for (let column = 0; column < 6; column++) {
        const lit = (row * 7 + column * 5 + seed * 3) % 4 === 0;
        ctx.fillStyle = lit ? '#ffd98a' : '#2f3a6e';
        ctx.fillRect(8 + column * 20, 8 + row * 21, 11, 12);
      }
    }
  });
}

function rugTexture(): THREE.Texture {
  return paint(512, 512, (ctx) => {
    const rings = ['#e4572e', '#fff4e0', '#2e86ab', '#fff4e0', '#f6ae2d', '#fff4e0', '#5fad56'];
    rings.forEach((color, i) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(256, 256, 256 - i * 34, 0, Math.PI * 2);
      ctx.fill();
    });
  });
}

function wallpaperTexture(): THREE.Texture {
  return paint(256, 256, (ctx) => {
    ctx.fillStyle = '#5b7db1';
    ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = '#6587bb';
    ctx.fillRect(0, 0, 128, 256);
    star(ctx, 64, 64, 15, '#f3dc9b');
    star(ctx, 192, 192, 15, '#f3dc9b');
    star(ctx, 192, 60, 6, '#a9c0e2');
    star(ctx, 64, 196, 6, '#a9c0e2');
  });
}

function skyTexture(): THREE.Texture {
  return paint(768, 512, (ctx) => {
    const gradient = ctx.createLinearGradient(0, 0, 0, 512);
    gradient.addColorStop(0, '#0b1238');
    gradient.addColorStop(1, '#4a4a9c');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 768, 512);
    for (let i = 0; i < 90; i++) {
      ctx.fillStyle = `rgba(255,255,255,${0.35 + ((i * 37) % 60) / 100})`;
      const size = 1 + (i % 3);
      ctx.fillRect((i * 211) % 768, (i * 97) % 430, size, size);
    }
    ctx.shadowColor = '#fff3c4';
    ctx.shadowBlur = 60;
    ctx.fillStyle = '#fff3c4';
    ctx.beginPath();
    ctx.arc(560, 150, 68, 0, Math.PI * 2);
    ctx.fill();
  });
}

function star(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string): void {
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const radius = i % 2 ? r * 0.45 : r;
    const angle = (i * Math.PI) / 5 - Math.PI / 2;
    ctx.lineTo(x + Math.cos(angle) * radius, y + Math.sin(angle) * radius);
  }
  ctx.fill();
}
