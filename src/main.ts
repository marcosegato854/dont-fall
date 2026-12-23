import * as THREE from 'three';
import './style.css';
import { pendulumAngle } from './hazards.ts';
import { HAZARDS, ROOM, STARS, SUMMIT, zoneAt, type Vec3 } from './level.ts';
import { MAX_STAMINA, Simulation, STEP, type Input, type SimEvent } from './sim.ts';
import { createStage } from './stage.ts';
import { describe, formatTime, loadRun, recordRun, saveRun } from './storage.ts';
import { buildHazard, buildPivot, buildPlatform, buildPlayer, buildStar } from './visuals.ts';

type Screen = 'menu' | 'playing' | 'paused' | 'won';

/** How often an open climb is written to storage, in seconds. */
const SAVE_EVERY = 1;
const FOV = 62;
const SPRINT_FOV = 70;
const CAMERA_MIN = 3;
const CAMERA_MAX = 14;
const LOOK_SPEED = 0.0024;
const MOVE_KEYS = {
  forward: ['KeyW', 'ArrowUp'],
  back: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  sprint: ['ShiftLeft', 'ShiftRight'],
};

const $ = (id: string): HTMLElement => document.getElementById(id)!;
const sim = await Simulation.create();

const { renderer, scene, camera, follow } = createStage($('app'), FOV);
const platformViews = sim.platforms.map((platform) => {
  const view = buildPlatform(platform.def);
  view.position.set(...platform.pos);
  scene.add(view);
  return view;
});

const hazardViews = HAZARDS.map((def) => {
  const view = buildHazard(def);
  view.position.set(...(def.kind === 'sweeper' ? def.center : def.pivot));
  scene.add(view);
  if (def.kind === 'hammer') scene.add(buildPivot(def));
  return view;
});
const starViews = STARS.map(({ pos }) => {
  const star = buildStar();
  star.position.set(...pos);
  scene.add(star);
  return star;
});

const player = buildPlayer();
scene.add(player);
const part = (name: string): THREE.Object3D => player.getObjectByName(name)!;
const body = part('body');
const limbs = {
  leftArm: part('leftArm'), rightArm: part('rightArm'),
  leftLeg: part('leftLeg'), rightLeg: part('rightLeg'),
};
/** Marks the landing spot: without it, judging depth in mid-air is guesswork. */
const landingMark = new THREE.Mesh(
  new THREE.CircleGeometry(0.42, 28).rotateX(-Math.PI / 2),
  new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.4, depthWrite: false }),
);
scene.add(landingMark);

let current: Screen = 'menu';
let yaw = 0;
let pitch = 0.3;
let zoom = 8;
let cameraDistance = zoom;
let facing = Math.PI;
let stride = 0;
let squash = 0;
let jumpQueued = false;
let dragging = false;
let toastTimer = 0;
let sinceSave = 0;
let confirmRestart = false;
const keys = new Set<string>();

function show(screen: Screen): void {
  current = screen;
  document.body.dataset.screen = screen;
  keys.clear();
  jumpQueued = false;
}

function start(fresh: boolean): void {
  const run = fresh ? null : loadRun('walk');
  if (run) sim.load(run);
  else sim.reset();
  yaw = 0;
  pitch = 0.3;
  facing = Math.PI;
  resume();
}

function pause(): void {
  saveProgress();
  confirmRestart = false;
  $('restart').textContent = 'Ricomincia da capo';
  show('paused');
}

function resume(): void {
  show('playing');
  lockPointer();
}

/** The browser may refuse the lock (e.g. right after Esc); dragging still turns the camera. */
function lockPointer(): void {
  void Promise.resolve(renderer.domElement.requestPointerLock()).catch(() => undefined);
}

function openMenu(): void {
  show('menu');
  $('record-walk').textContent = describe('walk');
  $('record-pogo').textContent = describe('pogo');
}

function saveProgress(): void {
  if (!sim.started && !loadRun('walk')) return;
  const run = sim.save();
  recordRun('walk', run, null);
  saveRun('walk', run);
}

function win(): void {
  const { isRecord, best } = recordRun('walk', sim.save(), sim.runTime);
  saveRun('walk', null);
  $('win-time').textContent = formatTime(sim.runTime);
  $('win-falls').textContent = String(sim.falls);
  $('win-stars').textContent = `${sim.stars.size}/${STARS.length}`;
  $('win-record').textContent = isRecord ? 'Nuovo record!' : `Record: ${formatTime(best ?? sim.runTime)}`;
  show('won');
  document.exitPointerLock();
}

function toast(text: string): void {
  $('toast').textContent = text;
  $('toast').classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => $('toast').classList.remove('visible'), 2200);
}

function handle(event: SimEvent): void {
  switch (event.type) {
    case 'jump': squash = -0.18; break;
    case 'bounce': squash = -0.3; break;
    case 'land': squash = Math.min(0.35, event.speed * 0.016); break;
    case 'hit': squash = 0.4; break;
    case 'exhausted': toast('Senza fiato! Riposati un attimo'); break;
    case 'star': toast(`Stella ${sim.stars.size} di ${STARS.length}`); break;
    case 'fall': toast(`Sei caduto di ${event.height.toFixed(0)} metri`); break;
    case 'garden': toast('Sei finito in giardino. Si riparte dal tappeto'); break;
    case 'win': win(); break;
  }
}

function readInput(): Input {
  const held = (codes: string[]): number => (codes.some((code) => keys.has(code)) ? 1 : 0);
  const forward = held(MOVE_KEYS.forward) - held(MOVE_KEYS.back);
  const right = held(MOVE_KEYS.right) - held(MOVE_KEYS.left);
  const input: Input = {
    x: -Math.sin(yaw) * forward + Math.cos(yaw) * right,
    z: -Math.cos(yaw) * forward - Math.sin(yaw) * right,
    jumpPressed: jumpQueued,
    jumpHeld: keys.has('Space'),
    sprint: held(MOVE_KEYS.sprint) === 1,
  };
  jumpQueued = false;
  return input;
}

const lerp = (from: number, to: number, t: number): number => from + (to - from) * t;
const mix = (from: Vec3, to: Vec3, t: number): Vec3 =>
  [lerp(from[0], to[0], t), lerp(from[1], to[1], t), lerp(from[2], to[2], t)];

function drawPlatforms(alpha: number, time: number): void {
  sim.platforms.forEach((platform, i) => {
    const view = platformViews[i]!;
    const { def, crumbleTime } = platform;
    if (!def.motion && !def.spin && !def.crumbles) return;
    view.position.set(...mix(platform.prevPos, platform.pos, alpha));
    if (def.spin) view.rotation.y = lerp(platform.prevAngle, platform.angle, alpha);
    if (def.crumbles) {
      view.visible = !platform.broken;
      if (crumbleTime !== null) view.position.x += Math.sin(time * 70) * 0.07 * Math.min(1, crumbleTime * 2);
    }
  });
}

function drawHazards(clock: number): void {
  HAZARDS.forEach((def, i) => {
    const view = hazardViews[i]!;
    if (def.kind === 'sweeper') view.rotation.y = clock * def.speed;
    else if (def.axis === 'x') view.rotation.z = pendulumAngle(def, clock);
    else view.rotation.x = -pendulumAngle(def, clock);
  });
}

function drawStars(time: number): void {
  starViews.forEach((star, i) => {
    star.visible = !sim.stars.has(i);
    star.rotation.y = time * 2 + i;
    star.position.y = STARS[i]!.pos[1] + Math.sin(time * 2.5 + i) * 0.1;
  });
}

function drawPlayer(pos: Vec3, dt: number, time: number): void {
  player.position.set(...pos);
  const speed = Math.hypot(sim.vel[0], sim.vel[2]);
  if (speed > 0.5) {
    const wanted = Math.atan2(sim.vel[0], sim.vel[2]);
    const turn = Math.atan2(Math.sin(wanted - facing), Math.cos(wanted - facing));
    facing += turn * Math.min(1, dt * 14);
  }
  player.rotation.y = facing;

  squash = lerp(squash, 0, Math.min(1, dt * 11));
  body.scale.set(1 + squash * 0.5, 1 - squash, 1 + squash * 0.5);
  if (sim.grounded) {
    stride += speed * dt * 1.9;
    const swing = Math.sin(stride) * Math.min(1, speed / 5) * 0.85;
    limbs.leftLeg.rotation.x = swing;
    limbs.rightLeg.rotation.x = -swing;
    limbs.leftArm.rotation.set(-swing, 0, -0.15);
    limbs.rightArm.rotation.set(swing, 0, 0.15);
    body.position.y = speed < 0.5 ? Math.sin(time * 2.4) * 0.012 : Math.abs(Math.cos(stride)) * 0.05;
  } else {
    const falling = Math.max(0, -sim.vel[1]);
    const flail = falling > 14 ? Math.sin(time * 26) * 0.5 : 0;
    limbs.leftLeg.rotation.x = 0.5;
    limbs.rightLeg.rotation.x = -0.35;
    limbs.leftArm.rotation.set(flail, 0, -Math.min(2.5, 0.9 + falling * 0.12));
    limbs.rightArm.rotation.set(-flail, 0, Math.min(2.5, 0.9 + falling * 0.12));
    body.position.y = 0;
  }

  const drop = sim.castDistance([pos[0], pos[1] + 0.3, pos[2]], [0, -1, 0], ROOM.height) - 0.3;
  landingMark.position.set(pos[0], pos[1] - drop + 0.035, pos[2]);
  landingMark.scale.setScalar(Math.max(0.5, 1 - drop * 0.04));
}

function drawCamera(pos: Vec3, dt: number): void {
  const target: Vec3 = [pos[0], pos[1] + 1.5, pos[2]];
  const direction: Vec3 = [
    Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch),
  ];
  const clear = Math.max(0.6, sim.castDistance(target, direction, zoom + 0.4) - 0.4);
  // Pull in at once so walls never block the view, but ease back out.
  cameraDistance = clear < cameraDistance ? clear : lerp(cameraDistance, clear, Math.min(1, dt * 6));
  camera.position.set(
    target[0] + direction[0] * cameraDistance,
    target[1] + direction[1] * cameraDistance,
    target[2] + direction[2] * cameraDistance,
  );
  camera.lookAt(...target);
  const fast = Math.hypot(sim.vel[0], sim.vel[2]) > 8;
  const fov = lerp(camera.fov, fast ? SPRINT_FOV : FOV, Math.min(1, dt * 7));
  if (Math.abs(fov - camera.fov) > 0.01) {
    camera.fov = fov;
    camera.updateProjectionMatrix();
  }
  player.visible = cameraDistance > 1.2;
}

function drawMenuCamera(time: number): void {
  const angle = time * 0.06;
  camera.position.set(Math.sin(angle) * 21, 17 + Math.sin(time * 0.13) * 5, Math.cos(angle) * 21);
  camera.lookAt(0, 16, 0);
  player.visible = true;
}

function drawHud(): void {
  const height = Math.max(0, sim.pos[1]);
  $('height').textContent = height.toFixed(0);
  $('timer').textContent = formatTime(sim.runTime);
  $('zone').textContent = zoneAt(sim.pos[1]);
  $('best').textContent = `Massimo ${sim.maxHeight.toFixed(0)} m`;
  $('stars').textContent = `★ ${sim.stars.size}/${STARS.length}`;
  $('stamina-fill').style.width = `${(sim.stamina / MAX_STAMINA) * 100}%`;
  $('stamina').classList.toggle('exhausted', sim.exhausted);
  $('stamina').classList.toggle('full', sim.stamina === MAX_STAMINA);
  $('marker').style.bottom = `${Math.min(100, (height / SUMMIT) * 100)}%`;
  $('peak').style.height = `${Math.min(100, (sim.maxHeight / SUMMIT) * 100)}%`;
}

addEventListener('blur', () => {
  if (current === 'playing') pause();
});
addEventListener('pagehide', () => {
  if (current === 'playing') saveProgress();
});

addEventListener('keydown', (event) => {
  if (current === 'paused' && event.code === 'Escape' && !event.repeat) resume();
  else if (current === 'playing') {
    if (event.code === 'Space' || event.code.startsWith('Arrow')) event.preventDefault();
    if (event.repeat) return;
    keys.add(event.code);
    if (event.code === 'Space') jumpQueued = true;
    if (event.code === 'Escape') pause();
  }
});
addEventListener('keyup', (event) => keys.delete(event.code));

document.addEventListener('pointerlockchange', () => {
  if (!document.pointerLockElement && current === 'playing') pause();
});
renderer.domElement.addEventListener('pointerdown', () => {
  dragging = true;
  if (current === 'playing' && !document.pointerLockElement) lockPointer();
});
addEventListener('pointerup', () => { dragging = false; });
addEventListener('mousemove', (event) => {
  if (current !== 'playing' || !(document.pointerLockElement || dragging)) return;
  yaw -= event.movementX * LOOK_SPEED;
  pitch = THREE.MathUtils.clamp(pitch + event.movementY * LOOK_SPEED, -0.9, 1.35);
});
addEventListener('wheel', (event) => {
  if (current === 'playing') zoom = THREE.MathUtils.clamp(zoom + event.deltaY * 0.008, CAMERA_MIN, CAMERA_MAX);
}, { passive: true });

$('play-walk').addEventListener('click', () => start(false));
$('resume').addEventListener('click', resume);
$('again').addEventListener('click', () => start(true));
$('restart').addEventListener('click', () => {
  if (confirmRestart) start(true);
  else {
    confirmRestart = true;
    $('restart').textContent = 'Sicuro? Perdi la scalata: premi ancora';
  }
});
for (const button of document.querySelectorAll('.to-menu')) button.addEventListener('click', openMenu);

const IDLE: Input = { x: 0, z: 0, jumpPressed: false, jumpHeld: false, sprint: false };
let last = performance.now();
let pending = 0;

function frame(now: number): void {
  // A long stall (e.g. a background tab) must not turn into a burst of simulation.
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (current !== 'paused') pending += dt;
  while (pending >= STEP) {
    pending -= STEP;
    const events = sim.step(current === 'playing' ? readInput() : IDLE);
    if (current === 'playing') {
      events.forEach(handle);
      sinceSave += STEP;
    }
  }

  if (current === 'playing' && sinceSave > SAVE_EVERY) {
    sinceSave = 0;
    saveProgress();
  }

  const time = now / 1000;
  const alpha = pending / STEP;
  const pos = mix(sim.prevPos, sim.pos, alpha);
  drawPlatforms(alpha, time);
  drawHazards(sim.clock - STEP * (1 - alpha));
  drawStars(time);
  drawPlayer(pos, dt, time);
  if (current === 'menu') drawMenuCamera(time);
  else drawCamera(pos, dt);

  const focus: Vec3 = current === 'menu' ? [0, 12, 0] : pos;
  follow(...focus);
  drawHud();
  renderer.render(scene, camera);
}

if (import.meta.env.DEV) Object.assign(window, { sim });
openMenu();
renderer.setAnimationLoop(frame);
